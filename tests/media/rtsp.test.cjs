'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { rtspFixture } = require('../helpers/rtsp-fixture.cjs');
const { createRtspRecorder } = require('../../src/media/rtsp.cjs');

async function capture(t, options) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-rtsp-'));
  t.after(async () => {
    assert.equal(path.dirname(dir), os.tmpdir()); assert.ok(path.basename(dir).startsWith('flowdm-rtsp-'));
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const state = { settings: { limits: { speedLimit: 0 }, quota: { maxBytes: 0 }, scanner: { enabled: false } }, proxy: null };
  const recorder = createRtspRecorder({ preferenceInfo: () => state, list: () => [] }, dir, options);
  return { recorder, dir, state };
}

test('RTSP checks every input and refuses to bypass proxy, quota, scanning or speed policy', async t => {
  const { recorder, state } = await capture(t);
  const valid = { url: 'rtsp://127.0.0.1:8554/camera', seconds: 5 };
  for (const patch of [{ url: 'file:///camera' }, { url: 'rtsp://name:pass@127.0.0.1' },
    { url: 'rtsp://127.0.0.1/cam?token=secret' }, { url: 'rtsp://127.0.0.1/a\r\nb' },
    { seconds: 0 }, { seconds: 3600 }, { seconds: 1.5 }, { output: '/temp' }])
    await assert.rejects(recorder.record({ ...valid, ...patch }), /RTSP/);
  state.proxy = {}; await assert.rejects(recorder.record(valid), /proxy/i);
  state.proxy = null; state.settings.quota.byFamily = { ftp: 1048576 }; await assert.rejects(recorder.record(valid), /hạn mức/i);
  state.settings.quota = { maxBytes: 1048576 }; await assert.rejects(recorder.record(valid), /hạn mức/i);
  state.settings.quota = {}; state.settings.scanner.enabled = true; await assert.rejects(recorder.record(valid), /quét/i);
  state.settings.scanner.enabled = false; state.settings.limits.speedLimit = 512; await assert.rejects(recorder.record(valid), /tốc độ/i);
});

test('real FFmpeg records local H264 over RTSP TCP and decodes published MKV without scratch files', { timeout: 25000 }, async t => {
  const f = await rtspFixture(t);
  const { dir, recorder } = await capture(t);
  const result = await recorder.record({ url: f.url, seconds: 2 });
  assert.ok(f.requests.includes('PLAY'));
  assert.equal(path.dirname(result.path), dir);
  assert.equal(path.extname(result.path), '.mkv');
  assert.deepEqual(await fs.readdir(dir), [path.basename(result.path)]);
  assert.ok(result.bytes > 10000);
  await promisify(execFile)(f.ffmpeg, ['-v', 'error', '-xerror', '-i', result.path, '-map', '0:v:0', '-f', 'null', '-'], { windowsHide: true });
});

test('RTSP abort, duplicate capture and oversize leave no partial result', { timeout: 25000 }, async t => {
  const f = await rtspFixture(t);
  const { dir, recorder } = await capture(t, { maxBytes: 1024 });
  const input = { url: f.url, seconds: 3 };
  const running = recorder.record(input);
  assert.equal(recorder.busy, true);
  await assert.rejects(recorder.record(input), /đang/i);
  recorder.cancel();
  await assert.rejects(running, /hủy/i);
  assert.equal(recorder.busy, false);
  await assert.rejects(recorder.record(input), /dung lượng/i);
  assert.deepEqual(await fs.readdir(dir), []);
});
