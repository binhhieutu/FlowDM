'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {_electron}=require('playwright');

test('desktop options, EF2, custom URI and a sandboxed floating window survive restart', {timeout:90000}, async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-desktop-'));
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>name.toUpperCase()!=='ELECTRON_RUN_AS_NODE'));
  const executablePath=env.FLOWDM_EXECUTABLE;
  const coverage=env.FLOWDM_COVERAGE_DIR;
  const errors=[];
  let app,page;
  t.after(async()=>{
    await app?.close();
    await fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:150});
  });
  async function launch(args=[]){
    app=await _electron.launch({chromiumSandbox:true,...(executablePath?{executablePath}:{}),
      args:executablePath?args:['.',...args],env:{...env,FLOWDM_DATA_DIR:path.join(root,'state'),
      FLOWDM_DOWNLOAD_DIR:path.join(root,'files'),...(coverage?{NODE_V8_COVERAGE:coverage}:{})}});
    page=await app.firstWindow();page.setDefaultTimeout(10000);
    page.on('pageerror',err=>errors.push(err.message));
    await page.locator('#view-button').waitFor();
    if(coverage && args.length===0){await page.coverage.startJSCoverage({resetOnNavigation:false});await page.reload();}
  }
  await launch();
  await fs.mkdir('test-results',{recursive:true});
  await page.click('#batch-button');
  await page.setInputFiles('#batch-file',{name:'exports.ef2',mimeType:'text/plain',buffer:Buffer.from('<\nhttps://example.org/file\nCookie: private\n>\n<\nhttps://example.org/b\n>')});
  await page.waitForFunction(()=>document.querySelectorAll('#batch-results input').length===2);
  assert.equal(await page.inputValue('#batch-text'),'https://example.org/file\nhttps://example.org/b');
  await page.keyboard.press('Escape');
  await page.click('#view-button');
  await page.setInputFiles('#palette-file',{name:'unsafe.json',mimeType:'application/json',buffer:Buffer.from('{"css":"url(https://example.org)"}')});
  await page.locator('#palette-error').waitFor();
  await page.setInputFiles('#palette-file',path.resolve('assets/theme-ocean.json'));
  await page.getByText('Ocean',{exact:true}).waitFor();
  await page.selectOption('#view-language','en');
  await page.check('#view-drop');await page.check('#view-shortcut');
  await page.screenshot({path:'test-results/desktop-options.png'});
  const dropReady=app.waitForEvent('window',{timeout:10000});
  await page.click('#view-save');
  const drop=await dropReady;
  await drop.waitForLoadState();
  await page.getByRole('button',{name:'Add link',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--pack-accent')),'#08635d');
  assert.equal(await drop.evaluate(()=>typeof window.flow),'undefined');
  assert.equal(await drop.evaluate(()=>window.dropLink('file:///local/path')),false);
  assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('CommandOrControl+Shift+F9')),true);
  await drop.screenshot({path:'test-results/floating-drop.png'});
  await drop.evaluate(()=>{
    const dataTransfer=new DataTransfer();dataTransfer.setData('text/uri-list','https://example.org/drop.bin');
    document.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
  });
  await page.locator('#add-dialog').waitFor();
  assert.equal(await page.inputValue('#url'),'https://example.org/drop.bin');
  for (const name of ['second','third']) assert.ok(await drop.evaluate(name=>window.dropLink('https://example.org/'+name), name));
  for (const name of ['second','third']) {
    await page.click('#close-dialog');
    await page.locator('#add-dialog').waitFor();
    assert.equal(await page.inputValue('#url'),'https://example.org/'+name);
  }
  await page.click('#close-dialog');
  assert.deepEqual(await page.evaluate(async()=>(await window.flow.list()).data),[]);
  await page.screenshot({path:'test-results/desktop-en.png'});
  if(coverage){
    const results=await page.coverage.stopJSCoverage();
    await fs.writeFile(path.join(coverage,'coverage-renderer-'+Date.now()+'.json'),JSON.stringify({result:results.map(({scriptId,url,functions})=>({scriptId,url,functions}))}));
  }
  await app.close();app=null;
  await launch(['flowdm://add?url=https%3A%2F%2Fexample.org%2Faction']);
  await page.locator('#add-dialog').waitFor();
  assert.equal(await page.inputValue('#url'),'https://example.org/action');
  await page.click('#close-dialog');
  if (process.platform==='darwin' && executablePath && process.env.GITHUB_ACTIONS==='true') {
    const bundle=path.dirname(path.dirname(path.dirname(executablePath)));
    require('node:child_process').execFileSync('/usr/bin/open', ['-a',bundle,
      'flowdm://add?url=https%3A%2F%2Fexample.org%2Fmac-event'],{timeout:12000});
    await page.locator('#add-dialog').waitFor();
    assert.equal(await page.inputValue('#url'),'https://example.org/mac-event');
    await page.click('#close-dialog');
    assert.deepEqual(await page.evaluate(async()=>(await window.flow.list()).data),[]);
  }
  await page.getByRole('button',{name:'Add link',exact:true}).waitFor();
  const second=app.windows().find(win=>win!==page) || await app.waitForEvent('window',{timeout:7000});
  // The native window can close before Chromium acknowledges the click.
  await Promise.all([
    second.waitForEvent('close',{timeout:7000}),
    second.click('button',{timeout:7000}).catch(error=>{if(!second.isClosed()) throw error;})
  ]);
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('flowdm-integration-v1')).drop===false);
  await page.click('#view-button');
  assert.equal(await page.isChecked('#view-drop'),false);
  assert.equal(await page.textContent('#palette-name'),'Ocean');
  await page.click('#view-reset');await page.click('#view-save');
  await page.getByRole('button',{name:'Thêm liên kết',exact:true}).waitFor();
  assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('CommandOrControl+Shift+F9')),false);
  assert.deepEqual(errors,[]);
});
