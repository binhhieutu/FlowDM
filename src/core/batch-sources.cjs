'use strict';
const { parseUrlList, canonicalUrl, MAX_URLS, MAX_TEXT_BYTES } = require('./batch-import.cjs');
const { extractImportLinks } = require('./html-links.cjs');
const { integer } = require('./policy.cjs');

function rangeBounds(from, to, digits) {
  const pair = [from, to];
  if (!pair.every(v => typeof v === 'string')) throw Error('Nhập điểm đầu và điểm cuối của dãy.');
  if (pair.every(v => /^\d{1,12}$/.test(v))) {
    const width = digits || Math.max(...pair.map(v => v.startsWith('0') ? v.length : 0));
    return { start: Number(from), end: Number(to), encode: value => String(value).padStart(width, '0') };
  }
  if (pair.every(v => /^[a-z]$/.test(v)) || pair.every(v => /^[A-Z]$/.test(v))) {
    return { start: from.charCodeAt(0), end: to.charCodeAt(0), encode: String.fromCharCode };
  }
  throw Error('Nhập hai số nguyên không âm (tối đa 12 chữ số) hoặc hai chữ cái cùng kiểu viết hoa/thường.');
}

function previewRange(range) {
  if (!range || typeof range !== 'object' || Array.isArray(range) ||
      Object.keys(range).some(key => !['template', 'from', 'to', 'step', 'digits'].includes(key))) throw Error('Dãy liên kết không hợp lệ.');
  const { template, from, to, step = 1, digits = 0 } = range;
  if (typeof template !== 'string' || template.length > 32768 || !template.split('#', 1)[0].includes('*')) {
    throw Error('Đặt dấu * vào phần cần thay trong URL, trước dấu #.');
  }
  integer(step, 1, 999999999999, 'Bước nhảy');
  integer(digits, 0, 12, 'Số chữ số');
  const { start, end, encode } = rangeBounds(from, to, digits);
  const count = Math.floor(Math.abs(end - start) / step) + 1;
  if (count > MAX_URLS) throw Error('Dãy vượt quá 1.000 liên kết.');
  const direction = start > end ? -1 : 1;
  const urls = []; let size = 0;
  for (let index = 0; index < count; index++) {
    const url = canonicalUrl(template.replaceAll('*', encode(start + direction * index * step)));
    size += Buffer.byteLength(url) + (index ? 1 : 0);
    if (size > MAX_TEXT_BYTES) throw Error('Dãy liên kết vượt quá 512 KiB.');
    urls.push(url);
  }
  return parseUrlList(urls.join('\n'));
}

function previewHtml(html) {
  if (typeof html !== 'string' || Buffer.byteLength(html) > MAX_TEXT_BYTES) throw Error('Tệp HTML phải là văn bản UTF-8, tối đa 512 KiB.');
  const urls = extractImportLinks(html, MAX_URLS, MAX_TEXT_BYTES);
  return parseUrlList(urls.join('\n'));
}

function extensions(value = '') {
  if (typeof value !== 'string' || value.length > 512) throw Error('Danh sách đuôi tệp không hợp lệ hoặc quá dài.');
  const tokens = value.toLowerCase().split(/[\s,;]+/).filter(Boolean).map(s => s.replace(/^\*?\./, ''));
  if (tokens.some(s => !/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/.test(s) || s.length > 32)) {
    throw Error('Nhập đuôi tệp, cách nhau bằng dấu phẩy, ví dụ jpg, png, tar.gz.');
  }
  return [...new Set(tokens)].map(value => '.' + value);
}

function grabFilter(input) {
  const include = extensions(input.include), exclude = extensions(input.exclude);
  return url => {
    let filename = url.pathname.split('/').pop();
    try { filename = decodeURIComponent(filename); } catch { /* Match a malformed escape literally. */ }
    const lower = filename.toLowerCase();
    const matches = extension => lower.endsWith(extension);
    return (!include.length || include.some(matches)) && !exclude.some(matches);
  };
}
module.exports = { previewRange, previewHtml, grabFilter };
