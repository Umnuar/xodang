# Báo Cáo Tổng Kiểm Duyệt Độc Lập 7 Thread (Thread 7 — Final Audit v2)

- **Nhánh kiểm duyệt:** `review/t7-final-audit-v2`
- **Commit gốc được kiểm duyệt:** `1de72aca6d99eed4736420dbba2783ce3b80b8db` (`feat/integrated-7-threads`, đã hợp nhất Thread 1 → Thread 6, Fix A, Fix B và 6 bản vá QA/Bảo mật từ vòng diff cross-review GPT)
- **Thời điểm thực hiện kiểm chứng độc lập:** 2026-12-09 (UTC+7)
- **Nguyên tắc kiểm duyệt:** Chạy lại 100% lệnh kiểm chứng, benchmark, kiểm thử tự động, sinh tệp `.docx` và kiểm thử giao diện trình duyệt thật (`vite preview` trên cổng `4174` + Chromium thật ở Desktop `1440×900` và Mobile `390×844`) trong worktree độc lập; **không chỉnh sửa** mã nguồn (`src/*`, `supabase/*`, `public/*`, `workers/*`).

---

## 1. Phán Quyết Tổng Thể & Bảng Chấm Điểm 6 Thread

> **PHÁN QUYẾT CHUNG: `PASS WITH NOTES` (ĐẠT — SẴN SÀNG TÍCH HỢP & BÀN GIAO)**
>
> Toàn bộ 3 cổng kỹ thuật bắt buộc (`npx tsc --noEmit`, `npm test`, `npm run build`), 100% bản vá bảo mật/dữ liệu từ vòng cross-review (`1de72ac`), toàn bộ nhóm lỗi sửa nóng Fix A & Fix B, và kiểm thử trình duyệt thật trên Desktop/Mobile đều **ĐẠT** với **0 `console.error` / 0 `pageerror` / 0 HTTP 4xx–5xx**. Các điểm lưu ý (*Notes*) hoàn toàn là các bước triển khai vận hành/học thuật ngoài phạm vi mã nguồn cần người dùng thực hiện tiếp (chạy DDL + seed trên Supabase production, thu thập số liệu khảo sát thực tế cho mục 3.5 báo cáo KHKT, và tùy chọn mở rộng gói runtime tĩnh từ 1.260 lên 9.203 mục).

| Thread | Hạng mục kiểm duyệt | Phán quyết | Tóm tắt bằng chứng chạy mới (Fresh Verification) |
| :---: | :--- | :---: | :--- |
| **Thread 1** | Dịch thuật Zero-Hardcode (+ Fix A) | **PASS WITH NOTES** | **0** bảng từ vựng/cụm từ/nghĩa ưu tiên viết cứng trên toàn bộ 9 tệp engine & worker; Round-trip tương thích **99,97% / 100%** (0 unmatched); Viterbi F1 **74,02% / 73,89%**; độ phủ ma trận 126 câu tăng lên **90,46%** (kho đầy đủ) và **68,62%** (kho tĩnh); **8/8** nhóm lỗi Fix A (`QA-006/007/008/009/010/012/016/018`) đã xác minh khỏi lỗi. *Lưu ý:* 3 nhóm phụ thuộc kho từ (`QA-011/013/019`) & tối ưu Web Worker cho warmup 1,8s (`QA-017`). |
| **Thread 2** | Báo cáo chứng minh tài liệu (`.md` & `.docx`) | **PASS** | `node scripts/verify-provenance-stats.mjs` khớp **100%** mọi số liệu (35.479 dòng, 9.203 mục từ, 42,13% đa nguồn, 65,14% Cấp A, 1.260/1.260 âm thanh, 25.801 dòng kho mở rộng, 29 P0 cách ly, 17 mẫu đối chiếu). Tệp `.docx` (42.849 B) hợp lệ XML 100%, bố cục đen trắng chuẩn (`#000000`, `0` ô tô nền màu, font `Times New Roman` / `Courier New`). |
| **Thread 3** | Tái cấu trúc Database & 2.415 Câu ôn tập / 32 Chủ đề | **PASS WITH NOTES** | 8 bảng chức năng + RLS đầy đủ trên cả `schema.sql` & `002_functional_schema_restructure.sql`; đã vá `review_notes = ''`, phân trang `fetchSupabaseQuizItems` (`quiz_questions` → `quiz_items`, tối đa 10 trang × 1.000 dòng), thêm `/backups/` vào `.gitignore`. Dữ liệu `quiz.json` đạt **2.415 câu / 32 chủ đề**, **0** trùng lặp, **0** mâu thuẫn đáp án–giải thích, đáp án cân bằng A/B/C/D (~25%), SHA-256 manifest khớp 6/6 gói. *Lưu ý:* cần chạy DDL & seed trên Supabase production. |
| **Thread 4** | Redesign Dashboard & Lưu giọng nói vào từ (+ Fix B) | **PASS** | Kiểm thử trực tiếp trên Chromium thật (`1440×900` & `390×844`): Home chip `Chào hỏi` hoạt động (`QA-001`), thống kê `2.415+` (`QA-003`), bàn phím có `ƀ` bỏ `ě` (`QA-020`); Dashboard bảng **6 cột** gọn đẹp (`1111px`), KPI & tab Nội dung chuẩn **2.415 câu / 32 chủ đề** (`QA-002`), tìm `hngêi` đưa `nhà / Hngêi` lên #1 (`QA-004`), lọc Chủ đề sạch rác (`259 → 219`, `QA-005`), Mobile 390px **0 tràn ngang** (`select` rộng `330px` gọn trong khung `353px`, `QA-014`), mở 2 Detail Drawer liên tiếp chỉ còn **1 lớp** (`QA-015`), Thu âm & Phòng thu mượt, dựng lại widget khi quay lại `#dashboard` & đồng bộ `audio_path` đã xác minh, **0** lỗi console/page/network. |
| **Thread 5** | Báo cáo KHKT chuẩn Phụ lục III (`IIIa` & `IIIb`) | **PASS WITH NOTES** | `python scripts/build-khkt-docx.py` PASS 100% và XML trùng khớp hoàn toàn với `HEAD` (0 diff XML). Khung II Dự án Kỹ thuật 4 mục chuẩn, A4 (`11906×16838 twips`), lề `3-2-2-2 cm`, `Times New Roman 13pt`, giãn dòng `single` + `after 3pt`, ~4,2 trang (≤ 15), `IIIb` **299 chữ** (≤ 300), **0** từ cấm (tên trường/HS/lớp/logo/URL/QR), có chú thích nguồn dưới 2 bảng, khớp 44 tệp / 328 test. *Lưu ý:* mục 3.5 đang giữ chỗ `[CẦN BỔ SUNG SỐ LIỆU THỰC TẾ]` để học sinh điền khảo sát thật trước khi nộp. |
| **Thread 6** | QA Thực tế (26 lỗi) & Bản vá Bảo mật | **PASS** | Đã đối chiếu đầy đủ 26 lỗi trong `docs/qa-real-usage-bug-report.md`: **19/26 lỗi đã sửa dứt điểm & xác minh**, 1 lỗi sửa phần UI (`QA-001`, giữ gói tĩnh 1.260 theo thiết kế nhẹ), 6 tồn đọng thuộc phạm vi bổ sung kho từ bản ngữ / tối ưu tương lai (`QA-011`, `QA-013`, `QA-017`, `QA-019`, `QA-025`, `QA-026`); **6/6** bản vá bảo mật/dữ liệu/UI từ GPT cross-review (`1de72ac`) đã kiểm chứng đạt. |

