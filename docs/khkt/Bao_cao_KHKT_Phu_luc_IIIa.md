# ỨNG DỤNG SỐ HÓA HỖ TRỢ TỰ HỌC VÀ BẢO TỒN NGÔN NGỮ XƠ ĐĂNG TRÊN NỀN TẢNG PWA

Lĩnh vực: Phần mềm Hệ thống

Năm thực hiện: 2026

## 1. Vấn đề nghiên cứu cần giải quyết

### 1.1. Bối cảnh và đòi hỏi thực tế

Tiếng Xơ Đăng (mã ISO 639-3 `sed`, ngữ hệ Nam Á, nhánh Ba-na Bắc) là ngôn ngữ của đồng bào Xơ Đăng ở vùng Tây Nguyên, hiện đứng trước nguy cơ mai một khi thế hệ trẻ dần chuyển sang dùng tiếng Việt. Đòi hỏi thực tế đặt ra cho việc số hóa ngôn ngữ này gồm ba điểm. Thứ nhất, tài liệu số cho tiếng Xơ Đăng cực kỳ hiếm: các nền tảng dữ liệu ngôn ngữ phổ biến (Google Dịch, NLLB-200, FLORES-200, OPUS, Tatoeba) đều chưa có bộ dữ liệu tiếng Xơ Đăng, nên không thể "mượn" các mô hình dịch sẵn mà phải tự xây kho ngữ liệu có kiểm chứng từ đầu. Thứ hai, học sinh vùng cao thường gặp mạng chập chờn và dùng điện thoại cũ, nên công cụ học phải chạy được ngoại tuyến, nhẹ, không tốn phí. Thứ ba, kho từ vựng dễ tích lũy lỗi nếu chỉ nhập tay: cùng một từ Xơ Đăng có nhiều biến thể chính tả phương ngữ (Đăk Tô, Tu Mơ Rông, chuẩn báo chí VOV4), nhiều từ đồng âm và mục dữ liệu bị thiếu, trùng lặp.

Phiên bản ứng dụng từ điển hai chiều PWA trước dự án đã có 1.260 mục từ kèm 1.261 bản ghi âm người bản ngữ, nhưng còn ba hạn chế lớn: kho từ còn nhỏ (chưa tới 10% so với từ điển in), chất lượng dữ liệu đóng góp chỉ kiểm tra ô trống và dung lượng tệp, và việc quản trị nội dung phải mở bảng tính thủ công.

### 1.2. Tính cấp thiết

Mỗi nguồn tài liệu gốc quý (từ điển in, giáo trình quốc tế, báo chí phát thanh bản ngữ) đang nằm rời rạc ở các định dạng khác nhau; nếu không số hóa và kiểm chứng kịp thời, rào cản truy cập khiến các nguồn này khó tận dụng cho việc dạy học. Đồng thời, phần mềm thương mại không thỏa mãn đồng thời ba tiêu chí: ngoại tuyến, âm thanh bản ngữ, và kiểm soát chất lượng có kiểm chứng nguồn gốc. Trước tình trạng đó, dự án đặt vấn đề nghiên cứu: làm thế nào xây dựng hệ thống từ điển và công cụ học tập tiếng Xơ Đăng có kho dữ liệu lớn, sạch, truy xuất được nguồn gốc từng mục từ; dịch hai chiều ổn định mà không cần mô hình học máy lớn tốn chi phí; và vận hành trên hạ tầng miễn phí, ngoại tuyến.

### 1.3. Tiêu chí cụ thể cho giải pháp

Dự án xác định năm tiêu chí đánh giá giải pháp:

