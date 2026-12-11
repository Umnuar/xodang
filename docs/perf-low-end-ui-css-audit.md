# Báo Cáo Kiểm Toán Chuyên Sâu Hiệu Năng Giao Diện, CSS/GPU, DOM & Audio Cho Máy Rất Yếu

- **Nhánh kiểm toán:** `feat/t4-dashboard-redesign-audio` (đồng bộ nền `main` tại commit `828a6c9`)
- **Phạm vi:** **READ-ONLY** toàn bộ `src/styles/**`, `src/features/**`, `src/components/**`, `src/services/**`, `src/utils/**`, `index.html`, `games.html` (không sửa bất kỳ tệp nào trong `src/` hay `public/`)
- **Thiết bị mục tiêu:** Điện thoại Android giá rẻ RAM **1–2 GB** / GPU tích hợp yếu (Mali-G52, Adreno 506/610, PowerVR GE8320) và laptop văn phòng **Intel Celeron / Pentium** đồ họa tích hợp đời cũ (UHD 600 / HD 500)

---

## 1. Tóm Tắt Điều Hành & Thống Kê Định Lượng Toàn Codebase

Qua rà soát tĩnh trực tiếp toàn bộ 14 tệp CSS (`src/styles/**`), 2 tệp HTML khởi động (`index.html`, `games.html`) và toàn bộ mô-đun giao diện/âm thanh (`src/features/**`, `src/components/**`, `src/services/**`, `src/utils/**`), ghi nhận bức tranh tổng thể như sau:

| Chỉ số kiểm toán | Số lượng thực tế (Occurrences) | Đánh giá trên máy yếu |
| :--- | :---: | :--- |
| `backdrop-filter` / `-webkit-backdrop-filter` | **13** khai báo (6 vùng hiển thị) | **Nghiêm trọng (P0)** — còn `blur(16px)` trên thanh đáy mobile cố định và `blur(10px–12px)` trên header dính |
| `background-attachment: local, scroll` (4-layer gradient) | **1** bộ quy tắc (`.dash-table-wrap` dùng trên mọi bảng Dashboard) | **Nghiêm trọng (P0)** — vô hiệu hóa GPU fast-scroll, ép repaint trên main thread mỗi pixel cuộn |
| `resolveCanvasTheme()` (`getComputedStyle` × 15 tokens) trong `draw()` 60 FPS | **2** mini-game Canvas (`game2-catcher`, `game3-shooter`) | **Nghiêm trọng (P0)** — ~900 lệnh tra cứu CSSOM/giây ngay trong vòng lặp game |
| `will-change: transform` | **1** quy tắc CSS → áp lên **80 DOM node** thường trực (`2 × 40` thanh sóng âm) | **Nghiêm trọng (P0)** — cấp phát sẵn 80 lớp compositor GPU trên `#contribute` kể cả khi không thu âm |
| `transition: all` | **18** khai báo (gồm selector toàn cục `button`) | **Cao (P1)** — ép trình duyệt theo dõi mọi thuộc tính thay vì chỉ `opacity`/`transform`/`color` |
| `box-shadow` | **69** khai báo (**7** bóng có blur bán kính lớn `15–36px`) | **Trung bình–Cao (P1/P2)** — phần lớn dùng token đơn lớp nhẹ (`--shadow-sm/md`), cần giảm blur lớn trên máy yếu |
| `filter: drop-shadow / blur` | **0** | **Tốt** — không dùng `filter` CSS gây rasterize lại |
| `@keyframes` / `animation ... infinite` | **8** `@keyframes` / **9** nơi dùng `infinite` | **Tốt (cần bổ sung `prefers-reduced-motion`)** — các spinner chỉ gắn khi đang tải/thu, không chạy ngầm ở phần tử `opacity: 0` |
| `@media (prefers-reduced-motion: reduce)` | **4** khối (chỉ phủ ~15 selector rời rạc) | **Thiếu phủ (P1)** — bỏ sót `.spinner`, `.dash-spin`, `.offline-trigger-btn`, `.translator-ai-btn`, `button` |
| `content-visibility: auto` / `contain:` | **2** / **0** (`.critical-content` **0** chỗ dùng!) | **Cơ hội tối ưu lớn (P1)** — chưa áp dụng cho bất kỳ danh sách dài nào |
| Gán `.innerHTML =` | **45** vị trí | **Trung bình (P2)** — phần lớn cập nhật nhỏ (icon nút), vài vị trí lặp trong card nên chuyển sang `createLucideIconElement` cached |
| Đọc layout (`getBoundingClientRect`, `scrollHeight`, `offset*`, `getComputedStyle`) | **27** vị trí | **Cao (P0/P1)** — có forced synchronous layout trên mỗi phím gõ ở Home và mỗi `pointermove` trong 2 game Canvas |
| Listener `input`/`change`/`resize`/`pointermove` | **36** vị trí | **Cao (P1)** — 3 ô nhập liệu thiếu debounce (`quiz`, `dictionary-import-modal`, `p0-section`) |
| `requestAnimationFrame` / `setInterval` / `setTimeout` | **40** vị trí | **Trung bình (P1)** — rAF 60Hz cho level meter trùng nhịp CSS `transition: 60ms` |
| `AudioContext` / `new Audio()` / `ObjectURL` | **4** điểm `AudioContext` · **8** điểm `new Audio()` | **Cao (P1)** — `AudioContext` tạo/đóng lại mỗi từ trong Phòng thu (8.053 lần), 6 nơi chưa giải phóng `src` của `HTMLAudioElement` |

**Tổng hợp phát hiện:** **16 hạng mục** gồm **4 P0**, **7 P1**, **5 P2**.

---

## 2. Phát Hiện Chi Tiết Theo Mức Độ Ưu Tiên (P0 → P1 → P2)

### A. NHÓM P0 — Nghẽn GPU/CPU trực tiếp gây giật khung hình hoặc tốn VRAM nặng trên máy yếu

