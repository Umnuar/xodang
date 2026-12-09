# BÁO CÁO CHỨNG MINH NGUỒN GỐC, PHƯƠNG PHÁP THU THẬP VÀ ĐỘ CHÍNH XÁC CỦA KHO TÀI LIỆU TIẾNG XƠ ĐĂNG

**Tên dự án:** Hệ thống Từ điển và Công cụ Học tập Tiếng Xơ Đăng (`tudien-xedang`)  
**Mã ngôn ngữ chuẩn quốc tế:** ISO 639-3 `sed` · Glottolog `seda1262` *(thay thế mã cũ `seda1248` đã ngừng hoạt động — HTTP 410 Gone)*  
**Phạm vi kiểm chứng:** Toàn bộ kho bảng tính chuẩn hóa (`6` tệp `.xlsx`), dữ liệu ứng dụng (`public/data/*.json`), kho ghi âm người bản ngữ (`public/audio/` và `public/audio-pack.bin`) và bộ mã kiểm định trong kho lưu trữ  
**Công cụ tái lập số liệu độc lập:** `node scripts/verify-provenance-stats.mjs` *(100% số liệu trong báo cáo được tính trực tiếp từ tệp trên đĩa, không ước lượng thủ công)*

---

## TÓM TẮT ĐIỀU HÀNH (DÀNH CHO HỘI ĐỒNG GIÁM KHẢO)

Báo cáo này cung cấp đầy đủ bằng chứng học thuật, bằng chứng kỹ thuật và số liệu định lượng tái lập được nhằm khẳng định rằng toàn bộ kho ngữ liệu tiếng Xơ Đăng của dự án được xây dựng từ **các xuất bản phẩm học thuật, tài liệu nhà nước, cơ quan báo chí chính thống và bản ghi âm của người bản ngữ có thật**, được đối chiếu chéo đa nguồn nghiêm ngặt và **không bịa đặt hay tự sinh ngữ liệu tùy tiện**.

| STT | Chỉ tiêu kiểm chứng định lượng | Kết quả đo thực tế trên đĩa | Tỷ lệ / Ghi chú xác minh |
| :-: | :--- | :---: | :--- |
| 1 | Tổng quy mô kho từ điển tổng (`tu-dien-xo-dang-tong.xlsx`, 13 trang tính) | **35.479 dòng dữ liệu** (`326.298` ô) | `100,00%` chuẩn Unicode NFC (`0` lỗi NFC); `0` rác chân trang web |
| 2 | Tổng mục từ Việt – Xơ Đăng chính sau lọc trùng (`Tu_Dien`) | **9.203 mục từ** | `3.914` từ đơn / `5.289` cụm Việt; `3.820` từ đơn / `5.383` cụm Xơ Đăng |
| 3 | Mục từ xác thực đa nguồn độc lập (`>= 2` cụm nguồn, đã chống trùng ẩn) | **3.877 / 9.203 mục** | **`42,13%`** (`3.557` đạt 2 cụm; `295` đạt 3 cụm; `25` đạt 4 cụm) |
| 4 | Mục từ có nguồn học thuật / chính thống Cấp A (`Tier A`) | **5.995 / 9.203 mục** | **`65,14%`** (từ VXD 2008, SED 1976, VOV4, QĐ 748, Chinh & Dịu 2017) |
| 5 | Mục từ đạt trạng thái đã xác thực / chuẩn Cấp A / khôi phục / gióng chặt | **7.188 / 9.203 mục** | **`78,10%`** sẵn dùng; **`2.015` mục (`21,90%`)** gắn nhãn chờ giáo viên duyệt |
| 6 | Mục từ xác thực xuất hiện `>= 2` lượt trên báo chí đương đại VOV4 | **3.541 / 9.203 mục** | **`38,48%`** trên kho `1.920` bài thuần Xơ Đăng (`11.086` câu; `391.593` từ) |
| 7 | Độ phủ bản ghi âm người bản ngữ trên ứng dụng hiện hành (`words.json` + `phrases.json`) | **1.260 / 1.260 mục** | **`100,00%`** khớp tệp trên đĩa (`1.261` bản ghi `.webm` trong `public/audio/`) |
| 8 | Bảo toàn mã định danh giọng đọc bản ngữ khi hợp nhất vào `tu-dien-xo-dang-tong.xlsx` | **1.242** (`Tu_Dien`) + **14** (`Loi_P0_Can_Sua`) | **`100,00%`** khớp tệp thực tế trên đĩa (`0` bản ghi âm bị thất lạc) |
| 9 | Độ chính xác kho ngữ liệu mở rộng (`6` trang tính, `25.801` dòng) | **20.495 / 25.801 dòng** | **`79,43%`** sẵn dùng (`4.811` từ/cụm + `15.684` câu); `4.407` chờ chốt nghĩa; `899` cách ly |
| 10 | Cách ly lỗi nghiêm trọng (`P0`) từ tệp thu thập ban đầu (`Từ Điển.xlsx`) | **29 mục `P0` bị cách ly riêng** | `0` mục `P0` lọt vào bảng từ điển chính `Tu_Dien` |

---

## I. HỆ THỐNG NGUỒN TÀI LIỆU GỐC VÀ CHỨNG MINH XUẤT XỨ

### 1.1. Thang phân cấp độ tin cậy nguồn dữ liệu

Mọi tài liệu đưa vào kho đều được gắn mã định danh nguồn (`source_id`), nhãn phương ngữ và xếp hạng theo 4 bậc tin cậy nghiêm ngặt:

- **Cấp A (`Tier A` — Chuẩn học thuật và chính thống):** Từ điển in do viện nghiên cứu ngôn ngữ và nhà ngôn ngữ học chuyên ngành biên soạn, có giấy phép xuất bản hoặc lưu trữ học thuật quốc tế (Viện Ngôn ngữ học, SIL International, SEAlang, Lexibank, *Mon-Khmer Studies*, *Pacific Linguistics*); cơ quan báo chí phát thanh tiếng Xơ Đăng của Đài Tiếng nói Việt Nam (VOV4); văn bản quy phạm giáo dục của UBND tỉnh Kon Tum (`QĐ 748/QĐ-UBND` năm 2023 và `QĐ 03/QĐ-UB` năm 1981). Được dùng làm chuẩn đối chiếu chính tả và ngữ nghĩa gốc.
- **Cấp B (`Tier B` — Dữ liệu thực hành, cộng đồng mở và gióng thống kê có kiểm soát):** Kho từ vựng – ghi âm bản ngữ ban đầu của ứng dụng (`Từ Điển.xlsx`), Wiktionary tiếng Xơ Đăng / Kaikki JSONL, các cặp câu báo chí gióng tự động VOV4 ↔ VOV.vn. Bắt buộc chuẩn hóa Unicode NFC, kiểm duyệt lỗi và đối chiếu chéo với Cấp A trước khi nâng trạng thái xác thực.
- **Cấp C (`Tier C` — Nguồn mạng xã hội / ngữ liệu thô chưa có văn bản chuẩn):** Fanpage, video ngắn trên mạng xã hội hoặc bản thu không kèm nguyên văn Xơ Đăng. Không đưa vào kho từ điển chính thức.
- **Cấp D (`Tier D` — Nguồn có rào cản truy cập / chưa khai thác):** Các cổng yêu cầu đăng nhập hoặc chặn truy cập tự động (`tudien.vov.gov.vn`, `SIL LCDD_17` gặp HTTP 403, `StarLing nobet` trả 0 bản ghi). Dự án **không vượt rào xác thực**, ghi nhận minh bạch `0` mục đưa vào kho.

### 1.2. Hồ sơ xuất xứ chi tiết từng nguồn tài liệu đã thu thập và kiểm chứng

