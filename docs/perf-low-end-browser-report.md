# Báo Cáo Kiểm Thử Hiệu Năng Thực Tế Trên Cấu Hình Máy Rất Yếu (Low-End Hardware Benchmark)

- **Người thực hiện:** Thread 7 (Read-Only Independent Audit)
- **Nhánh kiểm thử:** `review/t7-final-audit-v2` (đã đồng bộ `git merge main` tới commit `828a6c9`, bao gồm các bản tối ưu `12ebb94`, `c8fcf2b`, `0c60fb3`, `99b4ff1`, `212db4c`, `6dd4983`, `828a6c9`)
- **Môi trường chạy thực tế:** `npm run build` (`tsc && vite build`, 96 modules, `11.76s`) → `vite preview --host 127.0.0.1 --port 4179` → Playwright Chromium headless + Chrome DevTools Protocol (CDP)
- **Thời điểm đo:** Thực thi fresh hoàn toàn trong worktree độc lập, tắt sạch server preview sau khi đo xong.
- **Mục tiêu đánh giá:** Kiểm chứng khả năng vận hành mượt của **tất cả 7 trang / khu vực** trên thiết bị rất yếu (điện thoại Android RAM 1–2 GB / CPU yếu / mạng 3G chậm, và máy tính trường học Intel Celeron 4 GB RAM).

---

## 1. Cấu Hình 3 Hồ Sơ Phần Cứng & Phương Pháp Đo

| Hồ sơ | Tên mô phỏng | Khung hình | CPU Throttle (CDP) | Mạng (CDP) | Mục đích |
|---|---|---|---|---|---|
| **Hồ sơ 1 (`1×`)** | Baseline Desktop | `1280×720` | `1×` (không giới hạn) | Local preview | Mốc chuẩn so sánh |
| **Hồ sơ 2 (`4×`)** | Máy tính yếu trường học (Celeron 4 GB) | `1280×720` | `4×` (`Emulation.setCPUThrottlingRate: 4`) | Local preview | Kiểm tra nghẽn CPU desktop yếu |
| **Hồ sơ 3 (`6×` + Fast 3G)** | Điện thoại Android giá rẻ (1–2 GB RAM) | `390×844` | `6×` (`Emulation.setCPUThrottlingRate: 6`) | Fast 3G (`1.6 Mbps` ↓ / `750 kbps` ↑ / `RTT 150 ms`) | Kiểm tra trải nghiệm mobile siêu yếu |
| **Bổ sung (`6×` + Slow 3G)** | Mobile 3G yếu vùng cao (Home cold load) | `390×844` | `6×` | Slow 3G (`400 kbps` ↓ / `400 kbps` ↑ / `RTT 400 ms`) | Kiểm tra tốc độ mở trang đầu tiên |

### Kích thước gói build production (`npm run build`)
- `dist/assets/main-DS3JH2a_.js`: `173.36 kB` (`52.64 kB` gzip)
- `dist/assets/dashboard-Di5aD9Vt.js`: `207.57 kB` (`59.07 kB` gzip)
- `dist/assets/games-DSNXR60K.js`: `127.33 kB` (`31.32 kB` gzip)
- `dist/assets/offline-indicator-CiSdCNM-.js`: `91.59 kB` (`31.53 kB` gzip)
- Dữ liệu tĩnh chính: `words.json` (`69.1 KB` tx / `149.1 KB` dec), `phrases.json` (`25.5 KB` tx / `57.5 KB` dec), `audio-pack.index.json` (`57.2 KB` tx / `86.2 KB` dec), `quiz.json` (`107.4 KB` tx / `646.8 KB` dec), `chat.json` (`88.0 KB` dec), và bộ Dashboard offline (`tudien.json` `2,544.8 KB` dec, `kwic.json` `1,683.8 KB` dec, `p0-qa.json` `824.6 KB` dec).

---

## 2. Xác Nhận Các Cải Tiến Đã Đạt Hiệu Quả Từ `main` (`828a6c9`)

Trước khi đi vào nút thắt còn tồn đọng, phép đo thực tế xác nhận **5 cải tiến lớn đã hoạt động đúng trên cả 3 cấu hình**:
1. **0 lỗi toàn bộ hệ thống:** `0 console.error`, `0 pageerror`, `0 failed network request` và **`0 duplicate HTTP request`** (đã hết hoàn toàn lỗi gọi đúp `dict-manifest.json`) trên tất cả 7 khu vực × 3 hồ sơ.
2. **Đóng băng rò rỉ tài liệu SVG ở Dashboard (`0c60fb3`):** Số `Documents` CDP của Dashboard giảm mạnh từ **`430` xuống còn `31`** (khi mở trang) / `58` (sau khi mở đủ các tab và modal).
3. **Dashboard không còn bị Onboarding che phủ & không tải thừa Home (`99b4ff1`):** `onboardingShownOnDashboard = false`, trang `/#dashboard` chỉ cần `15 requests` (`328.7 KB` transfer) và tiêu thụ vỏn vẹn **`2.06 MB` JS Heap** lúc vừa tải xong.
4. **An toàn RAM cho máy 1–2 GB:** Đỉnh `JSHeapUsedSize` trên toàn web chỉ dao động **`2.01 MB` (Games) – `16.03 MB` (Quiz)**, không có nguy cơ tràn RAM (OOM) khi duyệt thông thường.
5. **Trò chơi (`/games.html`) cực mượt trên máy siêu yếu:** Cả 4 mini-game giữ ổn định **`59.1–60.0 FPS` với `0 jank frames`** ngay cả ở `6× CPU + Fast 3G (390×844)`, và `0` rò rỉ RAM/DOM sau khi thoát cả 4 game.