#### `LEND-P0-1` — `backdrop-filter: blur()` trên thanh điều hướng cố định/sticky và lớp nền ẩn (13 khai báo)
- **Dẫn chứng chính xác:**
  - `src/styles/layout.css:348-350` — `.mobile-bottom-nav` (cố định đáy màn hình mobile): `background: rgba(255, 255, 255, 0.96); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);`
  - `src/styles/layout.css:3-4` — `.navbar` (sticky trên desktop/laptop Celeron): `backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);` *(đã tắt ở mobile tại `layout.css:311-314`, nhưng vẫn bật toàn bộ chiều rộng trên laptop Celeron)*
  - `src/styles/features/dashboard.css:256-258` — `.dash-topbar` (sticky trên mọi màn hình kể cả mobile & laptop yếu): `backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);`
  - `src/styles/features/chat.css:473-485` — `.chat-backdrop` trên mobile (`<= 768px`): luôn là `display: block` với `backdrop-filter: blur(3px)` kể cả khi cửa sổ chat **đang đóng** (`opacity: 0; visibility: hidden;`)
  - `src/styles/components/modal.css:75` — `.install-modal-overlay`: `backdrop-filter: blur(4px);`
  - `src/styles/features/games.css:628` (`.vocab-preview-panel`) & `src/styles/features/games.css:968` (`.farm-modal, .game-modal, .game-modal-overlay`): `backdrop-filter: blur(4px);`
- **Tác động trên máy yếu:**
  - Đặc biệt nghiêm trọng ở `.mobile-bottom-nav`: nền đã đặc **96%** (`0.96`) nên mắt thường gần như không phân biệt được hiệu ứng mờ, nhưng GPU Android (Mali/PowerVR) vẫn phải tạo offscreen render target và chạy Gaussian blur bán kính **16px** trên **mỗi khung hình cuộn** → tụt từ 60 FPS xuống 20–30 FPS và nóng máy/hao pin nhanh.
  - `.dash-topbar` (`blur(10px)`) nằm đè ngay trên bảng dữ liệu 40 dòng của Dashboard; cuộn bảng trên laptop Celeron phải re-blur toàn bộ hàng bảng đi qua dưới thanh topbar mỗi frame.
  - `.chat-backdrop` giữ `display: block` + `backdrop-filter` trên mobile ngay cả khi đóng khiến compositor vẫn phải giữ lớp overlay toàn màn hình.
- **Giải pháp cụ thể:**
  1. Gỡ bỏ hoàn toàn `backdrop-filter` khỏi `.mobile-bottom-nav` (`layout.css:349-350`), dùng màu đặc `background: var(--bg-surface);` (đồng bộ với việc `.navbar` mobile đã tắt `backdrop-filter` ở `layout.css:312`).
  2. Gỡ `backdrop-filter` khỏi `.dash-topbar` (`dashboard.css:257-258`) và các overlay modal (`modal.css:75`, `chat.css:478-479`, `games.css:628,968`), thay bằng màu nền mờ bán trong suốt thuần (`var(--bg-overlay)`). Với `.chat-backdrop`, chỉ gắn `display: block` khi `.chat-backdrop.active` (hoặc `display: none` mặc định).
  3. Trên `.navbar` desktop (`layout.css:3-4`), đặt màu đặc `var(--bg-surface)` khi bật `body.lite-mode` hoặc `@media (prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce)`.

---

#### `LEND-P0-2` — Đọc `window.getComputedStyle` + 15 CSS custom properties ở 60 FPS trong vòng lặp Canvas Games và `getBoundingClientRect()` trên mỗi `pointermove`
- **Dẫn chứng chính xác:**
  - `src/features/games/game2-catcher.ts:64-110` (`resolveCanvasTheme()` gọi `window.getComputedStyle(sourceEl)` + 15 lần `styles.getPropertyValue(...)`) → **được gọi trực tiếp bên trong `private draw()` tại `src/features/games/game2-catcher.ts:864` ở mỗi frame rAF (60 lần/giây)!**
  - `src/features/games/game3-shooter.ts:73-115` (`resolveCanvasTheme()` gọi `window.getComputedStyle(sourceEl)` + 14 lần `styles.getPropertyValue(...)`) → **được gọi trực tiếp bên trong `private draw()` tại `src/features/games/game3-shooter.ts:904` ở mỗi frame rAF (60 lần/giây)** và thêm 1 lần tại `game3-shooter.ts:382`!
  - `src/features/games/game2-catcher.ts:524` (`updateBasketFromPointer` gắn vào `pointermove` tại dòng `603`): gọi `this.canvas.getBoundingClientRect()` trên **mọi sự kiện `pointermove`** (60–120 lần/giây khi rê tay/chuột).
  - `src/features/games/game3-shooter.ts:487, 496` (`pointermove` tại dòng `492` & `pointerdown` tại dòng `504`): gọi `this.canvas.getBoundingClientRect()` trên mọi `pointermove`.
  - Ngoài ra `game2-catcher.ts:430` và `game3-shooter.ts:327` đặt `Math.min(window.devicePixelRatio || 1, 2)` — trên điện thoại Android giá rẻ màn hình Full HD (`dpr = 2–3`) GPU yếu phải rasterize gấp **4 lần số pixel** mỗi frame.
- **Tác động trên máy yếu:**
  - `60 frames/s × 15 CSSOM lookups = ~900 lần đọc CSSOM + 60 lần phân giải computed style/giây` ngay trên main thread cộng với `getBoundingClientRect()` 60–120 lần/giây → gây drop frame rõ rệt, giật điều khiển giỏ/tâm ngắm trên Android giá rẻ và Celeron.
- **Giải pháp cụ thể:**
  1. **Cache `this.cachedTheme: CanvasTheme`** một lần khi `start()` và chỉ cập nhật lại khi `dark-mode` thay đổi (qua `MutationObserver` nhẹ hoặc event `theme:change` từ nút đổi theme), tuyệt đối không gọi `resolveCanvasTheme()` trong `draw()`.
  2. **Cache `this.canvasRect: DOMRect | null`** trong `syncCanvasSize()` / `ResizeObserver` / `resize` / `scroll` (hoặc cập nhật 1 lần ở `pointerdown`), bỏ `getBoundingClientRect()` khỏi `pointermove`.
  3. Trên thiết bị yếu (`deviceMemory <= 2` hoặc `hardwareConcurrency <= 2` hoặc `body.lite-mode`), giới hạn `dpr = 1` thay vì `2` (giảm 75% tải fill-rate GPU).

