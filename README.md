<div align="center">

# Từ Điển Xơ Đăng – Tiếng Việt

### *Nền Tảng Tra Cứu, Dịch Thuật Song Ngữ AI, Học Tập Ngoại Tuyến & Quản Trị Ngữ Liệu Xơ Đăng (Web PWA + Supabase + Cloudflare Workers + Rust)*

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7.3-3178c6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/vitest-265%20passed-22c55e?style=flat-square&logo=vitest)](tests/)
[![Rust Tests](https://img.shields.io/badge/rust%20tests-31%20passed-f97316?style=flat-square&logo=rust)](services/contribute-api/)
[![PWA Offline-First](https://img.shields.io/badge/PWA-Offline--First-f59e0b?style=flat-square&logo=pwa)](src/service-worker.ts)
[![Zero Runtime Deps](https://img.shields.io/badge/frontend%20runtime%20deps-0-1e7e48?style=flat-square)](package.json)
[![WCAG 2.2](https://img.shields.io/badge/WCAG%202.2-AA%20%2F%20AAA-4ade80?style=flat-square)](docs/design/dark-mode-tokens.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey?style=flat-square)](LICENSE)

[English](README.en.md) • **Tiếng Việt** • **[Ứng dụng trực tuyến](https://umnuar.github.io/xodang/)** • **[Nhật ký thay đổi](CHANGELOG.md)** • **[Báo cáo nâng cấp](docs/bao-cao-nang-cap-he-thong.md)** • **[Design Tokens](docs/design/dark-mode-tokens.md)** • **[Chính sách bảo mật](SECURITY.md)**

</div>

---

## Tổng quan

**Từ Điển Xơ Đăng** (`tudien-xedang`) là ứng dụng web **Progressive Web App (PWA)** phục vụ tra cứu song ngữ Việt – Xơ Đăng, **dịch thuật 2 chiều Việt ⇄ Xơ Đăng** (máy dịch cục bộ 0 ms + AI RAG qua Cloudflare Worker), luyện tập tương tác, thu thập giọng đọc bản địa và quản trị ngữ liệu ngôn ngữ Xơ Đăng (ngữ hệ Môn-Khmer, khu vực Bắc Tây Nguyên).

### Kiến trúc & Đặc điểm kỹ thuật cốt lõi

- **Zero Frontend Runtime Dependencies:** 100% TypeScript (`strict`) và Native Web APIs; `package.json` chỉ chứa `devDependencies` cho biên dịch và kiểm thử.
- **Khởi động tức thì & Offline-First 2 lớp (Static Pack + IndexedDB + Supabase Overlay):**
  - Giao diện Trang chủ hiển thị ngay từ **Static Pack + IndexedDB** (`0 ms` chặn màn hình, đăng ký Service Worker ngay đầu `bootstrap()`).
  - Đồng bộ nền với **Supabase PostgreSQL** bằng cơ chế **Signature Check** (~80 byte kiểm tra `count + updated_at` mới nhất) và **Incremental Sync** (`updated_at > lastSyncedAt`, chỉ tải phần chênh lệch vài KB, tự fallback toàn bộ khi có xóa cứng) — tối ưu quỹ 5 GB egress/tháng của gói Free.
- **Máy dịch song ngữ 2 chiều trên Trang chủ (`9c635bb..f2edf23`):**
  - Giao diện 2 ô kiểu Google Dịch: đảo chiều Tiếng Việt ⇄ Xơ Đăng tức thì, nhập giọng nói, bàn phím ký tự Xơ Đăng, giới hạn 2.000 ký tự.
  - **Máy dịch cục bộ 0 ms** ([translation.service.ts](src/services/translation.service.ts)): khớp chính xác → ghép cụm dài nhất (6 từ) giữ dấu câu & viết hoa, chuẩn hóa NFC và dấu nháy cong, giữ nguyên tên riêng (`Phan Điền`, `Lâm Đồng`).
  - **Cầu nối phương ngữ VOV4 (Tu Mơ Rông) ⇄ Đăk Tô (2008):** tự chuyển các vần `oăng ↔ óang`, `eăng ↔ éang`, `iâng ↔ íêng`, `uăn ↔ úan`, `ƀ ↔ 'b` mà không dịch nhầm tên riêng tiếng Việt.
  - Dán đoạn văn dài (≥ 5 từ) tự trích xuất tối đa **16 thẻ từ vựng** có trong đoạn (kèm phát âm & ví dụ) thay vì báo lỗi.
- **Dịch mượt đoạn văn bằng AI RAG (Cloudflare Worker, `a7a48e7..f2edf23`):**
  - Proxy [ai-translate-worker.js](workers/ai-translate-worker.js) giữ API key phía server, rate-limit 20 lượt/phút/IP, Smart Placement, chuỗi dự phòng tự động **Gemini 2.5 Flash → Groq Llama 3.3 70B → Cloudflare Workers AI**.
  - Bơm **tóm tắt ngữ pháp tiếng Xơ Đăng** (đại từ 3 số, sở hữu `dêi`, danh hóa `tơdroăng/túa/kế`…) và **5 câu ví dụ song ngữ tương đồng nhất** truy xuất từ kho `example_viet ↔ example_ethnic` ([ai-translation.service.ts](src/services/ai-translation.service.ts)) làm few-shot.
- **Tìm kiếm ngữ âm Xơ Đăng trên Web Worker (`< 10 ms` p95 ở 25.000 mục):**
  - Inverted Index chạy trên `search.worker.ts` với chuẩn hóa Unicode NFC, bảo toàn tổ hợp dấu Xơ Đăng (`ơ̆`, `ŏ`, `ê̆`, `ă`, `ĭ`, `ŭ`), tự động chuyển đổi lỗi caron → breve và hỗ trợ tìm không dấu cả phụ âm đặc thù (`đ/Đ → d/D`, `ƀ/Ƀ → b/B`).
- **Admin Dashboard 4 tab (`#dashboard` / `#admin`, lazy-loaded):**
  - Quản lý trực tiếp 8 bảng PostgreSQL trên Supabase (`dictionary_entries`, `contributions`, `quiz_items`, `game_items`, `chat_faqs`, `p0_reviews`, `kwic_decisions`, `admin_users`) kèm duyệt đóng góp nguyên tử (RPC `approve_contribution` / `reject_contribution`), phát audio tại chỗ không mất form, biểu đồ SVG thuần, và bố cục mobile bottom-sheet.
  - **Tab Tổng quan với KPI Live từ Supabase** (`HEAD + count=exact` song song 4 bảng), thanh tác vụ nhanh, 10 hoạt động gần nhất, và bảng **Sức khỏe kho từ** (có giọng đọc / phiên âm / câu ví dụ / xác thực đa nguồn) bấm nhảy lọc sẵn.
  - **Bulk Actions & Nhập hàng loạt:** chọn nhiều dòng/toàn trang để Xác thực/Ẩn/Hiện/Xóa theo lô 100–200 bản ghi; modal Import nhận `.csv`/`.json` hoặc dán trực tiếp, tự nhận cột, chuẩn hóa NFC & caron → breve, xem trước 10 dòng.
  - **Mobile Bottom Nav 4 tab** (`≤ 900px`: Tổng quan · Đóng góp · Từ điển · Nội dung) kèm badge đóng góp chờ duyệt.
- **Học tập & Trò chơi độc lập:**
  - Học Flashcard / Trắc nghiệm (`#quiz`), Chatbot FAQ ngoại tuyến (`#chat`), Đóng góp từ vựng & thu âm hàng loạt có hàng đợi offline (`#contribute`), và Cổng 4 mini-game Canvas độc lập (`games.html`: Lật Thẻ, Mưa Từ Vựng, Bảo Vệ Làng, Nông Trại Số) kèm chứng chỉ Canvas & bảng xếp hạng.
- **Nhận diện giọng nói tiếng Việt 3 tầng (`On-Device → Keyboard → Lazy Whisper WASM`):**
  - Ưu tiên Web Speech API cục bộ (`0 KB`), fallback mic bàn phím hệ điều hành (`0 MB`), và chỉ tải lười Whisper Tiny (`q8`, WASM) trong Web Worker khi người dùng chọn.
- **Vận hành gói Supabase Free 0 đ tự động:**
  - Workflow [supabase-keepalive.yml](.github/workflows/supabase-keepalive.yml) ping PostgREST 2 lần/tuần chống ngủ sau 7 ngày.
  - Workflow [sync-supabase-audio.yml](.github/workflows/sync-supabase-audio.yml) tự tải audio đã duyệt từ Supabase Storage, chuẩn hóa `.webm` bằng `ffmpeg`, đóng gói lại `audio-pack.bin` và chỉ cập nhật `audio_url` khi GitHub Pages trả HTTP 200.
- **Hybrid Binary Audio Pack & Rust Tooling:**
  - `1,261` tệp giọng đọc bản địa được nén Opus VoIP 24 kbps bằng Rust CLI ([tools/audio-optimizer](tools/audio-optimizer/)) từ `40.38 MB` xuống `8.23 MiB` (`-78.64%`), đóng gói thành `audio-pack.bin` + `audio-pack.index.json` (tải 1 HTTP request, đồng bộ delta FNV-1a).
  - Kèm HTTP Gateway Rust Axum tùy chọn ([services/contribute-api](services/contribute-api/)) có xác thực magic bytes, chống spoofing XFF, bounded rate-limit và disk quota.

---

## Kiến trúc hệ thống

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                   Web PWA Client (Vite 6 + Pure TypeScript)                │
├──────────────────┬────────────────┬──────────────┬────────────┬────────────┤
│ Home: Translator │  Study & Quiz  │  Games Portal│ Contribute │  Dashboard │
│ & Search (Init.) │  (Lazy Import) │  (games.html)│(LazyChunk) │(#dashboard)│
└────────┬─────────┴────────┬───────┴──────┬───────┴─────┬──────┴─────┬──────┘
         │                  │              │             │            │
         ▼                  ▼              ▼             ▼            ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                      Offline-First & Worker Runtime                        │
├──────────────────────┬──────────────────────┬──────────────────────────────┤
│ Search Web Worker    │ DictionaryStore (IDB)│ Service Worker & Audio       │
│ Inverted Index + NFC │ Static Pack + Delta  │ Cache-First + Pack Delta     │
├──────────────────────┴──────────────────────┴──────────────────────────────┤
│ Local Translator (0 ms)          │ AI RAG Translation Service             │
│ Phrase + Dialect Bridge          │ Few-shot retrieval + Grammar v3.0      │
└──────────┬────────────────────────┴──────────┬─────────────────────────────┘
           │                                   │
           ▼                                   ▼
┌──────────────────────┐ ┌────────────────────────┐ ┌────────────────────────┐
│ Supabase PostgreSQL  │ │ Supabase Storage       │ │ Cloudflare Worker      │
│ 8 Tables + RLS + RPC │ │ contributions-audio    │ │ AI Translate Proxy     │
└──────────────────────┘ └────────────────────────┘ │ (Gemini→Groq→CF AI)    │
                                                  └────────────────────────┘
          Rust Axum Gateway (Optional A2 Forwarder) ──────────────┘
```

---

## Cấu trúc thư mục

```text
.
├── .github/workflows/          # CI (test/build/rust) & Deploy GitHub Pages, keepalive & sync audio Supabase
├── docs/
│   ├── audits/                 # Báo cáo kiểm toán Security, Performance, UI/UX
│   ├── design/                 # Design tokens Light & Graphite Dark Mode (WCAG 2.2)
│   └── ...                     # Ngữ pháp Xơ Đăng, thiết lập AI translate, báo cáo nâng cấp
├── public/
│   ├── audio/                  # 1,261 tệp giọng đọc bản địa (.webm)
│   ├── data/                   # Static pack từ điển & shard dữ liệu Dashboard
│   ├── fonts/be-vietnam-pro/   # Font self-hosted hỗ trợ đầy đủ dấu tiếng Xơ Đăng
│   ├── audio-pack.bin          # Gói nhị phân âm thanh cho tải offline 1 request
│   ├── audio-pack.index.json   # Bảng offset/length/FNV-1a hash cho delta sync
│   ├── manifest.json           # Cấu hình PWA manifest
│   └── offline.html / .js      # Trang dự phòng ngoại tuyến (CSP không inline script)
├── scripts/                    # Build dashboard data, seed Supabase, sync audio, snapshot & audit CLI
├── services/contribute-api/    # Rust Axum Contribute Gateway (Docker + 22 tests)
├── src/
│   ├── components/             # Navbar, footer, install-modal, offline-indicator, toast
│   ├── features/               # home (translator 2 chiều), quiz, games, contribute, chat, onboarding, dashboard
│   ├── services/               # dictionary, search.worker, translation, ai-translation, sheets, supabase, offline-sync, speech, whisper-stt
│   ├── shared/                 # Config, storage keys, types, snapshot fallback
│   ├── styles/                 # Tokens (Light/Dark), base, components & feature CSS
│   ├── utils/                  # Event bus, Lucide inline SVG icons
│   ├── main.ts / games-app.ts  # Entry points (PWA chính & cổng Games độc lập)
│   ├── router.ts               # Allowlist HashRouter (#home, #quiz, #contribute, #dashboard/#admin)
│   └── service-worker.ts       # Service Worker quản lý cache & bảo toàn audio/STT
├── supabase/
│   └── schema.sql              # Schema 8 bảng PostgreSQL, RLS is_admin(), RPC & Storage policies
├── tests/
│   ├── unit/                   # Unit, property-based (fuzz) & formal invariant tests
│   ├── features/               # Kiểm thử giao diện: home, quiz, games, contribute, dashboard
│   ├── integration/            # Service Worker, bootstrap race, memory leak, design tokens
│   └── security/               # XSS, CSP, audio allowlist, CSV injection & smoke guards
├── tools/audio-optimizer/      # Rust CLI nén Opus & đóng gói audio-pack (0 crate ngoài, 9 tests)
├── workers/                    # Cloudflare Worker AI Translate Proxy (Gemini/Groq/CF AI fallback)
├── index.html / games.html     # HTML entries
├── package.json                # Scripts & devDependencies (0 runtime deps)
└── vite.config.ts              # Build Vite + tự động chèn CSP meta tag từ loadEnv
```

---

## Cài đặt & Phát triển

### Yêu cầu môi trường
- **Web PWA:** Node.js `>= 20.0.0`, npm `>= 9.0.0`
- **Rust Tooling (tùy chọn):** `rustc` / `cargo`, `ffmpeg` & `ffprobe`

### 1. Chạy Web PWA cục bộ
```bash
git clone https://github.com/Umnuar/xodang.git
cd xodang
npm ci
cp .env.example .env
```

Cấu hình `.env` (chỉ điền phần bạn sử dụng):
```ini
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_AI_TRANSLATE_URL=https://YOUR_CLOUDFLARE_WORKER.workers.dev
VITE_DATA_BASE_URL=./data
VITE_AUDIO_BASE_URL=./audio
```

```bash
# Máy chủ phát triển tại http://localhost:3000
npm run dev

# Biên dịch production ra dist/ (tự động sinh CSP theo .env)
npm run build
npm run preview
```

### 2. Khởi tạo cơ sở dữ liệu Supabase (Dashboard & Đóng góp)
1. Mở SQL Editor trên Supabase Dashboard và chạy toàn bộ [supabase/schema.sql](supabase/schema.sql).
2. Tạo tài khoản admin trong **Authentication → Users** và thêm `user_id` + `email` vào bảng `public.admin_users`.
3. Đổ dữ liệu từ điển ban đầu lên Supabase (chỉ chạy local 1 lần bằng Service Role Key, không đưa key này lên frontend):
```bash
SUPABASE_URL=https://YOUR_PROJECT.supabase.co SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY npm run seed:supabase
```

### 3. Triển khai AI Translate Worker (tùy chọn, cho nút "Dịch mượt AI")
```bash
cd workers
npx wrangler deploy
# Nạp API key (chỉ cần provider bạn dùng; Cloudflare Workers AI không cần key ngoài):
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GROQ_API_KEY
```
Chi tiết tại [docs/ai-translate-setup.md](docs/ai-translate-setup.md). Sau đó đưa URL Worker vào `VITE_AI_TRANSLATE_URL` ở `.env`.

### 4. Công cụ Rust (tùy chọn)
```bash
# Nén & đóng gói kho phát âm
cargo run --release --manifest-path tools/audio-optimizer/Cargo.toml -- --input public/audio --pack --pack-out public

# Chạy Rust Axum Contribute Gateway
cp services/contribute-api/.env.example services/contribute-api/.env
cargo run --release --manifest-path services/contribute-api/Cargo.toml
```

---

## Kiểm thử & Đảm bảo chất lượng

```bash
# Kiểm tra kiểu TypeScript (client + Vite config)
npx tsc --noEmit
npx tsc -p tsconfig.node.json --noEmit

# Chạy toàn bộ 40 bộ Vitest (265 tests, gồm property-based, invariant & translation tests)
npm test

# Chạy toàn bộ 31 Rust tests (22 Axum API + 9 Audio CLI)
cargo test --manifest-path services/contribute-api/Cargo.toml
cargo test --manifest-path tools/audio-optimizer/Cargo.toml
```

### Phạm vi kiểm thử tự động
| Hạng mục | Tệp kiểm thử | Trọng tâm kiểm chứng |
| :--- | :--- | :--- |
| **Thuộc tính & Bất biến** | `tests/unit/bug-regression-properties.test.ts`, `tests/unit/implicit-invariants.test.ts` | Property-based fuzzing (NFC/caron, `ƀ→b`, allowlist audio, CSV injection, Quiz sparse options, pagination partition, Supabase merge, Router) |
| **Hiệu năng & Tìm kiếm** | `tests/unit/search-scale.test.ts`, `tests/unit/golden-search.test.ts`, `tests/unit/dictionary-store.test.ts` | Benchmark 25.000 mục `< 10 ms` p95, IndexedDB & cloud overlay |
| **Bảo mật** | `tests/security/xss-security.test.ts`, `tests/security/security-remediation.test.ts`, `tests/security/smoke.test.ts` | Chống XSS, allowlist audio, CSP, secret hygiene |
| **Dịch thuật & Phương ngữ** | `tests/unit/translation.test.ts`, `tests/features/home.test.ts` | Máy dịch cục bộ 2 chiều, cầu nối VOV4 ⇄ Đăk Tô, truy xuất few-shot `selectRelevantExamples`, giao diện translator |
| **Dashboard & Supabase** | `tests/features/dashboard.test.ts`, `tests/unit/supabase-service.test.ts`, `tests/unit/dashboard-*.test.ts` | Auth admin `user_id`, CRUD 4 tab, bulk actions, import modal, incremental sync, race-safe queue |
| **Tính năng PWA** | `tests/features/{home,quiz,games,contribute,onboarding,chat-navbar}.test.ts` | Luồng tra cứu, thi, 4 mini-game Canvas, thu âm hàng loạt, a11y |
| **Service Worker & Rust** | `tests/integration/service-worker.test.ts`, `services/contribute-api`, `tools/audio-optimizer` | Cache isolation, delta audio pack, XFF/rate-limit/magic-bytes/disk-quota |

---

## Giấy phép

Phát hành theo giấy phép [MIT](LICENSE).
