'use strict';
const MiB = 1024 ** 2;
const HOUR = 3600000;
const quotaMessage = 'Đang chờ hạn mức HTTP. FlowDM sẽ tiếp tục khi còn đủ dung lượng.';

function validateQuota(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['maxBytes', 'hours'].includes(key)) ||
      !Number.isSafeInteger(input.hours) || input.hours < 1 || input.hours > 168 ||
      !Number.isSafeInteger(input.maxBytes) || input.maxBytes < 0 || input.maxBytes > 1024 ** 4 || input.maxBytes % MiB !== 0)
    throw Error('Hạn mức HTTP cần số MiB nguyên từ 0 đến 1.048.576 và chu kỳ từ 1 đến 168 giờ.');
  return { maxBytes: input.maxBytes, hours: input.hours };
}

// The journal holds only consumed payload, never speculative reservations. All
// workers reserve synchronously before opening a bounded Range request.
class HttpQuota {
  constructor(clock, settings) {
    this.clock = clock; this.settings = settings;
    this.ledger = null; this.reserved = 0;
  }
  restore(value) {
    if (value === undefined) return;
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !['startAt', 'usedBytes'].includes(key)) ||
      !Number.isSafeInteger(value.startAt) || Math.abs(value.startAt) > 8640000000000000 ||
      !Number.isSafeInteger(value.usedBytes) || value.usedBytes < 0 || value.usedBytes > 1024 ** 4)
      throw Error('Invalid HTTP quota ledger');
    this.ledger = { startAt: value.startAt, usedBytes: value.usedBytes };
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
  get available() {
    this._roll();
    return Math.max(0, this.settings().maxBytes - (this.ledger?.usedBytes || 0) - this.reserved);
  }
  info() {
    const { maxBytes, hours } = this.settings();
    if (maxBytes) this._roll();
    return { maxBytes, usedBytes: this.ledger?.usedBytes || 0, resetAt: this.ledger ? this.ledger.startAt + hours * HOUR : null };
  }
  blocked(task) {
    if (!this.settings().maxBytes || (task.mediaType && task.mediaType !== 'direct')) return false;
    if (task.totalBytes !== null && task.downloadedBytes === task.totalBytes) return false;
    const available = this.available;
    if (!available) return true;
    return !task.ranges && task.totalBytes > available && task.totalBytes <= this.settings().maxBytes;
  }
  reserve(task, segment, start) {
    const { maxBytes } = this.settings();
    if (!maxBytes) return null;
    if (!task.ranges && (task.totalBytes === null || task.totalBytes > maxBytes))
      throw Error('Hạn mức HTTP yêu cầu máy chủ hỗ trợ tải tiếp hoặc tệp có kích thước xác định nằm trong một chu kỳ.');
    const wanted = segment.end - start + 1;
    const count = Math.min(wanted, this.available);
    if (!count || (!task.ranges && count < wanted)) return { waiting: true };
    if (!this.ledger) this.ledger = { startAt: this._roll(), usedBytes: 0 };
    this.reserved += count;
    let pending = count;
    return {
      end: start + count - 1,
      charge: bytes => {
        if (bytes > pending) throw Error('Response exceeds requested HTTP quota range');
        this._roll(); pending -= bytes; this.reserved -= bytes;
        this.ledger = { ...this.ledger, usedBytes: this.ledger.usedBytes + bytes };
      },
      release: () => { this.reserved -= pending; pending = 0; }
    };
  }
}
module.exports = { HttpQuota, validateQuota, quotaMessage };
