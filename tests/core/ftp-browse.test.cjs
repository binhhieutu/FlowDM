'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFtpFixture } = require('../helpers/ftp-fixture.cjs');
const { listFtp } = require('../../src/core/ftp-download.cjs');
const { createFtpBrowser } = require('../../src/desktop/ftp-browse.cjs');

test('FTP and explicit FTPS browse real passive listings, keeping credentials out of the result', async t => {
  const anonymous = await createFtpFixture(t);
  const root = await createFtpBrowser({}).list({url:new URL('/',anonymous.url).href});
  assert.equal(root.entries[0].url,anonymous.url);
  assert.equal(anonymous.commands.some(c=>c.verb==='RETR'),false);
  for (const secure of [false,true]) {
    const credentials = {user:'student',password:'lab-only-pass'};
    const f = await createFtpFixture(t,{secure,...credentials});
    const url = new URL('/',f.url).href;
    if (secure) await assert.rejects(createFtpBrowser({}).list({url,credentials}),/FTPS/);
    const service = createFtpBrowser({}, input => listFtp({...input,...(secure?{tlsOptions:{ca:f.cert}}:{})}));
    const result = await service.list({url,credentials});
    assert.equal(result.parent,null);
    assert.deepEqual(result.entries,[{name:'ảnh.bin',url:f.url,isDirectory:false,size:f.state.body.length}]);
    assert.doesNotMatch(JSON.stringify(result),/student|lab-only-pass/);
    assert.equal(f.commands.some(c=>c.verb==='RETR'),false);
    await assert.rejects(service.list({url,credentials:{...credentials,password:'wrong'}}),error=>!/wrong|student/.test(error.message));
  }
});
test('directory navigation keeps host, scheme and encoded path; untrusted names cannot escape',async()=>{
  const service = createFtpBrowser({},async()=>['.','..','a/b','a\\b','x\r\nY','x\0','bad\u202Epdf','ảnh #1?%.pdf','folder'].map(name=>({name,isDirectory:name==='folder',size:7})));
  const result = await service.list({url:'ftps://localhost:2021/one/two/'});
  assert.equal(result.parent,'ftps://localhost:2021/one/');
  assert.deepEqual(result.entries.map(item=>item.url).sort(),['ftps://localhost:2021/one/two/%E1%BA%A3nh%20%231%3F%25.pdf','ftps://localhost:2021/one/two/folder/']);
  assert.equal(result.skipped,7);
  const tooLarge = createFtpBrowser({},async()=>Array.from({length:1500},()=>({name:'a'.repeat(900)})));
  await assert.rejects(tooLarge.list({url:'ftp://localhost/'}),/quá lớn/);
  assert.equal(tooLarge.busy,false);
});
test('invalid parameters or proxy prevent contact; one cancellable bounded listing',async()=>{
  let count=0;
  const manager={};
  const service=createFtpBrowser(manager,async({signal})=>{
    count++;await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    return [];
  });
  const url='ftp://localhost/';
  for(const input of [null,{}, {url,tlsOptions:{}},{url,credentials:{user:'',password:'abc'}},{url,credentials:{user:'a',password:'b',extra:1}},
    {url,credentials:{user:'u',password:'x'.repeat(257)}},...['https://example.org/','ftp://a:b@site/','ftp://host/%0A','ftp://host/?secret','ftp://host/#secret','ftp://host/%2f..','ftps:///test'].map(url=>({url}))]){
    await assert.rejects(service.list(input));
  }
  manager.proxy={};await assert.rejects(service.list({url}),/proxy/i);manager.proxy=null;
  manager.configuring=true;await assert.rejects(service.list({url}));manager.configuring=false;
  assert.equal(count,0);
  const pending=service.list({url});assert.equal(service.busy,true);
  await assert.rejects(service.list({url}));assert.equal(count,1);service.cancel();
  await assert.rejects(pending);assert.equal(service.busy,false);
});
