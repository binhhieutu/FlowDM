'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { canonicalUrl } = require('./batch-import.cjs');
const { tokenize, decode } = require('./html-links.cjs');

const MAX_CAPTURE = 4 * 1024 * 1024;
const MAX_PAGE = 256 * 1024;
const MAX_SOURCE = 16 * 1024 * 1024;
const MAX_FILE = 8 * 1024 * 1024;
const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre']);
const BREAKS = new Set(['article', 'div', 'section', 'header', 'footer', 'br', 'hr', 'tr', 'main']);
const HIDE = new Set(['head', 'form', 'select', 'button', 'template', 'svg', 'canvas', 'object', 'noscript', 'video', 'audio', 'math', 'datalist']);
const VOID = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
const digest = url => createHash('sha256').update(url).digest('hex');
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = text => text.replace(/[&<>"']/g, char => entities[char]);

function publicUrl(value, base, origin) {
  if (!value || value.length > 32768 || /[\x00-\x1f\x7f]/.test(value)) return null;
  try {
    const url = canonicalUrl(new URL(value, base || undefined).href);
    return !url.includes('?') && new URL(url).origin === origin ? url : null;
  } catch { return null; }
}

function readable(raw) {
  // Avoid turning visible signed URLs into text in the saved document.
  const text = decode(raw).replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
  return text.replace(/\S+/gu, word => /(?:\/\/|%3f|(?:token|signature|sig|auth)=)/i.test(word) || (word.includes('=') && /[?&]/.test(word))
    ? '[liên kết]' : word);
}

function metadata(html, url, origin) {
  let base = url;
  let foundBase = false;
  for (const token of tokenize(html)) {
    if (token.closing || !token.attributes) continue;
    const attrs = token.attributes;
    if (token.name === 'meta' && /(?:robots|bot|cache-control)/i.test(decode(attrs.name || attrs['http-equiv'] || '')) &&
        /\b(?:noarchive|nosnippet|no-store|private)\b/i.test(decode(attrs.content || ''))) return null;
    if (token.name === 'base' && !foundBase && Object.hasOwn(attrs, 'href')) {
      foundBase = true;
      base = publicUrl(decode(attrs.href, true), url, origin);
    }
  }
  return { base };
}

function extractBlocks(html, base, origin, budget) {
  const blocks = [];
  let suppressed = null, depth = 0, kind = 'p', list = '', target = null;
  let parts = [], bytes = 0, title = '', count = 0, truncated = false;
  function finish() {
    const text = parts.map(part => part.text).join('').trim();
    if (text) {
      if (!title && /^h[1-6]$/.test(kind)) title = text.slice(0, 100);
      blocks.push({ kind, list: kind === 'li' ? list || 'ul' : '', parts });
    }
    parts = []; kind = 'p';
  }
  for (const token of tokenize(html)) {
    if (++count > 30000 || blocks.length >= 2048 || bytes + 256 > budget) { truncated = true; break; }
    const { name, closing, attributes: attrs } = token;
    if (suppressed) {
      if (name === suppressed && (depth += closing ? -1 : 1) === 0) suppressed = null;
      continue;
    }
    if (token.text !== undefined) {
      const text = readable(token.text.slice(0, 16384));
      if (!text.trim() && !parts.length) continue;
      const size = Buffer.byteLength(escape(text)) + 192;
      if (bytes + size > budget) { truncated = true; break; }
      if (token.text.length > 16384) truncated = true;
      parts.push({ text, target }); bytes += size;
      continue;
    }
    if (!closing && !VOID.has(name) && (HIDE.has(name) || Object.hasOwn(attrs, 'hidden') || attrs['aria-hidden'] === 'true')) {
      suppressed = name; depth = 1; continue;
    }
    if (name === 'a') {
      const href = closing ? null : publicUrl(decode(attrs.href || '', true), base, origin);
      if (!closing && Object.hasOwn(attrs, 'href') && !href) {
        suppressed = 'a'; depth = 1; target = null; continue;
      }
      if (href && parts.length && parts.at(-1).target) {
        parts.push({ text: ' ', target: null }); bytes += 192;
      }
      target = href ? digest(href) : null;
    } else if (name === 'ul' || name === 'ol') {
      finish(); list = closing ? '' : name;
    } else if (BLOCKS.has(name) || BREAKS.has(name)) {
      finish();
      if (!closing && BLOCKS.has(name)) kind = name;
    }
  }
  finish();
  return { blocks, bytes, title, truncated };
}

function renderPage(page, ids, index) {
  const output = ['<article id="page-' + (index + 1) + '"><a href="#contents">Mục lục</a>'];
  let open = '';
  for (const { kind, list, parts } of page.blocks) {
    if (list !== open) {
      if (open) output.push('</' + open + '>');
      if (list) output.push('<' + list + '>');
      open = list;
    }
    output.push('<' + kind + '>');
    for (const part of parts) {
      const id = ids.get(part.target);
      const text = escape(part.text);
      output.push(id ? '<a href="#page-' + id + '">' + text + '</a>' : text);
    }
    output.push('</' + kind + '>');
  }
  if (open) output.push('</' + open + '>');
  if (page.truncated) output.push('<p>Đã rút gọn trang này do giới hạn dung lượng.</p>');
  return output.join('') + '</article>';
}

const style = 'body{max-width:46rem;margin:2rem auto;padding:0 1rem;font:17px/1.65 system-ui;color:#243142;background:#fcfcfd;overflow-wrap:anywhere}article{border-top:1px solid #cad1dc;margin-top:2rem;padding-top:1rem}article:target{border-top:3px solid #255abb}a{color:#2453aa}pre{white-space:pre-wrap}h1,h2,h3{line-height:1.3}';
const styleHash = createHash('sha256').update(style).digest('base64');
function renderBook(pages) {
  const ids = new Map();
  const contents = pages.map((page, index) => {
    for (const key of page.keys) ids.set(key, index + 1);
    return '<li><a href="#page-' + (index + 1) + '">' + escape(page.title || 'Trang ' + (index + 1)) + '</a></li>';
  });
  const csp = "default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'sha256-" + styleHash + "'";
  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    csp + '"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Bản đọc ngoại tuyến · FlowDM</title><style>' + style + '</style></head><body>' +
    '<nav id="contents"><h1>Mục lục</h1><ol>' + contents.join('') + '</ol></nav>' +
    pages.map((page, index) => renderPage(page, ids, index)).join('') + '</body></html>';
}

class OfflineReader {
  constructor(seed) {
    this.origin = new URL(seed).origin;
    this.pages = [];
    this.remaining = MAX_CAPTURE;
    this.source = MAX_SOURCE;
  }
  add(html, url, requested) {
    if (this.pages.length >= 100 || this.remaining < 256 || this.source < html.length) return;
    if (![url, requested].every(value => publicUrl(value, null, this.origin) === value)) return;
    this.source -= Buffer.byteLength(html);
    if (this.source < 0) return;
    const info = metadata(html, url, this.origin);
    if (!info) return;
    const page = extractBlocks(html, info.base, this.origin, Math.min(this.remaining, MAX_PAGE));
    if (!page.blocks.length) return;
    this.remaining -= page.bytes;
    this.pages.push({ ...page, keys: [digest(url), digest(requested)] });
  }
  async save(filePath) {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !/\.html$/i.test(filePath) ||
        (process.platform === 'win32' && filePath.slice(2).includes(':'))) throw Error('Hãy chọn tệp .html mới.');
    const html = renderBook(this.pages);
    const bytes = Buffer.byteLength(html);
    if (bytes > MAX_FILE) throw Error('Bản đọc vượt quá 8 MiB. Hãy giảm số trang.');
    try { await fs.writeFile(filePath, html, { flag: 'wx', mode: 0o600 }); }
    catch (error) {
      if (error.code === 'EEXIST') throw Error('Tên tệp đã tồn tại. Hãy chọn tên mới.');
      throw Error('Không thể lưu tệp HTML. Hãy kiểm tra thư mục và dung lượng trống.');
    }
    return { pages: this.pages.length, bytes };
  }
}

module.exports = { OfflineReader, escape, publicUrl, readable, metadata };
