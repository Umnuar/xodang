<div align="center">

# Chính Sách Bảo Mật (Security Policy)

### *Tiêu Chuẩn An Toàn Mã Nguồn, Phòng Vệ Kiến Trúc & Quy Trình Tiết Lộ Lỗ Hổng*

[![Security Policy](https://img.shields.io/badge/Security_Policy-Active-22c55e?style=flat-square&logo=shield)](https://github.com/Umnuar/xodang/security)
[![Private Reporting](https://img.shields.io/badge/Reporting-GitHub_Private_Advisory-3b82f6?style=flat-square&logo=github)](https://github.com/Umnuar/xodang/security/advisories/new)
[![Severity Standard](https://img.shields.io/badge/Severity-CVSS_v3.1-6366f1?style=flat-square)](https://www.first.org/cvss/)

[English](SECURITY.en.md) • **Tiếng Việt** • **[Gửi Báo Cáo Riêng Tư](https://github.com/Umnuar/xodang/security/advisories/new)**

</div>

---

Dự án **Từ Điển Xơ Đăng – Tiếng Việt** (`tudien-xedang`) áp dụng mô hình phòng vệ nhiều lớp theo **OWASP ASVS** cho Web PWA, cơ sở dữ liệu Supabase PostgreSQL/Storage và dịch vụ Rust phụ trợ.

---

## 1. Phiên bản được hỗ trợ (Supported Versions)

| Phiên bản | Hỗ trợ bảo mật | Phạm vi | Chính sách xử lý |
| :---: | :---: | :--- | :--- |
| **10.0.x** | Có | Web PWA (`src/`), Supabase Schema (`supabase/schema.sql`), Rust Tooling & Contribute Gateway (`services/contribute-api`, `tools/audio-optimizer`) | Vá khẩn cấp các lỗ hổng P0/P1 trên nhánh `main` |
| **< 10.0.0** | Không | Phiên bản legacy | Ngừng hỗ trợ; khuyến nghị nâng cấp lên nhánh `main` |

---

## 2. Quy trình báo cáo lỗ hổng (Responsible Disclosure)

### Kênh tiếp nhận ưu tiên
Vui lòng gửi báo cáo riêng tư qua **GitHub Private Security Advisory**:
- **[Tạo Security Advisory riêng tư](https://github.com/Umnuar/xodang/security/advisories/new)**

> [!WARNING]
> **Không** mở Issue công khai, Pull Request hoặc đăng tải PoC khai thác trước khi bản vá được kiểm chứng và phát hành.

### Thông tin cần đính kèm
1. **Phân loại:** Mã CWE / OWASP (ví dụ: `CWE-79` XSS, `CWE-434` Unrestricted Upload, `CWE-284` Broken Access Control, `CWE-22` Path Traversal).
2. **Thành phần ảnh hưởng:** Đường dẫn tệp cụ thể (`src/*`, `supabase/schema.sql`, `services/contribute-api/*`, `.github/workflows/*`).
3. **Kịch bản tái hiện tối thiểu (PoC):** Không tác động lên dữ liệu thật hoặc gây gián đoạn dịch vụ công cộng.
4. **Đánh giá mức độ:** Ước lượng theo **CVSS v3.1** kèm điều kiện tiền đề.

### Cam kết thiện chí (Safe Harbor)
Dự án không truy cứu đối với các nghiên cứu bảo mật thiện chí tuân thủ nguyên tắc: không phá hoại dữ liệu, không thử tải DoS/DDoS, không truy cập dữ liệu riêng tư của người dùng khác và cho thời gian hợp lý để phát hành bản vá trước khi công bố.

### Ngoài phạm vi (Out of Scope)
- `VITE_SUPABASE_ANON_KEY` công khai trên client (được bảo vệ bởi Row Level Security ở tầng PostgreSQL) và khóa đọc Google Sheets cũ giới hạn theo HTTP Referrer.
- Tấn công từ chối dịch vụ (DoS/DDoS) lên GitHub Pages hoặc hạ tầng bên thứ ba.
- Lỗi chỉ xảy ra trên trình duyệt lỗi thời không hỗ trợ Web Crypto / ES2022 / `CacheStorage`.

---

## 3. Thời gian phản hồi mục tiêu (SLA)

| Mức độ (CVSS v3.1) | Điểm | Xác nhận tiếp nhận | Mục tiêu phát hành bản vá |
| :--- | :---: | :---: | :--- |
| **Critical** | 9.0 – 10.0 | ≤ 24 giờ | ≤ 48 giờ |
| **High** | 7.0 – 8.9 | ≤ 48 giờ | ≤ 72 giờ |
| **Medium** | 4.0 – 6.9 | ≤ 72 giờ | Chu kỳ 7–14 ngày |
| **Low** | 0.1 – 3.9 | ≤ 5 ngày | Bản phát hành kế tiếp |

---

## 4. Kiến trúc phòng vệ đã triển khai

### 4.1. Chuỗi cung ứng & CI/CD
- **Zero Frontend Runtime Dependencies:** [package.json](package.json) không có `dependencies` runtime, loại bỏ bề mặt tấn công từ gói npm bên thứ ba trên trình duyệt.
- **Lockfile & Pinning:** Cài đặt tái lập bằng `npm ci` ([package-lock.json](package-lock.json)), `cargo --locked` (`Cargo.lock`), và ghim commit SHA cho các GitHub Actions trong [.github/workflows/](.github/workflows/).

### 4.2. Content Security Policy (CSP) & Chống XSS / Clickjacking / CSV Injection
- [vite.config.ts](vite.config.ts) nạp biến môi trường qua `loadEnv()` và tự động chèn `<meta http-equiv="Content-Security-Policy">` vào `dist/index.html` và `dist/games.html`, đồng thời [public/offline.html](public/offline.html) tách toàn bộ script ra [public/offline.js](public/offline.js) (không dùng inline script).
- Toàn bộ dữ liệu động (kết quả tra từ, Dashboard, FAQ, đóng góp, bảng xếp hạng) được dựng bằng DOM API an toàn (`createElement` + `textContent`).
- **Audio URL Allowlist:** `getAudioUrl()` trong [src/services/offline-sync.service.ts](src/services/offline-sync.service.ts) chỉ cho phép đường dẫn tương đối nội bộ hoặc URL HTTPS khớp origin/bucket đã cấu hình, chặn scheme nguy hiểm (`javascript:`, `data:`, `file:`) và traversal (`%2f`, `%5c`).
- **CSV Formula Neutralization:** `escapeCsvCell()` trong [src/features/dashboard/dashboard-store.ts](src/features/dashboard/dashboard-store.ts) vô hiệu hóa mọi ô bắt đầu bằng `=`, `+`, `-`, `@`, `\t`, `\r` (kể cả có dấu cách dẫn đầu).

### 4.3. Bảo mật Cơ sở dữ liệu & Phân quyền Supabase ([supabase/schema.sql](supabase/schema.sql))
- Bật **Row Level Security (RLS)** trên toàn bộ 8 bảng; `public.is_admin()` xác thực theo `auth.uid()` gắn với `admin_users.user_id` (kèm `set search_path = public`).
- `dictionary_entries`: người dùng ẩn danh (`anon`) chỉ đọc được mục công khai (`is_hidden = false`); toàn bộ thao tác ghi yêu cầu quyền `is_admin()`.
- `contributions`: `anon` chỉ được `INSERT` ở trạng thái `pending` với `Prefer: return=minimal` (không có quyền `SELECT`), bị ràng buộc chặt độ dài trường và chặn tự đặt `created_at` / `review_note` / `reviewed_at`.
- Kiểm duyệt đóng góp thực thi qua 2 hàm RPC nguyên tử (`approve_contribution` & `reject_contribution`) có khóa hàng `FOR UPDATE` chống race condition và duyệt trùng.
- Bucket `contributions-audio`: giới hạn kích thước `10 MB`, khóa danh sách `allowed_mime_types` cho âm thanh, và ràng buộc đường dẫn `^uploads/YYYY-MM-DD/...` chống path traversal.
- Phiên đăng nhập admin lưu trong `sessionStorage`, tự làm mới và chủ động thu hồi token (`/auth/v1/logout?scope=local`) khi đăng xuất hoặc sai quyền.

### 4.4. Hardening cho Rust Axum Gateway & CLI ([services/contribute-api](services/contribute-api/), [tools/audio-optimizer](tools/audio-optimizer/))
- Xác thực **Magic Bytes thực tế** (WebM, MP4/M4A, OGG, MP3, WAV, FLAC), giới hạn kích thước payload (`413`) và độ dài từng field multipart.
- Chống giả mạo `X-Forwarded-For` bằng `ConnectInfo<SocketAddr>` kết hợp danh sách `TRUSTED_PROXIES` duyệt từ phải sang trái.
- `RateLimiter` giới hạn số lượng khóa tối đa + tự động thu hồi bucket hết hạn chống rò rỉ RAM, `Semaphore` giới hạn concurrency, giới hạn dung lượng đĩa (`507`) & kích thước journal, timeout tiến trình FFmpeg, ẩn lỗi nội bộ, và chạy Docker bằng user không quyền root (`appuser`).

### 4.5. Cách ly Service Worker Cache
- [src/service-worker.ts](src/service-worker.ts) áp dụng `network-first` có timeout cho dữ liệu JSON động, bỏ qua cache SW với nhánh tải lẻ `no-store`, và bảo toàn riêng biệt kho âm thanh `tudien-audio` cùng bộ đệm STT (`tudien-stt-runtime`, `transformers-cache`).

---

## 5. Quy trình xoay khóa khẩn cấp (Key Rotation)

Khi nghi ngờ rò rỉ khóa cấu hình hoặc biến môi trường:
1. **Supabase:** Xoay `SUPABASE_SERVICE_ROLE_KEY` ngay trong Supabase Dashboard → Project Settings → API (khóa này chỉ dùng chạy seed local, không bao giờ lưu trên frontend).
2. **Google Sheets / Apps Script (nếu còn dùng):** Vô hiệu hóa khóa cũ trên Google Cloud Console, cấp khóa mới giới hạn chỉ đọc và khóa chặt HTTP Referrer.
3. **GitHub Actions:** Cập nhật Secrets trong Repository Settings và chạy lại workflow triển khai.
4. **Rà soát lịch sử:** Kiểm tra nhật ký truy cập trên Supabase / Cloud Console để phát hiện truy vấn bất thường.

---

<div align="center">
  <sub>An toàn hệ thống là nền tảng để bảo tồn tri thức ngôn ngữ lâu dài.</sub>
</div>