- **Tiêu chí 1 (quy mô và độ tin cậy kho từ):** hợp nhất được toàn bộ nguồn tài liệu học thuật thành một kho chuẩn hóa; mọi mục từ đều truy vết được nguồn gốc; công bố tỷ lệ mục từ được xác thực bởi ít nhất hai cụm nguồn độc lập và tỷ lệ mục đạt nguồn học thuật cấp cao nhất.
- **Tiêu chí 2 (chất lượng dịch hai chiều):** độ chính xác round-trip (Việt → Xơ Đăng → Việt và chiều ngược) đo tự động trên toàn kho; số lượng mục mất khớp bằng 0; không từ vựng nào bị "vá cứng" trong mã nguồn (zero-hardcode) để tri thức không lỗi thời khi kho từ cập nhật.
- **Tiêu chí 3 (học tập):** ngân hàng câu hỏi trắc nghiệm sinh tự động từ kho từ đã kiểm định, phủ đủ các dạng câu hỏi, cân bằng phương án trả lời, không trùng lặp câu hỏi.
- **Tiêu chí 4 (vận hành):** ứng dụng build và toàn bộ bộ kiểm thử tự động phải đạt 100%; toàn bộ kiểm định tính lại được bằng một lệnh trên chính dữ liệu trên đĩa.
- **Tiêu chí 5 (bảo tồn):** bảo toàn 100% bản ghi âm người bản ngữ qua các bước hợp nhất; mọi dữ liệu sinh ra từ máy đều gắn nhãn chờ duyệt, không tự nâng vào kho chính.

## 2. Thiết kế và phương pháp nghiên cứu

### 2.1. Phân tích so sánh các phương án

**Phương án A — dịch bằng mô hình học máy lớn (NMT):** cần tối thiểu hàng trăm nghìn cặp câu song ngữ để huấn luyện ổn định; kho tiếng Xơ Đăng chỉ có cỡ 9 nghìn mục từ và 6 nghìn cặp câu, thấp hơn hai đến ba bậc độ lớn. Hướng này còn tốn chi phí hạ tầng và có nguy cơ "ảo giác" từ không tồn tại — điều cấm với mục tiêu bảo tồn. **Phương án B — tra từ điển ghép từ cục bộ (kiểu bản trước):** chạy 100% ngoại tuyến và tức thì, nhưng chọn nghĩa cứng một cách máy móc nên sai khi gặp từ đồng âm dày đặc của tiếng Xơ Đăng (ví dụ cùng một mặt chữ mang tới 16 nghĩa tiếng Việt). **Phương án C — kiến trúc lai ba tầng:** tầng 1 tra từ điển và bộ nhớ dịch cục bộ (0 ms, ngoại tuyến), tầng 2 nhờ mô hình ngôn ngữ lớn "AI" khi có mạng với tri thức bối cảnh truy hồi từ chính kho từ (RAG), tầng 3 kiểm chứng định lượng tự động.

Nhóm chọn phương án C vì đáp ứng đồng thời năm tiêu chí: độ chính xác tầng 1 tuyệt đối trong phạm vi từ điển; tầng 2 giải nhập nhằng theo ngữ cảnh mà không cần huấn luyện mô hình riêng; tầng 3 thay kiểm tra thủ công bằng đo lường lặp lại được. Phương án B được giữ lại làm lõi của tầng 1; phương án A bị loại vì bất khả thi về dữ liệu và vi phạm tiêu chí bảo tồn.

### 2.2. Kiến trúc hệ thống

Hệ thống gồm năm khối chính:

| Khối | Chức năng | Kỹ thuật cốt lõi |
| :- | :--- | :--- |
| Kho dữ liệu chứng minh đa nguồn | Hợp nhất 10 cụm nguồn (từ điển in 2008, giáo trình SIL 1976, cơ sở dữ liệu ngữ âm quốc tế, báo chí bản ngữ VOV4, kho ứng dụng, Wiktionary, văn bản quy phạm tỉnh Kon Tum, bài báo khoa học) thành một bảng tính chuẩn 13 trang tính, 35.479 dòng | Phân bốn bậc độ tin cậy nguồn; chống trùng ẩn giữa các bản sao của cùng nguồn; tách tuyệt đối ngôn ngữ anh em gần mặt chữ; cách ly lỗi nghiêm trọng sang trang riêng |
| Engine dịch hai chiều | Tra từ điển, bộ nhớ dịch, và giải mã câu tự do ba tầng; 0 từ vựng viết cứng trong mã | Chuẩn hóa chính tả thuần cơ chế; tự học gióng hàng song hướng IBM Model 1 (2–3 vòng EM) kết hợp hệ số Dice/PMI từ chính kho câu; bộ nhớ dịch exact/fuzzy trên 6.327 cặp câu; nhận diện mẫu câu có khe trống; bộ giải mã Viterbi trên lưới n-gram với mô hình ngôn ngữ bigram; truy hồi RAG đa nghĩa sang tầng AI |
| Cơ sở dữ liệu phân tán chuẩn hóa | 8 bảng chức năng cho vận hành trực tuyến (quản trị, chủ đề học tập, từ điển, câu hỏi, thẻ luyện tập, đóng góp cộng đồng, kiểm duyệt chất lượng, hỏi đáp) | Lược đồ chuẩn hóa theo miền chức năng; bảo mật cấp dòng (RLS); script di chuyển dữ liệu idempotent, có bản sao lưu tự động toàn bộ |
| Ngân hàng câu hỏi | 2.415 câu trắc nghiệm sinh tự động phủ 32 chủ đề | Bốn dạng câu hỏi (dịch chiều xuôi, chiều ngược, điền từ vào câu ví dụ, dùng từ theo ngữ cảnh); sinh từ chính dữ liệu kiểm định; loại trùng lặp tự động |
| Ứng dụng PWA và trang quản trị | Học tập ngoại tuyến, tra cứu, âm thanh bản ngữ; trang quản trị 6 cột gọn với drawer chi tiết và phòng thu ghi âm lưu trực tiếp vào từng mục từ | Service worker bộ nhớ đệm; ghi âm trong trình duyệt; tải lên gắn đúng mục từ |

*Bảng 1. Kiến trúc tổng thể năm khối chức năng của hệ thống. Nguồn: Tổng hợp từ thiết kế hệ thống và do học sinh tự thực hiện.*

### 2.3. Phương pháp nghiên cứu

Dự án dùng bốn phương pháp. **Phương pháp thu thập và kiểm chứng nguồn:** phân cấp bốn bậc tin cậy nguồn (A: xuất bản phẩm học thuật, nhà nước và báo chí chính thống; B: dữ liệu cộng đồng có kiểm soát; C: nguồn chưa kiểm duyệt, chỉ dùng để đối chiếu; D: nguồn có rào cản truy cập, ghi nhận công khai không khai thác). Mọi mục từ đều mang mã nguồn gốc; ba quy tắc chống trùng lặp ẩn ngăn "một nguồn tự xác thực cho chính nó". **Phương pháp xử lý ngôn ngữ:** các kỹ thuật nền tảng của dịch máy thống kê — gióng hàng từ dựa trên mức đồng xuất hiện, EM cho IBM Model 1, giải mã Viterbi — được chọn vì dữ liệu nhỏ, mọi tham số tính lại được từ dữ liệu và kiểm chứng được. **Phương pháp đánh giá:** mọi chỉ số (độ chính xác round-trip, độ phủ token, độ trễ, tỷ lệ bản ghi âm còn nguyên vẹn) đều đo bằng script tự động chạy trên chính dữ liệu trên đĩa, lặp lại độc lập được. **Phương pháp phát triển phần mềm:** kiểm thử tự động cho mọi thay đổi (44 tệp kiểm thử, 328 bài đạt); mọi kiểm định số liệu có script tái lập tương ứng.

## 3. Thực hiện, chế tạo và kiểm tra

### 3.1. Thực hiện kho dữ liệu chứng minh đa nguồn

Hai tài liệu sách in gốc được số hóa bằng đường ống thuần Node.js bốn giai đoạn: tách ảnh trang gốc khỏi tệp PDF không suy hảo, nhận dạng quang học đa phương thức theo lô nhỏ, ghép các mục từ vắt trang kèm chuẩn hóa Unicode NFC toàn bộ, và hậu kiểm thị giác vòng hai trên trang ngẫu nhiên phân tầng. Kết quả: 5.344 dòng mục từ và 4.058 cặp ví dụ đầy đủ từ từ điển in 2008 (601/601 trang có nội dung), 302 câu hội thoại tam ngữ từ giáo trình 1976; hiệu chỉnh tự động 36 lỗi dấu in mờ của giáo trình 1976; phát hiện và cách ly một trang sách tiếng Jeh bị nhà xuất bản đóng nhầm vào bản in gốc. Hậu kiểm thị giác trên 30 trang ngẫu nhiên phát hiện đúng 1 lỗi ký tự duy nhất (tỷ lệ tương đồng ký tự 99,96%).

