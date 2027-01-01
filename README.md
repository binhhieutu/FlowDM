# FlowDM 0.17

[Đối chiếu tính năng với IDM](docs/IDM_PARITY.md) · [Kiểm thử bản 0.17](docs/VERIFICATION_V17.md) · [Sao lưu và nâng cấp](docs/RELEASE.md) · [Kho mã nguồn](https://github.com/binhhieutu/FlowDM)

FlowDM là ứng dụng quản lý tải xuống cho desktop. Có thư viện tệp, nhiều hàng đợi, lịch tải, tiện ích Chromium và Firefox, FTP/FTPS, HTTP(S), HLS/DASH và video YouTube công khai. Xem [giao diện đã duyệt](docs/VERIFICATION_V15.md) và [điều kiện phân phối công cụ media](docs/THIRD_PARTY_NOTICES.md).

## Dùng trên Windows

Mở `dist/FlowDM 0.17.0.exe` để dùng bản portable. Bản NSIS theo tài khoản Windows nằm tại `dist/FlowDM Setup 0.17.0.exe`. Hai gói x64 cục bộ chưa ký. Đối chiếu `dist/FlowDM-0.17.0-SHA256SUMS.txt` trước khi dùng. Windows không cần cài Node.js để chạy gói có sẵn. Bản này kèm yt-dlp, FFmpeg và aria2 đã kiểm tra mã băm.

Chọn **Thêm liên kết**, chọn thư mục, tên tệp và số kết nối, rồi tải ngay hoặc để sau. Nhấp phải một dòng để chỉnh thuộc tính, xem mã băm hoặc mở thư mục. Dùng Ctrl/Cmd và Shift để chọn nhiều dòng. Có thể kéo URL vào cửa sổ hoặc gọi `FlowDM.exe --add https://example.org/file.zip`. Tệp đã tải không tự chạy. Khi xuất TXT, mặc định bỏ liên kết có tham số truy vấn.

Trong **Giao diện**, bật cửa sổ thả nổi hoặc phím Ctrl/Cmd+Shift+F9 để lấy URL từ ứng dụng khác. Các URL chờ duyệt, không tự tải. Có tiếng Anh thử nghiệm và tùy chọn nhập [gói màu JSON](assets/theme-ocean.json) tối đa 4 KiB. Chọn màu chính đậm và màu chọn sáng.

Trong thư viện, có thể sắp xếp, đổi thứ tự hoặc độ rộng cột, chọn nút trên thanh công cụ và chuyển giao diện sáng, tối hoặc theo hệ thống. Khay hệ thống, thông báo và theo dõi clipboard cần được bật trong thiết lập.

Khi đang tải HTTP, chọn tác vụ → **Kết nối tối đa** → **Áp dụng kết nối** để đổi N và giữ tiến độ. Worker rảnh tự chia phần còn thiếu; phần mới tối thiểu 256 KiB nên vùng nhỏ có thể dùng ít kết nối hơn mức chọn. Chi tiết phân biệt số kết nối đang chạy với số vùng dữ liệu. Giới hạn tốc độ tổng không bị reset khi đổi N. Máy chủ không hỗ trợ chia byte an toàn vẫn dùng một stream liên tục. HLS đổi số worker ngay trong lượt tải; khi giảm N sẽ chờ request đang chạy đạt mức mới. DASH/YouTube native fragment đủ điều kiện sẽ tạm dừng, chờ child kết thúc/lưu checkpoint rồi tiếp tục cùng tác vụ với N mới. HTTP fallback và pha không thể xác minh checkpoint an toàn sẽ khóa thao tác đổi N khi đang chạy.

Tải tệp trực tiếp nhiều kết nối và resume giữ byte cần server hỗ trợ Range và strong ETag phù hợp. Khi phần dở không thể xác minh cùng phiên bản hoặc cache mất/hỏng/dư bytes, ứng dụng giữ tiến độ và báo lỗi; không tự tải lại toàn bộ. HLS dùng tối đa số worker đã chọn, giữ một cửa sổ trượt hữu hạn và ghép các đoạn đúng thứ tự qua tệp tạm trên đĩa; không giữ toàn bộ video trong RAM. DASH dùng tải fragment native của yt-dlp với cùng giới hạn kết nối. HLS/DASH/YouTube dùng checkpoint để giữ các đoạn đã hoàn tất qua tạm dừng, đóng bình thường và mở lại ứng dụng. Khi tiếp tục, HLS dựng lại tệp ghép từ các đoạn đã kiểm tra trên đĩa; DASH/YouTube dùng trạng thái fragment native đã đối chiếu. Chỉ đoạn đang dở có thể phải tải lại. Hủy xóa dữ liệu tạm; xóa lịch sử không xóa tệp đã hoàn tất.

Nếu link hết hạn: **Tạm dừng → Cập nhật liên kết → dán link mới → Kiểm tra và cập nhật → Tiếp tục**. Tác vụ giữ ID, vị trí lưu và tiến độ qua mở lại app. Link mới phải cùng origin; HTTP cần strong ETag/kích thước/range phù hợp, HLS cần đúng manifest và resource identity, DASH cần đúng MPD và final origin/path, YouTube cần cùng video/format. Link CDN khác origin, manifest thay đổi hoặc credentials đã mất sẽ bị từ chối. Checkpoint DASH 0.5 thiếu thông tin resource base vẫn giữ bytes nhưng không thể resume/refresh an toàn trong 0.6; tạo tác vụ mới nếu không đủ bằng chứng. HTTP fallback của yt-dlp thiếu validator vẫn giữ guard từ chối nối, chưa có byte-resume cho mọi định dạng.

Khi tải HTTP(S) trực tiếp, mở **Kết nối** → **Áp dụng tốc độ** để đổi KiB/s trong khi chạy. Số 0 bỏ giới hạn riêng, vẫn tuân theo giới hạn chung và hàng đợi. Trong **Thiết lập**, chọn số lượt đồng thời, quy tắc theo host, tốc độ tổng và hạn mức dữ liệu tính bằng MiB mỗi 1–168 giờ. Khi đạt hạn mức, tác vụ chờ kỳ tiếp theo. Có mức chung và các mức riêng cho HTTP, FTP, HLS, DASH/YouTube. Bộ đếm tính dữ liệu tệp đã tiếp nhận. Khi bật hạn mức áp dụng cho DASH/YouTube, mỗi lượt tải lần lượt từng đoạn. Dùng **Tạo hàng đợi** để đặt thời gian theo thứ, múi giờ, tốc độ và số lượt tải. Giờ kết thúc sớm hơn giờ bắt đầu nghĩa là qua đêm.

Lịch của hàng đợi chỉ tiếp tục các lượt còn chờ. Tác vụ do bạn tạm dừng sẽ chờ bạn cho chạy lại. Để lưu các phiên bản mới của tệp đã tải, chọn **Hàng đợi → Đồng bộ tệp định kỳ**. Chọn một URL HTTP(S) trực tiếp không có tham số hoặc chuyển hướng. Tối đa 32 lịch kiểm tra mỗi 5–10.080 phút. Máy chủ cần cung cấp kích thước và ETag mạnh hoặc Last-Modified hợp lệ. Tệp mới được lưu riêng. Các lịch cần máy và FlowDM đang chạy.

Sau khi hàng đợi hoàn tất thành công, có thể thông báo, thoát FlowDM, ngủ hoặc tắt máy. Mặc định không làm gì. Ba hành động ảnh hưởng phiên chờ ứng dụng rảnh và đếm ngược tối thiểu 60 giây. Nhấn **Hủy** để giữ phiên. Cửa sổ bị ẩn, thu nhỏ, tải lại hoặc mất phản hồi sẽ hủy đếm ngược. Không phát lại hành động sau khi mở lại.

## Dùng trên Linux x64 / WSL2

Giải nén `dist/flowdm-0.17.0.tar.gz` vào thư mục mới, cấp quyền chạy nếu cần và mở `./flowdm` trong phiên desktop của người dùng. Cài FFmpeg, yt-dlp và aria2 trên PATH để dùng các tính năng media tương ứng. [Hướng dẫn môi trường](docs/PLATFORM_VERIFICATION.md). Đã chạy GUI trên Ubuntu x64 và ARM64 qua GitHub Actions. Linux tar.gz nhận URL qua `./flowdm --add https://example.org/file.zip`.

## Dùng trên macOS

Dùng Node.js từ 22 đúng kiến trúc, FFmpeg, ffprobe, yt-dlp và aria2c. Trong bản sao riêng của kho mã, chạy `npm ci`, `npx playwright install chromium` rồi `npm run test:mac`. Xem [hướng dẫn Mac mini và Safari](docs/MACOS.md). Bản thử có chữ ký cục bộ ad-hoc, chưa có Developer ID hay notarization.

## Thiết lập tải xuống

Có thể phân loại theo đuôi tệp, MIME và tên máy chủ. Thư mục chọn rõ ràng được ưu tiên. Nếu bật quét sau tải, cấu hình chương trình quét và tham số riêng. Khi quét lỗi, tệp được giữ ở nhóm cần xử lý và có thể quét lại. Mã trả về thành công của chương trình quét không bảo đảm tệp an toàn.

Proxy HTTP/CONNECT Basic hoặc SOCKS5 USER/PASS với phân giải DNS từ xa. Dừng hoạt động trước khi đổi proxy. Sau khi thoát, nhập lại thông tin phiên hoặc chủ động cho phép kết nối trực tiếp. Bản 0.17 đã thử tải một video YouTube công khai khi bật hạn mức qua HTTP CONNECT và SOCKS5 có xác thực trên máy thử. Hai tệp đều trùng SHA-256 với bản tải trực tiếp. Máy chủ khác vẫn có thể từ chối truy cập.

Trong hộp thêm URL, nhập FTP hoặc FTPS, điền tài khoản riêng rồi duyệt thư mục và chọn tệp. FTP/FTPS explicit mặc định cổng 21, `ftps+implicit://` mặc định cổng 990. Cả hai chế độ TLS đều kiểm tra chứng thư. Passive dùng trực tiếp hoặc qua HTTP CONNECT và SOCKS5. Active chỉ kết nối trực tiếp. FTP thường truyền không mã hóa. Khả năng tiếp tục phụ thuộc REST, SIZE, MDTM và cùng tài khoản. Thông tin đăng nhập FTP, HTTP Basic và proxy chỉ giữ trong bộ nhớ.

Chọn **Thêm liên kết → Ghi video RTSP…** cho nguồn RTSP/TCP công khai, không có tài khoản hoặc tham số. Bản thử ghi một luồng hình vào MKV trong 1–600 giây, tối đa 512 MiB, ngoài hàng đợi. Dừng ghi bằng nút hủy. Không ghi khi có proxy, giới hạn tốc độ tổng, hạn mức hoặc quét tự động.

FlowDM ưu tiên hard link để giữ tệp đích khỏi bị ghi đè. Trên Windows, khi ổ FAT/exFAT cục bộ thiếu hard link, ứng dụng có đường di chuyển cùng thư mục không thay thế tệp cũ. Đã kiểm tra trên hai đĩa ảo mới định dạng FAT32 và exFAT trong Windows CI.

## Nhập hàng loạt và lấy link

**Nhập link hàng loạt** nhận URL từng dòng, tệp UTF-8 TXT/LST/HTM/HTML/EF2 hoặc mẫu có dấu `*` như `https://example.org/part*.zip` với dãy `003` đến `007`, bước `2`. Bấm **Xem trước**, lọc và chọn link, hàng đợi, nơi lưu rồi tạo lượt tải. Tối đa 1.000 URL và 512 KiB dữ liệu nhập. HTML không thực thi. Từ popup trình duyệt có thể đưa các link trên trang sang màn hình này để duyệt. EF2 chỉ nhập URL HTTP(S), bỏ qua tiêu đề riêng tư và từ chối POST.

**Site Grabber** quét cùng nguồn, tối đa 2 cấp và 100 yêu cầu, có bộ lọc đuôi tệp và tùy chọn lấy link ảnh, video, âm thanh nhúng. **Dự án và lịch quét** lưu tối đa 16 dự án, chu kỳ 5–10.080 phút, nhập 0 để tắt. Link mới chờ chọn, không tự tải. Sau khi quét thủ công, dùng **Lưu bản đọc…** để lưu HTML ngoại tuyến có mục lục và liên kết nội bộ. Bản đọc giữ văn bản công khai, bỏ trang có query, dữ liệu riêng tư, biểu mẫu, ảnh và script. Dùng **Lưu trang web…** khi cần thêm ảnh, CSS đã lọc và liên kết giữa các trang đã thu thập. Có thể lưu JavaScript dưới dạng văn bản để đọc. Bản ngoại tuyến không chạy mã của trang.

## Kết nối trình duyệt

Với Firefox, chọn **Mozilla Firefox**, xuất thư mục riêng rồi nạp `manifest.json` bằng **Load Temporary Add-on** tại `about:debugging#/runtime/this-firefox`. ID được điền sẵn; nhấn **Kết nối**. Addon unsigned nạp tạm phải nạp lại khi đóng Firefox. [Hướng dẫn trình duyệt](docs/BROWSER.md) mô tả các bước cho từng browser.

**Nâng cấp 0.17** cần sao lưu dữ liệu khi đã đóng ứng dụng, xuất lại tiện ích, nạp lại và kết nối lại native host. Popup có quy tắc nhận hoặc bỏ qua theo đuôi tệp, tên máy chủ, kích thước tối thiểu và tạm dừng 5, 15 hoặc 60 phút. Dùng menu ngữ cảnh để tải ảnh.

**HTTP/HLS cần đăng nhập sau mở lại app:** tạm dừng tác vụ → **Kết nối lại từ trình duyệt** → mở trang đúng origin trong phiên đã đăng nhập → popup FlowDM bật quyền cho origin đó → **Tìm tác vụ cần kết nối lại** → **Kết nối lại** → về desktop nhấn **Tiếp tục**. Yêu cầu có hiệu lực 2 phút; headers/nonce chỉ nằm trong RAM. Giữ nguyên ID/byte/đoạn tải, không tự resume; nguồn thay đổi sẽ bị từ chối. Authenticated DASH/YouTube vẫn bị chặn bởi adapter.


1. Mở **Kết nối trình duyệt** trong FlowDM, chọn Chrome/Edge/Chromium phù hợp rồi nhấn **Mở thư mục tiện ích**.
2. Vào `chrome://extensions` hoặc `edge://extensions`, bật Developer mode, chọn **Load unpacked / Tải tiện ích đã giải nén** và chọn thư mục vừa xuất.
3. Sao chép ID 32 ký tự của tiện ích, dán vào FlowDM và nhấn **Kết nối**. Giữ ứng dụng đang mở.

Windows dùng runtime Electron/Node được sao chép vào vị trí ổn định dành cho native host; không cần Node.js ngoài. Đăng ký chỉ áp dụng cho tài khoản hiện tại. **Ngắt kết nối** hoàn lại đăng ký trước đó nếu mục đăng ký vẫn do FlowDM quản lý. Xem [hướng dẫn trình duyệt](docs/BROWSER.md).

Khi nâng cấp từ 0.3 hoặc bản cũ hơn, trường `connections` mới đã được thêm vào giao thức Native Messaging. Mở **Kết nối trình duyệt**, ngắt/kết nối lại native host, xuất lại thư mục tiện ích rồi nhấn **Reload / Tải lại** cho tiện ích unpacked trong `chrome://extensions` hoặc `edge://extensions`. Nếu bỏ qua bước này, bản tiện ích/host cũ có thể không chuyển đúng lựa chọn số kết nối. Khi nâng cấp từ 0.4 lên 0.5, cũng xuất lại tiện ích, Reload và kết nối lại native host để dùng đúng bundle mới.

Tự bắt tải HTTP(S) bật mặc định khi cài tiện ích và có thể tắt trong popup. Trình duyệt chỉ hủy lượt tải sau khi FlowDM kiểm tra truy cập, lưu tác vụ và trả xác nhận đúng ID. Cầu nối vắng mặt, lỗi truy cập/đăng nhập, phản hồi HTML không phù hợp hoặc hết thời gian chờ sẽ giữ/tiếp tục lượt tải trình duyệt. Timeout vẫn có thể tạo một tác vụ đến muộn; kiểm tra hàng đợi trước khi gửi lại.

Cookie, Authorization, Referer và User-Agent mặc định không được chuyển. Nếu cần đăng nhập, mở popup, chọn đúng tên miền của trang hoặc tài nguyên/CDN rồi bật quyền rõ ràng. Cookie được lấy theo URL với quyền tùy chọn; bearer token cần một yêu cầu mạng mới sau khi cấp quyền. Headers chỉ ở bộ nhớ và bị bỏ khi chuyển sang origin khác.

Tiện ích nhận diện video/audio/source động và các manifest mạng, kể cả player dùng blob. Nhấn **Tải video bằng FlowDM** cạnh media, nút YouTube trên trang, hoặc chọn mục trong popup; dán MPD/URL YouTube cũng tự nhận dạng loại phù hợp. Phát hiện media không tự tải mọi luồng. Hỗ trợ tệp trực tiếp, HLS VOD không mã hóa dạng MPEG-TS/fMP4, và DASH tĩnh không DRM có video/audio tách riêng để ghép MP4.

YouTube chỉ dành cho video công khai ở URL chuẩn `watch`, `shorts`, `youtu.be` hoặc bản mobile tương ứng. Mặc định ưu tiên video HLS native H.264 tối đa 1080p; aria2 tải phần âm thanh AAC/M4A qua HTTP và tải tệp HTTP thông thường khi phải dùng fallback, sau đó FFmpeg ghép MP4. Trong **Thêm liên kết**, dán DASH/YouTube rồi **Kiểm tra chất lượng / playlist** để chọn chính xác video/audio theo ID, codec và độ phân giải hoặc chọn chỉ âm thanh; dung lượng là ước lượng nếu nguồn cung cấp. 4K phụ thuộc định dạng công khai có sẵn; 0.8 đã kiểm chứng 4K bằng DASH do dự án tạo, nguồn YouTube thật đã kiểm chứng 1080p. Có thể chọn tối đa 8 phụ đề VTT/SRT thủ công/tự động; phụ đề được nhúng vào MKV. Video không phụ đề dùng MP4/WebM/MKV theo codec, audio-only giữ container tương thích. Khi định dạng đã chọn biến mất hoặc thay đổi không tương thích, ứng dụng từ chối thay vì tự chọn định dạng khác. URL playlist YouTube chuẩn cho xem trước tối đa 100 mục và chỉ tạo job cho mục đã chọn; lỗi một mục được báo riêng. Phép thử playlist công khai 0.8 đã kiểm chứng preview/chọn mục, submit đúng một job và giữ job qua pause/mở lại; chưa tải toàn batch. Không hỗ trợ DRM, live, video cần đăng nhập/age wall, PO token, plugin hoặc cơ chế vượt bảo vệ. DASH chỉ là tập con tĩnh: từ chối DRM, live, CDATA, tham chiếu namespace/remote, byte range và các manifest phức tạp ngoài parser hiện có. Checkpoint HLS pin SHA-256 của toàn bộ manifest media đã chọn; DASH pin bytes MPD; YouTube pin định dạng và cấu trúc HLS ổn định qua lần trích xuất mới. Khi nội dung/định dạng đổi, metadata thiếu hoặc cache hỏng, tác vụ báo lỗi và giữ cache để kiểm tra thay vì âm thầm tải lại toàn bộ hay ghép khác nội dung. Phần âm thanh HTTP không đủ validator an toàn có thể tải lại riêng, trong khi các fragment video đã hoàn tất vẫn được giữ. DASH/YouTube không gửi Cookie, Authorization, Referer hay User-Agent. Xem [phạm vi media](docs/media-report.md).

Nếu đang dùng IDM, tắt tích hợp IDM cho trình duyệt dùng FlowDM để tránh hai trình quản lý cùng bắt một tải. Kiểm thử thấy IDM vẫn can thiệp Chrome thường dù đã bỏ tiện ích IDM. Không cần thay đổi profile thật để thử bản này.

## Dữ liệu và tương thích

- `downloads.json` và dữ liệu tạm nằm ở `app.getPath('userData')/state`; đích mặc định là `Downloads/FlowDM`. Có thể đặt `FLOWDM_DATA_DIR` và `FLOWDM_DOWNLOAD_DIR` bằng đường dẫn tuyệt đối.
- URL, gồm signed query/token cần để resume, được lưu trong lịch sử. Không chia sẻ thư mục dữ liệu. Headers nhạy cảm không được lưu; HTTP/HLS cần đăng nhập có thể cấp lại phiên từ trình duyệt sau khi khởi động.
- Với phần âm thanh hoặc fallback HTTP qua aria2, URL media CDN có chữ ký do yt-dlp trích xuất xuất hiện trong command line của tiến trình con trong thời gian tiến trình chạy và có thể được tiến trình cùng tài khoản hoặc quyền cao hơn quan sát. FlowDM không sao chép URL đó vào journal, log, giao diện, lỗi, ảnh hoặc bằng chứng test.
- Journal v8 đọc được dữ liệu cũ v1–v8. Phiên bản cũ có thể không hiểu thiết lập và hành động hoàn tất mới. Khi quay lại, dùng bản sao lưu được tạo trước khi nâng cấp.
- Checkpoint nằm trong thư mục dữ liệu riêng của từng tác vụ (`resumePolicy: checkpoint`), gồm fragment và tệp trạng thái native. Metadata do FlowDM ghi không chứa browser headers hay signed URL CDN trích xuất; tệp native riêng có thể chứa thông tin URL nhạy cảm, nên không chia sẻ cache. Tạm dừng/đóng bình thường chờ worker và tiến trình con kết thúc, flush và lưu trạng thái; không bảo đảm phục hồi sau mọi kiểu mất điện, hỏng đĩa hoặc kill cưỡng bức.
- Giới hạn mặc định 100 GiB/tệp, ba lượt tải đồng thời, tối đa ba lượt/host; UI chọn 1/2/4/8/16 kết nối. Đây là mức trần theo lượt tải; tệp nhỏ, playlist ít đoạn hoặc server/CDN hạn chế Range có thể dùng ít kết nối hơn. Server không hỗ trợ Range dùng một luồng. Cần chỗ trống cho fragment được giữ, tệp ghép và tệp cuối. Engine ngoài giới hạn workspace ở tối đa ba lần giới hạn kích thước tác vụ; giới hạn này không thay thế kiểm tra dung lượng đĩa thực tế.
- Phạm vi hỗ trợ và các trường hợp chưa thử được ghi riêng trong [checklist tính năng](docs/IDM_PARITY.md).

## Sao lưu và cập nhật

**Cập nhật ứng dụng** kiểm tra GitHub Releases theo yêu cầu hoặc hằng tuần nếu bật. Bản 0.17 chưa có khóa phát hành, nên tùy chọn tải trước gói đã ký bị tắt. Ứng dụng không tự cài bản mới. HTTP 404 có nghĩa là chưa tìm thấy bản phát hành trong lần kiểm tra. Khi cấu hình proxy, ứng dụng không tự chuyển sang đường trực tiếp để kiểm tra. Đóng ứng dụng trước khi [sao lưu và khôi phục](docs/RELEASE.md).

## Chạy nguồn, build và kiểm thử

Cần Node.js 22+ và phiên desktop đồ họa:

```sh
npm ci
npm start
npm test
npm run test:coverage
npm run test:e2e
```

Đóng gói bằng `npm run dist:win`, `npm run dist:installer`, `npm run dist:linux` hoặc `npm run dist:mac`. Chạy kiểm thử native đúng hệ điều hành với sandbox được bật. Xem [phạm vi kiểm thử](docs/VERIFICATION_V17.md).

Source ZIP không kèm `vendor/media-tools` hay tệp video thử nghiệm. Hãy dùng bản clone Git khi chạy các bài thử media hoặc `npm run test:mac`. Khi chuẩn bị bản Windows từ nguồn, dùng lệnh rõ ràng `node scripts/prepare-media-tools.cjs "C:\đường-dẫn\ffmpeg.exe"`; script chỉ chấp nhận FFmpeg 8.1 full build Gyan đúng hash và tải yt-dlp/aria2 đã ghim phiên bản/hash. Linux/macOS cần tự cài `yt-dlp`, `ffmpeg` và `aria2c` trên `PATH`; có thể dùng biến đường dẫn tuyệt đối `FLOWDM_YTDLP`, `FLOWDM_FFMPEG` và `FLOWDM_ARIA2C` khi chạy từ nguồn.

E2E 0.12 đã chạy Windows với Chromium156, Firefox149.0.2 và Electron; HTTP/HLS có cookie phiên được kiểm tra qua pause/mở lại/rebind/resume. Firefox dùng ACK-before-cancel, Chromium giữ pause-before-ACK; khi ACK muộn vẫn có thể tạo lượt trùng. Các kiểm thử cũ dùng Chrome for Testing156 và Electron, kiểm tra tự bắt tải, tắt bắt tải, host vắng mặt, đăng nhập khi chưa/có consent, nút media chống click giả, byte tệp trực tiếp/HLS TS/fMP4 và giải mã bằng FFmpeg. Profile thử dùng bản Chromium được đổi tên để tránh hook IDM; IDM và profile thật của chủ máy không bị chỉnh sửa. Bản sao tiện ích thử được cấp sẵn API cookies tùy chọn để tránh hộp quyền tự động, còn consent theo origin của sản phẩm vẫn được kiểm tra bật/tắt.

Có thể cấu hình E2E bằng `FLOWDM_BROWSER_EXECUTABLE`, `FLOWDM_FFMPEG` và `FLOWDM_EXECUTABLE`; FFmpeg trong biến này dùng xác minh fixture media. Bằng chứng lịch sử 0.4: kiểm thử nguồn trên Windows đã tải Big Buck Bunny công khai từ YouTube ở N=4 trong 21,258 giây; toàn bộ E2E gồm xác minh hoàn tất trong 49,787 giây. Video dài 634,624 giây, 288.972.332 byte, H.264 1920×1080/AAC và qua bước giải mã toàn bộ riêng bằng FFmpeg. Fixture cục bộ có độ trễ 400 ms mỗi tài nguyên cho kết quả byte-exact: HLS N=1 mất 1.317 ms/peak 1, N=4 mất 457 ms/peak 3; DASH N=1 mất 5.132 ms/peak 1, N=4 mất 2.862 ms/peak 4. Đây là số đo của fixture/máy kiểm thử, không phải cam kết tăng tốc trên mọi server, CDN hoặc hệ điều hành. [VERIFICATION_V3.md](docs/VERIFICATION_V3.md), [VERIFICATION_V2.md](docs/VERIFICATION_V2.md) và [VERIFICATION.md](docs/VERIFICATION.md) là bằng chứng lịch sử, không phải xác nhận 0.5. Kết quả tiếp tục tải, mở lại và bản đóng gói 0.5 xem [VERIFICATION_V5.md](docs/VERIFICATION_V5.md).

Kiến trúc: `src/core` tải/journal; `src/media` HLS; `src/browser` thiết lập và kiểm tra tiếp nhận; `src/bridge` Native Messaging/IPC; `src/ui` giao diện Electron sandbox. Xem [DESIGN.md](docs/DESIGN.md) và [browser-capture-report.md](docs/browser-capture-report.md).
