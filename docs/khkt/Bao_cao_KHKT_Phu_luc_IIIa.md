# CUỘC THI KHOA HỌC KỸ THUẬT CẤP TỈNH DÀNH CHO HỌC SINH TRUNG HỌC, NĂM HỌC 2026-2027

Lĩnh vực: Phần mềm Hệ thống

Tên dự án: ỨNG DỤNG SỐ HÓA HỖ TRỢ TỰ HỌC VÀ BẢO TỒN NGÔN NGỮ XƠ ĐĂNG TRÊN NỀN TẢNG PWA

Quảng Ngãi, tháng 12 năm 2026

## MỤC LỤC

| NỘI DUNG | TRANG |
| :--- | :---: |
| MỤC LỤC | 01 |
| 1. Vấn đề nghiên cứu cần giải quyết | 02 |
| 1.1. Bối cảnh và đòi hỏi thực tế | 02 |
| 1.2. Thực trạng kho ngữ liệu và hạn chế của bản trước | 03 |
| 1.3. Tính cấp thiết của việc nghiên cứu | 03 |
| 1.4. Các tiêu chí kỹ thuật cho giải pháp | 04 |
| 2. Thiết kế và phương pháp nghiên cứu | 05 |
| 2.1. Phân tích so sánh các phương án giải pháp | 05 |
| 2.2. Kiến trúc tổng thể hệ thống | 06 |
| 2.3. Thiết kế kho ngữ liệu đa nguồn và bốn bậc độ tin cậy | 07 |
| 2.4. Thiết kế engine dịch lai ba tầng không dùng từ vựng viết cứng | 08 |
| 2.5. Thiết kế cơ sở dữ liệu và ngân hàng ôn tập | 09 |
| 2.6. Thiết kế trang quản trị và ứng dụng ngoại tuyến | 10 |
| 2.7. Phương pháp kiểm thử và đo lường định lượng | 10 |
| 3. Thực hiện, chế tạo và kiểm tra | 11 |
| 3.1. Số hóa và kiểm chứng kho ngữ liệu đa nguồn | 11 |
| 3.2. Cài đặt engine dịch hai chiều và kiểm thử định lượng | 12 |
| 3.3. Cài đặt cơ sở dữ liệu, ngân hàng câu hỏi và trang quản trị | 13 |
| 3.4. Kiểm thử thực tế đa thiết bị và các vòng cải tiến | 13 |
| 3.5. Khảo sát người dùng và thẩm định của người bản ngữ | 14 |
| 4. Kết quả, kết luận và khả năng ứng dụng | 14 |
| 4.1. Tổng hợp kết quả đối chiếu năm tiêu chí | 14 |
| 4.2. Đánh giá trung thực các hạn chế và phạm vi áp dụng | 15 |
| 4.3. Giá trị đóng góp và khả năng ứng dụng | 15 |
| Tài liệu tham khảo | 16 |

## 1. Vấn đề nghiên cứu cần giải quyết

### 1.1. Bối cảnh và đòi hỏi thực tế

Tiếng Xơ Đăng (mã quốc tế ISO 639-3 `sed`, ngữ hệ Nam Á, nhánh Ba-na Bắc) là ngôn ngữ của đồng bào Xơ Đăng cư trú lâu đời trên vùng đất Tây Nguyên, hiện đứng trước nguy cơ mai một khi thế hệ trẻ dần chuyển sang sử dụng tiếng Việt làm ngôn ngữ chính trong học tập và sinh hoạt hằng ngày. Số hóa ngôn ngữ là một con đường bảo tồn được nhiều quốc gia áp dụng, song với tiếng Xơ Đăng, con đường đó gặp ba rào cản thực tế rất cụ thể.

Thứ nhất, tài liệu số cho tiếng Xơ Đăng cực kỳ hiếm. Nhóm đã kiểm tra thực tế các nền tảng dữ liệu ngôn ngữ và máy dịch phổ biến nhất hiện nay — Google Dịch, bộ dữ liệu đa ngôn ngữ NLLB-200 và FLORES-200, các kho câu đối chiếu OPUS, Tatoeba — đều chưa hề có bộ dữ liệu tiếng Xơ Đăng. Nói cách khác, không thể "mượn" một mô hình dịch máy có sẵn mà phải tự xây kho ngữ liệu có kiểm chứng từ những tài liệu gốc.

Thứ hai, điều kiện sử dụng của học sinh vùng cao rất đặc thù: mạng chập chờn, điện thoại đời cũ, không thể chi trả gói cước hay phần mềm trả phí. Công cụ học tập muốn tới được tay học sinh phải chạy được hoàn toàn ngoại tuyến, nhẹ, và miễn phí.