---

#### `LEND-P0-3` — 80 GPU compositor layer thường trực từ `will-change: transform` trên trang Đóng góp + rò rỉ `AudioContext` khi lỗi khởi tạo
- **Dẫn chứng chính xác:**
  - `src/styles/features/contribute.css:311-322` — `.audio-wave-bar` đặt **`will-change: transform;`** cố định mọi lúc (cộng thêm `transition: transform 0.08s linear;`).
  - `src/features/contribute/visualizer.ts:16-30` — `initBars(barsCount = 40)` tạo **40 phần tử `.audio-wave-bar`** cho mỗi visualizer.
  - `src/features/contribute/contribute.ts:125-126` — khởi tạo **2 instance** (`singleVisualizer` và `batchVisualizer`) ngay khi tải `#contribute` → **80 phần tử có `will-change: transform` tồn tại thường trực trong DOM kể cả khi người dùng chỉ gõ chữ hoặc không thu âm!**
  - `src/features/contribute/visualizer.ts:51-62` — gán `const ctx = new AudioCtx()` tại dòng `51`, nhưng mãi tới dòng `56` mới gán `this.audioCtx = ctx`. Nếu `ctx.createMediaStreamSource(stream)` (dòng `52`) hoặc `ctx.createAnalyser()` (dòng `53`) ném lỗi, `catch` (dòng `61`) gọi `this.closeAudioAnalyser()` khi `this.audioCtx` vẫn là `null` → **rò rỉ `AudioContext`** chưa đóng!
- **Tác động trên máy yếu:**
  - Trên máy RAM 1–2 GB / GPU tích hợp bộ nhớ dùng chung (UMA), mỗi `will-change: transform` thăng cấp một compositor layer riêng trong VRAM. 80 layer rỗng ngay khi mở tab Đóng góp lãng phí đáng kể VRAM/compositor overhead và tăng thời gian composite mọi khung hình.
- **Giải pháp cụ thể:**
  1. **Xóa `will-change: transform`** khỏi `.audio-wave-bar` (`contribute.css:318`), chỉ bật hoặc tốt hơn là dùng **1 thẻ `<canvas>` 2D nhỏ** (hoặc giảm từ 40 xuống 12–16 thanh, không dùng `will-change` tĩnh và bỏ `transition: 0.08s` vì JS đã tự vẽ theo nhịp 50–80ms).
  2. Trong `visualizer.ts:51-56`, gán `this.audioCtx = ctx;` ngay sau `new AudioCtx()` (giống mẫu an toàn đã làm ở `audio-recorder-modal.ts:126-127`).

---

#### `LEND-P0-4` — Hiệu ứng đổ bóng cuộn 4 lớp gradient dùng `background-attachment: local, local, scroll, scroll` trên toàn bộ bảng Dashboard
- **Dẫn chứng chính xác:**
  - `src/styles/features/dashboard.css:1085-1101`:
    ```css
    .dash-table-wrap {
        background:
            linear-gradient(to right, var(--bg-surface) 30%, transparent),
            linear-gradient(to right, transparent, var(--bg-surface) 70%) 100% 0,
            radial-gradient(farthest-side at 0 50%, var(--border-subtle-strong, ...), transparent),
            radial-gradient(farthest-side at 100% 50%, var(--border-subtle-strong, ...), transparent) 100% 0;
        background-size: 28px 100%, 28px 100%, 12px 100%, 12px 100%;
        background-attachment: local, local, scroll, scroll;
    }
    ```
- **Tác động trên máy yếu:**
  - Lớp `.dash-table-wrap` bọc **mọi bảng dữ liệu** trong Dashboard (`Kho từ điển`, `Kiểm duyệt P0`, `Trắc nghiệm`, `Thẻ học/Trò chơi`, `Hỏi đáp Chatbot`).
  - Trong Blink/Chromium, kết hợp `background-attachment: local` và `scroll` với 4 lớp gradient bắt buộc trình duyệt **tắt GPU accelerated scrolling** và **repaint nền trên main thread ở từng pixel cuộn ngang/dọc**. Trên Celeron và Android yếu, cuộn bảng 40 dòng dài bị khựng rõ rệt.
- **Giải pháp cụ thể:**
  - Thay nền 4 lớp gradient bằng `background: var(--bg-surface);` phẳng và viền rõ (`border: 1px solid var(--border-subtle)`), bỏ hoàn toàn `background-attachment: local, local, scroll, scroll`. Nếu cần gợi ý cuộn ngang trên mobile cho bảng P0, chỉ hiện 1 nhãn text nhỏ tĩnh *"← Vuốt ngang để xem thêm cột →"* phía trên bảng thay vì 4 lớp gradient động.

---

### B. NHÓM P1 — DOM Churn, Layout Thrashing, Quản Lý Tài Nguyên Audio & Tối Ưu Danh Sách Dài

#### `LEND-P1-1` — Chưa áp dụng `content-visibility: auto` và `contain: layout style paint` cho danh sách dài (`contain: 0`)
- **Dẫn chứng chính xác:**
  - `src/styles/base.css:122-125` định nghĩa `.critical-content { content-visibility: auto; contain-intrinsic-size: 1000px; }` nhưng kiểm tra toàn repo cho thấy **0 phần tử nào dùng class `.critical-content`** (100% dead CSS).
  - Toàn bộ `src/styles/**` có **0 khai báo `contain:`**.
  - Các danh sách dài đang chịu toàn bộ chi phí layout/paint ngay cả khi nằm ngoài vùng nhìn (off-screen):
    - Bảng Dashboard 30–40 dòng/trang (`src/styles/features/dashboard.css:1108`, `.dash-table tbody tr`)
    - Thẻ kết quả tìm kiếm Home (`src/styles/features/home.css:580`, `.word-card`)
    - Lưới 32 chủ đề Quiz (`src/styles/features/flashcard.css:83-84`, `.study-quiz-topic-card`)
    - Thẻ KWIC (1.755 mục chia trang) & thẻ Đóng góp cộng đồng (`src/styles/features/dashboard.css`, `.dash-kwic-card`, `.dash-contrib-card`)
    - Tin nhắn Chatbot (`src/styles/features/chat.css`, `.message`)
