'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const { spawnSync } = require('node:child_process');
const { createSignedUpdate } = require('../../src/tools/signed-update.cjs');
const { validateUpdateManifest } = require('../../src/tools/update-manifest.cjs');

const currentVersion = '0.16.0';
const version = '0.17.0';
const repo = 'https://github.com/binhhieutu/FlowDM/releases/download/v0.17.0/';
const cdn = 'https://release-assets.githubusercontent.com/github-production-release-asset/123/file?sig=never-log';
const bytes = Buffer.from('flowdm staging test package\n'.repeat(1024));
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const trust = { publicKey: publicKey.export({ format: 'pem', type: 'spki' }) };
function signed(patch = {}) {
  const body = {
    schema: 1, version, platform: 'win32', arch: 'x64', url: repo + 'flowdm-0.17.0-win32-x64.exe',
    bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), ...patch
  };
  return { ...body, signature: crypto.sign(null, Buffer.from(JSON.stringify(body)), privateKey).toString('base64') };
}
async function temp(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-update-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return directory;
}
const manifest = body => ({ body: Buffer.from(JSON.stringify(body)) });
const payload = { body: bytes };
function fixture(cacheRoot, replies, extra = {}) {
  const calls = [];
  const request = (url, opts, callback) => {
    calls.push({ url, opts });
    const req = new EventEmitter();
    const next = replies.shift();
    if (!next) throw Error('Unexpected request');
    if (next.hang) {
      opts.signal.addEventListener('abort', () => req.emit('error', Error('never-log')));
      return req;
    }
    const res = Readable.from(next.body ? [next.body.subarray(0, 5), next.body.subarray(5)] : []);
    res.statusCode = next.status || 200;
    res.headers = { 'content-type': 'application/octet-stream', ...next.headers };
    queueMicrotask(() => callback(res));
    return req;
  };
  const updater = createSignedUpdate({ currentVersion, cacheRoot, platform: 'win32', arch: 'x64', trust,
    request, checkRelease: async () => ({ latestVersion: version, newer: true }), hasProxy: () => false, ...extra });
  return { updater, calls };
}

test('unconfigured keys and wrong platform, untrusted inputs and proxy block before network', async t => {
  const dir = await temp(t);
  const missing = createSignedUpdate({ currentVersion, cacheRoot: dir, hasProxy: () => false });
  assert.equal(missing.info().signedEndpointConfigured, false);
  await assert.rejects(missing.stage(), /khóa/);
  for (const extra of [{ trust: {} }, { trust: { publicKey: 'malformed' } }, { platform: 'darwin' },
    { hasProxy: () => true }, { checkRelease: async () => ({ newer: false }) }]) {
    const f = fixture(dir, [], extra);
    await assert.rejects(f.updater.stage());
    assert.equal(f.calls.length, 0);
  }
  const valid = fixture(dir, []);
  await assert.rejects(valid.updater.stage({ url: cdn }));
  assert.equal(valid.calls.length, 0);
});

test('signed staged bytes use immutable GitHub URLs, bounded redirect, private atomic cache, no auto-run', async t => {
  const dir = await temp(t);
  const redirect = { status: 302, headers: { location: cdn } };
  const { updater, calls } = fixture(dir, [redirect, manifest(signed()), redirect, payload]);
  assert.equal(updater.info().signedEndpointConfigured, true);
  assert.equal(updater.info().automaticInstall, false);
  const result = await updater.stage();
  assert.deepEqual(calls.map(call => call.url), [repo + 'update-win32-x64.json', cdn, signed().url, cdn]);
  assert.equal(result.version, version);
  assert.equal(result.sha256, signed().sha256);
  assert.deepEqual(await fs.readFile(result.path), bytes);
  assert.ok(result.path.startsWith(dir + path.sep));
  assert.deepEqual(await fs.readdir(path.dirname(result.path)), [path.basename(result.path)]);
  assert.equal(updater.busy, false);
  assert.doesNotMatch(JSON.stringify(result), /sig=|never-log/);
  for (const { opts } of calls) {
    assert.equal(opts.rejectUnauthorized, true);
    assert.doesNotMatch(JSON.stringify(opts.headers), /authorization|cookie/i);
  }
  if (process.platform !== 'win32') assert.equal((await fs.stat(result.path)).mode & 0o077, 0);
});

