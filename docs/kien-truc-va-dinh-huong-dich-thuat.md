# Kiến Trúc & Định Hướng Nâng Cấp Hệ Thống Dịch Thuật Việt ⇄ Xơ Đăng

- **Phạm vi:** Phân tích định lượng hiện trạng kho ngữ liệu, lý giải nguyên nhân mất ổn định của cơ chế dịch ghép từ cục bộ trên ngôn ngữ ít tài nguyên (*low-resource language*), thiết kế kiến trúc dịch lai 3 tầng (Lexicon + Translation Memory + Multi-Sense AI RAG) và quy trình kiểm chứng định lượng tự động.
- **Tham chiếu mã nguồn:** [translation.service.ts](../src/services/translation.service.ts), [ai-translation.service.ts](../src/services/ai-translation.service.ts), [ai-translate-worker.js](../workers/ai-translate-worker.js), [home.ts](../src/features/home/home.ts), [ngu-phap-tieng-xo-dang.md](./ngu-phap-tieng-xo-dang.md).

---

## 1. Hiện Trạng Định Lượng Kho Ngữ Liệu (Baseline Audit)

Số liệu đo trực tiếp trên kho hợp nhất [tudien.json](../public/data/dashboard/tudien.json) (và bản đồng bộ trực tuyến Supabase ~9.293 mục từ):

| Chỉ số ngữ liệu | Giá trị đo thực tế | Tác động trực tiếp đến chất lượng dịch |
| :--- | :---: | :--- |
| **Tổng mục từ hợp nhất** (`tudien.json`) | **9.203** mục từ (10 nguồn) | Đủ mạnh cho tra cứu từ vựng, chưa đủ phủ ngữ cảnh hội thoại tự do |
| **Phân bố độ dài đầu mục (tiếng Việt)** | **3.914** từ đơn (1 tiếng) · **5.177** từ ghép (2–3 tiếng) · **112** cụm ≥ 4 tiếng | Cấu trúc thiên về từ điển sách; cụm câu giao tiếp nguyên khối chiếm **1,2%** |
| **Gói tĩnh offline mặc định** (`words.json` + `phrases.json`) | **1.260** mục từ | Khi chưa đồng bộ Supabase, tỷ lệ thiếu từ đơn phổ thông cao hơn đáng kể |
| **Ví dụ song ngữ sạch (`ev` ⇄ `ex`)** | **5.856** mục từ (**6.327** cặp câu khi tách dấu `\|`) | Tài nguyên câu song ngữ sẵn có lớn nhưng chưa được tầng dịch cục bộ khai thác |
| **Mục từ có phát âm chuẩn bản ngữ** | **1.242** audio (`TUDIEN_APP`) | Có thể tạo lệch ưu tiên nếu chọn nghĩa đồng âm chỉ dựa vào tiêu chí "có audio" |
| **Độ nhập nhằng đồng âm (Việt → Xơ Đăng)** | **1.802 / 6.690** khóa (**26,9%**) có ≥ 2 bản dịch | Trộn biến thể phương ngữ (Đăk Tô 2008, VOV4 Tu Mơ Rông, dữ liệu cũ) và đa nghĩa |
| **Độ nhập nhằng đồng âm (Xơ Đăng → Việt)** | **1.271 / 6.810** khóa (**18,7%**) có ≥ 2 nghĩa | Một từ ngắn có thể mang 3–16 nghĩa khác nhau (`pa`: 16, `ja`/`to`/`khu`/`lo`: 14, `tea`: 8, `kôh`: 3) |
| **Mục từ khác biệt chính tả 2 phương ngữ** | **493** mục (trong 1.756 VOV4 / 5.940 Đăk Tô) | Cần cầu nối chuẩn hóa chính tả khi tra chéo phương ngữ |
| **Độ phủ 30 cụm giao tiếp hàng ngày phổ thông** | **8 / 30** khớp trực tiếp (**26,7%**) | 22/30 cụm buộc phải tách ghép từng từ rời ở chế độ offline |

