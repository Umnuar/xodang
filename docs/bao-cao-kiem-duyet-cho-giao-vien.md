# Báo Cáo Hợp Nhất Kho Từ Điển, Kiểm Duyệt Nguồn & Phương Thức Kiểm Tra Quy Trình Dành Cho Giáo Viên Tiếng Xơ Đăng

**Phiên bản:** `v2.1`  
**Sản phẩm kho hợp nhất chuẩn hóa (9 sheet · `27.957` hàng ghi):** [tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx](tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx)  
**Từ điển tổng tất cả trong một (tương thích App · `13` sheet · `35.492` hàng ghi):** [tu-dien-xo-dang-tong.xlsx](tu-dien-xo-dang-tong.xlsx) · [build-master-dictionary.mjs](../scripts/dictionary-merge/build-master-dictionary.mjs)  
**Báo cáo kiểm chứng kho dữ liệu mở rộng (`25.801` dòng + đối chiếu Web `27/11/2026`):** [bao-cao-kiem-chung-kho-mo-rong.md](bao-cao-kiem-chung-kho-mo-rong.md) · [verify-expanded-corpus.mjs](../scripts/dictionary-audit/verify-expanded-corpus.mjs)  
**Bảng kiểm duyệt từng dòng tệp cũ (7 sheet · `7.807` hàng ghi):** [kiem-duyet-tu-dien.xlsx](kiem-duyet-tu-dien.xlsx)  
**Tài liệu ngữ pháp đi kèm (`v3.0`):** [ngu-phap-tieng-xo-dang.md](ngu-phap-tieng-xo-dang.md)  
**Tệp gốc giáo viên gửi (giữ nguyên 100%):** [Từ Điển.xlsx](Từ%20Điển.xlsx)  
**Công cụ tái lập tự động:** [scripts/dictionary-merge/run-merge.mjs](../scripts/dictionary-merge/run-merge.mjs) · [scripts/dictionary-audit/run-audit.mjs](../scripts/dictionary-audit/run-audit.mjs)

---

## 1. Tổng quan Kho Hợp Nhất Chuẩn Hóa (`tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx`)

Bằng việc hợp nhất có kiểm soát toàn bộ các nguồn tiếng Xơ Đăng bản ngữ, từ điển học thuật, báo chí VOV4 và **3 phương pháp gióng từ đơn song song** (liên kết nội bộ VXD2008/SEALANG + gióng câu song ngữ, gióng bài báo song ngữ VOV4↔VOV tiếng Việt, và bảng KWIC 3 ngữ cảnh), hệ thống đã tinh lọc **`13.909` mục từ ứng viên song ngữ** (cộng `24` từ đơn mới gióng chặt) và **`9.170` cặp câu mẫu song ngữ** thành kho chuẩn gồm **`9` sheet (`27.948` dòng dữ liệu + `9` dòng tiêu đề = `27.957` hàng)**:

| STT | Tên sheet (chính xác `<= 31` ký tự) | Dòng dữ liệu | Mô tả nội dung & Giá trị kiểm chính đạt được |
| :---: | :--- | :---: | :--- |
| 1 | `Tong_Quan_Kho_Hop_Nhat` | `19` | Bảng tổng hợp quy mô kho hợp nhất (`10` chỉ số chính + `9` chuyên mục VOV4) |
| 2 | `Tu_Vung_Viet_Xo_Dang` | **`9.203`** | Từ vựng Việt–Xơ Đăng sạch sau lọc trùng (`3.914` khóa Việt đơn / `5.289` cụm; `3.816` từ đơn Xơ Đăng / `5.387` cụm): **`3.877`** xác thực đa cụm nguồn độc lập, **`5.999`** từ nguồn `Tier A`, **`2.843`** mục khôi phục từ `VXD2008`, **`3.541`** mục xác thực xuất hiện `>= 2` lượt trên VOV4. Đã liên kết tự động **`485`** biến thể VOV4 (`EXACT_SKELETON` `>= 4` chữ cái) từ `VXD2008` và bổ sung **`24`** từ đơn mới gióng chặt (`10` báo VOV + `14` câu song ngữ) |
| 3 | `Tu_Vung_Hoc_Thuat_IPA_DongVat` | **`4.023`** | Gộp IPA/học thuật (`3.400` đơn + `623` ghép): SEALANG (`3.025`), Lexibank Sidwell (`209`) & Peiros (`102`), `MKS 5` Động vật (`537`), `MKS 3` Phụ tố (`124`), `MKS 5` Đại từ (`5`), `MKS 4` Sedang so sánh (`61`) |
| 4 | `Tu_Vung_Nhom_Dia_Phuong_Xo_Dang` | **`885`** | Tách riêng các nhánh địa phương thuộc nhóm Xơ Đăng (`786` đơn + `99` ghép): **Tơ Đrá (`tdr`)**, **Ca Dong (`kxy`)**, **Mơ Nâm (`moo`)**. **0 lẫn** `Hrê, Halang, Rơ Ngao, Jeh, Cua, Hadang, Bahnar, Jrai` |
| 5 | `Cum_Tu_Va_Thuat_Ngu_VOV4` | **`1.800`** | Cụm 2–4 âm tiết Xơ Đăng ổn định (`>= 4` bài & `>= 6` lượt trên `1.920` bài VOV4), bổ sung cột thứ `11` **`Goi_Y_Nghia_Viet_Giong_VOV`** với **`901`** cụm có gợi ý nghĩa tiếng Việt (từ gióng báo VOV hoặc ghép hình vị đã biết) |
| 6 | `Kho_Cau_Mau_Song_Ngu` | **`6.252`** | Câu mẫu Việt/Anh–Xơ Đăng sạch sau lọc câu cụt `...`, lỗi sách từ `9.170` câu ứng viên: **`6.040`** câu học thuật/từ điển + **`212`** cặp câu báo chí VOV4↔VOV (`55` tiêu đề + `157` câu thân bài qua cổng lọc neo tên riêng/số liệu & `score >= 5,5`, `lengthRatio 0,68–1,45`) |
| 7 | `Kho_Cau_Bao_Chi_Dan_Gian_VOV4` | **`4.000`** | Câu nguyên văn Xơ Đăng tuyển chọn cân bằng từ `9` chuyên mục (`1.920` bài / `11.086` câu văn xuôi / `391.593` từ VOV4), gắn nhãn văn phong & cấu trúc ngữ pháp |
| 8 | `Tu_Don_Moi_Giong_Tu_VOV4_KWIC` | **`1.755`** | Bảng KWIC phục vụ giáo viên chốt nghĩa cho toàn bộ từ đơn Xơ Đăng lặp lại trên VOV4/câu song ngữ chưa đưa vào chuẩn: `692` từ mới hoàn toàn (`VOV4_MOI_HOAN_TOAN`), `612` biến thể chính tả VOV4 (`VOV4_BIEN_THE_CHINH_TA`), `451` từ từ câu song ngữ (`CAU_SONG_NGU_MOI`); phân tầng ưu tiên `P1=387`, `P2=432`, `P3=936` kèm tiền tố hình vị, từ loại dự đoán, collocation, gần âm `VXD2008`/`SEALANG`, `3` ngữ cảnh KWIC, URL & cột `O_Giao_Vien_Chot_Nghia` |
| 9 | `Nguon_Va_Kiem_Tra_Quy_Trinh` | `11` | Hồ sơ minh bạch từng nguồn (kể cả báo song ngữ VOV4↔VOV & nguồn bị chặn) và khung kiểm định 4 tầng |

