# Hướng dẫn Setup Supabase, Tái cấu trúc CSDL & Lộ trình Feature

Tài liệu này lưu lại:
1. **Sơ đồ Database chuẩn hóa theo miền chức năng** (`supabase/schema.sql` + `supabase/migrations/002_functional_schema_restructure.sql`).
2. **Quy trình cài đặt mới hoặc nâng cấp an toàn Supabase production** (backup → migrate → seed).
3. **Danh sách các tính năng (Roadmap)** đã và sẽ triển khai.

---

## Phần 1: Sơ đồ Database chuẩn hóa theo chức năng

Toàn bộ bảng trong `public` được đặt tên theo đúng chức năng nghiệp vụ (loại bỏ tên bảng theo file/bước nội bộ cũ như `p0_reviews`, `kwic_decisions`, `quiz_items`, `game_items`, `chat_faqs`, `contributions`):

| Bảng mới (Chức năng) | Thay thế bảng cũ | Mục đích | Quyền truy cập (RLS) |
| --- | --- | --- | --- |
| `admin_users` | *(giữ nguyên)* | Quản trị viên hệ thống gắn `auth.users(id)` | Chỉ admin đọc chính mình |
| `study_topics` | *(mới)* | Danh mục 32 chủ đề học tập & phân loại từ điển (`slug`, `name`, `description`, `sort_order`, `is_active`) | Công khai đọc (`is_active`), admin toàn quyền |
| `dictionary_entries` | *(mở rộng)* | Kho từ điển trung tâm — bổ sung `audio_path`, `topic_id`, `review_notes` hỗ trợ ghi âm trực tiếp ở Dashboard | Công khai đọc mục không ẩn, admin toàn quyền |
| `quiz_questions` | `quiz_items` | Ngân hàng câu hỏi trắc nghiệm chuẩn hóa (`topic_id`, `question_type`, `difficulty`, `explanation`, `source_entry_id`) | Công khai đọc, admin toàn quyền |
| `practice_cards` | `game_items` | Thẻ ôn tập & dữ liệu trò chơi gắn `topic_id` | Công khai đọc, admin toàn quyền |
| `community_contributions` | `contributions` | Đóng góp từ vựng & giọng nói cộng đồng + RPC `approve_contribution` / `reject_contribution` | Công khai gửi (`pending`), admin duyệt/xóa |
| `quality_reviews` | `p0_reviews` + `kwic_decisions` | Hợp nhất hàng đợi kiểm duyệt chất lượng (`review_type in ('orthography','lexicon','audio','general')`, `priority`, `source_ref`) | Chỉ admin toàn quyền |
| `assistant_faqs` | `chat_faqs` | Kho hỏi đáp nhanh cho trợ lý học tập | Công khai đọc, admin toàn quyền |

---

## Phần 2: Quy trình Nâng cấp Supabase Production An Toàn (Zero-Downtime)

> **Lưu ý:** Migration `002_functional_schema_restructure.sql` **idempotent** (chạy lại nhiều lần không lỗi, không trùng lặp) và **KHÔNG xóa bảng cũ** để đảm bảo 100% tương thích ngược trong lúc chuyển đổi frontend.

### Bước 1: Backup toàn bộ Supabase production ra file JSON
Đảm bảo `.env.local` có `VITE_SUPABASE_URL` (hoặc `SUPABASE_URL`) và `SUPABASE_SERVICE_ROLE_KEY`, sau đó chạy:
```bash
node scripts/backup-supabase.mjs
```
- Mặc định xuất ra `backups/supabase-backup-<timestamp>.json` (chứa toàn bộ cả bảng cũ lẫn bảng mới, tự động phân trang >1.000 dòng, kèm SHA-256 từng bảng).
- Có thể chạy thử trước không cần kết nối mạng bằng `node scripts/backup-supabase.mjs --dry-run`.

### Bước 2: Chạy Migration tái cấu trúc CSDL
1. Mở **Supabase Dashboard** → **SQL Editor** → **New query**.
2. Dán toàn bộ nội dung file [`supabase/migrations/002_functional_schema_restructure.sql`](../supabase/migrations/002_functional_schema_restructure.sql) và bấm **Run**.
3. Migration sẽ tự động:
   - Tạo đủ 8 bảng chuẩn chức năng và mở rộng `dictionary_entries` (`audio_path`, `topic_id`, `review_notes`).
   - Di chuyển 100% dữ liệu từ `contributions`, `quiz_items`, `game_items`, `chat_faqs`, `p0_reviews`, `kwic_decisions` sang các bảng mới.
   - Backfill `audio_path` từ `audio_url` Supabase Storage và liên kết `topic_id`.
   - Cài đặt trigger `touch_updated_at`, RLS, RPC `approve_contribution` / `reject_contribution` (có fallback an toàn nếu vẫn còn bản ghi cũ chưa chuyển) và chính sách Storage cho cả đóng góp công khai lẫn ghi âm trực tiếp bởi admin (`dictionary/...`).

