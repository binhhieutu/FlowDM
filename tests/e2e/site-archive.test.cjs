'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { _electron } = require('playwright');

test('archive website assets from a real HTTP crawl and navigate relocated pages offline with scripts disabled', { timeout: 50000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-archive-ui-'));
  const icon = await fs.readFile(path.resolve('assets/icon.png'));
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    if (req.url === '/app.js') return res.writeHead(200, { 'Content-Type': 'application/javascript' }).end('document.title="Never run";fetch("/private")');
    if (req.url === '/theme.css') return res.writeHead(200, { 'Content-Type': 'text/css' }).end(
      '.heading { color:#2765a8; font-size:30px } a { color: #1753af } .brand { background-image: url(/logo.png); padding:12px }');
    if (req.url === '/logo.png') return res.writeHead(200, { 'Content-Type': 'image/png' }).end(icon);
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<title>FlowDM</title><link rel="stylesheet" href="/theme.css"><script src="/app.js"></script>' +
      '<main><img width="78" src="/logo.png" alt="FlowDM" onload="document.title=\'Never run\'">' +
      (req.url === '/' ? '<h1 class="heading">Tài liệu FlowDM</h1><p>Đọc lại nội dung khi không có kết nối mạng.</p><a href="/chapter#part">Chương tiếp theo</a>' :
        '<h1 id="part">Chương hai</h1><em class="brand">Đọc tiếp</em><a href="/">Trang đầu</a>') +
      '<img src="https://tracker.invalid/pixel"><iframe src="/secret"></iframe></main>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  const coverage = process.env.FLOWDM_COVERAGE_DIR;
  let app;
  t.after(async () => {
    await app?.close();
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  app = await _electron.launch({
    ...(executablePath ? { executablePath } : {}), chromiumSandbox: true, args: executablePath ? [] : ['.'],
    env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'files'),
      ...(coverage ? { NODE_V8_COVERAGE: coverage } : {}) }
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (coverage) { await page.coverage.startJSCoverage({ resetOnNavigation: false }); await page.reload(); }
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, root);
  await page.locator('#grabber-button').click();
  assert.equal(await page.locator('#grab-archive').isDisabled(), true);
  assert.equal(await page.locator('#grab-scripts').isChecked(), false);
  await page.locator('#grab-seed').fill(origin);
  await page.locator('#grab-start').click();
  await page.locator('#grab-archive:enabled').waitFor();
  assert.deepEqual(hits, ['/', '/chapter']);
  await page.locator('#grab-scripts').check();
  await page.locator('#grab-archive').click();
  await page.locator('#grab-status').filter({ hasText: /index\.html/ }).waitFor();
  assert.equal(await page.locator('#grab-offline').isEnabled(), true);
  assert.equal(await page.locator('#grab-scripts').isChecked(), false);
  assert.deepEqual((await page.evaluate(() => window.flow.list())).data, []);
  assert.deepEqual([...hits].sort(), ['/', '/app.js', '/chapter', '/logo.png', '/theme.css']);
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  await fs.mkdir('test-results', { recursive: true });
  await page.locator('#batch-dialog').screenshot({ path: 'test-results/site-archive-save.png' });
  const first = (await fs.readdir(root)).find(name => name.startsWith('FlowDM-site-'));
  const moved = path.join(root, 'Trang ngoại tuyến');
  await fs.rename(path.join(root, first), moved);
  if (coverage) {
    const raw = await page.coverage.stopJSCoverage();
    const result = raw.map(({ scriptId, url, functions }) => ({ scriptId, url, functions }));
    await fs.writeFile(path.join(coverage, 'coverage-site-archive-renderer.json'), JSON.stringify({ result }));
  }
  const ready = app.waitForEvent('window', { timeout: 8000 });
  await app.evaluate(async ({ BrowserWindow }, url) => {
    globalThis.archive = new BrowserWindow({ width: 920, height: 720, show: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'archive-test' } });
    globalThis.traffic = [];
    globalThis.archive.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      globalThis.traffic.push(details.url); callback({ cancel: true });
    });
    await globalThis.archive.loadURL(url);
  }, pathToFileURL(path.join(moved, 'index.html')).href);
  const reader = await ready;
  reader.setDefaultTimeout(5000);
  assert.equal(await reader.locator('.heading').evaluate(n => getComputedStyle(n).color), 'rgb(39, 101, 168)');
  assert.equal(await reader.locator('img').evaluate(n => n.naturalWidth), 256);
  assert.equal(await reader.locator('script,iframe,form,img[onload]').count(), 0);
  assert.doesNotMatch(await reader.title(), /Never run/);
  await reader.screenshot({ path: 'test-results/site-archive-open.png', timeout: 12000 });
  await reader.getByRole('link', { name: 'Chương tiếp theo', exact: true }).click();
  await reader.waitForURL(/page-2\.html#part$/);
  assert.match(await reader.locator('.brand').evaluate(n => getComputedStyle(n).backgroundImage), /image-1\.png/);
  await reader.getByRole('link', { name: 'Trang đầu', exact: true }).click();
  await reader.waitForURL(/index\.html$/);
  await reader.locator('a[href="source-1.html"]').click();
  await reader.waitForURL(/source-1\.html$/);
  assert.match(await reader.locator('pre').textContent(), /Never run/);
  assert.equal(await reader.locator('script').count(), 0);
  assert.deepEqual(await app.evaluate(() => globalThis.traffic), []);
  assert.deepEqual(errors, []);
});