---

## 2. Kết Quả Cổng Kỹ Thuật Tổng Thể (Chạy Mới Trong Worktree)

| Cổng kỹ thuật | Lệnh thực thi chính xác | Kết quả | Chi tiết đo được |
| :--- | :--- | :---: | :--- |
| **TypeScript Typecheck** | `npx tsc --noEmit` | **PASS** | Exit code `0`, `0` lỗi kiểu (thời gian ~11s). |
| **Unit & Integration Tests** | `npm test` (`vitest run`) | **PASS** | Exit code `0` — **44 passed (44)** tệp kiểm thử; **328 passed \| 3 skipped (331)** ca kiểm thử trong `33,10s` (gồm `tests/translation-v2.test.ts` 27/27, `tests/dashboard-redesign-audio.test.ts` 6/6, `tests/features/dashboard.test.ts` 11/11, `tests/features/home.test.ts` 9/9, `tests/security/smoke.test.ts` 4/4, `tests/unit/master-dictionary.test.ts` 1/1). |
| **Production Build** | `npm run build` (`tsc && vite build`) | **PASS** | Exit code `0` — biên dịch `96 modules` trong `4,64s`; gói chính `dist/assets/main-B5Idjw6N.js` đạt `155,30 kB` (`gzip: 45,92 kB`), `dashboard` `189,40 kB` (`gzip: 53,05 kB`). |

---

## 3. Chi Tiết Kiểm Chứng Độc Lập Từng Thread

### 3.1. Thread 1 — Engine Dịch Thuật Zero-Hardcode (+ Fix A)

#### A. Xác minh Zero-Hardcode
Đã đọc và rà soát toàn bộ mã nguồn của **9 tệp**:
- `src/services/translation/normalizer.ts` (416 dòng)
- `src/services/translation/types.ts` (176 dòng)
- `src/services/translation/alignment-model.ts` (676 dòng)
- `src/services/translation/corpus-index.ts` (838 dòng)
- `src/services/translation/tm-engine.ts` (563 dòng)
- `src/services/translation/viterbi-decoder.ts` (765 dòng)
- `src/services/translation.service.ts` (521 dòng)
- `src/services/ai-translation.service.ts` (611 dòng)
- `workers/ai-translate-worker.js` (473 dòng)

**Kết quả kiểm tra:**
- **0** bảng từ vựng viết cứng, **0** bảng cụm từ ánh xạ thủ công, **0** bảng nghĩa ưu tiên (preferred-sense map) hay ví dụ tên riêng viết cứng trong prompt AI.
- Các quy tắc trong `normalizer.ts` hoàn toàn thuần cơ chế chính tả / âm vị học (NFC, caron `\u030C → \u0306`, dấu nháy, tiền thanh hầu `ƀ ↔ 'b`, biến âm phương ngữ & rụng mũi cuối *denasolaryngealisation* theo Smith 1979) và mẫu cấu trúc tham chiếu chéo từ điển (`dạng viết khác của`, `biến thể của`, `xem thêm`).
- Đã xác minh bản vá bảo mật `1de72ac` tại `workers/ai-translate-worker.js:366-371` giới hạn kích thước đầu vào (`corpusVersion ≤ 120`, `glossary ≤ 60`, `examples ≤ 20`, `draft ≤ 7.500`, `lockedSentences ≤ 20`, `segments ≤ 80`) để chống lạm dụng tài nguyên Worker.