Thứ ba, kho từ vựng tiếng Xơ Đăng dễ tích lũy lỗi nếu chỉ nhập tay. Cùng một từ có thể được viết nhiều biến thể chính tả theo phương ngữ (vùng Đăk Tô, vùng Tu Mơ Rông, chuẩn chính tả của báo chí bản ngữ); từ đơn âm tiết đồng âm dày đặc (một mặt chữ có thể mang tới mười sáu nghĩa tiếng Việt khác nhau); dữ liệu nhập tay thì thiếu phiên âm, trùng lặp, hoặc ghi chú lẫn vào bảng tính.

### 1.2. Thực trạng kho ngữ liệu và hạn chế của bản trước

Phiên bản ứng dụng từ điển hai chiều chạy ngoại tuyến (PWA) mà nhóm đã xây dựng trước dự án có 1.260 mục từ kèm 1.261 bản ghi âm người bản ngữ, flashcard, trắc nghiệm, trò chơi và chức năng đóng góp từ. Đó là nền tảng tốt nhưng còn ba hạn chế lớn. Về quy mô: kho từ chưa tới một phần mười từ điển in xuất bản năm 2008. Về chất lượng: đóng góp của cộng đồng chỉ được kiểm tra ô trống và dung lượng tệp âm thanh, người quản trị phải mở bảng tính để duyệt bằng mắt. Về dịch thuật: phần dịch ghép từ chọn nghĩa một cách máy móc, khiến một câu lịch sự "xin chào" có thể bị đảo ngược thành cụm sai nghĩa hoàn toàn.

### 1.3. Tính cấp thiết của việc nghiên cứu

Các nguồn tài liệu gốc quý giá nhất của tiếng Xơ Đăng — từ điển in, giáo trình do tổ chức ngôn ngữ học quốc tế biên soạn, kho ngữ âm học thuật, báo chí phát thanh bằng tiếng Xơ Đăng — đang nằm rời rạc ở nhiều định dạng: sách giấy, bản scan, trang web, bảng tính. Nếu không số hóa và kiểm chứng kịp thời, rào cản truy cập sẽ khiến các nguồn này mãi không tới được người học. Đồng thời, không có sản phẩm phần mềm thương mại nào thỏa mãn đồng thời ba yêu cầu: chạy ngoại tuyến, có âm thanh người bản ngữ, và kiểm soát chất lượng kho từ có kiểm chứng nguồn gốc. Từ thực trạng đó, dự án đặt vấn đề nghiên cứu: làm thế nào xây dựng được hệ thống từ điển và công cụ học tập tiếng Xơ Đăng có kho dữ liệu lớn, sạch, truy vết được nguồn gốc từng mục từ; có engine dịch hai chiều ổn định mà không cần huấn luyện mô hình học máy lớn tốn chi phí; và vận hành được trên hạ tầng miễn phí, ưu tiên ngoại tuyến.

### 1.4. Các tiêu chí kỹ thuật cho giải pháp

Từ vấn đề nghiên cứu, nhóm xác định năm tiêu chí kỹ thuật cụ thể để đánh giá giải pháp:

- **Tiêu chí 1 — quy mô và độ tin cậy kho từ:** hợp nhất được toàn bộ nguồn tài liệu học thuật đang có thành một kho chuẩn hóa duy nhất; mọi mục từ truy vết được nguồn gốc; công bố được tỷ lệ mục từ được xác thực bởi ít nhất hai cụm nguồn độc lập và tỷ lệ mục có nguồn học thuật cấp cao nhất.
- **Tiêu chí 2 — chất lượng dịch hai chiều:** độ chính xác đảo chiều (Việt → Xơ Đăng → Việt và chiều ngược) đo tự động trên toàn kho; số mục mất khớp bằng không; không từ vựng nào bị "vá cứng" trong mã nguồn để tri thức không bị lỗi thời mỗi khi kho từ cập nhật.
- **Tiêu chí 3 — công cụ học tập:** ngân hàng câu hỏi trắc nghiệm sinh tự động từ kho từ đã kiểm định, phủ đủ bốn dạng câu hỏi, cân bằng phương án trả lời, không trùng lặp.
- **Tiêu chí 4 — vận hành và tái lập:** ứng dụng biên dịch được và toàn bộ bộ kiểm thử tự động đạt 100%; mọi số liệu kiểm định tính lại được bằng lệnh chạy trực tiếp trên dữ liệu trên đĩa.
- **Tiêu chí 5 — bảo tồn:** bảo toàn 100% bản ghi âm người bản ngữ qua mọi bước hợp nhất; mọi dữ liệu do máy sinh ra đều gắn nhãn chờ duyệt, không tự nâng vào kho chính thức.

## 2. Thiết kế và phương pháp nghiên cứu

### 2.1. Phân tích so sánh các phương án giải pháp

