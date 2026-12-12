# Implementation Plan: Learner User Management, Study Progress Sync & Unified Certificates (`user-learning-profile-certificates`)

- **Task Name (`<TASK_NAME>`)**: `user-learning-profile-certificates`
- **Task Type**: `Feature`
- **Source Input**: `User Request`
- **Target Branch (for `roadmap`)**: `roadmap/user-learning-profile-certificates`
- **Full Test Command**: `npm test`
- **Typecheck / Lint Command**: `npx tsc --noEmit`
- **Total Implementation Steps**: `11` (plus Final Verification Gate)

---

## 1. Context & Goal
Currently, learner progress and achievements are fragmented across unauthenticated, single-device `localStorage` keys: flashcard mastery lives in a global `studyProgressByTopic` key without user ownership, quiz submissions (`src/features/quiz/quiz.ts`) are not persisted and cannot issue certificates, and game scores/certificates (`src/features/games/leaderboard.ts`, `src/features/games/certificate.ts`) rely on an unverified editable string (`xedang_current_user`) with no cross-device sync or central profile view.

This plan introduces a **Hybrid Offline-First + Supabase Auth learner management system** so learners can continue studying immediately as guests and optionally sign up/sign in with Email + Password to automatically merge and sync their **3 learning sources** (Flashcards across 32 topics, Quiz attempt history, and 4-Game scores/badges) plus **unified Game & Quiz (`>= 80%`) certificates** across devices. It adds a lazy-loaded **`#profile`** learner hub on the main navigation bar (zero extra bytes on Home boot for low-end devices) and a read-only **Learners & Certificates** tab in the Admin Dashboard.

## 2. Assumptions
- `ASM-01`: Learner accounts use the existing Supabase project (`APP_CONFIG.SUPABASE_URL`, `APP_CONFIG.SUPABASE_ANON_KEY` in `src/services/supabase.service.ts:243-253`) via Supabase Auth REST (`/auth/v1/signup`, `/auth/v1/token`, `/auth/v1/logout`) with **zero new npm dependencies**.
- `ASM-02`: Learner authentication state is strictly isolated from Admin authentication (`xd_sb_learner_session_v1` vs. `xd_sb_admin_session_v1` in `src/services/supabase-admin.service.ts:65`); logging in/out as a learner never grants admin privileges and never clears an active admin session.
- `ASM-03`: Unauthenticated learners remain 100% functional offline and online via local storage; signing in merges pre-existing local flashcards, quiz history, game stats, and certificates with cloud records using deterministic union/max rules without data loss.
- `ASM-04`: Quiz certificates are awarded when a learner completes a quiz with `total >= 5` and `Math.round((score / total) * 100) >= 80`, using the canonical `XEDANG-EDU-...` serial code format from `src/features/games/certificate.ts:150`.
- `ASM-05`: If `supabase/migrations/003_learner_profiles_progress_certificates.sql` has not yet been applied in production Supabase SQL Editor, both learner cloud sync and the Admin Dashboard Learners tab degrade gracefully via `isMissingTableResponse()` (`src/services/supabase.service.ts:232-241`) without runtime errors or data loss.
- `ASM-06`: Existing test suites (`npm test`: 46 files / 371 passed) and low-end device constraints (`body.lite-mode`, zero `backdrop-filter: blur()`, `content-visibility: auto`, lazy route splitting) must remain green with zero regressions.

## 3. Non-Goals (Out of Scope — YAGNI)
- Third-party OAuth providers (Google/Facebook/Zalo), SMS OTP, or password-less magic links.
- Public cross-user social profiles, global cloud leaderboards, friend lists, or real-time WebSocket presence.
- Admin mutation/deletion/password-reset of learner accounts (Admin Dashboard Learners tab is strictly read-only summary + search/pagination with masked emails).
- Server-side PDF certificate rendering or external storage upload of certificate PNGs (certificates remain compact JSON metadata rendered on-demand via HTML5 Canvas, keeping storage and low-end RAM minimal).
- Modifying existing translation, dictionary, chatbot, or contribution tables/workflows.

