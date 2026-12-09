# Báo Cáo Kiểm Thử Thực Tế (Real App E2E) & Ma Trận Dịch Thuật 12 Phương Diện (Thread 6 — QA)

- **Nhánh kiểm thử**: `qa/t6-real-usage-e2e` (tích hợp toàn bộ kết quả Đợt 1 từ Thread 1–4, base commit `4a819c6`)
- **Môi trường kiểm thử**:
  - Build & Unit Test baseline: `npm run build` (**PASS**, 5.66s) · `npm test` (**PASS**, 44/44 files, 317 passed / 3 skipped)
  - App chạy thật qua `vite preview --host 127.0.0.1 --port 4173` + trình duyệt Chromium thật (`t3-code` MCP `preview_*`)
  - Viewport đã kiểm thử: **Desktop (1440×900)**, **Laptop (1280×720)**, **Mobile (390×844)** — đầy đủ cả **Light Mode** và **Dark Mode**
  - Script ma trận dịch thuật: `scripts/qa-translation-matrix.mjs` (**126 tình huống / 12 phương diện**), chạy song song trên cả **Kho đầy đủ** (`public/data/dashboard/tudien.json`, 9.203 mục) và **Kho runtime tĩnh** (`public/data/words.json` + `phrases.json`, 1.260 mục)
  - Đối chiếu chéo phân tích nguyên nhân gốc (cross-review) bởi `gpt-6.2-sol` (`reasoningEffort: high`)
- **Lưu ý phạm vi**: Báo cáo hoàn toàn chỉ đọc mã nguồn (`src/*`, `public/*`, `supabase/*`, `workers/*` được giữ nguyên 100%).

---

## 1. Tóm tắt tổng quan & Phân loại lỗi

| Mức độ | Số lượng | Phạm vi chính | Trạng thái đề xuất trước Thread 7 |
| :--- | :---: | :--- | :--- |
| **P0 (Nghiêm trọng / Crash)** | **0** | Không ghi nhận crash JS (`pageerror`), `console.error`, hay lỗi tải mạng 4xx/5xx ở các luồng chính | Đạt ngưỡng không crash |
| **P1 (Cao — Sai chức năng / Dịch sai nghiêm trọng / Lệch dữ liệu)** | **13** | 5 lỗi App/UI/Dữ liệu thực tế (`QA-001`–`QA-005`) + 8 lỗi Dịch thuật & Kho runtime (`QA-006`–`QA-013`) | **BẮT BUỘC sửa các lỗi P1 cốt lõi trước khi đóng gói/chuyển Thread 7** |
| **P2 (Trung bình — UX / Layout / Edge Case / Hiệu năng)** | **9** | `QA-014`–`QA-022`: tràn `<select>` mobile, xếp chồng ngăn chi tiết, đóng băng luồng UI 1.4–1.8s khi build index, rớt dấu `!`, độ tin cậy ảo, bàn phím thiếu `ƀ` | Nên xử lý các lỗi UX rõ rệt (đặc biệt `QA-014`, `QA-015`, `QA-017`) |
| **P3 (Nhẹ / Cải tiến)** | **4** | `QA-023`–`QA-026`: đồng bộ câu chữ Quiz (`10, 20 hoặc 30` vs `5/10/20/30`), đồng nhất chính tả `Xê Đăng`/`Xơ Đăng` ở FAQ, a11y modal ẩn | Có thể gom sửa nhanh |
| **Tổng cộng** | **26** | **0 P0 · 13 P1 · 9 P2 · 4 P3** | — |

### Bảng tra cứu nhanh toàn bộ lỗi