Nhóm đã phân tích ba phương án kỹ thuật cho bài toán dịch hai chiều trên ngôn ngữ ít tài nguyên:

- **Phương án A — huấn luyện mô hình dịch máy thần kinh (NMT):** cần tối thiểu từ 100.000 đến 500.000 cặp câu song ngữ để huấn luyện ổn định. Kho tiếng Xơ Đăng chỉ có cỡ 9.000 mục từ và 6.000 cặp câu, thấp hơn hai đến ba bậc độ lớn. Mô hình huấn luyện trên dữ liệu nhỏ như vậy sẽ quá khớp, sinh ra từ không có thật ("ảo giác") — điều tối kỵ với mục tiêu bảo tồn, và còn tốn chi phí hạ tầng tính toán.
- **Phương án B — tra từ điển và ghép từ cục bộ (kiểu bản trước):** chạy 100% ngoại tuyến, trả kết quả tức thì, nhưng chọn nghĩa cứng một cách máy móc. Khi gặp từ đồng âm dày đặc của tiếng Xơ Đăng, hệ thống dễ rơi vào nghĩa hiếm hoặc nghĩa sai loại từ.
- **Phương án C — kiến trúc lai ba tầng:** tầng 1 tra từ điển và bộ nhớ dịch cục bộ (tức thời, ngoại tuyến); tầng 2 nhờ mô hình ngôn ngữ lớn qua kỹ thuật truy hồi tri thức (RAG) khi có mạng, với tri thức bối cảnh lấy trực tiếp từ kho từ của chính hệ thống; tầng 3 kiểm chứng định lượng tự động sau mỗi thay đổi.

Nhóm lựa chọn phương án C. Lý do: phương án A bất khả thi về dữ liệu và vi phạm tiêu chí bảo tồn; phương án B giữ lại làm lõi của tầng 1 vì ưu thế ngoại tuyến tuyệt đối; phương án C đáp ứng đồng thời năm tiêu chí đã nêu — độ chính xác tầng 1 tuyệt đối trong phạm vi từ điển, tầng 2 giải nhập nhằng theo ngữ cảnh mà không cần huấn luyện mô hình riêng, tầng 3 thay kiểm tra thủ công bằng đo lường lặp lại được.

### 2.2. Kiến trúc tổng thể hệ thống

Hệ thống được thiết kế gồm năm khối chức năng nối tiếp nhau thành một đường ống dữ liệu khép kín: từ kho ngữ liệu đa nguồn, qua engine dịch và công cụ học tập, đến trang quản trị và vòng kiểm duyệt cộng đồng.

| Khối | Chức năng chính | Kỹ thuật cốt lõi |
| :- | :--- | :--- |
| Kho ngữ liệu đa nguồn | Hợp nhất 10 cụm nguồn tài liệu thành một bảng tính chuẩn 13 trang tính, 35.479 dòng | Phân bốn bậc độ tin cậy nguồn; chống trùng lặp ẩn; tách tuyệt đối ngôn ngữ anh em gần mặt chữ; cách ly lỗi nghiêm trọng |
| Engine dịch hai chiều | Tra từ điển, bộ nhớ dịch và giải mã câu tự do theo ba tầng; không dùng từ vựng viết cứng | Gióng hàng từ tự học theo mô hình IBM Model 1; bộ nhớ dịch trên 6.327 cặp câu; giải mã Viterbi với mô hình ngôn ngữ bigram; truy hồi RAG đa nghĩa |
| Cơ sở dữ liệu trực tuyến | 8 bảng chức năng cho vận hành phân tán | Lược đồ chuẩn hóa theo miền chức năng; bảo mật cấp dòng; di chuyển dữ liệu idempotent kèm sao lưu tự động |
| Ngân hàng ôn tập | 2.415 câu trắc nghiệm phủ 32 chủ đề | Bốn dạng câu hỏi sinh tự động từ dữ liệu kiểm định; loại trùng lặp; cân bằng đáp án |
| Ứng dụng PWA và trang quản trị | Học tập ngoại tuyến, âm thanh bản ngữ; quản trị và ghi âm trực tiếp | Bộ nhớ đệm service worker; ghi âm trong trình duyệt; bảng quản trị 6 cột với khung chi tiết từng mục |

* Bảng 1. Kiến trúc tổng thể năm khối chức năng của hệ thống. Nguồn: Tổng hợp từ thiết kế hệ thống và do học sinh tự thực hiện.*

![Hình 1](figures/hinh-1-kien-truc.png)

*Hình 1. Sơ đồ kiến trúc lai ba tầng của hệ thống dịch hai chiều. Nguồn: Sơ đồ được tạo bởi phần mềm và do học sinh tự thực hiện.*