test('tampering, mismatched targets, stale versions, unsafe redirects and size violations leave no cache', async t => {
  const dir = await temp(t);
  const bad = ['http://release-assets.githubusercontent.com/github-production-release-asset/abc',
    'https://github.com/other/file', 'https://foo.release-assets.githubusercontent.com/github-production-release-asset/abc',
    'https://release-assets.githubusercontent.com/other/path', 'https://a:b@release-assets.githubusercontent.com/github-production-release-asset/id'];
  const redirect = location => ({ status: 302, headers: { location } });
  for (const replies of [
    ...bad.map(location => [redirect(location)]), [redirect(cdn), redirect(cdn)],
    [{ status: 404 }], [{ body: Buffer.alloc(70000) }], [{ body: Buffer.from('{') }],
    [manifest({ ...signed(), sha256: '0'.repeat(64) })], [manifest(signed({ platform: 'linux' }))],
    [manifest(signed({ version: '0.16.0' }))], [manifest(signed({ version: '0.18.0', url: repo.replace(version, '0.18.0') + 'flowdm-0.18.0-win32-x64.exe' }))],
    [manifest(signed()), { body: Buffer.alloc(bytes.length) }], [manifest(signed()), { body: Buffer.concat([bytes, bytes]) }],
    [manifest(signed()), { body: bytes.subarray(0, 5) }], [manifest(signed()), { ...payload, headers: { 'content-encoding': 'gzip' } }],
    [manifest(signed()), { ...payload, headers: { 'content-length': '5000000000' } }]
  ]) {
    const { updater } = fixture(dir, replies);
    await assert.rejects(updater.stage(), error => !/never-log|sig=/.test(error.message));
    assert.deepEqual(await fs.readdir(dir), []);
  }
});

test('stage timeout, double-start and cancellation interrupt a live request', async t => {
  const dir = await temp(t);
  const { updater } = fixture(dir, [{ hang: true }], { timeoutMs: 50 });
  await assert.rejects(updater.stage(), /thời gian/);
  const f = fixture(dir, [manifest(signed()), { hang: true }]);
  const staged = f.updater.stage();
  await assert.rejects(f.updater.stage(), /Đang/);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(f.updater.cancel(), true);
  await assert.rejects(staged, /dừng/);
  assert.equal(f.updater.cancel(), false);
  assert.deepEqual(await fs.readdir(dir), []);
});

test('repeated checks, even after relaunch, rehash the private file and restage a modified payload in a different folder', async t => {
  const dir = await temp(t);
  const { updater, calls } = fixture(dir, [manifest(signed()), payload, manifest(signed()), manifest(signed()), payload]);
  const first = await updater.stage();
  assert.deepEqual(await updater.stage(), first);
  assert.equal(calls.length, 3);
  const restarted = fixture(dir, [manifest(signed())]);
  assert.deepEqual(await restarted.updater.stage(), first);
  assert.equal(restarted.calls.length, 1);
  await fs.writeFile(first.path, Buffer.alloc(bytes.length));
  const repaired = await updater.stage();
  assert.notEqual(repaired.path, first.path);
  assert.deepEqual(await fs.readFile(repaired.path), bytes);
  assert.deepEqual(await fs.readFile(first.path), Buffer.alloc(bytes.length));
});

test('release CLI signs only the matching artifact using a transient external Ed25519 key and refuses overwrite', async t => {
  const dir = await temp(t);
  const filename = path.join(dir, 'flowdm-0.17.0-linux-x64.tar.gz');
  const key = path.join(dir, 'temporary.pem');
  await fs.writeFile(filename, bytes);
  await fs.writeFile(key, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  const run = () => spawnSync(process.execPath, ['scripts/sign-update.cjs', 'linux', 'x64', version, filename, key], { encoding: 'utf8' });
  const ok = run();
  assert.equal(ok.status, 0, ok.stderr);
  const signed = JSON.parse(await fs.readFile(path.join(dir, 'update-linux-x64.json'), 'utf8'));
  const valid = validateUpdateManifest(signed, { currentVersion, platform: 'linux', arch: 'x64', publicKey });
  assert.equal(valid.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
  assert.doesNotMatch(ok.stdout + JSON.stringify(signed), /PRIVATE KEY/);
  assert.notEqual(run().status, 0);
});
