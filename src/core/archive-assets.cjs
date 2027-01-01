'use strict';

const { deadline, responseFor, publicHeaders } = require('./site-grabber.cjs');
const { publicUrl, escape } = require('./offline-reader.cjs');

const MAX_ASSETS = 64;
const MAX_TOTAL = 20 * 1024 * 1024;
const MAX_CSS = 256 * 1024;
const MAX_JS = 256 * 1024;
const MAX_IMAGE = 4 * 1024 * 1024;
const types = {
  css: { suffix: /\.css$/i, mime: ['text/css'], maximum: MAX_CSS },
  js: { suffix: /\.m?js$/i, mime: ['text/javascript', 'application/javascript'], maximum: MAX_JS },
  image: { suffix: /\.(?:jpe?g|png|webp|gif)$/i, mime: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'], maximum: MAX_IMAGE }
};

function jpegSize(data) {
  if (data.readUInt16BE(0) !== 0xffd8 || data.readUInt16BE(data.length - 2) !== 0xffd9) return null;
  for (let p = 2; p + 9 < data.length && data[p] === 255;) {
    if (data[p + 1] === 255) { p++; continue; }
    const length = data.readUInt16BE(p + 2);
    if (length < 2 || p + length + 2 > data.length) break;
    if ([0xc0, 0xc1, 0xc2].includes(data[p + 1])) return [data.readUInt16BE(p + 7), data.readUInt16BE(p + 5)];
    p += length + 2;
  }
  return null;
}

function dimensions(data, mime) {
  if (data.length < 24) return null;
  const ascii = (offset, end) => data.toString('latin1', offset, end);
  if (mime === 'image/jpeg') return jpegSize(data);
  if (mime === 'image/png' && ascii(0, 8) === '\x89PNG\r\n\x1a\n' && ascii(12, 16) === 'IHDR' &&
      data.length >= 45 && ascii(data.length - 8, data.length - 4) === 'IEND') {
    return [data.readUInt32BE(16), data.readUInt32BE(20)];
  }
  if (mime === 'image/gif' && /^GIF8[79]a$/.test(ascii(0, 6)) && data.at(-1) === 0x3b) {
    return [data.readUInt16LE(6), data.readUInt16LE(8)];
  }
  if (mime === 'image/webp' && data.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' &&
      data.readUInt32LE(4) + 8 === data.length) {
    const kind = ascii(12, 16);
    if (kind === 'VP8X') return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
    if (kind === 'VP8 ') return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L' && data[20] === 0x2f) return [(data.readUInt32LE(21) & 0x3fff) + 1, ((data.readUInt32LE(21) >> 14) & 0x3fff) + 1];
  }
  return null;
}

async function fetchAsset(url, kind, budget, signal) {
  const spec = types[kind];
  const timeout = deadline(8000, signal);
  let response;
  try {
    response = await responseFor(url, timeout.signal, spec.mime.join(', '));
    const headers = response.headers;
    const contentType = headers['content-type'] || '';
    const mime = contentType.split(';', 1)[0].trim().toLowerCase();
    const max = Math.min(spec.maximum, budget.remaining);
    if (response.statusCode !== 200 || !publicHeaders(headers) || !spec.mime.includes(mime) ||
        (headers['content-encoding'] || 'identity') !== 'identity' || Number(headers['content-length']) > max) return null;
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      budget.remaining -= chunk.length;
      size += chunk.length;
      if (size > max) return null;
      chunks.push(chunk);
    }
    if (!size) return null;
    const data = Buffer.concat(chunks);
    if (kind === 'image') {
      const [w, h] = dimensions(data, mime) || [];
      if (!w || !h || w > 8192 || h > 8192 || w * h > budget.pixels || w * h > 16000000) return null;
      budget.pixels -= w * h;
      const ext = mime === 'image/jpeg' ? 'jpg' : mime.slice(6);
      return { data, ext };
    }
    if (/charset\s*=/i.test(contentType) && !/charset\s*=\s*["']?(?:utf-?8|us-ascii)\b/i.test(contentType)) return null;
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    if (/[\x00-\x08\x0b\x0e-\x1f]/.test(text)) return null;
    // Only a separately escaped, inert source view. Reject common embedded credentials or signed links.
    if (kind === 'js' && /(?:\b(?:api[_-]?key|authorization|cookie|password|passwd|secret|(?:access[_-]?)?token|signature|auth)\b|[?&][\w-]{1,128}=|\/\/[^\s/]{1,256}@)/i.test(text)) return null;
    return { text };
  } catch {
    signal.throwIfAborted();
    return null;
  } finally {
    response?.destroy();
    timeout.dispose();
  }
}

function sourceDocument(text) {
  return Buffer.from('<!doctype html><html lang="vi"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
    '<title>Mã nguồn đã lưu</title></head><body><a href="index.html">Trang đầu</a>' +
    '<h1>Mã nguồn JavaScript</h1><p>Chỉ đọc, không chạy.</p><pre>' + escape(text) + '</pre></body></html>');
}

function assetUrl(raw, base, origin, kind) {
  if (!raw || raw.length > 2048 || raw.includes('#') || /%(?:3f|23|00|0d|0a)/i.test(raw)) return null;
  const url = publicUrl(raw, base, origin);
  if (!url || !types[kind].suffix.test(new URL(url).pathname)) return null;
  return url;
}

class ArchiveAssets {
  constructor(origin, signal, progress) {
    this.origin = origin;
    this.signal = signal;
    this.progress = progress;
    this.budget = { remaining: MAX_TOTAL, pixels: 64000000 };
    this.results = new Map();
    this.styles = new Map();
    this.files = new Map();
    this.counts = { stylesheets: 0, images: 0, scripts: 0, skipped: 0 };
  }
  async load(url, kind) {
    this.signal.throwIfAborted();
    if (!url || assetUrl(url, null, this.origin, kind) !== url) return null;
    if (this.results.has(url)) return this.results.get(url);
    if (this.results.size >= MAX_ASSETS || this.budget.remaining <= 0) {
      this.counts.skipped++;
      return null;
    }
    this.progress?.(this.results.size + 1);
    const result = await fetchAsset(url, kind, this.budget, this.signal);
    let value = null;
    if (!result) this.counts.skipped++;
    else if (kind === 'css') {
      value = result.text;
      this.counts.stylesheets++;
    } else if (kind === 'image') {
      value = 'image-' + (++this.counts.images) + '.' + result.ext;
      this.files.set(value, result.data);
    } else {
      value = 'source-' + (++this.counts.scripts) + '.html';
      this.files.set(value, sourceDocument(result.text));
    }
    this.results.set(url, value);
    return value;
  }
}

module.exports = { ArchiveAssets, assetUrl, dimensions };