### 2.3. Thiết kế kho ngữ liệu đa nguồn và bốn bậc độ tin cậy

Trái tim của kho dữ liệu là thang bốn bậc độ tin cậy nguồn. **Bậc A** gồm các xuất bản phẩm học thuật và nguồn chính thống: từ điển Việt – Xơ Đăng in năm 2008, giáo trình tiếng Xơ Đăng do tổ chức ngôn ngữ học quốc tế biên soạn năm 1976, cơ sở dữ liệu ngữ âm học thuật, báo chí phát thanh bằng tiếng Xơ Đăng của đài phát thanh quốc gia, và văn bản quy phạm về bộ chữ chính tả của tỉnh. Bậc A là chuẩn đối chiếu chính tả và ngữ nghĩa gốc. **Bậc B** gồm dữ liệu cộng đồng có kiểm soát: kho từ và ghi âm của ứng dụng trước, kho từ điển mở, cặp câu đối chiếu tự động. Bậc B phải chuẩn hóa và đối chiếu chéo với bậc A trước khi nâng trạng thái. **Bậc C** là nguồn mạng xã hội chưa kiểm duyệt, chỉ dùng để đối chiếu tham khảo, không đưa vào kho chính. **Bậc D** là nguồn có rào cản truy cập hợp pháp; dự án ghi nhận công khai "không khai thác" thay vì tìm cách vượt rào.

Ba quy tắc chống trùng lặp ẩn được cài đặt để ngăn "một nguồn tự xác thực cho chính nó": loại trùng bản sao nội bộ; chủ động hạ trọng số khi hai nguồn thực chất là cùng một xuất bản (thí dụ bảng tính nội bộ trùng tới 98,5% từ điển in); gom các kho học thuật cùng xuất xứ thành một họ nguồn khi đánh giá độ độc lập. Đồng thời toàn bộ từ thuộc các ngôn ngữ anh em gần mặt chữ (Hrê, Halang, Rơ Ngao, Jeh, Cua, Ba Na, Jrai) bị lọc bỏ tuyệt đối để không làm nhiễm kho tiếng Xơ Đăng.

### 2.4. Thiết kế engine dịch lai ba tầng không dùng từ vựng viết cứng

Engine dịch được thiết kế theo nguyên tắc: mọi tri thức từ vựng chỉ học từ dữ liệu, không viết cứng trong mã. Tầng 1 gồm bộ chuẩn hóa chính tả thuần cơ chế (chuẩn Unicode NFC, hiệu chỉnh ký tự gõ nhầm, cầu nối biến thể phương ngữ theo quy luật âm vị học đã được công bố) và chỉ mục từ điển hợp nhất. Tầng 2 gồm mô hình gióng hàng từ song hướng tự học theo IBM Model 1 (hai đến ba vòng EM) kết hợp hệ số Dice và PMI trên chính kho câu ví dụ, bộ nhớ dịch khớp chính xác và khớp mờ trên 6.327 cặp câu, bộ nhận diện mẫu câu có khe trống, và bộ giải mã Viterbi chạy trên lưới n-gram của câu với hàm mục tiêu kết hợp điểm khớp từ điển, tiên nghiệm gióng hàng, điểm giải nhập nhằng theo ngữ cảnh và mô hình ngôn ngữ bigram đích. Tầng 3 là cổng kiểm định tự động: kiểm toán đảo chiều toàn kho, bộ 50 câu chuẩn và ma trận 126 tình huống kiểm thử thực tế, chạy lại sau mỗi thay đổi.

### 2.5. Thiết kế cơ sở dữ liệu và ngân hàng ôn tập

Cơ sở dữ liệu trực tuyến được chuẩn hóa thành 8 bảng chức năng: quản trị viên, chủ đề học tập, mục từ điển, câu hỏi trắc nghiệm, thẻ luyện tập, đóng góp cộng đồng, kiểm duyệt chất lượng và kho hỏi đáp. Mọi bảng bật bảo mật cấp dòng (người dùng thường chỉ đọc, quản trị viên mới ghi), kèm quy trình nâng cấp ba bước an toàn: sao lưu toàn bộ ra tệp, chạy di chuyển dữ liệu idempotent (chạy lại nhiều lần không lỗi), rồi nạp dữ liệu chuẩn hóa với chế độ bảo toàn mọi chỉnh sửa tay trên bản trực tuyến.

Ngân hàng ôn tập được thiết kế sinh tự động từ kho từ đã kiểm định theo bốn dạng: dịch Việt → Xơ Đăng, dịch ngược Xơ Đăng → Việt, điền từ vào câu ví dụ thật, và dùng từ đúng ngữ cảnh theo chủ đề. Script sinh tự loại trùng lặp câu hỏi, phát hiện câu có hai đáp án đúng, và cân bằng vị trí đáp án đúng.

