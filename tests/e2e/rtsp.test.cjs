'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');
const { rtspFixture } = require('../helpers/rtsp-fixture.cjs');

test('desktop RTSP manual capture publishes one MKV and cancellation cleans up without storing a URL', { timeout: 45000 }, async t => {
  const camera = await rtspFixture(t);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-desktop-rtsp-'));
  const downloads = path.join(root, 'downloads'), data = path.join(root, 'state');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  let app;
  t.after(async () => {
    await app?.close();
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('flowdm-desktop-rtsp-'));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  app = await _electron.launch({ chromiumSandbox: true, ...(executablePath ? { executablePath } : {}),
    args: executablePath ? [] : [path.resolve(__dirname, '../..')], env: { ...env, FLOWDM_DATA_DIR: data, FLOWDM_DOWNLOAD_DIR: downloads } });
  const page = await app.firstWindow();
  page.setDefaultTimeout(6000);
  await page.locator('#add-button').click();
  await page.locator('#url').fill(camera.url);
  await page.locator('#rtsp-open').click();
  assert.equal(await page.locator('#rtsp-url').inputValue(), camera.url);
  await page.locator('#rtsp-seconds').fill('2');
  await page.locator('#rtsp-record').click();
  await page.waitForFunction(() => document.querySelector('#rtsp-status')?.textContent.includes('.mkv'), null, { timeout: 20000 });
  const names = await fs.readdir(downloads);
  assert.equal(names.length, 1); assert.match(names[0], /\.mkv$/);
  await page.locator('#rtsp-seconds').fill('60');
  await page.locator('#rtsp-record').click();
  const until = Date.now() + 5000;
  while (camera.requests.filter(r => r === 'PLAY').length < 2 && Date.now() < until)
    await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(camera.requests.filter(r => r === 'PLAY').length, 2);
  await page.locator('#rtsp-cancel').click();
  await page.waitForFunction(() => document.querySelector('#rtsp-status')?.textContent.includes('hủy'));
  await page.locator('#rtsp-close').click();
  assert.deepEqual(await fs.readdir(downloads), names);
  assert.equal((await page.evaluate(() => window.flow.list())).data.length, 0);
  await app.close(); app = null;
  assert.ok(!(await fs.readFile(path.join(data, 'downloads.json'), 'utf8')).includes(camera.url));
});
