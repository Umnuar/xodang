# Báo cáo Kiểm toán Bảo mật Toàn diện — Từ điển Xơ Đăng (`tudien-xedang`)

- **Ngày kiểm toán**: 2026-12-05
- **Commit mục tiêu**: `de9df82` (nhánh làm việc sạch, kiểm toán chỉ đọc — không chỉnh sửa mã nguồn sản phẩm)
- **Phạm vi**: Frontend PWA (`src/`, `public/`, `vite.config.ts`, `index.html`, `games.html`), Supabase (`supabase/schema.sql`, `src/services/supabase.service.ts`), Rust Axum API (`services/contribute-api/`), CI/CD & công cụ (`.github/workflows/deploy.yml`, `scripts/`, `package-lock.json`, `Cargo.lock`, lịch sử Git cục bộ).
- **Quy trình kiểm toán 3 bước đa mô hình**:
  1. **Bước 1 — Thu thập bề mặt tấn công**: 2 worker Haiku chạy song song rà soát bề mặt Frontend/Client (H1) và Backend/Supabase/Rust/CI-CD (H2).
  2. **Bước 2 — Phân tích chuyên sâu**: 2 worker Gemini 4 Neon (`thought_level: high`) đọc trực tiếp mã nguồn, tạo 23 phát hiện nháp (`FE-01..FE-10` và `BE-01..BE-13`).
  3. **Bước 3 — Kiểm chứng độc lập**: Codex (`gpt-6.2-sol`, `reasoningEffort: high`) đối chiếu từng phát hiện với mã nguồn thực tế, hợp nhất các mục trùng lặp, hiệu chỉnh mức độ nghiêm trọng, loại bỏ các kết luận quá mức/false positive, và bổ sung 5 phát hiện bị bỏ sót (`NEW-01..NEW-05`).

> **Giới hạn phạm vi**: Báo cáo dựa trên phân tích tĩnh mã nguồn, cấu hình, lockfile và lịch sử Git cục bộ (không thực thi payload và không gọi tới endpoint production). Tác động thực tế tại môi trường vận hành phụ thuộc thêm vào cấu hình Supabase Auth/grants, reverse proxy đặt trước Rust API, handler Google Apps Script và cách vận hành dev server.

---

## 1. Tóm tắt Điều hành (Executive Summary)

Cuộc kiểm toán xác nhận **0 lỗ hổng P0 (Nghiêm trọng tức thời)** và **23 phát hiện bảo mật đã kiểm chứng (`SEC-01` đến `SEC-23`)** sau khi hợp nhất và hiệu chuẩn:

| Mức độ | Số lượng | Mã chuẩn | Tóm tắt rủi ro cốt lõi |
| :---: | :---: | :--- | :--- |
| **P0 (Critical)** | **0** | — | Không phát hiện RCE production, Stored/DOM XSS, Open Redirect hay bypass xác thực trực tiếp. |
| **P1 (High)** | **4** *(3 ứng dụng + 1 có điều kiện)* | `SEC-01` – `SEC-04` | Vượt rate-limit & cạn kiệt RAM/đĩa trên Rust API; bucket Supabase Storage công khai cho phép `anon` upload tùy ý; làm nghẽn hàng đợi duyệt 500 dòng trên Supabase; lỗ hổng Vite dev server `6.4.3` khi mở ra mạng. |
| **P2 (Medium)** | **12** | `SEC-05` – `SEC-16` | Fallback Apps Script không xác thực vượt qua Rust API; phân quyền `is_admin()` theo email JWT thay vì `auth.uid()`; race/trùng lặp ở `approve_contribution` vs PATCH `reject`; token admin trên origin GitHub Pages dùng chung; CSP `cdn.jsdelivr.net` quá rộng; thiếu chống Clickjacking; `getAudioUrl()` thiếu allowlist; FFmpeg thiếu cách ly/timeout; CI/CD chưa ghim SHA & dư quyền; Google API key trong lịch sử Git; mất dữ liệu im lặng do thiếu ACK; lỗi vòng đời phiên admin. |
| **P3 (Low)** | **7** | `SEC-17` – `SEC-23` | Phạm vi cache/dọn cache của Service Worker; CSV Formula Injection; thiếu CSP trên `offline.html` & chưa kiểm chứng SHA-256; `anon` đọc được mục `is_hidden`; Rust CORS `*` & trả lỗi nội bộ; Dockerfile chưa ghim digest/thiếu `--locked`; snapshot GitHub Pages công khai dữ liệu P0/KWIC. |

### Điểm sáng bảo mật đã xác nhận trong mã nguồn
- **Chống XSS & Open Redirect nhất quán**: Toàn bộ ~45 vị trí `innerHTML` trên `src/` và `public/` chỉ nhận template tĩnh (`?raw`), icon SVG hằng hoặc số nguyên; dữ liệu người dùng/DB được render qua `textContent`, `createTextNode`, `.value` hoặc Canvas 2D `fillText()`. Router khóa allowlist hash và kiểm tra scheme `http:`/`https:` cho liên kết ngoài.
- **Nền tảng DB & Rust tốt**: Cả 8 bảng Supabase đều bật RLS; hai hàm `SECURITY DEFINER` dùng SQL tĩnh có `set search_path = public`; Rust `contribute-api` lọc tên tệp chống Path Traversal an toàn và chạy container bằng non-root `appuser` (UID `10001`).

---

## 2. Bảng Tổng hợp Findings (`P0 / P1 / P2 / P3`)

