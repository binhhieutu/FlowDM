'use strict';

const https = require('node:https');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { manualUpdateInfo, validateUpdateManifest, releaseFilename } = require('./update-manifest.cjs');
const packagedTrust = require('../../assets/update-trust.json');
const REPO = 'https://github.com/binhhieutu/FlowDM/releases/download/';
const MAX_MANIFEST = 16 * 1024;

function trustedKey(trust, platform, arch) {
  if (!['win32', 'linux'].includes(platform) || !['x64', 'arm64'].includes(arch)) return null;
  if (typeof trust?.publicKey !== 'string' || !trust.publicKey.startsWith('-----BEGIN PUBLIC KEY-----')) return null;
  try {
    const key = crypto.createPublicKey(trust.publicKey);
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch { return null; }
}

function redirectTarget(value) {
  if (typeof value !== 'string' || value.length > 8192 || /[\s\\]/.test(value)) throw Error('Invalid redirect');
  const url = new URL(value);
  if (url.origin !== 'https://release-assets.githubusercontent.com' || url.username || url.password || url.hash ||
      !/^\/github-production-release-asset\/\d+\/[A-Za-z0-9_-]+$/.test(url.pathname)) throw Error('Untrusted redirect');
  return url.href;
}

async function receive(options, url, maximum, onData) {
  const { request, signal, hasProxy } = options;
  let length = 0;
  for (let pass = 0; pass < 2; pass++) {
    signal.throwIfAborted();
    if (hasProxy()) throw Error('Proxy');
    const response = await new Promise((resolve, reject) => {
      request(url, { signal, agent: false, rejectUnauthorized: true, headers: {
        'Accept-Encoding': 'identity', 'User-Agent': 'FlowDM-Release-Staging'
      } }, resolve).once('error', reject);
    });
    try {
      if (pass === 0 && [301, 302, 303, 307, 308].includes(response.statusCode)) {
        url = redirectTarget(response.headers.location);
        continue;
      }
      const headers = response.headers;
      if (response.statusCode !== 200 || (headers['content-encoding'] || 'identity') !== 'identity' ||
          (headers['content-length'] !== undefined && (!/^\d+$/.test(headers['content-length']) || Number(headers['content-length']) > maximum))) {
        throw Error('Invalid response');
      }
      for await (const chunk of response) {
        signal.throwIfAborted();
        length += chunk.length;
        if (length > maximum || hasProxy()) throw Error('Invalid payload');
        await onData(chunk);
      }
      if (headers['content-length'] !== undefined && length !== Number(headers['content-length'])) throw Error('Incomplete response');
      return length;
    } finally { response.destroy(); }
  }
  throw Error('Too many redirects');
}

async function downloadManifest(options, version) {
  const { currentVersion, platform, arch, publicKey } = options;
  manualUpdateInfo(version);
  const prefix = REPO + 'v' + version + '/';
  const chunks = [];
  await receive(options, prefix + 'update-' + platform + '-' + arch + '.json', MAX_MANIFEST, chunk => chunks.push(chunk));
  const record = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)));
  const manifest = validateUpdateManifest(record, { currentVersion, platform, arch, publicKey });
  const file = releaseFilename({platform,arch,version});
  if (manifest.version !== version || manifest.url !== prefix + encodeURIComponent(file) || typeof manifest.sha256 !== 'string') {
    throw Error('Unexpected release');
  }
  return { ...manifest, file };
}

