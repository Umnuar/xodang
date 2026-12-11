# Kiểm toán Chuyên sâu Hiệu năng Core (JS Bundle, RAM/Heap, Main-Thread CPU, Sync & SW) cho Thiết bị Rất Yếu

- **Nhánh / Nền kiểm toán:** `feat/t1-translator-v2` đồng bộ `main` tại commit `828a6c9` (đã tích hợp `12ebb94`, `c8fcf2b`, `0c60fb3`, `99b4ff1`, `828a6c9`).
- **Phạm vi:** Read-only audit dựa trên mã nguồn thực tế, bản build thật `npm run build` (`vite v6.4.3`), và đo đạc thực tế `node --expose-gc` (`process.memoryUsage()` + `performance.now()`) trên toàn bộ bộ dữ liệu thật (`9.205` mục từ điển, `2.415` câu quiz, `202` FAQ, `153` thẻ game, `1.264` tệp audio hiện tại và kịch bản mở rộng `8.053` bản thu âm).
- **Đối tượng mục tiêu:** Điện thoại Android 1–2 GB RAM (CPU 1–4 nhân yếu ~6× chậm hơn V8 desktop, giới hạn heap/renderer Android LMK ~150–250 MB, bộ nhớ trong 16–32 GB eMMC chậm), máy tính trường học Intel Celeron 4 GB RAM, mạng 3G yếu (~400–750 Kbps, RTT 300–600 ms) hoặc ngoại tuyến hoàn toàn.

---

## Tóm tắt Điều hành (Executive Verdict)

Ứng dụng hiện đã có nền tảng kiến trúc tốt (zero-dependency framework, đã có `search.worker.ts`, IndexedDB `dictionary-store`, lazy-load các route `contribute`/`quiz`/`dashboard`/`chat`, Service Worker Range audio). Tuy nhiên, **khi chạy trên máy Android 1–2 GB RAM hoặc Intel Celeron 4 GB RAM với kho đầy đủ 9.205 mục (và sắp tới 8.053 bản thu âm)**, vẫn tồn tại **4 điểm nghẽn chí mạng (P0)** có thể gây **đóng băng UI 5–8 giây (ANR)**, **tràn RAM / tab crash (OOM)**, hoặc **hết hạn mức lưu trữ (`QuotaExceededError`)**:

1. **P0-1 — `getCorpusIndex()` chạy đồng bộ trên Main Thread (~1,38 giây desktop ≈ ~8,3 giây trên máy yếu 6×) + đỉnh RAM 87,1 MB / giữ thường trực 46,6 MB:** Được kích hoạt tự động sau 2,5 giây mở trang Home qua `requestIdleCallback(..., { timeout: 2500 })` (`src/features/home/home.ts:351-358`) mà **không kiểm tra `deviceMemory`/`hardwareConcurrency`** và **không chạy trong Web Worker**. Dù người dùng chỉ mở trang để tra 1 từ đơn, tab vẫn bị đóng băng nhiều giây và ngốn thêm ~46,6 MB RAM thường trực.
2. **P0-2 — `supabase.service.ts` nguyên khối (31,78 KB minified) + `snapshot-fallback.ts` (14,09 KB) bị nhồi vào chunk eager dùng chung (`offline-indicator-*.js`, 89,44 KB raw / 30,75 KB gzip):** Mọi người dùng vào Trang chủ hay Trò chơi đều phải tải & parse toàn bộ ~25 KB mã quản trị/kiểm duyệt/upload admin của Dashboard và 14 KB snapshot dự phòng không cần thiết.
3. **P0-3 — Kiến trúc lưu trữ & tải gói Audio `audio-pack.bin` không an toàn khi mở rộng lên 8.053 tệp:** `executeOfflineAudioDownload()` (`src/services/offline-sync.service.ts:544`) đọc toàn bộ `audio-pack.bin` vào **1 `ArrayBuffer` liền khối trong RAM** (hiện 8,42 MB cho 1.264 tệp → **~54–108 MB peak RAM** ở 8.053 tệp, dễ crash OOM Android 1–2 GB RAM), đồng thời lưu `AUDIO_PACK_HASHES` đồng bộ trong `localStorage` (~420–550 KB JSON ở 8.053 tệp) và tổng dung lượng Cache + Whisper WASM + IndexedDB dễ vượt ngưỡng quota 60–100 MB trên máy 16–32 GB.
4. **P0-4 — Tổng đỉnh RAM đa tab & trùng lặp dữ liệu trong RAM (~80 MB thuần dữ liệu JS, ~217 MB RSS Node ≈ ~220–320 MB Chromium Renderer):** Không có cơ chế giải phóng bộ nhớ khi rời tab (`CorpusIndex` 46,6 MB + `DictionaryIndex` nhân đôi Main/Worker ~16 MB + `sheets.service.ts:50` `memoryCache` giữ bản sao `string[][]` song song với `quiz.ts`/`faq.service.ts` + `dashboard-data.service.ts:33` giữ `tudien.json`/`kwic.json`/`p0-qa.json` vĩnh viễn).

---

## 1. Phân tích Bundle & Code Splitting (`dist/` và `public/data/`)

### 1.1. Bảng kích thước Raw & Gzip toàn bộ tài sản cốt lõi trong `dist/`

*(Đo trực tiếp sau `npm run build` sạch ở `828a6c9`; đơn vị KB = 1.024 bytes, gzip level 9)*