- **Tác động trên máy yếu:**
  - Khi render 40 dòng bảng hoặc 32 thẻ chủ đề trên Celeron/Android 1–2 GB RAM, trình duyệt phải tính toán layout, đo chữ và paint toàn bộ 100% các mục dù màn hình chỉ hiển thị 6–10 mục đầu tiên.
- **Giải pháp cụ thể:**
  - Áp dụng `content-visibility: auto; contain-intrinsic-size: auto <chiều-cao-ước-lượng>;` (ví dụ: `.word-card { content-visibility: auto; contain-intrinsic-size: auto 240px; }`, `.study-quiz-topic-card { content-visibility: auto; contain-intrinsic-size: auto 130px; }`, `.dash-contrib-card`, `.dash-kwic-card`, `.message`) và `contain: layout style;` cho `.dash-table tbody tr` (chú ý không gắn `content-visibility: auto` trực tiếp lên `<tr>` nếu muốn `table-layout: auto` đo chiều rộng cột chuẩn — chỉ gắn `contain: style;` cho `tr` và `content-visibility: auto` cho các thẻ card/list độc lập!).
  - Gỡ hoặc tái sử dụng quy tắc `.critical-content` thừa ở `base.css:122`.

---

#### `LEND-P1-2` — Forced Synchronous Layout (Layout Thrashing) trên từng phím gõ ở Home và khi lật Flashcard
- **Dẫn chứng chính xác:**
  - `src/features/home/home.ts:449-460` (`autoResizeSourceInput`, được gọi đồng bộ trong `syncClearButton()` tại dòng `470` → từ `handleInputChange()` tại dòng `1162` → trên **mọi sự kiện `input`** tại dòng `1211`):
    ```ts
    wordInput.style.minHeight = '112px';   // Write style
    wordInput.style.height = 'auto';       // Write style -> invalidates layout
    const nextHeight = Math.max(112, Math.min(wordInput.scrollHeight, 560)); // FORCED REFLOW!
    wordInput.style.minHeight = `${nextHeight}px`; // Write style again
    wordInput.style.height = '';
    ```
  - `src/features/quiz/flashcard.ts:224-227`:
    ```ts
    flashcard.style.transition = 'none';
    flashcard.classList.remove('flipped');
    void flashcard.offsetWidth; // Forced synchronous reflow
    flashcard.style.transition = '';
    ```
- **Tác động trên máy yếu:**
  - Ở Home, mỗi ký tự người dùng gõ trên bàn phím ảo Android ép trình duyệt chạy đồng bộ **Style Recalc + Layout Reflow** cho toàn bộ thanh tìm kiếm trước khi vẽ ký tự đó → gây trễ gõ phím (input latency) khi đang hiển thị danh sách kết quả tìm kiếm bên dưới.
- **Giải pháp cụ thể:**
  1. Trong `home.ts:449-460`, chỉ chạy `autoResizeSourceInput()` khi chuỗi dài vượt 1 ngưỡng ký tự (ví dụ `> 40` ký tự hoặc chứa `\n`, hoặc đặt trong `requestAnimationFrame` gom cùng 1 lần/frame thay vì đồng bộ trên từng `input`), và ghi nhận `lastScrollHeight` để tránh đổi `style` thừa khi chiều cao không thay đổi.
  2. Trong `flashcard.ts:224-227`, đổi sang gỡ `.flipped` với class `.no-transition` rồi xóa `.no-transition` ở `requestAnimationFrame` kế tiếp thay vì ép `void flashcard.offsetWidth`.

---

#### `LEND-P1-3` — 3 ô nhập liệu/lọc thiếu debounce gây DOM churn trực tiếp trên mỗi phím gõ
- **Dẫn chứng chính xác:**
  - `src/features/quiz/quiz.ts:104-108` — `topicSearchInput.addEventListener('input', () => { topicFilterQuery = ...; renderTopicGrid(); })`: **không debounce**, xóa và tạo lại toàn bộ DOM lưới 32 thẻ chủ đề + nút phân trang trên từng ký tự gõ.
  - `src/features/dashboard/tabs/dictionary-import-modal.ts:432-434` — `textArea.addEventListener('input', () => handleRawText(textArea.value))`: **không debounce** — khi dán hoặc sửa danh sách CSV/JSON hàng trăm/nghìn dòng vào ô nhập hàng loạt, `parseDictionaryImportText(raw)` (kèm chuẩn hóa NFC từng dòng) + `renderPreview()` chạy đồng bộ trên từng phím gõ → có thể treo main thread hàng trăm ms trên Celeron!
  - `src/features/dashboard/tabs/p0-section.ts:106` & `src/features/dashboard/tabs/dictionary-modal.ts:195` & `src/features/dashboard/tabs/contributions-tab.ts:344` & `src/features/dashboard/tabs/kwic-tab.ts:436` — chạy `getOrthoWarnings()` + `warnHost.replaceChildren(...)` đồng bộ trên mỗi phím gõ (nhẹ nhưng có thể gộp debounce 120ms để tránh tái tạo DOM liên tục khi đang gõ tiếng Việt/Xơ Đăng bằng bộ gõ Telex/VNI).
- **Giải pháp cụ thể:**
  - Bọc `topicSearchInput` (`quiz.ts:104`) với debounce `150ms`.
  - Bọc `textArea` (`dictionary-import-modal.ts:432`) với debounce `250ms` (khi chọn tệp qua `fileInput` vẫn chạy ngay tức thì).
  - Bọc các callback `refreshOrtho` / `syncWarn` với debounce nhẹ `120ms` hoặc chỉ chạm DOM khi nội dung cảnh báo thực sự đổi (`prevWarningKey !== nextKey`).

---