### 2.6. Thiết kế trang quản trị và ứng dụng ngoại tuyến

Trang quản trị được thiết kế lại thành bảng 6 cột gọn (từ vựng, chủ đề, giọng đọc, trạng thái, thao tác) với khung chiếu chi tiết trượt vào từ bên phải, thay cho bố cục cũ phải cuộn ngang. Phòng thu ghi âm cho phép quản trị viên thu giọng đọc ngay trong trình duyệt và lưu trực tiếp gắn với đúng mục từ đang mở. Ứng dụng học tập là PWA cài được lên màn hình điện thoại, dùng được ngoại tuyến sau lần truy cập đầu có mạng, với 1.260 bản ghi âm bản ngữ đóng gói sẵn.

### 2.7. Phương pháp kiểm thử và đo lường định lượng

Mọi chỉ số của dự án đều đo bằng script tự động chạy trên chính dữ liệu trên đĩa, không dùng số ước lượng thủ công: kiểm toán đảo chiều toàn kho 9.203 mục, đánh giá 5.822 cặp câu song ngữ, giải mã Viterbi thuần trên 200 câu lấy mẫu, bộ 50 câu chuẩn chia 8 nhóm, ma trận 126 tình huống kiểm thử thực tế phủ 12 phương diện (chữ hoa, không dấu, tên riêng, phương ngữ, ngữ cảnh...), kiểm chứng thống kê kho từ bằng script đọc trực tiếp từng ô bảng tính, và bộ kiểm thử phần mềm chạy trên mọi thay đổi mã.

## 3. Thực hiện, chế tạo và kiểm tra

### 3.1. Số hóa và kiểm chứng kho ngữ liệu đa nguồn

Hai tài liệu sách in gốc được số hóa bằng đường ống thuần Node.js bốn giai đoạn, không phụ thuộc thư viện ngoài: tách ảnh trang gốc khỏi tệp PDF bản scan không suy hảo; nhận dạng quang học theo lô nhỏ bảo toàn số trang, vần và chỉ số từ đồng âm; ghép các mục từ vắt qua hai trang sách kèm chuẩn hóa Unicode NFC toàn bộ; và hậu kiểm thị giác vòng hai bằng mô hình hiệu năng cao đối chiếu trực tiếp ảnh gốc trên trang ngẫu nhiên phân tầng.

Kết quả số hóa: 5.344 dòng mục từ và 4.058 cặp ví dụ đầy đủ từ từ điển in 2008 (toàn bộ 601 trang có nội dung), 302 câu hội thoại tam ngữ Xơ Đăng – Việt – Anh từ giáo trình 1976. Hậu kiểm trên 30 trang ngẫu nhiên phát hiện đúng 1 lỗi ký tự duy nhất, tương đương tỷ lệ tương đồng 99,96%. Quá trình còn phát hiện và cách ly 11 dòng tiếng Jeh do nhà xuất bản in lẫn một trang sách khác vào giáo trình 1976, và hiệu chỉnh tự động 36 lỗi dấu in mờ.

Kho hợp nhất sau áp dụng bộ chống trùng lặp ẩn đạt **9.203 mục từ chính** trong tổng thể 35.479 dòng dữ liệu. Kết quả kiểm định: **42,13%** mục từ được xác thực bởi từ hai cụm nguồn độc lập trở lên; **65,14%** có nguồn học thuật bậc A; **78,10%** đạt trạng thái sẵn dùng (đã xác thực đa nguồn, chuẩn bậc A, khôi phục được từ sách in, hoặc gióng câu đạt ngưỡng); **21,90%** còn lại gắn nhãn công khai "chờ giáo viên bản ngữ duyệt". Độ phủ âm thanh bản ngữ trên ứng dụng đạt 1.260/1.260 mục (100%) và toàn bộ mã định danh giọng đọc gốc được bảo toàn qua bước hợp nhất. Kho mở rộng 25.801 dòng đạt 79,43% sẵn dùng; 899 dòng nhiễu được phát hiện và cách ly chủ động thay vì xóa mất dấu vết.

* Bảng 2. Kết quả kiểm chứng nguồn gốc kho từ điển 9.203 mục từ. Nguồn: Kết quả chạy script kiểm định thống kê độc lập và do học sinh tự thực hiện.*

![Hình 2](figures/hinh-2-kiem-chung.png)

*Hình 2. Kết quả kiểm chứng nguồn gốc và độ phủ âm thanh bản ngữ trên kho từ điển 9.203 mục từ. Nguồn: Biểu đồ được tạo bởi phần mềm và do học sinh tự thực hiện.*

