# Báo Cáo Kiểm Thử Thực Tế Web Quản Trị (Dashboard) & Đo Hiệu Năng Toàn Web (Pre-Recording Audit)

- **Nhánh kiểm duyệt:** `review/t7-final-audit-v2` (đã đồng bộ `git merge main` tại commit `4a0489a`)
- **Phạm vi:** READ-ONLY Audit (không chỉnh sửa mã nguồn `src/`, `public/`, `supabase/`) trước đợt thu âm ~8.053 mục từ
- **Môi trường đo thực tế:** Bản dựng sản xuất `npm run build` (`vite build`, `96 modules`, `10,22s`) chạy trên `vite preview --host 127.0.0.1 --port 4176` + Chromium headless thật qua Python **Playwright + Chrome DevTools Protocol (CDP)**
- **Khung hình & Giao diện đã kiểm thử:** Desktop `1440×900`, Laptop `1280×720`, Mobile `390×844` × **Light Mode & Dark Mode**
- **Rà soát chéo (Cross-review):** GPT (`codex` / `gpt-6.2-sol`, `reasoningEffort: high`) đã đối chiếu toàn bộ phát hiện với mã nguồn tại `4a0489a` và lọc bỏ 7 hạng mục đang được Thread 4 & Thread 1 xử lý (`P0-1` `audio_path` PGRST204, `P0-2` tải lại 9.295 dòng sau mỗi clip, `P0-3` kẹt 40 từ Phòng thu, `P1-1` bitrate 32kbps, `P1-2` LRU + sync cục bộ, `P1-3` cold `getCorpusIndex`, `P1-4` `cache-control`).

---

## 1. Tóm Tắt Điều Hành & Đánh Giá Sẵn Sàng

1. **Giao diện & Bố cục Web Quản trị (`c7284a2`):** **ĐẠT TỐT.**
   - Sidebar PC thu gọn (`256px → 70px`), bền vững qua reload (`localStorage`), căn giữa icon chuẩn tuyệt đối (`deltaX = 0px, deltaY = 0px`), đủ tooltip `title`/`aria-label`, không đè nội dung trên `1440×900` và `1280×720`, ẩn sạch trên mobile `390×844`.
   - Toàn bộ bảng chuyển `table-layout: auto` (`dict`, `p0`, `quiz` 2.415 câu, `game` 153 thẻ, `chat` 202 câu, `kwic`) đạt **`overflowPx = 0`** và **`clippedCells = 0`** trên cả 3 khung hình × 2 giao diện Light/Dark; bảng `dict_p0` trên Mobile `390px` (`817px` trong khung `366px`) cuộn ngang mượt mà không làm vỡ trang.
   - **0 `console.error`**, **0 `pageerror`**, **0 lỗi mạng 4xx/5xx** xuyên suốt 15 lần chuyển tab liên tục, lọc nhanh, mở/đóng Drawer/Modal và 10 vòng stress chuyển route.
   - **0 rò rỉ DOM node và event listener** sau 10 vòng `Home ↔ Quiz ↔ Dashboard` (`Nodes: 2.499 → 2.499`, `Listeners: 177 → 177`, `Heap: 3,51 → 3,54 MB`) và 10 vòng mở/đóng overlay (`Nodes: 5.783 → 5.783`, `Listeners: 456 → 456`).
