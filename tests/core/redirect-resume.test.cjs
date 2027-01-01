'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { DownloadManager } = require('../../src/core/download-manager.cjs');

const MiB = 1024 ** 2;
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-range-url-'));
  const f = { now:Date.now(), target:'a', hits:[], size:MiB + 8192 };
  const server = http.createServer((req,res)=>{
    const probe = req.headers.range === 'bytes=0-0';
    if (req.url === '/download' || req.url === '/updated') {
      const target = f.switchAfterProbe && !probe ? 'b' : f.target;
      return res.writeHead(302,{Location:'/'+target+'/archive.zip'}).end();
    }
    const [,first,last] = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range);
    const bytes = Number(last) - Number(first) + 1;
    f.hits.push({probe,source:req.url,first:Number(first)});
    res.writeHead(206,{'content-length':bytes,'content-range':'bytes '+first+'-'+last+'/'+f.size,etag:'"rev1"'});
    res.end(Buffer.alloc(bytes,req.url.startsWith('/b/') ? 'B' : 'A'));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  f.url='http://127.0.0.1:'+server.address().port;
  const opts={dataDir:path.join(root,'state'),downloadDir:path.join(root,'files'),clock:()=>f.now};
  f.manager=await new DownloadManager(opts).init();
  f.restart=async()=>{await f.manager.close();f.manager=await new DownloadManager(opts).init();};
  t.after(async()=>{
    await f.manager.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('flowdm-range-url-'));
    await fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  });
  f.wait=async statuses=>{
    const expiry=Date.now()+10000;
    do {
      const [task]=f.manager.list();
      if(!f.manager.running.size && statuses.includes(task.status)) return task;
      await delay(20);
    } while(Date.now()<expiry);
    throw Error('Download did not settle');
  };
  return f;
}
test('automatic quota resume rejects same-origin redirect drift with an identical strong ETag and length',async t=>{
  const f=await fixture(t);
  await f.manager.configure({settings:{...f.manager.preferenceInfo().settings,quota:{maxBytes:MiB,hours:1}}});
  const added=await f.manager.add({url:f.url+'/download',connections:1});
  const paused=await f.wait(['queued']);
  assert.equal(paused.downloadedBytes,MiB);assert.equal(paused.finalUrl,f.url+'/a/archive.zip');
  await f.restart();
  f.target='b';f.now+=3600001;
  const failed=await f.wait(['failed','completed']);
  assert.equal(failed.status,'failed');assert.equal(failed.downloadedBytes,MiB);
  assert.equal(failed.finalUrl,paused.finalUrl);
  assert.ok(!f.hits.some(item=>!item.probe && item.source.startsWith('/b/')));
  await assert.rejects(fs.stat(added.path),{code:'ENOENT'});
  f.target='alias';
  const updated=await f.manager.refreshSource(added.id,{url:f.url+'/updated'});
  assert.equal(updated.finalUrl,f.url+'/alias/archive.zip');
  await f.restart();await f.manager.resume(added.id);
  assert.equal((await f.wait(['completed','failed'])).status,'completed');
  assert.ok((await fs.readFile(added.path)).equals(Buffer.alloc(f.size,'A')));
  assert.equal(f.hits.at(-1).first,MiB);
});
test('each HTTP segment must resolve to the exact resource that was probed',async t=>{
  const f=await fixture(t);f.switchAfterProbe=true;
  const task=await f.manager.add({url:f.url+'/download',connections:2});
  const stopped=await f.wait(['failed','completed']);
  assert.equal(stopped.status,'failed');assert.equal(stopped.downloadedBytes,0);
  await assert.rejects(fs.stat(task.path),{code:'ENOENT'});
});
