'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {setTimeout:delay}=require('node:timers/promises');
const {DownloadManager}=require('../../src/core/download-manager.cjs');
const {publish,preflightPublication}=require('../../src/core/publication.cjs');
const {recoverPublished,hashFile}=require('../../src/core/storage.cjs');
const onWindows = {skip:process.platform!=='win32'};
const unsupported = {code:'UNSUPPORTED_DESTINATION_FILESYSTEM'};

test('Windows FAT reports hard links as EISDIR but still requires a verified move',onWindows,async t=>{
  const {partial,destination}=await fixture(t);
  noLinks(t,'FAT32','EISDIR');
  const decision=await preflightPublication(destination);
  assert.equal(decision.method,'windows-move');
  await publish(partial,destination,decision);
  assert.equal(await fs.readFile(destination,'utf8'),'complete payload');
});

async function fixture(t, beforeCleanup) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-win-move-'));
  t.after(async()=>{
    if (beforeCleanup) await beforeCleanup();
    assert.equal(path.dirname(root),path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('flowdm-win-move-'));
    await fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  });
  const partial=path.join(root,'dữ liệu gốc.part');
  const destination=path.join(root,"Báo cáo $(1+1) ' & ; [2026].bin");
  await fs.writeFile(partial,'complete payload');
  return {root,partial,destination};
}
function noLinks(t,type='FAT32',code='EOPNOTSUPP') {
  const windows=require('../../src/core/windows-publication.cjs');
  const format=t.mock.method(windows,'localFileSystem',async()=>type);
  const link=t.mock.method(fs,'link',async()=>{throw Object.assign(Error('not supported'),{code});});
  return {format,link};
}
test('Windows fallback uses only normalized local sibling paths and a fixed non-interactive executable',async()=>{
  const {moveNoReplace,localFileSystem}=require('../../src/core/windows-publication.cjs');
  const source='C:\\test\\source.tmp', destination="C:\\test\\file $(whoami) ' & ; [2026].bin";
  const calls=[];
  const execute=(file,args,options,done)=>{
    calls.push({file,args,options});done(null,options.env.FLOWDM_MOVE_TARGET ? 'MOVED\r\n' : 'exFAT\r\n');
  };
  const config={execute,systemRoot:'C:\\Windows'};
  for (const path of ['relative.bin','C:\\test\\..\\test\\file','D:\\test\\other.bin','C:\\test\\file:stream','\\\\server\\share\\file','C:\\test\\file.','C:\\test\\source.tmp']) {
    await assert.rejects(moveNoReplace(source,path,config));
  }
  await assert.rejects(moveNoReplace(source,destination,{...config,systemRoot:'.\\Windows'}));
  assert.equal(calls.length,0);
  await moveNoReplace(source,destination,config);
  assert.equal(await localFileSystem(source,config),'EXFAT');
  for(const {file,args,options} of calls) {
    assert.equal(file,'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.equal(options.cwd,path.win32.dirname(file));
    assert.equal(options.shell,false);assert.equal(options.windowsHide,true);
    assert.ok(options.timeout>0 && options.timeout<=15000);
    assert.ok(args.includes('-NonInteractive') && args.includes('-NoProfile'));
    assert.doesNotMatch(args.join(' '),/whoami|source\.tmp|RunAs|Invoke-Expression|Bypass/i);
  }
  assert.ok(Object.values(calls[0].options.env).includes(destination));
  assert.ok(Object.values(calls[0].options.env).includes(source));
  assert.match(calls[0].args.at(-1),/\[IO\.File\]::Move\(/i);
  for(const code of [80,183,5,'ENOENT','ETIMEDOUT']) {
    const execute=(_file,_args,_options,done)=>done(Object.assign(Error('do-not-reflect'),{code}));
    await assert.rejects(moveNoReplace(source,destination,{...config,execute}),error=>{
      assert.doesNotMatch(error.message,/do-not-reflect/);
      assert.equal(error.code,[80,183].includes(code)?'EEXIST':'WINDOWS_MOVE_FAILED');
      return true;
    });
  }
});
test('NTFS hard links remain preferred, even with a filesystem hint',onWindows,async t=>{
  const f=await fixture(t);
  const windows=require('../../src/core/windows-publication.cjs');
  const type=await windows.localFileSystem(f.partial);
  if (type!=='NTFS') return t.skip('temporary directory is not on NTFS');
  const move=t.mock.method(windows,'moveNoReplace');
  const decision=await preflightPublication(f.destination,{fileSystemType:'FAT32'});
  assert.equal(decision.method,'hard-link');
  await publish(f.partial,f.destination,decision);
  assert.equal(move.mock.callCount(),0);
});
test('a simulated unsupported hard link on Windows probes and moves exact Unicode and zero-byte files using real .NET',onWindows,async t=>{
  const f=await fixture(t);
  const {format,link}=noLinks(t);
  const decision=await preflightPublication(f.destination);
  assert.equal(decision.method,'windows-move');assert.equal(decision.maxFileBytes,4294967295);
  assert.equal(format.mock.callCount(),1);assert.equal(link.mock.callCount(),1);
  await publish(f.partial,f.destination,decision);
  assert.equal(await fs.readFile(f.destination,'utf8'),'complete payload');
  await assert.rejects(fs.stat(f.partial),{code:'ENOENT'});
  const empty=path.join(f.root,'empty.bin');await fs.writeFile(f.partial,'');
  await publish(f.partial,empty,await preflightPublication(empty));
  assert.equal((await fs.stat(empty)).size,0);
  assert.deepEqual((await fs.readdir(f.root)).sort(),[path.basename(f.destination),'empty.bin'].sort());
});
test('same-directory Move never replaces a competing destination and retains the complete retry source',onWindows,async t=>{
  const f=await fixture(t);
  noLinks(t,'EXFAT');
  const decision=await preflightPublication(f.destination);
  assert.equal(decision.maxFileBytes,null);
  const second=path.join(f.root,'second.part');
  await fs.writeFile(second,'racing payload');
  const results=await Promise.allSettled([publish(f.partial,f.destination,decision),publish(second,f.destination,decision)]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  const lost=results.findIndex(result=>result.status==='rejected');
  assert.equal(results[lost].reason.code,'EEXIST');
  const contents=['complete payload','racing payload'];
  assert.equal(await fs.readFile(f.destination,'utf8'),contents[1-lost]);
  const remaining=[f.partial,second][lost];
  assert.equal(await fs.readFile(remaining,'utf8'),contents[lost]);
  assert.deepEqual((await fs.readdir(f.root)).sort(),[path.basename(f.destination),path.basename(remaining)].sort());
});
test('after the move but before partial removal, journal hash recovery can recognize the exact completed file',onWindows,async t=>{
  const f=await fixture(t);
  noLinks(t,'FAT32');
  const decision=await preflightPublication(f.destination);
  const size=(await fs.stat(f.partial)).size;
  const task={path:f.destination,downloadedBytes:size,totalBytes:size,sha256:await hashFile(f.partial)};
  const unlink=fs.unlink;
  t.mock.method(fs,'unlink',async name=>{
    if(name===f.partial) throw Object.assign(Error('interrupted'),{code:'EINTR'});
    return unlink(name);
  });
  await assert.rejects(publish(f.partial,f.destination,decision),{code:'EINTR'});
  assert.equal(await recoverPublished(task),true);
  assert.equal(await recoverPublished({...task,sha256:'0'.repeat(64)}),false);
  assert.equal(await fs.readFile(f.partial,'utf8'),'complete payload');
});
test('permission errors, unsupported network volumes and unavailable PowerShell remain fail-closed',onWindows,async t=>{
  const f=await fixture(t);
  const windows=require('../../src/core/windows-publication.cjs');
  const {format,link}=noLinks(t,'NTFS','EACCES');
  await assert.rejects(preflightPublication(f.destination),{code:'EACCES'});
  assert.equal(format.mock.callCount(),0);
  link.mock.mockImplementation(async()=>{throw Object.assign(Error('unsupported'),{code:'ENOTSUP'});});
  for(const value of ['NTFS','NETWORK','unknown']) {
    format.mock.mockImplementation(async()=>value);
    await assert.rejects(preflightPublication(f.destination),unsupported);
  }
  format.mock.mockImplementation(async()=>'EXFAT');
  t.mock.method(windows,'moveNoReplace',async()=>{throw Error('unavailable');});
  await assert.rejects(preflightPublication(f.destination),unsupported);
  assert.deepEqual(await fs.readdir(f.root),[path.basename(f.partial)]);
});
test('FAT32 rejects oversized input before staging and does not trust a wrong caller-provided size',onWindows,async t=>{
  const f=await fixture(t);noLinks(t);
  await assert.rejects(preflightPublication(f.destination,{size:4294967296}),{code:'FILE_TOO_LARGE_FOR_FILESYSTEM'});
  const decision=await preflightPublication(f.destination);
  const stat=fs.lstat;
  t.mock.method(fs,'lstat',async name=>name===f.partial ? {isFile:()=>true,isSymbolicLink:()=>false,size:4294967296} : stat(name));
  const copy=t.mock.method(fs,'copyFile');
  await assert.rejects(publish(f.partial,f.destination,decision),{code:'FILE_TOO_LARGE_FOR_FILESYSTEM'});
  assert.equal(copy.mock.callCount(),0);
  assert.deepEqual(await fs.readdir(f.root),[path.basename(f.partial)]);
});
test('preflight and publish fail closed if a helper returns success without committing the move',onWindows,async t=>{
  const f=await fixture(t);noLinks(t);
  const windows=require('../../src/core/windows-publication.cjs');
  const decision=await preflightPublication(f.destination);
  t.mock.method(windows,'moveNoReplace',async()=>{});
  await assert.rejects(preflightPublication(f.destination),unsupported);
  await assert.rejects(publish(f.partial,f.destination,decision),{code:'WINDOWS_MOVE_FAILED'});
  assert.equal(await fs.readFile(f.partial,'utf8'),'complete payload');
  assert.deepEqual(await fs.readdir(f.root),[path.basename(f.partial)]);
});
test('the real manager bounds HTTP probes by the detected FAT32 limit and publishes a small download across restart',onWindows,async t=>{
  let manager;
  const body=Buffer.from('tệp nhỏ trên ổ rời');
  const hits=[];
  const server=http.createServer((request,response)=>{
    hits.push(request.url);
    if (request.url==='/large.zip') return response.writeHead(206,{
      'content-range':'bytes 0-0/4294967296','content-length':1,etag:'"too-large"'
    }).end('x');
    response.setHeader('etag','"payload"');response.end(body);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const f=await fixture(t,async()=>{
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await manager?.close();
  });
  noLinks(t);
  const url='http://127.0.0.1:'+server.address().port;
  const opts={dataDir:path.join(f.root,'state'),downloadDir:path.join(f.root,'downloads')};
  manager=await new DownloadManager(opts).init();
  await manager.add({url:url+'/large.zip'});await manager.add({url:url+'/small.zip'});
  const deadline=Date.now()+30000;
  while (manager.running.size || manager.list().some(task=>task.status==='queued')) {
    if(Date.now()>deadline) assert.fail('manager did not settle');
    await delay(20);
  }
  await manager.close();manager=await new DownloadManager(opts).init();
  const [large,small]=manager.list();
  assert.equal(large.status,'failed');assert.equal(large.downloadedBytes,0);
  assert.equal(hits.filter(url=>url==='/large.zip').length,1);
  assert.equal(small.status,'completed');assert.deepEqual(await fs.readFile(small.path),body);
  assert.deepEqual(await fs.readdir(opts.downloadDir),['small.zip']);
});