| Chỉ số kiểm chứng | Kết quả đo |
| :--- | :---: |
| Mục từ xác thực từ 2 cụm nguồn độc lập trở lên | 42,13% |
| Mục từ có nguồn học thuật bậc A | 65,14% |
| Mục từ sẵn dùng (đã kiểm định) | 78,10% |
| Mục từ chờ giáo viên bản ngữ duyệt | 21,90% |
| Độ phủ bản ghi âm bản ngữ trên ứng dụng | 100% |

### 3.2. Cài đặt engine dịch hai chiều và kiểm thử định lượng

Engine được xây theo ba giai đoạn rồi tái cấu trúc lần hai để xóa hoàn toàn "nợ kỹ thuật" từ vựng viết cứng. Kiến trúc cuối cùng học 100% tri thức từ kho từ điển khi khởi tạo chỉ mục (khoảng 1,8 giây cho 9.203 mục), không chứa bảng từ vựng hay nghĩa cố định nào trong mã nguồn lẫn trong lời nhắc gửi cho tầng AI.

Bộ kiểm định chạy một lệnh trên toàn kho, cho kết quả:

* Bảng 3. Kết quả kiểm định định lượng engine dịch hai chiều. Nguồn: Kết quả chạy bộ kiểm định tự động và do học sinh tự thực hiện.*

| Chỉ số đo (toàn kho 9.203 mục) | Kết quả |
| :--- | :---: |
| Đảo chiều Việt → Xơ Đăng → Việt (khớp nguyên văn / tương thích đồng nghĩa–đồng âm) | 72,15% / 99,97% |
| Đảo chiều Xơ Đăng → Việt → Xơ Đăng (khớp nguyên văn / tương thích) | 73,28% / 100,00% |
| Số mục mất khớp hoàn toàn | 0 (cả hai chiều) |
| 5.822 cặp câu song ngữ khớp qua bộ nhớ dịch | 97,37% / 97,29% |
| Giải mã Viterbi thuần (200 câu lấy mẫu): độ phủ token / F1 | 96,32% / 74,02% (chiều Việt → Xơ Đăng); 95,13% / 73,89% (chiều ngược) |
| Độ trễ giải mã câu mới, trung vị / p95 | 2,16 ms / 4,73 ms (toàn chuỗi) |
| Bộ kiểm chuẩn 50 câu (8 nhóm) | 42/50 đạt (84%) |
| Ma trận 126 tình huống thực tế: độ phủ từ (kho đầy đủ / gói tĩnh) | 90,46% / 68,62% |
| Bảng từ vựng viết cứng trong mã engine | 0 (trước đây 3 bảng ~36 mục) |

![Hình 3](figures/hinh-3-dich-thuat.png)

*Hình 3. Kết quả kiểm định engine dịch hai chiều trên toàn kho và ma trận 126 tình huống kiểm thử thực tế. Nguồn: Biểu đồ được tạo bởi phần mềm và do học sinh tự thực hiện.*

Ghi chú trung thực: khoảng 28% chênh lệch giữa khớp nguyên văn và khớp tương thích phản ánh tính đa nghĩa, đồng âm thực tế của ngôn ngữ (nhiều từ Việt cùng ánh xạ về một mặt chữ Xơ Đăng đa nghĩa), không phải lỗi dịch. Tám câu còn lại của bộ 50 câu chuẩn lệch vì các cụm chào hỏi thông dụng chưa có đầu mục nguyên khối trong kho và các cặp đồng nghĩa hợp lệ.

### 3.3. Cài đặt cơ sở dữ liệu, ngân hàng câu hỏi và trang quản trị

Cơ sở dữ liệu trực tuyến 8 bảng chức năng được cài đặt đầy đủ bảo mật cấp dòng, kèm bộ script sao lưu toàn bộ 14 bảng và di chuyển dữ liệu idempotent. Ngân hàng câu hỏi sinh tự động đạt **2.415 câu phủ 32 chủ đề học tập**, gồm 774 câu dịch Việt → Xơ Đăng, 852 câu dịch ngược, 492 câu điền từ vào câu ví dụ và 297 câu dùng từ theo ngữ cảnh; 0 câu trùng lặp, 0 câu hai đáp án đúng, đáp án đúng cân bằng trên bốn vị trí (25,8% / 24,6% / 25,2% / 24,3%). Trang quản trị mới với bảng 6 cột, khung chi tiết từng mục từ và phòng thu ghi âm lưu trực tiếp đã được kiểm thử trên trình duyệt thật ở hai kích thước màn hình (1440×900 và 390×844): 0 lỗi console, 0 lỗi mạng, không tràn ngang trên điện thoại.

### 3.4. Kiểm thử thực tế đa thiết bị và các vòng cải tiến

