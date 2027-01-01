# Phát hành và cập nhật FlowDM

## Phạm vi 0.16.0

Có bản portable Windows x64, bộ cài NSIS theo tài khoản Windows, gói Linux x64 tar.gz, mã nguồn và extension ZIP. Đây là các bản dựng cục bộ chưa ký. Không phát hành công khai binary kèm công cụ media trước khi hoàn tất [điều kiện bên thứ ba](THIRD_PARTY_NOTICES.md). Chưa thử cài và gỡ trên máy Windows sạch. Không nâng cấp bằng cách cài đè dữ liệu đang dùng. [Bảng phạm vi](IDM_PARITY.md) ghi riêng những môi trường và chức năng chưa có bằng chứng.

**Cập nhật ứng dụng** chỉ truy vấn GitHub Releases cho [binhhieutu/FlowDM](https://github.com/binhhieutu/FlowDM) khi người dùng yêu cầu hoặc chủ động bật kiểm tra hằng tuần. Không tải hay thực thi gói cập nhật. Khi trả về 404, giao diện thông báo chưa tìm thấy bản phát hành. Cấu hình proxy sẽ chặn truy vấn trực tiếp. Chưa có hạ tầng khóa ký và cập nhật tự động.

## Sao lưu dữ liệu tải khi nâng cấp

Đóng FlowDM trước khi sao lưu. Nếu vừa gặp lỗi, mở rồi đóng bình thường để dọn dấu phiên. Dùng Node.js 22 trở lên và đường dẫn tuyệt đối tới thư mục đích chưa tồn tại. Thư mục cha phải có sẵn. Thay số phiên bản bên dưới bằng bản thực tế đang dùng. Sau khi nâng cấp, xuất lại extension, nạp lại và kết nối lại native host.

```text
node scripts/profile-backup.cjs create --data-dir ABS_STATE_DIR --output ABS_NEW_BACKUP --app-version 0.15.0
node scripts/profile-backup.cjs restore --snapshot ABS_BACKUP --output ABS_NEW_STATE_DIR --max-schema 8
```

Snapshot sao chép toàn bộ **download-state directory**, gồm journal, preferences, partial HTTP và cache media; kiểm tra từng SHA256, danh sách file và nguồn không đổi trước khi ghi marker hoàn tất. Từ chối bridge còn mở, tác vụ đang tải/quét, symlink, schema lạ và đích đã tồn tại. Không phải snapshot của toàn bộ Electron userData: không chứa đăng ký/native host trình duyệt, credentials trong RAM hoặc các tệp tải hoàn tất nằm ngoài state. Backup có dữ liệu riêng tư của download/cache; giữ trong thư mục cá nhân, ví dụ `.tmp`, không đưa lên GitHub/source ZIP.

Khôi phục tạo **state directory mới**; không ghi đè profile hiện có hoặc file đã tải. Dùng `FLOWDM_DATA_DIR=ABS_NEW_STATE_DIR` để kiểm tra bản khôi phục trước khi chuyển sang dùng. Windows PowerShell: đặt `$env:FLOWDM_DATA_DIR='C:\...\restored-state'` rồi chạy binary; Linux shell: `FLOWDM_DATA_DIR=/.../restored-state ./flowdm`. Cần kết nối lại native host nếu đổi state directory; proxy/tài khoản FTP/phiên browser phải cấp lại theo chính sách RAM-only.

Snapshot thiếu `complete.json` hoặc thư mục còn `.flowdm-restore-incomplete` chưa sẵn sàng để mở. Giữ nguyên dữ liệu gốc. Khi quay lại phiên bản cũ, khôi phục **snapshot trước nâng cấp** sang thư mục mới và mở bằng đúng bản đã tạo snapshot. Dù có cùng schema v8, các thiết lập mới hoặc hành động thoát có thể không được bản cũ chấp nhận. Kiểm thử gián đoạn tiến trình không bao quát mọi trường hợp mất điện hoặc hỏng đĩa.

## Đóng gói và kiểm tra

```text
npm ci
npm run test:coverage
npm audit
npm run dist:win
npm run dist:installer
npm run dist:linux
node scripts/verify-package.cjs
npm run release:bundles
npm run release:verify-bundles
node scripts/hash-release.cjs
```

Build native Linux và test lại bằng `npm run test:native -- --platform linux` trên host Linux, với `FLOWDM_EXECUTABLE` trỏ đúng executable đã build. WSL2 có hướng dẫn ở [platform verification](PLATFORM_VERIFICATION.md). Không suy build thành runtime PASS. Build media Windows cần công cụ ghim đúng hash theo [MEDIA_TOOLS](MEDIA_TOOLS.md). Không đổi runtime sau build; nếu đổi phải build và kiểm thử lại.

Bundle chỉ lấy file **đã được Git theo dõi/stage**, theo allowlist mã nguồn/assets/docs/test scripts. Loại vendor, state/cache, `.tmp`, evidence logs, tệp video và binary media. Toàn bộ source app/build scripts vẫn có trong source ZIP; các video fixture tự sinh chỉ nằm trong Git repository, có lệnh tạo lại ở `tests/fixtures/video/README.md` và `tests/fixtures/dash/README.md` nếu muốn chạy tests từ source ZIP. Nên clone repository để có đủ fixture/evidence kiểm thử.

Mỗi entry ZIP được đối chiếu với nguồn; entry lạ, path traversal, trùng tên, byte khác hoặc dữ liệu mở rộng quá giới hạn bị từ chối trước ghi ra đĩa. `hash-release.cjs` xác minh hai ZIP rồi xuất SHA256SUMS cho gói cục bộ; checksum `source-SHA256SUMS` chỉ liệt kê source/extension ZIP dùng cho phát hành nguồn. Các checksum không thay thế chữ ký phát hành.

CI chỉ có `workflow_dispatch`, quyền contents:read, không chạy khi push/PR và không upload binary media. Chưa chạy hosted CI trong lượt này; các kết quả công bố là chạy cục bộ Windows/WSL2. macOS/Gatekeeper vẫn chưa kiểm thử.
