'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createCapture, parseCaptureRules } = require('../../extension/capture.js');
const { backgroundFixture } = require('../bridge/extension-fixture.cjs');

const defaults = { include: '', exclude: '', sites: '' };
const rules = patch => ({ ...defaults, ...patch });
const setRules = patch => ({ type: 'flowdm:captureRules', rules: rules(patch) });
const task = { id: 1, state: 'in_progress', danger: 'safe', filename: 'file.zip', url: 'https://target.test/file.zip', paused: false };
const web = { id: 'test-extension', url: 'https://target.test/', tab: { id: 1 } };

function fixture(mode, update, options) {
  const calls = [];
  const item = { ...task, ...update };
  const chrome = {
    runtime: { sendNativeMessage(host, data, done) {
      calls.push('send');
      options?.onSend?.(capture);
      done({ ok: true, request_id: data.request_id, payload: { id: 'durable' } });
    } },
    downloads: {
      search(q, done) { done([{ ...item }]); },
      pause(id, done) { calls.push('pause'); item.paused = true; options?.onPause?.(item); done(); },
      resume(id, done) { calls.push('resume'); item.paused = false; done(); },
      cancel(id, done) { calls.push('cancel'); item.state = 'interrupted'; item.error = 'USER_CANCELED'; done(); }
    }
  };
  const capture = createCapture(chrome, { automaticMode: mode, userAgent: () => '' });
  return { capture, calls, item, run: () => capture.automatic({ ...item }) };
}

test('rules accept common formats, compound suffixes, IDN and exact or wildcard hosts', () => {
  assert.deepEqual(parseCaptureRules(rules({ include: '.ZIP, *.7z; jpg\nzip', exclude: 'tar.gz', sites: 'A.TEST. *.x.test bücher.de [::1]' })),
    { include: 'zip 7z jpg', exclude: 'tar.gz', sites: 'a.test *.x.test xn--bcher-kva.de [::1]' });
  for (const input of [null, [], {}, { ...defaults, extra: 'x' }, rules({ include: 1 }), rules({ include: ['.zip'] }),
    rules({ sites: 'x.test/' }), rules({ sites: 'https://username:secret@a.test/?key=x' }), rules({ sites: '*.com' }),
    rules({ sites: 'a..b' }), rules({ sites: 'a#x' }), rules({ include: 'x.*' }), rules({ exclude: 'f..z' }),
    rules({ minKiB: '1' }), rules({ minKiB: -1 }), rules({ minKiB: 0.5 }), rules({ minKiB: 1073741825 }),
    rules({ sites: 'x'.repeat(4097) }), rules({ include: Array.from({ length: 129 }, (_, i) => 'txt' + i).join(' ') })]) {
    assert.throws(() => parseCaptureRules(input));
  }
});

for (const mode of ['pause-before-ack', 'ack-before-cancel']) {
  test(mode + ' minimum size uses bytes and refuses unknown or small downloads', async () => {
    for(const totalBytes of [-1, 0, undefined, 2047, 2048, 2049]) {
      const f=fixture(mode,{totalBytes});
      f.capture.settings.captureRules=parseCaptureRules(rules({minKiB:2}));
      assert.equal(await f.run(),totalBytes>=2048);
      if(!(totalBytes>=2048))assert.deepEqual(f.calls,[]);
    }
  });
  test(mode + ' keeps excluded extensions, disallowed hosts, and downloads during snooze in browser', async () => {
    for (const change of [
      { filename: 'file.bin' }, { filename: 'file.tar.gz' }, { filename: 'extensionless' },
      { referrer: 'https://reader.test/page' }, { url: 'https://a.b.source.test/x', finalUrl: task.url },
      { finalUrl: 'https://reader.test/download' }, { url: 'https://reader.test./download' }
    ]) {
      const f = fixture(mode, change);
      f.capture.settings.captureRules = rules({ include: 'zip gz', exclude: 'tar.gz', sites: '*.source.test reader.test' });
      assert.equal(await f.run(), false, JSON.stringify(change)); assert.deepEqual(f.calls, []);
    }
    const f = fixture(mode);
    f.capture.settings.snoozeUntil = Date.now() + 10000;
    assert.equal(await f.run(), false); assert.deepEqual(f.calls, []);
    assert.equal(await f.capture.send({ url: task.url }), true);
    assert.deepEqual(f.calls, ['send']);
  });
  test(mode + ' uses source host where available, exact domain boundaries and decoded URL fallback', async () => {
    const f = fixture(mode, { filename: '', url: 'https://notreader.test/Archive%2EZIP?fake=.exe', referrer: 'https://notcdn.example.org/' });
    f.capture.settings.captureRules = rules({ include: 'zip', exclude: 'exe', sites: 'reader.test *.cdn.example.org' });
    f.capture.settings.snoozeUntil = Date.now() - 1;
    f.capture.remember({ method: 'GET', url: f.item.url, initiator: 'https://reader.test' });
    assert.equal(await f.run(), false); assert.deepEqual(f.calls, []);
    f.capture.remember({ method: 'GET', url: f.item.url, documentUrl: 'https://cdn.example.org/' });
    assert.equal(await f.run(), true);
    assert.deepEqual(f.calls, mode === 'pause-before-ack' ? ['pause','send','cancel'] : ['send','cancel']);
  });
  test(mode + ' does not cancel browser ownership if a site is excluded while waiting for ACK', async () => {
    const f = fixture(mode, {}, { onSend: capture => { capture.settings.captureRules = rules({ sites: 'target.test' }); } });
    assert.equal(await f.run(), false);
    assert.deepEqual(f.calls, mode === 'pause-before-ack' ? ['pause','send','resume'] : ['send']);
  });
}

