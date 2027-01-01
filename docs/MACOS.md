# Chạy FlowDM 0.17 trên macOS

Dùng một thư mục mới trên máy Mac, trong phiên desktop của tài khoản thường. Không chạy bằng root. Trên Mac mini M4, `node -p process.arch` phải trả về `arm64`. Lệnh kiểm thử từ chối Rosetta để tránh ghi nhầm kết quả x64.

## Chạy bằng Codex ngay trên Mac mini

Mở một cuộc trò chuyện trong thư mục làm việc trên Mac. Có thể dùng nguyên yêu cầu sau.

> Clone https://github.com/binhhieutu/FlowDM.git nhánh `feat/flowdm-0.17` vào thư mục mới. Làm theo `docs/MACOS.md`, xác nhận chip M4 và Node ARM64, chạy `npm run test:mac` rồi thử xuất dự án Safari nếu có Xcode. Giữ nguyên Gatekeeper. Báo mã commit, CPU, kết quả từng nhóm trong host.json và summary.json cùng lỗi nếu có. Không đẩy mã hoặc phát hành.

Nếu máy đã có bản sao của nhánh, dùng thư mục mới để tách dữ liệu thử nghiệm. Không cần bật SSH khi chạy ngay trên Mac.

## Chuẩn bị và kiểm tra

Cần Git, Node.js 22 trở lên, npm, ffmpeg, ffprobe, yt-dlp, aria2c. Trên máy có Homebrew, các công thức tương ứng là `node`, `ffmpeg`, `yt-dlp`, `aria2`. Khi mở từ Finder, app tìm thêm công cụ trong `/opt/homebrew/bin` và `/usr/local/bin`. Cần kết nối mạng khi lấy phụ thuộc và Chromium thử nghiệm.

```sh
git clone --branch feat/flowdm-0.17 --single-branch https://github.com/binhhieutu/FlowDM.git FlowDM-017-mac
cd FlowDM-017-mac
npm ci
npx playwright install chromium
npm run test:mac
```

Lệnh dựng FlowDM.app theo kiến trúc hiện tại, kiểm tra chữ ký cục bộ, khai báo URL và Gatekeeper, sau đó mở bản đóng gói trong Electron. Bộ thử dùng thư mục riêng, máy chủ nội bộ và Chromium thử nghiệm. Đăng ký cầu nối Chromium được kiểm tra và khôi phục khi kết thúc. Tránh đóng cưỡng bức lúc đang thử.

- Apple silicon lưu báo cáo ở `test-results/native-darwin-arm64/`. Gói ứng dụng nằm ở `dist/mac-arm64/FlowDM.app`.
- Intel lưu báo cáo ở `test-results/native-darwin-x64/`. Gói ứng dụng nằm ở `dist/mac/FlowDM.app`.
- `host.json` ghi CPU, phiên bản macOS, Node.js, Git, chữ ký cục bộ và kết quả Gatekeeper. `summary.json` ghi mã băm và trạng thái từng nhóm. Đối chiếu thời gian, phiên bản và mã commit trước khi sử dụng kết quả. Nếu dừng khi dựng, xem lỗi của lệnh ngay trong Terminal.
- Kiểm tra ad-hoc chỉ xác nhận tính toàn vẹn của bản dựng thử. Chưa ký bằng Developer ID hoặc công chứng. Không tắt Gatekeeper. Chỉ chia sẻ hai báo cáo JSON sau khi kiểm tra nội dung, không đưa hồ sơ cá nhân, lịch sử tải hay thông tin phiên lên GitHub.

## Xác minh thủ công tại máy

1. Mở bản thử từ Finder, kiểm tra công cụ media và tiếng Việt. Vào **Giao diện**, thử đổi ngôn ngữ, nhập `assets/theme-ocean.json`, bật cửa sổ nổi rồi kéo vào một URL công khai. Hủy trong hộp xem trước và xác nhận không có lượt tải mới.
2. Thử một đường dẫn riêng của ứng dụng bằng `open -a "$PWD/dist/mac-arm64/FlowDM.app" 'flowdm://add?url=https%3A%2F%2Fexample.org%2Ffile.zip'`. Hộp thoại phải hiện đúng URL và chờ xác nhận. Với Intel, thay `mac-arm64` bằng `mac`.
3. Với video được phép tải, thử tạm dừng, thoát hẳn bằng Cmd+Q, mở lại và xác nhận phần đã lưu trước khi tiếp tục. Bộ thử tự động đã có HTTP, HLS và DASH nội bộ. YouTube công khai được kiểm tra riêng.

## Safari

Với Xcode đầy đủ, chạy lệnh sau trong thư mục dự án. Thư mục đích phải chưa tồn tại.

```sh
node scripts/export-safari.cjs --output .tmp/safari-m4 --xcode
```

Công cụ tạo bản sao độc lập của tiện ích và dự án Xcode theo [hướng dẫn đóng gói của Apple](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari). Nếu không có Xcode, bỏ `--xcode` để xuất riêng mã nguồn. Tiện ích thử nghiệm chỉ đọc tab hiện tại khi người dùng bấm, hoặc nhận địa chỉ dán vào. Từ chối thông tin đăng nhập và chuỗi truy vấn. Xác nhận mở bằng FlowDM để xem trước. Chưa có bản đã ký để cài qua cửa hàng và chưa xác nhận trên Safari thật.

Xem [bảng tính năng](IDM_PARITY.md) và [báo cáo từng môi trường](VERIFICATION_V17.md).
