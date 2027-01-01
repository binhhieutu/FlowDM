'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { _electron } = require('playwright');
test('approved desktop shell preserves selection, native commands, settings drafts and compact dialogs', { timeout: 90000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-desktop-shell-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  const app = await _electron.launch({ chromiumSandbox: true, ...(executablePath ? { executablePath } : {}), args: executablePath ? [] : [path.resolve(__dirname, '../..')], env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'downloads'), ...(process.env.FLOWDM_COVERAGE_DIR ? { NODE_V8_COVERAGE: process.env.FLOWDM_COVERAGE_DIR } : {}) } });
  t.after(async () => { await app.close(); await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const page = await app.firstWindow(); page.setDefaultTimeout(8000);
  if (process.env.FLOWDM_COVERAGE_DIR) { await page.coverage.startJSCoverage({ resetOnNavigation: false }); await page.reload(); }
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.locator('#add-button').waitFor();
  await t.test('native menu opens the real add dialog', async () => {
    const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map(item => item.label));
    assert.ok(labels?.includes('Tệp'));
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('add-link').click());
    await page.locator('#add-dialog').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#url').evaluate(node => node === document.activeElement), true);
    await page.keyboard.press('Escape');
  });
  const add = await page.evaluate(() => window.flow.add({ url: 'http://127.0.0.1:9/movie.MP4', filename: 'Bài giảng.MP4', startAt: new Date(Date.now() + 86400000).toISOString() }));
  assert.equal(add.ok, true);
  await page.locator('[data-task]').waitFor();
  await t.test('dense rows have typed icons and selection commands cannot target hidden tasks', async () => {
    const row = page.locator('[data-task]').first();
    assert.ok((await row.boundingBox()).height <= 38, 'one compact row per task');
    assert.equal(await row.locator('[data-file-kind="video"] svg').count(), 1);
    await row.click(); await page.locator('#selected-pause').click();
    await row.getByText('Tạm dừng', { exact: true }).waitFor();
    await page.locator('#search').fill('không có');
    assert.equal(await page.locator('#selected-resume').isDisabled(), true);
    assert.equal(await page.locator('#selected-cancel').isDisabled(), true);
    await page.locator('#empty-reset').click();
    await row.click(); await page.locator('#selected-resume').click();
    await page.waitForFunction(async () => (await window.flow.list()).data[0].status !== 'paused');
    await page.locator('#inspector-source-tab').click();
    assert.equal(await page.locator('#inspector-source').isVisible(), true);
  });
  await t.test('settings sections retain drafts and expose invalid hidden fields', async () => {
    await page.locator('#settings-button').click();
    await page.locator('[data-settings-tab="category"]').click();
    await page.locator('#settings-category-root').fill(path.join(root, 'sorted'));
    await page.locator('[data-settings-tab="scan"]').click();
    await page.locator('#settings-scanner-args').fill('not-json');
    await page.locator('[data-settings-tab="general"]').click();
    await page.locator('#settings-save').click();
    assert.equal(await page.locator('[data-settings-tab="scan"]').getAttribute('aria-selected'), 'true');
    await page.locator('#settings-scanner-args').fill('[]');
    await page.locator('[data-settings-tab="category"]').click();
    assert.equal(await page.locator('#settings-category-root').inputValue(), path.join(root, 'sorted'));
    await page.locator('#settings-close').click();
  });
  await t.test('SVG clicks disable the browser button during an asynchronous operation', async () => {
    await app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('flow:browserExport'); ipcMain.handle('flow:browserExport', async () => { await new Promise(resolve => setTimeout(resolve, 300)); return { ok: true, data: 'fixture-directory' }; }); });
    await page.locator('#browser-button').click();
    await page.locator('#browser-export svg').click();
    assert.equal(await page.locator('#browser-export').isDisabled(), true);
    await page.waitForFunction(() => !document.getElementById('browser-export').disabled);
    await page.locator('#browser-close').click();
  });
  await t.test('bulk import and Site Grabber share selection and destination controls', async () => {
    await page.locator('#batch-button').click();
    await page.locator('[data-batch-mode="grab"]').click();
    assert.equal(await page.locator('#grab-seed').isVisible(), true);
    assert.equal(await page.locator('#batch-text').isVisible(), false);
    assert.equal(await page.locator('#batch-directory').isVisible(), true);
    await page.locator('[data-batch-mode="import"]').click();
    assert.equal(await page.locator('#batch-text').isVisible(), true);
    await page.locator('#batch-close').click();
  });
  await t.test('native dialog footer cancel discards session proxy drafts', async () => {
    await page.locator('#settings-button').click();
    await page.locator('[data-settings-tab="proxy"]').click();
    await page.locator('#settings-proxy-password').fill('fixture-draft');
    const cancel = page.locator('#settings-dialog .dialog-footer').getByRole('button', { name: 'Hủy', exact: true });
    assert.equal(await cancel.count(), 1);
    await cancel.click();
    assert.equal(await page.locator('#settings-dialog').isVisible(), false);
    assert.equal(await page.locator('#settings-proxy-password').inputValue(), '');
  });
  if (process.env.FLOWDM_COVERAGE_DIR) {
    const result = await page.coverage.stopJSCoverage();
    await fs.writeFile(path.join(process.env.FLOWDM_COVERAGE_DIR, 'coverage-desktop-shell-renderer.json'), JSON.stringify({ result: result.map(({ scriptId, url, functions }) => ({ scriptId, url, functions })) }));
  }
  assert.deepEqual(errors, []);
});
