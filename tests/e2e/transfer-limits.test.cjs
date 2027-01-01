'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { _electron } = require('playwright');

test('desktop persists global/site limits and applies a custom category to new jobs', { timeout: 45000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-desktop-limits-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  let app;
  async function launch() {
    app = await _electron.launch({ chromiumSandbox: true, ...(executablePath ? { executablePath } : {}),
      args: executablePath ? [] : [path.resolve(__dirname, '../..')], env: { ...env,
        FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'downloads') } });
    const page = await app.firstWindow(); page.setDefaultTimeout(5000);
    if (process.env.FLOWDM_COVERAGE_DIR) { await page.coverage.startJSCoverage({ resetOnNavigation: false }); await page.reload(); }
    await page.locator('#settings-button').click();
    await page.waitForFunction(() => document.getElementById('settings-category-root').value !== '');
    return page;
  }
  async function saveCoverage(page, name) {
    if (!process.env.FLOWDM_COVERAGE_DIR) return;
    const result = await page.coverage.stopJSCoverage();
    await fs.writeFile(path.join(process.env.FLOWDM_COVERAGE_DIR, 'coverage-limits-' + name + '.json'),
      JSON.stringify({ result: result.map(({ scriptId, url, functions }) => ({ scriptId, url, functions })) }));
  }
  t.after(async () => {
    await app?.close();
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('flowdm-desktop-limits-'));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const page = await launch();
  await page.locator('#settings-max-concurrent').fill('5');
  await page.locator('#settings-max-per-host').fill('2');
  await page.locator('#settings-total-speed').fill('700');
  await page.locator('#settings-quota-mib').fill('500');
  await page.locator('#settings-quota-hours').fill('3');
  const caps = { http: '400', ftp: '200', hls: '300', external: '350' };
  for (const [key, value] of Object.entries(caps)) {
    const input = page.locator('#settings-quota-' + key);
    assert.equal(await input.inputValue(), '0');
    await input.fill(value);
  }
  await page.locator('#settings-add-site').click();
  await page.locator('[data-limit-host]').fill('invalid/path');
  await page.locator('[data-limit-connections]').fill('3');
  await page.locator('[data-settings-tab="category"]').click();
  await page.locator('#settings-save').click();
  await page.locator('#settings-error').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-settings-tab="general"]').getAttribute('aria-selected'), 'true');
  await page.locator('[data-limit-host]').fill('school.example');
  await page.locator('[data-settings-tab="category"]').click();
  await page.locator('#settings-category').check();
  await page.locator('#settings-add-category').click();
  await page.locator('[data-category-name]').fill('Bài giảng');
  await page.locator('[data-category-extensions]').fill('docx, .PDF');
  await page.locator('[data-category-host]').fill('school.example');
  await page.locator('[data-category-directory]').fill(path.join(root, 'school'));
  await page.locator('#settings-save').click();
  await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
  await saveCoverage(page, 'saved');
  await app.close();
  const next = await launch();
  assert.equal(await next.locator('#settings-max-concurrent').inputValue(), '5');
  assert.equal(await next.locator('#settings-max-per-host').inputValue(), '2');
  assert.equal(await next.locator('#settings-total-speed').inputValue(), '700');
  assert.equal(await next.locator('#settings-quota-mib').inputValue(), '500');
  assert.equal(await next.locator('#settings-quota-hours').inputValue(), '3');
  for (const [key, value] of Object.entries(caps)) assert.equal(await next.locator('#settings-quota-' + key).inputValue(), value);
  assert.match(await next.locator('#settings-quota-usage').textContent(), /DASH.*YouTube/);
  assert.equal(await next.locator('[data-limit-host]').inputValue(), 'school.example');
  assert.equal(await next.locator('[data-limit-connections]').inputValue(), '3');
  await next.locator('[data-settings-tab="category"]').click();
  assert.equal(await next.locator('[data-category-name]').inputValue(), 'Bài giảng');
  await next.locator('#settings-close').click();
  const added = await next.evaluate(() => window.flow.add({ url: 'https://school.example/file.pdf', startAt: Date.now() + 86400000 }));
  assert.equal(added.ok, true);
  // macOS exposes the same temporary directory via /var and /private/var.
  assert.equal(added.data.path, path.join(await fs.realpath(root), 'school', 'file.pdf'));
  await next.locator('#settings-button').click(); await next.locator('[data-settings-tab="category"]').click();
  await next.locator('[data-remove-category]').click(); await next.locator('[data-settings-tab="general"]').click();
  await next.locator('[data-remove-site]').click(); await next.locator('#settings-save').click();
  await next.locator('#settings-dialog').waitFor({ state: 'hidden' });
  const settings = await next.evaluate(async () => (await window.flow.preferences()).data.settings);
  assert.deepEqual(settings.limits.sites, []); assert.deepEqual(settings.categories.rules, []);
  await saveCoverage(next, 'restored');
});