#### B. Kết quả chạy mới `node scripts/translation-benchmark.mjs`
- **Kho dữ liệu:** `public/data/dashboard/tudien.json` (`9.203` mục từ)
- **Thời gian dựng chỉ mục (Warmup):** `1.819,85 ms` | **Tổng thời gian chạy:** `9.102,6 ms`

| Hạng mục đo | Chỉ số chính | Kết quả đo thực tế |
| :--- | :--- | :--- |
| **Round-trip `V→X→V`** | 9.062 mục | Strict: **6.538 (72,15%)** · Compatible (đồng nghĩa/đồng âm): **9.059 (99,97%)** · Unmatched: **0** (`1.201,65 ms`) |
| **Round-trip `X→V→X`** | 8.938 mục | Strict: **6.550 (73,28%)** · Compatible: **8.938 (100,00%)** · Unmatched: **0** (`1.115,04 ms`) |
| **5.822 cặp câu song ngữ (`ev ↔ ex`)** | `V→X` / `X→V` | Memory match: **97,37%** / **97,27%** · Avg confidence: **100%** / **99,97%** · Unmatched: **0** / **0** · Tốc độ: `0,0676` / `0,0898 ms/câu` |
| **Golden Benchmark (v1.0.0)** | 50 câu / 8 nhóm | **42/50 đạt (84%)** — 8 câu lệch đều do đặc thù kho từ zero-hardcode (`xin chào`, `bố → Pa → cha`, `chiĕ` vs `chíêng`, `pơkeăng → thuốc → hat`) |
| **Zero-TM Viterbi (200 câu mẫu)** | `V→X` / `X→V` | Token Coverage: **96,32%** / **95,13%** · Token F1: **74,02%** / **73,89%** · Viterbi p50: `0,325` / `0,663 ms` · p95: `1,127` / `2,836 ms` |
| **Độ trễ toàn chuỗi câu mới (End-to-End)** | Full pipeline | **p50 = 2,16 ms** · **p95 = 4,732 ms** |

#### C. Kết quả chạy mới `node scripts/qa-translation-matrix.mjs` (126 tình huống / 12 phương diện)

| Kho ngữ liệu | Số mục | Warmup | Word Coverage | p50 / p95 / Max | Phân bổ Mode |
| :--- | ---: | ---: | ---: | :--- | :--- |
| **Kho đầy đủ** (`tudien.json`) | 9.203 | `1.802,87 ms` | **90,46%** *(trước Fix A: 88,95%)* | `1,115` / `4,962` / `18,909 ms` | `exact:30, phrase:80, memory:2` (**112/126 = 88,9%**), `partial:12, unmatched:1, empty:1` |
| **Kho tĩnh runtime** (`words+phrases.json`) | 1.260 | `314,98 ms` | **68,62%** *(trước Fix A: 67,34%)* | `0,559` / `1,643` / `4,892 ms` | `exact:22, phrase:25, partial:66, unmatched:12, empty:1` |

#### D. Xác minh từng ca lỗi của Fix A trên kết quả chạy mới
- **`QA-006` (Viết HOA / TitleCase / Đầu câu + tên riêng):** **ĐẠT** — `XIN CHÀO BẠN` → `Pa Kôh Chíêng` (`phrase 100%`), `TOI DI HOC` → `Á Lám hok` (`phrase 100%`), `Tôi Đi Học Ở Trường` → `Á Lám hok A Hngêi hok` (`phrase 100%`), `Chào Minh!` → `Kôh Minh!` (`phrase 100%`, dịch ngược exact `Chào Minh!`).
- **`QA-007` (Tên riêng đơn lẻ `Minh`, `Lan`):** **ĐẠT** — `Minh sống ở Kon Tum.` → `Minh ereh ối Kon Tum.` (round-trip exact), `Lan đi đến Đăk Tô cùng Minh.` → `Lan lám trôh Đăk Tô i tui Minh.` (round-trip exact).
- **`QA-008` (Phương ngữ VOV4 `lăm` = "đi"):** **ĐẠT (5/5 câu)** — `D04-09`, `D06-10`, `D07-09`, `D10-08`, `D12-05` đều dịch `lăm → đi` (ví dụ `Eh lăm a lăi?` → `Anh đi ở nào?`, `kơpô lăm a tróang` → `kơpô đi ở đường`), hết hẳn va chạm `lớp học`.
- **`QA-009` (Tiếng Việt không dấu):** **ĐẠT** — `toi di hoc o truong` → `á lám hok a hngêi hok` (round-trip: `tôi đi học ở trường học`); `cam on ban nhieu` → `mơnê chíêng hen` (round-trip: `cảm ơn bạn nhiều`).
- **`QA-010` (Trần điểm WSD của `ối`):** **ĐẠT** — `gá ối a hngêi` → `nó ở ở nhà`, `Minh ối a Kon Tum 'báng Đăk Tô.` → `Minh ở ở Kon Tum với Đăk Tô.` (không còn bị bigram LM lật thành `ngồi`).
- **`QA-012` (Vỡ cụm & Chữ hoa giữa câu):** **ĐẠT** — `cơm hôm nay rất ngon` → `hme hai kố 'nang kơhiêm` (đã viết thường giữa câu, round-trip exact), `mẹ nấu canh cá` → round-trip exact, `D08-04` → round-trip exact, `Á ôh ti lĕ.` → `Tôi chẳng cải thiện.` (hết lặp `không không`).
- **`QA-016` (Giữ dấu câu kết thúc ở Template Substitution):** **ĐẠT** — `D07-08` `Đừng đi vào rừng một mình!` → `Pôi ta lám tung kong môi ngế!` (`memory 80%`, giữ nguyên dấu `!`).
- **`QA-018` (Điểm tin cậy `folded`, tách `preserved` khỏi `oov`, token `5km`):** **ĐẠT** — Tra trực tiếp `cam on` trả `tier: 'folded', confidence: 0.85` (không còn `1.0`); `5km` giữ nguyên thành 1 token `5km:preserved`; `Việt Nam có 54 dân tộc.` đạt `mode: 'phrase', confidence: 1` với `Việt Nam:preserved` và `54:preserved`.

