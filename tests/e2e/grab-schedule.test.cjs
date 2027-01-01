'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron } = require('playwright');

test('a due Grabber project runs after a real app restart and stages one unchecked link without fetching it', { timeout: 55000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-grab-restart-'));
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<a href="/new.bin">New</a><a href="/new.bin#duplicate">Duplicate</a><a href="/private.bin?token=secret">Transient</a>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const seed = 'http://127.0.0.1:' + server.address().port + '/';
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  let app;
  async function launch() {
    app = await _electron.launch({
      chromiumSandbox: true, ...(executablePath ? { executablePath } : {}), args: executablePath ? [] : [path.resolve(__dirname, '../..')],
      env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'files') }
    });
    const page = await app.firstWindow(); page.setDefaultTimeout(5000);
    await page.locator('#grabber-button').waitFor(); return page;
  }
  t.after(async () => {
    if (app) await app.close();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('flowdm-grab-restart-'));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  let page = await launch();
  const saved = await page.evaluate(seed => window.flow.saveGrabProject({ name: 'Tài liệu', seed, include: 'bin', intervalMinutes: 5 }), seed);
  assert.equal(saved.ok, true);
  assert.deepEqual(hits, []);
  await app.close(); app = null;
  // Simulate elapsed time while the application was closed. The scan itself
  // is performed by the real scheduler, network stack and HTML parser.
  const file = path.join(root, 'state', 'grab-projects.json');
  const stored = JSON.parse(await fs.readFile(file, 'utf8'));
  await fs.writeFile(file, JSON.stringify({ ...stored, projects: stored.projects.map(p => ({ ...p, nextAt: Date.now() - 1000 })) }));
  page = await launch();
  await page.locator('#grabber-button').click();
  await page.locator('#grab-projects > summary').click();
  await page.locator('#project-select').selectOption(saved.data.id);
  const expires = Date.now() + 23000;
  while (Date.now() < expires && await page.locator('#project-preview').isDisabled()) await delay(160);
  assert.equal(await page.locator('#project-preview').isEnabled(), true);
  await page.locator('#project-preview').click();
  await page.locator('[data-batch-url$="/new.bin"]').waitFor();
  assert.equal(await page.locator('#batch-results input').count(), 1);
  assert.equal(await page.locator('#batch-results input:checked').count(), 0);
  assert.deepEqual(hits, ['/']);
  assert.doesNotMatch(await fs.readFile(file, 'utf8'), /token|secret/);
  assert.deepEqual((await page.evaluate(() => window.flow.list())).data, []);
});
