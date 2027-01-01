'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createFtpFixture } = require('../helpers/ftp-fixture.cjs');
const { createProxyFixture } = require('../helpers/proxy-fixture.cjs');
const { testCertificate } = require('../helpers/tls-fixture.cjs');
const { createProxy, withProxy } = require('../../src/core/proxy.cjs');
const { DownloadManager } = require('../../src/core/download-manager.cjs');
const { createFtpBrowser } = require('../../src/desktop/ftp-browse.cjs');
const { listFtp, inspectFtp, downloadFtp } = require('../../src/core/ftp-download.cjs');
const { inputOptions } = require('../../src/core/policy.cjs');

async function proxy(t, config) {
  const upstream = await createProxyFixture(t, { requireAuth:true, ...config });
  const gateway = await createProxy(upstream.config);
  t.after(() => gateway.close());
  return { upstream, gateway, run:fn=>withProxy(gateway.url, fn) };
}
async function waitFor(manager, id, predicate) {
  for (let i=0; i<500; i++) {
    const task = manager.list().find(item=>item.id === id);
    if (predicate(task)) return task;
    await delay(20);
  }
  throw Error('Timed out waiting for FTP state');
}
test('implicit FTPS starts TLS before greeting, rejects untrusted control, and protects both data operations',async t=>{
  const f = await createFtpFixture(t, { secure:'implicit' });
  const url = f.url;
  const options = { url, tlsOptions:{ ca:f.cert } };
  await assert.rejects(inspectFtp({ url }), /certificate/i);
  assert.equal(f.commands.length,0);
  assert.equal((await inspectFtp(options)).secure,true);
  const entries = await listFtp({ ...options, url:new URL('/',url).href });
  assert.equal(entries[0].name,'ảnh.bin');
  const task = await downloadFtp({ ...options, partialPath:f.partialPath });
  assert.equal(task.secure,true);
  assert.deepEqual(await fs.readFile(f.partialPath),f.state.body);
  assert.equal(f.commands.some(x=>x.verb==='AUTH'),false);
  assert.ok(f.commands.some(x=>x.verb==='PROT'&&x.value==='P'));
});
for (const socks of [false,true]) for (const secure of [false,true,'implicit']) {
  test((socks?'SOCKS5':'CONNECT')+' routes FTP control and passive data for '+String(secure)+' TLS',async t=>{
    const f=await createFtpFixture(t,{secure,disableEpsv:socks,pasvHost:'192,0,2,41'});
    const p=await proxy(t,{socks});
    const options = secure ? {tlsOptions:{ca:f.cert}} : {};
    const manager={proxy:p.gateway, network:p.run};
    const browser=createFtpBrowser(manager,input=>listFtp({...input,...options}));
    const listing=await browser.list({url:new URL('/',f.url).href});
    assert.equal(listing.entries[0].url,f.url);
    await p.run(()=>downloadFtp({...options,url:f.url,partialPath:f.partialPath}));
    assert.deepEqual(await fs.readFile(f.partialPath),f.state.body);
    const routes=p.upstream.events.filter(e=>e.type===(socks?'socks-connect':'http-connect'));
    assert.equal(routes.length,4);
    const dests=routes.map(e=>socks?e.host+':'+e.port:e.url);
    assert.ok(dests.every(address=>address.startsWith('127.0.0.1:')));
    assert.equal(dests.filter(address=>address===new URL(f.url).host).length,2);
    assert.equal(f.commands.filter(x=>x.verb==='PASV').length,socks?2:0);
    assert.equal(f.commands.some(x=>x.verb==='AUTH'),secure===true);
  });
}
test('implicit FTPS rejects an untrusted data certificate over an authenticated proxy',async t=>{
  const wrong=await createFtpFixture(t);
  const f=await createFtpFixture(t,{secure:'implicit',dataCertificates:await testCertificate(wrong.root)});
  const p=await proxy(t,{socks:true});
  await assert.rejects(p.run(()=>downloadFtp({url:f.url,partialPath:f.partialPath,tlsOptions:{ca:f.cert}})),/TLS|certificate/i);
  assert.equal((await fs.stat(f.partialPath)).size,0);
});
test('refused proxies and active mode never open direct FTP sockets; errors hide secrets',async t=>{
  const f=await createFtpFixture(t);
  const p=await proxy(t,{reject:true});
  await assert.rejects(p.run(()=>listFtp({url:f.url})),error=>/proxy/i.test(error.message)&&!/fixture-pass|fixture-user/.test(error.message));
  await assert.rejects(p.run(()=>downloadFtp({url:f.url,partialPath:f.partialPath,ftpMode:'active'})),/proxy/i);
  assert.equal(f.state.connections,0);
  assert.equal(p.upstream.events.length,1);
});
test('abort during proxy handshake closes promptly without contacting origin',async t=>{
  const f=await createFtpFixture(t), p=await proxy(t,{silent:true});
  const controller = new AbortController();
  const before = Date.now();
  const pending = p.run(()=>listFtp({url:f.url,signal:controller.signal}));
  const cancelled=assert.rejects(pending,/cancelled/);
  await delay(60);controller.abort();
  await cancelled;
  assert.ok(Date.now()-before<2500);
  assert.equal(f.state.connections,0);
});
test('FTP through authenticated proxy survives restart with REST and no direct fallback', async t=>{
  let manager; t.after(()=>manager?.close());
  const f = await createFtpFixture(t,{body:Buffer.alloc(512*1024,28),delay:8});
  const upstream=await createProxyFixture(t,{socks:true,requireAuth:true});
  const settings={dataDir:path.join(f.root,'state'),downloadDir:path.join(f.root,'files')};
  manager = await new DownloadManager(settings).init();
  await manager.configure({proxy:upstream.config});
  const task=await manager.add({url:f.url});
  await waitFor(manager,task.id,t=>t.downloadedBytes>=16384||t.status==='failed');
  const paused = await manager.pause(task.id);
  assert.ok(paused.downloadedBytes>0);
  await manager.close();
  manager=await new DownloadManager(settings).init();
  await assert.rejects(manager.resume(task.id),/proxy/i);
  const restored=manager.list()[0];
  assert.equal(restored.downloadedBytes,paused.downloadedBytes);
  await manager.configure({proxy:upstream.config});
  await manager.resume(task.id);
  const done=await waitFor(manager,task.id,t=>['completed','failed'].includes(t.status));
  assert.equal(done.status,'completed',done.error);
  assert.deepEqual(await fs.readFile(done.path),f.state.body);
  assert.equal(f.transfers.at(-1).start,paused.downloadedBytes);
  assert.equal(upstream.events.filter(e=>e.type==='socks-connect').length,4);
  assert.doesNotMatch(await fs.readFile(path.join(settings.dataDir,'downloads.json'),'utf8'),/fixture-user|fixture-pass/);
});
for (const secure of [false,true,'implicit']) test('opt-in active FTP uses EPRT or IPv4 PORT and keeps TLS verification '+String(secure),async t=>{
  const f=await createFtpFixture(t,{secure,active:true,legacyPort:!secure});
  const opts={ftpMode:'active',...(secure?{tlsOptions:{ca:f.cert}}:{})};
  const browser=createFtpBrowser({},input=>listFtp({...input,...opts}));
  const list=await browser.list({url:new URL('/',f.url).href,ftpMode:'active'});
  assert.equal(list.entries[0].url,f.url);
  await downloadFtp({...opts,url:f.url,partialPath:f.partialPath});
  assert.deepEqual(await fs.readFile(f.partialPath),f.state.body);
  assert.equal(f.commands.some(x=>x.verb==='EPSV'||x.verb==='PASV'),false);
  assert.equal(f.commands.filter(x=>x.verb==='EPRT').length,2);
  assert.equal(f.commands.some(x=>x.verb==='PORT'),!secure);
});
test('FTPS stops before RETR when the server refuses data protection, direct or proxied',async t=>{
  const f=await createFtpFixture(t,{secure:true,rejectProtection:true});
  const p=await proxy(t,{});
  const opts={url:f.url,partialPath:f.partialPath,tlsOptions:{ca:f.cert}};
  await assert.rejects(downloadFtp(opts),/protection|534/i);
  await assert.rejects(p.run(()=>downloadFtp(opts)),/protection|534/i);
  assert.equal(f.commands.some(command=>command.verb==='RETR'),false);
  assert.equal(p.upstream.events.length,1);
});
test('bad EPSV replies and privileged destinations never open a proxy data channel',async t=>{
  const p=await proxy(t,{});
  for(const epsvReply of ['229 Invalid port (|||80|)','229 Oversized port (|||65536|)','229 Missing port','200 Wrong reply (|||2300|)']) {
    const f=await createFtpFixture(t,{epsvReply});
    await assert.rejects(p.run(()=>downloadFtp({url:f.url,partialPath:f.partialPath})),/proxy/i);
    assert.equal(f.transfers.length,0);
  }
  assert.equal(p.upstream.events.length,4);
});
test('aborting an active transfer preserves a resumable prefix and closes its listener',async t=>{
  const f=await createFtpFixture(t,{active:true});
  const controller=new AbortController();
  const options={url:f.url,partialPath:f.partialPath,ftpMode:'active'};
  let checkpoint;
  await assert.rejects(downloadFtp({...options,signal:controller.signal,onProgress:value=>{
    if(value.downloadedBytes>0){checkpoint=value;controller.abort();}
  }}),/cancelled/);
  assert.ok(checkpoint.downloadedBytes>0&&checkpoint.downloadedBytes<f.state.body.length);
  assert.equal((await fs.stat(f.partialPath)).size,checkpoint.downloadedBytes);
  await downloadFtp({...options,startOffset:checkpoint.downloadedBytes,expectedIdentity:checkpoint.identity});
  assert.equal(f.transfers.at(-1).start,checkpoint.downloadedBytes);
  assert.deepEqual(await fs.readFile(f.partialPath),f.state.body);
});
test('FTP mode and protocol are validated and persisted without downgrading TLS',async t=>{
  let manager; t.after(()=>manager?.close());
  const f=await createFtpFixture(t,{secure:'implicit'});
  const url=f.url;
  const settings={dataDir:path.join(f.root,'state'),downloadDir:path.join(f.root,'files')};
  manager=await new DownloadManager(settings).init();
  assert.equal(inputOptions({url},f.root).mediaType,'ftp');
  for (const value of ['ftps+implicit:///x', 'ftps+implicit://host:0/x','ftps+implicit://user:pass@localhost/x',url+'?k=v',url+'%0aDELE']) {
    assert.throws(()=>inputOptions({url:value}, f.root));
  }
  await assert.rejects(manager.add({url,ftpMode:'automatic'}));
  await assert.rejects(manager.add({url:'https://example.org/file',ftpMode:'active'}));
  const task=await manager.add({url,startPaused:true,ftpMode:'active'});
  await manager.close();
  manager=await new DownloadManager(settings).init();
  const restored=manager.list()[0];
  assert.equal(restored.id,task.id);
  assert.equal(restored.ftpMode,'active');
  assert.equal(restored.url,url);
  assert.equal(restored.status,'paused');
  assert.equal(f.state.connections,0);
});