| Mã chuẩn | Mức | Ánh xạ Bước 2/3 | Thành phần | Vị trí chính (`file:line`) | Tóm tắt phát hiện |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **SEC-01** | **P1** | `BE-04` + `BE-05` | Rust API | `services/contribute-api/src/lib.rs:127,222,235,472`, `storage.rs:57`, `forwarder.rs:149` | Giả mạo `X-Forwarded-For`/`X-Real-IP` vượt rate-limit, rò rỉ RAM `HashMap`, đầy đĩa & nghẽn I/O O(N) / `tokio::spawn` không giới hạn. |
| **SEC-02** | **P1** | `BE-01` + `FE-02` | Supabase Storage & Client | `supabase/schema.sql:327-340`, `src/features/contribute/contribute.ts:28-39`, `dictionary-modal.ts:159-167`, `supabase.service.ts:426,610` | Bucket công khai cho `anon` upload tùy ý (10 MiB/tệp, không `allowed_mime_types`/path), tệp mồ côi vĩnh viễn, client kiểm tra kiểu `OR` lỏng lẻo. |
| **SEC-03** | **P1** | `BE-07` *(nâng P2→P1)* | Supabase RLS | `supabase/schema.sql:31-48,159-169`, `src/services/supabase.service.ts:546-555` | `anon` đặt được `created_at` tương lai, `review_note`, `reviewed_at`, chuỗi cực lớn và `vocab` rỗng, đẩy đóng góp thật khỏi hàng đợi duyệt 500 dòng. |
| **SEC-04** | **P1*** | `NEW-02` *(có điều kiện)* | Dev Dependency | `package-lock.json:1487`, `package.json:7`, `vite.config.ts:89` | Vite `6.4.3` thuộc dải ảnh hưởng `GHSA-p4f5-76q4-ffq7` (thực thi mã trên máy dev **khi mở dev server ra mạng**). |
| **SEC-05** | **P2** | `BE-06` *(hạ P1→P2)* + `FE-08` | Client, Rust & Apps Script | `src/shared/constants/config.ts:3`, `services/contribute-api/.env.example:5`, `dashboard.ts:788,815`, `dashboard-store.ts:407`, `forwarder.rs:167` | Hardcode URL Apps Script `/exec` công khai vượt qua Rust gateway; `DASHBOARD_SYNC_URL` gửi `text/plain` không xác thực, nút sync mở được khi drawer khóa. |
| **SEC-06** | **P2** | `BE-02` *(hạ P1→P2)* | Supabase Auth/RLS | `supabase/schema.sql:3-7,107-122,133-136`, `src/services/supabase.service.ts:298-317` | `is_admin()` chỉ dựa vào chuỗi `email` trong JWT, không gắn `auth.uid()`/xác minh email, lệch hoa-thường PK và cấp `EXECUTE` dư cho `anon`. |
| **SEC-07** | **P2** | `BE-03` *(hạ P1→P2)* | Supabase RPC & Client | `supabase/schema.sql:255-325`, `src/services/supabase.service.ts:557-608` | `approve_contribution` thiếu kiểm tra `status = 'pending'`/`approved_entry_id IS NULL`; `reject` PATCH trực tiếp gây race/split-brain và tin trường audit từ client. |
| **SEC-08** | **P2** | `FE-03` | Client Auth & Hosting | `src/services/supabase.service.ts:106,129,150-162`, `index.html:58` | Lưu `accessToken` + `refreshToken` admin plaintext trong `sessionStorage` trên origin dùng chung `umnuar.github.io`. |
| **SEC-09** | **P2** | `FE-01` *(hạ P1→P2)* | CSP, STT Worker & SW | `vite.config.ts:52`, `src/services/whisper-stt.worker.ts:1,87-92,127`, `src/service-worker.ts:51,72-86` | `script-src` mở toàn bộ `https://cdn.jsdelivr.net`, dynamic `import()` không kiểm chứng nội dung, SW giữ `tudien-stt-runtime` qua mọi bản cập nhật. |
| **SEC-10** | **P2** | `FE-06` | CSP & Dashboard | `vite.config.ts:52`, `src/features/dashboard/dashboard.ts:104-120` | Thiếu chống Clickjacking (meta CSP bỏ qua `frame-ancestors`, GitHub Pages không set HTTP headers, dashboard thiếu frame-guard). |
| **SEC-11** | **P2** | `FE-07` | Client Audio & Sync | `src/services/offline-sync.service.ts:17-33,422-427`, `contributions-tab.ts:290`, `dashboard.ts:589`, `word-card.ts:111`, `schema.sql:296` | `getAudioUrl()` chấp nhận mọi URL `http://`/`https://` không allowlist origin/prefix, dẫn tới request ngoài ý muốn hoặc mixed content. |
| **SEC-12** | **P2** | `BE-08` | Rust FFmpeg | `services/contribute-api/src/lib.rs:78`, `validation.rs:9-50`, `forwarder.rs:86-138` | Gọi `ffmpeg` trên tệp untrusted thiếu timeout, concurrency limit, `kill_on_drop`, `-nostdin`, `-protocol_whitelist file`, ép demuxer `-f`, và fallback dữ liệu thô khi lỗi. |
| **SEC-13** | **P2** | `BE-09` | CI/CD | `.github/workflows/deploy.yml:3,9-12,22-26,31,49-66` | GitHub Actions ghim theo tag động, cấp `pages:write`/`id-token:write` mức workflow cho cả job `build`, không `persist-credentials: false`, thiếu PR security gate. |
| **SEC-14** | **P2** | `NEW-01` | Git History & Config | Git commits `872d2fa`, `dbb9bbf`, `37daffe` (`src/shared/constants/config.ts:6`); `deploy.yml:40`, `sheets.service.ts:277` | Khóa Google API đầy đủ vẫn tồn tại trong lịch sử Git; `VITE_GOOGLE_API_KEY` tiếp tục nhúng công khai vào bundle nếu cấu hình. |
| **SEC-15** | **P2** | `NEW-04` | Data Integrity / Sync | `src/services/offline-sync.service.ts:167`, `contribution-outbox.service.ts:267`, `dashboard-store.ts:436`, `dashboard.ts:819`, `forwarder.rs:174` | Mất dữ liệu im lặng do xóa hàng đợi khi chỉ nhận phản hồi `no-cors` / HTTP 2xx mà không có ACK ứng dụng xác nhận đã ghi. |
| **SEC-16** | **P2** | `FE-04` + `BE-13` | Client Session | `src/services/supabase.service.ts:164-167,199-251,310,329-349` | `isAdminAuthenticated()` bỏ qua `expiresAt`, `expiresAt = 0` không refresh, trả token hết hạn khi lỗi mạng, race refresh-vs-logout, bỏ qua lỗi `/auth/v1/logout`. |
| **SEC-17** | **P3** | `FE-05` *(hạ P2→P3)* + `NEW-05` | Service Worker | `src/service-worker.ts:50-65,126-184`, `src/services/offline-sync.service.ts:299` | Routing cache theo chuỗi rộng, thiếu `status === 200`/`Content-Type` & `waitUntil`, và `activate` xóa nhầm cache của ứng dụng khác cùng origin `umnuar.github.io`. |
| **SEC-18** | **P3** | `FE-09` | Dashboard Export | `src/features/dashboard/dashboard-store.ts:312-318,342-359`, `dashboard.ts:802-810` | CSV Formula Injection (CWE-1236) khi xuất tệp `.csv` cho Excel từ dữ liệu kiểm duyệt. |
| **SEC-19** | **P3** | `FE-10` | Hardening & Integrity | `vite.config.ts:22,33-52`, `public/offline.html:454-594`, `sheets.service.ts:157,214`, `offline-sync.service.ts:501` | `public/offline.html` thiếu CSP và chứa inline script; `style-src 'unsafe-inline'` & `connect-src` rộng; chưa kiểm tra hàm băm SHA-256 thực tế của payload tải về. |
| **SEC-20** | **P3** | `BE-10` | Supabase RLS | `supabase/schema.sql:138-141`, `src/services/sheets.service.ts:409-448`, `tudien-tab.ts:186,522` | `dictionary_entries_public_select` (`USING (true)`) cho phép `anon` đọc các mục đã đánh dấu `is_hidden = true`. |
| **SEC-21** | **P3** | `BE-11` | Rust API | `services/contribute-api/src/lib.rs:51-56,211,413,465,520-546` | CORS mặc định mở `*` khi thiếu cấu hình; trả chi tiết lỗi parser/lưu trữ/upstream trong phản hồi JSON. |
| **SEC-22** | **P3** | `BE-12` | Container Build | `services/contribute-api/Dockerfile:1-17`, `services/contribute-api/Cargo.lock:1` | Base image không ghim digest `@sha256`, `cargo build` thiếu `--locked`, luôn cài `ffmpeg` trong runtime, thiếu `HEALTHCHECK`. |
| **SEC-23** | **P3** | `NEW-03` | Static Snapshot vs RLS | `scripts/build-dashboard-data.mjs:6,231,282,459`, `scripts/seed-supabase.mjs:134`, `supabase/schema.sql:220`, `vite.config.ts:16` | Snapshot tĩnh triển khai lên GitHub Pages công khai ghi chú và hàng chờ P0/KWIC dù bảng Supabase tương ứng được khóa RLS chỉ cho admin. |

---

## 3. Chi tiết Các Phát hiện Bảo mật

### Nhóm P1 — Mức độ Cao (High)

#### `SEC-01` — Rust API: Vượt Rate-Limit qua Header Proxy giả mạo, Rò rỉ RAM `HashMap` và Cạn kiệt Đĩa/CPU/RAM (CWE-290, CWE-400, CWE-770)
- **Mức độ**: `P1` *(hợp nhất `BE-04` + `BE-05`)*
- **Vị trí chính xác**:
  - `services/contribute-api/src/lib.rs:114-151, 222-233, 235-244, 320-338, 472-500, 537-546`
  - `services/contribute-api/src/storage.rs:57-147`
  - `services/contribute-api/src/forwarder.rs:149-172`
  - `services/contribute-api/src/main.rs:13-22`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  1. `extract_client_key()` tin trực tiếp giá trị đầu tiên (trái nhất) của `X-Forwarded-For` hoặc `X-Real-IP` mà không kiểm tra reverse proxy tin cậy; nếu thiếu cả hai header, mọi client dùng chung khóa `"local"` (một client có thể khóa dịch vụ toàn hệ thống).
  2. `RateLimiter.buckets` chèn khóa vào `HashMap<String, VecDeque<Instant>>` trước khi kiểm tra multipart nhưng không bao giờ xóa các khóa hết hạn, không giới hạn độ dài khóa và không giới hạn số lượng bucket -> kẻ tấn công gửi request mang header khác nhau khiến bộ nhớ tăng vô hạn (OOM DoS) đồng thời vượt qua rate-limit.
  3. Mọi tệp upload (tối đa 10 MiB) được ghi vĩnh viễn vào `DATA_DIR/uploads/` không dọn sau khi đồng bộ và không giới hạn dung lượng tổng. Các trường text (`vietnamese`, `xodang`, `readingContent`, `filename`) thiếu giới hạn độ dài riêng ngoài giới hạn multipart tổng (`max_upload_bytes + 512 KiB`).
  4. `save_upload`, `update_status` và cả endpoint công khai không rate-limit `GET /health` (`count_queued`) dùng `std::fs` đồng bộ giữ chung `io_lock`, đọc và parse toàn bộ tệp `contributions.jsonl` (và ghi lại toàn bộ tệp khi cập nhật trạng thái), gây tắc nghẽn O(N²) trên runtime Tokio.
  5. Ở chế độ `ForwardMode::Async`, mỗi request tạo một `tokio::spawn` không giới hạn số lượng đồng thời, giữ song song `final_bytes` (~10 MiB) + chuỗi Base64 (~13.3 MiB) + JSON body (~13.3 MiB) + bản clone mỗi lần retry (~40–50 MiB/task).
- **Tác động**: Từ chối dịch vụ (DoS) hoàn toàn dịch vụ `contribute-api` do tràn RAM (OOM), đầy ổ đĩa, hoặc treo toàn bộ worker Tokio với chi phí băng thông rất thấp.
- **Cách vá đề xuất**:
  - Áp rate-limit ngay tại tầng ingress/reverse proxy; trong Axum bật `into_make_service_with_connect_info::<SocketAddr>()` và chỉ đọc header proxy từ phải sang trái khi `peer_ip` thuộc danh sách `TRUSTED_PROXIES`, parse thành `IpAddr`.
  - Giới hạn cardinality tối đa cho `RateLimiter` (`max_keys`) và dọn định kỳ các bucket rỗng/hết hạn (`retain`).
  - Ràng buộc độ dài từng trường text ngay khi đọc multipart (`vietnamese`/`xodang <= 240`, `readingContent <= 400`, `filename <= 120`).
  - Thêm `ConcurrencyLimitLayer`, `TimeoutLayer`, và `tokio::sync::Semaphore` giới hạn số tác vụ chuyển tiếp nền; dùng `bytes::Bytes` cho JSON body để tránh clone chuỗi lớn khi retry.
  - Áp hạn mức dung lượng tổng (`MAX_DISK_BYTES`) và cơ chế dọn tệp đã `synced`; thay tệp JSONL đọc/ghi toàn bộ bằng SQLite/hàng đợi có chỉ mục và dùng `AtomicUsize` cho `/health`; chuyển I/O đĩa sang `tokio::task::spawn_blocking`.

---

