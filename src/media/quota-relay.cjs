'use strict';
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { retryRequest, contentLength, rangeInfo } = require('../core/http-client.cjs');
const { checkedUrl } = require('../core/policy.cjs');
const { currentProxy, withProxy, registerLocalRelay } = require('../core/proxy.cjs');
const { QuotaError } = require('../core/http-quota.cjs');

// The native downloader must not select a different format or send requests to
// an unmetered BaseURL. Register only selected resources, behind opaque paths.
// The original metadata stays in memory for identity checks and subtitles.
function mapTracks({ metadata, playlists, dashRelayUrl, finalUrl }, register) {
  const dashOrigin = dashRelayUrl && new URL(dashRelayUrl).origin;
  const tracks = (metadata.requested_formats || [metadata]).map(format => {
    function resource(value, base) {
      let target = checkedUrl(base ? new URL(value, base).href : value);
      if (target.origin === dashOrigin) target = checkedUrl(new URL(finalUrl).origin + target.pathname + target.search);
      if (dashOrigin && new URL(finalUrl).protocol === 'https:' && target.protocol !== 'https:') throw Error('DASH HTTPS downgrade refused');
      const agent = format.http_headers?.['User-Agent'];
      const headers = typeof agent === 'string' && !/[\r\n]/.test(agent) ? { 'User-Agent': agent } : {};
      return register({ target: target.href, headers });
    }
    const { formats, requested_formats, requested_downloads, manifest_url, fragment_base_url, fragments,
      downloader_options, extra_param_to_segment_url, extra_param_to_key_url, ...plain } = format;
    if (format.protocol === 'http' || format.protocol === 'https')
      return { ...plain, url: resource(format.url), protocol: 'http' };
    if (['http_dash_segments', 'dash'].includes(format.protocol) && fragments?.length && fragments.length <= 10000) {
      const parts = fragments.map(({ path, url, ...rest }) => {
        if (!(url || path)) throw Error('DASH fragment URL missing');
        return { ...rest, url: resource(url || path, fragment_base_url || format.url) };
      });
      return { ...plain, protocol: 'http_dash_segments', url: parts[0].url, fragments: parts };
    }
    if (format.protocol === 'm3u8_native' && playlists?.has(format)) {
      const text = playlists.get(format).split(/\r?\n/).map(raw => {
        const line = raw.trim();
        if (!line) return '';
        if (!line.startsWith('#')) return resource(line);
        if (/^#EXT-X-MAP:/.test(line) && /URI="[^"]+"/.test(line))
          return line.replace(/URI="([^"]+)"/g, (_, uri) => 'URI="' + resource(uri, format.url) + '"');
        if (/URI\s*=|^#EXT-X-(?:STREAM-INF|I-FRAME-STREAM-INF):/i.test(line))
          throw new QuotaError('Danh sách HLS không hỗ trợ hạn mức dữ liệu.');
        return raw;
      }).join('\n');
      return { ...plain, url: register({ playlist: Buffer.from(text) }) };
    }
    throw new QuotaError('Định dạng video này chưa hỗ trợ hạn mức dữ liệu.');
  });
  if (!tracks.length) throw Error('No selected media formats');
  const { url, fragments, downloader_options, requested_downloads, fragment_base_url, manifest_url,
    extra_param_to_segment_url, extra_param_to_key_url, ...root } = metadata;
  return { ...root, formats: tracks, ...(metadata.requested_formats ? { requested_formats: tracks } : tracks[0]) };
}

function validateRange(response, range, length) {
  if (!range && response.statusCode === 200) return;
  if (!range || response.statusCode !== 206) throw Error('Media range mismatch');
  const [first, last] = range.slice(6).split('-');
  const { start, end, total } = rangeInfo(response);
  if (start !== Number(first) || end !== (last ? Math.min(Number(last), total - 1) : total - 1) || length !== end - start + 1)
    throw Error('Invalid media byte range');
}

// Some CDN segments use chunked transfer. Never pass a partial segment to
// yt-dlp as a complete response or reserve more than this bounded buffer.
async function readSegment(upstream, quota, budget, onCharge) {
  const limit = Math.min(16 * 1024 * 1024, budget);
  const lease = quota.reserveBytes(limit, { partial: true });
  const chunks = [];
  let bytes = 0;
  try {
    for await (const chunk of upstream) {
      if (bytes + chunk.length > lease.remaining) throw new QuotaError('Đoạn video vượt phần hạn mức còn lại hoặc 16 MiB.');
      chunks.push(chunk);
      bytes += chunk.length;
    }
    if (!bytes) throw Error('Empty media segment');
    lease.charge(bytes);
    await onCharge?.();
    return Buffer.concat(chunks, bytes);
  } finally { lease.release(); }
}

async function createQuotaRelay(options) {
  const { quota, signal, maxBytes, onCharge } = options;
  const proxy = currentProxy(), entries = new Map(), pending = new Set();
  const stop = new AbortController(), active = AbortSignal.any([signal, stop.signal]);
  let failure, received = 0;
  async function serve(req, res) {
    const entry = entries.get(req.url);
    if (!entry || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
    if (failure) return res.writeHead(403).end();
    if (entry.playlist) return res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl',
      'Content-Length': entry.playlist.length }).end(req.method === 'HEAD' ? undefined : entry.playlist);
    const range = req.headers.range;
    if (range && !/^bytes=\d+-\d*$/.test(range)) return res.writeHead(400).end();
    let lease, upstream;
    try {
      const headers = range ? { ...entry.headers, range } : entry.headers;
      upstream = (await retryRequest(entry.target, headers, active)).response;
      if (![200, 206].includes(upstream.statusCode)) return res.writeHead(upstream.statusCode || 502).end();
      const length = contentLength(upstream);
      if (length === null && !range && upstream.statusCode === 200) {
        if (req.method === 'HEAD') return res.writeHead(200).end();
        const data = await readSegment(upstream, quota, maxBytes - received, onCharge);
        received += data.length;
        return res.writeHead(200, { 'Content-Length': data.length,
          'Content-Type': upstream.headers['content-type'] || 'application/octet-stream' }).end(data);
      }
      validateRange(upstream, range, length);
      if (length > maxBytes - received) throw Error('Media resource exceeds size limit');
      if (req.method !== 'HEAD') lease = quota.reserveBytes(length);
      const forward = {};
      for (const key of ['content-length', 'content-type', 'content-range', 'accept-ranges'])
        if (upstream.headers[key]) forward[key] = upstream.headers[key];
      res.writeHead(upstream.statusCode, forward);
      if (req.method === 'HEAD') return res.end();
      await pipeline(upstream, async function* charge(stream) {
        for await (const chunk of stream) {
          lease.charge(chunk.length);
          received += chunk.length; await onCharge?.();
          yield chunk;
        }
      }, res, { signal: active });
    } catch (error) {
      if (!active.aborted) failure ||= error instanceof QuotaError ? error : Error('Media quota relay failed');
      if (!res.headersSent) res.writeHead(403).end();
      else res.destroy();
    } finally { lease?.release(); upstream?.destroy(); }
  }
  const server = http.createServer((req, res) => {
    const work = withProxy(proxy, () => serve(req, res));
    pending.add(work);
    work.finally(() => pending.delete(work)).catch(() => res.destroy());
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  let unregister;
  const close = async () => {
    unregister?.();
    stop.abort(); server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await Promise.allSettled(pending);
  };
  try {
    if (proxy) unregister = registerLocalRelay(proxy, origin);
    const metadata = mapTracks(options, entry => {
      const pathname = '/' + randomUUID() + (entry.playlist ? '.m3u8' : '');
      entries.set(pathname, entry); return origin + pathname;
    });
    return { metadata, get failure() { return failure; }, close };
  } catch (error) { await close(); throw error; }
}
module.exports = { createQuotaRelay };
