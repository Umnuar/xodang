/**
 * Cloudflare Worker: Vietnamese <-> Xơ Đăng AI RAG Translation Proxy
 * Fallback chain: Gemini API -> Groq API -> Cloudflare Workers AI
 *
 * Environment secrets (configure via `wrangler secret put` or Cloudflare Dashboard):
 *   - GEMINI_API_KEY   (optional, recommended #1)
 *   - GROQ_API_KEY     (optional, fallback #2)
 * Optional vars:
 *   - GEMINI_MODEL     (default: "gemini-2.5-flash")
 *   - GROQ_MODEL       (default: "llama-3.3-70b-versatile")
 *   - CF_AI_MODEL      (default: "@cf/meta/llama-3.1-8b-instruct")
 *   - ALLOWED_ORIGINS  (comma-separated origins, e.g. "https://umnuar.github.io,http://localhost:3000")
 * Optional binding:
 *   - AI               (Cloudflare Workers AI binding, fallback #3)
 */

const MAX_INPUT_CHARS = 800;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const ipBuckets = new Map();

function checkRateLimit(ip) {
    const now = Date.now();
    const bucket = ipBuckets.get(ip);
    if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
        ipBuckets.set(ip, { windowStart: now, count: 1 });
        return true;
    }
    if (bucket.count >= RATE_LIMIT_MAX_REQUESTS) {
        return false;
    }
    bucket.count += 1;
    return true;
}

function buildCorsHeaders(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowedRaw = (env.ALLOWED_ORIGINS || '').trim();
    let allowOrigin = '*';
    if (allowedRaw) {
        const list = allowedRaw.split(',').map((s) => s.trim()).filter(Boolean);
        allowOrigin = list.includes(origin) ? origin : list[0] || '*';
    } else if (origin) {
        allowOrigin = origin;
    }
    return {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin'
    };
}

function buildPrompt(text, direction, glossary, draft) {
    const dirLabel =
        direction === 'ethnic_to_viet'
            ? 'tiếng Xơ Đăng sang tiếng Việt tự nhiên'
            : 'tiếng Việt sang tiếng Xơ Đăng chuẩn (ưu tiên biến thể phổ thông / VOV4)';

    const glossaryLines = Array.isArray(glossary)
        ? glossary
              .slice(0, 60)
              .map((g) => `- ${String(g.source || '').trim()} = ${String(g.target || '').trim()}`)
              .filter((line) => line.length > 5)
              .join('\n')
        : '';

    const systemPrompt = [
        'Bạn là chuyên gia dịch thuật ngôn ngữ Xơ Đăng (Sedang, Tây Nguyên, Việt Nam) – tiếng Việt.',
        `Nhiệm vụ: Dịch chính xác, tự nhiên từ ${dirLabel}.`,
        'Quy tắc bắt buộc:',
        '1. Giữ nguyên tên riêng người, địa danh, số liệu (ví dụ: Phan Điền, Lâm Đồng, Raglai, 290).',
        '2. Dựa sát vào bảng đối chiếu từ điển bên dưới nhưng phải tự chọn nghĩa phù hợp ngữ cảnh và loại bỏ các nghĩa vô lý do đồng âm.',
        '3. Sắp xếp lại trật tự câu cho tự nhiên, đúng ngữ pháp ngôn ngữ đích.',
        '4. Chỉ trả về đúng đoạn văn bản đã dịch, KHÔNG thêm giải thích, lời mở đầu, dấu ngoặc kép thừa hay markdown.'
    ].join('\n');

    const userParts = [`Văn bản gốc:\n${text}`];
    if (glossaryLines) {
        userParts.push(`Bảng đối chiếu từ điển đã tra sẵn:\n${glossaryLines}`);
    }
    if (draft && typeof draft === 'string' && draft.trim()) {
        userParts.push(`Bản ghép thô tham khảo:\n${draft.trim()}`);
    }

    return { systemPrompt, userPrompt: userParts.join('\n\n') };
}

async function callGemini(prompt, env) {
    const apiKey = (env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return null;
    const model = (env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: prompt.systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: prompt.userPrompt }] }],
            generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 600
            }
        })
    });
    if (!res.ok) {
        return { errorStatus: res.status };
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    return text ? { text, provider: `gemini:${model}` } : null;
}

async function callGroq(prompt, env) {
    const apiKey = (env.GROQ_API_KEY || '').trim();
    if (!apiKey) return null;
    const model = (env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim();
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: 600,
            messages: [
                { role: 'system', content: prompt.systemPrompt },
                { role: 'user', content: prompt.userPrompt }
            ]
        })
    });
    if (!res.ok) {
        return { errorStatus: res.status };
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    return text ? { text, provider: `groq:${model}` } : null;
}

async function callCloudflareAi(prompt, env) {
    if (!env.AI || typeof env.AI.run !== 'function') return null;
    const model = (env.CF_AI_MODEL || '@cf/meta/llama-3.1-8b-instruct').trim();
    const out = await env.AI.run(model, {
        messages: [
            { role: 'system', content: prompt.systemPrompt },
            { role: 'user', content: prompt.userPrompt }
        ],
        max_tokens: 600,
        temperature: 0.2
    });
    const text = (out?.response || '').trim();
    return text ? { text, provider: `cloudflare:${model}` } : null;
}

export default {
    async fetch(request, env) {
        const corsHeaders = buildCorsHeaders(request, env);

        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders });
        }

        if (request.method !== 'POST') {
            return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });
        }

        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        if (!checkRateLimit(ip)) {
            return Response.json(
                { error: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.' },
                { status: 429, headers: corsHeaders }
            );
        }

        let payload;
        try {
            payload = await request.json();
        } catch {
            return Response.json({ error: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400, headers: corsHeaders });
        }

        const text = String(payload?.text || '').trim();
        const direction = payload?.direction === 'ethnic_to_viet' ? 'ethnic_to_viet' : 'viet_to_ethnic';
        const glossary = Array.isArray(payload?.glossary) ? payload.glossary : [];
        const draft = typeof payload?.draft === 'string' ? payload.draft : '';

        if (!text || text.length > MAX_INPUT_CHARS) {
            return Response.json(
                { error: `Nội dung dịch cần từ 1 đến ${MAX_INPUT_CHARS} ký tự.` },
                { status: 400, headers: corsHeaders }
            );
        }

        const prompt = buildPrompt(text, direction, glossary, draft);
        const providers = [callGemini, callGroq, callCloudflareAi];
        let lastStatus = 503;

        for (const fn of providers) {
            try {
                const result = await fn(prompt, env);
                if (result?.text) {
                    return Response.json(
                        {
                            translatedText: result.text,
                            provider: result.provider
                        },
                        { status: 200, headers: corsHeaders }
                    );
                }
                if (result?.errorStatus) {
                    lastStatus = result.errorStatus;
                }
            } catch {
                // Fall through to next provider
            }
        }

        const status = lastStatus === 429 ? 429 : 503;
        return Response.json(
            {
                error:
                    status === 429
                        ? 'Hệ thống dịch AI tạm hết hạn mức. Bạn vẫn có thể dùng bản dịch từ điển offline.'
                        : 'Chưa cấu hình hoặc tạm không kết nối được máy chủ dịch AI.'
            },
            { status, headers: corsHeaders }
        );
    }
};
