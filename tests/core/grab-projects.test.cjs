'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { BatchService } = require('../../src/core/batch-service.cjs');

const seed = 'https://example.org/public/';
const project = { name: 'Ảnh bìa', seed, intervalMinutes: 5, include: 'jpg,png', assets: true, maxDepth: 1, maxPages: 2 };
async function setup(t, crawl) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-grab-project-'));
  const manager = { network: fn => fn(), preferenceInfo: () => ({ proxy: null }), list: () => [], add: () => assert.fail('No implicit downloads') };
  let now = 1000000;
  const options = { dataDir, crawl, clock: () => now };
  let service = new BatchService(manager, options);
  t.after(async () => {
    await service.close();
    assert.equal(path.dirname(dataDir), path.resolve(os.tmpdir()));
    assert.ok(path.basename(dataDir).startsWith('flowdm-grab-project-'));
    await fs.rm(dataDir, { recursive: true, force: true });
  });
  await service.init();
  return {
    service, manager, dataDir, advance: ms => { now += ms; },
    reload: async () => { await service.close(); service = new BatchService(manager, options); await service.init(); return service; }
  };
}

test('periodic discovery survives restart, only stages new public URLs and never marks unread links implicitly', async t => {
  let runs = 0;
  const f = await setup(t, async function* (options) {
    assert.equal(options.seed, seed); assert.equal(options.assets, true);
    runs++;
    const names = ['a.JPG', 'a.JPG#dup', 'tracked.jpg?token=private', 'wrong.zip', runs > 1 ? 'b.png' : 'a.JPG'];
    yield { links: names.map(name => ({ url: seed + name })) };
  });
  let service = f.service;
  const { id } = await service.saveProject(project);
  assert.equal(runs, 0);
  f.advance(300001);
  await Promise.all([service.checkProjects(), service.checkProjects()]);
  await service.worker;
  assert.equal(runs, 1);
  assert.deepEqual((await service.readProject({ id })).urls, [seed + 'a.JPG']);
  assert.equal(service.listProjects()[0].ignored, 1);
  assert.doesNotMatch(await fs.readFile(path.join(f.dataDir, 'grab-projects.json'), 'utf8'), /token|private/);
  service = await f.reload();
  assert.equal(service.listProjects()[0].pendingCount, 1);
  await service.checkProjects(); assert.equal(runs, 1);
  await service.readProject({ id, reviewed: [seed + 'a.JPG'] });
  f.advance(300000);
  await service.checkProjects(); await service.worker;
  assert.deepEqual((await service.readProject({ id })).urls, [seed + 'b.png']);
  await service.saveProject({ ...project, id, maxDepth: 0, include:'jpg, png' });
  await assert.rejects(service.saveProject({ ...project, id, seed:seed+'other/' }),/dự án mới/i);
  assert.deepEqual((await service.readProject({ id })).urls, [seed + 'b.png']);
  await service.saveProject({ ...project, id, intervalMinutes: 0 });
  f.advance(900000); await service.checkProjects(); assert.equal(runs, 2);
  await service.removeProject({ id });
  service = await f.reload(); assert.deepEqual(service.listProjects(), []);
});

test('invalid projects, saved private URLs, arbitrary task fields and route changes fail closed', async t => {
  const f = await setup(t, async function* () { assert.fail('Route mismatch must not reach the network'); });
  for (const patch of [
    { seed: seed + '?token=private' }, { seed: 'file:///secret' }, { seed: 'https://user:pass@example.org/' },
    { intervalMinutes: 1 }, { intervalMinutes: 10081 }, { maxDepth: 3 }, { maxPages: 101 },
    { name: '' }, { assets: 'yes' }, { route: 'direct' }, { headers: {} }, { id: 'missing' }
  ]) await assert.rejects(f.service.saveProject({ ...project, ...patch }));
  const { id } = await f.service.saveProject(project);
  await assert.rejects(f.service.saveProject(project));
  await assert.rejects(f.service.readProject({ id, reviewed: [seed + 'nope'] }));
  f.manager.preferenceInfo = () => ({ proxy: { type: 'http', host: 'proxy.test', port: 8080 } });
  f.advance(300000); await f.service.checkProjects();
  assert.equal(f.service.listProjects()[0].routeBlocked, true);
  assert.throws(() => f.service.startGrab({ projectId: id }));
});

test('stopping an active scheduled scan cancels it and preserves old previews without starting a second worker', async t => {
  let runs = 0;
  const f = await setup(t, async function* ({ signal }) {
    runs++;
    if (runs === 1) { yield { links: [{ url: seed + 'first.jpg' }] }; return; }
    yield { links: [{ url: seed + 'interrupted.jpg' }] };
    if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    signal.throwIfAborted();
  });
  const service = f.service;
  const { id } = await service.saveProject(project);
  service.startGrab({ projectId: id }); await service.worker;
  f.advance(300000); await service.checkProjects();
  const job = service.listGrabs()[0]; assert.equal(job.projectId, id);
  assert.throws(() => service.startGrab({ seed }), /busy/i);
  await service.cancelGrab({ id: job.id });
  assert.equal(service.listGrabs()[0].status, 'cancelled');
  assert.deepEqual((await service.readProject({ id })).urls, [seed + 'first.jpg']);
  await service.checkProjects(); assert.equal(runs, 2);
});
