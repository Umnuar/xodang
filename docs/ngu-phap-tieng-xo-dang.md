# Ngữ Pháp Tiếng Xơ Đăng (Phiên Bản 4.0 — Kho Full VOV4 42.013 Bài & Phân Tích Lịch Đại 12 Năm)

**Phiên bản:** `v4.0` — *Bước nhảy quy mô từ `v3.0` (`1.920` bài VOV4 · `22.772` đơn vị câu/mục · `431.953` lượt từ) lên kho đầy đủ **`42.013` bài thuần Xơ Đăng trên VOV4** trải **12 năm liên tục `2015–2026`** với **`331.777` câu** và **`11.613.327` lượt từ**, hợp nhất cùng `VXD 2008`, `SED 1976`, workbook `Từ Điển.xlsx` thành tổng cộng **`343.449` đơn vị câu/mục · `11.656.433` lượt từ** (`grammar_v4_stats.json`, phiên bản phân tích `4.0`, thời điểm phân tích `2026-12-16T14:11:54Z`) — **gấp khoảng 27 lần lượng từ của v3.0**. Nền tảng học thuật của `v3.0` được giữ nguyên vẹn: `PL-B50` (Smith 1979), `MKS 3` (Smith 1969), `MKS 4` (Smith & Cohen 1973), `MKS 5` (Smith 1976), `VXD 2008`, `SED 1976`, Chinh & Dịu (2017), `QĐ 748/QĐ-UBND` (2023).*

**Nguồn dữ liệu thực chứng duy nhất của v4.0:** `grammar_v4_stats.json` (72 chỉ số ngữ pháp · 9 chuyên mục · phân tích phụ tố · trung tố `-ơn-` · chính tả 6 kho · so sánh 2 văn phong 18 chỉ số · ma trận động từ chuỗi · lịch đại 12 năm · thống kê độ dài câu · 24 khuôn thuật ngữ) cùng `vov4-full-summary.json` (độ phủ từ vựng) và `vov4-kwic-candidates.json` (thống kê ứng viên từ mới), cả ba lưu tại `data-cache/vov4-full/analysis/` — **kho 42k bài hiện lưu độc lập tại `data-cache/vov4-full/` (chưa ghi đè dữ liệu web/DB của ứng dụng)**.

**Bảng dữ liệu hợp nhất đi kèm:** [tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx](tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx) (9 sheet) · **Báo cáo kiểm duyệt cho giáo viên (`v2.1`):** [bao-cao-kiem-duyet-cho-giao-vien.md](bao-cao-kiem-duyet-cho-giao-vien.md)

---

## 0. Tổng quan kho ngữ liệu phân tích ngữ pháp `v4.0` (`343.449` đơn vị · `11.656.433` từ)

### 0.1. Bảng nguồn đa tầng

| Nguồn ngữ liệu | Loại hình & Phương ngữ | Quy mô thống kê trực tiếp (`grammar_v4_stats.json`) | Ghi chú |
| :--- | :--- | :--- | :--- |
| **VOV4 Tiếng Xơ Đăng — kho full 42.013 bài** | `9` chuyên mục thuần văn bản, kịch truyền thanh & văn nghệ dân gian Xơ Đăng, **12 năm liên tục 2015–2026** (`0` lỗi tải, `0` lỗi HTML entity/IME sót) | **`42.013`** bài · **`331.777`** câu · **`11.613.327`** từ (`11.861.075` token sau chuẩn hóa) · **`8.372`** bài có audio (`19,93%`) | Kho lưu tại `data-cache/vov4-full/`, khai khoáng streaming (`373,9` bài/giây, RSS `652,51` MB) |
| **Từ Điển Việt – Xơ Đăng** (Lê Đông & Tạ Văn Thông, 2008) | Chuẩn Kon Tum / DakTo (`-ng, -m, -n`), kèm số trang & ví dụ câu | `4.058` câu ví dụ · `16.647` từ | Cột chuẩn Đăk Tô trong workbook |
| **Sedang Language Lessons** (Kenneth D. Smith, SIL 1967/1976) | Hội thoại nền Tu Mơ Rông + bảng đối âm Đăk Tô | `302` câu hội thoại (Bài 1–62) · `1.938` từ · `16` cặp đối chiếu thổ ngữ | Đã tách trang PDF 26 tiếng Jeh |
| **Workbook Ứng dụng (`Từ Điển.xlsx`)** | `Tu_Dien` (`1.261` mục / `9.751` từ), `Copy of Sheet1` (`5.038` / `12.108`), `Data.Củ` (`1.013` / `2.662`) | `7.312` dòng · `24.521` từ | Đã cách ly `29` dòng P0 khi gộp |
| **Chuyên khảo học thuật bổ sung** | `PL-B50` (1979), `MKS 3/4/5`, Chinh & Dịu 2017 (`56` mẫu hỏi), `QĐ 748/2023` (`21` cặp Phụ lục 3) | `4.023` mục bảng IPA/Động vật + `885` mục nhánh địa phương (`tdr/kxy/moo`) | Giữ nguyên từ v3.0 |

### 0.2. Phân bổ đủ 9 chuyên mục VOV4 (`42.013` bài) kèm audio, độ dài câu

| Chuyên mục VOV4 | Nhóm văn phong | Số bài | Bài có Audio | Số câu | Lượt từ | TB từ/câu | p50 | p90 |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Thời sự – Xã hội (`todroang-neo-ai-pole-pola-thoi-su-xa-hoi`) | Thời sự | `26.643` | `721` | `189.501` | `7.095.103` | `38,27` | `35` | `71` |
| Chính sách & Cuộc sống (`troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song`) | Thời sự | `2.491` | `416` | `33.418` | `1.255.675` | `38,43` | `34` | `70` |
| Văn hóa (`mohno-tua-lem-tro-van-hoa`) | Dân gian | `3.998` | `1.650` | `29.890` | `827.877` | `28,23` | `25` | `56` |
| Phát thanh (`topui-ing-rojiu-phat-thanh`) | Thời sự | `4.389` | `4.093` | `5.840` | `132.404` | `24,27` | `12` | `110` |
| Nhà nông (`pei-chiak-nha-nong`) | Thời sự | `1.585` | `285` | `28.650` | `916.861` | `32,58` | `29` | `57` |
| Y tế – Sức khỏe (`iva-suc-khoe`) | Thời sự | `1.458` | `275` | `28.028` | `858.300` | `31,02` | `27` | `56` |
| Nông thôn mới (`thon-pole-neo-nong-thon-moi`) | Thời sự | `723` | `246` | `15.023` | `494.237` | `33,45` | `30` | `59` |
| Sân khấu truyền thanh (`pro-poro-san-khau-truyen-thanh`) | Dân gian | `356` | `338` | `770` | `18.412` | `24,46` | `17` | `44` |
| Văn nghệ dân gian *Hơ'muăn* (`cheh-xo-ing-pole-pola-van-nghe-dan-gian`) | Dân gian | `370` | `348` | `657` | `14.458` | `23,35` | `19` | `47` |
| **Tổng cộng `9` chuyên mục** | 2 nhóm | **`42.013`** | **`8.372` (`19,93%`)** | **`331.777`** | **`11.613.327`** | **`35,75`** | `32` | `67` |

**Đối chiếu độ dài câu giữa 4 kho:** VOV4 **`35,75` từ/câu trung bình (p50 = `32`, p90 = `67`, max = `304`)** vs `SED 1976` hội thoại **`6,42` (p50 = `6`)** vs `VXD 2008` ví dụ từ điển **`4,10` (p50 = `4`, max = `21`)** vs workbook `Từ Điển.xlsx` **`3,35` (p50 = `2`, max = `33`)**. Khoảng cách gần 6 lần này khẳng định vai trò bổ trợ nhau: từ điển dạy *từ*, hội thoại dạy *khẩu hình*, báo chí dạy *cú pháp văn viết trọn câu*.

---

## 1. Âm vị học, Thanh chất 4 phẩm chất & Quy luật biến âm phương ngữ

Dựa theo *Sedang Grammar* (`PL-B50`, Chương 4–5) và `QĐ 03/QĐ-UB` (28/10/1981) — giữ nguyên toàn bộ nền tảng v3.0:

1. **Cấu trúc âm tiết tối đa `(C₁)ơ - C₂(C₃)V(C₄)`** (tối đa **2 âm tiết**, gồm tiền âm tiết lướt không trọng âm và âm tiết chính; *Smith 1969* khẳng định không gắn tiền tố lên từ đã có 2 âm tiết để tạo từ 3 âm tiết, ngoại trừ tiền tố tình thái `lơ-`).
   - Tỷ lệ tiền âm tiết cơ sở trong `PL-B50` Ch. 4: `kơ-` (`23%`), `tơ-` (`19%`), `rơ-` (`14%`), `hơ-` (`13%`), `pơ-` (`11%`), `mơ-` (`7%`), `lơ-` (`3%`), `i-` (`2%`), `a-` (`2%`).
   - Trên kho full `42.013` bài VOV4 (`11,86` triệu token), tiền âm tiết/phái sinh chiếm trị số tuyệt đối: **`tơ-`** (`1.094` loại từ / `816.177` lượt), **`pơ-`** (`520` loại / `519.402` lượt), **`kơ-`** (`829` loại / `269.585` lượt), **`mơ-`** (`502` loại / `309.016` lượt), **`rơ-`** (`577` loại / `184.886` lượt), **`hơ-`** (`319` loại / `104.805` lượt) — chi tiết tại Chương 8.