#### `SEC-02` — Supabase Storage Bucket `contributions-audio` công khai cho phép `anon` tải tệp tùy ý & Kiểm tra phía Client lỏng lẻo (CWE-434, CWE-770)
- **Mức độ**: `P1` *(hợp nhất `BE-01` + `FE-02`)*
- **Vị trí chính xác**:
  - `supabase/schema.sql:327-340`
  - `src/features/contribute/contribute.ts:28-39`
  - `src/features/dashboard/tabs/dictionary-modal.ts:159-167`
  - `src/services/supabase.service.ts:400-451, 467-500, 610-618`
  - `src/services/offline-sync.service.ts:97-111`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  1. Bucket `contributions-audio` cấu hình `public = true`, giới hạn `10485760` byte (10 MiB) nhưng **không đặt `allowed_mime_types`**. Policy `contributions_audio_public_upload` cho phép `anon` `INSERT` bất kỳ đối tượng nào với điều kiện duy nhất `bucket_id = 'contributions-audio'` (không giới hạn đường dẫn, phần mở rộng hay tần suất).
  2. Tệp tải lên đã công khai ngay lập tức trước khi có bản ghi `contributions`; nếu bước insert DB thất bại hoặc admin xóa contribution tại `deleteSupabaseContribution()` (`supabase.service.ts:610-618`), đối tượng trong Storage không bị xóa và tồn tại vĩnh viễn.
  3. Phía client, `isValidAudioFile()` dùng logic `if (!isAudioMime && !hasAudioExt)` (chỉ cần MIME **hoặc** phần mở rộng khớp là qua), không chặn tệp 0 byte; `uploadContributionAudio()` chuyển tiếp nguyên `blob.type` chưa lọc làm header `Content-Type`; và modal quản trị `dictionary-modal.ts:159-167` bỏ qua hoàn toàn `isValidAudioFile()`.
  *(Ghi chú sau kiểm chứng Codex: `anon` không thể ghi đè/xóa object vì policy `UPDATE`/`DELETE` yêu cầu `is_admin()`, và Supabase Storage áp dụng cơ chế giảm thiểu phục vụ HTML/SVG trực tiếp — tuy nhiên rủi ro lưu trữ tệp tùy ý công khai, lạm dụng quota/egress và tệp mồ côi vẫn ở mức P1.)*
- **Tác động**: Lạm dụng tên miền `*.supabase.co` tin cậy của dự án để phát tán tệp tùy ý chưa kiểm duyệt; nhanh chóng cạn kiệt hạn mức lưu trữ và băng thông (Storage/egress DoS & phát sinh chi phí).
- **Cách vá đề xuất**:
  - Chuyển sang bucket staging `public = false` và cấp signed upload URL (kèm quota/rate-limit và kiểm tra magic bytes) qua Edge Function/backend; chỉ chuyển sang bucket public sau khi admin duyệt.
  - Khắc phục ngay trên SQL hiện tại: đặt `allowed_mime_types` trên `storage.buckets` và ràng buộc regex đường dẫn `^uploads/...(webm|ogg|mp3|m4a|wav|flac)$` trong policy `INSERT`.
  - Đồng bộ dọn đối tượng Storage khi `insert` thất bại, khi admin từ chối hoặc xóa contribution (kèm cron dọn object mồ côi).
  - Phía client: siết `isValidAudioFile()` thành kiểm tra đồng thời `file.size > 0 && hasAudioExt && allowedMime`, chuẩn hóa `Content-Type` theo allowlist cứng và áp dụng cho cả `dictionary-modal.ts`.

---

#### `SEC-03` — Supabase RLS `contributions_public_insert` cho phép giả mạo `created_at`/trường kiểm duyệt và làm nghẽn hàng đợi duyệt 500 dòng (CWE-20, CWE-400, CWE-770)
- **Mức độ**: `P1` *(nâng từ `BE-07` P2 lên P1 sau kiểm chứng Codex)*
- **Vị trí chính xác**:
  - `supabase/schema.sql:31-48, 159-169`
  - `src/services/supabase.service.ts:546-555`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  1. Với quyền `INSERT` cấp bảng mặc định của Supabase, cột `created_at` có `DEFAULT now()` nhưng client `anon` vẫn có thể truyền trực tiếp giá trị ngày trong tương lai xa (ví dụ năm 2099).
  2. Policy `contributions_public_insert` không khóa `review_note = ''`, `reviewed_at IS NULL`, không giới hạn độ dài cho `pronunciation`, `contributor_name`, `review_note`, `audio_path`, `audio_url`, cho phép chèn URL tùy ý và cho phép chèn dòng `type = 'vocab'` rỗng nội dung.
  3. Dashboard quản trị tải danh sách duyệt bằng truy vấn cố định `order=created_at.desc&limit=500` (`supabase.service.ts:546-555`) mà không có phân trang. Chỉ cần chèn 500 bản ghi mang `created_at` trong tương lai (hoặc chuỗi cực lớn), kẻ lạm dụng đẩy toàn bộ đóng góp thật của cộng đồng ra khỏi màn hình kiểm duyệt và làm treo/chậm trình duyệt quản trị.
- **Tác động**: Vô hiệu hóa thực tế quy trình kiểm duyệt đóng góp cộng đồng (queue starvation), làm phình cơ sở dữ liệu, giả mạo ghi chú kiểm duyệt `review_note` và chèn URL không tin cậy vào luồng duyệt.
- **Cách vá đề xuất**:
  - Thu hồi quyền `INSERT` rộng trên bảng `contributions` của `anon`, chỉ cấp `INSERT` trên tập cột hẹp mà client được phép gửi (hoặc chuyển việc gửi đóng góp qua RPC `SECURITY DEFINER` có kiểm định chặt và rate-limit).
  - Thêm `BEFORE INSERT` trigger ép `NEW.created_at := now(); NEW.reviewed_at := null; NEW.reviewed_by := null; NEW.review_note := ''; NEW.status := 'pending'; NEW.approved_entry_id := null;` cho mọi yêu cầu không phải admin.
  - Bổ sung `CHECK` giới hạn độ dài toàn bộ cột text, yêu cầu `trim(vietnamese) <> '' AND trim(xodang) <> ''` khi `type = 'vocab'`, ràng buộc định dạng `audio_url` thuộc bucket dự án, và bổ sung phân trang (cursor/offset) cho `listSupabaseContributions()`.

---

#### `SEC-04` — Vite Dev Server `6.4.3` dính lỗ hổng thực thi mã `GHSA-p4f5-76q4-ffq7` khi mở ra mạng (CWE-94)
- **Mức độ**: `P1 có điều kiện` *(phát hiện mới `NEW-02` bởi Codex)*
- **Vị trí chính xác**:
  - `package-lock.json:1487`
  - `package.json:7`
  - `vite.config.ts:89`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Lockfile đang khóa phiên bản `vite@6.4.3`, nằm trong dải phiên bản bị ảnh hưởng bởi khuyến cáo bảo mật `GHSA-p4f5-76q4-ffq7` (cho phép kẻ tấn công từ xa kích hoạt thực thi mã trên máy chạy Vite dev server **nếu dev server được expose ra mạng**, ví dụ chạy với `--host` hoặc `server.host: true`).
  - Trong cấu hình mặc định của repo (`package.json:7`, `vite.config.ts:89`), lệnh `dev` chỉ bind loopback cục bộ nên không bị khai thác mặc định; tuy nhiên rủi ro leo thang ngay lên P1 nếu lập trình viên mở `--host` để kiểm thử PWA/mobile trên mạng LAN.
- **Tác động**: Thực thi mã tùy ý trên máy trạm phát triển (nơi có thể chứa `.env` với `SUPABASE_SERVICE_ROLE_KEY` và SSH/Git credentials) khi dev server được mở ra mạng không tin cậy.
- **Cách vá đề xuất**:
  - Nâng cấp `vite` trong `package.json` và `package-lock.json` lên tối thiểu `>= 6.4.6` (hoặc bản vá mới nhất nhánh 6.x/7.x) và duy trì chính sách chỉ bind dev server trên `127.0.0.1` / `localhost`.

---

### Nhóm P2 — Mức độ Trung bình (Medium)

#### `SEC-05` — Hardcode URL Google Apps Script `/exec` công khai vượt qua Rust Gateway & `DASHBOARD_SYNC_URL` thiếu xác thực (CWE-306, CWE-425, CWE-798)
- **Mức độ**: `P2` *(hạ từ `BE-06` P1→P2 và hợp nhất `FE-08`; nâng P1 nếu handler phía Google cho phép ghi nhạy cảm từ công chúng)*
- **Vị trí chính xác**:
  - `src/shared/constants/config.ts:3, 12-13, 20`
  - `services/contribute-api/.env.example:5`
  - `src/services/offline-sync.service.ts:102, 167`
  - `src/features/dashboard/dashboard.ts:788, 815-835`
  - `src/features/dashboard/dashboard-store.ts:407-435`
  - `services/contribute-api/src/forwarder.rs:167-172`
  - `.github/workflows/deploy.yml:45`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - URL deployment thật của Google Apps Script (`AKfycb...`) được hardcode trong `config.ts:3` và `services/contribute-api/.env.example:5`. Cả trình duyệt lẫn Rust forwarder đều gửi `POST` tới `/exec` mà không kèm shared secret hay chữ ký HMAC, cho phép đối tượng ngoài gọi trực tiếp Apps Script và bỏ qua hoàn toàn các lớp kiểm soát của Rust API (rate limit, kiểm tra magic bytes, giới hạn 10 MiB).
  - Ngoài ra, `deploy.yml:45` cho phép gán `VITE_DASHBOARD_SYNC_URL` từ `secrets.*` dù mọi biến tiền tố `VITE_` đều nhúng công khai vào JS bundle. Trong `dashboard.ts:788, 815`, ngăn kéo (drawer) vẫn mở được ngay cả khi dashboard đang khóa và gọi `syncQueueToGoogleSheet()` bằng `POST text/plain` (bỏ qua CORS preflight) mà không gửi header `Authorization`.
