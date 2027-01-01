'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { tokenize, decode } = require('./html-links.cjs');
const { publicUrl, escape, metadata, readable } = require('./offline-reader.cjs');
const { deadline } = require('./site-grabber.cjs');
const { ArchiveAssets, assetUrl } = require('./archive-assets.cjs');
const { declarations, styleRules, renderStyles } = require('./archive-styles.cjs');

const ACCEPT = new Set(('main article section aside nav h1 h2 h3 h4 h5 h6 p div span br hr em strong b i u sub sup ' +
  's pre blockquote code kbd mark small time ul ol li dl dt dd table thead tbody tfoot tr td th caption ' +
  'figure figcaption header footer address summary details a img').split(' '));
const SUPPRESS = new Set(['form', 'select', 'button', 'template', 'svg', 'canvas', 'object', 'noscript', 'video', 'audio', 'math', 'datalist']);
const VOID = new Set(['br', 'hr', 'img']);
const MAX_SOURCE = 16 * 1024 * 1024;
const MAX_OUTPUT = 48 * 1024 * 1024;
const MAX_REFERENCE = 2048;
const pageName = id => id === 1 ? 'index.html' : 'page-' + id + '.html';
const safeId = value => /^[\w-]{1,80}$/.test(value || '') ? value : '';

function link(raw, base, origin) {
  const decoded = decode(raw || '', true);
  if (!decoded || decoded.length > MAX_REFERENCE) return null;
  const url = publicUrl(decoded, base, origin);
  if (!url) return null;
  const fragment = safeId(decoded.split('#')[1]);
  return { url, fragment: fragment ? '#' + fragment : '' };
}

function attributes(attrs, page) {
  const id = safeId(attrs.id);
  let result = id ? ' id="' + id + '"' : '';
  const classes = (attrs.class || '').split(/\s+/, 9).map(safeId).filter(Boolean);
  if (attrs.style && attrs.style.length < 2048 && page.styles.length < 160) {
    const values = declarations(decode(attrs.style), page.base, page.origin);
    if (values.length) {
      const name = 'flowdm-inline-' + page.styles.length;
      classes.push(name);
      page.styles.push({ rules: [{ selector: '.flowdm-document .' + name, values }] });
    }
  }
  if (classes.length) result += ' class="' + classes.join(' ') + '"';
  for (const name of ['width', 'height', 'colspan', 'rowspan']) {
    if (/^\d{1,4}$/.test(attrs[name] || '')) result += ' ' + name + '="' + attrs[name] + '"';
  }
  return result;
}

function captureResource(page, token) {
  const { name, attributes: attrs, content } = token;
  if (name === 'title' && !page.title) page.title = readable(content.slice(0, 160)).trim();
  if (name === 'script' && page.scripts.length < 16) {
    const url = assetUrl(decode(attrs.src || '', true), page.base, page.origin, 'js');
    if (url && !page.scripts.includes(url)) page.scripts.push(url);
  }
  if (name === 'style' && page.styles.length < 160) {
    page.styles.push({ rules: styleRules(content, page.base, page.origin) });
  }
  if (name === 'link' && /\bstylesheet\b/i.test(attrs.rel || '') && page.styles.length < 160) {
    const url = assetUrl(decode(attrs.href || '', true), page.base, page.origin, 'css');
    if (url && !page.styles.some(style => style.url === url)) page.styles.push({ url });
  }
}

function capturePage(html, info, origin) {
  const page = { base: info.base, origin, title: '', parts: [], styles: [], scripts: [] };
  const stack = [];
  let hidden = null, depth = 0, inHead = false, count = 0, visible = false;
  for (const token of tokenize(html, { archive: true })) {
    if (++count > 16000) return null;
    const { name, attributes: attrs, closing } = token;
    if (hidden) {
      if (hidden === name && (depth += closing ? -1 : 1) === 0) hidden = null;
      continue;
    }
    if (name === 'head') { inHead = !closing; continue; }
    if (token.text !== undefined) {
      if (inHead) continue;
      const text = readable(token.text);
      if (text.trim()) visible = true;
      page.parts.push(escape(text)); continue;
    }
    if (!closing && ['link', 'style', 'title', 'script'].includes(name)) { captureResource(page, token); continue; }
    if (inHead) continue;
    if (!closing && (SUPPRESS.has(name) || (ACCEPT.has(name) && !VOID.has(name) && ('hidden' in attrs || attrs['aria-hidden'] === 'true')))) {
      hidden = name; depth = 1; continue;
    }
    if (!ACCEPT.has(name)) continue;
    if (closing) {
      const pos = stack.lastIndexOf(name);
      if (pos >= 0) while (stack.length > pos) page.parts.push('</' + stack.pop() + '>');
      continue;
    }
    if (stack.length > 96) return null;
    const flags = attributes(attrs, page);
    if (name === 'img') {
      const image = assetUrl(decode(attrs.src || '', true), info.base, origin, 'image');
      if (image && !('hidden' in attrs)) {
        visible = true;
        page.parts.push({ image, flags, alt: escape(readable((attrs.alt || '').slice(0, 256))) });
      }
    } else if (name === 'a') {
      const target = link(attrs.href, info.base, origin);
      if (!target && attrs.href) { hidden = 'a'; depth = 1; continue; }
      page.parts.push({ target, flags });
    } else page.parts.push('<' + name + flags + '>');
    if (!VOID.has(name)) stack.push(name);
  }
  while (stack.length) page.parts.push('</' + stack.pop() + '>');
  return visible ? page : null;
}

