'use strict';
(() => {
  const optedIn = 'flowdm.release.weekly';
  const timestamp = 'flowdm.release.lastAttempt';
  const week = 7 * 86400000;
  const body = $('update-dialog').querySelector('.dialog-body');
  const button = element('button', 'secondary', 'Kiểm tra ngay');
  button.type = 'button';
  button.id = 'release-check';
  const weekly = element('input');
  weekly.type = 'checkbox';
  weekly.id = 'release-weekly';
  const label = element('label', 'check-label');
  label.append(weekly, 'Kiểm tra bản mới trên GitHub mỗi tuần');
  const result = element('p', 'hint');
  result.id = 'release-result';
  result.setAttribute('role', 'status');
  body.append(label, element('p', 'hint', 'FlowDM chỉ hỏi GitHub về phiên bản mới khi ứng dụng đang chạy. Bạn tự chọn tải và cài đặt.'), button, result);

  function storageError() {
    weekly.checked = false;
    weekly.disabled = true;
    result.textContent = 'Không lưu được tùy chọn kiểm tra hằng tuần. Bạn vẫn có thể kiểm tra thủ công.';
  }
  function due() {
    if (!weekly.checked) return false;
    try {
      const last = Number(localStorage.getItem(timestamp));
      return !Number.isFinite(last) || last <= 0 || Date.now() < last || Date.now() - last >= week;
    } catch {
      storageError();
      return false;
    }
  }
  async function check(automatic) {
    if (button.disabled || (automatic && !due())) return;
    if (weekly.checked) {
      try { localStorage.setItem(timestamp, String(Date.now())); }
      catch { storageError(); if (automatic) return; }
    }
    button.disabled = true;
    result.textContent = 'Đang kiểm tra trên GitHub…';
    try {
      const response = await window.flow.checkRelease();
      if (!response.ok) {
        result.textContent = response.error;
        return;
      }
      const { newer, latestVersion } = response.data;
      if (newer) {
        result.textContent = 'Đã có FlowDM ' + latestVersion + '. Mở trang phát hành để xem chi tiết.';
        if (automatic && weekly.checked && !$('update-dialog').open) toast(result.textContent);
      } else {
        result.textContent = latestVersion
          ? 'Chưa có bản mới hơn. Bản phát hành gần nhất là ' + latestVersion + '.'
          : 'Không tìm thấy bản phát hành chính thức trên GitHub.';
      }
    } catch {
      result.textContent = 'Không kiểm tra được phiên bản. Hãy thử lại sau.';
    } finally {
      button.disabled = false;
    }
  }
  button.addEventListener('click', () => check(false));
  weekly.addEventListener('change', () => {
    try {
      if (weekly.checked) localStorage.setItem(optedIn, 'yes');
      else localStorage.removeItem(optedIn);
    } catch { storageError(); return; }
    check(true);
  });
  try { weekly.checked = localStorage.getItem(optedIn) === 'yes'; }
  catch { storageError(); }
  check(true);
  setInterval(() => check(true), 30 * 60000);
})();
