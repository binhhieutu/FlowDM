'use strict';

const https = require('node:https');
const { manualUpdateInfo } = require('./update-manifest.cjs');

const ENDPOINT = 'https://api.github.com/repos/binhhieutu/FlowDM/releases/latest';
const MAX_BYTES = 256 * 1024;
const RETRY_MS = 60000;

function releaseInfo(payload, currentVersion) {
  const release = JSON.parse(payload);
  if (release?.draft !== false || release.prerelease !== false || typeof release.tag_name !== 'string') {
    throw Error('Invalid stable release');
  }
  // Parse only the tag. The release body, assets and links never reach the renderer.
  const latestVersion = release.tag_name.replace(/^v/, '');
  manualUpdateInfo(latestVersion);
  const current = currentVersion.split('.').map(Number);
  const next = latestVersion.split('.').map(Number);
  const index = next.findIndex((part, i) => part !== current[i]);
  return { latestVersion, newer: index !== -1 && next[index] > current[index] };
}

async function readResponse(response, currentVersion) {
  try {
    if (response.statusCode === 404) return { latestVersion: null, newer: false };
    const headers = response.headers;
    if (response.statusCode !== 200 || !/^application\/json(?:\s*;|$)/i.test(headers['content-type']) ||
        (headers['content-encoding'] || 'identity') !== 'identity' || Number(headers['content-length']) > MAX_BYTES) {
      throw Error('Unexpected response');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > MAX_BYTES) throw Error('Response too large');
      chunks.push(chunk);
    }
    return releaseInfo(Buffer.concat(chunks).toString('utf8'), currentVersion);
  } finally {
    response.destroy();
  }
}

async function fetchRelease({ request, currentVersion, timeoutMs }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await new Promise((resolve, reject) => {
      const req = request(ENDPOINT, {
        signal: controller.signal, agent: false, rejectUnauthorized: true,
        headers: { Accept: 'application/vnd.github+json', 'Accept-Encoding': 'identity', 'User-Agent': 'FlowDM-Release-Check' }
      }, response => readResponse(response, currentVersion).then(resolve, reject));
      req.once('error', reject);
    });
  } catch {
    throw Error('Chưa kiểm tra được phiên bản trên GitHub. Hãy thử lại sau.');
  } finally {
    clearTimeout(timeout);
  }
}

function createReleaseCheck({ currentVersion, hasProxy, request = https.get, timeoutMs = 10000 }) {
  manualUpdateInfo(currentVersion);
  let active = null;
  let lastAttempt = 0;
  let cached = null;
  return async input => {
    if (input !== undefined) throw Error('Yêu cầu kiểm tra phiên bản không hợp lệ.');
    if (hasProxy()) throw Error('Không thể kiểm tra phiên bản khi bật proxy của FlowDM.');
    if (active) return active;
    const age = Date.now() - lastAttempt;
    if (age >= 0 && age < RETRY_MS) {
      if (cached) return cached;
      throw Error('Vui lòng thử lại sau một phút.');
    }
    lastAttempt = Date.now();
    cached = null;
    active = fetchRelease({ request, currentVersion, timeoutMs });
    try {
      cached = await active;
      return cached;
    } finally {
      active = null;
    }
  };
}

module.exports = { createReleaseCheck };
