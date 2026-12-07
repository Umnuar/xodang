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

const MAX_INPUT_CHARS = 2500;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 45;
const EDGE_CACHE_TTL_SECONDS = 86_400; // 24 hours
const ipBuckets = new Map();

async function buildEdgeCacheRequest(direction, text) {
    const normalized = `${direction}::${text.normalize('NFC').replace(/\s+/g, ' ').trim()}`;
    const bytes = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    return new Request(`https://cache.xodang-ai-translate.internal/v2/${hex}`, { method: 'GET' });
}

function getEdgeCache() {
    try {
        return typeof caches !== 'undefined' && caches && caches.default ? caches.default : null;
    } catch {
        return null;
    }
}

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

export function buildPrompt(text, direction, glossary, examples, draft, lockedSentences = []) {
    const dirLabel =
        direction === 'ethnic_to_viet'
            ? 'tiếng Xơ Đăng sang tiếng Việt tự nhiên'
            : 'tiếng Việt sang tiếng Xơ Đăng chuẩn (ưu tiên biến thể phổ thông / VOV4)';

    const glossaryLines = Array.isArray(glossary)
        ? glossary
              .slice(0, 100)
              .map((g) => {
                  const src = String(g?.source || '').trim();
                  const tgt = String(g?.target || '').trim();
                  if (!src || !tgt) return '';
                  const alts = Array.isArray(g?.alternatives)
                      ? g.alternatives
                            .map((a) => String(a || '').trim())
                            .filter(Boolean)
                            .slice(0, 4)
                      : [];
                  return alts.length > 0
                      ? `- ${src} = ${tgt} (nghĩa đồng âm khác: ${alts.join(' | ')})`
                      : `- ${src} = ${tgt}`;
              })
              .filter(Boolean)
              .join('\n')
        : '';

    const exampleLines = Array.isArray(examples)
        ? examples
              .slice(0, 5)
              .map((ex) => `- ${String(ex.source || '').trim()} => ${String(ex.target || '').trim()}`)
              .filter((line) => line.length > 8)
              .join('\n')
        : '';

    const lockedLines = Array.isArray(lockedSentences)
        ? lockedSentences
              .slice(0, 12)
              .map((item) => `- ${String(item?.source || '').trim()} => ${String(item?.target || '').trim()}`)
              .filter((line) => line.length > 8)
              .join('\n')
        : '';

    const systemPrompt = [
        'Bạn là chuyên gia dịch thuật ngôn ngữ Xơ Đăng (Sedang, Tây Nguyên, Việt Nam) – tiếng Việt.',
        `Nhiệm vụ: Dịch chính xác, tự nhiên từ ${dirLabel}.`,
        'Tóm tắt ngữ pháp tiếng Xơ Đăng (theo tài liệu ngữ pháp Xơ Đăng v3.0):',
        '- Đại từ: á (tôi), má (hai chúng tôi), ngin/ngiên (chúng tôi), pá/pin/piên (chúng ta), eh (bạn), pó (các bạn), gá (anh ấy/chị ấy/nó), prếi (hai người họ), vâi/mâu vâi (họ/các bạn).',
        '- Cụm danh từ & sở hữu: [Lượng từ: mâu (các), rêm (mỗi), khu (nhóm)] + Danh từ + Định ngữ + dêi (của) + Chủ sở hữu + ki (mà/mệnh đề quan hệ) + kố/mê (này/đó).',
        '- Danh hóa cốt lõi: tơdroăng (sự việc/chương trình), túa (phương thức/nét đẹp/mô hình), kế (vật thể).',
        '- Hệ từ & Thì-Thể: cho (là), xê (phủ định/nghi vấn), chiâng (trở thành), ối (ở/còn), hiăng (đã), kô (sẽ), châ (được), vâ (muốn), ôh tá (không), ƀă/bă (và), tung (trong), a (ở).',
        'Quy tắc bắt buộc:',
        '1. Giữ nguyên tên riêng người, địa danh, số liệu (ví dụ: Phan Điền, Lâm Đồng, Raglai, M’Nông, 290).',
        '2. Dựa sát vào bảng đối chiếu từ điển bên dưới và chủ động chọn đúng nghĩa phù hợp ngữ cảnh trong danh sách nghĩa đồng âm khác, KHÔNG lặp lại máy móc bản ghép thô từng từ và loại bỏ các nghĩa vô lý do đồng âm.',
        '3. TUYỆT ĐỐI KHÔNG tự bịa từ tiếng Xơ Đăng ngoài bảng từ điển, câu ví dụ song ngữ và quy tắc ngữ pháp đã cung cấp; khi gặp khái niệm chưa có trong từ điển, hãy giữ nguyên tên riêng hoặc từ mượn phổ thông phù hợp.',
        '4. Sắp xếp lại trật tự câu cho tự nhiên, đúng ngữ pháp ngôn ngữ đích.',
        '5. Chỉ trả về đúng đoạn văn bản đã dịch, KHÔNG thêm giải thích, lời mở đầu, dấu ngoặc kép thừa hay markdown.'
    ].join('\n');

    const userParts = [`Văn bản gốc:\n${text}`];
    if (exampleLines) {
        userParts.push(`Một số câu ví dụ song ngữ mẫu trong kho từ điển (tham khảo văn phong & cấu trúc):\n${exampleLines}`);
    }
    if (glossaryLines) {
        userParts.push(`Bảng đối chiếu từ điển đã tra sẵn:\n${glossaryLines}`);
    }
    if (lockedLines) {
        userParts.push(
            `Các câu không thay đổi đã có bản dịch ổn định (giữ nguyên sát bản dịch này cho đúng các câu tương ứng):\n${lockedLines}`
        );
    }
    if (draft && typeof draft === 'string' && draft.trim()) {
        userParts.push(`Bản ghép thô tham khảo:\n${draft.trim()}`);
    }

    return { systemPrompt, userPrompt: userParts.join('\n\n') };
}