- **Tác động**: Lạm dụng trực tiếp hạn ngạch Google Apps Script / Google Drive / Google Sheets mà không đi qua gateway kiểm duyệt; rủi ro ghi đồng bộ quản trị trái phép nếu `VITE_DASHBOARD_SYNC_URL` được kích hoạt mà handler Google thiếu xác thực.
- **Cách vá đề xuất**:
  - Xóa URL Apps Script thật khỏi `config.ts` và `services/contribute-api/.env.example`; xoay deployment `/exec` mới, bắt buộc kiểm tra secret/HMAC trong `doPost(e)` và chỉ cho phép Rust API (phía server) gọi tới.
  - Gỡ bỏ `VITE_DASHBOARD_SYNC_URL` và luồng đồng bộ không xác thực khỏi client; nếu còn dùng, kiểm tra `state.unlocked` + `isAdminAuthenticated()`, dùng `Content-Type: application/json` và xác thực JWT phía server.

---

#### `SEC-06` — `is_admin()` xác thực quyền quản trị chỉ bằng chuỗi `email` trong JWT, thiếu ràng buộc `auth.uid()` và xác minh email (CWE-287, CWE-863)
- **Mức độ**: `P2` *(hạ từ `BE-02` P1→P2 do phụ thuộc cấu hình xác minh email/đăng ký trên Supabase Auth)*
- **Vị trí chính xác**:
  - `supabase/schema.sql:3-7, 107-122, 133-136`
  - `src/services/supabase.service.ts:298-317`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - `is_admin()` kiểm tra `auth.role() = 'authenticated'` và đối chiếu `lower(email) = lower(auth.jwt() ->> 'email')` trong `admin_users`, không liên kết với khóa ngoại `auth.users(id)` (`auth.uid()`) và không kiểm tra `email_confirmed_at IS NOT NULL`.
  - Khóa chính `admin_users.email` phân biệt chữ hoa/thường và truy vấn đăng nhập phía client (`supabase.service.ts:299`) so khớp chính xác, lệch với so sánh `lower()` trong SQL. Hàm cũng cấp `GRANT EXECUTE` dư cho `anon` (và chưa `REVOKE` từ `PUBLIC`).
  - Nếu cấu hình Supabase Auth vẫn mở đăng ký công khai mà không bắt buộc xác minh email, hoặc một địa chỉ email được thêm trước vào `admin_users` (pre-hijacking) / cấp lại qua OAuth, tài khoản không hợp lệ có thể đạt điều kiện `is_admin()`.
- **Tác động**: Nguy cơ leo thang đặc quyền quản trị Supabase trong trường hợp cấu hình Auth lỏng lẻo hoặc quản lý vòng đời email không chặt.
- **Cách vá đề xuất**:
  - Chuyển khóa chính `admin_users` sang `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE` (kèm chỉ mục `UNIQUE (lower(email))`).
  - Đối chiếu `a.user_id = auth.uid()` kết hợp `u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL` trong `is_admin()`, đồng thời `REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;` và tắt public signup trong Supabase Auth Dashboard.

---

#### `SEC-07` — `approve_contribution` thiếu kiểm tra chuyển trạng thái hợp lệ & `rejectSupabaseContribution` PATCH trực tiếp gây duyệt trùng/split-brain (CWE-362, CWE-840)
- **Mức độ**: `P2` *(hạ từ `BE-03` P1→P2 do yêu cầu quyền admin đã xác thực, tác động chủ yếu là toàn vẹn dữ liệu & audit)*
- **Vị trí chính xác**:
  - `supabase/schema.sql:255-325`
  - `src/services/supabase.service.ts:557-608`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  1. `approve_contribution()` dùng `SELECT ... FOR UPDATE` để tuần tự hóa, nhưng **không kiểm tra `status = 'pending'` hay `approved_entry_id IS NULL`**. Hai admin duyệt đồng thời (hoặc gọi lại RPC) sẽ chèn hai bản ghi trùng vào `dictionary_entries` (vì `source_index` là `NULL` nên không vướng `UNIQUE`) và ghi đè `approved_entry_id`, bỏ rơi bản ghi đầu.
  2. `rejectSupabaseContribution()` (`supabase.service.ts:590-608`) gọi `PATCH contributions?id=eq.<id>` trực tiếp mà không có điều kiện `&status=eq.pending`, cho phép ghi đè `status = 'rejected'` lên mục đã duyệt (để lại `approved_entry_id` và mục từ công khai — trạng thái split-brain), đồng thời gửi `reviewed_by` (từ `sessionStorage`) và `reviewed_at` (giờ client) từ phía trình duyệt.
  3. RPC chưa chặn `trim(p_viet) = ''` / `trim(p_ethnic) = ''`, chưa kiểm tra allowlist cho `v_audio_url`, và chưa `REVOKE ALL FROM PUBLIC, anon`.
- **Tác động**: Xuất bản trùng lặp mục từ, xuất bản nhầm mục đã bị từ chối, tạo bản ghi rỗng/mồ côi và sai lệch nhật ký kiểm duyệt.
- **Cách vá đề xuất**:
  - Trong `approve_contribution()`: kiểm tra `if v_row.status <> 'pending' or v_row.approved_entry_id is not null then raise exception ...; end if;`, kiểm tra `v_viet <> '' and v_ethnic <> ''` và định dạng `v_audio_url`, bổ sung `REVOKE ALL ... FROM PUBLIC, anon`.
  - Tạo RPC `public.reject_contribution(p_contribution_id uuid, p_review_note text)` có `FOR UPDATE`, kiểm tra `status = 'pending'`, và đặt `reviewed_by = lower(auth.jwt() ->> 'email')`, `reviewed_at = now()` hoàn toàn phía server; không cho phép `UPDATE` trực tiếp cột trạng thái từ client.

---

#### `SEC-08` — Lưu `accessToken` và `refreshToken` admin plaintext trong `sessionStorage` trên Shared GitHub Pages Origin (CWE-522)
- **Mức độ**: `P2` *(xác nhận `FE-03`)*
- **Vị trí chính xác**:
  - `src/services/supabase.service.ts:106, 129, 150-162`
  - `index.html:40, 58`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Cả `accessToken` lẫn `refreshToken` quản trị được lưu dạng JSON rõ dưới khóa `xd_sb_admin_session_v1` trong `sessionStorage`.
  - Vì ứng dụng triển khai tại subpath `https://umnuar.github.io/xodang/`, ranh giới Same-Origin Policy là `https://umnuar.github.io`. Mọi trang GitHub Pages khác dưới tài khoản `umnuar` đều dùng chung origin — có thể đọc `localStorage`, `IndexedDB`, Cache Storage, và `sessionStorage` (khi điều hướng cùng tab).
- **Tác động**: Mở rộng bán kính ảnh hưởng nếu có lỗi XSS trên `tudien-xedang` hoặc bất kỳ site GitHub Pages nào khác thuộc cùng tài khoản `umnuar.github.io`, dẫn tới lộ `refreshToken` dài hạn.
- **Cách vá đề xuất**:
  - Triển khai ứng dụng (hoặc tối thiểu giao diện quản trị) trên custom domain/subdomain độc lập để cô lập origin.
  - Giữ token truy cập ngắn hạn trong bộ nhớ RAM (hoặc dùng backend/Edge Function cấp cookie phiên `HttpOnly; Secure; SameSite=Strict` để tách `refreshToken` khỏi JavaScript).

---

#### `SEC-09` — CSP mở toàn bộ origin `https://cdn.jsdelivr.net`, Dynamic Remote `import()` không kiểm chứng nội dung & Cache runtime bền vững (CWE-829, CWE-693)
- **Mức độ**: `P2` *(hạ từ `FE-01` P1→P2 do `import()` dùng URL hằng và chưa có đường injection xác nhận)*
- **Vị trí chính xác**:
  - `vite.config.ts:52`
  - `src/services/whisper-stt.worker.ts:1, 87-92, 127`
  - `src/service-worker.ts:51, 72-86`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - `script-src` trong meta CSP cho phép toàn bộ origin `https://cdn.jsdelivr.net` (không giới hạn đường dẫn), khiến bất kỳ gói npm/GitHub công khai nào trên jsDelivr đều hợp lệ dưới CSP nếu xuất hiện HTML/script injection.
  - `whisper-stt.worker.ts` thực thi `await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1')` (xử lý luồng âm thanh micro) mà không có kiểm chứng toàn vẹn (SRI không áp dụng trực tiếp cho dynamic ES import), và file worker trên GitHub Pages không nhận HTTP header CSP riêng cho ngữ cảnh Worker.
  - `service-worker.ts:51, 72-86` lưu tài nguyên CDN vào `tudien-stt-runtime` thuộc `PRESERVED_CACHES` nên không bị xóa khi nâng cấp `CACHE_NAME`.
- **Tác động**: Giảm mạnh giá trị phòng thủ chiều sâu của CSP; gia tăng rủi ro chuỗi cung ứng và lưu giữ mã đã tải từ CDN qua nhiều vòng phát hành.
- **Cách vá đề xuất**:
  - Tự đóng gói (self-host) bản build đã kiểm chứng của `@huggingface/transformers` và `onnxruntime-web` `.wasm` trong `public/vendor/` (hoặc bundle Vite) và loại bỏ hoàn toàn `https://cdn.jsdelivr.net` khỏi `script-src`.
  - Gắn phiên bản cho `STT_RUNTIME_CACHE_NAME` để tự động làm mới khi nâng cấp ứng dụng; cấu hình HTTP CSP header cho cả tài liệu chính lẫn response của worker script khi chuyển sang nền tảng hỗ trợ custom headers.

---

#### `SEC-10` — Thiếu bảo vệ chống Clickjacking cho Admin Dashboard (CWE-1021)
- **Mức độ**: `P2` *(xác nhận `FE-06`)*
- **Vị trí chính xác**:
  - `vite.config.ts:52`
  - `src/features/dashboard/dashboard.ts:104-120`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Meta CSP chỉ có `frame-src 'none'` (kiểm soát iframe con), còn chỉ thị `frame-ancestors` không có hiệu lực trong thẻ `<meta>` theo chuẩn CSP Level 3. GitHub Pages không cho phép cấu hình HTTP header `X-Frame-Options` hay `Content-Security-Policy`.
  - Giao diện quản trị `#dashboard` không kiểm tra `window.self !== window.top`.