| Tệp trong `dist/` | Vai trò & Trạng thái tải | Raw (KB) | Gzip (KB) |
| :--- | :--- | ---: | ---: |
| `assets/main-DS3JH2a_.js` | **Eager** (`index.html`) — `home.ts`, translation engine, AI/STT client, HTML templates | 169,29 | 51,27 |
| `assets/offline-indicator-CiSdCNM-.js` | **Eager (`modulepreload`)** — chunk dùng chung bị nhồi `supabase.service.ts` + `snapshot-fallback.ts` + `sheets`/`dictionary`/`icons` | 89,44 | 30,75 |
| `assets/main-BnpQ9JEa.css` | **Eager** (`index.html`) — CSS toàn trang chủ + onboarding + modal | 54,58 | 9,75 |
| `index.html` | **Eager** — chứa 5 khối JSON-LD (~7 KB) + app shell | 13,64 | 3,62 |
| `theme-init.js` | **Eager (render-blocking `<script>`)** — khôi phục dark mode | 1,12 | 0,42 |
| `fonts/be-vietnam-pro/be-vietnam-pro-{400..700}.woff2` | **Eager/Precache** — 4 font weights (37,17 + 39,29 + 39,52 + 40,25 KB) | 156,23 | 156,20 |
| `fonts/be-vietnam-pro/be-vietnam-pro.css` | **Eager (render-blocking `<link>`)** | 1,38 | 0,26 |
| `assets/search.worker-28jaqg0y.js` | **Worker** — khởi tạo ngay khi `applyLoadedCorpus()` gọi `setSearchCorpus()` | 7,21 | 2,67 |
| `service-worker.js` | **Post-load** (`window.load`) | 5,65 | 2,08 |
| `assets/dashboard-Di5aD9Vt.js` + `dashboard-DsLCetdQ.js` | **Lazy** (`#dashboard`) | 202,95 | 57,75 |
| `assets/dashboard-NP6vUBmw.css` | **Lazy** (`#dashboard`) | 56,20 | 9,10 |
| `assets/games-DSNXR60K.js` | **Standalone Eager** (`games.html`) — gộp cả 4 game + leaderboard + certificate | 124,35 | 30,38 |
| `assets/games-9puF9VmB.css` | **Standalone Eager** (`games.html`) | 41,97 | 7,60 |
| `games.html` | **Standalone Eager** | 2,10 | 0,95 |
| `assets/contribute-QoXDpnrW.js` + `contribute-CrX2pQt_.js` | **Lazy** (`#contribute`) | 41,79 | 10,90 |
| `assets/contribute-BEAuf-Mn.css` | **Lazy** (`#contribute`) | 12,08 | 2,38 |
| `assets/quiz-DzuZjEKo.js` + `quiz-WsxrUCat.js` | **Lazy** (`#quiz`) | 36,61 | 9,95 |
| `assets/quiz-CFyt09bD.css` | **Lazy** (`#quiz`) | 15,97 | 2,70 |
| `assets/chat-B_OJ3TX_.js` + `chat-CAxJeXl7.js` | **Lazy** (click nút chat) | 28,32 | 10,35 |
| `assets/chat-CsKdIlSz.css` | **Lazy** (click nút chat) | 9,13 | 2,26 |
| `assets/whisper-stt.service-DVtjvPj5.js` + `whisper-stt.worker-CgAxO74k.js` | **Lazy** (khi dùng WASM STT) | 8,85 | 3,68 |
| `assets/recorder-B4iBuEjI.js` | **Lazy** (khi mở ghi âm) | 3,38 | 1,34 |
| `offline.html` + `offline.js` | **Precache SW** | 26,20 | 6,41 |
| `audio-pack.bin` + `audio-pack.index.json` | **On-demand** (gói 1.264 tệp audio offline hiện tại) | 8.510,16 | 7.643,68 |
| `dist/audio/*` (1.264 tệp `.webm` rời) | **On-demand** (8,46 MB tổng cộng) | 8.663,04 | — |
| `og-image-1200x630.jpg` + `Thumnail.jpg` + `icons/*` | Static metadata/PWA icons | 608,71 | 606,80 |

**Tổng tải khởi động Eager trên `index.html` (trước khi tải dữ liệu từ điển):**
- **JS Eager:** `main` (169,29 KB) + `offline-indicator` (89,44 KB) + `theme-init` (1,12 KB) = **259,85 KB raw / 82,44 KB gzip** (+ `search.worker` 7,21 KB ngay khi có dữ liệu).
- **CSS + HTML Eager:** `main.css` (54,58 KB) + `be-vietnam-pro.css` (1,38 KB) + `index.html` (13,64 KB) = **69,60 KB raw / 13,63 KB gzip**.
- **Fonts:** 4 tệp `.woff2` = **156,23 KB** (trình duyệt tải theo weight dùng thực tế, nhưng SW precache tải cả 4 tệp ở `src/service-worker.ts:17-20`).
- **Tổng First-Load App Shell (chưa tính JSON dữ liệu):** **~485,7 KB raw / ~252 KB wire** (~2,5–4 giây trên mạng 3G yếu chưa có cache).

### 1.2. Bảng kích thước dữ liệu trong `public/data/`

| Tệp trong `public/data/` | Số bản ghi | Raw (KB) | Gzip (KB) | Ai tải & Khi nào |
| :--- | ---: | ---: | ---: | :--- |
| `dashboard/tudien.json` | 9.205 mục | 2.544,83 | 451,09 | Dashboard tab Từ điển (fallback/local) |
| `dashboard/kwic.json` | ngữ liệu KWIC | 1.683,79 | 387,08 | Dashboard tab KWIC |
| `dashboard/p0-qa.json` | báo cáo P0 QA | 824,56 | 142,03 | Dashboard tab P0 |
| `quiz.json` | 2.415 câu | 646,79 | 106,84 | Tab Quiz (khi offline hoặc không có Supabase) |
| `words.json` | 956 từ | 149,09 | 68,77 | Home lần đầu (nếu chưa có IndexedDB/cloud) |
| `chat.json` | 202 FAQ | 87,97 | 29,99 | Chatbot khi click mở |
| `phrases.json` | 308 cụm | 57,49 | 25,15 | Home lần đầu |
| `practice-cards.json` | 153 thẻ | 33,75 | 4,17 | Games / Luyện tập |
| `topics.json` | chủ đề | 8,87 | 2,40 | Metadata chủ đề |
| `dashboard/overview.json` | tổng quan | 7,64 | 3,34 | Dashboard tab Tổng quan |
| `dict-manifest.json` | manifest | 1,15 | 0,50 | Home (`home.ts:1728`) & `sheets.service.ts` |