async function reusePackage({ signal, cacheRoot }, { bytes, sha256, file, version }) {
  const entries = await fs.readdir(cacheRoot, { withFileTypes: true });
  const candidates = entries.filter(item => item.isDirectory() && /^flowdm-update-[a-zA-Z0-9]{6}$/.test(item.name)).slice(0, 32);
  for (const entry of candidates) {
    signal.throwIfAborted();
    const folder = path.join(cacheRoot, entry.name);
    const target = path.join(folder, file);
    const dir = await fs.lstat(folder).catch(() => null);
    if (!dir?.isDirectory() || (process.platform !== 'win32' && (dir.mode & 0o077))) continue;
    const stat = await fs.lstat(target).catch(() => null);
    if (!stat?.isFile() || stat.size !== bytes || stat.nlink !== 1) continue;
    const hash = crypto.createHash('sha256');
    for await (const chunk of createReadStream(target, { signal, end: bytes - 1 })) hash.update(chunk);
    if (hash.digest('hex') === sha256 && (await fs.lstat(target)).size === bytes) return { version, bytes, sha256, path: target };
  }
  return null;
}

async function stagePackage(options, manifest) {
  const { signal, cacheRoot } = options;
  signal.throwIfAborted();
  // Own the entire directory. Existing user files, downloads and other versions are never replaced.
  const directory = await fs.mkdtemp(path.join(cacheRoot, 'flowdm-update-'));
  const partial = path.join(directory, 'payload.part');
  const target = path.join(directory, manifest.file);
  try {
    const hash = crypto.createHash('sha256');
    const handle = await fs.open(partial, 'wx', 0o600);
    try {
      const length = await receive(options, manifest.url, manifest.bytes, async chunk => {
        hash.update(chunk);
        await handle.writeFile(chunk);
      });
      if (length !== manifest.bytes || hash.digest('hex') !== manifest.sha256) throw Error('Verification failed');
      await handle.sync();
    } finally { await handle.close(); }
    signal.throwIfAborted();
    await fs.rename(partial, target);
    return { version: manifest.version, bytes: manifest.bytes, sha256: manifest.sha256, path: target };
  } catch (error) {
    await fs.unlink(partial).catch(() => {});
    await fs.rmdir(directory).catch(() => {});
    throw error;
  }
}

function createSignedUpdate({ currentVersion, cacheRoot, hasProxy, checkRelease, platform = process.platform,
  arch = process.arch, trust = packagedTrust, request = https.get, timeoutMs = 300000 }) {
  const publicKey = trustedKey(trust, platform, arch);
  const defaults = manualUpdateInfo(currentVersion);
  let active = null;
  async function stage(input) {
    if (input !== undefined) throw Error('Yêu cầu cập nhật không hợp lệ.');
    if (!publicKey) throw Error('Chưa cấu hình khóa xác thực cho nền tảng này.');
    if (hasProxy()) throw Error('Không hỗ trợ tải bản cập nhật qua proxy.');
    if (active) throw Error('Đang tải bản cập nhật.');
    const controller = new AbortController();
    active = controller;
    const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);
    const options = { currentVersion, cacheRoot, hasProxy, platform, arch, publicKey, request, signal: controller.signal };
    try {
      const { latestVersion, newer } = await checkRelease();
      controller.signal.throwIfAborted();
      if (!newer) throw Error('No newer version');
      const manifest = await downloadManifest(options, latestVersion);
      const cached = await reusePackage(options, manifest);
      return cached || await stagePackage(options, manifest);
    } catch {
      if (controller.signal.reason === 'timeout') throw Error('Quá thời gian tải bản cập nhật.');
      if (controller.signal.aborted) throw Error('Đã dừng tải bản cập nhật.');
      throw Error('Không tải hoặc xác thực được gói cập nhật. Bản đang sử dụng vẫn được giữ nguyên.');
    } finally { clearTimeout(timer); active = null; }
  }
  return {
    stage,
    get busy() { return !!active; },
    cancel() { if (!active) return false; active.abort(); return true; },
    info: () => publicKey ? { ...defaults, mode: 'signed-staging', signedEndpointConfigured: true,
      message: 'Gói cập nhật được kiểm tra chữ ký và SHA-256. Hãy đóng ứng dụng và sao lưu dữ liệu trước khi tự cài đặt.' } : defaults
  };
}

module.exports = { createSignedUpdate };
