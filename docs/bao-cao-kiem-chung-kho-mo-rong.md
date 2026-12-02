# Báo Cáo Kiểm Chứng Kho Dữ Liệu Mở Rộng (25.801 Dòng — Tiếng Xơ Đăng)

**Ngày kiểm chứng:** `27/11/2026` · **Kho kiểm định:** [tu-dien-xo-dang-tong.xlsx](tu-dien-xo-dang-tong.xlsx) (`6` sheet mở rộng)  
**Bộ kiểm chứng tự động:** [verify-expanded-corpus.mjs](../scripts/dictionary-audit/verify-expanded-corpus.mjs) · **Báo cáo chính giáo viên:** [bao-cao-kiem-duyet-cho-giao-vien.md](bao-cao-kiem-duyet-cho-giao-vien.md)

---

## 1. Tóm tắt 30 giây — Bảng kết quả kiểm chứng `6` sheet mở rộng (`25.801` dòng)

Mỗi dòng trong `6` sheet mở rộng đều được phân vào đúng **3 giỏ loại trừ nhau** (`Chính xác` + `Chờ chốt nghĩa` + `Cảnh báo/Giữ chỗ` = `Tổng dòng`), **không đếm lặp**:

| Sheet mở rộng trong `tu-dien-xo-dang-tong.xlsx` | Tổng dòng | Chính xác (Sẵn dùng) | Đúng mặt chữ, chờ chốt nghĩa | Cảnh báo nhiễu / Giữ chỗ | Kết luận nhanh |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`Tu_Vung_Hoc_Thuat_IPA`** | `4.023` | **`3.804`** (`94,6%`) | `0` | `219` | `1.187` khớp `VXD2008` + `2.617` mục Anh–IPA mới `Tier A`; `219` loài `?` chưa định danh |
| **`Tu_Vung_Dia_Phuong_Xo_Dang`** | `885` | **`720`** (`81,4%`) | `0` | `165` | `710` Tơ Đrá `Tier A` + `10` Ca Dong sạch; tách riêng `162` đầu mục Wiktionary thiếu nghĩa + `3` mảnh cắt Ca Dong |
| **`Cum_Tu_Thuat_Ngu_VOV4`** | `1.800` | **`35`** (`1,9%`) | **`1.734`** | `31` | `35` cụm VOV4 đã chốt nghĩa tự đủ; `835` cụm có gợi ý ghép từ + `899` cụm chưa có nghĩa Việt; `31` mảnh cắt/chức danh tràn |
| **`Kho_Cau_Mau_Song_Ngu`** | `6.252` | **`4.668`** (`74,7%`) | `1.584` (`Tier B`) | **`0`** | `4.456` câu `Tier A` + `212` câu báo VOV4↔VOV sạch tuyệt đối; `1.584` câu App/Wiki sạch chờ rà |
| **`Kho_Cau_VOV4_Day_Du`** | `11.086` | **`11.016`** (`99,4%`) | `0` | `70` | **`0`** boilerplate chân trang; `7.826` câu gắn nhãn ngữ pháp từ `1.920` bài; `70` câu ngắn/tên riêng thiếu dấu Xơ Đăng |
| **`Tu_Don_VOV4_KWIC_Cho_Duyet`** | `1.755` | **`252`** (`14,4%`) | **`1.089`** (`173 P1`) | `414` | `218` biến thể `VXD2008` (`>= 4` chữ cái) + `34` từ gióng VOV/câu chuẩn; `414` bẫy đồng âm/vay mượn ngắn cần xem KWIC |
| **TỔNG KHO MỞ RỘNG** | **`25.801`** | **`20.495`** (`79,4%`) | **`4.407`** | **`899`** | **Vốn từ/cụm sẵn dùng: `4.811` mục** (`3.804 + 720 + 35 + 252`) · **Kho câu sạch: `15.684` câu** (`4.668 + 11.016`) |

> [!NOTE]
> Kiểm tra toàn vẹn toàn cục trên `25.801` dòng: **`100%` Unicode NFC (`allCellsNfc = true`)**, **`0` boilerplate chân trang web VOV4**, **`0` rò rỉ ngôn ngữ ngoài Xơ Đăng** (1 ca nhắc từ `"Rengao"` ở dòng `2851` `rəŋɛ̰o` là tên gọi dân tộc Rơ Ngao bằng tiếng Xơ Đăng từ `SEALANG`), và chỉ **`2` ký tự caron** còn trong đúng `1` trích dẫn gốc báo VOV4 (`Cum_Tu_Thuat_Ngu_VOV4` dòng `1697`: `Túa lěm tro` / `Mơhno lěm ro`).