Kho hợp nhất đạt 9.203 mục từ chính sau khi áp dụng bộ chống trùng lặp ẩn (loại bỏ sự trùng khớp 98,5% giữa hai bản sao nội bộ của cùng nguồn từ điển in). Kết quả kiểm định: 42,13% mục từ được xác thực bởi từ hai cụm nguồn độc lập trở lên; 65,14% có nguồn học thuật cấp A; 78,10% đạt trạng thái sẵn dùng (đã xác thực đa nguồn, chuẩn cấp A, khôi phục được từ sách in hoặc gióng câu đạt ngưỡng); 21,90% còn lại gắn nhãn công khai "chờ giáo viên bản ngữ duyệt". Độ phủ âm thanh bản ngữ trên ứng dụng là 1.260/1.260 mục (100%) và toàn bộ 1.256 mã định danh giọng đọc gốc được bảo toàn qua bước hợp nhất. Kho mở rộng 25.801 dòng đạt 79,43% sẵn dùng; 899 dòng nhiễu được phát hiện và cách ly chủ động.

### 3.2. Thực hiện engine dịch hai chiều

Engine được xây theo ba giai đoạn rồi tái cấu trúc lần hai để xóa toàn bộ "nợ kỹ thuật" từ vựng viết cứng. Kiến trúc cuối (thế hệ 2) hoạt động 100% trên tri thức học trực tiếp từ kho từ điển khi khởi tạo chỉ mục (khoảng 1,3 giây), không chứa bảng từ vựng hay nghĩa cố định nào trong mã nguồn hay trong lời nhắc gửi cho tầng AI. Bộ giải mã Viterbi chạy trên lưới n-gram của câu, hàm mục tiêu log-tuyến tính kết hợp điểm khớp từ điển, tiên nghiệm gióng hàng IBM Model 1/Dice, điểm giải nhập nhằng theo ngữ cảnh và mô hình ngôn ngữ bigram đích; bộ nhớ dịch khớp chính xác hoặc mờ trên 6.327 cặp câu ví dụ; bộ nhận diện mẫu câu phát hiện các câu chỉ lệch nhau một đến hai khe liên tiếp và thế khe bằng từ đã gióng hàng.

### 3.3. Kiểm tra định lượng tự động

Bộ kiểm định chạy một lệnh trên toàn kho 9.203 mục từ (tổng thời gian khoảng 7 giây):

| Chỉ số đo (toàn kho 9.203 mục) | Kết quả |
| :--- | :--- |
| Round-trip Việt → Xơ Đăng → Việt (khớp nguyên văn / tương thích đồng nghĩa-đồng âm) | 72,15% / 99,97% |
| Round-trip Xơ Đăng → Việt → Xơ Đăng (khớp nguyên văn / tương thích) | 73,28% / 100,00% |
| Số mục mất khớp hoàn toàn | 0 (cả hai chiều) |
| 5.822 cặp câu song ngữ: khớp qua bộ nhớ dịch, độ tin cậy trung bình | 97,37% / 99,99% |
| Giải mã Viterbi thuần (200 câu lấy mẫu): độ phủ token / F1 | 96,32% / 74,02% (chiều Việt→Xơ Đăng); 95,13% / 73,89% (chiều ngược) |
| Độ trễ giải mã một câu mới, trung vị / p95 | 0,44–0,74 ms / 2,48–4,22 ms (toàn chuỗi: 3,63 ms / 11,17 ms) |
| Bộ kiểm chuẩn 50 câu giao tiếp (8 nhóm) | 42/50 đạt (84%) |
| Từ vựng viết cứng trong mã nguồn engine | 0 bảng (trước đây 3 bảng, ~36 mục) |

*Bảng 2. Kết quả kiểm định định lượng tự động của engine dịch hai chiều trên toàn kho 9.203 mục. Nguồn: Kết quả chạy bộ kiểm định tự động và do học sinh tự thực hiện.*

Ghi chú trung thực: chênh lệch ~28% giữa khớp nguyên văn và khớp tương thích phản ánh tính đa nghĩa/đồng âm thực tế của ngôn ngữ (nhiều từ Việt cùng ánh xạ về một mặt chữ Xơ Đăng đa nghĩa), không phải lỗi dịch; 8 câu còn lại của bộ chuẩn 50 câu lệch vì các cụm chào hỏi chưa có đầu mục nguyên khối trong kho và các cặp đồng nghĩa hợp lệ.