2. **Lỗi MỚI phát hiện (đã loại trừ 7 mục của Thread 4 & Thread 1):** **9 lỗi mới (`1 P0 · 3 P1 · 5 P2`)**, trong đó **1 lỗi P0** có nguy cơ làm mất liên kết bản thu âm cục bộ một cách âm thầm nếu trình duyệt đầy bộ nhớ/lỗi IndexedDB trong đợt thu âm dài hơi:
   - **`NEW-P0-1` (Nghiêm trọng — CẦN SỬA TRƯỚC KHI THU ÂM CỤC BỘ):** `saveDashboardState()` nuốt lỗi `localStorage` và luôn `resolve()` kể cả khi giao dịch IndexedDB thất bại/hủy → Phòng thu vẫn báo *"Đã lưu giọng đọc cục bộ"* và chuyển từ (thậm chí xóa clip cũ khi thu lại), nhưng tải lại trang sẽ mất liên kết clip!
   - **`NEW-P1-1`:** Mỗi clip cục bộ ghi toàn bộ trạng thái Dashboard (`JSON.stringify` + IndexedDB snapshot) **3 lần liên tiếp** → chi phí tăng tuyến tính theo số clip (`O(N²)` khi tích lũy hàng nghìn từ).
   - **`NEW-P1-2`:** `createLucideIconElement()` gọi `new DOMParser().parseFromString(..., 'image/svg+xml')` cho từng icon → tạo tới **`Documents: 430`** trên Dashboard và sinh hàng trăm `XMLDocument` đồng bộ mỗi lần phân trang/lọc/lưu.
   - **`NEW-P1-3`:** Edit Modal ở chế độ Cloud không lưu `reviewNote` lên Supabase và không đồng bộ cột `audio_path` khi đổi audio trong Edit Modal.
   - **5 lỗi P2:** Nuốt cú click đầu tiên vào `Sửa`/`Thu âm`/`Thêm từ` ở chế độ cục bộ (`NEW-P2-1`), mất bản thu chưa lưu khi bấm `Từ trước`/`Bỏ qua`/`Đóng phòng thu` trong Audio Studio (`NEW-P2-2`), `#onboardingModal` bật đè toàn bộ `#dashboard` ở trình duyệt mới (`NEW-P2-3`), request trùng lặp `/data/dict-manifest.json` 2 lần (`NEW-P2-4`), và vào thẳng `#dashboard` vẫn tải thừa dữ liệu Home (`NEW-P2-5`).

---

## 2. Kết Quả Kiểm Thử Thực Tế Web Quản Trị (`#dashboard`)

### 2.1. Sidebar PC Thu Gọn (`c7284a2`) — Light & Dark × 3 Khung Hình

| Khung hình | Theme | Rộng mở rộng / thu gọn | Đè nội dung? | Độ lệch tâm icon (`ΔX / ΔY`) | Tooltip & `aria-label` | Bền vững qua reload (`localStorage`) | Trạng thái |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Desktop `1440×900`** | Light / Dark | `256px → 70px` (`main: 1314px`) | Không (`overlap=false`) | `0,0px / 0,0px` (cả 4 mục + nút về trang chủ) | Đủ (`Tổng quan (37.838)`, `Kho từ điển (9.205)`, `Mở rộng thanh bên`, `Về trang tra cứu`) | `xodang_dashboard_sidebar_collapsed = "1"` → giữ `70px` sau reload, mở lại về `"0"` / `256px` | **PASS** |
| **Laptop `1280×720`** | Light / Dark | `256px → 70px` | Không (`overlap=false`) | `0,0px / 0,0px` | Đủ | Giữ `70px` sau reload | **PASS** |
| **Mobile `390×844`** | Light / Dark | Nút `#dashSidebarCollapseBtn` ẩn (`display: none`) | Không | — | — | Dùng drawer & thanh điều hướng di động | **PASS** |

### 2.2. Kiểm Thử Bảng `table-layout: auto` (`c7284a2`) Trên Cả 4 Tab & Subtab

| Tab / Subtab | Số cột / Dòng hiển thị | `1440×900` (`tableW / wrapW`) | `1280×720` (`tableW / wrapW`) | Mobile `390×844` (`tableW / wrapW`) | `overflowPx` (toàn trang) | `clippedCells` | Ghi chú |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Tổng quan** | 4 KPI cards | Không bảng tràn | Không bảng tràn | 2 cột KPI gọn | **0px** | 0 | Light & Dark sạch |
| **Đóng góp cộng đồng** | Danh sách đóng góp | Gọn khung | Gọn khung | Gọn khung | **0px** | 0 | Light & Dark sạch |
| **Kho từ điển — Bảng chính** | 6 cột / 40 dòng/trang | `1126 / 1126` (`1312 / 1312` khi thu gọn sidebar) | `966 / 966` | `366 / 366` (card grid, `thead` `sr-only`) | **0px** | 0 | Đủ 6 cột, tự giãn đẹp |
| **Kho từ điển — Kiểm duyệt chính tả (P0)** | 5 cột / 29 dòng | `1126 / 1126` | `966 / 966` | `817 / 366` (**cuộn ngang mượt** trong `.dash-table-wrap`, `canScroll=true`) | **0px** | 0 | Không mất thông tin |
| **Kho từ điển — Đối chiếu VOV4 (KWIC)** | Dạng thẻ (1.755 mục) | Thẻ responsive | Thẻ responsive | Thẻ 1 cột gọn | **0px** | 0 | Không tràn ngang |
| **Nội dung — Trắc nghiệm (2.415 câu / 32 chủ đề)** | 3 cột / 30 dòng/trang | `1126 / 1126` | `966 / 966` | `366 / 366` (card dọc) | **0px** | 0 | Khớp đủ `2.415` câu / `32` chủ đề |
| **Nội dung — Thẻ học & Trò chơi (153 thẻ)** | 4 cột / 30 dòng/trang | `1126 / 1126` | `966 / 966` | `366 / 366` (card dọc) | **0px** | 0 | Không mất chữ |
| **Nội dung — Hỏi đáp Chatbot (202 câu)** | 4 cột / 30 dòng/trang | `1126 / 1126` | `966 / 966` | `366 / 366` (card dọc) | **0px** | 0 | Hiển thị đúng `Hỏi đáp Chatbot (202)` |

