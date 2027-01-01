'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { _electron } = require('playwright');

test('native tray close and second instance with --add restore a single window without auto downloading', {timeout:45000,skip:process.platform!=='win32'},async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-tray-'));
  const env={...process.env,FLOWDM_DATA_DIR:path.join(root,'state'),FLOWDM_DOWNLOAD_DIR:path.join(root,'download')};
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath=process.env.FLOWDM_EXECUTABLE || require('electron');
  const args=process.env.FLOWDM_EXECUTABLE ? [] : [path.resolve('.')];
  let app;
  t.after(async()=>{
    await app?.close();
    await fs.rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:100});
  });
  const base='https://example.org/testing/';
  app=await _electron.launch({executablePath,chromiumSandbox:true,env,args:[...args,'--add',base+'one.zip']});
  const page=await app.firstWindow();
  page.setDefaultTimeout(6000);
  await page.locator('#add-dialog').waitFor();
  assert.equal(await page.locator('#url').inputValue(),base+'one.zip');
  await page.keyboard.press('Escape');
  await page.locator('#view-button').click();
  await page.locator('#view-tray').check();
  await page.locator('#view-save').click();
  assert.equal(await app.evaluate(({BrowserWindow})=>{
    const w=BrowserWindow.getAllWindows()[0];w.close();return !w.isDestroyed()&&!w.isVisible();
  }),true);
  await promisify(execFile)(executablePath,[...args,'--add',base+'two.zip'],{env,windowsHide:true,timeout:12000});
  await page.locator('#add-dialog').waitFor();
  assert.equal(await page.locator('#url').inputValue(),base+'two.zip');
  assert.deepEqual(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>w.isVisible())),[true]);
  assert.deepEqual(await page.evaluate(async()=>(await window.flow.list()).data),[]);
});