---

### 3.2. Thread 2 — Báo Cáo Chứng Minh Tài Liệu

1. **Chạy mới `node scripts/verify-provenance-stats.mjs` (exit code `0`):**
   - Toàn vẹn 6 tệp `.xlsx`: **100,00% Unicode NFC (`0` lỗi)**, `0` boilerplate rác web. Bản tổng `docs/tu-dien-xo-dang-tong.xlsx` (`SHA256=a976373635e5e91e...`): **13 sheet · 35.479 dòng · 326.298 ô · 7 ô caron** (đã giải trình minh bạch trong báo cáo).
   - Bảng chính `Tu_Dien`: **9.203 mục từ** (`3.914` từ đơn / `5.289` cụm Việt; `3.820` từ đơn / `5.383` cụm Xơ Đăng); xác thực đa nguồn `>= 2` cụm: **3.877/9.203 (42,13%)** (`3.557` × 2, `295` × 3, `25` × 4); nguồn học thuật Cấp A: **5.995/9.203 (65,14%)**; sẵn dùng: **7.188 (78,10%)** / chờ giáo viên duyệt: **2.015 (21,90%)**; xuất hiện `>= 2` lượt trên VOV4: **3.541 (38,48%)**; chuẩn Đăk Tô: **5.940 (64,54%)**; biến thể TMR/VOV4: **1.756 (19,08%)**.
   - Âm thanh bản ngữ & gói ứng dụng: **1.260/1.260 mục (100,00%)** khớp đĩa (`1.263` tệp trong `public/audio/` = `1.261 .webm` + `2 .mp3`, `8,46 MB`; `audio-pack.bin` `1.261` tệp `8,23 MB`, `SHA256=7f68c46e1e2c1181...`); bảo toàn `1.242` ID ở `Tu_Dien` + `14` ID ở `Loi_P0_Can_Sua` (`100%` khớp đĩa).
   - Kho mở rộng 6 trang tính: **25.801 dòng** → **20.495 (79,43%)** sẵn dùng · `4.407 (17,08%)` chờ chốt nghĩa · `899 (3,48%)` cách ly; `allCellsNfc=true`, `boilerplateCount=0`, `externalLangLeakCount=0`.
   - Cách ly lỗi nghiêm trọng: **29 mục P0** (`14` `Tu_Dien`, `14` `Copy of Sheet1`, `1` `Data.Củ`), `0` mục lọt vào `Tu_Dien`.
   - Đối chiếu 17 mục từ mẫu đa nguồn: khớp 100% từng chỉ số trang `VXD 2008`, `SED 1976`, IPA `SEAlang/Lexibank`, tần suất VOV4 và trạng thái audio.
2. **Kiểm tra `docs/bao-cao-chung-minh-tai-lieu.md` & `docs/bao-cao-chung-minh-tai-lieu.docx`:**
   - Tệp `.docx` tồn tại (`42.849 bytes`), gồm 10 tệp thành phần OOXML, **100% XML/`.rels` hợp lệ** (`xml.etree.ElementTree` phân tích không lỗi).
   - Bố cục **đơn giản đen trắng tuyệt đối**: màu chữ duy nhất `['000000']`, tô nền `shading fills = []` (không hộp màu mè), font `['Courier New', 'Times New Roman']`, `785` đoạn văn, `12` bảng, `6.318` từ.
   - Mọi số liệu trong cả `.md` và `.docx` khớp **100%** với kết quả chạy mới của `verify-provenance-stats.mjs`.

---

### 3.3. Thread 3 — Tái Cấu Trúc Database & 2.415 Câu Ôn Tập / 32 Chủ Đề

