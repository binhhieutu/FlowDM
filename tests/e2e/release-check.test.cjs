'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { _electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

test('desktop release check is opt-in, blocked under proxy, weekly after restart and leaves downloads empty', { timeout: 50000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-releases-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  const coverage = process.env.FLOWDM_COVERAGE_DIR;
  const errors = [];
  let app;
  async function saveCoverage(page, name) {
    if (!coverage) return;
    const raw = await page.coverage.stopJSCoverage();
    const result = raw.map(({ scriptId, url, functions }) => ({ scriptId, url, functions }));
    await fs.writeFile(path.join(coverage, 'coverage-release-check-' + name + '.json'), JSON.stringify({ result }));
  }
  async function reload(page, name) {
    await saveCoverage(page, name);
    if (coverage) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await page.reload();
  }
  async function launch() {
    app = await _electron.launch({
      ...(executablePath ? { executablePath } : {}), chromiumSandbox: true,
      args: executablePath ? [] : ['.'],
      env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'files'),
        ...(coverage ? { NODE_V8_COVERAGE: coverage } : {}) }
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => errors.push(error.message));
    if (coverage) {
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
      await page.reload();
    }
    await page.locator('#update-button').click();
    await page.locator('#release-check').waitFor();
    return page;
  }
  t.after(async () => {
    await app?.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const page = await launch();
  assert.equal(await page.locator('#release-weekly').isChecked(), false);
  const configured = await page.evaluate(() => window.flow.configure({ proxy: { type: 'http', host: '127.0.0.1', port: 9 } }));
  assert.equal(configured.ok, true, configured.error);
  await page.locator('#release-check').click();
  await page.locator('#release-result').filter({ hasText: /proxy/ }).waitFor();
  await app.evaluate(({ ipcMain }) => {
    globalThis.checkCount = 0;
    ipcMain.removeHandler('flow:checkRelease');
    ipcMain.handle('flow:checkRelease', () => {
      globalThis.checkCount += 1;
      if (globalThis.reply) return globalThis.reply;
      return { ok: true, data: { latestVersion: '9.9.9', newer: true } };
    });
  });
  await page.locator('#release-weekly').check();
  await page.locator('#release-result').filter({ hasText: /9\.9\.9/ }).waitFor();
  assert.equal(await app.evaluate(() => globalThis.checkCount), 1);
  await reload(page, 'manual');
  await page.locator('#update-button').click();
  await page.locator('#release-weekly').waitFor();
  assert.equal(await page.locator('#release-weekly').isChecked(), true);
  assert.equal(await app.evaluate(() => globalThis.checkCount), 1);
  await page.evaluate(() => localStorage.setItem('flowdm.release.lastAttempt', String(Date.now() - 8 * 86400000)));
  await reload(page, 'recent');
  await page.locator('#update-button').click();
  await page.locator('#release-result').filter({ hasText: /9\.9\.9/ }).waitFor();
  assert.equal(await app.evaluate(() => globalThis.checkCount), 2);
  const manual = async (latestVersion, text) => {
    await app.evaluate((_e, latestVersion) => {
      globalThis.reply = { ok: true, data: { latestVersion, newer: false } };
    }, latestVersion);
    await page.locator('#release-check').click();
    await page.locator('#release-result').filter({ hasText: text }).waitFor();
  };
  await manual('0.16.0', /Chưa có bản mới/);
  await manual(null, /Không tìm thấy/);
  await app.evaluate(({ ipcMain }) => ipcMain.removeHandler('flow:checkRelease'));
  await page.locator('#release-check').click();
  await page.locator('#release-result').filter({ hasText: /Không kiểm tra được/ }).waitFor();
  await fs.mkdir('test-results', { recursive: true });
  await saveCoverage(page, 'due');
  await app.close();
  app = null;
  const reopened = await launch();
  assert.equal(await reopened.locator('#release-weekly').isChecked(), true);
  await reopened.locator('#release-weekly').uncheck();
  await reopened.locator('#update-dialog').screenshot({ path: 'test-results/release-check.png' });
  await reload(reopened, 'restart');
  assert.equal(await reopened.locator('#release-weekly').isChecked(), false);
  await reopened.locator('#update-button').click();
  await reopened.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === 'flowdm.release.weekly') throw new Error('Storage unavailable');
      return original.call(this, name, value);
    };
  });
  await reopened.locator('#release-weekly').click();
  await reopened.locator('#release-result').filter({ hasText: /Không lưu được/ }).waitFor();
  assert.equal(await reopened.locator('#release-weekly').isDisabled(), true);
  await saveCoverage(reopened, 'storage');
  assert.deepEqual((await reopened.evaluate(() => window.flow.list())).data, []);
  assert.deepEqual(errors, []);
});

test('public GitHub release API returns a stable version or no published release in the real desktop', {
  skip: process.env.FLOWDM_LIVE_RELEASE_CHECK !== '1', timeout: 30000
}, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-live-release-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  let app;
  t.after(async () => {
    await app?.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  app = await _electron.launch({
    ...(executablePath ? { executablePath } : {}), chromiumSandbox: true, args: executablePath ? [] : ['.'],
    env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'files') }
  });
  const page = await app.firstWindow();
  await page.locator('#update-button').click();
  await page.locator('#release-check').click();
  await page.locator('#release-check:enabled').waitFor({ timeout: 15000 });
  const result = await page.locator('#release-result').innerText();
  assert.match(result, /^(Đã có FlowDM|Chưa có bản mới|Không tìm thấy bản phát hành)/);
  assert.deepEqual((await page.evaluate(() => window.flow.list())).data, []);
  await fs.mkdir('test-results', { recursive: true });
  await page.locator('#update-dialog').screenshot({ path: 'test-results/release-check-live.png' });
  t.diagnostic(result);
});