### 2.3. Kiểm Thử Luồng Thu Âm, Sửa Từ & Stress Chuyển Tab

| Hạng mục kiểm thử | Kết quả đo thực tế | Trạng thái |
| :--- | :--- | :---: |
| **15 lần chuyển tab liên tục** (`Tổng quan → Đóng góp → Kho từ điển → Nội dung`) | Hoàn tất trong `2.715,8 ms`, **0** `console.error`, **0** `pageerror`, **0** HTTP 4xx/5xx | **PASS** |
| **Lọc nhanh Kho từ điển** | `Thiếu giọng đọc`: `7.963 mục (Trang 1/200)`; `Đã có giọng đọc`: `1.242 mục (Trang 1/32)`; Lọc Chủ đề (`Âm nhạc`): `1 mục`; Tìm `hngêi`: đưa **`nhà / Hngêi`** lên vị trí #1 | **PASS** |
| **Detail Drawer (mở 2 lần liên tiếp + `Esc`)** | Mở dòng 1 → `1` lớp; mở dòng 2 → vẫn `1` lớp (tự thay thế, không chồng); bấm `Esc` → `0` lớp | **PASS** |
| **Audio Recorder Modal** | Mở `Thu âm giọng đọc cho mục từ` (`1` lớp, focus nằm trong modal), `Esc` đóng sạch về `0` | **PASS** |
| **Phòng thu giọng đọc (Audio Studio)** | Mở đúng hàng chờ `Mục 1 / 7.963` (local mode), có đầy đủ nút `Bắt đầu thu âm`, `Tải tệp âm thanh`, `Từ trước`, `Bỏ qua từ này`, `Đóng phòng thu` (đóng gỡ sạch DOM panel) | **PASS** *(xem `NEW-P2-2`)* |
| **Edit Modal (lần click đầu ở Local Mode)** | Click lần đầu trên dòng khi chưa mở khóa bị nuốt thao tác do `ensureCanEdit()` trả `false` sau khi `openAuthModal()` vừa tự mở khóa; click lần 2 / từ Detail Drawer mở đúng `Chỉnh sửa mục Từ điển đầy đủ` (`14` trường, focus trong modal) | **LỖI `NEW-P2-1`** |
| **Truy cập thẳng `/#dashboard` trên trình duyệt mới** | `#onboardingModal` bật phủ đè toàn bộ `#dashboard`, chặn mọi cú click cho tới khi quản trị viên bấm đóng | **LỖI `NEW-P2-3`** |

---

## 3. Kết Quả Đo Performance Toàn Web (Playwright + CDP)

### 3.1. Bảng Tổng Hợp Chỉ Số Tải Trang & Tương Tác (`1440×900`)