### Ba phương pháp gióng từ đơn song song & cơ chế chống nhiễu (`v2.1`)
- **Phương pháp 1 — Gióng nội bộ & câu song ngữ ([internal-word-aligner.mjs](../scripts/dictionary-merge/internal-word-aligner.mjs))**: Khớp từ đơn OOV VOV4 với `VXD2008`/`SEALANG` theo bộ khung phụ âm-nguyên âm (`1.596` liên kết gồm `668` `EXACT_SKELETON`, `860` `PHONETIC_NEAR_1`, `68` `SEALANG_IPA`), rút **`356`** cặp gióng đồng xuất hiện trong kho câu song ngữ (`261` `HIGH`, `95` `MEDIUM`) và `97` gợi ý hình vị từ ghép. Để tránh đồng âm ngắn 1 âm tiết (`vâ` *"muốn"* ↔ `vá` *"bố chồng"*, `tâ` ↔ `ta`, `châ` ↔ `cha`) và tách nhầm từ ghép tiếng Việt (`ti/vi`, `viên`, `ràng`, `cẩn`, `khe`), quy trình chỉ tự động gắn biến thể VOV4 khi `EXACT_SKELETON`, `HIGH` và dài `>= 4` chữ cái (**`485`** từ), và chỉ thăng hạng **`14`** từ đơn câu song ngữ sạch nhất (`coOccurrence >= 4`, `diceScore >= 0,43`).
- **Phương pháp 2 — Gióng báo song ngữ mở VOV4 ↔ VOV ([fetch-vov-parallel.mjs](../scripts/dictionary-merge/fetch-vov-parallel.mjs))**: Tải hợp lệ **`1.403`** bài tiếng Việt (`392` `vov4.vov.vn` + `1.011` `vov.vn`, **`0`** lỗi/chặn WAF), dò **`423`** cặp bài ứng viên (`2.364` đơn vị câu thô, `204` gợi ý từ đơn, `849` gợi ý cụm từ). Tại bước hợp nhất ([merge-lexicon.mjs](../scripts/dictionary-merge/merge-lexicon.mjs)), bộ lọc chặt yêu cầu bài ghép phải trùng neo thực thể/số liệu ngay trên tiêu đề (`verifiedVovPairIds`) và thân bài đạt `score >= 5,5`, `lengthRatio 0,68–1,45`, qua đó nạp **`212`** cặp câu song ngữ báo chí tinh khiết (`55` tiêu đề + `157` thân bài), bổ sung **`10`** từ đơn báo chí rõ ràng (`bón -> rơvât`, `bữa -> hmê`, `dệt -> tĕn`, `đọc -> pơchuât`, `nghèo -> kơtiê`, `phường -> bêng`, `thổ cẩm -> pơtâk`, `tìm -> tăng`, `tổ chức -> tơkŭm`, `vùng -> kơpong`) và làm giàu **`901`** cụm VOV4 sạch mảnh ghép.
- **Phương pháp 3 — Bảng KWIC 3 ngữ cảnh chờ giáo viên ([kwic-vocab-extractor.mjs](../scripts/dictionary-merge/kwic-vocab-extractor.mjs))**: Mọi từ đơn lặp lại còn lại (hoặc từ chưa đủ ngưỡng đồng thuận để tự đưa vào bảng chính thức) đều được giữ an toàn trong Sheet 8 **`Tu_Don_Moi_Giong_Tu_VOV4_KWIC`** (`1.755` dòng) kèm tiền tố `pơ-/mơ-/tơ-/kơ-/hơ-`, từ loại suy từ ngữ cảnh, `3` câu trích nguyên văn và đường dẫn bài VOV4 để giáo viên thẩm định thuận tiện nhất.

> [!IMPORTANT]
> **`29` mục lỗi nghiêm trọng (`P0`) trong `Từ Điển.xlsx` đã bị cách ly hoàn toàn**, không trộn vào sheet `Tu_Vung_Viet_Xo_Dang` của kho hợp nhất (gồm mục trống/sai cột như `Tu_Dien` dòng `2`, 2 câu lọt ghi chú lỗi sách dòng `1002` & `1070`, 3 cụm tiếng Việt mất dấu và các mục Việt = Xơ Đăng khả nghi). Toàn bộ tệp gốc [Từ Điển.xlsx](Từ%20Điển.xlsx) được giữ nguyên vẹn.

---

## 2. Kết quả kiểm duyệt tệp `Từ Điển.xlsx` (Cập nhật với kho `1.920` bài VOV4)

Bảng kiểm duyệt từng dòng [kiem-duyet-tu-dien.xlsx](kiem-duyet-tu-dien.xlsx) rà soát đủ **`7.725` đơn vị nội dung** trên `6` sheet của [Từ Điển.xlsx](Từ%20Điển.xlsx), đối chiếu đồng thời với `VXD 2008`, `SED 1976`, `SEALANG`, `Lexibank`, `Wiktionary` và kho **`1.920` bài báo VOV4** (`11.100` câu, `388.847` từ):

