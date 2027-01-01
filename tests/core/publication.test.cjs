'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {publish,preflightPublication,publicationCapabilities,validatePublicationSize}=require('../../src/core/publication.cjs');
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-publication-'));t.after(async()=>{assert.equal(path.dirname(root),os.tmpdir());assert.ok(path.basename(root).startsWith('flowdm-publication-'));await fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});});const partial=path.join(root,'dữ liệu.part'),destination=path.join(root,'tệp hoàn tất.bin');await fs.writeFile(partial,'complete payload');return{root,partial,destination};}
test('FAT publication requires Windows and a successful probe, with an explicit FAT32 size limit',async t=>{
  const f=await fixture(t);
  assert.equal(publicationCapabilities('NTFS').method,'hard-link');
  assert.equal(publicationCapabilities('unknown').supported,null);
  assert.equal(publicationCapabilities('unknown').requiresProbe,true);
  for(const type of ['FAT32','exFAT']) {
    assert.equal(publicationCapabilities(type).supported,process.platform==='win32' ? null : false);
    assert.equal(publicationCapabilities(type).method,process.platform==='win32' ? 'windows-move' : null);
    if(process.platform!=='win32') await assert.rejects(preflightPublication(f.destination,{fileSystemType:type}),{code:'UNSUPPORTED_DESTINATION_FILESYSTEM'});
  }
  assert.equal(publicationCapabilities('FAT32').maxFileBytes,4294967295);
  assert.throws(()=>validatePublicationSize('FAT32',4294967296),{code:'FILE_TOO_LARGE_FOR_FILESYSTEM'});
  validatePublicationSize('FAT32',4294967295);
  validatePublicationSize('exFAT',4294967296);
  validatePublicationSize('FAT32',0);
  for (const invalid of [-1,1.2,NaN,'10']) assert.throws(()=>validatePublicationSize('FAT32',invalid));
  assert.equal(await fs.readFile(f.partial,'utf8'),'complete payload');
});
test('publication flushes and commits exact Unicode path without overwriting existing data',async t=>{const f=await fixture(t);await preflightPublication(f.destination);await publish(f.partial,f.destination);assert.equal(await fs.readFile(f.destination,'utf8'),'complete payload');await assert.rejects(fs.stat(f.partial),{code:'ENOENT'});await fs.writeFile(f.partial,'another payload');await assert.rejects(publish(f.partial,f.destination),{code:'EEXIST'});assert.equal(await fs.readFile(f.partial,'utf8'),'another payload');assert.equal(await fs.readFile(f.destination,'utf8'),'complete payload');});
test('publication preserves partial and cleans staging after disk-full and permission failures',async t=>{const f=await fixture(t),copy=fs.copyFile,link=fs.link;try{fs.copyFile=async(source,target,...args)=>{if(source===f.partial){await fs.writeFile(target,'short');throw Object.assign(Error('disk full'),{code:'ENOSPC'});}return copy(source,target,...args);};await assert.rejects(publish(f.partial,f.destination),{code:'ENOSPC'});fs.copyFile=copy;fs.link=async(source,target)=>{if(target===f.destination)throw Object.assign(Error('denied'),{code:'EACCES'});return link(source,target);};await assert.rejects(publish(f.partial,f.destination),{code:'EACCES'});}finally{fs.copyFile=copy;fs.link=link;}assert.equal(await fs.readFile(f.partial,'utf8'),'complete payload');assert.deepEqual((await fs.readdir(f.root)).sort(),[path.basename(f.partial)]);});
test('destination creation race never overwrites the racing entry or drops partial',async t=>{const f=await fixture(t),link=fs.link;try{fs.link=async(source,target)=>{if(target===f.destination)await fs.writeFile(target,'racing entry',{flag:'wx'});return link(source,target);};await assert.rejects(publish(f.partial,f.destination),{code:'EEXIST'});}finally{fs.link=link;}assert.equal(await fs.readFile(f.destination,'utf8'),'racing entry');assert.equal(await fs.readFile(f.partial,'utf8'),'complete payload');});
test('preflight refuses missing hard-link capability and leaves no probe files',async t=>{const f=await fixture(t),link=fs.link;try{fs.link=async()=>{throw Object.assign(Error('unsupported'),{code:'EOPNOTSUPP'});};await assert.rejects(preflightPublication(f.destination),{code:'UNSUPPORTED_DESTINATION_FILESYSTEM'});}finally{fs.link=link;}assert.deepEqual((await fs.readdir(f.root)).sort(),[path.basename(f.partial)]);});