| ID | Mức độ | Khu vực | Tóm tắt lỗi | File/Dòng nghi vấn |
| :--- | :---: | :--- | :--- | :--- |
| `QA-001` | **P1** | Home / Static Runtime | Bấm nút gợi ý đầu tiên **"Xin chào"** trên Trang chủ trả về **"Chưa tìm thấy bản dịch phù hợp"** (và toàn bộ app offline/không Supabase chỉ tải 1.260 mục thay vì 9.203 mục) | `src/features/home/home.ts:68-76`, `public/data/dict-manifest.json:4`, `src/services/sheets.service.ts:670-742` |
| `QA-002` | **P1** | Dashboard — Tổng quan & Nội dung | Dashboard vẫn hiển thị ngân hàng trắc nghiệm cũ **221 câu / 15 chủ đề** (đọc từ `overview.json` & `p0-qa.json` ngày 27/11/2026) thay vì **2.415 câu / 32 chủ đề** đang chạy ở `#quiz` | `src/features/dashboard/dashboard.ts:717`, `src/features/dashboard/tabs/content-tab.ts:28,1245`, `public/data/dashboard/overview.json`, `public/data/dashboard/p0-qa.json` |
| `QA-003` | **P1** | Home — Thanh thống kê | Trang chủ hardcode **`100+ câu ôn tập`** dù ngân hàng trắc nghiệm đã lên **2.415 câu** | `src/features/home/home.html:200`, `src/features/home/home.ts:842` |
| `QA-004` | **P1** | Dashboard — Tìm kiếm Kho từ | Tìm kiếm cục bộ trong Kho từ điển khớp cả chuỗi ví dụ (`ev`/`ex`) nhưng **không xếp hạng ưu tiên từ mục chính** → tìm `hngêi` trả về `ai`, `An lành`, `Ăn sáng` ở đầu danh sách, chôn vùi mục `nhà / Hngêi` | `src/features/dashboard/tabs/tudien-tab.ts:150-154,1181-1194` |
| `QA-005` | **P1** | Dashboard — Bộ lọc Chủ đề | Dropdown **"Lọc theo chủ đề"** phình to tới **259 mục** chứa rác kỹ thuật tiếng Anh (`yes_no_question_marker_hai`, `interrogative_determiner_which`, `-ng/-m/-n (DakTo) <-> dấu trăng ˘ (Tou-mo-rong)`) và trộn lẫn `Vần A..Y` | `src/features/dashboard/tabs/tudien-tab.ts:196-214,1262-1266`, `public/data/dashboard/tudien.json` |
| `QA-006` | **P1** | Dịch thuật — Viết HOA & TitleCase | Câu viết HOA (`XIN CHÀO BẠN`, `TOI DI HOC`), Title Case (`Tôi Đi Học Ở Trường`), và mở đầu câu + tên riêng (`Chào Minh!`) bị chặn làm tên riêng → **0% chưa dịch (unmatched)** | `src/services/translation/normalizer.ts:263-267`, `src/services/translation/viterbi-decoder.ts:304-363` |
| `QA-007` | **P1** | Dịch thuật — Tên riêng đơn lẻ | Tên riêng 1 từ (`Minh`, `Lan`) không được bảo vệ, rơi vào tầng `folded` và bị dịch sai thành từ vựng khác (`Minh → Cha → Được`, `Lan → Hliu → Lẩn`) | `src/services/translation/viterbi-decoder.ts:185-195,331-357` |
| `QA-008` | **P1** | Dịch thuật — Phương ngữ `lăm` | Từ VOV4 phổ biến `lăm` ("đi") bị chuẩn hóa phương ngữ thành `lam` và va chạm với **`lớp học`** trong 5/5 câu kiểm thử (`Eh lăm a lăi?` → `Anh lớp học ở nào?`) | `src/services/translation/normalizer.ts:51-56,124-148`, `src/services/translation/corpus-index.ts:667-673` |
| `QA-009` | **P1** | Dịch thuật — Tiếng Việt không dấu | Nhập không dấu bị sai nghĩa nặng (`cam on ban nhieu` → `krui rơmêi péng hen` = *"cam ớn bắn nhiều"*; `toi di hoc` → *"dịch đi học"*) vì từ đơn `exact` ASCII (`cam`, `toi`) áp đảo cụm từ `folded` (`cảm ơn`, `tôi`) | `src/services/translation/viterbi-decoder.ts:94-197,430-476` |
| `QA-010` | **P1** | Dịch thuật — Cắt trần điểm WSD | Trần điểm `Math.min(8.0, totalSenseScore)` xóa nhòa khoảng cách ngữ cảnh giữa nghĩa đúng (`ối → ở`: 16.20) và nghĩa phụ (`ngồi`: 7.54), khiến bigram LM lật `gá ối a hngêi` → **`nó ngồi ở nhà`** | `src/services/translation/viterbi-decoder.ts:204-254,462-476,581-590` |
| `QA-011` | **P1** | Dịch thuật — Cụm giao tiếp & Đa nghĩa | `"xin chào"` → `pa kôh` (dịch ngược **`bố chào`**); `"buổi tối"` dịch ngược thành **`bố tối`**; `"chú bác đến thăm"` dịch ngược thành **`chú cô ấy cõng`**; `"đồng"` (tiền tệ) → `klang` (ruộng); `"pơkeăng"` → `thuốc` → **`hat` (thuốc lá)** | `src/services/translation.service.ts:186-209`, `src/services/translation/corpus-index.ts:286-353`, `public/data/dashboard/tudien.json` |
| `QA-012` | **P1** | Dịch thuật — Vỡ cụm & Chữ hoa giữa câu | `"hôm nay"` trả về **`Hai Kố`** (viết hoa giữa câu như tên riêng) rồi dịch ngược bị xẻ thành **`Chưa Này`**; tương tự `hai péa` → `ngày hai`, `kơchai tea` → `rau nước`, `ôh ti` → `không không` | `src/services/translation/normalizer.ts:278-302`, `src/services/translation/viterbi-decoder.ts:455-478` |
| `QA-013` | **P1** | Dịch thuật — Từ ghép OOV & Kho tĩnh | Cụm hiện đại ngoài kho bị xẻ ghép sai nghĩa (`phần mềm` → `pa rơbén` = **`bố mềm`**, `trạm y tế` → `trạm y xối` = **`trạm y cúng`**); trên kho tĩnh 1.260 mục, `cho` → **`Con chó`** (`kơbố cho pa gá?` → **`ai con chó bố nó?`**) và `tơdroăng` → **`Lạc hậu`** | `src/services/translation/viterbi-decoder.ts:500-544`, `public/data/words.json` (dòng 548, 702) |
| `QA-014` | **P2** | Dashboard — Mobile 390px Layout | Trên Mobile 390px, `<select aria-label="Lọc theo chủ đề">` tràn ngang **448px** (vượt khỏi thẻ lọc 351px và tràn khỏi mép phải màn hình 81px) do `max-width: none` gặp option dài | `src/styles/features/dashboard.css:3385-3387` |
| `QA-015` | **P2** | Dashboard — Detail Drawer | Mở Ngăn chi tiết từ mục thứ 2 khi ngăn cũ chưa đóng sẽ **mount chồng 2 `.dash-drawer-backdrop.open`**; nhấn `Esc` chỉ đóng 1 lớp, lớp cũ kẹt trên màn hình | `src/features/dashboard/tabs/dictionary-detail-drawer.ts:13-33,196-212` |
| `QA-016` | **P2** | Dịch thuật — TM Template mất dấu câu | `tryTemplateSlotSubstitution` làm **rơi dấu chấm than `!`** ở cuối câu khi câu mẫu TM không có dấu cuối (`Đừng đi vào rừng một mình!` → `Pôi ta lám tung kong môi ngế`) | `src/services/translation/tm-engine.ts:543-550` |
| `QA-017` | **P2** | Hiệu năng — Đóng băng luồng UI | Dựng `CorpusIndex` đồng bộ trên main thread tốn **1.44–1.76 giây** với 9.203 mục (713ms chuẩn bị + 605ms bảng cụm từ + 187ms IBM1 + 156ms xếp hạng), gây khựng giao diện ở lần dịch đầu tiên khi đồng bộ kho đầy đủ | `src/services/translation/corpus-index.ts:470-820`, `src/features/home/home.ts:447` |
| `QA-018` | **P2** | Dịch thuật — Điểm tin cậy & Token hóa | Tra trực tiếp qua tầng `folded` vẫn báo `mode: "exact", confidence: 1`; số & tên riêng được bảo vệ lại tính là `oov` (kéo tụt confidence); `5km` bị tách thành `5` + `km` | `src/services/translation.service.ts:186-222,356-378`, `src/services/translation/normalizer.ts:11-12` |
| `QA-019` | **P2** | Dịch thuật — Ngữ cảnh `dêi` & thiếu từ vựng lõi | `hngêi dêi á` → `nhà tự tôi` vì `dêi` chỉ có 1 ứng viên `tự` nên bỏ qua WSD; thiếu/không nhận các từ lõi Xơ Đăng trong câu thực tế (`mâu`, `tiêng`, `tơm`, `kơpô`, `bri`); không chịu lỗi chính tả nhẹ (`cơmm`, `uốg`) | `src/services/translation/corpus-index.ts:654-712`, `src/services/translation/viterbi-decoder.ts:433-442` |
| `QA-020` | **P2** | Home & Contribute — Bàn phím Xơ Đăng | Bàn phím ký tự đặc biệt ở Trang chủ & Đóng góp **thiếu chữ `ƀ`** (âm tiền thanh hầu rất phổ biến trong tiếng Xơ Đăng VOV4) nhưng vẫn giữ chữ **`ě` (dấu mũ ngược caron)** đã chuẩn hóa bỏ | `src/features/home/home.html:175-189`, `src/features/contribute/contribute.html` |
| `QA-021` | **P2** | Chatbot — Độ phủ FAQ tự nhiên | Hỏi câu cơ bản *"Tiếng Xơ Đăng là ngôn ngữ của dân tộc nào?"* nhận câu trả lời fallback *"Xin lỗi, tôi chưa hiểu câu hỏi của bạn"* (dù bấm đúng chip gợi ý có sẵn thì trả lời chính xác) | `public/data/chat.json`, `src/services/faq.service.ts` |
| `QA-022` | **P2** | Accessibility — Modal ẩn vẫn expose `role="dialog"` | `#installGuideModal` có `style="display:none;"` nhưng thiếu `aria-hidden="true"` / `inert`; các slide ẩn của `#onboardingModal` làm lộ chuỗi dấu chấm `• • • • •` trong Accessibility Tree | `src/components/install-modal/install-modal.html:1`, `src/features/onboarding/onboarding.html:11-99` |
| `QA-023` | **P3** | Quiz — Copy chưa đồng bộ | Mô tả phụ ở `#quiz` ghi *"10, 20 hoặc 30 câu hỏi trắc nghiệm"* trong khi dropdown thực tế có thêm lựa chọn **5 câu** | `src/features/quiz/quiz.html:4,36-39` |
| `QA-024` | **P3** | Chatbot & Dashboard — Chính tả tên dân tộc | Dữ liệu FAQ (`chat.json`) và bảng câu hỏi cũ ở Dashboard vẫn dùng lẫn **`Xê Đăng`** thay vì chuẩn thống nhất **`Xơ Đăng`** | `public/data/chat.json`, `public/data/dashboard/p0-qa.json` |
| `QA-025` | **P3** | Quiz — Mức độ nhất quán khi bấm Nộp sớm | Bấm nút `Nộp bài (1/5)` khi chưa trả lời hết chuyển sang câu tiếp theo mà không hiện thông báo giải thích rõ lý do chưa nộp được | `src/features/quiz/quiz.ts` |
| `QA-026` | **P3** | Dịch thuật — Khác biệt từ điển biến thể `ka` / `ká` | Test `gá ka hme 'báng ka` cho thấy kho đầy đủ phân biệt rõ `ka` (ăn) và `ká` (cá), nhưng không có cơ chế gợi ý biến thể dấu gần khi người dùng viết thiếu dấu sắc ở cuối cụm danh từ | `src/services/translation/viterbi-decoder.ts:94-183` |

---

## 2. Kết quả Trụ cột A — Kiểm thử tương tác ứng dụng THẬT (Real App E2E)

### 2.1 Ma trận kiểm thử Viewport × Giao diện (Light / Dark)