- **Tác động**: Trang bên thứ ba có thể nhúng `#dashboard` hoặc `#contribute` trong `<iframe>` để che phủ giao diện (UI Redressing) nhằm lừa admin thực hiện thao tác đăng nhập/duyệt/xóa nếu phiên khả dụng trong ngữ cảnh frame.
- **Cách vá đề xuất**:
  - Chuyển host hoặc đặt proxy (Cloudflare Pages/Worker, Netlify, Vercel) để gửi HTTP headers `Content-Security-Policy: frame-ancestors 'none'` và `X-Frame-Options: DENY`.
  - Bổ sung frame-guard phòng thủ chiều sâu tại `dashboard.ts`: khi `window.self !== window.top`, chặn hiển thị form đăng nhập và mọi nút thao tác quản trị, chỉ cung cấp liên kết mở ở cửa sổ gốc (`target="_top"`).

---

#### `SEC-11` — `getAudioUrl()` chấp nhận mọi URL `http://`/`https://` không kiểm tra Origin/Prefix (CWE-20, CWE-918/Client-side Request Leakage)
- **Mức độ**: `P2` *(xác nhận `FE-07`)*
- **Vị trí chính xác**:
  - `src/services/offline-sync.service.ts:17-33, 422-427`
  - `src/features/dashboard/tabs/contributions-tab.ts:290-301`
  - `src/features/dashboard/dashboard.ts:589-605`
  - `src/features/home/word-card.ts:111-129`
  - `supabase/schema.sql:296`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - `getAudioUrl()` cho qua mọi chuỗi bắt đầu bằng `http://` hoặc `https://` mà không kiểm tra `origin` hay đường dẫn bucket hợp lệ.
  - Kết hợp với `SEC-03`, URL tùy ý trong bảng `contributions` đi tới trình phát âm thanh của quản trị viên (`contributions-tab.ts:290`) và sau khi duyệt đi vào `dictionary_entries` (`schema.sql:296`), thẻ từ điển (`word-card.ts:111`) và hàm tải đồng bộ offline `downloadOfflineAudio()` (`offline-sync.service.ts:422-427` dùng `fetch()`, chịu kiểm soát bởi `connect-src` rộng hơn `media-src`).
- **Tác động**: Gây Mixed Content (`http://`), phát sinh yêu cầu mạng từ trình duyệt của quản trị viên/người dùng tới URL do dữ liệu bên ngoài chỉ định trong phạm vi CSP (hoặc toàn mạng khi chạy `vite dev` không CSP), làm lộ IP/User-Agent và thời điểm hoạt động.
- **Cách vá đề xuất**:
  - Trong `getAudioUrl()`: chỉ cho phép `https:` và khớp chính xác allowlist origin cấu hình (`window.location.origin`, `AUDIO_BASE_URL`, hoặc `SUPABASE_URL` kèm prefix `/storage/v1/object/public/contributions-audio/`); tốt hơn là chỉ lưu `object_path` nội bộ thay vì URL đầy đủ và ràng buộc tương đương ngay trong DB/RPC.

---

#### `SEC-12` — Gọi `ffmpeg` trên tệp untrusted thiếu timeout, giới hạn tiến trình, cách ly protocol/demuxer và dọn tệp tạm an toàn (CWE-400, CWE-377)
- **Mức độ**: `P2` *(xác nhận `BE-08`)*
- **Vị trí chính xác**:
  - `services/contribute-api/src/lib.rs:78`
  - `services/contribute-api/src/validation.rs:9-50`
  - `services/contribute-api/src/forwarder.rs:86-138`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Khi bật `TRANSCODE_BEFORE_FORWARD=true` (mặc định đang `false`), `transcode_to_webm_opus()` ghi byte chỉ qua kiểm tra magic bytes ngắn (2–12 byte) vào `env::temp_dir()` với tên theo nanosecond, rồi gọi `ffmpeg` mà không có `tokio::time::timeout`, không `kill_on_drop(true)`, không `Semaphore` giới hạn số tiến trình, không `-nostdin`, không `-protocol_whitelist file`, không ép input demuxer `-f` (`-f webm` hiện chỉ áp cho đầu ra), và không giới hạn `-t`/`-fs`/`-threads 1`.
  - Nếu future bị hủy (client ngắt kết nối) hoặc tiến trình crash, hai tệp tạm không được xóa; nếu chuyển mã thất bại hoặc đầu ra lớn hơn đầu vào, hệ thống âm thầm fallback giữ nguyên byte gốc chưa làm sạch (`forwarder.rs:125-138`).
- **Tác động**: Khi bật chuyển mã, tệp media cấu trúc bất thường có thể gây DoS CPU/RAM/`/tmp`, rò rỉ tiến trình con và mở rộng bề mặt tấn công parser của FFmpeg.
- **Cách vá đề xuất**:
  - Bọc `ffmpeg` bằng `Semaphore` (ví dụ tối đa 2 tiến trình), `tokio::time::timeout(15s)`, `.kill_on_drop(true)`, `Stdio::null()`, thư mục tạm riêng có quyền `0700` kèm RAII cleanup guard.
  - Truyền đủ cờ phòng thủ (`-nostdin`, `-protocol_whitelist file`, `-threads 1`, ép `-f <input_demuxer>` theo kết quả kiểm tra, `-t 120`, `-fs 2097152`, `-map 0:a:0 -vn -sn -dn`), và từ chối yêu cầu (`422`) nếu giải mã thất bại thay vì fallback byte thô.

---

#### `SEC-13` — Chuỗi cung ứng CI/CD GitHub Actions: Action ghim tag động, quyền mức workflow thừa cho job `build` & thiếu PR Security Gate (CWE-829, CWE-250)
- **Mức độ**: `P2` *(xác nhận `BE-09`)*
- **Vị trí chính xác**:
  - `.github/workflows/deploy.yml:3-7, 9-12, 22-26, 31-35, 49-66`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Cả 5 GitHub Actions đều ghim theo major tag (`@v4`, `@v5`) thay vì commit SHA 40 ký tự bất biến.
  - `permissions: pages: write, id-token: write` khai báo ở mức workflow nên job `build` (chạy `npm ci`, `npm test`, `npm run build`) kế thừa quyền triển khai dù chỉ job `deploy` cần. `actions/checkout` giữ mặc định `persist-credentials: true`.
  - Repo chưa có workflow kiểm tra trên `pull_request`, chưa chạy `cargo test --locked`, `cargo audit`, hay `npm audit` trong CI.
- **Tác động**: Nếu một action hoặc devDependency bị xâm nhập trong bước build, mã độc có quyền truy cập token git và OIDC/Pages trong job `build`; lỗ hổng dependency và lỗi bảo mật không bị chặn trước khi merge vào `main`.
- **Cách vá đề xuất**:
  - Đặt `permissions: contents: read` ở mức workflow; chỉ cấp `pages: write` và `id-token: write` riêng cho job `deploy`.
  - Ghim toàn bộ action theo commit SHA 40 ký tự kèm comment phiên bản, đặt `persist-credentials: false` trên `actions/checkout`, bật Dependabot (`github-actions`, `npm`, `cargo`), và bổ sung `.github/workflows/ci.yml` chạy trên `pull_request` (`npm test`, `npm audit --audit-level=high`, `cargo test --locked`, `cargo audit`).

---

#### `SEC-14` — Khóa Google API đầy đủ tồn tại trong lịch sử Git & mô hình lộ khóa client `VITE_GOOGLE_API_KEY` (CWE-798, CWE-312)
- **Mức độ**: `P2` *(phát hiện mới `NEW-01` bởi Codex)*
- **Vị trí chính xác**:
  - Lịch sử Git: `src/shared/constants/config.ts:6` tại các commit `872d2fa`, `dbb9bbf`, `37daffe` (literal đã gỡ tại commit `77b7bd7`)
  - Mã hiện tại: `src/shared/constants/config.ts:7`, `.github/workflows/deploy.yml:40`, `src/services/sheets.service.ts:277`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Mặc dù working tree hiện tại không còn chứa literal khóa và `.env` đã nằm trong `.gitignore`, lịch sử Git công khai vẫn lưu nguyên một giá trị Google API key đầy đủ (không trích dẫn giá trị trong báo cáo này).
  - Đồng thời, nếu `VITE_GOOGLE_API_KEY` được cấu hình trong GitHub Secrets (`deploy.yml:40`), khóa sẽ được Vite nhúng dạng văn bản rõ vào JS bundle và gửi qua query string `?key=...` (`sheets.service.ts:277`).
- **Tác động**: Nếu khóa cũ trong lịch sử Git chưa bị thu hồi hoặc khóa mới chưa giới hạn chặt API/HTTP Referrer trên Google Cloud Console, kẻ tấn công có thể lạm dụng hạn mức/chi phí Google Cloud Project hoặc gọi các Google API khác đang bật trên cùng project.
- **Cách vá đề xuất**:
  - Kiểm tra ngay trên Google Cloud Console và **thu hồi/xóa khóa cũ** từng xuất hiện ở các commit `872d2fa`–`37daffe`; rà soát nhật ký sử dụng quota.
  - Nếu còn dùng `VITE_GOOGLE_API_KEY` phía trình duyệt, bắt buộc áp dụng cả hai ràng buộc: **Application restriction (HTTP referrers)** chỉ cho domain dự án và **API restriction** chỉ cho Google Sheets API (read-only); ưu tiên loại bỏ hẳn khỏi frontend nếu đã chuyển sang dữ liệu tĩnh/Supabase.

---

