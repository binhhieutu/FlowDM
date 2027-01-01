'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { DownloadManager } = require('../../src/core/download-manager.cjs');
const { HttpQuota, QuotaWait, validateQuota } = require('../../src/core/http-quota.cjs');
const { createFtpFixture } = require('../helpers/ftp-fixture.cjs');
const MiB = 1024 ** 2;
const quota = { maxBytes: MiB, hours: 1 };

test('family limits intersect the shared cap atomically and survive old and new journals', () => {
  let now = 0;
  const settings = { maxBytes: MiB * 2, hours: 1, byFamily: { http: MiB, ftp: MiB, hls: MiB, external: MiB } };
  assert.deepEqual(validateQuota(settings), settings);
  for (const byFamily of [null, [], { ftp: -1 }, { ftp: 1 }, { ftp: MiB * 1048577 }, { youtube: MiB }])
    assert.throws(() => validateQuota({ ...settings, byFamily }), /hạn mức/i);
  const ledger = new HttpQuota(() => now, () => settings);
  ledger.restore({ startAt: 0, usedBytes: 1 });
  assert.equal(ledger.available, MiB - 1);
  const slot = ledger.scope('dash').reserveBytes(MiB);
  assert.equal(ledger.scope('youtube').available, 0);
  assert.equal(ledger.scope('ftp').available, MiB - 1);
  slot.charge(MiB); slot.release();
  const ftp = ledger.scope('ftp').reserveBytes(MiB, { partial: true });
  ftp.charge(MiB - 1); ftp.release();
  const copy = new HttpQuota(() => now, () => settings);
  copy.restore(ledger.ledger);
  assert.equal(copy.blocked({ mediaType: 'hls' }), true);
  assert.deepEqual(copy.info().byFamily, { http: 1, external: MiB, ftp: MiB - 1 });
  assert.throws(() => copy.restore({ ...ledger.ledger, byFamily: { ftp: 5 } }));
  now += 3600000;
  assert.equal(copy.scope('youtube').available, MiB);
  assert.equal(copy.info().usedBytes, 0);
});

test('atomic resources compete with ranged payloads and release only unspent reservations', () => {
  const ledger = new HttpQuota(Date.now, () => quota);
  const lease = ledger.reserveBytes(MiB - 10);
  assert.throws(() => ledger.reserveBytes(11), QuotaWait);
  const second = ledger.reserveBytes(16, { partial: true });
  assert.equal(second.remaining, 10);
  assert.throws(() => second.charge(-1));
  assert.throws(() => second.charge(11));
  second.charge(6); second.release(); second.release();
  assert.equal(ledger.available, 4);
  lease.release(); assert.equal(ledger.available, MiB - 6);
  for (const size of [null, -1, 0, MiB + 1, Infinity]) assert.throws(() => ledger.reserveBytes(size), /hạn mức/i);
});

