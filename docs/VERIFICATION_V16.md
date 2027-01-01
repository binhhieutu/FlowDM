# Kiểm thử FlowDM 0.16.0

Ngày 01/01/2027 theo đồng hồ máy phát triển. Đây là các bản dựng cục bộ x64. Xem [phạm vi đối chiếu với IDM](IDM_PARITY.md) và [quy trình nâng cấp](RELEASE.md).

## Kết quả có thể kiểm tra lại

| Môi trường | Kết quả |
| --- | --- |
| Windows, Node và Electron | 566/572 ca lõi đạt, 6 ca POSIX bỏ qua. Bộ đo bao gồm 16 ca Electron chạy thành công. Độ phủ dòng và câu lệnh 94,88%, nhánh 86,33%, hàm 90,67%. |
| Linux x64, Ubuntu trong WSL2 | 562/572 ca lõi đạt, bỏ qua 10 ca dành cho Windows. Dùng Node 22.24.0 với dependency cài sạch. |
| Gói tar.gz Linux | 6 nhóm đạt gồm kiểm tra nội dung gói, 15 ca nền tảng, sandbox, HTTP, HLS/DASH và Chromium. Thêm 9 ca ứng dụng đạt, bỏ qua truy vấn GitHub trực tiếp đã chạy trên Windows. [Báo cáo native](evidence/v0.16/native-linux.json). |
| Ứng dụng Windows đã đóng gói | Chạy lại 58 ca theo hai nhóm bằng Playwright và Electron có sandbox. 49 đạt, 9 bỏ qua theo điều kiện, 0 lỗi, 0 hủy. Kiểm thử YouTube trực tiếp và qua hai proxy chạy riêng. [Số ca, bằng chứng chạy lại và danh sách bỏ qua](evidence/v0.16/summary.json). |
| Windows portable | Tải tệp HTTP 2 MiB, tạm dừng, đóng, mở, tiếp tục, so nội dung và kiểm tra các công cụ media đi kèm. |
| Đối chiếu gói | [97 tệp ứng dụng và 17 tệp basic-ftp 6.2.8 mỗi nền tảng](evidence/v0.16/package-verification.json). ASAR trong NSIS, bản Windows đã bung và Linux cùng SHA-256. 7-Zip kiểm tra 84 tệp trong payload. Cảnh báo phần dữ liệu sau 7z là phần bao của chương trình cài đặt. Chưa cài/gỡ lên máy thật. |
| Phụ thuộc | `npm ls --all` thành công. `npm audit` không báo lỗ hổng đã biết tại thời điểm kiểm tra. |

## Các luồng thực tế

- **Trình duyệt**. Tiện ích Chromium bắt HTTP, chuyển video/HLS, chọn link trang và kiểm tra bộ lọc. Firefox 149.0.2 dùng bản sao executable, profile tạm và add-on chưa ký để tránh tranh chấp với phần mềm quản lý tải đang cài. Đã thử app không hoạt động, hủy lượt tải gốc sau khi nhận ACK, đổi phiên, đóng/mở FlowDM, cấp lại cookie và tiếp tục HTTP 2 MiB cùng HLS 47.188 byte. Không phát lại phần đã lưu. Không thử trên profile dùng hằng ngày.
- **HTTP và tốc độ**. Thử thay 1 → 4 → 1 kết nối, chia lại vùng chậm, khôi phục sau khi tiến trình bị dừng đột ngột. Tải 1 MiB với giới hạn 1 KiB/s trong 18 giây rồi gỡ giới hạn qua giao diện. So toàn bộ byte với dữ liệu ban đầu, chỉ có một yêu cầu kiểm tra và một yêu cầu tải. Thử biên hạn mức bằng đồng hồ mô phỏng.
- **Media**. Chạy server cục bộ phục vụ video kiểm thử, thay đổi số kết nối, đóng và mở lại, kiểm tra dữ liệu HLS/DASH bằng FFmpeg. Tải video YouTube công khai 19,064 giây, chọn mức 4 kết nối. Tệp 635.506 byte gồm H.264 và AAC, giải mã trọn tệp, SHA-256 `8ebc80ff00a9f3a81108294b9a88454f383d579adb45bd6bb15aa6cfa28608d1`. Đây là giới hạn cấu hình, số kết nối thực phụ thuộc nguồn.
- **YouTube qua proxy**. Chạy trên bản đóng gói bằng hai máy chủ proxy thử nghiệm cục bộ có xác thực. [HTTP CONNECT](evidence/v0.16/youtube-http-N4.json) và [SOCKS5](evidence/v0.16/youtube-socks5-N4.json) đều ghi nhận 1 kết nối YouTube và 7 kết nối CDN trong suốt lượt thử. Đây là tổng số kết nối, không phải số đồng thời. SOCKS5 nhận tên miền để phân giải từ xa. Cả hai tệp đều trùng SHA-256 với lần tải trực tiếp và được giải mã trọn vẹn. Lần thử này dùng video công khai khác nguồn từng trả HTTP 401.
- **Thư viện và lịch**. Chọn nhiều, tải sau, đổi thuộc tính, xuất liên kết, phát hiện tệp bị sửa, áp dụng giới hạn theo host, nhận URL qua phiên thứ hai, đưa về khay và khôi phục. Quét lại theo lịch sau khi mở ứng dụng, chờ người dùng chọn link mới, đọc ngoại tuyến qua liên kết nội bộ mà không gửi yêu cầu mạng. Duyệt FTP và tải tệp tên Unicode.
- **Hành động cuối hàng đợi**. Thử hủy, tải lại cửa sổ và mô phỏng mất phản hồi trước khi hàng đợi hoàn tất. Thử thoát thật sau khoảng 60 giây. Thử thời gian chờ và lệnh nguồn bằng bộ giả lập. Không cho máy ngủ hoặc tắt máy thực.
- **Cập nhật**. Truy vấn API GitHub Releases thật trả về chưa tìm thấy bản phát hành. Đã thử giới hạn kiểm tra hằng tuần, không chuyển sang đường trực tiếp khi cấu hình proxy và thông báo trên desktop. Dùng hai binary 0.15 và 0.16 với snapshot riêng để kiểm tra nâng cấp, phục hồi và tiếp tục đúng byte.