| Luồng kiểm thử | Desktop (1440×900) Light / Dark | Laptop (1280×720) Light / Dark | Mobile (390×844) Light / Dark | Console / Page / Network Errors | Ghi chú thực tế |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **1. Tra cứu & Dịch thuật (`/`)** | Pass layout (`scrollW=1440`) | Pass layout | Pass layout (`scrollW=375`, bàn phím cuộn ngang có `overflow-x: auto`) | **0 lỗi** (audio `.webm` trả về HTTP 200/206) | **Lỗi P1 `QA-001`**: chip **"Xin chào"** báo không tìm thấy; **Lỗi P1 `QA-003`**: thống kê `100+ câu ôn tập`; đổi chiều, gợi ý, phân tích cụm từ, nghe/sao chép/xóa hoạt động tốt |
| **2. Học & Kiểm tra (`#quiz`)** | Pass | Pass | Pass (`offending: []`) | **0 lỗi** (`quiz.json` 2.415 câu HTTP 200) | 32 chủ đề · 2.415 câu hiển thị chuẩn; tìm có dấu (`Thời gian`) & không dấu (`gia dinh`) chính xác; nút "Xem tất cả 32 chủ đề (+20)" đóng/mở tốt; Flashcard lật mượt, mở khóa sau 7 thẻ đầu, thi đủ 5 câu chấm điểm & giải thích đáp án rõ ràng |
| **3. Trò chơi (`games.html`)** | Pass | Pass | Pass (`scrollW=390`, canvas 366×552 gọn trong khung) | **0 lỗi** | Đã mở và tương tác thật cả 4 mini-game (**Lật Thẻ Trí Nhớ** 8 thẻ, **Mưa Từ Vựng**, **Bảo Vệ Làng**, **Nông Trại Số** 4 ô đất), Pause/Resume, Exit, Đổi giao diện Sáng/Tối, 3 modal Bảng vàng / Huy hiệu / Chứng nhận — mượt mà không lỗi |
| **4. Trợ lý Chatbot ngoại tuyến** | Pass | Pass | Pass bottom-sheet (`top: 152, bottom: 844, w: 375, h: 692`, trượt mượt) | **0 lỗi** (`chat.json` HTTP 200) | Đóng/mở lặp lại 3 chu kỳ ổn định; bấm chip gợi ý trả lời đúng; **P2 `QA-021`**: câu hỏi tự nhiên *"Tiếng Xơ Đăng là ngôn ngữ của dân tộc nào?"* không khớp FAQ |
| **5. Đóng góp từ vựng & ghi âm (`#contribute`)** | Pass | Pass | Pass (`offending: []`) | **0 lỗi** | Validation khi để trống text & khi thiếu âm thanh hoạt động đúng toast; chuyển tab `Từ đơn` / `Thu hàng loạt` mượt; giả lập sự kiện `offline` hiện đúng badge **"Đang offline"** |
| **6. Dashboard quản trị (`#dashboard`)** | **Bảng 6 cột ĐẠT** (`1111px`, không tràn ngang, hàng cao 63px đều) | **Bảng 6 cột ĐẠT** (`951px`, 3 nút thao tác thẳng hàng `y=547`) | **LỖI P2 `QA-014`**: `<select>` Chủ đề tràn **448px** ra ngoài thẻ 351px; bảng chuyển dạng card dọc `351px` ổn | **0 lỗi** (`overview.json`, `tudien.json`, `p0-qa.json`, `kwic.json` HTTP 200) | **Lỗi P1 `QA-002`**: KPI & tab Nội dung vẫn báo 221 câu cũ; **Lỗi P1 `QA-004`**: tìm `hngêi` bị ví dụ đẩy trôi; **Lỗi P1 `QA-005`**: 259 chủ đề lẫn rác; **Lỗi P2 `QA-015`**: Detail Drawer mount chồng nếu mở liên tiếp; Audio Studio & Modal Thu âm + Thêm từ (14 trường) hoạt động tốt |

> **Tổng hợp thu thập lỗi trình duyệt**: Không có `console.error`, không có `pageerror` / `unhandledrejection`, không có HTTP 4xx/5xx trên mọi tải trang/API tĩnh/audio `.webm` (`200`/`206`), font `Be Vietnam Pro` 400/500/600/700 tải thành công 100%.

---

## 3. Kết quả Trụ cột B — Ma trận Kiểm thử Dịch thuật (12 Phương diện · 126 Tình huống)

Lệnh chạy tái hiện:
```bash
node scripts/qa-translation-matrix.mjs
```

### 3.1 So sánh tổng quan: Kho đầy đủ (9.203 mục) vs Kho runtime tĩnh (1.260 mục)

| Chỉ số | Kho đầy đủ (`dashboard/tudien.json`) | Kho runtime tĩnh (`words.json` + `phrases.json`) | Chênh lệch / Nhận định |
| :--- | ---: | ---: | :--- |
| Số mục từ | **9.203** | **1.260** | App offline / không Supabase chỉ có **13,7%** vốn từ |
| Thời gian dựng index (cold warmup) | **1.439,34 ms** (đo lặp: 1,25–1,76s) | **311,68 ms** | **P2 `QA-017`**: đồng bộ trên main thread |
| Độ phủ từ khớp (word coverage) | **88,95%** | **67,34%** | Giảm **-21,61 điểm %** |
| Số câu đạt `exact`/`memory`/`phrase` | **97 / 126** (77,0%) | **43 / 126** (34,1%) | **103/126** bản dịch khác nhau giữa 2 kho |
| Độ trễ dịch ấm (warm p50 / p95 / max) | **1,086 / 3,791 / 13,072 ms** | **0,453 / 1,191 / 6,076 ms** | Tốc độ truy vấn ấm rất tốt (< 4ms p95) |

### 3.2 Đánh giá chất lượng ngữ nghĩa theo 12 phương diện (Kho đầy đủ 9.203 mục)

Tiêu chí chấm: **Tốt** = bảo toàn đúng nghĩa & hành vi kỳ vọng; **Chấp nhận được** = hiểu được nhưng có sai lệch nhẹ về văn phong/từ phụ/định dạng; **Sai** = sai nghĩa nghiêm trọng, mất từ, vỡ cụm, hoặc thất bại điều kiện kiểm thử.

| Mã | Phương diện kiểm thử | Số câu | Tốt | Chấp nhận được | Sai | Ghi chú nổi bật |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **D01** | Từ đơn cơ bản Việt ↔ Xơ Đăng | 12 | **11 (91,7%)** | 1 (8,3%) | **0 (0,0%)** | Nền tảng từ đơn rất ổn (`nhà`, `nước`, `cơm`, `tea`, `mơnê` đều chính xác) |
| **D02** | Chào hỏi, lễ phép, giao tiếp xã giao | 10 | **7 (70,0%)** | 1 (10,0%) | **2 (20,0%)** | Sai ở `xin chào → pa kôh` (*bố chào*), `hẹn gặp lại → tơkea tram nếu` (*hẹn gặp mới*) |
| **D03** | Gia đình & quan hệ xưng hô | 10 | **7 (70,0%)** | 2 (20,0%) | **1 (10,0%)** | Sai ở `chú bác đến thăm` → `tám meh me pôu` (*chú cô ấy cõng*) |
| **D04** | Trường học & giáo dục | 10 | **5 (50,0%)** | 2 (20,0%) | **3 (30,0%)** | `lăm hok` → `lớp học`, `lên bảng` → dịch ngược `cái bàn`, `sạch đẹp` → `thanh lịch` |
| **D05** | Sinh hoạt hằng ngày & ẩm thực | 10 | **2 (20,0%)** | 2 (20,0%) | **6 (60,0%)** | `buổi tối` → `pa kơmáng` (*bố tối*), `hôm nay` → `Hai Kố` (*Chưa Này*), `canh cá` → `rau nước cá` |
| **D06** | Thiên nhiên, cây cối, con vật, buôn làng | 10 | **6 (60,0%)** | 2 (20,0%) | **2 (20,0%)** | `kơpô lăm a tróang` → `kơpô lớp học ở đường`; `tơm` OOV |
| **D07** | Câu hỏi, phủ định, câu dài & dấu câu | 10 | **5 (50,0%)** | 2 (20,0%) | **3 (30,0%)** | `chưa` → `hai` (*ngày*), `ôh ti` → `không không`, rơi dấu `!` ở `D07-08` |
| **D08** | Số đếm, ngày tháng, đơn vị & tên riêng | 12 | **5 (41,7%)** | 1 (8,3%) | **6 (50,0%)** | `Minh → Cha`, `Lan → Hliu`, `Chào Minh!` unmatched, `2.500 đồng` → `2.500 ruộng` |
| **D09** | Không dấu, lỗi chính tả, HOA, khoảng trắng, ký tự | 10 | **3 (30,0%)** | 1 (10,0%) | **6 (60,0%)** | `XIN CHÀO BẠN`, `TOI DI HOC` unmatched 0%; `cam on ban nhieu` → *"cam ớn bắn nhiều"* |
| **D10** | Chiều X→V: Từ đồng âm / đa nghĩa (WSD) | 12 | **6 (50,0%)** | 2 (16,7%) | **4 (33,3%)** | `gá ối a hngêi` → *"nó ngồi ở nhà"*, `hngêi dêi á` → *"nhà tự tôi"*, `lăm` → *"lớp học"* |
| **D11** | Biến thể chính tả, gạch nối, caron/breve, phương ngữ | 10 | **9 (90,0%)** | 0 (0,0%) | **1 (10,0%)** | Chuẩn hóa caron/gạch nối/VOV4 làm rất tốt (9/10); chỉ sai dịch ngược `pơkeăng → thuốc → hat` |
| **D12** | OOV, kỹ thuật hiện đại, song ngữ, câu dài | 10 | **4 (40,0%)** | 1 (10,0%) | **5 (50,0%)** | Câu dài thuần Việt (`D12-06`, `D12-08`) dịch rất tốt; từ ghép kỹ thuật bị xẻ sai (`phần mềm → bố mềm`) |
| **TỔNG** | **12 Phương diện** | **126** | **70 (55,56%)** | **17 (13,49%)** | **39 (30,95%)** | **Cần xử lý các lỗi P1 ở nhóm D05, D08, D09, D10, D12 để nâng tỷ lệ Tốt lên >80%** |

