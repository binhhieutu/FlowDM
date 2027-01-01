'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { BatchService } = require('../../src/core/batch-service.cjs');
const { dimensions } = require('../../src/core/archive-assets.cjs');
const { declarations, styleRules } = require('../../src/core/archive-styles.cjs');

test('raster dimensions, magic bytes and simple CSS declarations are bounded before archiving', () => {
  const jpeg = Buffer.alloc(32);
  jpeg.writeUInt16BE(0xffd8); jpeg.writeUInt16BE(0xffd9, 30);
  jpeg.writeUInt16BE(0xffe1, 2); jpeg.writeUInt16BE(6, 4);
  jpeg.writeUInt16BE(0xffc0, 10); jpeg.writeUInt16BE(17, 12);
  jpeg.writeUInt16BE(24, 15); jpeg.writeUInt16BE(48, 17);
  assert.deepEqual(dimensions(jpeg, 'image/jpeg'), [48, 24]);
  jpeg.writeUInt16BE(0, 4);
  assert.equal(dimensions(jpeg, 'image/jpeg'), null);
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
  assert.deepEqual(dimensions(gif, 'image/gif'), [1, 1]);
  assert.equal(dimensions(gif, 'image/jpeg'), null);
  const webp = Buffer.alloc(34);
  webp.write('RIFF'); webp.writeUInt32LE(26, 4); webp.write('WEBPVP8X', 8);
  webp[24] = 11; webp[27] = 22;
  assert.deepEqual(dimensions(webp, 'image/webp'), [12, 23]);
  webp.write('VP8 ', 12); webp.writeUInt16LE(83, 26); webp.writeUInt16LE(91, 28);
  assert.deepEqual(dimensions(webp, 'image/webp'), [83, 91]);
  webp.write('VP8L', 12); webp[20] = 0x2f; webp.writeUInt32LE(0, 21);
  assert.deepEqual(dimensions(webp, 'image/webp'), [1, 1]);
  const values = declarations('border:1px solid #ddd;margin:0 auto; font-family:"Open Sans", Arial;height:50px;' +
    'position:fixed; z-index:99; background:url(//outside.invalid/img.png);font-family:"unterminated;');
  assert.deepEqual(values.map(item => item.key), ['border', 'margin', 'font-family', 'height']);
  const rules = styleRules('/* comment */ h4{color:blue} /*a'.padEnd(150000, '/*a'));
  assert.equal(rules.length, 1);
});

async function fixture(t, serve) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flowdm-archive-'));
  const hits = [];
  const icon = await fs.readFile(path.resolve('assets/icon.png'));
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    serve(req.url, res, icon, req.headers);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const manager = { proxy: null, network: fn => fn(), preferenceInfo: () => ({ proxy: null }) };
  const service = new BatchService(manager, { dataDir: root });
  await service.init();
  const pick = async () => ({ filePaths: [root] });
  const scan = async (seed = origin) => {
    const job = service.startGrab({ seed });
    await service.worker;
    return job;
  };
  t.after(async () => {
    await service.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(root, { recursive: true, maxRetries: 8, force: true, retryDelay: 100 });
  });
  return { root, hits, service, pick, manager, scan, icon, origin };
}

async function open(root, result) {
  assert.match(result.folder, /^FlowDM-site-[a-zA-Z0-9]+$/);
  const base = path.join(root, result.folder);
  const names = await fs.readdir(base);
  const all = await Promise.all(names.map(async file => [file, await fs.readFile(path.join(base, file))]));
  assert.equal(all.reduce((sum, [, data]) => sum + data.length, 0), result.bytes);
  return Object.fromEntries(all);
}

