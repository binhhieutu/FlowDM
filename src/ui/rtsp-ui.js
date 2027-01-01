'use strict';
(() => {
  const { flow } = window;
  if (!flow.recordRtsp || !flow.cancelRtsp) return;
  function node(tag, id, title = '', className = '') {
    const item = document.createElement(tag);
    if (id) item.id = id;
    if (className) item.className = className;
    item.textContent = title;
    if (tag === 'button') item.type = 'button';
    return item;
  }
  const launch = node('button', 'rtsp-open', 'Ghi video RTSP…', 'secondary');
  document.getElementById('media-inspect-status').after(launch);
  const dialog = node('dialog', 'rtsp-dialog');
  dialog.setAttribute('aria-labelledby', 'rtsp-title');
  const form = node('form', 'rtsp-form');
  const heading = node('div', '', '', 'dialog-heading');
  const close = node('button', 'rtsp-close', '×', 'icon-button');
  close.setAttribute('aria-label', 'Đóng');
  heading.append(node('h2', 'rtsp-title', 'Ghi video RTSP'), close);
  const url = node('input', 'rtsp-url');
  url.autocomplete = 'off'; url.type = 'url'; url.required = true; url.maxLength = 2048; url.placeholder = 'rtsp://camera.local:554/video';
  const address = node('label', '', 'Địa chỉ RTSP/TCP không yêu cầu tài khoản');
  address.htmlFor = url.id;
  const duration = node('label', '', 'Thời lượng (1–600 giây)');
  const seconds = node('input', 'rtsp-seconds');
  seconds.type = 'number'; seconds.required = true; seconds.min = 1; seconds.max = 600; seconds.value = 60;
  duration.htmlFor = seconds.id;
  const status = node('p', 'rtsp-status', '', 'hint');
  status.setAttribute('role', 'status');
  const footer = node('div', '', '', 'dialog-footer');
  const record = node('button', 'rtsp-record', 'Bắt đầu ghi', 'primary'); record.type = 'submit';
  const cancel = node('button', 'rtsp-cancel', 'Hủy ghi', 'secondary'); cancel.hidden = true;
  footer.append(cancel, record);
  const hint = 'Chỉ ghi hình từ nguồn bạn có quyền sử dụng. Lưu MKV tối đa 512 MiB trong thư mục tải mặc định, ngoài hàng đợi. Hủy ghi sẽ xóa bản dở.';
  form.append(heading, address, url, duration, seconds, node('p', '', hint, 'hint'), status, footer);
  dialog.append(form); document.body.append(dialog);
  let busy = false;
  function setBusy(value) {
    busy = value; url.disabled = seconds.disabled = close.disabled = record.disabled = value;
    cancel.hidden = !value; cancel.disabled = false;
  }
  launch.addEventListener('click', () => {
    const value = document.getElementById('url').value.trim();
    url.value = /^rtsp:\/\//i.test(value) ? value : '';
    status.textContent = '';
    dialog.showModal(); url.focus();
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { url.value = ''; });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    try { await flow.cancelRtsp(); } catch { status.textContent = 'Không thể gửi yêu cầu hủy.'; cancel.disabled = false; }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy) return;
    setBusy(true); status.className = 'hint'; status.textContent = 'Đang kết nối và ghi video…';
    try {
      const result = await flow.recordRtsp({ url: url.value.trim(), seconds: Number(seconds.value) });
      if (!result.ok) throw Error(result.error);
      status.textContent = 'Đã lưu ' + result.data.path;
    } catch (error) { status.className = 'error'; status.textContent = error.message; }
    finally { setBusy(false); }
  });
})();