async function fixture(t, remaining, extraOptions = {}, limits = quota) {
  let now = Date.UTC(2026, 0, 2, 5);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-shared-quota-'));
  const hits = [], resources = new Map();
  for (const directory of ['video', 'dash']) {
    const dir = path.join(__dirname, '..', 'fixtures', directory);
    for (const name of await fs.readdir(dir)) resources.set('/' + name, await fs.readFile(path.join(dir, name)));
  }
  resources.set('/seed.bin', Buffer.alloc(MiB - remaining));
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const body = resources.get(req.url);
    if (!body) return res.writeHead(404).end();
    res.setHeader('Content-Length', body.length);
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const options = { dataDir: path.join(root, 'state'), downloadDir: path.join(root, 'downloads'), clock: () => now, ...extraOptions };
  let manager = await new DownloadManager(options).init();
  t.after(async () => {
    await manager.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('flowdm-shared-quota-'));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await manager.configure({ settings: { ...manager.preferenceInfo().settings, quota: limits } });
  async function until(task, state) {
    const deadline = Date.now() + 30000;
    while (true) {
      const item = manager.list().find(it => it.id === task.id);
      if (!manager.running.has(task.id) && (item.quotaBlocked || ['failed', 'completed'].includes(item.status))) {
        assert.equal(item.quotaBlocked ? 'blocked' : item.status, state, JSON.stringify(item));
        return item;
      }
      if (Date.now() > deadline) throw Error('Timed out ' + JSON.stringify(item));
      await sleep(20);
    }
  }
  await until(await manager.add({ url: url + '/seed.bin' }), 'completed');
  assert.equal(manager.preferenceInfo().quota.usedBytes, limits.maxBytes || limits.byFamily?.http ? MiB - remaining : 0);
  return { get manager() { return manager; }, hits, url, until, resources, root,
    async nextCycle() {
      const count = hits.length;
      await manager.close(); manager = await new DownloadManager(options).init();
      await sleep(500);
      assert.equal(hits.length, count, 'no network polling while waiting');
      assert.equal(manager.list()[1].quotaBlocked, true);
      now += 3600000;
    } };
}

test('FTP stops at the shared byte cap, restarts with REST at the exact offset', async t => {
  const ftp = await createFtpFixture(t, { chunkBytes: 8192, delay: 1 });
  const f = await fixture(t, 43217);
  const task = await f.manager.add({ url: ftp.url });
  const paused = await f.until(task, 'blocked');
  assert.equal(paused.downloadedBytes, 43217);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, MiB);
  await f.nextCycle();
  await f.until(task, 'completed');
  assert.deepEqual(ftp.transfers.map(item => item.start), [0, 43217]);
  assert.deepEqual(await fs.readFile(task.path), ftp.state.body);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, ftp.state.body.length - 43217);
});

test('FTP-only cap leaves HTTP and HLS runnable, persisted FTP quota resumes independently', async t => {
  const ftp = await createFtpFixture(t, { body: Buffer.alloc(MiB + 512, 27) });
  const limits = { maxBytes: 0, hours: 1, byFamily: { ftp: MiB } };
  const f = await fixture(t, 300, {}, limits);
  const task = await f.manager.add({ url: ftp.url });
  assert.equal((await f.until(task, 'blocked')).downloadedBytes, MiB);
  await f.until(await f.manager.add({ url: f.url + '/list.m3u8' }), 'completed');
  assert.deepEqual(f.manager.preferenceInfo().quota.byFamily, { ftp: MiB });
  await f.nextCycle();
  await f.until(task, 'completed');
  assert.deepEqual(f.manager.preferenceInfo().settings.quota, limits);
  assert.deepEqual(f.manager.preferenceInfo().quota.byFamily, { ftp: 512 });
  assert.deepEqual(await fs.readFile(task.path), ftp.state.body);
});

test('non-resumable FTP never starts an oversized transfer', async t => {
  const ftp = await createFtpFixture(t, { body: Buffer.alloc(MiB + 1) });
  ftp.state.missingMdtm = true;
  const f = await fixture(t, 100);
  const failed = await f.until(await f.manager.add({ url: ftp.url }), 'failed');
  assert.match(failed.error, /hạn mức/i);
  assert.deepEqual(ftp.transfers, []);
});

test('FTP without advertised REST waits for an entire period even if MDTM is present', async t => {
  const ftp = await createFtpFixture(t, { noRest: true });
  const f = await fixture(t, 32000);
  const task = await f.manager.add({ url: ftp.url });
  const item = await f.until(task, 'blocked');
  assert.equal(item.downloadedBytes, 0);
  assert.equal(ftp.transfers.length, 0);
  await f.nextCycle();
  await f.until(task, 'completed');
  assert.deepEqual(ftp.transfers.map(item => item.start), [0]);
  assert.deepEqual(await fs.readFile(task.path), ftp.state.body);
});


test('parallel HLS resumes from paid fragments after restart without charging cache reads', async t => {
  const f = await fixture(t, 31555);
  const task = await f.manager.add({ url: f.url + '/list.m3u8', connections: 2 });
  const paused = await f.until(task, 'blocked');
  assert.equal(paused.media.completedSegments, 2);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, MiB - 31555 + 30832);
  await f.nextCycle();
  const done = await f.until(task, 'completed');
  assert.equal(done.media.reusedResources, 2);
  assert.deepEqual(await fs.readFile(done.path), Buffer.concat([0, 1, 2].map(i => f.resources.get('/segment0' + i + '.ts'))));
  assert.equal(f.hits.filter(s => s === '/segment00.ts').length, 1);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, 16356);
});