---

## 2. Phân Tích 4 Nguyên Nhân Gốc Rễ Gây Mất Ổn Định

Việc dịch hai chiều đôi khi cho kết quả thiếu nhất quán (ví dụ điển hình trước khi sửa: `"xin chào"` → `"pa kôh"` → đảo ngược thành `"bố thờ"`, hoặc `"nước"` → `"tea"` → đảo ngược thành `"vả"`) **không phải lỗi ngẫu nhiên**, mà bắt nguồn từ 4 đặc thù kỹ thuật và ngôn ngữ học:

1. **Giới hạn bản chất của máy ghép cụm từ điển (*Lexicon-Only Greedy Matching*):**
   - Thuật toán ghép cụm dài nhất 6 từ ([translation.service.ts](../src/services/translation.service.ts)) xử lý tốt từ đơn và cụm cố định với độ trễ `0 ms`, chạy 100% offline.
   - Tuy nhiên, khi gặp cụm không có nguyên khối trong kho (như `"xin chào"` hay câu hội thoại tự do), thuật toán cắt thành từng từ độc lập: tiểu từ lịch sự tiếng Việt `"xin"` bị ánh xạ nhầm sang động từ `"xin"` = `pa` (*xin ăn/đòi*, ví dụ `pa hme` = *xin cơm*), mất hoàn toàn sắc thái ngữ dụng.
2. **Đa nghĩa & đồng âm dày đặc kết hợp tiêu chí chọn nghĩa cứng:**
   - Tiếng Xơ Đăng (ngữ hệ Nam Á, nhánh Ba-na Bắc) có tỷ lệ từ đơn âm tiết đồng âm cao (`pa`, `kôh`, `tea`, `klai`, `tíu`, `mot`...).
   - Khi hệ thống chỉ trả về đúng **1 nghĩa duy nhất** dựa trên heuristic tĩnh (như độ dài chuỗi ngắn hơn hoặc có file audio) mà không xét ngữ cảnh câu, kết quả đảo chiều rất dễ rơi vào nghĩa hiếm hoặc nghĩa khác loại từ (ví dụ `kôh`: *thờ* đè *chào*; `tea`: *vả* đè *nước*; `klai`: *Làm biếng* có audio đè đại từ nghi vấn *gì*).
3. **Chưa khai thác kho 6.327 cặp câu song ngữ sẵn có ở tầng cục bộ:**
   - Kho ví dụ `exampleViet` ⇄ `exampleEthnic` đã qua đối chiếu nguồn (VXD2008, TUDIEN_APP) hiện mới chỉ được truy xuất làm *few-shot examples* cho AI RAG khi người dùng chủ động bấm nút, chưa đóng vai trò *Translation Memory* (bộ nhớ dịch) ở tầng cục bộ.
4. **Điểm nghẽn ở cầu nối Offline → AI RAG:**
   - Mặc định giao diện hiển thị bản ghép từ thô (`offlineDraft`); người dùng phải bấm thủ công mới gọi AI.
   - Gói `glossary` gửi từ [ai-translation.service.ts](../src/services/ai-translation.service.ts) sang [ai-translate-worker.js](../workers/ai-translate-worker.js) hiện chỉ mang **1 nghĩa duy nhất** của mỗi phân đoạn từ tầng offline. Nếu tầng offline chọn nhầm nghĩa đồng âm, mô hình AI có nguy cơ bị neo (*anchored*) theo nghĩa sai đó.

---

## 3. Định Hướng Kiến Trúc Dịch Lai 3 Tầng (Hybrid Low-Resource Translation)

