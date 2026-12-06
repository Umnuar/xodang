# Báo Cáo Tổng Hợp Nâng Cấp Hệ Thống Dịch Thuật & Từ Điển Xơ Đăng

**Ngày cập nhật:** 06–07/12/2026  
**Phạm vi commit:** `3d33e14..f2edf23` (trên nhánh `main`, đã deploy lên GitHub Pages, Supabase Cloud và Cloudflare Workers)

---

## 1. Hạ tầng Cơ sở dữ liệu & Tự động hóa (Supabase Free + GitHub Actions)

- **Hoàn thiện triển khai Supabase Cloud**:
  - Bổ sung đầy đủ quyền `GRANT` cho `service_role`, `anon`, `authenticated` trên toàn bộ 8 bảng và sequences trong [`supabase/schema.sql`](../supabase/schema.sql) (`3d33e14`).
  - Nạp thành công dữ liệu nền lên Supabase Cloud: **9.203** từ điển chính + **90** cụm/từ VOV4 cốt lõi (tổng **9.293** mục), **221** câu trắc nghiệm, **153** thẻ trò chơi, **39** hỏi đáp, **29** mục rà soát P0.
  - Cô lập `envDir` trong [`vitest.config.ts`](../vitest.config.ts) để `.env.local` không ảnh hưởng bộ kiểm thử tự động.
- **Tối ưu vận hành gói Free 0đ** (`e81bba9`):
  - **Chống ngủ sau 7 ngày**: [`.github/workflows/supabase-keepalive.yml`](../.github/workflows/supabase-keepalive.yml) ping nhẹ PostgREST 2 lần/tuần.
  - **Đồng bộ Audio đã duyệt từ Supabase Storage → Git**: [`scripts/sync-supabase-audio.mjs`](../scripts/sync-supabase-audio.mjs) + [`.github/workflows/sync-supabase-audio.yml`](../.github/workflows/sync-supabase-audio.yml) tự tải audio đã duyệt, chuẩn hóa sang `.webm` bằng `ffmpeg`, đóng gói lại `public/audio-pack.bin`, kiểm tra GitHub Pages trả HTTP 200 rồi mới cập nhật `audio_url` trên Supabase.
  - **Incremental Sync (`updated_at > lastSyncedAt`)**: nâng cấp [`src/services/supabase.service.ts`](../src/services/supabase.service.ts) và [`src/services/sheets.service.ts`](../src/services/sheets.service.ts) chỉ tải phần chênh lệch vài KB mỗi khi DB thay đổi (tự fallback đồng bộ toàn bộ khi có xóa cứng), giúp quỹ 5 GB egress/tháng phục vụ hàng chục nghìn lượt truy cập.

---

## 2. Nâng cấp Bảng quản trị (Dashboard Gói 1 & Gói 2)

- **Tổng quan trực tuyến & Sức khỏe kho từ** (`e81bba9`):
  - Số liệu KPI **Live từ Supabase** (`HEAD + count=exact` chạy song song 4 bảng) thay cho số tĩnh lúc build.
  - Thanh **Tác vụ nhanh** (`+ Thêm từ mới`, `Duyệt N đóng góp`, `Quản lý trắc nghiệm`, `Xuất bảng tính`) + danh sách **10 hoạt động cập nhật gần nhất**.
  - Bảng **Sức khỏe kho từ** (`Có giọng đọc`, `Có phiên âm`, `Có câu ví dụ`, `Đã xác thực đa nguồn`) bấm nhảy thẳng sang `Kho Từ điển` đã lọc sẵn.
- **Tinh gọn giao diện quản trị & di động**:
  - Ẩn các nút di sản Google Sheets trên Topbar khi chạy Supabase Cloud; gom `Sửa gấp` + `Chốt từ mới VOV4` sau nút phụ **"Dọn dữ liệu gốc"**.
  - Thêm **Mobile Bottom Nav 4 tab** (`<= 900px`: Tổng quan · Đóng góp · Từ điển · Nội dung) kèm badge đếm đóng góp chờ duyệt.
- **Tăng tốc nhập liệu (Gói 2)**:
  - **Bulk Actions**: checkbox chọn nhiều dòng / chọn cả trang trong `Kho Từ điển` để **Xác thực / Ẩn / Hiện lại / Xóa hàng loạt** (xử lý theo lô 100–200 bản ghi/request).
  - **Nhập hàng loạt trực tiếp trên web**: modal [`src/features/dashboard/tabs/dictionary-import-modal.ts`](../src/features/dashboard/tabs/dictionary-import-modal.ts) hỗ trợ tải tệp `.csv` / `.json` hoặc dán trực tiếp, tự nhận diện cột, tự chuẩn hóa Unicode NFC / caron → breve và xem trước 10 dòng đầu trước khi lưu.

---

## 3. Chuyển trọng tâm Trang chủ sang Ứng dụng Dịch Thuật Song Ngữ Việt ↔ Xơ Đăng

