'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { _electron } = require('playwright');

test('native menu opens file sync, checks a real HTTP file, edits and removes a persisted schedule', { timeout: 55000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-sync-ui-'));
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.headers);
    if (req.headers['if-none-match'] === '"edition-1"') return res.writeHead(304).end();
    res.setHeader('ETag', '"edition-1"');
    res.end('edition-1');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/daily.zip';
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const executablePath = process.env.FLOWDM_EXECUTABLE;
  const coverage = process.env.FLOWDM_COVERAGE_DIR;
  let app;
  async function launch() {
    app = await _electron.launch({
      chromiumSandbox: true, ...(executablePath ? { executablePath } : {}), args: executablePath ? [] : [path.resolve(__dirname, '../..')],
      env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: path.join(root, 'files'),
        ...(coverage ? { NODE_V8_COVERAGE: coverage } : {}) }
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(6000);
    if (coverage) { await page.coverage.startJSCoverage({ resetOnNavigation:false }); await page.reload(); }
    await page.locator('#sync-dialog').waitFor({ state:'attached' });
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('file-sync').click());
    await page.locator('#sync-save:enabled').waitFor();
    return page;
  }
  async function stop(page, index) {
    if (coverage) {
      const result = await page.coverage.stopJSCoverage();
      await fs.writeFile(path.join(coverage,'coverage-sync-renderer-'+index+'.json'),JSON.stringify({
        result:result.map(({scriptId,url,functions})=>({scriptId,url,functions}))
      }));
    }
    await app.close(); app = null;
  }
  t.after(async () => {
    if (app) await app.close();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('flowdm-sync-ui-'));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  let page = await launch();
  assert.equal(await page.locator('#sync-enabled').isChecked(),false);
  await page.locator('#sync-name').fill('Hồ sơ tuần');
  await page.locator('#sync-url').fill(url+'?token=secret');
  await page.locator('#sync-save').click();
  await page.locator('#sync-error').waitFor();
  assert.doesNotMatch(await page.locator('#sync-error').textContent(),/secret/);
  await page.locator('#sync-url').fill(url);
  await page.locator('#sync-enabled').check();
  await page.locator('#sync-save').click();
  await page.locator('#sync-run:enabled').waitFor();
  const id = await page.locator('#sync-watch').inputValue();
  assert.ok(id); assert.equal(hits.length,0);
  await page.locator('#sync-run').click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-task]')].some(row => row.textContent.includes('Hoàn tất')));
  const [task] = await page.evaluate(async () => (await window.flow.list()).data);
  assert.equal(task.status,'completed');
  assert.equal(await fs.readFile(task.path,'utf8'),'edition-1');
  await page.locator('#sync-run').click();
  await page.locator('#sync-status').filter({ hasText:'chưa thay đổi' }).waitFor();
  assert.equal(hits.at(-1)['if-none-match'],'"edition-1"');
  assert.equal((await page.evaluate(async () => (await window.flow.list()).data)).length,1);
  if (process.env.FLOWDM_TEST_SYNC_SCREENSHOT) await page.screenshot({path:process.env.FLOWDM_TEST_SYNC_SCREENSHOT});
  await page.locator('#sync-enabled').uncheck();
  await page.locator('#sync-name').fill('Hồ sơ lưu');
  await page.locator('#sync-save').click();
  await page.locator('#sync-run:enabled').waitFor();
  await stop(page,1);
  page = await launch();
  await page.locator('#sync-watch').selectOption(id);
  assert.equal(await page.locator('#sync-name').inputValue(),'Hồ sơ lưu');
  assert.equal(await page.locator('#sync-enabled').isChecked(),false);
  await page.locator('#sync-remove').click();
  await page.locator('#sync-remove').click();
  await page.waitForFunction(() => document.querySelector('#sync-watch').options.length === 1);
  assert.deepEqual(await page.evaluate(async () => (await window.flow.listSync()).data),[]);
  assert.equal(await fs.readFile(task.path,'utf8'),'edition-1');
  await page.keyboard.press('Escape');
  await page.locator('#sync-dialog').waitFor({state:'hidden'});
  await stop(page,2);
});