### 1.3. Những gì đang bị nhồi thừa hoặc trùng lặp trong Bundle

Phân tích đồ thị module thực tế (Rollup + esbuild splitting) phát hiện **5 điểm phình bundle rõ rệt**:

1. **`src/services/supabase.service.ts` nguyên khối (31,78 KB minified) nằm trong eager chunk `offline-indicator-*.js`:**
   - `sheets.service.ts:7-15` chỉ dùng 6 hàm đọc công khai (`isSupabaseConfigured`, `fetchSupabaseDictionaryEntries*`, `fetchSupabaseChatFaqs`, `fetchSupabaseQuizItems`), nhưng toàn bộ 1.920 dòng của `supabase.service.ts` (gồm 40+ hàm admin CRUD, duyệt đóng góp, quản lý quiz/FAQ, upload Storage, xác thực session admin) bị gom chung vào chunk `offline-indicator-*.js` và được `<link rel="modulepreload">` ở **cả `index.html` lẫn `games.html`**!
   - **Lãng phí:** ~24–25 KB JS minified (~8 KB gzip) bị tải + parse ở mọi phiên người dùng thường không bao giờ mở Dashboard.
2. **`src/shared/data/snapshot-fallback.ts` (14,09 KB minified) bị import tĩnh ở `src/services/sheets.service.ts:5`:**
   - Luôn bị tải và parse trong eager chunk `offline-indicator-*.js` cho cả Home và Games, dù 99% phiên làm việc đọc từ IndexedDB hoặc `public/data/*.json` và không bao giờ đụng tới snapshot fallback.
3. **Toàn bộ bộ máy dịch thuật SMT/Viterbi/IBM1 (56,15 KB minified) + AI client (7,09 KB) + Speech client (4,68 KB) + ~49 KB chuỗi HTML template nằm trong eager `main-*.js`:**
   - `src/main.ts:3-7, 15` import tĩnh `home.ts`, `onboardingHtml`, `installModalHtml`, `homeHtml`, `navbarHtml`, `footerHtml`.
   - `src/features/home/home.ts:32-41` import tĩnh toàn bộ `translation.service.ts` (56,15 KB: `alignment-model.ts` 17,42 KB + `viterbi-decoder.ts` 10,76 KB + `corpus-index.ts` 9,92 KB + `normalizer.ts` 8,76 KB + `tm-engine.ts` 6,20 KB + facade 2,95 KB) và `ai-translation.service.ts` (7,09 KB).
   - Khi mở trực tiếp `#dashboard` (`src/main.ts:327`), trình duyệt vẫn phải tải & parse toàn bộ 169,29 KB `main-*.js` (kể cả Home + SMT engine + Onboarding + Install Modal) trước khi tải `dashboard-*.js` (202,95 KB).
4. **Cả 4 trò chơi Canvas được gộp chung vào `games-DSNXR60K.js` (124,35 KB raw / 30,38 KB gzip):**
   - `game3-shooter.ts` (19,06 KB), `game2-catcher.ts` (18,95 KB), `game4-farm.ts` (11,65 KB), `game1-memory.ts` (7,56 KB), `leaderboard.ts` (11,52 KB), `certificate.ts` (6,83 KB) đều eager trong `games.html` dù người dùng mỗi lúc chỉ chơi 1 trò chơi.
5. **Tải 4 font weight (`400`, `500`, `600`, `700` = 156,23 KB) trong `STATIC_PRECACHE` (`src/service-worker.ts:17-20`):**
   - Với máy yếu/3G, 2 weight (`400` + `600` hoặc `400` + `700`) đã đáp ứng 95% UI; precache cả 4 tệp tốn thêm ~79 KB băng thông ngay lần đầu cài SW.

---

## 2. Đo lường Thực tế RAM Peak & CPU Cost trên Dữ liệu Đầy đủ

Đo trực tiếp bằng `node --expose-gc` (V8 desktop; baseline sau load module = **7,13 MB JS Heap / 0,53 MB ArrayBuffers / 71,42 MB RSS**). Cột *Máy yếu 6×* phản ánh hệ số CPU phổ biến giữa desktop x64 và điện thoại Android 1–2 GB RAM (MediaTek MT6739 / Snapdragon 425 / Intel Celeron N3350).

### 2.1. Bảng đo thực tế từng thành phần dữ liệu & chỉ mục

| Thành phần (Dữ liệu thật) | CPU Desktop (ms) | Ước tính Máy yếu 6× | Peak Heap (MB) | Retained JS Heap (MB) | Retained ArrayBuf (MB) | Ghi chú |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `tudien.json` (9.205 mục: `JSON.parse` + map) | 30,1 ms (23,3 + 6,8) | ~181 ms | +6,54 MB | **+6,36 MB** | 0,00 MB | Chuỗi raw UTF-8: 2,49 MB |
| `words.json` + `phrases.json` (1.264 mục) | 0,9 ms | ~5 ms | +0,6 MB | **+0,51 MB** | 0,00 MB | Kho tĩnh tối giản ban đầu |
| `warmDictionaryIndex(9.205)` (`dictionary.service.ts`) | **235,4 ms** | **~1.412 ms** | +10,0 MB | **+7,94 MB** | 0,00 MB | Chạy trong `search.worker` (hoặc Main nếu Worker tắt); query search 1,2 ms / suggest 0,25 ms |
| **`getCorpusIndex(9.205)` (`translation/*`)** | **1.383,1 ms** | **~8.299 ms** | **+64,7 MB** (đỉnh **87,08 MB**) | **+39,71 MB** (đo rời: **40,65 MB**) | **+5,91 MB** (đỉnh **8,31 MB**) | **ĐIỂM NGHẼN CHÍ MẠNG NHẤT!** Dịch 1 câu 15 từ: 45,98 ms (~276 ms máy yếu) |
| `chat.json` (202 FAQ) + `buildFaqIndex()` + truy vấn 1 | **94,74 ms** (1,0 + 93,74) | **~568 ms** | +2,5 MB | **+1,72 MB** | 0,00 MB | Truy vấn kế tiếp: **8,41 ms** (~50 ms máy yếu) |
| `quiz.json` (2.415 câu: `JSON.parse` + `parseQuizRows`) | 8,56 ms | ~51 ms | +3,1 MB | **+2,02 MB** | 0,00 MB | Chưa tính bản sao `string[][]` trong `sheets.service.ts` `memoryCache` |
| `practice-cards.json` (153 thẻ) | 0,36 ms | ~2 ms | +0,1 MB | **+0,06 MB** | 0,00 MB | Nhẹ |
| Dashboard JSON phụ (`kwic.json` + `p0-qa.json`) | 10,9 ms | ~65 ms | +5,5 MB | **+4,40 MB** | 0,00 MB | Chưa tính bản sao `tudien.json` thứ 2 trong `dashboard-data.service.ts` |