### Bước 3: Chạy Seed cập nhật 32 chủ đề & ngân hàng câu hỏi mới
Script `scripts/seed-supabase.mjs` tự động phát hiện DB đã chạy migration 002 (`functional`) hay vẫn đang ở schema cũ (`legacy`), mặc định dùng `resolution=ignore-duplicates` cho `dictionary_entries` và `quality_reviews` để **tuyệt đối không ghi đè bất kỳ chỉnh sửa, giọng đọc hay trạng thái ẩn/hiện nào mà admin đã sửa trực tiếp trên production** (chỉ ghi đè từ điển khi truyền rõ cờ `--overwrite-dictionary`):
```bash
# Kiểm tra trước (không ghi lên DB):
node scripts/seed-supabase.mjs --dry-run

# Nạp dữ liệu chuẩn hóa lên Supabase:
npm run seed:supabase
```

### Bước 4: Chuyển đổi frontend (`supabase.service.ts`) và dọn bảng cũ sau khi ổn định
- Trong giai đoạn chuyển tiếp sau khi chạy Migration `002`, các bảng cũ vẫn được giữ nguyên và RPC `approve_contribution` / `reject_contribution` đồng bộ trạng thái trên cả `community_contributions` lẫn `contributions` (cùng chính sách Storage kiểm tra cả hai bảng) để dashboard cũ không bị kẹt trạng thái `pending`.
- Lưu ý: file `supabase/schema.sql` dành cho cài đặt mới đi kèm phiên bản frontend đã chuyển sang 8 bảng mới; với hệ thống production đang chạy frontend cũ, luôn nâng cấp qua `002_functional_schema_restructure.sql` trước rồi mới deploy bản frontend đọc bảng mới.
- Chỉ sau khi toàn bộ frontend đã chuyển sang 8 bảng mới và kiểm thử ổn định mới lên kế hoạch dọn bảng legacy ở đợt sau.

---

## Phần 3: Setup Supabase Free từ đầu (cho môi trường mới)

1. Tạo Project mới trên [supabase.com](https://supabase.com) (Region: **Southeast Asia (Singapore)**).
2. Vào **SQL Editor** → chạy toàn bộ [`supabase/schema.sql`](../supabase/schema.sql).
3. Vào **Authentication** → **Users** → tạo user Admin (tick **Auto Confirm User**), sau đó chạy SQL:
   ```sql
   insert into public.admin_users (user_id, email, display_name)
   select id, email, 'Admin'
   from auth.users
   where lower(email) = lower('your-admin@example.com')
   on conflict (user_id) do nothing;
   ```
4. Cấu hình `.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) rồi chạy:
   ```bash
   node scripts/generate-quiz-bank.mjs
   npm run seed:supabase
   ```
5. Cấu hình GitHub Actions (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) và chạy workflow [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml).

---

## Phần 4: Danh sách Feature & Lộ trình Triển khai (Backlog)

### Nhóm A — Vận hành & Tối ưu Supabase Free *(Đã hoàn thành)*
- [x] **Workflow chống Pause sau 7 ngày (`.github/workflows/supabase-keepalive.yml`)**
- [x] **Tự động đồng bộ Audio mới từ Supabase Storage → Git (`.github/workflows/sync-supabase-audio.yml` + `scripts/sync-supabase-audio.mjs`)**
- [x] **Incremental Sync (`updated_at > lastSyncedAt`)**
- [x] **Tái cấu trúc CSDL theo miền chức năng (`002_functional_schema_restructure.sql`) + Backup tự động (`scripts/backup-supabase.mjs`) + Dual-mode Seed (`scripts/seed-supabase.mjs`)**

### Nhóm B — Dashboard Gói 1 & Gói 2 *(Đã hoàn thành)*
- [x] Số liệu KPI Live, Thanh tác vụ nhanh, Hoạt động gần đây, Sức khỏe kho từ, Mobile Bottom Nav 4 tab.
- [x] Bulk Actions & Nhập hàng loạt CSV/JSON chuẩn hóa NFC/breve.

### Nhóm C — Ngân hàng Ôn tập & Chủ đề chuẩn hóa *(Đã hoàn thành)*
- [x] Chuẩn hóa **32 chủ đề học tập** (`public/data/topics.json` & bảng `study_topics`).
- [x] Mở rộng ngân hàng câu hỏi lên **2.400+ câu hỏi đã kiểm định** phủ đủ 4 dạng (`vi_to_xd`, `xd_to_vi`, `fill_example`, `topic_usage`), cân bằng A/B/C/D ~25%, 0 trùng lặp, 0 câu 2 đáp án đúng.
- [x] Nâng cấp UI học & trắc nghiệm hỗ trợ tìm kiếm/lọc chủ đề, hiển thị số câu từng chủ đề và chọn độ dài lượt luyện (5 / 10 / 20 / 30 câu).
