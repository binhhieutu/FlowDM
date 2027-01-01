'use strict';
// Run only from the isolated, newly attached CI volume script.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { preflightPublication, publish } = require('../src/core/publication.cjs');
const { localFileSystem } = require('../src/core/windows-publication.cjs');
(async () => {
  const [root, type] = process.argv.slice(2);
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.ok(/^[A-Z]:\\$/.test(root) && ['FAT32', 'EXFAT'].includes(type));
  const dir = await fs.mkdtemp(path.join(root, 'flowdm-ci-'));
  const source = path.join(dir, 'tệp.part'), target = path.join(dir, 'đã xong.bin');
  assert.equal(await localFileSystem(target), type);
  const probe = await preflightPublication(target);
  assert.equal(probe.method, 'windows-move');
  const data = Buffer.alloc(1024 * 1024, 29);
  await fs.writeFile(source, data, { flag: 'wx' });
  await publish(source, target, probe);
  assert.deepEqual(await fs.readFile(target), data);
  await fs.writeFile(source, 'second', { flag: 'wx' });
  await assert.rejects(publish(source, target, probe));
  assert.deepEqual(await fs.readFile(target), data);
  assert.equal(await fs.readFile(source,'utf8'), 'second');
  if (type === 'FAT32') await assert.rejects(preflightPublication(target, { size: 2 ** 32 }));
  console.log(type, 'publication, conflict and size guard passed');
})().catch(error => { console.error(error); process.exitCode=1; });