test('public archive writes visited pages, generated local CSS, images and opt-in JS source only in a new folder', async t => {
  const f = await fixture(t, (url, res, icon, headers) => {
    assert.ok(!headers.cookie && !headers.authorization && !headers.referer);
    if (url === '/') return res.end('<html><head><base href="/manual/"><title>Học &amp; làm</title>' +
      '<link rel="stylesheet" href="../styles/main.css"><style>h2 {color: #358}</style></head>' +
      '<body><h2 class="lesson">Mở bài</h2><img src="icon.png" alt="Đọc &amp; tải" width="48">' +
      '<a href="next.html#start">Tiếp</a><script src="/scripts/app.js"></script><script>alert("PRIVATE")</script></body></html>');
    if (url === '/manual/next.html') return res.end('<section id="start"><img src="icon.png"><strong style="color:green">Phần hai</strong> <a href="/">Trở về</a></section>');
    if (url === '/styles/main.css') return res.writeHead(200, { 'Content-Type': 'text/css' }).end(
      '.lesson { color: blue; font-weight: 700; background-image: url("../manual/paper.png") }');
    if (url === '/scripts/app.js') return res.writeHead(200, { 'Content-Type': 'application/javascript' }).end('document.title = "</pre><script>never()</script>";');
    if (url.endsWith('.png')) return res.writeHead(200, { 'Content-Type': 'image/png' }).end(icon);
    res.writeHead(404).end();
  });
  const changes = [];
  f.service.on('change', job => changes.push(job));
  const job = await f.scan();
  assert.deepEqual(f.hits, ['/', '/manual/next.html']);
  assert.equal(f.service.listGrabs()[0].archivePages, 2);
  assert.doesNotMatch(JSON.stringify(changes), /Mở bài|PRIVATE|main\.css|icon\.png|scripts/);
  assert.equal(await f.service.saveArchive(job, async () => ({ canceled: true })), null);
  assert.equal(f.hits.length, 2);
  const first = await f.service.saveArchive(job, f.pick);
  assert.equal(first.pages, 2);
  assert.equal(first.images, 2);
  assert.equal(first.stylesheets, 1);
  assert.equal(first.scripts, 0);
  assert.equal(f.hits.filter(u => u === '/manual/icon.png').length, 1);
  assert.ok(!f.hits.includes('/scripts/app.js'));
  const files = await open(f.root, first);
  assert.deepEqual(files['image-1.png'], f.icon);
  assert.match(files['index.html'].toString(), /href="page-2\.html#start">Tiếp/);
  assert.match(files['index.html'].toString(), /Học &amp; làm/);
  assert.match(files['index.html'].toString(), /src="image-\d+\.png"/);
  assert.match(files['page-2.html'].toString(), /id="start"/);
  assert.match(files['page-2.html'].toString(), /href="index.html">Trở về/);
  assert.match(files['page-1.css'].toString(), /background-image:\s*url\("image-\d+\.png"\)/);
  assert.match(files['page-1.css'].toString(), /color:\s*blue/);
  assert.match(files['page-1.css'].toString(), /color:\s*#358/);
  assert.match(files['page-2.css'].toString(), /color:\s*green/);
  const second = await f.service.saveArchive({ ...job, scripts: true }, f.pick);
  assert.equal(second.scripts, 1);
  assert.notEqual(second.folder, first.folder);
  const withSource = await open(f.root, second);
  assert.match(withSource['source-1.html'].toString(), /&lt;script&gt;never\(\)&lt;\/script&gt;/);
  assert.match(withSource['index.html'].toString(), /href="source-1.html"/);
  assert.doesNotMatch(Object.values(withSource).join('\n'), /<script|javascript:|PRIVATE|https?:\/\//i);
  assert.deepEqual(files, await open(f.root, first));
});

test('unsafe network endpoints, private replies, malformed images and unsafe styling are not copied', async t => {
  const f = await fixture(t, (url, res, icon) => {
    if (url === '/') return res.end(
      '<script src="/secret.js"></script><script src="/a.js?token=PRIVATE"></script><img src="/p.jpg?token=PRIVATE">' +
      '<link rel="stylesheet" href="https://tracker.invalid/main.css"><img src="file:///private"><img src="//tracker.invalid/"> ' +
      '<style>@import url("/PRIVATE.css");a{background:url(https://tracker.invalid);color:red}p{position:fixed;opacity:0;behavior:expression(x);color:green}</style>' +
      '<p style="color:blue;" onclick="PRIVATE">ok</p><form action="//example.com"><input value="PRIVATE"></form>' +
      '<iframe src="/PRIVATE"></iframe><a href="javascript:PRIVATE">PRIVATE</a><img src="data:text/html,PRIVATE">' +
      '<a href="/noarchive">Bỏ qua</a><a href="/private">Riêng</a><img src="/bad.svg">' +
      ['redirect', 'wrong', 'malformed', 'private', 'oversize', 'cookie', 'huge', 'badstatus', 'broken'].map(n => '<img src="/' + n + '.png">').join(''));
    if (url === '/private') return res.writeHead(200, { Vary: 'Cookie' }).end('<p>PRIVATE</p>');
    if (url === '/noarchive') return res.end('<meta name="robots" content="noarchive"><p>PRIVATE</p>');
    if (url === '/secret.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end('const token="PRIVATE";');
    if (url === '/wrong.png') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(icon);
    res.setHeader('Content-Type', 'image/png');
    if (url === '/redirect.png') return res.writeHead(302, { Location: '/PRIVATE.png' }).end();
    if (url === '/private.png') return res.writeHead(200, { 'Cache-Control': 'private' }).end(icon);
    if (url === '/cookie.png') return res.writeHead(200, { 'Set-Cookie': 'PRIVATE' }).end(icon);
    if (url === '/oversize.png') return res.writeHead(200, { 'Content-Length': String(16 * 1024 * 1024) }).end(icon);
    if (url === '/huge.png') { const big = Buffer.from(icon); big.writeUInt32BE(30000, 16); return res.end(big); }
    if (url === '/malformed.png') return res.end('<svg onload="PRIVATE">');
    if (url === '/broken.png') return res.destroy();
    res.writeHead(403).end();
  });
  const job = await f.scan();
  const result = await f.service.saveArchive({ ...job, scripts: true }, f.pick);
  const files = await open(f.root, result);
  assert.equal(result.pages, 1);
  assert.equal(result.images, 0);
  assert.equal(result.scripts, 0);
  assert.ok(result.skipped >= 8);
  assert.doesNotMatch(f.hits.join('\n'), /PRIVATE|\.svg/);
  assert.doesNotMatch(Object.values(files).join('\n'), /PRIVATE|tracker\.invalid|<script|<iframe|expressio[n]|position:fixed|@import|onclick|<form|javascript:|url\(/i);
  assert.match(files['index.html'].toString(), /default-src 'none'/);
  assert.match(files['page-1.css'].toString(), /color:\s*green/);
});

test('archive requires the right manual scan, selection, route and a bounded set of assets', async t => {
  const f = await fixture(t, (url, res, icon) => {
    if (url === '/') return res.end(Array.from({ length: 100 }, (_, n) => '<img src="/' + n + '.png">').join(''));
    res.writeHead(200, { 'Content-Type': 'image/png' }).end(icon);
  });
  const job = await f.scan();
  for (const bad of [{ ...job, scripts: 1 }, { ...job, folder: f.root }, { id: 'fake' }]) {
    await assert.rejects(f.service.saveArchive(bad, f.pick));
  }
  await assert.rejects(f.service.saveArchive(job, async () => ({ filePaths: ['relative'] })));
  f.manager.proxy = {};
  await assert.rejects(f.service.saveArchive(job, f.pick), /proxy/i);
  f.manager.proxy = null;
  assert.equal(f.hits.length, 1);
  const result = await f.service.saveArchive(job, f.pick);
  assert.equal(result.images, 64);
  assert.equal(f.hits.length, 65);
  assert.ok(result.skipped >= 36);
  const withQuery = await f.scan(f.origin + '/?token=secret');
  await assert.rejects(f.service.saveArchive(withQuery, f.pick), /quét/);
  const project = await f.service.saveProject({ name: 'Job', seed: f.origin, intervalMinutes: 0 });
  const scheduled = f.service.startGrab({ projectId: project.id });
  await f.service.worker;
  await assert.rejects(f.service.saveArchive(scheduled, f.pick), /quét/);
});

test('cancel and close terminate live asset requests and never write a partial site', async t => {
  for (const stop of ['cancel', 'close']) {
    const ready = Promise.withResolvers();
    const f = await fixture(t, (url, res) => {
      if (url === '/') return res.end('<h1>Public</h1><img src="/slow.png">');
      res.writeHead(200, { 'Content-Type': 'image/png' }); res.write('a'); ready.resolve();
    });
    const job = await f.scan();
    const saving = f.service.saveArchive(job, f.pick);
    const rejected = assert.rejects(saving, /dừng/);
    await ready.promise;
    assert.equal(f.service.archiving, true);
    await assert.rejects(f.service.saveArchive(job, f.pick));
    assert.throws(() => f.service.startGrab({ seed: f.origin }), /busy/);
    if (stop === 'cancel') await f.service.cancelGrab(job);
    else await f.service.close();
    await rejected;
    assert.equal(f.service.archiving, false);
    assert.deepEqual(await fs.readdir(f.root), []);
  }
});
