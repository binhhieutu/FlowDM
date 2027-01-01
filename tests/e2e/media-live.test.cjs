const { test } = require('node:test');
const assert = require('node:assert/strict');
const { _electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createProxyFixture } = require('../helpers/proxy-fixture.cjs');
test('real public YouTube downloads through desktop and contains playable video and audio', { skip: !process.env.FLOWDM_LIVE_YOUTUBE, timeout: 900000 }, async t => {
  const root = path.resolve('.tmp', `live-youtube-${Date.now()}`); const output = path.resolve('downloads/verification-v4');
  const connections = Number(process.env.FLOWDM_LIVE_CONNECTIONS || 4);
  await fs.mkdir(root, { recursive: true }); await fs.mkdir(output, { recursive: true });
  const executablePath = process.env.FLOWDM_EXECUTABLE || require('electron');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));
  const app = await _electron.launch({ chromiumSandbox: true, executablePath, args: process.env.FLOWDM_EXECUTABLE ? [] : ['.'], env: { ...env, FLOWDM_DATA_DIR: path.join(root, 'state'), FLOWDM_DOWNLOAD_DIR: output } });
  t.after(() => app.close()); const page = await app.firstWindow(); await page.waitForFunction(() => !!window.flow);
  const info = await page.evaluate(() => window.flow.info()); assert.equal(info.data.mediaTools.ready, true, JSON.stringify(info));
  const proxyMode = process.env.FLOWDM_LIVE_PROXY || '';
  const meter = process.env.FLOWDM_LIVE_QUOTA === '1';
  if (meter) {
    const configured = await page.evaluate(async () => {
      const { settings } = (await window.flow.preferences()).data;
      const quota = { maxBytes: 100 * 1048576, hours: 1, byFamily: { external: 50 * 1048576 } };
      return window.flow.configure({ settings: { ...settings, quota } });
    });
    assert.ok(configured.ok, configured.error);
  }
  assert.ok(['', 'http', 'socks5'].includes(proxyMode), 'Use http or socks5 for FLOWDM_LIVE_PROXY');
  const socks = proxyMode === 'socks5';
  const fixture = proxyMode ? await createProxyFixture(t, { requireAuth: true, socks }) : null;
  if (fixture) {
    const result = await page.evaluate(proxy => window.flow.configure({ proxy }), fixture.config);
    assert.equal(result.ok, true, result.error);
  }
  await page.getByRole('button', { name: 'Thêm liên kết', exact: true }).click();
  await page.locator('#url').fill(process.env.FLOWDM_LIVE_YOUTUBE);
  // Separate app instances cannot reserve each other's pending destination.
  const runName = `YouTube-Verification-${process.env.FLOWDM_EXECUTABLE ? 'packaged' : 'source'}-N${connections}-${path.basename(root)}.mp4`;
  await page.locator('#filename').fill(runName);
  await page.locator('#connections').selectOption(String(connections));
  const began = Date.now();
  await page.locator('#add-form').evaluate(form => form.requestSubmit());
  let task; const end = Date.now() + 750000;
  while (Date.now() < end) {
    task = (await page.evaluate(() => window.flow.list())).data.at(-1);
    if (task && ['completed', 'failed'].includes(task.status)) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.equal(task?.status, 'completed', JSON.stringify(task)); assert.equal(task.mediaType, 'youtube'); assert.equal(task.connections, connections);
  const downloadMilliseconds = Date.now() - began;
  const usage = (await page.evaluate(() => window.flow.preferences())).data.quota;
  if (meter) {
    assert.ok(usage.usedBytes > 0 && usage.usedBytes <= 50 * 1048576);
    assert.equal(usage.usedBytes, usage.byFamily.external);
  }
  const probe = spawnSync(process.env.FLOWDM_FFPROBE || 'ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', task.path], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(probe.status, 0, probe.stderr); const metadata = JSON.parse(probe.stdout);
  assert.ok(metadata.streams.some(stream => stream.codec_type === 'video')); assert.ok(metadata.streams.some(stream => stream.codec_type === 'audio'));
  const duration = Number(metadata.format.duration);
  const expected = process.env.FLOWDM_LIVE_EXPECTED_SECONDS ? Number(process.env.FLOWDM_LIVE_EXPECTED_SECONDS) : null;
  if (expected !== null) assert.ok(Number.isFinite(expected) && expected > 1 && expected <= 7200, 'Invalid test fixture duration');
  assert.ok(expected === null ? duration > 600 && duration < 660 : Math.abs(duration - expected) <= 1, duration);
  for (const start of ['0', String(Math.max(0, duration - 10))]) {
    const decode = spawnSync(process.env.FLOWDM_FFMPEG || 'ffmpeg', ['-v', 'error', '-ss', start, '-i', task.path, '-t', '5', '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
    assert.equal(decode.status, 0, decode.stderr); assert.equal(decode.stderr, '');
  }
  const fullDecode = spawnSync(process.env.FLOWDM_FFMPEG || 'ffmpeg', ['-v', 'error', '-xerror', '-i', task.path, '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true, timeout: 300000 });
  assert.equal(fullDecode.status, 0, fullDecode.stderr); assert.equal(fullDecode.stderr, '');
  await fs.mkdir('test-results', { recursive: true }); await page.screenshot({ path: 'test-results/youtube-v4.png' });
  const report = { at: new Date().toISOString(), source: process.env.FLOWDM_LIVE_YOUTUBE, appVersion: info.data.version, packaged: !!process.env.FLOWDM_EXECUTABLE, connections, downloadMilliseconds, path: task.path, bytes: task.totalBytes, sha256: task.sha256, duration, streams: metadata.streams.map(stream => ({ type: stream.codec_type, codec: stream.codec_name, width: stream.width, height: stream.height })), decodedBeginningAndEnd: true, wholeFileDecoded: true };
  if (meter) report.quotaBytes = usage.usedBytes;
  if (fixture) {
    const connects = fixture.events.filter(event => event.type === (socks ? 'socks-connect' : 'http-connect'));
    const tunnels = pattern => connects.filter(event => pattern.test(socks ? event.host + ':' + event.port : event.url)).length;
    const youtube = tunnels(/(?:^|\.)youtube\.com:443$/);
    const cdn = tunnels(/(?:^|\.)googlevideo\.com:443$/);
    assert.ok(youtube && cdn, 'Both YouTube and media CDN must go through the proxy');
    const { username, password } = fixture.config;
    const expectedAuth = 'Basic ' + Buffer.from(username + ':' + password).toString('base64');
    if (socks) {
      const logins = fixture.events.filter(event => event.type === 'socks-auth');
      assert.equal(logins.length, connects.length);
      assert.ok(logins.every(event => event.valid));
      assert.ok(connects.every(event => event.atyp === 3), 'Resolve hostnames via the SOCKS5 proxy');
    } else {
      assert.ok(connects.every(event => event.auth === expectedAuth), 'Every tunnel must be authenticated');
    }
    const sha256 = require('node:crypto').createHash('sha256').update(await fs.readFile(task.path)).digest('hex');
    assert.equal(sha256, task.sha256);
    const proxyReport = { ...report, path: undefined, proxyMode, authenticated: true, tunnels: connects.length, youtube, cdn };
    await fs.writeFile(`test-results/youtube-${proxyMode}-N${connections}.json`, JSON.stringify(proxyReport, null, 2));
    t.diagnostic(JSON.stringify(proxyReport));
    return;
  }
  await fs.writeFile(`test-results/youtube-v4-N${connections}.json`, JSON.stringify(report, null, 2));
  t.diagnostic(JSON.stringify(report));
});
