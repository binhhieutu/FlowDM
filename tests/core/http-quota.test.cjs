'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { DownloadManager } = require('../../src/core/download-manager.cjs');
const { Preferences } = require('../../src/core/preferences.cjs');
const MiB = 1024 ** 2;
const quota = { maxBytes: MiB, hours: 2 };

test('quota limits reject invalid intervals, unsafe sizes and additional properties', () => {
  const prefs = new Preferences(path.resolve('.'), path.resolve('files'));
  assert.deepEqual(prefs.snapshot().quota, { maxBytes: 0, hours: 1 });
  for (const patch of [{ hours: -1 }, { hours: 169 }, { hours: 1.5 }, { maxBytes: -1 }, { maxBytes: 128 }, { surprise: true }])
    assert.throws(() => prefs.validate({ ...prefs.snapshot(), quota: { ...quota, ...patch } }));
});
async function fixture(t) {
  let now = Date.UTC(2026, 0, 2, 5);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-http-quota-'));
  const requests = [];
  const body = Buffer.alloc(MiB + 65536);
  for (let n = 0; n < body.length; n++) body[n] = n % 251;
  const server = http.createServer((req, res) => {
    const ranged = !req.url.startsWith('/plain') && !req.url.startsWith('/unknown');
    const size = Number(req.url.split('/').at(-1));
    const match = ranged && /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    const start = match ? +match[1] : 0, end = match ? +match[2] : size - 1;
    requests.push({ name: req.url, probe: req.headers.range === 'bytes=0-0', start, end });
    res.writeHead(match ? 206 : 200, { ETag: '"quota-content"',
      ...(req.url.startsWith('/unknown') ? {} : { 'Content-Length': end - start + 1 }),
      ...(match ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size } : {}) });
    res.end(body.subarray(start, end + 1));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const options = { dataDir: path.join(root, 'state'), downloadDir: path.join(root, 'downloads'), clock: () => now };
  let manager = await new DownloadManager(options).init();
  t.after(async () => {
    await manager.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('flowdm-http-quota-'));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await manager.configure({ settings: { ...manager.preferenceInfo().settings, quota } });
  return { get manager() { return manager; }, options, body, requests,
    async restart() { await manager.close(); manager = await new DownloadManager(options).init(); },
    async add(kind, size, connections = 4) {
      return manager.add({ url: 'http://127.0.0.1:' + server.address().port + '/' + kind + '/' + size, connections });
    }, advance(hour) { now += 3600000 * hour; },
    async until(fn) {
      const deadline = Date.now() + 9000;
      while (!fn(manager.list())) { if (Date.now() > deadline) throw Error('Quota timeout: ' + JSON.stringify(manager.list())); await sleep(15); }
    } };
}
test('parallel direct downloads respect exact combined quota across restart, then resume without repeating ranges', async t => {
  const f = await fixture(t);
  const [a, b] = await Promise.all([f.add('large', MiB + 65536, 4), f.add('small', 32768, 4)]);
  await f.until(tasks => tasks.reduce((n, item) => n + item.downloadedBytes, 0) === MiB &&
    tasks.every(task => ['queued', 'completed'].includes(task.status)) && !f.manager.running.size);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, MiB);
  assert.ok(f.manager.list().filter(task => task.status === 'queued').every(task => task.quotaBlocked === true));
  const journal = JSON.parse(await fs.readFile(path.join(f.options.dataDir, 'downloads.json'), 'utf8'));
  assert.ok(journal.tasks.every(task => !Object.hasOwn(task, 'quotaBlocked')));
  const before = f.requests.length;
  await f.restart(); f.advance(-1); await sleep(500);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, MiB);
  assert.equal(f.requests.length, before, 'must not poll an exhausted server while waiting');
  f.advance(3); await f.until(tasks => tasks.every(task => task.status === 'completed'));
  for (const [item, size] of [[a, MiB + 65536], [b, 32768]]) {
    const chunks = f.requests.filter(r => !r.probe && r.name === new URL(item.url).pathname).sort((x,y) => x.start - y.start);
    let pos = 0;
    for (const { start, end } of chunks) { assert.equal(start, pos); pos = end + 1; }
    assert.equal(pos, size); assert.deepEqual(await fs.readFile(item.path), f.body.subarray(0, size));
  }
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, 65536 + 32768);
});
test('known non-range download waits for enough budget without polling, oversize and unknown cases stop promptly', async t => {
  const f = await fixture(t);
  await f.add('first', MiB - 65536); await f.until(([task]) => task.status === 'completed');
  const plain = await f.add('plain', 131072);
  await f.until(tasks => tasks[1].status === 'queued' && tasks[1].totalBytes === 131072);
  await f.restart(); await sleep(500);
  assert.equal(f.requests.filter(r => r.name === '/plain/131072').length, 1);
  f.advance(2); await f.until(tasks => tasks[1].status === 'completed');
  assert.deepEqual(await fs.readFile(plain.path), f.body.subarray(0, 131072));
  await f.add('plain-big', MiB + 1); await f.add('unknown', 16384);
  await f.until(tasks => tasks.slice(2).every(task => task.status === 'failed'));
  for (const task of f.manager.list().slice(2)) { assert.match(task.error, /hạn mức/i); assert.equal(task.downloadedBytes, 0); }
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, 131072);
});
test('manual pause blocks automatic quota resume and disabling quota unblocks queued transfers', async t => {
  const f = await fixture(t);
  const a = await f.add('paused', MiB + 1, 1);
  await f.until(([task]) => task.downloadedBytes === MiB && task.status === 'queued' && f.manager.running.size === 0);
  await f.manager.pause(a.id); const b = await f.add('second', 32);
  assert.equal(f.manager.list()[1].quotaBlocked, true);
  await f.manager.configure({ settings: { ...f.manager.preferenceInfo().settings, quota: { maxBytes: 0, hours: 1 } } });
  await f.until(tasks => tasks[1].status === 'completed');
  assert.deepEqual(await fs.readFile(b.path), f.body.subarray(0, 32));
  assert.equal(f.manager.list()[0].status, 'paused');
  await f.manager.resume(a.id); await f.until(tasks => tasks[0].status === 'completed');
  assert.ok((await fs.readFile(a.path)).equals(f.body.subarray(0, MiB + 1)));
});
