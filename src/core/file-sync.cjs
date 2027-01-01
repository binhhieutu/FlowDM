'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { integer } = require('./policy.cjs');
const { requestViaProxy } = require('./proxy.cjs');
const { isStrongEtag } = require('./http-resume.cjs');
const { directUrl, isDigest, isId, makePin, routeFor, responseSignature, validatorFor } = require('./sync-identity.cjs');
const { rangeInfo, contentLength } = require('./http-client.cjs');
const { evaluateQueues } = require('./queue-scheduler.cjs');

const MAX_JOBS = 32;
const configKeys = ['id', 'name', 'url', 'queueId', 'intervalMinutes', 'enabled'];
const savedKeys = [...configKeys, 'route', 'lastAt', 'nextAt', 'lastTask', 'signature', 'status'];
const statuses = ['ready', 'waiting', 'queued', 'unchanged', 'failed', 'unsupported'];
function fields(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) {
    throw Error('Dữ liệu đồng bộ không hợp lệ.');
  }
}
function definition(input) {
  if (typeof input.name !== 'string' || input.name.length > 80 || !input.name.trim() || /[\x00-\x1f\x7f]/.test(input.name)) throw Error('Nhập tên đồng bộ tối đa 80 ký tự.');
  if (typeof input.enabled !== 'boolean' || !(input.queueId === 'default' || isId(input.queueId))) throw Error('Kiểm tra hàng đợi và lịch đồng bộ.');
  integer(input.intervalMinutes, 5, 10080, 'Chu kỳ (phút)');
  let url;
  try {
    url = directUrl(input.url);
  } catch { throw Error('Chỉ dùng URL tệp HTTP(S) trực tiếp, không có tài khoản, tham số truy vấn hoặc phần neo.'); }
  return { name: input.name.trim(), url, queueId: input.queueId, intervalMinutes: input.intervalMinutes, enabled: input.enabled };
}
function stored(item) {
  fields(item, savedKeys);
  if (!isId(item.id) || !isDigest(item.route) || (item.lastTask !== null && !isId(item.lastTask)) ||
      (item.signature !== null && !isDigest(item.signature)) || !statuses.includes(item.status)) throw Error('Invalid sync state');
  for (const key of ['nextAt','lastAt']) integer(item[key], 0, 8640000000000000, key);
  return { ...item, ...definition(item) };
}

function checkRemote(url, previous, maxBytes, signal) {
  const headers = { range:'bytes=0-0', 'accept-encoding':'identity', 'cache-control':'no-cache' };
  if (isStrongEtag(previous)) headers['if-none-match'] = previous.value;
  else if (previous?.type === 'modified' && validatorFor({ 'last-modified':previous.value })) headers['if-modified-since'] = previous.value;
  return new Promise((resolve, reject) => {
    const request = requestViaProxy(url, { signal, headers, maxHeaderSize:16384 }, response => {
      try {
        if (response.statusCode === 304 && previous) return resolve({ status:'unchanged' });
        if (![200,206].includes(response.statusCode)) return resolve({ status:'failed' });
        const range = response.statusCode === 206 ? rangeInfo(response) : null;
        const length = contentLength(response);
        if (range ? range.start || range.end || (length !== null && length !== 1) : response.headers['content-range']) return resolve({status:'unsupported'});
        const size = range ? range.total : length;
        const signature = responseSignature(response.headers,size);
        if (!signature || size > maxBytes) return resolve({ status:'unsupported' });
        resolve({ status:'changed', signature });
      } catch (error) { reject(error); }
      finally { response.destroy(); }
    });
    request.once('error', reject);
    request.end();
  });
}
function queueOpen(manager, item, now) {
  const queue = manager.listQueues().find(q => q.id === item.queueId);
  if (!queue || queue.error || !queue.enabled || ['shutdown','sleep','quit'].includes(queue.onComplete)) return false;
  // Evaluate the native scheduler's window and DST watermark without mutating the real queue.
  const candidate = { id:item.id, url:item.url, status:'queued' };
  return evaluateQueues({queues:[{...queue,taskIds:[item.id]}],tasks:[candidate],now}).runnableIds.includes(item.id);
}
function gate(manager, item, now) {
  if (manager.closed || manager.configuring || routeFor(manager) !== item.route || !queueOpen(manager,item,now)) return false;
  if (['countdown','dispatching'].includes(manager.powerInfo().status) || manager.queueState.pendingCompletions.size || manager.queueState.armedCompletion) return false;
  return !manager.list().some(task => task.url === item.url && !['completed','canceled'].includes(task.status));
}
function completedVersion(tasks, item) {
  return tasks.find(task => task.id === item.lastTask && task.status === 'completed' && task.syncPin?.watchId === item.id &&
    task.url === item.url && task.syncPin.route === item.route && task.finalUrl === item.url && task.validator);
}
function baseline(manager, item) {
  const last = completedVersion(manager.list(),item);
  if (!last) return { signature:item.signature };
  return { validator:last.validator, signature:last.syncPin.signature };
}

