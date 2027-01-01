'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');

test('redesigned workspace preserves focus, explains empty results and fits desktop sizes', { timeout: 120000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-redesign-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  const app = await _electron.launch({ chromiumSandbox: true, ...(executablePath ? { executablePath } : {}), args: executablePath ? [] : [path.resolve(__dirname, '../..')], env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'downloads') } });
  t.after(async () => { await app.close(); await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  const page = await app.firstWindow(); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.locator('#add-button').waitFor();
  const evidence = path.resolve('test-results/redesign'); await fs.mkdir(evidence, { recursive: true });
  await t.test('empty library explains the next action', async () => {
    assert.equal(await page.locator('#empty-title').count(), 1);
    assert.match(await page.locator('#empty-title').textContent(), /Sẵn sàng/);
    assert.equal(await page.locator('#empty-add').isVisible(), true);
    await page.screenshot({ path: path.join(evidence, 'empty.png') });
  });
  const name = 'Bài giảng tiếng Việt với tên tệp rất dài để kiểm tra bố cục và thao tác tải xuống.zip';
  const add = filename => page.evaluate(async filename => window.flow.add({ url: 'http://127.0.0.1:9/' + encodeURIComponent(filename), filename, startAt: new Date(Date.now() + 86400000).toISOString(), connections: 4 }), filename);
  const first = await add(name); assert.equal(first.ok, true);
  await page.locator('[data-task]').first().waitFor();
  await t.test('keyboard row selection survives asynchronous updates', async () => {
    const row = page.locator(`[data-task="${first.data.id}"]`);
    await row.focus(); await page.keyboard.press('Enter');
    assert.equal(await row.evaluate(node => node === document.activeElement), true, 'Enter must keep row focus');
    const second = await add('Tài liệu tham khảo.pdf'); assert.equal(second.ok, true);
    await page.waitForFunction(() => document.querySelectorAll('[data-task]').length === 2);
    assert.equal(await row.evaluate(node => node === document.activeElement), true, 'Progress/list refresh must preserve focus');
    await row.getByRole('button', { name: 'Hủy', exact: true }).focus();
    const third = await add('Bản ghi bổ sung.txt'); assert.equal(third.ok, true);
    await page.waitForFunction(() => document.querySelectorAll('[data-task]').length === 3);
    assert.equal(await row.getByRole('button', { name: 'Hủy', exact: true }).evaluate(node => node === document.activeElement), true);
  });
  await t.test('search and status filters have distinct recoverable empty states', async () => {
    await page.locator('#search').fill('   ');
    assert.equal(await page.locator('[data-task]').count(), 3, 'whitespace-only search behaves as empty');
    await page.locator('#search').fill('không-tồn-tại');
    assert.equal(await page.locator('#empty-title').count(), 1);
    assert.equal(await page.locator('#empty-title').textContent(), 'Không tìm thấy tệp');
    assert.equal(await page.locator('#empty-add').isVisible(), false);
    await page.locator('#empty-reset').click();
    assert.equal(await page.locator('[data-task]').count(), 3);
    await page.locator('[data-filter="paused"]').click();
    assert.match(await page.locator('#empty-title').textContent(), /tạm dừng/);
    await page.locator('#empty-reset').click();
    assert.equal(await page.locator('[data-task]').count(), 3);
  });
  await t.test('inspector adapts and dialogs remain reachable at minimum size', async () => {
    await page.locator('#search').fill('');
    await page.locator('[data-filter="all"]').click();
    await page.locator('[data-task]').first().click();
    for (const [width, height] of [[1440, 900], [1220, 820], [880, 620]]) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [width, height]);
      await page.waitForFunction(width => window.outerWidth === width, width);
      const library = await page.locator('.library').boundingBox(); const detail = await page.locator('#details').boundingBox();
      assert.ok(detail, 'selected task has an inspector');
      assert.ok(detail.y >= library.y + library.height - 1, 'approved desktop inspector stays below library');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `no page overflow at ${width}`);
      await page.screenshot({ path: path.join(evidence, `library-${width}.png`), fullPage: true });
    }
    await page.locator('#add-button').click();
    assert.equal(await page.locator('#url').evaluate(node => node === document.activeElement), true);
    await page.locator('#submit-download').scrollIntoViewIfNeeded();
    assert.equal(await page.locator('#submit-download').isVisible(), true);
    await page.screenshot({ path: path.join(evidence, 'add-880.png') });
    await page.keyboard.press('Escape'); assert.equal(await page.locator('#add-dialog').isVisible(), false);
    await page.locator('#settings-button').click();
    await page.locator('#settings-save').scrollIntoViewIfNeeded();
    assert.equal(await page.locator('#settings-save').isVisible(), true);
    await page.screenshot({ path: path.join(evidence, 'settings-880.png') });
    await page.keyboard.press('Escape'); assert.equal(await page.locator('#settings-dialog').isVisible(), false);
  });
  assert.deepEqual(errors, []);
});
