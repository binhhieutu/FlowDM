'use strict';
function previewAddress(value) {
  if (typeof value !== 'string' || value.length > 32768 || /[\x00-\x1f\x7f\\]|%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value)) throw Error('Nhập một liên kết HTTP hoặc HTTPS.');
  let target;
  try { target = new URL(value.trim()); }
  catch { throw Error('Kiểm tra lại địa chỉ đã nhập.'); }
  if (!['https:', 'http:'].includes(target.protocol) || !/^https?:\/\//i.test(value.trim())) throw Error('Chỉ hỗ trợ HTTP và HTTPS.');
  if (target.username || target.password || target.search) throw Error('Không gửi địa chỉ có tài khoản, mật khẩu hoặc tham số truy vấn.');
  target.hash = '';
  const uri = 'flowdm://add?url=' + encodeURIComponent(target.href);
  if (target.href.length > 32768 || uri.length > 65536) throw Error('Địa chỉ quá dài để mở trong FlowDM.');
  return { url:target.href, uri };
}
if (typeof module !== 'undefined') module.exports = { previewAddress };