- **Thu gọn Gói phát âm ngoại tuyến** (`e81bba9`): chuyển thẻ lớn ở đáy trang thành **nút icon tròn `32×32px` có popover** ngay cuối thanh thống kê (`#btn-offline-popover-toggle`), tự đổi icon theo 3 trạng thái (chưa tải / đang tải / đã sẵn sàng offline).
- **Giao diện Dịch 2 ô giống Google Dịch** (`9c635bb`, `6a86581`, `34db5d3`):
  - Thanh ngôn ngữ **Tiếng Việt ⇄ Tiếng Xơ Đăng** có nút đảo chiều tức thì, nhập giọng nói, bàn phím ký tự Xơ Đăng, giới hạn nâng lên **2.000 ký tự**.
  - Ô kết quả hiển thị bản dịch tức thì, huy hiệu độ khớp, **các chip phân tách từng cụm từ bấm để nghe phát âm bản địa**, nút **Nghe nối tiếp** và **Sao chép**.
  - Khi dán đoạn văn dài (≥ 5 từ), khung từ điển bên dưới tự động **trích xuất hiển thị tối đa 16 thẻ từ vựng có trong đoạn văn** (kèm phát âm & ví dụ) thay vì báo lỗi không tìm thấy.
- **Bộ máy dịch cục bộ 0ms & Quy đổi phương ngữ** (`9c635bb`, `34db5d3`, `7cd37fd`, `b140255`):
  - [`src/services/translation.service.ts`](../src/services/translation.service.ts): khớp chính xác → ghép cụm dài nhất (tối đa 6 từ) giữ dấu câu & viết hoa, chuẩn hóa dấu nháy cong (`’`, `‘`), tự giải nghĩa ghi chú tham chiếu (*"Dạng viết khác của..."*), giữ nguyên tên riêng nhiều từ (`Phan Điền`, `Lâm Đồng`, `Sa Bình`, `Raglai`).
  - **Quy đổi phương ngữ VOV4 (Tu Mơ Rông) ↔ Đăk Tô (2008)**: tự động cầu nối các vần `oăng ↔ óang`, `eăng ↔ éang`, `iâng ↔ íêng`, `iăng ↔ íang`, `uăn ↔ úan`, `ƀ ↔ 'b` mà không làm dịch nhầm tên riêng tiếng Việt.
  - Gỡ bỏ hoàn toàn lớp `autoVi` chưa duyệt từ `kwic.json` để tránh làm nhiễu nghĩa bản dịch; chuyển 90 từ/cụm VOV4 cốt lõi vào bảng `dictionary_entries` trên Supabase và chỉ giữ 19 luật ưu tiên hư từ ngữ pháp chống nhầm đồng âm.

---

## 4. Dịch Mượt Đoạn Văn bằng AI (RAG + Ngữ pháp Xơ Đăng + Few-Shot)

- **Cloudflare Worker Proxy bảo mật** ([`workers/ai-translate-worker.js`](../workers/ai-translate-worker.js), [`workers/wrangler.toml`](../workers/wrangler.toml)):
  - Giữ API key an toàn phía server, giới hạn tốc độ 20 lượt/phút/IP, bật `[placement] mode = "smart"` và chuỗi dự phòng tự động **Gemini 2.5 Flash → Groq Llama 3.3 70B → Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`)**.
  - Tăng trần xử lý lên `2.500` ký tự đầu vào, `1.500` token đầu ra, tối đa `100` cặp từ điển RAG và timeout `30s`.
- **Bơm tri thức ngôn ngữ học & Few-shot song ngữ** (`34db5d3`, `f2edf23`):
  - Tích hợp tóm tắt quy tắc từ [`docs/ngu-phap-tieng-xo-dang.md`](ngu-phap-tieng-xo-dang.md) (đại từ 3 số, sở hữu `dêi`, quan hệ `ki`, danh hóa `tơdroăng / túa / kế`, hệ từ & thì-thể) trực tiếp vào System Prompt.
  - Tự động truy xuất tối đa **5 câu ví dụ song ngữ tương đồng nhất** từ kho ví dụ (`example_viet` ↔ `example_ethnic`) trong [`src/services/ai-translation.service.ts`](../src/services/ai-translation.service.ts) làm mẫu few-shot gửi kèm cho AI.
  - Tài liệu triển khai chi tiết: [`docs/ai-translate-setup.md`](ai-translate-setup.md) và [`docs/supabase-setup-and-roadmap.md`](supabase-setup-and-roadmap.md).

---

## 5. Tổng hợp Kiểm chứng & Kết quả

- **Build sản phẩm (`npm run build` — `tsc && vite build`)**: Pass sạch 0 lỗi TypeScript/Vite.
- **Kiểm thử tự động (`vitest run`)**:
  - Toàn bộ bộ test nền (39 files / 254+ tests) và các test mới cho Incremental Sync, Dashboard Nhóm B & C, Bộ máy dịch song ngữ, Quy đổi phương ngữ VOV4 ↔ Đăk Tô, và Truy xuất Few-shot (`tests/unit/translation.test.ts`: 10/10 pass; `tests/features/home.test.ts`: 6/6 pass).
- **Kiểm thử thực tế trên đoạn báo VOV4 Xơ Đăng**:
  - Bản dịch đoạn văn dài đã chuyển từ trạng thái vỡ nghĩa/thiếu từ (~48% khớp) sang đọc hiểu mạch lạc nội dung, bảo toàn tên riêng địa danh/con người, bám sát ngữ pháp Xơ Đăng và có thẻ từ vựng kèm phát âm bên dưới.