---

## 3. Bảng Tổng Hợp So Sánh Chỉ Số Toàn Bộ 7 Khu Vực (`1×` vs `4×` vs `6×`)

### 3.1. Chỉ số tải trang & tài nguyên (`Load`, `FCP`, `LCP`, `DCL`, `TBT`, `Max LT`, `Transfer`, `Heap`, `DOM`, `Listeners`)

| Khu vực | Hồ sơ | FCP (ms) | LCP (ms) | DCL (ms) | Load (ms) | Load TBT (ms) | Max LT (ms) | Reqs / Dup | Transfer / Decoded (KB) | JS Heap (MB) | DOM Nodes | Event Listeners | Console / Page / Net Err |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **1. Home (`/#home`)** | `1×` | 132 | 340 | 152.2 | 304.4 | 356 | 326 | 15 / 0 | 411.0 / 786.9 | 12.29 | 2,597 | 134 | 0 / 0 / 0 |
| **1. Home (`/#home`)** | `4×` | 420 | 1,808 | 717.7 | 1,793.8 | **2,544** | **1,559** | 15 / 0 | 313.7* / 779.6 | 12.88 | 2,597 | 134 | 0 / 0 / 0 |
| **1. Home (`/#home`)** | `6×` + Fast 3G | 1,464 | 2,436 | 1,792.2 | 2,683.2 | **3,485** | **2,586** | 15 / 0 | 408.3 / 779.6 | 12.60 | 2,452 | 132 | 0 / 0 / 0 |
| **1b. Home (Slow 3G)** | `6×` + Slow 3G | **2,500** | **5,652** | 4,774.9 | 6,820.5 | **2,869** | **1,742** | 15 / 0 | 408.3 / 779.6 | 11.28 | 1,488 | 107 | 0 / 0 / 0 |
| **2. Trắc nghiệm (`/#quiz`)** | `1×` | 136 | 312 | 158.3 | 207.3 | 274 | 324 | 19 / 0 | 529.3 / 1,479.0 | 14.76 | 2,704 | 239 | 0 / 0 / 0 |
| **2. Trắc nghiệm (`/#quiz`)** | `4×` | 328 | 1,100 | 517.1 | 703.5 | **2,066** | **1,733** | 19 / 0 | 327.3* / 1,479.0 | 16.03 | 2,704 | 239 | 0 / 0 / 0 |
| **2. Trắc nghiệm (`/#quiz`)** | `6×` + Fast 3G | 1,180 | 2,716 | 1,589.4 | 2,249.4 | **4,057** | **3,167** | 19 / 0 | 421.9 / 1,479.0 | 14.16 | 2,706 | 239 | 0 / 0 / 0 |
| **3. Flashcard (trong `/#quiz`)** | `1×` | *(dùng chung Quiz)* | — | — | — | 0 (flip) | 0 (flip) | — | — | 14.56 | 2,355 | 159 | 0 / 0 / 0 |
| **3. Flashcard (trong `/#quiz`)** | `4×` | — | — | — | — | 23 (flip) | 73 (flip) | — | — | 15.83 | 2,355 | 159 | 0 / 0 / 0 |
| **3. Flashcard (trong `/#quiz`)** | `6×` + Fast 3G | — | — | — | — | 42 (flip) | 75 (flip) | — | — | 13.94 | 2,356 | 159 | 0 / 0 / 0 |
| **4. Trò chơi (`/games.html`)** | `1×` | 176 | 176 | 77.7 | 188.1 | **0** | **0** | 13 / 0 | 325.2 / 624.3 | 2.48† | 700† | 35† | 0 / 0 / 0 |
| **4. Trò chơi (`/games.html`)** | `4×` | 652 | 652 | 148.9 | 654.4 | 186 | 161 | 13 / 0 | 229.8* / 624.3 | 2.46† | 700† | 35† | 0 / 0 / 0 |
| **4. Trò chơi (`/games.html`)** | `6×` + Fast 3G | 1,560 | 1,560 | 1,081.4 | 1,970.9 | 197 | 125 | 13 / 0 | 325.2 / 624.3 | 2.46† | 700† | 35† | 0 / 0 / 0 |
| **5. Chatbot (widget nổi)** | `1×` | *(lazy trên Home)* | — | — | 751.2 (open) | 0 (open) | 0 (open) | +4 / 0 | +0* / 125.4 | 9.72‡ | 1,592‡ | 120‡ | 0 / 0 / 0 |
| **5. Chatbot (widget nổi)** | `4×` | — | — | — | 1,073.1 (open) | 0 (open) | 0 (open) | +4 / 0 | +0* / 125.4 | 9.72‡ | 1,592‡ | 120‡ | 0 / 0 / 0 |
| **5. Chatbot (widget nổi)** | `6×` + Fast 3G | — | — | — | 1,633.5 (open) | 148 (open) | 198 (open) | +4 / 0 | +0* / 125.4 | 9.70‡ | 1,587‡ | 120‡ | 0 / 0 / 0 |
| **6. Đóng góp (`/#contribute`)** | `1×` | 148 | 304 | 164.5 | 208.6 | 290 | 340 | 19 / 0 | 424.1 / 836.9 | 13.05 | 2,088 | 191 | 0 / 0 / 0 |
| **6. Đóng góp (`/#contribute`)** | `4×` | 240 | 960 | 399.0 | 584.9 | **1,914** | **1,674** | 19 / 0 | 329.5* / 836.9 | 13.58 | 2,088 | 191 | 0 / 0 / 0 |
| **6. Đóng góp (`/#contribute`)** | `6×` + Fast 3G | 1,208 | 1,688 | 1,516.8 | 2,280.5 | **1,168** | **751** | 19 / 0 | 424.1 / 836.9 | 13.72 | 2,089 | 191 | 0 / 0 / 0 |
| **7. Dashboard (`/#dashboard`)** | `1×` | 116 | 356 | 133.7 | 216.8 | 42 | 92 | 15 / 0 | 328.7 / 755.8 | 2.06 → 11.43 | 2,480 → **6,530** | 153 → **520** | 0 / 0 / 0 |
| **7. Dashboard (`/#dashboard`)** | `4×` | 428 | 1,864 | 722.2 | 848.3 | 1,078 | 630 | 15 / 0 | 328.7 / 755.8 | 2.10 → 9.95 | 2,480 → **6,530** | 153 → **520** | 0 / 0 / 0 |
| **7. Dashboard (`/#dashboard`)** | `6×` + Fast 3G | 1,100 | 1,652 | 1,376.0 | 2,707.4 | 906 | 509 | 15 / 0 | 328.7 / 755.8 | 2.06 → 11.51 | 2,480 → **6,530** | 153 → **520** | 0 / 0 / 0 |

