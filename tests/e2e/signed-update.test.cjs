'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { _electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

test('signed download stays disabled without trust, then a simulated trusted release honors manual and weekly consent', { timeout: 50000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-update-ui-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  const coverage = process.env.FLOWDM_COVERAGE_DIR;
  const errors = [];
  let app;
  t.after(async () => {
    await app?.close();
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  app = await _electron.launch({ ...(executablePath ? { executablePath } : {}), chromiumSandbox: true,
    args: executablePath ? [] : ['.'], env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'),
      FLOWDM_DOWNLOAD_DIR: path.join(root, 'files'), ...(coverage ? { NODE_V8_COVERAGE: coverage } : {}) } });
  const page = await app.firstWindow();
  page.setDefaultTimeout(4000);
  page.on('pageerror', error => errors.push(error.message));
  if (coverage) { await page.coverage.startJSCoverage({ resetOnNavigation: false }); await page.reload(); }
  await page.locator('#update-button').click();
  await page.locator('#release-trust').filter({ hasText: /khóa/ }).waitFor();
  assert.equal(await page.locator('#release-stage').isDisabled(), true);
  assert.equal((await page.evaluate(() => window.flow.stageUpdate())).ok, false);
  await fs.mkdir('test-results', { recursive: true });
  await page.locator('#update-dialog').screenshot({ path: 'test-results/signed-update.png' });
  await app.evaluate(({ ipcMain }) => {
    globalThis.staged = 0;
    for (const [channel, reply] of [
      ['updateInfo', () => ({ signedEndpointConfigured: true, currentVersion: '0.17.0', message: 'Test' })],
      ['checkRelease', () => ({ newer: true, latestVersion: '0.18.0' })],
      ['stageUpdate', () => { globalThis.staged++; return { version: '0.18.0', path: '/tmp/test-file' }; }]
    ]) {
      ipcMain.removeHandler('flow:' + channel);
      ipcMain.handle('flow:' + channel, () => ({ ok: true, data: reply() }));
    }
  });
  await page.reload();
  await page.locator('#update-button').click();
  await page.locator('#release-stage:enabled').waitFor();
  assert.equal(await page.locator('#release-stage').isChecked(), false);
  await page.locator('#release-check').click();
  await page.locator('#release-result').filter({ hasText: /0\.18\.0/ }).waitFor();
  assert.equal(await app.evaluate(() => globalThis.staged), 0);
  await page.locator('#release-stage').check();
  await page.locator('#release-check').click();
  await page.locator('#release-result').filter({ hasText: /test-file/ }).waitFor();
  assert.equal(await app.evaluate(() => globalThis.staged), 1);
  await page.locator('#release-weekly').check();
  await page.locator('#release-check:enabled').waitFor();
  const count = await app.evaluate(() => globalThis.staged);
  await page.evaluate(() => localStorage.setItem('flowdm.release.lastAttempt', '1'));
  await page.reload();
  await page.locator('#update-button').click();
  await page.locator('#release-result').filter({ hasText: /test-file/ }).waitFor();
  assert.equal(await app.evaluate(() => globalThis.staged), count + 1);
  assert.deepEqual(errors, []);
  if (coverage) {
    const raw = await page.coverage.stopJSCoverage();
    const result = raw.map(({ scriptId, url, functions }) => ({ scriptId, url, functions }));
    await fs.writeFile(path.join(coverage, 'coverage-signed-update-renderer.json'), JSON.stringify({ result }));
  }
});
