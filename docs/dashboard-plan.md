# Kế Hoạch Triển Khai Dashboard Kiểm Duyệt & Thống Kê Từ Điển Xơ Đăng

> **Hướng dẫn thực thi cho agent:** Dùng `superpowers:subagent-driven-development` (khuyến nghị) hoặc `superpowers:executing-plans` để triển khai tuần tự từng Task 1–6 theo chu trình TDD (`- [ ]`). Không thêm thư viện npm runtime mới, không viết comment trong mã TypeScript/CSS/HTML (`//`, `/* */`, `<!-- -->`), và giữ line ending `LF`.

**Mục tiêu:** Xây dựng Dashboard Kiểm duyệt & Thống kê kết hợp cho giáo viên tiếng Xơ Đăng và nhóm biên tập, khai thác toàn bộ **`13` sheet (`35.492` hàng ghi)** của [tu-dien-xo-dang-tong.xlsx](tu-dien-xo-dang-tong.xlsx), tích hợp tại route ẩn lazy-loaded `#dashboard` (`#admin` alias) trong PWA hiện có và đồng bộ hai chiều với Google Sheets / Apps Script kèm bộ đệm offline IndexedDB.

**Kiến trúc:** Ở bước build, một script biên dịch đọc toàn bộ `13` sheet của [tu-dien-xo-dang-tong.xlsx](tu-dien-xo-dang-tong.xlsx) (đã được sinh bởi [build-master-dictionary.mjs](../scripts/dictionary-merge/build-master-dictionary.mjs)) thành `9` file JSON shard chuẩn Unicode NFC đặt tại `public/data/dashboard/` tách biệt hoàn toàn khỏi `main.js`. Khi người dùng truy cập `#dashboard` hoặc `#admin`, [main.ts](../src/main.ts) và [router.ts](../src/router.ts) tải lười (lazy dynamic `import()`) giao diện toàn màn hình gồm `6` tab nghiệp vụ (Tổng quan biểu đồ SVG thuần, Hàng đợi `29` lỗi P0 + `14` Game thiếu câu hỏi + `221` Quiz + `39` Chat, Bàn chốt nghĩa `1.755` từ KWIC, Kiểm duyệt `9.203` mục `Tu_Dien` có audio, Tra cứu `4.023` IPA + `885` phương ngữ + `1.800` cụm VOV4, Kho `17.338` câu & ngữ pháp `v3.0`). Mọi chỉnh sửa và quyết định duyệt được ghi tức thì vào IndexedDB (`tudien-xedang-dashboard`), xếp hàng vào outbox theo cơ chế [contribution-outbox.service.ts](../src/services/contribution-outbox.service.ts) để đồng bộ lô idempotent lên Google Apps Script (`Dashboard_Review_Log` và cập nhật bảng đích), đồng thời hỗ trợ xuất JSON/CSV cứu hộ bất kỳ lúc nào.

**Công nghệ:** `TypeScript` strict, `Vite 6` dynamic chunks, `IndexedDB` + `sessionStorage`, inline `SVG` charts + icon bộ nhớ cục bộ tại [icons.ts](../src/utils/icons.ts), font `Be Vietnam Pro` & design tokens tại [tokens.css](../src/styles/tokens.css), Google Apps Script (`PropertiesService` + `LockService`), `0` dependency npm mới.

**Tài liệu tham chiếu:**
- Nguồn dữ liệu tổng: [tu-dien-xo-dang-tong.xlsx](tu-dien-xo-dang-tong.xlsx) · [build-master-dictionary.mjs](../scripts/dictionary-merge/build-master-dictionary.mjs)
- Kiểm định & báo cáo giáo viên: [bao-cao-kiem-duyet-cho-giao-vien.md](bao-cao-kiem-duyet-cho-giao-vien.md) · [kiem-duyet-tu-dien.xlsx](kiem-duyet-tu-dien.xlsx) · [Từ Điển.xlsx](Từ%20Điển.xlsx)
- Ngữ pháp & nguồn đối chiếu: [ngu-phap-tieng-xo-dang.md](ngu-phap-tieng-xo-dang.md) · [nguon-tai-lieu-tieng-xo-dang.md](nguon-tai-lieu-tieng-xo-dang.md) · [long-term-architecture-plan.md](long-term-architecture-plan.md)
- Hạ tầng PWA hiện hành: [main.ts](../src/main.ts) · [router.ts](../src/router.ts) · [navbar.ts](../src/components/navbar/navbar.ts) · [offline-sync.service.ts](../src/services/offline-sync.service.ts) · [contribution-outbox.service.ts](../src/services/contribution-outbox.service.ts) · [dictionary-store.service.ts](../src/services/dictionary-store.service.ts) · [config.ts](../src/shared/constants/config.ts) · [vite.config.ts](../vite.config.ts)

---

## Global Constraints

1. **Cổng Dependency (`Strict Dependency Gate`):** `0` gói npm runtime hoặc devDependencies mới (tự dựng biểu đồ SVG thuần, trình đọc/lọc bảng, và đọc XLSX tái sử dụng [xlsx-reader.mjs](../scripts/dictionary-audit/xlsx-reader.mjs) ở build-time).
2. **Ngân sách Bundle Chính (`< 150 kB`):** Toàn bộ HTML, CSS, chart renderer và tab controller của Dashboard phải nằm trong chunk lazy riêng chỉ tải khi vào `#dashboard` / `#admin`; `dist/assets/main-*.js` phải giữ `< 150 kB` (`153.600` bytes).
3. **Production CSP tại [vite.config.ts](../vite.config.ts):** Giữ nguyên `script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net;`, `font-src 'self';`, `worker-src 'self' blob:;` và `connect-src` vốn đã cho phép `'self'`, `https://sheets.googleapis.com`, `https://script.google.com`, `https://script.googleusercontent.com`. Nếu cấu hình `VITE_DASHBOARD_SYNC_URL` trỏ origin khác phải đưa qua `appendEnvOrigin(connectSources, process.env.VITE_DASHBOARD_SYNC_URL)` trong [vite.config.ts](../vite.config.ts); cấm thêm `'unsafe-inline'`.
4. **Chuẩn Unicode NFC & Sửa Caron Tự Động:** Mọi bản ghi JSON tạo ở build-time và mọi ô text giáo viên nhập trước khi lưu/đồng bộ phải qua chuẩn hóa `normalize('NFC')` và chuyển caron sai (`ě, ǒ, ǎ, ǐ, ǔ` / `Ě, Ǒ, Ǎ, Ǐ, Ǔ`) sang breve (`ĕ, ŏ, ă, ĭ, ŭ` / `Ĕ, Ŏ, Ă, Ĭ, Ŭ`).
5. **Chống XSS Tuyệt Đối:** Bảng dữ liệu chứa nguyên văn câu báo chí VOV4, trích đoạn sách lỗi (`Tu_Dien` dòng `1002` / `1070`), URL và input giáo viên. Cấm chèn dữ liệu động qua `innerHTML` hay template literal HTML; mọi text và liên kết ngoài phải gắn bằng `.textContent`, `createElement`, và `URL` whitelist (`http:` / `https:`).
6. **Không Hardcode Secret & Xác Thực Theo Phiên:** Cấm nhúng mã PIN, token hay API key quản trị trong `src/` hay `.env.example`. Giáo viên xem/thống kê read-only không cần mã; để bật nút **"Đồng bộ Google Sheet"**, nhập Passcode phiên lưu tạm ở `sessionStorage` (`XEDANG_DASHBOARD_PIN`), được Apps Script xác thực phía server qua `PropertiesService.getScriptProperties()`.
7. **Quy Chuẩn Mã Nguồn Dự Án:** `0` comment trong mã mới/sửa (`//`, `/* */`, `<!-- -->`), line ending `LF` (`\n`), không để lại script tạm ở root workspace, không đụng tệp `.env`.

## Review Focus