2. **Hệ thống `55` âm vị & 4 phẩm chất thanh chất nguyên âm (`Register × Nasalization`)**:
   - Gồm `7` nguyên âm đơn (`i, e, ê, a, o, ô, u` kèm `ơ/ư`) và `9` nguyên âm đôi trượt (`ia, ua, ea, oa, iô, uô, êô, ie, ôe`).
   - Đối lập **4 thanh chất**: (i) **Thường** (*clear*: `a`), (ii) **Hầu âm hóa / nghẽn thanh hầu** (*laryngealised*: `á`), (iii) **Mũi hóa** (*nasal*: `à`), (iv) **Hầu mũi hóa** (*nasolaryngealised*: `ã`).
   - Nguyên âm thanh thường `clear` và mũi `nasal` không kết hợp với phụ âm cuối tắc `-p, -t, -k, -h, -ih`; vần kết tắc chỉ đi với thanh hầu âm hóa (`á`, `ắ`...). Đối lập **Hầu âm hóa (TR) ↔ Thường (LR)** còn biểu trưng kích thước trong từ miêu tả (*PL-B50 Ch. 11*): `khei` (to) ↔ `kléi` (nhỏ), `rơmon` (to) ↔ `rơmón` (nhỏ).
3. **17 phương ngữ & 4 vùng biến âm *Denasolaryngealisation* (`PL-B50` Ch. 5; `MKS 4:53–62`)**:
   - Chuẩn **Kon Tum / DakTo (VXD 2008)** bảo lưu phụ âm mũi cuối `-ng, -m, -n` (`máng, kóng, hiáng, 'báng, tơdróang, kuán, pún`), trong khi **Tu Mơ Rông / VOV4** hoàn tất quá trình rụng mũi (`VN -> V́N -> V́·(N) -> Vq`) tạo nguyên âm ngắn tắc thanh hầu ghi bằng dấu trăng `-˘` hoặc nguyên âm trượt (`mă, kŏ, hiăng/hiă, 'bă/ƀă, tơdroăng/tơdroă, kuăn/kuĕ, pŭn/puĭ`).
   - Nhánh địa phương gần gồm **Tơ Đrá (`tdr` — Didrá/Mơdra)** có cả đối lập thanh chất nguyên âm kèm vần mũi/tắc biến đổi (*MKS 4:143–184*), **Ca Dong (`kxy`)** và **Mơ Nâm (`moo`)** được tách riêng, không gộp vào chuẩn chính Xơ Đăng.

### Thống kê phân bố chính tả thực tế giữa 6 kho (`orthographyByCorpus`, cập nhật kho full `42.013` bài)

| Kho ngữ liệu | Đơn vị đo | Dạng DakTo (`hiáng/máng/'báng/tơdróang/kuán/pún`) | Dạng TMR/VOV (`hiăng/mă/kŏ/ƀă/tơdroăng/mâu/châ/vâ`) | Tiền thanh hầu `ƀ` | `'b` | Lỗi caron `ěǒǎǐǔ` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **VOV4 kho full (`331.777` câu)** | câu | `8` | **`804.019`** | **`324.543`** | `593` | `125` |
| **Tu_Dien (`1.261` mục)** | dòng | `30` | `56` | `0` | `108` | **`42`** |
| **Copy of Sheet1 (`5.038` dòng)** | dòng | `296` | `0` | `0` | `88` | `1` |
| **Data.Củ (`1.013` dòng)** | dòng | `50` | `0` | `0` | `24` | `0` |
| **VXD 2008 (`4.058` ví dụ)** | dòng | **`496`** | `0` | `0` | `216` | `0` |
| **SED 1976 (`302` câu)** | dòng | `49` | `1` | `0` | `14` | `0` |

> [!IMPORTANT]
> Trên kho full `42.013` bài, quy ước VOV4 hiện đại đã **thống trị tuyệt đối**: dạng breve/tắc thanh hầu TMR-VOV `804.019` xuất hiện so với chỉ `8` dạng Đăk Tô sót; `ƀ` (U+0180) `324.543` lượt so với `'b` `593` lượt — tỷ lệ **547 : 1**, khẳng định báo chí đương đại chọn hẳn ký tự đơn Unicode. Lỗi caron còn sót giảm còn `125` lượt trên toàn kho (`0,04%` câu) — đây là các hiện trạng bản in/tệp gốc, đã được chuẩn hóa ở các cột chuẩn của workbook hợp nhất.

---

## 2. Đại từ nhân xưng (3 số × Gộp/Trừ), Đại từ thân tộc & Hồi chiếu diễn ngôn (`xêh`, `gá`, `dêi`)

Tiếng Xơ Đăng phân biệt **3 số (Ít – Đôi – Nhiều)** và **Gộp người nghe (`+Hearer`) / Trừ người nghe (`-Hearer`)** (*Smith 1969, MKS 3:115–121*; *Smith 1976, MKS 5:165–178*). Tần suất dưới đây đo trên kho hợp nhất 4 nguồn (`VOV4` full / `TĐ` / `VXD` / `SED`):

| Ngôi | Số ít (1) | Số đôi (2) | Số nhiều (≥3) | Tần suất tổng (`VOV4` / `TĐ` / `VXD` / `SED`) | Dẫn chứng xác thực |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **1 trừ** | `á` (`áu`) — **`14.179`** (`13.790`/`89`/`163`/`137`) | `má` — **`36.035`** (`36.014`/`11`/`6`/`4`) | `ngin` / `ngiên` / `ngian` — **`9.274`** (`9.250`/`7`/`10`/`7`) | Cộng `59.054` (VOV4) | *"Troh nôkố á púi vâ má môi cho tơbleăng túa lĕm tro dêi kuăn ngo tơná."* (VOV4 — bài "Rak cheăng teăn hmôu jiâ a pơlê pơla dêi Dak Lak"); *"Á kố hla mơ-éa a hơdrối o ám pa."* (TĐ, dòng 739) |
| **1 gộp** | — | `pá` — **`16.352`** (`16.234`/`53`/`51`/`14`) | `pin` / `piên` / `pian` — **`13.217`** (`13.176`/`22`/`10`/`9`) | Cộng `29.410` (VOV4) | *"Pin lám Tea Tau."* (SED 1976 B12); *"rơpŏng pá puât..."* (VOV4) |
| **2** | `eh` (`êh`) — **`429`** (`270`/`23`/`66`/`70`) | `pó` — **`6.334`** (`6.174`/`59`/`87`/`14`) | `pó` (trùng) | Cộng `6.444` (VOV4) | *"eh ối pơlê lai?"* (TĐ); *"Mê êh kơ-êng tăng A Nâng ai tơdroăng klâi há?"* (VOV4 Kịch truyền thanh) |
| **3** | `gá` — **`8.607`** (`8.263`/`80`/`200`/`64`) | `préi` / `prếi` — **`966`** (`945`/`6`/`13`/`2`) | `vai` / `vâi` — **`46.709`** (`46.495`/`102`/`103`/`9`) | Cộng `55.703` (VOV4) | *"Nâ Diện tối, prếi mâi gá xo dêi rơpó..."* (VOV4) |

> [!NOTE]
> `eh / êh` trên kho full chỉ `270` lượt VOV4 (so với `má` `36.014`, `vâi` `46.495`) — gần như toàn bộ nằm trong trích dẫn lời thoại trực tiếp của *Sân khấu truyền thanh* và *Hơ'muăn*. Quy tắc văn phong giữ nguyên giá trị: tin tức dùng ngôi 3 / ngôi 1 gộp (`pin/ngin/pá`), khẩu ngữ hội thoại dùng `eh/á` — số liệu v4.0 càng khẳng định quy luật này rõ hơn (v3.0 đo `22` lượt trên 1.920 bài; v4.0 đo `270` trên 42.013 bài, mật độ vẫn cực thấp).

### Quy luật hồi chiếu nâng cao (`Smith 1976, MKS 5:165–178` & VOV4 full)

1. **6 vai trò cú pháp của `gá`** (giữ nguyên v3.0): chủ ngữ, tân ngữ trực tiếp, tân ngữ gián tiếp, sở hữu sau danh từ, tân ngữ giới từ, và **chủ ngữ lặp chủ đề (*Topic Resumption*)**: *"Ngo Éang gá a kố."* (`MKS 5:169`).
2. **Đồng sở chỉ / tự thân `xeh / xêh` (`5.224` lượt: `5.159` VOV4, `44` TĐ, `20` VXD, `1` SED)**: đứng sau động từ chỉ tác động phản thân (*"pleăng xêh tơnêi"* — VOV4).
3. **Giới từ sở hữu trang trọng `dêi` (`141.213` lượt — `141.003` VOV4, `90` TĐ, `120` VXD, `0` SED)**: từ v3.0 đo `4.653` lượt, kho full nâng lên **`141.003`** lượt VOV4 — **một trong những hình vị tần suất cao nhất toàn kho** (≈ `12,1` lượt/1.000 từ), xác nhận vai trò đánh dấu ranh giới cụm sở hữu dài trong văn báo chí (*"tơdroăng cheăng pêi ƀă hnoăng cheăng pêi ki nhên dêi tơrêm ngế kăn"*).
4. **Đại từ tương hỗ `dêi pó / dêi rơpó` (`8.708` lượt: `8.568` VOV4, `50` TĐ, `90` VXD)**: *"pơtối dêi rơpó"*.
5. **Đại từ gộp thân tộc `má + N` (`MKS 5:176`) & quy tắc cộng vector 4 bit (`MKS 3:115–121`)**: `má o` (em và tôi), `má nhóng` (anh/em rể và tôi); phép hợp ngôi `S₁ + S₂` trong động từ tương hỗ `tơ-V` (`Á + eh -> pá`, `Á + gá -> má`, `Gá + gá -> prếi`, `Pá + gá -> pian/piên`, `Má + vai -> ngian/ngiên`).