#### `SEC-15` — Thiếu xác nhận ghi mức ứng dụng (ACK) gây mất dữ liệu im lặng ở Outbox, Dashboard Drawer và Rust Forwarder (CWE-754, CWE-755)
- **Mức độ**: `P2` *(phát hiện mới `NEW-04` bởi Codex)*
- **Vị trí chính xác**:
  - `src/services/offline-sync.service.ts:167-175`
  - `src/services/contribution-outbox.service.ts:267`
  - `src/features/dashboard/dashboard-store.ts:424-440`
  - `src/features/dashboard/dashboard.ts:819`
  - `services/contribute-api/src/forwarder.rs:174-190`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Nhánh gửi trực tiếp Apps Script dùng `fetch(..., { mode: 'no-cors' })` (`offline-sync.service.ts:167`) nên trình duyệt trả phản hồi opaque không đọc được status/body, nhưng hàm vẫn coi là thành công và `contribution-outbox.service.ts:267` xóa mục đóng góp khỏi hàng đợi offline ngay lập tức.
  - Tương tự, `syncQueueToGoogleSheet()` (`dashboard-store.ts:436`) và `dashboard.ts:819` xóa toàn bộ hàng đợi chỉnh sửa của admin chỉ dựa vào HTTP 2xx mà không kiểm tra payload xác nhận lưu; phía Rust `forwarder.rs:174` cũng coi phản hồi 2xx không parse được JSON (ví dụ trang lỗi HTML hoặc trang đăng nhập chuyển hướng của Google) là đã đồng bộ thành công.
- **Tác động**: Mất dữ liệu đóng góp cộng đồng hoặc kết quả kiểm duyệt của quản trị viên trong im lặng khi endpoint lỗi, hết hạn mức, thay đổi quyền hoặc trả trang HTML thay vì JSON ACK; làm giảm độ tin cậy toàn vẹn dữ liệu.
- **Cách vá đề xuất**:
  - Ngừng xóa mục khỏi outbox/queue nếu không nhận được JSON ACK có cấu trúc rõ ràng (`{ "ok": true, "id": "..." }`) qua request đọc được phản hồi (CORS hợp lệ hoặc qua Supabase/Rust API).
  - Trong `forwarder.rs`: yêu cầu `Content-Type` JSON hợp lệ và kiểm tra tường minh trường thành công (`ok: true`) thay vì chấp nhận mọi HTTP 2xx không parse được JSON.

---

#### `SEC-16` — Lỗ hổng vòng đời phiên quản trị: bỏ qua `expiresAt`, bypass `expiresAt = 0`, giữ token hết hạn khi lỗi mạng, race refresh-vs-logout và bỏ qua lỗi thu hồi phiên (CWE-613)
- **Mức độ**: `P2` *(xác nhận `FE-04` + hợp nhất phần liên quan của `BE-13`)*
- **Vị trí chính xác**:
  - `src/services/supabase.service.ts:164-167, 199-251, 298-317, 329-349`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  1. `isAdminAuthenticated()` (`supabase.service.ts:164-167`) chỉ kiểm tra sự tồn tại của `accessToken` và `email` mà không kiểm tra `expiresAt`.
  2. `refreshAdminSessionIfNeeded()` (`supabase.service.ts:204`) kiểm tra `if (!current.expiresAt || current.expiresAt > nowSec + 60)` — khiến `expiresAt = 0` bị coi là còn hạn vĩnh viễn; khối `catch` (`248-250`) trả lại chính `current` đã hết hạn khi lỗi mạng.
  3. Không có đồng bộ giữa refresh đang bay và `signOutAdmin()`: một lượt refresh đang chạy có thể hoàn tất sau khi người dùng bấm đăng xuất và ghi lại phiên mới vào `sessionStorage`.
  4. `signOutAdmin()` (`329-349`) xóa local storage trước rồi gọi `/auth/v1/logout` bằng `accessToken` có thể đã hết hạn và bỏ qua HTTP status/lỗi — dẫn đến `refreshToken` phía server không được thu hồi.
  5. Khi `signInAdmin()` đăng nhập Auth thành công nhưng không có trong `admin_users` (`310-317`), hàm không gọi `/auth/v1/logout` để hủy phiên non-admin vừa cấp và trả thông báo lỗi lộ tên bảng `admin_users`.
- **Tác động**: Phiên quản trị có thể không được thu hồi thực sự trên máy chủ khi đăng xuất hoặc bị ghi phục hồi ngoài ý muốn do race condition; lộ thông tin tồn tại tài khoản Auth và tên bảng nội bộ.
- **Cách vá đề xuất**:
  - Kiểm tra `session.expiresAt > nowSec` trong `isAdminAuthenticated()`; bỏ `!current.expiresAt` và trả `null` khi lỗi mạng với token đã quá hạn; dùng cơ chế single-flight (promise chung + monotonic session epoch/generation counter) để ngăn refresh ghi đè sau khi logout.
  - Trước khi gọi `/auth/v1/logout`, làm mới token nếu cần và kiểm tra phản hồi; gọi `/auth/v1/logout` ngay khi kiểm tra `admin_users` thất bại và chuẩn hóa thông báo lỗi đăng nhập chung.

---

### Nhóm P3 — Mức độ Thấp / Phòng thủ chiều sâu (Low / Hardening)

#### `SEC-17` — Service Worker: Routing cache rộng, thiếu `waitUntil`/`status === 200` và xóa nhầm cache của ứng dụng khác trên cùng origin (CWE-693, CWE-400)
- **Mức độ**: `P3` *(hạ từ `FE-05` P2→P3 + hợp nhất `NEW-05`)*
- **Vị trí chính xác**:
  - `src/service-worker.ts:50-65, 72-92, 126-184`
  - `src/services/offline-sync.service.ts:299`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Nhánh audio (`126-144`) khớp mọi URL có `/audio/` hoặc `.webm` mà không ràng buộc `origin`, `status === 200` hay `Content-Type: audio/*`; nhánh navigation/SWR (`146-184`) thiếu `event.waitUntil()` cho thao tác `cache.put()` và kiểm tra `url.origin === sw.location.origin` thay vì phạm vi subpath `/xodang/`.
  - Đáng chú ý (`NEW-05`): khi sự kiện `activate` chạy (`service-worker.ts:50-65`), SW xóa **toàn bộ** Cache Storage trên origin ngoài 3 tên trong `PRESERVED_CACHES`, làm xóa cả cache của các ứng dụng GitHub Pages khác nằm dưới `umnuar.github.io`.
- **Tác động**: Nguy cơ cache nhầm tài nguyên không đúng loại/phạm vi, làm mất dữ liệu cache của các ứng dụng cùng origin `umnuar.github.io` và làm phình cache khi không đặt giới hạn LRU/TTL.
- **Cách vá đề xuất**:
  - Ràng buộc fetch theo allowlist origin + prefix scope (`new URL('./', sw.location.href).pathname`), chỉ cache khi `response.status === 200` và đúng `Content-Type`, bọc `cache.put()` trong `event.waitUntil()`.
  - Trong `activate`, chỉ xóa các cache mang tiền tố riêng của dự án (ví dụ `key.startsWith('tudien-') && !PRESERVED_CACHES.has(key)`).

---

#### `SEC-18` — CSV Formula Injection khi xuất tệp Excel (`.csv`) từ Dashboard (CWE-1236)
- **Mức độ**: `P3` *(xác nhận `FE-09`)*
- **Vị trí chính xác**:
  - `src/features/dashboard/dashboard-store.ts:312-318, 342-359`
  - `src/features/dashboard/dashboard.ts:802-810`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - `escapeCsvCell()` chỉ xử lý dấu phẩy, ngoặc kép và xuống dòng mà không trung hòa các ký tự bắt đầu công thức bảng tính (`=`, `+`, `-`, `@`, `\t`, `\r`). Tệp xuất có BOM UTF-8 nhằm mở trực tiếp bằng Microsoft Excel.
- **Tác động**: Nếu dữ liệu mục từ/ghi chú chứa chuỗi mở đầu bằng ký tự công thức được xuất ra và mở trong Excel/Calc, bảng tính có thể diễn giải thành công thức ngoài ý muốn.
- **Cách vá đề xuất**:
  - Tiền tố hóa dấu nháy đơn `'` cho mọi ô có giá trị khớp `/^[\s]*[=+\-@\t\r]/` (hoặc sau khi trim khoảng trắng đầu) trước khi thực hiện escape CSV chuẩn.

---

#### `SEC-19` — Thiếu CSP trên `public/offline.html` (chứa inline script), `style-src 'unsafe-inline'` và chưa kiểm chứng SHA-256 dữ liệu tĩnh (CWE-693, CWE-354)
- **Mức độ**: `P3` *(xác nhận `FE-10` ở mức hardening)*
- **Vị trí chính xác**:
  - `vite.config.ts:22, 33-52`
  - `public/offline.html:1-11, 454-594`
  - `src/services/sheets.service.ts:157-161, 214-242`
  - `src/services/offline-sync.service.ts:501-512`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Plugin CSP chỉ chèn meta tag vào `index.html` và `games.html`; `public/offline.html` không có CSP và chạy inline `<script>` ~140 dòng.
  - `vite.config.ts:52` duy trì `style-src 'self' 'unsafe-inline'` và giữ sẵn các domain bên ngoài trong `connect-src` ngay cả khi không sử dụng.
  - Trường `sha256` trong manifest JSON/audio chỉ dùng làm chuỗi so sánh phiên bản mà chưa tính lại `crypto.subtle.digest('SHA-256', bytes)` để đối chiếu nội dung tải về.
