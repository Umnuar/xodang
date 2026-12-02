# Thiết kế lại Dashboard quản trị Từ điển Xơ Đăng (Direction A — "Ấn phẩm yên tĩnh")

Trạng thái: **Đề xuất — chờ xác nhận** trước khi sửa code.
Phạm vi: `src/features/dashboard/*`, `src/styles/features/dashboard.css`. Không đổi `supabase/schema.sql`.

## 1. Điểm yếu phát hiện (đánh giá hiện trạng)

| # | Vấn đề | Bằng chứng |
|---|--------|-----------|
| Y1 | Tải toàn bộ 9.200+ mục từ Supabase về client rồi lọc/phân trang phía client; mỗi lần đổi filter gọi lại toàn bộ | `tudien-tab.ts:186` `fetchSupabaseDictionaryEntries()` (không tham số), lọc tại `tudien-tab.ts:334` |
| Y2 | Full re-render cả tab sau mỗi thao tác (duyệt/từ chối đóng góp, đổi trang, đổi filter) → mất vị trí cuộn, mất focus, chớp màn hình | `contributions-tab.ts:334` gọi lại `renderContributionsTab` sau mỗi lần duyệt |
| Y3 | Mỗi action phải nhét 2 nhánh logic song song (Supabase + hàng chờ Google Sheets cục bộ) lặp lại ở 3 chỗ trong 1 file | `tudien-tab.ts:270-325, 426-517, 519-632` |
| Y4 | Điều hướng 3 tầng (tab → subtab → filter bar); "Sửa gấp (29 lỗi)" và "Chốt từ VOV4" là 2 luồng nghiệp vụ khác nhau nhưng bị nhét dưới tab Kho Từ điển | `tudien-tab.ts:772-776` |
| Y5 | Số liệu tổng quan bị hardcode (coverage 78.0→93.5%, p1Done/387, số quiz 221/game 153) — không phản ánh DB thật | `overview-tab.ts:33-49` |
| Y6 | Chỉnh sửa phải mở modal 10 trường; không có sửa nhanh inline, không chọn nhiều dòng, không thao tác hàng loạt | `dictionary-modal.ts` (361 dòng, chỉ có modal) |
| Y7 | Trạng thái âm thanh dùng `renderMain()` full re-render chỉ để đổi 1 nút nghe | `dashboard.ts:596-635` |
| Y8 | Model đồng bộ gây nhiễu: cùng lúc có nút "Gửi dữ liệu dự phòng" (Google Sheets) và Supabase; hàng chờ cục bộ hiển thị cả khi đã có cloud | `dashboard.ts:263, 815-835` |
| Y9 | 3 file stub chết 1 dòng | `tabs/corpus-tab.ts`, `tabs/scholar-tab.ts`, `tabs/p0-qa-tab.ts` |

Điểm tốt giữ nguyên: CSS đã dùng token `--dash-*`/tokens.css thống nhất (0 giá trị hex cứng trong dashboard.css), XSS an toàn (`textContent`/`createElement` xuyên suốt), lazy chunk `#dashboard` tách riêng, RLS schema kín.

## 2. Thiết kế đề xuất

### 2.1 Bố cục & điều hướng (giảm từ 3 tầng còn 2)

```
┌ Sidebar 232px ─┐ ┌ Topbar ─────────────────────────────────────────────┐
│ ◆ Từ điển Xơ Đăng│ │ ☰  Từ điển › Kho mục từ   [•Trực tuyến] 🔍 ◔ 🌓 [Đăng nhập]│
│ ────────────── │ └────────────────────────────────────────────────────┘
│ ▣ Tổng quan    │ │ Search toàn cục (topbar, Ctrl+K) → nhảy thẳng tới mục│
│ ▢ Đóng góp (7) │ │ ┌ Danh sách (bảng ảo hóa / server-paged) ┬ Drawer 420px┐
│ ◇ Từ điển 9.2k │ │ │ Việt  │ Xơ Đăng │ Trạng thái │ ⋯       │ Sửa nhanh   │
│ ▤ Nội dung     │ │ │ ...   │ ...     │ pill       │ Sửa Ẩn X│ + 10 trường │
│ ────────────── │ │ │ ◄ 1/231 ►                             │ khi bấm ⋯   │
│ ⤺ Về tra cứu   │ └─────────────────────────────────────────┴─────────────┘
```

- 4 mục điều hướng giữ nguyên tên, nhưng **P0 và KWIC tách thành 2 phần con có badge riêng của tab Từ điển**, đổi tên mô tả nghiệp vụ: "Sửa gấp P0" → badge số lỗi còn lại; "Chốt từ VOV4" → badge số từ chưa chốt.
- Topbar thêm **search toàn cục** (Ctrl/Cmd+K): gõ → gợi ý mục từ khớp → Enter mở drawer sửa. 1 input, tái dùng `fetchSupabaseDictionaryEntries` chế độ `search`.

### 2.2 Kho Từ điển (bảng 9.200+ mục)

