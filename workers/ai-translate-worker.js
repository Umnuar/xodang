/**
 * Cloudflare Worker: Vietnamese <-> Xơ Đăng AI RAG Translation Proxy
 * Zero-hardcoded lexical prompt: all vocabulary, homonym candidates, bilingual examples,
 * and offline segmentation hints are retrieved dynamically from the active corpus.
 *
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
const MAX_GRAMMAR_RULES = 20;
const MAX_GRAMMAR_RULE_CHARS = 260;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 45;
const EDGE_CACHE_TTL_SECONDS = 86_400; // 24 hours
const ipBuckets = new Map();

function sanitizeGrammarRules(grammarRules) {
    if (!Array.isArray(grammarRules)) return [];
    return grammarRules
        .slice(0, MAX_GRAMMAR_RULES)
        .map((rule) => String(rule || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, MAX_GRAMMAR_RULE_CHARS))
        .filter(Boolean);
}

async function buildEdgeCacheRequest(direction, text, corpusVersion = '', evidenceDigest = '') {
    const normalized = `${corpusVersion}::${evidenceDigest}::${direction}::${text
        .normalize('NFC')
        .replace(/\s+/g, ' ')
        .trim()}`;
    const bytes = new TextEncoder().encode(normalized);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    return new Request(`https://cache.xodang-ai-translate.internal/v4/${hex}`, { method: 'GET' });
}

function summarizeEvidenceDigest(
    glossary,
    examples,
    draft,
    lockedSentences,
    segments,
    grammarRules = [],
    grammarVersion = ''
) {
    const gSig = Array.isArray(glossary)
        ? glossary
              .slice(0, 100)
              .map((g) => {
                  const alts = Array.isArray(g?.alternatives)
                      ? g.alternatives.map((a) => String(a || '').trim()).filter(Boolean).slice(0, 4).join(',')
                      : '';
                  return `${String(g?.source || '').trim()}=${String(g?.target || '').trim()}[${alts}]`;
              })
              .join('|')
        : '';
    const eSig = Array.isArray(examples)
        ? examples
              .slice(0, 6)
              .map((e) => `${String(e?.source || '').trim()}=>${String(e?.target || '').trim()}`)
              .join('|')
        : '';
    const sSig = Array.isArray(segments)
        ? segments
              .slice(0, 60)
              .map((s) => `${String(s?.source || '').trim()}:${String(s?.target || '').trim()}:${s?.matched ? 1 : 0}`)
              .join('|')
        : '';
    const lSig = Array.isArray(lockedSentences)
        ? lockedSentences
              .slice(0, 12)
              .map((l) => `${String(l?.source || '').trim()}=>${String(l?.target || '').trim()}`)
              .join('|')
        : '';
    const dSig = typeof draft === 'string' ? draft.trim() : '';
    const grSig = sanitizeGrammarRules(grammarRules).join('|');
    const gvSig = typeof grammarVersion === 'string' ? grammarVersion.trim().slice(0, 32) : '';
    return `${gSig}##${eSig}##${dSig}##${sSig}##${lSig}##${gvSig}::${grSig}`;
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

export function buildPrompt(
    text,
    direction,
    glossary,
    examples,
    draft,
    lockedSentences = [],
    segments = [],
    grammarRules = []
) {
    const dirLabel =
        direction === 'ethnic_to_viet'
            ? 'tiếng Xơ Đăng sang tiếng Việt tự nhiên'
            : 'tiếng Việt sang tiếng Xơ Đăng chuẩn theo kho từ điển cung cấp';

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
              .slice(0, 6)
              .map((ex) => `- ${String(ex?.source || '').trim()} => ${String(ex?.target || '').trim()}`)
              .filter((line) => line.length > 8)
              .join('\n')
        : '';

    const segmentLines = Array.isArray(segments)
        ? segments
              .slice(0, 60)
              .map((seg) => {
                  const src = String(seg?.source || '').trim();
                  const tgt = String(seg?.target || '').trim();
                  if (!src) return '';
                  if (seg?.matched) {
                      const tier = seg?.matchTier ? ` [${String(seg.matchTier)}]` : '';
                      return `${src} -> ${tgt}${tier}`;
                  }
                  return `${src} -> [chưa khớp từ điển]`;
              })
              .filter(Boolean)
              .join(' | ')
        : '';

    const lockedLines = Array.isArray(lockedSentences)
        ? lockedSentences
              .slice(0, 12)
              .map((item) => `- ${String(item?.source || '').trim()} => ${String(item?.target || '').trim()}`)
              .filter((line) => line.length > 8)
              .join('\n')
        : '';

    const cleanGrammarRules = sanitizeGrammarRules(grammarRules);
    const grammarLines = cleanGrammarRules.map((rule) => `- ${rule}`).join('\n');

    // Strictly language-general RAG instructions: ZERO hardcoded vocabulary or proper-noun examples.
    const systemPrompt = [
        'Bạn là chuyên gia dịch thuật song ngữ Xơ Đăng (Sedang) – tiếng Việt dựa trên ngữ liệu truy hồi động (RAG).',
        `Nhiệm vụ: Dịch chính xác, tự nhiên từ ${dirLabel}.`,
        'Quy tắc bắt buộc:',
        '1. Giữ nguyên tên riêng người, địa danh, mã định danh, số liệu, đơn vị đo và dấu câu cốt lõi của văn bản gốc.',
        '2. Dựa sát vào bảng đối chiếu từ điển và danh sách nghĩa đồng âm được truy hồi động bên dưới để chọn đúng nghĩa phù hợp ngữ cảnh câu; KHÔNG lặp lại máy móc bản ghép thô từng từ và loại bỏ các nghĩa đồng âm không hợp ngữ cảnh.',
        '3. Tham chiếu văn phong, trật tự từ và cấu trúc ngữ pháp trực tiếp từ các cặp câu ví dụ song ngữ đi kèm.',
        '4. TUYỆT ĐỐI KHÔNG tự bịa từ mới ngoài bảng đối chiếu từ điển và các cặp câu song ngữ đã cung cấp; với khái niệm chưa có trong bảng tra cứu, hãy giữ nguyên tên riêng hoặc cách diễn đạt trung tính an toàn.',
        '5. Chỉ trả về đúng đoạn văn bản đã dịch, KHÔNG thêm giải thích, lời mở đầu, dấu ngoặc kép thừa hay markdown.'
    ].join('\n');

    const userParts = [`Văn bản gốc:\n${text}`];
    if (grammarLines) {
        userParts.push(
            `Quy tắc ngữ pháp chuẩn truy hồi động (áp dụng cho trật tự từ, thì-thể, bị động và chính tả):\n${grammarLines}`
        );
    }
    if (exampleLines) {
        userParts.push(
            `Các cặp câu ví dụ song ngữ tương đồng nhất từ kho từ điển (tham khảo cấu trúc & văn phong):\n${exampleLines}`
        );
    }
    if (glossaryLines) {
        userParts.push(`Bảng đối chiếu từ điển truy hồi động (đã xếp hạng theo xác suất ngữ liệu):\n${glossaryLines}`);
    }
    if (segmentLines) {
        userParts.push(`Phân đoạn tham khảo từ bộ giải mã offline:\n${segmentLines}`);
    }
    if (lockedLines) {
        userParts.push(
            `Các câu không thay đổi đã có bản dịch ổn định (giữ nguyên sát bản dịch này cho đúng các câu tương ứng):\n${lockedLines}`
        );
    }
    if (draft && typeof draft === 'string' && draft.trim()) {
        userParts.push(`Bản dịch nháp offline tham khảo:\n${draft.trim()}`);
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
        const corpusVersion = typeof payload?.corpusVersion === 'string' ? payload.corpusVersion.trim().slice(0, 120) : '';
        const glossary = Array.isArray(payload?.glossary) ? payload.glossary.slice(0, 60) : [];
        const examples = Array.isArray(payload?.examples) ? payload.examples.slice(0, 20) : [];
        const draft = typeof payload?.draft === 'string' ? payload.draft.slice(0, MAX_INPUT_CHARS * 3) : '';
        const lockedSentences = Array.isArray(payload?.lockedSentences) ? payload.lockedSentences.slice(0, 20) : [];
        const segments = Array.isArray(payload?.segments) ? payload.segments.slice(0, 80) : [];
        const grammarRules = sanitizeGrammarRules(payload?.grammarRules);
        const grammarVersion =
            typeof payload?.grammarVersion === 'string' ? payload.grammarVersion.trim().slice(0, 32) : '';

        if (!text || text.length > MAX_INPUT_CHARS) {
            return Response.json(
                { error: `Nội dung dịch cần từ 1 đến ${MAX_INPUT_CHARS} ký tự.` },
                { status: 400, headers: corsHeaders }
            );
        }

        // Scope Edge Cache to corpusVersion + retrieved RAG evidence + dynamic grammarRules so updates
        // immediately invalidate cached translations while identical shared-Wi-Fi queries hit cache.
        const edgeCache = getEdgeCache();
        let cacheKeyReq = null;
        if (edgeCache) {
            try {
                const evidenceDigest = summarizeEvidenceDigest(
                    glossary,
                    examples,
                    draft,
                    lockedSentences,
                    segments,
                    grammarRules,
                    grammarVersion
                );
                cacheKeyReq = await buildEdgeCacheRequest(direction, text, corpusVersion, evidenceDigest);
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

        const prompt = buildPrompt(
            text,
            direction,
            glossary,
            examples,
            draft,
            lockedSentences,
            segments,
            grammarRules
        );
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