---

## 2. Quy trình kiểm chứng 5 cổng & Lệnh tái lập

```mermaid
flowchart LR
    C1["Cổng 1: Toàn vẹn OOXML, Unicode NFC, 0 caron, 0 boilerplate"] --> C2["Cổng 2: Tách 29 P0 & ngoại ngữ anh em (hre/hal/ren/jeh/cua/hadang)"]
    C2 --> C3["Cổng 3: Đối chiếu nội bộ VXD2008 + SEALANG/Lexibank/MKS"]
    C3 --> C4["Cổng 4: Chặn đồng âm ngắn, từ mượn & mảnh cắt n-gram VOV4"]
    C4 --> C5["Cổng 5: Kiểm chứng sống trên Web & Tài liệu mở (27/11/2026)"]
```

Lệnh tái lập 100% số liệu trên máy cục bộ (chỉ đọc [tu-dien-xo-dang-tong.xlsx](tu-dien-xo-dang-tong.xlsx)):

```powershell
node scripts/dictionary-audit/verify-expanded-corpus.mjs
npx vitest run tests/unit/verify-expanded-corpus.test.ts
```

---

## 3. Các vốn từ CHÍNH XÁC rút ra được từ kho mở rộng (`4.811` mục từ/cụm + `15.684` câu)

### 3.1. Từ đơn & biến thể chính tả VOV4 chính xác từ `Tu_Don_VOV4_KWIC_Cho_Duyet` (`252` mục)
Gồm **`218` biến thể chính tả VOV4–DakTo** khớp khung âm chuẩn `VXD2008` (`EXACT_SKELETON`, `HIGH`, dài `>= 4` chữ cái) và **`34` từ đơn gióng báo VOV / câu song ngữ** đạt ngưỡng tin cậy cao (`>= 10` bài báo & `sc >= 0,60` hoặc `co >= 3` & `dice >= 0,45`):