| Khu vực (Route) | `DCL` (ms) | `Load` (ms) | `FCP` (ms) | Requests | Request trùng lặp | Transfer (KB) | Decoded (KB) | Long Tasks tải (`>50ms`) | Long Tasks tương tác | CDP Heap (MB) | CDP Nodes / Listeners / Docs |
| :--- | ---: | ---: | ---: | ---: | :--- | ---: | ---: | :--- | :--- | ---: | :--- |
| **Home (`/`)** | 276,4 | 348,6 | **132** | 16 | `dict-manifest.json` ×2 | 407,7 | 777,9 | 1 (`156ms`) | **1 (`481–536ms`)** khi dịch lạnh câu đầu *(đã thuộc `P1-3` Thread 1)* | 15,67 | `1.777 / 125 / 10` |
| **Quiz (`/#quiz`)** | 270,6 | 320,2 | **180** | 20 | `dict-manifest.json` ×2 | 528,7 | 1.477,3 | 1 (`107ms`) | 0 | 4,73 | `2.188 / 148 / 5` |
| **Games (`/games.html`)** | 54,5 | 229,4 | **172** | 13 | Không | 323,8 | 620,1 | **0** | — | 1,98 | `679 / 38 / 4` |
| **Chatbot (202 FAQs trên `/`)** | 359,7 | 532,8 | **236** | 16 (+5 khi mở) | `dict-manifest.json` ×2 | 407,7 | 777,9 (+125,4 KB) | 1 (`143ms`) | 1 (`96–113ms`) lúc tra fallback từ điển câu #2 | 7,95 | `1.734 / 149 / 4` |
| **Contribute (`/#contribute`)** | 320,7 | 426,6 | **236** | 20 | `dict-manifest.json` ×2 | 423,2 | 834,2 | 2 (`97ms`, `66ms`) | — | 2,99 | `2.015 / 180 / 5` |
| **Dashboard (`/#dashboard`)** | 246,0 | 546,4 | **148** | 20 (+3 JSON lớn theo tab) | `dict-manifest.json` ×2 | 474,5 | 1.027,7 (+5.053 KB khi mở 3 tab dữ liệu) | 3 (`107ms`, `133ms`, `79ms`) | `65–93ms` khi mở Kho từ điển / chuyển tab | 9,37 | `8.281 / 642 /` **`430` Docs!** |

**Các tài nguyên lớn/chậm nhất đo được:**
- Trên tải lạnh Home/Quiz/Dashboard: 4 tệp font `be-vietnam-pro-*.woff2` (`37–40 KB` mỗi tệp, `56–126 ms`), `main-*.js` (`163,4 KB` decoded / `49,5 KB` transfer), `dashboard-*.js` (`185,7 KB` decoded / `52,4 KB` transfer), `quiz.json` (`646,8 KB` decoded / `107,4 KB` transfer, `39,3 ms`), `chat.json` (`88,0 KB` decoded, `8,1 ms`).
- Khi mở lần lượt các tab dữ liệu cục bộ của Dashboard: `tudien.json` (`2.544,8 KB` decoded, `123,7 ms`), `kwic.json` (`1.683,8 KB` decoded, `73,7 ms`), `p0-qa.json` (`824,6 KB` decoded, `36,8 ms`).

### 3.2. Kết Quả Kiểm Thử 5 Câu Hỏi Tự Nhiên Trên Chatbot (202 Câu FAQ)

| # | Câu hỏi tự nhiên | Kết quả trả lời thực tế | Long Task (`>50ms`) | Trạng thái |
| :-: | :--- | :--- | :---: | :---: |
| 1 | `"app nay co free ko"` | *"💸 Dạ không ạ. Ứng dụng hoàn toàn miễn phí 100%, không quảng cáo và không thu phí ẩn..."* | 0 | **PASS** |
| 2 | `"nhà tiếng xơ đăng là gì"` | *"📖 Tra nhanh từ điển: \"nhà\" trong tiếng Xơ Đăng là \"Hngêi\" (/H-ngêi/). Ví dụ: ..."* | 1 (`96ms`) | **PASS** |
| 3 | `"dân tộc xơ đăng ở đâu"` | *"📍 Người Xơ Đăng cư trú tập trung chủ yếu ở tỉnh Kon Tum (nay hợp nhất thuộc tỉnh Quảng Ngãi) quanh dãy núi Ngọc Linh..."* | 0 | **PASS** |
| 4 | `"làm sao cài đặt ứng dụng lên điện thoại"` | *"📲 Ứng dụng hỗ trợ cài đặt chuẩn PWA trên mọi thiết bị: Android / iPhone / Máy tính..."* | 0 | **PASS** |
| 5 | `"cảm ơn trong tiếng xơ đăng nói thế nào"` | Khớp câu hỏi & gợi ý `"Cảm ơn" và "Xin cảm ơn" tiếng Xơ Đăng là gì?` (0 lỗi console) | 0 | **PASS** |