## 4. Current State & Codebase Grounding (`file:start-end` Read)
| File Path (`verified on disk`) | Lines Read | Current Responsibility & Relevant Symbols |
| :--- | :---: | :--- |
| `package.json` | `1-23` | Verified commands: `npm test` (`vitest run`), `npx tsc --noEmit`, `npm run build` (`tsc && vite build`). |
| `supabase/schema.sql` | `1-200` | 8 functional tables + `public.is_admin()` helper (`186-200`) + `pgcrypto` + strict RLS pattern. |
| `src/shared/constants/storage-keys.ts` | `1-16` | Centralized `STORAGE_KEYS` (`STUDY_PROGRESS_BY_TOPIC`, `GAME_USERS`, `GAME_CURRENT_USER`, `GAME_CERTIFICATES`). |
| `src/services/storage.service.ts` | `1-139` | Local JSON helpers + `loadStudyProgress()` (`101-127`) & `saveStudyProgress()` (`129-139`). |
| `src/services/supabase.service.ts` | `1-280` | Public Supabase config (`getSupabaseBaseConfig`, `isSupabaseConfigured`), `isMissingTableResponse` (`232-241`), REST helpers. |
| `src/services/supabase-admin.service.ts` | `1-120` | Isolated admin session (`SESSION_STORAGE_KEY = 'xd_sb_admin_session_v1'` at `65`) and Dashboard-only CRUD/metrics exports. |
| `src/features/games/certificate.ts` | `1-180` | `CertificateRecord` (`7-15`), `getSavedCertificates` (`31-33`), `saveCertificate` (`35-45`), `renderCertificateCanvas` (`160-164`). |
| `src/features/games/leaderboard.ts` | `1-250` | Local `UserProfile`, `recordGameScore` (`60-105`), `getUserBadges` (`127-219`), `showCertificatesModal`. |
| `src/features/games/games.ts` | `1-120` | Standalone games portal controller (`initGames` `78-120`), reads/writes `STORAGE_KEYS.GAME_CURRENT_USER`. |
| `src/games-app.ts` | `1-120` | Standalone `games.html` bootstrap & `.games-portal-bar` header (`62-76`). |
| `src/features/quiz/quiz.ts` | `710-795` | `showQuizResults()` (`722-781`) evaluates and displays score only; does not persist history or award certificates. |
| `src/features/quiz/quiz.html` | `180-280` | `#quizResult` result card (`244-280`) where the Quiz Certificate CTA mounts cleanly. |
| `src/features/quiz/flashcard.ts` | `1-65, 160-255` | Calls `loadStudyProgress()` (`28`) and `saveStudyProgress()` (`60, 167, 249`). |
| `src/router.ts` | `1-47` | `HashRouter` registers `['home', 'contribute', 'quiz', 'game', 'dashboard']` (`45-47`). |
| `src/main.ts` | `1-362` | `LAZY_ROUTES` (`19`), `ensureRouteLoaded` (`84-134`), `mountMarkup` (`190-241`), `bootstrap` (`283-356`). |
| `src/components/navbar/navbar.html` | `1-111` | Desktop `.desktop-menu` (`16-57`), `.navbar-actions` (`59-74`), `.mobile-bottom-nav` (`78-111`). |
| `src/components/navbar/navbar.ts` | `1-139` | `setActiveNavLink` (`22-34`), `showSection` (`53-74`), `initNavbar` (`76-139`). |
| `src/features/dashboard/dashboard-types.ts` | `1-120` | `DashboardTabId` (`1`: `'overview' \| 'contributions' \| 'dictionary' \| 'content'`). |
| `src/features/dashboard/dashboard-labels.ts` | `130-184` | `DASHBOARD_NAV_ITEMS` (`136-145`) drives sidebar and mobile bottom navigation. |
| `src/features/dashboard/dashboard.ts` | `1-120` | Dashboard tab router & `createInitialUiState()` (`74-117`). |

## 5. Chosen Design & Blast Radius
- **Chosen Approach**:
  1. **Additive Relational Schema (`003_learner_profiles_progress_certificates.sql`)**: Add 5 dedicated learner tables (`learner_profiles`, `learner_study_progress`, `learner_quiz_attempts`, `learner_certificates`, `learner_game_stats`) keyed to `auth.users(id)` with strict RLS (`user_id = auth.uid()` for learners; `public.is_admin()` read-only `SELECT` for Dashboard admins).
  2. **Offline-First Unified Sync Layer**: Keep existing `localStorage` keys backward-compatible while layering `learner-types.ts`, `learner-merge.ts` (pure union/max conflict resolution), `learner-auth.service.ts` (isolated learner JWT + refresh), and `learner-sync.service.ts` (debounced background cloud upsert + full pull/merge on login & `online` reconnect + JSON export/import backup).
  3. **Unified Certificate Engine**: Extend `CertificateRecord` with optional `sourceType?: 'game' | 'quiz'` and `certCode?: string` (defaulting to `'game'` for legacy records) and allow `renderCertificateCanvas()` to style both Game and Quiz (`>= 80%`) certificates seamlessly.
  4. **Zero-Boot-Cost Lazy `#profile` Hub + Admin Read-Only Tab**: Register `'profile'` in `HashRouter` and `LAZY_ROUTES` so initial Home load adds `0 KB`; expose a compact `Hồ sơ` link in Navbar & Games portal bar; add a 5th `learners` tab in Admin Dashboard using existing `.dash-table-wrap` auto-width tables and masked emails.
- **Caller / Contract Blast Radius** (verified via recursive `Select-String` across `src/`):
  - `loadStudyProgress` / `saveStudyProgress`: only called by `src/features/quiz/flashcard.ts:28,60,167,249` and unit tests (`tests/unit/legacy-storage.test.ts`). Signatures remain 100% backward-compatible.
  - `saveCertificate` / `getSavedCertificates`: called by `src/features/games/certificate.ts:36,289` and `src/features/games/leaderboard.ts:4,143,527,539,567`. Extending `CertificateRecord` with optional fields preserves all callers.
  - `recordGameScore`: called by `src/features/games/games.ts:766,805`. Signature remains unchanged.
  - `GAME_CURRENT_USER`: read/written by `src/features/games/games.ts:82,93,108,205` and `src/features/games/leaderboard.ts:49`. Syncing learner `displayName` to `GAME_CURRENT_USER` keeps Games and `#profile` unified.
  - `DASHBOARD_NAV_ITEMS`: consumed by `src/features/dashboard/dashboard.ts:840,889`; extending `DashboardTabId` with `'learners'` cleanly renders in both desktop sidebar and mobile drawer.
