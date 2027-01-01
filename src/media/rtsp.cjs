'use strict';
const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { resolveTools } = require('../tools/media-tools.cjs');
const { uniqueDestination, preflightPublication, publish } = require('../core/storage.cjs');
const { mediaToolEnv } = require('./external.cjs');
const { canonicalHost } = require('../core/transfer-limits.cjs');

function recordingOptions(input) {
  const invalid = () => { throw Error('RTSP cần URL không có tài khoản, tham số hoặc mã truy cập và thời lượng 1–600 giây.'); };
  if (!input || typeof input !== 'object' || Object.keys(input).sort().join(',') !== 'seconds,url' ||
      !Number.isSafeInteger(input.seconds) || input.seconds < 1 || input.seconds > 600 ||
      typeof input.url !== 'string' || input.url.length > 2048 ||
      !/^rtsp:\/\/[^/?#\s]+(?:\/[A-Za-z0-9._~/-]*)?$/i.test(input.url) || /[@%\\\x00-\x20\x7f]/.test(input.url)) invalid();
  try {
    const url = new URL(input.url);
    canonicalHost(url.hostname);
    if (url.username || url.password || !url.hostname || url.port === '0') invalid();
    return { url: url.href, seconds: input.seconds };
  } catch { invalid(); }
}
function checkRoute(manager) {
  const { proxy, settings } = manager.preferenceInfo();
  if (manager.closed || manager.configuring || proxy || settings.quota.maxBytes || settings.quota.byFamily ||
      settings.limits.speedLimit || settings.scanner.enabled)
    throw Error('Không ghi RTSP khi đang đổi cấu hình hoặc có proxy, hạn mức, giới hạn tốc độ hay quét tệp tự động.');
}

async function runTool(tools, args, signal, output, maxBytes) {
  const child = spawn(tools.ffmpeg, ['-nostdin', '-v', 'error', '-xerror', '-abort_on', 'empty_output', ...args], {
    shell: false, windowsHide: true, env: mediaToolEnv(tools), stdio: ['ignore', output ? 'pipe' : 'ignore', 'ignore']
  });
  let bytes = 0, oversized = false;
  const closed = new Promise(resolve => {
    child.once('error', () => resolve(false));
    child.once('close', code => resolve(code === 0));
  });
  const stop = () => { if (child.exitCode === null) child.kill('SIGKILL'); };
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  try {
    if (output) await pipeline(child.stdout, async function* bounded(chunks) {
      for await (const chunk of chunks) {
        bytes += chunk.length;
        if (bytes > maxBytes) { oversized = true; throw Error('oversize'); }
        yield chunk;
      }
    }, createWriteStream(output, { flags: 'wx', mode: 0o600 }), { signal });
    if (!await closed || (output && !bytes)) throw Error('invalid capture');
    return bytes;
  } catch {
    throw Error(oversized ? 'Bản ghi RTSP vượt giới hạn dung lượng.' :
      'Không thể ghi hoặc kiểm tra video RTSP. Hãy kiểm tra nguồn RTSP/TCP và định dạng video.');
  } finally {
    signal.removeEventListener('abort', stop); stop(); await closed;
  }
}

async function recordVideo(manager, directory, input, signal, maxBytes) {
  const { seconds, url } = recordingOptions(input);
  checkRoute(manager);
  const tools = await resolveTools();
  const reserved = new Set(manager.list().map(t => t.path.toLowerCase()));
  const name = 'RTSP-' + new Date().toISOString().replace(/[:.]/g, '-') + '.mkv';
  const destination = await uniqueDestination(directory, name, reserved);
  const publication = await preflightPublication(destination.path);
  const scratch = await fs.mkdtemp(path.join(path.dirname(destination.path), '.flowdm-rtsp-'));
  const temporary = path.join(scratch, randomUUID() + '.mkv');
  try {
    signal.throwIfAborted(); checkRoute(manager);
    const bytes = await runTool(tools, [
      '-protocol_whitelist', 'rtsp,tcp', '-f', 'rtsp', '-rtsp_transport', 'tcp', '-timeout', '8000000',
      '-allowed_media_types', 'video', '-analyzeduration', '2000000', '-probesize', '2000000',
      '-fflags', '+genpts', '-i', url, '-t', String(seconds), '-map', '0:v:0', '-map_metadata', '-1',
      '-c:v', 'copy', '-an', '-sn', '-dn', '-f', 'matroska', 'pipe:1'
    ], signal, temporary, maxBytes);
    await runTool(tools, ['-protocol_whitelist', 'file', '-f', 'matroska', '-i', temporary,
      '-map', '0:v:0', '-f', 'null', '-'], signal);
    signal.throwIfAborted(); checkRoute(manager);
    await publish(temporary, destination.path, publication);
    return { path: destination.path, bytes };
  } finally {
    await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await fs.rmdir(scratch);
  }
}

function createRtspRecorder(manager, directory, { maxBytes = 512 * 1024 ** 2 } = {}) {
  let current;
  return {
    get busy() { return !!current; },
    cancel() { if (!current) return false; current.abort(); return true; },
    async record(input) {
      if (current) throw Error('Đang ghi một luồng RTSP khác.');
      current = new AbortController();
      const deadline = AbortSignal.timeout((Number.isSafeInteger(input?.seconds) && input.seconds > 0 && input.seconds <= 600
        ? input.seconds : 1) * 1000 + 30000);
      try {
        return await recordVideo(manager, directory, input, AbortSignal.any([current.signal, deadline]), maxBytes);
      } catch (error) {
        if (current.signal.aborted) throw Error('Đã hủy ghi RTSP.');
        if (deadline.aborted) throw Error('Quá thời gian ghi RTSP.');
        throw error;
      } finally { current = null; }
    }
  };
}
module.exports = { createRtspRecorder };
