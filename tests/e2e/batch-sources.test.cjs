'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const { _electron } = require('playwright');
const { setTimeout: delay } = require('node:timers/promises');

async function completedTasks(page) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const tasks = (await page.evaluate(() => window.flow.list())).data;
    if (['completed', 'failed'].includes(tasks[0]?.status)) return tasks;
    await delay(50);
  }
  throw Error('Timed out waiting for the selected transfer');
}

test('desktop batch range, file import and filtered image grab use unchecked previews and selected real downloads', { timeout: 60000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-batch-sources-'));
  const hits = []; const payload = Buffer.from('FlowDM batch source verification\n'.repeat(512));
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<a href="/manual.zip">Manual</a><img src="/picture.JPG"><audio src="/sample.mp3">');
    res.writeHead(200, { 'Content-Length': payload.length, 'Content-Type': 'application/octet-stream' }).end(payload);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  const coverage = process.env.FLOWDM_COVERAGE_DIR;
  let app;
  t.after(async () => {
    if (app) await app.close();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('flowdm-batch-sources-'));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  app = await _electron.launch({
    chromiumSandbox: true, ...(executablePath ? { executablePath } : {}),
    args: executablePath ? [] : [path.resolve(__dirname, '../..')],
    env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'files'), ...(coverage ? { NODE_V8_COVERAGE: coverage } : {}) }
  });
  const page = await app.firstWindow(); page.setDefaultTimeout(5000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  if (coverage) { await page.coverage.startJSCoverage({ resetOnNavigation: false }); await page.reload(); }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(880, 620));
  await page.locator('#batch-button').click();
  assert.equal(await page.locator('#batch-range-toggle').count(), 1);
  await page.locator('#batch-range-toggle').click();
  await page.locator('#range-template').fill(origin + '/part*.bin');
  await page.locator('#range-from').fill('003'); await page.locator('#range-to').fill('7'); await page.locator('#range-step').fill('2');
  await page.locator('#range-preview').click();
  await page.locator('[data-batch-url$="007.bin"]').waitFor();
  assert.equal(await page.locator('#batch-results input:checked').count(), 0);
  assert.equal(await page.locator('#batch-results input').count(), 3);
  assert.deepEqual(hits, []);
  await page.locator('#batch-filter').fill('005');
  await page.locator('#batch-select-visible').click();
  await page.locator('#batch-submit').click();
  const tasks = await completedTasks(page);
  assert.equal(tasks.length, 1); assert.equal(tasks[0].filename, 'part005.bin');
  assert.equal(tasks[0].status, 'completed', JSON.stringify({ task: tasks[0], hits }));
  assert.deepEqual(await fs.readFile(tasks[0].path), payload);
  assert.ok(hits.every(url => url === '/part005.bin'));
  await page.locator('#batch-filter').fill('');
  await page.locator('#batch-range-toggle').click();
  await page.locator('#range-from').fill('1'); await page.locator('#range-to').fill('10000');
  await page.locator('#range-preview').click();
  await page.locator('#batch-error').waitFor();
  assert.equal(await page.locator('#batch-results input').count(), 0);
  const file = page.locator('#batch-file');
  await file.setInputFiles({ name: 'links.html', mimeType: 'text/html', buffer: Buffer.from('<a href="' + origin + '/book.pdf">Book</a><img src="' + origin + '/never"><script>fetch("/tracking")</script>') });
  await page.locator('[data-batch-url$="/book.pdf"]').waitFor();
  assert.equal(await page.locator('#batch-text').inputValue(), origin + '/book.pdf');
  assert.equal(await page.locator('#batch-results input:checked').count(), 0);
  await file.setInputFiles({ name: 'links.txt', mimeType: 'text/plain', buffer: Buffer.from(origin + '/test.zip\nbad\n' + origin + '/test.zip') });
  await page.locator('[data-batch-url$="/test.zip"]').waitFor();
  assert.match(await page.locator('#batch-message').textContent(), /1 trùng.*1 dòng lỗi/);
  await file.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from([0xff]) });
  await page.locator('#batch-error').waitFor();
  assert.equal(await page.locator('#batch-results input').count(), 0);
  assert.ok(hits.every(url => url === '/part005.bin'));
  await page.locator('[data-batch-mode="grab"]').click();
  await page.locator('#grab-seed').fill(origin + '/'); await page.locator('#grab-assets').check();
  await page.locator('#grab-include').fill('jpg,mp3'); await page.locator('#grab-exclude').fill('mp3');
  await page.locator('#grab-start').click();
  await page.locator('[data-batch-url$="/picture.JPG"]').waitFor();
  assert.equal(await page.locator('#batch-results input').count(), 1);
  assert.equal(await page.locator('#batch-results input:checked').count(), 0);
  assert.equal(await page.locator('#batch-dialog .dialog-body').evaluate(body => body.scrollWidth <= body.clientWidth + 1), true);
  assert.equal((await page.evaluate(() => window.flow.list())).data.length, 1);
  assert.ok(hits.every(url => ['/', '/part005.bin'].includes(url)));
  assert.equal(await page.locator('#grab-projects').count(), 1);
  await page.locator('#grab-projects > summary').click();
  await page.locator('#project-name').fill('Thư viện ảnh');
  await page.locator('#project-interval').fill('5');
  await page.locator('#project-save').click();
  await page.locator('#project-run:enabled').waitFor();
  const beforeProject = hits.length;
  await page.locator('#project-run').click();
  await page.locator('#project-preview:enabled').waitFor();
  assert.equal(hits.length, beforeProject + 1);
  const saved = (await page.evaluate(() => window.flow.listGrabProjects())).data;
  assert.equal(saved[0].pendingCount, 1); assert.equal(saved[0].intervalMinutes, 5);
  await page.locator('#project-preview').click();
  await page.locator('[data-batch-url$="/picture.JPG"]').waitFor();
  assert.equal(await page.locator('#batch-results input:checked').count(), 0);
  await page.locator('#project-reviewed:enabled').click();
  // The preview also disables during the save. Wait for its durable result.
  await page.locator('#project-save:enabled').waitFor();
  await page.locator('#project-preview:disabled').waitFor();
  assert.equal((await page.evaluate(() => window.flow.listGrabProjects())).data[0].pendingCount, 0);
  await page.locator('#project-interval').fill('0');
  await page.locator('#project-save').click();
  await page.locator('#project-run:enabled').waitFor();
  assert.equal((await page.evaluate(() => window.flow.listGrabProjects())).data[0].intervalMinutes, 0);
  await page.locator('#project-delete').click();
  await page.locator('#project-delete').click();
  await page.locator('#project-select option').nth(1).waitFor({ state: 'detached' });
  assert.deepEqual((await page.evaluate(() => window.flow.listGrabProjects())).data, []);
  assert.equal((await page.evaluate(() => window.flow.list())).data.length, 1);
  await page.locator('#batch-close').click();
  await page.locator('#batch-button').click();
  assert.doesNotMatch(await page.locator('#toast').textContent(), /Grab not found/);
  await page.locator('#batch-close').click();
  if (coverage) {
    const result = await page.coverage.stopJSCoverage();
    await fs.writeFile(path.join(coverage, 'coverage-batch-sources-renderer.json'), JSON.stringify({ result: result.map(({ scriptId, url, functions }) => ({ scriptId, url, functions })) }));
  }
  assert.deepEqual(errors, []);
});