- **Rejected Alternatives (`<= 2`)**:
  1. *Single JSONB blob column on `learner_profiles` for all progress & certificates*: Rejected because concurrent updates from Quiz + Games + multi-device tabs would overwrite entire blobs and prevent indexed Admin Dashboard certificate queries/pagination.
  2. *Installing `@supabase/supabase-js` SDK*: Rejected because the codebase already uses lightweight native `fetch` REST helpers in `src/services/supabase.service.ts`, adding ~40 KB gzip would hurt low-end 1–2 GB RAM Android performance just optimized in `2125c13`.
- **UI/UX & Design Heuristics (Mandatory for Frontend / UI Tasks per `shared/contracts.md` §9)**:
  - *Hierarchy & Layout*: `#profile` opens with a scannable Identity & Sync Header Card (avatar initial, editable display name, clear sync status badge, primary Sign In/Sync action, secondary JSON Backup), followed by a 3-tab learning hub (`Tiến độ học`, `Chứng chỉ của tôi`, `Lịch sử & Huy hiệu`) using responsive CSS grids (`1 col` mobile `<= 640px`, `2–3 cols` desktop) with generous whitespace and `content-visibility: auto` on card lists.
  - *Systemic Consistency*: Reuses existing warm-heritage CSS tokens (`--bg-canvas`, `--bg-surface`, `--color-primary: #1e7e48`, `--border-subtle`, `--text-primary`), `openAccessibleModal`/`closeAccessibleModal` for the Email+Password auth dialog, `.dash-table-wrap` auto-width tables for Admin Learners tab, full Dark Mode parity, and zero `backdrop-filter: blur()` so `body.lite-mode` stays 60 FPS on weak devices.

---

## 6. Atomic Step Breakdown (`<= 200 Gross LOC` Per Step)

### Section 1: Learner Database Migration & Canonical Schema Update (Step 1)
- **Target Files**: `supabase/migrations/003_learner_profiles_progress_certificates.sql` `(new)`, `supabase/schema.sql`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Additive migrations, nullable/defaulted columns, 0 data loss, least-privilege `REVOKE ALL` + strict RLS (`user_id = auth.uid()` and `public.is_admin()` read-only), index optimization.
- **Graph Check**: `grep -rn "admin_users\|is_admin\|set_updated_at" supabase/`
- **Estimated Gross Diff**: `~135 LOC` (`supabase/schema.sql` additive block; `supabase/migrations/**` excluded per `roadmap` DIFF GATE)
- **Target Signatures / Contract Changes**:
  ```sql
  -- 5 additive tables under public.* (all referencing auth.users(id) on delete cascade):
  -- public.learner_profiles (user_id PK, email, display_name, avatar_color, last_synced_at, updated_at, created_at)
  -- public.learner_study_progress (user_id, topic_slug PK, topic_name, learned_card_ids jsonb, total_cards, updated_at)
  -- public.learner_quiz_attempts (id PK, user_id, topic_slug, topic_name, score, total, percent, duration_seconds, completed_at)
  -- public.learner_certificates (id PK, user_id, cert_code UNIQUE, source_type check ('game','quiz'), title, student_name, score, level, metadata jsonb, issued_date, issued_at)
  -- public.learner_game_stats (user_id PK, total_score, best_score, level, games_played, games_completed, highest_levels jsonb, recent_scores jsonb, updated_at)
  ```
- **Actions**:
  1. Create idempotent migration `supabase/migrations/003_learner_profiles_progress_certificates.sql` with all 5 tables, covering indexes (`(user_id, completed_at desc)`, `(user_id, issued_at desc)`, `cert_code`), `set_updated_at` triggers, `REVOKE ALL FROM public, anon, authenticated`, minimal grants for `authenticated`, and RLS policies (`auth.uid() = user_id` for CRUD; `public.is_admin()` for read-only `SELECT`).
  2. Mirror the exact additive DDL, grants, and RLS policies at the end of `supabase/schema.sql` inside its `begin; ... commit;` transaction so fresh deployments stay in sync.
  3. Validate SQL structure with a quick syntax/policy check script (matching `tests/quiz-bank-integrity.test.ts` schema verification style).
- **Scoped Test Command**: `npx vitest run tests/quiz-bank-integrity.test.ts`
- **Done Criteria**: `Migration file 003 exists and matches supabase/schema.sql with REVOKE ALL + RLS on all 5 tables; scoped schema test exits 0; non-migration gross diff <= 200 LOC.`

---

