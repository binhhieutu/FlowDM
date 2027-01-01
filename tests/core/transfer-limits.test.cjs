'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const { Preferences } = require('../../src/core/preferences.cjs');
const { DownloadManager } = require('../../src/core/download-manager.cjs');
const { categoryDestination } = require('../../src/core/categories.cjs');

const limits = { maxConcurrent: 2, maxPerHost: 1, speedLimit: 128 * 1024, sites: [{ host: '127.0.0.1', connections: 2 }] };
const rule = { name: 'Bài giảng', extensions: ['pdf', 'docx'], host: 'school.example', directory: path.resolve('courses') };
const defaults = () => new Preferences(path.resolve('data'), path.resolve('files'));

test('limits and custom categories validate exact hosts, extensions, ranges and independent destinations', () => {
  const prefs = defaults(), settings = prefs.snapshot();
  const check = patch => prefs.validate({ ...settings, limits: { ...limits, ...patch } });
  const sites = [{ host: 'BÜCHER.EXAMPLE.', connections: 3 }];
  assert.deepEqual(check({ sites }).limits.sites, [{ host: 'xn--bcher-kva.example', connections: 3 }]);
  for (const bad of [{ maxConcurrent: 0 }, { maxPerHost: 17 }, { speedLimit: -1 }, { speedLimit: 1.2 },
    { sites: {} }, { sites: Array(129).fill(sites[0]) }, { sites: [sites[0], { ...sites[0], host: 'xn--bcher-kva.example' }] },
    { sites: [{ host: 'some.host', connections: 0 }] }, { extra: true }]) assert.throws(() => check(bad));
  for (const host of ['', 'user:secret@site.test', 'https://a.test', '*.test', 'a.test:80', 'a.test/path', 'a..test', 'x?secret', 'host#x', '\\', 'x y'])
    assert.throws(() => check({ sites: [{ host, connections: 2 }] }));
  const category = patch => prefs.validate({ ...settings, categories: { ...settings.categories, rules: [{ ...rule, ...patch }] } });
  assert.deepEqual(category({ extensions: ['PDF', 'docx'] }).categories.rules, [rule]);
  for (const bad of [{ name: '' }, { name: '../path' }, { name: 'Programs' }, { host: 'x:y' }, { directory: 'not-absolute' },
    { extensions: [] }, { extensions: ['exe', 'PDF', 'pdf'] }, { extensions: ['*'] }, { surprise: true }]) assert.throws(() => category(bad));
});

test('site-specific category wins over generic, but explicit folders and Programs safety take precedence', () => {
  const root = path.resolve('files');
  const generic = { ...rule, host: '', name: 'Reading', directory: path.resolve('books'), extensions: ['exe', 'pdf'] };
  const resolve = patch => categoryDestination({ enabled: true, root, rules: [generic, rule], filename: 'lesson.PDF', url: 'https://SCHOOL.EXAMPLE.:8080/lesson', ...patch });
  assert.deepEqual(resolve({}), { category: rule.name, directory: rule.directory });
  assert.deepEqual(resolve({ directory: root }), { category: rule.name, directory: root });
  assert.deepEqual(resolve({ url: 'https://other.example/a' }), { category: generic.name, directory: generic.directory });
  for (const patch of [{ mime: 'application/x-msdownload' }, { filename: 'evil.exe' }])
    assert.deepEqual(resolve(patch), { category: 'Programs', directory: path.join(root, 'Programs') });
});

