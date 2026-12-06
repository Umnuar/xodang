<div align="center">

# Security Policy

### *Source Security Standards, Defense-in-Depth Architecture & Vulnerability Disclosure*

[![Security Policy](https://img.shields.io/badge/Security_Policy-Active-22c55e?style=flat-square&logo=shield)](https://github.com/Umnuar/xodang/security)
[![Private Reporting](https://img.shields.io/badge/Reporting-GitHub_Private_Advisory-3b82f6?style=flat-square&logo=github)](https://github.com/Umnuar/xodang/security/advisories/new)
[![Severity Standard](https://img.shields.io/badge/Severity-CVSS_v3.1-6366f1?style=flat-square)](https://www.first.org/cvss/)

**English** • [Tiếng Việt](SECURITY.md) • **[Report a Vulnerability Privately](https://github.com/Umnuar/xodang/security/advisories/new)**

</div>

---

The **Sedang – Vietnamese Dictionary** (`tudien-xedang`) project follows **OWASP ASVS** defense-in-depth practices across the Web PWA client, Supabase PostgreSQL/Storage backend, and optional Rust tooling.

---

## 1. Supported Versions

| Version | Supported | Scope | Policy |
| :---: | :---: | :--- | :--- |
| **10.0.x** | Yes | Web PWA (`src/`), Supabase Schema (`supabase/schema.sql`), Rust Tooling & Contribute Gateway (`services/contribute-api`, `tools/audio-optimizer`) | Priority P0/P1 patches on `main` |
| **< 10.0.0** | No | Legacy versions | End of life; upgrade to latest `main` |

---

## 2. Responsible Disclosure

Please report vulnerabilities privately via **GitHub Private Security Advisory**:
- **[Create a Private Security Advisory](https://github.com/Umnuar/xodang/security/advisories/new)**

> [!WARNING]
> Do **not** open public Issues, Pull Requests, or publish exploit PoCs before a verified fix is released.

### Target Response SLA

| Severity (CVSS v3.1) | Score | Acknowledgement | Target Patch Window |
| :--- | :---: | :---: | :--- |
| **Critical** | 9.0 – 10.0 | ≤ 24 hours | ≤ 48 hours |
| **High** | 7.0 – 8.9 | ≤ 48 hours | ≤ 72 hours |
| **Medium** | 4.0 – 6.9 | ≤ 72 hours | 7–14 days |
| **Low** | 0.1 – 3.9 | ≤ 5 days | Next scheduled release |

### Out of Scope
- Public client-side `VITE_SUPABASE_ANON_KEY` (protected by PostgreSQL Row Level Security) and legacy read-only referrer-restricted Google Sheets keys.
- Denial-of-service (DoS/DDoS) testing against GitHub Pages or third-party infrastructure.
- Issues affecting obsolete browsers lacking Web Crypto, ES2022, or `CacheStorage`.

---

## 3. Implemented Defense-in-Depth Controls

- **Zero Frontend Runtime Dependencies & Pinned CI:** `package.json` ships zero runtime dependencies; builds use `npm ci`, `cargo --locked`, and SHA-pinned GitHub Actions.
- **Strict CSP & Client Sanitization:** [vite.config.ts](vite.config.ts) injects CSP meta headers from `loadEnv()` into `index.html` and `games.html`; [public/offline.html](public/offline.html) loads external [public/offline.js](public/offline.js) (no inline script); all dynamic UI renders via `createElement` + `textContent`; `getAudioUrl()` enforces strict HTTPS origin/bucket allowlisting; `escapeCsvCell()` neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Supabase RLS & Atomic Moderation ([supabase/schema.sql](supabase/schema.sql)):** RLS enabled on all 8 tables; `is_admin()` verifies `auth.uid()` against `admin_users.user_id`; `anon` cannot read `is_hidden` entries or `contributions` (`Prefer: return=minimal`); moderation runs inside row-locked RPCs (`approve_contribution`, `reject_contribution`); `contributions-audio` enforces `10 MB` cap, `allowed_mime_types`, and `^uploads/YYYY-MM-DD/...` path validation; admin tokens live in `sessionStorage` with explicit revocation on sign-out.
- **Rust Axum Gateway & CLI Hardening:** Real magic-byte inspection (WebM, MP4/M4A, OGG, MP3, WAV, FLAC), `ConnectInfo<SocketAddr>` + right-to-left `TRUSTED_PROXIES` anti-XFF-spoofing, bounded `RateLimiter` with eviction, concurrency `Semaphore`, disk quota (`507`) & journal cap, FFmpeg timeouts, non-root Docker user (`appuser`).

---

## 4. Emergency Key Rotation

1. Rotate `SUPABASE_SERVICE_ROLE_KEY` in Supabase Project Settings → API if ever exposed (this key is strictly for local seeding and must never be bundled in client code).
2. Rotate any compromised GitHub Actions Secrets and re-run the deployment workflow.
3. Audit Supabase and Cloud Console logs for anomalous requests.

---

<div align="center">
  <sub>System security is the foundation for long-term language preservation.</sub>
</div>