- **Tác động**: Giảm hiệu lực phòng thủ chiều sâu trên toàn origin và không phát hiện được sai lệch toàn vẹn byte khi lưu dữ liệu vào IndexedDB.
- **Cách vá đề xuất**:
  - Tách inline script/style của `public/offline.html` ra tệp `.js`/`.css` riêng và chèn `<meta http-equiv="Content-Security-Policy">` nghiêm ngặt; chỉ đưa vào `connect-src` các origin thực sự dùng theo cấu hình build; đối chiếu `crypto.subtle.digest('SHA-256', buffer)` với manifest từ nguồn tin cậy trước khi lưu cache/IndexedDB.

---

#### `SEC-20` — Policy `dictionary_entries_public_select` cho phép `anon` đọc các mục từ đã đánh dấu `is_hidden = true` (CWE-602, CWE-200)
- **Mức độ**: `P3` *(xác nhận `BE-10`)*
- **Vị trí chính xác**:
  - `supabase/schema.sql:138-141`
  - `src/services/sheets.service.ts:409-448`
  - `src/features/dashboard/tabs/tudien-tab.ts:186, 522`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Policy `SELECT` đặt `USING (true)` nên việc ẩn mục từ (`is_hidden = true`, mô tả trên UI là *"Ẩn tạm khỏi tra cứu"*) chỉ được lọc ở phía trình duyệt. Người dùng gọi trực tiếp PostgREST vẫn đọc được toàn bộ dòng ẩn.
- **Tác động**: Lộ nội dung các mục từ đang tạm ẩn (nháp, sai sót hoặc nhạy cảm) nếu mục tiêu nghiệp vụ yêu cầu bảo mật thông tin chứ không chỉ ẩn giao diện.
- **Cách vá đề xuất**:
  - Nếu mục ẩn cần bảo mật truy cập, đổi policy sang `USING (not is_hidden or public.is_admin())`, truyền admin JWT khi dashboard gọi `fetchSupabaseDictionaryEntries()`, và lọc bỏ bản ghi ẩn khi tạo snapshot công khai.

---

#### `SEC-21` — Rust API: CORS mặc định `*` và trả chi tiết lỗi nội bộ/upstream trong phản hồi JSON (CWE-942, CWE-209)
- **Mức độ**: `P3` *(xác nhận `BE-11`)*
- **Vị trí chính xác**:
  - `services/contribute-api/src/lib.rs:51-56, 211, 276, 314, 325, 413-415, 465-468, 520-546`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Khi biến môi trường `ALLOWED_ORIGINS` trống hoặc chứa `*`, router rơi về `AllowOrigin::Any`.
  - `json_error()` trả trực tiếp chuỗi lỗi parser multipart, lỗi hệ thống tệp (`save_upload`) và lỗi từ upstream Apps Script ra phản hồi HTTP. *(Mức tác động của việc thiếu security headers như `X-Content-Type-Options` thấp hơn vì router chỉ trả JSON.)*
- **Tác động**: Cho phép mọi website gọi API nếu quên cấu hình môi trường; lộ chi tiết lỗi nội bộ/upstream hỗ trợ trinh sát.
- **Cách vá đề xuất**:
  - Đổi mặc định `ALLOWED_ORIGINS` sang danh sách rỗng (từ chối cross-origin nếu chưa cấu hình rõ); ghi chi tiết lỗi vào log server và trả mã lỗi ổn định/thông điệp chung cho client; bổ sung `X-Content-Type-Options: nosniff` và `Cache-Control: no-store`.

---

#### `SEC-22` — `Dockerfile` chưa ghim digest base image, thiếu `--locked`, luôn cài `ffmpeg` và thiếu `HEALTHCHECK` (CWE-829, CWE-1104)
- **Mức độ**: `P3` *(xác nhận `BE-12`)*
- **Vị trí chính xác**:
  - `services/contribute-api/Dockerfile:1-17`
  - `services/contribute-api/Cargo.lock:1`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - `rust:1-slim` và `debian:bookworm-slim` dùng tag động không ghim `@sha256:...`; `COPY Cargo.toml Cargo.lock*` kết hợp `cargo build --release` thiếu cờ `--locked` dù repo đã có `Cargo.lock`; gói `ffmpeg` cùng nhiều thư viện codec C/C++ luôn được cài trong runtime dù mặc định tắt transcode; thiếu `HEALTHCHECK`.
- **Tác động**: Giảm tính tái lập chuỗi cung ứng và tăng bề mặt CVE trong container runtime.
- **Cách vá đề xuất**:
  - Ghim `@sha256` digest cho cả hai base image, đổi thành `COPY Cargo.toml Cargo.lock ./` và `RUN cargo build --release --locked`, tách build arg tùy chọn cho `ffmpeg`, và thêm `HEALTHCHECK`.

---

#### `SEC-23` — Snapshot tĩnh GitHub Pages công khai ghi chú và hàng chờ P0/KWIC dù bảng Supabase bị khóa RLS chỉ cho admin (CWE-200)
- **Mức độ**: `P3` *(phát hiện mới `NEW-03` bởi Codex)*
- **Vị trí chính xác**:
  - `scripts/build-dashboard-data.mjs:6, 231, 282, 459`
  - `scripts/seed-supabase.mjs:134`
  - `supabase/schema.sql:220-230`
  - `vite.config.ts:16`
- **Cơ chế & Kịch bản khai thác (khái niệm)**:
  - Trên Supabase, hai bảng `p0_reviews` và `kwic_decisions` được khóa chặt bằng RLS chỉ cho phép admin (`schema.sql:220-230`). Tuy nhiên, script `build-dashboard-data.mjs` xuất cùng tập dữ liệu ghi chú, mã audio và hàng chờ P0/KWIC vào snapshot tĩnh công khai trên GitHub Pages (và `seed-supabase.mjs:134` đọc chính snapshot đó để nạp vào bảng được bảo vệ).
- **Tác động**: Chính sách phân quyền RLS trên Supabase bị mất nhất quán với thực tế phát hành tĩnh — mọi người đều có thể tải trực tiếp tệp JSON snapshot chứa ghi chú kiểm duyệt nội bộ P0/KWIC.
- **Cách vá đề xuất**:
  - Xác định rõ dữ liệu nào được phép công khai; loại bỏ các trường ghi chú/hàng chờ kiểm duyệt nội bộ khỏi snapshot tĩnh trên GitHub Pages và chỉ tải dữ liệu P0/KWIC từ Supabase sau khi quản trị viên xác thực.

---

## 4. Danh sách False Positive, Phần Loại bỏ & Điều chỉnh bởi Codex

Trong Bước 3, Codex đã đối chiếu trực tiếp toàn bộ 23 phát hiện từ Bước 2 với mã nguồn thực tế tại commit `de9df82` và thực hiện các hiệu chỉnh sau nhằm loại bỏ cảnh báo giả và định cỡ chính xác rủi ro:

| Mã Bước 2 | Quyết định Codex | Lý do kỹ thuật & Bằng chứng (`file:line`) |
| :--- | :--- | :--- |
| **FE-01** | **Loại kết luận XSS trực tiếp · Hạ `P1` → `P2`** (`SEC-09`) | `whisper-stt.worker.ts:87` dùng URL hằng cố định, chưa có đường đưa mã không tin cậy vào `import()`. Rủi ro thực tế là CSP `cdn.jsdelivr.net` quá rộng và chuỗi cung ứng (defense-in-depth), không phải XSS trực tiếp đã khai thác được. |
| **BE-01** | **Loại kết luận Stored XSS trực tiếp trên Supabase domain** (`SEC-02`, giữ `P1` vì storage abuse/tệp tùy ý) | Theo cơ chế bảo mật mặc định của Supabase Storage, HTML được trả dạng text và SVG có lớp bảo vệ tải xuống/sandbox; repo không chứa response headers thực tế của deployment để khẳng định XSS trực tiếp. Tuy nhiên việc mở public upload tùy ý cho `anon` không giới hạn MIME/path và rò rỉ tệp mồ côi vẫn đủ ngưỡng `P1`. |
| **BE-02** | **Loại kết luận vượt quyền tức thời · Hạ `P1` → `P2`** (`SEC-06`) | `is_admin()` (`schema.sql:114`) bắt buộc `auth.role() = 'authenticated'` với JWT đã ký; khả năng chiếm quyền phụ thuộc thêm vào cấu hình Supabase Auth bên ngoài repo (bật signup công khai / tắt xác minh email). |
| **BE-03** | **Loại kết luận giả mạo audit trong RPC `approve` · Hạ `P1` → `P2`** (`SEC-07`) | `approve_contribution()` kiểm tra `is_admin()` (`schema.sql:256`) và tự đặt `reviewed_by` từ JWT cùng `reviewed_at = now()` (`schema.sql:317`). Chỉ nhánh `PATCH` từ chối (`supabase.service.ts:600`) mới tin trường từ client. Do yêu cầu quyền admin đã xác thực, tác động thực tế ở mức `P2` (toàn vẹn dữ liệu/race). |
| **FE-04** | **Loại kết luận bypass phân quyền backend sau khi thu hồi admin** (`SEC-16`, giữ `P2`) | Việc `refreshAdminSessionIfNeeded()` không kiểm tra lại `admin_users` chỉ khiến UI tiếp tục hiển thị trạng thái mở khóa; mọi thao tác ghi trên Supabase vẫn bị RLS `is_admin()` chặn phía máy chủ. |
| **BE-05** | **Thu hẹp nhận định trường text vô hạn · Gộp vào `SEC-01`** | Dù từng trường text trong `lib.rs:320` thiếu giới hạn riêng, tổng payload multipart vẫn bị chặn bởi `DefaultBodyLimit::max(max_upload_bytes + 512 KiB)` (`lib.rs:537`). Tuy nhiên tổ hợp rate-limit spoof + OOM `HashMap` + đầy đĩa + O(N²) JSONL + `tokio::spawn` giữ vững mức `P1`. |
| **BE-06 / FE-08** | **Loại gán nhãn `SHEET_ID` là secret · Hạ `BE-06` `P1` → `P2`** (`SEC-05`) | `SHEET_ID` (`config.ts:8`) là định danh tài nguyên, không phải bí mật. Mã nguồn chứng minh URL Apps Script công khai và thiếu xác thực ứng dụng, nhưng tác động ghi nhạy cảm phụ thuộc vào cấu hình handler phía Google (nâng lại `P1` nếu handler cho phép ghi nhạy cảm không kiểm soát). |
| **BE-07** | **Nâng `P2` → `P1`** (`SEC-03`) | Do `created_at` có thể bị `anon` đặt ở tương lai kết hợp truy vấn không phân trang `order=created_at.desc&limit=500` (`supabase.service.ts:546`), kẻ tấn công có thể làm tê liệt thực tế hàng đợi kiểm duyệt mà không cần xác thực. |
| **BE-08** | **Loại khẳng định chắc chắn RCE/SSRF qua polyglot** (`SEC-12`, giữ `P2`) | `forwarder.rs:98` truyền đối số qua mảng `argv` trực tiếp (không command injection). Kiểm tra magic bytes không xác thực toàn bộ container nhưng mã nguồn chưa chứng minh đường polyglot tất định tới SSRF/RCE; bật transcode mở rộng bề mặt DoS/parser nhưng chưa đủ tự động nâng `P1`. |
| **FE-05** | **Loại kết luận cache được `206` hoặc cache bất tử · Hạ `P2` → `P3`** (`SEC-17`, gộp `NEW-05`) | Theo chuẩn Fetch/Service Worker, `Cache.put()` từ chối mã `206 Partial Content` (promise bị reject do không `await`), phản hồi `opaque` có `response.ok === false` nên không vào nhánh ghi, luồng `offline-sync.service.ts:299` có dọn `.webm` theo corpus và trình duyệt tự thu hồi theo quota. Tuy nhiên lỗi `activate` xóa nhầm cache của app khác cùng origin (`NEW-05`) là có thật. |
| **FE-10** | **Loại gán nhãn rò rỉ PII ngoài ý định** (`SEC-19`, giữ `P3` cho hardening) | Email và số Zalo (`index.html:213`, `footer.html:12`, `offline.html:447`) được trình bày chủ đích trong mục liên hệ hỗ trợ công khai, không phải rò rỉ dữ liệu ngoài ý định. |
| **Tuyên bố "Không có khóa trong Git"** | **Bác bỏ bởi Codex** (`SEC-14` / `NEW-01`) | Kiểm tra lịch sử Git cục bộ phát hiện khóa Google API đầy đủ tại `src/shared/constants/config.ts:6` trong các commit `872d2fa`, `dbb9bbf`, `37daffe`. |