| Từ VOV4 | Tần suất VOV4 | Nghĩa tiếng Việt chuẩn | Cơ sở kiểm chứng chắc chắn |
| :--- | :---: | :--- | :--- |
| **`pơkeăng`** | `1.332` | thuốc *(biến thể `pơkéang`)* | `VXD2008 tr.535` (`EXACT_SKELETON`, `HIGH`) + KWIC y tế |
| **`pơkuâ`** | `1.320` | chỉ huy / lãnh đạo *(`pơkua`)* | `VXD2008 tr.121, 339` + `SEALANG /pəkuə/` |
| **`kơpong`** | `1.307` | vùng | Gióng báo VOV (`190 bài`, `sc=0,882`) + `SEALANG /kəpɔŋ/` |
| **`pêt`** | `1.304` | trồng / cấy *(`pet`)* | Gióng báo VOV (`79 bài`, `sc=0,875`) + `VXD2008 tr.106, 556` |
| **`tơkŭm`** | `1.117` | tổ chức / quy tập *(`tơkúm`)* | Gióng báo VOV (`206 bài`, `sc=0,931`) + `SEALANG /təkuəm/` |
| **`pơreăng`** | `1.030` | dịch bệnh *(`pơréang`)* | `VXD2008 tr.169` (`EXACT_SKELETON`, `HIGH`) |
| **`tê`** | `952` | bán *(`te`)* | Gióng câu song ngữ (`4/8`, `dice=0,4706`) + `VXD2008 tr.36` |
| **`râ`** | `784` | cấp (chính quyền) / tầng *(`ra`)* | Gióng báo VOV (`94 bài`, `sc=0,62`) + `VXD2008 tr.514` |
| **`tăng`** | `681` | tìm | Gióng báo VOV (`120 bài`, `sc=0,695`) |
| **`khăm`** | `647` | khám bệnh *(`kham`)* | `VXD2008 tr.319` (`EXACT_SKELETON`, `HIGH`) |
| **`hbrâ`** | `645` | đề phòng *(`hbra`)* | `VXD2008 tr.207` (`EXACT_SKELETON`, `HIGH`) |
| **`lâp`** | `569` | khắp / cả *(`lap`)* | Gióng câu song ngữ (`3/6`, `dice=0,50`) + `SEALANG /lap/` |
| **`kiâ`** | `491` | thú / di hài *(`kia`)* | Gióng câu song ngữ (`3/5`, `dice=0,60`) + `VXD2008 tr.525` |
| **`mơdât`** | `450` | can ngăn / ngăn chặn *(`mơdat`)* | `VXD2008 tr.87–88` (`EXACT_SKELETON`, `HIGH`) |
| **`bêng`** | `430` | phường | Gióng báo VOV (`93 bài`, `high`, `sc=2,219`) |
| **`tơdrêng`** | `400` | lập tức / ngay *(`tơdreng`)* | `VXD2008 tr.344, 407` (`EXACT_SKELETON`, `HIGH`) |
| **`hdrê`** | `371` | loại / hạt giống *(`hdre`)* | Gióng câu song ngữ (`6/9`, `dice=0,4615`) + `VXD2008 tr.270` |
| **`nhên`** | `364` | kĩ / rõ *(`nhen`)* | `VXD2008 tr.329, 480` (`EXACT_SKELETON`, `HIGH`) |
| **`inâi`** | `352` | tên *(`inai`)* | `VXD2008 tr.516` + `SEALANG /ʔinaj/ "name"` |
| **`mơ-eăm`** | `295` | chịu khó / cố gắng *(`mơ-éam`)* | `VXD2008 tr.125, 144` (`EXACT_SKELETON`, `HIGH`) |
| **`kơtiê`** | `283` | nghèo | Gióng báo VOV (`27 bài`, `high`, `sc=0,72`) |
| **`kơdrum`** | `228` | vườn / rào vườn | Gióng câu song ngữ (`6/7`, `dice=0,6316`) + `SEALANG /kədrum/` |
| **`rôe`** | `220` | mua / sắm *(`roê`)* | Gióng câu song ngữ (`26/27`, `dice=0,8966`) + `VXD2008 tr.392` |
| **`achê`** | `207` | kề / gần *(`ache`)* | `VXD2008 tr.313` + `SEALANG /ʔacɛ/ "close, near"` |
| **`pleăng`** | `192` | biếu / dâng / hiến *(`pléang`)* | `VXD2008 tr.61, 163` (`EXACT_SKELETON`, `HIGH`) |
| **`kơtâu` · `kơnâ` · `kơchâi` · `koăng` · `rơxế`** | `165–179` | bản làng/chạy · đắt · rau · cồng · xe | `VXD2008 tr.36, 146, 197, 473, 591` (`EXACT_SKELETON`, `HIGH`) |

### 3.2. Cụm từ hiện đại & thuật ngữ VOV4 chính xác từ `Cum_Tu_Thuat_Ngu_VOV4` (`35` cụm đã xác thực nghĩa + `835` gợi ý ghép từ)

| Cụm từ Xơ Đăng VOV4 | Nghĩa tiếng Việt chuẩn | Số bài / Lượt | Nhóm ngữ nghĩa |
| :--- | :--- | :---: | :--- |
| **`kong pơlê`** | tỉnh | `1.174` / `2.568` | Hành chính & Quản trị |
| **`kuăn pơlê`** | người dân | `843` / `1.998` | Xã hội & Đời sống |
| **`kuăn ngo` · `kuăn ngo tơná`** | dân tộc · dân tộc mình | `378` / `633` · `23` / `26` | Xã hội & Đời sống |
| **`tơkŭm po`** | tổ chức | `368` / `478` | Xã hội & Đời sống |
| **`xiâm hnê ngăn` · `kăn xiâm hnê ngăn`** | tổng bí thư | `296` / `615` · `226` / `391` | Hành chính & Quản trị |
| **`túa lĕm tro`** | văn hóa / bản sắc văn hóa | `267` / `544` | Văn hóa & Dân gian |
| **`rơtal liăn`** | tỷ đồng | `129` / `172` | Xã hội & Đời sống |
| **`kơxêng kiâ`** | hài cốt | `121` / `267` | Xã hội & Đời sống |
| **`kâ koi ối pơtê` · `ối pơtê`** | nội trú | `52` / `103` · `73` / `137` | Xã hội & Đời sống |
| **`kơpong pêt` · `mah kơxô kơpong pêt`** | vùng trồng · mã số vùng trồng | `79` / `148` · `30` / `61` | Nông nghiệp & Thiên nhiên |
| **`pơkuâ ngăn lêng`** | bộ quốc phòng | `47` / `58` | Hành chính & Quản trị |
| **`chêng koăng` · `ếo pơtâk`** | cồng chiêng · thổ cẩm | `63` / `138` · `33` / `69` | Văn hóa & Dân gian |
| **`cheăm tơkăng kong`** | xã biên giới | `40` / `49` | Hành chính & Quản trị |
| **`tơrŭm môi tuăn` · `mơnhên inâi`** | đại đoàn kết · định danh | `36` / `50` · `44` / `55` | Xã hội & Đời sống |
| **`phon rơvât` · `kâ hmê` · `ngê kơxô`** | phân bón · bữa cơm · công nghệ số | `27/36` · `26/43` · `26/36` | Đời sống – Nông nghiệp – Công nghệ |
| **`kuăn pơlê loi tơngah` · `loăng plâi sầu riêng`** | người có uy tín · cây sầu riêng | `15/26` · `13/22` | Xã hội & Nông nghiệp |