test('real DASH tool resumes paid fragments and accounts for both audio and video without charging the mux', async t => {
  const f = await fixture(t, 11000);
  const task = await f.manager.add({ url: f.url + '/manifest.mpd', connections: 3 });
  await f.until(task, 'blocked');
  const used = f.manager.preferenceInfo().quota.usedBytes - (MiB - 11000);
  assert.ok(used > 0 && used <= 11000);
  await f.nextCycle();
  const done = await f.until(task, 'completed');
  assert.ok((await fs.stat(done.path)).size > 30000);
  const bytes = [...f.resources].filter(([name]) => name.includes('-stream')).reduce((sum, [, data]) => sum + data.length, 0);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes + used, bytes);
  assert.equal(f.hits.filter(s => s === '/init-stream0.m4s').length, 1);
});

test('offline YouTube metadata drives real yt-dlp, HLS resume and FFmpeg with a shared quota', async t => {
  const { resolveTools } = require('../../src/tools/media-tools.cjs');
  const { downloadExternal } = require('../../src/media/external.cjs');
  const tools = await resolveTools({ packaged: false });
  const f = await fixture(t, 15800, { externalDownloader: options => downloadExternal({ ...options,
    tools: { ...tools, ytDlp: process.execPath }, toolArgsPrefix: [path.join(f.root, 'offline-extractor.cjs')] }) });
  const track = { format_id: 'v', protocol: 'm3u8_native', ext: 'mp4', url: f.url + '/list.m3u8',
    vcodec: 'avc1', acodec: 'mp4a', height: 90, width: 160 };
  const info = { ...track, id: 'FlowDM00001', title: 'FlowDM synthetic fixture', formats: [track], extractor: 'generic',
    extractor_key: 'Generic', live_status: 'not_live', webpage_url: f.url + '/list.m3u8' };
  f.resources.set('/list.m3u8', Buffer.from(f.resources.get('/list.m3u8').toString().replaceAll('segment0', f.url + '/segment0')));
  // The extractor is the only stub. The native downloader receives exclusively
  // loopback URLs. No live YouTube or external content is involved.
  await fs.writeFile(path.join(f.root, 'offline-extractor.cjs'), [
    'if (process.argv.includes("--dump-single-json")) console.log(' + JSON.stringify(JSON.stringify(info)) + ');',
    'else { const child = require("node:child_process").spawn(' + JSON.stringify(tools.ytDlp) + ',process.argv.slice(2),{stdio:"inherit",windowsHide:true});',
    'child.on("exit",code=>process.exitCode=code || 0); }'
  ].join('\n'));
  const task = await f.manager.add({ url: 'https://www.youtube.com/watch?v=FlowDM00001', mediaType: 'youtube', connections: 3 });
  await f.until(task, 'blocked');
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, MiB - 15800 + 15416);
  await f.nextCycle();
  const done = await f.until(task, 'completed');
  assert.ok((await fs.stat(done.path)).size > 30000);
  assert.equal(f.hits.filter(s => s === '/segment00.ts').length, 1);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, 15416 + 16356);
});

test('subtitles reserve quota and reuse verified checkpoint files on another cycle', async t => {
  const { subtitleFile } = require('../../src/media/external-selection.cjs');
  const f = await fixture(t, 88);
  const body = Buffer.from('WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nFlowDM fixture\n');
  f.resources.set('/caption.vtt', body);
  const options = { metadata: { subtitles: { en: [{ ext: 'vtt', url: f.url + '/caption.vtt' }] } }, id: 'manual:en', index: 0,
    scratch: f.root, signal: new AbortController().signal, budget: 4096, quota: f.manager.httpQuota };
  await subtitleFile(options);
  assert.equal(f.manager.preferenceInfo().quota.usedBytes, MiB - 88 + body.length);
  await assert.rejects(subtitleFile({ ...options, index: 1 }), QuotaWait);
  await subtitleFile({ ...options, reuse: true });
  assert.equal(f.hits.filter(s => s === '/caption.vtt').length, 2);
});