#### `LEND-P1-4` — Quản lý bộ đệm `HTMLAudioElement` & vòng đời `AudioContext` chưa tối ưu cho máy RAM 1–2 GB khi thu/nghe liên tục 8.053 từ
- **Dẫn chứng chính xác:**
  - **6 nơi dừng `HTMLAudioElement` chỉ gọi `.pause()` mà không giải phóng tài nguyên decoder native** (so với `home.ts:360-377` đã có mẫu tốt `releaseAudioElement`: `pause(); src = ''; removeAttribute('src'); load();`):
    1. `src/features/dashboard/dashboard.ts:142-151` (`stopActiveAudio`)
    2. `src/features/dashboard/tabs/audio-recorder-modal.ts:449-460` (`stopPreviewPlayback`)
    3. `src/features/games/game1-memory.ts:184` (và hàm dừng audio trong Memory)
    4. `src/features/games/game4-farm.ts:225` (và hàm dừng audio trong Farm)
    5. `src/features/games/games.ts:353` (`activeWordAudio`)
    6. `src/features/contribute/contribute.ts:751` (`singleAudioPlayer` giữ nguyên `src` tới khi ghi đè) & `src/features/contribute/batch-queue.ts:125`
  - **Tạo & đóng mới `new AudioContext()` trên MỖI mục từ trong Phòng thu:**
    - `src/features/dashboard/tabs/audio-recorder-modal.ts:126` — mỗi lần bấm "Bắt đầu thu âm" tạo 1 `new AudioContext()`, bấm "Dừng thu" lại gọi `audioCtx.close()`. Trong chiến dịch thu **8.053 từ**, trình duyệt phải khởi tạo & hủy hàng nghìn audio hardware graph/thread; trên Android 1–2 GB RAM hoặc Chromium đời cũ có giới hạn số `AudioContext` hoạt động đồng thời (thường 6–50 nếu `.close()` bị trễ GC).
  - **Mâu thuẫn nhịp cập nhật của level meter (JS rAF vs CSS transition):**
    - `src/features/dashboard/tabs/audio-recorder-modal.ts:140-167` đánh thức `requestAnimationFrame` ở **60 Hz** (16ms/lần) dù tự throttle vẽ mỗi `60ms`, sửa `bar.style.transform` cho 16 thanh, trong khi `src/styles/features/dashboard.css:3117` đặt `transition: transform 60ms linear` → mỗi lần JS gán `transform` lại kích hoạt bộ nội suy CSS Transition cho 16 phần tử song song! Tương tự ở `src/features/contribute/visualizer.ts:68-89` (40 thanh) + `contribute.css:321` (`transition: transform 0.08s linear`).
- **Tác động trên máy yếu:**
  - Trên Android RAM 1–2 GB, các đối tượng `HTMLAudioElement` còn giữ `src` (đặc biệt `blob:` URL hoặc stream đã decode) không nhả ngay bộ đệm media C++ cho đến khi GC chạy → dễ đụng ngưỡng OOM hoặc lỗi mất tiếng sau vài trăm lượt nghe/thu thử.
  - Khởi tạo/hủy `AudioContext` liên hoàn hàng trăm lần mỗi buổi thu gây khựng 50–150ms khi bắt đầu thu từng từ.
- **Giải pháp cụ thể:**
  1. Trích xuất 1 helper dùng chung `releaseAudioElement(audio)` (`pause(); removeAttribute('src'); load();`) và áp dụng thống nhất tại `dashboard.ts:142`, `audio-recorder-modal.ts:449`, `games.ts`, `game1-memory.ts`, `game4-farm.ts`, `contribute.ts`, `batch-queue.ts`.
  2. Tái sử dụng **1 singleton `AudioContext`** dùng chung cho `createLevelMeterController` (chỉ `suspend()` khi dừng thu và `resume()` khi thu từ tiếp theo, `disconnect()` node `MediaStreamAudioSourceNode` cũ sau mỗi clip, chỉ `close()` khi rời hẳn Dashboard!).
  3. Thay `requestAnimationFrame` bằng `setInterval(..., 100)` (10 FPS) cho thanh mức âm lượng (giảm 6× số lần đánh thức main thread), xóa `transition: transform 60ms/0.08s linear` khỏi `.dash-rec-bar` (`dashboard.css:3117`) và `.audio-wave-bar` (`contribute.css:321`), và tắt hẳn level meter trên `body.lite-mode` / `prefers-reduced-motion` (chỉ giữ đồng hồ đếm giây).

---

#### `LEND-P1-5` — 18 khai báo `transition: all` (gồm `button` toàn cục) & chuyển động trên thuộc tính gây Layout Reflow
- **Dẫn chứng chính xác:**
  - `transition: all` (18 vị trí):
    - `src/styles/base.css:91` — `button { transition: all var(--transition-fast); }` *(ảnh hưởng lên **tất cả mọi nút** trên toàn web — hàng trăm nút trong bảng Dashboard!)*
    - `src/styles/layout.css:47, 96, 132, 223, 260, 379` (6 vị trí trên navbar, menu, mobile bottom nav)
    - `src/styles/components/common.css:187`
    - `src/styles/components/modal.css:20`
    - `src/styles/features/home.css:170, 302, 360, 426, 507, 793, 937, 1147, 1436` (9 vị trí)
  - Animate thuộc tính gây Layout/Reflow:
    - `src/styles/features/dashboard.css:38` — `.dashboard-shell { transition: grid-template-columns var(--transition-normal); }`
    - `src/styles/features/dashboard.css:347` — `.dash-main { transition: max-width var(--transition-normal); }`
    - `src/styles/features/dashboard.css:211` — `.dash-progress-fill { transition: width var(--transition-smooth); }`
    - `src/styles/features/flashcard.css:34` — `.study-progress-fill { transition: width var(--transition-smooth); }`
    - `src/styles/components/common.css:17` — `.skip-link { transition: top var(--transition-fast); }`