---

## 3. Cụm danh từ (`NP`), Danh hóa (`tơdroăng / túa / kế`), Lượng từ & Hệ phân loại động vật (`MKS 5`)

Cấu trúc cụm danh từ mở rộng (`NP`, *PL-B50 Chart 7.1* & VOV4) — giữ nguyên v3.0:
`[Lượng từ (mâu/tâi tâng/rêm)] + [Số từ + (Loại từ)] + Danh từ trung tâm (N) + [Tính từ / Định ngữ] + [Sở hữu (N hoặc dêi + N)] + [Mệnh đề quan hệ (ki + VP)] + [(ki) + Chỉ định (kố / me / tá)]`

1. **Từ quan hệ / xác định `ki` (`258.471` lượt: `258.261` VOV4, `154` TĐ, `36` VXD, `20` SED)**: hình vị tần suất cao nhất toàn bộ hệ thống (~`22,2` lượt/1.000 từ), liên kết mệnh đề quan hệ sau danh từ (`ngế ki rak khôi túa lĕm tro`) và tạo số thứ tự (`ki má môi`).
2. **Ba hình vị danh hóa cú pháp nòng cốt (`MKS 3:122–123` & VOV4 full)**:
   - **`tơdroăng / tơdróang / tơdroă` (`226.314` lượt — `225.823` VOV4)**: danh hóa hành động, sự kiện, chương trình — hình vị danh hóa thông dụng nhất (`19,4` lượt/1.000 từ) (*"tơdroăng pơkâ"*, *"tơdroăng rêh ối"*).
   - **`túa` (`33.173` lượt — `33.145` VOV4)**: danh hóa phương thức, mô hình, quy tắc, nơi chốn (*"túa lĕm tro"*, *"rêm ngế pêi môi túa"*).
   - **`kế` (`21.836` lượt — `21.739` VOV4)**: danh hóa vật thể, công cụ (*"kế kâ"*, *"kế tơmeăm"*).
3. **Lượng từ số nhiều & phân phối**:
   - **`mâu / mau`** (`212.173` lượt — `212.087` VOV4): các/những — lượng từ thông dụng nhất.
   - **`khu`** (`106.383` lượt — `106.240` VOV4): nhóm/đoàn/ban ngành/họ loài (`khu xiâm`, `khu pêi chiâk deăng`).
   - **`rêm / tơrêm / rem`** (`21.583` lượt — `21.555` VOV4): mỗi/từng (*"rêm hơnăm"*, *"tơrêm ngế"*).
   - **`tâi tâng / tai tang / túm`** (`17.587` lượt — `17.525` VOV4): tất cả (*"tâi tâng kơvâ cheăng"*).
4. **Phân loại động vật dân gian (`MKS 5:179–194`, `537` mục)** — giữ nguyên v3.0: vật nuôi `khu kuán kố pian pấn: monấn`; thú rừng 4 chân `hodrôang aí pún to chêang`; chim 2 chân có cánh `hodrôang aí pếa to chêang, aí moná hã`; côn trùng 6 chân `hodrôang aí 6 to chêang`; sâu bọ nhiều chân `hodrôang aí hen to chêang`; họ rắn `khu pah`; thủy sinh `khu pa têa`; loài hang đất `khu ối tung tonêi`. Loại từ đếm động vật chuẩn là **`to`** (`pơtám to kơpô`), không phải `Kuê̆` như sai sót trong `Data_Tracnghiem` của app cũ.
5. **Cảnh báo xung đột hệ đếm Thứ trong tuần** (giữ nguyên v3.0): Kon Tum truyền thống (*VXD 2008 tr. 537*) tính từ ngày làm việc thứ nhất (*Thứ Hai = `hai môi`*), hệ học đường mới dịch theo số thứ tự tiếng Việt (`Thứ Hai = Hai péa`). Giáo viên cần quy ước thống nhất theo địa phương; **`Hai hnah` luôn là Hôm qua**, **`Hai kố` luôn là Hôm nay**.

---

## 4. Cụm động từ (`VP`), Hệ từ (`Ø / xê / chiâng / ối / cho`), Thì–Thể–Tình thái & Bị động (`châ / tro`)

Công thức chuẩn (*PL-B50 Figure 9.1*):
`pvAdv + vPt (Phủ định/tồn tại) + pVb(-pVb) (Tình thái/TAM) + (Vb-)Vb-Vb (Động từ chuỗi) + [NP] + [i + KQ]`

- **4 kiểu vị ngữ đẳng thức** (giữ nguyên v3.0): (1) `Eq1 Ø` lược hệ từ (*Inai á Duáng*), (2) `Eq2 xê` trong câu phủ định/nghi vấn (`5.294` lượt tổng, `5.288` VOV4: *Ôh ti xê to...*), (3) `Eq3 chiang / chiâng` trở thành, (4) `Eq4 ối` ở tại/còn lại. Hệ từ khẳng định trang trọng **`cho`** (`69.389` lượt: `69.186` VOV4) thống trị văn định nghĩa/chỉ định trên báo chí (*"mâu rôh mơđah tiah mê **cho** rôh vâ tơbleăng..."* — VOV4, bài "Túa lĕm tro tiô khôi hmâ vâi krâ nah a Dak Lak").

### Thống kê tần suất Thì – Thể – Tình thái & Bị động toàn kho (`343.449` đơn vị)

| Chức năng | Hình vị chuẩn & Biến thể | Tổng (`VOV4` / `TĐ` / `VXD` / `SED`) | Quy tắc sử dụng & Ghi nhận đặc thù |
| :--- | :--- | :---: | :--- |
| **Muốn / Sắp / Để** | `va / vâ` | **`119.680`** (`119.415`/`132`/`103`/`30`) | Kiêm tiền động từ *"muốn/sắp"* lẫn liên từ mục đích *"để"*; hình vị TAM tần suất cao nhất |
| **Đã / Hoàn thành** | `hiáng / híêng / hiăng / hiă` | **`92.613`** (`92.474`/`54`/`61`/`24`) | VOV4 nhất quán viết `hiăng` trước động từ |
| **Đạt được / Bị động hưởng lợi** | **`châ / cha`** | **`88.963`** (`88.840`/`68`/`51`/`4`) | Năng sản bậc nhất diễn đạt bị động trung tính/tích cực (*"được"*): *"Tơdroăng kố châ mơ'no tơdrêng..."* |
| **Hệ từ định danh trang trọng** | **`cho`** | **`69.389`** (`69.186`/`167`/`34`/`2`) | Văn định nghĩa/chỉ định báo chí (*"mâu rôh mơđah tiah mê cho rôh vâ..."*) |
| **Vừa mới / Nữa** | `neố / nếu / nếo` | **`48.587`** (`48.464`/`72`/`37`/`14`) | Tiền vị V = *"vừa mới"* (*nếo tơbleăng*); cuối câu = *"thêm/nữa"* |
| **Cũng / Vẫn** | `xun / xuân / hơnun` | **`43.152`** (`43.099`/`18`/`29`/`6`) | VOV4 viết **`xuân`** sau chủ ngữ |
| **Phải / Cần** | `athế / thế` | **`39.367`** (`39.286`/`32`/`47`/`2`) | VOV4 hay dùng dạng rút **`thế`** (*pơkâ thế tơrŭm krá chêh*) |
| **Bị động chịu tác động / Cần** | **`tro`** | **`50.323`** (`50.077`/`125`/`116`/`5`) | Chịu tác động bất lợi (*tro pơreăng*, *tro têa mơhiu*) hoặc đúng chuẩn (*túa lĕm tro*) |
| **Xong / Sau đó** | `klei / klêi` | **`23.445`** (`23.391`/`21`/`21`/`12`) | Trước/sau V (*chêh pro klêi hồ sơ*); `klêi kơ 'nâi` = *"sau đó"* |
| **Tương lai** | `kô` | **`27.242`** (`27.205`/`18`/`14`/`5`) | Đánh dấu kế hoạch/dự báo tương lai (*kô po a 20 chôu*) |
| **Có thể / Trở thành** | `chiêng / chiang / chiâng` | **`22.079`** (`21.933`/`85`/`59`/`2`) | Chính tả VOV4 viết nhất quán **`chiâng`** (`chiâng tơ'lêi`, `ôh tá chiâng`) |
| **Tiếp diễn / tiếp tục** | **`pơtối`** | **`19.143`** (`19.125`/`8`/`10`/`0`) | Mới bổ sung đo riêng ở v4.0: tiền tố `pơ-` + `tối`, khẳng định tính liên tục (*"pơtối châ 'nâi 39 ngế tâ COVID-19"* — VOV4 Gia Lai) |
| **Đang diễn tiến** | `dế` | **`19.057`** (`18.868`/`141`/`45`/`3`) | Đứng ngay trước động từ/câu tiến triển (*dế rế hía rế rak*) |
| **Có thể / được** | `khoh` | **`2.227`** (`2.222`/`1`/`3`/`1`) | `khoh` sống mạnh trên VOV4 (*rah xo khoh tah*) |
| **Đủ sức / dám** | `páng` | **`11`** (`0`/`3`/`4`/`4`) | `páng` bảo lưu ở văn bản cổ/từ điển (*"Ôh ta páng to-iến..."* — TĐ); `0` lượt trên VOV4 full |