| Sheet trong `Từ Điển.xlsx` | Tổng dòng | `P0` Lỗi nghiêm trọng | `P1` Biến thể / Cắt cụt / Chính tả | `P2` Cần thẩm định bản ngữ | `P3` Đạt chuẩn trực tiếp | Sai sót nổi bật cần giáo viên lưu ý |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`Tu_Dien`** | `1.261` | **`14`** | `225` | `541` | `481` | Tiêu đề `A1="ư"`; dòng `2` (`26` / trống XD); lọt ghi chú lỗi sách dòng `1002` & `1070`; `66` ví dụ cụt `...`; `38` dòng sai dấu caron (`42` ký tự); `8` mục `VI=XD`; `3` cụm Việt mất dấu; `16` lệch nghĩa vs VXD 2008 |
| **`Copy of Sheet1`** | `5.038` | **`12`** | **`3.306`** | `1.719` | `1` | Trùng **`98,5%`** (`4.960/5.038`) khóa Việt với `VXD 2008`; **`591`** ví dụ cắt cụt `...`; **`78`** mục từ cắt cụt `...`; `3.151` ví dụ thiếu 1 vế; `1.886` thiếu cặp ví dụ; `415` khóa Việt trùng nội bộ |
| **`Data.Củ`** | `1.013` | `1` | **`884`** | `128` | `0` | `881` ví dụ thiếu vế tiếng Việt; `74` ví dụ dư dấu phẩy `,` cuối câu; `104` khóa Việt lặp nội bộ; `26` ví dụ cắt cụt `...`; dòng `52` (`Chó -> Chó`) |
| **`Data_Tracnghiem`** | `221` | **`3`** | `95` | `123` | `0` | **`221/221` (`100%`) đáp án đúng ở cột A**; Câu 8/dòng `9` sai đáp án (*Hôm nay* chọn `Hai hnah`, đúng là `Hai kố`); `Q2–Q3` xung đột hệ đếm Thứ (`Hai péa/pái` vs Kon Tum `hai môi/péa`); `10` câu ghép tiền tố `Kuê̆` chưa được nguồn chuẩn xác nhận |
| **`Game`** (`4` bảng ngang) | `153` | **`19`** | `13` | `43` | `78` | Khối 3 (*Bảo vệ cứ điểm*) dòng `23–36` **mất trắng `14` câu hỏi** & cột `STT` đè số `690..937`; Khối 4 nhân đôi tiêu đề `STT` lệch cột; `5` đáp án mất dấu (`Muán mơdráng nah`, `Sinh hok`, `The duc`, `Tơdroă bok hne`, `Le khai giang`); `10` mục `Kuê̆`; `123` câu đáp án nằm cột đầu |
| **`Data_Chat`** | `39` | `0` | `0` | `0` | `39` | Đạt cấu trúc FAQ, cần rà giải thích ngữ pháp theo `v3.0` |

### Các điểm sai nghiêm trọng điển hình cần xử lý ở `Từ Điển.xlsx`
- **Lỗi cấu trúc & lọt ghi chú biên tập (`Tu_Dien`)**: `Tu_Dien!A1 = "ư"`; dòng `2` ghi `vi = "26"`, bỏ trống từ Xơ Đăng; dòng `1002` (*Củi*) ví dụ XD ghi `"(Từ \"cùng\" in đè lên ví dụ của từ \"củi\"...)"`; dòng `1070` (*Bảng*) ghi `"(Lỗi sách: Ví dụ cho từ \"Bằng\")"`; `8` mục `VI=XD` (`Luật`, `Ngoan`, `Nhạc cụ`, `Khen`, `Cổ phiếu`, `Titok`, `Bảo trợ`, `kem`) và `3` mục Việt mất dấu (`tieu hoc` dòng `425`, `Hne pơlě thuong xuyen` dòng `675`, `Hne pơlě tieu hoc` dòng `676`).
- **Lỗi câu trắc nghiệm & trò chơi (`Data_Tracnghiem` & `Game`)**: Dòng `9` (Câu 8) hỏi *"Hôm nay"* lại chọn `A = Hai hnah` (nghĩa thực ở mọi nguồn chuẩn là ***"Hôm qua"***), còn `B = Hai kố` mới đúng; Khối 3 của `Game` (`N–U`, dòng `23–36`) trống trắng câu hỏi dù có đáp án (`Loáng cà phê`, `Báu`, `Pơ-lô`...).

---

## 3. Danh mục toàn bộ nguồn đóng góp, quy tắc chống trùng ẩn & nguồn bị chặn

Quy trình gộp áp dụng **nguyên tắc chống đếm lặp (Anti-Hidden-Duplicate)**:
1. **`Tu_Dien` (trong `Từ Điển.xlsx`) ≡ `doc/Từ Điển - Tu_Dien.csv`** (`1.261/1.261` dòng trùng khít): chỉ tính 1 bản nội bộ.
2. **`Copy of Sheet1` ≡ chuyển thể `VXD 2008`** (`4.960/5.038` mục khớp khóa Việt): khi một từ vừa có trong `VXD2008` vừa có trong `TUDIEN_COPYSHEET1`, hàm `computeIndependentClusterCount` **loại trừ `APP_COPYSHEET1` khỏi số cụm nguồn độc lập** để không bao giờ tự xác thực chéo.
3. **Cụm học thuật `SMITH_CORPUS`** gom chung `SED 1976`, `SEALANG Smi2000`, `Lexibank Sidwell/Peiros (sedang)`, `Smith 1969`, `Smith 1976 Pronouns/Animals` vào cùng họ dữ liệu lịch sử Kenneth D. Smith khi tính độ độc lập nguồn.
4. **Chống nhiễm ngoại ngữ gần**: lọc bỏ mọi mục từ thuộc tiếng `Hrê (hre)`, `Halang (hal)`, `Rơ Ngao (ren)`, `Jeh (jeh)`, `Cua (cua)`, `Hadang`, `Bahnar`, `Jrai` (gồm cả trang PDF 26 tiếng Jeh đóng nhầm trong *Sedang Language Lessons* 1976 và Phụ lục 1, 2, 4 trong `QĐ 748/2023`).