async function callGemini(prompt, env, diagnostics) {
    const apiKey = (env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
        diagnostics.push('gemini:no_key');
        return null;
    }
    const candidates = Array.from(
        new Set(
            [
                (env.GEMINI_MODEL || '').trim(),
                'gemini-2.5-flash',
                'gemini-2.5-flash-lite',
                'gemini-2.0-flash',
                'gemini-2.0-flash-lite'
            ].filter(Boolean)
        )
    );
    let lastErrStatus = 503;
    for (const model of candidates) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: prompt.systemPrompt }] },
                contents: [{ role: 'user', parts: [{ text: prompt.userPrompt }] }],
                generationConfig: {
                    temperature: 0,
                    maxOutputTokens: 1500
                }
            })
        });
        if (!res.ok) {
            lastErrStatus = res.status;
            const errBody = await res.text().catch(() => '');
            diagnostics.push(`gemini:${model}:${res.status}:${errBody.slice(0, 120)}`);
            if (res.status === 401 || res.status === 403) {
                break;
            }
            continue;
        }
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
        if (text) {
            return { text, provider: `gemini:${model}` };
        }
        diagnostics.push(`gemini:${model}:empty`);
    }
    return { errorStatus: lastErrStatus };
}

async function callGroq(prompt, env, diagnostics) {
    const apiKey = (env.GROQ_API_KEY || '').trim();
    if (!apiKey) {
        diagnostics.push('groq:no_key');
        return null;
    }
    const model = (env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim();
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model,
            temperature: 0,
            max_tokens: 1500,
            messages: [
                { role: 'system', content: prompt.systemPrompt },
                { role: 'user', content: prompt.userPrompt }
            ]
        })
    });
    if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        diagnostics.push(`groq:${model}:${res.status}:${errBody.slice(0, 120)}`);
        return { errorStatus: res.status };
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    return text ? { text, provider: `groq:${model}` } : null;
}