### 2.2. Giải phẫu chính xác 46,56 MB RAM giữ thường trực của `getCorpusIndex(9.205)`

Đo giải phóng từng phân hệ trong `CorpusIndex` (`node --expose-gc`):

| Phân hệ trong `CorpusIndex` | Retained JS Heap | Retained ArrayBuffers | Tổng RAM | Nguyên nhân cấu trúc (có trích dẫn) |
| :--- | ---: | ---: | ---: | :--- |
| `vietTables` + `ethnicTables` | **16,45 MB** | 0,00 MB | **16,45 MB** | 29.269 bucket arrays, 42.856 `SenseCandidate`, **12.198 `Map<string, number>`** (`contextSignature` với 57.492 entries — `corpus-index.ts:741-749`) tạo cho **cả ~85% mục từ đơn nghĩa không bao giờ cần WSD** |
| `alignment` (`buildAlignmentModel`) | **6,71 MB** | **5,91 MB** | **12,62 MB** | `PairEdgeTable` cấp phát cố định `cap = 262.144` (`alignment-model.ts:28-46, 284`): `keys` Float64 (2 MB) + `values` Int32 (1 MB) + `edgeA/B/Cooc/LastStamp` (2 MB — riêng **`edgeA`, `edgeB`, `edgeLastStamp` = 1,5 MB là rác sau khi build xong**, không bao giờ đọc ở runtime!), cộng `probX2V`/`probV2X` (~1 MB), `encodedV`/`encodedX` (11.644 `Int32Array`), và 6 mảng NULL stats bị closure `getNullProb` giữ sống (`alignment-model.ts:1586`) dù production không gọi |
| `vietTm` + `ethnicTm` | **10,32 MB** | 0,00 MB | **10,32 MB** | 11.374 `TmRecord` (nhân đôi cùng 5.822 cặp câu cho 2 chiều) kèm **22.748 đối tượng `Set<string>`** (`sourceTokenSet` + `sourceFoldedTokenSet` ở `corpus-index.ts:631-648`) cho câu ngắn 5–10 từ |
| `vietLm` + `ethnicLm` | **4,85 MB** | 0,00 MB | **4,85 MB** | 32.679 chuỗi khóa bigram ghép (`"a\u0001b"`) trong `Map<string, number>` (`language-model` / `corpus-index.ts:662-663`) |
| `ethnicHeadwords` + `vietHeadwords` | **2,32 MB** | 0,00 MB | **2,32 MB** | 2 `Set<string>` lớn giữ lại trên `CorpusIndex` dù chỉ cần kiểm tra tồn tại nhẹ |
| **TỔNG `CorpusIndex`** | **40,65 MB** | **5,91 MB** | **46,56 MB** | **Chiếm 63% tổng RAM ứng dụng!** |

### 2.3. Tổng đỉnh RAM hành trình người dùng & Đánh giá nguy cơ OOM trên Android 1–2 GB RAM

Khi người dùng đi qua chuỗi **Home → Dịch → Chatbot → Quiz → Dashboard**:
- **Đo thực tế trên Node (1 process, chưa có DOM/Blink/Worker isolate):**
  - Đỉnh JS Heap tức thời: **87,08 MB** (lúc `getCorpusIndex` chạy) + **8,31 MB ArrayBuffers** = **95,4 MB**.
  - RAM giữ thường trực cuối hành trình: **73,56 MB JS Heap + 6,44 MB ArrayBuffers = 80,0 MB** (Node RSS thực tế: **217,0 MB**).
- **Cộng chi phí thực tế của trình duyệt Chromium/Android WebView:**
  - `search.worker.ts` chạy ở isolate V8 riêng: **+12–25 MB** (isolate overhead + bản sao `WorkerCorpusEntry[]` & `DictionaryIndex` ~8 MB).
  - Bản sao thứ 2 của `tudien.json` trong `dashboard-data.service.ts:33` (`dataCache`) + DOM/CSS/Skia/Canvas + audio decoders: **+60–110 MB**.
  - Nếu người dùng mở thêm Whisper WASM STT (`whisper-stt.service.ts`): **+90–150 MB** (may mắn đã có `WHISPER_IDLE_DISPOSE_MS = 150s` và `WHISPER_HIDDEN_DISPOSE_MS = 30s`).
  - **Tổng ước tính Renderer RSS trên Android:** **~210–320 MB** (chưa tính Whisper WASM), hoặc **>350 MB** nếu mở thêm Dashboard + Audio Studio + Whisper!
- **Kết luận nguy cơ OOM:** **RẤT CAO (CRITICAL) trên Android 1 GB RAM và CAO trên Android 2 GB RAM.** Android LMK (Low Memory Killer) thường giết tab nền hoặc crash renderer ngay khi tiến trình vượt **150–250 MB RSS**. Đặc biệt, chỉ riêng hành động mở Trang chủ và chờ 2,5 giây đã làm RAM vọt lên mức nguy hiểm do `scheduleIdleTranslatorWarmup()` tự dựng `CorpusIndex` 46,6 MB (peak 87 MB)!

