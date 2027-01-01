'use strict';
const { randomUUID, createHash } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs/promises');
const { integer } = require('./policy.cjs');
const { canonicalUrl, MAX_URLS, MAX_TEXT_BYTES } = require('./batch-import.cjs');
const { grabFilter } = require('./batch-sources.cjs');

const MAX_PROJECTS = 16;
const HISTORY = 4096;
const editable = ['id', 'name', 'seed', 'maxDepth', 'maxPages', 'assets', 'include', 'exclude', 'intervalMinutes'];
const digest = value => createHash('sha256').update(value).digest('hex');
const validDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function fields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !allowed.includes(k))) throw Error('Dữ liệu dự án không hợp lệ.');
}
function definition(input) {
  const { name, seed, maxDepth = 2, maxPages = 100, assets = false, include = '', exclude = '', intervalMinutes = 0 } = input;
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) throw Error('Nhập tên dự án dài tối đa 80 ký tự.');
  const url = canonicalUrl(seed);
  if (url.includes('?')) throw Error('Dự án chỉ lưu URL không có tham số truy vấn. Dùng quét thủ công cho URL có tham số.');
  if (typeof assets !== 'boolean') throw Error('Tùy chọn nội dung nhúng không hợp lệ.');
  grabFilter({ include, exclude });
  integer(maxDepth, 0, 2, 'Độ sâu'); integer(maxPages, 1, 100, 'Số trang');
  if (intervalMinutes !== 0) integer(intervalMinutes, 5, 10080, 'Chu kỳ');
  return { name: name.trim(), seed: url, maxDepth, maxPages, assets, include, exclude, intervalMinutes };
}
function validateStored(item) {
  fields(item, [...editable, 'route', 'nextAt', 'lastAt', 'status', 'ignored', 'pending', 'seen']);
  const config = definition(item);
  if (typeof item.id !== 'string' || !/^[0-9a-f-]{36}$/.test(item.id) || !validDigest(item.route)) throw Error('Invalid project identity');
  if (!['ready', 'completed', 'cancelled', 'failed', 'partial'].includes(item.status)) throw Error('Invalid project state');
  for (const stamp of [item.nextAt, item.lastAt, item.ignored]) integer(stamp, 0, Number.MAX_SAFE_INTEGER, 'Project record');
  const origin = new URL(config.seed).origin;
  if (!Array.isArray(item.pending) || item.pending.length > MAX_URLS ||
      item.pending.some(url => canonicalUrl(url) !== url || url.includes('?') || new URL(url).origin !== origin) ||
      Buffer.byteLength(item.pending.join('\n')) > MAX_TEXT_BYTES ||
      !Array.isArray(item.seen) || item.seen.length > HISTORY || !item.seen.every(validDigest)) throw Error('Invalid project results');
  return { ...item, ...config };
}
function privateRoute(manager) {
  const proxy = manager.preferenceInfo().proxy;
  return digest(JSON.stringify(proxy ? [proxy.type, proxy.host, proxy.port, !!proxy.authenticated] : ['direct']));
}
function nextRun(project, now) {
  return project.intervalMinutes ? now + project.intervalMinutes * 60000 : 0;
}
function updateResults(project, job, now) {
  const fresh = { ...project, lastAt: now, nextAt: nextRun(project, now), status: job.status };
  if (job.status !== 'completed') return fresh;
  const known = new Set(project.seen), pending = new Set(project.pending);
  let size = Buffer.byteLength(project.pending.join('\n')), ignored = 0;
  for (const { url } of job.links) {
    if (known.has(digest(url)) || pending.has(url)) continue;
    const extra = Buffer.byteLength(url) + (pending.size ? 1 : 0);
    if (url.includes('?') || pending.size >= MAX_URLS || size + extra > MAX_TEXT_BYTES) { ignored++; continue; }
    size += extra; pending.add(url);
  }
  return { ...fresh, pending: [...pending], ignored, status: job.errors.length ? 'partial' : job.status };
}

