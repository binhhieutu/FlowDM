'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseEF2, validatePalette, translate, localizedMenu } = require('../../src/ui/desktop-options.js');
const { readLaunchLinks } = require('../../src/desktop/library.cjs');
const { dropLinks, checkPreferences } = require('../../src/desktop/drop-target.cjs');

test('EF2 reads only explicit block URLs, discarding arbitrary headers', () => {
  assert.equal(parseEF2('\ufeff<\r\nhttps://host.test/a?x=1\r\nCookie: private\r\nreferer: https://other/\r\n>\r\n<\nhttp://test/b\n>\n'), 'https://host.test/a?x=1\nhttp://test/b');
  for (const text of ['\n', 'bad', '<\nhttps://host\n', '<\nfile:///x\n>', '<\nhttps://a:b@test/\n>', '<\nhttps://test\nPOST: x\n>', '<\nhttps://test\n<\n>', '<\nhttps://test\nhttps://other\n>', '<\nhttp://x\n>\n'.repeat(1001)]) assert.throws(() => parseEF2(text));
});
test('desktop link ingress accepts a single explicit action and rejects unsafe schemes', () => {
  assert.deepEqual(readLaunchLinks(['app','flowdm://add?url=https%3A%2F%2Fa.test%2Fb%3Fx%3D1%26y%3D2']), ['https://a.test/b?x=1&y=2']);
  for (const bad of ['flowdm://other?url=https://a', 'flowdm://add?url=file:///path', 'flowdm://add?url=https://a&url=https://b', 'flowdm://add?url=https://user:pw@a', 'flowdm://add?url=https://a&run=1']) assert.deepEqual(readLaunchLinks(['app', bad]), []);
  assert.deepEqual(dropLinks('#comment\r\nhttps://example.org\r\nhttp://b.test/'), ['https://example.org/','http://b.test/']);
  for (const input of [null, {}, '', 'file:///tmp/x','--add\nhttps://x','https://x\nfile:///path','a'.repeat(600000)]) assert.deepEqual(dropLinks(input),[]);
  for (const input of [null,{}, {lang:'en',drop:true,shortcut:0},{lang:'fr',drop:true,shortcut:true}]) assert.throws(()=>checkPreferences(input));
  assert.equal(checkPreferences({lang:'en',drop:false,shortcut:true}).lang,'en');
});
test('external palette is data only with readable text colors', () => {
  assert.deepEqual(validatePalette({name:'Ocean',accent:'#123456',selection:'#e0f5ff'}),{name:'Ocean',accent:'#123456',selection:'#e0f5ff'});
  for (const value of [null,{}, {accent:'#111111',selection:'#222222'},{accent:'#ffffff',selection:'#EEEEEE'}, {accent:'url(x)',selection:'#EEEEEE'}, {accent:'#111111',selection:'#FFFFFF',css:'stuff'}]) assert.throws(()=>validatePalette({name:'x',...value}));
});
test('menu translation preserves actions and source strings',()=>{
  const callback=()=>1, menu=[{label:'Tệp',submenu:[{label:'Thêm liên kết', click:callback},{type:'separator'}]}];
  const copy=localizedMenu(menu,'en');
  assert.equal(copy[0].label,'File'); assert.equal(copy[0].submenu[0].label,'Add link');
  assert.equal(copy[0].submenu[0].click,callback); assert.equal(menu[0].label,'Tệp');
  assert.equal(translate('other','en'),'other'); assert.equal(translate('Tệp','vi'),'Tệp');
});
