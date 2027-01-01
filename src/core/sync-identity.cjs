'use strict';
const { createHash } = require('node:crypto');
const { isStrongEtag, identityEncoding } = require('./http-resume.cjs');
const { inputOptions } = require('./policy.cjs');

const digest = value => createHash('sha256').update(value).digest('hex');
const isId = value => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function routeFor(manager) {
  const proxy = manager.preferenceInfo().proxy;
  return digest(JSON.stringify(proxy ? [proxy.type, proxy.host, proxy.port, proxy.authenticated] : ['direct']));
}
function directUrl(value) {
  const source = inputOptions({url:value},process.cwd());
  if (source.url.length > 4096 || /[?#]/.test(source.url) || source.mediaType !== 'direct') throw Error('Invalid sync link');
  return source.url;
}
function validatorFor(headers) {
  const tag = { type:'etag', value:headers.etag };
  if (isStrongEtag(tag)) return tag;
  const modified = headers['last-modified'];
  if (modified && Number.isFinite(Date.parse(modified)) && new Date(modified).toUTCString() === modified) return { type:'modified', value:modified };
  return null;
}
function signature(validator, size) {
  return digest(JSON.stringify([validator.type, validator.value, size]));
}
function responseSignature(headers,size) {
  const validator = validatorFor(headers);
  if (!Number.isSafeInteger(size) || size <= 0 || !validator || !identityEncoding(headers['content-encoding']) ||
      /^(?:text\/html|application\/(?:xhtml\+xml|dash\+xml|vnd\.apple\.mpegurl|x-mpegurl)|audio\/(?:x-mpegurl|mpegurl))\b/i.test(headers['content-type'] || '')) return null;
  return signature(validator,size);
}
// This record is created only inside the manager's trusted admission callback.
// It survives the gap between a conditional poll and a queued or resumed transfer.
function makePin(item,signature) {
  return {watchId:item.id,source:digest(item.url),route:item.route,signature};
}
function validatePin(task) {
  const pin = task.syncPin;
  if (!pin || Object.keys(pin).sort().join(',') !== 'route,signature,source,watchId' ||
      !isId(pin.watchId) || !isDigest(pin.route) || !isDigest(pin.signature) ||
      task.mediaType !== 'direct' || task.requiresHeaders || directUrl(task.url) !== task.url ||
      pin.source !== digest(task.url) || (task.finalUrl !== null && task.finalUrl !== task.url) ||
      (task.validator && signature(task.validator,task.totalBytes) !== pin.signature)) {
    throw Error('Invalid sync download identity');
  }
}
function guardRoute(manager,task) {
  if (task.syncPin && routeFor(manager) !== task.syncPin.route) {
    throw Error('Cấu hình proxy đã thay đổi. Khôi phục cấu hình cũ hoặc tạo lượt tải mới từ lịch đồng bộ.');
  }
}
function guardSource(task) {
  if (task.syncPin) throw Error('Nguồn tệp đồng bộ đã cố định. Hãy thay đổi liên kết trong lịch đồng bộ.');
}

module.exports = { directUrl, isDigest, isId, makePin, routeFor, signature, responseSignature, validatorFor, validatePin, guardRoute, guardSource };