### 3.3. Vốn từ học thuật IPA (`3.804` mục chuẩn `Tier A`) & Nhánh địa phương (`720` mục chuẩn)
- **`Tu_Vung_Hoc_Thuat_IPA` (`3.804` / `4.023` đạt chuẩn):** gồm **`1.187` mục đối chiếu chéo khớp `VXD2008`** và **`2.617` mục Anh–IPA mới `Tier A`** chưa có trong từ điển Việt–Xơ Đăng 2008 (tiêu biểu từ `SEALANG Smi2000`: `pəbiəm` *"ability, talent"*, `ciəŋ / hrɔ / kaj` *"able (preverb)"*, `pəpeŋ` *"above, on top"*, `ʔa̰m` *"give, offer"*, `lap` *"throughout"*, `ʔaw.T / á` *"I"* từ `Lexibank`/`MKS`, cùng các loài sinh vật định danh rõ trong `MKS 5` như `Pliam lopêi`, `Hlá rochia`, `Hloi kopôu`, `Kotón trống`).
- **`Tu_Vung_Dia_Phuong_Xo_Dang` (`720` / `885` đạt chuẩn):** gồm **`710` mục tiếng Tơ Đrá (`tdr`) `Tier A`** (`MKS 4` Didrá `326`, Mơdra `289`, Rosetta Swadesh `95`) và **`10` thuật ngữ văn hóa Ca Dong (`kxy`) chuẩn** từ cổng Sở DT&TG Quảng Ngãi (`Deac Ka’ring` *"sông Rin"*, `Deac Ha-Lo` *"sông Xà Lò"*, `Ha-lơi` *"cá chình"*, `Ka-I ling` *"cá niêng"*, `ka-pen` *"khố"*, `ha-tu` *"váy"*, `Plài` *"Làng"*, `Kraq-Plài` *"người Ca Dong"*, `ha-pong` *"làm đầy tớ"*, `ching piq ka tah` *"chiêng ba"*).

### 3.4. Kho câu mẫu song ngữ (`4.668` câu `Tier A`/VOV4↔VOV) & Kho câu báo chí VOV4 (`11.016` câu sạch)
- **`4.456` câu `Tier A`** (`VXD2008`, `SED1976`, `Chinh & Dịu 2017`, `MKS 3/5`) + **`212` cặp câu báo chí VOV4↔VOV** (`55` tiêu đề + `157` câu thân bài qua cổng lọc neo tên riêng/số liệu).
- **`11.016` câu đơn ngữ Xơ Đăng sạch** trên `1.920` URL bài báo VOV4 (gồm `7.826` câu gắn nhãn cấu trúc ngữ pháp phục vụ dạy học và kiểm chứng ngữ cảnh).

---

## 4. Các bẫy nhiễu quy trình đã phát hiện & cách ly (`899` mục)

