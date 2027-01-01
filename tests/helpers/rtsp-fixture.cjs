'use strict';
const net = require('node:net');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { resolveTools } = require('../../src/tools/media-tools.cjs');

async function rtspFixture(t, { silent = false } = {}) {
  const { ffmpeg } = await resolveTools({ packaged: false });
  const { stdout } = await promisify(execFile)(ffmpeg, ['-nostdin', '-v', 'error', '-i',
    path.resolve(__dirname, '../fixtures/video/direct.mp4'), '-an', '-c:v', 'copy',
    '-bsf:v', 'h264_mp4toannexb', '-f', 'h264', 'pipe:1'], { encoding: 'buffer', windowsHide: true });
  const units = stdout.toString('latin1').split(/\x00\x00\x00?\x01/).filter(Boolean).map(s => Buffer.from(s, 'latin1'));
  const params = [7, 8].map(kind => units.find(unit => (unit[0] & 31) === kind).toString('base64')).join(',');
  const frames = units.filter(unit => [1,5].includes(unit[0] & 31));
  const clients = new Set(), requests = [];
  const server = net.createServer(socket => {
    clients.add(socket); socket.on('error', () => {});
    let data = '', timer, index = 0;
    socket.on('close', () => { clearInterval(timer); clients.delete(socket); });
    socket.on('data', chunk => {
      data += chunk.toString('latin1');
      for (;;) {
        if (data.charCodeAt(0) === 36) {
          if (data.length < 4) return;
          const n = data.charCodeAt(2) * 256 + data.charCodeAt(3) + 4;
          if (data.length < n) return;
          data = data.slice(n); continue;
        }
        const end = data.indexOf('\r\n\r\n'); if (end < 0) return;
        const head = data.slice(0, end); data = data.slice(end + 4);
        const method = head.split(' ')[0], seq = /CSeq: (\d+)/i.exec(head)?.[1];
        requests.push(method);
        if (silent) return;
        let headers = '', body = '';
        if (method === 'OPTIONS') headers = 'Public: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN\r\n';
        if (method === 'DESCRIBE') {
          body = ['v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=FlowDM synthetic test', 'c=IN IP4 127.0.0.1', 't=0 0',
            'a=control:*', 'm=video 0 RTP/AVP 96', 'a=rtpmap:96 H264/90000', 'a=fmtp:96 packetization-mode=1;sprop-parameter-sets=' + params,
            'a=control:trackID=0', ''].join('\r\n');
          headers = 'Content-Type: application/sdp\r\nContent-Length: ' + body.length + '\r\n';
        }
        if (method === 'SETUP') headers = 'Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\nSession: 12345678\r\n';
        if (method === 'PLAY') {
          headers = 'Session: 12345678\r\n';
          timer = setInterval(() => {
            const frame = frames[index % frames.length], packet = Buffer.alloc(16);
            packet[0] = 36; packet.writeUInt16BE(12 + frame.length, 2); packet[4] = 128; packet[5] = 224;
            packet.writeUInt16BE(index, 6); packet.writeUInt32BE(index * 7500, 8); packet.writeUInt32BE(777, 12);
            socket.write(Buffer.concat([packet, frame])); index++;
          }, 40);
        }
        socket.write('RTSP/1.0 200 OK\r\nCSeq: ' + seq + '\r\n' + headers + '\r\n' + body);
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { for (const socket of clients) socket.destroy(); await new Promise(resolve => server.close(resolve)); });
  return { url: 'rtsp://127.0.0.1:' + server.address().port + '/synthetic', requests, ffmpeg };
}
module.exports = { rtspFixture };