---

## 3. Kiểm toán Chuyên sâu Các Dịch vụ Lõi (`sheets`, `offline-sync`, `dictionary-store`, `faq`, `service-worker`, `home`)

### 3.1. Rủi ro `localStorage` đồng bộ & `JSON.stringify` / `JSON.parse` lặp trên eMMC chậm

| Mức độ | Vị trí (`file:line`) | Vấn đề thực tế | Tác động trên Android 1–2 GB / eMMC chậm |
| :---: | :--- | :--- | :--- |
| **P1** | `src/features/dashboard/dashboard-store.ts:275` | `saveDashboardStateDurable()` **luôn gọi đồng bộ `localStorage.setItem(LOCAL_STORAGE_STATE_KEY, JSON.stringify(normalized))`** trước khi ghi IndexedDB trên MỌI thao tác lưu/thu âm. | Khi thu âm dần hàng nghìn mục, chuỗi JSON phình to → chặn Main Thread 50–300 ms mỗi lần bấm lưu trên eMMC và sớm đụng trần 5 MB của `localStorage`. |
| **P1** | `src/services/offline-sync.service.ts:414, 513, 529, 618` | Lưu map `AUDIO_PACK_HASHES` (`Record<id, sha256>`) vào `localStorage` đồng bộ và parse lại mỗi lần `checkOfflineAudioState()` trên Home (`home.ts:1699`). | Ở 1.264 tệp hiện tại là ~65 KB; ở **8.053 tệp thu âm mới** sẽ phình lên **~420–550 KB JSON** đọc/ghi đồng bộ trên Main Thread (50–150 ms stall mỗi lần mở Home hoặc tải audio). Nên chuyển sang IndexedDB `dictionary-store` (`meta` store). |
| **P2** | `src/services/sheets.service.ts:92-99` | `writePersistentCache()` gọi **`JSON.stringify(payload)` HAI LẦN liên tiếp** (lần 1 kiểm tra `> 80_000` ký tự, lần 2 bên trong `setStorageItemByKey`). Khi gọi với `quiz.json` (647 KB), luôn serialize trọn 647 KB trên Main Thread chỉ để vứt bỏ! | Tốn 15–40 ms CPU thừa + rác GC trên máy yếu. Nên ước tính độ dài trước hoặc truyền chuỗi đã serialize xuống `setRawStorageItem`. |
| **P2** | `src/services/storage.service.ts:108-114, 133-135` | `saveStudyProgress()` / `loadStudyProgress()` dùng **double JSON encoding** (`payload[topic] = JSON.stringify(Array.from(cardsSet))` rồi `JSON.stringify(payload)`). | Tăng gấp đôi escape chuỗi và chi phí parse khi số chủ đề/thẻ học tăng. |

### 3.2. Vòng lặp nặng, O(N²) và quét toàn bộ 9.205 mục không cần thiết

| Mức độ | Vị trí (`file:line`) | Vấn đề thực tế | Chi phí đo được / Ước tính |
| :---: | :--- | :--- | :--- |
| **P0** | `src/features/home/home.ts:334-358, 1054` | `scheduleIdleTranslatorWarmup()` chạy `getCorpusIndex(9.205)` đồng bộ trên Main Thread sau 2,5 giây; và nếu người dùng gõ sớm, `executeSearch()` → `renderTranslationOutput()` chạy đồng bộ `translateText()` → `getCorpusIndex()` ngay ở lần gõ đầu tiên (250 ms debounce). | **1.383 ms desktop → ~8,3 giây đóng băng toàn bộ UI trên máy yếu 6×!** Dịch câu dài 15 từ mất **46 ms desktop → ~276 ms** stall mỗi 250 ms debounce. |
| **P1** | `src/features/home/home.ts:89-108, 870-895` | `applyLoadedCorpus()` chạy 3 lần quét toàn bộ 9.205 mục (`filterValidDriveIds(map)`, `filter(example)`, và `getQuickChips()` gọi `normalizeUnicodeNFC()` trên tất cả 9.205 mục để dựng `Map` chỉ để kiểm tra 7 chip cố định!). Chuyển hướng dịch (`viet↔ethnic`) lại quét `normalizeUnicodeNFC` 9.205 lần nữa! | ~25–45 ms desktop → **~150–270 ms** block Main Thread lúc mở trang & mỗi lần đổi chiều dịch trên máy yếu. |
| **P1** | `src/services/faq.service.ts:473-489, 634-691` | (1) `getFaqIndex()` chạy `computeFaqFingerprint()` duyệt từng ký tự toàn bộ 202 câu hỏi + câu trả lời trên MỌI truy vấn. (2) `searchFaqMatches()` chạy vòng lặp 3 tầng `O(|docs| × |qTokens| × (|qTokens_d| + |aTokens_d|))` gọi `isFuzzyTokenMatch()` (Levenshtein + regex `/(.)\1+/g`) trên **mọi từ trong cả 202 câu trả lời dài** (hàng chục nghìn lần/truy vấn). | Lần đầu **93,74 ms (~560 ms máy yếu)**, mỗi câu hỏi sau **8,41 ms (~50 ms máy yếu)**, sẽ tăng tuyến tính nếu kho FAQ mở rộng lên 500+ câu. |
| **P1** | `src/services/sheets.service.ts:866-911` | `fetchChatData()` và `fetchQuizData()` khi online & có Supabase **bỏ qua hoàn toàn IndexedDB**, tải lại toàn bộ 2.415 câu hỏi quiz / 202 FAQ qua mạng ở mỗi lần reload trang (rất chậm trên 3G yếu!) rồi giữ nguyên bản sao `string[][]` trong `memoryCache` (nhân đôi RAM với `quiz.ts` và `faq.service.ts`). | ~650 KB JSON tải lại mỗi phiên trên 3G (3–8 giây chờ mở tab Quiz) + dư ~2–3 MB RAM. |
| **P2** | `src/services/dictionary.service.ts:137-234` | `warmDictionaryIndex(9.205)` chạy `normalizeUnicodeNFC` + `stripDiacritics` (NFD + 5 regex) + `extractTokens` (`/\p{L}/gu`) trên 9.205 mục mất **235,4 ms (~1,4s máy yếu)** và giữ **7,94 MB** (10 `Map<string, number[]>`). Nếu Worker không hoạt động (hoặc bị fallback), chạy trực tiếp trên Main Thread. | Chậm ~1,4s khởi tạo tìm kiếm trên máy yếu; tốn gấp đôi RAM khi chạy song song với `CorpusIndex`. |