---

## 4. Chi tiết từng lỗi (Có bước tái hiện & Nguyên nhân gốc)

### Nhóm P1 — Cao (Sai chức năng, lệch dữ liệu hoặc dịch sai nghiêm trọng)

#### `QA-001` [P1] Trang chủ — Nút gợi ý đầu tiên "Xin chào" không tìm thấy kết quả & Kho runtime tĩnh chỉ có 1.260/9.203 mục
- **Khu vực**: Home (`/`) · Static Runtime Corpus
- **Bước tái hiện**:
  1. Mở `http://localhost:4173/` (chế độ mặc định không cấu hình Supabase hoặc ngoại tuyến).
  2. Đóng hướng dẫn onboarding, bấm nút gợi ý đầu tiên **"Xin chào"** ở hàng `Gợi ý:`.
- **Kết quả thực tế**: Ô dịch hiển thị `"Chưa tìm thấy bản dịch phù hợp trong kho từ điển."` (badge `Chưa có trong kho từ`); danh sách kết quả hiện `"Không tìm thấy kết quả phù hợp cho 'xin chào'"`; cả nút Nghe và Sao chép bị vô hiệu hóa. Ngoài ra, toàn bộ người dùng offline/chưa cấu hình Supabase chỉ được tải 1.260 mục (`words.json` 954 + `phrases.json` 306), khiến các từ thông dụng như `tạm biệt`, `tôi`, `ở`, `dêi`, `ƀă`, `'báng` đều bị trượt (word coverage tụt từ 88,95% xuống 67,34%).
- **Kỳ vọng**: Bấm bất kỳ nút gợi ý nào trên Trang chủ phải trả về bản dịch và mục từ chuẩn; kho tĩnh mặc định phải đồng bộ đầy đủ kho từ điển chuẩn hóa (hoặc xuất bản bản rút gọn có kiểm duyệt không thiếu từ chức năng & giao tiếp lõi + có trường `vov4Variant`).
- **File/Dòng nghi vấn**: `src/features/home/home.ts:68-76`, `public/data/dict-manifest.json:4-17`, `src/services/dictionary-store.service.ts:239`, `src/services/sheets.service.ts:670-742`.
- **Đề xuất sửa**: Xuất gói dữ liệu tĩnh mới từ kho đã kiểm chứng (kèm trường `vov4Variant` và các cụm giao tiếp căn bản như `Xin chào`), đồng thời đảm bảo `VIET_QUICK_CHIPS` luôn kiểm tra khớp kho giống cách `getEthnicQuickChips` đang làm.

#### `QA-002` [P1] Dashboard — Tab Tổng quan & Tab Nội dung vẫn đọc ngân hàng Trắc nghiệm cũ (221 câu / 15 chủ đề) thay vì 2.415 câu / 32 chủ đề
- **Khu vực**: Dashboard (`#dashboard` → Tổng quan & Ôn tập & Nội dung)
- **Bước tái hiện**:
  1. Mở `#quiz` → thấy hiển thị **32 chủ đề · 2.415 câu hỏi**.
  2. Chuyển sang `#dashboard` → xem thẻ KPI `Ôn tập & Chủ đề` và bấm sang tab `Ôn tập & Nội dung` → `Trắc nghiệm`.
- **Kết quả thực tế**: Thanh điều hướng hiển thị `Ôn tập & Nội dung: 413`; thẻ KPI ghi `221 trắc nghiệm · 153 thẻ học · 15 chủ đề` (`Cập nhật: 27/11/2026`); tab `Trắc nghiệm` chỉ hiển thị `Ngân hàng câu Trắc nghiệm (221)` với câu chữ cũ *"tiếng Xê Đăng"*.
- **Kỳ vọng**: KPI Tổng quan và tab `Ôn tập & Nội dung` phải đồng bộ trực tiếp với ngân hàng **2.415 câu hỏi / 32 chủ đề** hiện hành (`public/data/quiz.json`, `public/data/topics.json`).
- **File/Dòng nghi vấn**: `src/features/dashboard/dashboard.ts:717`, `src/features/dashboard/tabs/content-tab.ts:28,1245`, `public/data/dashboard/overview.json`, `public/data/dashboard/p0-qa.json`.
- **Đề xuất sửa**: Chạy lại/cập nhật pipeline `scripts/build-dashboard-data.mjs` để sinh `overview.json` và nguồn quiz cho Dashboard từ `public/data/quiz.json` + `public/data/topics.json` (hoặc cho `content-tab.ts` đọc trực tiếp `quiz.json` khi ở chế độ cục bộ).

#### `QA-003` [P1] Home — Thanh thống kê hardcode `100+ câu ôn tập`
- **Khu vực**: Home (`/`)
- **Bước tái hiện**: Mở `/` → quan sát thanh thống kê dưới bàn phím ký tự Xơ Đăng.
- **Kết quả thực tế**: Hiển thị `1260+ từ chuẩn • 1260+ phát âm bản địa • 1212+ ví dụ song ngữ • 100+ câu ôn tập`.
- **Kỳ vọng**: Số câu ôn tập đọc động từ `dict-manifest.json` (`chunks.quiz.count` = `2.415`) hoặc `topics.json` (`2.415+ câu ôn tập`).
- **File/Dòng nghi vấn**: `src/features/home/home.html:200`, `src/features/home/home.ts:842` (`if (statQuestions) statQuestions.textContent = '100+';`).
- **Đề xuất sửa**: Đọc `manifest.chunks.quiz.count` (hoặc `fetchQuizData().length`) để cập nhật `#stat-questions` động thay vì chuỗi cứng `'100+'`.

#### `QA-004` [P1] Dashboard — Tìm kiếm trong Kho từ điển không xếp hạng ưu tiên từ mục chính
- **Khu vực**: Dashboard → Kho từ điển
- **Bước tái hiện**:
  1. Vào `#dashboard` → tab `Kho từ điển`.
  2. Gõ `hngêi` vào ô tìm kiếm.
- **Kết quả thực tế**: 3 kết quả đầu tiên là `ai (Kơbố)`, `An lành (Hơniap lẽ)`, `Ăn sáng (Ka kơso)` vì chuỗi `hngêi` xuất hiện bên trong câu ví dụ `ex` của các mục này; mục chính xác `nhà / Hngêi` bị đẩy sâu sang các trang sau.
- **Kỳ vọng**: Kết quả khớp chính xác / tiền tố trên từ mục chính (`v`, `x`, `d`, `b`) phải luôn đứng đầu, sau đó mới đến khớp trong phiên âm và câu ví dụ (`ev`, `ex`).
- **File/Dòng nghi vấn**: `src/features/dashboard/tabs/tudien-tab.ts:150-154,1181-1194`.
- **Đề xuất sửa**: Sau khi lọc, chấm điểm sắp xếp theo độ khớp (`exact v/x` > `startsWith v/x` > `includes v/x/d/b` > `includes ev/ex`).

#### `QA-005` [P1] Dashboard — Bộ lọc "Chủ đề" bị nhiễm 259 giá trị rác & nhãn kỹ thuật tiếng Anh
- **Khu vực**: Dashboard → Kho từ điển (`select[aria-label="Lọc theo chủ đề"]`)
- **Bước tái hiện**: Vào `#dashboard` → `Kho từ điển` → mở dropdown `Mọi chủ đề`.
- **Kết quả thực tế**: Dropdown liệt kê **259 mục**, bao gồm nhãn nội bộ tiếng Anh (`alternative_question_marker_lo`, `interrogative_determiner_which`, `modal_question_particle_lo`, `yes_no_question_marker_hai`), ghi chú ngữ âm dài (`-ng/-m/-n (DakTo) <-> dấu trăng ˘ (Tou-mo-rong)`), 29 nhãn theo bảng chữ cái (`Vần A`..`Vần Y`), và nhãn trùng nghĩa (`Cơ thể` vs `Cơ thể người`, `Báo VOV4` vs `Báo chí VOV4 (gióng song ngữ)`).
- **Kỳ vọng**: Bộ lọc Chủ đề chỉ hiển thị danh sách chủ đề chuẩn hóa (khớp 32 chủ đề hoặc nhóm từ loại/nguồn tách riêng), sạch tiếng Việt, không lẫn key nội bộ.
- **File/Dòng nghi vấn**: `src/features/dashboard/tabs/tudien-tab.ts:196-214,1262-1266`, `public/data/dashboard/tudien.json` (trường `t`).
- **Đề xuất sửa**: Chuẩn hóa/lọc sạch trường `t` khi build `tudien.json` (tách `Vần A..Y` và nhãn ngữ pháp nội bộ sang metadata riêng) và giới hạn dropdown theo danh mục chuẩn.