| STT | Cụm / Mã nguồn | Tên tài liệu, tác giả, đơn vị xuất bản & định danh gốc | Cấp | Quy mô thô đo được | Đóng góp đã xác minh trong kho hợp nhất |
| :-: | :--- | :--- | :-: | :--- | :--- |
| 1 | `VXD2008` | **Từ điển Việt – Xơ Đăng** — Lê Đông & Tạ Văn Thông, NXB Văn Hoá Thông Tin, Hà Nội, 2008 (Quỹ Hợp tác địa phương Đại sứ quán Phần Lan tài trợ; GPXB `871-2008/CXB/08/02 137/VHTT`, in 500 cuốn; `601/601` trang có nội dung). Tệp số hóa: `docs/tu-dien-viet-xo-dang-2008.xlsx`. | **A** | `5.973` dòng nghĩa; `5.344` dòng mục từ (`5.058` mục từ Việt duy nhất); `4.058` cặp ví dụ song ngữ đầy đủ | Nền chuẩn phương ngữ Kon Tum / Đăk Tô (`5.940` mục trong `Tu_Dien`); khôi phục `1.031` mục bị cắt cụt/thiếu của tệp cũ; bảo toàn đầy đủ số trang sách gốc |
| 2 | `SED1976` | **Sedang Language Lessons / *'Bái Hòk Tơpui Rơtéang*** — Kenneth D. Smith, Summer Institute of Linguistics (SIL), 1967 (sửa chữa 1976; `39` trang scan). Hồ sơ lưu trữ: `sil.org/resources/archives/30999`. Tệp số hóa: `docs/bai-hoc-tieng-se-dang-1976.xlsx`. | **A** | `302` câu hội thoại tam ngữ Xơ Đăng–Việt–Anh (Bài 1–62); `16` cặp đối âm Đăk Tô ↔ Tu Mơ Rông; `40` mục lời mở đầu & thư mục 24 đầu sách SIL | Cơ sở chứng minh quy luật biến âm phương ngữ (`16` cặp chuẩn); đóng góp `302` câu tam ngữ vào `Kho_Cau_Mau_Song_Ngu`; tách riêng `11` dòng trang PDF 26 tiếng Jeh đóng nhầm |
| 3 | `VOV4` | **Báo điện tử & Phát thanh Tiếng Xơ Đăng — Ban Dân tộc VOV4 (Đài Tiếng nói Việt Nam)** tại `https://vov4.vov.vn/xodang/`. Khai thác `9` chuyên mục thuần văn bản & văn nghệ dân gian (*Y tế – Sức khỏe, Nông thôn mới, Nhà nông, Văn hóa, Chính sách & Cuộc sống, Thời sự – Xã hội, Sân khấu truyền thanh, Văn nghệ dân gian Hơ'muăn, Phát thanh*). | **A** | Thu thập `2.126` bài (`5.303` URL), loại bỏ `206` bài thuộc `3` mục clip/ca nhạc để tránh lẫn tiếng Mnông/K'Ho → giữ **`1.920` bài thuần Xơ Đăng** (`11.086` câu văn xuôi; `391.593` lượt từ) | Xác thực `3.541` mục từ (`>= 2` lượt); liên kết `485` biến thể chính tả VOV4; trích `1.800` cụm từ thuật ngữ, `11.086` câu đầy đủ (`7.826` câu gắn nhãn ngữ pháp) và `1.755` từ KWIC chờ duyệt |
| 4 | `SMITH_CORPUS` & PDF bình duyệt | **SEAlang Mon-Khmer Database (`Smi2000`)**, **Lexibank** (`sidwellbahnaric` 2015/2024; `peirosaustroasiatic` 2004/2024), **Kenneth D. Smith** (`PL-B50` 1979; `MKS 3:108–129` 1969 *Sedang Affixation*; `MKS 4:43–62` 1973; `MKS 5:165–194` 1976 *Pronouns & Animal Folk Taxonomy*). | **A** | `3.025` mục IPA SEAlang + `209` mục Lexibank Sidwell + `102` mục Lexibank Peiros + `537` loài động vật `MKS 5` + `124` phụ tố `MKS 3` + `61` mục `MKS 4` + `5` đại từ `MKS 5` | Gộp lọc trùng thành **`4.023` mục** tại `Tu_Vung_Hoc_Thuat_IPA` (`3.804` đạt chuẩn `Tier A`: `1.187` khớp `VXD 2008` + `2.617` mục Anh–IPA mới) + `101` câu ngữ pháp học thuật |
| 5 | `QD748` & `CHINH_DIU_2017` | **Quyết định 748/QĐ-UBND** (18/12/2023) UBND tỉnh Kon Tum — Phụ lục 3 (Chương trình bồi dưỡng tiếng Xê Đăng 450 tiết, quy chuẩn bộ chữ `QĐ 03/QĐ-UB` 1981); **Nguyễn Ngọc Chinh & Bùi Thị Dịu** (2017), *So sánh câu nghi vấn trong tiếng Việt và tiếng Xơ Đăng*, Tạp chí KH&CN ĐH Đà Nẵng (người bản ngữ Brao Bok, Nhát Lisa kiểm định). | **A** | `21` cặp thuật ngữ/cấu trúc QĐ 748 (đã lọc bỏ Ba Na, Giẻ-Triêng, Gia Rai); `56` mẫu câu nghi vấn song ngữ chuẩn chính tả VXD 2008 | Đóng góp trực tiếp `19` mục từ chuẩn QĐ 748, `14` mục từ/hư từ nghi vấn Chinh & Dịu vào `Tu_Dien` và `56` câu mẫu chuẩn vào `Kho_Cau_Mau_Song_Ngu` |
| 6 | Nhánh địa phương nhóm Xơ Đăng | **Gregerson & Smith (1973)** *The Development of Todrah Register* (`MKS 4:143–184`); **Rosetta Project** Swadesh `tdr.txt`; **Cổng thông tin Sở DT&TG tỉnh Quảng Ngãi** (văn hóa Ca Dong); **Wiktionary sống** mục `tdr` & `moo`. | **A / B** | `326` Tơ Đrá Didrá + `289` Tơ Đrá Mơdra + `95` Rosetta `tdr` + `13` Ca Dong + `154` đầu mục Wiki `tdr` + `8` đầu mục Wiki `moo` | Tách riêng hoàn toàn thành **`885` mục** tại bảng `Tu_Vung_Dia_Phuong_Xo_Dang` (`720` mục đạt chuẩn: `710` Tơ Đrá `Tier A` + `10` Ca Dong sạch), không trộn vào tiếng Xơ Đăng phổ thông |
| 7 | `VOV4 ↔ VOV.vn` | **Kho tin song ngữ đối chiếu tự động** giữa `1.920` bài tiếng Xơ Đăng VOV4 và `1.403` bài tiếng Việt cùng kỳ (`392` bài `vov4.vov.vn` + `1.011` bài `vov.vn`). | **B** | `1.403` bài Việt (`0` chặn/lỗi) → `423` cặp bài ứng viên (`2.364` câu thô) | Qua cổng lọc neo thực thể/số liệu trên tiêu đề và `score >= 5,5`, chỉ nhận **`212` cặp câu tinh khiết** (`55` tiêu đề + `157` thân bài), **`10` từ đơn báo chí mới** và gợi ý nghĩa cho cụm VOV4 |
| 8 | `TUDIEN_APP` & Kho ghi âm bản ngữ | **Bảng từ vựng & kho ghi âm ứng dụng** (`docs/Từ Điển.xlsx`: `Tu_Dien`, `Copy of Sheet1`, `Data.Củ`, `Data_Tracnghiem`, `Game`, `Data_Chat`; `public/data/words.json`, `phrases.json`; `public/audio/*.webm`). | **B** | `7.619` dòng dữ liệu bảng tính (`1.261` `Tu_Dien`, `5.038` `Copy of Sheet1`, `1.013` `Data.Củ`...); `1.261` bản ghi âm `.webm` bản ngữ | `1.242` mục có giọng đọc bảo toàn tại `Tu_Dien` (`14` mục `P0` giữ nguyên ID giọng đọc tại `Loi_P0_Can_Sua`); cung cấp `100%` âm thanh cho `1.260` mục trên ứng dụng web |
| 9 | `WIKTIONARY_SED` | **Wiktionary tiếng Việt / Kaikki.org JSONL** (thể loại *Mục từ tiếng Xơ Đăng*). | **B** | `598` mục JSONL / `602` nghĩa chuẩn hóa + `313` câu ví dụ | Tham gia đối chiếu nghĩa & câu ở tầng `Tier B`; không tự nâng lên `Tier A` khi nguồn gốc trùng `VXD 2008` |

*(Ghi chú bổ sung về phạm vi tìm kiếm: Dự án cũng đã kiểm chứng thực tế rằng các nền tảng NLP và kho ngữ liệu mở toàn cầu gồm Google Translate, Meta NLLB-200, FLORES-200, MADLAD-400, OPUS, Tatoeba, GlotLID v4, PARADISEC, ELAR, Pangloss CNRS và Webonary hiện **không có** bộ dữ liệu tiếng Xơ Đăng `sed`. Điều này khẳng định kho ngữ liệu của dự án không thể và không được sao chép từ các mô hình dịch máy phổ thông.)*

---

## II. QUY TRÌNH THU THẬP, SỐ HÓA, CHỐNG TRÙNG ẨN VÀ KIỂM ĐỊNH

### 2.1. Quy trình số hóa sách in gốc và hậu kiểm chéo hai mô hình (`scripts/pdf-to-excel/`)

Hai tài liệu sách in nền tảng (*Từ điển Việt – Xơ Đăng 2008*, 602 trang scan JPEG không có lớp văn bản; và *Bài học Tiếng Sedang 1976*, 39 trang scan) được chuyển hóa bằng đường ống `4` giai đoạn thuần Node.js (`0` thư viện ngoài):

1. **Tách ảnh không suy hao (`extract-pages.mjs`):** Rút luồng JPEG gốc `/DCTDecode` đúng thứ tự cây trang PDF, không nén lại, sinh `manifest.json`.
2. **Nhận dạng quang học đa phương thức theo lô (`batch <= 5` trang):** Trích xuất cấu trúc JSON bảo toàn số trang, vần, chỉ số từ đồng âm (`bác₁`, `tên₂`), số nghĩa và tách riêng vế ví dụ Việt – Xơ Đăng.
3. **Ghép vắt trang, chuẩn hóa Unicode NFC và gắn cờ QA (`stitch-and-validate.mjs`):** Ghép các mục từ vắt qua hai trang sách, chuẩn hóa toàn bộ văn bản về Unicode NFC, chuẩn hóa dấu nháy tắc thanh hầu về `'` (`U+0027`), kiểm tra thứ tự vần tiếng Việt và phát hiện dị thường bản in gốc.
4. **Hậu kiểm thị giác vòng 2 (`Pass-2 Vision Audit`) và kiểm tra round-trip OOXML (`verify-xlsx.mjs`):**
   - Với **VXD 2008**: Mô hình hiệu năng cao (`pro`) đối chiếu trực tiếp ảnh gốc trên **95 trang** (`65` trang có cảnh báo QA ban đầu + `30` trang mẫu ngẫu nhiên phân tầng từ A–Y). Kết quả: trên `30` trang mẫu ngẫu nhiên không cảnh báo chỉ phát hiện **1** lỗi dấu phụ duy nhất (`tơmiêt → tơmiệt`, tr. 306), tỷ lệ tương đồng ký tự đạt **99,963%** (thử nghiệm hiệu chuẩn 5 trang đại diện tr. 14, 30, 150, 400, 600: khác `1/8.028` ký tự). Toàn bộ `88` cảnh báo `WARN` còn lại (`70` `SORT_ANOMALY`, `12` `DUPLICATE_ENTRY`, `4` `LOW_ENTRY_DENSITY`, `1` `EXAMPLE_IMBALANCE` tr. 429, `1` `UNCERTAIN_SPAN` tr. 252) đều là hiện trạng bản in gốc năm 2008 và đạt **`0` lỗi `ERROR`**.
   - Với **SED 1976**: Kiểm tra chéo **26/39 trang**, áp dụng **36** hiệu chỉnh dấu phụ máy chữ (`ơ` bị mờ giống `ỏ`, `kŏ`, `jãt`, `khêĕ`), đồng thời **phát hiện và tách riêng trang PDF 26 (trang sách 18)** vì bản in scan gốc năm 1976 bị nhà xuất bản đóng nhầm một trang từ sách *Jeh Language Lessons* (`11` dòng tiếng Jeh được cách ly vào sheet `Trang_Dong_Nham_Tieng_Jeh`).

### 2.2. Bốn nguyên tắc chống trùng lặp ẩn và chống nhiễm ngôn ngữ anh em

Để ngăn chặn tuyệt đối hiện tượng "đếm khống quy mô" hoặc "một nguồn tự xác thực cho chính nó", mô-đun hợp nhất (`scripts/dictionary-merge/merge-lexicon.mjs`) cài đặt cứng 4 quy tắc kiểm soát:

1. **Loại trùng tệp nội bộ:** Sheet `Tu_Dien` trong `docs/Từ Điển.xlsx` trùng khít `1.261/1.261` dòng với tệp CSV cũ của ứng dụng nên chỉ tính là 1 bản nội bộ duy nhất.
2. **Chống tự xác thực chéo giữa `Copy of Sheet1` và `VXD 2008`:** Qua đối chiếu tự động, sheet `Copy of Sheet1` trong `Từ Điển.xlsx` trùng tới **`98,5%`** (`4.960/5.038`) khóa tiếng Việt với *Từ điển Việt – Xơ Đăng 2008*. Do đó, hàm `computeIndependentClusterCount()` chủ động xóa `APP_COPYSHEET1` khỏi tập cụm nguồn độc lập bất cứ khi nào mục từ đã có mặt trong `VXD2008`. Một mục từ chỉ được tính `>= 2` nguồn độc lập khi có thêm ít nhất một cụm nguồn thực sự tách biệt (như `VOV4`, `SED1976`, `TUDIEN_APP`, `QD748`, `CHINH_DIU_2017` hoặc `WIKTIONARY_SED`).
3. **Gom cụm họ dữ liệu lịch sử `SMITH_CORPUS`:** Các kho quốc tế `SEALANG Smi2000`, `Lexibank Sidwell (2015)`, `Lexibank Peiros (2004)`, `MKS 3/4/5` và `SED 1976` đều bắt nguồn từ công trình điền dã của Kenneth D. Smith nên được quy về cùng họ nguồn khi đánh giá độ độc lập.
4. **Tách tuyệt đối ngoại ngữ Bắc Ba Na anh em:** Toàn bộ mục từ thuộc các ngôn ngữ gần nhưng khác biệt về mã ISO (`Hrê [hre]`, `Halang [hal]`, `Rơ Ngao [ren]`, `Jeh [jeh]`, `Cua [cua]`, `Hadang`, `Bahnar [bdq]`, `Jrai [jra]`) bị lọc bỏ hoàn toàn (`0` mục rò rỉ trong kho mở rộng và kho từ điển chính). Các nhánh địa phương thuộc dân tộc Xơ Đăng (`Tơ Đrá`, `Ca Dong`, `Mơ Nâm`) được lưu riêng tại sheet `Tu_Vung_Dia_Phuong_Xo_Dang`.

### 2.3. Kiểm soát chặt quy trình gióng từ từ báo chí VOV4

Đối với nguồn báo chí sống VOV4 (`1.920` bài), dự án áp dụng cơ chế phân tầng bảo thủ nhằm tránh đưa từ suy đoán sai vào từ điển chính:

- Chỉ tự động liên kết biến thể chính tả VOV4 vào bảng chính khi khớp khung phụ âm–nguyên âm chính xác (`EXACT_SKELETON`), độ tin cậy `HIGH` và độ dài `>= 4` chữ cái (**`485`** từ), nhằm chặn bẫy đồng âm ngắn 1 âm tiết (ví dụ `vâ` *"muốn"* khác `vá` *"bố chồng"*, `tŏng` *"giúp"* trong `tŏng gum` khác `tong` *"ăn cắp"*).
- Chỉ thăng hạng vào `Tu_Dien` đúng **`24`** từ đơn mới vượt ngưỡng cực chặt (`10` từ từ gióng bài báo song ngữ VOV4↔VOV.vn có neo tên riêng/số liệu: `kơpong` *vùng*, `tơkŭm` *tổ chức*, `kơtiê` *nghèo*, `bêng` *phường*, `tăng` *tìm*, `tĕn` *dệt*, `pơchuât` *đọc*, `rơvât` *bón*, `hmê` *bữa*, `pơtâk` *thổ cẩm*; và `14` từ từ gióng câu song ngữ `co >= 4`, `dice >= 0,43`).
- Toàn bộ **`1.755`** từ đơn mới/biến thể còn lại chưa đủ ngưỡng tự động được giữ riêng tại sheet `Tu_Don_VOV4_KWIC_Cho_Duyet` kèm `3` câu ngữ cảnh nguyên văn (KWIC) và liên kết bài báo VOV4 để giáo viên bản ngữ chốt nghĩa thủ công.

---

## III. KẾT QUẢ KIỂM CHỨNG ĐỊNH LƯỢNG TÁI LẬP 100% TỪ DỮ LIỆU TRÊN ĐĨA

Toàn bộ bảng số liệu dưới đây được sinh trực tiếp bởi tập lệnh độc lập `node scripts/verify-provenance-stats.mjs` (không đọc lại báo cáo cũ, mà đọc trực tiếp từng ô XML của tất cả tệp `.xlsx`, `.json` và tệp âm thanh trên ổ đĩa).

### 3.1. Toàn vẹn cấu trúc tệp bảng tính, mã băm SHA-256 và chuẩn hóa Unicode NFC / dấu phụ

| Tệp dữ liệu trên đĩa | Số sheet | Dòng dữ liệu | Tổng số ô có chữ | Chuẩn Unicode NFC | Ký tự caron lỗi (`ěǒǎǐǔ`) | Rác web (`boilerplate`) | Mã băm SHA-256 (16 ký tự đầu) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `docs/Từ Điển.xlsx` *(gốc ban đầu)* | 6 | 7.619 | 43.744 | `100,00%` (`0` lỗi) | **59 ký tự** (`54` ô) | 0 | `224909eaa957bd80` |
| `docs/tu-dien-viet-xo-dang-2008.xlsx` | 5 | 11.433 | 73.565 | `100,00%` (`0` lỗi) | **0 ký tự** (`0` ô) | 0 | `a706a76f3a9ea0c6` |
| `docs/bai-hoc-tieng-se-dang-1976.xlsx` | 6 | 378 | 3.821 | `100,00%` (`0` lỗi) | **0 ký tự** (`0` ô) | 0 | `a55e4370f84e827f` |
| `docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx` | 9 | 27.948 | 276.732 | `100,00%` (`0` lỗi) | **8 ký tự** (`8` ô) | 0 | `adf4cab30c7d0fa1` |
| `docs/tu-dien-xo-dang-tong.xlsx` *(bản tổng)* | 13 | 35.479 | 326.298 | `100,00%` (`0` lỗi) | **7 ký tự** (`7` ô) | 0 | `a976373635e5e91e` |
| `docs/kiem-duyet-tu-dien.xlsx` *(bảng rà lỗi)* | 7 | 7.800 | 114.055 | `100,00%` (`0` lỗi) | `264` ký tự *(giữ nguyên văn để chỉ lỗi)* | 0 | `bf388cae0326c256` |

**Giải trình minh bạch về `7` ô chứa ký tự caron (`0,0021%` trên `326.298` ô) trong `docs/tu-dien-xo-dang-tong.xlsx`:**
- **`0` ô** lỗi caron trong toàn bộ các cột đầu mục tiếng Xơ Đăng chuẩn (`Tiếng Xơ Đăng`, `Chuan_DakTo_VXD2008`, `Bien_The_TMR_VOV4`) của `9.203` mục từ chính.
- **`4` ô** nằm trong sheet cách ly `Loi_P0_Can_Sua` (dòng 8 và 9: `Hne pơlě thuong xuyen`, `Hne pơlě tieu hoc`), **cố ý bảo lưu nguyên trạng lỗi gốc** từ `Từ Điển.xlsx` để giáo viên đối chiếu sửa lỗi.
- **`2` ô** nằm trong cột trích dẫn nguyên văn bài báo VOV4 tại `Cum_Tu_Thuat_Ngu_VOV4` dòng 1698 (`Túa lěm tro`, `Mơhno lěm ro`).
- **`1` ô** nằm ở cột gợi ý phiên âm tiếng Việt `Cách đọc (Phiên âm)` của `Tu_Dien` dòng 135 (`Mơ-něng`), đã được ghi nhận để chuẩn hóa thành `Mơ-nĕng` trong đợt bảo trì kế tiếp.

### 3.2. Cấu trúc kho từ điển tổng (`docs/tu-dien-xo-dang-tong.xlsx` — 13 trang tính, 35.479 dòng)

| STT | Tên trang tính (Sheet) | Dòng dữ liệu | Vai trò trong hệ thống & Chứng cứ nguồn |
| :-: | :--- | :---: | :--- |
| 1 | `Tu_Dien` | **9.203** | Bảng từ điển Việt – Xơ Đăng hợp nhất chính (tương thích ứng dụng, bảo toàn `1.242` ID giọng đọc) |
| 2 | `Data_Tracnghiem` | **221** | Bộ câu hỏi trắc nghiệm (đã tự động sửa lỗi sai đáp án Câu 8: *Hôm nay* → `Hai kố`, chuẩn hóa NFC) |
| 3 | `Data_Chat` | **39** | Bộ hỏi đáp trợ lý học tập (FAQ) chuẩn Unicode NFC |
| 4 | `Game` | **153** | Ngân hàng trò chơi làm phẳng 4 khối (gắn cờ công khai `14` câu bị khuyết đề gốc ở Khối 3) |
| 5 | `Tu_Vung_Hoc_Thuat_IPA` | **4.023** | Kho IPA & phân loại động vật dân gian (`SEALANG Smi2000`, `Lexibank`, `MKS 3/4/5`) |
| 6 | `Tu_Vung_Dia_Phuong_Xo_Dang` | **885** | Nhánh địa phương tách riêng (`Tơ Đrá`, `Ca Dong`, `Mơ Nâm`), `0` lẫn ngoại ngữ gần |
| 7 | `Cum_Tu_Thuat_Ngu_VOV4` | **1.800** | Cụm 2–4 âm tiết ổn định (`>= 4` bài & `>= 6` lượt trên VOV4), kèm `901` gợi ý nghĩa |
| 8 | `Kho_Cau_Mau_Song_Ngu` | **6.252** | Câu mẫu song ngữ sạch (`4.456` `Tier A` + `212` báo song ngữ VOV4↔VOV + `1.584` `Tier B`) |
| 9 | `Kho_Cau_VOV4_Day_Du` | **11.086** | Toàn bộ câu văn xuôi thuần Xơ Đăng từ `1.920` bài báo VOV4 (`391.593` từ; `7.826` câu gắn nhãn ngữ pháp) |
| 10 | `Tu_Don_VOV4_KWIC_Cho_Duyet` | **1.755** | Bảng KWIC 3 ngữ cảnh + URL VOV4 phục vụ giáo viên thẩm định từ đơn mới / biến thể |
| 11 | `Loi_P0_Can_Sua` | **29** | Khu cách ly `29` mục lỗi nghiêm trọng (`P0`) từ tệp gốc (giữ nguyên `14` ID giọng đọc) |
| 12 | `Tong_Quan_Tu_Dien_Tong` | **22** | Bảng chỉ số tổng quan & phân bổ 9 chuyên mục VOV4 |
| 13 | `Nguon_Va_Quy_Trinh` | **11** | Hồ sơ nguồn đóng góp, cấp tin cậy và quy tắc kiểm định |
| | **TỔNG CỘNG** | **35.479** | **Tất cả tên trang tính `<= 31` ký tự, mở chuẩn trên Excel / LibreOffice / Google Sheets** |

### 3.3. Thống kê xác thực đa nguồn và phân tầng trạng thái trên `9.203` mục từ chính (`Tu_Dien`)

**A. Phân bổ theo số cụm nguồn độc lập (sau khi đã loại trừ trùng lặp ẩn `Copy of Sheet1 ≡ VXD 2008`):**

| Số cụm nguồn độc lập xác nhận | Số mục từ | Tỷ lệ trên `9.203` | Diễn giải khoa học |
| :---: | :---: | :---: | :--- |
| **4 cụm nguồn độc lập** | 25 | `0,27%` | Từ lõi có độ tin cậy tuyệt đối (ví dụ: `hngêi`, `mơngế`, `môi` xuất hiện đồng thời trên VXD 2008, VOV4, ứng dụng bản ngữ và nguồn học thuật/Wiktionary) |
| **3 cụm nguồn độc lập** | 295 | `3,21%` | Từ vựng cơ bản xác thực chéo mạnh qua 3 cụm độc lập |
| **2 cụm nguồn độc lập** | 3.557 | `38,65%` | Xác thực chéo bởi ít nhất 2 cụm độc lập (chủ yếu VXD 2008 + VOV4 hoặc VXD 2008 + TUDIEN_APP / Wiktionary) |
| **Tổng xác thực đa nguồn (`>= 2` cụm)** | **3.877** | **`42,13%`** | **Đạt tiêu chuẩn đồng thuận đa nguồn độc lập** |
| **1 cụm nguồn độc lập** | 5.326 | `57,87%` | Gồm từ chuyên sâu chỉ có trong sách in `VXD 2008` (`Tier A`) hoặc từ mới của `Từ Điển.xlsx` chờ giáo viên rà soát |

**B. Phân bổ theo trạng thái kiểm định (`Trang_Thai_Kiem_Dinh`):**

| Trạng thái kiểm định | Số mục từ | Tỷ lệ | Nhóm sử dụng |
| :--- | :---: | :---: | :--- |
| `DA_XAC_THUC_DA_NGUON` (Đã kiểm chứng nhiều cụm nguồn độc lập) | 3.862 | `41,96%` | Sẵn dùng — Độ tin cậy cao nhất |
| `CHUAN_NGUON_A` (Chuẩn trực tiếp từ nguồn học thuật Cấp A: VXD 2008 / SED 1976 / QĐ 748 / Chinh & Dịu) | 2.271 | `24,68%` | Sẵn dùng — Xuất xứ sách in / pháp quy chuẩn |
| `DA_KHOI_PHUC_TU_VXD2008` (Đã khôi phục nguyên văn từ/câu bị cắt cụt dựa trên VXD 2008) | 1.031 | `11,20%` | Sẵn dùng — Có trích dẫn trang gốc VXD 2008 |
| `DA_GIONG_CAU_SONG_NGU` (Gióng câu song ngữ đạt ngưỡng `co >= 4`, `dice >= 0,43`) | 14 | `0,15%` | Sẵn dùng — Có ngữ cảnh đối chiếu |
| `DA_GIONG_BAO_SONG_NGU_VOV4` (Gióng bài báo song ngữ VOV4 ↔ VOV.vn có neo thực thể) | 10 | `0,11%` | Sẵn dùng — Thuật ngữ đương đại VOV4 |
| **Tổng nhóm đã xác thực / sẵn dùng** | **7.188** | **`78,10%`** | **Đã kiểm chứng bằng nguồn học thuật hoặc đối chiếu đa nguồn** |
| `CAN_GIAO_VIEN_DUYET` (Từ đơn nguồn `Tier B` chưa khớp `VXD 2008` / `VOV4`) | **2.015** | **`21,90%`** | **Đánh dấu công khai để giáo viên bản ngữ rà soát** |

**C. Đóng góp theo từng thẻ nguồn (`Cac_Nguon_Dong_Gop`) và biến thể phương ngữ trong `9.203` mục:**
- `VXD2008`: **5.940** mục (`64,54%`) · `TUDIEN_COPYSHEET1`: **5.007** mục · `TUDIEN_APP`: **1.242** mục · `TUDIEN_DATACU`: **938** mục · `WIKTIONARY_SED`: **602** mục · `QD748_KONTUM_2023`: **19** mục · `SED1976_DIALECT`: **16** mục · `CHINH_DIU_2017`: **14** mục · `SENTENCE_INDUCTION`: **14** mục · `VOV4_PARALLEL`: **10** mục.
- Có ghi nhận cột chuẩn Đăk Tô (`Chuan_DakTo_VXD2008`): **5.940 mục (`64,54%`)**.
- Có ghi nhận cột biến thể Tu Mơ Rông / VOV4 (`Bien_The_TMR_VOV4`): **1.756 mục (`19,08%`)**.
- Có xuất hiện `>= 2` lượt trong kho báo chí VOV4: **3.541 mục (`38,48%`)**.

### 3.4. Kiểm chứng kho âm thanh người bản ngữ (`public/audio/` và `public/data/`)

| Hạng mục kiểm chứng âm thanh & ứng dụng | Số liệu thực tế | Tỷ lệ / Xác nhận kỹ thuật |
| :--- | :---: | :--- |
| Mục từ đang phục vụ trên ứng dụng (`words.json`: `954` + `phrases.json`: `306`) | **1.260 mục** | Khớp `100%` với `public/data/dict-manifest.json` (`totalEntries = 1260`) |
| Mục từ trên ứng dụng có bản ghi âm bản ngữ tồn tại trên đĩa | **1.260 / 1.260 mục** | **`100,00%`** xác thực thực tế trên đĩa |
| Tổng tệp âm thanh trong thư mục `public/audio/` | **1.263 tệp** (`8,46 MB`) | Gồm **`1.261` bản ghi âm từ vựng `.webm`** + `2` tệp hướng dẫn/âm hiệu `.mp3` (`coi.mp3`, `huongdan.mp3`) |
| Gói âm thanh ngoại tuyến (`public/audio-pack.bin` + `audio-pack.index.json`) | **1.261 tệp** (`8,23 MB`) | SHA-256: `7f68c46e1e2c1181...` (đồng nhất `100%` với `1.261` tệp `.webm`) |
| Bảo toàn mã giọng đọc gốc trong `tu-dien-xo-dang-tong.xlsx` (`Tu_Dien`) | **1.242 / 1.242 mã** | **`100,00%`** tồn tại trên đĩa (`482` mục đã xác thực đa nguồn/`Tier A` = `38,81%`; `760` mục gắn nhãn chờ giáo viên rà thêm = `61,19%`) |
| Bảo toàn mã giọng đọc của các dòng cách ly (`Loi_P0_Can_Sua`) | **14 / 14 mã** | **`100,00%`** tồn tại trên đĩa (`0` bản ghi âm bị xóa mất) |
| Kiểm tra chuẩn Unicode NFC trong `words.json` + `phrases.json` | **`0` trường sai NFC** | `100,00%` NFC (còn `46` trường mang caron cũ của bản ứng dụng gốc, đã chuẩn hóa sạch ở bản tổng `.xlsx`) |

### 3.5. Kết quả kiểm chứng độc lập kho ngữ liệu mở rộng (`6` trang tính — `25.801` dòng)

Chạy kiểm định bằng `verifyExpandedCorpus()` (phân loại vào đúng `3` giỏ loại trừ lẫn nhau, không đếm lặp):

| Trang tính kho mở rộng | Tổng dòng | Chính xác (Sẵn dùng) | Tỷ lệ sẵn dùng | Đúng mặt chữ, chờ chốt nghĩa | Cảnh báo nhiễu / Cách ly |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `Tu_Vung_Hoc_Thuat_IPA` | 4.023 | **3.804** | `94,56%` | 0 | 219 *(loài `?` chưa định danh trong MKS 5)* |
| `Tu_Vung_Dia_Phuong_Xo_Dang` | 885 | **720** | `81,36%` | 0 | 165 *(`162` đầu mục Wiki thiếu nghĩa + `3` mảnh Ca Dong)* |
| `Cum_Tu_Thuat_Ngu_VOV4` | 1.800 | **35** | `1,94%` | 1.734 *(`835` ghép từ + `899` chưa nghĩa)* | 31 *(mảnh cắt n-gram / tràn chức danh)* |
| `Kho_Cau_Mau_Song_Ngu` | 6.252 | **4.668** | `74,66%` | 1.584 *(câu `Tier B` chờ rà)* | **0** |
| `Kho_Cau_VOV4_Day_Du` | 11.086 | **11.016** | `99,37%` | 0 | 70 *(câu rất ngắn / tên riêng thiếu dấu)* |
| `Tu_Don_VOV4_KWIC_Cho_Duyet` | 1.755 | **252** | `14,36%` | 1.089 *(gồm `173` mục `P1`)* | 414 *(bẫy đồng âm / vay mượn ngắn)* |
| **TỔNG KHO MỞ RỘNG** | **25.801** | **20.495** | **`79,43%`** | **4.407 (`17,08%`)** | **899 (`3,48%`)** |

*Kiểm tra toàn vẹn toàn cục 6 sheet: `allCellsNfc = true` (`100%` NFC), `boilerplateCount = 0`, `externalLangLeakCount = 0` (`0` rò rỉ ngoại ngữ gần).*

---

## IV. BẢNG ĐỐI CHIẾU MẪU THỰC TẾ ĐA NGUỒN (17 MỤC TỪ TIÊU BIỂU)

Bảng dưới đây trích trực tiếp `17` mục từ thực tế từ các tệp trên đĩa (tái lập tự động bằng `scripts/verify-provenance-stats.mjs`), minh chứng sự trùng khớp có hệ thống giữa **từ điển in Việt Nam (2008)**, **giáo trình SIL quốc tế (1976)**, **CSDL ngữ âm quốc tế SEAlang / Lexibank (Smith 2000 / Peiros 2004)**, **báo chí đương đại VOV4** và **bản ghi âm người bản ngữ**:

| STT | Tiếng Việt | Dạng hợp nhất (`Tu_Dien`) | *VXD 2008* (kèm số trang) | *SED 1976* (bài / đối âm) | *SEAlang / Lexibank* (IPA, nghĩa Anh & mã) | Biến thể & tần suất VOV4 | Cụm nguồn | Ghi âm bản ngữ (trên đĩa) |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :-: | :--- |
| 1 | **tay** | `Kŏ` | `kóng` (tr. 511) | DakTo `kóng` / TMR `kŏ` | `kɔ̰ŋ` *"arm"* (`Smi2000:C:114`; `MKS 3:110`) | `Kŏ` | 2 | **CÓ** (`1S4s-j6T...`) |
| 2 | **nước** | `tea` | `tea` (tr. 449) | Bài 3 (tr. 1 / PDF 9) | `teə` *"water, river, stream"* (`Smi2000:C:2899`) | `têa` (`1` lượt đơn; cụm `tơnêi têa` `1.620` lượt) | 3 | — |
| 3 | **nhà** | `Hngêi` | `hngêi` (tr. 423) | Bài 15 (tr. 6 / PDF 14) | `hŋɛj` *"house"* (`Smi2000:C:1400`) | `Hngêi` (**2.075** lượt) | **4** | **CÓ** (`1raUfN0C...`) |
| 4 | **làng** | `pơlê` | `pơlê` (tr. 338) | Bài 9 (tr. 4 / PDF 12) | `pəle` *"village"* (`Smi2000:C:2851`) | `polê` (`3` lượt; cụm `kong pơlê` `2.568` lượt) | 3 | — |
| 5 | **người** | `Mơngế` | `mơngế` (tr. 422) | Bài 9 (tr. 4 / PDF 12) | `məŋḛ` *"person"* (`Smi2000:C:1912`) | `Mơngế` (**937** lượt) | **4** | **CÓ** (`1Qz4MxJK...`) |
| 6 | **ăn** | `Ka` | `ka` (tr. 21) | Bài 1 (tr. 1 / PDF 9) | `ka.L` *"eat"* (`Lexibank Peiros 23_eat`) | `Ka` (**39** lượt) | 3 | **CÓ** (`1nXvlbUe...`) |
| 7 | **uống** | `Âu` | `ôu` (tr. 568) | Bài 2 (tr. 1 / PDF 9) | `ʔow` *"drink, smoke"* (`Smi2000:C:865`) | `Âu` (**51** lượt) | 2 | **CÓ** (`1A6YSdYd...`) |
| 8 | **đi** | `prôk, lám` | `prôk, lám` (tr. 210) | Bài 3 (tr. 1 / PDF 9) | `la̰m` *"go (verb)"* (`Smi2000:C:1194`) | `lăm` (**410** lượt) | 2 | — |
| 9 | **một** | `môi` | `môi` (tr. 390) | Bài 6 (tr. 3 / PDF 11) | `moj` *"one"* (`Smi2000:C:1834`) | `môi` (**2.283** lượt) | **4** | — |
| 10 | **bốn** | `pún` | `pún` (tr. 68) | DakTo `pún` / TMR `puĭ` | `pṵn` *"four"* (`Smi2000:C:1139`; `MKS 3:127`) | `pún` (**79** lượt) | 3 | — |
| 11 | **năm (5)** | `Pơtám` | `pơtám` (tr. 401) | DakTo `pơtám` / TMR `pơtaŏ` | `pəta̰m` *"five"* (`Smi2000:C:1079`; `MKS 3:127`) | `Pơtám` | 1 *(cộng bảng đối âm & IPA)* | **CÓ** (`128ljjKg...`) |
| 12 | **tên** | `Inai` | `inai` (tr. 516, mục `tên₂`) | Bài 17 (tr. 7 / PDF 15) | `ʔinaj` *"name"* (`Smi2000:C:1761`) | `inâi` (`352` lượt ở bảng KWIC VOV4) | 2 | **CÓ** (`1a4GqoxA...`) |
| 13 | **thuốc** | `Pơkeă` | `pơkéang` (tr. 535, mục `thuốc₁`) | Bài 5 (tr. 2 / PDF 10) | `pəkɛ̰əŋ` *"medicine, poison"* (`Smi2000:C:1697`) | `pơkeăng` (**1.332** lượt) | 3 | **CÓ** (`1uu5O8y6...`) |
| 14 | **tiền** | `líên` | `líên` (tr. 540) | DakTo `lián` / TMR `liĕ` | `lḭən` *"money, piastre"* (`Smi2000:C:1733`) | `liên` (`17` lượt; cụm `rơtal liăn` `172` lượt) | 3 | — |
| 15 | **cây** | `Loă` | `lóang` (tr. 105) | DakTo `lóang` / TMR `loă` | `lɔ̰əŋ` *"tree, stick"* (`Smi2000:C:2762`) | `Loă` (cụm `loăng plâi` trên VOV4) | 2 | **CÓ** (`1c5F7Ovu...`) |
| 16 | **tốt** | `lém` | `lém` (tr. 546) | DakTo `lém` / TMR `leŏ` | `lɛ̰m` *"good, beautiful"* (`Smi2000:C:1229`) | `lĕm` (**2.002** lượt) | 2 | — |
| 17 | **tối** | `kơmáng` | `rơmáng` / `kơmáng` (tr. 545) | DakTo `máng` / TMR `mă` | `ma̰ŋ` *"night"* (`Smi2000:C:1789`) | `kơmăng` (**47** lượt) | 2 | — |

**Ví dụ đường dẫn bài báo VOV4 thực tế minh chứng ngữ cảnh sống (trích trực tiếp từ `Kho_Cau_VOV4_Day_Du`):**
- Bài báo thời sự chứa `hngêi`, `kŏ`: `https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/kocho-tokang-kong-le-thanh-po-roda-todroang-te-modro-535650.vov4`
- Bài báo văn hóa chứa `mơngế`: `https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/dak-lak-tomiat-modek-lian-hre-am-tua-lem-tro-tak-va-che-600-rotal-rem-honam-535589.vov4`
- Bài báo y tế chứa `pơlê`, `pơkeăng`: `https://vov4.vov.vn/xodang/iva-suc-khoe/hngei-pokeang-kre-pa-kong-re-hia-re-mohno-todroang-ki-kal-a-dak-lak-479239.vov4`
- Bài báo nông nghiệp chứa `môi`, `loăng`: `https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/kova-chiak-deang-ba-hyoh-kong-prai-dak-lak-pei-reng-va-the-klei-todroang-poka-pei-tak-3-khe-monui-honam-535715.vov4`

---

## V. CƠ SỞ NGÔN NGỮ HỌC VỀ BIẾN THỂ CHÍNH TẢ VÀ PHƯƠNG NGỮ

Khi đối chiếu trực tiếp giữa ứng dụng, *Từ điển Việt – Xơ Đăng 2008*, *Bài học Tiếng Sedang 1976* và báo chí *VOV4*, giám khảo có thể thấy cùng một nghĩa tiếng Việt nhưng mặt chữ tiếng Xơ Đăng có khác biệt về dấu phụ hoặc âm cuối (ví dụ: *thuốc* viết `pơkéang` ở VXD 2008, `pơkeă` ở ứng dụng bản ngữ, `pơkeăng` trên VOV4; hoặc *tay* viết `kóng` ở VXD 2008, `kŏ` ở ứng dụng và bảng thổ ngữ 1976). **Đây KHÔNG phải lỗi sai hay sai lệch dịch thuật**, mà là **4 quy luật ngôn ngữ học và lịch sử chính tả đã được chứng minh trong các chuyên khảo bình duyệt quốc tế**:

### 5.1. Quy luật rụng phụ âm mũi cuối (*Denasolaryngealisation*) giữa Đăk Tô và Tu Mơ Rông / VOV4

Theo *More on Sedang Ethnodialects* và *Denasolaryngealization in Sedang* (Kenneth D. Smith, *Mon-Khmer Studies* 4:43–62, 1973; *Sedang Grammar PL-B50* Chương 5, 1979), tiếng Xơ Đăng có `17` thổ ngữ chia theo mức độ rụng phụ âm mũi cuối `-ng, -m, -n` sau nguyên âm hầu âm hóa (`VN → V́N → V́·(N) → Vq`):
- **Nhóm bảo lưu phụ âm mũi cuối (vùng Đăk Tô — nền của *Từ điển Việt – Xơ Đăng 2008*):** giữ nguyên vần đóng `-ng, -m, -n` kết hợp dấu sắc (`kóng`, `máng`, `hiáng`, `'báng`, `lóang`, `pơkéang`, `pún`, `kuán`, `lém`).
- **Nhóm hoàn tất rụng mũi (vùng Tu Mơ Rông — nền của *Sedang Language Lessons 1976* và ứng dụng bản ngữ):** phụ âm mũi cuối rụng tạo thành nguyên âm ngắn tắc thanh hầu ghi bằng dấu trăng `˘` hoặc bán nguyên âm (`kŏ`, `mă`, `hiă`, `'bă`, `loă`, `pơkeă`, `puĭ`, `kuĕ`, `leŏ`).
- **Chuẩn báo chí đương đại VOV4:** dùng hệ trung gian đặc trưng (thường viết `hiăng`, `pơkeăng`, `tơdroăng`, `kuăn`, `lĕm`, `mâu`, `châ`, `chiâng`).

Bằng chứng trực tiếp là **Bảng 16 cặp đối chiếu thổ ngữ** trích nguyên văn từ *Sedang Language Lessons* (Smith 1967/1976, tệp `docs/bai-hoc-tieng-se-dang-1976.xlsx`, sheet `Doi_Chieu_Tho_Ngu`):

| STT | Thổ ngữ Đăk Tô (`VXD 2008`) | Thổ ngữ Tu Mơ Rông (`SED 1976` / App) | Tiếng Việt | Tiếng Anh | Quy luật biến âm |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `máng` | `mă` | tối | night | `-áng → -ă` |
| 2 | `kóng` | `kŏ` | tay | arm | `-óng → -ŏ` |
| 3 | `rơtéang` | `rơteă` | Xơ Đăng | Sedang | `-éang → -eă` |
| 4 | `hiáng` | `hiă` | rồi | already | `-áng → -ă` |
| 5 | `mơnéng` | `mơnĕ` | cái ná | crossbow | `-éng → -ĕ` |
| 6 | `lóang` | `loă` | cây | tree | `-óang → -oă` |
| 7 | `ám` | `aŏ` | cho | give | `-ám → -aŏ` |
| 8 | `pơtám` | `pơtaŏ` | năm (5) | five | `-ám → -aŏ` |
| 9 | `lém` | `leŏ` | tốt | good | `-ém → -eŏ` |
| 10 | `tơméam` | `tơmeŏ` | đồ | things | `-éam → -eŏ` |
| 11 | `tíng` | `tiŏ` | đuôi | tail | `-íng → -iŏ` |
| 12 | `pún` | `puĭ` | bốn | four | `-ún → -uĭ` |
| 13 | `kuán` | `kuĕ` | con | child | `-uán → -uĕ` |
| 14 | `ngán` | `ngaĭ` | đọc / xem | read | `-án → -aĭ` |
| 15 | `khến` | `khêĕ` | kêu | call | `-ến → -êĕ` |
| 16 | `lián` | `liĕ` | tiền | money | `-ián → -iĕ` |

### 5.2. Quy ước ký tự cho âm tắc tiền thanh hầu (`'b` so với `ƀ`)

Trong âm vị học tiếng Xơ Đăng có phụ âm môi tắc tiền thanh hầu `/ʔb/`. Tùy theo bộ gõ và quy ước ấn hành:
- *Từ điển Việt – Xơ Đăng 2008*, *SED 1976* và `Từ Điển.xlsx` viết bằng hai ký tự `'b` (ví dụ `'báng`, `'bă`).
- Báo chí điện tử *VOV4* dùng ký tự đơn Unicode `ƀ` (`U+0180`): đo trực tiếp trên `11.086` câu văn xuôi VOV4 (`Kho_Cau_VOV4_Day_Du`) có tới **`9.787` lượt `ƀ`** so với chỉ `2` lượt `'b` (ví dụ `ƀă` *"và/với"*). Dự án bảo tồn cả hai quy ước theo cột riêng (`Chuan_DakTo_VXD2008` và `Bien_The_TMR_VOV4`) đồng thời chuẩn hóa khóa tra cứu để người học gõ kiểu nào cũng tìm đúng.

### 5.3. So sánh hệ dấu phụ SIL (Smith 1967–2012) và Bộ chữ địa phương Kon Tum (QĐ 03/1981 & VXD 2008)

| Tiêu chí chính tả | Hệ SIL (Kenneth Smith 1967–2012) | Bộ chữ địa phương Kon Tum (`QĐ 03/1981`, `VXD 2008`) | Báo chí đương đại VOV4 |
| :--- | :--- | :--- | :--- |
| Nguyên âm thường (*clear*) | Không dấu (`a, e, o...`) | Không dấu (`a, e, o...`) | Không dấu hoặc `â, ê, ô` |
| Nguyên âm hầu âm hóa (*laryngealised*) | Dấu sắc `´` (`á, é, ó, ú...`) | Dấu sắc `´` (`á, é, ó, ú...`) | Thường chuyển thành mũ `â` hoặc sắc/trăng (`châ`, `pơkeăng`) |
| Nguyên âm mũi hóa (*nasal*) | Dấu huyền (U+0300: `à, è, ò...`) | Dấu huyền (U+0300) hoặc không phân tách sâu | Hiếm đánh dấu huyền; ưu tiên âm tiết mở/mũi hiện đại |
| Nguyên âm hầu mũi hóa (*nasolaryngealised*) | Dấu ngã `~` (`ã, ẽ, õ...`) | Dấu ngã `~` (`ã, ẽ, õ, ũ`) | Ít dùng `~`; dùng breve `˘` |
| Nguyên âm ngắn / tắc thanh hầu cuối | Dấu trăng breve `˘` (`ă, ĕ, ĭ, ŏ, ŭ, ơ̆`) | Dấu trăng breve `˘` (`ă, ĕ, ŏ, ơ̆`) | Dấu trăng breve `˘` (`ă, ĕ, ĭ, ŏ, ŭ, ơ̆`) |
| Tiền âm tiết (`kơ-, pơ-, tơ-, mơ-`) | Thường nối gạch ngang (`kơ-`, `pơ-lê`) | Viết liền (`kơpô`, `pơlê`, `tơdróang`) | Viết liền hoàn toàn (`pơlê`, `tơdroăng`, `kơpong`) |

### 5.4. Phân biệt lỗi kỹ thuật gõ phím với biến thể phương ngữ hợp lệ

Trong quá trình rà soát tệp gốc `Từ Điển.xlsx`, nhóm kỹ thuật phát hiện **`59` ký tự dấu mũ ngược caron** (`ě, ǒ, ǎ, ǐ, ǔ`) bị gõ nhầm thay cho **dấu trăng breve** (`ĕ, ŏ, ă, ĭ, ŭ`) vì hình dáng hiển thị gần giống nhau ở cỡ chữ nhỏ. Đây là lỗi kỹ thuật gõ phím (không phải biến thể phương ngữ) và đã được bộ chuẩn hóa tự động chuyển đổi toàn bộ về đúng dấu trăng breve chuẩn Unicode NFC trên tất cả cột mục từ chính.

---

## VI. MINH BẠCH KHOA HỌC: PHẦN ĐÃ XÁC THỰC VÀ PHẦN CẦN RÀ SOÁT THÊM

Để bảo đảm tính trung thực tuyệt đối trước Hội đồng giám khảo và giáo viên địa phương, báo cáo phân định rạch ròi ba vùng dữ liệu hiện có trong dự án:

| Phân vùng dữ liệu | Quy mô thực tế | Mức độ tin cậy & Cơ sở chứng minh | Trạng thái sử dụng |
| :--- | :--- | :--- | :--- |
| **Vùng 1: Đã xác thực độ tin cậy cao** | - **`7.188` / `9.203`** mục từ chính `Tu_Dien` (`78,10%`), trong đó **`3.877`** xác thực `>= 2` cụm nguồn độc lập và **`5.995`** có nguồn Cấp A<br>- **`1.260` / `1.260`** mục ứng dụng có tệp ghi âm bản ngữ thực tế (`100%`)<br>- **`3.804`** mục IPA/động vật Cấp A + **`720`** mục Tơ Đrá/Ca Dong chuẩn<br>- **`4.668`** câu song ngữ Cấp A & VOV4↔VOV + **`11.016`** câu văn xuôi VOV4 sạch | Có trích dẫn số trang sách in (`VXD 2008`, `SED 1976`), mã tra cứu quốc tế (`SEAlang`, `Lexibank`, `MKS`), đường dẫn bài báo `vov4.vov.vn/xodang` hoặc tệp âm thanh `.webm` thực tế trên đĩa | **Sẵn sàng phục vụ tra cứu, giảng dạy và trích dẫn khoa học** |
| **Vùng 2: Đúng nguồn / có âm thanh nhưng cần giáo viên bản ngữ rà soát thêm** | - **`2.015`** mục gắn nhãn `CAN_GIAO_VIEN_DUYET` trong `Tu_Dien` (gồm `760` mục có bản ghi âm bản ngữ từ ứng dụng cũ nhưng là từ học đường/hiện đại chưa có trong *VXD 2008* hay *VOV4*)<br>- **`1.755`** từ đơn trong `Tu_Don_VOV4_KWIC_Cho_Duyet` (gồm `173` từ `P1` chưa chốt nghĩa trong tổng `387` `P1`)<br>- **`1.734`** cụm từ VOV4 đúng mặt chữ chờ chốt nghĩa Việt (`835` đã có gợi ý ghép từ)<br>- **`1.584`** câu song ngữ `Tier B` (App/Wiktionary) chờ rà ngữ pháp<br>- Quy ước giảng dạy địa phương: hệ đếm Thứ (`hai môi` Kon Tum vs `hai péa` theo tiếng Việt), loại từ động vật `to` thay cho tiền tố `Kuê̆` (`10` câu trắc nghiệm & `13` mục game), đảo đáp án trắc nghiệm (tệp gốc có `221/221` đáp án nằm ở cột A) | Có mặt chữ thật trên báo VOV4 hoặc bản ghi âm thực tế, nhưng chưa đủ `2` nguồn Cấp A độc lập xác nhận đồng thuận ngữ nghĩa hoặc cần thống nhất quy chuẩn sư phạm giữa các địa phương | **Gắn nhãn chờ duyệt rõ ràng; cung cấp cột `O_Giao_Vien_Chot_Nghia` và bảng KWIC 3 ngữ cảnh để giáo viên nghiệm thu** |
| **Vùng 3: Lỗi / nhiễu đã phát hiện và cách ly chủ động** | - **`29` dòng `P0`** từ `Từ Điển.xlsx` (`14` ở `Tu_Dien`, `14` ở `Copy of Sheet1`, `1` ở `Data.Củ`: `1` dòng trống Xơ Đăng dòng 2 `vi="26"`, `2` dòng lọt ghi chú lỗi sách dòng 1002 & 1070, `3` cụm tiếng Việt mất dấu, `21` mục `VI=XD` khả nghi như `Luật`, `Ngoan`, `Titok`, `2` mục cắt cụt chưa khôi phục)<br>- **`14` câu hỏi mất trắng đề** ở `Game` Khối 3 (*Bảo vệ cứ điểm*, dòng 23–36)<br>- **`899` dòng cảnh báo** trong kho mở rộng (`414` bẫy đồng âm/vay mượn ngắn KWIC, `219` mục động vật `?` chưa định danh trong MKS 5, `162` đầu mục Wiktionary chưa có định nghĩa, `3` mảnh cắt Ca Dong, `70` câu ngắn/tên riêng VOV4, `31` mảnh cắt n-gram)<br>- **`11` dòng tiếng Jeh** trên trang PDF 26 đóng nhầm trong bản in 1976 | Phát hiện bằng bộ kiểm định tự động và đối chiếu chéo; **tuyệt đối không xóa dấu vết mà cách ly sang trang tính riêng** (`Loi_P0_Can_Sua`, `Trang_Dong_Nham_Tieng_Jeh`) và ghi nhận công khai trong `kiem-duyet-tu-dien.xlsx` | **Không trộn vào bảng từ điển chính thức; bàn giao minh bạch cho hội đồng chuyên môn xử lý** |

*(Ghi nhận cải thiện đã thực hiện tự động: Trong `Data_Tracnghiem`, Câu 8 dòng 9 gốc hỏi "Hôm nay" nhưng chọn sai đáp án A `Hai hnah` [nghĩa đúng ở mọi nguồn là "Hôm qua"] đã được tự động hiệu chỉnh sang đáp án đúng B `Hai kố` trong `tu-dien-xo-dang-tong.xlsx`.)*

---

## VII. HƯỚNG DẪN TỰ TÁI LẬP VÀ KIỂM CHỨNG ĐỘC LẬP

Hội đồng giám khảo hoặc chuyên gia ngôn ngữ có thể kiểm chứng độc lập 100% số liệu trong báo cáo ngay trên kho mã nguồn bằng các lệnh sau (không cần kết nối Internet, chỉ đọc trực tiếp dữ liệu trên đĩa):

1. **Tái lập toàn bộ bảng thống kê nguồn gốc, đa nguồn, âm thanh, NFC và 17 mẫu đối chiếu:**
   ```powershell
   node scripts/verify-provenance-stats.mjs
   ```
   *(Thêm cờ `--json` để xuất toàn bộ kết quả định dạng JSON phục vụ kiểm tra tự động.)*
2. **Tái kiểm chứng riêng 6 trang tính kho mở rộng (`25.801` dòng) và chạy bộ kiểm thử đơn vị:**
   ```powershell
   node scripts/dictionary-audit/verify-expanded-corpus.mjs
   npx vitest run tests/unit/dictionary-merge.test.ts tests/unit/dictionary-audit.test.ts tests/unit/verify-expanded-corpus.test.ts tests/unit/pdf-to-excel.test.ts
   ```
3. **Rút mẫu ngẫu nhiên phân tầng để kiểm tra đối chiếu thủ công với trang sách in và URL VOV4:**
   Chạy lệnh rút mẫu tại Mục 5 (Tầng 3) của `docs/bao-cao-kiem-duyet-cho-giao-vien.md` để trích ngẫu nhiên `15` mục từ A–Z, `10` câu song ngữ, `10` cụm VOV4, `10` từ KWIC và `8` mục nhánh địa phương.

---

## TÀI LIỆU THAM KHẢO CHÍNH

1. Lê Đông & Tạ Văn Thông (2008). *Từ điển Việt – Xơ Đăng*. Hà Nội: Nhà xuất bản Văn Hoá Thông Tin (GPXB số `871-2008/CXB/08/02 137/VHTT`).
2. Kenneth D. Smith (1967, sửa chữa 1976). *Sedang Language Lessons / 'Bái Hòk Tơpui Rơtéang*. Summer Institute of Linguistics (SIL Archives `30999`).
3. Kenneth D. Smith (1969). *Sedang Affixation*. Mon-Khmer Studies 3:108–129.
4. Kenneth D. Smith (1973). *More on Sedang Ethnodialects* & *Denasolaryngealization in Sedang*. Mon-Khmer Studies 4:43–62.
5. Kenneth J. Gregerson & Kenneth D. Smith (1973). *The Development of Todrah Register*. Mon-Khmer Studies 4:143–184.
6. Kenneth D. Smith (1976). *Sedang Pronoun Reference* & *Sedang Animal Folk Taxonomy*. Mon-Khmer Studies 5:165–194.
7. Kenneth D. Smith (1979). *Sedang Grammar: Phonological and Syntactic Structure*. Pacific Linguistics Series B, No. 50. Canberra: Australian National University.
8. Kenneth D. Smith (2000; ấn bản SIL LCDD No. 17, 2012). *Sedang Dictionary with English, Vietnamese, and French Glossaries*. Dữ liệu ngữ âm lưu trữ tại SEAlang Mon-Khmer Languages Database (`sealang.net/monkhmer/database/`).
9. Paul Sidwell (2015) & Johann-Mattis List (2024). *Lexibank `sidwellbahnaric`* (CLDF v1.1, Zenodo `13162996`); Ilia Peiros (2004) *Lexibank `peirosaustroasiatic`* (CLDF v1.1, Zenodo `13168443`).
10. Nguyễn Ngọc Chinh & Bùi Thị Dịu (2017). *So sánh câu nghi vấn trong tiếng Việt và tiếng Xơ Đăng*. Tạp chí Khoa học và Công nghệ — Đại học Đà Nẵng (`jst-ud.vn/jst-ud/article/view/3195`).
11. Ủy ban nhân dân tỉnh Kon Tum (2023). *Quyết định số 748/QĐ-UBND ngày 18/12/2023 ban hành chương trình chi tiết bồi dưỡng tiếng dân tộc thiểu số trên địa bàn tỉnh Kon Tum* (Phụ lục 3: Tiếng Xê Đăng; tham chiếu bộ chữ `QĐ 03/QĐ-UB` ngày 28/10/1981).
12. Ban Dân tộc — Đài Tiếng nói Việt Nam (VOV4). *Cổng Báo điện tử và Phát thanh Tiếng Xơ Đăng* (`https://vov4.vov.vn/xodang/`).
13. Glottolog 5.4 (`glottolog.org/resource/languoid/id/seda1262`); Sở Dân tộc và Tôn giáo tỉnh Quảng Ngãi (`sdttg.quangngai.gov.vn/cac-dan-toc/dan-toc-ca-dong`).
