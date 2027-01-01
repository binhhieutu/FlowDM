# FlowDM 0.16 và các chức năng của IDM

Đối chiếu ngày 01/01/2027 với [danh mục tính năng IDM](https://www.internetdownloadmanager.com/features2.html), [cửa sổ chính](https://www.internetdownloadmanager.com/support/using_idm/using_idm.html), [Scheduler](https://www.internetdownloadmanager.com/support/idm-scheduler/idm_scheduler.html) và [Site Grabber](https://www.internetdownloadmanager.com/support/idm-grabber/idm_grabber.html). Đây là bảng kiểm theo hành vi người dùng. Một dấu tích xác nhận phạm vi ghi trên dòng đó. Không suy rộng thành hỗ trợ mọi trang, trình duyệt, giao thức hoặc hệ điều hành.

## Thư viện và thao tác nhanh

- [x] Danh sách gọn, biểu tượng theo kiểu tệp, lọc, tìm, sắp xếp, ẩn và đổi thứ tự hoặc độ rộng cột. Chọn sáng, tối hoặc theo hệ thống và tùy chỉnh thanh công cụ.
- [x] Chọn nhiều bằng Ctrl/Cmd, Shift, chọn tất cả mục đang hiển thị, điều khiển theo nhóm, xác nhận thao tác hủy hoặc xóa. Tải ngay, tải sau, ghi chú, chỉnh thuộc tính và chọn thư mục.
- [x] Đưa URL vào ứng dụng, theo dõi clipboard khi bật, nhận liên kết qua `--add`, xuất danh sách TXT, kéo tệp đã tải ra ngoài. Xuất mặc định bỏ URL có query để hạn chế lộ token.
- [x] Kiểm tra SHA-256, xác nhận trước khi mở loại tệp cho phép, mở thư mục, quét sau tải tùy chọn, quét lại nếu lỗi. Thông báo hoàn tất, ẩn và mở lại từ khay hệ thống khi môi trường hỗ trợ.
- [ ] Bản dịch đa ngôn ngữ đầy đủ, gói giao diện bên ngoài, nhập định dạng quản lý tải riêng của IDM và cửa sổ thả nổi toàn hệ thống.

## Tải trực tiếp, video và băng thông

- [x] HTTP/HTTPS có chuyển hướng, thử lại, tạm dừng, mở lại, kiểm tra nguồn thay đổi, cập nhật URL, chia lại phần còn dở và đổi số kết nối đang chạy. Giữ byte cũ khi nguồn có Range và định danh mạnh phù hợp.
- [x] HLS/DASH VOD và YouTube công khai được hỗ trợ, chọn định dạng, nhiều kết nối, giữ phần đã hoàn tất, ghép và kiểm tra đầu ra. Khả năng tiếp tục phụ thuộc định danh tài nguyên. Thay đổi số kết nối khi đang chạy chỉ áp dụng cho bộ tải hỗ trợ thao tác này.
- [x] Đổi giới hạn tốc độ HTTP trực tiếp khi đang tải. Có giới hạn ứng dụng, hàng đợi, tác vụ, số lượt tải đồng thời và quy tắc theo host. Khi chia ngân sách cố định theo số chỗ, ứng dụng có thể dùng ít hơn mức trần.
- [x] Hạn mức dữ liệu HTTP trực tiếp theo MiB mỗi 1–168 giờ, lưu khi đóng app và chờ kỳ tiếp theo. Chỉ tính dữ liệu tệp nhận qua bộ tải HTTP, không tính truy vấn kiểm tra, gói mạng, FTP hoặc lưu lượng công cụ media.
- [x] FTP/FTPS explicit, passive, duyệt thư mục, chọn tệp, tiếp tục theo SIZE/MDTM nếu máy chủ cho phép. HTTP Basic và thông tin phiên chỉ giữ trong bộ nhớ.
- [x] Proxy HTTP/CONNECT và SOCKS5, cấu hình lại phiên sau khi thoát. Quy tắc phân loại theo đuôi tệp, MIME và host, tôn trọng thư mục chọn rõ ràng.
- [x] Tải YouTube công khai qua HTTP CONNECT và SOCKS5 có xác thực. Một video thử qua từng proxy cục bộ có mã băm khớp bản trực tiếp, FFmpeg giải mã toàn bộ. Máy chủ và tài khoản khác có thể có giới hạn riêng.
- [ ] NTLM/Kerberos, proxy ISA, FTP qua proxy, FTPS implicit, FTP active, MMS/RTSP và kết nối modem quay số.
- [ ] Hạn mức đồng nhất cho cả FTP và media, cấu hình riêng cho từng giao thức cũ. Không hỗ trợ gỡ DRM hoặc vượt quyền truy cập.

## Tích hợp trình duyệt

- [x] Chromium và Firefox qua extension và native messaging. Tự bắt tệp, phát hiện nguồn video, chọn link trên trang, lưu ảnh từ menu ngữ cảnh. Chỉ hủy lượt tải gốc sau khi FlowDM xác nhận tiếp nhận. Giữ trình duyệt tải khi ứng dụng không sẵn sàng.
- [x] Tạm ngừng 5, 15 hoặc 60 phút, bỏ qua trang, lọc theo host, đuôi tệp và dung lượng tối thiểu. Cấp lại cookie cho HTTP/HLS sau khi mở lại qua thao tác người dùng.
- [ ] Tích hợp ở cấp hệ điều hành cho mọi chương trình, Safari, trình duyệt cũ và phân phối extension đã ký qua cửa hàng. Chưa xác nhận từng bản Chrome, Edge, Opera trên mỗi hệ điều hành.

## Lịch tải, đồng bộ và thu thập liên kết

- [x] Nhiều hàng đợi, xếp thứ tự, chuyển lượt, giới hạn đồng thời, lặp theo thứ và múi giờ, dừng và tiếp tục theo khung giờ. Thông báo, thoát, ngủ hoặc tắt máy khi xong. Hành động ảnh hưởng phiên có đếm ngược 60 giây, có thể hủy. Không thử ngủ hay tắt máy thật.
- [x] Đồng bộ định kỳ tối đa 32 URL HTTP(S) trực tiếp mỗi 5–10.080 phút. Kiểm tra có điều kiện, bỏ qua phản hồi 304 và giữ các phiên bản riêng biệt. Cần nguồn ổn định có kích thước và bộ xác thực phù hợp. Không nhận URL có query, tài khoản hoặc chuyển hướng. Không tự đưa vào hàng đợi có hành động thoát hoặc điều khiển máy.
- [x] Nhập TXT, LST, HTML, HTM bằng UTF-8, dãy số có đệm hoặc chữ có bước nhảy, lọc, bỏ trùng và duyệt trước khi tải. HTML được phân tích như dữ liệu.
- [x] Site Grabber giới hạn cùng nguồn, sâu tối đa 2, 100 yêu cầu, 1.000 link. Lọc đuôi tệp, lấy cả tài nguyên nhúng khi chọn. Lưu tối đa 16 dự án. Khi bật lịch, chỉ đưa link mới vào danh sách chờ duyệt.
- [x] Lưu bản đọc HTML ngoại tuyến từ lượt quét thủ công. Có mục lục, văn bản và liên kết nội bộ. Không chạy script hoặc gửi yêu cầu mạng khi đọc.
- [ ] Sao lưu website đầy đủ gồm CSS, hình ảnh, JavaScript và phiên đăng nhập. Hiện bản đọc bỏ qua nội dung riêng tư hoặc yêu cầu không lưu.

## Cài đặt, dữ liệu và nền tảng

- [x] Windows x64 portable và gói NSIS theo người dùng, Linux x64 dạng tar.gz. Có sao lưu, khôi phục sang thư mục mới, kiểm tra phiên bản thủ công hoặc hằng tuần nếu bật. GitHub trả 404 được hiển thị là chưa tìm thấy bản phát hành.
- [x] Hỗ trợ đường ghi dự phòng trên Windows cho ổ FAT/exFAT cục bộ khi không có hard link. Chỉ di chuyển cùng thư mục và không ghi đè. Có kiểm tra kích thước FAT32.
- [ ] Thử trên ổ FAT32/exFAT thật, cài và gỡ NSIS trên máy sạch, ký số, cập nhật tự động đã xác thực và hoàn thành điều kiện phân phối các công cụ media.
- [ ] Kiểm thử macOS x64/arm64 và Gatekeeper, Linux desktop ngoài WSL2 và Linux ARM64.

Xem [kết quả kiểm thử 0.16](VERIFICATION_V16.md), [hướng dẫn nâng cấp](RELEASE.md) và [checklist gốc](superpowers/plans/2026-10-25-flowdm-roadmap-checklist.md).
