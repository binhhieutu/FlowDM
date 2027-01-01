'use strict';
const { checkedDownloadUrl } = require('../core/policy.cjs');
const { listFtp } = require('../core/ftp-download.cjs');

function directory(input) {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(key=>!['url','credentials'].includes(key))) throw Error();
    const url = checkedDownloadUrl(input.url);
    if (!['ftp:','ftps:'].includes(url.protocol) || !url.hostname ||
        /[?#\\]/.test(input.url) || /%2f|%5c/i.test(url.pathname)) throw Error();
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    if (input.credentials !== undefined) {
      const c = input.credentials;
      if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).sort().join(',') !== 'password,user' ||
          ![c.user,c.password].every(s=>typeof s==='string' && s.length<=256 && !/[\x00-\x1f\x7f]/.test(s)) ||
          !c.user.trim()) throw Error();
    }
    return url;
  } catch { throw Error('Kiểm tra địa chỉ thư mục FTP/FTPS và tài khoản. Không đặt mật khẩu trong URL.'); }
}

function listing(base, files) {
  const entries = [];
  let total = 0;
  for (const {name,isDirectory,size} of files) {
    if (typeof name !== 'string' || !name || name.length >= 1024 || name==='.' || name==='..' ||
        /[\\/\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffd]/.test(name) || !name.isWellFormed()) continue;
    const url = new URL(encodeURIComponent(name)+(isDirectory?'/':''),base);
    if (url.href.length>32768 || url.host!==base.host || url.protocol!==base.protocol) continue;
    total += Buffer.byteLength(url.href)+Buffer.byteLength(name);
    if (total>2*1024*1024) throw Error('Danh sách FTP quá lớn. Hãy nhập đường dẫn thư mục con.');
    entries.push({name,url:url.href,isDirectory:!!isDirectory,size:Number.isSafeInteger(size)&&size>=0?size:null});
  }
  const parent = base.pathname==='/' ? null : new URL('../',base).href;
  return {entries, parent, skipped:files.length-entries.length};
}

function createFtpBrowser(manager, read = listFtp) {
  let active = null;
  function checkRoute() {
    if (manager.proxy || manager.configuring || manager.closed) throw Error('Không duyệt FTP khi dùng hoặc đang đổi proxy. FlowDM không tự kết nối trực tiếp.');
  }
  return {
    get busy() {return !!active;},
    cancel() {active?.abort();return true;},
    async list(input) {
      if (active) throw Error('Đang đọc thư mục FTP. Vui lòng chờ.');
      checkRoute();
      const base = directory(input);
      const controller = new AbortController();
      active = controller;
      const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);
      try {
        const files = await read({url:base.href,credentials:input.credentials,signal}).catch(error=>{
          if (error.code==='FTP_AUTH') throw Error('Máy chủ FTP từ chối tài khoản.');
          if (signal.aborted) throw Error('Đã dừng hoặc hết thời gian duyệt FTP.');
          throw Error('Không đọc được thư mục FTP/FTPS. Kiểm tra địa chỉ, quyền truy cập và chứng chỉ.');
        });
        signal.throwIfAborted();checkRoute();
        return listing(base, files);
      } finally {active=null;}
    }
  };
}
module.exports = {createFtpBrowser};
