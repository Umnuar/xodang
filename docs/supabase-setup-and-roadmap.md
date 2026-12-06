# Hướng dẫn Setup Supabase & Lộ trình Feature Tiếp Theo

Tài liệu này lưu lại:
1. **Quy trình cài đặt Supabase Free từ đầu** để chạy thật cho Từ điển Xơ Đăng.
2. **Danh sách các tính năng (Roadmap)** sẽ triển khai sau khi Supabase đi vào hoạt động.

---

## Phần 1: Hướng dẫn Setup Supabase Free (5 bước)

### Bước 1: Tạo Project trên Supabase
1. Đăng nhập [supabase.com](https://supabase.com) (không cần thẻ tín dụng) → chọn **New Project**.
2. Chọn Region gần Việt Nam nhất: **Southeast Asia (Singapore)**.
3. Lưu lại mật khẩu Database (chỉ dùng nội bộ nếu cần kết nối trực tiếp).

### Bước 2: Chạy Schema & Storage Policies
1. Vào **SQL Editor** → **New query**.
2. Copy toàn bộ nội dung file [`supabase/schema.sql`](../supabase/schema.sql) dán vào và bấm **Run**.
3. Script sẽ tự động khởi tạo:
   - Toàn bộ bảng: `admin_users`, `dictionary_entries`, `contributions`, `quiz_items`, `game_items`, `chat_faqs`, `p0_reviews`.
   - Toàn bộ RLS policies & RPC (`approve_contribution`, `reject_contribution`).
   - Storage bucket `contributions-audio` (public read, giới hạn 10 MB, chỉ nhận các định dạng audio hợp lệ).

### Bước 3: Tạo tài khoản Admin đầu tiên
1. Vào **Authentication** → **Users** → **Add user** → **Create new user**.
2. Nhập email + mật khẩu Admin và tick **Auto Confirm User**.
3. Quay lại **SQL Editor**, chạy lệnh sau (thay đúng email vừa tạo):
   ```sql
   insert into public.admin_users (user_id, email, display_name)
   select id, email, 'Admin'
   from auth.users
   where lower(email) = lower('your-admin@example.com')
   on conflict (user_id) do nothing;
   ```

### Bước 4: Nạp dữ liệu ban đầu (Seed DB)
1. Vào **Project Settings** → **API** để lấy 3 giá trị:
   - `Project URL`
   - `anon public` key
   - `service_role` secret key *(tuyệt đối không đưa vào frontend hay commit lên Git)*
2. Cấu hình file `.env.local` ở máy local:
   ```env
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon-public-key>
   SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
   ```
3. Chạy lệnh nạp 9.203 từ + Quiz + Game + Chat FAQ lên Supabase:
   ```bash
   npm run seed:supabase
   ```
4. Chạy `npm run dev`, mở `/dashboard.html` và đăng nhập bằng tài khoản Admin ở Bước 3 để xác nhận dữ liệu live đã lên đủ.

### Bước 5: Cấu hình GitHub Actions cho GitHub Pages
Vào GitHub Repo → **Settings** → **Secrets and variables** → **Actions**:
- **Variables** (hoặc Secrets):
  - `VITE_SUPABASE_URL` = `https://<project-ref>.supabase.co`
- **Secrets**:
  - `VITE_SUPABASE_ANON_KEY` = `<anon-public-key>`
  - `SUPABASE_SERVICE_ROLE_KEY` = `<service-role-key>` *(dùng cho các workflow tự động hóa sau này như keepalive & đồng bộ audio)*

Sau đó push hoặc chạy tay workflow [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) để deploy bản kết nối Supabase Cloud.

---

## Phần 2: Danh sách Feature & Lộ trình Triển khai (Backlog)

### Nhóm A — Vận hành & Tối ưu Supabase Free *(Đã hoàn thành)*
- [x] **Workflow chống Pause sau 7 ngày (`.github/workflows/supabase-keepalive.yml`)**
  - GitHub Actions ping nhẹ Supabase 2 lần/tuần để DB Free chạy 24/7 không bị ngủ.
- [x] **Tự động đồng bộ Audio mới từ Supabase Storage → Git (`.github/workflows/sync-supabase-audio.yml` + `scripts/sync-supabase-audio.mjs`)**
  - Quét các bản ghi đã duyệt (`dictionary_entries`) có `audio_url` trỏ tới `contributions-audio`.
  - Tải file về runner, dùng `ffmpeg` chuẩn hóa sang `.webm` (xử lý cả `.m4a` từ iOS/Safari), lưu vào `public/audio/<id>.webm` và đóng gói lại `public/audio-pack.bin`.
  - Commit & push lên `main` để GitHub Pages deploy; chỉ sau khi URL mới trên Pages trả HTTP 200 mới cập nhật `audio_url` trên Supabase về `<id>` ngắn gọn và tùy chọn xóa file tạm trên Storage.
  - Không đụng tới audio đang `pending` trong `contributions`.
- [x] **Incremental Sync (`updated_at > lastSyncedAt`)**
  - Nâng cấp luồng đồng bộ client chỉ tải phần chênh lệch vài KB mỗi khi DB thay đổi thay vì kéo lại toàn bộ 9.203 từ (~0,5 MB), tự động fallback full sync nếu có hard delete.

### Nhóm B — Dashboard Gói 1 (Tinh gọn + Sống động) *(Đã hoàn thành)*
- [x] **Số liệu KPI Live ở tab `Tổng quan`**
  - Thay số tĩnh từ `overview.json` bằng đếm live song song qua `HEAD + count=exact` (~100 byte/bảng).
- [x] **Thanh Tác vụ nhanh (Quick Actions) & Hoạt động gần đây**
  - Nút tắt: `+ Thêm từ mới`, `Duyệt N đóng góp`, `Quản lý trắc nghiệm`, `Xuất bảng tính`.
  - Danh sách 10 cập nhật mới nhất theo `updated_at DESC` có thể bấm nhảy thẳng sang mục từ đó.
- [x] **Sức khỏe kho từ có thể bấm lọc**
  - Thay biểu đồ KWIC/VOV4 tĩnh bằng thanh tiến độ hành động được (`Có giọng đọc`, `Có phiên âm`, `Có câu ví dụ`, `Đã xác thực đa nguồn`) — bấm vào nhảy thẳng sang `Kho Từ điển` đã lọc sẵn.
  - Chip lọc nhanh trong `Kho Từ điển`: `Thiếu giọng đọc`, `Thiếu phiên âm`, `Thiếu ví dụ`, `Cần rà soát`.
- [x] **Dọn gọn Topbar & tách dữ liệu rà soát cũ**
  - Ẩn nút `Nhật ký (0)` và `Xuất CSV` trên Topbar khi chạy Supabase Cloud.
  - Gộp `Sửa gấp` + `Chốt từ mới báo VOV4` sau nút phụ `"Dọn dữ liệu gốc"` tách khỏi luồng quản trị hằng ngày.
- [x] **Mobile Bottom Nav 4 tab (`<= 900px`)**
  - Thanh điều hướng cố định đáy màn hình (Tổng quan · Đóng góp · Từ điển · Nội dung).

### Nhóm C — Dashboard Gói 2 (Tăng tốc nhập liệu) *(Đã hoàn thành)*
- [x] **Bulk Actions (Thao tác hàng loạt)**
  - Checkbox chọn nhiều dòng (kèm chọn tất cả trên trang) trong `Kho Từ điển` để Xác thực / Ẩn / Hiện lại / Xóa hàng loạt cả chế độ Cloud và Local.
- [x] **Nhập lô CSV/JSON trực tiếp trên web**
  - Modal **"Nhập hàng loạt"** ngay trong `Kho Từ điển`, hỗ trợ chọn tệp hoặc dán trực tiếp, có bảng xem trước và tự động chuẩn hóa chính tả tiếng Xơ Đăng (Unicode NFC/caron → breve) trước khi lưu.