> **Chú thích:**
> - `(*)` Một số tài nguyên JSON trả `transferSize = 0` trong `PerformanceResourceTiming` khi được Service Worker phục vụ từ cache cục bộ hoặc thiếu header `Timing-Allow-Origin`; giá trị `decodedKB` phản ánh chính xác kích thước payload thật.
> - `(†)` Số liệu sau khi chơi qua cả 4 mini-game, thoát ra menu và ép `HeapProfiler.collectGarbage()` × 2 (`cdpAfterExitGC`).
> - `(‡)` Số liệu sau vòng lặp đóng/mở Chatbot 10 lần liên tiếp và ép `HeapProfiler.collectGarbage()` × 2.

---

### 3.2. Chi Tiết Độ Trễ Tương Tác (`INP / Interaction Latency`, `FPS`, `Stress Leak`) Theo Từng Trang

#### 1) Trang Chủ (`/#home`)
| Thao tác đo | `1×` Desktop | `4×` School PC | `6×` Android + Fast 3G | Ghi chú |
|---|---:|---:|---:|---|
| Dịch lạnh 1 (`"xin chào"` → `kôh`) | `643.4 ms` (0 LT) | `979.2 ms` (0 LT) | `1,257.6 ms` (0 LT) | `getCorpusIndex()` đã warmup trong lúc tải trang |
| Dịch lạnh 2 (`"tôi đi ăn cơm ở nhà"` → `tôi lám ka hme ở hngêi`) | `507.4 ms` (0 LT) | `822.1 ms` (MaxLT `119 ms`) | `990.6 ms` (MaxLT `77 ms`) | Ổn định |
| Dịch ấm (`"nhà ở rừng"` → `hngêi ở kong`) | `13.1 ms` (0 LT) | `79.5 ms` (0 LT) | `121.7 ms` (0 LT) | Rất nhanh |
| Gõ phím liên tục (avg / max mỗi ký tự) | `39.3 / 50.2 ms` | `63.9 / 81.9 ms` | **`129.0 / 217.2 ms`** | Có gai nhẹ trên 6× khi render autocomplete |
| Đổi hướng dịch / Đổi Light↔Dark | `24.7 / 33.8 ms` | `72.5 / 96.9 ms` | `204.5 / 118.7 ms` | Chấp nhận được |
| **INP (`max event duration`)** | **`32 ms`** | **`80 ms`** | **`168 ms`** | Đạt chuẩn Google Good (`<= 200 ms`) |
| **Tổng TBT cả phiên Home** | `356 ms` | **`2,642 ms`** | **`3,709 ms`** | **~70% TBT đến từ 1 cú `getCorpusIndex()` đồng bộ!** |