async function renderPage(page, id, pages, targets, assets, saveScripts, sheet) {
  const body = [];
  for (const part of page.parts) {
    if (typeof part === 'string') { body.push(part); continue; }
    if (part.image) {
      const filename = await assets.load(part.image, 'image');
      body.push(filename ? '<img src="' + filename + '" alt="' + part.alt + '"' + part.flags + '>' : part.alt);
    } else {
      const target = targets.get(part.target?.url);
      const href = target ? ' href="' + pageName(target) + part.target.fragment + '"' : '';
      body.push('<a' + href + part.flags + '>');
    }
  }
  const nav = ['<strong>FlowDM · Ngoại tuyến · ' + id + '/' + pages + '</strong>'];
  if (id > 1) nav.push('<a href="index.html">Về đầu</a>');
  if (id > 2) nav.push('<a href="' + pageName(id - 1) + '">Trước</a>');
  if (id < pages) nav.push('<a href="' + pageName(id + 1) + '">Tiếp</a>');
  if (saveScripts) {
    for (const url of page.scripts) {
      const file = await assets.load(url, 'js');
      if (file) nav.push('<a href="' + file + '">Mã nguồn ' + file.match(/\d+/)[0] + '</a>');
    }
  }
  const policy = "default-src 'none'; script-src 'none'; base-uri 'none'; form-action 'none'; img-src file:; style-src file:";
  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy + '"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + escape(page.title || 'Trang ' + id) + '</title><link rel="stylesheet" href="' + sheet + '"></head>' +
    '<body><nav class="flowdm-tools">' + nav.join('') + '</nav><div class="flowdm-document">' + body.join('') + '</div></body></html>';
}

async function publish(folder, files, signal) {
  const directory = await fs.mkdtemp(path.join(folder, 'FlowDM-site-'));
  const written = [];
  try {
    for (const [name, data] of files) {
      signal.throwIfAborted();
      const file = path.join(directory, name);
      const handle = await fs.open(file, 'wx', 0o600);
      written.push(file);
      try { await handle.writeFile(data); } finally { await handle.close(); }
    }
    signal.throwIfAborted();
    return path.basename(directory);
  } catch (error) {
    // Only remove files we created. Never recursively remove a user-selected path.
    await Promise.allSettled(written.map(file => fs.unlink(file)));
    await fs.rmdir(directory).catch(() => {});
    throw error;
  }
}

class SiteArchive {
  constructor(seed) {
    this.origin = new URL(seed).origin;
    this.pages = [];
    this.targets = new Map();
    this.remaining = MAX_SOURCE;
    this.captured = 0;
  }
  add(html, url, requested) {
    if (this.pages.length >= 100 || this.remaining <= 0 || this.captured >= 8 * 1024 * 1024) return;
    if (![url, requested].every(item => publicUrl(item, null, this.origin) === item && item.length <= MAX_REFERENCE)) return;
    this.remaining -= Buffer.byteLength(html);
    if (this.remaining < 0) return;
    const info = metadata(html, url, this.origin);
    const page = info && capturePage(html, info, this.origin);
    if (!page) return;
    this.captured += Buffer.byteLength(JSON.stringify(page));
    if (this.captured > 8 * 1024 * 1024) return;
    const index = this.pages.push(page);
    this.targets.set(url, index); this.targets.set(requested, index);
  }
  async save(folder, scripts, signal, progress) {
    if (typeof folder !== 'string' || !path.isAbsolute(folder) || /^(?:\\\\|\/\/)/.test(folder) || !this.pages.length) {
      throw Error('Hãy chọn thư mục cục bộ để lưu website.');
    }
    const total = deadline(60000, signal);
    const assets = new ArchiveAssets(this.origin, total.signal, progress);
    try {
      const files = new Map();
      let bytes = 0;
      for (const [index, page] of this.pages.entries()) {
        total.signal.throwIfAborted();
        const sheet = 'page-' + (index + 1) + '.css';
        const css = await renderStyles(page.styles, assets);
        const html = await renderPage(page, index + 1, this.pages.length, this.targets, assets, scripts, sheet);
        bytes += Buffer.byteLength(css) + Buffer.byteLength(html);
        if (bytes > MAX_OUTPUT) break;
        files.set(sheet, css);
        files.set(pageName(index + 1), html);
      }
      for (const data of assets.files.values()) bytes += data.length;
      if (bytes > MAX_OUTPUT) throw Error('Bản lưu vượt quá 48 MiB. Hãy giảm số trang.');
      const name = await publish(folder, new Map([...assets.files, ...files]), total.signal);
      return { folder: name, bytes, pages: this.pages.length, ...assets.counts };
    } catch (error) {
      if (signal.aborted) throw Error('Đã dừng lưu website.');
      if (total.signal.aborted) throw Error('Đã quá 60 giây. Hãy giảm số trang.');
      if (error.message?.startsWith('Bản lưu vượt')) throw error;
      throw Error('Không thể lưu website. Kiểm tra thư mục và dung lượng trống.');
    } finally { total.dispose(); }
  }
}

module.exports = { SiteArchive };