### 3.3. Kiểm toán Service Worker, Cache Footprint & Nguy cơ `QuotaExceededError` trên máy 16–32 GB

| Kho lưu trữ trên trình duyệt | Hiện tại (1.264 audio) | Dự báo khi thu đủ 8.053 audio | Rủi ro & Điểm yếu phát hiện |
| :--- | ---: | ---: | :--- |
| `tudien-modular-v10.0.5` (`CACHE_NAME`) | ~1,2–5,8 MB (tăng thêm ~5,0 MB nếu mở Dashboard cache `tudien.json`/`kwic.json`/`p0-qa.json`) | ~6–8 MB | `src/service-worker.ts:19-20` precache cả 4 font woff2; `dashboard/*.json` được cache bằng `putAndCleanupVersionedJson()` nhưng không có giới hạn tổng byte hay LRU. |
| `tudien-audio` (`AUDIO_CACHE_NAME`) | **~8,5 MB** (1.264 `.webm` ~6,7 KB/tệp) | **~54–160 MB** (8.053 tệp `.webm`/`.m4a`, trung bình 6,7–20 KB/tệp) | **Không có LRU eviction / trần dung lượng** trong `service-worker.ts:273-312`! Khi người dùng nghe dần hàng nghìn từ, cache tăng vô hạn đến khi dính `QuotaExceededError`. |
| `tudien-xedang-corpus` (IndexedDB) | ~4–6 MB (`words`, `phrases`, `quiz`, `chat`, `cloud_overlay`) | ~8–12 MB (thêm 8.053 `audio_url` dài ~95 ký tự = +0,8 MB) | Lưu đồng thời cả `words`/`phrases` lẫn `cloud_overlay` 9.205 mục. |
| `tudien-stt-runtime` + `transformers-cache` | ~45–60 MB (nếu bật Whisper WASM) | ~45–60 MB | Giữ vĩnh viễn qua các lần nâng cấp SW (`service-worker.ts:111-116`) kể cả khi người dùng chỉ thử 1 lần rồi không dùng nữa. |
| `dashboard-audio-store` (IndexedDB bản thu nháp) | ~0–20 MB | Tùy số bản nháp chưa tải lên | Chứa Blob âm thanh thô; cần cảnh báo dung lượng qua `navigator.storage.estimate()` trước khi thu hàng loạt. |
| **TỔNG ORIGIN STORAGE** | **~15–75 MB** | **~115–240+ MB** | **Nguy cơ `QuotaExceededError` CAO trên điện thoại 16–32 GB còn <1 GB trống** (Chrome cấp tối đa ~6–10% dung lượng trống, tức chỉ ~60–100 MB!). |

**Điểm nguy hiểm chí mạng khác khi tải offline audio (`src/services/offline-sync.service.ts:540-585`):**
- `packBuffer = await readResponseBytes(packRes, ...)` gom toàn bộ `audio-pack.bin` vào **1 mảng byte duy nhất trong RAM** rồi mới cắt lát `packBuffer.slice()` ghi vào Cache Storage.
- Nếu mở rộng `audio-pack.bin` cho 8.053 tệp (~54–100 MB), quá trình ghép chunks trong `readResponseBytes` cần đỉnh RAM gấp đôi (**~108–200 MB ArrayBuffer**), chắc chắn gây **OOM crash** trên Android 1–2 GB RAM! Cần chia nhỏ thành **nhiều gói theo chủ đề / shard 5–8 MB** (ví dụ `audio-pack-01.bin`..`N`) hoặc **streaming unpack trực tiếp từng tệp từ `ReadableStream`** không giữ toàn bộ file trong RAM.

---

## 4. Lộ trình Tối ưu Xếp hạng P0 / P1 / P2 (Kèm Ước tính Tác động)

### Nhóm P0 — Phải làm ngay (Chống ANR 8 giây, chống OOM Crash trên Android 1–2 GB RAM)

