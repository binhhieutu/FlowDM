'use strict';
const net = require('node:net');
const tls = require('node:tls');
const { PassThrough } = require('node:stream');
const { Client } = require('basic-ftp');
const { currentProxy, ftpTunnel } = require('./proxy.cjs');

class FtpClient extends Client {
  async sendIgnoringError(command) {
    // basic-ftp treats these defaults as optional. Require a positive reply
    // before asking for files or listings on a protected data channel.
    const reply = await super.sendIgnoringError(command);
    if ((command === 'PBSZ 0' || command === 'PROT P') && Math.floor(reply.code/100) !== 2) {
      throw Object.assign(Error('FTPS server refused data protection'), {code:'FTP_PROTECTION'});
    }
    return reply;
  }
}
function proxyError() {
  return Object.assign(Error('FTP proxy connection failed. No direct fallback.'), { code:'FTP_PROXY' });
}
function tlsData(ftp, socket) {
  if (!ftp.hasTLS) return socket;
  // Some servers only complete the handshake after RETR/MLSD. Attach the
  // verified TLS socket immediately and let basic-ftp initiate that command.
  const secured = tls.connect({
    ...ftp.tlsOptions, socket, rejectUnauthorized:true,
    session:ftp.tlsSessionStore ?? ftp.socket.getSession()
  });
  secured.on('session',session => { ftp.tlsSessionStore = session; });
  return secured;
}
async function connectTunnel(config, port, disposals) {
  let tunnel;
  try { tunnel = await ftpTunnel(config.host, port, config.signal); }
  catch { throw proxyError(); }
  disposals.push(tunnel.dispose);
  return tunnel.socket;
}
async function passivePort(ftp) {
  let result;
  try { result = await ftp.request('EPSV'); }
  catch (error) {
    if (![500,501,502,504,522].includes(error.code)) throw error;
    const fallback = await ftp.request('PASV');
    const tuple = /(?<![\d-])(\d{1,3}(?:,\d{1,3}){5})(?!\d)/.exec(fallback.message);
    const octets = tuple?.[1].split(',').map(Number);
    if (fallback.code !== 227 || !octets || !octets.every(n=>n<=255)) throw proxyError();
    // Never dial the address from PASV, including after an EPSV refusal.
    return octets[4] * 256 + octets[5];
  }
  const parts = /\(([\x21-\x7e])\1\1(\d{1,5})\1\)/.exec(result.message);
  if (result.code !== 229 || !parts) throw proxyError();
  return Number(parts[2]);
}
async function loginOverProxy(client, config, disposals) {
  const { ftp } = client;
  const socket = await connectTunnel(config, config.port, disposals);
  if (config.implicit) {
    ftp.socket = tls.connect({ ...config.tlsOptions, socket });
    ftp.tlsOptions = config.tlsOptions;
  } else {
    ftp.socket = socket;
  }
  const greeting = ftp.handle(undefined, (reply, task) => {
    if (reply instanceof Error) return task.reject(reply);
    if (reply.code === 120) return;
    if (reply.code !== 220) return task.reject(Error('Unexpected FTP greeting'));
    task.resolve(reply);
  });
  if (!config.implicit) socket.resume();
  await greeting;
  if (config.secure && !config.implicit) await client.useTLS(config.tlsOptions);
  if (config.secure && !ftp.socket.authorized) throw Error('FTPS certificate rejected');
  await client.sendIgnoringError('OPTS UTF8 ON');
  await client.login(config.credentials.user, config.credentials.password);
  await client.useDefaultSettings();
  client.prepareTransfer = async context => {
    const port = await passivePort(context);
    if (port < 1024 || port > 65535 || port === config.port) throw proxyError();
    const raw = await connectTunnel(config, port, disposals);
    context.dataSocket = tlsData(context, raw);
  };
}

// A single active transfer can issue EPRT/PORT before RETR, but most servers
// connect only after RETR. The proxy stream lets basic-ftp use its normal
// response parser, backpressure and stall watchdog in either order.
class ActiveTransfer extends PassThrough {
  constructor(server) {
    super();
    this.server = server;
  }
  get bytesWritten() { return 0; }
  get bytesRead() { return this.peer?.bytesRead || 0; }
  setTimeout() { return this; }
  _destroy(error, done) {
    if (this.server.listening) this.server.close();
    this.peer?.destroy();
    done(error);
  }
}
function ipv4Mapped(host) { return host?.replace(/^::ffff:(?=\d+\.)/i, ''); }
async function activeTransfer(ftp, config) {
  const host = ipv4Mapped(ftp.socket.localAddress);
  const remote = ipv4Mapped(ftp.socket.remoteAddress);
  if (!net.isIP(host) || !net.isIP(remote)) throw Error('Missing FTP peer');
  const server = net.createServer();
  const stream = new ActiveTransfer(server);
  // Explicit opt-in, bind only to our control endpoint. Reject connections
  // from any other peer and never permit an arbitrary advertised IP/port.
  server.on('connection', socket => {
    if (stream.peer || stream.destroyed || ipv4Mapped(socket.remoteAddress)!==remote) {
      socket.destroy(); return;
    }
    server.close();
    const source = tlsData(ftp, socket);
    stream.peer = source;
    source.on('error', error => stream.destroy(error));
    source.pipe(stream);
  });
  await new Promise((resolve,reject)=>{
    server.once('error', reject);
    server.listen({host,port:0,exclusive:true},resolve);
  });
  server.on('error',error=>stream.destroy(error));
  try {
    config.signal?.throwIfAborted();
    if (ftp.closed) throw Error('FTP session ended');
    ftp.dataSocket = stream;
    const port = server.address().port;
    const ipv4 = net.isIP(host) === 4;
    try { return await ftp.request('EPRT |'+(ipv4?'1':'2')+'|'+host+'|'+port+'|'); }
    catch (error) {
      if (!ipv4 || ![500,501,502,504,522].includes(error.code)) throw error;
      return await ftp.request('PORT '+host.replaceAll('.',',')+','+(port >> 8)+','+(port & 255));
    }
  } catch (error) { stream.destroy(); throw error; }
}
async function accessFtp(client, config, disposals) {
  if (currentProxy()) {
    if (config.ftpMode === 'active') throw proxyError();
    return loginOverProxy(client, config, disposals);
  }
  await client.access({
    host:config.host, port:config.port, ...config.credentials,
    secure:config.implicit ? 'implicit' : config.secure,
    ...(config.secure ? { secureOptions: { ...config.tlsOptions } } : {})
  });
  if (config.ftpMode === 'active') client.prepareTransfer = ftp=>activeTransfer(ftp, config);
}
module.exports = { FtpClient, accessFtp };