async function callCloudflareAi(prompt, env, diagnostics) {
    if (!env.AI || typeof env.AI.run !== 'function') {
        diagnostics.push('cf_ai:no_binding');
        return null;
    }
    const candidates = Array.from(
        new Set(
            [
                (env.CF_AI_MODEL || '').trim(),
                '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
                '@cf/meta/llama-3.1-8b-instruct-fast'
            ].filter(Boolean)
        )
    );
    for (const model of candidates) {
        try {
            const out = await env.AI.run(model, {
                messages: [
                    { role: 'system', content: prompt.systemPrompt },
                    { role: 'user', content: prompt.userPrompt }
                ],
                max_tokens: 1500,
                temperature: 0
            });
            const rawText =
                typeof out?.response === 'string'
                    ? out.response
                    : typeof out?.choices?.[0]?.message?.content === 'string'
                      ? out.choices[0].message.content
                      : '';
            const text = rawText.trim();
            if (text) {
                return { text, provider: `cloudflare:${model}` };
            }
            diagnostics.push(`cf_ai:${model}:empty`);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            diagnostics.push(`cf_ai:${model}:err:${msg.slice(0, 120)}`);
        }
    }
    return null;
}

export default {
    async fetch(request, env, ctx) {
        const corsHeaders = buildCorsHeaders(request, env);

        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders });
        }

        if (request.method !== 'POST') {
            return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });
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
        const examples = Array.isArray(payload?.examples) ? payload.examples : [];
        const draft = typeof payload?.draft === 'string' ? payload.draft : '';
        const lockedSentences = Array.isArray(payload?.lockedSentences) ? payload.lockedSentences : [];

        if (!text || text.length > MAX_INPUT_CHARS) {
            return Response.json(
                { error: `Nội dung dịch cần từ 1 đến ${MAX_INPUT_CHARS} ký tự.` },
                { status: 400, headers: corsHeaders }
            );
        }

        // Check Cloudflare Edge Cache before per-IP rate limit so shared school Wi-Fi
        // users translating the same sentence/article consume 0 AI quota.
        const edgeCache = getEdgeCache();
        let cacheKeyReq = null;
        if (edgeCache) {
            try {
                cacheKeyReq = await buildEdgeCacheRequest(direction, text);
                const cachedResp = await edgeCache.match(cacheKeyReq);
                if (cachedResp) {
                    const cachedData = await cachedResp.json().catch(() => null);
                    if (cachedData && typeof cachedData.translatedText === 'string' && cachedData.translatedText.trim()) {
                        return Response.json(
                            {
                                translatedText: cachedData.translatedText,
                                provider: cachedData.provider || 'edge-cache',
                                cached: true
                            },
                            { status: 200, headers: { ...corsHeaders, 'X-Translation-Cache': 'HIT' } }
                        );
                    }
                }
            } catch {
                cacheKeyReq = null;
            }
        }

        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        if (!checkRateLimit(ip)) {
            return Response.json(
                { error: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.' },
                { status: 429, headers: corsHeaders }
            );
        }

        const prompt = buildPrompt(text, direction, glossary, examples, draft, lockedSentences);
        const providers = [callGemini, callGroq, callCloudflareAi];
        const diagnostics = [];
        let lastStatus = 503;

        for (const fn of providers) {
            try {
                const result = await fn(prompt, env, diagnostics);
                if (result?.text) {
                    const responseBody = {
                        translatedText: result.text,
                        provider: result.provider
                    };
                    if (edgeCache && cacheKeyReq) {
                        const cacheable = new Response(JSON.stringify(responseBody), {
                            status: 200,
                            headers: {
                                'Content-Type': 'application/json',
                                'Cache-Control': `public, max-age=${EDGE_CACHE_TTL_SECONDS}`
                            }
                        });
                        const putPromise = edgeCache.put(cacheKeyReq, cacheable).catch(() => {});
                        if (ctx && typeof ctx.waitUntil === 'function') {
                            ctx.waitUntil(putPromise);
                        } else {
                            await putPromise;
                        }
                    }
                    return Response.json(responseBody, {
                        status: 200,
                        headers: { ...corsHeaders, 'X-Translation-Cache': 'MISS' }
                    });
                }
                if (result?.errorStatus) {
                    lastStatus = result.errorStatus;
                }
            } catch (err) {
                diagnostics.push(`throw:${err instanceof Error ? err.message.slice(0, 100) : 'unknown'}`);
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