---

## 5. Phủ định (`ôh tá / ôh ti / xê / bu / cấm đoán`) & Câu nghi vấn (`Chinh & Dịu 2017` + VOV4)

1. **Tần suất các khuôn phủ định (kho full `42.013` bài)**:
   - **`ôh tá / ôh ta`**: **`47.096`** lượt (`46.999` VOV4, `38` TĐ, `40` VXD, `19` SED) — chuẩn thống trị tuyệt đối trên báo chí VOV4.
   - **`ôh ti`**: **`1.882`** lượt (`1.781` VOV4, `42` TĐ, `59` VXD, `0` SED).
   - **Phủ định định danh `(ôh) tá/ti xê`**: **`5.294`** lượt (`5.288` VOV4).
   - **Cấm đoán (`ma ta` / `pôi ta` / `pôu tá`)**: **`3.415`** lượt (`3.333` VOV4, `33` TĐ, `42` VXD, `7` SED): *"pó pôi tá lôi mâu proâ, vâ pó hơniâp ro hriâm..."* (VOV4).
   - **Chưa (`ta hài / ti hai / hai... iêh`)**: `13` lượt trong đối thoại/từ điển; báo chí VOV4 dùng phổ biến tiểu từ phủ nhận tồn tại/hoàn thành **`bu`**.
   - **⭐ Phân tích chuyên sâu tiểu từ `bu` (mới ở v4.0 — `5.188` lượt: `5.186` VOV4, `1` TĐ, `1` VXD, `0` SED)**: `bu` phủ nhận **sự tồn tại / việc chưa đạt được ngưỡng hay mức cụ thể**, khác `ôh tá` phủ định *hành động/khẳng định chung*. VOV4 dùng `bu` điển hình với số liệu, mức độ, tiêu chí: *"Laga, tơtêk cheăng kâ **bu** châ 7,91%"* (không đạt 7,91%), *"iâ tâ hên tâng pơchông ƀă pơkâ 10,02%"*; *"Kuât cho tíu ki tơkŭm dêi pơlê pơla **bu** ối to kơdrêa pló ki li lĕng"* (không có phương tiện nào); *"mơhriêm **bu**-i híu"* (chưa nhớ hết). Khuôn phân biệt sư phạm: `ôh tá + V` (không làm), `bu + châ/ối + số/mức` (chưa đạt/con số chưa tồn tại).
2. **Hệ thống `56` mẫu nghi vấn chuẩn (`Nguyễn Văn Chinh & Y Dịu 2017`) đối chiếu VOV4 full**:
   - **Phân biệt `klai` vs `kilai` (`3.255` lượt: `3.215` VOV4, `11` TĐ, `15` VXD, `14` SED)**: `klai / ki klâi` hỏi cái chưa xác định tập chọn (*Ka kơchai klai?* — Ăn rau gì?); `kilai` hỏi lựa chọn trong tập đã biết (*Ếu kilai ó rơhú ta?* — Áo nào em thích hơn?).
   - **Tiểu từ trọng tâm `há` khi đảo từ hỏi lên đầu câu (`Chinh & Dịu tr. 28`)**: `U lai há pơlê eh?` (Làng anh ở đâu ấy nhỉ?).
   - **Trạng ngữ nghi vấn `ti lai / ti lâi` (`1.929` lượt: `1.906` VOV4, `5` TĐ, `11` VXD, `7` SED)**: đứng đầu câu = *tại sao* (*"Pro ti lâi vâ châ rak vế đi đo idrâp ki tơviah..."* — VOV4); đứng sau vị từ = *thế nào* (*"kơ-êng ti lâi êh 'nâi chiâng trôh vâi tối"* — VOV4).
   - **Các khuôn hỏi khác (tần suất v4.0)**: Có/Không **`(a) hôm`** (`2.427` lượt, `2.367` VOV4: *"ki hôm drêng ôh tá mơnhông po rơdâ"*); Ai **`kơbố`** (`872` lượt, `834` VOV4: *"nôkố kuăn pơlê kơbố xuân ai tơdroăng cheăng tơniăn"*); Bao nhiêu **`to lai / to lâi / tơkéa lai`** (`2.394` lượt, `2.366` VOV4 — đặt sau tính từ hỏi mức độ: *"tung plâ to lâi hâi khế"*); Ở đâu **`u lai / u lâi`** (`83` lượt, `66` VOV4: *"Mâu tơmeăm ki kố nâ tê dêi u lâi?"*); Tuyển chọn **`lo`** (`21.159` lượt, `21.012` VOV4); Tiểu từ tình thái cuối câu hỏi **`hôm cho / hôm 'lo`** (phải không), **`'lo`** (chắc hẳn), **`ẽ`** (à/ư), **`hôu`** (nhé).

---

## 6. Liên kết diễn ngôn, Trạng ngữ thời gian–không gian & Cấu trúc so sánh (MỚI Ở v4.0)

Kho full `42.013` bài cho phép đo lần đầu 12 chỉ số diễn ngôn & so sánh — toàn bộ số liệu từ `grammar_v4_stats.json` kèm dẫn chứng nguyên văn VOV4:

| Chỉ số | Chức năng | Tần suất VOV4 (mật độ /1.000 từ) | Dẫn chứng nguyên văn VOV4 |
| :--- | :--- | :---: | :--- |
| **`tiô`** | Theo / căn cứ theo | **`40.466`** (`3,48`) | *"Vâi rơtăm pơtâp chêng koăng, vâi kơdrâi hbrâ mâu kế kâ **tiô** khôi hmâ vâi krâ."* |
| **`hdrối / nah`** | Quá khứ / trước đây | **`39.129`** (`3,37`) | *"Pơla **hdrối kô nah**, a tíu mơđah tơbleăng um kong pơlê Dak Lak..."* |
| **`drêng / tơdrêng`** | Hóa ra / thực tế là | **`32.283`** (`2,78`) | *"...malối **drêng** troh a pơlê pêi cheăng dêi kuăn mơngế hmâng hơniâp ro hriâm."* |
| **`tâ`** | So sánh hơn | **`35.183`** (`3,03`) | *"mơngế ki rup kơlêa **hmâ hnhâng kơmung ki xâ, kluôp tâ tá** tíu..."* |
| **`môi tiah`** | So sánh tương đồng / như là | **`19.911`** (`1,71`) | *"Rêm rôh prôk **môi tiah** mê pin hlo hên vâi o hơnăm ối nếo rơhêng vâ..."* |
| **`pơchông / tơxâng`** | So sánh đối chiếu | **`5.630`** (`0,48`) | *"tâng vâ **pơchông** ƀă hơnăm 2025..."* |
| **`la ngiâ`** | Hướng tương lai / phía trước | **`7.657`** (`0,66`) | *"Festival têa kơxĭ Khánh Hòa hơnăm **la ngiâ** tiô tối hdrối djâ tơdroăng pơxúa..."* |
| **`malối`** | Nhấn mạnh "đặc biệt là" | **`6.416`** (`0,55`) | *"Rêm rôh prôk môi tiah mê pin hlo hên vâi o hơnăm ối nếo rơhêng vâ ƀă tơdroăng cheăng pêi ton rôh nah, **malối** drêng troh a pơlê..."* |
| **`xua mê`** | Kết luận "vì vậy / do đó" | **`5.967`** (`0,51`) | *"Pôa A Nêm... **xua mê** cheăng tĕn ếo pơtâk chal krâ..."* |
| **`sap ing ... troh`** | Nhất là / đặc biệt kể đến | **`5.043`** (`0,43`) | *"**Sap ing** mâu tơdroăng mơdĭng chal krâ, cheăng 'mêng pro tơnâp kiâ, troh túa lĕm tro..."* |
| **`klêi kơ 'nâi`** | Sau đó / kế tiếp | **`4.306`** (`0,37`) | *"**Klêi** mê, triah on, lơ dâi hât chôu hrái, lơ nhâ khăng vâ plong mot tung trŭm..."* |
| **`pakĭng`** | Bổ sung "ngoài ra / bên cạnh" | **`1.660`** (`0,14`) | *"**Pakĭng** mê, cheăng tĕn ếo pơtâk chal krâ, tĕn pong, tĕn kơtum kơtŏn xuân pơtối..."* |

Ghi chú ngôn ngữ học: 12 chỉ số này là **dấu hiệu phân tầng diễn ngôn văn viết** — nhóm `tiô / hdrối / drêng / malối / sap ing` tạo khung lập luận báo chí (dẫn nguồn → kể thực tế → nhấn mạnh), trong khi `môi tiah / tâ / pơchông` là ba tầng so sánh (tương đồng / hơn kém / đối chiếu chuẩn) mà v3.0 chưa đo riêng. Mật độ tổng cộng ~`18` chỉ số/1.000 từ cho thấy văn báo chí Xơ Đăng mang cấu trúc lập luận phương Tây hóa rõ rệt, khác biệt văn kể truyền thống.

---

## 7. Câu phức & Các cặp liên từ đẳng lập – phụ thuộc trên kho full VOV4