### Section 2: Storage Keys, Learner Domain Types & Pure Merge Logic (Step 2)
- **Target Files**: `src/shared/constants/storage-keys.ts`, `src/services/learner-types.ts` `(new)`, `src/services/learner-merge.ts` `(new)`, `tests/unit/learner-merge.test.ts` `(new)`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Pure deterministic domain models, backward-compatible DTOs, zero side effects, edge-case coverage for merge & certificate eligibility.
- **Graph Check**: `grep -rn "STORAGE_KEYS" src/`
- **Estimated Gross Diff**: `~175 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  export type CertificateSourceType = 'game' | 'quiz';
  export interface LearnerSession { accessToken: string; refreshToken: string; expiresAt: number; userId: string; email: string; }
  export interface LearnerProfile { userId: string | null; email: string; displayName: string; avatarColor: string; updatedAt: number; }
  export interface QuizAttemptRecord { id: string; topicSlug: string; topicName: string; score: number; total: number; percent: number; durationSeconds: number; completedAt: number; }
  export interface UnifiedCertificateRecord { id: string; certCode: string; sourceType: CertificateSourceType; title: string; studentName: string; score: number; level: number; date: string; timestamp: number; metadata?: Record<string, string | number>; }
  export function shouldAwardQuizCertificate(score: number, total: number): boolean;
  export function mergeStudyProgressMaps(local: Record<string, string[]>, remote: Record<string, string[]>): Record<string, string[]>;
  export function mergeQuizAttempts(local: QuizAttemptRecord[], remote: QuizAttemptRecord[], maxItems?: number): QuizAttemptRecord[];
  export function mergeCertificates(local: UnifiedCertificateRecord[], remote: UnifiedCertificateRecord[]): UnifiedCertificateRecord[];
  ```
- **Actions**:
  1. Add `LEARNER_SESSION`, `LEARNER_PROFILE`, `LEARNER_QUIZ_ATTEMPTS`, and `LEARNER_SYNC_META` to `STORAGE_KEYS` in `src/shared/constants/storage-keys.ts`.
  2. Create `src/services/learner-types.ts` defining `LearnerSession`, `LearnerProfile`, `QuizAttemptRecord`, `UnifiedCertificateRecord`, `LearnerGameStatsSnapshot`, `LearnerSyncStatus`, and `LocalLearnerBackup`.
  3. Create `src/services/learner-merge.ts` implementing deterministic `shouldAwardQuizCertificate`, `formatCertificateCode`, `normalizeLegacyCertificate`, `mergeStudyProgressMaps`, `mergeQuizAttempts`, `mergeCertificates`, and `mergeGameStats`.
  4. Add unit tests in `tests/unit/learner-merge.test.ts` covering offline+cloud union, deduplication by `id`/`certCode`, cap limits (`MAX_QUIZ_ATTEMPTS = 100`), and `>= 80%` (`total >= 5`) certificate threshold boundary cases.
- **Scoped Test Command**: `npx vitest run tests/unit/learner-merge.test.ts`
- **Done Criteria**: `All unit tests in tests/unit/learner-merge.test.ts pass (exit 0); npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

### Section 3: Learner Auth Service (Isolated Supabase Email/Password Session) (Step 3)
- **Target Files**: `src/services/learner-auth.service.ts` `(new)`, `tests/unit/learner-auth.test.ts` `(new)`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Secure JWT session isolation from admin session, single-flight token refresh, safe error humanization, zero sensitive token leakage.
- **Graph Check**: `None (greenfield / isolated file)`
- **Estimated Gross Diff**: `~180 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  export function getLearnerSession(): LearnerSession | null;
  export function isLearnerAuthenticated(): boolean;
  export function signUpLearner(email: string, password: string, displayName: string): Promise<{ session: LearnerSession | null; requiresEmailConfirmation: boolean }>;
  export function signInLearner(email: string, password: string): Promise<LearnerSession>;
  export function refreshLearnerSessionIfNeeded(force?: boolean): Promise<LearnerSession | null>;
  export function signOutLearner(): Promise<void>;
  export function onLearnerAuthChange(cb: (session: LearnerSession | null) => void): () => void;
  ```
- **Actions**:
  1. Create `src/services/learner-auth.service.ts` reusing `getSupabaseBaseConfig`, `isSupabaseConfigured`, `fetchWithTimeout`, and `humanizeSupabaseError` from `src/services/supabase.service.ts`.
  2. Persist learner sessions exclusively under `STORAGE_KEYS.LEARNER_SESSION` (`xd_sb_learner_session_v1`), handle `requiresEmailConfirmation` cleanly when Supabase returns a user without session, deduplicate concurrent refreshes via an in-flight promise, and emit `learner:auth-change` on `eventBus`.
  3. Add unit tests in `tests/unit/learner-auth.test.ts` verifying sign-up (immediate + email-confirm flows), sign-in, token refresh deduplication, sign-out cleanup, and zero interference with `xd_sb_admin_session_v1`.
- **Scoped Test Command**: `npx vitest run tests/unit/learner-auth.test.ts`
- **Done Criteria**: `tests/unit/learner-auth.test.ts passes (exit 0) proving isolated learner auth lifecycle; npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