1. **Kiểm tra lược đồ & bản vá bảo mật/dữ liệu (`supabase/*`, `scripts/*`, `src/services/*`, `.gitignore`):**
   - `supabase/schema.sql` và `supabase/migrations/002_functional_schema_restructure.sql` định nghĩa đồng bộ **8 bảng chức năng** (`admin_users`, `study_topics`, `dictionary_entries`, `quiz_questions`, `practice_cards`, `community_contributions`, `quality_reviews`, `assistant_faqs`), bật **RLS 8/8 bảng** với chính sách đọc công khai / ghi quản trị chặt chẽ + 5 chính sách Storage bucket `contributions-audio`.
   - **Bản vá bảo mật `review_notes = ''` (`1de72ac`):** Đã xác minh tại `supabase/schema.sql:596` và `supabase/migrations/002_functional_schema_restructure.sql:848` — RPC `approve_contribution` ghi chuỗi rỗng vào `dictionary_entries.review_notes` (giữ ghi chú nội bộ riêng tại `community_contributions.review_note`), ngăn rò rỉ ghi chú duyệt quản trị ra công khai.
   - **Bản vá phân trang & ánh xạ Quiz (`1de72ac`):** Đã xác minh `fetchSupabaseQuizItems()` tại `src/services/supabase.service.ts:1127-1153` phân trang `limit=1000&offset=...` (tối đa 10 trang = 10.000 dòng), ưu tiên bảng mới `quiz_questions` và tự động fallback sang `quiz_items`; `src/services/sheets.service.ts:793-799` ánh xạ đủ `explanation`, `question_type`, `difficulty`.
   - **Công cụ sao lưu & nạp dữ liệu:**
     - `node scripts/backup-supabase.mjs --dry-run` (exit `0`): hỗ trợ sao lưu đủ 14 bảng (8 chức năng + 6 cũ) kèm xác thực `Content-Range` và checksum SHA-256.
     - `node scripts/seed-supabase.mjs --dry-run --mode=functional` (exit `0`): chế độ bảo toàn từ điển trực tuyến (`preserve-live-dictionary`), lập kế hoạch nạp `32` `study_topics`, `9.203` `dictionary_entries`, `2.415` `quiz_questions`, `153` `practice_cards`, `40` `assistant_faqs`, `29` `quality_reviews`.
     - `.gitignore:35` đã có `/backups/` ngăn commit nhầm bản sao lưu DB.
2. **Kiểm chứng độc lập dữ liệu tĩnh (`public/data/quiz.json`, `topics.json`, `dict-manifest.json`):**
   - `quiz.json`: **2.415 câu hỏi**, **2.415 ID duy nhất** (`0` trùng ID), **0** trùng nội dung câu hỏi, **0** lựa chọn rỗng, **0** trùng đáp án trong cùng 1 câu, **0** đáp án sai định dạng, **0** mâu thuẫn giữa đáp án đúng và lời giải thích, **0** trường sai chuẩn Unicode NFC.
   - Phân bổ đáp án đúng cực kỳ cân bằng: **A = 624 (25,8%) · B = 594 (24,6%) · C = 609 (25,2%) · D = 588 (24,3%)** (chấm dứt triệt để lỗi 221/221 đáp án A của ngân hàng cũ).
   - Phân bổ 4 dạng câu hỏi: `vi_to_xd`: **774** · `xd_to_vi`: **852** · `fill_example`: **492** · `topic_usage`: **297** (độ khó 1/2/3: `1.491` / `432` / `492`).
   - `topics.json`: đúng **32 chủ đề**, tổng `questionCount = 2.415`, **0** chủ đề lệch số câu với `quiz.json`, **0** nhãn thừa ngoài danh mục.
   - `dict-manifest.json`: **6/6 gói** (`words`: 954, `phrases`: 306, `quiz`: 2.415, `chat`: 40, `topics`: 32, `practiceCards`: 153) khớp **100%** cả kích thước byte và mã băm SHA-256 trên đĩa.

---

### 3.4. Thread 4 — Redesign Dashboard & Lưu Giọng Nói Vào Từ (+ Fix B)

#### A. Kiểm tra mã nguồn & kiểm thử đơn vị
- `tests/dashboard-redesign-audio.test.ts` (**6/6 PASS**) và `tests/features/dashboard.test.ts` (**11/11 PASS**) xác minh toàn bộ bảng 6 cột, Detail Drawer, ghi âm trực tiếp lưu vào mục từ, Phòng thu âm, chống XSS, cùng các test hồi quy cho `QA-002`, `QA-004`, `QA-005`, `QA-015`.
- **Xác minh 2 bản vá từ commit `1de72ac`:**
  - `src/features/dashboard/dashboard.ts:1273-1290`: cờ `needsRerenderOnReturn` bảo đảm gọi `renderAll()` dựng lại đầy đủ widget & bộ lắng nghe khi người dùng rời `#dashboard` sang tab khác rồi quay lại.
  - `src/services/supabase.service.ts:890-904`: `updateSupabaseDictionaryAudio` cập nhật đồng bộ cả `audio_url` và `audio_path` (có fallback an toàn nếu DB cũ chưa chạy migration cột `audio_path`).

#### B. Kết quả kiểm thử ứng dụng THẬT trên Chromium (`vite preview --host 127.0.0.1 --port 4174` + `preview_*`)
Máy chủ preview và tab trình duyệt đã được đóng sạch sau kiểm thử.

