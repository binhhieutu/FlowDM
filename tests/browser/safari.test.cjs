'use strict';
const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const { spawnSync }=require('node:child_process');
const { readLaunchLinks }=require('../../src/desktop/library.cjs');
const { previewAddress }=require('../../safari-extension/preview.js');
const { xcodeArgs, exportSafari }=require('../../scripts/export-safari.cjs');

async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-safari-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return path.join(root,'export');
}
test('Safari previews one public URL in the desktop add dialog and omits fragments',()=>{
  const result=previewAddress('  https://EXAMPLE.org/tệp.zip#local  ');
  assert.deepEqual(readLaunchLinks([result.uri]),['https://example.org/t%E1%BB%87p.zip']);
  assert.equal(result.url,'https://example.org/t%E1%BB%87p.zip');
  assert.deepEqual(readLaunchLinks([previewAddress('http://127.0.0.1:8800/demo.bin').uri]),['http://127.0.0.1:8800/demo.bin']);
  for(const value of ['file:///tmp/demo','javascript:0','ftp://example.org/','flowdm://add?url=foo',
    'https://u:p@example.org/file','https://example.org/f?token=secret','https://example.org/file\nhttps://evil.org/',
    'https://ex.org/'+ 'a'.repeat(32768),'https://example.org/%0afile','https://example.org\\test',null,{}]) {
    assert.throws(()=>previewAddress(value));
  }
});
test('Safari export has no native host, interception, remote scripts, persistent storage or broad permissions',async t=>{
  const output=await fixture(t);
  const cmd=spawnSync(process.execPath,['scripts/export-safari.cjs','--output',output],{encoding:'utf8'});
  assert.equal(cmd.status,0,cmd.stderr);
  const dir=path.join(output,'extension');
  const manifest=JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8'));
  assert.equal(manifest.manifest_version,3);
  assert.deepEqual(manifest.permissions,['activeTab']);
  assert.equal(manifest.version,require('../../package.json').version);
  for(const key of ['background','host_permissions','content_scripts','optional_permissions','externally_connectable']) assert.equal(manifest[key],undefined);
  const html=await fs.readFile(path.join(dir,manifest.action.default_popup),'utf8');
  assert.doesNotMatch(html,/\son\w+=|src="https?:/i);
  assert.deepEqual((await fs.readdir(dir)).sort(),['icon.png','manifest.json','popup.css','popup.html','popup.js','preview.js']);
  const code=await fs.readFile(path.join(dir,'popup.js'),'utf8');
  assert.doesNotMatch(code,/fetch\(|cookies|localStorage|sendNativeMessage|webRequest|clipboard|innerHTML|downloads\./);
  await assert.rejects(exportSafari({output}),{code:'EEXIST'});
});
test('Safari conversion is macOS-only and uses local Xcode without overwrite, signing or launch',async t=>{
  const output=await fixture(t);
  const args=xcodeArgs(output);
  for(const value of ['--macos-only','--no-open','--no-prompt','--swift','--copy-resources',path.join(output,'extension')])assert.ok(args.includes(value));
  assert.equal(args.includes('--force'),false);
  if(process.platform!=='darwin'){
    await assert.rejects(exportSafari({output,xcode:true}),/macOS/);
    await assert.rejects(fs.stat(output),{code:'ENOENT'});
  }
  const invalid=spawnSync(process.execPath,['scripts/export-safari.cjs','--output',output,'--publish'],{encoding:'utf8'});
  assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/Usage/);
});
