'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const http = require('node:http');
const { _electron } = require('playwright');

test('desktop manual Site Grabber saves an offline book and local navigation works with no network or file overwrite', { timeout: 45000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-reader-ui-'));
  const target = path.join(root, 'Đọc.html');
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const copy = req.url === '/' ? '<h1>Tài liệu FlowDM</h1><p>Chương đầu</p><a href="/p2">Đến chương hai</a>' :
      '<h2>Chương hai</h2><ul><li>Ví dụ</li></ul><a href="/">Về chương đầu</a>';
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(copy + '<img src="/never.png"><script>fetch("/never")</script><a href="https://example.invalid">Web</a>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let app;
  t.after(async () => {
    await app?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  const coverage = process.env.FLOWDM_COVERAGE_DIR;
  app = await _electron.launch({
    ...(executablePath ? { executablePath } : {}), chromiumSandbox: true, args: executablePath ? [] : ['.'],
    env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'files'),
      ...(coverage ? { NODE_V8_COVERAGE: coverage } : {}) }
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (coverage) { await page.coverage.startJSCoverage({ resetOnNavigation: false }); await page.reload(); }
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, target);
  await page.locator('#grabber-button').click();
  const save = page.locator('#grab-offline');
  assert.equal(await save.isDisabled(), true);
  await page.locator('#grab-seed').fill(origin);
  await page.locator('#grab-start').click();
  await page.locator('#grab-offline:enabled').waitFor();
  await save.click();
  await page.locator('#grab-status').filter({ hasText: /Đã lưu 2 trang/ }).waitFor();
  const initial = await fs.readFile(target, 'utf8');
  await fs.mkdir('test-results', { recursive: true });
  await page.locator('#batch-dialog').screenshot({ path: 'test-results/offline-reader-saved.png' });
  await save.click();
  await page.locator('#batch-error').filter({ hasText: /tồn tại/ }).waitFor();
  assert.equal(await fs.readFile(target, 'utf8'), initial);
  await page.locator('#grab-seed').fill(origin + '/p2');
  assert.equal(await save.isDisabled(), true);
  await page.locator('#batch-import-tab').click();
  await page.locator('#batch-text').fill(origin + '/example.zip');
  await page.locator('#batch-grab-tab').click();
  assert.equal(await save.isDisabled(), true);
  assert.deepEqual((await page.evaluate(() => window.flow.list())).data, []);
  if (coverage) {
    const raw = await page.coverage.stopJSCoverage();
    const result = raw.map(({ scriptId, url, functions }) => ({ scriptId, url, functions }));
    await fs.writeFile(path.join(coverage, 'coverage-offline-reader-renderer.json'), JSON.stringify({ result }));
  }
  const ready = app.waitForEvent('window', { timeout: 8000 });
  await app.evaluate(async ({ BrowserWindow }, url) => {
    globalThis.readerWindow = new BrowserWindow({ width: 920, height: 720, show: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'offline-test' } });
    globalThis.readerRequests = [];
    globalThis.readerWindow.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      globalThis.readerRequests.push(details.url); callback({ cancel: true });
    });
    await globalThis.readerWindow.loadURL(url);
  }, pathToFileURL(target).href);
  const reader = await ready;
  reader.setDefaultTimeout(4000);
  await reader.getByRole('link', { name: 'Đến chương hai', exact: true }).click();
  assert.match(reader.url(), /#page-2$/);
  await reader.getByRole('link', { name: 'Về chương đầu', exact: true }).click();
  assert.match(reader.url(), /#page-1$/);
  assert.equal(await reader.locator('script,img,iframe,form,a:not([href^="#"])').count(), 0);
  await reader.screenshot({ path: 'test-results/offline-reader.png', timeout: 15000 });
  assert.deepEqual(hits, ['/', '/p2']);
  assert.deepEqual(await app.evaluate(() => globalThis.readerRequests), []);
  assert.deepEqual(errors, []);
});