| ID | Hạng mục & File mục tiêu | Thiết kế kỹ thuật đề xuất | Ước tính tác động |
| :--- | :--- | :--- | :--- |
| **P0-1** | **Đẩy toàn bộ `getCorpusIndex()` + `translateText()` vào Web Worker** (gộp chung `search.worker.ts` thành 1 `nlp.worker.ts` duy nhất hoặc lazy `translator.worker.ts`)<br>— `src/features/home/home.ts:334-358, 1054`<br>— `src/services/search.worker.ts` | - Hủy hoàn toàn việc gọi đồng bộ `getCorpusIndex()` trên Main Thread.<br>- Nếu gộp chung 1 Worker (`nlp.worker.ts`) giữ duy nhất 1 bản sao `corpus`, loại bỏ luôn nhân đôi RAM giữa Search Worker và Translator.<br>- Bổ sung guard `navigator.deviceMemory <= 2` để **chỉ dựng `CorpusIndex` on-demand** khi người dùng thực sự nhập ≥ 2 từ hoặc yêu cầu dịch câu (với 1 từ đơn chỉ cần tra `DictionaryIndex` sẵn có!). | **-95% đến -100% Main-Thread TBT** (xóa bỏ hoàn toàn freeze 1,4s desktop / **~8,3s máy yếu**); **-46,6 MB RAM** khi chỉ tra từ đơn trên máy ≤ 2 GB RAM. |
| **P0-2** | **Nén kiến trúc RAM của `CorpusIndex` từ 46,6 MB xuống ~14–18 MB** (giữ 100% độ chính xác thuật toán, 0% hardcode)<br>— `src/services/translation/corpus-index.ts:631-648, 741-749`<br>— `src/services/translation/alignment-model.ts:28-46, 284, 1586` | 1. **Xóa 12.198 `contextSignature` `Map` thừa (~8–10 MB):** Chỉ tạo `contextSignature` cho các key thực sự đa nghĩa (`bucket.length > 1` trong `finalizeTables`) hoặc lưu dạng cặp phẳng `[tok, count]` thay vì `new Map()`.<br>2. **Xóa 22.748 `Set<string>` trong `TmRecord` (~6–7 MB):** Lưu 1 bảng `bilingualRecords` dùng chung 2 chiều (thay vì nhân đôi `vietTm`/`ethnicTm`) và dùng `string[]` duy nhất thay cho `Set<string>` (câu ngắn 5–10 từ quét mảng nhanh hơn Set).<br>3. **Giải phóng mảng rác sau build `AlignmentModel` (~5–6 MB):** Xóa tham chiếu `edgeA`, `edgeB`, `edgeLastStamp` và 6 mảng NULL-stats sau `buildAlignmentModel()`; nén `PairEdgeTable` theo đúng `size` thực tế (hoặc cắt tỉa cạnh `p < 1e-4`), giảm `ArrayBuffers` từ 5,91 MB → ~1,8 MB.<br>4. **Bỏ giữ `vietHeadwords`/`ethnicHeadwords` (~2,3 MB)** nếu không dùng sau khi build xong (kiểm tra dùng `exact.has()` thay thế). | **-60% đến -70% Retained RAM** của Translator (**46,6 MB → ~14–18 MB**); **-40% Peak Heap** (87 MB → ~52 MB); giảm thêm **~25–35% CPU build** do giảm áp lực GC. |
| **P0-3** | **Tách `supabase.service.ts` thành `supabase-public.service.ts` (~5 KB) & `supabase-admin.service.ts` (~26 KB) + Dynamic Import `snapshot-fallback.ts`**<br>— `src/services/supabase.service.ts`<br>— `src/services/sheets.service.ts:5, 7-15` | - `sheets.service.ts` chỉ import phần public read (~5 KB). Toàn bộ CRUD/Auth/Moderation/Storage admin chỉ tải khi vào `#dashboard` hoặc `#contribute`.<br>- Chuyển `snapshotFallback` sang `await import('@snapshot/data')` chỉ khi cả IndexedDB lẫn mạng đều thất bại. | **-39 KB raw / ~14 KB gzip** trên chunk eager `offline-indicator-*.js` (**-44% kích thước chunk eager dùng chung** cho cả Home & Games). |
| **P0-4** | **Chống OOM & `QuotaExceededError` cho 8.053 tệp audio offline**<br>— `src/services/offline-sync.service.ts:540-585`<br>— `src/service-worker.ts:273-312` | - Không bao giờ đọc toàn bộ `audio-pack.bin` > 10 MB vào 1 `ArrayBuffer`; chia thành các gói shard ≤ 5 MB (hoặc streaming unpack trực tiếp từ `Response.body.getReader()`).<br>- Thêm kiểm tra `navigator.storage.estimate()` trước khi tải hàng loạt + giới hạn LRU (ví dụ trần 300–500 tệp runtime cache tự động trong `tudien-audio` nếu người dùng không chủ động bấm "Tải toàn bộ offline").<br>- Chuyển `AUDIO_PACK_HASHES` từ `localStorage` sang IndexedDB (`dictionary-store` meta store). | Loại bỏ hoàn toàn **100% nguy cơ OOM crash** khi mở rộng audio pack 8.053 tệp; giảm peak RAM tải offline từ **~108 MB → < 8 MB**; loại bỏ stall 100 ms `localStorage` eMMC. |

---

### Nhóm P1 — Ưu tiên cao (Mượt rõ rệt trên 3G, máy Celeron & phiên dùng lâu)