#### `QA-006` [P1] Dịch thuật — Heuristic viết hoa (`isTitleCaseWord`) chặn nhầm câu viết HOA, TitleCase và đầu câu + tên riêng
- **Khu vực**: Translation Engine (`viterbi-decoder.ts`, `normalizer.ts`)
- **Bước tái hiện**: Chạy `translateText` chiều Việt → Xơ Đăng với:
  - `D09-04`: `"XIN CHÀO BẠN"`
  - `D09-05`: `"TOI DI HOC"`
  - `D09-09`: `"Tôi Đi Học Ở Trường"`
  - `D08-07`: `"Chào Minh!"`
- **Kết quả thực tế**:
  - `"XIN CHÀO BẠN"` → `"XIN CHÀO BẠN"` (`unmatched`, 0%)
  - `"TOI DI HOC"` → `"TOI DI HOC"` (`unmatched`, 0%)
  - `"Chào Minh!"` → `"Chào Minh!"` (`unmatched`, 0%)
  - `"Tôi Đi Học Ở Trường"` → `"Tôi Đi Học A Hngêi hok"` (3 từ đầu bị chặn sạch!)
- **Kỳ vọng**: Các từ tiếng Việt có trong kho (`CHÀO`, `BẠN`, `TÔI`, `ĐI HỌC`) phải được dịch bình thường; trong `"Chào Minh!"`, `"Chào"` phải được dịch còn `"Minh"` được giữ nguyên.
- **File/Dòng nghi vấn**: `src/services/translation/normalizer.ts:263-267` (`isTitleCaseWord` chỉ kiểm tra ký tự đầu viết hoa nên nhận cả từ ALL-CAPS như `XIN`, `CHÀO`), `src/services/translation/viterbi-decoder.ts:304-363,395-417` (`findProtectedRanges` gom chuỗi ≥ 2 từ `isTitleCaseWord` thành duy nhất 1 cạnh `oov`, không cho lattice xét từ đơn bên trong).
- **Đề xuất sửa**: Không loại trừ cứng bằng cạnh duy nhất khi toàn câu viết HOA hoặc TitleCase; phân biệt TitleCase thật (`^[A-ZÀ-Ỹ][a-zà-ỹ]+`) với ALL-CAPS; tách từ đầu câu khỏi chuỗi tên riêng nếu từ đầu câu là từ vựng phổ biến trong từ điển, và để cạnh giữ nguyên (passthrough) cạnh tranh mềm trong Viterbi lattice thay vì khóa cứng toàn span.

#### `QA-007` [P1] Dịch thuật — Tên riêng đơn lẻ (`Minh`, `Lan`) bị dịch sai thành từ vựng qua tầng `folded`
- **Khu vực**: Translation Engine (`viterbi-decoder.ts`)
- **Bước tái hiện**:
  - `D08-05`: `"Minh sống ở Kon Tum."`
  - `D08-06`: `"Lan đi đến Đăk Tô cùng Minh."`
  - `D08-11` (chiều ngược): `"Minh ngồi ở Kon Tum với Đăk Tô."` → dịch ngược V→X.
- **Kết quả thực tế**:
  - `"Minh sống ở Kon Tum."` → `"Cha ereh a Kon Tum."` (dịch ngược: **`"Được sống ở Kon Tum."`** — vì `Minh` khớp `folded` với dòng 3335 `mình → cha`)
  - `"Lan đi đến Đăk Tô cùng Minh."` → `"Hliu lám trôh Đăk Tô i tui Cha."` (dịch ngược: **`"Lẩn đi đến Đăk Tô cùng Được."`** — vì `Lan` khớp `folded` với dòng 7171 `lẩn → hliu`)
- **Kỳ vọng**: Tên riêng viết hoa giữa câu (`Minh`, `Lan`) không nên bị dịch cưỡng bức qua tầng bỏ dấu `folded` sang các từ khác dấu hoàn toàn (`mình`, `lẩn`).
- **File/Dòng nghi vấn**: `src/services/translation/viterbi-decoder.ts:185-195,331-357`.
- **Đề xuất sửa**: Chặn tầng `folded` (bỏ dấu ASCII) áp dụng cho token viết hoa giữa câu (hoặc token đầu câu không có nghĩa chính xác cùng dấu) khi từ gốc không dấu không khớp `exact`; thêm cạnh passthrough có ưu tiên cho thực thể tên riêng viết hoa.

#### `QA-008` [P1] Dịch thuật — Từ phương ngữ VOV4 `lăm` ("đi") bị va chạm với `"lớp học"` trong mọi ngữ cảnh
- **Khu vực**: Translation Engine (`normalizer.ts`, `corpus-index.ts`) & Corpus
- **Bước tái hiện**: Dịch chiều Xơ Đăng → Việt 5 câu chứa `lăm` ("đi"):
  - `D04-09`: `"mâu hok trò lăm hok tung hngêi hok nếo"`
  - `D06-10`: `"kơpô lăm a tróang"`
  - `D07-09`: `"Eh lăm a lăi? Á ôh ti lĕ."`
  - `D10-08`: `"pa gá lăm tung bri"`
  - `D12-05`: `"Á lăm siêu thị mua laptop 'báng điện thoại."`
- **Kết quả thực tế**: **5/5 câu** dịch `lăm` thành **`lớp học`** (ví dụ: `"kơpô lớp học ở đường"`, `"Anh lớp học ở nào?"`, `"bố nó lớp học trong bri"`, `"Tôi lớp học siêu thị..."`).
- **Kỳ vọng**: `lăm` dịch là **`đi`** (`lăm hok` = **`đi học`**).
- **File/Dòng nghi vấn**: `src/services/translation/normalizer.ts:51-56,124-148`, `src/services/translation/corpus-index.ts:667-673`.
  - *Nguyên nhân gốc*: `lăm` có dấu trăng `ă` nên kích hoạt `normalizeDialectToken` → khóa `lam`, khớp trực tiếp `lam → lớp học` (dòng 1348). Trong khi đó, từ chuẩn `lám → đi` (dòng 2500) mang dấu sắc `á` nhưng không có dấu hiệu đặc thù Xơ Đăng trong `SEDANG_DIALECT_TOKEN_REGEX`, nên KHÔNG bao giờ được đưa vào bucket `lam`! Thêm nữa, dòng 363 `Lám hok (lă hok)` bị `cleanPhraseKey` xóa sạch biến thể trong ngoặc đơn `(lă hok)`.
- **Đề xuất sửa**: Bảo tồn biến thể chính tả trong ngoặc đơn (sau khi lọc chú thích ngữ nghĩa) thành alias có kiểm chứng hoặc bổ sung `vov4Variant: "lăm"` cho mục `đi (lám)` trong kho; đồng thời điều chỉnh `SEDANG_DIALECT_TOKEN_REGEX` / cơ chế khớp biến thể dấu để không tạo bất đối xứng 1 chiều giữa `ă` và `á`.

#### `QA-009` [P1] Dịch thuật — Nhập tiếng Việt không dấu bị sai nghĩa nặng do `exact` ASCII đơn lẻ đè bẹp cụm `folded`
- **Khu vực**: Translation Engine (`viterbi-decoder.ts`)
- **Bước tái hiện**:
  - `D09-01`: `"toi di hoc o truong"`
  - `D09-02`: `"cam on ban nhieu"`
- **Kết quả thực tế**:
  - `"toi di hoc o truong"` → `"pơréang lám hok a hngêi hok"` (dịch ngược: **`"dịch đi học ở trường học"`** — `toi` khớp `exact` dòng 4308 *"Gà toi"* → `pơréang`, che khuất hoàn toàn `tôi`!)
  - `"cam on ban nhieu"` → `"krui rơmêi péng hen"` (dịch ngược: **`"cam ớn bắn nhiều"`** — `exact` `cam → krui` [quả cam] + `folded` `on → rơmêi` [ớn] đạt tổng điểm cục bộ ~14,23, thắng áp đảo cụm 2 từ `folded` `cảm ơn → mơnê` chỉ ~9,88; và `ban` chọn `bắn → péng`!)
- **Kỳ vọng**: Khi toàn bộ câu đầu vào là tiếng Việt không dấu (`!hasDiacritics(clause)`), decoder phải cho phép ứng viên `folded` (đặc biệt cụm đa từ `cảm ơn` và đại từ tần suất cao `tôi`, `bạn`) cạnh tranh công bằng trong lattice thay vì bị loại sớm bởi 1 từ đơn hiếm tình cờ không dấu (`toi`, `cam`).
- **File/Dòng nghi vấn**: `src/services/translation/viterbi-decoder.ts:94-197` (`lookupPhraseCandidates` return sớm ngay ở Tier 1 `exact`, không đưa ứng viên `folded` vào lattice khi cả câu không dấu), `viterbi-decoder.ts:430-476`.
- **Đề xuất sửa**: Khi phát hiện cả mệnh đề đầu vào không có dấu tiếng Việt (`!hasDiacritics(clause)`), đưa đồng thời cả ứng viên `exact` lẫn `folded` (có hệ số hiệu chỉnh theo tần suất ngữ liệu + bigram LM) vào Viterbi lattice thay vì short-circuit ở Tier 1.