| Cấu trúc / Liên từ | Ý nghĩa tiếng Việt | Tần suất (`VOV4` / Tổng) | Câu dẫn chứng nguyên văn & Nguồn VOV4 |
| :--- | :--- | :---: | :--- |
| **`ôh tá xê to ... mê ối ...`** | Không những ... mà còn ... | **`741`** / `741` | *"**Ôh ta xê to** kế kâ ki kơhiâm dêi kong ngo, **kơlêa ối cho** vâ rak vế mâu túa ki rơkê plĕng dêi vâi krâ..."* (VOV4 — "Kơlêa-kế kâ ki kơhiâm dêi mơngế K'Ho") |
| **`rế ... rế ...`** / **`rế hía rế`** | Càng ... càng ... / Ngày càng | `4.523` / `4.523` (với `rế hía rế` `2.897` VOV4) | *"Ing tơrêm rôh pơtâp, idrâp chêng **rế hía rế** rơ-eăng ro, hmâ achê."* (VOV4 — "Kơdrâi M'Nông rak vế tơdrá chêng pơlê") |
| **`hlối ... hlối ...`** | Vừa ... vừa ... | `441` / `441` | *"Drêng tâng idrâp khía pê hó hói a kong ngo kân rơdâ **hlối** tâng idrâp tơpui tó prôk lăm, pêi cheăng dêi kuăn mơngế..."* (VOV4) |
| **`laga`** | Nhưng / Tuy nhiên | **`6.483`** / `6.483` | *"**Laga** a hên rơpŏng hngêi, hơpiâp on ton nah xuân ối rak ƀă ngôi on..."* (VOV4 — "Ngôi on hơtô mơhúa pơlê xiâm Dak Lak") |
| **`kơnôm (ai)`** | Nhờ vào / Nhờ có | **`3.901`** / `3.901` | *"**Kơnôm** ai kong mêi tro, tôu 'ló, kơnôm xeăng tŏng kum, báu hiăng kân..."* (VOV4 — "Mơngế Jarai rak túa lĕm tro ing Tĭng kâ báu nếo") |
| **`tâng / tang`** | Nếu ... | **`31.695`** / `31.695` | *"**Tâng** pro xôi 'na liăn ngân kô pơxâu phak tro 'na liăn ngân."* (VOV4) |
| **`xúa / xua (kơ)`** | Vì / Bởi vì | **`45.045`** / `45.045` | *"Hdrối mê, khu lêng kring vế hiăng rơtế prôk ƀă kăn pơkuâ cheăm bêng tŏng gum... **xua** kong mêi khía..."* (VOV4) |
| **`me lua / méluâ ... (la ...)`** | Mặc dù / Tuy ... nhưng ... | `42` / `42` | *"**Méluâ** ti mê, mâu tơdroăng ki kơnía git mê hiăng dó vâ hía lôi, pôa K'Brèm hiăng tăng troăng hơlâ vâ rak vế tơdrá rơngê..."* (VOV4 — "K'Brèm-Ngế ki pro nếo rơngê...") |
| **`'báng / 'bă / ƀă`** | Và / Với / Bằng (đa năng) | **`237.700`** / `237.700` | VOV4 dùng **`ƀă`** (`324.543` lượt ký tự `ƀ`); `Tu_Dien` dùng **`'bă`**; VXD 2008 & SED 1976 dùng **`'báng`** |
| **Tiểu từ kết quả `i + Adj/V`** | Làm cho / Để mà | **`40.659`** / `40.659` | *"pêi tâi **i** hiâm tâi mơno tơná"* (VOV4); *"pro i tro"* (`Tu_Dien`) |

---

## 8. Hình thái học phụ tố (`Smith 1969` & `QĐ 748/2023`) — cập nhật kho full

**Bảng 7 tiền tố đo trực tiếp trên `42.013` bài VOV4 (`11.861.075` token):**

| Tiền tố | Chức năng | Số loại từ VOV4 | Tổng lượt VOV4 | Từ tiêu biểu nhất (lượt) |
| :--- | :--- | ---: | ---: | :--- |
| **`tơ-`** | Tương hỗ / danh hóa / tách số đếm | **`1.094`** | **`816.177`** | `tơdroăng` (`225.765`), `tơnêi` (`94.147`), `tơbleăng` (`49.269`) |
| **`pơ-`** | Gây khiến (trước phụ âm vô thanh) | `520` | `519.402` | `pơlê` (`198.435`), `pơkuâ` (`58.108`), `pơkâ` (`57.912`) |
| **`mơ-`** | Gây khiến (trước hữu thanh/nguyên âm) | `502` | `309.016` | `mơjiâng` (`40.034`), `mơnhông` (`31.674`), `mơdêk` (`30.955`) |
| **`kơ-`** | Tiền tố từ mượn / bổ nghĩa | `829` | `269.585` | `kơpong` (`28.754`), `kơxo` (`22.625`), `kơvâ` (`16.996`) |
| **`rơ-`** | Danh hóa sự vật / nơi chốn | `577` | `184.886` | `rơpŏng` (`25.430`), `rơkê` (`18.438`), `rơtế` (`13.177`) |
| **`hơ-`** | Danh hóa thời gian / hiện tượng | `319` | `104.805` | `hơnăm` (`70.226`), `hơdrối`, `hơlong` |
| **`lơ-`** | Tình thái bất lợi (*Undesirable*) | `38` | `578` | `lơgât` (`173`), `lơng` (`162`), `lơtreng` (`147`) |

**Trung tố danh hóa công cụ / kết quả `-ƠN-` (`T55–T58`) — toàn bộ `12` từ kiểm chứng trên `42.013` bài:**

| Dạng trung tố | Lượt tổng | Cùng xuất hiện trong các kho |
| :--- | ---: | :--- |
| **`tơná`** | **`10.096`** | TuDien_Xlsx · VOV4 · VXD2008 |
| **`kơdrum`** | **`5.279`** | TuDien_Xlsx · VOV4 · VXD2008 (giải cụm `*kơnrum -> kơdrum`) |
| `kơnêa` | `28` | VOV4 (chuyển `dơn- -> kơn-`) |
| `kơnang` | `10` | TuDien_Xlsx · VXD2008 |
| `kơnep` | `7` | TuDien_Xlsx · VOV4 · VXD2008 |
| `tơnap` | `7` | TuDien_Xlsx · VXD2008 |
| `hơnóang` | `7` | TuDien_Xlsx · VXD2008 (chuyển `xơn- -> hơn-`) |
| `tơnok` | `2` | TuDien_Xlsx · VXD2008 |
| `kơnea` | `2` | TuDien_Xlsx · VXD2008 |
| `mơneng` | `0` | (không xuất hiện trong kho đo) |
| `hơnia` | `0` | (không xuất hiện) |
| `kơnê` | `0` | (không xuất hiện) |

Ghi chú v4.0: `tơná` nhảy từ `393` lượt (v3.0, 1.920 bài) lên **`10.096`** lượt trên kho full — trung tố danh hóa không phải hiện tượng hiếm mà là cơ chế tạo từ năng sản trong văn báo chí hiện đại.

---

## 9. Ma trận Động từ chuỗi (*Serial Verb Constructions — SVC*) bậc 2 & bậc 3

Phân tích trên `42.013` bài xác nhận **động từ chuỗi (`V₁ + V₂`, `V₁ + V₂ + V₃`) không dùng liên từ nối ở giữa** là cơ chế cú pháp cốt lõi. `serialVerbMatrix` đo đủ 5 nhóm:

### 9.1. Hành động – Kết quả / Triển khai (`pêi + V₂`)

| Mẫu | Tần suất | Dẫn chứng nguyên văn VOV4 |
| :--- | ---: | :--- |
| **`pêi cheăng`** | **`44.125`** | *"Kum vâi kơdrâi pơxiâm vâ pêi cheăng"* |
| **`pêi pro`** | **`37.500`** | *"Túa pêi pro ki kố dế vâ rế hía lôi."* |
| `pêi lo` | `7.368` | *"Hơnăm nah pêi lo châ hên, châ yă."* |
| `pêi klêi` | `1.745` | *"Châ mơjiâng ƀă pêi klêi tung 6 khế."* |
| `pêi kâ` | `745` | *"Ki rơkê plĕng tung pêi kâ tá hâi hên khât."* |

### 9.2. Vận động – Đích / Mục đích (`lăm / lo / vêh / chu + V₂`)

| Mẫu | Tần suất | Dẫn chứng nguyên văn VOV4 |
| :--- | ---: | :--- |
| `lăm troh` | `1.742` | *"Kơdroh lăm troh a tíu ki krâm mơngế"* |
| `lăm pêi` | `1.338` | *"Tâi rơpŏng athế lăm pêi cheăng vâi."* |
| `lăm ngăn` | `1.255` | *"Mơngế lăm ngăn um ki mơđah tơbleăng"* |
| `troh lăm` | `1.038` | *"Rêm hâi, ai chât khu tơmối troh lăm pôu pơlê."* |
| `lăm hriâm` | `730` | *"Mâu kăn ki lâi ai liăn kô lăm lăm hriâm."* |
| `lo lăm` | `689` | *"Vâi nâ o lo lăm pro mơgrúa tơnêi tíu"* |
| `vêh pro` | `205` | *"Laga vêh pro ki nếo ôh tá tơniăn to lâi."* |
| `chu troh` | `158` | *"Pŭn chôu kơxê, xok hiăng chu troh a rŏng ngo."* |

### 9.3. Bị động hưởng lợi `châ + V` (top 15)