### 3.3. Kiểm Thử Rò Rỉ Bộ Nhớ & DOM (CDP `HeapProfiler.collectGarbage` + `Performance.getMetrics`)

| Mốc đo (sau 2 lần ép GC) | `JSHeapUsedSize` | `Nodes` (CDP) | `JSEventListeners` | `DOM elements` | `.dash-*-backdrop` | Nhận định |
| :--- | ---: | ---: | ---: | ---: | :---: | :--- |
| `baseline_after_warmup` | `3,51 MB` | 2.499 | 177 | 1.182 | 2 | Mốc chuẩn sau khi đã nạp 3 route |
| `after_route_cycle_5` (5 vòng `Home↔Quiz↔Dashboard`) | `3,54 MB` | 2.499 | 177 | 1.182 | 2 | Ổn định tuyệt đối (`+0` node, `+0` listener) |
| `after_route_cycle_10` (10 vòng `Home↔Quiz↔Dashboard`) | `3,54 MB` | 2.499 | 177 | 1.182 | 2 | **0 DOM leak / 0 listener leak** |
| `before_10_modal_cycles` (đang ở `Kho từ điển`) | `8,50 MB` | 5.783 | 456 | 3.050 | 2 | Trước khi mở/đóng 30 lượt overlay |
| `after_10_modal_cycles` (10 vòng Drawer + Modal + Esc) | `8,75 MB` | 5.783 | 456 | 3.050 | 2 | **0 DOM leak / 0 listener leak** (`+0` backdrop rác) |

---

## 4. Danh Sách Lỗi MỚI Phát Hiện (Đã Lọc Trùng Với Thread 4 / Thread 1 & Rà Soát Chéo Bởi GPT)

*(Ghi chú: Toàn bộ 7 mục đã được Thread 4 / Thread 1 tiếp nhận gồm `P0-1` `audio_path` PGRST204, `P0-2` tải lại 9.295 dòng sau mỗi clip, `P0-3` kẹt 40 từ Phòng thu, `P1-1` bitrate 32kbps, `P1-2` LRU + sync cục bộ, `P1-3` cold `getCorpusIndex` [đo nền `481–536ms` trên 1.260 mục], `P1-4` `cache-control` đã được lọc tách khỏi bảng lỗi mới bên dưới.)*