#### `QA-010` [P1] Dịch thuật — Trần điểm WSD (`Math.min(8.0, ...)`) làm mất lợi thế nghĩa đúng, khiến `gá ối a hngêi` → "nó ngồi ở nhà"
- **Khu vực**: Translation Engine (`viterbi-decoder.ts`)
- **Bước tái hiện**:
  - `D10-10`: `"gá ối a hngêi"` (X→V)
  - `D08-11`: `"Minh ối a Kon Tum 'báng Đăk Tô."` (X→V)
- **Kết quả thực tế**: Cả 2 câu dịch `ối` thành **`ngồi`** (`"nó ngồi ở nhà"`, `"Minh ngồi ở Kon Tum với Đăk Tô."`) dù dịch đơn lẻ `ối` cho đúng nghĩa **`ở`** và ngữ liệu (dòng 3766 `á ối a pơlê`) chứng thực rõ cấu trúc định vị `ối a` = *"ở"*.
- **Kỳ vọng**: `"nó ở nhà"` / `"Minh ở Kon Tum với Đăk Tô."`.
- **File/Dòng nghi vấn**: `src/services/translation/viterbi-decoder.ts:462-476,581-590`.
  - *Nguyên nhân gốc*: Tổng điểm `basePrior + ctxScore` của `ối → ở` là **16,201** (`7,149 + 9,052`), vượt xa `ối → ngồi` chỉ **7,540** (`3,745 + 3,795`). Tuy nhiên dòng 465 cắt trần `Math.min(8.0, totalSenseScore)` làm khoảng cách cục bộ thu hẹp chỉ còn **0,193**! Sau đó, vì `a` cũng dịch thành `ở`, bigram LM phạt mạnh chuỗi lặp `"nó ở ở"` (chênh **1,663** điểm nghiêng về `"nó ngồi ở"`), lật ngược hoàn toàn kết quả WSD!
- **Đề xuất sửa**: Thay kẹp trần cứng `8.0` bằng hàm nén đơn điệu (như `Math.log1p` hoặc nén tương đối theo biên độ của bucket) để bảo toàn biên độ thắng thế của WSD; đồng thời khai thác cấu trúc cụm 2 từ `ối a → ở` từ các cặp ví dụ song ngữ trong kho.

#### `QA-011` [P1] Dịch thuật — Thiếu cụm giao tiếp chuẩn & Chọn sai nghĩa chính trên từ đa nghĩa (`xin chào`, `buổi tối`, `thuốc`, `đồng`, `đến thăm`)
- **Khu vực**: Translation Engine & Full Corpus (`tudien.json`)
- **Bước tái hiện**:
  - `D02-01`: `"xin chào"` → `pa kôh` → dịch ngược **`bố chào`** (cũng làm trượt 4/8 câu greetings trong `npm run audit:translation`!)
  - `D05-07`: `"buổi tối cả nhà ăn cơm cùng nhau"` → `pa kơmáng ...` → dịch ngược **`bố tối ...`**
  - `D03-08`: `"chú bác đến thăm nhà tôi"` → `tám meh me pôu hngêi á` → dịch ngược **`chú cô ấy cõng nhà tôi`** (`đến` → `me` nghĩa nhượng bộ *"đến... cũng"*, `thăm` → `pôu` trùng từ *"cõng"*)
  - `D08-02`: `"Giá là 2.500 đồng."` → `Poprá cho 2.500 klang.` → dịch ngược **`Giá là 2.500 ruộng.`**
  - `D11-09`: `"pơkeăng"` → `"thuốc"` → dịch ngược **`"hat"`** (thuốc lá, dòng 8678 đạt 2,888 vs thuốc chữa bệnh `Pơkeă` 2,839!)
  - `D02-08`: `"hẹn gặp lại"` → `tơkea tram nếu` → dịch ngược **`hẹn gặp mới`** (do tầng `induced` gán `lại → nếu` qua đồng xuất hiện không đủ ngữ cảnh)
- **File/Dòng nghi vấn**: `src/services/translation.service.ts:186-209`, `src/services/translation/corpus-index.ts:286-353`, `src/services/translation/alignment-model.ts:582-606`, `public/data/dashboard/tudien.json` (dòng 116, 1023, 4608, 6222, 8678).
- **Đề xuất sửa**:
  1. Bổ sung vào kho dữ liệu chuẩn cụm `xin chào` đã kiểm duyệt với người bản ngữ; tách rõ `thuốc` (y tế `Pơkeă`) vs `thuốc lá` (`Hat`), và bổ sung nghĩa tiền tệ/đơn vị cho `đồng`.
  2. Gắn siêu dữ liệu lĩnh vực/ngữ cảnh cho các nghĩa đa nghĩa và siết ngưỡng tầng `induced` với các từ chức năng (`lại`, `đến`).

#### `QA-012` [P1] Dịch thuật — Vỡ cụm từ đã chứng thực & Lỗi viết hoa giữa câu (`Hai Kố`, `Chưa Này`, `không không`)
- **Khu vực**: Translation Engine (`normalizer.ts`, `viterbi-decoder.ts`)
- **Bước tái hiện**:
  - `D05-05`: `"cơm hôm nay rất ngon"` → **`"hme Hai Kố 'nang kơhiêm"`** → dịch ngược **`"cơm Chưa Này rất ngon"`**
  - `D08-04`: `"Hôm nay là thứ Hai, ngày 12/05/2026."` → `"Hai Kố cho hai péa..."` → dịch ngược **`"Hôm Nay là ngày hai..."`**
  - `D07-04`: `"Em chưa ăn cơm, vì em chưa đói."` → `"O hai ka hme..."` → dịch ngược **`"Em ngày ăn cơm, vì em ngày đói."`**
  - `D07-09`: `"Á ôh ti lĕ."` → **`"Tôi không không cải thiện."`**
  - `D05-03`: `"mẹ nấu canh cá"` → `"nôu pế kơchai tea ká"` → dịch ngược **`"mẹ nấu rau nước cá"`**
- **File/Dòng nghi vấn**: `src/services/translation/normalizer.ts:278-302` (`preserveInitialCase` thấy `Hai Kố` trong kho dòng 523 có 2 từ viết hoa đầu nên tưởng là tên riêng và giữ nguyên chữ hoa ở giữa câu!), `src/services/translation/viterbi-decoder.ts:455-478` (tổng điểm 2 từ đơn `Hai` 9,453 + `Kố` 9,560 thắng điểm cụm 2 từ `hai kố → hôm nay`; `ôh ti` thiếu cụm phủ định 2 từ nên lặp `"không không"`).
- **Đề xuất sửa**: Tách bạch cờ thực thể tên riêng khỏi kiểu viết hoa hiển thị đầu dòng trong file từ điển (chuẩn hóa chữ thường các mục từ chung như `Hai Kố` → `hai kố`); tăng trọng số gắn kết cụm (`cohesionBonus`) có kiểm chứng theo tần suất đồng xuất hiện song ngữ để không bị 2 từ đơn điểm cao xé lẻ cụm có thật (`hai kố`, `hai péa`, `pa kơmáng`, `ôh ti`).

#### `QA-013` [P1] Dịch thuật — Xẻ ghép sai nghĩa trên cụm hiện đại OOV & Lỗi nghĩa nặng trên kho tĩnh (`cho → Con chó`, `tơdroăng → Lạc hậu`)
- **Khu vực**: Translation Engine (`viterbi-decoder.ts`) & Static Runtime Corpus (`public/data/words.json`)
- **Bước tái hiện**:
  - Kho đầy đủ — `D12-02`: `"máy tính kết nối wifi để lập trình phần mềm"` → `"... pa rơbén"` (dịch ngược: **`"... bố mềm"`**); `D12-09`: `"Thuốc chữa bệnh ở trạm y tế xã"` → `"Pơkeă bro tamo a trạm y xối cheăm"` (dịch ngược: **`"... trạm y cúng xã"`**); `D12-01`: `"trí tuệ nhân tạo và điện toán đám mây"` → `"nhân"` dịch thành `kơnóang` (bờ), `"đám mây"` → `khu xok` (loài mây).
  - Kho tĩnh 1.260 mục — `D10-01`: `"cho"` → **`"Con chó"`**; `D10-02`: `"kơbố cho pa gá?"` → **`"ai con chó bố nó?"`**; `D11-06`: `"tơdroăng"` → **`"Lạc hậu"`**.