| Khu vực / Tình huống kiểm thử | Viewport | Kết quả đo thực tế | Trạng thái |
| :--- | :---: | :--- | :---: |
| **Home (`/`): Chip gợi ý đầu tiên (`QA-001`)** | Desktop `1440×900` | Bấm chip `Chào hỏi` → trả `Khớp chính xác`, bản dịch `Koh eng`, `1` thẻ kết quả kèm phiên âm và câu ví dụ song ngữ | **PASS** |
| **Home (`/`): Thanh thống kê (`QA-003`)** | Desktop & Mobile | `#stat-questions` hiển thị **`2.415+`** (`2.415+ câu ôn tập`) | **PASS** |
| **Home (`/`): Bàn phím Xơ Đăng (`QA-020`)** | Desktop `1440×900` | 13 phím `ŏ ŭ ĕ ă â õ ẽ ĩ ƀ ĭ ê̆ ơ̆ ư̆` — **có `ƀ`, đã bỏ `ě`** (cả `contribute.html` cũng đã đồng bộ `ƀ` và bỏ `ě`) | **PASS** |
| **Dashboard (`#dashboard`): Bảng 6 cột** | Desktop `1440×900` | Bảng `.dash-table-dict` đúng **6 cột** (`""`, `Từ vựng`, `Chủ đề`, `Giọng đọc`, `Trạng thái`, `Thao tác`), rộng `1111px`, `scrollWidth = clientWidth = 1425px` | **PASS** |
| **Dashboard: KPI Tổng quan & Tab Nội dung (`QA-002`)** | Desktop `1440×900` | Thẻ KPI `Ôn tập & Chủ đề`: **`2.415 trắc nghiệm · 153 thẻ học · 32 chủ đề`**; Tab `Ôn tập & Nội dung`: **`Trắc nghiệm (2.415)`**, `Thẻ học & Trò chơi (153)`, `Hỏi đáp Chatbot (40)`, **`Ngân hàng câu Trắc nghiệm (2.415) · 32 chủ đề`** | **PASS** |
| **Dashboard: Tìm `hngêi` (`QA-004`)** | Desktop `1440×900` | Kết quả #1: **`nhà \| Hngêi`**, #2: `Ngôi nhà \| Hngêi`, #3: `tù \| hngêi phak` (ưu tiên khớp từ mục chính lên đầu) | **PASS** |
| **Dashboard: Lọc Chủ đề (`QA-005`)** | Desktop `1440×900` | Dropdown còn **219** chủ đề tiếng Việt sạch (đã loại bỏ sạch 40 nhãn rác tiếng Anh `yes_no_question_marker_hai`, `interrogative_determiner_*`, `Vần A..Y`, ghi chú `DakTo` — `topicHasJunk: false`) | **PASS** |
| **Dashboard: Mở 2 Detail Drawer liên tiếp (`QA-015`)** | Desktop `1440×900` | Mở dòng 1 (`ai`) → `openCount = 1`; mở tiếp dòng 2 (`Ái chà`) → `openCount = 1` (tự thay thế lớp cũ, không chồng); bấm `Esc` → `openCount = 0` | **PASS** |
| **Dashboard: Nút Thu âm & Phòng thu** | Desktop & Mobile | Bấm nút Thu âm trên dòng mở modal `Thu âm giọng đọc cho mục từ`; bấm Phòng thu (`Thu âm nhanh`) mở giao diện Phòng thu kèm nút `Bắt đầu thu âm` / `Đóng phòng thu` mượt mà | **PASS** |
| **Dashboard: Điều hướng `#dashboard → #home → #dashboard`** | Desktop `1440×900` | Lớp `dashboard-mode` bật/tắt đúng; quay lại `#dashboard` dựng lại đầy đủ 40 dòng bảng & tương tác tìm kiếm bình thường | **PASS** |
| **Mobile Layout (`QA-014`)** | Mobile `390×844` | Dashboard (`Kho từ điển`): `clientWidth = scrollWidth = 375px` (**0 tràn ngang**), `select[aria-label="Lọc theo chủ đề"]` rộng **`330px`** (`left: 23, right: 352`) nằm gọn trong khung lọc `353px`. Home mobile: `scrollWidth = 375px` (0 tràn ngang). | **PASS** |
| **Console / Page / Network Diagnostics** | Toàn phiên kiểm thử | `consoleEntries: []` (**0** lỗi console, **0** `pageerror`), `21/21` yêu cầu mạng thành công (**0** lỗi 4xx/5xx) | **PASS** |

---

### 3.5. Thread 5 — Báo Cáo KHKT Chuẩn Phụ Lục III

1. **Chạy mới `python scripts/build-khkt-docx.py` (exit code `0`):**
   - Sinh lại cả `docs/khkt/Bao_cao_KHKT_Phu_luc_IIIa.docx` và `docs/khkt/Bao_cao_Tom_tat_Phu_luc_IIIb.docx`, tự kiểm tra tuân thủ: `TAT CA KIEM TRA TUAN THU PHU LUC IIIa/IIIb: PASS`.
   - Đối chiếu nhị phân từng tệp XML bên trong `.docx` mới sinh với bản đang lưu tại `HEAD`: **0 khác biệt XML** (`XML diffs vs HEAD: []` cho cả hai tệp), chứng tỏ quy trình build hoàn toàn xác định (deterministic). (Đã khôi phục timestamp zip sạch qua `git checkout` để không làm bẩn worktree).