### Vì sao không tự huấn luyện mô hình dịch máy (NMT) từ đầu?
Với ngôn ngữ ít tài nguyên như tiếng Xơ Đăng (~9,3 nghìn mục từ và ~6,3 nghìn câu song ngữ — thấp hơn 2–3 bậc độ lớn so với ngưỡng tối thiểu 100.000–500.000 cặp câu để fine-tune/train NMT ổn định), mô hình tự huấn luyện sẽ bị quá khớp (*overfitting*), ảo giác từ vựng (*hallucination*) và phát sinh chi phí GPU lớn.

Thay vào đó, kiến trúc phù hợp về cả mặt **khoa học NLP cho ngôn ngữ ít tài nguyên** lẫn **vận hành `0đ` / offline-first** là **Kiến trúc Lai 3 Tầng**:

```mermaid
flowchart TD
    IN["Đầu vào (Việt hoặc Xơ Đăng)"] --> T1

    subgraph T1["Tầng 1: Tra Cứu Từ Điển & Bộ Nhớ Dịch Cục Bộ (0 ms · Offline)"]
        L1["1a. Khớp từ/cụm chính xác + Chuẩn hóa phương ngữ VOV4 ⇄ Đăk Tô"]
        L2["1b. Bộ nhớ dịch (Translation Memory) từ 6.327 cặp câu song ngữ"]
        L3["1c. Giải nhập nhằng nghĩa chính + Hiển thị đa nghĩa (Multi-Sense)"]
    end

    T1 --> DEC{"Khớp trọn vẹn từ/cụm/câu mẫu?"}
    DEC -- "Có" --> OUT1["Trả kết quả tức thì (0 ms) + Audio + Nghĩa đồng âm"]
    DEC -- "Không (câu tự do / ghép từng phần)" --> T2

    subgraph T2["Tầng 2: AI RAG Đa Nghĩa & Ngữ Pháp (Online · Cache theo câu)"]
        R1["Truy xuất Bảng từ điển ĐA NGHĨA (top 3–5 nghĩa/từ)"]
        R2["Truy xuất Top-5 câu song ngữ tương đồng cao nhất"]
        R3["Tiêm quy tắc Ngữ pháp Xơ Đăng v3.0"]
        R4["Cloudflare Worker: Gemini 2.5 Flash → Groq Llama 3.3 70B → Workers AI"]
        R1 --> R4
        R2 --> R4
        R3 --> R4
    end

    T2 --> OUT2["Bản dịch tự nhiên theo ngữ cảnh (hoặc giữ bản ghép từ khi offline)"]

    subgraph T3["Tầng 3: Kiểm Chứng Định Lượng Tự Động & Vòng Lặp Cộng Đồng"]
        E1["Automated Round-Trip Audit trên toàn bộ 9.203 mục từ"]
        E2["Golden Benchmark (50–100 câu giao tiếp chuẩn) + Hold-out trên câu song ngữ"]
        E3["Báo dịch chưa chuẩn trên UI → Duyệt trên Dashboard → Đồng bộ Supabase"]
    end
```

### Nguyên tắc thiết kế cốt lõi của từng tầng
1. **Tầng 1 — Chính xác tuyệt đối ở phạm vi từ điển, minh bạch khi đồng âm:**
   - **Không vá thủ công từng câu lẻ tẻ:** chỉ chuẩn hóa theo quy luật ngữ học tổng quát (tiểu từ lễ phép tiếng Việt `xin` trước động từ chào hỏi/cảm ơn; cầu nối chính tả phương ngữ; ưu tiên nghĩa cơ bản theo cấu trúc kho từ).
   - **Bộ nhớ dịch (*Translation Memory*):** chỉ mục hóa 6.327 cặp câu song ngữ sẵn có để khớp câu chính xác hoặc đề xuất câu mẫu tương đồng cao khi người dùng nhập câu giao tiếp gần giống.
   - **Hiển thị đa nghĩa (*Multi-Sense Display*):** khi tra từ đơn/cụm ngắn có đồng âm (`pa`, `kôh`, `tea`...), trả về nghĩa chính đồng thời liệt kê các nghĩa phụ trong thẻ phân tách từ để người dùng thấy rõ toàn bộ trường nghĩa thay vì bị bất ngờ khi đảo chiều.