| ID | Hạng mục & File mục tiêu | Thiết kế kỹ thuật đề xuất | Ước tính tác động |
| :--- | :--- | :--- | :--- |
| **P1-1** | **Tách lazy bộ máy dịch thuật & route-specific HTML khỏi `main-*.js`**<br>— `src/main.ts:3-7, 15`<br>— `src/features/home/home.ts:32-41` | - Chuyển `onboarding.ts` + `onboarding.html` sang dynamic `import()` chỉ khi `!hasSeenIntro()` (người dùng quay lại tải 0 KB onboarding!).<br>- Chuyển `install-modal.ts` + `install-modal.html` sang dynamic `import()` chỉ khi có sự kiện `beforeinstallprompt`.<br>- Nếu người dùng vào `#dashboard` trực tiếp, lazy-load cả `home.ts` + `home.html` thay vì nhồi vào `main.ts`. | **-35% đến -50% eager JS `main-*.js`** (169 KB → ~85–105 KB raw; giảm thời gian Parse/Compile trên Android yếu thêm ~150–300 ms). |
| **P1-2** | **Cache-first + signature/delta cho `fetchQuizData()` & `fetchChatData()`, bỏ bản sao `memoryCache` thừa**<br>— `src/services/sheets.service.ts:50, 92-99, 866-911` | - Đọc ngay `quiz`/`chat` từ IndexedDB (tức thì 0 ms trên 3G), chỉ cập nhật nền khi signature/ETag thay đổi thay vì tải lại 647 KB `quiz.json` mỗi lần reload.<br>- Sửa `writePersistentCache()` không gọi `JSON.stringify()` 2 lần và bỏ qua ngay nếu `data.length > 500`.<br>- Bỏ lưu `string[][]` thô trong `memoryCache` sau khi `quiz.ts` / `faq.service.ts` đã parse. | **-80% đến -95% thời gian mở tab Quiz/Chat trên 3G** (từ 3–8s → < 50 ms); **-2,5 MB RAM** trùng lặp. |
| **P1-3** | **Tối ưu nóng `faq.service.ts` (202+ FAQ) & `home.ts` (`applyLoadedCorpus`/`getQuickChips`)**<br>— `src/services/faq.service.ts:473-496, 634-691`<br>— `src/features/home/home.ts:89-108, 870-895` | - `faq.service.ts`: Dùng inverted index theo token độ dài/ký tự đầu trước khi chạy `isFuzzyTokenMatch()` trên 202 câu trả lời (chỉ fuzzy-check câu có độ dài tương thích, và cache fingerprint bằng `WeakMap` + kiểm tra mẫu nhanh).<br>- `home.ts`: Gộp 3 vòng lặp 9.205 phần tử trong `applyLoadedCorpus()` thành **1 vòng `for` duy nhất**; trong `getQuickChips()` kiểm tra trực tiếp 7 từ mặc định trên `Set` không cần `normalizeUnicodeNFC()` 9.205 lần. | **-70% đến -85% CPU tìm FAQ** (`8,41 ms → ~1,5 ms`; khởi tạo `93,7 ms → ~20 ms`); **-80% CPU `applyLoadedCorpus` & đổi chiều dịch** (~200 ms → ~25 ms trên máy yếu). |
| **P1-4** | **Giải phóng RAM khi rời tab (`tab:change` LRU / Idle Eviction) + tránh `localStorage` đồng bộ ở `dashboard-store.ts`**<br>— `src/features/dashboard/dashboard-data.service.ts:33`<br>— `src/features/dashboard/dashboard-store.ts:275`<br>— `src/features/quiz/quiz.ts:21-22` | - Khi rời `#dashboard` > 60s (hoặc `visibilitychange` hidden trên máy `deviceMemory <= 2`), xóa `dataCache` (`tudien`, `kwic`, `p0-qa` = ~10 MB) và `cloudDictionaryPageCache`.<br>- Trong `dashboard-store.ts:275`, chỉ dùng IndexedDB làm kho lưu chính (chỉ fallback `localStorage` khi không có IndexedDB hoặc chỉ lưu metadata < 10 KB), loại bỏ `JSON.stringify` đồng bộ trên eMMC mỗi lần thu âm. | **-10 đến -15 MB RAM nền** khi chuyển qua lại các tab; xóa bỏ giật UI khi thu âm liên tục trên máy yếu. |

---

### Nhóm P2 — Tối ưu bổ sung (Tăng điểm Lighthouse / 3G / Games)

| ID | Hạng mục & File mục tiêu | Thiết kế kỹ thuật đề xuất | Ước tính tác động |
| :--- | :--- | :--- | :--- |
| **P2-1** | **Code-split 4 trò chơi trong `games.html`**<br>— `src/features/games/games.ts` | Dynamic `import('./game1-memory')` .. `import('./game4-farm')`, `leaderboard`, `certificate` khi người dùng chọn từng game thay vì gộp cả 124,35 KB vào `games-*.js`. | **-55% đến -65% JS ban đầu của `games.html`** (124 KB → ~45 KB raw). |
| **P2-2** | **Tối ưu `warmDictionaryIndex()` (`dictionary.service.ts`) & gom dùng chung bảng fold BMP**<br>— `src/services/dictionary.service.ts:137-234` | Tái sử dụng fast-path `isAlreadyCanonicalOrthography` + bảng `LATIN_FOLD_TABLE` từ `normalizer.ts` thay vì gọi `normalize('NFC').normalize('NFD')` + 5 regex trên 9.205 mục. | **-60% CPU `warmDictionaryIndex`** (`235 ms → ~90 ms` desktop; `~1,4s → ~540 ms` máy yếu). |
| **P2-3** | **Tinh gọn Font Precache & `index.html` SEO/Cache**<br>— `src/service-worker.ts:17-20`<br>— `index.html:63-219` | Giảm precache xuống 2 weight chính (`400`, `600` hoặc `400`, `700`; tải lazy 2 weight còn lại khi dùng) và thêm nút "Dọn bộ nhớ đệm AI STT (~45 MB)" trong UI cài đặt cho máy bộ nhớ thấp. | **-79 KB precache lần đầu** trên 3G; giúp người dùng máy 16 GB chủ động thu hồi 45–60 MB khi cần. |

---

## 5. Tổng hợp Tác động Kỳ vọng sau khi Triển khai P0 + P1

| Chỉ số trên Máy yếu (Android 1–2 GB RAM / Celeron 4 GB / 3G) | Hiện tại (`828a6c9`) | Sau P0 + P1 (Ước tính) | Mức cải thiện |
| :--- | ---: | ---: | ---: |
| Eager Boot JS (`index.html`, gzip) | 82,4 KB (`259,9 KB raw`) | **~38–48 KB (`~115–145 KB raw`)** | **-42% đến -54%** |
| Main-Thread Freeze (TBT) lúc mở Home / lần dịch đầu | **~1.383 ms desktop (~8,3s máy yếu)** | **< 50 ms** (chạy trong Worker / on-demand) | **-95% đến -99%** |
| Retained RAM `CorpusIndex` (9.205 mục) | **46,6 MB** (peak 87,1 MB) | **~14–18 MB** (0 MB nếu chỉ tra từ trên máy ≤ 2 GB) | **-61% đến -70%** |
| Tổng Renderer RSS hành trình đầy đủ | ~210–320 MB (nguy cơ OOM cao) | **~110–160 MB** (an toàn trên Android 1–2 GB) | **-45% đến -50%** |
| Thời gian mở Quiz trên 3G (lần quay lại) | 3–8 giây (tải lại 647 KB) | **< 50 ms** (IndexedDB cache-first) | **-95%** |
| Rủi ro OOM / `QuotaExceededError` ở 8.053 tệp audio | **Rất cao** (`packBuffer` ~108 MB RAM + SW không LRU) | **Thấp / Có kiểm soát** (shard/stream < 8 MB + LRU + quota check) | **Triệt để** |