| Mẫu | Tần suất | Dẫn chứng nguyên văn VOV4 |
| :--- | ---: | :--- |
| `châ xo` | `3.120` | *"Kơxo liăn châ xo 612 rơpâu dollars."* |
| `châ hlo` | `2.613` | *"Tung mê, châ hlo 27 ngế dương bệnh."* |
| `châ pêi` | `2.199` | *"Tơdroăng cheăng châ pêi pro thâ rĕng"* |
| `châ 'nâi` | `1.925` | *"Gia Lai: Pơtối châ 'nâi 39 ngế tâ COVID-19"* |
| `châ lối` | `1.793` | *"Loăng plâi kâ châ lối 3 tơtuh tấn."* |
| `châ chăn` | `1.438` | *"Hlo muăn rế râ tâ, châ chăn tơbrêi."* |
| `châ tơkŭm` | `1.412` | *"Hneăng hôp châ tơkŭm po chiâng 2 rôh."* |
| `châ mơjiâng` | `1.356` | *"Châ mơjiâng ƀă pêi klêi tung 6 khế."* |
| `châ mơnhên` | `1.215` | *"Tung mê, mâu tơmeăm châ mơnhên OCOP 4 hơlŏng."* |
| `châ rak` | `1.069` | *"Ing mê, kong kô châ rak ngăn khât tâ."* |
| `châ kuăn` | `1.033` | *"Tơdroăng kố châ kuăn pơlê vâ môi tuăn:"* |
| `châ tê` | `987` | *"Cho a khế mơniâ khế 1 hiăng châ tê."* |
| `châ rah` | `955` | *"Kơxo mâu kăn Quốc hội châ rah xo cho 29."* |
| `châ kâ` | `936` | *"Khu châ kâ pri A hlá tơbeăng Dak Lak"* |
| `châ ngăn` | `900` | *"Kố châ ngăn cho pơlê xiâm má péa."* |

### 9.4. Bị động chịu tác động `tro + V` (top 15)

| Mẫu | Tần suất | Dẫn chứng nguyên văn VOV4 |
| :--- | ---: | :--- |
| `tro pơreăng` | `1.479` | *"Chó tơ'lêi tro pơreăng ƀă kâ mơngế."* |
| `tro luât` | `1.337` | *"Ko 'nhê kong, kếo loăng ôh tá tro luât xuân ối ai."* |
| `tro lŭp` | `1.275` | *"Tiô xêo tro lŭp lối 1,2 rơtal liăn."* |
| `tro rong` | `1.223` | *"Rôh mê nah tơhnâp klôh, nâ tro rong."* |
| `tro têa` | `677` | *"Môi pơlê a Dalak tro têa lân lu tâ tá"* |
| `tro hnoăng` | `654` | *"Khu tŏn chêng nôkố xuân ối pơtối pêi tro hnoăng cheăng."* |
| `tro tơdjâk` | `594` | *"Kéa kô tro tơdjâk, lo tơhên ối ôh tá sôk."* |
| `tro 'na` | `477` | *"Tâng pro xôi 'na liăn ngân kô pơxâu phak tro 'na liăn ngân."* |
| `tro trếo` | `357` | *"Rơtế ƀă mâu khu, mâu ngế tro trếo 'mêi."* |
| `tro hdroâng` | `323` | *"Tung mê, ki hên cho hok tro hdroâng kuăn ngo."* |
| `tro pơkâ` | `319` | *"Hồ sơ hiăng châ chêh bro tŭm, tro pơkâ."* |
| `tro châi` | `312` | *"Mâu ngế ki tơ'lêi tro châi rơví ko."* |
| `tro lâm` | `300` | *"O Đào Thị Như Ý, hok tro lâm 3, ăm 'nâi."* |
| `tro ko` | `293` | *"A hên tíu, kong tro ko 'nhiê hên hĭn."* |
| `tro kơtiê` | `266` | *"Diâp rơxế mái ăm mâu hok tro kơtiê xơpá"* |

### 9.5. Chuỗi 3 động từ `V₁ + V₂ + V₃` (top 15 — phát hiện cú pháp trọng yếu của v4.0)

| Chuỗi 3 động từ | Tần suất | Dẫn chứng nguyên văn VOV4 |
| :--- | ---: | :--- |
| **`pơkuâ hnê ngăn`** | **`6.683`** | *"Pôa hlối cho Kăn xiâm pơkuâ hnê ngăn."* |
| **`tối ăm 'nâi`** | **`5.658`** | *"Pôa Liêng Hot Ha Siêng tối ăm 'nâi:"* |
| **`kâ rêh ối`** | **`3.073`** | *"Dak Lak châ 14/18 tơdroăng pơkâ, cheăng kâ rêh ối"* |
| **`pêi pro tro`** | **`2.645`** | *"Pêi pro tro tiô tơdroăng pơlât ngăn krâu."* |
| **`pơtối rak vế`** | **`2.089`** | *"Tuăn hiâm tơrŭm mê xuân châ pơtối rak vế."* |
| `châ pêi pro` | `1.575` | *"Tơdroăng cheăng châ pêi pro thâ rĕng"* |
| `rêh kâ ối` | `1.377` | — |
| `pêi pro châ` | `1.040` | — |
| `hnê tối ăm` | `1.039` | — |
| `hnê mơjiâng tuăn` | `1.025` | — |
| `lăm séa ngăn` | `947` | — |
| `ăm hok tro` | `886` | — |
| `ngăn hnê hriâm` | `879` | — |
| `veăng hnê tối` | `864` | — |
| `pơkâ pêi pro` | `856` | — |

Ghi chú ngôn ngữ học: chuỗi 3 động từ lồng ghép các hình vị năng sản nhất (`pêi` làm, `châ` đạt, `pro` tạo thành, `tro` bị/đến, `hnê` chỉ đạo) — cấu trúc này là **xương sống cú pháp báo chí Xơ Đăng hiện đại** và là ưu tiên số một cho engine dịch trật tự từ (Chương 13).

---

## 10. Đối chiếu định lượng 2 văn phong VOV4: `Dân gian–Văn hóa–Sân khấu` vs `Thời sự–Chính sách–Kinh tế`

Đối chiếu mật độ trên **`1.000` từ** giữa nhóm **Dân gian – Văn hóa – Sân khấu (`4.724` bài · `31.317` câu · `878.091` từ)** và nhóm **Thời sự – Chính sách – Kinh tế (`37.289` bài · `300.460` câu · `10.982.984` từ)** (`genreComparison` v4.0, đủ **18 chỉ số**; tỷ số `rateRatio` = dân gian / thời sự):

| Chỉ số ngữ pháp | Dân gian (`/1.000 từ`) | Thời sự (`/1.000 từ`) | `rateRatio` | Ý nghĩa ngôn ngữ học & sư phạm |
| :--- | ---: | ---: | ---: | :--- |
| Đại từ ngôi 2 số ít `eh` | `0,10` | `0,02` | **`5,00×`** | Lời thoại trực tiếp đậm đặc nhất ở kịch/dân gian — dấu hiệu nhận diện văn khẩu ngữ |
| Danh hóa `túa` | `6,99` | `2,46` | **`2,84×`** | Văn hóa kể nhiều về *mô hình, bản sắc, lối sống* (`túa lĕm tro`) |
| Đại từ ngôi 3 nhiều `vâi` | `9,21` | `3,50` | **`2,63×`** | Truyện dân gian quy chiếu cộng đồng/người xưa (`vâi krâ nah`) |
| Ngôi 1 ít `á` | `2,21` | `1,08` | **`2,05×`** | Nhân vật "tôi" trong tự sự dân gian |
| Hệ từ `cho` | `8,95` | `5,58` | `1,60×` | Giải thích nguồn gốc sự tích & nghi lễ |
| Sở hữu `dêi` | `17,52` | `11,44` | `1,53×` | Nhấn sở hữu trang trọng/kể chuyện truyền thống |
| Bị động `tro` | `6,11` | `4,07` | `1,50×` | Xung đột nhân vật & giáo huấn trong kịch |
| Từ quan hệ `ki` | `28,12` | `21,27` | `1,32×` | Cả hai đậm đặc; văn miêu tả cao hơn nhẹ |
| Nhờ vào `kơnôm` | `0,39` | `0,32` | `1,22×` | Ổn định cả 2 thể loại |
| Danh hóa `tơdroăng` | `16,47` | `19,24` | `0,86×` | Thời sự giàu *sự việc/chương trình* hơn (ngược `túa`!) |
| Phủ định `ôh tá` | `3,62` | `3,99` | `0,91×` | Cân bằng; thời sự nhiều khuyến cáo |
| Tăng tiến `rế hía rế` | `0,25` | `0,24` | `1,04×` | Cân bằng hoàn toàn trên kho full |
| Bị động tích cực `châ` | `7,76` | `7,47` | `1,04×` | Cân bằng trên kho full (v3.0 đo lệch `1,22×` do mẫu nhỏ) |
| Tiếp diễn `pơtối` | `1,70` | `1,61` | `1,06×` | Ổn định cả 2 thể loại |
| Ngôi 1 đôi trừ `má` | `2,21` | `3,10` | `0,71×` | Thời sự dùng `má` (chúng tôi) nhiều hơn khi nói về chính quyền |
| Nhưng `laga` | `0,32` | `0,56` | **`0,57×`** | Văn lập luận báo chí cần tương phản nhiều hơn |
| Ngôi 3 ít `gá` | `0,35` | `0,72` | **`0,49×`** | Thời sự dùng `gá` lặp chủ đề báo cáo số liệu gấp 2 lần |
| Chưa đạt `bu` | `0,67` | `0,42` | `1,60×` | Dân gian phủ nhận tồn tại nhiều hơn (kể chuyện "không có/đã mất") |

Kết luận sư phạm: cặp đối lập sắc nhất là **`túa` (`2,84×` dân gian) ↔ `tơdroăng` (`0,86×`, tức thời sự cao hơn)** — hai danh hóa không thay thế được nhau: `túa` mang nghĩa *bản sắc/mô hình* (thế giới quan truyền thống), `tơdroăng` mang nghĩa *sự việc/chương trình* (tư duy hành chính hiện đại). Bộ bài tập phân tầng nên dạy `túa` qua văn hóa – lễ hội, `tơdroăng` qua tin thời sự.