2. **Tầng 2 — Trao đúng ngữ cảnh cho AI RAG thay vì "bơm 1 nghĩa cứng":**
   - **Multi-Sense Glossary:** gửi danh sách các nghĩa ứng viên cho từng từ đa nghĩa (ví dụ `pa = bố | cha | xin | phía | nửa`, `kôh = chào | thờ | vái`) để LLM tự giải nhập nhằng dựa trên ngữ cảnh toàn câu.
   - **Auto-Upgrade có kiểm soát:** khi người dùng nhập câu tự do (≥ 3 từ, trạng thái `phrase`/`partial`/`unmatched`) và có kết nối mạng, tự động kích hoạt AI RAG sau debounce (~700–900 ms) kèm cache cục bộ theo câu để tối ưu hạn mức miễn phí.
   - **Phân tách rõ nguồn dịch trên UI:** gắn nhãn minh bạch *Khớp từ điển / Bộ nhớ dịch* vs *Ghép từ tạm (offline)* vs *Dịch ngữ cảnh AI*.
3. **Tầng 3 — Đo lường tự động thay cho kiểm thử thủ công rời rạc:**
   - **Round-Trip Consistency Audit:** chạy tự động trên toàn bộ 9.203 mục từ (`Việt → Xơ Đăng → Việt` và ngược lại) để thống kê tỷ lệ bảo toàn nghĩa và nhóm các điểm gãy đồng âm hàng loạt sau mỗi lần sửa thuật toán.
   - **Golden Benchmark & Hold-out Test:** duy trì một bộ ~50–100 câu giao tiếp/học đường chuẩn (có xác thực bản ngữ) và tập kiểm thử tách riêng từ 6.327 câu song ngữ để chấm điểm định lượng (tỷ lệ phủ từ vựng, độ tương đồng token/BLEU-n hoặc chrF, độ nhất quán đảo chiều) trước và sau mỗi thay đổi.
   - **Vòng lặp dữ liệu cộng đồng (*Human-in-the-Loop*):** nút phản hồi bản dịch chưa chuẩn gửi trực tiếp về hàng đợi kiểm duyệt trên Dashboard/Supabase, tập trung bổ sung đúng các cụm người dùng thực tế tra cứu nhiều nhất.

---

## 4. Lộ Trình Triển Khai Đề Xuất

| Pha | Trọng tâm kỹ thuật | Đầu ra cụ thể | Tiêu chí nghiệm thu |
| :---: | :--- | :--- | :--- |
| **Pha 1** | **Ổn định nền & Bộ kiểm toán tự động** *(đã hoàn tất)* | Sửa phân tách tiểu từ lễ phép + chuẩn hóa xếp hạng đồng âm; script `npm run audit:translation` ([translation-benchmark.mjs](../scripts/translation-benchmark.mjs)) & bộ chuẩn 50 câu ([translation-golden-benchmark.json](../tests/fixtures/translation-golden-benchmark.json)) | Không còn lỗi đảo chiều trên Quick Chips; đo tự động toàn kho 9.203 mục từ trong ~2,8s |
| **Pha 2** | **Translation Memory & Hiển thị đa nghĩa** *(đã hoàn tất)* | Chỉ mục hóa cặp câu song ngữ (`exampleViet` ⇄ `exampleEthnic`, tách `\|`) ở tầng cục bộ; trả về `alternatives` (nghĩa đồng âm) và hiển thị trên UI kèm gợi ý câu mẫu gần nghĩa | Câu khớp kho ví dụ trả về tức thì `~0,02 ms/câu` (`Khớp câu mẫu từ điển`); tra từ đồng âm hiện rõ nghĩa chính + nghĩa phụ |
| **Pha 3** | **Multi-Sense AI RAG & Auto-Upgrade** *(đã hoàn tất)* | Gửi bảng từ điển đa nghĩa (`GlossaryEntry.alternatives`) sang [ai-translate-worker.js](../workers/ai-translate-worker.js); tách sạch ví dụ `\|` trong `selectRelevantExamples`; tự động nâng cấp AI có debounce (750 ms) + cache theo câu cho câu tự do | Giảm neo sai đồng âm ở câu dài; không gọi AI thừa với từ đơn/câu đã khớp từ điển hoặc bộ nhớ dịch; fallback mượt khi offline |
| **Pha 4** | **Mở rộng ngữ liệu giao tiếp & Vòng lặp phản hồi** *(kế hoạch)* | Bổ sung 100–200 mẫu câu giao tiếp chuẩn bản ngữ (qua Dashboard/Supabase); gắn nút phản hồi bản dịch & đo Golden Benchmark định kỳ | Độ phủ bộ câu giao tiếp chuẩn tiếp tục mở rộng cùng vòng lặp kiểm duyệt giáo viên |

