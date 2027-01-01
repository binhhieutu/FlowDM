'use strict';
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { checkedUrl, integer } = require('./policy.cjs');
const { parseUrlList } = require('./batch-import.cjs');
const { previewRange, previewHtml, grabFilter } = require('./batch-sources.cjs');
const { crawlLinks } = require('./site-grabber.cjs');
const { GrabProjects } = require('./grab-projects.cjs');
const { OfflineReader } = require('./offline-reader.cjs');
const { SiteArchive } = require('./site-archive.cjs');
function fields(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw Error('Invalid batch input');
}
const safeError = error => String(error?.message || error).replace(/https?:\/\/\S+/gi, '[URL]').slice(0, 300);
function selectedUrls(urls) {
  if (!Array.isArray(urls) || !urls.length || urls.length > 1000 || urls.some(url => typeof url !== 'string' || /[\r\n]/.test(url))) throw Error('Select 1–1000 valid URLs');
  const parsed = parseUrlList(urls.join('\n'));
  if (parsed.errors.length) throw Error('Selected list contains an invalid URL');
  if (!parsed.urls.length) throw Error('Select at least one URL');
  return parsed.urls;
}
class BatchService extends EventEmitter {
  constructor(manager, { crawl = crawlLinks, dataDir, clock = Date.now } = {}) {
    super(); this.manager = manager; this.crawl = crawl; this.job = null; this.worker = null; this.controller = null; this.closed = false; this.submitting = false;
    if (dataDir) this.projects = new GrabProjects(dataDir, manager, clock);
  }
  async init() {
    if (!this.projects || this.projectTimer) return;
    await this.projects.init();
    this.projectTimer = setInterval(() => this.checkProjects(), 15000);
    this.projectTimer.unref();
  }
  listProjects() { this.ready(); return this.projects.list(); }
  saveProject(input) { this.ready(); return this.projects.save(input); }
  removeProject(input) { this.ready(); return this.projects.remove(input); }
  readProject(input) { this.ready(); return this.projects.read(input); }
  checkProjects() {
    if (this.closed || !this.projects || this.archiving || this.job?.status === 'running' || this.manager.configuring ||
        ['countdown', 'dispatching'].includes(this.manager.powerInfo?.().status)) return;
    const projectId = this.projects.due();
    if (!projectId) return;
    this.manager.network(() => this.startGrab({ projectId }));
  }
  ready() { if (this.closed) throw Error('Batch service is closed'); }
  previewBatch(input) {
    this.ready(); fields(input, ['text', 'range', 'html']);
    if (Object.keys(input).length !== 1) throw Error('Chọn một nguồn liên kết.');
    if (Object.hasOwn(input, 'range')) return previewRange(input.range);
    if (Object.hasOwn(input, 'html')) return previewHtml(input.html);
    return parseUrlList(input.text);
  }
  async submitBatch(input) {
    this.ready(); fields(input, ['urls', 'queueId', 'directory', 'connections']);
    if (this.submitting) throw Error('Batch submit busy');
    const urls = selectedUrls(input.urls), queueId = input.queueId ?? 'default';
    if (typeof queueId !== 'string' || !this.manager.listQueues().some(queue => queue.id === queueId)) throw Error('Queue not found');
    if (input.directory !== undefined && (typeof input.directory !== 'string' || !path.isAbsolute(input.directory))) throw Error('Absolute destination required');
    const connections = integer(input.connections ?? 4, 1, 16, 'Connections');
    this.submitting = true;
    const created = [], errors = [];
    try {
      for (const [index, url] of urls.entries()) {
        if (this.closed) { errors.push({ index, message: 'Batch service closed' }); break; }
        try { created.push(await this.manager.add({ url, queueId, connections, checkDuplicate: true, ...(input.directory === undefined ? {} : { directory: input.directory }) })); }
        catch (error) { errors.push({ index, message: safeError(error) }); }
      }
      return { created, errors };
    } finally { this.submitting = false; }
  }
  listGrabs() { return this.job ? [structuredClone(this.job)] : []; }
  get archiving() { return !!this.archiveController; }
  checkArchive(input) {
    this.ready();
    if (this.job?.id !== input.id || this.job?.status !== 'completed' || this.job.projectId ||
        !this.job.archivePages || !this.archive) throw Error('Hãy quét thủ công lại để lưu website.');
    if (this.manager.configuring || this.archiveRoute?.deref() !== (this.manager.proxy || undefined) ||
        !!this.archiveRoute !== !!this.manager.proxy) throw Error('Proxy đã thay đổi. Hãy quét lại trước khi lưu.');
  }
  async saveArchive(input, chooseDirectory) {
    fields(input, ['id', 'scripts']);
    if (input.scripts !== undefined && typeof input.scripts !== 'boolean') throw Error('Tùy chọn mã nguồn không hợp lệ.');
    this.checkArchive(input);
    if (this.saving) throw Error('Đang lưu tệp khác.');
    this.saving = true;
    const controller = new AbortController();
    this.archiveController = controller;
    try {
      const result = await chooseDirectory({ title: 'Chọn nơi tạo thư mục website ngoại tuyến', properties: ['openDirectory', 'createDirectory'] });
      if (result.canceled || controller.signal.aborted) return null;
      this.checkArchive(input);
      const progress = count => this.emit('change', { id: input.id, archiveRequests: count });
      this.archiveWork = this.manager.network(() => this.archive.save(result.filePaths?.[0], !!input.scripts, controller.signal, progress));
      return await this.archiveWork;
    } finally { this.saving = false; this.archiveController = null; this.archiveWork = null; }
  }
  async saveOffline(input, chooseFile) {
    fields(input, ['id']);
    const current = () => {
      this.ready();
      if (!this.reader || this.job?.id !== input.id || this.job.status !== 'completed' ||
          this.job.projectId || !this.job.offlinePages) throw Error('Hãy quét thủ công lại để lưu bản đọc.');
    };
    current();
    if (this.saving) throw Error('Đang lưu bản đọc khác.');
    this.saving = true;
    try {
      const result = await chooseFile({ title: 'Lưu bản đọc ngoại tuyến', defaultPath: 'FlowDM-offline.html',
        filters: [{ name: 'Trang HTML', extensions: ['html'] }] });
      if (result.canceled) return null;
      current();
      return await this.reader.save(result.filePath);
    } finally { this.saving = false; }
  }
  publish() { const value = structuredClone(this.job); this.emit('change', value); return value; }
  startGrab(input) {
    this.ready();
    if (this.archiving || this.job?.status === 'running' || this.projects?.running) throw Error('Site Grabber busy');
    const projectId = input?.projectId;
    if (projectId !== undefined) {
      fields(input, ['projectId']);
      if (!this.projects || this.manager.configuring) throw Error('Dự án chưa sẵn sàng.');
      input = this.projects.begin(projectId);
    }
    fields(input, ['seed', 'maxDepth', 'maxPages', 'assets', 'include', 'exclude']);
    if (input.assets !== undefined && typeof input.assets !== 'boolean') throw Error('Invalid media option');
    const allowed = grabFilter(input);
    const seed = checkedUrl(input.seed).href;
    const maxDepth = integer(input.maxDepth ?? 2, 0, 2, 'Depth'), maxPages = integer(input.maxPages ?? 100, 1, 100, 'Pages');
    this.controller = new AbortController();
    this.reader = projectId || seed.includes('?') ? null : new OfflineReader(seed);
    this.archive = this.reader ? new SiteArchive(seed) : null;
    this.archiveRoute = this.archive && this.manager.proxy ? new WeakRef(this.manager.proxy) : null;
    this.job = { id: randomUUID(), status: 'running', pages: 0, links: [], errors: [], ...(projectId ? { projectId } : {}) };
    const job = this.job, signal = this.controller.signal;
    this.worker = Promise.resolve().then(() => this.runGrab(job, { seed, maxDepth, maxPages, signal, assets: input.assets }, allowed));
    this.publish(); return { id: job.id };
  }
  async runGrab(job, options, allowed) {
    const links = new Map(); let bytes = 0;
    try {
      const reader = this.reader;
      const capture = reader ? (...args) => { reader.add(...args); this.archive.add(...args); } : null;
      for await (const page of this.crawl(options, capture)) {
        options.signal.throwIfAborted(); job.pages++;
        if (page.error) job.errors = [...job.errors, { message: safeError(page.error) }].slice(-100);
        for (const item of page.links || []) {
          const url = checkedUrl(item.url); url.hash = '';
          if (url.origin !== new URL(options.seed).origin || links.has(url.href) || !allowed(url)) continue;
          const size = Buffer.byteLength(url.href, 'utf8');
          if (links.size >= 1000 || bytes + size > 512 * 1024) continue;
          links.set(url.href, { url: url.href, text: String(item.text || '').slice(0, 180) }); bytes += size;
        }
        job.links = [...links.values()]; this.publish();
      }
      job.status = 'completed';
      if (reader?.pages.length) job.offlinePages = reader.pages.length;
      if (this.archive?.pages.length) job.archivePages = this.archive.pages.length;
    } catch (error) {
      this.reader = this.archive = null;
      job.status = options.signal.aborted ? 'cancelled' : 'failed';
      if (!options.signal.aborted) job.error = safeError(error);
    }
    if (job.projectId) {
      try { await this.projects.finish(job); }
      catch {
        this.projects.loadError = 'Không thể lưu kết quả dự án. Đã dừng lịch quét. Kiểm tra thư mục dữ liệu và mở lại ứng dụng.';
        job.status = 'failed'; job.error = this.projects.loadError;
      }
    }
    this.publish();
  }
  async cancelGrab(input) {
    fields(input, ['id']);
    if (!this.job || input.id !== this.job.id) throw Error('Grab not found');
    if (this.archiving) {
      this.archiveController.abort();
      await Promise.allSettled([this.archiveWork]);
      return structuredClone(this.job);
    }
    this.controller?.abort(); await this.worker; return structuredClone(this.job);
  }
  async close() {
    this.closed = true; clearInterval(this.projectTimer);
    this.controller?.abort(); this.archiveController?.abort();
    await Promise.allSettled([this.worker, this.archiveWork]);
    this.reader = this.archive = null;
    await this.projects?.writes;
  }
}
module.exports = { BatchService, selectedUrls };
