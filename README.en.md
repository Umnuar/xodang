<div align="center">

# Sedang – Vietnamese Dictionary

### *Bilingual Lookup, Offline-First Learning & Language Preservation Platform (Web PWA + Supabase + Rust)*

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7.3-3178c6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/vitest-252%20passed-22c55e?style=flat-square&logo=vitest)](tests/)
[![Rust Tests](https://img.shields.io/badge/rust%20tests-31%20passed-f97316?style=flat-square&logo=rust)](services/contribute-api/)
[![PWA Offline-First](https://img.shields.io/badge/PWA-Offline--First-f59e0b?style=flat-square&logo=pwa)](src/service-worker.ts)
[![Zero Runtime Deps](https://img.shields.io/badge/frontend%20runtime%20deps-0-1e7e48?style=flat-square)](package.json)
[![WCAG 2.2](https://img.shields.io/badge/WCAG%202.2-AA%20%2F%20AAA-4ade80?style=flat-square)](docs/design/dark-mode-tokens.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey?style=flat-square)](LICENSE)

**English** • [Tiếng Việt](README.md) • **[Live App](https://umnuar.github.io/xodang/)** • **[Changelog](CHANGELOG.md)** • **[Design Tokens](docs/design/dark-mode-tokens.md)** • **[Security Policy](SECURITY.en.md)**

</div>

---

## Overview

**Sedang – Vietnamese Dictionary** (`tudien-xedang`) is an offline-first **Progressive Web App (PWA)** built for bilingual Vietnamese – Sedang (Xơ Đăng, Mon-Khmer language family, Northern Central Highlands of Vietnam) lookup, interactive study, native pronunciation collection, and editorial corpus management.

### Core Engineering Highlights

- **Zero Frontend Runtime Dependencies:** Pure TypeScript (`strict`) and Native Web APIs; `package.json` contains only build and test `devDependencies`.
- **Instant Boot & 2-Layer Offline-First Sync (Static Pack + IndexedDB + Supabase Overlay):**
  - The home screen renders immediately from **Static Pack + IndexedDB** without blocking on network requests, and registers the Service Worker at the start of `bootstrap()`.
  - Background cloud sync against **Supabase PostgreSQL** performs a lightweight **~80-byte signature check** (`count + latest updated_at`) before downloading; when changed, it fetches narrowed columns in parallel (`concurrency = 4`).
- **Web Worker Phonetic Search (`< 10 ms` p95 at 25,000 entries):**
  - Inverted index in `search.worker.ts` with Unicode NFC normalization, Sedang combining diacritic preservation (`ơ̆`, `ŏ`, `ê̆`, `ă`, `ĭ`, `ŭ`), automatic caron-to-breve orthography repair, and accent-insensitive fallback including `đ/Đ → d/D` and `ƀ/Ƀ → b/B`.
- **4-Tab Admin & Editorial Dashboard (`#dashboard` / `#admin`, lazy-loaded):**
  - Direct management of 8 normalized Supabase tables (`dictionary_entries`, `contributions`, `quiz_items`, `game_items`, `chat_faqs`, `p0_reviews`, `kwic_decisions`, `admin_users`) with atomic moderation RPCs (`approve_contribution` / `reject_contribution`), in-place audio playback, zero-dependency SVG charts, and mobile bottom-sheet modals.
- **Interactive Learning & Standalone Games Portal:**
  - Flashcards & Quiz (`#quiz`), offline FAQ Chatbot (`#chat`), single/batch audio & vocabulary contribution with offline outbox (`#contribute`), and a standalone 4-minigame Canvas portal (`games.html`) with Canvas certificates and leaderboards.
- **3-Tier Offline Vietnamese STT (`On-Device → Keyboard → Lazy Whisper WASM`):**
  - Prefers on-device Web Speech (`0 KB`), falls back to OS keyboard dictation (`0 MB`), and lazy-loads Whisper Tiny (`q8`, WASM) in a Web Worker only on explicit user opt-in.
- **Hybrid Binary Audio Pack & Rust Tooling:**
  - `1,261` native `.webm` recordings compressed to Opus VoIP 24 kbps (`40.38 MB` → `8.23 MiB`, `-78.64%`) via a zero-crate Rust CLI ([tools/audio-optimizer](tools/audio-optimizer/)), packed into `audio-pack.bin` + `audio-pack.index.json` (single-request download + FNV-1a delta sync).
  - Optional hardened Rust Axum gateway ([services/contribute-api](services/contribute-api/)) with magic-byte verification, trusted-proxy XFF validation, bounded rate limiting, and disk quotas.

---

## System Architecture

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

## Setup & Development

### Prerequisites
- **Web PWA:** Node.js `>= 20.0.0`, npm `>= 9.0.0`
- **Rust Tooling (optional):** `rustc` / `cargo`, `ffmpeg` & `ffprobe`

### 1. Run the Web PWA locally
```bash
git clone https://github.com/Umnuar/xodang.git
cd xodang
npm ci
cp .env.example .env
```

```bash
# Development server at http://localhost:3000
npm run dev

# Production build to dist/ (auto-injects CSP from .env via loadEnv)
npm run build
npm run preview
```

### 2. Initialize Supabase (Dashboard & Contributions)
1. Execute [supabase/schema.sql](supabase/schema.sql) in the Supabase SQL Editor.
2. Create an admin user in **Authentication → Users** and insert their `user_id` and `email` into `public.admin_users`.
3. Seed the initial dictionary dataset locally using your Service Role Key (never expose this key to the client):
```bash
SUPABASE_URL=https://YOUR_PROJECT.supabase.co SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY npm run seed:supabase
```

### 3. Verification & Test Suite
```bash
npx tsc --noEmit
npx tsc -p tsconfig.node.json --noEmit
npm test
cargo test --manifest-path services/contribute-api/Cargo.toml
cargo test --manifest-path tools/audio-optimizer/Cargo.toml
```

---

## License

Released under the [MIT License](LICENSE).
