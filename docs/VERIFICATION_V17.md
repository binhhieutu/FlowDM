# FlowDM 0.17.0 · Kiểm thử ngày 01/01/2027

[Bảy nhóm chức năng và giới hạn](IDM_PARITY.md) · [Cách chạy trên Mac mini](MACOS.md) · [Số liệu đã lọc](evidence/v0.17/summary.json)

Nhánh `feat/flowdm-0.17` chỉ công bố mã nguồn và kết quả thử nghiệm. Chưa phát hành trình cài đặt hoặc bản cập nhật. Mã ứng dụng giữ nguyên giữa [lượt kiểm tra 4130f14](https://github.com/binhhieutu/FlowDM/actions/runs/53136558858) và [lượt kiểm tra b0d5eb0](https://github.com/binhhieutu/FlowDM/actions/runs/53137574510). Lượt sau cập nhật cách chờ thao tác trong ba bài thử.

## macOS và Linux

| Máy chạy trên GitHub Actions | Kết quả ứng dụng | Kiểm tra bổ sung |
| --- | --- | --- |
| [macOS 15.8.3, Apple M1 ảo](https://github.com/binhhieutu/FlowDM/actions/runs/53137574510/job/164547804796) | 8/8 nhóm đạt | Chữ ký ad-hoc hợp lệ. Gatekeeper từ chối |
| [macOS 15.8.3, Intel i7-8700B](https://github.com/binhhieutu/FlowDM/actions/runs/53137574510/job/164547804740) | 8/8 nhóm đạt | Chữ ký ad-hoc hợp lệ. Gatekeeper từ chối |
| [Ubuntu 24.04 x64](https://github.com/binhhieutu/FlowDM/actions/runs/53137574510/job/164547804752) | 8/8 nhóm đạt | GUI qua Xvfb, sandbox bật |
| [Ubuntu 24.04 ARM64](https://github.com/binhhieutu/FlowDM/actions/runs/53137574510/job/164547804853) | 8/8 nhóm đạt | GUI qua Xvfb, sandbox bật |

Mỗi máy kiểm tra nội dung gói ASAR và chạy 29 ca đạt. Một ca YouTube trực tuyến yêu cầu bật riêng được bỏ qua. Tám nhóm gồm tính toàn vẹn gói, công cụ và đăng ký theo hệ điều hành, sandbox, tiếp tục HTTP, tiếp tục HLS/DASH, bắt liên kết Chromium, tùy chọn desktop và truyền tệp. Nhóm cuối kiểm tra FTP/FTPS, RTSP, hạn mức, lưu trang và cập nhật thử nghiệm.

Cả hai máy Mac chạy FlowDM.app, kiểm tra sự kiện mở `flowdm://add` qua `/usr/bin/open` và dừng ở hộp xác nhận. Lệnh `codesign --verify --deep --strict` thành công. Kết quả đánh giá phân phối bằng `spctl` được ghi riêng. Chưa ký Developer ID hay công chứng. Không tắt Gatekeeper.

Đã tạo dự án Xcode từ tiện ích Safari. Bài thử popup dùng Chromium với API tab mô phỏng. **Còn thiếu thử trên trình duyệt Safari thật và Mac mini M4 cá nhân.** Hai báo cáo cần giữ ở máy M4 là `host.json` và `summary.json` trong `test-results/native-darwin-arm64/`.

Trên WSL2 x64 với WSLg, gói Linux giải nén từ tar.gz đạt 8/8 nhóm. Tám ca bổ sung đạt về nhập hàng loạt, lọc link, đồng bộ, duyệt FTP, lịch quét trang, thư viện, đọc ngoại tuyến và thiết lập cập nhật. Đã bỏ qua truy vấn GitHub trực tuyến ở lượt WSL này.

## Windows

- [Windows Server 2025 trên CI](https://github.com/binhhieutu/FlowDM/actions/runs/53137574510/job/164547804813) cài và gỡ NSIS theo người dùng, kiểm tra giao thức URL và ASAR. Ghi tệp Unicode và giữ tệp đã tồn tại trên hai đĩa ảo định dạng FAT32 và exFAT, kiểm tra trần dung lượng FAT32. Chưa thử USB vật lý.
- Windows x64 cục bộ đạt 626 ca đơn vị và tích hợp, 6 ca bỏ qua. Độ phủ dòng 95,39%, nhánh 86,68%, hàm 91,97%. Bộ đo độ phủ chạy thêm 21 ca giao diện thành công. `npm audit` báo 0 lỗ hổng trong cây phụ thuộc tại thời điểm kiểm tra.
- Bản đóng gói đạt 55 ca đầu cuối trong bốn nhóm, 9 ca tùy chọn hoặc theo môi trường được bỏ qua. Tính theo lần chạy cuối của từng nhóm. Các lượt kiểm tra video trực tuyến riêng dưới đây không cộng vào 55 ca.
- Kiểm tra 115 tệp ứng dụng và 17 tệp của basic-ftp 6.2.8. Hai gói Windows và Linux cục bộ có cùng SHA-256 của ASAR `c3cec7092402abcdfc8ccad235e7f77ce03ce46578886673516d108bf2ab38a6`. Portable giữ tiến độ qua đóng và mở lại, hoàn tất 2.097.152 byte và tìm được các công cụ media.
- Thử nâng từ 0.16.0, tiếp tục tác vụ, khôi phục bản sao cũ vào thư mục mới rồi tải xong tệp 2 MiB, giữ nguyên hồ sơ mới. Kiểm thử hành động nguồn điện dùng bộ giả lập sau đếm ngược, không tắt máy.

## Tải và phục hồi

Máy chủ cục bộ cung cấp HTTP và video HLS/DASH thật. Bản đóng gói Windows tạm dừng, đóng ứng dụng, mở lại và tiếp tục. Các giá trị sau lấy từ một lượt chạy. Thời điểm tạm dừng có thể thay đổi giữa các máy.

| Loại | Byte lúc dừng | Byte khi mở lại | Kết quả |
| --- | ---: | ---: | --- |
| HTTP | 114.688 | 114.688 | GET tiếp từ byte 114.688, đủ 3.145.728 byte |
| HLS | 15.416 | 15.416 | Tận dụng 1 phần đã lưu, giải mã toàn bộ |
| DASH | 9.722 | 9.722 | Tận dụng 2 phần đã lưu, giải mã toàn bộ |

Với HTTP, HLS và DASH, đã đổi số kết nối 1 → 4 → 1 trong lúc tải. Máy chủ HTTP ghi nhận tối đa 4 kết nối. Chromium và Firefox thật thử cấp lại quyền phiên sau khi đổi cookie và mở lại ứng dụng. HTTP giữ 81.920 byte, HLS giữ 15.416 byte trên cả hai trình duyệt. Không yêu cầu lại phần đã hoàn tất.

Trên Internet, tải [Me at the zoo](https://www.youtube.com/watch?v=jNQXAC9IVRw) trên bản Windows lần lượt qua đường trực tiếp, HTTP CONNECT và SOCKS5 có xác thực. Mỗi proxy cục bộ ghi nhận 7 kết nối. Cả ba kết quả cùng SHA-256 `8ebc80ff00a9f3a81108294b9a88454f383d579adb45bd6bb15aa6cfa28608d1`, 635.506 byte, 19,063583 giây, H.264 320×240 và AAC. FFmpeg giải mã toàn bộ. Bộ đếm hạn mức ghi 674.384 byte mỗi lần trước khi ghép.

Đã chọn 4 kết nối. Khi bật hạn mức, bộ tải DASH/YouTube xử lý từng đoạn tuần tự để kiểm soát ngân sách. Lượt này không đo tăng tốc YouTube hoặc thử lại thao tác mở lại với video dài trên Internet.

## Các lỗi đã xử lý khi thử

- Giảm độ dài đường dẫn socket trên Unix, xử lý đường dẫn chuẩn của macOS, sửa cách ghi tệp trên FAT và giữ sandbox trong môi trường thử Linux.
- Giới hạn dữ liệu video khi nguồn không báo trước độ dài. Kiểm tra cả tổng nhiều khối nhận liên tiếp và số byte còn lại của hạn mức.
- Một số bài thử đọc trạng thái tạm dừng khi kết nối hoặc lần ghi cuối chưa kết thúc. Đã chờ kết nối đóng và đối chiếu nhật ký trước khi so byte sau mở lại. Kiểm thử FTP chọn rõ tệp cần lấy. Kiểm thử cửa sổ nổi chờ đồng thời thao tác bấm và sự kiện đóng.