- **Tác động trên máy yếu:**
  - `button { transition: all }` làm trình duyệt phải diff mọi thuộc tính thay đổi (width, padding, border, box-shadow, color, transform...) cho hàng trăm nút mỗi khi đổi trạng thái (ví dụ bật/tắt `disabled` hoặc cập nhật hàng bảng).
  - Animate `grid-template-columns` & `max-width` khi bấm thu gọn Sidebar PC ép trình duyệt tính lại toàn bộ layout bảng `table-layout: auto` (40 dòng × 6 cột) ở **mỗi frame của animation 200ms** (~12 lần reflow liên tiếp cho cả bảng!) — rất giật trên laptop Celeron!
- **Giải pháp cụ thể:**
  1. Thay toàn bộ 18 `transition: all` bằng danh sách tường minh `transition: background-color var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast), opacity var(--transition-fast);` (loại trừ `box-shadow`, `width`, `height`, `padding`).
  2. Gỡ `transition: grid-template-columns` (`dashboard.css:38`) và `transition: max-width` (`dashboard.css:347`) để thu gọn/mở rộng sidebar chuyển dứt khoát trong **1 reflow duy nhất** thay vì 12 reflow liên tiếp (đặc biệt trên máy yếu / `lite-mode`).
  3. Đổi thanh tiến độ (`.dash-progress-fill`, `.study-progress-fill`) sang `transform: scaleX(...)` với `transform-origin: left` thay vì animate `width`.

---

#### `LEND-P1-6` — Thiếu chế độ "Tiết kiệm / Máy yếu" (Lite Mode), `@media (prefers-reduced-motion: reduce)` chưa phủ kín, và Games chưa tự `pause()` khi ẩn tab
- **Dẫn chứng chính xác:**
  - `src/styles/base.css:140-161` liệt kê cứng 12 class cho `prefers-reduced-motion`, **bỏ sót**:
    - `.spinner` (`src/styles/components/common.css:72` — trong `base.css:145` viết `.spin`, không khớp `.spinner`!)
    - `.dash-spin` (`src/styles/features/dashboard.css:1461`)
    - `.offline-trigger-btn.is-downloading .lucide-icon` (`src/styles/features/home.css:815`)
    - `.translator-ai-btn.is-loading .lucide-icon` (`src/styles/features/home.css:1493`)
    - `index.html:250` inline `style="... animation: spin 1s linear infinite;"`
    - Toàn bộ `transition` của `button`, `.menu-link`, `.word-card`, `.dash-btn`, `.dash-table`
  - `src/features/games/games.ts:235-259`, `game2-catcher.ts`, `game3-shooter.ts`: **không lắng nghe `document.visibilitychange`** để tự động gọi `activeGame.pause()` khi người dùng chuyển tab/thu nhỏ trình duyệt hoặc tắt màn hình điện thoại (dù `requestAnimationFrame` tạm dừng trên tab ẩn, bộ đếm thời gian/trạng thái game và `AudioContext` trong `sound-effects.ts` không được `suspend()`).
- **Giải pháp cụ thể:**
  1. Thay khối allowlist ở `base.css:140-161` bằng quy tắc phổ quát chuẩn:
     ```css
     @media (prefers-reduced-motion: reduce) {
         *, *::before, *::after {
             animation-duration: 0.01ms !important;
             animation-iteration-count: 1 !important;
             transition-duration: 0.01ms !important;
             scroll-behavior: auto !important;
         }
     }
     ```
  2. Bổ sung listener `document.addEventListener('visibilitychange', ...)` trong `games.ts` để tự `pause()` game và `suspend()` `soundEffects` khi `document.hidden === true`.
  3. Thiết kế chế độ **Tiết kiệm / Máy yếu (`lite-mode`)** (chi tiết ở Mục 3).

---

#### `LEND-P1-7` — Hàng đợi thu/tải nhiều tệp ở trang Đóng góp (`#contribute`) chưa giới hạn tổng bộ nhớ RAM
- **Dẫn chứng chính xác:**
  - `src/features/contribute/contribute.ts:15` (`MAX_AUDIO_FILE_SIZE = 10 * 1024 * 1024` cho từng file), `contribute.ts:368-386` (`handleBatchRecordedBlob`) và `contribute.ts:828-860` (`batchAudioInput` upload nhiều file) + `src/features/contribute/batch-queue.ts:33-42` (`add` / `addMany`):
  - **Không có giới hạn số lượng mục tối đa hoặc tổng dung lượng RAM tối đa** của `batchQueue`! Mỗi mục giữ nguyên `Blob`/`File` + 1 `ObjectURL` trong RAM (`batchQueue.items`). Nếu người dùng trên máy RAM 1 GB chọn tải lên 15 tệp `.wav`/`.mp3` × 8 MB = 120 MB RAM + copy khi gửi FormData/Base64 (`convertBlobToBase64` tại `offline-sync.service.ts:71-82` làm phình thêm ~33%–100% RAM nếu fallback Apps Script) → dễ bị hệ điều hành Android kill tab (OOM).
- **Giải pháp cụ thể:**
  - Thêm giới hạn an toàn cho `BatchQueueManager`: tối đa `20` tệp hoặc tổng `<= 40 MB` (trên máy `deviceMemory <= 2`: giới hạn `<= 20 MB`), thông báo nhẹ nhàng khi chạm ngưỡng để gửi từng đợt.

---

### C. NHÓM P2 — Tối Ưu Chiều Sâu Cho Máy Yếu & Vệ Sinh Vòng Đời Dài Hạn

#### `LEND-P2-1` — `text-rendering: optimizeLegibility` áp lên toàn bộ `body`
- **Dẫn chứng chính xác:** `src/styles/base.css:21` — `text-rendering: optimizeLegibility;`
- **Tác động:** Buộc engine dựng chữ (HarfBuzz/Skia) chạy kerning & ligature phức tạp cho toàn bộ hàng nghìn nút văn bản trong bảng Dashboard (40 dòng × 6 cột) và danh sách tra cứu trên Android/Celeron, tốn thêm CPU layout & paint mà hầu như không đem lại khác biệt thị giác cho font `Be Vietnam Pro` ở cỡ chữ nhỏ `0.85rem`.
- **Giải pháp:** Đổi `body` về `text-rendering: auto;` (chỉ dùng `optimizeLegibility` cho `h1` nếu cần).

