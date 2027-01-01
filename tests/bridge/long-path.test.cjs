'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createBridge, CONFIG_NAME } = require('../../src/bridge/server.cjs');
const { dispatch } = require('../../src/bridge/client.cjs');

test('private IPC survives macOS-length temp paths, repeated starts and invalid config writes', async t => {
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'flowdm-long-ipc-'));
    const originalTmp=process.env.TMPDIR;
    const longRoot=path.join(root,'á'.repeat(42),'flowdm-browser-e2e-ZvjQxw');
    const dataDir=path.join(longRoot,'app','state');
    const options={dataDir,onAdd:()=>{throw Error('preview must not add');},
      onPreviewBatch:input=>({previewId:'e2e',count:input.urls.length})};
    const bridges=[];
    t.after(async()=>{
      if(originalTmp===undefined) delete process.env.TMPDIR; else process.env.TMPDIR=originalTmp;
      for (const bridge of bridges) await bridge.close();
      await fs.rm(root,{recursive:true,force:true});
    });
    await fs.mkdir(longRoot,{recursive:true});
    process.env.TMPDIR=longRoot;
    for(const id of ['preview1','preview2']){
      const bridge=await createBridge(options);bridges.push(bridge);
      const config=JSON.parse(await fs.readFile(path.join(dataDir,CONFIG_NAME),'utf8'));
      const dir=path.dirname(config.endpoint);
      if (process.platform==='win32') assert.ok(config.endpoint.startsWith('\\\\.\\pipe\\flowdm-'));
      else {
        assert.ok(Buffer.byteLength(config.endpoint)<=103);
        assert.equal((await fs.stat(dir)).mode & 0o777,0o700);
        assert.equal((await fs.stat(config.endpoint)).mode & 0o777,0o600);
        assert.equal((await fs.stat(bridge.configPath)).mode & 0o777,0o600);
      }
      const response=await dispatch(config,{schema:1,op:'previewBatch',request_id:id,payload:{urls:['https://example.org/file']}});
      assert.deepEqual(response,{request_id:id,ok:true,payload:{previewId:'e2e',count:1}});
      await bridge.close();await bridge.close();
      if (process.platform!=='win32') await assert.rejects(fs.stat(dir),{code:'ENOENT'});
    }
    await fs.mkdir(path.join(dataDir,CONFIG_NAME));
    await assert.rejects(createBridge(options),error=>['EISDIR','EPERM','EACCES'].includes(error.code));
    if (process.platform!=='win32') await assert.rejects(dispatch({endpoint:path.join(dataDir,'bridge.sock'),secret:'test'},{}),/Invalid local bridge/);
  });