---

## 11. Biến đổi lịch đại & Đường cong chuẩn hóa số hóa tiếng Xơ Đăng 12 năm (`2015–2026`) — MỚI Ở v4.0

`diachronicByYear` đo trên từng năm, đây là **phát hiện thực chứng độc nhất vô nhị về lịch sử số hóa ngôn ngữ Xơ Đăng**:

### 11.1. Bảng 12 năm: quy mô & độ dài câu

| Năm | Bài | Câu | Lượt từ | TB từ/câu |
| ---: | ---: | ---: | ---: | ---: |
| 2015 | `4.055` | `31.724` | `1.134.928` | `35,78` |
| 2016 | `4.249` | `31.817` | `1.095.099` | `34,42` |
| 2017 | `3.491` | `32.341` | `1.053.289` | `32,57` |
| 2018 | `3.241` | `33.468` | `1.129.504` | `33,75` |
| 2019 | `3.808` | `37.476` | `1.275.305` | `34,03` |
| 2020 | `3.936` | `39.594` | `1.354.197` | `34,20` |
| 2021 | `3.751` | `38.220` | `1.366.215` | `35,75` |
| 2022 | `3.541` | `33.434` | `1.200.468` | `35,91` |
| 2023 | `2.988` | `13.312` | `530.409` | `39,84` |
| 2024 | `2.986` | `12.582` | `543.412` | `43,19` |
| 2025 | `2.910` | `12.661` | `544.403` | `43,00` |
| 2026 | `2.862` | `13.536` | `565.773` | `41,80` |
| **Cộng** | **`42.013`** | **`331.777`** | **`11.613.327`** | `35,75` |

(`195` bài không xác định được năm; 2023–2026 chỉ tính được bài lưu đủ metadata nên số câu/năm thấp hơn nhưng độ dài câu *tăng* từ ~35 lên ~42–43 từ — xu hướng văn báo chí ngày càng chuỗi mệnh đề dài.)

### 11.2. Đường cong chuẩn hóa số hóa: IME Tây Nguyên cũ + HTML entities → Unicode thuần 100%

Đo trên ảnh gốc lưu trữ (`rawShardsDir`, `6` shard, `42.013` bài duy nhất, `195` bài không rõ năm):