#### 2) Ôn Tập Trắc Nghiệm (`/#quiz`) & 3) Thẻ Ghi Nhớ (Flashcard)
- Xác minh dữ liệu tải đúng: **`32 chủ đề · 2.415 câu hỏi`**, tải `quiz.json` (`646.8 KB` decoded).

| Thao tác đo | `1×` Desktop | `4×` School PC | `6×` Android + Fast 3G |
|---|---:|---:|---:|
| Mở chủ đề đầu tiên | `33.6 ms` | `255.2 ms` | `425.8 ms` |
| **Flashcard — Lật 10 thẻ liên tiếp** (avg / max) | `30.6 / 34.1 ms` | `44.2 / 65.1 ms` | `48.8 / 65.7 ms` |
| **Flashcard — FPS / Jank / MaxLT** | **`60.0 FPS`** · 0 jank · 0 LT | **`40.4 FPS`** · 2/37 jank · `73 ms` | **`35.2 FPS`** · 3/37 jank · `75 ms` |
| Bấm `Bắt đầu làm bài` | `27.3 ms` | `212.6 ms` | `161.4 ms` |
| **Quiz — Trả lời 10 câu liên tiếp** (avg / max) | `28.8 / 37.1 ms` (0 LT) | `35.8 / 86.8 ms` (`MaxLT 176 ms`) | `88.0 / 263.8 ms` (`TBT 393 ms`, `MaxLT 239 ms`) |

#### 4) Trò Chơi (`/games.html` — 4 Mini-Game)
| Mini-game | `1×` Open / FPS / Heap | `4×` Open / FPS / MaxLT | `6×` Open / FPS / MaxLT / Jank |
|---|---|---|---|
| **Game 1: Lật Thẻ Trí Nhớ** | `27.9 ms` · **60 FPS** · `2.34 MB` | `210.8 ms` · **59.1 FPS** · `137 ms` | `184.3 ms` · **60.0 FPS** · `136 ms` · **0 jank** |
| **Game 2: Mưa Từ Vựng** (Canvas) | `67.2 ms` · **60 FPS** · `3.80 MB` | `309.0 ms` · **60.0 FPS** · `253 ms` | `335.7 ms` · **59.1 FPS** · **`316 ms`** · **0 jank** |
| **Game 3: Bảo Vệ Làng** (Canvas) | `33.8 ms` · **60 FPS** · `4.18 MB` | `164.9 ms` · **59.1 FPS** · `125 ms` | `504.8 ms` · **60.0 FPS** · **`374 ms`** · **0 jank** |
| **Game 4: Nông Trại Số** | `10.7 ms` · **60 FPS** · `4.57 MB` | `66.4 ms` · **60.0 FPS** · `0 ms` | `136.9 ms` · **60.0 FPS** · `80 ms` · **0 jank** |
| **Sau thoát tất cả + 2× GC** | `2.48 MB` · `700` nodes · `35` listeners | `2.46 MB` · `700` nodes · `35` listeners | `2.46 MB` · `700` nodes · `35` listeners (**0 leak**) |

#### 5) Chatbot Widget Nổi (202 FAQ)
| Chỉ số đo | `1×` Desktop | `4×` School PC | `6×` Android + Fast 3G |
|---|---:|---:|---:|
| Mở lần đầu (lazy load JS/CSS + `chat.json` `88 KB`) | `751.2 ms` (0 LT) | `1,073.1 ms` (0 LT) | `1,633.5 ms` (`MaxLT 198 ms`) |
| Hỏi 1: `"app nay co free ko"` | `603.2 ms` (0 LT) | `891.0 ms` (0 LT) | `1,139.7 ms` (0 LT) |
| Hỏi 2: `"nhà tiếng xơ đăng là gì"` *(fallback từ điển)* | `594.9 ms` (0 LT) | `910.9 ms` (`MaxLT 81 ms`) | `1,304.3 ms` (`MaxLT 130 ms`) |
| Hỏi 3: `"dân tộc xơ đăng ở đâu"` | `579.6 ms` (0 LT) | `852.2 ms` (`MaxLT 127 ms`) | `1,180.4 ms` (**`MaxLT 364 ms`**) |
| Hỏi 4: `"làm sao cài đặt ứng dụng lên điện thoại"` | `588.1 ms` (0 LT) | `872.6 ms` (`MaxLT 234 ms`) | `1,279.8 ms` (**`MaxLT 318 ms`**) |
| Hỏi 5: `"cảm ơn trong tiếng xơ đăng nói thế nào"` | `587.6 ms` (0 LT) | `853.5 ms` (`MaxLT 110 ms`) | `1,148.6 ms` (`MaxLT 86 ms`) |
| **INP (`max event duration`)** | `40 ms` | `64 ms` | `152 ms` |
| **Stress 10 lần Đóng/Mở (2× GC)** | `9.68→9.72 MB`, `1,586→1,592` nodes, `120→120` listeners | `9.68→9.72 MB`, `1,586→1,592` nodes, `120→120` listeners | `9.68→9.70 MB`, `1,587→1,587` nodes, `120→120` listeners (**0 leak**) |

