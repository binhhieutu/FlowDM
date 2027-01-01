'use strict';
(() => {
  const optedIn = 'flowdm.release.weekly';
  const timestamp = 'flowdm.release.lastAttempt';
  const stageChoice = 'flowdm.release.stage';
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
  const stage = element('input');
  stage.type = 'checkbox'; stage.id = 'release-stage'; stage.disabled = true;
  const stageLabel = element('label', 'check-label');
  stageLabel.append(stage, 'Tải trước gói đã ký nếu có bản mới, kể cả khi kiểm tra hằng tuần');
  const trust = element('p', 'hint');
  trust.id = 'release-trust';
  const cancel = element('button', 'secondary', 'Dừng tải');
  cancel.type = 'button'; cancel.id = 'release-cancel'; cancel.hidden = true;
  body.append(label, stageLabel, trust, button, cancel, result);
  const configured = window.flow.updateInfo().then(response => {
    if (!response.ok || !response.data.signedEndpointConfigured) {
      trust.textContent = 'Tải trước đang tắt do thiếu khóa xác thực cho nền tảng này.';
      return false;
    }
    trust.textContent = 'Chỉ tải gói đã xác thực chữ ký và SHA-256. FlowDM không tự chạy hay cài đặt.';
    stage.checked = localStorage.getItem(stageChoice) === 'yes';
    stage.disabled = false;
    return true;
  }).catch(() => {
    trust.textContent = 'Không thể đọc cấu hình xác thực. Đã tắt tải trước.';
    return false;
  });
  stage.addEventListener('change', () => {
    try {
      if (stage.checked) localStorage.setItem(stageChoice, 'yes');
      else localStorage.removeItem(stageChoice);
    } catch {
      stage.checked = false;
      trust.textContent = 'Không lưu được tùy chọn tải trước. Đã tắt tải trước.';
    }
  });
  cancel.addEventListener('click', async () => {
    try { await window.flow.cancelUpdate(); }
    catch { result.textContent = 'Không gửi được yêu cầu dừng tải.'; }
  });

  async function stageVerified(version) {
    result.textContent = 'Đang tải và xác thực FlowDM ' + version + '…';
    cancel.hidden = false;
    stage.disabled = true;
    try {
      const download = await window.flow.stageUpdate();
      result.textContent = download.ok
        ? 'Đã xác thực FlowDM ' + download.data.version + '. Gói cài đặt được lưu tại ' + download.data.path
        : download.error;
    } finally { cancel.hidden = true; stage.disabled = false; }
  }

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
        if (await configured && stage.checked && (!automatic || weekly.checked)) await stageVerified(latestVersion);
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