- **File/Dòng nghi vấn**: `src/services/translation/viterbi-decoder.ts:500-544`, `public/data/words.json` (dòng 548 `Tơdroă / Lạc hậu`, dòng 702 `Con chó / Chó` thiếu mục hệ từ `cho / là`).
- **Đề xuất sửa**: Khi dịch câu chứa cụm OOV hiện đại (ví dụ token kề cạnh đều là OOV như `trạm y` + `tế`, hoặc `lập trình` + `phần`), cân nhắc giữ nguyên cụm nếu nghĩa tách lẻ có xác suất bigram mục tiêu rất thấp; đồng thời đồng bộ kho runtime tĩnh với kho chuẩn hóa để loại bỏ lỗi `cho → Con chó` và `tơdroăng → Lạc hậu`.

---

### Nhóm P2 — Trung bình (UX, Layout Mobile, Edge Case, Hiệu năng, A11y)

#### `QA-014` [P2] Dashboard Mobile 390px — Dropdown "Lọc theo chủ đề" tràn ngang 448px ra ngoài màn hình
- **Khu vực**: Dashboard → Kho từ điển (Mobile 390×844)
- **Bước tái hiện**: Mở `#dashboard` → `Kho từ điển` ở viewport `390×844`.
- **Kết quả thực tế**: Khung bộ lọc `.dash-dict-filter-bar` rộng `351px` (`left: 11, right: 364`), nhưng `select[aria-label="Lọc theo chủ đề"]` phình ngang tới **`448px`** (`right: 471`), thò hẳn `81px` ra ngoài cạnh phải màn hình.
- **Kỳ vọng**: Toàn bộ `<select>` gọn trong khung bộ lọc (`width: 100%; max-width: 100%; min-width: 0; text-overflow: ellipsis`).
- **File/Dòng nghi vấn**: `src/styles/features/dashboard.css:3385-3387` (`.dash-dict-filter-bar .dash-select { max-width: none; }` ở media query mobile mà không đặt `max-width: 100%; min-width: 0; width: 100%;`).
- **Đề xuất sửa**: Đổi thành `max-width: 100%; min-width: 0; width: 100%;` và làm sạch dữ liệu option dài ở `QA-005`.

#### `QA-015` [P2] Dashboard — Mở Ngăn chi tiết (Detail Drawer) liên tiếp gây mount chồng 2 lớp drawer
- **Khu vực**: Dashboard → Kho từ điển (`dictionary-detail-drawer.ts`)
- **Bước tái hiện**: Mở Ngăn chi tiết 1 mục từ, sau đó mở tiếp Ngăn chi tiết mục từ khác (khi lớp cũ chưa bị gỡ) rồi bấm `Escape`.
- **Kết quả thực tế**: DOM xuất hiện **2 phần tử `.dash-drawer-backdrop.open` xếp chồng lên nhau** (`ai` và `cá`); nhấn `Esc` chỉ đóng lớp trên cùng, lớp dưới bị bỏ sót và tiếp tục che giao diện kể cả khi mở modal Thu âm.
- **Kỳ vọng**: Tối đa chỉ có 1 Detail Drawer tồn tại tại một thời điểm — mở ngăn mới phải tự động đóng và gỡ sạch ngăn cũ.
- **File/Dòng nghi vấn**: `src/features/dashboard/tabs/dictionary-detail-drawer.ts:13-33,207-212`.
- **Đề xuất sửa**: Lưu tham chiếu `let activeCloseDetailDrawer: (() => void) | null = null;` cấp module và gọi `activeCloseDetailDrawer?.()` trước khi tạo drawer mới.

#### `QA-016` [P2] Dịch thuật — Template Substitution làm rơi dấu câu kết thúc (`!`, `?`)
- **Khu vực**: Translation Engine (`tm-engine.ts`)
- **Bước tái hiện**: Dịch `D07-08`: `"Đừng đi vào rừng một mình!"` (V→X).
- **Kết quả thực tế**: Trả về `"Pôi ta lám tung kong môi ngế"` — **mất dấu `!` cuối câu** (vì câu mẫu TM dòng 5813 `gá khen lám tung kong môi ngế` không có dấu cuối).
- **Kỳ vọng**: Giữ nguyên dấu câu kết thúc của câu người dùng nhập (`"Pôi ta lám tung kong môi ngế!"`).
- **File/Dòng nghi vấn**: `src/services/translation/tm-engine.ts:543-550` (chỉ có 2 nhánh: thay dấu khi cả 2 cùng có dấu, hoặc xóa dấu khi query không có; **thiếu nhánh `else if (queryEndsPunct && !outEndsPunct)`** để nối dấu của query vào cuối!).
- **Đề xuất sửa**: Bổ sung nhánh nối `queryEndsPunct[1]` khi `outEndsPunct` null (và áp dụng đồng bộ cho `lookupExactTm` tại `translation.service.ts:295-318`).

#### `QA-017` [P2] Hiệu năng — Dựng `CorpusIndex` đồng bộ trên UI thread gây khựng 1,44–1,76 giây với 9.203 mục
- **Khu vực**: Home (`home.ts`) · Translation Engine (`corpus-index.ts`)
- **Bước tái hiện**: Khi ứng dụng tải đầy đủ 9.203 mục (từ Supabase hoặc bản tĩnh đầy đủ) và người dùng thực hiện truy vấn dịch đầu tiên.
- **Kết quả thực tế**: `getCorpusIndex(corpus)` chạy đồng bộ mất **1.439 ms** (dao động 1,25–1,76 giây: 713ms chuẩn bị dữ liệu + 605ms đăng ký bảng cụm từ + 187ms huấn luyện IBM1 + 156ms xếp hạng + 98ms LM/TM), khóa cứng main thread trong thời gian đó.
- **Kỳ vọng**: Không chặn UI thread (> 50ms); dựng chỉ mục bất đồng bộ trong Web Worker (tái sử dụng `search.worker.ts` hoặc worker riêng) hoặc dựng sẵn artifact chỉ mục theo phiên bản kho.
- **File/Dòng nghi vấn**: `src/services/translation/corpus-index.ts:470-820`, `src/features/home/home.ts:447`.
- **Đề xuất sửa**: Đưa `getCorpusIndex` & `translateText` vào Web Worker chạy nền ngay sau khi nạp corpus, hoặc pre-build JSON index tĩnh đi kèm bản phát hành.

#### `QA-018` [P2] Dịch thuật — Chỉ số `confidence` & `mode` gây hiểu nhầm và tách nhầm đơn vị `5km`
- **Khu vực**: Translation Engine (`translation.service.ts`, `normalizer.ts`)
- **Bước tái hiện**:
  - Tra trực tiếp `"cho"` trên kho tĩnh (khớp tầng `folded` sang `chó` → `"Con chó"`) → hệ thống trả `mode: "exact"`, `confidence: 1`.
  - Dịch `D08-10`: `"Làng cách trường 5km, đi mất 30 phút."` → `5km` bị regex tách thành `5` + `km` (do nhánh số chạy trước nhánh định danh chữ-số), và các số/tên riêng được bảo vệ (`15`, `2026`, `Kon Tum`, `Việt Nam`) bị đếm là `unmatched`, khiến câu dịch đúng hoàn toàn (`D08-12`) chỉ đạt `confidence: 50%`.
- **File/Dòng nghi vấn**: `src/services/translation.service.ts:204-205,358-367`, `src/services/translation/normalizer.ts:11-12`.
- **Đề xuất sửa**: Phân tách rõ trạng thái `preserved` (số/tên riêng được giữ nguyên có chủ đích) khỏi `oov` (từ không biết), giảm điểm `confidence` khi khớp tầng `folded`, và đảo thứ tự regex để nhận token chữ-số (`5km`) trước số thuần.

#### `QA-019` [P2] Dịch thuật — Thiếu nghĩa sở hữu cho `dêi`, thiếu 1 số từ vựng Xơ Đăng phổ biến và chưa chịu lỗi gõ nhẹ
- **Khu vực**: Translation Engine & Corpus (`tudien.json`)
- **Bước tái hiện**:
  - `D10-06`: `"hngêi dêi á"` → `"nhà tự tôi"` (kho chỉ có 1 ứng viên `dêi → tự` dòng 4428 nên WSD bị bỏ qua hoàn toàn dù ví dụ dòng 3460 dùng `dêi á` mang nghĩa sở hữu *"của tôi"*).
  - Các từ Xơ Đăng xuất hiện trong câu kiểm thử bị OOV: `mâu` (`D04-09`), `tiêng` (`D05-10`), `tơm` (`D06-09`), `kơpô` (`D06-10` — kho chỉ có `kơpôu` hoặc `Kuê̆ kơpô`), `bri` (`D10-08`).
  - `D09-07`: `"tôi ăn cơmm và uốg nước"` → giữ nguyên `cơmm`, `uốg` (chưa có phục hồi khoảng cách chỉnh sửa 1 ký tự).