Bộ kiểm thử phần mềm: 44 tệp kiểm thử, 328 bài đạt (3 bài bỏ qua do phụ thuộc môi trường), bản dựng sản xuất hoàn tất trong khoảng 7 giây, tệp ứng dụng chính nén 45 kB.

### 3.4. Kiểm tra vận hành ngân hàng câu hỏi và cơ sở dữ liệu

Ngân hàng 2.415 câu trắc nghiệm phủ 32 chủ đề học tập (đủ các nhóm gia đình, thời gian, số đếm, con vật, cây cối, trường lớp...), sinh tự động từ kho từ đã kiểm định theo bốn dạng: 774 câu dịch Việt → Xơ Đăng, 852 câu dịch ngược, 492 câu điền từ vào câu ví dụ và 297 câu dùng từ theo ngữ cảnh chủ đề. Script sinh loại trùng lặp tự động và phát hiện câu có hai đáp án đúng. Cơ sở dữ liệu phân tán 8 bảng chức năng được bảo vệ bằng bảo mật cấp dòng, kèm bộ script sao lưu toàn bộ và di chuyển dữ liệu idempotent (chạy lại không lỗi) để nâng cấp an toàn không thời gian chết. Trang quản trị được làm lại thành bảng 6 cột gọn với drawer chi tiết từng từ và phòng thu ghi âm lưu trực tiếp vào đúng mục từ.

### 3.5. Quá trình cải tiến hoàn thiện sau kiểm tra

Ba vòng cải tiến đáng kể đã diễn ra theo đúng chu trình "kiểm tra — phát hiện — sửa tận gốc". Vòng 1: kiểm tra đảo chiều phát hiện hiện tượng "xin chào" bị dịch ngược thành "bố thờ" do tiểu từ lịch sự "xin" bị ánh xạ vào động từ "xin"; nhóm xử lý tận gốc bằng bộ nhớ dịch và chuẩn hóa theo quy luật ngôn ngữ thay vì vá từng câu. Vòng 2: đo thấy bảng từ vựng cứng trong mã khiến kết quả lệch mỗi lần kho từ cập nhật; nhóm tái cấu trúc toàn bộ engine sang thế hệ 2 zero-hardcode, kết quả round-trip tăng đồng thời xóa hết 43 mục mất khớp. Vòng 3: kiểm định kho phát hiện 29 mục lỗi nghiêm trọng và 59 ký tự gõ nhầm dấu trăng/dấu mũ ngược trong dữ liệu gốc; thay vì xóa, nhóm cách ly sang trang riêng giữ nguyên vết để giáo viên đối chiếu và tự động hiệu chỉnh ở các cột chuẩn.

Về khảo sát người dùng và người bản ngữ: [CẦN BỔ SUNG SỐ LIỆU THỰC TẾ: khảo sát độ dễ dùng với học sinh và kết quả chấm của người bản ngữ đối với các mục từ gắn nhãn chờ duyệt — chưa có số liệu trong repo, cần thu thập trước khi nộp]

## 4. Kết quả, kết luận và khả năng ứng dụng

### 4.1. Kết quả

Sản phẩm hoàn chỉnh gồm: kho dữ liệu 35.479 dòng chuẩn hóa 100% Unicode NFC truy vết nguồn gốc được (trong đó 9.203 mục từ chính, 42,13% xác thực đa nguồn, 2.415 câu trắc nghiệm 32 chủ đề); engine dịch hai chiều ba tầng không từ vựng cứng với round-trip tương thích 99,97–100% và 0 mục mất khớp; ứng dụng PWA học tập ngoại tuyến với 1.260 bản ghi âm bản ngữ độ phủ 100%; trang quản trị với ghi âm trực tiếp; cơ sở dữ liệu 8 bảng chức năng kèm sao lưu tự động. Toàn bộ số liệu tái lập được bằng các lệnh kiểm định độc lập.

### 4.2. Đánh giá trung thực các hạn chế