#### `LEND-P2-2` — Danh sách tin nhắn Chatbot `#chatMessages` không giới hạn DOM node và ghi `scrollTop = scrollHeight` liên tiếp
- **Dẫn chứng chính xác:**
  - `src/features/chat/chat.ts:449-467` (`displayMessage`), `469-488` (`appendSuggestionButtons`), `531-532`, `569-571`: mỗi lượt hỏi-đáp chèn thêm 2–3 node DOM mới (tin nhắn user + bot + cụm nút gợi ý follow-up) mà **không bao giờ cắt bớt các tin nhắn cũ**, đồng thời đọc `chatMessages.scrollHeight` tới 4 nơi (`466, 487, 532, 571`).
- **Tác động:** Phiên trò chuyện dài làm phình cây DOM bên trong fixed panel trên mobile RAM 1–2 GB.
- **Giải pháp:** Giới hạn tối đa ~60–80 phần tử con trong `#chatMessages` (xóa node cũ nhất khi vượt ngưỡng) và gom cuộn xuống đáy vào 1 `requestAnimationFrame`.

#### `LEND-P2-3` — Vòng đời `eventBus` / global listener chưa có `dispose` đối xứng ở 4 mô-đun & timer Flashcard chưa hủy khi rời `#quiz`
- **Dẫn chứng chính xác:**
  - `src/features/quiz/quiz.ts:138` (`eventBus.on('tab:change', ...)` không lưu hàm hủy; rời `#quiz` tại `145-148` gọi `stopTimer()` và `closeQuizExitConfirm()` nhưng **không hủy `completionTimerId` của `flashcardManager`** tại `src/features/quiz/flashcard.ts:188`).
  - `src/features/contribute/contribute.ts:1119, 1125` (`eventBus.on('outbox:change', ...)` và `eventBus.on('tab:change', ...)` không lưu hàm hủy nếu `initContribute()` được gọi lại).
  - `src/components/offline-indicator.ts:46-47` (`window.addEventListener('online'/'offline')`) & `src/components/install-modal/install-modal.ts:55, 63` (`beforeinstallprompt`/`appinstalled`): không có cờ chống đăng ký trùng nếu `bootstrap()` chạy lại (ví dụ trong SPA re-init hoặc test).
  - `src/features/dashboard/tabs/kwic-tab.ts:683` (`document.addEventListener('keydown', onKeyDown)`): chỉ tự gỡ khi người dùng nhấn 1 phím sau khi đã rời tab KWIC (`kwic-tab.ts:657-660`), thay vì gỡ ngay qua `ctx.registerViewCleanup(...)` giống `tudien-tab.ts`!
- **Giải pháp:** Thêm `flashcardManager.dispose()` khi rời `#quiz`; đăng ký dọn `onKeyDown` của `kwic-tab.ts` qua `ctx.registerViewCleanup`; thêm guard idempotent hoặc lưu hàm hủy cho `initQuiz`, `initContribute`, `initOfflineIndicator`, `initInstallModal`.

#### `LEND-P2-4` — `innerHTML` lặp trong vòng render danh sách & nút tương tác (45 vị trí)
- **Dẫn chứng chính xác:**
  - `src/features/home/word-card.ts:58, 84, 105, 177` — mỗi thẻ từ điển được dựng mới gọi **4 lần `.innerHTML = getLucideIcon(...)`** (HTML parser chạy 4 lần/thẻ × số kết quả hiển thị).
  - `src/features/contribute/contribute.ts:441, 450` — gọi `.innerHTML = getLucideIcon(...)` cho từng hàng trong `renderBatchQueue()`.
  - `src/features/games/games.ts:266, 277, 305` — ghi lại toàn bộ `.innerHTML` của nút HUD khi bật/tắt âm thanh hoặc tạm dừng.
- **Tác động:** Gây HTML parsing thừa (dù không còn tạo `DOMParser` sau commit `0c60fb3`), tạo thêm garbage collection cho máy RAM thấp.
- **Giải pháp:** Dùng `createLucideIconElement(...)` (đã được cache template SVG tại `src/utils/icons.ts` từ commit `0c60fb3`!) + `replaceChildren(...)` giống kiến trúc sạch của Dashboard.

#### `LEND-P2-5` — Hiệu ứng lật 3D `perspective: 1000px` + `transform-style: preserve-3d` trên nhiều thẻ cùng lúc ở Memory Game & Flashcard
- **Dẫn chứng chính xác:**
  - `src/styles/features/games.css:797-824` (`.memory-card` / `.memory-card-inner` — màn chơi có tới 12–20 thẻ 3D cùng lúc trên lưới).
  - `src/styles/features/flashcard.css:305-337` (`.flashcard-container` / `.flashcard`).
- **Tác động:** Mỗi thẻ có `preserve-3d` + `backface-visibility: hidden` tạo thêm 2–3 compositor layer 3D trên GPU Android giá rẻ.
- **Giải pháp:** Giữ mặc định trên máy mạnh; khi bật `body.lite-mode` hoặc `prefers-reduced-motion: reduce`, chuyển sang lật mặt 2D tức thì (`display: none` / `display: flex` giữa mặt trước và mặt sau, `perspective: none; transform-style: flat;`).

---

## 3. Đề Xuất Kiến Trúc Chế Độ "Tiết Kiệm / Máy Yếu" (`body.lite-mode`)

Để website chạy mượt trên điện thoại 1–2 GB RAM và laptop Celeron mà **vẫn giữ trọn vẹn thẩm mỹ trên máy mạnh**, đề xuất bổ sung chế độ **Lite Mode** gọn nhẹ (~40 dòng CSS + ~15 dòng JS):

1. **Tự động nhận diện ban đầu (có công tắc cho người dùng bật/tắt, lưu `localStorage`):**
   - Bật mặc định nếu phát hiện phần cứng yếu hoặc người dùng tiết kiệm dữ liệu/chuyển động:
     - `(navigator.deviceMemory && navigator.deviceMemory <= 2)` **HOẶC**
     - `(navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2)` **HOẶC**
     - `(navigator.connection?.saveData === true)` **HOẶC**
     - `window.matchMedia('(prefers-reduced-motion: reduce)').matches`