### Section 4: Offline-First Local Store & Cloud Sync Engine (Step 4)
- **Target Files**: `src/services/learner-sync.service.ts` `(new)`, `tests/unit/learner-sync.test.ts` `(new)`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Offline-first durability, debounced batch sync, graceful `missing_table` fallback, safe JSON backup validation.
- **Graph Check**: `None (greenfield / isolated file)`
- **Estimated Gross Diff**: `~185 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  export function getLocalLearnerProfile(): LearnerProfile;
  export function updateLocalLearnerDisplayName(displayName: string): LearnerProfile;
  export function getSavedQuizAttempts(): QuizAttemptRecord[];
  export function recordQuizAttempt(attempt: Omit<QuizAttemptRecord, 'id' | 'percent' | 'completedAt'>): QuizAttemptRecord;
  export function getUnifiedCertificates(): UnifiedCertificateRecord[];
  export function scheduleLearnerCloudSync(reason?: string): void;
  export function syncLearnerDataNow(): Promise<{ status: LearnerSyncStatus; detail: string }>;
  export function exportLearnerBackupJson(): string;
  export function importLearnerBackupJson(rawJson: string): { mergedTopics: number; mergedAttempts: number; mergedCerts: number };
  ```
- **Actions**:
  1. Create `src/services/learner-sync.service.ts` coordinating local storage reads/writes (`STUDY_PROGRESS_BY_TOPIC`, `LEARNER_QUIZ_ATTEMPTS`, `GAME_CERTIFICATES`, `GAME_USERS`, `GAME_CURRENT_USER`, `LEARNER_PROFILE`) with authenticated PostgREST sync against the 5 `learner_*` tables (`Prefer: resolution=merge-duplicates`).
  2. Implement pull-merge-push on sign-in and `window` `online` events, debounced (2s) push after study/quiz/game mutations, graceful `schema_pending` status when `isMissingTableResponse()` triggers, and schema-validated `exportLearnerBackupJson()` / `importLearnerBackupJson()` for offline portability.
  3. Add unit tests in `tests/unit/learner-sync.test.ts` covering guest-only local persistence, login merge with cloud rows, graceful missing-table fallback, and round-trip JSON backup import validation (rejecting malformed payloads).
- **Scoped Test Command**: `npx vitest run tests/unit/learner-sync.test.ts`
- **Done Criteria**: `tests/unit/learner-sync.test.ts passes (exit 0); npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

### Section 5: Unified Certificate Renderer & Quiz/Flashcard Hooks (Step 5)
- **Target Files**: `src/features/games/certificate.ts`, `src/features/quiz/quiz.html`, `src/features/quiz/quiz.ts`, `src/features/quiz/flashcard.ts`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Preserve legacy `CertificateRecord` compatibility, Canvas accessibility, zero forced reflow on Flashcard, clean listener lifecycle.
- **Graph Check**: `grep -rn "saveCertificate\|getSavedCertificates\|renderCertificateCanvas\|showCertificateModal" src/`
- **Estimated Gross Diff**: `~165 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  // src/features/games/certificate.ts (additive optional fields, 100% backward-compatible)
  export interface CertificateRecord {
    id: string; gameTitle: string; studentName: string; score: number; level: number;
    date: string; timestamp: number; sourceType?: 'game' | 'quiz'; certCode?: string;
    totalQuestions?: number; percent?: number;
  }
  export function saveCertificate(cert: Omit<CertificateRecord, 'id' | 'timestamp'>): CertificateRecord;
  ```
- **Actions**:
  1. Extend `CertificateRecord` and `paintCertificateCanvas` in `src/features/games/certificate.ts` so `sourceType === 'quiz'` displays `"CHỨNG NHẬN HOÀN THÀNH BÀI KIỂM TRA"`, topic title, `score/totalQuestions (percent%)`, and deterministic `certCode`, while calling `scheduleLearnerCloudSync('certificate')` after saving.
  2. Add a hidden certificate action container (`#quizCertAction` with `#btnClaimQuizCertificate`) inside `#quizResult` in `src/features/quiz/quiz.html`.
  3. Update `showQuizResults()` in `src/features/quiz/quiz.ts` to call `recordQuizAttempt(...)` on every completed quiz and show `#btnClaimQuizCertificate` whenever `shouldAwardQuizCertificate(score, total)` is true (awarding & opening `showCertificateModal` with the active learner display name).
  4. Notify `scheduleLearnerCloudSync('flashcard')` after `saveStudyProgress()` updates in `src/features/quiz/flashcard.ts`.
- **Scoped Test Command**: `npx vitest run tests/quiz-bank-integrity.test.ts tests/unit/quiz-answer-mapping.test.ts`
- **Done Criteria**: `Quiz & Flashcard tests pass (exit 0); quiz >= 80% shows certificate action; npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

### Section 6: Games Leaderboard & Standalone Portal Sync Wiring (Step 6)
- **Target Files**: `src/features/games/leaderboard.ts`, `src/features/games/games.ts`, `src/games-app.ts`, `tests/unit/learner-progress-hooks.test.ts` `(new)`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Preserve existing Games offline flow, unify display name with learner profile, zero FPS or eager-bundle regression on `games.html`.
- **Graph Check**: `grep -rn "recordGameScore\|GAME_CURRENT_USER" src/`
- **Estimated Gross Diff**: `~145 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  // src/features/games/leaderboard.ts:
  export function recordGameScore(gameType: string, score: number, level: number, completed?: boolean, runBestScore?: number): void;
  // src/games-app.ts: adds compact <a href="./index.html#profile"> learner link in .games-portal-actions
  ```
- **Actions**:
  1. Update `recordGameScore()` in `src/features/games/leaderboard.ts` to trigger `scheduleLearnerCloudSync('game')` after writing `STORAGE_KEYS.GAME_USERS`, and update `getSavedCertificates` badge count to include both game and quiz certificates.
  2. Update `#playerNameForm` submit handler in `src/features/games/games.ts` to call `updateLocalLearnerDisplayName(trimmed)` so renaming inside Games updates the unified learner profile too.
  3. Add a lightweight `"Hồ sơ"` link (`./index.html#profile`) inside `.games-portal-actions` in `src/games-app.ts` and trigger background sync on `games.html` load when a learner session exists.
  4. Add `tests/unit/learner-progress-hooks.test.ts` testing Quiz attempt persistence, Quiz `>= 80%` certificate issuance (`< 80%` blocked), Flashcard sync scheduling, and Games name/score sync hooks.
