'use strict';
function menuTemplate(platform, send) {
  const command = (id, label, accelerator) => ({ id, label, ...(accelerator ? { accelerator } : {}), click: () => send(id) });
  return [
    ...(platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Tệp', submenu: [command('add-link', 'Thêm liên kết', 'CmdOrCtrl+N'), command('batch', 'Nhập link hàng loạt', 'CmdOrCtrl+I'), command('grabber', 'Site Grabber'), command('export', 'Xuất liên kết đã chọn…', 'CmdOrCtrl+E'), command('export-all', 'Xuất danh sách đang xem…'), { type: 'separator' }, { role: 'quit', label: 'Thoát' }] },
    { label: 'Tác vụ', submenu: [command('resume', 'Tiếp tục / thử lại'), command('pause', 'Tạm dừng'), command('cancel', 'Hủy lượt tải'), command('properties', 'Thuộc tính…', 'Alt+Enter'), command('select-visible', 'Chọn tất cả tệp đang xem'), command('remove-selected','Xóa khỏi danh sách…'), command('clear-completed','Xóa lịch sử đã hoàn tất…'), { type: 'separator' }, command('search', 'Tìm tệp', 'CmdOrCtrl+F'), command('pause-all', 'Tạm dừng tất cả'), command('resume-all', 'Tiếp tục tất cả')] },
    { label: 'Hàng đợi', submenu: [command('queue-create', 'Tạo hàng đợi'), command('queue-edit', 'Sửa hàng đợi'), command('queue-toggle', 'Bật / dừng hàng đợi'), command('file-sync', 'Đồng bộ tệp định kỳ…')] },
    { label: 'Công cụ', submenu: [command('browser', 'Kết nối trình duyệt'), command('folder', 'Mở thư mục tải'), command('view', 'Giao diện và thông báo…'), command('settings', 'Thiết lập', 'CmdOrCtrl+,'), { type: 'separator' }, { role: 'togglefullscreen', label: 'Toàn màn hình' }] },
    { label: 'Trợ giúp', submenu: [command('update', 'Cập nhật ứng dụng')] }
  ];
}
module.exports = { menuTemplate };
