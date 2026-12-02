# Ngữ Pháp Tiếng Xơ Đăng (Phiên Bản 3.0 — Hợp Nhất Đa Nguồn & Khai Khoáng Báo Chí VOV4)

**Phiên bản:** `v3.0` — *Nâng cấp toàn diện từ `v2.0` trên cơ sở mở rộng kho ngữ liệu hợp nhất lên **`22.772` đơn vị câu/mục (`431.953` lượt từ)** từ `1.920` bài báo & văn nghệ dân gian thuần Xơ Đăng trên VOV4, `Từ điển Việt – Xơ Đăng` (2008), `Sedang Language Lessons` (1976), `Từ Điển.xlsx` đã làm sạch, kết hợp khai trích trực tiếp các chuyên khảo học thuật `PL-B50` (Smith 1979), `MKS 3` (Smith 1969), `MKS 4` (Smith & Cohen 1973), `MKS 5` (Smith 1976), khảo sát câu hỏi Nguyễn Văn Chinh & Y Dịu (2017) và khung chương trình `QĐ 748/QĐ-UBND` (2023).*

**Bảng dữ liệu hợp nhất đi kèm:** [tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx](tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx) (9 sheet) · **Báo cáo kiểm duyệt cho giáo viên (`v2.1`):** [bao-cao-kiem-duyet-cho-giao-vien.md](bao-cao-kiem-duyet-cho-giao-vien.md)

---

## 0. Tổng quan kho ngữ liệu phân tích ngữ pháp (`22.772` đơn vị · `431.953` từ)