| ID Mới | Mức độ | Khu vực | Mô tả lỗi & Tác động tới đợt thu ~8.053 mục từ | Bằng chứng mã nguồn | Xác nhận GPT |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **`NEW-P0-1`** | **P0** | Dashboard — Lưu trạng thái thu âm cục bộ | **Báo lưu thành công khi liên kết clip cục bộ chưa được ghi bền vững:** `saveDashboardState()` nuốt lỗi `localStorage.setItem` và `writeToIndexedDb()` luôn gọi `resolve()` ngay cả khi `request.onerror`, `tx.onerror`, `tx.onabort` hoặc `catch`. Kết quả là khi lỗi bộ nhớ/IDB xảy ra trong chế độ cục bộ, `saveEntryAudio()` vẫn báo thành công, chuyển sang từ tiếp theo, và thậm chí xóa clip cục bộ cũ khi thu lại — nhưng tải lại trang sẽ **mất liên kết âm thanh** (mục từ hiện thiếu giọng đọc dù blob mồ côi nằm lại trong IDB). | `src/features/dashboard/dashboard-store.ts:205-243,266-276` · `src/features/dashboard/tabs/audio-recorder-modal.ts:242-274` · `src/features/dashboard/tabs/audio-studio-section.ts:125-139` | **ĐÚNG (P0)** |
| **`NEW-P1-1`** | **P1** | Dashboard — Hiệu năng ghi trạng thái thu âm | **Mỗi clip cục bộ ghi lại toàn bộ snapshot Dashboard 3 lần liên tiếp:** `saveEntryAudio()` gọi `await ctx.savePersisted()` (lần 1), rồi gọi `ctx.stageEdit()` vốn tự gọi `void savePersisted()` (lần 2), sau đó lại gọi `await ctx.savePersisted()` (lần 3). Mỗi lần đều `JSON.stringify` đồng bộ toàn bộ `tuDienEdits` + `queue` và ghi vào cả `localStorage` lẫn IndexedDB. Khi thu liên tục hàng nghìn từ cục bộ, độ trễ mỗi cú bấm **"Lưu & sang từ tiếp theo"** phình dần theo `O(N²)`. | `src/features/dashboard/tabs/audio-recorder-modal.ts:248-284` · `src/features/dashboard/dashboard.ts:959-960` · `src/features/dashboard/dashboard-store.ts:266-276` | **ĐÚNG (P1)** |
| **`NEW-P1-2`** | **P1** | Dashboard — Hiệu năng render DOM / SVG | **`createLucideIconElement()` khởi tạo `new DOMParser().parseFromString(..., 'image/svg+xml')` trên mỗi lần gọi `iconNode()`:** Mỗi lần render 40 dòng bảng từ điển + chrome tạo hàng trăm `XMLDocument` đồng bộ trên main thread. Đo CDP ghi nhận **`Documents: 430`** trên Dashboard (so với `4–5` ở Quiz/Games/Contribute) kèm các Long Task `65–93ms` khi chuyển tab/render bảng. Nên cache `<svg>` template hoặc tạo bằng `document.createElementNS` + `cloneNode(true)`. | `src/utils/icons.ts:84-89` · `src/features/dashboard/dashboard-dom.ts:199-201` · `src/features/dashboard/tabs/tudien-tab.ts:1039` | **ĐÚNG (P1)** |
| **`NEW-P1-3`** | **P1** | Dashboard — Edit Modal (Chế độ Cloud) | **Mất đồng bộ `reviewNote` & `audio_path` khi sửa từ qua Edit Modal ở chế độ Cloud:** (1) `updateSupabaseDictionaryEntry()` và `createSupabaseDictionaryEntry()` trong `openEditModalForRow` không gửi trường `review_notes` lên Supabase (chỉ lưu cục bộ trong `ctx.persisted.tuDienEdits`, và nếu xóa trắng ghi chú cũ cũng có thể bị bỏ qua do điều kiện `if (values.reviewNote || ...)`). (2) Khi thay/gỡ audio trực tiếp trong Edit Modal, payload chỉ gửi `audio_url` mà không đồng bộ `audio_path` như `updateSupabaseDictionaryAudio` đã làm *(lưu ý: riêng phần tương thích DB thiếu cột đã thuộc `P0-1`)*. | `src/features/dashboard/tabs/tudien-tab.ts:482-537` · `src/services/supabase.service.ts:881-912` | **ĐÚNG (P1)** |
| **`NEW-P2-1`** | **P2** | Dashboard — UX mở khóa chế độ cục bộ | **Nuốt cú click đầu tiên vào `Sửa` / `Thu âm` / `Thêm từ` khi ở chế độ cục bộ:** Khi `state.unlocked === false`, `ensureCanEdit()` gọi `ctx.openAuthModal()` vốn lập tức mở khóa `state.unlocked = true` và hiện toast xanh *"Đã mở khóa chỉnh sửa trên máy cá nhân"*, nhưng ngay dòng dưới `ensureCanEdit()` vẫn bắn thêm toast cảnh báo vàng *"Mở khóa chế độ chỉnh sửa để thực hiện thao tác này"* và `return false` — buộc người dùng phải bấm lại lần 2 mới mở được modal. | `src/features/dashboard/dashboard.ts:516-522` · `src/features/dashboard/tabs/tudien-tab.ts:434-446,715,1329` | **ĐÚNG (P2)** |
| **`NEW-P2-2`** | **P2** | Dashboard — Phòng thu giọng đọc (Audio Studio) | **Mất âm thầm bản thu chưa lưu khi đổi mục hoặc đóng Studio:** Các nút `Từ trước`, `Bỏ qua từ này` và `Đóng phòng thu` gọi `render()` / `cleanupWidget()` hủy ngay `VoiceRecorderWidget` mà không kiểm tra `activeWidget.getClip()` hoặc trạng thái `recording` — nếu người thu đọc xong nhưng bấm nhầm `Bỏ qua` hoặc `Đóng` trước khi bấm `Lưu & sang từ tiếp theo`, bản thu vừa đọc sẽ bị hủy không cảnh báo. | `src/features/dashboard/tabs/audio-studio-section.ts:30-35,81-106,162-169` · `src/features/dashboard/tabs/audio-recorder-modal.ts:868` | **ĐÚNG (P2)** |
| **`NEW-P2-3`** | **P2** | Dashboard — Trải nghiệm đăng nhập trình duyệt mới | **`#onboardingModal` bật đè toàn bộ `#dashboard` khi truy cập trực tiếp `/#dashboard`:** `OnboardingController.init()` chạy trên mọi route từ `main.ts` khi `!hasSeenIntro()`, làm lớp `.onboarding-overlay` che và chặn toàn bộ click trên trang quản trị nếu quản trị viên mở Dashboard trên máy/trình duyệt/tab ẩn danh mới. | `src/main.ts:268` · `src/features/onboarding/onboarding.ts:24-26` | **ĐÚNG (P2)** |
| **`NEW-P2-4`** | **P2** | Toàn web — Mạng tải lạnh | **Trùng lặp HTTP GET `/data/dict-manifest.json` 2 lần trên tải lạnh:** `fetchStaticManifest()` chỉ khử trùng khi đang in-flight và gán `inFlightManifestPromise = null` trong `finally`, không cache kết quả trong bộ nhớ phiên. Khi `updateHomeStats()` và `loadDictionaryData()` gọi kế tiếp nhau, trình duyệt phát 2 request `/data/dict-manifest.json` trên Home, Quiz, Chatbot, Contribute và Dashboard. | `src/services/sheets.service.ts:161-175,715` · `src/features/home/home.ts:1647` | **ĐÚNG (P2)** |
| **`NEW-P2-5`** | **P2** | Dashboard — Tối ưu tải lạnh | **Vào thẳng `/#dashboard` vẫn tải thừa toàn bộ dữ liệu Home công khai:** Bootstrap gọi `initHome()` bất kể route ban đầu là `#dashboard`, khiến trình duyệt tải thêm `words.json` (`149,1 KB`), `phrases.json` (`57,5 KB`) và `audio-pack.index.json` (`86,2 KB`) song song với khởi tạo Dashboard. | `src/main.ts:268` · `src/features/home/home.ts:829,1614` · `src/features/dashboard/dashboard.ts:1366` | **ĐÚNG (P2)** |

