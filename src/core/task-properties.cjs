'use strict';
const path = require('node:path');
const { uniqueDestination } = require('./storage.cjs');
const { categoryDestination } = require('./categories.cjs');
const { filenameFor, integer } = require('./policy.cjs');

function description(value) {
  if (typeof value !== 'string' || value.length > 1024 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw Error('Mô tả không hợp lệ hoặc vượt quá 1.024 ký tự.');
  return value.trim();
}
function basicHeaders(credentials) {
  if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials) ||
      Object.keys(credentials).some(key => !['user','password'].includes(key)) ||
      typeof credentials.user !== 'string' || !credentials.user.trim() || credentials.user.includes(':') ||
      typeof credentials.password !== 'string' || [credentials.user,credentials.password].some(s => s.length > 1024 || /[\x00-\x1f\x7f]/.test(s))) {
    throw Error('Kiểm tra tên đăng nhập và mật khẩu HTTP.');
  }
  return { authorization: 'Basic ' + Buffer.from(credentials.user + ':' + credentials.password, 'utf8').toString('base64') };
}
function prepareAdd(input) {
  if (!input || typeof input !== 'object') throw Error('Download options are required');
  if (input.startPaused !== undefined && typeof input.startPaused !== 'boolean') throw Error('Lựa chọn tải sau không hợp lệ.');
  if (input.startPaused && input.startAt != null) throw Error('Chọn tải sau hoặc hẹn giờ, không chọn cả hai.');
  if (input.description !== undefined) description(input.description);
  if (input.httpCredentials === undefined) return input;
  if (input.headers !== undefined || input.ftpCredentials !== undefined) throw Error('Không kết hợp hai phiên đăng nhập.');
  return { ...input, headers: basicHeaders(input.httpCredentials) };
}
async function editedDestination(manager, task, patch) {
  const name = patch.filename === undefined ? task.filename : filenameFor(task.url, patch.filename);
  const directory = patch.directory === undefined ? path.dirname(task.path) : patch.directory;
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw Error('Thư mục lưu phải là đường dẫn tuyệt đối.');
  if (path.join(directory, name) === task.path) return {};
  if (['hls','dash','youtube'].includes(task.mediaType) && path.extname(name) !== path.extname(task.filename)) throw Error('Giữ nguyên phần mở rộng của tệp media.');
  if (task.sha256) throw Error('Không thể đổi đích khi tệp đang chờ xác minh.');
  const reserved = new Set(manager.list().filter(other => other.id !== task.id).map(other => other.path.toLowerCase()));
  const destination = await uniqueDestination(directory, name, reserved);
  if (task.category === 'Programs' || name === task.filename) return destination;
  const config = manager.preferences.value.categories;
  if (!config.enabled && !task.category) return destination;
  const { category } = categoryDestination({ ...config, enabled:true, filename:destination.filename, directory, url:task.url });
  return { ...destination, category };
}
async function editTask(manager, id, patch) {
  manager._ready();
  const task = manager._require(id);
  const editable = ['paused','failed','queued'].includes(task.status);
  const allowed = editable ? ['filename','directory','description','speedLimit','startAt'] : ['description'];
  if (manager.running.has(id) || manager.scanOperations.has(id)) throw Error('Hãy tạm dừng tải hoặc chờ quét xong trước khi sửa.');
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length ||
      Object.keys(patch).some(key => !allowed.includes(key))) throw Error('Thuộc tính không thể sửa ở trạng thái hiện tại.');
  if (patch.speedLimit !== undefined) integer(patch.speedLimit, 0, 1024 ** 3, 'Speed limit');
  if (patch.startAt != null) integer(patch.startAt, 1, 8640000000000000, 'Start time');
  const note = patch.description === undefined ? {} : { description: description(patch.description) };
  manager.queueState.blocked++;
  try {
    const destination = editable ? await editedDestination(manager, task, patch) : {};
    manager._ready();
    const updated = { ...task, ...destination, ...note };
    if (patch.speedLimit !== undefined) updated.speedLimit = patch.speedLimit;
    if (patch.startAt !== undefined) {
      updated.startAt = patch.startAt;
      if (patch.startAt !== null) {
        manager._authorizeTaskRoute(task);
        if ((task.requiresHeaders && !manager.secrets.has(id)) || (task.requiresFtpCredentials && !manager.ftpSecrets.has(id))) throw Error('Cấp lại tài khoản trước khi hẹn giờ.');
        Object.assign(updated, { status:'queued', queueHold:false, error:null });
      }
    }
    manager.tasks.set(id, updated);
    try { await manager._persist(); }
    catch (error) { manager.tasks.set(id, task); await manager._persist().catch(() => {}); throw error; }
    manager._notify();
    return structuredClone(updated);
  } finally { manager.queueState.blocked--; manager._pump(); }
}
module.exports = { description, prepareAdd, basicHeaders, editTask };