*(Lưu ý: `wallMs` ~`580–600 ms` ở 1× đã bao gồm `550 ms` chờ hiệu ứng gõ chữ trả lời có chủ đích của widget.)*

#### 6) Đóng Góp (`/#contribute`)
| Chỉ số đo | `1×` Desktop | `4×` School PC | `6×` Android + Fast 3G |
|---|---:|---:|---:|
| Tải trang (TBT / MaxLT) | `290 ms` / `340 ms` | **`1,914 ms` / `1,674 ms`** | **`1,168 ms` / `751 ms`** |
| Nhập từ + đổi tab Đơn ↔ Hàng loạt | `599.6 ms` (0 LT) | `1,520.3 ms` (`MaxLT 148 ms`) | `1,913.6 ms` (`MaxLT 255 ms`) |
| **INP (`max event duration`)** | `32 ms` | `184 ms` | **`256 ms`** *(vượt ngưỡng 200 ms)* |

#### 7) Dashboard Quản Trị (`/#dashboard` — 4 Tab + Phòng Thu + Stress 20 Lần Chuyển Tab)
| Thao tác đo | `1×` Paint / MaxLT | `4×` Paint / MaxLT | `6×` Paint / MaxLT / TBT |
|---|---|---|---|
| Tab `Đóng góp` | `14.7 ms` / `0` | `99.9 ms` / `86 ms` | `211.3 ms` / `193 ms` / `143 ms` |
| Tab `Kho từ điển` (tải `tudien.json` `2.54 MB` dec) | `52.2 ms` / `0` | `301.9 ms` / `270 ms` | `258.8 ms` / `321 ms` / `555 ms` |
| Lọc `Thiếu giọng đọc` (`7.963` mục / 200 trang) | `52.9 ms` / `0` | `301.0 ms` / `221 ms` | **`683.2 ms` / `535 ms` / `586 ms`** |
| Tìm kiếm `hngêi` | `14.0 ms` / `0` | `58.4 ms` / `0` | `71.8 ms` / `0` / `0` |
| Mở `Detail Drawer` (xác nhận chỉ 1 lớp) | `21.8 ms` / `0` | `160.9 ms` / `136 ms` | `391.1 ms` / `351 ms` / `398 ms` |
| Mở **Phòng thu giọng đọc (Audio Studio)** | `70.6 ms` / `0` | `404.0 ms` / `274 ms` | **`644.7 ms` / `426 ms` / `547 ms`** |
| Subtab `Kiểm duyệt chính tả (P0)` (`p0-qa.json` `825 KB`) | `25.2 ms` / `0` | `61.2 ms` / `0` | `68.7 ms` / `0` / `0` |
| Subtab `Đối chiếu từ mới VOV4 (KWIC)` (`kwic.json` `1.68 MB`) | `6.9 ms` / `0` | `31.3 ms` / `0` | `70.2 ms` / `0` / `0` |
| Tab `Nội dung` → Trắc nghiệm (`2.415` câu) | `46.6 ms` / `0` | `371.5 ms` / `243 ms` | `402.9 ms` / `210 ms` / `303 ms` |
| Tab `Nội dung` → Thẻ học & Trò chơi (`153` mục) | `28.4 ms` / `0` | `176.0 ms` / `0` | `358.1 ms` / `303 ms` / `258 ms` |
| Tab `Nội dung` → Hỏi đáp Chatbot (`202` mục) | `112.9 ms` / `0` | `402.9 ms` / `0` | **`705.3 ms` / `630 ms` / `606 ms`** |
| **Stress 20 lần chuyển tab liên tiếp (5 vòng × 4 tab, sau 2× GC)** | `2,814 ms` (0 LT)<br>Heap `11.22→11.43 MB`<br>**Nodes `3,305→6,530` (+3,225)**<br>**Listeners `210→520` (+310)** | `4,738 ms` (`TBT 312 ms`, `MaxLT 116 ms`)<br>Heap `9.76→9.95 MB`<br>**Nodes `3,305→6,530` (+3,225)**<br>**Listeners `210→520` (+310)** | `7,207 ms` (`TBT 1,322 ms`, `MaxLT 180 ms`)<br>Heap `11.31→11.51 MB`<br>**Nodes `3,305→6,530` (+3,225)**<br>**Listeners `210→520` (+310)** |

---

## 4. Chấm Điểm Mức Độ Chạy Được Trên Máy Siêu Yếu (Android 1–2 GB / 6× CPU / 3G)

