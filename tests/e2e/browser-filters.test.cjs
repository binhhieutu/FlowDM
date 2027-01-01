'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { chromium } = require('playwright');

test('unpacked extension saves filters and keeps excluded real HTTP downloads entirely in Chromium', { timeout: 60000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-filter-'));
  const extension = path.join(root, 'extension');
  const data = Buffer.alloc(128 * 1024, 7);
  const server = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<a download href="/sample.bin?session=fixture-secret">Download</a>');
    }
    if (!req.url.startsWith('/sample.bin')) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length, 'Content-Disposition': 'attachment; filename="sample.bin"' });
    res.write(data.subarray(0, 1024));
    setTimeout(() => res.end(data.subarray(1024)), 350);
  });
  let context;
  t.after(async () => {
    await context?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), os.tmpdir()); assert.match(path.basename(root), /^flowdm-filter-/);
    await fs.rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await fs.cp(path.resolve('extension'), extension, { recursive: true });
  context = await chromium.launchPersistentContext(path.join(root, 'profile'), {
    chromiumSandbox: true, channel: 'chromium', headless: true, acceptDownloads: true,
    ...(process.env.FLOWDM_BROWSER_EXECUTABLE ? { executablePath: process.env.FLOWDM_BROWSER_EXECUTABLE } : {}),
    args: ['--enable-automation', '--disable-extensions-except=' + extension, '--load-extension=' + extension]
  });
  context.setDefaultTimeout(6000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(() => {
    globalThis.actions = [];
    chrome.runtime.sendNativeMessage = () => { globalThis.actions.push('send'); };
    for (const op of ['pause', 'resume', 'cancel']) {
      const perform = chrome.downloads[op].bind(chrome.downloads);
      chrome.downloads[op] = (...args) => { globalThis.actions.push(op); return perform(...args); };
    }
  });
  const popup = await context.newPage();
  const page = await context.newPage();
  const errors = [];
  popup.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await page.bringToFront();
  await popup.goto(new URL('popup.html', worker.url()).href);
  const ui = key => popup.getByTestId(key);
  await ui('auto-capture').waitFor();
  await ui('capture-filters').locator('summary').click();
  await ui('capture-include').fill('*.ZIP, txt');
  await ui('capture-exclude').fill('Bin');
  await ui('capture-min-size').fill('500');
  await ui('capture-sites').fill('https://unwanted.test/?secret=abc');
  await ui('capture-save').click();
  await ui('capture-feedback').filter({ hasText: /tên miền/ }).waitFor();
  await ui('capture-sites').fill('*.sample.test');
  await ui('capture-save').click();
  await ui('capture-feedback').filter({ hasText: /Đã lưu/ }).waitFor();
  await page.bringToFront(); await popup.reload();
  await ui('capture-filters').locator('summary').click();
  await popup.waitForFunction(() => document.querySelector('[data-testid=capture-include]').value === 'zip txt');
  assert.equal(await ui('capture-exclude').inputValue(), 'bin');
  assert.equal(await ui('capture-min-size').inputValue(), '500');
  assert.equal(await ui('capture-sites').inputValue(), '*.sample.test');
  await ui('capture-add-site').click();
  await popup.waitForFunction(() => document.querySelector('[data-testid=capture-sites]').value.includes('127.0.0.1'));
  await ui('capture-save').click();
  await ui('capture-feedback').filter({ hasText: /Đã lưu/ }).waitFor();
  await ui('capture-snooze').selectOption('15');
  await ui('capture-pause').click();
  await ui('capture-pause').filter({ hasText: /Tiếp tục/ }).waitFor();
  assert.equal(await ui('auto-capture').isChecked(), true);
  await page.bringToFront(); await popup.reload();
  await ui('capture-pause').filter({ hasText: /Tiếp tục/ }).waitFor();
  await ui('capture-pause').click();
  await ui('capture-pause').filter({ hasText: /Tạm dừng/ }).waitFor();
  await ui('capture-filters').locator('summary').click();
  await popup.setViewportSize({ width: 360, height: 600 });
  assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.FLOWDM_FILTER_SCREENSHOT) await popup.screenshot({ path: process.env.FLOWDM_FILTER_SCREENSHOT, fullPage: true });
  await ui('collect-page-links').click();
  await ui('page-links-list').locator('.page-link').waitFor();
  assert.doesNotMatch(await ui('page-links-list').innerText(), /fixture-secret/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('a').click()]);
  assert.deepEqual(await fs.readFile(await download.path()), data);
  assert.deepEqual(await worker.evaluate(() => globalThis.actions), []);
  assert.deepEqual(errors, []);
});
