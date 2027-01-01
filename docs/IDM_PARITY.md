# FlowDM 0.17 và các chức năng của IDM

Đối chiếu ngày 01/01/2027 với [danh mục tính năng IDM](https://www.internetdownloadmanager.com/features2.html), [cửa sổ chính](https://www.internetdownloadmanager.com/support/using_idm/using_idm.html), [Scheduler](https://www.internetdownloadmanager.com/support/idm-scheduler/idm_scheduler.html) và [Site Grabber](https://www.internetdownloadmanager.com/support/idm-grabber/idm_grabber.html). Đây là bảng kiểm theo hành vi người dùng. Một dấu tích xác nhận phạm vi ghi trên dòng đó. Không suy rộng thành hỗ trợ mọi trang, trình duyệt, giao thức hoặc hệ điều hành.

## Thư viện và thao tác nhanh

- [x] Danh sách gọn, biểu tượng theo kiểu tệp, lọc, tìm, sắp xếp, ẩn và đổi thứ tự hoặc độ rộng cột. Chọn sáng, tối hoặc theo hệ thống và tùy chỉnh thanh công cụ.
- [x] Chọn nhiều bằng Ctrl/Cmd, Shift, chọn tất cả mục đang hiển thị, điều khiển theo nhóm, xác nhận thao tác hủy hoặc xóa. Tải ngay, tải sau, ghi chú, chỉnh thuộc tính và chọn thư mục.
- [x] Đưa URL vào ứng dụng, theo dõi clipboard khi bật, nhận liên kết qua `--add`, xuất danh sách TXT, kéo tệp đã tải ra ngoài. Xuất mặc định bỏ URL có query để hạn chế lộ token.
- [x] Kiểm tra SHA-256, xác nhận trước khi mở loại tệp cho phép, mở thư mục, quét sau tải tùy chọn, quét lại nếu lỗi. Thông báo hoàn tất, ẩn và mở lại từ khay hệ thống khi môi trường hỗ trợ.
- [x] **1 · Giao diện và nhập liệu.** Trong Giao diện có tiếng Việt, tiếng Anh thử nghiệm, gói màu JSON, cửa sổ luôn nổi nhận URL và phím Ctrl/Cmd+Shift+F9 đọc liên kết khi người dùng bấm. Có thể đóng cửa sổ nổi riêng. Nhiều nhóm liên kết chờ mở lần lượt để duyệt.
- [x] Đọc danh sách [EF2](https://github.com/MotooriKashin/ef2) UTF-8 gồm các khối URL HTTP(S). Bỏ qua tiêu đề, không nhập cookie, POST, thông tin đăng nhập hoặc cấu hình phiên. Chưa chọn tệp thì chưa tải.
- [ ] Dịch trọn các hộp thoại nâng cao, thông báo và extension. Chưa nhập lịch sử tải dở, cơ sở dữ liệu riêng hoặc mọi biến thể EF2 của IDM.

## Tải trực tiếp, video và băng thông

- [x] HTTP/HTTPS có chuyển hướng, thử lại, tạm dừng, mở lại, kiểm tra nguồn thay đổi, cập nhật URL, chia lại phần còn dở và đổi số kết nối đang chạy. Giữ byte cũ khi nguồn có Range và định danh mạnh phù hợp.
- [x] HLS/DASH VOD và YouTube công khai được hỗ trợ, chọn định dạng, nhiều kết nối, giữ phần đã hoàn tất, ghép và kiểm tra đầu ra. Khả năng tiếp tục phụ thuộc định danh tài nguyên. Thay đổi số kết nối khi đang chạy chỉ áp dụng cho bộ tải hỗ trợ thao tác này.
- [x] Đổi giới hạn tốc độ HTTP trực tiếp khi đang tải. Có giới hạn ứng dụng, hàng đợi, tác vụ, số lượt tải đồng thời và quy tắc theo host. Khi chia ngân sách cố định theo số chỗ, ứng dụng có thể dùng ít hơn mức trần.
- [x] **3 · Hạn mức.** Thiết lập hạn mức chung và từng nhóm HTTP, FTP, HLS, DASH/YouTube theo MiB mỗi 1–168 giờ. Giữ bộ đếm qua mở lại và dùng mức còn lại thấp hơn. Tính dữ liệu tệp nhận vào bộ tải, kể cả phụ đề đã chọn. Không tính gói mạng, truy vấn kiểm tra, danh sách phát hay thao tác trích xuất metadata.
- [x] Khi áp dụng hạn mức, DASH và YouTube tải tuần tự từng đoạn. Đoạn nguyên vẹn phải vừa một chu kỳ. Đoạn truyền không có Content-Length qua bộ đếm ngoài giới hạn ở 16 MiB hoặc ngân sách còn lại. FTP cần máy chủ cho phép tiếp tục và có định danh ổn định để chia qua nhiều kỳ.
- [x] FTP/FTPS explicit, passive, duyệt thư mục, chọn tệp, tiếp tục theo SIZE/MDTM nếu máy chủ cho phép. HTTP Basic và thông tin phiên chỉ giữ trong bộ nhớ.
- [x] Proxy HTTP/CONNECT và SOCKS5, cấu hình lại phiên sau khi thoát. Quy tắc phân loại theo đuôi tệp, MIME và host, tôn trọng thư mục chọn rõ ràng.
- [x] Tải YouTube công khai qua HTTP CONNECT và SOCKS5 có xác thực. Một video thử qua từng proxy cục bộ có mã băm khớp bản trực tiếp, FFmpeg giải mã toàn bộ. Máy chủ và tài khoản khác có thể có giới hạn riêng.
- [x] **2 · Giao thức.** FTP và FTPS explicit/implicit ở chế độ thụ động qua HTTP CONNECT hoặc SOCKS5 có xác thực. Active EPRT/PORT chỉ dùng trực tiếp. Kiểm tra chứng thư khi bật TLS. Đã thử máy chủ và proxy cục bộ.
- [x] Ghi RTSP/TCP thủ công ra MKV chỉ video, 1–600 giây, tối đa 512 MiB. Tác vụ riêng ngoài hàng đợi, có hủy. Từ chối URL kèm tài khoản hoặc query và cấu hình proxy, hạn mức, tốc độ tổng hay quét tự động.
- [ ] NTLM/Kerberos, ISA, MMS, modem quay số và ghi RTSP đầy đủ âm thanh, lịch tải, hạn mức riêng. Chưa kiểm tra FTP active qua NAT hoặc proxy doanh nghiệp. Không hỗ trợ gỡ DRM.

## Tích hợp trình duyệt

- [x] Chromium và Firefox qua extension và native messaging. Tự bắt tệp, phát hiện nguồn video, chọn link trên trang, lưu ảnh từ menu ngữ cảnh. Chỉ hủy lượt tải gốc sau khi FlowDM xác nhận tiếp nhận. Giữ trình duyệt tải khi ứng dụng không sẵn sàng.
- [x] Tạm ngừng 5, 15 hoặc 60 phút, bỏ qua trang, lọc theo host, đuôi tệp và dung lượng tối thiểu. Cấp lại cookie cho HTTP/HLS sau khi mở lại qua thao tác người dùng.
- [x] **4 · Nhận liên kết từ ứng dụng khác.** Phím tắt toàn hệ thống khi bật và hộp thả nổi. Lệnh `--add` và `flowdm://add?url=…` chỉ mở xem trước. Bộ cài NSIS đăng ký giao thức riêng. Gói Mac khai báo giao thức trong Info.plist. Linux tar.gz không tự đăng ký giao thức.
- [x] Xuất mã nguồn tiện ích Safari gửi một URL HTTP(S) công khai sau thao tác của người dùng. Thử logic popup trong Chromium và chuyển URL sang Electron.
- [ ] Kiểm tra đầu cuối trên Safari thật, tự bắt từ mọi chương trình, trình duyệt cũ và phân phối qua cửa hàng. Chưa xác nhận từng bản Chrome, Edge, Opera trên mỗi hệ điều hành.

## Lịch tải, đồng bộ và thu thập liên kết

- [x] Nhiều hàng đợi, xếp thứ tự, chuyển lượt, giới hạn đồng thời, lặp theo thứ và múi giờ, dừng và tiếp tục theo khung giờ. Thông báo, thoát, ngủ hoặc tắt máy khi xong. Hành động ảnh hưởng phiên có đếm ngược 60 giây, có thể hủy. Không thử ngủ hay tắt máy thật.
- [x] Đồng bộ định kỳ tối đa 32 URL HTTP(S) trực tiếp mỗi 5–10.080 phút. Kiểm tra có điều kiện, bỏ qua phản hồi 304 và giữ các phiên bản riêng biệt. Cần nguồn ổn định có kích thước và bộ xác thực phù hợp. Không nhận URL có query, tài khoản hoặc chuyển hướng. Không tự đưa vào hàng đợi có hành động thoát hoặc điều khiển máy.
- [x] Nhập TXT, LST, HTML, HTM bằng UTF-8, dãy số có đệm hoặc chữ có bước nhảy, lọc, bỏ trùng và duyệt trước khi tải. HTML được phân tích như dữ liệu.
- [x] Site Grabber giới hạn cùng nguồn, sâu tối đa 2, 100 yêu cầu, 1.000 link. Lọc đuôi tệp, lấy cả tài nguyên nhúng khi chọn. Lưu tối đa 16 dự án. Khi bật lịch, chỉ đưa link mới vào danh sách chờ duyệt.
- [x] Lưu bản đọc HTML ngoại tuyến từ lượt quét thủ công. Có mục lục, văn bản và liên kết nội bộ. Không chạy script hoặc gửi yêu cầu mạng khi đọc.
- [x] **5 · Lưu trang web.** Lưu trang tĩnh cùng nguồn, ảnh raster, CSS đã lọc, liên kết nội bộ và tùy chọn lưu mã JS dưới dạng văn bản. Đã chuyển thư mục, tắt máy chủ rồi mở lại trang, ảnh, kiểu hiển thị và liên kết nội bộ.
- [ ] Website động, toàn bộ CSS, font ngoài, SVG, JavaScript chạy được và trang cần đăng nhập. Không lưu dữ liệu phiên hoặc nội dung riêng tư.

## Cài đặt, dữ liệu và nền tảng

- [x] Windows x64 portable và gói NSIS theo người dùng, Linux x64 dạng tar.gz. Có sao lưu, khôi phục sang thư mục mới, kiểm tra phiên bản thủ công hoặc hằng tuần nếu bật. GitHub trả 404 được hiển thị là chưa tìm thấy bản phát hành.
- [x] Hỗ trợ đường ghi dự phòng trên Windows cho ổ FAT/exFAT cục bộ khi không có hard link. Chỉ di chuyển cùng thư mục và không ghi đè. Có kiểm tra kích thước FAT32.
- [x] **6 · Cài đặt và cập nhật.** Windows Server sạch trên CI đã cài và gỡ NSIS. Đã thử ghi tệp, xung đột đích và giới hạn FAT32 trên hai đĩa ảo mới định dạng FAT32/exFAT. Chưa thử USB vật lý.
- [x] Có công cụ ký manifest bằng khóa ngoài và kiểm tra Ed25519, SHA-256, kích thước, nền tảng, kiến trúc, phiên bản trước khi lưu gói. Đã thử khóa tạm, gói giả mạo, bộ nhớ đệm và người dùng từ chối. Bản này không có khóa phát hành nên việc tải trước luôn tắt.
- [ ] Chữ ký nhà phát hành, notarization, phát hành bản cập nhật thật và điều kiện phân phối công cụ media. Không tự chạy trình cài đặt.
- [x] **7 · Nền tảng.** Ubuntu x64 và ARM64 chạy GUI qua Xvfb. macOS Intel và Apple M1 ảo đều đã chạy bản đóng gói, mở liên kết từ hệ điều hành, tiếp tục HTTP/HLS/DASH và bắt link Chromium trên GitHub Actions. Chữ ký ad-hoc hợp lệ, Gatekeeper từ chối cả hai bản thử.
- [ ] Xác nhận bản 0.17 trên Mac mini M4 cá nhân và Gatekeeper với chữ ký phát hành. Xem kết quả từng máy trong báo cáo.

Xem [kết quả kiểm thử 0.17](VERIFICATION_V17.md), [hướng dẫn nâng cấp](RELEASE.md) và [checklist gốc](superpowers/plans/2026-10-25-flowdm-roadmap-checklist.md).