### Các khu vực đã kiểm chứng chéo và xác nhận AN TOÀN
- **XSS & Open Redirect**: Không tìm thấy đường dữ liệu không tin cậy dẫn tới thực thi HTML/JS hay chuyển hướng tự động tùy ý trên `src/main.ts`, `games*.ts`, `certificate.ts`, `chat.ts`, `home.ts`, `dashboard/`, `public/offline.html`, `public/theme-init.js`.
- **SQL Injection, PostgREST Injection & RLS ghi dữ liệu**: `is_admin()` và `approve_contribution()` chỉ dùng SQL tĩnh; client mã hóa tham số bằng `encodeURIComponent`; toàn bộ bảng ghi nội dung (`dictionary_entries`, `quiz_items`, `game_items`, `chat_faqs`, `p0_reviews`, `kwic_decisions`) và `contributions` đọc/sửa/xóa đều khóa chặt bằng `is_admin()`.
- **Path Traversal & `scripts/`**: `sanitize_filename()` (`validation.rs:74`) và `lib.rs:375` chặn traversal an toàn; không có `child_process`/`eval` nguy hiểm trong `scripts/`; `.env` hiện tại được `.gitignore` bỏ qua và `seed-supabase.mjs:28` chỉ đọc `SUPABASE_SERVICE_ROLE_KEY` từ môi trường cục bộ.
- **Happy DOM Advisory (`GHSA-834v-8h66-3h79`)**: Phiên bản `happy-dom` trong `package-lock.json:1192` thuộc dải cảnh báo, nhưng các bộ test (`vitest.config.ts:17`) chỉ chạy trên fixture nội bộ, không có đường đưa HTML không tin cậy từ bên ngoài vào Happy DOM (nên nâng cấp định kỳ cùng Vite nhưng không phải lỗ hổng runtime sản phẩm).

---

## 5. Kế hoạch Vá Ưu tiên (Prioritized Remediation Roadmap)

### Pha 0 — Khẩn cấp (Trong 24–48 giờ)
1. **Thu hồi khóa Google API cũ (`SEC-14`)**: Xác minh và vô hiệu hóa ngay khóa từng lộ ở các commit `872d2fa`–`37daffe` trên Google Cloud Console; rà soát quota và áp ràng buộc HTTP Referrer + chỉ Sheets API (read-only) cho mọi khóa đang hoạt động.
2. **Nâng cấp Vite (`SEC-04`)**: Cập nhật `vite` lên `>= 6.4.6` (cùng bản vá `happy-dom` mới nhất) và giữ dev server chỉ lắng nghe loopback.
3. **Khóa hàng đợi `contributions` & Storage bucket (`SEC-02`, `SEC-03`)**:
   - Đặt `allowed_mime_types` và regex đường dẫn cho bucket `contributions-audio` (lộ trình ngắn hạn chuyển sang bucket staging `public = false` + signed upload qua Edge Function).
   - Giới hạn cột `INSERT` của `anon` trên `contributions`, bổ sung `BEFORE INSERT` trigger ép `created_at = now()` và reset các trường review, thêm `CHECK` độ dài cột và phân trang cho màn hình duyệt.
4. **Chống DoS cho Rust `contribute-api` (`SEC-01`)**: Chuyển xác định IP sang `ConnectInfo<SocketAddr>` + `TRUSTED_PROXIES`, giới hạn kích thước & dọn `HashMap` của `RateLimiter`, thêm `ConcurrencyLimitLayer`, `Semaphore` cho async forwarder, giới hạn độ dài trường text và hạn mức đĩa.

### Pha 1 — Ngắn hạn (Trong 1–2 tuần)
5. **Tạo RPC nguyên tử cho luồng duyệt/từ chối (`SEC-07`)**: Bổ sung kiểm tra `status = 'pending' AND approved_entry_id IS NULL` + validate đầu vào trong `approve_contribution()`, thêm RPC `reject_contribution()` và `REVOKE ALL FROM PUBLIC, anon`.
6. **Gắn quyền admin vào `auth.uid()` (`SEC-06`)**: Di chuyển khóa chính `admin_users` sang `user_id uuid REFERENCES auth.users(id)`, xác minh `email_confirmed_at IS NOT NULL`, tắt public signup trên Supabase Auth.
7. **Loại bỏ đường ghi Apps Script không xác thực & bổ sung ACK (`SEC-05`, `SEC-15`)**: Xóa URL `/exec` hardcode, xoay deployment mới kèm xác thực secret/HMAC phía server, gỡ `VITE_DASHBOARD_SYNC_URL` không auth, và yêu cầu JSON ACK tường minh trước khi xóa hàng đợi ở outbox/drawer/forwarder.
8. **Sửa vòng đời phiên admin & allowlist `getAudioUrl()` (`SEC-16`, `SEC-11`)**: Kiểm tra `expiresAt`, dùng single-flight chống race refresh-vs-logout, đảm bảo thu hồi `refreshToken` khi đăng xuất, và ràng buộc `getAudioUrl()` theo `https:` + allowlist origin/prefix bucket.

### Pha 2 — Trung hạn (Trong 2–4 tuần)
9. **Tách Origin & bật HTTP Security Headers (`SEC-08`, `SEC-10`)**: Di chuyển ứng dụng sang custom domain riêng (qua Cloudflare Pages/proxy hoặc nền tảng hỗ trợ headers) để gửi `frame-ancestors 'none'`, `X-Frame-Options: DENY`, cô lập hoàn toàn khỏi các repo khác trên `umnuar.github.io`, và thêm frame-guard trên `#dashboard`.
10. **Self-host Whisper STT & siết CSP (`SEC-09`)**: Đóng gói nội bộ `@huggingface/transformers` + `onnxruntime-web` `.wasm`, loại bỏ `https://cdn.jsdelivr.net` khỏi `script-src`, và gắn phiên bản cho `STT_RUNTIME_CACHE_NAME`.
11. **Hardening FFmpeg & CI/CD (`SEC-12`, `SEC-13`)**: Bổ sung timeout, `kill_on_drop`, `-nostdin`, `-protocol_whitelist file`, ép `-f` demuxer và RAII tempdir cho FFmpeg; ghim toàn bộ GitHub Actions theo commit SHA 40 ký tự, tách `permissions` theo từng job, và tạo `ci.yml` kiểm tra `pull_request` (`npm test`, `npm audit`, `cargo test --locked`, `cargo audit`).

### Pha 3 — Củng cố Chiều sâu (Backlog)
12. **Vệ sinh Service Worker, Export, Hardening & Snapshot (`SEC-17` – `SEC-23`)**: Thu hẹp phạm vi cache và chỉ xóa cache mang prefix `tudien-` khi `activate`; chống CSV Formula Injection; tách inline script & thêm CSP cho `public/offline.html` kèm kiểm tra `SHA-256`; lọc `is_hidden` ở RLS nếu cần bảo mật nội dung ẩn; khóa mặc định CORS & ẩn chi tiết lỗi Rust API; ghim `@sha256` & `--locked` trong `Dockerfile`; loại bỏ ghi chú kiểm duyệt nội bộ P0/KWIC khỏi snapshot tĩnh công khai.