| Cụm nguồn / Tầng tin cậy | Tên tài liệu / Kho dữ liệu | Số lượng thô | Đóng góp sau lọc trùng | Địa chỉ gốc / Tệp lưu trữ | Ghi chú phạm vi & kiểm chính |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **`VXD2008`** (`Tier A`) | *Từ điển Việt – Xơ Đăng* (Lê Đông & Tạ Văn Thông, 2008) | `5.973` từ · `4.041` ví dụ đủ | `5.985` từ Tier A chung · **`2.843`** ca khôi phục `Tu_Dien`/`CopySheet1` | [tu-dien-viet-xo-dang-2008.xlsx](tu-dien-viet-xo-dang-2008.xlsx) | Nền chuẩn Kon Tum / DakTo kèm chỉ mục trang gốc |
| **`SED1976`** (`Tier A`) | *Sedang Language Lessons* (Kenneth D. Smith, SIL 1967/1976) | `302` câu · `16` cặp thổ ngữ | Toàn bộ `302` câu tam ngữ & `16` đối âm | [bai-hoc-tieng-se-dang-1976.xlsx](bai-hoc-tieng-se-dang-1976.xlsx) | Đã tách trang 26 tiếng Jeh thành sheet riêng; nền Tou-mo-rong cổ |
| **`VOV4`** (`Tier A`) | Báo & phát thanh tiếng Xơ Đăng — Đài Tiếng nói Việt Nam | `2.126` bài tải (`5.303` URL) → lọc **`1.920`** bài thuần Xơ Đăng (`11.086` câu / `391.593` từ) | **`3.541`** từ xác thực `>=2` lượt · **`485`** biến thể VOV4 · **`1.800`** cụm từ · **`4.000`** câu · **`1.755`** KWIC | [vov4.vov.vn/xodang](https://vov4.vov.vn/xodang) | Loại trừ `3` chuyên mục clip/ca nhạc (`206` bài) để tránh Mnông/K'Ho |
| **Báo song ngữ mở `VOV4 Tiếng Việt & VOV.vn`** (`Tier B`) | Bản tin tiếng Việt cùng kỳ VOV4 (`392` bài) & VOV (`1.011` bài) gióng song ngữ với `1.920` bài Xơ Đăng | `1.403` bài VI (`0` chặn) → `423` cặp ứng viên (`2.364` câu) | **`212`** cặp câu song ngữ tinh khiết · **`10`** từ đơn mới · **`901`** gợi ý cụm (kèm ghép từ) | [vov4.vov.vn](https://vov4.vov.vn/) · [vov.vn](https://vov.vn/) | Chỉ lấy bài trùng neo định danh/số trên tiêu đề; thân bài đạt `score >= 5,5` |
| **Nội bộ làm sạch** (`Tier B`) | [Từ Điển.xlsx](Từ%20Điển.xlsx) (`Tu_Dien`, `Copy of Sheet1`, `Data.Củ`) | `1.247` + `5.024` + `1.012` từ · `4.144` câu | Đã sửa caron, khôi phục câu cụt; cách ly `29` P0 | [Từ Điển.xlsx](Từ%20Điển.xlsx) | Không tự xác thực chéo với `VXD2008`; giữ nguyên tệp gốc |
| **`SMITH_CORPUS` & PDF học thuật** (`Tier A`) | SEALANG `Smi2000` (`3.025`), Lexibank Sidwell (`209`) & Peiros (`102`), `MKS 5` Động vật (`537`), `MKS 3` Phụ tố (`124` + `47` câu), `MKS 5` Đại từ (`5` + `54` câu), `MKS 4` Sedang (`61`) | `4.063` mục từ/IPA + `101` câu | **`4.023`** mục IPA & động vật (sau lọc trùng) + câu ngữ pháp học thuật | [SEALANG](http://www.sealang.net/monkhmer/database/retrieve.pl?format=tab&language=Sedang&sort=gloss) · [Lexibank](https://github.com/lexibank/sidwellbahnaric) · [MKS PDFs](http://sealang.net/archives/mks/) | Chỉ lấy nhánh `sedang`; loại `hadang` (chỉ tham khảo cận thân ở file kiểm duyệt) |
| **Ngữ pháp & Pháp quy** (`Tier A`) | UBND Kon Tum `QĐ 748/QĐ-UBND` (2023) Phụ lục 3 + Nguyễn Văn Chinh & Y Dịu (2017) | `21` mục QĐ 748 + `56` mẫu Chinh & Dịu | Nạp đủ vào bảng từ vựng & `6.040` câu song ngữ | [JST-UD 2017](https://jst-ud.vn/jst-ud/article/download/3195/3195/6674) · [QĐ 748/2023](https://vanban.phaplyvn.com/vb/quyet-dinh-748-qd-ubnd-nam-2023-chon-tieng-dan-toc-thieu-so-de-trien-khai-boi-duong-va-ban-hanh-chuong-trinh-chi-tiet-boi-duong-tieng-dan-toc-thieu-so-tren-dia-ban-tinh-kon-tum) | Chỉ trích Phụ lục 3 (tiếng Xê Đăng), bỏ qua Bahnar / Jẻ-Triêng / Jrai |
| **Nhánh địa phương Xơ Đăng** (`Tier A/B`) | `MKS 4` *Todrah* (`326` Didrá, `289` Mơdra), Rosetta Swadesh `tdr` (`95`), Sở DT&TG Quảng Ngãi Ca Dong (`13`), Wiktionary sống `tdr` (`154`/`160` mục) & `moo` (`8`/`10` mục) | `885` mục | **`885`** mục giữ nguyên tách bảng tại Sheet 4 | [MKS 4:143–184](http://sealang.net/archives/mks/pdf/4:143-184.pdf) · [Rosetta tdr](https://archive.org/download/rosettaproject_tdr_swadesh-1/tdr.txt) · [Sở DT&TG QNg](https://sdttg.quangngai.gov.vn/cac-dan-toc/dan-toc-ca-dong) | Đóng vai trò tư liệu đối chiếu vùng miền cho giáo viên tại Kon Tum / Quảng Ngãi |
| **Cộng đồng mở** (`Tier B`) | Wiktionary tiếng Xơ Đăng (Kaikki JSONL `598` mục + API sống `663` đầu mục) | `602` nghĩa từ · `313` câu | Tham gia bảng Việt–Xơ Đăng & câu song ngữ ở tầng `Tier B` | [Kaikki Xơ Đăng](https://kaikki.org/viwiktionary/Ti%E1%BA%BFng%20X%C6%A1%20%C4%90%C4%83ng/kaikki.org-dictionary-Ti%E1%BA%BFngX%C6%A1%C4%90%C4%83ng.jsonl) | Không tự nâng cấp lên `Tier A` nếu chưa có thêm nguồn `Tier A` |
| **Nguồn có rào cản (Chưa trích)** (`Tier D`) | `tudien.vov.gov.vn` (yêu cầu đăng nhập), `SIL LCDD_17` (`HTTP 403`), `smith1975velar.pdf` & `smith1973eastern.pdf` (`HTTP 404`), `cadong_vista_650.pdf` (lỗi mạng), StarLing `nobet` (`0` bản ghi HTML trả về) | `0` mục đưa vào kho | Công bố minh bạch trạng thái | [tudien.vov.gov.vn](https://tudien.vov.gov.vn/) | Tuyệt đối không vượt rào xác thực; giáo viên tự tra bổ sung thủ công nếu có tài khoản nội bộ |

---

## 4. Sơ đồ quy trình hợp nhất & kiểm định 7 bước

```mermaid
flowchart TD
    S1["1. Thu thập đa nguồn (VOV4, PDF học thuật, Lexibank, Wiktionary, QĐ 748, Rosetta, Ca Dong)"] --> S2["2. Lọc ngoại ngữ & multimedia (Loại hre/hal/ren/jeh/cua/Hadang & 3 mục clip VOV4)"]
    S2 --> S3["3. Chuẩn hóa Unicode NFC & Phương ngữ (caron -> breve; quy đổi DakTo -ng/-m/-n <-> VOV -ă/-ŏ, 'b <-> ƀ)"]
    S3 --> S4["4. Kiểm duyệt & Cách ly P0 (Tách 29 dòng lỗi nghiêm trọng khỏi Từ Điển.xlsx; khôi phục từ câu cụt VXD 2008)"]
    S4 --> S5["5. Hợp nhất chống trùng ẩn (9.203 từ + 485 biến thể + 24 từ gióng + 6.252 câu + 4.023 IPA + 885 địa phương)"]
    S5 --> S6["6. Gióng 3 luồng & Ngữ pháp v3.0 (901 gợi ý cụm VOV, 212 câu song ngữ VOV, 1.755 KWIC & 4.000 câu văn phong)"]
    S6 --> S7["7. Xuất XLSX 9 sheet + 7 sheet & Kiểm định 4 tầng (XML/NFC, Vitest, Mẫu phân tầng, Hội đồng giáo viên)"]
```

---

## 5. Phương thức kiểm tra quy trình 4 tầng dành cho Giáo viên & Kỹ thuật viên

Để bảo đảm quy trình hợp nhất và kiểm duyệt hoàn toàn **minh bạch, kiểm chứng được và không ảo giác số liệu**, giáo viên và kỹ thuật viên tổ bộ môn thực hiện kiểm tra theo **4 tầng độc lập**:

### Tầng 1 — Tự động kiểm tra toàn vẹn tệp Excel, cấu trúc XML & Unicode NFC / LF
Chạy trực tiếp trên Windows PowerShell (dùng thư viện chuẩn `.NET` tích hợp sẵn, không cần cài thêm phần mềm) để xác nhận cả hai tệp Excel mở được chuẩn OOXML, mọi file XML bên trong hợp lệ, đúng **9 sheet** (`tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx`) và **7 sheet** (`kiem-duyet-tu-dien.xlsx`), và `100%` chuỗi dùng chuẩn Unicode NFC:

```powershell
Add-Type -AssemblyName System.IO.Compression.FileSystem
foreach ($path in @('docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx', 'docs/kiem-duyet-tu-dien.xlsx')) {
    $zip = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path $path))
    $xmlCount = 0
    $ssNfc = $true
    $sheets = @()
    foreach ($entry in $zip.Entries) {
        if ($entry.FullName -match '\.xml$' -or $entry.FullName -match '\.rels$') {
            $reader = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
            $content = $reader.ReadToEnd(); $reader.Dispose()
            $doc = New-Object System.Xml.XmlDocument; $doc.LoadXml($content)
            $xmlCount++
            if ($entry.FullName -eq 'xl/sharedStrings.xml') {
                $ssNfc = $content.IsNormalized([System.Text.NormalizationForm]::FormC)
            }
            if ($entry.FullName -eq 'xl/workbook.xml') {
                $sheets = @($doc.workbook.sheets.sheet | ForEach-Object { $_.name })
            }
        }
    }
    $zip.Dispose()
    Write-Output "$path => XML_OK=$xmlCount NFC=$ssNfc Sheets=$($sheets.Count) [$($sheets -join ', ')]"
}
```

### Tầng 2 — Kiểm thử đơn vị tự động chống nhiễu & chống đếm lặp
Chạy lệnh kiểm thử và kiểm tra kiểu tĩnh để tái xác minh các quy tắc bảo vệ dữ liệu (tất cả bài test kiểm tra trực tiếp lên tệp Excel vừa tạo):

```powershell
npx vitest run tests/unit/dictionary-merge.test.ts tests/unit/dictionary-audit.test.ts
npx tsc --noEmit
npx tsc -p tsconfig.node.json --noEmit
```

Những điều bộ test tự động chứng minh:
- `0` ký tự caron gõ sai `[ěǒǎǐǔ]` còn sót trong `Tu_Vung_Viet_Xo_Dang` và Sheet 8 `Tu_Don_Moi_Giong_Tu_VOV4_KWIC`.
- `0` ghi chú lỗi sách (`lỗi sách`, `in đè lên`) hay câu cắt cụt `...` lọt vào kho từ vựng & `6.252` câu song ngữ (`29` mục P0 bị cách ly hoàn toàn).
- `0` từ cắt ghép sai/vay mượn rỗng (`ti`, `viên`, `ràng`, `cẩn`, `khe`) lọt vào nhóm từ đơn thăng hạng, và **`>= 400`** biến thể VOV4 chính xác từ `VXD2008` được liên kết tự động.
- `0` ngôn ngữ ngoại lai (`Hadang`, `Jeh`, `Hrê`...) lọt vào sheet `Tu_Vung_Hoc_Thuat_IPA_DongVat` hay `Tu_Vung_Nhom_Dia_Phuong_Xo_Dang`.
- `0` boilerplate chân trang web VOV4 (`19A Lê Duẩn`, `ngế chêh hlá`) lọt vào `4.000` câu báo chí tinh tuyển.
- Khóa `Copy of Sheet1` trùng `VXD2008` luôn giữ `So_Cum_Nguon_Doc_Lap = 1` nếu không có nguồn độc lập thứ hai.

### Tầng 3 — Rút mẫu kiểm tra xác suất phân tầng (Stratified QA Sampling)
Giáo viên hoặc người thẩm định chạy lệnh 1 dòng dưới đây để hệ thống **rút ngẫu nhiên phân tầng** trực tiếp từ tệp [tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx](tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx) (`15` mục từ Việt–Xơ Đăng rải đều A–Z, `10` câu song ngữ, `10` cụm VOV4 kèm gợi ý nghĩa & URL, `10` từ đơn KWIC kèm ngữ cảnh, `8` mục nhánh địa phương), sau đó đối chiếu thủ công từng dòng mẫu với trang sách gốc (`VXD 2008`, `SED 1976`) hoặc bấm thẳng vào liên kết bài báo VOV4:

```powershell
node --input-type=module -e "import { readXlsxWorkbook } from './scripts/dictionary-audit/xlsx-reader.mjs'; const wb = readXlsxWorkbook('docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx'); const sample = (name, k) => { const r = (wb.sheets.get(name) || []).slice(1); const step = Math.max(1, Math.floor(r.length / k)); return r.filter((_, i) => i % step === 0).slice(0, k); }; console.log({ vocab: sample('Tu_Vung_Viet_Xo_Dang', 15).map(x => [x[0], x[1], x[2], x[4], x[12], x[13]]), sentences: sample('Kho_Cau_Mau_Song_Ngu', 10).map(x => [x[0], x[1], x[2], x[6]]), phrases: sample('Cum_Tu_Va_Thuat_Ngu_VOV4', 10).map(x => [x[0], x[1], x[4], x[10]]), kwic: sample('Tu_Don_Moi_Giong_Tu_VOV4_KWIC', 10).map(x => [x[0], x[1], x[2], x[3], x[10], x[12]]), subgroups: sample('Tu_Vung_Nhom_Dia_Phuong_Xo_Dang', 8).map(x => [x[0], x[1], x[3], x[4], x[7]]) });"
```

### Tầng 4 — Quy trình nghiệm thu 4 vòng cho Hội đồng giáo viên bản ngữ Xơ Đăng

1. **Vòng 1 — Xử lý dứt điểm `P0` trên tệp cũ (`Từ Điển.xlsx`):** Mở [kiem-duyet-tu-dien.xlsx](kiem-duyet-tu-dien.xlsx), lọc `Uu_Tien_Giao_Vien_Duyet = P0` (tô vàng nhạt). Sửa `Tu_Dien!A1`, dòng `2` (`26`), dòng `1002` (*Củi*), dòng `1070` (*Bảng*), câu hỏi `Data_Tracnghiem` dòng `9` (*Hôm nay* → `Hai kố`), khôi phục `14` câu hỏi mất tích ở `Game` khối 3 và dịch lại các mục `VI=XD` / mất dấu.
2. **Vòng 2 — Thẩm định `P1` & Chốt quy chuẩn chính tả vùng miền:** Dùng cột **Chuẩn DakTo (`-ng/-m/-n`, `'b`)** hay **Biến thể Tu Mơ Rông/VOV4 (`-ă/-ŏ`, `ƀ`)** trong Sheet 2 của kho hợp nhất (đã liên kết sẵn **`485`** biến thể VOV4 tương ứng); thống nhất hệ đếm Thứ (`hai môi` truyền thống Kon Tum hay `hai péa` theo tiếng Việt), loại bỏ tiền tố `Kuê̆` khỏi các câu trắc nghiệm/trò chơi động vật (thay bằng loại từ chuẩn `to` hoặc danh từ trần), và xáo trộn vị trí đáp án `A/B/C/D` khỏi thiên lệch 100% cột `A`.
3. **Vòng 3 — Duyệt nhóm `P2` & Chốt nghĩa từ đơn mới tại Sheet 8 KWIC:** Nhóm giáo viên bản ngữ rà soát các mục `P2` (`541` mục trong `Tu_Dien`) kết hợp Sheet 5 (`Cum_Tu_Va_Thuat_Ngu_VOV4` kèm cột `Goi_Y_Nghia_Viet_Giong_VOV`) và mở thẳng Sheet 8 **`Tu_Don_Moi_Giong_Tu_VOV4_KWIC`**, lọc `Uu_Tien_Duyet = P1_RAT_PHO_BIEN` (`387` từ phổ biến nhất trên báo VOV4), đọc `3` câu trích KWIC và điền nghĩa chuẩn vào cột cuối **`O_Giao_Vien_Chot_Nghia`** để nạp thêm vào vòng hợp nhất kế tiếp.
4. **Vòng 4 — Phê duyệt chuẩn giảng dạy theo khung `QĐ 748/QĐ-UBND`:** Khi tỷ lệ `P0 = 0` và hội đồng ký biên bản thống nhất bộ quy ước chính tả (đặc biệt phần `Tơ Đrá / Ca Dong / Mơ Nâm` ở Sheet 4 nếu dạy tại Nam Trà My, Sơn Tây, Kon Plông, Đăk Hà hay Đăk Tô), ban hành kho từ vựng [tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx](tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx) làm tài liệu giảng dạy chính thức kèm tài liệu ngữ pháp [ngu-phap-tieng-xo-dang.md](ngu-phap-tieng-xo-dang.md).