| Năm | Bài | Bài chứa HTML named entities (`&acirc;`, `&ecirc;`...) | Bài dùng IME cũ (`[ă`, `{uôn`, `a\`) | Bài Unicode thuần `100%` |
| ---: | ---: | ---: | ---: | ---: |
| 2015 | `4.055` | `0` (`0%`) | `2.999` (`73,96%`) | `1.056` (`26,04%`) |
| 2016 | `4.249` | `2.863` | `2.893` | `679` (`15,98%`) |
| 2017 | `3.491` | `3.087` | `2.899` | `266` (`7,62%`) |
| 2018 | `3.241` | `2.774` | `2.790` | `302` (`9,32%`) |
| 2019 | `3.808` | `3.217` | `3.385` | `423` (`11,11%`) |
| 2020 | `3.936` | `3.404` | `3.498` | `384` (`9,76%`) |
| 2021 | `3.751` | `3.486` | `615` | `249` (`6,64%`) |
| 2022 | `3.541` | `2.587` | `278` | `940` (`26,55%`) |
| 2023 | `2.988` | `1` | `10` | `2.977` (`99,63%`) |
| 2024 | `2.986` | `0` | `10` | `2.976` (`99,67%`) |
| 2025 | `2.910` | `0` | `0` | `2.910` (`100,00%`) |
| 2026 | `2.862` | `0` | `0` | `2.862` (`100,00%`) |
| **Tổng** | `42.013` | **`21.446` (`51,05%`)** | **`19.403` (`46,18%`)** | **`16.192` (`38,54%`)** |

**Ba giai đoạn lịch sử số hóa đọc được từ đường cong:**
1. **2015–2016**: IME Tây Nguyên riêng (`a\`, `[ă`, `{uôn`) là chuẩn biên soạn; HTML entities chưa lọt.
2. **2016–2022**: chuyển qua hệ CMS web làm *Hai lỗi cùng tồn tại* — HTML named entities (`&acirc;` thay `â`, `&ecirc;` thay `ê`) phủ tối đa `92,94%` bài (2021), IME cũ giảm dần từ 2021.
3. **2023–2026**: chuẩn hóa triệt để — Unicode NFC thuần `100,00%` trong 2 năm liên tục `2025–2026`, `0` HTML entity, `0` IME cũ.

### 11.3. Ổn định chính tả theo thời gian (tần suất từng năm)

| Marker | 2015 | 2019 | 2022 | 2026 | Kết luận |
| :--- | ---: | ---: | ---: | ---: | :--- |
| `ƀă` (ký tự đơn `ƀ`) | `22.095` | `27.024` | `21.300` | `11.463` | Tuyệt đối thống trị; `'bă` tổng cộng chỉ `1` lượt (2023) trên cả 12 năm |
| `ôh tá` vs `ôh ti` | `5.752` / `212` | `5.229` / `134` | `4.472` / `117` | `1.702` / `113` | `ôh tá` giữ tỷ lệ ~27:1 ổn định suốt 12 năm |
| `chiâng` vs `chiang` | `2.138` / `1` | `2.488` / `0` | `2.196` / `4` | `1.106` / `0` | Chính tả dấu ô `chiâng` chuẩn hóa hoàn toàn |
| `xuân` vs `xun` | `3.548` / `691` | `4.943` / `1` | `4.763` / `1` | `1.150` / `0` | `xun` gần biến mất từ 2019 — chọn `xuân` |
| `mâu` vs `mau` | `19.243` / `5` | `23.970` / `29` | `22.150` / `40` | `9.165` / `14` | `mâu` chuẩn hóa; `mau` duy trì ở mức nhiễu thấp |
| `hiăng` (breve) vs `hiáng` (sắc) | `9.301` / `0` | `10.393` / `0` | `8.669` / `0` | `3.269` / `0` | VOV4 dùng **duy nhất** dạng breve `hiăng` — khác hẳn chuẩn Đăk Tô của VXD 2008 |
| `châ`, `laga`, `kơnôm`, `bu` | ổn định | ổn định | ổn định | ổn định | Các hình vị ngữ pháp chính không biến đổi chính tả trong 12 năm |

---

## 12. Cụm từ cố định & Cơ chế tạo thuật ngữ hiện đại (`24` khuôn mẫu trên `42.013` bài)

`compoundTerminologyPatterns` đo đủ **24 khuôn** chia 5 nhóm; các khuôn theo mức tần suất:

| Nhóm | Khuôn | Lượt / Số bài | Mật độ /1.000 từ |
| :--- | :--- | :--- | ---: |
| **Địa lý – Hành chính lãnh thổ** | `kong pơlê` | `76.959` / `22.263` | `6,49` |
| | `tơnêi têa` | `67.070` / `21.904` | `5,65` |
| | `kuăn pơlê` | `58.371` / `16.568` | `4,92` |
| | `kuăn ngo` | `15.845` / `5.394` | `1,34` |
| | `pơlê pơla` | `14.593` / `8.007` | `1,23` |
| **Lãnh đạo – Quản trị công** | `hnê ngăn` | `47.625` / `18.611` | `4,02` |
| | `kăn xiâm` | `27.168` / `10.095` | `2,29` |
| | `xiâm hnê ngăn` | `25.639` / `10.605` | `2,16` |
| | `ngế pro xiâm hnê` | `12.793` / `5.808` | `1,08` |
| | `kăn xiâm hnê ngăn` | `12.729` / `5.888` | `1,07` |
| | `pơkuâ hnê ngăn` | `6.685` / `3.777` | `0,56` |
| **Danh hóa sự việc & đời sống** | `hnoăng cheăng` | `24.170` / `11.384` | `2,04` |
| | `tơdroăng cheăng` | `19.048` / `10.396` | `1,61` |
| | `tơdroăng rêh ối` | `8.904` / `5.080` | `0,75` |
| | `túa lĕm tro` | `6.630` / `3.121` | `0,56` |
| | `tơdroăng nếo ai` | `3.964` / `3.583` | `0,33` |
| **Tập hợp – Lượng hóa tổ chức** | `mâu tơdroăng` | `37.535` / `17.346` | `3,16` |
| | `mâu ngế` | `22.556` / `9.960` | `1,90` |
| | `tơkŭm po` | `15.777` / `10.858` | `1,33` |
| **Lao động – Sản xuất – Kinh tế** | `pêi cheăng` | `44.174` / `17.660` | `3,72` |
| | `pêi pro` | `37.601` / `16.681` | `3,17` |
| | `cheăng kâ` | `21.077` / `9.843` | `1,78` |
| | `chiâk deăng` | `14.408` / `5.249` | `1,21` |
| **Truyền thông – Tuyên truyền** | `tơplôu ƀă tơbleăng` | `19.618` / `19.615` | `1,65` |

**Độ phủ đối chiếu từ điển** (`vov4-full-summary.json`): kho `42.013` bài dùng **`30.453` token duy nhất**; từ điển ứng dụng (`words.json`, `956` mục) khớp `534/755` token duy nhất (`1,75%` mức token-unique) và phủ `4.008.712 / 11.536.943` lượt từ thực tế (`34,75%` mức token-occurrence). Đối chiếu chỉ mục từ điển tổng hợp trong `vov4-kwic-candidates.json`: `2.548` mục từ đứng độc lập / `3.879` dạng token đã được lập chỉ mục cùng `5.973` mục VXD 2008 và `6.669` câu song ngữ quét được; `vov4-kwic-candidates.json` phát hiện **`5.945` ứng viên từ mới/biến thể KWIC** (`3.838` hoàn toàn mới, `1.822` biến thể chính tả, `285` từ câu song ngữ mới; ưu tiên P1 `1.673` / P2 `1.730` / P3 `2.542`) chờ giáo viên bản ngữ chốt nghĩa.

---

## 13. Bản đồ Quy tắc Ngữ pháp Khả thi cho Máy (*Machine-Actionable Rules v4.0*) — MỚI Ở v4.0

Tổng kết 72 chỉ số thành quy tắc có cấu trúc, phục vụ 3 ứng dụng kỹ thuật của hệ thống từ điển – dịch máy:

### 13.1. Quy tắc cho Dịch thuật Việt ↔ Xơ Đăng

| # | Quy tắc | Cơ sở thực chứng |
| :-: | :--- | :--- |
| R1 | Trật tự NP: `[Lượng từ] + [Số + Loại từ] + N + [Định ngữ] + [Sở hữu] + [ki + VP]`; sở hữu dài dùng `dêi` | Ch. 3; `ki` `258.471`, `dêi` `141.213` lượt |
| R2 | Trật tự VP: `pvAdv + vPt + pVb(TAM) + V-chuỗi + [NP] + [i + KQ]` | Ch. 4, *PL-B50 Fig. 9.1* |
| R3 | TAM tiền vị bắt buộc: `vâ` (`119.680`) > `hiăng` (`92.613`) > `châ` (`88.963`) > `cho` hệ từ (`69.389`) > `neố` (`48.587`) > `xuân` (`43.152`) > `athế/thế` (`39.367`) > `tro` (`50.323`) > `tâng` điều kiện... | Ch. 4 bảng tần suất |
| R4 | SVC không dùng liên từ: ưu tiên bảng `pêi + V₂` (`44.125`/`37.500`...), `lăm + V₂`, `châ + V₂` (15 khuôn), `tro + V₂` (15 khuôn), và chuỗi 3 động từ top 15 | Ch. 9 `serialVerbMatrix` |
| R5 | Bị động: tích cực `châ + V` (được), bất lợi `tro + V` (bị) — không có bị động động từ thể | `châ` `88.840` vs `tro` `50.077` (VOV4) |
| R6 | Danh hóa 3 hình vị: `tơdroăng` (sự việc) / `túa` (mô hình, nơi chốn) / `kế` (vật thể) — chọn theo ngữ nghĩa, không theo cấu trúc | `226.314` / `33.173` / `21.836` lượt |
| R7 | Câu phức: cặp tương quan `rế...rế` (`4.523`), `hlối...hlối` (`441`), `ôh tá xê to...mê ối` (`741`); phụ thuộc `tâng` nếu (`31.695`), `xua` vì (`45.045`), `laga` nhưng (`6.483`), `kơnôm` nhờ (`3.901`), `méluâ` dù (`42`) | Ch. 7 |
| R8 | Nghi vấn: từ hỏi giữ vị trí gốc + `há` khi đảo đầu; tuyển chọn `lo` (`21.159`); phân biệt `klai` (mở) vs `kilai` (tập đóng) | Ch. 5, Chinh & Dịu |
| R9 | Phủ định: `ôh tá + V` (không làm) / `bu + châ/ối + số` (chưa đạt mức) / `(ôh) ti xê` định danh / `pôi tá` cấm đoán | `ôh tá` `47.096`, `bu` `5.188`, `ôh ti xê` `5.294`, cấm đoán `3.415` |

### 13.2. Quy tắc cho Bộ chuẩn hóa chính tả & khử lỗi IME cũ

| # | Quy tắc | Cơ sở |
| :-: | :--- | :--- |
| S1 | IME Tây Nguyên cũ → Unicode: `a\` → `ă`, `[` → `ƀ`, `{` → `Ƀ`, dấu nháy/gạch legacy → ký tự chuẩn | Ch. 11 đường cong `19.403` bài IME cũ |
| S2 | HTML named entities (`&acirc;` → `â`, `&ecirc;` → `ê`, ...) → ký tự Unicode trực tiếp | `21.446` bài (`51,05%`) từng chứa entities |
| S3 | Caron (`ě ǒ ǎ ǐ ǔ`) → breve (`ĕ ŏ ă ĭ ŭ`) — lỗi gõ hình thức gần giống | `125` caron sót trên VOV4, `42` trong `Tu_Dien` |
| S4 | Chuẩn hóa về Unicode NFC 100% | 2025–2026 đạt `100,00%` NFC thuần |
| S5 | Chọn biến thể VOV4 đương đại khi hợp nhất: `ƀă` (tỷ lệ `547:1` so `'b`), `hiăng`, `chiâng`, `xuân`, `mâu`, `ôh tá` — nhưng **bảo toàn cột chuẩn Đăk Tô (VXD 2008)** song song | Ch. 1 & Ch. 11 bảng ổn định |

### 13.3. Quy tắc cho Sinh bài tập Quiz / Flashcard phân tầng văn phong

| # | Quy tắc | Cơ sở |
| :-: | :--- | :--- |
| Q1 | Tầng hội thoại (dạy nói): đại từ `á/má/pá/pin`, hỏi `eh`, phủ định `ôh tá`, nguồn câu `SED 1976` (TB `6,42` từ/câu) + câu ngắn từ điển (`3,35`) | Ch. 0.2; Ch. 10 |
| Q2 | Tầng báo chí (dạy đọc hiểu): marker `tiô/hdrối/drêng/malối/sap ing`, danh hóa `tơdroăng`, SVC `pêi pro`, câu dài p50=`32` từ kho VOV4 | Ch. 6, 9; độ dài câu `35,75` |
| Q3 | Tầng văn hóa – bản sắc: `túa` (`2,84×` dân gian), nghi lễ, `Hơ'muăn`, kịch truyền thanh (`pro-poro`, `cheh-xo-ing`) | Ch. 10 `rateRatio` |
| Q4 | Phân biệt cặp dễ nhầm: `klai`/`kilai`, `ôh tá`/`bu`, `châ`/`tro`, `túa`/`tơdroăng`, `hiăng`/`hiáng` | Ch. 4, 5, 10 |
| Q5 | Ngân hàng thuật ngữ 24 khuôn (Ch. 12) + `5.945` ứng viên KWIC chờ duyệt làm nguồn câu hỏi mở rộng sau khi giáo viên chốt nghĩa | Ch. 12 |

---

## 14. Quy ước biên tập ứng dụng dạy – học cho giáo viên & Chuỗi kiểm chứng

1. **Giữ phân tách phương ngữ nhưng thống nhất Unicode NFC & dấu breve (`˘`)**: tuyệt đối không gõ nhầm caron (`ě, ǒ, ǎ, ǐ, ǔ`) thay cho breve (`ĕ, ŏ, ă, ĭ, ŭ`).
2. **Thừa nhận 3 dòng chính tả chuẩn lịch sử – đương đại & tách biệt 3 nhánh địa phương gần** (giữ nguyên v3.0):
   - *Chuẩn chung*: ghi rõ **Chuẩn Kon Tum/DakTo (`-ng/-m/-n`, `'b`, `hiáng`, `'báng`)** song song **Biến thể Tu Mơ Rông/VOV4 (`-ă/-ŏ`, `ƀ`, `hiăng`, `ƀă`, `tơdroăng`, `mâu`, `châ`, `chiâng`, `ôh tá`, `laga`, `kơnôm`)**, cùng bản **SIL 1976** (`mă`, `ngin`, `pin`, `neố`).
   - *Nhánh địa phương Xơ Đăng*: tách riêng **Tơ Đrá (`tdr`)**, **Ca Dong (`kxy`)**, **Mơ Nâm (`moo`)**; tuyệt đối không trộn ngoại ngữ gần (`Hrê, Halang, Jeh, Rơ Ngao, Cua, Hadang, Bahnar, Jrai`) vào tiếng Xơ Đăng.
3. **Áp dụng phân tầng văn phong v4.0**: bài học hội thoại lấy từ `SED 1976` + câu ngắn từ điển; bài đọc hiểu lấy từ chuyên mục Thời sự (p50 = `35` từ/câu, giàu `tơdroăng`, `tiô`, SVC); bài văn hóa – bản sắc lấy từ chuyên mục Văn hóa & *Hơ'muăn* (giàu `túa`, `vâi`, `cho`).
4. **Quy trình gộp kho, danh mục nguồn và hướng dẫn 4 tầng tự kiểm tra quy trình** được trình bày chi tiết trong [bao-cao-kiem-duyet-cho-giao-vien.md](bao-cao-kiem-duyet-cho-giao-vien.md).
5. **Chuỗi kiểm chứng v4.0**: mọi số liệu trong tài liệu này tái lập được bằng `grammar-analyzer.mjs` v4.0 chạy trên `data-cache/vov4-full/vov4_corpus.jsonl` (`42.013` bài) + 3 bảng tính học thuật; kết quả ghi tại `grammar_v4_stats.json` (`version: 4.0`, `analyzedAt: 2026-12-16T14:11:54Z`). Mọi ứng viên từ mới (`5.945` KWIC) chỉ được đưa vào kho chính sau khi giáo viên bản ngữ chốt nghĩa theo quy trình P1 → P2 → P3.