---

## 5. Thứ Tự Ưu Tiên Xử Lý Đề Xuất

1. **Ưu tiên 1 — Bắt buộc trước đợt thu ~8.053 từ (nếu có dùng chế độ cục bộ hoặc phòng rớt mạng):**
   - Sửa **`NEW-P0-1`** + **`NEW-P1-1`** trong cùng 1 lượt gọn: cho `saveDashboardState()` ném lỗi thực sự khi cả IndexedDB lẫn `localStorage` không ghi được, chỉ báo thành công và xóa clip cũ sau khi ghi bền vững thành công; gộp thao tác lưu `tuDienEdits` + `stageEdit()` vào **1 lần ghi duy nhất** thay vì 3 lần.
2. **Ưu tiên 2 — Nên sửa ngay nếu đợt thu dùng chế độ Cloud & thu âm liên hoàn:**
   - Sửa **`NEW-P1-3`** (đồng bộ `audio_path` & `review_notes` trong Edit Modal Cloud).
   - Sửa **`NEW-P1-2`** (cache/clone `<svg>` template trong `src/utils/icons.ts` thay vì `new DOMParser()` mỗi lần gọi `iconNode()`, loại bỏ hàng trăm `XMLDocument` mỗi lần render bảng).
   - Sửa **`NEW-P2-2`** (xác nhận hoặc cảnh báo khi có bản thu chưa lưu trong Audio Studio trước khi chuyển từ/đóng phòng thu).
3. **Ưu tiên 3 — Gom sửa nhanh UX & tối ưu tải lạnh:**
   - Sửa **`NEW-P2-1`** (sau khi `openAuthModal()` tự mở khóa ở local mode, cho phép tiếp tục thao tác click đầu tiên thay vì `return false`) và **`NEW-P2-3`** (không tự mở `#onboardingModal` khi route hiện tại là `#dashboard`).
   - Sửa **`NEW-P2-4`** (cache ngắn hạn `resolvedManifest` trong `fetchStaticManifest()`) và **`NEW-P2-5`** (trì hoãn nạp `words.json`/`phrases.json`/`audio-pack.index.json` khi người dùng vào thẳng `#dashboard`).