- **Scoped Test Command**: `npx vitest run tests/unit/learner-progress-hooks.test.ts tests/features/games.test.ts`
- **Done Criteria**: `All new hook tests and existing games tests pass (exit 0); npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

### Section 7: Lazy `#profile` Route, Navbar Entry Point & Auth Badge (Step 7)
- **Target Files**: `src/router.ts`, `src/main.ts`, `src/components/navbar/navbar.html`, `src/components/navbar/navbar.ts`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Zero eager JS added to Home initial bundle, accessible navigation (`aria-current`), mobile bottom-nav fit (`5 items` clean spacing).
- **Graph Check**: `grep -rn "LAZY_ROUTES\|ensureRouteLoaded\|HashRouter" src/`
- **Estimated Gross Diff**: `~115 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  // src/router.ts:
  export const router = new HashRouter(['home', 'contribute', 'quiz', 'game', 'profile', 'dashboard'], 'home', { admin: 'dashboard', account: 'profile' });
  // src/main.ts: LAZY_ROUTES adds 'profile'; mountMarkup adds <section id="profile" class="container"></section>
  ```
- **Actions**:
  1. Register `'profile'` (with alias `'account': 'profile'`) in `src/router.ts`.
  2. Add `'profile'` to `LAZY_ROUTES`, add lazy `import('./features/profile/profile.html?raw')` + `import('./features/profile/profile')` inside `ensureRouteLoaded()`, mount `<section id="profile" class="container"></section>` in `mountMarkup()`, and trigger background `syncLearnerDataNow()` on `online` when a learner session exists in `src/main.ts`.
  3. Add a compact `"Hồ sơ"` navigation entry (`href="#profile"`, `data-section="profile"`) in both `.desktop-menu` and `.mobile-bottom-nav` in `src/components/navbar/navbar.html`.
  4. Update `src/components/navbar/navbar.ts` to reflect active signed-in learner initials/indicator subtly on the `Hồ sơ` link when `learner:auth-change` fires.
- **Scoped Test Command**: `npx vitest run tests/unit/router.test.ts tests/integration/bootstrap-dashboard-defer.test.ts`
- **Done Criteria**: `Router and bootstrap defer tests pass (exit 0); #profile lazy-loads without initializing Home; npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

### Section 8: Learner Profile Markup, Auth Modal & Low-End-Safe Styles (Step 8)
- **Target Files**: `src/features/profile/profile.html` `(new)`, `src/features/profile/profile-auth-modal.ts` `(new)`, `src/styles/features/profile.css` `(new)`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Visual hierarchy & spatial ergonomics, WCAG 2.2 AA modal focus trap (`openAccessibleModal`), Dark Mode + `body.lite-mode` compliance, zero `backdrop-filter: blur()`.
- **Graph Check**: `None (greenfield / isolated file)`
- **Estimated Gross Diff**: `~190 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  // src/features/profile/profile-auth-modal.ts
  export interface ProfileAuthModalOptions {
    initialMode?: 'signin' | 'signup';
    onAuthenticated?: () => void | Promise<void>;
  }
  export function openLearnerAuthModal(options?: ProfileAuthModalOptions): void;
  export function closeLearnerAuthModal(): void;
  ```
- **Actions**:
  1. Create `src/features/profile/profile.html` with a semantic, uncrowded layout: Profile Identity & Sync Header Card (editable display name, sync status pill, Sign In/Out & Sync buttons, Export/Import JSON buttons), 4 KPI summary cards, and a 3-tab learning hub (`Tiến độ học`, `Chứng chỉ của tôi`, `Lịch sử & Huy hiệu`).
  2. Create `src/features/profile/profile-auth-modal.ts` implementing an accessible Sign In / Sign Up Email+Password modal (client validation, password min 6 chars, display name input on Sign Up, email confirmation guidance, `openAccessibleModal` focus trap).
  3. Create `src/styles/features/profile.css` using project design tokens, responsive grids (`390px` mobile to `1440px` desktop), `content-visibility: auto` on card lists, full Dark Mode rules, and zero `backdrop-filter: blur()` or `transition: all`.
- **Scoped Test Command**: `npx tsc --noEmit`
- **Done Criteria**: `npx tsc --noEmit exits 0; profile.css contains 0 backdrop-filter declarations and respects dark-mode & lite-mode tokens; gross diff <= 200 LOC.`

---

### Section 9: Learner Profile Controller & Feature Verification Tests (Step 9)
- **Target Files**: `src/features/profile/profile.ts` `(new)`, `tests/features/profile.test.ts` `(new)`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: XSS-safe DOM creation (`textContent`), clean event-listener lifecycle, smooth switching across 3 tabs, certificate preview/download & JSON backup flow.
- **Graph Check**: `None (greenfield / isolated file)`
- **Estimated Gross Diff**: `~190 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  // src/features/profile/profile.ts
  export async function initProfile(): Promise<void>;
  export function refreshProfileView(): void;
  ```
- **Actions**:
  1. Create `src/features/profile/profile.ts` importing `@/styles/features/profile.css`, rendering live learner KPIs (topics started/mastered out of 32 from `topics.json`, total learned flashcards, quiz count/best percent, game score, total certificates) via safe DOM APIs (`textContent`, never interpolating user strings into `innerHTML`).
  2. Wire the 3 tabs: (a) Topic progress bars using cached `topics.json`, (b) Unified Certificates grid with filter (`Tất cả / Trắc nghiệm / Trò chơi`) and 1-click preview/download via `showCertificateModal`, (c) Quiz attempt history + Game badges (`getUserBadges()`).
  3. Wire display-name editing, Auth Modal trigger, manual Sync Now button, Sign Out button, and Export/Import JSON backup controls; subscribe cleanly to `tab:change` (`profile`) and `learner:auth-change`.
  4. Add `tests/features/profile.test.ts` covering guest profile render, XSS escaping of malicious display names/titles, switching all 3 tabs, certificate filter + modal open, and JSON export/import round-trip.
- **Scoped Test Command**: `npx vitest run tests/features/profile.test.ts`
- **Done Criteria**: `tests/features/profile.test.ts passes (exit 0); npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