| # | Trang / Khu vực | Xếp hạng trên máy siêu yếu | Lý do thực đo cốt lõi |
|---|---|---|---|
| 1 | **Trò chơi (`/games.html`)** | **MƯỢT** | `59.1–60.0 FPS`, `0` jank frames, RAM `2.0–4.6 MB`, `0` leak. Chỉ có gai khởi tạo `316–374 ms` khi mở Game 2/3. |
| 2 | **Chatbot (widget nổi)** | **CHẤP NHẬN ĐƯỢC** | Tải lười nhẹ (`88 KB`), `INP 152 ms`, `0` memory/DOM leak sau 10 chu kỳ. Có 2 truy vấn gặp Long Task `318–364 ms` ở 6× CPU. |
| 3 | **Thẻ ghi nhớ (Flashcard)** | **CHẤP NHẬN ĐƯỢC** | Lật thẻ nhanh (`48.8 ms` avg, `MaxLT 75 ms`), nhưng FPS tụt xuống `35.2 FPS` (`3/37` jank) ở 6× CPU. |
| 4 | **Đóng góp (`/#contribute`)** | **GIẬT CỤC BỘ** | Bị kéo tải thừa toàn bộ Home + chạy `getCorpusIndex()` gây `TBT 1,168–1,914 ms` & `INP 256 ms` dù bản thân form rất nhẹ. |
| 5 | **Trang Chủ (`/#home`)** | **GIẬT CỤC BỘ** | Sau khi ấm chạy rất mượt (dịch ấm `121.7 ms`, `INP 168 ms`), **nhưng lúc vừa mở bị treo main thread `1.56s` (4×) đến `2.59s` (6×)** do `getCorpusIndex()` chạy đồng bộ; trên Slow 3G LCP đạt `5.65s`. |
| 6 | **Ôn tập Trắc nghiệm (`/#quiz`)** | **GIẬT CỤC BỘ** | Bị treo tới **`3.17 giây` (`TBT 4,057 ms`)** ở 6× CPU vì `initHome()` vẫn chạy ngầm trên `/#quiz`; trả lời câu cuối giật `263.8 ms`. |
| 7 | **Dashboard Quản trị (`/#dashboard`)** | **GIẬT CỤC BỘ** *(có rò rỉ DOM ở KWIC)* | Mở trang ban đầu rất nhẹ (`2.06 MB` Heap), lọc/tìm kiếm dùng tốt trên desktop/4×; nhưng ở 6× mobile có các tác vụ `426–630 ms` (`contentChat`, `filterMissingAudio`, `audioStudio`) và **rò rỉ thật `+645` detached DOM nodes + `+62` listeners mỗi lần quay lại tab `Từ điển` khi đang mở subtab KWIC mà không bấm phím**. |

---

## 5. Danh Sách Nút Thắt Cổ Chai Thực Đo (Xếp Hạng P0 / P1 / P2 + `file:line`)

### P0 — Cần ưu tiên tối ưu ngay để máy siêu yếu hết đơ lúc mở trang

#### **P0-1. `getCorpusIndex()` chạy đồng bộ trên Main Thread gây đơ `1,56s–3,17s`, và bị gọi oan trên cả `/#quiz` lẫn `/#contribute`**
- **Vị trí mã nguồn:**
  - `src/main.ts:327-329` — `if (initialRoute !== 'dashboard') { void ensureHomeInitialized(epoch).catch(() => {}); }`
  - `src/features/home/home.ts:340-358` — `scheduleIdleTranslatorWarmup()` gọi đồng bộ `getCorpusIndex(entries)` qua `requestIdleCallback(runWarmup, { timeout: 2500 })`.
  - `src/services/translation/corpus-index.ts:73-112` và toàn bộ hàm dựng index (`buildAlignmentModel`, `buildLanguageModel`, n-gram tables) chạy 1 mạch trên Main Thread.
- **Bằng chứng thực đo:**
  - Trên `/#quiz` (`6×` CPU): `TBT = 4,057 ms`, **`Max Long Task = 3,167 ms`**; tải thừa `words.json` (`69.1 KB`), `phrases.json` (`25.5 KB`), `audio-pack.index.json` (`57.2 KB`) = **~152 KB dữ liệu không dùng tới**.
  - Trên `/#contribute`: `MaxLT = 1,674 ms` (`4×`) và `751 ms` (`6×`), cũng tải thừa ~152 KB của Home.
  - Trên `/#home`: `MaxLT = 1,559 ms` (`4×`), **`2,586 ms` (`6×` Fast 3G)**, `1,742 ms` (`6×` Slow 3G). Trong lúc `getCorpusIndex()` chạy, toàn bộ chạm/cuộn/gõ phím của người dùng bị đóng băng hơn 2,5 giây.
- **Khuyến nghị xử lý:**
  1. Đổi ngay `src/main.ts:327` từ `if (initialRoute !== 'dashboard')` thành **`if (initialRoute === 'home')`** (router ở `src/main.ts:296-299` đã tự gọi `ensureHomeInitialized(epoch)` khi người dùng chuyển về Home). Một dòng sửa này sẽ **cắt ngay ~152 KB tải mạng và xóa sạch cú treo `1,67–3,17 giây`** cho cả `/#quiz` và `/#contribute`.
  2. Chuyển việc dựng `getCorpusIndex()` sang **Web Worker** (tận dụng kiến trúc worker sẵn có của `src/services/search-client.service.ts`) hoặc chia nhỏ vòng lặp xây bảng phrase/alignment theo batch `10–15 ms` (`setTimeout(0)` / `scheduler.yield()`) để không bao giờ khóa Main Thread quá `50 ms` trên điện thoại yếu.

