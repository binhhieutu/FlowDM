'use strict';
const { domainToASCII } = require('node:url');
const { isIP } = require('node:net');

function canonicalHost(value) {
  if (typeof value !== 'string' || !value || value.length > 254 || /[\s/@?#\\%*\x00-\x1f\x7f]/u.test(value)) throw Error('Tên máy chủ không hợp lệ.');
  if (value.startsWith('[') && value.endsWith(']') && isIP(value.slice(1, -1)) === 6) return new URL('http://' + value).hostname;
  if (value.includes(':')) throw Error('Chỉ nhập tên máy chủ, bỏ giao thức và cổng.');
  const ascii = domainToASCII(value).replace(/\.$/, '');
  if (!ascii || ascii.length > 253 || !ascii.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    throw Error('Tên máy chủ không hợp lệ.');
  return ascii;
}
const taskHost = url => new URL(url).hostname.toLowerCase().replace(/\.$/, '');

function validateLimits(value) {
  const invalid = () => { throw Error('Giới hạn tải không hợp lệ. Mỗi mức đồng thời và kết nối phải từ 1 đến 16.'); };
  const count = number => Number.isSafeInteger(number) && number >= 1 && number <= 16;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some(key => !['maxConcurrent', 'maxPerHost', 'speedLimit', 'sites'].includes(key))) invalid();
  const { maxConcurrent, maxPerHost, speedLimit, sites } = value;
  if (!count(maxConcurrent) || !count(maxPerHost) || !Number.isSafeInteger(speedLimit) ||
    speedLimit < 0 || speedLimit > 1024 ** 4 || speedLimit % 1024 !== 0 || !Array.isArray(sites) || sites.length > 128) invalid();
  const hosts = new Set();
  const rules = Array.from(sites, rule => {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) ||
      Object.keys(rule).some(key => !['host', 'connections'].includes(key)) || !count(rule.connections)) invalid();
    const host = canonicalHost(rule.host);
    if (hosts.has(host)) throw Error('Giới hạn tải bị trùng tên máy chủ.');
    hosts.add(host); return { host, connections: rule.connections };
  });
  return { maxConcurrent, maxPerHost, speedLimit, sites: rules };
}

function requiresPause(before, after) {
  return before.speedLimit !== after.speedLimit || (before.speedLimit > 0 && before.maxConcurrent !== after.maxConcurrent) ||
    JSON.stringify(before.sites) !== JSON.stringify(after.sites);
}
function connectionCeiling(limits, host) {
  return limits.sites.find(site => site.host === host)?.connections ?? 16;
}
function effectiveRate(limits, queueRate) {
  if (!limits.speedLimit) return queueRate;
  const share = Math.floor(limits.speedLimit / limits.maxConcurrent);
  return queueRate ? Math.min(share, queueRate) : share;
}
module.exports = { canonicalHost, taskHost, validateLimits, requiresPause, connectionCeiling, effectiveRate };
