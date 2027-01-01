'use strict';
const MiB = 1024 ** 2;
const HOUR = 3600000;
const MAX = 1024 ** 4;
const families = ['http', 'ftp', 'hls', 'external'];
function familyFor(type) {
  return ['dash', 'youtube'].includes(type) ? 'external' : ['ftp', 'hls'].includes(type) ? type : 'http';
}
function validFamilies(value, settings = false) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([name, bytes]) => families.includes(name) &&
      Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= MAX && (!settings || bytes % MiB === 0));
}
function quotaLimit(settings, family) {
  const global = settings?.maxBytes || 0, local = settings?.byFamily?.[family] || 0;
  return global && local ? Math.min(global, local) : global || local;
}
const quotaMessage = 'Đang chờ hạn mức dữ liệu. FlowDM sẽ tiếp tục khi còn đủ dung lượng.';
class QuotaError extends Error {}
class QuotaWait extends QuotaError {
  constructor(needed) { super(quotaMessage); this.needed = needed; }
}

function validateQuota(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['maxBytes', 'hours', 'byFamily'].includes(key)) ||
      (input.byFamily !== undefined && !validFamilies(input.byFamily, true)) ||
      !Number.isSafeInteger(input.hours) || input.hours < 1 || input.hours > 168 ||
      !Number.isSafeInteger(input.maxBytes) || input.maxBytes < 0 || input.maxBytes > 1024 ** 4 || input.maxBytes % MiB !== 0)
    throw Error('Hạn mức dữ liệu cần số MiB nguyên từ 0 đến 1.048.576 và chu kỳ từ 1 đến 168 giờ.');
  const byFamily = Object.fromEntries(families.filter(key => input.byFamily?.[key]).map(key => [key, input.byFamily[key]]));
  return { maxBytes: input.maxBytes, hours: input.hours, ...(Object.keys(byFamily).length ? { byFamily } : {}) };
}

// The journal holds only consumed payload, never speculative reservations. All
// workers reserve synchronously before accepting response data.
class HttpQuota {
  constructor(clock, settings) {
    this.clock = clock; this.settings = settings;
    this.ledger = null; this.reserved = 0;
    this.reservedByFamily = Object.fromEntries(families.map(key => [key, 0]));
  }
  restore(value) {
    if (value === undefined) return;
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !['startAt', 'usedBytes', 'byFamily'].includes(key)) ||
      !Number.isSafeInteger(value.startAt) || Math.abs(value.startAt) > 8640000000000000 ||
      !Number.isSafeInteger(value.usedBytes) || value.usedBytes < 0 ||
      (value.byFamily === undefined ? value.usedBytes > MAX :
        !validFamilies(value.byFamily) || Object.values(value.byFamily).reduce((total, n) => total + n, 0) !== value.usedBytes))
      throw Error('Invalid HTTP quota ledger');
    // Legacy v8 ledgers only counted direct HTTP.
    this.ledger = { startAt: value.startAt, usedBytes: value.usedBytes, byFamily: { ...(value.byFamily || { http: value.usedBytes }) } };
  }
  _roll() {
    const instant = this.clock();
    const now = typeof instant === 'string' ? Date.parse(instant) : Number(instant);
    if (!Number.isSafeInteger(now)) throw Error('Invalid quota clock');
    if (!this.ledger) return now;
    const period = this.settings().hours * HOUR;
    const elapsed = Math.floor((now - this.ledger.startAt) / period);
    if (elapsed > 0) this.ledger = { startAt: this.ledger.startAt + elapsed * period, usedBytes: 0 };
    return now;
  }
  get available() { return this._available('http'); }
  _available(family) {
    this._roll();
    const { maxBytes, byFamily } = this.settings();
    const local = byFamily?.[family];
    if (!maxBytes && !local) return 0;
    const shared = maxBytes ? maxBytes - (this.ledger?.usedBytes || 0) - this.reserved : Infinity;
    const remaining = local ? local - (this.ledger?.byFamily?.[family] || 0) - this.reservedByFamily[family] : Infinity;
    return Math.max(0, Math.min(shared, remaining));
  }
  scope(mediaType) {
    const family = familyFor(mediaType), ledger = this;
    if (!quotaLimit(this.settings(), family)) return null;
    return {
      get available() { return ledger._available(family); },
      reserveBytes: (bytes, options) => ledger.reserveBytes(bytes, options, family)
    };
  }
  info() {
    const { maxBytes, hours, byFamily } = this.settings();
    if (maxBytes || byFamily) this._roll();
    return { maxBytes, usedBytes: this.ledger?.usedBytes || 0, byFamily: { ...this.ledger?.byFamily },
      resetAt: this.ledger ? this.ledger.startAt + hours * HOUR : null };
  }
  blocked(task) {
    const family = familyFor(task.mediaType);
    const maxBytes = quotaLimit(this.settings(), family);
    if (!maxBytes) return false;
    const direct = !task.mediaType || task.mediaType === 'direct';
    if (direct && task.totalBytes !== null && task.downloadedBytes === task.totalBytes) return false;
    const available = this._available(family);
    if (!available) return true;
    if (!direct) return task.quotaNeeded > available && task.quotaNeeded <= maxBytes;
    return !task.ranges && task.totalBytes > available && task.totalBytes <= maxBytes;
  }
  reserve(task, segment, start) {
    const maxBytes = quotaLimit(this.settings(), 'http');
    if (!maxBytes) return null;
    if (!task.ranges && (task.totalBytes === null || task.totalBytes > maxBytes))
      throw Error('Hạn mức HTTP yêu cầu máy chủ hỗ trợ tải tiếp hoặc tệp có kích thước xác định nằm trong một chu kỳ.');
    try {
      const lease = this.reserveBytes(segment.end - start + 1, { partial: task.ranges });
      return { charge: lease.charge, release: lease.release, end: start + lease.remaining - 1 };
    } catch (error) {
      if (error instanceof QuotaWait) return { waiting: true };
      throw error;
    }
  }
  reserveBytes(wanted, { partial = false } = {}, family = 'http') {
    const maxBytes = quotaLimit(this.settings(), family);
    if (!maxBytes) return null;
    if (!Number.isSafeInteger(wanted) || wanted <= 0 || (!partial && wanted > maxBytes))
      throw new QuotaError('Hạn mức dữ liệu yêu cầu biết kích thước và mỗi phần không thể tải tiếp phải vừa một chu kỳ.');
    const count = Math.min(wanted, this._available(family));
    if (!count || (!partial && count < wanted)) throw new QuotaWait(partial ? 1 : wanted);
    if (!this.ledger) this.ledger = { startAt: this._roll(), usedBytes: 0 };
    this.reserved += count; this.reservedByFamily[family] += count;
    let pending = count;
    return {
      get remaining() { return pending; },
      charge: bytes => {
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > pending) throw new QuotaError('Dữ liệu trả về vượt hạn mức đã cấp.');
        this._roll(); pending -= bytes; this.reserved -= bytes; this.reservedByFamily[family] -= bytes;
        const byFamily = this.ledger.byFamily || {};
        this.ledger = { ...this.ledger, usedBytes: this.ledger.usedBytes + bytes,
          byFamily: { ...byFamily, [family]: (byFamily[family] || 0) + bytes } };
      },
      release: () => { this.reserved -= pending; this.reservedByFamily[family] -= pending; pending = 0; }
    };
  }
}
module.exports = { HttpQuota, validateQuota, quotaLimit, quotaMessage, QuotaWait, QuotaError };