1. **Google Apps Script `302` Redirect & CORS Ack:** Khi PWA gửi `POST` từ GitHub Pages tới `/exec`, Apps Script yêu cầu `Content-Type: text/plain;charset=utf-8` (simple CORS request, tránh preflight `OPTIONS` bị chặn) và redirect sang `script.googleusercontent.com`. Dịch vụ sync phải xử lý cả phản hồi JSON hợp lệ (`{ ok: true, appliedIds, skippedIds, serverUpdatedAt }`) lẫn lỗi mạng / HTTP `401` (sai passcode) mà **không xóa item khỏi outbox** nếu chưa có xác nhận `appliedIds`.
2. **Idempotency & Xung Đột Nhiều Giáo Viên Duyệt Song Song:** Hai giáo viên cùng duyệt `KWIC` hoặc `P0` offline rồi sync cùng lúc không được ghi đè mất dấu vết hoặc nhân đôi dòng nhật ký. Mọi quyết định phải mang khóa duy nhất `decisionId = "${sheetName}:${rowKey}:${field}"` và timestamp UTC; Apps Script phải bọc `LockService.getScriptLock().waitLock(10000)` và bỏ qua nếu `updatedAt` trên `Dashboard_Review_Log` mới hơn bản gửi lên.
3. **Mượt Ở Quy Mô Lớn (`11.086` Câu VOV4 + `9.203` Từ Điển + `6.252` Song Ngữ):** Tuyệt đối không render toàn bộ nghìn dòng DOM cùng lúc (gây đơ mobile/laptop); mọi bảng chi tiết bắt buộc phân trang cứng `50` dòng/trang (`pageSize = 50`) kết hợp lọc nhanh và debounce `150ms` trên mảng dữ liệu trong bộ nhớ.
4. **Cảnh Báo Sai Chính Tả & Nội Dung Nguy Hiểm Trước Khi Chốt Duyệt:** Nếu giáo viên nhập đáp án hoặc nghĩa có `...`/`…`, `VI=XD`, ký tự caron `[ěǒǎǐǔ]`, hoặc mở khóa câu Game `14` dòng `[CAN_GIAO_VIEN_BO_SUNG_CAU_HOI]`, UI phải tự động sửa caron -> breve và hiển thị cảnh báo nếu còn dấu cắt cụt `...` trước khi đẩy đồng bộ.
5. **Cô Lập Route Ẩn & Bảo Toàn PWA Học Tập:** Route `#dashboard` / `#admin` tuyệt đối **không** xuất hiện trong `.navbar` hay `.mobile-bottom-nav`; khi kích hoạt chế độ Dashboard toàn màn hình cần ẩn thanh nav công khai/chat widget mà không làm hỏng `showSection`, `tab:change`, `#home` hay bộ test [minimal-redesign-verification.test.ts](../tests/integration/minimal-redesign-verification.test.ts) & [router.test.ts](../tests/unit/router.test.ts).

---

## 1. Kiến trúc Tổng thể & Ma trận Hợp đồng `13` Sheet (`35.492` hàng)

```mermaid
flowchart LR
    XLSX["docs/tu-dien-xo-dang-tong.xlsx\n(13 sheets · 35,492 rows)"]
    -->|"Build CLI (xlsx-reader.mjs)\nNFC + Shard Splitter"| SHARDS["public/data/dashboard/\n(manifest + 9 JSON shards)"]
    SHARDS -->|"Lazy fetch on #dashboard / #admin"| STORE["IndexedDB: tudien-xedang-dashboard\n(shards + decisions + outbox)"]
    UI["Lazy Dashboard Chunk\n(6 Workspace Tabs + Inline SVG Charts)"] <-->|"Read merged view /\nOptimistic write"| STORE
    STORE <-->|"Batch upsert & pull\n(PIN in sessionStorage)"| GAS["Google Apps Script /exec\n(LockService + PropertiesService)"]
    GAS <--> GS["Google Sheets\n(Dashboard_Review_Log +\n5 target review sheets)"]
    AUDIO["getAudioUrl(driveId)\n(./audio/ or VITE_AUDIO_BASE_URL)"] --> UI
    STORE -->|"Fallback Backup"| EXPORT["Download NFC JSON / CSV"]
```

### Hợp đồng Ánh xạ Chính xác `13` Sheet từ [tu-dien-xo-dang-tong.xlsx](tu-dien-xo-dang-tong.xlsx)

| STT | Tên sheet chính xác | Số hàng | Số cột | Shard đầu ra (`public/data/dashboard/`) | Quyền trên Dashboard | Cột khóa / Chức năng trọng tâm |
| :-: | :--- | :---: | :---: | :--- | :---: | :--- |
| 1 | `Tu_Dien` | `9.203` | `14` | `tu-dien.json` (`~1,9 MB` thô / `~480 KB` gzip) | **Sửa & Duyệt** | Khóa `rowIndex + vi + xd`; lọc `Trang_Thai_Kiem_Duyet` (`DA_XAC_THUC_DA_NGUON`, `CHUAN_NGUON_A`, `DA_KHOI_PHUC_TU_VXD2008`, `NGUON_VOV4_CHUAN_HOA`, `DA_GIONG_BAO_SONG_NGU_VOV4`, `DA_GIONG_CAU_SONG_NGU`, `CAN_GIAO_VIEN_DUYET`), đối chiếu `Chuan_DakTo_VXD2008` ↔ `Bien_The_TMR_VOV4`, phát audio qua `ID Giọng đọc thu âm` |
| 2 | `Data_Tracnghiem` | `221` | `9` | `game-quiz.json` | **Sửa & Duyệt** | Khóa `TT`; rà `Ghi_Chu_Kiem_Duyet` (`P1: Cần giáo viên rà tiền tố Kuê̆`, hệ đếm Thứ, phân bố đáp án đúng) |
| 3 | `Data_Chat` | `39` | `2` | `game-quiz.json` | **Sửa nhẹ** | Cặp `Câu hỏi` / `Trả lời` FAQ chatbot |
| 4 | `Game` | `153` | `10` | `game-quiz.json` | **Sửa ưu tiên** | Khóa `STT`; xử lý **`14`** dòng `P0_THIEU_CAU_HOI_GOC` (`[CAN_GIAO_VIEN_BO_SUNG_CAU_HOI]`), **`5`** dòng `P0_MAT_DAU_CAN_RA`, và `P1_CAN_RA_TIEN_TO_KUE` |
| 5 | `Tu_Vung_Hoc_Thuat_IPA` | `4.023` | `9` | `research-lexicon.json` | **Chỉ đọc** | Tra cứu IPA `Tieng_Xo_Dang_Hoac_IPA`, `Goi_Y_Khop_VXD2008`, `Nguon_Hoc_Thuat`, `Cap_Tin_Cay` |
| 6 | `Tu_Vung_Dia_Phuong_Xo_Dang` | `885` | `10` | `research-lexicon.json` | **Chỉ đọc** | Lọc `Ma_ISO_Nhom` (`tdr` Tơ Đrá, `kxy` Ca Dong, `moo` Mơ Nâm) & `Dang_Phuc_Nguyen_Neu_Co` |
| 7 | `Cum_Tu_Thuat_Ngu_VOV4` | `1.800` | `11` | `research-lexicon.json` | **Chỉ đọc / Gợi ý** | Cụm 2–4 âm tiết VOV4, `Nhom_Chu_De`, `Lien_Ket_VOV4`, **`901`** gợi ý `Goi_Y_Nghia_Viet_Giong_VOV` |
| 8 | `Kho_Cau_Mau_Song_Ngu` | `6.252` | `10` | `sentences-bilingual.json` | **Chỉ đọc** | Việt/Anh–Xơ Đăng, `Nhan_Ngu_Phap`, `Phuong_Ngu`, `Trang_Thai_Khoi_Phuc` (`Khoi_phuc_VXD2008` / `Nguyen_ban`) |
| 9 | `Kho_Cau_VOV4_Day_Du` | `11.086` | `8` | `sentences-vov4-1.json` (`5.600`) + `sentences-vov4-2.json` (`5.486`) | **Chỉ đọc** | Toàn bộ câu VOV4 (`391.593` lượt từ), lọc `9` chuyên mục (`Chuyen_Muc_VOV4`), `2` văn phong (`ThoiSu_ChinhSach_KinhTe` / `DanGian_VanHoa`), `11` nhãn ngữ pháp (`Nhan_Cau_Truc_Ngu_Phap`) |
| 10 | `Tu_Don_VOV4_KWIC_Cho_Duyet` | `1.755` | `17` | `kwic.json` | **Chốt nghĩa chính** | Khóa `Tu_Don_Xo_Dang`; lọc `Uu_Tien_Duyet` (`P1_RAT_PHO_BIEN=387`, `P2_PHO_BIEN=432`, `P3_BO_SUNG=936`) & `Phan_Loai_Phat_Hien` (`VOV4_MOI_HOAN_TOAN=692`, `VOV4_BIEN_THE_CHINH_TA=612`, `CAU_SONG_NGU_MOI=451`); hiển thị tiền tố, `3` câu KWIC, ghi kết quả vào `O_Giao_Vien_Chot_Nghia` |
| 11 | `Loi_P0_Can_Sua` | `29` | `8` | `p0-queue.json` | **Sửa khẩn cấp** | Khóa `${Sheet_Goc}:${Dong_Excel_Goc}`; `14` `Tu_Dien` + `12` `Copy of Sheet1` + `1` `Data.Củ` + quiz/khác (kèm `ID_Giong_Doc_Goc`, `Ma_Loi_P0`, `Chi_Tiet_Va_Huong_Xu_Ly`) |
| 12 | `Tong_Quan_Tu_Dien_Tong` | `22` | `5` | `summary.json` | **Chỉ đọc (KPI)** | `13` chỉ số tổng thể + `9` chuyên mục VOV4 |
| 13 | `Nguon_Va_Quy_Trinh` | `11` | `8` | `summary.json` | **Chỉ đọc (Nguồn)** | Hồ sơ `11` nguồn đóng góp theo Tier (`A`, `B`, `D`) & quy trình 13 sheet |