| Sheet | Số lượng | Bản chất nhiễu / bẫy phát hiện | Ví dụ điển hình đã chặn |
| :--- | :---: | :--- | :--- |
| **`Tu_Don_VOV4_KWIC_Cho_Duyet`** | **`414`** | Bẫy đồng âm/từ mượn ngắn khác hẳn nghĩa ở VOV4 hoặc gióng thống kê yếu (`co < 3` / `dice < 0,40` / `sc < 0,60` / mảnh ghép) | `tŏng` (*giúp* trong `tŏng gum` ≠ `tong` *"ăn cắp"*); `đồng` (*Lâm Đồng* ≠ `'dông` *"nổi"*); `mơnhên` (*đánh giá* ≠ `mơnhén` *"cãi cọ"*); `tơkăng` (*biên giới* ≠ `tơkang` *"cành"*); `ngân` (*tiền* ≠ `ngán` *"coi"*); `kuô / mố / sầu / riêng` (tách nửa cụm *Quốc hội / liệt sĩ / sầu riêng*); `mơ` (`1/14`, `dice=0,0455`); `tơrŭm`, `deăng`, `veăng`, `pơkâ` |
| **`Tu_Vung_Hoc_Thuat_IPA`** | **`219`** | Mục phân loại dân gian động vật có chữ `?` vì người cung cấp bản ngữ chưa định danh được tên tiếng Anh cụ thể trong `MKS 5` | `Hmui tún` -> `? (Ant)`, `Hmui pôk` -> `? (Ant)` |
| **`Tu_Vung_Dia_Phuong_Xo_Dang`** | **`165`** | `162` mục chỉ cào được đầu mục từ Wiktionary sống (`tdr` `154`, `moo` `8`) mà chưa có trang định nghĩa + `3` mảnh cắt từ cổng Ca Dong | `greng -> (Đầu mục Wiktionary tiếng Mơ Nâm)`; `Hơ-gâr -> Trống có`; `ching -> Về chiêng`; `ching – hlinh -> loại 12 chiếc` |
| **`Kho_Cau_VOV4_Day_Du`** | **`70`** | Câu rất ngắn hoặc dày đặc tên người/địa danh không chứa dấu phụ hay phụ tố Xơ Đăng | Câu trích tiêu đề/chú thích ảnh ngắn `12–20` ký tự |
| **`Cum_Tu_Thuat_Ngu_VOV4`** | **`31`** | Mảnh cắt n-gram gãy hoặc gióng tràn chức danh/địa danh | `hâi măng` -> *"dịch ngày"* (nghĩa đúng: *"ngày đêm"*); `hnê ngăn tơnêi têa` -> *"tổng bí thư"*; `tôh kơphô` -> *"dân phố"*; `kuăn pơlê loi` -> *"người có uy"* |

---

## 5. Kết quả kiểm chứng trực tiếp trên Web & Tài liệu mở (`27/11/2026`)

