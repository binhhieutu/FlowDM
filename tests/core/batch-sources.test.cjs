'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { BatchService } = require('../../src/core/batch-service.cjs');
const { MAX_TEXT_BYTES } = require('../../src/core/batch-import.cjs');

const preview = input => new BatchService({}).previewBatch(input);
const range = (from, to, options = {}) => ({ range: { template: 'https://example.org/d*/f*.zip?q=1#part', from, to, ...options } });
test('range preview substitutes all markers, infers padding and handles descending or stepped values', () => {
  const expected = values => values.map(v => 'https://example.org/d' + v + '/f' + v + '.zip?q=1');
  assert.deepEqual(preview(range('007', '12', { step: 2 })).urls, expected(['007', '009', '011']));
  assert.deepEqual(preview(range('10', '8')).urls, expected(['10', '9', '8']));
  assert.deepEqual(preview(range('3', '3', { digits: 5 })).urls, expected(['00003']));
  assert.deepEqual(preview(range('Z', 'U', { step: 2 })).urls, expected(['Z', 'X', 'V']));
  assert.deepEqual(preview(range('a', 'c')).urls, expected(['a', 'b', 'c']));
  assert.equal(preview(range('0', '999')).urls.length, 1000);
});

test('range limits apply before generation, ambiguous inputs and unsafe URL templates fail closed', () => {
  for (const input of [
    range('1', '1001'), range('A', 'z'), range('3', 'X'), range('3.1', '8'), range('-1', '8'),
    range('2', '8', { step: 0 }), range('2', '8', { step: 1.5 }), range('2', '8', { digits: 80 }),
    range('2', '8', { headers: {} }), range('1', '2', { template: 'https://example.org/file.zip' }),
    range('1', '2', { template: 'https://a:secret@example.org/f*.zip' }),
    range('1', '2', { template: 'javascript:alert(*)' }), range('0', '2', { template: 'https://example.org/#*' }),
    range('1', '1000', { template: 'https://example.org/' + 'a'.repeat(600) + '*' }),
    { range: null }, { text: 'https://example.org/', ...range('1', '2') },
  ]) assert.throws(() => preview(input), error => !/secret/.test(error.message));
});

test('HTML import remains inert, respects absolute base, decodes anchors and deduplicates without credentials', () => {
  const html = '<base href="https://example.org/files/"><a href="one.zip?a=1&amp;b=2#fragment">One</a>' +
    '<a href="one.zip?a=1&amp;b=2">Duplicate</a><a href="https://cdn.example.net/two.pdf">Two</a>' +
    '<a href="https://user:secret@example.org/wrong">Wrong</a><img src="https://example.org/skip.png">' +
    '<script>fetch("/tracking"); "<a href=\'https://example.org/script\'>"</script><a href="javascript:foo">Skip</a>';
  const result = preview({ html });
  assert.deepEqual(result.urls, ['https://example.org/files/one.zip?a=1&b=2', 'https://cdn.example.net/two.pdf']);
  assert.equal(result.duplicates, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  assert.deepEqual(preview({ html: '<a href="relative">No base</a><a href="https://example.org/ok">Yes</a>' }).urls, ['https://example.org/ok']);
  assert.throws(() => preview({ html: ' '.repeat(MAX_TEXT_BYTES + 1) }));
  assert.throws(() => preview({ html: '<a href="https://example.org/x">a</a>'.repeat(1001) }));
  assert.throws(() => preview({ html: '<input type="password"><a href="https://example.org/secret">Private</a>' }));
});

test('Grabber applies extension rules to results while following pages and never fetching media or cross-origin URLs', async t => {
  const hits = []; const server = http.createServer((req, res) => {
    hits.push(req.url); res.setHeader('Content-Type', 'text/html');
    if (req.url === '/') return res.end('<a href="next.html">Next</a><img src="image.JPG?fmt=.exe" alt="Image"><video src="/clip.mp4"></video><audio><source src="/sound.mp3"></audio><img src="https://other.example/offsite.jpg"><img src="/never">');
    res.end('<a href="/download.tar.gz">Tar</a><a href="/bad.zip?name=good.jpg">Bad</a><a href="/%62ook.PDF">PDF</a>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const seed = 'http://127.0.0.1:' + server.address().port + '/'; const service = new BatchService({});
  for (const input of [{ include: '*/hi' }, { exclude: 42 }, { assets: 'true' }, { include: 'x'.repeat(800) }]) {
    assert.throws(() => service.startGrab({ seed, ...input }));
  }
  service.startGrab({ seed, assets: true, include: '*.jpg, .mp4 mp3; .pdf zip tar.gz', exclude: 'zip MP3' });
  await service.worker;
  const job = service.listGrabs()[0];
  assert.equal(job.status, 'completed');
  assert.deepEqual(hits, ['/', '/next.html']);
  assert.deepEqual(job.links.map(item => item.url.slice(seed.length)), ['image.JPG?fmt=.exe', 'clip.mp4', 'download.tar.gz', '%62ook.PDF']);
  service.startGrab({ seed, include: 'jpg' }); await service.worker;
  assert.deepEqual(service.listGrabs()[0].links, []);
  await service.close();
});