| Nguồn ngữ liệu | Loại hình & Phương ngữ | Quy mô thống kê trực tiếp | Tệp / Liên kết gốc |
| :--- | :--- | :--- | :--- |
| **VOV4 Tiếng Xơ Đăng** (Đài Tiếng nói Việt Nam) | `9` chuyên mục thuần văn bản & văn nghệ dân gian Xơ Đăng (loại trừ `3` chuyên mục video/ca nhạc đa dân tộc để tránh nhiễu) | **`1.920`** bài viết · **`11.100`** câu thô (`11.086` câu văn xuôi sau lọc `<12` ký tự) · **`388.847`** từ (`391.593` token sau chuẩn hóa dấu/khoảng trắng) | [vov4.vov.vn/xodang](https://vov4.vov.vn/xodang) |
| **Từ Điển Việt – Xơ Đăng** (Lê Đông & Tạ Văn Thông, 2008) | Chuẩn Kon Tum / DakTo (`-ng, -m, -n`), kèm số trang & ví dụ câu | `5.973` nghĩa · `4.058` câu ví dụ có chữ Xơ Đăng · `16.647` từ | [tu-dien-viet-xo-dang-2008.xlsx](tu-dien-viet-xo-dang-2008.xlsx) |
| **Sedang Language Lessons** (Kenneth D. Smith, SIL 1967 / 1976) | Hội thoại nền Tou-mo-rong + bảng đối âm DakTo (đã tách trang PDF 26 tiếng Jeh) | `302` câu hội thoại (Bài 1–62) · `1.938` từ · `16` cặp đối chiếu thổ ngữ | [bai-hoc-tieng-se-dang-1976.xlsx](bai-hoc-tieng-se-dang-1976.xlsx) |
| **Workbook Ứng dụng (`Từ Điển.xlsx`)** | `Tu_Dien` (`1.261` / `9.751` từ), `Copy of Sheet1` (`5.038` / `12.108`), `Data.Củ` (`1.013` / `2.662`) | `7.312` dòng · `24.521` từ (trùng giao thoa `Tu_Dien.csv` & VXD 2008; đã cách ly `29` dòng P0 khi gộp) | [Từ Điển.xlsx](Từ%20Điển.xlsx) |
| **Chuyên khảo PDF & Bảng học thuật bổ sung** | `PL-B50` (1979), `MKS 3` (`124` từ + `47` câu), `MKS 5` *Pronouns* (`5` mục + `54` câu), `MKS 5` *Animals* (`537` loài), `MKS 4` *Todrah* (`326` Didrá, `289` Mơdra, `61` Sedang), Chinh & Dịu 2017 (`56` mẫu hỏi), `QĐ 748/2023` (`21` cặp Phụ lục 3) | `1.499` mục PDF trích nguyên văn + `4.023` mục bảng IPA/Động vật + `885` mục nhánh địa phương (`tdr/kxy/moo`) | [SEALANG Archives](http://sealang.net/archives/mks/) · [JST-UD](https://jst-ud.vn/jst-ud/article/download/3195/3195/6674) |

### Phân bổ chi tiết `9` chuyên mục thuần Xơ Đăng trên VOV4 (`1.920` bài)

Nhằm bảo đảm 100% độ tinh khiết ngôn ngữ học, quy trình khai khoáng loại bỏ `3` chuyên mục clip/ca nhạc (`hodrue-tay-nguyen-bai-hat-hay-tay-nguyen` `168` bài, `rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen` `22` bài, `video-clip-hodrue-xuang-video-clip-ca-nhac` `16` bài trong tổng `2.126` bài tải được) vì chứa tiêu đề bài hát Mnông/K'Ho hoặc chuỗi ngày tháng trần, chỉ giữ lại **`9` chuyên mục văn xuôi, kịch truyền thanh và *Hơ'muăn* (`1.920` bài)**:

| Chuyên mục VOV4 | Nhóm văn phong phân tích | Số bài | Số câu (bộ phân tích ngữ pháp) | Số câu văn xuôi (`>=12` ký tự) | Số từ (văn xuôi) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Y tế – Sức khỏe (`iva-suc-khoe`) | Thời sự – Chính sách – Kinh tế | `217` | `2.336` | `2.327` | `75.022` |
| Nông thôn mới (`thon-pole-neo-nong-thon-moi`) | Thời sự – Chính sách – Kinh tế | `217` | `1.952` | `1.952` | `63.882` |
| Nhà nông (`pei-chiak-nha-nong`) | Thời sự – Chính sách – Kinh tế | `217` | `1.649` | `1.649` | `58.476` |
| Văn hóa (`mohno-tua-lem-tro-van-hoa`) | Dân gian – Văn hóa – Kịch | `216` | `1.393` | `1.392` | `51.378` |
| Chính sách và Cuộc sống (`troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song`) | Thời sự – Chính sách – Kinh tế | `217` | `1.357` | `1.356` | `49.429` |
| Thời sự – Xã hội (`todroang-neo-ai-pole-pola-thoi-su-xa-hoi`) | Thời sự – Chính sách – Kinh tế | `217` | `1.037` | `1.036` | `40.915` |
| Sân khấu truyền thanh (`pro-poro-san-khau-truyen-thanh`) | Dân gian – Văn hóa – Kịch | `208` | `619` | `619` | `15.005` |
| Văn nghệ dân gian *Hơ'muăn* (`cheh-xo-ing-pole-pola-van-nghe-dan-gian`) | Dân gian – Văn hóa – Kịch | `210` | `488` | `488` | `13.762` |
| Phát thanh (`topui-ing-rojiu-phat-thanh`) | Thời sự – Chính sách – Kinh tế | `201` | `269` | `267` | `23.724` |
| **Tổng cộng `9` chuyên mục VOV4** | **2 nhóm văn phong** | **`1.920`** | **`11.100`** | **`11.086`** | **`391.593`** |

---

## 1. Âm vị học, Thanh chất 4 phẩm chất & Quy luật biến âm phương ngữ

Dựa theo *Sedang Grammar* (`PL-B50`, Chương 4–5) và `QĐ 03/QĐ-UB` (28/10/1981):

1. **Cấu trúc âm tiết tối đa `(C₁)ơ - C₂(C₃)V(C₄)`** (tối đa **2 âm tiết**, gồm tiền âm tiết lướt không trọng âm và âm tiết chính; *Smith 1969* khẳng định không gắn tiền tố lên từ đã có 2 âm tiết để tạo từ 3 âm tiết, ngoại trừ tiền tố tình thái `lơ-`).
   - Tỷ lệ tiền âm tiết cơ sở trong `PL-B50` Ch. 4: `kơ-` (`23%`), `tơ-` (`19%`), `rơ-` (`14%`), `hơ-` (`13%`), `pơ-` (`11%`), `mơ-` (`7%`), `lơ-` (`3%`), `i-` (`2%`), `a-` (`2%`).
   - Trên VOV4 `1.920` bài, tiền âm tiết/phái sinh xuất hiện dày đặc: **`tơ-`** (`239` loại từ / `24.340` lượt), **`pơ-`** (`121` loại / `17.459` lượt), **`kơ-`** (`222` loại / `10.171` lượt), **`mơ-`** (`113` loại / `9.437` lượt), **`rơ-`** (`154` loại / `6.324` lượt), **`hơ-`** (`59` loại / `3.620` lượt).
2. **Hệ thống `55` âm vị & 4 phẩm chất thanh chất nguyên âm (`Register × Nasalization`)**:
   - Gồm `7` nguyên âm đơn (`i, e, ê, a, o, ô, u` kèm `ơ/ư`) và `9` nguyên âm đôi trượt (`ia, ua, ea, oa, iô, uô, êô, ie, ôe`).
   - Đối lập **4 thanh chất**: (i) **Thường** (*clear*: `a`, ~`68–69%`), (ii) **Hầu âm hóa / nghẽn thanh hầu** (*laryngealised*: `á`, ~`30–31%`), (iii) **Mũi hóa** (*nasal*: `à`, ~`1–2%`), (iv) **Hầu mũi hóa** (*nasolaryngealised*: `ã`, ~`1%`).
   - Nguyên âm thanh thường `clear` và mũi `nasal` không kết hợp với phụ âm cuối tắc `-p, -t, -k, -h, -ih`; vần kết tắc chỉ đi với thanh hầu âm hóa (`á`, `ắ`...). Đối lập **Hầu âm hóa (TR) ↔ Thường (LR)** còn biểu trưng kích thước trong từ miêu tả (*PL-B50 Ch. 11*): `khei` (to) ↔ `kléi` (nhỏ), `rơmon` (to) ↔ `rơmón` (nhỏ).
3. **17 phương ngữ & 4 vùng biến âm *Denasolaryngealisation* (`PL-B50` Ch. 5; `MKS 4:53–62`)**:
   - Chuẩn **Kon Tum / DakTo (VXD 2008)** bảo lưu phụ âm mũi cuối `-ng, -m, -n` (`máng, kóng, hiáng, 'báng, tơdróang, kuán, pún`), trong khi **Tu Mơ Rông / VOV4** hoàn tất quá trình rụng mũi (`VN -> V́N -> V́·(N) -> Vq`) tạo nguyên âm ngắn tắc thanh hầu ghi bằng dấu trăng `-˘` hoặc nguyên âm trượt (`mă, kŏ, hiăng/hiă, 'bă/ƀă, tơdroăng/tơdroă, kuăn/kuĕ, pŭn/puĭ`).
   - Nhánh địa phương gần gồm **Tơ Đrá (`tdr` — Didrá/Mơdra)** có cả đối lập thanh chất nguyên âm kèm vần mũi/tắc biến đổi (*MKS 4:143–184*), **Ca Dong (`kxy`)** và **Mơ Nâm (`moo`)** được tách riêng tại Sheet 4 (`Tu_Vung_Nhom_Dia_Phuong_Xo_Dang`) trong workbook hợp nhất, không gộp vào chuẩn chính Xơ Đăng.

### Thống kê phân bố chính tả thực tế giữa 6 kho (`22.772` đơn vị)

| Kho ngữ liệu | Dạng DakTo (`hiáng/híêng/máng/'báng/tơdróang/kuán/pún`) | Dạng VOV / TMR (`hiăng/hiă/mă/kŏ/'bă/ƀă/tơdroăng/mâu/châ/vâ/laga`) | Tiền thanh hầu `ƀ` vs `'b` | Lỗi dấu caron `[ěǒǎǐǔ]` |
| :--- | :---: | :---: | :---: | :---: |
| **VOV4 (`11.100` câu)** | `0` | **`26.517`** | **`9.787` (`ƀ`)** / `33` (`'b`) | `18` |
| **Tu_Dien (`1.261` mục/câu)** | `30` | `56` | `0` (`ƀ`) / `108` (`'b`) | **`42`** |
| **Copy of Sheet1 (`5.038` dòng)** | `296` | `0` | `0` (`ƀ`) / `88` (`'b`) | `1` |
| **Data.Củ (`1.013` dòng)** | `50` | `0` | `0` (`ƀ`) / `24` (`'b`) | `0` |
| **VXD 2008 (`4.058` ví dụ)** | **`496`** | `0` | `0` (`ƀ`) / `216` (`'b`) | `0` |
| **SED 1976 (`302` câu)** | `49` | `1` | `0` (`ƀ`) / `14` (`'b`) | `0` |

> [!IMPORTANT]
> Trong `Tu_Dien` phát hiện `42` ký tự **caron (`ě, ǒ, ǎ, ǐ, ǔ`)** gõ nhầm thay cho **breve (`ĕ, ŏ, ă, ĭ, ŭ`)** (`38` dòng) và VOV4 lọt `18` lượt. Toàn bộ `tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx` đã tự động chuẩn hóa `caron -> breve` về chuẩn Unicode NFC.

---

## 2. Đại từ nhân xưng, Đại từ thân tộc & Hồi chiếu diễn ngôn (`xêh`, `gá`, `dêi`)

Tiếng Xơ Đăng phân biệt **3 số (Ít – Đôi – Nhiều)** và **Gộp người nghe (`+Hearer`) / Trừ người nghe (`-Hearer`)** (*Smith 1969, MKS 3:115–121*; *Smith 1976, MKS 5:165–178*):

| Ngôi | Số ít (1) | Số đôi (2) | Số nhiều (≥3) | Tổng tần suất (`VOV4` / `Từ Điển` / `VXD` / `SED`) | Dẫn chứng xác thực |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **1 trừ** | `á` (`áu`) | `má` | `ngin` / `ngiên` / `ngian` | `á` **`1.160`** (`771`/`89`/`163`/`137`); `má` **`1.042`** (`1.021`/`11`/`6`/`4`); `ngiên` **`353`** (`329`/`7`/`10`/`7`) | *"Á hâk vâ kế kơƀăng kố chiâng chêh..."* ([VOV4](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/kong-nge-koxo-po-roda-roh-tolei-cha-ache-tuan-ngoa-roke-am-hok-tro-kopong-pa-puat-dak-lak-535377.vov4)); *"ngin riân tơrêm tơmeăm..."* (VOV4) |
| **1 gộp** | — | `pá` | `pin` / `piên` / `pian` | `pá` **`591`** (`473`/`53`/`51`/`14`); `piên` **`456`** (`415`/`22`/`10`/`9`) | *"rơpŏng pá puât..."* (VOV4); *"Pin lám Tea Tau."* (`SED 1976 B12`) |
| **2** | `eh` (`êh`) | `pó` | `pó` | `eh` **`181`** (`22`/`23`/`66`/`70`); `pó` **`312`** (`152`/`59`/`87`/`14`) | *"Mê êh kơ-êng tăng A Nâng ai tơdroăng klâi há?"* ([VOV4 Kịch truyền thanh](https://vov4.vov.vn/xodang/pro-poro-san-khau-truyen-thanh/no-moha-lian-am-todroang-rak-ngan-kong-roh-ma-1-417667.vov4)) |
| **3** | `gá` | `préi` / `prếi` | `vai` / `vâi` (`mâu vâi`) | `gá` **`745`** (`401`/`80`/`200`/`64`); `prếi` **`37`** (`16`/`6`/`13`/`2`); `vâi` **`1.845`** (`1.631`/`102`/`103`/`9`) | *"Nâ Diện tối, prếi mâi gá xo dêi rơpó..."* ([VOV4](https://vov4.vov.vn/xodang/iva-suc-khoe/todroang-lam-tang-kuan-dei-loi-500-on-veang-ki-oh-ta-chiang-ai-kuan-a-tay-nguyen-492808.vov4)) |

> [!NOTE]
> `eh / êh` xuất hiện `22` lần trên VOV4 gần như chỉ nằm trong trích dẫn lời thoại trực tiếp của chuyên mục *Sân khấu truyền thanh* và *Văn nghệ dân gian Hơ'muăn*, xác nhận quy tắc văn phong: tin tức dùng ngôi 3 / ngôi 1 gộp (`pin/ngin/pá`), còn khẩu ngữ hội thoại dùng `eh/á`.

### Quy luật hồi chiếu nâng cao (`Smith 1976, MKS 5:165–178` & VOV4)
1. **6 vai trò cú pháp của `gá`** (quy chiếu cho người, vật, địa danh, thực thể siêu nhiên lẫn khái niệm trừu tượng): chủ ngữ (`Gá chai`), tân ngữ trực tiếp (`Á ko gá ai`), tân ngữ gián tiếp (`Vai ám gá hme`), sở hữu sau danh từ (`Hơlong gá`), tân ngữ giới từ (`'báng gá`), và **chủ ngữ lặp chủ đề (*Topic Resumption*) / hồi chiếu liên câu**: *"Ngo Éang gá a kố."* (`MKS 5:169`), *"kơxô̆ ngế tơmối... troh a Quy Nhơn gá hên"* (VOV4).
2. **Đồng sở chỉ / tự thân `xeh / xêh` (`249` lượt: `184` VOV4, `44` TĐ, `20` VXD, `1` SED)**: đứng sau động từ chỉ tác động phản thân hoặc hành động tự nguyện (*"pleăng xêh tơnêi"* — VOV4).
3. **Giới từ sở hữu trang trọng `dêi` (`4.653` lượt — `4.443` VOV4, `90` TĐ, `120` VXD)**: khẩu ngữ ngắn dùng ghép kề `[Vật] + [Chủ]` (`pa gá`), nhưng danh ngữ phức trên VOV4 dùng `dêi` để đánh dấu ranh giới cụm sở hữu dài (*"tơdroăng cheăng pêi ƀă hnoăng cheăng pêi ki nhên dêi tơrêm ngế kăn"*).
4. **Đại từ tương hỗ `dêi pó / dêi rơpó` (`437` lượt: `297` VOV4, `50` TĐ, `90` VXD)**: *"pơtối dêi rơpó"*.
5. **Đại từ gộp thân tộc `má + N` (`MKS 5:176`) & quy tắc cộng vector 4 bit tương hỗ (`MKS 3:115–121`)**: `má o` (em và tôi), `má nhóng` (anh/em rể và tôi), `má Gua` (Gua và tôi); phép hợp ngôi `S₁ + S₂` trong động từ tương hỗ `tơ-V` (`Á + eh -> pá`, `Á + gá -> má`, `Gá + gá -> prếi`, `Pá + gá -> pian/piên`, `Má + vai -> ngian/ngiên`).

---

## 3. Cụm danh từ, Danh hóa, Lượng từ & Hệ phân loại động vật

Cấu trúc cụm danh từ mở rộng (`NP`, *PL-B50 Chart 7.1* & VOV4):
`[Lượng từ (mâu/tâi tâng/rêm)] + [Số từ + (Loại từ)] + Danh từ trung tâm (N) + [Tính từ / Định ngữ] + [Sở hữu (N hoặc dêi + N)] + [Mệnh đề quan hệ (ki + VP)] + [(ki) + Chỉ định (kố / me / tá)]`

1. **Từ quan hệ / xác định `ki` (`9.307` lượt: `9.097` VOV4, `154` TĐ, `36` VXD, `20` SED)**: liên kết mệnh đề quan hệ sau danh từ (`ngế ki rak khôi túa lĕm tro`) và tạo số thứ tự (`ki má môi`).
2. **Ba hình vị danh hóa cú pháp nòng cốt (`MKS 3:122–123` & VOV4)**:
   - **`tơdroăng / tơdróang / tơdroă` (`8.019` lượt — `7.528` VOV4)**: danh hóa hành động, sự kiện, chương trình (*"tơdroăng pơkâ"*, *"tơdroăng rêh ối"*).
   - **`túa` (`1.644` lượt — `1.616` VOV4)**: danh hóa phương thức, mô hình, quy tắc, nơi chốn (*"túa lĕm tro"*, *"rêm ngế pêi môi túa"*).
   - **`kế` (`787` lượt — `690` VOV4)**: danh hóa vật thể, công cụ (*"kế kâ"*, *"kế tơmeăm"*).
3. **Lượng từ số nhiều & phân phối**:
   - **`mâu / mau`** (`6.479` lượt — `6.393` VOV4): các/những.
   - **`khu`** (`2.406` lượt — `2.263` VOV4): nhóm/đoàn/ban ngành/họ loài (`khu xiâm`, `khu pêi chiâk deăng`).
   - **`rêm / tơrêm / rem`** (`838` lượt — `810` VOV4): mỗi/từng (*"rêm hơnăm"*, *"tơrêm ngế"*).
   - **`tâi tâng / tai tang / túm`** (`513` lượt — `451` VOV4): tất cả (*"tâi tâng kơvâ cheăng"*).
4. **Phân loại động vật dân gian (`MKS 5:179–194`, `537` mục)**: Tiếng Xơ Đăng phân lớp động vật (`kuán kia`) dựa theo số chân và môi trường sống: vật nuôi `khu kuán kố pian pấn: monấn`; thú rừng 4 chân `hodrôang aí pún to chêang`; chim 2 chân có cánh `hodrôang aí pếa to chêang, aí moná hã`; côn trùng 6 chân `hodrôang aí 6 to chêang`; sâu bọ nhiều chân `hodrôang aí hen to chêang`; họ rắn `khu pah`; thủy sinh `khu pa têa`; loài hang đất `khu ối tung tonêi`. Loại từ đếm động vật chuẩn là **`to`** (`pơtám to kơpô`), không phải `Kuê̆` như sai sót trong `Data_Tracnghiem` của app cũ.
5. **Cảnh báo xung đột hệ đếm Thứ trong tuần**: Kon Tum truyền thống (*VXD 2008 tr. 537*) tính từ ngày làm việc thứ nhất (*Thứ Hai = `hai môi`, Thứ Ba = `hai péa`, Thứ Tư = `hai pái`, Thứ Năm = `hai pún`*), trong khi hệ học đường mới dịch theo số thứ tự tiếng Việt (`Thứ Hai = Hai péa`, `Thứ Ba = Hai pái`). Giáo viên cần quy ước thống nhất theo địa phương; lưu ý **`Hai hnah` luôn là Hôm qua** còn **`Hai kố` luôn là Hôm nay**.

---

## 4. Cụm động từ (`VP`), Hệ từ, Thì–Thể–Tình thái & Bị động (`châ / tro`)

Công thức chuẩn (*PL-B50 Figure 9.1*):
`pvAdv + vPt (Phủ định/tồn tại) + pVb(-pVb) (Tình thái/TAM) + (Vb-)Vb-Vb (Động từ chuỗi) + [NP] + [i + KQ]`

- **4 kiểu vị ngữ đẳng thức**: (1) `Eq1 Ø` lược hệ từ (*Inai á Duáng*), (2) `Eq2 xê` trong câu phủ định/nghi vấn (`383` lượt, `377` VOV4: *Ôh ti xê to...*), (3) `Eq3 chiang / chiâng` trở thành (*chiâng tơmeăm ôm hyô*), (4) `Eq4 ối` ở tại/còn lại. Hệ từ khẳng định **`cho`** xuất hiện `2.624` lượt trên VOV4 trong văn định nghĩa/chỉ định trang trọng.

### Thống kê tần suất Thì – Thể – Tình thái & Bị động toàn kho (`22.772` đơn vị)

| Chức năng | Hình vị chuẩn & Biến thể | Tổng (`VOV4` / `TĐ` / `VXD` / `SED`) | Quy tắc sử dụng & Ghi nhận đặc thù |
| :--- | :--- | :---: | :--- |
| **Muốn / Sắp / Để** | `va / vâ` | **`4.330`** (`4.065`/`132`/`103`/`30`) | Kiêm tiền động từ *"muốn/sắp"* lẫn liên từ mục đích *"để"* |
| **Đạt được / Bị động hưởng lợi** | **`châ / cha`** | **`3.817`** (`3.694`/`68`/`51`/`4`) | Năng sản bậc nhất trên VOV4 diễn đạt bị động trung tính/tích cực (*"được"*): *"Tơdroăng kố châ mơ’no tơdrêng..."* |
| **Đã / Hoàn thành** | `hiáng / híêng / hiăng / hiă` | **`2.964`** (`2.825`/`54`/`61`/`24`) | VOV4 hầu như nhất quán viết `hiăng` trước động từ |
| **Bị động chịu tác động / Cần** | **`tro`** | **`2.537`** (`2.291`/`125`/`116`/`5`) | Chịu tác động bất lợi (*tro pơreăng*, *tro têa mơhiu*) hoặc đúng chuẩn (*túa lĕm tro*) |
| **Vừa mới / Nữa** | `neố / nếu / nếo` | **`2.041`** (`1.918`/`72`/`37`/`14`) | Tiền vị V = *"vừa mới"* (*nếo tơbleăng*); cuối câu = *"thêm/nữa"* |
| **Có thể / Trở thành** | `chiêng / chiang / chiâng` | **`1.302`** (`1.156`/`85`/`59`/`2`) | Chính tả VOV4 viết nhất quán **`chiâng`** (`chiâng tơ’lêi`, `ôh tá chiâng`) |
| **Cũng / Vẫn** | `xun / xuân / hơnun` | **`1.242`** (`1.189`/`18`/`29`/`6`) | VOV4 viết **`xuân`** sau chủ ngữ |
| **Đang diễn tiến** | `dế` | **`1.112`** (`923`/`141`/`45`/`3`) | Đứng ngay trước động từ/câu tiến triển (*dế rế hía rế rak*) |
| **Phải / Cần** | `athế / thế` | **`940`** (`859`/`32`/`47`/`2`) | VOV4 hay dùng dạng rút **`thế`** (*pơkâ thế tơrŭm krá chêh*) |
| **Xong / Sau đó** | `klei / klêi` | **`901`** (`847`/`21`/`21`/`12`) | Trước/sau V (*chêh pro klêi hồ sơ*); `klêi kơ 'nâi` = *"sau đó"* |
| **Tương lai** | `kô` | **`799`** (`762`/`18`/`14`/`5`) | Đánh dấu kế hoạch/dự báo tương lai (*kô po a 20 chôu*) |
| **Được phép / Đủ sức** | `khoh` / `páng` | `85` (`80`/`1`/`3`/`1`) / `11` (`0`/`3`/`4`/`4`) | `khoh` sống mạnh trên VOV4 (*rah xo khoh tah*); `páng` bảo lưu ở văn bản cổ/từ điển |

---

## 5. Phủ định & Câu nghi vấn (`Chinh & Dịu 2017` + VOV4)

1. **Tần suất các khuôn phủ định**:
   - **`ôh tá / ôh ta`**: **`1.843`** lượt (`1.746` VOV4, `38` TĐ, `40` VXD, `19` SED) — chuẩn thống trị tuyệt đối trên báo chí VOV4.
   - **`ôh ti`**: **`311`** lượt (`210` VOV4, `42` TĐ, `59` VXD).
   - **Phủ định định danh `(ôh) tá/ti xê`**: **`383`** lượt (`377` VOV4).
   - **Cấm đoán (`ma ta` / `pôi ta` / `pôu tá`)**: **`161`** lượt (`79` VOV4, `33` TĐ, `42` VXD, `7` SED).
   - **Chưa (`ta hài / ti hai`)**: `13` lượt trong đối thoại/từ điển; báo chí VOV4 dùng phổ biến tiểu từ phủ nhận tồn tại/hoàn thành **`bu`** (*"bu châ 7,91%"*, *"bu ối to lâi"*).
2. **Hệ thống `56` mẫu nghi vấn chuẩn (`Nguyễn Văn Chinh & Y Dịu 2017`) đối chiếu VOV4**:
   - **Phân biệt `klai` vs `kilai` (`166` lượt: `126` VOV4, `11` TĐ, `15` VXD, `14` SED)**: `klai / ki klâi` hỏi cái chưa xác định tập chọn (*Ka kơchai klai?* — Ăn rau gì?); `kilai` hỏi lựa chọn trong tập đã biết (*Ếu kilai ó rơhú ta?* — Áo nào em thích hơn?).
   - **Tiểu từ trọng tâm `há` khi đảo từ hỏi lên đầu câu (`Chinh & Dịu tr. 28`)**: `U lai há pơlê eh?` (Làng anh ở đâu ấy nhỉ?).
   - **Trạng ngữ nghi vấn `ti lai / ti lâi` (`70` lượt: `47` VOV4, `5` TĐ, `11` VXD, `7` SED)**: đứng đầu câu = *tại sao* (`Ti lai pó trôh a kố?`); đứng sau vị từ = *thế nào* (`Gá chai ti lai?`, `kuăn pơlê kô rah xo hdrê ti lâi` — VOV4).
   - **Các khuôn hỏi khác**: Có/Không **`(a) hôm`** (`110` lượt, `50` VOV4) & **`a hai / hai`** (*đã... chưa?*); Ai **`kơbố`** (`71` lượt, `33` VOV4); Bao nhiêu **`to lai / to lâi / tơkéa lai`** (`136` lượt, `108` VOV4 — đặt sau tính từ hỏi mức độ: `Ton to lai?`, `Kơna to lai?`); Ở đâu **`u lai / u lâi`** (`19` lượt); Tuyển chọn **`lo`** (`1.202` lượt, `1.055` VOV4); Tiểu từ tình thái cuối câu hỏi **`hôm cho / hôm ‘lo`** (phải không), **`‘lo`** (chắc hẳn), **`ẽ`** (à/ư), **`hôu`** (nhé).

---

## 6. Câu phức & Các cặp liên từ đẳng lập – phụ thuộc trên VOV4

| Cấu trúc / Liên từ | Ý nghĩa tiếng Việt | Tần suất (`VOV4` / Tổng) | Câu dẫn chứng nguyên văn & Nguồn VOV4 |
| :--- | :--- | :---: | :--- |
| **`ôh tá xê to ... mê ối ...`** | Không những ... mà còn ... | **`111`** / `111` | *"Mâu vâi o hok tro ôh tá xê to hriâm tơ’nôm môi nâl mê ối châ châ tăng plĕng rơkong tơpui..."* ([VOV4](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/co-yao-ka-duys-nge-ki-rak-khoi-tua-lem-tro-tio-khoi-vai-kra-nah-kho-535184.vov4)) |
| **`rế ... rế ...`** (`rế hía rế`: `170` VOV4) | Càng ... càng ... / Ngày càng | **`263`** / `265` | *"Quy Nhơn rế hía rế ai hên kơdrâm tơmối tâ"* ([VOV4 Quy Nhơn](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/quy-nhon-kal-tonom-troang-hola-gum-am-cheang-ka-a-kong-mang-534739.vov4)) |
| **`hlối ... hlối ...`** | Vừa ... vừa ... | `17` / `19` | *"klŏng tôh têa mê hlối iâ hlối tâi liăn on tơhrik, hlối hmâ lĕm..."* ([VOV4](https://vov4.vov.vn/xodang/pei-chiak-nha-nong/rak-konhong-tea-rak-tung-la-ngia-dreh-am-tay-nguyen-518347.vov4)) |
| **`laga`** | Nhưng / Tuy nhiên | **`199`** / `199` | *"Laga, tơtêk cheăng kâ bu châ 7,91%, iâ tâ hên tâng pơchông ƀă pơkâ 10,02%."* ([VOV4 Dak Lak](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/dak-lak-cha-poka-totek-cheang-ka-loi-10-tung-honam-2027-534786.vov4)) |
| **`kơnôm (ai)`** | Nhờ vào / Nhờ có | **`202`** / `202` | *"Pơhlêh tơdroăng ki kơnôm to a mâu tơmeăm ki rôe a kơchơ..."* ([VOV4 Cà phê](https://vov4.vov.vn/xodang/pei-chiak-nha-nong/kodroh-koxo-lian-ba-monhong-pet-tonian-loang-kophe-532930.vov4)) |
| **`tâng / tang`** | Nếu ... | `865` / **`976`** | *"tâng vâ pơchông ƀă hơnăm 2025"* (VOV4) |
| **`xúa / xua (kơ)`** | Vì / Bởi vì | `1.560` / **`1.693`** | *"xua 8 sào á pêi châ hrĭng tâ̆n..."* ([VOV4](https://vov4.vov.vn/xodang/pei-chiak-nha-nong/lam-dong-rak-tro-khat-kopong-pet-po-troang-te-krui-koxai-ngi-kong-tea-e-532239.vov4)) |
| **`me lua / méluâ ... (la ...)`** | Mặc dù / Tuy ... nhưng ... | `13` / `29` | *"Méluâ hiăng krâ tro klăng 75 hơnăm, la pôa Thông Long xuân ối pêi..."* ([VOV4 Lâm Đồng](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/khu-yah-bok-tiu-ki-hgian-dei-pole-pola-hdrong-cham-a-lam-dong-534075.vov4)) |
| **`'báng / 'bă / ƀă`** | Và / Với / Bằng | `7.381` / **`7.666`** | VOV4 dùng **`ƀă`**; `Tu_Dien` dùng **`'bă`**; VXD 2008 & SED 1976 dùng **`'báng`** |
| **Tiểu từ kết quả `i + Adj/V`** | Làm cho / Để mà | `1.308` / **`1.583`** | *"pêi tâi i hiâm tâi mơno tơná"* (VOV4); *"pro i tro"* (`Tu_Dien`) |

---

## 7. Hình thái học phụ tố (`Smith 1969, MKS 3:108–129` & `QĐ 748/2023`)

1. **Tiền tố gây khiến `PO-` (`pơ-`: `121` loại / `17.459` lượt VOV4; `mơ-`: `113` loại / `9.437` lượt VOV4)**: `pơ-` gắn trước phụ âm đầu vô thanh (`pơhía`, `pơklêi`, `pơkrá`), `mơ-` gắn trước phụ âm đầu hữu thanh hoặc nguyên âm kèm hữu thanh hóa một số âm gốc (`chiang -> mơjiâng`, `tang -> mơdang`, `tot -> mơdot`).
2. **Tiền tố tương hỗ `tơ-` (`239` loại / `24.340` lượt VOV4)**: biến hai mệnh đề đối xứng thành chủ thể kép + `tơ-V (+ dêi pó)` (*Prếi tơvéang dêi pó*).
3. **Trung tố danh hóa công cụ / kết quả `-ƠN-` (`T55–T58`)** kiểm chứng trực tiếp qua tần suất ngữ liệu: **`tơná`** (`393` lượt), **`kơdrum`** (`230` lượt — giải cụm `*kơnrum -> kơdrum` trên cả VOV4 lẫn VXD 2008), **`kơnang`** (`10`), **`tơnap`** (`7`), **`hơnóang`** (`7` — chuyển `xơn- -> hơn-`), **`kơnep`** (`5`), **`tơnok`** (`2`), **`kơnea`** (`2`), **`kơnêa`** (`1` trên VOV4 — chuyển `dơn- -> kơn-`).
4. **Tiền tố tình thái bất lợi `lơ-` (*Undesirable*, `6` loại / `19` lượt VOV4: `lơgât` `11`, `lơtrik` `4`, `lơtro` `3`...)**: tiền tố duy nhất gắn được trước từ song tiết tạo từ 3 âm tiết (`lơkơdê`), biểu thị điều đáng sợ/lỡ xảy ra (`lơkat`, `lơka`, `lơhlo`, `lơpui` — *MKS 3:125*, `QĐ 748/2023`).
5. **Tiểu phụ tố khác**: `kơ-` từ mượn (*cái*: `kơxô̆`, `kơphế`, `kơmái`), `tơ-` tách số đếm (`tơmôi`, `tơbéa`), `mơ-/ma` số thứ tự (`mơmôi`, `mơpéa`).

---

## 8. Động từ chuỗi (*Serial Verb Constructions — SVC*) trên `1.920` bài VOV4

Phân tích cặp động từ liền kề trong cùng một tiểu cú trên `1.920` bài VOV4 xác nhận **động từ chuỗi (`V₁ + V₂`) không dùng liên từ nối ở giữa** là cơ chế cú pháp cốt lõi để diễn đạt **kết quả, hướng vận động – mục đích, và bị động/đạt được hành động**:

| Nhóm cú pháp SVC | Mẫu `V₁ + V₂` | Tần suất VOV4 | Ý nghĩa cấu trúc | Dẫn chứng nguyên văn trên VOV4 |
| :--- | :--- | :---: | :--- | :--- |
| **Hành động – Kết quả / Triển khai** | **`pêi pro`** | **`974`** | làm + tạo thành → *thực hiện / triển khai* | *"Tơdroăng pêi pro tŏng gum dêi Chin phuh pêi pro kêi mâu tơdroăng pơkâ..."* ([VOV4 Thời sự](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/nge-pro-xiam-hne-ngan-tonei-tea-hne-mohno-pohleh-neo-tua-ki-cheh-pro-todroang-pei-pro-tong-gum-honam-2027-535718.vov4)) |
| **Hành động – Xuất kết quả** | **`pêi lo`** | **`318`** | làm + ra/thoát → *sản xuất / tạo ra sản lượng* | *"Mâu tơmeăm pêi lo ki xiâm vâ tối ki tâk..."* ([VOV4 Dak Lak](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/kova-chiak-deang-ba-hyoh-kong-prai-dak-lak-pei-reng-va-the-klei-todroang-poka-pei-tak-3-khe-monui-honam-535715.vov4)) |
| **Hoàn tất hành động** | **`pêi klêi`** | **`34`** | làm + xong → *hoàn thành nhiệm vụ* | *"tơkŭm kơxêng kiâ mố đô̆i châ tơbleăng pêi klêi"* ([VOV4 Lâm Đồng](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/ing-todroang-dei-nge-leng-hneang-hdroi-lam-dong-tang-cha-xo-3-koxeng-kia-mo-doi-534463.vov4)) |
| **Hành động – Sinh lợi** | **`pêi kâ`** | **`25`** | làm + ăn → *kiếm sống / thu nhập lao động* | *"liăn mơhá hnoăng pêi cheăng... kơlo liăn khế pêi kâ"* ([VOV4 Quốc hội](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/vi-ban-pokua-cheang-kuok-hoi-moi-tuan-am-tak-todroang-ka-lian-tong-gum-ba-mau-kan-hoi-dong-kuan-pole-535648.vov4)) |
| **Vận động – Đích / Mục đích** | **`lăm troh`** | **`96`** | đi + đến → *trực tiếp tới tận nơi* | *"cho mâu ngế ki apoăng lăm troh tơrêm hngêi trăng..."* ([VOV4 Đà Nẵng](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/da-nang-potoi-modek-hnoang-cheang-dei-kra-pole-kan-pokua-tung-pei-pro-hnoang-cheang-xiam-tonei-tea-534783.vov4)) |
| **Vận động – Quan sát / Khảo sát** | **`lăm ngăn`** | **`81`** | đi + xem → *đi kiểm tra / tìm kiếm / tham quan* | *"Đô̆i K75... hiăng pêi pro 32 rôh lăm ngăn..."* ([VOV4 Lâm Đồng](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/ki-oh-ta-kai-piu-dei-todroang-cheang-pei-tha-500-hai-mang-a-lam-dong-533522.vov4)) |
| **Vận động – Lao động / Học tập** | **`lăm pêi` / `lăm hriâm`** | `44` / `30` | đi + làm / đi + học → *đi lao động / đi học* | *"mâu ngế ki tro pơlông lăm pêi cheăng a kong têa ê"* ([VOV4 Gia Lai](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/vai-kodrai-mo-doi-gak-tokang-kong-gia-lai-todjuom-iva-hbra-modat-te-modro-monge-534323.vov4)); *"Hơnăm apoăng lăm hriâm hngêi trung..."* ([VOV4 Sức khỏe](https://vov4.vov.vn/xodang/iva-suc-khoe/ai-re-hen-vai-neng-ngoa-oh-ta-toleang-lem-525197.vov4)) |
| **Xuất phát / Trở về – Hành động** | **`troh lăm` / `lo lăm` / `vêh pro` / `chu troh`** | `36` / `26` / `19` / `16` | đến-đi / ra-đi / về-làm / xuống-tới | *"lo vêh ing Hà Nội, lo lăm veăng Măng tĭng..."* ([VOV4 APEC](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/poa-to-lam-kan-xiam-pokua-hne-ngan-dang-kan-xiam-hne-ngan-tonei-tea-lo-lam-veang-mang-ting-leh-khu-ra-kan-xiam-apec-2026-a-sinua-534912.vov4)); *"vêh pro kơnâng tro têa mơhiu tơhnâp"* ([VOV4](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/tonian-tung-mau-toang-hngei-hnoang-cheang-tha-quang-trung-a-dak-lak-535041.vov4)) |
| **Đạt được / Bị động + Động từ** | **`châ xo` / `châ pêi` / `châ tơkŭm` / `châ tơbleăng` / `châ ngăn` / `châ pro` / `châ hriâm` / `châ kâ` / `châ pơkâ` / `châ mơnhông`** | `140` / `67` / `60` / `47` / `46` / `44` / `36` / `30` / `30` / `28` | được + nhận / làm / tổ chức / công bố / thấy / học / ăn / quy định / phát triển | *"rĕng châ xo liăn ngân..."* (VOV4); *"rôh apoăng vâi châ hriâm pơchuât chư, hriâm chêh"* ([VOV4 Khánh Hòa](https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/mau-thai-co-hne-chu-tobeng-todroang-roke-pleng-tung-la-ngia-a-kopong-kong-angei-khanh-hoa-535246.vov4)) |

---

## 9. So sánh định lượng 2 văn phong VOV4: Dân gian–Văn hóa–Kịch vs Thời sự–Chính sách–Kinh tế

Đối chiếu mật độ trên mỗi **`1.000` từ** giữa **nhóm Dân gian – Văn hóa – Sân khấu truyền thanh (`634` bài · `2.499` câu văn xuôi · `80.145` từ)** và **nhóm Thời sự – Chính sách – Nhà nông – Sức khỏe – Nông thôn mới – Phát thanh (`1.286` bài · `8.587` câu văn xuôi · `311.448` từ)** bộc lộ sự phân tầng phong cách rõ rệt:

| Chỉ số ngữ pháp | Dân gian–Văn hóa–Kịch (`Lượt` / `/1.000 từ`) | Thời sự–Chính sách–Kinh tế (`Lượt` / `/1.000 từ`) | Xu hướng lệch văn phong & Ý nghĩa sư phạm |
| :--- | :---: | :---: | :--- |
| **Giới từ sở hữu `dêi`** | `1.378` (**`17,19`**) | `3.065` (`9,84`) | Văn hóa–Kịch dùng `dêi` cao gấp **`1,75` lần** để nhấn sở hữu trang trọng/kể chuyện truyền thống |
| **Danh hóa mô hình/lối sống `túa`** | `580` (**`7,24`**) | `1.036` (`3,33`) | Cao hơn **`2,17` lần** trong văn hóa (*khôi túa*, *túa lĕm tro*, *túa rêh ối*) |
| **Hệ từ định danh `cho`** | `718` (**`8,96`**) | `1.906` (`6,12`) | Cao hơn **`1,46` lần** khi giải thích nguồn gốc sự tích *Hơ'muăn* & nghi lễ (*... cho tơmeăm kơnía*) |
| **Danh hóa sự việc `tơdroăng`** | `1.839` (**`22,95`**) | `5.689` (`18,27`) | Văn kể/kịch giàu chuỗi giải thích sự tình trừu tượng |
| **Đại từ ngôi 3 nhiều `vâi`** | `445` (**`5,55`**) | `1.186` (`3,81`) | Truyện dân gian hay quy chiếu cộng đồng/người xưa (*vâi krâ nah*) |
| **Từ quan hệ `ki`** | `2.063` (**`25,74`**) | `7.034` (`22,58`) | Cả hai đều đậm đặc, cao hơn nhẹ ở văn miêu tả văn hóa |
| **Bị động chịu tác động `tro`** | `583` (**`7,27`**) | `1.708` (`5,48`) | Cao hơn trong kịch/truyện kể xung đột nhân vật & giáo huấn |
| **Đại từ ngôi 3 ít `gá`** | `38` (`0,47`) | `363` (**`1,17`**) | Thời sự dùng `gá` lặp chủ đề báo cáo số liệu cao gấp **`2,49` lần** |
| **Tăng tiến `rế hía rế`** | `17` (`0,21`) | `153` (**`0,49`**) | Báo cáo kinh tế–xã hội dùng nhiều cấu trúc *"ngày càng phát triển"* (**`2,33` lần**) |
| **Bị động tích cực `châ`** | `644` (`8,04`) | `3.045` (**`9,78`**) | Thời sự/chính sách ưu tiên diễn đạt thành quả, chỉ tiêu *"được thực hiện/đạt"* |
| **Phủ định chuẩn `ôh tá`** | `315` (`3,93`) | `1.431` (**`4,59`**) | Tin thời sự/y tế nhiều câu khuyến cáo, bác bỏ chuẩn |
| **Ngôi 1 đôi trừ `má` / ngôi 1 ít `á`** | `má` `169` (`2,11`) / `á` `162` (`2,02`) | `má` `852` (`2,74`) / `á` `609` (`1,96`) | Khá cân bằng; `laga` (`0,51` vs `0,51`) và `kơnôm` (`0,50` vs `0,52`) ổn định cả 2 thể loại |

---

## 10. Cụm từ cố định & Cơ chế tạo thuật ngữ hiện đại trên VOV4

Trích xuất thống kê n-gram 2–4 âm tiết trên `1.920` bài VOV4 (ngưỡng `>= 4` bài và `>= 6` lượt, lưu đủ `1.800` cụm kèm cột `Goi_Y_Nghia_Viet_Giong_VOV` tại Sheet 5 `Cum_Tu_Va_Thuat_Ngu_VOV4`, cùng **`212`** câu báo chí song ngữ VOV4↔VOV tại Sheet 6 `Kho_Cau_Mau_Song_Ngu` và **`1.755`** từ đơn mới/biến thể KWIC chờ chốt nghĩa tại Sheet 8 `Tu_Don_Moi_Giong_Tu_VOV4_KWIC` của [tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx](tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx)) cho thấy **6 khuôn mẫu cấu tạo thuật ngữ hiện đại** hoàn toàn bằng chất liệu Xơ Đăng:

| Khuôn cấu tạo thuật ngữ | Cụm tiêu biểu trích từ top VOV4 (Số lượt / Số bài) | Miền ngữ nghĩa |
| :--- | :--- | :--- |
| **Ghép danh từ hành chính `[tơ-N] + [N]`** | `kong pơlê` (`2.568` / `1.174`), `tơnêi têa` (*đất nước*, `1.620` / `747`), `kuăn pơlê` (*nhân dân*, `1.998` / `843`), `kuăn ngo` (*đồng bào DTTS*, `633` / `378`), `pơlê pơla` (`479` / `345`) | Hành chính & Cộng đồng |
| **Chức danh công vụ `kăn / ngế + (xiâm) + hnê ngăn`** | `hnê ngăn` (*lãnh đạo/chỉ đạo*, `1.152` / `504`), `kăn xiâm` (*thủ trưởng/cấp trên*, `717` / `258`), `xiâm hnê ngăn` (`615` / `296`), `kăn xiâm hnê ngăn` (`391` / `226`), `pơkuâ hnê ngăn` (`297` / `226`), `ngế pro xiâm hnê` (*Thủ tướng/người đứng đầu*, `223` / `157`) | Tổ chức & Chính trị |
| **Danh hóa hành động `tơdroăng + VP/NP`** | `tơdroăng rêh ối` (*đời sống*, `399` / `296`), `tơdroăng cheăng` (*công việc/nhiệm vụ*, `494` / `326`), `tơdroăng nếo ai` (*tin tức mới*, `264` / `191`), `hnoăng cheăng` (`438` / `282`) | Đời sống & Truyền thông |
| **Danh hóa chuẩn mực `túa + Adj / VP`** | `túa lĕm tro` (*bản sắc văn hóa tốt đẹp*, `544` / `267`), `tơkŭm po` (*tổ chức hội nghị/sự kiện*, `478` / `368`) | Văn hóa & Mô hình |
| **Cụm số nhiều `mâu + N`** | `mâu tơdroăng` (`1.196` / `727`), `mâu ngế` (`576` / `346`), `mâu tơdroăng nếo ai` (`145` / `145`) | Lượng hóa khái quát |
| **Cụm kinh tế nông thôn `V/N + kâ / chiâk`** | `pêi cheăng` (`1.276` / `669`), `pêi pro` (`974` / `580`), `cheăng kâ` (*kinh tế/làm ăn*, `534` / `335`), `chiâk deăng` (*nông nghiệp/nương rẫy*, `495` / `260`) | Kinh tế – Nông nghiệp |

---

## 11. Quy ước biên tập ứng dụng dạy – học cho giáo viên

1. **Giữ phân tách phương ngữ nhưng thống nhất Unicode NFC & dấu breve (`˘`)**: tuyệt đối không gõ nhầm caron (`ě, ǒ, ǎ, ǐ, ǔ`) thay cho breve (`ĕ, ŏ, ă, ĭ, ŭ`).
2. **Thừa nhận 3 dòng chính tả chuẩn lịch sử – đương đại & tách biệt 3 nhánh địa phương gần**:
   - *Chuẩn chung (Sheet 2 `Tu_Vung_Viet_Xo_Dang`)*: ghi rõ **Chuẩn Kon Tum/DakTo (`-ng/-m/-n`, `'b`, `hiáng`, `'báng`)** song song **Biến thể Tu Mơ Rông/VOV4 (`-ă/-ŏ`, `ƀ`, `hiăng`, `ƀă`, `tơdroăng`, `mâu`, `châ`, `chiâng`, `ôh tá`, `laga`, `kơnôm`)**, cùng bản **SIL 1976** (`mă`, `ngin`, `pin`, `neố`).
   - *Nhánh địa phương Xơ Đăng (Sheet 4 `Tu_Vung_Nhom_Dia_Phuong_Xo_Dang`)*: tách riêng **Tơ Đrá (`tdr`)**, **Ca Dong (`kxy`)**, **Mơ Nâm (`moo`)**; tuyệt đối không trộn ngoại ngữ gần (`Hrê, Halang, Jeh, Rơ Ngao, Cua, Hadang, Bahnar, Jrai`) vào tiếng Xơ Đăng.
3. Quy trình gộp kho, danh mục nguồn và hướng dẫn 4 tầng tự kiểm tra quy trình được trình bày chi tiết trong [bao-cao-kiem-duyet-cho-giao-vien.md](bao-cao-kiem-duyet-cho-giao-vien.md).