Ba hạn chế chính. Thứ nhất, kho ngữ liệu vẫn nhỏ so với nhu cầu dịch câu tự do: độ khớp nguyên văn round-trip mới đạt 72–73% vì bản chất đa nghĩa của ngôn ngữ và kho câu hội thoại tự nhiên còn ít; các cụm chào hỏi thông dụng chưa có đầu mục nguyên khối. Thứ hai, 2.015 mục từ (21,9%) tuy đúng mặt chữ và có truy vết nguồn nhưng chưa được người bản ngữ duyệt lần cuối; phần thu thập này cần tiếp tục. Thứ ba, các đánh giá trải nghiệm người dùng thực tế (độ dễ dùng, mức độ hài lòng của học sinh) chưa khảo sát được. Riêng tầng AI cần mạng: khi ngoại tuyến hệ thống trả bản ghép từ thay vì bản dịch ngữ cảnh.

### 4.3. Ý nghĩa đối với học tập, đời sống và bảo tồn ngôn ngữ

Với học tập và đời sống: học sinh vùng cao có công cụ tự học tiếng Xơ Đăng miễn phí, chạy ngoại tuyến trên điện thoại cũ, có âm thanh bản ngữ và 2.415 câu luyện tập theo chủ đề lớp học; giáo viên có trang quản trị duyệt nội dung và ghi âm không cần bảng tính thủ công. Với bảo tồn: kho từ điển 9.203 mục truy vết nguồn gốc từng mục là tài sản ngôn ngữ có thể kiểm chứng độc lập — điều chưa nguồn số hóa nào của tiếng Xơ Đăng hiện có; quy trình bốn bậc tin cậy và ba quy tắc chống trùng ẩn là quy trình mẫu cho việc số hóa các ngôn ngữ thiểu số khác. Về hướng phát triển: thu thêm câu hội thoại tự nhiên từ người bản ngữ để nâng độ khớp nguyên văn; hoàn tất vòng duyệt của giáo viên cho 21,9% mục còn lại; thử nghiệm kiến trúc lai với các ngôn ngữ dân tộc thiểu số có hoàn cảnh dữ liệu tương đồng.

## TÀI LIỆU THAM KHẢO

1. Lê Đông, Tạ Văn Thông (2008), Từ điển Việt – Xơ Đăng, Nhà xuất bản Văn Hoá Thông Tin, Hà Nội.
2. Kenneth D. Smith (1976), Sedang Language Lessons, Summer Institute of Linguistics, Hoa Kỳ.
3. Kenneth D. Smith (1979), Sedang Grammar: Phonological and Syntactic Structure, Pacific Linguistics Series B No. 50, Đại học Quốc gia Úc.
4. Kenneth D. Smith (2000), Sedang Dictionary with English, Vietnamese, and French Glossaries, Summer Institute of Linguistics, Hoa Kỳ.
5. Paul Sidwell (2015), Lexibank sidwellbahnaric, Zenodo.
6. Ilia Peiros (2004), Lexibank peirosaustroasiatic, Zenodo.
7. Nguyễn Ngọc Chinh, Bùi Thị Dịu (2017), So sánh câu nghi vấn trong tiếng Việt và tiếng Xơ Đăng, Tạp chí Khoa học và Công nghệ – Đại học Đà Nẵng.
8. Ủy ban nhân dân tỉnh Kon Tum (2023), Quyết định số 748/QĐ-UBND ban hành chương trình bồi dưỡng tiếng dân tộc thiểu số trên địa bàn tỉnh Kon Tum, Kon Tum.
9. Ban Dân tộc – Đài Tiếng nói Việt Nam, Cổng báo điện tử và phát thanh tiếng Xơ Đăng, Hà Nội.
10. Christopher D. Manning, Hinrich Schütze (1999), Foundations of Statistical Natural Language Processing, MIT Press, Cambridge.
11. Peter F. Brown và cộng sự (1993), The Mathematics of Statistical Machine Translation: Parameter Estimation, Computational Linguistics 19(2).
12. David Vilar và cộng sự (2006), Quantitative Evaluation of Machine Translation Systems, Statistics and Computing 16.
13. World Wide Web Consortium (2025), Unicode Standard and Normalization Forms, Unicode Consortium.
