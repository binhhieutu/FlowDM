'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron } = require('playwright');
const { createFtpFixture } = require('../helpers/ftp-fixture.cjs');

test('desktop FTP browse checks credentials, chooses one Unicode file and downloads exact bytes', {timeout:45000}, async t=>{
  const user='student', password='browse-lab-pass';
  const f=await createFtpFixture(t,{user,password});
  const dataDir=path.join(f.root,'state');
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='ELECTRON_RUN_AS_NODE'));
  const executablePath=process.env.FLOWDM_EXECUTABLE;
  const coverage=process.env.FLOWDM_COVERAGE_DIR;
  const app=await _electron.launch({chromiumSandbox:true,...(executablePath?{executablePath}:{}),args:executablePath?[]:['.'],
    env:{...env,FLOWDM_DATA_DIR:dataDir,FLOWDM_DOWNLOAD_DIR:path.join(f.root,'files'),...(coverage?{NODE_V8_COVERAGE:coverage}:{})}});
  try {
    const page=await app.firstWindow();page.setDefaultTimeout(5000);
    if(coverage){await page.coverage.startJSCoverage({resetOnNavigation:false});await page.reload();}
    const el=id=>page.locator('#'+id);
    const directory=new URL('/',f.url).href;
    await el('add-button').click();await el('url').fill(directory);
    await el('ftp-user').fill(user);await el('ftp-password').fill(password);
    await el('url').fill(directory+'other/');
    assert.equal(await el('ftp-password').inputValue(),'');assert.equal(await el('ftp-user').inputValue(),'');
    await el('url').fill(directory);await el('ftp-user').fill(user);await el('ftp-password').fill(password);
    await el('ftp-browse').click();await el('ftp-choose').waitFor();
    assert.match(await el('ftp-entries').textContent(),/ảnh\.bin/);
    assert.equal(f.commands.some(c=>c.verb==='RETR'),false);
    await el('ftp-choose').click();
    assert.equal(await el('url').inputValue(),f.url);
    await el('download-later').click();await el('add-dialog').waitFor({state:'hidden'});
    assert.equal(await el('ftp-password').inputValue(),'');
    assert.equal(f.commands.some(c=>c.verb==='RETR'),false);
    const [task]=await page.evaluate(async()=>(await window.flow.list()).data);
    assert.equal(task.status,'paused');assert.equal(task.filename,'ảnh.bin');assert.equal(task.requiresFtpCredentials,true);
    await page.locator('[data-task]').first().getByRole('button',{name:'Tiếp tục',exact:true}).click();
    await page.locator('[data-task] .status.completed').waitFor();
    const [done]=await page.evaluate(async()=>(await window.flow.list()).data);
    assert.equal(done.status,'completed');assert.equal(done.path,task.path);
    assert.deepEqual(await fs.readFile(task.path),f.state.body);
    assert.ok(f.commands.some(c=>c.verb==='RETR'&&c.value==='/ảnh.bin'));
    assert.doesNotMatch(await fs.readFile(path.join(dataDir,'downloads.json'),'utf8'),/browse-lab-pass|student/);
    await el('add-button').click();await el('url').fill(directory+'reports/');
    await el('ftp-user').fill(user);await el('ftp-password').fill(password);
    await el('ftp-browse').click();await el('ftp-choose').waitFor();
    assert.equal(await el('ftp-entries').locator('option').count(),2);
    await el('ftp-choose').click();await el('submit-download').click();
    await el('add-dialog').waitFor({state:'hidden'});
    await page.locator('[data-task] .status.completed').nth(1).waitFor();
    const [,second]=await page.evaluate(async()=>(await window.flow.list()).data);
    assert.notEqual(task.path,second.path);
    assert.deepEqual(await fs.readFile(second.path),f.state.body);
    assert.ok(f.commands.some(c=>c.verb==='RETR'&&c.value==='/reports/ảnh.bin'));
    assert.doesNotMatch(await fs.readFile(path.join(dataDir,'downloads.json'),'utf8'),/browse-lab-pass|student/);
    if(coverage){
      const raw=await page.coverage.stopJSCoverage();
      const result=raw.map(({scriptId,url,functions})=>({scriptId,url,functions}));
      await fs.writeFile(path.join(coverage,'coverage-ftp-browse.json'),JSON.stringify({result}));
    }
  } finally {await app.close();}
});
