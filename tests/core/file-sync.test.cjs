'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const { DownloadManager } = require('../../src/core/download-manager.cjs');

async function fixture(t) {
  const { FileSync } = require('../../src/core/file-sync.cjs');
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-sync-'));
  const opts = { dataDir:path.join(root,'state'), downloadDir:path.join(root,'files') };
  const state = { version:1, requests:[], paths:[], now:Date.now(), mode:'file' };
  const server = http.createServer((req,res)=>{
    state.requests.push(req.headers);state.paths.push(req.url);
    if (req.url !== '/daily.zip') return res.writeHead(200,{ etag:'"substituted"' }).end('secret');
    if (state.requests.length === state.switchAt) {
      if (state.switchTo === 'version') state.version++;
      else state.mode = state.switchTo;
    }
    if (state.mode === 'block') return;
    if (state.mode === 'redirect') return res.writeHead(302,{ Location:'/private?token=do-not-reflect' }).end();
    if (state.mode === 'missing') return res.writeHead(404).end();
    const value = Buffer.from('version '+state.version+(state.mode==='larger'?' changed':''));
    const etag = '"edition-'+state.version+'"';
    if (req.headers['if-none-match'] === etag) return res.writeHead(304).end();
    if (['file','larger','html'].includes(state.mode)) res.setHeader('etag',etag);
    if (state.mode==='html') res.setHeader('content-type','text/html');
    if (state.mode==='dated') {
      const modified = 'Wed, 21 Oct 2015 07:28:00 GMT';
      if (req.headers['if-modified-since']===modified) return res.writeHead(304).end();
      res.setHeader('last-modified',modified);
    }
    if (req.headers.range==='bytes=0-0') return res.writeHead(206,{'content-range':'bytes 0-0/'+value.length,'content-length':1}).end(value.subarray(0,1));
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    if (range) return res.writeHead(206,{'content-range':'bytes '+range[1]+'-'+range[2]+'/'+value.length}).end(value.subarray(+range[1],+range[2]+1));
    res.end(value);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+server.address().port+'/daily.zip';
  const clock = ()=>state.now;
  const start = async ()=>{
    state.manager=await new DownloadManager({...opts,clock}).init();
    state.sync=new FileSync(state.manager,{...opts,clock});await state.sync.init();
  };
  await start();
  state.queue=await state.manager.createQueue({name:'Reports'});
  state.input={name:'Tài liệu',url,queueId:state.queue.id,intervalMinutes:5,enabled:true};
  state.restart=async()=>{await state.sync.close();await state.manager.close();await start();};
  state.settled=async(index=0)=>{
    // A terminal status is visible before the final journal flush and runtime release.
    await until(()=>!state.manager.running.size && ['completed','failed'].includes(state.manager.list()[index]?.status));
    await state.sync.writes;
    return state.manager.list()[index];
  };
  state.opts=opts;
  t.after(async()=>{
    await state.sync.close();await state.manager.close();
    server.closeAllConnections();server.close();await fs.rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:100});
  });
  return state;
}
async function until(check) {
  for(let i=0;i<180;i++){if(check())return;await delay(20);}
  assert.fail('condition did not settle');
}
test('sync first download, conditional 304, scheduled new version and restart retain both exact copies',async t=>{
  const f=await fixture(t);
  const {id}=await f.sync.save(f.input);
  assert.equal(f.requests.length,0);
  await f.sync.run({id});
  assert.equal((await f.settled()).status,'completed');
  assert.equal(f.manager.list()[0].queueId,f.queue.id);
  await f.restart();await f.sync.run({id});
  assert.equal(f.requests.at(-1)['if-none-match'],'"edition-1"');
  assert.equal(f.manager.list().length,1);
  f.version=2;f.now+=300001;await f.sync.tick();
  assert.equal((await f.settled(1)).status,'completed');
  const copies=f.manager.list();
  assert.deepEqual(await Promise.all(copies.map(item=>fs.readFile(item.path,'utf8'))),['version 1','version 2']);
  await f.sync.run({id});assert.equal(f.manager.list().length,2);
  assert.equal(f.sync.list()[0].status,'unchanged');
  assert.ok(f.requests.every(req=>!req.cookie&&!req.authorization));
  await f.sync.save({...f.input,id,name:'Sổ mới',enabled:false});
  f.now+=600000;const count=f.requests.length;await f.sync.tick();assert.equal(f.requests.length,count);
  await f.sync.remove({id});await f.restart();assert.deepEqual(f.sync.list(),[]);
  assert.equal(f.manager.list().length,2);
});
test('an opted-out schedule makes no automatic requests and a manual Last-Modified check is conditional',async t=>{
  const f=await fixture(t);f.mode='dated';
  const {id}=await f.sync.save({...f.input,enabled:false});
  f.now+=600000;await f.sync.tick();assert.equal(f.requests.length,0);
  await f.sync.run({id});assert.equal((await f.settled()).status,'completed');
  await f.sync.run({id});assert.equal(f.requests.at(-1)['if-modified-since'],'Wed, 21 Oct 2015 07:28:00 GMT');
  assert.equal(f.manager.list().length,1);
});
test('no redirects, missing validators, signed or non-direct links, invalid jobs, duplicates and forbidden queue actions',async t=>{
  const f=await fixture(t);
  for (const patch of [{enabled:undefined},{intervalMinutes:0},{name:' '},{queueId:'absent'},{key:'junk'},...['file:///tmp/z','https://a@example.test/x','https://example.test/x?token=secret','https://example.test/a.m3u8','https://youtu.be/abc','https://example.test/1#hidden'].map(url=>({url}))]) {
    await assert.rejects(f.sync.save({...f.input,...patch}));
  }
  const {id}=await f.sync.save(f.input);
  await assert.rejects(f.sync.save(f.input));
  for(const mode of ['redirect','weak','missing']){
    f.mode=mode;await f.sync.run({id});assert.equal(f.sync.list()[0].status,mode==='weak'?'unsupported':'failed');
  }
  assert.equal(f.manager.list().length,0);assert.equal(f.requests.length,3);
  assert.doesNotMatch(await fs.readFile(path.join(f.opts.dataDir,'file-sync.json'),'utf8'),/do-not-reflect|secret/);
  await f.manager.pauseQueue(f.queue.id);await f.sync.run({id});
  assert.equal(f.sync.list()[0].status,'waiting');assert.equal(f.requests.length,3);
  await f.manager.updateQueue(f.queue.id,{onComplete:'sleep'});await f.manager.resumeQueue(f.queue.id);
  await f.sync.run({id});assert.equal(f.requests.length,3);
  await assert.rejects(f.sync.remove({id,force:true}));
});
test('an in-flight check can be stopped, overlapping checks and a new proxy are refused',async t=>{
  const f=await fixture(t);
  const {id}=await f.sync.save(f.input);f.mode='block';
  const started=f.sync.run({id});await until(()=>f.requests.length===1);
  await assert.rejects(f.sync.run({id}));
  await f.sync.save({...f.input,id,enabled:false});await started;
  assert.equal(f.manager.list().length,0);
  await f.manager.configure({proxy:{type:'http',host:'127.0.0.1',port:1}});
  await f.sync.run({id});assert.equal(f.sync.list()[0].routeBlocked,true);
  assert.equal(f.requests.length,1);assert.equal(f.manager.list().length,0);
});
test('no automatic duplicate for the same source while a user download is paused',async t=>{
  const f=await fixture(t);
  await f.manager.add({url:f.input.url,startPaused:true});
  const {id}=await f.sync.save(f.input);await f.sync.run({id});
  assert.equal(f.requests.length,0);assert.equal(f.manager.list().length,1);
  await f.manager.cancel(f.manager.list()[0].id);await f.sync.run({id});
  await until(()=>f.manager.list()[1]?.status==='completed');
});
for (const [switchAt,switchTo] of [[2,'redirect'],[3,'redirect'],[2,'version'],[3,'version'],[2,'larger'],[2,'html'],[3,'html']]) {
  test('sync refuses '+switchTo+' after polling at '+(switchAt===2?'manager probe':'transfer'),async t=>{
    const f=await fixture(t);
    f.switchAt=switchAt; f.switchTo=switchTo;
    const {id}=await f.sync.save(f.input); await f.sync.run({id});
    const task=await f.settled();
    assert.equal(task.status,'failed');
    assert.ok(f.paths.every(url=>url==='/daily.zip'));
    assert.doesNotMatch(await fs.readFile(path.join(f.opts.dataDir,'downloads.json'),'utf8'),/do-not-reflect|substituted/);
    await assert.rejects(fs.stat(task.path),{code:'ENOENT'});
    const before=f.requests.length;
    await assert.rejects(f.manager.refreshSource(task.id,{url:f.input.url}));
    await assert.rejects(f.manager.bindHttpCredentials(task.id,{user:'reader',password:'sample'}));
    assert.equal(f.requests.length,before);
  });
}
test('a queued sync transfer remains pinned after restart and a changed proxy cannot receive it',async t=>{
  const f=await fixture(t);
  const {id}=await f.sync.save(f.input);
  // Simulate a scheduler with no free download slot until the next launch.
  f.manager._pump=()=>{};
  await f.sync.run({id});
  assert.equal(f.manager.list()[0].status,'queued');
  f.mode='redirect';
  await f.restart();
  const task=await f.settled();
  assert.equal(task.status,'failed');
  assert.deepEqual(f.paths,['/daily.zip','/daily.zip']);
  await f.manager.configure({proxy:{type:'http',host:'127.0.0.1',port:Number(new URL(f.input.url).port)}});
  await assert.rejects(f.manager.resume(task.id));
  await assert.rejects(f.manager.allowDirect(task.id));
  assert.equal(f.requests.length,2);
  await f.manager.configure({proxy:null});
  f.mode='file';f.version=2;await f.manager.resume(task.id);
  assert.equal((await f.settled()).status,'failed');
  f.version=1;await f.manager.resume(task.id);assert.equal((await f.settled()).status,'completed');
});
test('clearing the newest completed history never reverts sync to an older validator',async t=>{
  const f=await fixture(t);
  const {id}=await f.sync.save(f.input);
  await f.sync.run({id});assert.equal((await f.settled()).status,'completed');
  f.version=2;await f.sync.run({id});assert.equal((await f.settled(1)).status,'completed');
  await f.manager.remove(f.manager.list()[1].id);
  await f.restart();await f.sync.run({id});
  assert.equal(f.manager.list().length,1);
  assert.equal(f.sync.list()[0].status,'unchanged');
  await f.manager.remove(f.manager.list()[0].id);
  await f.restart();await f.sync.run({id});
  assert.deepEqual(f.manager.list(),[]);
  f.version=3;await f.sync.run({id});assert.equal((await f.settled()).status,'completed');
  assert.equal(await fs.readFile(f.manager.list()[0].path,'utf8'),'version 3');
});
