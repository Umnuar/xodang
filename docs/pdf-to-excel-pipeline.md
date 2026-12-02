# Quy Trình Chuyển Hóa PDF Scan Song Ngữ Việt – Xơ Đăng Sang Văn Bản Chuẩn & Excel (`.xlsx`)

Tài liệu mô tả quy trình 4 giai đoạn không phụ thuộc thư viện ngoài (`zero-dependency`) để chuyển hóa hai tài liệu PDF scan tiếng Xơ Đăng sang dữ liệu văn bản Unicode NFC chuẩn hóa và file Excel đa trang tính lưu trong `docs/`:

- **Từ điển Việt - Xơ Đăng (2008)** — Lê Đông & Tạ Văn Thông, NXB Văn Hoá Thông Tin (`602` trang scan):
  [tu-dien-viet-xo-dang-2008.xlsx](file:///C:/Users/umnuar/Downloads/tudien-main/docs/tu-dien-viet-xo-dang-2008.xlsx)
- **Bài học Tiếng Sedang / *'Bái Hòk Tơpui Rơtéang* (1967, sửa chữa 1976)** — Kenneth D. Smith, SIL (`39` trang scan):
  [bai-hoc-tieng-se-dang-1976.xlsx](file:///C:/Users/umnuar/Downloads/tudien-main/docs/bai-hoc-tieng-se-dang-1976.xlsx)

---

## 1. Kiến trúc Pipeline 4 Giai Đoạn

Toàn bộ mã nguồn thực thi nằm trong [scripts/pdf-to-excel/](file:///C:/Users/umnuar/Downloads/tudien-main/scripts/pdf-to-excel/), sử dụng thuần Node.js stdlib (`fs`, `path`, `zlib`), không chỉnh sửa `package.json`.

```text
PDF Scan (641 trang ảnh JPEG /DCTDecode, 0 font nhúng)
  │
  ▼  Giai đoạn 1: extract-pages.mjs
Ảnh trang gốc không suy hao (page_001.jpg ... page_NNN.jpg + manifest.json)
  │
  ▼  Giai đoạn 2: Multimodal Vision OCR theo lô (batch <= 5 trang, checkpoint JSON)
Bản trích xuất cấu trúc JSON theo đúng ngữ pháp trình bày sách in
  │
  ▼  Giai đoạn 3: stitch-and-validate.mjs
Ghép nối vắt trang + Chuẩn hóa Unicode NFC + Kiểm định tự động (QA Flags)
  │
  ▼  Giai đoạn 4: Cross-Model Pass-2 Vision Audit + xlsx-writer.mjs + verify-xlsx.mjs
File .xlsx chuẩn ECMA-376 kèm kiểm chứng round-trip CRC32 / XML / từng ô dữ liệu
```

### Danh sách module trong `scripts/pdf-to-excel/`

| Tệp | Chức năng chính |
| :--- | :--- |
| [extract-pages.mjs](file:///C:/Users/umnuar/Downloads/tudien-main/scripts/pdf-to-excel/extract-pages.mjs) | Giải quyết đường dẫn Unicode NFD/NFC trên Windows, duyệt cây trang PDF (`/Pages -> /Kids`), tách luồng JPEG `/DCTDecode` đúng thứ tự trang, cắt byte nhiễu trước `FFD8` và sau `FFD9`, sinh `manifest.json`. |
| [stitch-and-validate.mjs](file:///C:/Users/umnuar/Downloads/tudien-main/scripts/pdf-to-excel/stitch-and-validate.mjs) | Hợp nhất các batch JSON + file sửa lỗi hậu kiểm (`*_corrections.json`), ghép nối đoạn vắt trang, chuẩn hóa Unicode NFC/dấu thanh hầu/gạch nối, kiểm tra thứ tự từ vựng tiếng Việt, phát hiện bất thường QA và đối chiếu `doc/Từ Điển - Tu_Dien.csv`. |
| [xlsx-writer.mjs](file:///C:/Users/umnuar/Downloads/tudien-main/scripts/pdf-to-excel/xlsx-writer.mjs) | Tạo trực tiếp tệp `.xlsx` chuẩn OOXML ECMA-376 bằng `zlib.deflateRawSync` + CRC32 IEEE: bảng chuỗi dùng chung (`sharedStrings.xml`) tránh lỗi công thức Excel khi chuỗi bắt đầu bằng `'` hoặc `-`, đóng băng dòng tiêu đề, AutoFilter, tự tính độ rộng cột và tô màu dòng cảnh báo (`#FEF3C7`). |
| [verify-xlsx.mjs](file:///C:/Users/umnuar/Downloads/tudien-main/scripts/pdf-to-excel/verify-xlsx.mjs) | Đọc ngược file `.xlsx` từ đĩa, giải nén toàn bộ ZIP entry, kiểm tra CRC32 + kích thước, kiểm tra an toàn XML, và đối chiếu từng ô dữ liệu với bảng kỳ vọng (`100%` khớp từng ô và chuẩn NFC). |
| [run-pipeline.mjs](file:///C:/Users/umnuar/Downloads/tudien-main/scripts/pdf-to-excel/run-pipeline.mjs) | CLI điều phối chạy ghép nối, sinh báo cáo QA JSON, xuất `.xlsx` và chạy xác minh round-trip. |

---

## 2. Quy Ước Chính Tả & Chuẩn Hóa Ngôn Ngữ

1. **Chuẩn hóa Unicode NFC toàn cục:** Đồng nhất với `normalizeUnicodeNFC` trong [src/services/dictionary.service.ts](file:///C:/Users/umnuar/Downloads/tudien-main/src/services/dictionary.service.ts), bảo toàn đầy đủ các tổ hợp dấu phụ đặc thù tiếng Xơ Đăng (`ơ̆`, `ŏ`, `ĕ`, `ă`, `ê̆`, `ã`, `ẽ`, `ễ`, `ũ`, `ọ́`, `ẹ`, `ị`) và không bao giờ lược bỏ dấu phụ.
2. **Dấu tắc thanh hầu (`'`):** Chuẩn hóa dấu nháy cong (`‘`, `’`, `ʼ`) về nháy thẳng ASCII `'` (`U+0027`) để khớp 100% quy ước của `doc/Từ Điển - Tu_Dien.csv` (hiện có `245` ký tự `'`).
3. **Chính tả Kenneth D. Smith (1967/1976 — *Tiếng Sedang*):**
   - Giữ nguyên tiền âm tiết nối gạch ngang (`kơ-`, `pơ-`, `tơ-`), âm tắc thanh hầu đầu (`'`), giữa (`-`), cuối (dấu trăng `\u0306` trên nguyên âm `ă, ĕ, ĭ, ŏ, ŭ, ơ̆, ê̆, ô̆`), và 4 thanh điệu nguyên âm (không dấu, sắc, huyền, ngã/nặng).
   - Chuẩn hóa lỗi nhận dạng ký tự máy chữ `ơ` (móc cao bên phải trông giống `ỏ` trong một số trang đầu) thành đúng `ơ` trong từ tiếng Xơ Đăng (`Rơtéang`, `rơteă`, `kơmaĭ`, `mơnéng`, `pơtám`, `tơméam`, `tơmeŏ`), đồng thời giữ nguyên `ỏ` trong các từ tiếng Việt thuần túy (`nhỏ`, `bỏ`, `hỏi`).
   - Giữ nguyên chính tả tiếng Việt trước 1975 như bản in (`hân-hạnh`, `gia-đình`, `bẩy`, `vô-vị`).
4. **Chính tả Lê Đông – Tạ Văn Thông (2008 — *Từ điển Việt - Xơ Đăng*):**
   - Tách chỉ số từ đồng âm ở cột mục từ thành cột riêng (`bác₁` → `Tiếng Việt: bác`, `Từ đồng âm: 1`).
   - Tách từng nghĩa đa nghĩa (`1`, `2`, `3`...) thành dòng chi tiết trên sheet `Tu_Dien_Chi_Tiet`, đồng thời tổng hợp một mục từ/dòng trên sheet `Muc_Tu_Tong_Hop`.
   - Chuẩn hóa gạch nối bị giãn cách ngắt dòng (`rơ - ấu` → `rơ-ấu`), tách cặp ví dụ Việt (đậm-nghiêng) và Xơ Đăng (thường) thành 2 cột riêng biệt.
   - Đối chiếu thứ tự sắp xếp theo đúng bảng chữ cái tiếng Việt (`a, ă, â, b, c, d, đ, e, ê, ..., u, ư, v, x, y`) và 6 thanh điệu (`ngang < huyền < hỏi < ngã < sắc < nặng`).

---

## 3. Kết Quả Thử Nghiệm Mô Hình & Kiểm Định Hậu Kiểm (Pass-2 Audit)

### 3.1 Benchmark hiệu chuẩn trên 5 trang đại diện (`Từ điển Việt - Xơ Đăng`: tr. 14, 30, 150, 400, 600)

| Tiêu chí | `flash` | `pro` | Nhận xét |
| :--- | :---: | :---: | :--- |
| Thời gian xử lý (5 trang) | **76.36 giây** | 158.02 giây | `flash` nhanh hơn **2.07 lần** |
| Số mục từ trích xuất | **49 / 49** | 49 / 49 | Đầy đủ 100% ở cả 2 mô hình |
| Độ tương đồng ký tự | **99.963%** | Baseline | Chỉ khác 1/8,028 ký tự tại tr. 14 mục `ai` (`ôh ti ái` ở `flash` khớp ảnh gốc; `pro` rớt chữ `h`) |

Chiến lược áp dụng: **Pass 1** chạy `flash` (đồng thời 8 luồng mỗi đợt) cho 602 trang, sau đó **Pass 2 Vision Audit** dùng mô hình **`pro`** đối chiếu chéo toàn bộ trang có cảnh báo QA + mẫu ngẫu nhiên phân tầng.

### 3.2 Thống kê chất lượng & phát hiện từ bản in gốc

#### A. *Bài học Tiếng Sedang (1967 / sửa chữa 1976)* → [bai-hoc-tieng-se-dang-1976.xlsx](file:///C:/Users/umnuar/Downloads/tudien-main/docs/bai-hoc-tieng-se-dang-1976.xlsx)

- **Trang xử lý:** `39 / 39` trang (`errorCount = 0`, `verifiedOk = true`, `41,251` bytes).
- **Cấu trúc 6 sheet:**
  1. `Bai_Hoc_Hoi_Thoai`: **302** câu/mục hội thoại thuần tiếng Xơ Đăng trải dài tới bài 62.
  2. `Doi_Chieu_Tho_Ngu`: **16** cặp đối chiếu thổ ngữ **DakTo ↔ Tou-mo-rong** hợp nhất đầy đủ cả tiếng Việt và tiếng Anh (`-ng/-m/-n` ↔ dấu trăng `˘`).
  3. `Mo_Dau_Va_Tham_Khao`: **40** mục Lời mở đầu (tiếng Việt & tiếng Anh) và Thư mục 24 đầu sách SIL.
  4. `Trang_Dong_Nham_Tieng_Jeh`: **11** dòng được tách riêng từ **trang PDF 26 (trang in 18)** — bản PDF gốc bị đóng nhầm một trang từ sách *Jeh Language Lessons* (cuối bài 36, bài 37 `'Bai hŏk pei jăt tơpèh`, bài 38 `'Bai hŏk pei jăt tơham`), làm bản gốc bị khuyết bài 38–39 tiếng Xơ Đăng trước bài 40 ở trang PDF 27.
  5. `Bao_Cao_Kiem_Dinh` & `Chi_Tiet_Canh_Bao`: Ghi nhận `0` lỗi `ERROR` và `2` cảnh báo `WARN` (`SOURCE_MISBOUND_PAGE`, `SOURCE_LESSON_GAP`).
- **Pass-2 Vision Audit (`pro`):** Kiểm tra chéo **26/39** trang (`pp. 2–8, 10–14, 16–18, 20, 23–27, 29–30, 33–34, 39`), áp dụng **36** hiệu chỉnh (chuẩn hóa `ơ`, sửa `kŏ`, `Hnống`, `nồ`, `jãt`, `bảy`, `ô`, `khến/khêĕ`).

#### B. *Từ điển Việt - Xơ Đăng (2008)* → [tu-dien-viet-xo-dang-2008.xlsx](file:///C:/Users/umnuar/Downloads/tudien-main/docs/tu-dien-viet-xo-dang-2008.xlsx)

- **Trang xử lý:** `601 / 601` trang có nội dung (`1, 3..602`, trang 2 là mặt sau bìa trắng hoàn toàn; `errorCount = 0`, `verifiedOk = true`, `662,252` bytes).
- **Cấu trúc 5 sheet:**
  1. `Tu_Dien_Chi_Tiet`: **5,973** dòng nghĩa chi tiết (kèm `Vần`, `Từ đồng âm`, `Nghĩa số`, ví dụ Việt/Xơ Đăng tách cột, và cột `Ghi chú kiểm định` cho các câu nối tiếp vắt trang).
  2. `Muc_Tu_Tong_Hop`: **5,344** mục từ (**5,058** mục từ duy nhất), trong đó **480** mục từ khớp trực tiếp với [doc/Từ Điển - Tu_Dien.csv](file:///C:/Users/umnuar/Downloads/tudien-main/doc/Từ%20Điển%20-%20Tu_Dien.csv).
  3. `Mo_Dau_Va_Phu_Luc`: **22** mục Lời mở đầu, quy tắc chữ viết và thông tin xuất bản (trang 1–13, 601–602).
  4. `Bao_Cao_Kiem_Dinh` & `Chi_Tiet_Canh_Bao`: `0` lỗi `ERROR`, `88` cảnh báo `WARN` trên `48` trang.
- **Pass-2 Vision Audit (`pro`):** Kiểm tra chéo **95** trang (**65** trang có cảnh báo ban đầu + **30** trang mẫu ngẫu nhiên phân tầng từ A–Y):
  - Trên **30 trang mẫu ngẫu nhiên không cảnh báo**: chỉ phát hiện đúng **1** lỗi dấu phụ (`tơmiêt` → `tơmiệt` tại trang `306`).
  - Tổng cộng **10** hiệu chỉnh được xác minh qua ảnh gốc (`bạt vía`, `bốc`, `cảo ngạo → cao ngạo`, `cùng khổ hlíêng_pá → hlíêng pá`, `tơmiêt → tơmiệt`, `kiêm → kiếm`, `ráy tai eak kreng → krẹng`, `thảo luận`, `thá → tháo`, `từ chối pa ôh → pa ô`).
  - `88` cảnh báo `WARN` còn lại phản ánh nguyên trạng sách in gốc năm 2008: `70` `SORT_ANOMALY` (sách in gốc xếp theo nhóm nghĩa hoặc lỗi chế bản như `bác họ` trước `bác gái`, `truyên truyền`), `12` `DUPLICATE_ENTRY` (sách in gốc lặp nhóm từ `chìm..chịu` ở tr. 124–125 và `dựa..dừng` ở tr. 183–184), `4` `LOW_ENTRY_DENSITY` (trang cuối vần ít từ: tr. 28, 184, 237, 506), `1` `EXAMPLE_IMBALANCE` (tr. 429 mục `nhảy múa` bản in gốc thiếu vế dịch Xơ Đăng), và `1` `UNCERTAIN_SPAN` (tr. 252 chữ `môi` bị mờ mực ở cuối dòng).

---

## 4. Lệnh Chạy Lại & Kiểm Thử

```bash
# 1. Trích xuất ảnh trang lossless từ PDF (nếu cần chạy lại từ PDF gốc)
node scripts/pdf-to-excel/extract-pages.mjs "<duong-dan-pdf>" "<thu-muc-output-pages>"

# 2. Ghép nối, kiểm định QA và xuất + kiểm tra round-trip cả 2 file Excel vào docs/
node scripts/pdf-to-excel/run-pipeline.mjs --book all --cache "<thu-muc-cache-batches>" --out docs

# 3. Chạy kiểm thử đơn vị (Vitest) và kiểm tra kiểu TypeScript
npx vitest run tests/unit/pdf-to-excel.test.ts
npx tsc --noEmit
```