Vòng kiểm thử sử dụng thực tế 26 tình huống đã phát hiện một chuỗi lỗi mà nhóm sửa theo đúng chu trình "kiểm tra — phát hiện — sửa tận gốc — kiểm tra lại". Vòng 1: hiện tượng "xin chào" bị dịch ngược sai nghĩa do tiểu từ lịch sự "xin" bị ánh xạ vào động từ "xin"; nhóm xử lý tận gốc bằng bộ nhớ dịch và chuẩn hóa theo quy luật ngôn ngữ thay vì vá từng câu. Vòng 2: đo thấy bảng từ vựng cứng trong mã khiến kết quả lệch mỗi lần kho từ cập nhật; nhóm tái cấu trúc toàn bộ engine sang thế hệ không dùng từ vựng viết cứng, kết quả độ phủ ma trận 126 tình huống tăng từ 88,95% lên 90,46% và xóa hết mục mất khớp. Vòng 3: kiểm định kho phát hiện 29 mục lỗi nghiêm trọng và 59 ký tự gõ nhầm dấu trăng/dấu mũ ngược trong dữ liệu gốc; nhóm cách ly sang trang tính riêng giữ nguyên vết để giáo viên đối chiếu và tự động hiệu chỉnh ở các cột chuẩn. Vòng 4: kiểm tra bảo mật chéo độc lập đề xuất 6 bản vá (giới hạn kích thước dữ liệu gửi lên worker, che ghi chú duyệt khỏi dữ liệu công khai, phân trang truy vấn); cả 6 bản vá được cài đặt và xác minh lại. Kết quả cuối: 19/26 lỗi sửa dứt điểm, 6 lỗi tồn đọng đều thuộc nhóm bổ sung kho từ bản ngữ hoặc tối ưu tương lai, không lỗi nào ảnh hưởng vận hành.

Bộ kiểm thử tự động đạt **44 tệp kiểm thử, 328 bài đạt** (3 bài bỏ qua do phụ thuộc môi trường) trong 33 giây; bản dựng sản xuất hoàn tất trong 4,6 giây, gói ứng dụng chính nén 45,9 kB. Ba cổng kỹ thuật (kiểm tra kiểu, kiểm thử, biên dịch) đều đạt 100% ở lần chạy cuối.

### 3.5. Khảo sát người dùng và thẩm định của người bản ngữ

[CẦN BỔ SUNG SỐ LIỆU THỰC TẾ: khảo sát độ dễ dùng với học sinh và kết quả chấm của người bản ngữ đối với các mục từ gắn nhãn chờ duyệt — chưa có số liệu trong repo, cần thu thập trước khi nộp]

## 4. Kết quả, kết luận và khả năng ứng dụng

### 4.1. Tổng hợp kết quả đối chiếu năm tiêu chí

* Bảng 4. Tổng hợp kết quả đạt được đối chiếu năm tiêu chí kỹ thuật đặt ra. Nguồn: Tổng hợp từ kết quả kiểm định và do học sinh tự thực hiện.*

| Tiêu chí | Mục tiêu | Kết quả đạt được |
| :- | :--- | :--- |
| 1. Quy mô và độ tin cậy kho từ | Hợp nhất toàn bộ nguồn, truy vết nguồn gốc | 35.479 dòng / 9.203 mục từ; 42,13% đa nguồn; 78,10% sẵn dùng |
| 2. Chất lượng dịch hai chiều | Đảo chiều ổn định, 0 mục mất khớp, 0 từ vựng cứng | 99,97–100% tương thích; 0 mất khớp; 0 bảng cứng |
| 3. Công cụ học tập | Ngân hàng câu hỏi phủ đủ, cân bằng | 2.415 câu / 32 chủ đề; 0 trùng lặp; đáp án cân bằng ~25% |
| 4. Vận hành và tái lập | Kiểm thử 100%, số liệu tái lập được | 44 tệp / 328 bài đạt; mọi chỉ số có script tái lập |
| 5. Bảo tồn | Bảo toàn âm thanh, gắn nhãn chờ duyệt | 1.260/1.260 ghi âm (100%); 21,90% mục gắn nhãn chờ duyệt |

Sản phẩm hoàn chỉnh gồm: kho dữ liệu 35.479 dòng chuẩn hóa 100% Unicode NFC với 9.203 mục từ truy vết được nguồn gốc; engine dịch hai chiều ba tầng không từ vựng cứng với độ tương thích đảo chiều 99,97–100% và 0 mục mất khớp; ứng dụng PWA học tập ngoại tuyến với 1.260 bản ghi âm bản ngữ; trang quản trị ghi âm trực tiếp; cơ sở dữ liệu 8 bảng chức năng kèm sao lưu tự động; và ngân hàng 2.415 câu ôn tập 32 chủ đề.