2. **Quy tắc CSS tập trung cho `body.lite-mode`:**
   - Tắt hoàn toàn `backdrop-filter: none !important;` trên mọi navbar/topbar/modal.
   - Tắt mọi `box-shadow: none !important;` (hoặc chỉ giữ `border: 1px solid var(--border-default)` phân tách rõ ràng, giữ chuẩn tương phản Light & Dark Mode).
   - Tắt `transition: none !important;` và `animation: none !important;` (trừ báo hiệu trạng thái rõ bằng màu/chữ).
   - Tắt 3D `preserve-3d` / `perspective` trên Memory Game & Flashcard.
3. **Hành vi JS khi `lite-mode` bật:**
   - Giới hạn Canvas Games `dpr = 1` (`game2-catcher.ts`, `game3-shooter.ts`).
   - Tắt vòng lặp vẽ thanh sóng âm (`AudioWaveVisualizer` & `createLevelMeterController`), chỉ giữ đồng hồ đếm thời gian thu âm `00:00` để tiết kiệm tối đa CPU/pin khi thu âm liên hoàn 8.053 từ!

---

## 4. Các Điểm Đã Tối Ưu Tốt Trong Mã Nguồn Hiện Tại (Không Cần Đập Đi Làm Lại)

1. **Quản lý `ObjectURL` & RAM âm thanh cục bộ (`dashboard-audio-store.ts`):** Đã có LRU cap **24 mục** cho `memoryClips` và `objectUrlCache`, tự `URL.revokeObjectURL()` khi evict, có cơ chế pin chống thu hồi URL đang phát (`setActivePlayingLocalAudioRef`), bảo toàn dữ liệu gốc trong IndexedDB.
2. **Ghi âm chuẩn thoại nhẹ (`recorder.ts`):** Đã nén `audioBitsPerSecond: 32000` mono + lọc nhiễu, cô lập `sessionStream`/`sessionChunks` theo từng phiên, giải phóng `MediaStreamTrack` ngay cả khi constructor/`start()` lỗi hoặc hủy giữa chừng.
3. **Vòng đời Dashboard & Phòng thu (`dashboard.ts`, `audio-studio-section.ts`, `tudien-tab.ts`):** Đã có `activeViewCleanups` / `activeOverlayCleanups`, dọn `keydown` và hủy modal xác nhận qua `AbortSignal` khi chuyển tab/route, cập nhật lạc quan không reload 9.295 dòng hay bắn 9 HEAD sau mỗi clip, bảng dữ liệu đã phân trang 20–40 dòng/trang.
4. **Hiệu năng Home & Chatbot (`home.ts`, `word-card.ts`, `chat.ts`, `icons.ts`, `main.ts`):**
   - `word-card.ts:133` đặt `audioElem.preload = 'none'` (không tự tải trước file audio khi render kết quả tìm kiếm).
   - `home.ts:360` có `releaseAudioElement` giải phóng đúng chuẩn bộ đệm media.
   - `chat.ts:432` dùng `AbortController` dọn sạch toàn bộ listener và timer khi dispose.
   - `icons.ts` đã cache SVG template (từ `0c60fb3`), loại bỏ hàng trăm `XMLDocument`.
   - `main.ts` đã hoãn `initHome()` khi mở thẳng `#dashboard` (từ `99b4ff1`).

---

## 5. Lộ Trình Vá Khuyến Nghị (Tối Đa Hiệu Quả, Rủi Ro Thấp)

| Pha | Hạng mục | Ước tính công sức | Tác động trực tiếp trên máy yếu |
| :--- | :--- | :---: | :--- |
| **Pha 1 — Quick Wins CSS & Canvas (Ưu tiên ngay)** | `LEND-P0-1` (gỡ `backdrop-filter` trên thanh cố định/overlay), `LEND-P0-2` (cache `CanvasTheme` + `canvasRect`), `LEND-P0-3` (xóa `will-change` khỏi 80 thanh sóng + sửa rò rỉ `AudioContext`), `LEND-P0-4` (bỏ 4-layer `background-attachment: local, scroll` trên `.dash-table-wrap`), `LEND-P2-1` (đổi `text-rendering: auto`) | ~1–1,5 giờ | Tăng mượt cuộn Dashboard & Mobile từ 20–30 FPS lên **55–60 FPS**, giảm đột ngột VRAM/GPU trên Android & Celeron |
| **Pha 2 — DOM, Reflow & Audio RAM (Trước đợt thu 8.053 từ)** | `LEND-P1-1` (`content-visibility: auto` + `contain` cho card/list), `LEND-P1-2` (tối ưu `autoResizeSourceInput` & `flashcard`), `LEND-P1-3` (debounce `quiz`, `dictionary-import-modal`, `p0-section`), `LEND-P1-4` (dùng chung `releaseAudioElement` + singleton `AudioContext` cho Phòng thu + thay rAF bằng `setInterval 100ms`), `LEND-P1-5` (bỏ 18 `transition: all` và bỏ animate `grid-template-columns`) | ~2 giờ | Giảm input lag gõ phím, ổn định RAM khi thu/nghe liên hoàn hàng trăm–nghìn từ trên máy 1–2 GB RAM |
| **Pha 3 — Lite Mode & Vệ Sinh Vòng Đời** | `LEND-P1-6` (phủ kín `prefers-reduced-motion`, tự `pause()` game theo `visibilitychange`, triển khai `body.lite-mode`), `LEND-P1-7` (giới hạn RAM `batchQueue`), `LEND-P2-2` (cap DOM `#chatMessages`), `LEND-P2-3` (đối xứng `dispose` cho `kwic-tab`/`quiz`/`contribute`), `LEND-P2-4` & `LEND-P2-5` | ~1,5–2 giờ | Tự động hóa chế độ siêu nhẹ cho máy yếu nhất, 0 phình DOM/RAM trong phiên sử dụng kéo dài |
