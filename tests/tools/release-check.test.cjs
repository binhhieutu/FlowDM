'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { createReleaseCheck } = require('../../src/tools/release-check.cjs');

const currentVersion = '0.16.0';
const release = (tag_name, extra = {}) => JSON.stringify({
  tag_name, draft: false, prerelease: false,
  body: 'untrusted release description', html_url: 'https://untrusted.invalid/', ...extra
});
function fixture(body, { status = 200, headers = {}, hasProxy = () => false } = {}) {
  const calls = [];
  const request = (url, options, callback) => {
    calls.push({ url, options });
    const stream = Readable.from([Buffer.from(body)]);
    stream.statusCode = status;
    stream.headers = { 'content-type': 'application/json; charset=utf-8', ...headers };
    queueMicrotask(() => callback(stream));
    return new EventEmitter();
  };
  return { calls, check: createReleaseCheck({ currentVersion, request, hasProxy }) };
}

test('release checks use a single anonymous HTTPS endpoint and expose only the stable version', async () => {
  const { check, calls } = fixture(release('v0.100.1'));
  assert.equal(calls.length, 0);
  const expected = { latestVersion: '0.100.1', newer: true };
  assert.deepEqual(await Promise.all([check(), check()]), [expected, expected]);
  assert.deepEqual(await check(), expected);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/repos/binhhieutu/FlowDM/releases/latest');
  const { options } = calls[0];
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(options.agent, false);
  assert.equal(options.headers['Accept-Encoding'], 'identity');
  assert.doesNotMatch(JSON.stringify(options.headers), /Cookie|Authorization|token|0\.16\.0/i);
  for (const tag of ['v0.15.999', 'v0.16.0', '0.16.0']) assert.equal((await fixture(release(tag)).check()).newer, false);
  for (const tag of ['1.0.0', 'v0.16.1']) assert.equal((await fixture(release(tag)).check()).newer, true);
  assert.deepEqual(await fixture('', { status: 404 }).check(), { latestVersion: null, newer: false });
});

test('release check rejects malformed releases, redirects, large replies and unsafe status text', async () => {
  for (const body of ['{bad', '[]', 'null', '{}', release('v0.17.0', { draft: true }),
    release('v0.17.0', { prerelease: true }), release(['1.2.3']), release('v1.2.3-rc1'),
    release('v1.2.03'), release('v1.2.3\n'), release('<img onerror=alert(1)>'), ' '.repeat(256 * 1024) + release('v1.0.0')]) {
    await assert.rejects(fixture(body).check(), /GitHub/);
  }
  for (const headers of [{ 'content-type': 'text/html' }, { 'content-length': '9999999' }, { 'content-encoding': 'gzip' }]) {
    await assert.rejects(fixture(release('v1.0.0'), { headers }).check(), /GitHub/);
  }
  for (const status of [302, 307, 403, 429, 500]) {
    const { calls, check } = fixture('secret', { status, headers: { location: 'https://untrusted.invalid/' } });
    await assert.rejects(check(), e => /GitHub/.test(e.message) && !/untrusted|secret/.test(e.message));
    assert.equal(calls.length, 1);
  }
});

test('explicit proxy, arbitrary IPC payloads and a hanging server cannot cause unrestricted traffic', async () => {
  const blocked = fixture(release('v0.17.0'), { hasProxy: () => true });
  await assert.rejects(blocked.check(), /proxy/);
  assert.equal(blocked.calls.length, 0);
  const standard = fixture(release('v1.0.0'));
  await assert.rejects(standard.check({ url: 'https://untrusted.invalid' }), /hợp lệ/);
  assert.equal(standard.calls.length, 0);
  const check = createReleaseCheck({ currentVersion, hasProxy: () => false, timeoutMs: 40,
    request: (_url, { signal }) => {
      const req = new EventEmitter();
      signal.addEventListener('abort', () => req.emit('error', Error('secret network text')));
      return req;
    }
  });
  await assert.rejects(check(), e => /GitHub/.test(e.message) && !/secret/.test(e.message));
  await assert.rejects(check(), /thử lại/);
});