---

## 5. Kết Quả Kiểm Chứng Thực Nghiệm (Sau Triển Khai Pha 1–3)

Đo tự động bằng lệnh `npm run audit:translation` trực tiếp trên kho [tudien.json](../public/data/dashboard/tudien.json) (9.203 mục từ, thời gian khởi tạo chỉ mục ~0,98s, tổng thời gian chạy ~2,85s):

### 5.1. Kiểm toán đảo chiều toàn kho (*Full Corpus Round-Trip Audit*)

| Chiều đảo ngược | Số mục đo | Khớp nguyên văn (*Strict*) | Tương thích đồng âm/đồng nghĩa (*Compatible*) | Chưa khớp | Thời gian |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `Việt → Xơ Đăng → Việt` | 9.062 | **6.498 (71,71%)** | **9.037 (99,72%)** | 23 | 518 ms |
| `Xơ Đăng → Việt → Xơ Đăng` | 8.938 | **6.476 (72,45%)** | **8.917 (99,77%)** | 20 | 468 ms |

> *Ghi chú chuyên môn:* Khoảng ~28% chênh lệch giữa *Strict* và *Compatible* phản ánh đúng bản chất đa nghĩa/đồng âm tự nhiên của ngôn ngữ (ví dụ nhiều từ Việt cùng ánh xạ về 1 từ Xơ Đăng đa nghĩa như `khu`, `hai`, `lôi`, `pa`, `tea`), đã được minh bạch hóa trên giao diện nhờ hiển thị `alternatives` (nghĩa đồng âm khác) và đưa toàn bộ ứng viên nghĩa sang tầng AI RAG.

### 5.2. Đánh giá trên 5.822 cặp câu song ngữ sạch (`exampleViet` ⇄ `exampleEthnic`)

| Chiều dịch | Số câu | `exact` | `memory` (TM) | `phrase` / `partial` | `unmatched` | Độ tin cậy TB | Tốc độ TB |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `Việt → Xơ Đăng` | 5.822 | 149 (2,56%) | **5.669 (97,37%)** | 4 (0,06%) | **0 (0%)** | **99,99%** | **0,020 ms/câu** |
| `Xơ Đăng → Việt` | 5.822 | 151 (2,59%) | **5.667 (97,34%)** | 4 (0,07%) | **0 (0%)** | **99,99%** | **0,029 ms/câu** |

### 5.3. Bộ kiểm chuẩn Golden Benchmark (`v1.0.0`, 50 câu / 8 nhóm)

- **Kết quả tổng:** **50 / 50 (100%)** đạt trên cả 8 nhóm (`greetings`: 8/8, `daily`: 7/7, `family`: 5/5, `school`: 5/5, `nature`: 5/5, `homonyms_reverse`: 10/10, `dialect_vov4`: 6/6, `proper_nouns`: 4/4).