2. **Kiểm định trực tiếp cấu trúc OOXML và nội dung đối chiếu chuẩn Phụ lục III:**
   - **Khổ giấy & Lề trang:** `pgSz = 11906 × 16838 twips` (chuẩn **A4** `21,0 × 29,7 cm`); `pgMar`: trái `1701 twips` (**3,0 cm**), trên/phải/dưới `1134 twips` (**2,0 cm**) — đúng chuẩn **3–2–2–2 cm**.
   - **Kiểu chữ & Giãn dòng:** Duy nhất font **`Times New Roman`**, cỡ thân bài `26 half-pt` (**13 pt**), giãn dòng `w:line="240" w:lineRule="auto"` (**single**), cách đoạn `w:after="60"` (**3 pt**).
   - **Dung lượng:** `IIIa` ước lượng **~4,2 trang** (`3.535` từ, an toàn tuyệt đối dưới giới hạn `≤ 15 trang`); `IIIb` phần tóm tắt đạt đúng **299 chữ** (≤ 300 chữ; tổng tệp cả tiêu đề là 336 chữ).
   - **Khung II Dự án Kỹ thuật:** Đủ 4 mục chuẩn (`1. Vấn đề nghiên cứu cần giải quyết`, `2. Thiết kế và phương pháp nghiên cứu`, `3. Thực hiện, chế tạo và kiểm tra`, `4. Kết quả, kết luận và khả năng ứng dụng`) + `Tài liệu tham khảo` (13 mục học thuật sạch, không chứa URL).
   - **Ẩn danh tuyệt đối & Chống yếu tố cấm:** **0** tên trường, **0** tên học sinh/GVHD, **0** tên lớp, **0** ảnh/logo (`word/media/` rỗng), **0** URL, **0** mã QR.
   - **Chú thích nguồn dưới bảng:** Cả **Bảng 1** (`IIIa:49`) và **Bảng 2** (`IIIa:82`) đều có dòng chú thích nguồn đặt ngay dưới bảng đúng quy chuẩn.
   - **Độ khớp số liệu:** Khớp hoàn toàn với kết quả chạy thực tế (`35.479` dòng, `9.203` mục từ, `42,13%` đa nguồn, `65,14%` Cấp A, `78,10%` sẵn dùng, `1.260/1.260` âm thanh, `2.415` câu / `32` chủ đề, round-trip `72,15% / 99,97%` & `73,28% / 100%`, Viterbi `96,32% / 74,02%` & `95,13% / 73,89%`, Golden `42/50`, bộ test `44 tệp / 328 bài đạt`, gói chính `~45 kB gzip`).
   - **Ghi chú trung thực:**
     - Tệp tham chiếu gốc `Phu luc III.pdf` nằm ngoài git repo nên đối chiếu dựa trên quy chuẩn chính thức Phụ lục III và bộ kiểm tra tự động trong `scripts/build-khkt-docx.py`.
     - Mục `3.5` giữ chỗ trung thực `[CẦN BỔ SUNG SỐ LIỆU THỰC TẾ: khảo sát độ dễ dùng với học sinh và kết quả chấm của người bản ngữ...]` — không bịa đặt số liệu khảo sát; người dùng cần bổ sung số liệu khảo sát thật trước khi nộp dự thi.
     - Các số độ trễ trong Bảng 2 (`0,44–0,74 ms` / p95 `2,48–4,22 ms`) là đo trên máy chạy trước; lần chạy mới trong worktree nhanh hơn (`0,325–0,663 ms` / p95 `1,127–2,836 ms`), hoàn toàn hợp lý do khác biệt phần cứng.

---

### 3.6. Thread 6 — Tổng Kết Tình Trạng Xử Lý 26 Lỗi QA & 6 Bản Vá Cross-Review

#### A. Bảng đối chiếu đầy đủ 26 lỗi từ `docs/qa-real-usage-bug-report.md`

| Nhóm | Tổng số | Đã sửa & xác minh | Sửa 1 phần (còn tùy chọn) | Tồn đọng (kho từ / tối ưu tương lai) |
| :--- | :---: | :---: | :---: | :---: |
| **P1 (Cao)** | 13 | **10** (`QA-002`→`010`, `012`) | **1** (`QA-001`) | **2** (`QA-011`, `QA-013`) |
| **P2 (Trung bình)** | 9 | **7** (`QA-014`→`016`, `018`, `020`→`022`) | 0 | **2** (`QA-017`, `QA-019`) |
| **P3 (Nhẹ)** | 4 | **2** (`QA-023`, `QA-024`) | 0 | **2** (`QA-025`, `QA-026`) |
| **TỔNG CỘNG** | **26** | **19 (73,1%)** | **1 (3,8%)** | **6 (23,1%)** |

Chi tiết phân nhóm:
1. **19 lỗi đã sửa dứt điểm và xác minh trực tiếp (Fix A + Fix B):**
   - **Fix A (Dịch thuật — 8 lỗi):** `QA-006`, `QA-007`, `QA-008`, `QA-009`, `QA-010`, `QA-012`, `QA-016`, `QA-018`.
   - **Fix B (UI / Dashboard / Dữ liệu / A11y / Copy — 11 lỗi):** `QA-002`, `QA-003`, `QA-004`, `QA-005`, `QA-014`, `QA-015`, `QA-020`, `QA-021` (`chat.json` nâng lên 40 câu FAQ có câu giới thiệu ngôn ngữ/dân tộc Xơ Đăng), `QA-022` (`#installGuideModal` & các slide ẩn Onboarding đã gắn `aria-hidden="true" inert`), `QA-023` (`quiz.html` sửa thành `5, 10, 20 hoặc 30`), `QA-024` (`0` chữ `Xê Đăng` còn sót ở `chat.json` & `p0-qa.json`).
2. **1 lỗi đã sửa mặt giao diện, giữ tùy chọn mở rộng kho tĩnh:**
   - **`QA-001`:** Chip gợi ý đầu tiên trên Trang chủ đã đổi sang `Chào hỏi` và trả kết quả chuẩn (`Koh eng`) kèm audio & ví dụ; gói runtime tĩnh vẫn giữ `1.260` mục (nhẹ cho PWA offline) — mở rộng lên `9.203` mục offline là bước nâng cấp tùy chọn.