### Section 10: Admin Supabase Learner/Certificate Read APIs & Dashboard Types (Step 10)
- **Target Files**: `src/services/supabase-admin.service.ts`, `src/features/dashboard/dashboard-types.ts`, `src/features/dashboard/dashboard-labels.ts`, `tests/unit/supabase-learners-admin.test.ts` `(new)`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Admin-only read endpoints using existing `adminRestRequest`, partial email masking for privacy, graceful missing-table fallback, zero bloat on public `supabase.service.ts`.
- **Graph Check**: `grep -rn "DashboardTabId\|DASHBOARD_NAV_ITEMS" src/features/dashboard/`
- **Estimated Gross Diff**: `~155 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  // src/features/dashboard/dashboard-types.ts:
  export type DashboardTabId = 'overview' | 'contributions' | 'dictionary' | 'content' | 'learners';
  // src/services/supabase-admin.service.ts:
  export interface SupabaseLearnerSummaryRow { user_id: string; display_name: string; email_masked: string; updated_at: string; last_synced_at: string | null; }
  export interface SupabaseLearnerCertificateAdminRow { id: string; cert_code: string; source_type: 'game' | 'quiz'; title: string; student_name: string; score: number; level: number; issued_date: string; issued_at: string; }
  export function fetchSupabaseLearnersPage(params: { page: number; pageSize: number; search?: string }): Promise<{ rows: SupabaseLearnerSummaryRow[]; total: number; schemaMissing?: boolean }>;
  export function fetchSupabaseLearnerCertificatesPage(params: { page: number; pageSize: number; search?: string; sourceType?: 'ALL' | 'game' | 'quiz' }): Promise<{ rows: SupabaseLearnerCertificateAdminRow[]; total: number; schemaMissing?: boolean }>;
  ```
- **Actions**:
  1. Add `'learners'` to `DashboardTabId` and minimal UI state fields (`learnersSubTab`, `learnersSearch`, `learnersPage`, `learnersCertFilter`) in `src/features/dashboard/dashboard-types.ts`.
  2. Add `{ id: 'learners', label: 'Học viên & Chứng chỉ', icon: 'users' }` to `DASHBOARD_NAV_ITEMS` in `src/features/dashboard/dashboard-labels.ts`.
  3. Add paginated read-only `fetchSupabaseLearnersPage()` and `fetchSupabaseLearnerCertificatesPage()` (with server-side range pagination, PostgREST pattern sanitization via `sanitizePostgrestPattern`, email masking helper `maskEmailForAdmin`, and `schemaMissing: true` fallback on `PGRST205`/`42P01`) in `src/services/supabase-admin.service.ts`.
  4. Add unit tests in `tests/unit/supabase-learners-admin.test.ts` verifying pagination, email masking, search sanitization, and graceful missing-table handling.