class FileSync {
  constructor(manager, { dataDir, clock=Date.now }) {
    this.manager = manager; this.clock = clock;
    this.file = path.join(dataDir,'file-sync.json');
    this.items = []; this.writes = Promise.resolve(); this.active = null;
    this.onChange = tasks => this.remember(tasks).catch(() => {this.timerError = true;});
  }
  async init() {
    try {
      const stat = await fs.lstat(this.file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) throw Error('Invalid sync store');
      const content = JSON.parse(await fs.readFile(this.file,'utf8'));
      if (content.version !== 1 || !Array.isArray(content.items) || content.items.length > MAX_JOBS) throw Error('Invalid sync store');
      const items = content.items.map(stored);
      for (const key of ['id','url']) if (new Set(items.map(item => item[key])).size !== items.length) throw Error('Duplicate sync entries');
      this.items = items;
    } catch (error) {
      if (error.code !== 'ENOENT') this.loadError = 'Không đọc được file-sync.json. Lịch đồng bộ đã dừng để bảo vệ dữ liệu.';
    }
    if (!this.loadError) {
      this.manager.on('change',this.onChange);
      await this.onChange(this.manager.list());
      this.timer = setInterval(() => this.tick().catch(() => { this.timerError = true; }), 15000);
      this.timer.unref();
    }
  }
  // Capture a successful version before its history can be removed. A queued,
  // canceled or failed transfer is never evidence of a successful download.
  async remember(tasks) {
    if (!this.items.some(item=>item.lastTask)) return;
    const completed = tasks.filter(task=>task.syncPin && task.status==='completed');
    if (!completed.length) return;
    const updated = item => {
      const last = completedVersion(completed,item);
      return last && item.signature !== last.syncPin.signature ? {...item,signature:last.syncPin.signature} : item;
    };
    if (this.items.some(item=>updated(item)!==item)) await this.commit(()=>({items:this.items.map(updated)}));
  }
  checkReady() {
    if (this.loadError) throw Error(this.loadError);
    if (this.closed) throw Error('Đồng bộ đã đóng.');
  }
  find(id) {
    this.checkReady();
    const item = this.items.find(entry => entry.id === id);
    if (!item) throw Error('Không tìm thấy lịch đồng bộ.');
    return item;
  }
  summary(item) {
    const { route, signature:previous, ...info } = item;
    return { ...info, routeBlocked:route !== routeFor(this.manager), running:this.active?.id === item.id };
  }
  list() {
    this.checkReady();
    if (this.timerError) throw Error('Không lưu được lịch đồng bộ. Kiểm tra dung lượng và quyền ghi.');
    return this.items.map(entry => this.summary(entry));
  }
  commit(update) {
    const save = this.writes.then(async () => {
      this.checkReady();
      const { items, result } = update();
      const temp = this.file+'.'+randomUUID()+'.tmp';
      try {
        const out = await fs.open(temp,'wx',0o600);
        try { await out.writeFile(JSON.stringify({version:1,items})); await out.sync(); }
        finally { await out.close(); }
        await fs.rename(temp,this.file); this.items = items; this.timerError = false;
        return result;
      } finally { await fs.unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    });
    this.writes = save.then(()=>undefined,()=>undefined);
    return save;
  }
  async save(input) {
    fields(input, configKeys);
    const config = definition(input);
    if (input.id !== undefined) this.find(input.id);
    if (input.id && this.active?.id === input.id) this.active.controller.abort();
    return this.commit(()=>{
      const old = input.id === undefined ? null : this.find(input.id);
      const others = this.items.filter(item=>item.id !== old?.id);
      if (others.length >= MAX_JOBS || others.some(item=>item.url === config.url)) throw Error('Liên kết đã có lịch hoặc đã đủ 32 lịch.');
      const queue = this.manager.listQueues().find(item => item.id === config.queueId);
      if (!queue || ['sleep','shutdown','quit'].includes(queue.onComplete)) throw Error('Chọn hàng đợi không đặt tắt máy, ngủ hoặc thoát ứng dụng.');
      const keep = old?.url === config.url && old.route === routeFor(this.manager);
      const history = keep ? old : { lastAt:0, lastTask:null, signature:null, status:'ready' };
      const item = { ...history, ...config, id:old?.id || randomUUID(), route:routeFor(this.manager),
        nextAt:config.enabled ? this.clock()+config.intervalMinutes*60000 : 0 };
      return {items:[...others,item],result:this.summary(item)};
    });
  }
  async remove(input) {
    fields(input,['id']); this.find(input.id);
    if (this.active?.id === input.id) this.active.controller.abort();
    return this.commit(()=>{this.find(input.id);return {items:this.items.filter(item=>item.id!==input.id),result:true};});
  }
  async tick() {
    if (this.closed || this.closing || this.active || this.loadError || this.timerError) return;
    const due = this.items.filter(item=>item.enabled && item.nextAt<=this.clock()).sort((a,b)=>a.nextAt-b.nextAt);
    if (due.length) await this.run({id:due[0].id});
  }
  async run(input) {
    fields(input,['id']);
    if (this.active) throw Error('Đang kiểm tra một lịch đồng bộ khác.');
    const item = this.find(input.id);
    const controller = new AbortController();
    const active = {id:item.id,controller}; this.active = active;
    try {
      active.work = this.check(item,controller.signal);
      const patch = await active.work;
      if (this.closed || controller.signal.aborted || !patch) return null;
      const result = await this.commit(() => {
        const current = this.items.find(entry=>entry.id===item.id);
        if (!current || controller.signal.aborted) return {items:this.items,result:null};
        const now = this.clock();
        const delay = patch.status === 'waiting' ? 60000 : item.intervalMinutes*60000;
        const updated = {...current,...patch,lastAt:now,nextAt:item.enabled ? now+delay : 0};
        return {items:this.items.map(other=>other.id===updated.id ? updated : other), result:this.summary(updated)};
      });
      if (result?.status === 'queued') await this.onChange(this.manager.list());
      return result;
    } finally { if (this.active === active) this.active = null; }
  }
  async check(item, signal) {
    const allowed = () => !signal.aborted && !this.closed && this.items.includes(item) && gate(this.manager,item,this.clock());
    if (!allowed()) return { status:'waiting' };
    try {
      const previous = baseline(this.manager,item);
      const remote = await this.manager.network(() => checkRemote(item.url,previous.validator,this.manager.maxBytes,
        AbortSignal.any([signal,AbortSignal.timeout(15000)])));
      if (!allowed()) return { status:'waiting' };
      if (remote.status === 'unchanged' || (remote.signature && remote.signature === previous.signature)) {
        return {status:'unchanged',signature:previous.signature};
      }
      if (remote.status !== 'changed') return {status:remote.status};
      const added = await this.manager.add({url:item.url,mediaType:'direct',queueId:item.queueId,description:item.name},()=>{
        if (!allowed()) throw Error('Synchronization no longer active');
        return makePin(item,remote.signature);
      });
      return {status:'queued',lastTask:added.id,signature:previous.signature || null};
    } catch { return {status:allowed() ? 'failed' : 'waiting'}; }
  }
  async close() {
    this.closing = true; clearInterval(this.timer); this.active?.controller.abort();
    this.manager.off('change',this.onChange);
    if (!this.loadError) await this.onChange(this.manager.list());
    await Promise.allSettled([this.active?.work,this.writes]);
    this.closed = true;
  }
}
module.exports = { FileSync };
