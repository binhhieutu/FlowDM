'use strict';
const path = require('node:path');
const { canonicalHost, taskHost } = require('./transfer-limits.cjs');
const GROUPS = {
  Programs: /\.(exe|msi|com|bat|cmd|ps1|sh|appimage|deb|rpm|dmg|pkg)$/i,
  Archives: /\.(zip|rar|7z|tar|gz|bz2|xz|iso)$/i,
  Videos: /\.(mp4|mkv|webm|mov|avi|ts|m3u8|mpd)$/i,
  Music: /\.(mp3|m4a|aac|flac|wav|ogg|opus)$/i,
  Images: /\.(png|jpe?g|gif|webp|svg|bmp|tiff?)$/i,
  Documents: /\.(pdf|docx?|xlsx?|pptx?|txt|csv|epub|odt|rtf)$/i
};
function categoryFor({ filename, mime = '' }) {
  if (typeof filename !== 'string' || !filename || /[<>:"/\\|?*\x00-\x1f]/.test(filename) || filename === '..' || filename === '.') throw Error('Unsafe category filename');
  const type = String(mime).split(';')[0].trim().toLowerCase();
  if (GROUPS.Programs.test(filename) || /(?:x-msdownload|x-msdos-program|x-executable|x-sh|x-powershell)/.test(type)) return 'Programs';
  for (const [name, pattern] of Object.entries(GROUPS)) if (pattern.test(filename)) return name;
  if (type.startsWith('video/')) return 'Videos';
  if (type.startsWith('audio/')) return 'Music';
  if (type.startsWith('image/')) return 'Images';
  if (type === 'application/pdf' || type.startsWith('text/')) return 'Documents';
  return 'Other';
}
function validateCategoryRules(rules) {
  if (!Array.isArray(rules) || rules.length > 64) throw Error('Phân loại tệp hỗ trợ tối đa 64 quy tắc.');
  const keys = new Set();
  return Array.from(rules, rule => {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) ||
      Object.keys(rule).some(key => !['name', 'extensions', 'host', 'directory'].includes(key))) throw Error('Phân loại tệp không hợp lệ.');
    const { name, extensions, directory } = rule;
    if (typeof name !== 'string' || !name.trim() || name.length > 64 || /[<>:"/\\|?*\x00-\x1f\x7f]/.test(name) ||
      ['.', '..', 'programs'].includes(name.trim().toLowerCase())) throw Error('Phân loại tệp cần tên hợp lệ, khác Programs.');
    if (typeof directory !== 'string' || !path.isAbsolute(directory) || directory.length > 32768 ||
      /[\x00-\x1f\x7f]/.test(directory)) throw Error('Phân loại tệp cần đường dẫn thư mục tuyệt đối.');
    if (!Array.isArray(extensions) || extensions.length < 1 || extensions.length > 100) throw Error('Phân loại tệp cần từ 1 đến 100 đuôi tệp.');
    let host;
    try { host = rule.host === '' || rule.host === undefined ? '' : canonicalHost(rule.host); }
    catch { throw Error('Phân loại tệp cần tên máy chủ hợp lệ, bỏ giao thức và cổng.'); }
    const normalized = Array.from(extensions, extension => {
      if (typeof extension !== 'string' || !/^[a-z0-9][a-z0-9_+-]{0,31}$/i.test(extension)) throw Error('Phân loại tệp có đuôi tệp không hợp lệ.');
      const key = host + '/' + extension.toLowerCase();
      if (keys.has(key)) throw Error('Phân loại tệp bị trùng đuôi tệp trên cùng máy chủ.');
      keys.add(key); return extension.toLowerCase();
    });
    return { name: name.trim(), extensions: normalized, host, directory: path.resolve(directory) };
  });
}
function categoryDestination({ filename, mime, root, enabled, directory, rules = [], url }) {
  if (!enabled) return {};
  const category = categoryFor({ filename, mime });
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('Absolute category root required');
  if (category !== 'Programs' && rules.length) {
    const host = url ? taskHost(url) : '';
    const suffix = path.extname(filename).slice(1).toLowerCase();
    const matching = rules.filter(rule => rule.extensions.includes(suffix));
    const match = matching.find(rule => rule.host === host) || matching.find(rule => !rule.host);
    if (match) return { category: match.name, directory: directory ?? match.directory };
  }
  if (directory !== undefined) return { category, directory };
  const destination = path.resolve(root, category);
  if (path.dirname(destination) !== path.resolve(root)) throw Error('Category escaped root');
  return { category, directory: destination };
}
module.exports = { categoryFor, categoryDestination, validateCategoryRules };