for (const phase of ['onPause', 'onSend']) {
  test('Chromium keeps browser download on URL, danger or privacy changes at ' + phase, async () => {
    for (const patch of [{finalUrl:'https://skip.test/a.zip'}, {finalUrl:'https://target.test/different.zip'}, {danger:'uncommon'}, {incognito:true}]) {
      const f = fixture('pause-before-ack', {}, { [phase]: () => Object.assign(f.item, patch) });
      f.capture.settings.captureRules = rules({sites:'skip.test'});
      assert.equal(await f.run(), false);
      assert.deepEqual(f.calls, phase === 'onPause' ? ['pause','resume'] : ['pause','send','resume']);
    }
  });
}

test('Chromium rechecks assigned filename after pause, preserving the browser fallback', async () => {
  const f = fixture('pause-before-ack', { filename: '' }, { onPause: item => { item.filename = 'C:\\Downloads\\sample.PDF'; } });
  f.capture.settings.captureRules = rules({ exclude: 'pdf' });
  assert.equal(await f.run(), false);
  assert.deepEqual(f.calls, ['pause', 'resume']);
  const assigned = fixture('pause-before-ack', { filename: '', url: 'https://target.test/export.php' }, { onPause: item => { item.filename = 'invoice.ZIP'; } });
  assigned.capture.settings.captureRules = rules({ include: 'zip' });
  assert.equal(await assigned.run(), true);
  assert.deepEqual(assigned.calls, ['pause', 'send', 'cancel']);
});

test('Chromium rechecks eligibility during async cookie lookup before sending a native request', async () => {
  const calls = [];
  const item = { ...task, paused: true };
  const chrome = {
    permissions: { async contains() { return true; } },
    cookies: { async getAll() { capture.settings.snoozeUntil = Date.now() + 5000; return [{name:'private',value:'cookie'}]; } },
    downloads: {
      pause(id, done) { calls.push('pause'); done(); },
      search(q, done) { done([item]); },
      resume(id, done) { calls.push('resume'); done(); }
    },
    runtime: { sendNativeMessage() { calls.push('send'); } }
  };
  const capture=createCapture(chrome,{timeoutMs:5});capture.grant('https://target.test');
  assert.equal(await capture.automatic(task), false);
  assert.deepEqual(calls,['pause','resume']);
});

test('extension settings validate all filter fields, refuse content scripts, persist timing and never cache signed URLs', async () => {
  const f = backgroundFixture();
  const apply = setRules({ include: '.PDF, .Zip', exclude: '.bin', sites: '*.a.test' });
  assert.equal((await f.message(apply, web)).ok, false);
  assert.equal((await f.message(apply)).ok, true);
  assert.equal(f.local.captureRules.include, 'pdf zip');
  const invalid = await f.message(setRules({ sites: 'https://a.test/?secret' }));
  assert.equal(invalid.ok, false); assert.doesNotMatch(invalid.error, /secret/);
  assert.equal(f.local.captureRules.sites, '*.a.test');
  const pause = minutes => ({ type: 'flowdm:capturePause', minutes });
  for (const minutes of [null, 2, -5, '5', Infinity]) assert.equal((await f.message(pause(minutes))).ok, false);
  assert.equal((await f.message(pause(5), web)).ok, false);
  for (const minutes of [5, 15, 60]) {
    const start = Date.now();
    assert.equal((await f.message(pause(minutes))).ok, true);
    assert.ok(f.local.snoozeUntil >= start + minutes * 60000);
    assert.ok(f.local.snoozeUntil <= Date.now() + minutes * 60000);
  }
  assert.equal((await f.message(pause(0))).ok, true); assert.equal(f.local.snoozeUntil, 0);
  assert.equal(f.local.autoCapture, true);
  assert.equal(JSON.stringify(f.local).includes('secret'), false);
  const before = f.local.captureRules;
  f.chrome.storage.local.set = async () => { throw Error('storage unavailable'); };
  assert.equal((await f.message(setRules({ exclude: 'mp4' }))).ok, false);
  const state = await f.message({ type: 'flowdm:state', tabId: 3 });
  assert.deepEqual(state.settings.captureRules, before);
});