3. **6 tồn đọng được phân loại rõ (không chặn tích hợp):**
   - **Thuộc biên soạn kho từ điển bản ngữ (không được hardcode trong engine):** `QA-011` (bổ sung cụm `xin chào`, tách `thuốc` y tế / `thuốc lá`, nghĩa tiền tệ `đồng`), `QA-013` (xử lý cụm OOV kỹ thuật hiện đại & đồng bộ kho tĩnh để hết `cho → Con chó`, `tơdroăng → Lạc hậu`), `QA-019` (bổ sung các từ lõi còn thiếu `mâu`, `tiêng`, `tơm`, `kơpô`, `bri`, nghĩa sở hữu `dêi` và tùy chọn chịu lỗi gõ nhẹ).
   - **Tối ưu hiệu năng & cải tiến UX nhẹ:** `QA-017` (chuyển dựng `CorpusIndex` ~1,8s cho 9.203 mục vào Web Worker), `QA-025` (thông báo rõ hơn khi bấm Nộp bài sớm ở `#quiz`), `QA-026` (gợi ý biến thể dấu gần `ka`/`ká`).

#### B. Xác minh 6 bản vá Bảo mật / Dữ liệu / Dashboard từ vòng GPT cross-review (`commit 1de72ac`)

| # | Tệp được vá | Nội dung bản vá | Xác minh độc lập |
| :-: | :--- | :--- | :---: |
| 1 | `supabase/schema.sql:596`, `supabase/migrations/002_functional_schema_restructure.sql:848` | Đặt `review_notes = ''` khi `approve_contribution` đẩy từ sang bảng công khai `dictionary_entries` | **VERIFIED** |
| 2 | `src/services/supabase.service.ts:1127-1153` | Phân trang `fetchSupabaseQuizItems` (`limit=1000`, tối đa 10 trang), ưu tiên `quiz_questions` → fallback `quiz_items` | **VERIFIED** |
| 3 | `src/services/sheets.service.ts:793-799` | Ánh xạ đủ các cột `explanation`, `question_type`, `difficulty` từ bảng quiz Supabase | **VERIFIED** |
| 4 | `src/services/supabase.service.ts:890-904` | Đồng bộ cả `audio_path` kèm `audio_url` trong `updateSupabaseDictionaryAudio` (kèm fallback khi DB cũ thiếu cột) | **VERIFIED** |
| 5 | `src/features/dashboard/dashboard.ts:1273-1290` | Cờ `needsRerenderOnReturn` dựng lại widget/listener khi điều hướng rời rồi quay lại `#dashboard` | **VERIFIED** |
| 6 | `workers/ai-translate-worker.js:366-371` & `.gitignore:35` | Giới hạn chiều dài mảng/chuỗi payload đầu vào Worker & loại trừ `/backups/` khỏi Git | **VERIFIED** |

---

## 4. Khuyến Nghị Các Bước Tiếp Theo Cho Người Dùng

1. **Triển khai cơ sở dữ liệu Supabase Production (Ưu tiên #1 — bắt buộc để bản live đồng bộ 2.415 câu / 32 chủ đề và bảng chức năng mới):**
   - Bước 1: Sao lưu DB hiện tại bằng `node scripts/backup-supabase.mjs` (tệp lưu tại `backups/`, đã được `.gitignore`).
   - Bước 2: Chạy toàn bộ tập lệnh DDL `supabase/migrations/002_functional_schema_restructure.sql` trong **Supabase SQL Editor**.
   - Bước 3: Nạp dữ liệu chuẩn hóa bằng `node scripts/seed-supabase.mjs --mode=functional` (mặc định bảo toàn toàn bộ mục từ đã chỉnh tay trên production).
2. **Hoàn thiện Báo cáo KHKT trước khi nộp dự thi (Ưu tiên #2):**
   - Thực hiện khảo sát thực tế với học sinh (mức độ dễ dùng, hiệu quả tự học) và lấy biên bản thẩm định mẫu của giáo viên bản ngữ cho nhóm `2.015` mục `CAN_GIAO_VIEN_DUYET`, sau đó điền số liệu thật vào mục **3.5** của `docs/khkt/Bao_cao_KHKT_Phu_luc_IIIa.md` rồi chạy lại `python scripts/build-khkt-docx.py`.
3. **Nâng cấp trải nghiệm offline & chất lượng ngữ liệu (Ưu tiên #3 — tùy chọn sau phát hành):**
   - Xuất bản gói runtime tĩnh đầy đủ (hoặc phân mảnh theo vần) từ kho `9.203` mục kèm cột `vov4Variant` để người dùng ngoại tuyến có đủ 9.203 mục (khắc phục triệt để độ phủ `68,62% → 90,46%` và loại bỏ lỗi `cho → Con chó` trên gói tĩnh).
   - Chuyển `getCorpusIndex()` vào Web Worker để tránh chặn main thread ~1,8s khi nạp đủ 9.203 mục trên máy cấu hình thấp (`QA-017`).
   - Bổ sung các mục từ bản ngữ còn thiếu (`xin chào`, `mâu`, `kơpô`, `bri`, nghĩa sở hữu `dêi`, tách nghĩa `thuốc`/`thuốc lá`) trực tiếp qua Dashboard Quản trị (không hardcode trong engine).