---

### P1 — Ảnh hưởng trực tiếp phiên làm việc dài trên máy ít RAM & trải nghiệm thao tác

#### **P1-1. Rò rỉ DOM + EventListener thật tại Dashboard → `Từ điển → Đối chiếu từ mới VOV4 (KWIC)`**
- **Vị trí mã nguồn:**
  - `src/features/dashboard/tabs/kwic-tab.ts:48, 656-683` — gắn `document.addEventListener('keydown', onKeyDown)` nhưng **không đăng ký `ctx.registerViewCleanup(...)`**.
  - `src/features/dashboard/tabs/tudien-tab.ts:2199, 2248` — mỗi lần chuyển sang tab `Từ điển`, `renderTuDienTab()` tạo một phần tử `subtabHost` hoàn toàn mới rồi truyền vào `renderKwicSection(subtabHost, ctx)`, nên `WeakMap` `activeKeyListeners.get(container)` không bao giờ trùng container cũ để gỡ listener.
- **Bằng chứng thực đo:**
  - Trong bài stress test chuyển tab 20 lần (5 vòng quay lại tab `Từ điển` đang ở subtab `kwic`) và chạy **2× `HeapProfiler.collectGarbage()`**:
    - `domElements` đang gắn trên trang: không đổi (`1,358 → 1,358`).
    - **CDP `Nodes` tăng cố định `3,305 → 6,530` (`+3,225` = đúng `645` detached DOM nodes/lượt)** và **`JSEventListeners` tăng `210 → 520` (`+310` = đúng `62` listeners/lượt)** — lặp lại khớp từng số nguyên trên cả 3 cấu hình `1×`, `4×`, `6×`!
  - Vì listener chỉ tự gỡ nếu có sự kiện `keydown` (`kwic-tab.ts:657-661`), trên **điện thoại cảm ứng** hoặc khi thao tác chuột thuần túy, toàn bộ cây DOM KWIC cũ bị giữ chết trong RAM sau mỗi lần chuyển tab.
- **Khuyến nghị xử lý:** Đăng ký cleanup ngay sau `kwic-tab.ts:683`:
  ```ts
  ctx.registerViewCleanup(() => {
      document.removeEventListener('keydown', onKeyDown);
      activeKeyListeners.delete(container);
  });
  ```

#### **P1-2. Render bảng & lọc cục bộ Dashboard nặng trên Mobile `6×` CPU (`426–630 ms` Long Tasks)**
- **Vị trí mã nguồn:**
  - `src/features/dashboard/tabs/content-tab.ts:50, 947-1058` (`renderChatPane` dựng 30 hàng bảng + card responsive + nút Sửa/Xóa đồng bộ → `705.3 ms` paint / **`630 ms` MaxLT** ở `6×` CPU).
  - `src/features/dashboard/tabs/tudien-tab.ts:1456-1680, 1682-1714` (`filterMissingAudio` quét đồng bộ 9.205 dòng rồi dựng 40 hàng × ~6 nút/listener + checkbox → `683.2 ms` paint / **`535 ms` MaxLT** ở `6×` CPU).
  - `src/features/dashboard/tabs/tudien-tab.ts:1008-1071` & `src/features/dashboard/tabs/audio-studio-section.ts:102-120` (mở Phòng thu gọi lại `filterLocalMissingRows()` + `dedupeMissing()` đồng bộ → `644.7 ms` paint / **`426 ms` MaxLT** ở `6×` CPU).
- **Khuyến nghị xử lý:**
  1. Giảm `PAGE_SIZE` xuống `15–20` trên màn hình hẹp (`<= 640px`) thay vì dựng 30–40 card bảng một lúc.
  2. Chuyển sang **event delegation** trên `<tbody>` thay vì gắn 5–7 closure listener riêng cho từng `<tr>`.
  3. Áp dụng CSS `content-visibility: auto; contain-intrinsic-size: auto 72px;` cho hàng bảng / card mobile, và tận dụng chỉ mục sẵn cho bộ lọc `MISSING_AUDIO` thay vì duyệt lại toàn bộ 9.205 dòng khi mở Phòng thu.

#### **P1-3. Quiz & Flashcard: Payload `quiz.json` lớn (`646.8 KB` dec) + giật nhẹ ở `6×` CPU**
- **Vị trí mã nguồn:** `public/data/quiz.json` (`646.8 KB` decoded tải một lần cho đủ 32 chủ đề), `src/features/quiz/` (lật thẻ 3D + render màn hình kết quả câu 10).
- **Bằng chứng thực đo:**
  - Flashcard tụt từ `60.0 FPS` (`1×`) → `40.4 FPS` (`4×`) → **`35.2 FPS` (`6×`, 3/37 jank frames)**.
  - Quiz trên `6×`: bấm câu cuối cùng tốn **`263.8 ms`** (`MaxLT 239 ms`, tổng `TBT 393 ms`).