- **File/Dòng nghi vấn**: `src/services/translation/corpus-index.ts:654-712`, `src/services/translation/viterbi-decoder.ts:94-197,433-442`.
- **Đề xuất sửa**: Bổ sung các biến thể/mục từ còn thiếu vào corpus đã kiểm duyệt (`mâu`, `kơpô`, `bri`, nghĩa sở hữu `dêi`); cân nhắc thêm tầng phục hồi lỗi gõ Damerau-Levenshtein = 1 (điểm thấp, chỉ dùng khi OOV).

#### `QA-020` [P2] Home & Contribute — Bàn phím ký tự Xơ Đăng thiếu `ƀ` nhưng vẫn giữ `ě` (caron)
- **Khu vực**: Home (`home.html`) · Contribute (`contribute.html`)
- **Bước tái hiện**: So sánh bàn phím ký tự đặc biệt ở Trang chủ (`ŏ ŭ ĕ ă â õ ẽ ĩ ě ĭ ê̆ ơ̆ ư̆`) với bàn phím ở Dashboard P0 (`ă â ê ô ơ ư ĕ ĭ ŏ ŭ ƀ ê̆ ô̆ ơ̆ â̆ ư̆ đ ’`).
- **Kết quả thực tế**: Trang chủ và Đóng góp **thiếu chữ `ƀ`** (người dùng không gõ được các từ VOV4 thông dụng như `ƀă`, `ƀăng`) và vẫn hiển thị chữ `ě` (caron) vốn đã được chuẩn hóa thành `ĕ` (breve).
- **Kỳ vọng**: Đồng bộ bộ ký tự Xơ Đăng chuẩn NFC (`breve`, có `ƀ`, `ô̆`, `â̆`, `’`, bỏ `ě`) giữa Home, Contribute và Dashboard.
- **File/Dòng nghi vấn**: `src/features/home/home.html:175-189`, `src/features/contribute/contribute.html`.
- **Đề xuất sửa**: Tách danh sách ký tự Xơ Đăng chuẩn thành 1 hằng số dùng chung trong `src/shared/constants/`.

#### `QA-021` [P2] Chatbot — Câu hỏi tự nhiên cơ bản không khớp kho FAQ
- **Khu vực**: Chatbot (`chat.ts`, `faq.service.ts`, `chat.json`)
- **Bước tái hiện**: Mở nút Trợ lý chat, gõ `"Tiếng Xơ Đăng là ngôn ngữ của dân tộc nào?"` và gửi.
- **Kết quả thực tế**: Bot trả lời `"Xin lỗi, tôi chưa hiểu câu hỏi của bạn. Hãy thử chọn một câu hỏi gợi ý bên dưới!"`. (Bấm chip gợi ý có sẵn `"Sao không nhấn nút thu âm được?"` thì trả lời chính xác).
- **Kỳ vọng**: Các câu hỏi giới thiệu cơ bản về ngôn ngữ/dân tộc Xơ Đăng khớp được mục FAQ phù hợp (`Ứng dụng này là gì?` / nguồn gốc tiếng Xơ Đăng).
- **File/Dòng nghi vấn**: `public/data/chat.json`, `src/services/faq.service.ts`.
- **Đề xuất sửa**: Bổ sung từ khóa/câu hỏi phổ biến về ngôn ngữ & dân tộc Xơ Đăng vào `chat.json` và hạ nhẹ ngưỡng khớp token cho câu hỏi ngắn khi có từ khóa đặc thù.

#### `QA-022` [P2] Accessibility — `#installGuideModal` ẩn thiếu `aria-hidden`/`inert` & slide ẩn của Onboarding lọt ra Accessibility Tree
- **Khu vực**: Global (`install-modal.html`, `onboarding.html`)
- **Bước tái hiện**: Kiểm tra Accessibility Tree khi mới mở Trang chủ (`/`) và truy vấn `[role="dialog"]:not([inert])`.
- **Kết quả thực tế**: `#installGuideModal` (đang `display: none`) vẫn khớp selector dialog không `inert`; các slide 2–6 không active của `#onboardingModal` vẫn để lộ chuỗi dấu chấm `• • • • • • • • • • • • • • •` trong cây truy cập.
- **Kỳ vọng**: Modal ẩn gắn `aria-hidden="true"` / `inert`; các slide không active trong carousel Onboarding gắn `aria-hidden="true"` và `inert`.
- **File/Dòng nghi vấn**: `src/components/install-modal/install-modal.html:1`, `src/features/onboarding/onboarding.html:11-99`.
- **Đề xuất sửa**: Gắn `aria-hidden="true"` và `inert` mặc định cho `#installGuideModal` và đồng bộ cập nhật trên các `.onboarding-slide` không active.

---

### Nhóm P3 — Nhẹ / Đề xuất cải tiến

- **`QA-023` [P3] Quiz (`src/features/quiz/quiz.html:4`)**: Câu mô tả ghi *"10, 20 hoặc 30 câu hỏi trắc nghiệm"* trong khi dropdown `quizSessionSizeSelect` (dòng 36–39) có 4 mức **5, 10, 20, 30 câu**. Đề xuất sửa lại thành *"5, 10, 20 hoặc 30 câu hỏi trắc nghiệm"*.
- **`QA-024` [P3] Chính tả tên dân tộc (`public/data/chat.json`, `public/data/dashboard/p0-qa.json`)**: Nhiều câu FAQ gợi ý trong Chatbot (`"Làm sao phân biệt được các từ láy trong tiếng Xê Đăng?"`) và dữ liệu cũ ở Dashboard vẫn dùng `"Xê Đăng"` thay vì thống nhất `"Xơ Đăng"` như toàn bộ phần còn lại của app.
- **`QA-025` [P3] Quiz (`src/features/quiz/quiz.ts`)**: Khi bấm `Nộp bài (1/5)` sớm lúc còn câu chưa trả lời, giao diện nhảy sang câu tiếp theo mà không có thông báo toast/banner giải thích *"Vui lòng hoàn thành hết các câu hỏi trước khi nộp bài"*.
- **`QA-026` [P3] Dịch thuật (`D10-12`)**: Trong `gá ka hme 'báng ka`, người dùng viết thiếu dấu sắc ở chữ `ka` thứ hai (đúng chính tả kho là `ká` = cá). Đề xuất cân nhắc gợi ý biến thể dấu gần ở phần `alternatives` cho ngữ cảnh danh từ.

---

## 5. Đề xuất thứ tự ưu tiên sửa lỗi trước khi sang Thread 7

1. **Khối dữ liệu & Đồng bộ giao diện (Tác động lớn nhất đến người dùng thật)**:
   - **`QA-001` + `QA-013` (kho tĩnh)**: Xuất bản lại gói dữ liệu tĩnh (`words.json` / `phrases.json` hoặc gói đầy đủ phân mảnh) kèm `vov4Variant` + cụm `xin chào`, `tạm biệt`, sửa lỗi `cho → Con chó`, `tơdroăng → Lạc hậu`.
   - **`QA-002` + `QA-003`**: Đồng bộ ngân hàng **2.415 câu / 32 chủ đề** vào `overview.json`, tab `Ôn tập & Nội dung` của Dashboard, và bộ đếm `#stat-questions` trên Trang chủ.
   - **`QA-004` + `QA-005` + `QA-014` + `QA-015`**: Xếp hạng ưu tiên từ mục chính khi tìm kiếm Dashboard, dọn sạch 259 chủ đề rác, sửa tràn `<select>` mobile 390px, chống mount chồng Detail Drawer.
2. **Khối lõi Dịch thuật v2 (Giữ nguyên nguyên tắc 0-hardcode của Thread 1)**:
   - **`QA-006` + `QA-007`**: Sửa `isTitleCaseWord` & `findProtectedRanges` (hết lỗi 0% unmatched cho ALL-CAPS / TitleCase / `Chào Minh!`, bảo vệ tên riêng đơn `Minh`/`Lan` khỏi tầng `folded`).
   - **`QA-008`**: Khắc phục va chạm phương ngữ `lăm` ("đi") → `"lớp học"` (bổ sung alias có kiểm chứng & sửa bất đối xứng regex phương ngữ).
   - **`QA-009` + `QA-010` + `QA-012` + `QA-016`**: Cho `folded` cạnh tranh cùng `exact` khi cả mệnh đề không dấu; bỏ cắt trần cứng `8.0` ở WSD; sửa viết hoa giữa câu `Hai Kố` & chống xẻ cụm; giữ dấu câu kết thúc ở Template Substitution.
   - **`QA-017`**: Chuyển dựng `CorpusIndex` sang Web Worker để không đóng băng main thread 1,5 giây.