| Nguồn Web / Tài liệu đã truy cập ngày `27/11/2026` | Trạng thái truy cập | Thông tin kiểm chứng thu được | Kết luận đối chiếu với kho |
| :--- | :---: | :--- | :--- |
| [Glottolog `seda1262`](https://glottolog.org/resource/languoid/id/seda1262) | Truy cập sống `OK` | Glottolog `5.4`: ISO `sed`, Glottocode `seda1262`, trạng thái `6a* (Vigorous)` | Khớp hoàn toàn nhãn phân loại kho |
| [Lexibank `sidwellbahnaric`](https://raw.githubusercontent.com/lexibank/sidwellbahnaric/main/cldf/languages.csv) & [`peirosaustroasiatic`](https://raw.githubusercontent.com/lexibank/peirosaustroasiatic/master/cldf/languages.csv) | Tải trực tiếp `CSV` `OK` | Tách rõ `sedang (seda1262)`, `Didra (todr1244)`, `Kadong (kayo1245)`, `Halang (hala1252)`, `Hre (hree1244)`, `Rengao (reng1252)` | Xác nhận cách tách nhánh Tơ Đrá/Ca Dong khỏi `hre/hal/ren` trong Sheet 6 là đúng chuẩn quốc tế |
| [Wiktionary Swadesh Nam Á](https://en.wiktionary.org/wiki/Appendix:Austroasiatic_Swadesh_lists) | Truy cập sống `OK` | Đối chiếu hệ đại từ Sedang: `á`, `eh / chuô`, `gá / kơdrá`, `má / pá / ngian / pin`, `pó` | Khớp 100% quy chiếu đại từ trong ngữ pháp `v3.0` và `MKS 5` |
| [Wiktionary `Mục từ tiếng Xơ Đăng`](https://vi.wiktionary.org/wiki/Th%E1%BB%83_lo%E1%BA%A1i:M%E1%BB%A5c_t%E1%BB%AB_ti%E1%BA%BFng_X%C6%A1_%C4%90%C4%83ng), [Tơ Đrá](https://vi.wiktionary.org/wiki/Th%E1%BB%83_lo%E1%BA%A1i:M%E1%BB%A5c_t%E1%BB%AB_ti%E1%BA%BFng_T%C6%A1_%C4%90r%C3%A1), [Mơ Nâm](https://vi.wiktionary.org/wiki/Th%E1%BB%83_lo%E1%BA%A1i:M%E1%BB%A5c_t%E1%BB%AB_ti%E1%BA%BFng_M%C6%A1_N%C3%A2m) & [Kaikki](https://kaikki.org/viwiktionary/Ti%E1%BA%BFng%20X%C6%A1%20%C4%90%C4%83ng/index.html) | Truy cập sống `OK` | Đọc trực tiếp trang đơn: [`tơnêi têa`](https://vi.wiktionary.org/wiki/t%C6%A1n%C3%AAi_t%C3%AAa) (*"nhà nước"*), [`greng`](https://vi.wiktionary.org/wiki/greng) (Mơ Nâm: *"tấm phên thưa"* theo *Báo Kon Tum 2023*), còn [`yàng`](https://vi.wiktionary.org/wiki/y%C3%A0ng) hiện chủ yếu ghi Chu Ru dù dẫn báo Mơ Nâm (`2019`); [`ƀă`](https://vi.wiktionary.org/wiki/%C9%83%C4%83) trả `404` | Chứng minh chuẩn xác việc giữ `greng` làm đầu mục tham chiếu & không nâng toàn bộ Wiktionary lên `Tier A` khi trang gốc thiếu định nghĩa |
| [Cổng Sở DT&TG Quảng Ngãi — Ca Dong](https://sdttg.quangngai.gov.vn/cac-dan-toc/dan-toc-ca-dong) | Truy cập sống `OK` | Xác thực bài gốc văn hóa Ca Dong & nhóm giao thoa Ka-Tua (`Sơn Tây`, `Sơn Hà`) | Khớp trực tiếp `10` từ Ca Dong sạch ở Sheet 6 |
| [Tạp chí KH&CN ĐH Đà Nẵng — Chinh & Dịu (2017)](https://jst-ud.vn/jst-ud/article/view/3195) | Truy cập sống `OK` | Xác nhận nguồn tham chiếu chuẩn `Lê Đông – Tạ Văn Thông (2008)` & `Kenneth D. Smith (2012)` | Xác thực cột `Tier A` trong `Kho_Cau_Mau_Song_Ngu` |
| [VOV4 Tiếng Xơ Đăng](https://vov4.vov.vn/xodang) (`4` bài đối chiếu `534965`, `532616`, `534741`, `534526`) & [PanLex `sed-001`](https://vocab.panlex.org/sed-001) | Truy cập sống `OK` | Xác thực trực tiếp bài viết thật trên VOV4 (13–26/11/2026) dùng đúng `kơtiê`, `tơkŭm`, `rơpŏng`, `pơkuâ`, `tơnêi têa`, `kơxêng kiâ`, `mơnhên inâi`; xác nhận không chứa boilerplate trong bảng câu sạch | Chứng minh `252` từ/biến thể KWIC & `35` cụm VOV4 khớp thực tế báo chí đương đại |
| [Web PWA `hoctiengxodang.online`](https://hoctiengxodang.online/) | Đọc xác định danh tính | Xác nhận đây là ứng dụng PWA của chính dự án (`1.000+` từ, trùng `Từ Điển.xlsx`) | **Loại trừ** khỏi danh sách nguồn kiểm chứng chéo độc lập |
| [SIL Archives `30981`](https://www.sil.org/resources/archives/30981) · [`tudien.vov.gov.vn`](https://tudien.vov.gov.vn/) · [`sealang.net` HTTPS](https://sealang.net/monkhmer/database/) · [`archive.org/tdr.txt`](https://archive.org/download/rosettaproject_tdr_swadesh-1/tdr.txt) | Có rào cản / Lỗi crawl sống | `SIL 30981` ghi `Not Available Online`; `VOV tudien` yêu cầu đăng nhập; `SEAlang` gặp lỗi `SSL`/rỗng khi bot truy cập lại; `Archive.org` báo `CONTENT_NOT_CACHED` (đã có bản tải trước ở kho cục bộ) | Không vượt rào; ghi nhận minh bạch các nguồn mở thêm nếu trường/sở cấp tài khoản |