- **Khuyến nghị xử lý:** Giảm hiệu ứng bóng/blur khi lật thẻ trên mobile (`prefers-reduced-motion` hoặc tối giản shadow); về dài hạn có thể tách `quiz.json` theo cụm chủ đề để giảm parse JSON ban đầu trên máy 1 GB RAM.

---

### P2 — Tối ưu đánh bóng thêm (không chặn vận hành)

#### **P2-1. Chatbot FAQ matching gây Long Task `318–364 ms` ở `6×` CPU**
- **Vị trí mã nguồn:** `src/services/faq.service.ts:473-496` (`computeFaqFingerprint(faqs)` băm lại toàn bộ chuỗi của 202 cặp hỏi–đáp mỗi lần gọi `searchFaqMatches`) và `src/services/faq.service.ts:634-809` (quét tuyến tính 202 tài liệu kết hợp `isFuzzyTokenMatch` Levenshtein + `diceSimilarity` 3-gram).
- **Bằng chứng thực đo:** Truy vấn `"dân tộc xơ đăng ở đâu"` gây `MaxLT = 364 ms`, `"làm sao cài đặt ứng dụng lên điện thoại"` gây `MaxLT = 318 ms` trên `6×` CPU.
- **Khuyến nghị xử lý:** Cache `FaqCorpusIndex` theo reference bất biến hoặc phiên bản dữ liệu (tránh hash lại 88 KB văn bản ở mỗi câu hỏi), và dùng inverted token map để bỏ qua sớm các tài liệu không chung token/concept trước khi tính fuzzy/3-gram.

#### **P2-2. Gai khởi tạo `316–374 ms` khi mở Game 2 & Game 3 trên `6×` CPU**
- **Vị trí mã nguồn:** `src/features/games/game2-catcher.ts:64-112`, `src/features/games/game3-shooter.ts:73-119`, `src/features/games/game-data.ts`.
- **Bằng chứng thực đo:** Mở `game2` (`335.7 ms`, `MaxLT 316 ms`) và `game3` (`504.8 ms`, `MaxLT 374 ms`) trên `6×` CPU; **nhưng ngay sau khi mở cả 2 game đều chạy mượt `59.1–60.0 FPS`, `0` jank frames**.
- **Khuyến nghị xử lý:** Trì hoãn khởi chạy frame render đầu tiên của Canvas sang `requestAnimationFrame` kế tiếp sau khi hoàn tất dựng DOM khung game.

#### **P2-3. UX Home: Danh sách gợi ý `#suggestions` che nút `Dịch` khi gõ từ ngắn**
- **Vị trí quan sát:** Trang `/#home` khi gõ `"xin chào"`, dropdown `<ul id="suggestions">` (`#suggestion-opt-0`) nổi phủ đè lên `<button type="submit" class="search-button translator-submit-btn">`, chặn thao tác bấm trực tiếp nút `Dịch` nếu người dùng không bấm `Enter` hoặc chọn gợi ý. Độ trễ gõ trên `6×` CPU đạt `129.0 ms` trung bình / `217.2 ms` max.
- **Khuyến nghị xử lý:** Định vị `#suggestions` chỉ bám ngay dưới vùng nhập liệu `#word` (không phủ sang khu vực nút `Dịch`) hoặc ẩn gợi ý ngay khi con trỏ hướng vào thanh action; tăng `SUGGESTIONS_DEBOUNCE_MS` (`src/features/home/home.ts:47`) từ `70 ms` lên `120–150 ms` trên thiết bị chạm/màn hình nhỏ để giảm áp lực gõ nhanh ở CPU yếu.

---

## 6. Kết Luận & Lộ Trình Tối Ưu Khuyến Nghị (Tỷ Lệ Tác Động / Công Sức Cao Nhất)

1. **Tác động cực lớn, sửa trong 5 phút:**
   - Sửa `src/main.ts:327` (`if (initialRoute === 'home')`) → xóa ngay **~152 KB tải thừa** và **cú đơ `1,67–3,17 giây`** trên `/#quiz` và `/#contribute`.
   - Thêm `ctx.registerViewCleanup(...)` vào `src/features/dashboard/tabs/kwic-tab.ts:683` → chấm dứt hoàn toàn **rò rỉ `+645` DOM nodes + `+62` listeners/lượt** ở Dashboard.
2. **Tác động lớn nhất cho Home trên Android 1–2 GB / 3G:**
   - Đưa `getCorpusIndex()` (`src/features/home/home.ts:345`, `src/services/translation/corpus-index.ts`) sang Web Worker hoặc chunk bất đồng bộ → kéo TBT Home ở `6×` CPU từ **`3,485 ms` xuống dưới `500 ms`**.
3. **Tác động tốt cho đợt thu âm 8.053 mục từ trên máy yếu:**
   - Giảm `PAGE_SIZE` bảng Dashboard trên mobile xuống `15–20` + dùng event delegation trên `<tbody>` + tối ưu `filterLocalMissingRows()` cho Phòng thu.
4. **Đánh bóng bổ sung:** Cache fingerprint ở `faq.service.ts` + tăng debounce gợi ý Home lên `120–150 ms` và tránh `#suggestions` che nút `Dịch`.