class GrabProjects {
  constructor(dataDir, manager, clock) {
    this.file = path.join(dataDir, 'grab-projects.json'); this.manager = manager; this.clock = clock;
    this.items = []; this.writes = Promise.resolve(); this.saving = 0; this.running = null;
  }
  async init() {
    try {
      const info = await fs.stat(this.file);
      if (info.size > 16 * 1024 * 1024) throw Error('Oversize project store');
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.projects) || data.projects.length > MAX_PROJECTS ||
          new Set(data.projects.map(p => p.id)).size !== data.projects.length) throw Error('Invalid projects');
      this.items = data.projects.map(validateStored);
    } catch (error) {
      if (error.code !== 'ENOENT') this.loadError = 'Không thể đọc grab-projects.json. Đã dừng lịch quét để bảo vệ dữ liệu.';
    }
  }
  ready() { if (this.loadError) throw Error(this.loadError); }
  find(id) {
    this.ready();
    const project = this.items.find(item => item.id === id);
    if (!project) throw Error('Không tìm thấy dự án.');
    return project;
  }
  summary(project) {
    const { pending, seen, route, ...details } = project;
    return { ...details, pendingCount: pending.length, routeBlocked: route !== privateRoute(this.manager), running: this.running === project.id };
  }
  list() { this.ready(); return this.items.map(item => this.summary(item)); }
  due() {
    if (this.loadError || this.saving || this.running) return null;
    const now = this.clock(), route = privateRoute(this.manager);
    return this.items.filter(p => p.intervalMinutes && p.nextAt <= now && p.route === route).sort((a, b) => a.nextAt - b.nextAt)[0]?.id;
  }
  begin(id) {
    if (this.saving || this.running) throw Error('Dự án đang được cập nhật. Vui lòng thử lại.');
    const project = this.find(id);
    if (this.summary(project).routeBlocked) throw Error('Đường truyền đã đổi. Khôi phục proxy cũ hoặc lưu lại dự án để dùng đường truyền hiện tại.');
    this.running = id;
    return Object.fromEntries(['seed', 'maxDepth', 'maxPages', 'assets', 'include', 'exclude'].map(k => [k, project[k]]));
  }
  async finish(job) {
    try {
      await this.write(() => {
        const next = updateResults(this.find(job.projectId), job, this.clock());
        return { items: this.items.map(p => p.id === next.id ? next : p) };
      });
    } finally { this.running = null; }
  }
  write(change) {
    this.saving++;
    const save = this.writes.then(async () => {
      this.ready();
      const { items, result } = change();
      const temporary = this.file + '.' + randomUUID() + '.tmp';
      const file = await fs.open(temporary, 'wx', 0o600);
      try {
        try { await file.writeFile(JSON.stringify({ version: 1, projects: items })); await file.sync(); }
        finally { await file.close(); }
        await fs.rename(temporary, this.file);
      } finally { await fs.unlink(temporary).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
      this.items = items; return result;
    }).finally(() => { this.saving--; });
    this.writes = save.catch(() => undefined);
    return save;
  }
  save(input) {
    return this.write(() => {
      fields(input, editable);
      const config = definition(input), old = input.id === undefined ? null : this.find(input.id);
      if (old && this.running === old.id) throw Error('Dừng quét dự án trước khi sửa.');
      if (!old && this.items.length >= MAX_PROJECTS) throw Error('Đã đạt giới hạn 16 dự án.');
      const others = this.items.filter(p => p.id !== old?.id);
      if (others.some(p => p.name.toLowerCase() === config.name.toLowerCase())) throw Error('Tên dự án đã tồn tại.');
      const same = old && old.seed === config.seed;
      if (old?.pending.length && !same) throw Error('Còn liên kết chưa xem. Hãy tạo dự án mới cho trang khác hoặc đánh dấu đã xem trước khi đổi trang.');
      const history = same ? old : { pending: [], seen: [], lastAt: 0, ignored: 0, status: 'ready' };
      const project = { ...history, ...config, id: old?.id || randomUUID(), route: privateRoute(this.manager), nextAt: nextRun(config, this.clock()) };
      return { items: [...others, project], result: this.summary(project) };
    });
  }
  remove(input) {
    return this.write(() => {
      fields(input, ['id']); this.find(input.id);
      if (this.running === input.id) throw Error('Dừng quét dự án trước khi xóa.');
      return { items: this.items.filter(p => p.id !== input.id), result: true };
    });
  }
  async read(input) {
    fields(input, ['id', 'reviewed']);
    const project = this.find(input.id);
    if (input.reviewed === undefined) return { urls: [...project.pending] };
    return this.write(() => {
      const current = this.find(input.id), pending = new Set(current.pending);
      if (!Array.isArray(input.reviewed) || input.reviewed.length > MAX_URLS || input.reviewed.some(url => !pending.has(url))) throw Error('Danh sách liên kết đã thay đổi. Vui lòng xem lại.');
      const reviewed = new Set(input.reviewed);
      const next = { ...current, pending: current.pending.filter(url => !reviewed.has(url)), seen: [...current.seen, ...[...reviewed].map(digest)].slice(-HISTORY) };
      return { items: this.items.map(p => p.id === next.id ? next : p), result: { urls: [...next.pending] } };
    });
  }
}
module.exports = { GrabProjects };