## Lỗi đã gặp và phạm vi còn mở

- Thao tác xem trước quá nhanh từng làm mất đích lưu và danh sách hàng đợi. Đã tách vòng đời hộp thoại và nội dung, chặn gửi trong khi nạp. Ca hồi quy tạo phản hồi muộn có kiểm soát thay cho giả định dựa vào độ trễ 200 ms.
- Khi chạy nhiều tác vụ kiểm thử và đóng gói đồng thời, một lượt thử dừng tiến trình trên Windows gặp ngoại lệ Electron trong TCP (`ERR_OUT_OF_RANGE`). Chưa xác định được nguyên nhân. Ba lần chạy riêng và lần chạy lại cùng nhóm trên đúng bản đóng gói đều qua. Không bỏ qua ngoại lệ trong mã ứng dụng.
- WSL2 từng hết thời gian khi khởi động lại dự án quét và chụp cửa sổ ẩn. Cho hiện cửa sổ đọc của ca kiểm thử rồi chạy lại riêng và trên gói tar cuối, cả hai đều đạt.
- Giao diện giữ kích thước chữ gọn của bản đã duyệt. Kiểm tra tĩnh còn cảnh báo chữ nhỏ và độ tương phản. Số đếm trong bộ lọc đang chọn có tỷ lệ khoảng 4,1:1 trên nền sáng. Chưa xác nhận đạt WCAG AA toàn bộ.
- Chưa xác minh macOS, Linux desktop ngoài WSL2, Windows FAT/exFAT trên ổ thật, NSIS trên máy sạch, chữ ký phát hành, mọi đường proxy hoặc mọi định dạng YouTube. Bộ thử video Internet lần này kiểm tra tải công khai trực tiếp và qua proxy cục bộ. Các ca có điều kiện yêu cầu URL hay môi trường khác được ghi riêng.

## Cách chạy lại

Dùng checkout có fixture, Node.js 22 trở lên, desktop có sandbox, FFmpeg và công cụ media tương ứng. Xem [phát hành](RELEASE.md) về đóng gói và dữ liệu. Không dùng profile cá nhân cho kiểm thử.

```sh
npm ci
npm run test:coverage
npm audit
node scripts/verify-package.cjs
node --test --test-concurrency=1 tests/e2e/*.test.cjs
node scripts/smoke-portable.cjs
```

Đặt `FLOWDM_EXECUTABLE` trỏ vào executable đã giải nén và `FLOWDM_OLD_EXECUTABLE` vào bản trước. Để thử trình duyệt, cấu hình `FLOWDM_BROWSER_EXECUTABLE`, `FLOWDM_FIREFOX_EXECUTABLE` và `FLOWDM_GECKODRIVER`. Dùng `FLOWDM_LIVE_RELEASE_CHECK=1` cho truy vấn GitHub thật. Với video công khai được phép tải, cấu hình `FLOWDM_LIVE_YOUTUBE`, `FLOWDM_LIVE_EXPECTED_SECONDS` và `FLOWDM_LIVE_CONNECTIONS`, rồi chạy `node --test --test-name-pattern="public YouTube" tests/e2e/media-live.test.cjs`. Lặp lại với `FLOWDM_LIVE_PROXY=http` và `FLOWDM_LIVE_PROXY=socks5` để kiểm tra proxy có xác thực, tên miền đích, SHA-256 và giải mã. Trên Linux, chạy `node scripts/test-native.cjs --platform linux` sau khi bung tar.

[Thư viện Windows](evidence/v0.16/desktop-v16.png) · [Giao diện tối](evidence/v0.16/dark.png) · [Bộ lọc trình duyệt](evidence/v0.16/browser-v16-popup.png) · [Đồng bộ tệp](evidence/v0.16/file-sync.png) · [Bản đọc](evidence/v0.16/offline-reader.png) · [Kiểm tra bản mới](evidence/v0.16/release-check-live.png) · [Linux WSL2](evidence/v0.16/platform-linux-x64.png)