async function fixture(t, overrides = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-limits-'));
  const body = Buffer.alloc(64 * 1024, 62);
  const active = new Map(), peaks = new Map();
  const server = http.createServer((req, res) => {
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    const start = range ? Number(range[1]) : 0, end = range ? Number(range[2]) : body.length - 1;
    res.writeHead(range ? 206 : 200, { ETag: '"limits"', 'Content-Length': end - start + 1,
      ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + body.length } : {}) });
    if (end === 0) return res.end(body.subarray(0, 1));
    active.set(req.url, (active.get(req.url) || 0) + 1);
    peaks.set(req.url, Math.max(peaks.get(req.url) || 0, active.get(req.url)));
    const timer = setTimeout(() => res.end(body.subarray(start, end + 1)), 100);
    res.on('close', () => { active.set(req.url, active.get(req.url) - 1); clearTimeout(timer); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const options = { dataDir: path.join(root, 'state'), downloadDir: path.join(root, 'files'), ...overrides };
  let manager = await new DownloadManager(options).init();
  t.after(async () => {
    await manager.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith('flowdm-limits-'));
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  return { root, options, body, peaks, url: 'http://127.0.0.1:' + server.address().port,
    get manager() { return manager; }, async restart() { await manager.close(); manager = await new DownloadManager(options).init(); } };
}
async function until(fn) {
  const deadline = Date.now() + 8000;
  while (!fn()) { if (Date.now() > deadline) throw Error('Transfer limits fixture timed out'); await delay(10); }
}

test('preference v1 without limits restores constructor defaults; malformed saves cannot alter them', async t => {
  const f = await fixture(t, { maxConcurrent: 5, maxPerHost: 4 });
  const state = f.manager.preferenceInfo().settings;
  const { limits: discarded, ...older } = state;
  const oldSettings = { ...older, categories: { root: older.categories.root, enabled: false } };
  await fs.writeFile(path.join(f.options.dataDir, 'preferences.json'), JSON.stringify({ version: 1, settings: oldSettings }));
  await f.restart();
  await assert.rejects(f.manager.configure({ settings: { ...oldSettings, limits: { ...limits, maxConcurrent: 99 } } }));
  assert.deepEqual(f.manager.preferenceInfo().settings.limits, { maxConcurrent: 5, maxPerHost: 4, speedLimit: 0, sites: [] });
  assert.deepEqual(f.manager.preferenceInfo().settings.categories.rules, []);
});

test('saved host ceiling and total rate cap apply to real HTTP transfers after restart without changing job settings', async t => {
  const f = await fixture(t);
  const custom = { ...rule, host: '127.0.0.1', directory: path.join(f.root, 'custom') };
  const settings = { ...f.manager.preferenceInfo().settings, limits, categories: { enabled: true, root: f.options.downloadDir, rules: [custom] } };
  await f.manager.configure({ settings });
  await f.restart();
  assert.deepEqual(f.manager.preferenceInfo().settings.limits, limits);
  const start = Date.now();
  const first = await f.manager.add({ url: f.url + '/a.pdf', connections: 8 });
  const second = await f.manager.add({ url: f.url + '/b.pdf', connections: 8, directory: f.options.downloadDir });
  assert.equal(second.status, 'queued');
  assert.equal(first.category, custom.name); assert.equal(path.dirname(first.path), custom.directory);
  assert.equal(path.dirname(second.path), f.options.downloadDir);
  await until(() => f.peaks.get('/a.pdf') === 2);
  await assert.rejects(f.manager.setConnections(first.id, 4), /máy chủ/);
  await assert.rejects(f.manager.configure({ settings: { ...settings, limits: { ...limits, speedLimit: 0 } } }), /Tạm dừng/);
  await until(() => f.manager.list().every(item => item.status === 'completed'));
  assert.ok(Date.now() - start >= 1850, 'per-host and rate caps must both apply');
  for (const task of f.manager.list()) {
    assert.equal(task.connections, 8); assert.equal(task.speedLimit, 0); assert.equal(f.peaks.get('/' + task.filename), 2);
    assert.deepEqual(await fs.readFile(task.path), f.body);
  }
});

test('global concurrency can change during unlimited transfers and never cancels running jobs', async t => {
  const f = await fixture(t);
  const setCount = maxConcurrent => f.manager.configure({ settings: { ...f.manager.preferenceInfo().settings,
    limits: { ...limits, maxConcurrent, maxPerHost: 4, speedLimit: 0 } } });
  await setCount(1);
  for (const name of ['a', 'b', 'c']) await f.manager.add({ url: f.url + '/' + name, speedLimit: 65536, connections: 1 });
  const active = () => f.manager.list().filter(item => item.status === 'downloading').length;
  assert.equal(active(), 1);
  await setCount(2); assert.equal(active(), 2);
  await setCount(1); assert.equal(active(), 2);
  await until(() => f.manager.list().every(item => item.status === 'completed'));
  assert.equal(active(), 0);
});