### 4.2. Đánh giá trung thực các hạn chế và phạm vi áp dụng

Ba hạn chế chính. Thứ nhất, kho ngữ liệu vẫn nhỏ so với nhu cầu dịch câu tự do: độ khớp nguyên văn đảo chiều mới đạt 72–73%, vì bản chất đa nghĩa của ngôn ngữ cộng với kho câu hội thoại tự nhiên còn ít; các cụm chào hỏi thông dụng chưa có đầu mục nguyên khối. Thứ hai, 2.015 mục từ (21,9%) tuy đúng mặt chữ và có truy vết nguồn nhưng chưa được người bản ngữ duyệt lần cuối. Thứ ba, khảo sát trải nghiệm người dùng thực tế chưa thực hiện được. Ngoài ra tầng AI cần mạng: khi ngoại tuyến hệ thống trả bản ghép từ thay vì bản dịch ngữ cảnh. Các số liệu hiệu năng đo trên máy tính cá nhân của nhóm; kết quả trên máy khác có thể chênh lệch phần cứng.

### 4.3. Giá trị đóng góp và khả năng ứng dụng

Với học tập và đời sống: học sinh vùng cao có công cụ tự học tiếng Xơ Đăng miễn phí, chạy ngoại tuyến trên điện thoại cũ, có âm thanh bản ngữ và 2.415 câu luyện tập theo chủ đề lớp học; giáo viên có trang quản trị duyệt nội dung, ghi âm và theo dõi đóng góp mà không cần mở bảng tính thủ công.

Với bảo tồn ngôn ngữ: kho từ điển 9.203 mục truy vết được nguồn gốc từng mục là tài sản ngôn ngữ kiểm chứng độc lập được — điều chưa nguồn số hóa nào của tiếng Xơ Đăng hiện có. Thang bốn bậc độ tin cậy nguồn, ba quy tắc chống trùng lặp ẩn và quy trình cách ly lỗi thay vì xóa là quy trình mẫu có thể áp dụng cho việc số hóa các ngôn ngữ dân tộc thiểu số khác trong hoàn cảnh dữ liệu tương đồng.

Về hướng phát triển: thu thêm câu hội thoại tự nhiên từ người bản ngữ để nâng độ khớp nguyên văn; hoàn tất vòng duyệt của giáo viên cho 21,9% mục còn lại; xuất bản gói runtime ngoại tuyến đầy đủ 9.203 mục; chuyển khâu dựng chỉ mục sang Web Worker để không chặn giao diện trên máy cấu hình thấp; và thử nghiệm kiến trúc lai với các ngôn ngữ thiểu số khác.

## TÀI LIỆU THAM KHẢO

1. Lê Đông, Tạ Văn Thông (2008), *Từ điển Việt – Xơ Đăng*, Nhà xuất bản Văn Hoá Thông Tin, Hà Nội.
2. Kenneth D. Smith (1976), *Sedang Language Lessons*, Summer Institute of Linguistics, Hoa Kỳ.
3. Kenneth D. Smith (1979), *Sedang Grammar: Phonological and Syntactic Structure*, Pacific Linguistics Series B No. 50, Đại học Quốc gia Úc, Canberra.
4. Kenneth D. Smith (2000), *Sedang Dictionary with English, Vietnamese, and French Glossaries*, Summer Institute of Linguistics, Hoa Kỳ.
5. Paul Sidwell (2015), *Lexibank sidwellbahnaric*, Zenodo.
6. Ilia Peiros (2004), *Lexibank peirosaustroasiatic*, Zenodo.
7. Nguyễn Ngọc Chinh, Bùi Thị Dịu (2017), *So sánh câu nghi vấn trong tiếng Việt và tiếng Xơ Đăng*, Tạp chí Khoa học và Công nghệ, Đại học Đà Nẵng.
8. Ủy ban nhân dân tỉnh Kon Tum (2023), *Quyết định số 748/QĐ-UBND ban hành chương trình bồi dưỡng tiếng dân tộc thiểu số trên địa bàn tỉnh*, Kon Tum.
9. Ban Dân tộc, Đài Tiếng nói Việt Nam, *Cổng báo điện tử và phát thanh tiếng Xơ Đăng*, Hà Nội.
10. Christopher D. Manning, Hinrich Schütze (1999), *Foundations of Statistical Natural Language Processing*, MIT Press, Cambridge.
11. Peter F. Brown và cộng sự (1993), *The Mathematics of Statistical Machine Translation: Parameter Estimation*, Computational Linguistics, số 19(2).
12. David Vilar và cộng sự (2006), *Quantitative Evaluation of Machine Translation Systems*, Statistics and Computing, số 16.
13. Unicode Consortium (2025), *The Unicode Standard and Normalization Forms*, Unicode Consortium.
