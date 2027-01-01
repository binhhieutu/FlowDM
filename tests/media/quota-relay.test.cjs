'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createQuotaRelay } = require('../../src/media/quota-relay.cjs');
const { HttpQuota, QuotaError, QuotaWait } = require('../../src/core/http-quota.cjs');
const { pinHlsMetadata } = require('../../src/media/external-metadata.cjs');
const { createProxy, withProxy } = require('../../src/core/proxy.cjs');
const { createProxyFixture } = require('../helpers/proxy-fixture.cjs');
const { retryRequest } = require('../../src/core/http-client.cjs');

async function fixture(t, maxBytes = 12) {
  const hits = [];
  const quota = new HttpQuota(Date.now, () => ({ hours: 1, maxBytes }));
  const server = http.createServer((req,res) => {
    hits.push(req.url);
    if (req.url === '/chunks') {
      res.write('123');
      setTimeout(()=>res.write('456'),15);
      setTimeout(()=>res.end('789'),300);
      return;
    }
    if (req.url === '/list') return res.end('#EXTM3U\n#EXT-X-MAP:URI="' + url + '/init"\n#EXTINF:1,\n' + url + '/segment?token=x\n#EXT-X-ENDLIST\n');
    if (req.url === '/unknown') res.writeHead(200);
    res.end('12345');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const signal = new AbortController().signal;
  async function relay(metadata) {
    const playlists = new Map();
    await pinHlsMetadata(metadata, signal, playlists);
    const transport = await createQuotaRelay({ metadata, playlists, quota, signal, maxBytes: 1024 });
    t.after(() => transport.close());
    return transport;
  }
  return { quota, url, hits, relay };
}

test('local YouTube-style playlist, init, and direct audio share one ledger and only selected resources are reachable', async t => {
  const f = await fixture(t);
  const selected = [{ format_id: 'v', url: f.url + '/list', protocol: 'm3u8_native' },
    { format_id: 'a', url: f.url + '/audio?signature=private', protocol: 'https', downloader_options: { http_chunk_size: 4 } }];
  const relay = await f.relay({ requested_formats: selected, url: f.url + '/unselected', formats: [...selected, { url: f.url + '/unselected' }] });
  assert.equal(relay.metadata.formats.length, 2);
  const [video, audio] = relay.metadata.requested_formats;
  assert.equal(relay.metadata.url, undefined);
  assert.equal(audio.downloader_options, undefined, 'plain HTTP must not be split without entity validators');
  assert.equal((await fetch(new URL('/unselected', video.url))).status, 404);
  const text = await (await fetch(video.url)).text();
  assert.doesNotMatch(text, /token=|signature=/);
  assert.equal(f.quota.info().usedBytes, 0);
  const init = text.match(/URI="([^"]+)"/)[1], segment = text.split('\n')[3];
  assert.equal(await (await fetch(init)).text(), '12345');
  assert.equal(await (await fetch(segment)).text(), '12345');
  assert.equal((await fetch(audio.url)).ok, false);
  assert.ok(relay.failure instanceof QuotaWait);
  assert.equal(relay.failure.needed, 5);
  assert.equal(f.quota.info().usedBytes, 10);
  assert.deepEqual(f.hits, ['/list', '/init', '/segment?token=x', '/audio?signature=private']);
});

test('chunked media fitting the remaining lease is measured before delivery', async t => {
  const f = await fixture(t, 6);
  const relay = await f.relay({ url: f.url + '/unknown', protocol: 'https', format_id: 'mux' });
  const response = await fetch(relay.metadata.url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-length'), '5');
  assert.equal(await response.text(), '12345');
  assert.equal(f.quota.info().usedBytes, 5);
  assert.equal(f.quota.available, 1);
});

test('chunked media is cut off immediately at the cumulative lease limit', async t => {
  const f = await fixture(t, 4);
  const relay = await f.relay({ url:f.url+'/chunks',protocol:'https',format_id:'mux' });
  assert.equal((await fetch(relay.metadata.url)).status,403);
  assert.match(relay.failure.message,/16 MiB/);
  assert.equal(f.quota.info().usedBytes,0);
});
test('quota refuses oversized chunked or fixed objects and unsupported protocols before delivering bytes', async t => {
  const f = await fixture(t, 4);
  for (const name of ['/unknown', '/oversize']) {
    const relay = await f.relay({ url: f.url + name, protocol: 'http', format_id: 'mux' });
    assert.equal((await fetch(relay.metadata.url)).ok, false);
    assert.ok(relay.failure instanceof QuotaError);
  }
  assert.equal(f.quota.info().usedBytes, 0);
  await assert.rejects(f.relay({ url: f.url + '/other', protocol: 'rtmp' }), /hạn mức/i);
});

test('DASH byte range is rejected when the origin ignores it instead of returning the requested bytes', async t => {
  const f = await fixture(t);
  const relay = await f.relay({ url: f.url + '/manifest', protocol: 'http_dash_segments', fragments: [{ path: 'part.m4s' }] });
  const response = await fetch(relay.metadata.fragments[0].url, { headers: { Range: 'bytes=1-2' } });
  assert.equal(response.ok, false);
  assert.equal(f.quota.info().usedBytes, 0);
});

test('authenticated proxy forwards selected media only and never sees the loopback relay token', async t => {
  const f = await createProxyFixture(t, { requireAuth: true });
  const proxy = await createProxy(f.config);
  t.after(() => proxy.close());
  const signal = new AbortController().signal;
  const quota = new HttpQuota(Date.now, () => ({ hours: 1, maxBytes: 1024 }));
  const relay = await withProxy(proxy.url, () => createQuotaRelay({ metadata: { format_id: '1', url: f.targetUrl, protocol: 'http' },
    quota, signal, maxBytes: 1024 }));
  t.after(() => relay.close());
  const { response } = await withProxy(proxy.url, () => retryRequest(relay.metadata.url, {}, signal));
  const chunks = []; for await (const chunk of response) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), 'proxy-byte-exact');
  assert.equal(quota.info().usedBytes, 16);
  assert.equal(f.events.filter(item => item.type === 'http-forward').length, 1);
  assert.equal(f.events.find(item => item.type === 'target').headers['proxy-authorization'], undefined);
  assert.ok(!JSON.stringify(f.events).includes(new URL(relay.metadata.url).pathname));
});