> **Tổng dung lượng ước tính tải lười cho Dashboard:** Tổng các shard text khi mở đủ `6` tab đạt `~1,8–2,5 MB` gzip; lúc khởi động tab 1 chỉ nạp `manifest.json` + `summary.json` + `p0-queue.json` (`< 30 KB` gzip), các shard nặng (`tu-dien.json`, `sentences-vov4-*.json`) chỉ fetch theo nhu cầu khi giáo viên bấm sang tab tương ứng.

---

## 2. Thiết kế Giao diện Nghiệp vụ (`6` Tab) & Khớp Quy trình `4` Vòng Giáo viên

Theo [bao-cao-kiem-duyet-cho-giao-vien.md](bao-cao-kiem-duyet-cho-giao-vien.md#L152-L157), Dashboard biến `4` vòng nghiệm thu từ thao tác Excel thủ công thành quy trình trực quan có trạng thái theo dõi thực tế:

- **Thanh điều hướng đỉnh toàn màn hình (Dashboard Topbar):**
  - Tên người duyệt (`sessionStorage` / `localStorage` không nhạy cảm), bộ chỉ báo Vòng hiện hành (`Vòng 1 → 4`), nút **"Mở khóa đồng bộ (PIN)"** (màu cam khi chỉ đọc, xanh khi đã mở khóa phiên), badge **Outbox (`N` thay đổi chờ gửi)**, nút **"Đồng bộ Sheet"** (kéo + đẩy lô), nút **"Xuất JSON/CSV"**, và nút **"Về Từ điển (`#home`)"**.
- **Tab 1 — Tổng quan & Biểu đồ (`#dashboard` mặc định):**
  - `6` thẻ KPI lấy trực tiếp từ `summary.json` + chồng đếm quyết định cục bộ: Tổng mục chuẩn `Tu_Dien` (`9.203` + số có Audio), Hàng đợi `P0` (`29` + `14` Game thiếu hỏi còn lại), Tiến độ chốt `KWIC` (`x / 1.755`), Tiến độ Vòng 1–4.
  - `4` biểu đồ **Inline SVG thuần** (tự thích ứng Dark/Light mode qua CSS variables trong [tokens.css](../src/styles/tokens.css)):
    1. Donut phân bổ trạng thái kiểm định `Tu_Dien` (`9.203`).
    2. Thanh ngang phân tầng ưu tiên `KWIC` (`P1=387`, `P2=432`, `P3=936`) theo `3` nguồn phát hiện.
    3. Cột phân bố `9` chuyên mục VOV4 (`11.086` câu / `391.593` từ).
    4. Tần suất tiền âm tiết phái sinh & đối lập chính tả `DakTo (-ng/-m/-n, 'b)` ↔ `VOV4/TMR (-ă/-ŏ, ƀ)`.
  - Bảng hồ sơ minh bạch `11` nguồn `Nguon_Va_Quy_Trinh` & liên kết tải/xem tài liệu [ngu-phap-tieng-xo-dang.md](ngu-phap-tieng-xo-dang.md).
- **Tab 2 — Vòng 1 & 2: Hàng đợi `P0` + `Quiz` / `Game` / `Chat`:**
  - Bộ lọc con 4 nhóm: **`29` Lỗi `P0` gốc** (`Loi_P0_Can_Sua`), **`Game` (`14` thiếu hỏi + `5` mất dấu + `Kuê̆`)**, **`Data_Tracnghiem` (`221` + cảnh báo Câu 8 / Hệ đếm Thứ / lệch cột A)**, **`Data_Chat` (`39`)**.
  - Cho phép sửa trực tiếp trường lỗi, bấm **"Đánh dấu đã sửa / Loại bỏ"** -> đẩy ngay vào Overlay + Outbox.
- **Tab 3 — Vòng 3: Bàn chốt nghĩa `1.755` từ `KWIC` (`Tu_Don_VOV4_KWIC_Cho_Duyet`):**
  - Danh sách lọc trái (ưu tiên mặc định `P1_RAT_PHO_BIEN` `387` từ, tìm theo từ/tiền tố `tơ-, pơ-, kơ-, mơ-, rơ-, hơ-`, lọc "Chưa chốt" / "Đã chốt").
  - Khung chi tiết phải: từ Xơ Đăng, `Goi_Y_Khop_VXD_SEALANG`, `Nghia_Viet_Giong_Tu_Dong`, `Cum_Tu_Thuong_Di_Kem`, **`3` khung trích `KWIC` làm nổi bật từ khóa an toàn qua DOM nodes** + nút mở bài báo VOV4 (`target="_blank" rel="noopener noreferrer"`), ô nhập `O_Giao_Vien_Chot_Nghia` (tự động sửa caron -> breve NFC), nút **"Chốt & Sang từ tiếp (`Ctrl+Enter`)"** / **"Bỏ qua (`N`)"**.
- **Tab 4 — Vòng 2 & 4: Kiểm duyệt `9.203` mục `Tu_Dien`:**
  - Lọc theo trạng thái kiểm định (`7` mã trạng thái), có/không Audio (`ID Giọng đọc thu âm`), chỉ xem mục còn `CAN_GIAO_VIEN_DUYET` hoặc thiếu ví dụ.
  - Sửa nhanh `Tiếng Việt`, `Tiếng Xơ Đăng`, `Chuan_DakTo_VXD2008`, `Bien_The_TMR_VOV4`, phát thử audio bằng `getAudioUrl(driveId)` từ [offline-sync.service.ts](../src/services/offline-sync.service.ts).
- **Tab 5 — Tra cứu Học thuật & Nhánh Địa phương:**
  - `3` sub-tab: **`4.023` IPA & Động vật**, **`885` Phương ngữ (`Tơ Đrá` / `Ca Dong` / `Mơ Nâm`)**, **`1.800` Cụm VOV4 (`901` gợi ý nghĩa)**. Có nút đối chiếu nhanh sang `Tu_Dien` (tìm theo khóa/âm).
- **Tab 6 — Kho Câu Mẫu Song Ngữ & Ngữ Pháp `v3.0`:**
  - `2` sub-tab: **`6.252` Câu Song Ngữ** và **`11.086` Câu VOV4** (phân trang `50` câu/trang, lọc theo `9` chuyên mục & `11` cấu trúc ngữ pháp trong `GRAMMAR_TAG_SPECS`).

---

## 3. Hợp đồng Đồng bộ Google Sheets / Apps Script (`A3`) & Bảo mật

### 3.1. Tab đích & Chế độ ghi trên Google Sheet
- **Tab nhật ký chính `Dashboard_Review_Log`** (tự động tạo nếu chưa có, `10` cột cố định):
  `decisionId | sheetName | rowKey | field | oldValue | newValue | status | reviewer | updatedAt | clientVersion`
- **Ghi đè có kiểm soát lên tab gốc** khi giáo viên đồng bộ thành công với passcode hợp lệ:
  - `Tu_Don_VOV4_KWIC_Cho_Duyet`: ghi cột `17` (`O_Giao_Vien_Chot_Nghia`) khớp `Tu_Don_Xo_Dang`.
  - `Tu_Dien`: cập nhật `Tiếng Việt`, `Tiếng Xơ Đăng`, `Chuan_DakTo_VXD2008`, `Bien_The_TMR_VOV4`, `Trang_Thai_Kiem_Duyet` khớp khóa dòng (`rowKey`).
  - `Game`: cập nhật `Cau_Hoi`, `Dap_An_Dung`, `Trang_Thai_Kiem_Duyet` khớp `STT`.
  - `Data_Tracnghiem`: cập nhật `Câu hỏi`, `Đáp án 1..4`, `Đáp án đúng`, `Ghi_Chu_Kiem_Duyet` khớp `TT`.
  - `Loi_P0_Can_Sua`: cập nhật cột sửa/trạng thái xử lý khớp `${Sheet_Goc}:${Dong_Excel_Goc}`.

### 3.2. Giao thức HTTP Apps Script (`docs/apps-script-dashboard.gs`)
- **`GET ${endpoint}?action=dashboard_pull&since=<ISO>`:**
  - Công khai dữ liệu đã duyệt (không lộ PIN): `{ ok: true, serverTime: string, decisions: ReviewDecisionRecord[] }`.
- **`POST ${endpoint}`** với `Content-Type: text/plain;charset=utf-8` (tránh CORS preflight trên GitHub Pages):
  - Payload: `{ action: 'dashboard_upsert_batch', pin: string, reviewer: string, decisions: ReviewDecisionRecord[] }`.
  - Server dùng `PropertiesService.getScriptProperties().getProperty('DASHBOARD_REVIEW_PIN')`: trả `{ ok: false, code: 'UNAUTHORIZED', message: 'Sai mã giáo viên' }` nếu sai PIN; dùng `LockService.getScriptLock().waitLock(10000)` để ghi idempotent vào `Dashboard_Review_Log` + cập nhật tab đích và trả `{ ok: true, appliedIds: string[], skippedIds: string[], serverTime: string }`.
- **Fallback Outbox & Export:** Mọi quyết định khi nhấn Lưu đều viết ngay vào IndexedDB `tudien-xedang-dashboard` (store `decisions` + store `outbox`). Nếu offline hoặc mạng lỗi, quyết định vẫn hiển thị tức thì trên UI và giữ nguyên trong `outbox` để đẩy lại khi online hoặc qua nút **"Đồng bộ Sheet"**.

---

## 4. Bản đồ Tệp Cần Tạo / Chỉnh Sửa

| Hành động | Đường dẫn tệp | Trách nhiệm chính |
| :--- | :--- | :--- |
| **Create** | `src/shared/types/dashboard.types.ts` | Định nghĩa chặt chẽ toàn bộ kiểu shard (`DashboardManifest`, `TuDienRecord`, `KwicRecord`, `P0Record`, `GameRecord`, `QuizRecord`, `ChatRecord`, `AcademicIpaRecord`, `SubgroupRecord`, `VovPhraseRecord`, `BilingualSentenceRecord`, `VovSentenceRecord`, `ReviewDecisionRecord`, `DashboardOutboxItem`). |
| **Create** | `scripts/generate-dashboard-pack.ts` | Đọc `docs/tu-dien-xo-dang-tong.xlsx` qua `xlsx-reader.mjs`, chuẩn hóa NFC + sửa caron, xuất `public/data/dashboard/{manifest,summary,p0-queue,game-quiz,kwic,tu-dien,research-lexicon,sentences-bilingual,sentences-vov4-1,sentences-vov4-2}.json` kèm `sha256` & `bytes`. |
| **Create** | `src/services/dashboard-store.service.ts` | Quản lý IndexedDB `tudien-xedang-dashboard` (`meta`, `shards`, `decisions`, `outbox`), tải lười + giải nén shard theo `sha256` delta, áp overlay quyết định lên dữ liệu thô và xuất JSON/CSV NFC. |
| **Create** | `src/services/dashboard-sync.service.ts` | Quản lý Passcode phiên (`sessionStorage`), chuẩn hóa input NFC + `fixCaronToBreve`, đẩy/kéo lô `dashboard_upsert_batch` & `dashboard_pull` tới Apps Script, đồng bộ an toàn qua outbox. |
| **Create** | `docs/apps-script-dashboard.gs` | Mã nguồn Google Apps Script sẵn sàng copy vào dự án Sheet để xử lý `dashboard_pull`, `dashboard_upsert_batch`, xác thực `PropertiesService` và `LockService`. |
| **Create** | `src/features/dashboard/dashboard.html` | Khung HTML chuẩn WAI-ARIA cho Dashboard (`#dashboard` fullscreen overlay, topbar, 6 tabpanel). |
| **Create** | `src/features/dashboard/dashboard.ts` | Bộ điều phối Dashboard lazy: khởi tạo store, mở/đóng khóa phiên PIN, chuyển 6 tab, xử lý outbox badge, quay về `#home`. |
| **Create** | `src/features/dashboard/dashboard-charts.ts` | Các hàm render **SVG thuần** không thư viện cho 4 biểu đồ (`createStatusDonutSvg`, `createKwicPriorityBarSvg`, `createVovCategoryBarSvg`, `createDialectComparisonSvg`) và bảng `Nguon_Va_Quy_Trinh`. |
| **Create** | `src/features/dashboard/tabs/overview-tab.ts` | Render Tab 1 (KPIs, 4 vòng tiến độ, 4 biểu đồ SVG, bảng 11 nguồn). |
| **Create** | `src/features/dashboard/tabs/p0-qa-tab.ts` | Render Tab 2 (`29` P0, `14` Game thiếu hỏi, `221` Quiz, `39` Chat) + form sửa tại chỗ. |
| **Create** | `src/features/dashboard/tabs/kwic-tab.ts` | Render Tab 3 bàn chốt nghĩa `1.755` từ KWIC, highlight từ khóa an toàn, phím tắt `Ctrl+Enter`/`N`/`P`. |
| **Create** | `src/features/dashboard/tabs/vocab-tab.ts` | Render Tab 4 kiểm duyệt `9.203` `Tu_Dien`, phân trang 50 dòng, lọc 7 trạng thái, phát audio `getAudioUrl`. |
| **Create** | `src/features/dashboard/tabs/research-tab.ts` | Render Tab 5 (`4.023` IPA, `885` địa phương `tdr/kxy/moo`, `1.800` cụm VOV4). |
| **Create** | `src/features/dashboard/tabs/corpus-tab.ts` | Render Tab 6 (`6.252` song ngữ + `11.086` VOV4 theo 9 chuyên mục & 11 nhãn ngữ pháp). |
| **Create** | `src/styles/features/dashboard.css` | CSS cho layout dashboard toàn màn hình, tương thích Dark/Light tokens, bảng cuộn ngang mobile, SVG charts. |
| **Modify** | `src/shared/constants/config.ts` | Thêm `DASHBOARD_DATA_BASE_URL` (`./data/dashboard`) và `DASHBOARD_SYNC_URL` (fallback `CONTRIBUTE_API_URL`). |
| **Modify** | `src/shared/constants/storage-keys.ts` | Thêm `DASHBOARD_REVIEWER_NAME` và `DASHBOARD_PIN_SESSION` (dùng với `sessionStorage`). |
| **Modify** | `src/router.ts` | Đăng ký thêm `'dashboard'` và `'admin'` trong `HashRouter` chuẩn hóa `'admin'` -> `'dashboard'` mà không gắn vào nav. |
| **Modify** | `src/main.ts` | Khai báo lazy route `'dashboard'` / `'admin'` trong `LAZY_ROUTES`, tải lười `dashboard.html` + `dashboard.ts`, toggle class fullscreen ẩn navbar/footer/chat khi `#dashboard` active. |
| **Modify** | `src/service-worker.ts` | Bổ sung điều kiện `/data/` (đã có `url.pathname.includes('/data/') && url.pathname.endsWith('.json')`) bảo đảm các shard `/data/dashboard/*.json` luôn lấy network-first có fallback cache. |
| **Modify** | `vite.config.ts` | Gọi `appendEnvOrigin(connectSources, process.env.VITE_DASHBOARD_SYNC_URL)` trong `html-transform-csp`. |
| **Modify** | `.env.example` & `.github/workflows/deploy.yml` | Bổ sung template `VITE_DASHBOARD_SYNC_URL`, `VITE_DASHBOARD_DATA_BASE_URL` và bước chạy sinh pack nếu bật CI. |
| **Test** | `tests/unit/dashboard-pack.test.ts`, `tests/unit/dashboard-sync.test.ts`, `tests/unit/dashboard-charts.test.ts`, `tests/features/dashboard-routing.test.ts`, `tests/features/dashboard-workbenches.test.ts` | Bộ kiểm thử TDD 5 tệp phủ từ biên dịch XLSX đến XSS, outbox sync, router ẩn và nghiệp vụ `4` vòng giáo viên. |

---

## 5. Lộ trình Triển khai TDD (`6` Tasks)

### Task 1: Bộ biên dịch `13` Sheet XLSX -> JSON Shards & Kiểu dữ liệu

**Files:**
- Create: `src/shared/types/dashboard.types.ts`
- Create: `scripts/generate-dashboard-pack.ts`
- Test: `tests/unit/dashboard-pack.test.ts`

**Interfaces:**
- Consumes: `readXlsxWorkbook` từ [xlsx-reader.mjs](../scripts/dictionary-audit/xlsx-reader.mjs) (exported signature `readXlsxWorkbook(filePath)` trả `{ sheetOrder, sheets: Map<string, string[][]> }`).
- Produces:
  - `export type DashboardShardKey = 'summary' | 'p0-queue' | 'game-quiz' | 'kwic' | 'tu-dien' | 'research-lexicon' | 'sentences-bilingual' | 'sentences-vov4-1' | 'sentences-vov4-2'`
  - `export interface DashboardManifest { version: number; generatedAt: string; totalRows: number; shards: Record<DashboardShardKey, { path: string; sha256: string; count: number; bytes: number }> }`
  - `export function normalizeCellNfcFixCaron(raw: unknown): string`
  - `export function buildDashboardPackFromWorkbook(workbook: { sheetOrder: string[]; sheets: Map<string, string[][]> }, generatedAt?: string): { manifest: DashboardManifest; files: Record<string, string> }`

- [ ] **Step 1: Viết test thất bại cho `buildDashboardPackFromWorkbook` & `normalizeCellNfcFixCaron`**

```ts
import { describe, expect, it } from 'vitest';
import {
    buildDashboardPackFromWorkbook,
    normalizeCellNfcFixCaron
} from '../../scripts/generate-dashboard-pack';

describe('dashboard pack compiler', () => {
    it('normalizes NFD strings to NFC and fixes caron characters to breve', () => {
        expect(normalizeCellNfcFixCaron('m\u0115 m\u01d2 me\u0323')).toBe('mĕ mŏ mẹ');
    });

    it('compiles all 13 sheets into deterministic shards with sha256 manifest', () => {
        const sheets = new Map<string, string[][]>([
            ['Tu_Dien', [['Tiếng Việt', 'Tiếng Xơ Đăng'], ['ăn', 'ka']]],
            ['Data_Tracnghiem', [['TT', 'Câu hỏi'], ['1', 'Q1']]],
            ['Data_Chat', [['Câu hỏi', 'Trả lời'], ['Chào', 'Bơ rơ ha']]],
            ['Game', [['STT', 'Che_Do_Game'], ['1', 'Lật ô ghi nhớ']]],
            ['Tu_Vung_Hoc_Thuat_IPA', [['STT', 'Tieng_Xo_Dang_Hoac_IPA'], ['1', 'ka']]],
            ['Tu_Vung_Dia_Phuong_Xo_Dang', [['STT', 'Nhom_Dia_Phuong'], ['1', 'Tơ Đrá']]],
            ['Cum_Tu_Thuat_Ngu_VOV4', [['STT', 'Cum_Tu_Xo_Dang'], ['1', 'pêi chiâk']]],
            ['Kho_Cau_Mau_Song_Ngu', [['STT', 'Cau_Tieng_Xo_Dang'], ['1', 'O hok']]],
            ['Kho_Cau_VOV4_Day_Du', [['STT', 'Chuyen_Muc_VOV4'], ['1', 'iva-suc-khoe']]],
            ['Tu_Don_VOV4_KWIC_Cho_Duyet', [['STT', 'Tu_Don_Xo_Dang'], ['1', 'tơkŭm']]],
            ['Loi_P0_Can_Sua', [['STT', 'Sheet_Goc'], ['1', 'Tu_Dien']]],
            ['Tong_Quan_Tu_Dien_Tong', [['STT', 'Hang_Muc'], ['1', 'Tổng']]],
            ['Nguon_Va_Quy_Trinh', [['STT', 'Phan_Loai'], ['1', 'VXD2008']]]
        ]);
        const built = buildDashboardPackFromWorkbook(
            { sheetOrder: Array.from(sheets.keys()), sheets },
            '2026-11-26T00:00:00.000Z'
        );
        expect(built.manifest.totalRows).toBe(13);
        expect(Object.keys(built.manifest.shards)).toHaveLength(9);
        expect(built.manifest.shards['tu-dien'].sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(built.files['manifest.json']).toContain('"tu-dien.json"');
    });
});
```

- [ ] **Step 2: Chạy test xác nhận thất bại (RED)**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/unit/dashboard-pack.test.ts`
Kỳ vọng: FAIL do chưa tồn tại `scripts/generate-dashboard-pack.ts`.

- [ ] **Step 3: Tạo `src/shared/types/dashboard.types.ts` và `scripts/generate-dashboard-pack.ts`**

Triển khai toàn bộ `13` interface dòng cho từng sheet, logic chia `Kho_Cau_VOV4_Day_Du` thành `2` shard (`sentences-vov4-1.json` 5.600 dòng đầu, `sentences-vov4-2.json` phần còn lại) để mỗi JSON shard nhỏ gọn, tính SHA-256 trên UTF-8 bytes, chặn chạy CLI tự động khi `process.env.VITEST === 'true'`, và xuất file vào `public/data/dashboard/`.

- [ ] **Step 4: Chạy test và sinh dữ liệu thực tế từ `docs/tu-dien-xo-dang-tong.xlsx`**

Chạy:
`.\node_modules\.bin\vitest.cmd run tests/unit/dashboard-pack.test.ts ; if ($LASTEXITCODE -eq 0) { .\node_modules\.bin\vite-node.cmd scripts/generate-dashboard-pack.ts }`
Kỳ vọng: Pass `tests/unit/dashboard-pack.test.ts`, tạo đủ `10` tệp JSON (`manifest.json` + `9` shard) trong `public/data/dashboard/` với `totalRows` khớp `35.492` hàng (`13` tiêu đề + `35.479` dòng dữ liệu).

- [ ] **Step 5: Commit Task 1**

Stage và commit `src/shared/types/dashboard.types.ts`, `scripts/generate-dashboard-pack.ts`, `public/data/dashboard/*`, `tests/unit/dashboard-pack.test.ts`.

---

### Task 2: Store IndexedDB, Sync Google Apps Script & Cấu hình Bảo mật (`A3`)

**Files:**
- Modify: `src/shared/constants/config.ts`
- Modify: `src/shared/constants/storage-keys.ts`
- Modify: `vite.config.ts`
- Modify: `.env.example`
- Create: `src/services/dashboard-store.service.ts`
- Create: `src/services/dashboard-sync.service.ts`
- Create: `docs/apps-script-dashboard.gs`
- Test: `tests/unit/dashboard-sync.test.ts`

**Interfaces:**
- Consumes: `DashboardManifest`, `DashboardShardKey`, `ReviewDecisionRecord`, `DashboardOutboxItem` từ `src/shared/types/dashboard.types.ts`; `APP_CONFIG` từ `src/shared/constants/config.ts`.
- Produces (`dashboard-store.service.ts`):
  - `loadDashboardManifest(): Promise<DashboardManifest | null>`
  - `loadDashboardShard<T>(key: DashboardShardKey): Promise<T[]>`
  - `getLocalDecisions(): Promise<Map<string, ReviewDecisionRecord>>`
  - `saveLocalDecision(record: ReviewDecisionRecord): Promise<void>`
  - `listDashboardOutbox(): Promise<DashboardOutboxItem[]>`
  - `markOutboxSynced(decisionIds: string[]): Promise<void>`
  - `exportDecisionsAsCsv(records: ReviewDecisionRecord[]): string`
- Produces (`dashboard-sync.service.ts`):
  - `getSessionDashboardPin(): string` / `setSessionDashboardPin(pin: string): void`
  - `sanitizeReviewerInput(text: string): { value: string; warnings: string[] }`
  - `queueAndOverlayDecision(input: Omit<ReviewDecisionRecord, 'decisionId' | 'updatedAt'>): Promise<ReviewDecisionRecord>`
  - `flushDashboardOutbox(): Promise<{ appliedCount: number; skippedCount: number; failedCount: number; errorCode?: string }>`
  - `pullRemoteDashboardDecisions(sinceIso?: string): Promise<number>`

- [ ] **Step 1: Viết test thất bại cho store IndexedDB, caron sanitizer, idempotent outbox sync & giữ lại outbox khi HTTP `401`/lỗi mạng**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    flushDashboardOutbox,
    queueAndOverlayDecision,
    sanitizeReviewerInput,
    setSessionDashboardPin
} from '@/services/dashboard-sync.service';
import { clearDashboardStore, listDashboardOutbox } from '@/services/dashboard-store.service';

describe('dashboard store & Google Apps Script sync', () => {
    beforeEach(async () => {
        sessionStorage.clear();
        await clearDashboardStore();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('sanitizes input to NFC breve and warns on ellipsis truncation', () => {
        const res = sanitizeReviewerInput('K\u014f p\u0115i...');
        expect(res.value).toBe('Kŏ pĕi...');
        expect(res.warnings).toContain('CONTAINS_ELLIPSIS');
    });

    it('keeps failed items in outbox on UNAUTHORIZED and clears only appliedIds on success', async () => {
        setSessionDashboardPin('wrong-pin');
        await queueAndOverlayDecision({
            sheetName: 'Tu_Don_VOV4_KWIC_Cho_Duyet',
            rowKey: 'tơkŭm',
            field: 'O_Giao_Vien_Chot_Nghia',
            oldValue: '',
            newValue: 'tổ chức',
            status: 'APPROVED',
            reviewer: 'Cô Hằng'
        });

        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, code: 'UNAUTHORIZED' }), { status: 200 })));
        const firstSync = await flushDashboardOutbox();
        expect(firstSync.errorCode).toBe('UNAUTHORIZED');
        expect((await listDashboardOutbox())).toHaveLength(1);

        setSessionDashboardPin('valid-pin');
        vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
            expect((init?.headers as Record<string, string>)['Content-Type']).toBe('text/plain;charset=utf-8');
            return new Response(
                JSON.stringify({
                    ok: true,
                    appliedIds: ['Tu_Don_VOV4_KWIC_Cho_Duyet:tơkŭm:O_Giao_Vien_Chot_Nghia'],
                    skippedIds: [],
                    serverTime: '2026-11-26T12:00:00.000Z'
                }),
                { status: 200 }
            );
        }));
        const secondSync = await flushDashboardOutbox();
        expect(secondSync.appliedCount).toBe(1);
        expect((await listDashboardOutbox())).toHaveLength(0);
    });
});
```

- [ ] **Step 2: Chạy test xác nhận thất bại (RED)**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/unit/dashboard-sync.test.ts`
Kỳ vọng: FAIL do chưa có `dashboard-store.service.ts` và `dashboard-sync.service.ts`.

- [ ] **Step 3: Cập nhật config/CSP và viết `dashboard-store.service.ts`, `dashboard-sync.service.ts`, `docs/apps-script-dashboard.gs`**

- `dashboard-store.service.ts`: IndexedDB DB `tudien-xedang-dashboard` (`meta`, `shards`, `decisions`, `outbox`), kiểm tra `sha256` từng shard trước khi tải lại, CSV RFC-4180 có UTF-8 BOM để mở trực tiếp trong Excel mà không lỗi tiếng Việt/Xơ Đăng.
- `dashboard-sync.service.ts`: lưu PIN chỉ trong `sessionStorage` (`STORAGE_KEYS.DASHBOARD_PIN_SESSION`), post JSON dưới `Content-Type: text/plain;charset=utf-8`, cập nhật `decisions` tại chỗ trước khi xếp hàng `outbox`.
- `docs/apps-script-dashboard.gs`: hàm `doGet` & `doPost` có `LockService`, `PropertiesService.getScriptProperties().getProperty('DASHBOARD_REVIEW_PIN')`, tự tạo tab `Dashboard_Review_Log` nếu chưa có và cập nhật an toàn trên `5` tab gốc.

- [ ] **Step 4: Chạy `tests/unit/dashboard-sync.test.ts` và `tsc --noEmit`**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/unit/dashboard-sync.test.ts ; if ($LASTEXITCODE -eq 0) { .\node_modules\.bin\tsc.cmd --noEmit }`
Kỳ vọng: Toàn bộ PASS, exit `0`.

- [ ] **Step 5: Commit Task 2**

Commit `src/shared/constants/config.ts`, `src/shared/constants/storage-keys.ts`, `vite.config.ts`, `.env.example`, `src/services/dashboard-store.service.ts`, `src/services/dashboard-sync.service.ts`, `docs/apps-script-dashboard.gs`, `tests/unit/dashboard-sync.test.ts`.

---

### Task 3: Route Ẩn Lazy-Loaded (`#dashboard` / `#admin`) & Khung Toàn Màn Hình

**Files:**
- Modify: `src/router.ts:36`
- Modify: `src/main.ts:19-88,177-191,209-229`
- Modify: `src/components/navbar/navbar.ts:38-58`
- Create: `src/features/dashboard/dashboard.html`
- Create: `src/features/dashboard/dashboard.ts`
- Create: `src/styles/features/dashboard.css`
- Test: `tests/features/dashboard-routing.test.ts`

**Interfaces:**
- Consumes: `HashRouter` tại [router.ts](../src/router.ts); `showSection` tại [navbar.ts](../src/components/navbar/navbar.ts).
- Produces:
  - `router` hỗ trợ thêm `'dashboard'` và alias `'admin'` -> `'dashboard'`, giữ mặc định `'home'`.
  - `initDashboard(): Promise<void>` (exported bởi `src/features/dashboard/dashboard.ts`, nhập trong `ensureRouteLoaded` tại [main.ts](../src/main.ts)).

- [ ] **Step 1: Viết test thất bại kiểm tra route ẩn `#dashboard`/`#admin` và tách hoàn toàn khỏi navbar công khai**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HashRouter } from '@/router';

describe('Dashboard hidden route & isolation', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="app"></div><div id="app-loading"></div>';
    });

    afterEach(() => {
        window.location.hash = '';
        vi.restoreAllMocks();
    });

    it('normalizes #admin and #dashboard without exposing them as public default', () => {
        const visited: string[] = [];
        const r = new HashRouter(['home', 'contribute', 'quiz', 'game', 'dashboard', 'admin'], 'home');
        window.location.hash = '#admin';
        r.init((route) => visited.push(route));
        expect(visited[0]).toBe('dashboard');
    });

    it('mounts fullscreen dashboard lazily and keeps navbar free of dashboard links', async () => {
        window.location.hash = '#dashboard';
        await import('@/main');
        await vi.waitFor(() => {
            expect(document.getElementById('dashboard')?.classList.contains('active')).toBe(true);
        }, { timeout: 5000 });
        const navLinks = Array.from(document.querySelectorAll('.menu-link')).map((el) => el.getAttribute('href'));
        expect(navLinks).not.toContain('#dashboard');
        expect(navLinks).not.toContain('#admin');
        expect(document.body.classList.contains('dashboard-fullscreen')).toBe(true);
    });
});
```

- [ ] **Step 2: Chạy test xác nhận thất bại (RED)**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/features/dashboard-routing.test.ts`
Kỳ vọng: FAIL vì `HashRouter` và `main.ts` chưa nhận `'dashboard'`/`'admin'`.

- [ ] **Step 3: Cập nhật `router.ts`, `main.ts`, `navbar.ts` và dựng `dashboard.html`, `dashboard.ts`, `dashboard.css`**

- Trong `HashRouter`: giữ constructor tương thích ngược; nếu `route === 'admin'` và `'dashboard'` có trong `this.routes` thì chuẩn hóa thành `'dashboard'`.
- Trong [main.ts](../src/main.ts): thêm `'dashboard'` vào `LAZY_ROUTES`, thêm `<section id="dashboard" class="container"></section>` trong `<main>`, xử lý `ensureRouteLoaded('dashboard')` tải động `./features/dashboard/dashboard.html?raw` và `./features/dashboard/dashboard`, đồng thời khi `sectionId === 'dashboard'` gắn class `body.dashboard-fullscreen` ẩn `.navbar`, `.mobile-bottom-nav`, `.site-footer` và `#chatWidgetMount` (gỡ ngay khi chuyển sang `#home` hay tab khác).
- **Chú ý:** KHÔNG import `dashboard.css` vào [src/styles/index.css](../src/styles/index.css); import thẳng `./styles/features/dashboard.css` hoặc `../../styles/features/dashboard.css` bên trong `src/features/dashboard/dashboard.ts` để CSS cũng tải lười cùng JS chunk!

- [ ] **Step 4: Chạy test route mới + toàn bộ test điều hướng & tái thiết kế cũ**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/features/dashboard-routing.test.ts tests/unit/router.test.ts tests/integration/minimal-redesign-verification.test.ts`
Kỳ vọng: Tất cả PASS.

- [ ] **Step 5: Commit Task 3**

---

### Task 4: Biểu đồ SVG Thuần & Tab Tổng Quan (`src/features/dashboard/tabs/overview-tab.ts`)

**Files:**
- Create: `src/features/dashboard/dashboard-charts.ts`
- Create: `src/features/dashboard/tabs/overview-tab.ts`
- Test: `tests/unit/dashboard-charts.test.ts`

**Interfaces:**
- Consumes: `SummaryRow`, `SourceProvenanceRow`, `TuDienRecord`, `KwicRecord` từ `src/shared/types/dashboard.types.ts`.
- Produces (`dashboard-charts.ts`):
  - `createStatusDonutSvg(segments: Array<{ label: string; count: number; colorVar: string }>): SVGSVGElement`
  - `createHorizontalBarChartSvg(title: string, bars: Array<{ label: string; value: number; meta?: string }>): SVGSVGElement`
- Produces (`overview-tab.ts`):
  - `renderOverviewTab(container: HTMLElement, state: OverviewRenderInput): void`

- [ ] **Step 1: Viết test thất bại kiểm tra SVG DOM an toàn (không chèn XSS qua label) & tính chính xác tỷ lệ `391.593` từ / `9.203` mục**

```ts
import { describe, expect, it } from 'vitest';
import { createHorizontalBarChartSvg, createStatusDonutSvg } from '@/features/dashboard/dashboard-charts';

describe('dashboard inline SVG chart builders', () => {
    it('renders accessible donut SVG using safe DOM APIs and escapes untrusted labels', () => {
        const svg = createStatusDonutSvg([
            { label: '<img src=x onerror=alert(1)>', count: 3877, colorVar: '--color-primary' },
            { label: 'Tier A', count: 5326, colorVar: '--color-secondary' }
        ]);
        expect(svg.tagName.toLowerCase()).toBe('svg');
        expect(svg.querySelectorAll('img')).toHaveLength(0);
        expect(svg.textContent).toContain('9.203');
    });

    it('scales horizontal bar widths proportional to max value and handles empty input', () => {
        const emptySvg = createHorizontalBarChartSvg('Empty', []);
        expect(emptySvg.getAttribute('role')).toBe('img');

        const svg = createHorizontalBarChartSvg('KWIC', [
            { label: 'P1_RAT_PHO_BIEN', value: 387 },
            { label: 'P3_BO_SUNG', value: 936 }
        ]);
        const rects = svg.querySelectorAll('rect[data-bar="true"]');
        expect(rects).toHaveLength(2);
    });
});
```

- [ ] **Step 2: Chạy test xác nhận thất bại (RED)**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/unit/dashboard-charts.test.ts`

- [ ] **Step 3: Viết `dashboard-charts.ts` và `overview-tab.ts`**

Sử dụng `document.createElementNS('http://www.w3.org/2000/svg', ...)` + `textContent`, hỗ trợ `title`, `aria-label`, tự đọc KPI từ `summary.json`, tiến độ `4` vòng kiểm duyệt theo trạng thái thực tế của `outbox`/`decisions`, và bảng `Nguon_Va_Quy_Trinh`.

- [ ] **Step 4: Chạy `tests/unit/dashboard-charts.test.ts` & `tsc --noEmit`**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/unit/dashboard-charts.test.ts ; if ($LASTEXITCODE -eq 0) { .\node_modules\.bin\tsc.cmd --noEmit }`

- [ ] **Step 5: Commit Task 4**

---

### Task 5: Ba Bàn Nghiệp Vụ Kiểm Duyệt (`P0/Quiz/Game`, `1.755 KWIC`, `9.203 Tu_Dien`)

**Files:**
- Create: `src/features/dashboard/tabs/p0-qa-tab.ts`
- Create: `src/features/dashboard/tabs/kwic-tab.ts`
- Create: `src/features/dashboard/tabs/vocab-tab.ts`
- Test: `tests/features/dashboard-workbenches.test.ts`

**Interfaces:**
- Consumes: `loadDashboardShard`, `getAudioUrl`, `queueAndOverlayDecision`, `sanitizeReviewerInput`.
- Produces:
  - `renderP0QaTab(container: HTMLElement, deps: WorkbenchDeps): Promise<void>`
  - `renderKwicTab(container: HTMLElement, deps: WorkbenchDeps): Promise<void>`
  - `renderVocabTab(container: HTMLElement, deps: WorkbenchDeps): Promise<void>`

- [ ] **Step 1: Viết test thất bại cho highlight KWIC an toàn XSS, sửa câu hỏi Game thiếu chữ, và phân trang `50` dòng `Tu_Dien`**

```ts
import { describe, expect, it, vi } from 'vitest';
import { renderKwicHighlight } from '@/features/dashboard/tabs/kwic-tab';
import { renderVocabTab } from '@/features/dashboard/tabs/vocab-tab';

describe('dashboard teacher review workbenches', () => {
    it('highlights target Xơ Đăng word without parsing HTML tags in KWIC context', () => {
        const container = document.createElement('p');
        renderKwicHighlight(container, 'Vâi tơkŭm <script>alert(1)</script> a kon', 'tơkŭm');
        expect(container.querySelectorAll('script')).toHaveLength(0);
        expect(container.querySelector('mark')?.textContent).toBe('tơkŭm');
    });

    it('paginates Tu_Dien at 50 rows per page and applies NFC + breve fixes on save', async () => {
        const rows = Array.from({ length: 120 }, (_, i) => ({
            stt: i + 1,
            vi: `từ ${i}`,
            xd: `xd ${i}`,
            phonetic: '',
            driveId: i === 0 ? 'drv-abc' : '',
            exVi: '',
            exXd: '',
            topic: 'Chung',
            xdDakTo: '',
            xdTmr: '',
            sources: 'VXD2008',
            clusters: 2,
            vovFreq: 3,
            status: 'DA_XAC_THUC_DA_NGUON',
            notes: ''
        }));
        const root = document.createElement('div');
        const onSave = vi.fn(async () => {});
        await renderVocabTab(root, { loadRows: async () => rows, onSaveDecision: onSave });
        expect(root.querySelectorAll('tbody tr')).toHaveLength(50);
    });
});
```

- [ ] **Step 2: Chạy test xác nhận thất bại (RED)**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/features/dashboard-workbenches.test.ts`

- [ ] **Step 3: Viết `p0-qa-tab.ts`, `kwic-tab.ts`, `vocab-tab.ts` và đấu nối vào `dashboard.ts`**

- `p0-qa-tab.ts`: tách `4` danh sách (`29` Lỗi P0, `153` Game ưu tiên hiển thị `14` dòng `P0_THIEU_CAU_HOI_GOC` + `5` dòng mất dấu, `221` Quiz + cảnh báo `Kuê̆`/`Hai péa`, `39` Chat).
- `kwic-tab.ts`: split-pane `1.755` từ, sắp xếp mặc định `P1_RAT_PHO_BIEN`, nút chốt nhanh dùng nghĩa gợi ý `Nghia_Viet_Giong_Tu_Dong`, phím tắt `Ctrl+Enter` để lưu & tự nhảy tới mục kế tiếp.
- `vocab-tab.ts`: phân trang `50` dòng, phát audio qua `new Audio(getAudioUrl(driveId))` tái sử dụng nút nghe gọn + dừng audio khác đang phát.

- [ ] **Step 4: Chạy test workbench & `tsc --noEmit`**

Chạy: `.\node_modules\.bin\vitest.cmd run tests/features/dashboard-workbenches.test.ts ; if ($LASTEXITCODE -eq 0) { .\node_modules\.bin\tsc.cmd --noEmit }`

- [ ] **Step 5: Commit Task 5**

---

### Task 6: Tra Cứu Học Thuật & Ngữ Pháp `v3.0`, Service Worker, CI & Kiểm Định Toàn Hệ Thống

**Files:**
- Create: `src/features/dashboard/tabs/research-tab.ts`
- Create: `src/features/dashboard/tabs/corpus-tab.ts`
- Modify: `src/features/dashboard/dashboard.ts`
- Modify: `src/service-worker.ts`
- Modify: `.github/workflows/deploy.yml`
- Modify: `package.json` (chỉ thêm script tiện ích `"dashboard:pack": "vite-node scripts/generate-dashboard-pack.ts"`)

**Interfaces:**
- Consumes: `research-lexicon.json`, `sentences-bilingual.json`, `sentences-vov4-1.json`, `sentences-vov4-2.json`.
- Produces:
  - `renderResearchTab(container: HTMLElement, deps: ReadOnlyDeps): Promise<void>`
  - `renderCorpusTab(container: HTMLElement, deps: ReadOnlyDeps): Promise<void>`

- [ ] **Step 1: Mở rộng test xác nhận tải shard tách đôi `sentences-vov4-1` + `sentences-vov4-2`, lọc nhãn ngữ pháp & lọc phương ngữ `tdr/kxy/moo` không lẫn nhóm ngoại lai**

Bổ sung test case vào `tests/features/dashboard-workbenches.test.ts` cho `renderResearchTab` (lọc `Ma_ISO_Nhom` = `tdr` / `kxy` / `moo`) và `renderCorpusTab` (lọc `Chuyen_Muc_VOV4`, `Nhan_Cau_Truc_Ngu_Phap`, và phân trang không vượt `50` dòng DOM).

- [ ] **Step 2: Viết `research-tab.ts`, `corpus-tab.ts`, ghép đủ 6 tab trong `dashboard.ts` và cập nhật `service-worker.ts` / `deploy.yml`**

- `research-tab.ts`: gộp 3 bảng học thuật (`Tu_Vung_Hoc_Thuat_IPA`, `Tu_Vung_Dia_Phuong_Xo_Dang`, `Cum_Tu_Thuat_Ngu_VOV4`), liên kết VOV4 an toàn.
- `corpus-tab.ts`: tải song song `sentences-vov4-1.json` + `sentences-vov4-2.json` khi vào sub-tab VOV4, phân trang cứng `50` câu/trang.
- `deploy.yml`: truyền thêm `VITE_DASHBOARD_SYNC_URL` và `VITE_DASHBOARD_DATA_BASE_URL` trong bước `Build project`.

- [ ] **Step 3: Chạy kiểm định toàn diện sau mọi chỉnh sửa**

```powershell
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\tsc.cmd -p tsconfig.node.json --noEmit
.\node_modules\.bin\vitest.cmd run --maxWorkers=4 --exclude tests/unit/dictionary-audit.test.ts --exclude tests/unit/dictionary-merge.test.ts --exclude tests/unit/pdf-to-excel.test.ts --exclude tests/unit/master-dictionary.test.ts
npm run build
```

Xác nhận ngưỡng bắt buộc trên `dist/`:
- `dist/assets/main-*.js` **`< 153.600` bytes (`< 150 kB`)**.
- Có `dist/assets/dashboard-*.js` riêng và CSS dashboard tách khỏi `main-*.css`.
- Đủ `public/data/dashboard/*` và `dist/data/dashboard/*` hợp lệ JSON, `100%` NFC, `0` lỗi XSS.
- `dist/service-worker.js` giữ `0` `import`/`export`, `dist/index.html` giữ nguyên CSP nghiêm ngặt không `'unsafe-inline'` script.
- `0` comment (`//`, `/* */`, `<!-- -->`) và `0` CRLF trong toàn bộ mã mới/sửa.

- [ ] **Step 4: Đồng bộ Graph (`graft build` & `graphify update .`) và Commit Task 6**

---

## 6. Chiến lược Phục hồi (`Rollback Plan`)

- Dashboard là module độc lập gắn qua route ẩn `#dashboard` / `#admin` và thư mục tĩnh riêng `public/data/dashboard/`.
- Nếu phát hiện bất kỳ lỗi nào trên production:
  1. Gỡ `'dashboard'` / `'admin'` khỏi `HashRouter` và `LAZY_ROUTES` trong [main.ts](../src/main.ts), build lại sẽ lập tức đưa PWA người học về trạng thái gốc mà **không chạm** `words.json` / `phrases.json` / IndexedDB `tudien-xedang-corpus`.
  2. Mọi thay đổi của giáo viên trước khi rollback đều vẫn xuất được thành JSON/CSV trực tiếp từ trình duyệt (IndexedDB `tudien-xedang-dashboard`) hoặc còn lưu vết đầy đủ trên tab `Dashboard_Review_Log` của Google Sheets.
