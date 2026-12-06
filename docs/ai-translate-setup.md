# Hướng dẫn Setup Dịch mượt bằng AI (Miễn phí 0đ với Cloudflare Worker + Gemini/Groq/Workers AI)

Worker [`workers/ai-translate-worker.js`](../workers/ai-translate-worker.js) giữ API key an toàn ở phía server (không lộ trên trình duyệt) và tự động chạy chuỗi dự phòng:
1. **Gemini API** *(ưu tiên #1 — tiếng Việt mượt nhất)*
2. **Groq API** *(dự phòng #2 nếu Gemini chạm 429)*
3. **Cloudflare Workers AI** *(dự phòng #3 — 10.000 Neurons/ngày miễn phí vĩnh viễn, không cần API key ngoài)*

---

## 3 bước triển khai (mất ~3 phút)

### Bước 1: Deploy Worker lên Cloudflare (Miễn phí)
1. Cài đặt hoặc chạy trực tiếp Wrangler trong thư mục `workers/`:
   ```bash
   cd workers
   npx wrangler login
   npx wrangler deploy
   ```
2. Lưu lại URL Worker vừa tạo (ví dụ: `https://xodang-ai-translate.<subdomain>.workers.dev`).

### Bước 2: Thêm API Key (tùy chọn — có thể chỉ dùng Workers AI miễn phí sẵn có)
- Nếu muốn bật **Gemini** (khuyên dùng, lấy key miễn phí tại [aistudio.google.com](https://aistudio.google.com)):
  ```bash
  npx wrangler secret put GEMINI_API_KEY
  ```
- *(Tùy chọn)* Nếu muốn thêm **Groq** dự phòng (lấy key miễn phí tại [console.groq.com](https://console.groq.com)):
  ```bash
  npx wrangler secret put GROQ_API_KEY
  ```
- *(Khuyên dùng)* Giới hạn domain được phép gọi trong `workers/wrangler.toml`:
  ```toml
  ALLOWED_ORIGINS = "https://umnuar.github.io,http://localhost:3000"
  ```

### Bước 3: Kết nối với Web App
1. **Chạy local**: thêm vào `.env.local`:
   ```env
   VITE_AI_TRANSLATE_URL=https://xodang-ai-translate.<subdomain>.workers.dev
   ```
2. **Chạy GitHub Pages**: vào GitHub Repo → **Settings → Secrets and variables → Actions → Variables**, thêm:
   - `VITE_AI_TRANSLATE_URL` = `https://xodang-ai-translate.<subdomain>.workers.dev`
3. Chạy lại workflow deploy — nút **"Dịch mượt AI"** trên trang chủ sẽ tự động kích hoạt.
