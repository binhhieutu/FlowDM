'use strict';
const { test }=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const { chromium, _electron }=require('playwright');
const { pathToFileURL }=require('node:url');
const { exportSafari }=require('../../scripts/export-safari.cjs');

test('Safari popup UI tested in Chromium stages a link for Electron without downloading', {timeout:45000}, async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-safari-ui-'));
  let browser,app;
  t.after(async()=>{
    await app?.close();await browser?.close();
    await fs.rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  });
  const output=path.join(root,'export');await exportSafari({output});
  browser=await chromium.launch({chromiumSandbox:true,channel:'chromium',
    ...(process.env.FLOWDM_BROWSER_EXECUTABLE?{executablePath:process.env.FLOWDM_BROWSER_EXECUTABLE}:{})});
  const page=await browser.newPage();page.setDefaultTimeout(4500);
  await page.addInitScript(()=>{
    window.reads=0;
    window.browser={tabs:{query:async()=>{window.reads++;return [{url:'https://example.org/file.zip#fragment'}];}}};
  });
  await page.goto(pathToFileURL(path.join(output,'extension','popup.html')).href);
  assert.equal(await page.evaluate(()=>window.reads),0);
  const open=page.locator('#open');
  assert.equal(await open.getAttribute('href'),null);
  await page.locator('#current').click();
  assert.equal(await page.evaluate(()=>window.reads),1);
  await open.waitFor();
  assert.equal(await open.getAttribute('href'),'flowdm://add?url=https%3A%2F%2Fexample.org%2Ffile.zip');
  await page.locator('#address').fill('https://example.org/file?token=never-log');
  assert.equal(await open.getAttribute('href'),null);
  assert.doesNotMatch(await page.locator('body').innerText(),/never-log/);
  await page.locator('#address').fill('https://example.org/ảnh.bin');
  const uri=await open.getAttribute('href');
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='ELECTRON_RUN_AS_NODE'));
  const executablePath=env.FLOWDM_EXECUTABLE;
  app=await _electron.launch({chromiumSandbox:true,...(executablePath?{executablePath}:{}),args:executablePath?[uri]:['.',uri],
    env:{...env,FLOWDM_DATA_DIR:path.join(root,'state'),FLOWDM_DOWNLOAD_DIR:path.join(root,'files')}});
  const desktop=await app.firstWindow();
  await desktop.locator('#add-dialog').waitFor({timeout:7500});
  assert.equal(await desktop.inputValue('#url'),'https://example.org/%E1%BA%A3nh.bin');
  assert.deepEqual(await desktop.evaluate(async()=>(await window.flow.list()).data),[]);
});
