'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const http = require('node:http');
const { BatchService } = require('../../src/core/batch-service.cjs');

async function fixture(t, handler) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-reader-'));
  const calls = [];
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    calls.push(req.url);
    handler(req.url, res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const manager = { network: fn => fn(), preferenceInfo: () => ({ proxy: null }), listQueues: () => [] };
  const service = new BatchService(manager, { dataDir: root });
  await service.init();
  const filePath = path.join(root, 'Bản đọc.html');
  const pick = async () => ({ filePath });
  t.after(async () => {
    await service.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(root, { recursive: true, maxRetries: 5, force: true });
  });
  return { service, root, filePath, pick, calls, origin };
}

test('manual scan builds an inert offline book, links only visited public pages and never sends raw content to UI', async t => {
  const f = await fixture(t, (url, res) => {
    if (url === '/') return res.end(
      '<head><base href="/guides/"><style>.MALICE {}</style></head>' +
      '<h1 onclick="MALICE">Mở &amp; đọc</h1><p>Bài đọc riêng &lt;script&gt;.</p>' +
      '<ul><li>Đầu tiên<li>Tiếp theo</ul><ol><li>A</li><li>B</li></ol>' +
      '<a href="part.html#keep" ping="/log">Đọc tiếp</a><a href="//example.net">Ngoài</a>' +
      '<a href="/signed?token=MALICE">/signed?token=MALICE</a><a href="/token.bin?sig=abc"><em>MALICE</em></a>' +
      '<img src="https://tracker.invalid/a.png" onerror="MALICE" /><script>fetch("/MALICE")</script>' +
      '<a href="/go">Chuyển</a><p>https://files.test/p?sig=MALICE</p><svg><text>MALICE</text></svg>' +
      '<form><label>MALICE</label><input type=text></form><template>MALICE</template><p hidden>MALICE</p>' +
      '<a href="/private">Riêng</a><a href="/meta">Hạn chế</a><a href="/login">Đăng nhập</a><a href="/robots">Robot</a><a href="/vary">Tùy phiên</a>');
    if (url === '/robots') res.setHeader('X-Robots-Tag', 'noarchive');
    if (url === '/vary') res.setHeader('Vary', 'Cookie');
    if (url === '/guides/part.html') return res.end('<h2>Phần hai</h2><a href="/">Trở về</a>');
    if (url === '/go') return res.writeHead(302, { Location: '/mixed?token=MALICE' }).end();
    if (url === '/mixed?token=MALICE') return res.writeHead(302, { Location: '/after' }).end();
    if (url === '/private') res.setHeader('Cache-Control', 'no-store');
    if (url === '/meta') return res.end('<meta name="robots" content="noarchive"><h2>MALICE</h2>');
    if (url === '/login') return res.end('<input type=password><p>MALICE</p>');
    res.end('<h2>MALICE</h2>');
  });
  const changes = [];
  f.service.on('change', job => changes.push(job));
  const job = f.service.startGrab({ seed: f.origin });
  await f.service.worker;
  const snapshot = f.service.listGrabs()[0];
  assert.equal(snapshot.offlinePages, 2);
  assert.doesNotMatch(JSON.stringify(changes), /Bài đọc riêng|onclick|<h1/);
  await assert.rejects(fs.stat(f.filePath), { code: 'ENOENT' });
  const before = [...f.calls];
  const report = await f.service.saveOffline(job, f.pick);
  assert.equal(report.pages, 2);
  assert.deepEqual(f.calls, before);
  const html = await fs.readFile(f.filePath, 'utf8');
  assert.match(html, /Content-Security-Policy.+default-src 'none'/);
  assert.match(html, /Mở &amp; đọc/);
  assert.match(html, /Bài đọc riêng &lt;script&gt;/);
  assert.match(html, /<ul><li>Đầu tiên<\/li><li>Tiếp theo<\/li><\/ul>/);
  assert.match(html, /<ol><li>A<\/li><li>B<\/li><\/ol>/);
  assert.match(html, /href="#page-2">Đọc tiếp<\/a>/);
  assert.match(html, /href="#page-1">Trở về<\/a>/);
  assert.doesNotMatch(html, /MALICE|https?:|<script|<form|<img|onclick|ping=|<svg|href="(?!#)/i);
  assert.deepEqual(Object.keys(report).sort(), ['bytes', 'pages']);
  assert.equal(report.bytes, Buffer.byteLength(html));
  await assert.rejects(f.service.saveOffline(job, f.pick), /tồn tại/);
  assert.equal(await fs.readFile(f.filePath, 'utf8'), html);
});

test('no export for stale, cancelled, query, unavailable or project scans or non-dialog destinations', async t => {
  const f = await fixture(t, (url, res) => {
    if (url === '/slow') return res.write('<p>waiting');
    if (url === '/bad') return res.writeHead(403).end();
    res.end('<h1>Private text in RAM</h1>');
  });
  const job = f.service.startGrab({ seed: f.origin });
  await assert.rejects(f.service.saveOffline(job, f.pick), /quét/);
  await f.service.worker;
  await assert.rejects(f.service.saveOffline({ ...job, filePath: f.filePath }, f.pick), /Invalid/);
  await assert.rejects(f.service.saveOffline({ id: 'wrong' }, f.pick), /quét/);
  assert.equal(await f.service.saveOffline(job, async () => ({ canceled: true })), null);
  const pending = f.service.saveOffline(job, async () => {
    await assert.rejects(f.service.saveOffline(job, f.pick), /Đang lưu/);
    return { canceled: true };
  });
  assert.equal(await pending, null);
  await assert.rejects(f.service.saveOffline(job, async () => ({ filePath: path.join(f.root, 'missing', 'file.html') })), /Không thể lưu/);
  for (const filePath of ['relative.html', f.filePath + '.exe']) {
    await assert.rejects(f.service.saveOffline(job, async () => ({ filePath })), /\.html/);
  }
  await assert.rejects(f.service.saveOffline(job, async () => {
    f.service.startGrab({ seed: f.origin + '/bad' });
    return f.pick();
  }), /quét/);
  await f.service.worker;
  for (const path of ['/bad', '/?token=unsafe']) {
    const next = f.service.startGrab({ seed: f.origin + path });
    await f.service.worker;
    await assert.rejects(f.service.saveOffline(next, f.pick), /quét/);
  }
  const slow = f.service.startGrab({ seed: f.origin + '/slow' });
  await f.service.cancelGrab(slow);
  await assert.rejects(f.service.saveOffline(slow, f.pick), /quét/);
  const project = await f.service.saveProject({ name: 'Test', seed: f.origin, intervalMinutes: 0 });
  const scheduled = f.service.startGrab({ projectId: project.id });
  await f.service.worker;
  await assert.rejects(f.service.saveOffline(scheduled, f.pick), /quét/);
  for (const entry of await fs.readdir(f.root)) {
    assert.doesNotMatch(await fs.readFile(path.join(f.root, entry), 'utf8'), /Private text in RAM/);
  }
  await assert.rejects(fs.stat(f.filePath), { code: 'ENOENT' });
});

test('reader retains bounded text from a large crawl and never truncates the closing document markup', async t => {
  const f = await fixture(t, (url, res) => {
    const links = Array.from({ length: 30 }, (_, i) => '<a href="/q' + i + '">Next</a>').join('');
    res.end('<h1>Truyện</h1>' + ('<p>' + '&'.repeat(10000) + '</p>').repeat(60) + (url === '/' ? links : ''));
  });
  const job = f.service.startGrab({ seed: f.origin, maxDepth: 1 });
  await f.service.worker;
  assert.equal(f.calls.length, 31);
  const { pages, bytes } = await f.service.saveOffline(job, f.pick);
  assert.ok(pages >= 1 && pages < 31);
  assert.ok(bytes <= 8 * 1024 * 1024);
  assert.match(await fs.readFile(f.filePath, 'utf8'), /<\/body><\/html>$/);
});
