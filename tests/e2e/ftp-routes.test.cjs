'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron } = require('playwright');
const { createFtpFixture } = require('../helpers/ftp-fixture.cjs');
const { createProxyFixture } = require('../helpers/proxy-fixture.cjs');

test('desktop switches TLS and active mode, browses and downloads through proxy and direct', {timeout:50000}, async t=>{
  const passive = await createFtpFixture(t);
  const active = await createFtpFixture(t,{active:true,legacyPort:true,body:Buffer.alloc(28880,8)});
  const implicit = await createFtpFixture(t,{secure:'implicit'});
  const upstream = await createProxyFixture(t,{requireAuth:true});
  const dataDir=path.join(passive.root,'state');
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='ELECTRON_RUN_AS_NODE'));
  const executablePath=process.env.FLOWDM_EXECUTABLE;
  const coverage=process.env.FLOWDM_COVERAGE_DIR;
  const app=await _electron.launch({chromiumSandbox:true,...(executablePath?{executablePath}:{}),args:executablePath?[]:['.'],
    env:{...env,FLOWDM_DATA_DIR:dataDir,FLOWDM_DOWNLOAD_DIR:path.join(passive.root,'files'),...(coverage?{NODE_V8_COVERAGE:coverage}:{})}});
  try {
    const page=await app.firstWindow();page.setDefaultTimeout(6000);
    if(coverage){await page.coverage.startJSCoverage({resetOnNavigation:false});await page.reload();}
    const el=id=>page.locator('#'+id);
    const proxy=async config=>assert.equal(await page.evaluate(async value=>(await window.flow.configure({proxy:value})).ok,config),true);
    const directory=f=>new URL('/', f.url).href;
    const transfer=async (fixture,index)=>{
      await el('ftp-browse').click();await el('ftp-choose').waitFor();
      await el('ftp-entries').selectOption({value:fixture.url});
      await el('ftp-choose').click();
      await el('ftp-choose').waitFor({state:'hidden'});
      assert.equal(await el('url').inputValue(),fixture.url);
      await el('submit-download').click();await el('add-dialog').waitFor({state:'hidden'});
      await page.locator('[data-task] .status.completed').nth(index).waitFor();
      const tasks=await page.evaluate(async()=>(await window.flow.list()).data);
      const done=tasks.find(item=>item.url===fixture.url);
      assert.deepEqual(await fs.readFile(done.path),fixture.state.body);
      return done;
    };
    await el('add-button').click();await el('url').fill(directory(implicit).replace('ftps+implicit:', 'ftp:'));
    await el('ftp-user').fill('test');await el('ftp-password').fill('local-only');
    await el('ftp-security').selectOption('ftps+implicit');
    assert.equal(await el('url').inputValue(),directory(implicit));
    assert.equal(await el('ftp-password').inputValue(),'');
    await el('ftp-browse').click();
    await page.locator('#ftp-browse-status.error').waitFor();
    assert.match(await el('ftp-browse-status').textContent(),/chứng chỉ/);
    assert.equal(implicit.commands.length,0);

    await proxy(upstream.config);
    await el('url').fill(directory(passive));
    assert.equal(await el('ftp-security').inputValue(),'ftp');
    assert.equal(await el('ftp-mode').inputValue(),'passive');
    await el('ftp-mode').selectOption('active');await el('ftp-browse').click();
    await page.locator('#ftp-browse-status.error').waitFor();
    assert.match(await el('ftp-browse-status').textContent(),/proxy/i);
    assert.equal(passive.state.connections,0);
    await el('ftp-mode').selectOption('passive');
    assert.equal((await transfer(passive,0)).requiresProxy,true);
    assert.equal(upstream.events.filter(e=>e.type==='http-connect').length,4);

    await proxy(null);
    await el('add-button').click();await el('url').fill(directory(active));
    await el('ftp-mode').selectOption('active');
    assert.equal((await transfer(active,1)).ftpMode,'active');
    assert.equal(active.commands.filter(e=>e.verb==='PORT').length,2);
    await el('add-button').click();await el('url').fill(directory(passive));
    assert.equal(await el('ftp-mode').inputValue(),'passive');
    assert.doesNotMatch(await fs.readFile(path.join(dataDir,'downloads.json'),'utf8'),/local-only|fixture-user|fixture-pass/);
    if(coverage){
      const raw=await page.coverage.stopJSCoverage();
      const result=raw.map(({scriptId,url,functions})=>({scriptId,url,functions}));
      await fs.writeFile(path.join(coverage,'coverage-ftp-routes.json'),JSON.stringify({result}));
    }
  } finally { await app.close(); }
});
