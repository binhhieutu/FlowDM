'use strict';
(() => {
  function parseEF2(text) {
    const invalid = () => { throw Error('EF2 cần một URL HTTP(S) trong mỗi khối < và >. Không hỗ trợ POST hoặc thông tin đăng nhập.'); };
    const urls = [];
    let state = 'start';
    for (const source of text.split(/\r?\n/)) {
      const line = source.trim();
      if (!line) continue;
      if (state === 'start') {
        if (line !== '<' || urls.length === 1000) invalid();
        state = 'url';
      } else if (state === 'url') {
        if (!/^https?:\/\/[^\s<>\\]+$/i.test(line) || !URL.canParse(line)) invalid();
        const url = new URL(line);
        if (url.username || url.password) invalid();
        urls.push(url.href);
        state = 'headers';
      } else if (line === '>') state = 'start';
      else if (!/^[\w-]+\s*:/.test(line) || /^(?:post(?:data)?|method|body|https?)\s*:/i.test(line)) invalid();
    }
    if (state !== 'start' || !urls.length) invalid();
    return urls.join('\n');
  }
  function luminance(color) {
    const channels = color.slice(1).match(/../g).map(hex => parseInt(hex,16)/255)
      .map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
    return channels[0]*.2126 + channels[1]*.7152 + channels[2]*.0722;
  }
  function validatePalette(value) {
    const hex = s => typeof s === 'string' && /^#[a-f0-9]{6}$/i.test(s);
    if (!value || Object.keys(value).length !== 3 || typeof value.name !== 'string' ||
        !/^[\p{L}\p{N} ._-]{1,36}$/u.test(value.name) || !value.name.trim() ||
        !hex(value.accent) || !hex(value.selection) ||
        luminance(value.accent) > .18 || luminance(value.selection) < .68) {
      throw Error('Cần tên, màu chính đậm và màu chọn sáng. Xem mẫu JSON.');
    }
    return {name:value.name.trim(),accent:value.accent,selection:value.selection};
  }
  const labels = new Map([
    ['Tiếp tục hàng đợi','Resume queue'],['Sẵn sàng nhận liên kết từ trình duyệt','Browser integration ready'],
    ['Tích hợp trình duyệt chưa sẵn sàng','Browser integration unavailable'],['Không có lượt tải đang chạy','No active downloads'],
    ['Thêm liên kết tệp hoặc video để bắt đầu. Tiến trình được lưu để bạn có thể tiếp tục sau.','Add a file or video link to begin. Your progress is saved so you can resume later.'],
    ['Không tìm thấy tệp','No files found'],['Chưa có lượt tải đang chạy','No active downloads'],['Chưa có tệp tạm dừng','No paused files'],
    ['Chưa có tệp hoàn tất','No completed files'],['Không có tệp cần xử lý','No issues'],['Hàng đợi chưa có tệp phù hợp','No matching files in this queue'],
    ['Thử từ khóa khác hoặc xóa bộ lọc để xem danh sách tải.','Try another keyword or clear the filters.'],
    ['Bắt đầu tải','Start download'],['Hàng đợi đích','Destination queue'],['Chọn…','Browse…'],['Số kết nối tối đa','Maximum connections'],
    ['Hẹn giờ bắt đầu (tùy chọn)','Schedule start (optional)'],['Giờ địa phương trên máy. Máy và FlowDM cần đang chạy.','Local time. Keep the computer and FlowDM running.'],
    ['Tài khoản FTP (để trống dùng anonymous)','FTP account (leave blank for anonymous)'],['Mật khẩu FTP trong phiên','FTP session password'],
    ['Cho phép bản tải trùng','Allow duplicates'],['Ghi video RTSP…','Record RTSP video…'],['Giới hạn tốc độ (KiB/s)','Speed limit (KiB/s)'],
    ['Giữ lại các đoạn hoàn tất khi tiếp tục. DASH/YouTube cần công cụ media cài sẵn.','Finished segments are kept. DASH and YouTube need media tools.'],
    ['Kiểm tra chất lượng / playlist','Quality and playlist'],['Video HLS VOD không DRM','Unprotected HLS VOD'],['Video DASH không DRM','Unprotected DASH'],
    ['Video YouTube công khai','Public YouTube video'],['Dùng tải mặc định','Use defaults'],['Danh sách liên kết, mỗi dòng một URL','One URL per line'],
    ['Trình duyệt','Browser'],['ID tiện ích FlowDM','FlowDM extension ID'],['Mở thư mục tiện ích','Open extension folder'],['Ngắt kết nối','Disconnect'],
    ['Tên hàng đợi','Queue name'],['Bật hàng đợi','Enable queue'],['Lượt tải đồng thời','Concurrent downloads'],['Lưu hàng đợi','Save queue'],
    ['Độ sâu (0–2)','Depth (0–2)'],['Giới hạn trang (1–100)','Page limit (1–100)'],['Trang bắt đầu','Starting page'],['Lọc link','Filter links'],
    ['Lấy link trên site','Collect site links'],['Dừng lấy link','Stop collecting'],['Lưu thiết lập','Save settings'],['Chọn gốc…','Choose root…'],
    ['Sẵn sàng cho lượt tải tiếp theo','Ready to download'],['Thêm liên kết tệp hoặc video để bắt đầu.','Add a file or video link to get started.'],
    ['Thêm liên kết đầu tiên','Add your first link'],['Xóa bộ lọc','Clear filters'],['Tất cả hàng đợi','All queues'],['Sửa','Edit'],
    ['Tạm dừng hàng đợi','Pause queue'],['Chi tiết','Details'],['Kết nối','Connections'],['Nguồn tải','Source'],
    ['Chờ tải','Queued'],['Thất bại','Failed'],['Chờ hạn mức','Quota reached'],['Thao tác','Actions'],
    ['Nhấn tiêu đề cột để sắp xếp. Nhấn lần thứ ba để trở về thứ tự hàng đợi.','Click a column to sort. Click a third time to restore queue order.'],
    ['Tệp','File'],['Thêm liên kết','Add link'],['Nhập link hàng loạt','Batch import'],['Xuất liên kết đã chọn…','Export selected links…'],
    ['Xuất danh sách đang xem…','Export current list…'],['Thoát','Quit'],['Tác vụ','Downloads'],['Tiếp tục / thử lại','Resume / retry'],
    ['Tạm dừng','Pause'],['Hủy lượt tải','Cancel download'],['Thuộc tính…','Properties…'],['Chọn tất cả tệp đang xem','Select visible files'],
    ['Xóa khỏi danh sách…','Remove from list…'],['Xóa lịch sử đã hoàn tất…','Clear completed history…'],['Tìm tệp','Find file'],
    ['Tạm dừng tất cả','Pause all'],['Tiếp tục tất cả','Resume all'],['Hàng đợi','Queues'],['Tạo hàng đợi','New queue'],
    ['Sửa hàng đợi','Edit queue'],['Bật / dừng hàng đợi','Start / stop queue'],['Đồng bộ tệp định kỳ…','Scheduled file sync…'],
    ['Công cụ','Tools'],['Kết nối trình duyệt','Browser integration'],['Mở thư mục tải','Open downloads'],['Giao diện và thông báo…','Appearance and alerts…'],
    ['Thiết lập','Settings'],['Toàn màn hình','Full screen'],['Trợ giúp','Help'],['Cập nhật ứng dụng','Check for updates'],
    ['Tiếp tục','Resume'],['Nhập hàng loạt','Batch import'],['Tìm trong danh sách…','Search downloads…'],['Thao tác tải','Download actions'],
    ['Tất cả tệp','All files'],['Đang tải','Downloading'],['Hoàn tất','Completed'],['Cần xử lý','Needs attention'],['LOẠI TỆP','FILE TYPE'],
    ['Tất cả loại tệp','All types'],['HÀNG ĐỢI','QUEUES'],['Giao diện','Appearance'],['Tên tệp','File name'],['Dung lượng','Size'],
    ['Tiến trình','Progress'],['Tốc độ','Speed'],['Trạng thái','Status'],['Còn lại','Time left'],['Ngày thêm','Added'],['Máy chủ','Host'],
    ['Loại tệp','File type'],['Mô tả','Description'],['Tùy chỉnh','Customize'],['Giao diện và thông báo','Appearance and alerts'],
    ['Màu giao diện','Theme'],['Sáng','Light'],['Tối','Dark'],['Theo hệ thống','System'],['Thanh công cụ','Toolbar'],
    ['Biểu tượng và chữ','Icons and labels'],['Chỉ biểu tượng','Icons only'],['Biểu tượng lớn','Large icons'],
    ['Thông báo khi tải xong hoặc gặp lỗi','Notify when a download finishes or fails'],['Thu nhỏ xuống khay hệ thống khi đóng cửa sổ','Close to system tray'],
    ['Ngôn ngữ','Language'],['Nhập màu…','Load colors…'],['Đặt lại màu','Reset colors'],['Màu mặc định','Default colors'],
    ['Cửa sổ thả liên kết nổi','Floating drop target'],['Lấy liên kết từ bộ nhớ tạm','Capture clipboard links'],
    ['Cột và độ rộng (px)','Columns and widths (px)'],['Nút trên thanh công cụ','Toolbar buttons'],['Mặc định','Defaults'],
    ['Lưu','Save'],['Lưu thay đổi','Save changes'],['Áp dụng','Apply'],['Hủy','Cancel'],['Đóng','Close'],['Đóng giao diện','Close appearance'],
    ['LƯỢT TẢI MỚI','NEW DOWNLOAD'],['Địa chỉ tải','Download URL'],['Loại tải','Download type'],['Tự nhận diện (tệp / HLS .m3u8)','Auto (file / HLS .m3u8)'],
    ['Tệp trực tiếp','Direct file'],['Thư mục lưu','Destination'],['Chọn thư mục','Choose folder'],['Tải ngay','Download now'],['Tải sau','Download later'],
    ['Số kết nối','Connections'],['Thêm vào hàng đợi','Add to queue'],['Xem trước','Preview'],['Bỏ qua','Skip'],['Xóa','Remove'],
    ['Mở tệp…','Open file…'],['Tạo dãy URL','URL pattern'],['Xem dãy','Preview range'],['Từ','From'],['Đến','To'],['Chọn tất cả','Select all'],
    ['Bỏ chọn','Clear selection'],['Đang chờ','Waiting'],['Đã hủy','Canceled'],['Đã tạm dừng','Paused'],['Lỗi','Failed'],
    ['Tất cả','All'],['Tải lại','Download again'],['Thử lại','Retry'],['Mở tệp','Open file'],['Mở thư mục','Open folder'],['Sao chép URL','Copy URL'],
    ['Xem chi tiết','Details'],['Đổi tên','Rename'],['Mở FlowDM','Open FlowDM'],['Chọn cột và thanh công cụ','Choose columns and toolbar buttons'],
    ['Kiểm tra ngay','Check now'],['Mở trang phát hành','Open releases'],['Tạo','Create'],['Dừng','Stop'],['Bắt đầu','Start'],
    ['Nhập liên kết','Import links'],['Tải xuống','Download'],['Tệp đã tải','Downloaded files'],['Xóa lịch sử','Clear history']
  ]);
  function translate(value, lang) {
    if (lang !== 'en') return value;
    if (labels.has(value)) return labels.get(value);
    const total=/^(\d+) tệp(?: · Đã chọn (\d+))?$/.exec(value);
    if (total) return total[1]+(total[1]==='1'?' file':' files')+(total[2]?' · '+total[2]+' selected':'');
    return value.replace(/^(\d+) đang tải · (\d+) đang chờ$/, '$1 downloading · $2 queued');
  }
  function localizedMenu(items, lang) {
    return items.map(item => ({...item, ...(item.label ? {label:translate(item.label, lang)} : {}),
      ...(Array.isArray(item.submenu) ? {submenu:localizedMenu(item.submenu, lang)} : {})}));
  }
  const api = {parseEF2, validatePalette, translate, localizedMenu};
  if (typeof module === 'object') module.exports=api;
  else window.desktopOptions=api;
})();