- **Scoped Test Command**: `npx vitest run tests/unit/supabase-learners-admin.test.ts tests/unit/supabase-service.test.ts`
- **Done Criteria**: `Both Supabase admin test suites pass (exit 0); npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

### Section 11: Admin Dashboard Learners & Certificates Tab UI & Wiring (Step 11)
- **Target Files**: `src/features/dashboard/tabs/learners-tab.ts` `(new)`, `src/features/dashboard/dashboard.ts`, `tests/features/dashboard-learners.test.ts` `(new)`
- **Assigned Role**: `None (no .agents/ directory in repo)`
- **Role Focus**: Auto-width responsive `.dash-table-wrap` table, debounced search, `ctx.registerViewCleanup` zero-leak discipline, clean local-mode/migration-pending empty state.
- **Graph Check**: `grep -rn "renderContentTab\|activeTab === 'content'" src/features/dashboard/dashboard.ts`
- **Estimated Gross Diff**: `~185 LOC` (`<= 200 gross LOC` ceiling)
- **Target Signatures / Contract Changes**:
  ```ts
  // src/features/dashboard/tabs/learners-tab.ts
  export async function renderLearnersTab(container: HTMLElement, ctx: DashboardContext): Promise<void>;
  ```
- **Actions**:
  1. Create `src/features/dashboard/tabs/learners-tab.ts` rendering 2 compact KPI cards (`Học viên đã đăng ký`, `Chứng chỉ đã cấp`), sub-tabs (`Danh sách học viên` / `Kho chứng chỉ`), debounced search (200 ms), filter (`Tất cả / Trắc nghiệm / Trò chơi`), paginated `.dash-table-wrap` auto-width table (`20` rows mobile / `40` rows desktop), and a clear notice when offline/local mode or when migration `003` is not yet applied.
  2. Register all search timers/listeners with `ctx.registerViewCleanup(...)` to guarantee `0` leaked listeners across tab switches.
  3. Wire `case 'learners':` in `src/features/dashboard/dashboard.ts` (initializing the 4 new `DashboardUiState` defaults in `createInitialUiState()`).
  4. Add `tests/features/dashboard-learners.test.ts` verifying Cloud rendering with masked emails, certificate code search/filter, graceful `schemaMissing` fallback, local-mode fallback (showing local device certificates), and zero leaked timers/listeners across repeated tab switches.
- **Scoped Test Command**: `npx vitest run tests/features/dashboard-learners.test.ts tests/dashboard-redesign-audio.test.ts`
- **Done Criteria**: `Both Dashboard test suites pass (exit 0); npx tsc --noEmit passes; gross diff <= 200 LOC.`

---

## 7. Risks & Rollback Plan
| Risk / Failure Scenario | Likelihood / Impact | Mitigation in Plan | Rollback Procedure |
| :--- | :---: | :--- | :--- |
| Production Supabase has not yet executed `003_learner_profiles_progress_certificates.sql` | `HIGH / LOW` | Detect `PGRST205`/`42P01` via `isMissingTableResponse()` (`ASM-05`) and fall back cleanly to local storage + friendly status pill in `#profile` and Admin Learners tab. | No DB rollback needed; run migration when ready. |
| Learner login accidentally overwrites or collides with Admin session (`xd_sb_admin_session_v1`) | `LOW / HIGH` | Strict storage key isolation (`xd_sb_learner_session_v1` vs `xd_sb_admin_session_v1`) + dedicated unit test in Step 3 (`tests/unit/learner-auth.test.ts`). | `git revert <step-3-commit>` |
| Pre-login local flashcards/certificates overwritten by empty cloud record on first sign-in | `MED / HIGH` | Deterministic union/max merge in Step 2 (`learner-merge.ts`) merges local + remote BEFORE pushing back to cloud; tested exhaustively in Steps 2 & 4. | `git revert <step-4-commit>`; local backup JSON still intact. |
| Bundle size or Home TBT regression on 1–2 GB RAM Android devices | `LOW / MED` | `#profile` is strictly in `LAZY_ROUTES` (Step 7); `profile.css` has zero `backdrop-filter: blur()` and uses `content-visibility: auto` (Step 8); Admin queries stay inside `supabase-admin.service.ts` (Step 10). | Inspect `npm run build` chunk sizes in Step 12; revert offending step if main bundle grows > 5 kB gzip. |
| Migration `003` needs removal on Supabase | `LOW / MED` | All 5 tables are purely additive (`learner_*`) with zero foreign keys from legacy tables. | `DROP TABLE IF EXISTS public.learner_game_stats, public.learner_certificates, public.learner_quiz_attempts, public.learner_study_progress, public.learner_profiles CASCADE;` |

## 8. Final Verification Gate (Step 12 in `roadmap`)
- **Full Test Suite Command**: `npm test` (Must exit 0 with zero regressions vs. baseline 46 files / 371 passed)
- **Typecheck / Static Analysis Command**: `npx tsc --noEmit` (Must exit 0 with 0 errors)
- **Production Build Check**: `npm run build` (Must exit 0; verify `profile` is code-split into its own lazy chunk and `main-*.js` / `offline-indicator-*.js` do not regress)
- **Clean Working Tree Check**: `test -z "$(git status --porcelain)"` (Must exit 0)

## 9. Roadmap Handoff Block
```text
Plan verified, committed, and saved to: docs/plans/user-learning-profile-certificates.md
- Task Name (<TASK_NAME>): user-learning-profile-certificates
- Implementation Steps: 11 (Sections 1..11, plus Step 12 Final Verification Gate)
- Full Test Command: npm test
- Typecheck Command: npx tsc --noEmit
- Clean Tree Verified: git status --porcelain is empty

Next Action: Invoke the `roadmap` skill with `docs/plans/user-learning-profile-certificates.md` to generate the step-by-step execution prompt (or execute the roadmap directly).
```