1. **Server-side paging khi cloud mode**: thêm tham số `{ page, pageSize, search, kind, status, hidden, audioOnly }` vào `fetchSupabaseDictionaryEntries` dùng PostgREST `range` + `ilike` + `count=head=true`. Local mode giữ lọc client (dữ liệu tĩnh nhỏ hơn). Giữ API cũ làm fallback nếu backend chưa hỗ trợ (detect bằng `.catch`).
2. **Cột hợp gọn**: Tiếng Việt (từ + chip loại/chủ đề) | Tiếng Xơ Đăng (từ + phiên âm + nút ▶) | Ví dụ (clamp 1 dòng) | Trạng thái (1 pill + nguồn) | ⋯ menu. Bỏ cột "Biến thể" riêng — biến thể Đăk Tô/VOV4 hiện trong drawer sửa và tooltip, giảm 1 cột cho bảng thở được trên mobile.
3. **Drawer sửa nhanh (thay modal cho edit)**: panel 420px trượt từ phải, giữ nguyên bảng phía sau; tiêu đề = cặp từ; 10 trường nhóm 3 khối (Nghĩa · Phát âm & biến thể · Kiểm chứng); Enter lưu, Esc đóng; toast "Đã lưu" + dòng trong bảng tự cập nhật **từng dòng** (không re-render bảng). Modal chỉ còn cho "Thêm mới".
4. **Hành động hàng loạt**: checkbox đầu cột khi `unlocked`; chọn > 1 hiện thanh nổi "Đã chọn N: [Ẩn] [Xóa]"; dùng loop qua các API hiện có, không thêm RPC.
5. **Xóa nhánh đôi Y3**: tách 1 helper `persistEntry(row, patch)` trong `dashboard-store.ts` — quyết định cloud/local 1 lần duy nhất; cả edit/hide/delete gọi nó.

### 2.3 Đóng góp cộng đồng

1. **Danh sách card giữ nguyên mô hình** (đúng vì cần nghe audio + sửa chính tả trước khi duyệt) nhưng chuyển sang **layout 2 cột**: trái danh sách card thu gọn (trạng thái, cặp từ, người gửi, nút ▶ nghe lớn), phải **drawer kiểm duyệt** mở khi bấm card — form đầy đủ + keypad ký tự Xơ Đăng + banner chính tả nằm trong drawer.
2. Duyệt/từ chối xong → **xóa card khỏi danh sách tại chỗ** + refetch đếm badge, không render lại cả tab.
3. Filter pending/approved/rejected giữ dạng segmented pill ở đầu.

### 2.4 Tổng quan

- Thay công thức hardcode Y5: coverage VOV4 tính từ `kwic_decisions` (đã chốt/tổng) và số P0 còn lỗi từ `p0_reviews.resolved=false` — cả hai đã có trong Supabase, chỉ cần query đếm trong `loadOverviewData()`.
- 4 KPI card giữ nguyên cơ chế jump-to-tab; biểu đồ donut giữ nguyên (đã đẹp).

### 2.5 Trạng thái đồng bộ & offline

- Topbar chỉ còn 1 badge trạng thái: `• Trực tuyến` (Supabase OK) / `• Cục bộ` (chưa cấu hình) / `• Mất kết nối` (fetch lỗi gần nhất).
- **Hàng chờ cục bộ chỉ hiện khi `!isCloudMode`**; khi cloud mode ẩn nút "Nhật ký"/"Gửi dữ liệu dự phòng" (Google Sheets) — mọi thao tác ghi thẳng Supabase, có undo bằng toast "Hoàn tác" trong 5s thay vì stage-queue.

### 2.6 Dọn dẹp

- Xóa 3 stub `corpus-tab.ts`, `scholar-tab.ts`, `p0-qa-tab.ts`.
- `dashboard.css`: gộp class trùng lặp (`dash-panel` × các biến thể callout), tách section bằng comment `/* ===== Drawer ===== */`.

### 2.7 Thẩm mỹ Direction A — giữ nguyên ngôn ngữ

- Đã khớp Direction A: nền `--bg-canvas #fbfbfa` / graphite `#0f1012`, 1 màu primary xanh, pill rất kín, không gradient, shadow-sm. Chỉ chuẩn hóa thêm:
  - Mọi bảng: header `--bg-surface-subtle`, chữ 12px `--text-tertiary`, uppercase letter-spacing 0.04em.
  - Drawer/modal: backdrop `--bg-overlay` giữ nguyên; panel radius `--radius-lg`, max-width nội dung 1.280px.
  - Focus ring duy nhất `outline 2px var(--border-focus) offset 2px` cho mọi control.
  - Dark mode dùng đúng token graphite hiện có, không thêm màu mới.

### 2.8 Ràng buộc bảo toàn

- 0 npm dependency mới — mọi thứ TS thuần + CSS token + SVG icon hiện có trong `dashboard-dom.iconNode`.
- `#dashboard` lazy chunk giữ nguyên entry, không đụng `router.ts` hay navbar công khai.
- XSS: tiếp tục `el()` + `textContent`; mọi giá trị user-input đi qua `normalizeOrthography` trước khi lưu.
- Unicode NFC: giữ `normalizeOrthography` ở mọi đường ghi, thêm guard vào `persistEntry`.

## 3. Kế hoạch triển khai (5 nhịp, mỗi nhịp 1 commit)

| Nhịp | Việc | File đụng |
|------|------|-----------|
| N1 | Dọn stub + tách `persistEntry` + ẩn nhánh Google Sheets khi cloud | dashboard-store.ts, dashboard.ts, xóa 3 stub |
| N2 | Drawer sửa nhanh cho Từ điển (thay modal edit) + render từng dòng | dictionary-modal.ts → dictionary-drawer.ts, tudien-tab.ts |
| N3 | Server-side paging/search + bulk select | supabase.service.ts, tudien-tab.ts |
| N4 | Contributions 2 cột + drawer duyệt + optimistic remove | contributions-tab.ts |
| N5 | Overview số liệu thật từ Supabase + polish CSS (focus ring, header uppercase) | dashboard-data.service.ts, overview-tab.ts, dashboard.css |

Rollback: mỗi nhịp 1 commit trên `feat/teacher-dashboard`, revert từng nhịp độc lập được.

## 4. Mockup

Xem `docs/dashboard-redesign-preview.html` (mở trực tiếp, có toggle Light/Graphite Dark).
