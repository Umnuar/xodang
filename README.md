<div align="center">

# Từ Điển Xơ Đăng – Tiếng Việt

### *Nền Tảng Tra Cứu Song Ngữ, Học Tập Ngoại Tuyến & Quản Trị Ngữ Liệu Xơ Đăng (Web PWA + Supabase + Rust)*

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7.3-3178c6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/vitest-252%20passed-22c55e?style=flat-square&logo=vitest)](tests/)
[![Rust Tests](https://img.shields.io/badge/rust%20tests-31%20passed-f97316?style=flat-square&logo=rust)](services/contribute-api/)
[![PWA Offline-First](https://img.shields.io/badge/PWA-Offline--First-f59e0b?style=flat-square&logo=pwa)](src/service-worker.ts)
[![Zero Runtime Deps](https://img.shields.io/badge/frontend%20runtime%20deps-0-1e7e48?style=flat-square)](package.json)
[![WCAG 2.2](https://img.shields.io/badge/WCAG%202.2-AA%20%2F%20AAA-4ade80?style=flat-square)](docs/design/dark-mode-tokens.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey?style=flat-square)](LICENSE)

[English](README.en.md) • **Tiếng Việt** • **[Ứng dụng trực tuyến](https://umnuar.github.io/xodang/)** • **[Nhật ký thay đổi](CHANGELOG.md)** • **[Design Tokens](docs/design/dark-mode-tokens.md)** • **[Chính sách bảo mật](SECURITY.md)**

</div>

---

## Tổng quan

**Từ Điển Xơ Đăng** (`tudien-xedang`) là ứng dụng web **Progressive Web App (PWA)** phục vụ tra cứu song ngữ Việt – Xơ Đăng, luyện tập tương tác, thu thập giọng đọc bản địa và quản trị ngữ liệu ngôn ngữ Xơ Đăng (ngữ hệ Môn-Khmer, khu vực Bắc Tây Nguyên).

### Kiến trúc & Đặc điểm kỹ thuật cốt lõi

- **Zero Frontend Runtime Dependencies:** 100% TypeScript (`strict`) và Native Web APIs; `package.json` chỉ chứa `devDependencies` cho biên dịch và kiểm thử.
- **Khởi động tức thì & Offline-First 2 lớp (Static Pack + IndexedDB + Supabase Overlay):**
  - Giao diện Trang chủ hiển thị ngay từ **Static Pack + IndexedDB** (`0 ms` chặn màn hình, đăng ký Service Worker ngay đầu `bootstrap()`).
  - Đồng bộ nền với **Supabase PostgreSQL** bằng cơ chế **Signature Check** (~80 byte kiểm tra `count + updated_at` mới nhất) — bỏ qua tải lại khi dữ liệu không đổi, và tải song song (`concurrency = 4`, chỉ lấy 10 cột cần thiết) khi có cập nhật.
- **Tìm kiếm ngữ âm Xơ Đăng trên Web Worker (`< 10 ms` p95 ở 25.000 mục):**
  - Inverted Index chạy trên `search.worker.ts` với chuẩn hóa Unicode NFC, bảo toàn tổ hợp dấu Xơ Đăng (`ơ̆`, `ŏ`, `ê̆`, `ă`, `ĭ`, `ŭ`), tự động chuyển đổi lỗi caron → breve và hỗ trợ tìm không dấu cả phụ âm đặc thù (`đ/Đ → d/D`, `ƀ/Ƀ → b/B`).
- **Admin Dashboard 4 tab (`#dashboard` / `#admin`, lazy-loaded):**
  - Quản lý trực tiếp 8 bảng PostgreSQL trên Supabase (`dictionary_entries`, `contributions`, `quiz_items`, `game_items`, `chat_faqs`, `p0_reviews`, `kwic_decisions`, `admin_users`) kèm duyệt đóng góp nguyên tử (RPC `approve_contribution` / `reject_contribution`), phát audio tại chỗ không mất form, biểu đồ SVG thuần, và bố cục mobile bottom-sheet.
- **Học tập & Trò chơi độc lập:**
  - Học Flashcard / Trắc nghiệm (`#quiz`), Chatbot FAQ ngoại tuyến (`#chat`), Đóng góp từ vựng & thu âm hàng loạt có hàng đợi offline (`#contribute`), và Cổng 4 mini-game Canvas độc lập (`games.html`: Lật Thẻ, Mưa Từ Vựng, Bảo Vệ Làng, Nông Trại Số) kèm chứng chỉ Canvas & bảng xếp hạng.
- **Nhận diện giọng nói tiếng Việt 3 tầng (`On-Device → Keyboard → Lazy Whisper WASM`):**
  - Ưu tiên Web Speech API cục bộ (`0 KB`), fallback mic bàn phím hệ điều hành (`0 MB`), và chỉ tải lười Whisper Tiny (`q8`, WASM) trong Web Worker khi người dùng chọn.
- **Hybrid Binary Audio Pack & Rust Tooling:**
  - `1,261` tệp giọng đọc bản địa được nén Opus VoIP 24 kbps bằng Rust CLI ([tools/audio-optimizer](tools/audio-optimizer/)) từ `40.38 MB` xuống `8.23 MiB` (`-78.64%`), đóng gói thành `audio-pack.bin` + `audio-pack.index.json` (tải 1 HTTP request, đồng bộ delta FNV-1a).
  - Kèm HTTP Gateway Rust Axum tùy chọn ([services/contribute-api](services/contribute-api/)) có xác thực magic bytes, chống spoofing XFF, bounded rate-limit và disk quota.

---

## Kiến trúc hệ thống

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                   Web PWA Client (Vite 6 + Pure TypeScript)                │
├──────────────────┬────────────────┬──────────────┬────────────┬────────────┤
│  Home & Search   │  Study & Quiz  │  Games Portal│ Contribute │  Dashboard │
│ (Initial Chunk)  │ (Lazy Import)  │ (games.html) │(LazyChunk) │(#dashboard)│
└────────┬─────────┴────────┬───────┴──────┬───────┴─────┬──────┴─────┬──────┘
         │                  │              │             │            │
         ▼                  ▼              ▼             ▼            ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                      Offline-First & Worker Runtime                        │
├──────────────────────┬──────────────────────────┬──────────────────────────┤
│ Search Web Worker    │ DictionaryStore (IDB)    │ Service Worker & Audio   │
│ Inverted Index + NFC │ Static Pack + Cloud Sig  │ Cache-First + Pack Delta │
└──────────┬───────────┴────────────┬─────────────┴─────────────┬────────────┘
           │                        │                           │
           ▼                        ▼                           ▼
┌──────────────────────┐ ┌────────────────────────┐ ┌────────────────────────┐
│ Supabase PostgreSQL  │ │ Supabase Storage       │ │ Rust Axum Gateway      │
│ 8 Tables + RLS + RPC │ │ contributions-audio    │ │ (Optional A2 Forwarder)│
└──────────────────────┘ └────────────────────────┘ └────────────────────────┘
```

---

## Cấu trúc thư mục

```text
.
├── .github/workflows/          # CI (test/build/rust) & Deploy GitHub Pages
├── docs/
│   ├── audits/                 # Báo cáo kiểm toán Security, Performance, UI/UX
│   ├── design/                 # Design tokens Light & Graphite Dark Mode (WCAG 2.2)
│   └── ...                     # Ngữ pháp tiếng Xơ Đăng, tài liệu kiểm duyệt & kế hoạch
├── public/
│   ├── audio/                  # 1,261 tệp giọng đọc bản địa (.webm)
│   ├── data/                   # Static pack từ điển & shard dữ liệu Dashboard
│   ├── fonts/be-vietnam-pro/   # Font self-hosted hỗ trợ đầy đủ dấu tiếng Xơ Đăng
│   ├── audio-pack.bin          # Gói nhị phân âm thanh cho tải offline 1 request
│   ├── audio-pack.index.json   # Bảng offset/length/FNV-1a hash cho delta sync
│   ├── manifest.json           # Cấu hình PWA manifest
│   └── offline.html / .js      # Trang dự phòng ngoại tuyến (CSP không inline script)
├── scripts/                    # Build dashboard data, seed Supabase, snapshot & audit CLI
├── services/contribute-api/    # Rust Axum Contribute Gateway (Docker + 22 tests)
├── src/
│   ├── components/             # Navbar, footer, install-modal, offline-indicator, toast
│   ├── features/               # home, quiz, games, contribute, chat, onboarding, dashboard
│   ├── services/               # dictionary, search.worker, sheets, supabase, offline-sync, speech, whisper-stt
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

### 3. Công cụ Rust (tùy chọn)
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

# Chạy toàn bộ 39 bộ Vitest (252 tests, gồm property-based & invariant tests)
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
| **Dashboard & Supabase** | `tests/features/dashboard.test.ts`, `tests/unit/supabase-service.test.ts`, `tests/unit/dashboard-*.test.ts` | Auth admin `user_id`, CRUD 4 tab, race-safe queue sync, audio in-place |
| **Tính năng PWA** | `tests/features/{home,quiz,games,contribute,onboarding,chat-navbar}.test.ts` | Luồng tra cứu, thi, 4 mini-game Canvas, thu âm hàng loạt, a11y |
| **Service Worker & Rust** | `tests/integration/service-worker.test.ts`, `services/contribute-api`, `tools/audio-optimizer` | Cache isolation, delta audio pack, XFF/rate-limit/magic-bytes/disk-quota |

---

## Giấy phép

Phát hành theo giấy phép [MIT](LICENSE).