test('image context menu hands off only explicit supported URLs and ignores private windows', async () => {
  const f = backgroundFixture(); f.listeners.installed();
  assert.ok(f.menus[0].contexts.includes('image'));
  const target = { menuItemId: 'flowdm-add', srcUrl: 'https://target.test/img.jpg' };
  await f.listeners.clicked(target, { incognito: true }); assert.equal(f.messages.length, 0);
  await f.listeners.clicked(target, { incognito: false }); assert.equal(f.messages.length, 1);
  assert.equal(f.messages[0].request.payload.url, target.srcUrl);
});

test('popup preserves unsaved exclusions across pause, error and unrelated settings edits, then handles expiration', async () => {
  const f=backgroundFixture();
  const controls=new Map();
  const node=()=>({value:'',children:[],append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;}});
  const document={createElement:node,querySelector(selector){
    if(!controls.has(selector))controls.set(selector,node());
    return controls.get(selector);
  }};
  const find=key=>document.querySelector('[data-testid="'+key+'"]');
  let clock=Date.now(), timer;
  const chrome={
    tabs:{async query(){return [{id:3,url:'https://site.test/page?not-for-logs'}];}},
    runtime:{sendMessage:f.message}
  };
  await vm.runInNewContext(fs.readFileSync('extension/popup.js','utf8'),{
    chrome,document,URL,Date:class extends Date{static now(){return clock;}},
    setTimeout:fn=>{timer=fn;return 1;},clearTimeout:()=>{timer=null;}
  },{filename:path.resolve('extension/popup.js')});
  find('capture-add-site').onclick();find('capture-add-site').onclick();
  assert.equal(find('capture-sites').value,'site.test');
  find('capture-include').value='*.JPG ;.Zip';find('capture-include').oninput();
  await find('connections').onchange({target:{value:'2'}});
  assert.equal(find('capture-include').value,'*.JPG ;.Zip');
  find('capture-snooze').value='5';
  await find('capture-pause').onclick();
  assert.match(find('capture-pause').textContent,/Tiếp tục/);
  assert.equal(find('capture-sites').value,'site.test');
  assert.equal(find('capture-paused').hidden,false);
  clock+=310000;timer();
  assert.equal(find('capture-paused').hidden,true);
  find('capture-sites').value='https://site.test/?token=abc';
  await find('capture-save').onclick();
  assert.match(find('capture-feedback').textContent,/tên miền/);
  assert.equal(find('capture-sites').value,'https://site.test/?token=abc');
  find('capture-sites').value='*.test.local';
  find('capture-min-size').value='32';
  await find('capture-save').onclick();
  assert.equal(find('capture-include').value,'jpg zip');
  assert.equal(f.local.captureRules.minKiB,32);
  find('capture-reset').onclick();assert.equal(find('capture-sites').value,'');
  assert.equal(f.local.captureRules.sites,'*.test.local');
  await find('capture-save').onclick();
  assert.equal(f.local.captureRules.sites,'');
  chrome.runtime.sendMessage=async()=>{throw Error('lost');};
  await find('capture-save').onclick();
  assert.equal(find('capture-save').disabled,false);
  assert.match(find('capture-feedback').textContent,/kết nối/);
});

test('new extension worker restores filters and snooze, corrupted values disable automatic capture safely', async () => {
  const restored=backgroundFixture();
  restored.local.captureRules=rules({include:'PDF zip',minKiB:65});
  restored.local.snoozeUntil=Date.now()+45000;
  const state=await restored.message({type:'flowdm:state'});
  assert.equal(state.settings.captureRules.include,'pdf zip');
  assert.equal(state.settings.captureRules.minKiB,65);
  assert.equal(state.settings.snoozeUntil,restored.local.snoozeUntil);
  for(const broken of [{captureRules:{sites:'?broken'}},{snoozeUntil:'unknown'}]){
    const f=backgroundFixture();Object.assign(f.local,broken);
    const result=await f.message({type:'flowdm:state'});
    assert.equal(result.settings.autoCapture,false);
    assert.match(result.status,/không hợp lệ/);
  }
});
