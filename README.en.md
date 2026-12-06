<div align="center">

# Sedang – Vietnamese Dictionary

### *Bilingual Lookup, AI-Assisted Two-Way Translation, Offline-First Learning & Language Preservation (Web PWA + Supabase + Cloudflare Workers + Rust)*

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7.3-3178c6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/vitest-265%20passed-22c55e?style=flat-square&logo=vitest)](tests/)
[![Rust Tests](https://img.shields.io/badge/rust%20tests-31%20passed-f97316?style=flat-square&logo=rust)](services/contribute-api/)
[![PWA Offline-First](https://img.shields.io/badge/PWA-Offline--First-f59e0b?style=flat-square&logo=pwa)](src/service-worker.ts)
[![Zero Runtime Deps](https://img.shields.io/badge/frontend%20runtime%20deps-0-1e7e48?style=flat-square)](package.json)
[![WCAG 2.2](https://img.shields.io/badge/WCAG%202.2-AA%20%2F%20AAA-4ade80?style=flat-square)](docs/design/dark-mode-tokens.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-lightgrey?style=flat-square)](LICENSE)

**English** • [Tiếng Việt](README.md) • **[Live App](https://umnuar.github.io/xodang/)** • **[Changelog](CHANGELOG.md)** • **[Upgrade Report](docs/bao-cao-nang-cap-he-thong.md)** • **[Design Tokens](docs/design/dark-mode-tokens.md)** • **[Security Policy](SECURITY.en.md)**

</div>

---

## Overview

**Sedang – Vietnamese Dictionary** (`tudien-xedang`) is an offline-first **Progressive Web App (PWA)** for bilingual Vietnamese ⇄ Sedang (Xơ Đăng, Mon-Khmer, Northern Central Highlands of Vietnam) lookup, **two-way translation** (0 ms local engine + AI RAG via Cloudflare Worker), interactive study, native pronunciation collection, and editorial corpus management.

### Core Engineering Highlights

- **Zero Frontend Runtime Dependencies:** Pure TypeScript (`strict`) and Native Web APIs; `package.json` contains only build and test `devDependencies`.
- **Instant Boot & 2-Layer Offline-First Sync (Static Pack + IndexedDB + Supabase Overlay):**
  - The home screen renders immediately from **Static Pack + IndexedDB** without blocking on network, and registers the Service Worker at the start of `bootstrap()`.
  - Background **Incremental Sync** against Supabase PostgreSQL: a ~80-byte signature check (`count + latest updated_at`), then `updated_at > lastSyncedAt` delta fetches (a few KB per change, full fallback on hard deletes) — keeps the free-tier 5 GB egress budget serving tens of thousands of visits.
- **Two-Way Translator on the Home Screen (`9c635bb..f2edf23`):**
  - Google-Translate-style 2-pane UI: instant Vietnamese ⇄ Sedang direction switch, voice input, Sedang character keyboard, 2,000-character limit.
  - **0 ms local engine** ([translation.service.ts](src/services/translation.service.ts)): exact match → longest-phrase stitching (up to 6 words) with punctuation and capitalization preservation, NFC and curly-quote normalization, multi-word proper nouns kept intact.
  - **VOV4 (Tu Mơ Rông) ⇄ Dak To (2008) dialect bridge:** automatic vowel conversion (`oăng ↔ óang`, `eăng ↔ éang`, `iâng ↔ íêng`, `uăn ↔ úan`, `ƀ ↔ 'b`) without mistranslating Vietnamese proper nouns.
  - Pasting a long paragraph (≥ 5 words) auto-extracts up to **16 vocabulary cards** found in the text (with pronunciation & examples) instead of a "not found" error.
- **AI Paragraph Translation via RAG (Cloudflare Worker, `a7a48e7..f2edf23`):**
  - [ai-translate-worker.js](workers/ai-translate-worker.js) proxy keeps API keys server-side, rate-limits 20 req/min/IP, uses Smart Placement with automatic fallback chain **Gemini 2.5 Flash → Groq Llama 3.3 70B → Cloudflare Workers AI**.
  - Injects a **Sedang grammar summary** (3-number pronouns, `dêi` possessive, nominalizers) and the **5 most similar bilingual example sentences** retrieved from the `example_viet ↔ example_ethnic` corpus ([ai-translation.service.ts](src/services/ai-translation.service.ts)) as few-shot.
- **Web Worker Phonetic Search (`< 10 ms` p95 at 25,000 entries):**
  - Inverted index in `search.worker.ts` with Unicode NFC normalization, Sedang combining diacritic preservation (`ơ̆`, `ŏ`, `ê̆`, `ă`, `ĭ`, `ŭ`), automatic caron-to-breve orthography repair, and accent-insensitive fallback including `đ/Đ → d/D` and `ƀ/Ƀ → b/B`.
- **4-Tab Admin & Editorial Dashboard (`#dashboard` / `#admin`, lazy-loaded):**
  - Direct management of 8 normalized Supabase tables (`dictionary_entries`, `contributions`, `quiz_items`, `game_items`, `chat_faqs`, `p0_reviews`, `kwic_decisions`, `admin_users`) with atomic moderation RPCs (`approve_contribution` / `reject_contribution`), in-place audio playback, zero-dependency SVG charts, and mobile bottom-sheet modals.
  - **Overview tab with live Supabase KPIs** (parallel `HEAD + count=exact` on 4 tables), quick-action bar, 10 recent changes, and a **corpus health table** (has audio / IPA / example / multi-source verification) that deep-links into filtered views.
  - **Bulk actions & mass import:** select rows or whole pages to verify/hide/unhide/delete in 100–200 record batches; an import modal accepts `.csv`/`.json` or pasted text with auto column detection, NFC & caron → breve normalization, and a 10-row preview.
  - **Mobile bottom nav (4 tabs, `≤ 900px`)** with pending-contribution badges.
- **Interactive Learning & Standalone Games Portal:**
  - Flashcards & Quiz (`#quiz`), offline FAQ Chatbot (`#chat`), single/batch audio & vocabulary contribution with offline outbox (`#contribute`), and a standalone 4-minigame Canvas portal (`games.html`) with Canvas certificates and leaderboards.
- **3-Tier Offline Vietnamese STT (`On-Device → Keyboard → Lazy Whisper WASM`):**
  - Prefers on-device Web Speech (`0 KB`), falls back to OS keyboard dictation (`0 MB`), and lazy-loads Whisper Tiny (`q8`, WASM) in a Web Worker only on explicit user opt-in.
- **Hands-off Supabase Free tier operations:**
  - [supabase-keepalive.yml](.github/workflows/supabase-keepalive.yml) pings PostgREST twice a week to prevent 7-day project pausing.
  - [sync-supabase-audio.yml](.github/workflows/sync-supabase-audio.yml) automatically pulls approved audio from Supabase Storage, normalizes to `.webm` via `ffmpeg`, repacks `audio-pack.bin`, and only updates `audio_url` after GitHub Pages returns HTTP 200.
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

```ini
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_AI_TRANSLATE_URL=https://YOUR_CLOUDFLARE_WORKER.workers.dev
VITE_DATA_BASE_URL=./data
VITE_AUDIO_BASE_URL=./audio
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

### 3. Deploy the AI Translate Worker (optional, powers the "AI smooth translation" button)
```bash
cd workers
npx wrangler deploy
# Upload API keys (only for providers you use; Cloudflare Workers AI needs no extra key):
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GROQ_API_KEY
```
Details in [docs/ai-translate-setup.md](docs/ai-translate-setup.md). Put the Worker URL into `VITE_AI_TRANSLATE_URL` in `.env`.

### 4. Verification & Test Suite
```bash
npx tsc --noEmit
npx tsc -p tsconfig.node.json --noEmit
npm test   # 40 files / 265 tests, incl. property-based, invariant & translation tests
cargo test --manifest-path services/contribute-api/Cargo.toml
cargo test --manifest-path tools/audio-optimizer/Cargo.toml
```

---

## License

Released under the [MIT License](LICENSE).
