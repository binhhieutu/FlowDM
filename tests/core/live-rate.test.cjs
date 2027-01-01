'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const {setTimeout:delay}=require('node:timers/promises');
const {DownloadManager}=require('../../src/core/download-manager.cjs');
test('pacing suspends idle timeout only on the active stream, including cancellation',async()=>{
  const {paceResponse}=require('../../src/core/live-rate.cjs');
  const wait=new AbortController(),log=[];
  const socket={timeout:25,setTimeout(ms){log.push(ms);this.timeout=ms;}};
  const response={socket};
  const pending=paceResponse(response,{speedLimit:1},100,wait.signal);
  assert.equal(socket.timeout,0);
  wait.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.deepEqual(log,[0,25]);
  await paceResponse(response,{speedLimit:1000},45,new AbortController().signal);
  assert.deepEqual(log,[0,25,0,25]);
});
test('a terminal queue result releases only its own completion marker',()=>{
  const {QueueCoordinator}=require('../../src/core/queue-manager.cjs');
  const controller=new (require('node:events').EventEmitter)();
  const queues=new QueueCoordinator({maxConcurrent:2},{powerController:controller});
  for (const status of ['failed','completed','cancelled']) {
    queues.armedCompletion={intentId:'current'};
    controller.emit('state',{intentId:'other',status});
    assert.ok(queues.armedCompletion);
    controller.emit('state',{intentId:'current',status});
    assert.equal(queues.armedCompletion,null);
  }
});
async function until(fn,ms=5000) {
  const end=Date.now()+ms;
  while(!fn()) {
    if(Date.now()>end)assert.fail('Timed out waiting for HTTP rate transition');
    await delay(20);
  }
}
test('changing live speed unblocks in-flight waits without a second request, survives restart and respects caps',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-rate-'));
  const data=Buffer.alloc(131072,73);
  const server=http.createServer((req,res)=>{
    hits++;res.writeHead(200,{'Content-Length':data.length});res.end(data);
  });
  let hits=0;
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const options={dataDir:path.join(root,'data'),downloadDir:path.join(root,'downloads')};
  const manager=await new DownloadManager(options).init();
  t.after(async()=>{await manager.close();server.closeAllConnections();server.close();await fs.rm(root,{recursive:true,force:true,maxRetries:6});});
  const settings=manager.preferenceInfo().settings;
  await manager.configure({settings:{...settings,limits:{...settings.limits,speedLimit:3*1024*1024,maxConcurrent:3}}});
  const task=await manager.add({url:'http://127.0.0.1:'+server.address().port+'/file.bin',speedLimit:1});
  const runtime=()=>manager.running.get(task.id);
  await until(()=>runtime()?.transferred>0);
  await assert.rejects(manager.setSpeedLimit(task.id,-1));
  await assert.rejects(manager.setSpeedLimit(task.id,Infinity));
  assert.equal(runtime().speedLimit,1);
  await manager.setSpeedLimit(task.id,8192);
  assert.equal(runtime().speedLimit,8192);
  await delay(180);
  await manager.setSpeedLimit(task.id,2*1024*1024);
  assert.equal(runtime().speedLimit,1024*1024);
  await until(()=>manager.list()[0].status==='completed');
  assert.equal(hits,2);
  assert.deepEqual(await fs.readFile(task.path),data);
  await assert.rejects(manager.setSpeedLimit(task.id,0));
  await manager.close();
  const second=await new DownloadManager(options).init();
  try{assert.equal(second.list()[0].speedLimit,2*1024*1024);}finally{await second.close();}
});
