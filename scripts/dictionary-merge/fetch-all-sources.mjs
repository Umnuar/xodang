import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    DEFAULT_CORPUS_CACHE_DIR,
    EXCLUDED_MULTIMEDIA_CATS,
    PURE_XODANG_VOV4_CATEGORIES,
    appendVov4ArticlesJsonl,
    extractArticleIdFromUrl,
    loadExistingVov4Keys,
    writeCorpusManifest
} from './vov4-corpus-io.mjs';

const USER_AGENT = 'TuDienXoDangResearchHarvester/3.0 (+academic-language-preservation)';
const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_FETCH_RETRIES = 3;

const STATIC_RESOURCES = [
    {
        id: 'mks5_animals_1976',
        filename: 'mks5_animals.pdf',
        url: 'http://sealang.net/archives/mks/pdf/5:179-194.pdf',
        type: 'binary'
    },
    {
        id: 'smith_1975_velar_animals',
        filename: 'smith1975velar.pdf',
        url: 'http://sealang.net/sala/archives/pdf8/smith1975velar.pdf',
        type: 'binary'
    },
    {
        id: 'mks4_todrah_register_1973',
        filename: 'mks4_todrah.pdf',
        url: 'http://sealang.net/archives/mks/pdf/4:143-184.pdf',
        type: 'binary'
    },
    {
        id: 'mks4_sedang_ethnodialects_1973',
        filename: 'mks4_ethnodialects.pdf',
        url: 'http://sealang.net/archives/mks/pdf/4:43-51.pdf',
        type: 'binary'
    },
    {
        id: 'mks4_sedang_denasolar_1973',
        filename: 'mks4_denasolar.pdf',
        url: 'http://sealang.net/archives/mks/pdf/4:53-62.pdf',
        type: 'binary'
    },
    {
        id: 'smith_1973_eastern_nb',
        filename: 'smith1973eastern.pdf',
        url: 'http://sealang.net/sala/archives/pdf8/smith1973eastern.pdf',
        type: 'binary'
    },
    {
        id: 'rosetta_tdr_swadesh',
        filename: 'rosetta_tdr.txt',
        url: 'https://archive.org/download/rosettaproject_tdr_swadesh-1/tdr.txt',
        type: 'text'
    },
    {
        id: 'cadong_quangngai_portal',
        filename: 'cadong_quangngai.html',
        url: 'https://sdttg.quangngai.gov.vn/cac-dan-toc/dan-toc-ca-dong',
        type: 'text'
    },
    {
        id: 'cadong_vista_650',
        filename: 'cadong_vista_650.pdf',
        url: 'https://sti.vista.gov.vn/publication/download/246153-597c959acea9e0893aabed6bef8b855d.html',
        type: 'binary'
    },
    {
        id: 'github_tudienxedang_tree',
        filename: 'github_tudienxedang_tree.json',
        url: 'https://api.github.com/repos/tudienxedang/tudien/git/trees/main?recursive=1',
        type: 'text'
    }
];

function sanitizeShardName(raw) {
    return String(raw || '')
        .trim()
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^[._]+|[._]+$/g, '');
}

function parseMaxArticlesValue(raw) {
    const str = String(raw ?? '').trim().toLowerCase();
    if (!str || str === '0' || str === 'infinity' || str === 'inf' || str === 'unlimited') {
        return Number.POSITIVE_INFINITY;
    }
    const parsed = Number(str);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return Number.POSITIVE_INFINITY;
    }
    return Math.floor(parsed);
}

export function parseCliArgs(argv) {
    const opts = {
        outDir: DEFAULT_CORPUS_CACHE_DIR,
        vov4Only: false,
        pureOnly: false,
        shard: '',
        categories: null,
        pageStart: 0,
        pageEnd: null,
        concurrency: 6,
        delayMs: 120,
        checkpointEvery: 40,
        maxPages: null,
        maxArticles: null,
        force: false
    };

    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--out' && argv[i + 1]) {
            opts.outDir = path.resolve(argv[++i]);
        } else if (arg === '--vov4-only') {
            opts.vov4Only = true;
        } else if (arg === '--pure-only') {
            opts.pureOnly = true;
        } else if (arg === '--shard' && argv[i + 1]) {
            opts.shard = sanitizeShardName(argv[++i]);
        } else if (arg === '--categories' && argv[i + 1]) {
            opts.categories = argv[++i]
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
        } else if (arg === '--page-start' && argv[i + 1] !== undefined) {
            const parsed = Number(argv[++i]);
            opts.pageStart = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
        } else if (arg === '--page-end' && argv[i + 1] !== undefined) {
            const parsed = Number(argv[++i]);
            opts.pageEnd = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
        } else if (arg === '--concurrency' && argv[i + 1]) {
            const parsed = Number(argv[++i]);
            opts.concurrency = Number.isFinite(parsed) ? Math.min(32, Math.max(1, Math.floor(parsed))) : 6;
        } else if (arg === '--delay-ms' && argv[i + 1] !== undefined) {
            const parsed = Number(argv[++i]);
            opts.delayMs = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 120;
        } else if (arg === '--checkpoint-every' && argv[i + 1]) {
            const parsed = Number(argv[++i]);
            opts.checkpointEvery = Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 40;
        } else if (arg === '--max-pages' && argv[i + 1]) {
            const parsed = Number(argv[++i]);
            opts.maxPages = Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 3000;
        } else if (arg === '--max-articles' && argv[i + 1] !== undefined) {
            opts.maxArticles = parseMaxArticlesValue(argv[++i]);
        } else if (arg === '--force') {
            opts.force = true;
        }
    }

    const isFocusedVov4Run = opts.vov4Only || Boolean(opts.shard) || Array.isArray(opts.categories);
    if (opts.maxPages === null) {
        opts.maxPages = isFocusedVov4Run ? 3000 : 45;
    }
    if (opts.maxArticles === null) {
        opts.maxArticles = isFocusedVov4Run ? Number.POSITIVE_INFINITY : 2600;
    }

    return opts;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtmlEntities(text) {
    return String(text || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#0*39;/gi, "'")
        .replace(/&apos;/gi, "'")
        .replace(/&rsquo;/gi, '’')
        .replace(/&lsquo;/gi, '‘')
        .replace(/&rdquo;/gi, '”')
        .replace(/&ldquo;/gi, '“')
        .replace(/&ndash;/gi, '–')
        .replace(/&mdash;/gi, '—')
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function stripTags(html) {
    return decodeHtmlEntities(
        String(html || '')
            .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
            .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/\s+/g, ' ')
        .trim()
        .normalize('NFC');
}

async function fetchWithTimeout(url, timeoutMs = 20000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            redirect: 'follow',
            headers: {
                'User-Agent': USER_AGENT,
                Accept: '*/*'
            }
        });
        const arrayBuf = await res.arrayBuffer();
        return {
            ok: res.ok,
            status: res.status,
            finalUrl: res.url,
            contentType: res.headers.get('content-type') || '',
            retryAfter: res.headers.get('retry-after') || '',
            buffer: Buffer.from(arrayBuf)
        };
    } finally {
        clearTimeout(timer);
    }
}

async function fetchWithRetry(url, timeoutMs = 20000, maxRetries = MAX_FETCH_RETRIES) {
    let lastError = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
            const res = await fetchWithTimeout(url, timeoutMs);
            if (res.ok || !RETRYABLE_HTTP_STATUS.has(res.status) || attempt === maxRetries) {
                return res;
            }
            const retryAfterSec = Number(res.retryAfter);
            const backoffMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
                ? Math.min(15000, retryAfterSec * 1000)
                : Math.min(10000, 500 * Math.pow(2, attempt) + Math.floor(Math.random() * 200));
            await sleep(backoffMs);
        } catch (err) {
            lastError = err;
            if (attempt === maxRetries) {
                throw err;
            }
            const backoffMs = Math.min(10000, 500 * Math.pow(2, attempt) + Math.floor(Math.random() * 200));
            await sleep(backoffMs);
        }
    }
    throw lastError || new Error(`Failed to fetch ${url}`);
}

function isBoilerplateParagraph(text) {
    if (!text || text.length < 12) return true;
    const lowered = text.toLowerCase();
    const blocked = [
        'địa chỉ: 19a lê duẩn',
        'giấy phép báo điện tử',
        'email: chuongtrinhxodang',
        'video player is loading',
        'play video',
        'beginning of dialog window',
        'color black white red green',
        'font size 50%',
        'cơ quan thường trú khu vực tây nguyên',
        'ngế chêh hlá tơbeăng',
        'hơ’muăn: nhat lisa',
        "hơ'muăn: nhat lisa",
        'số điện thoại:',
        'theo dõi vov4 trên',
        'bản quyền thuộc về',
        'tòa soạn:'
    ];
    return blocked.some((frag) => lowered.includes(frag));
}

function splitSentences(paragraphs) {
    const sentences = [];
    for (const para of paragraphs) {
        const parts = para
            .split(/(?<=[.!?…])\s+(?=[A-ZÀ-ỸƠƯĐɃẮẰẶẲẴẤẦẬẨẪẾỀỆỂỄỐỒỘỔỖỚỜỢỞỠỨỪỰỬỮ'‘“"])/)
            .map((s) => s.trim())
            .filter((s) => s.length >= 6);
        for (const s of parts) {
            sentences.push(s);
        }
    }
    return sentences;
}

export function parseVov4Article(html, url, category) {
    const articleId = extractArticleIdFromUrl(url);
    const hasAudio = /<audio|\.mp3|\.m4a|media\.vov/i.test(String(html || ''));

    const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    const ogTitleMatch = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([\s\S]*?)["']/i)
        || html.match(/<meta\b[^>]*content=["']([\s\S]*?)["'][^>]*property=["']og:title["']/i);
    const titleTagMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    const title = stripTags(h1Match?.[1] || ogTitleMatch?.[1] || titleTagMatch?.[1] || '')
        .replace(/\s*\|\s*VOV4.*$/i, '')
        .trim();

    const dateMatch = html.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
    const date = dateMatch ? dateMatch[1] : '';

    const ogDescMatch = html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([\s\S]*?)["']/i)
        || html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([\s\S]*?)["']/i);
    const leadMeta = stripTags(ogDescMatch?.[1] || '');

    const articleContainerMatch = html.match(/<article\b[\s\S]*?<\/article>/i);
    const bodyHtml = articleContainerMatch ? articleContainerMatch[0] : html;

    const rawParagraphs = [];
    const pRegex = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = pRegex.exec(bodyHtml)) !== null) {
        const clean = stripTags(m[1]);
        if (!isBoilerplateParagraph(clean)) {
            rawParagraphs.push(clean);
        }
    }
    if (rawParagraphs.length === 0) {
        const blockRegex = /<(?:p|div)\b[^>]*(?:field--name-body|sapo|lead|text-long|detail)[^>]*>([\s\S]*?)<\/(?:p|div)>/gi;
        let bm;
        while ((bm = blockRegex.exec(html)) !== null) {
            const clean = stripTags(bm[1]);
            if (!isBoilerplateParagraph(clean)) {
                rawParagraphs.push(clean);
            }
        }
    }

    const dedupParagraphs = [];
    const seen = new Set();
    if (leadMeta && !isBoilerplateParagraph(leadMeta)) {
        seen.add(leadMeta.toLowerCase());
        dedupParagraphs.push(leadMeta);
    }
    for (const p of rawParagraphs) {
        const k = p.toLowerCase();
        if (!seen.has(k)) {
            seen.add(k);
            dedupParagraphs.push(p);
        }
    }

    const sentences = splitSentences(dedupParagraphs);
    const wordCount = dedupParagraphs.join(' ').split(/\s+/).filter(Boolean).length;

    return {
        url,
        articleId,
        category,
        title,
        date,
        hasAudio,
        lead: leadMeta || dedupParagraphs[0] || '',
        paragraphs: dedupParagraphs,
        sentences,
        wordCount,
        fetchedAt: new Date().toISOString()
    };
}

export function extractArticleLinksFromHtml(html) {
    const links = new Set();
    const hrefRegex = /href=["']([^"']+\.vov4(?:\?[^"']*)?)["']/gi;
    let m;
    while ((m = hrefRegex.exec(String(html || ''))) !== null) {
        let raw = m[1].split('?')[0].split('#')[0];
        if (raw.startsWith('/')) {
            raw = `https://vov4.vov.vn${raw}`;
        }
        if (raw.startsWith('https://vov4.vov.vn/xodang/') && /\-\d+\.vov4$/i.test(raw)) {
            links.add(raw);
        }
    }
    return [...links];
}

export function detectMaxPageFromHtml(html) {
    let maxPage = null;
    const pageRe = /[?&]page=(\d+)/gi;
    let m;
    while ((m = pageRe.exec(String(html || ''))) !== null) {
        const num = Number.parseInt(m[1], 10);
        if (Number.isFinite(num) && num >= 0 && num < 9999) {
            if (maxPage === null || num > maxPage) {
                maxPage = num;
            }
        }
    }
    return maxPage;
}

async function discoverVov4Categories(opts) {
    if (Array.isArray(opts.categories) && opts.categories.length > 0) {
        return opts.pureOnly
            ? opts.categories.filter((c) => !EXCLUDED_MULTIMEDIA_CATS.has(c))
            : [...opts.categories];
    }
    if (opts.pureOnly) {
        return [...PURE_XODANG_VOV4_CATEGORIES];
    }

    const catSet = new Set(PURE_XODANG_VOV4_CATEGORIES);
    try {
        const res = await fetchWithRetry('https://vov4.vov.vn/xodang', 20000);
        if (res.ok) {
            const html = res.buffer.toString('utf8');
            const navRe = /href=["'](?:https:\/\/vov4\.vov\.vn)?\/xodang\/([a-z0-9-]+)["']/gi;
            let m;
            while ((m = navRe.exec(html)) !== null) {
                const slug = m[1];
                if (slug && !['taxonomy', 'node', 'search', 'rss', 'user'].includes(slug)) {
                    catSet.add(slug);
                }
            }
        }
    } catch {
        // Fall back to curated 9 pure categories on transient discovery error.
    }
    return [...catSet];
}

async function probeCategoryWidgetAndPager(baseUrl) {
    const widgetLinkSet = new Set();
    let detectedMaxPage = null;
    try {
        const res = await fetchWithRetry(`${baseUrl}?page=9999`, 20000);
        if (res.ok) {
            const html = res.buffer.toString('utf8');
            for (const link of extractArticleLinksFromHtml(html)) {
                widgetLinkSet.add(link);
            }
            detectedMaxPage = detectMaxPageFromHtml(html);
        }
    } catch {
        // Proceed without widget pre-filter if probe fails.
    }
    return { widgetLinkSet, detectedMaxPage };
}

export async function crawlVov4Deep(outDir, opts) {
    const isSharded = Boolean(opts.shard);
    const targetJsonl = isSharded
        ? path.join(outDir, 'shards', `${opts.shard}.jsonl`)
        : path.join(outDir, 'vov4_corpus.jsonl');
    const failedJsonl = isSharded
        ? path.join(outDir, 'shards', `${opts.shard}.failed.jsonl`)
        : path.join(outDir, 'vov4_failed.jsonl');

    fs.mkdirSync(path.dirname(targetJsonl), { recursive: true });
    if (opts.force) {
        if (fs.existsSync(targetJsonl)) fs.unlinkSync(targetJsonl);
        if (fs.existsSync(failedJsonl)) fs.unlinkSync(failedJsonl);
    }

    const existing = opts.force
        ? { urls: new Set(), articleIds: new Set(), count: 0 }
        : loadExistingVov4Keys(targetJsonl);

    const seenUrls = new Set(existing.urls);
    const seenIds = new Set(existing.articleIds);
    const categories = await discoverVov4Categories(opts);

    let newlyFetchedArticles = 0;
    let totalDiscoveredUrls = 0;
    let skippedAlreadyCached = 0;
    let emptyParagraphSkipped = 0;
    let fetchFailures = 0;
    let newlyFetchedSentences = 0;
    let newlyFetchedWords = 0;
    let newlyFetchedWithAudio = 0;
    let nextProgressLog = 100;

    const pendingArticles = [];
    const pendingFailed = [];
    const categoryStats = {};
    const actualByCategory = {};

    const flushCheckpoints = () => {
        if (pendingArticles.length > 0) {
            appendVov4ArticlesJsonl(targetJsonl, pendingArticles);
            pendingArticles.length = 0;
        }
        if (pendingFailed.length > 0) {
            appendVov4ArticlesJsonl(failedJsonl, pendingFailed);
            pendingFailed.length = 0;
        }
    };

    const fetchArticleBatch = async (urlPairs) => {
        for (let i = 0; i < urlPairs.length; i += opts.concurrency) {
            if (existing.count + newlyFetchedArticles >= opts.maxArticles) {
                break;
            }
            const remainingBudget = opts.maxArticles - (existing.count + newlyFetchedArticles);
            const sliceLen = Number.isFinite(remainingBudget)
                ? Math.min(opts.concurrency, Math.max(0, remainingBudget))
                : opts.concurrency;
            const batch = urlPairs.slice(i, i + sliceLen);
            if (batch.length === 0) break;

            const results = await Promise.all(
                batch.map(async ([url, cat]) => {
                    try {
                        const res = await fetchWithRetry(url, 20000);
                        if (!res.ok) {
                            return { error: `HTTP ${res.status}`, status: res.status, url, category: cat };
                        }
                        const parsed = parseVov4Article(res.buffer.toString('utf8'), url, cat);
                        return { article: parsed };
                    } catch (err) {
                        return { error: err?.message || 'fetch error', status: 0, url, category: cat };
                    }
                })
            );

            for (const item of results) {
                if (item.article) {
                    const art = item.article;
                    seenUrls.add(art.url);
                    if (art.articleId) seenIds.add(art.articleId);
                    if (art.paragraphs.length > 0) {
                        pendingArticles.push(art);
                        newlyFetchedArticles += 1;
                        newlyFetchedSentences += art.sentences.length;
                        newlyFetchedWords += art.wordCount;
                        if (art.hasAudio) newlyFetchedWithAudio += 1;
                        actualByCategory[art.category] = (actualByCategory[art.category] || 0) + 1;
                    } else {
                        emptyParagraphSkipped += 1;
                    }
                } else if (item.error) {
                    fetchFailures += 1;
                    pendingFailed.push({
                        url: item.url,
                        articleId: extractArticleIdFromUrl(item.url),
                        category: item.category,
                        status: item.status || 0,
                        error: item.error,
                        failedAt: new Date().toISOString()
                    });
                }
            }

            if (pendingArticles.length >= opts.checkpointEvery || pendingFailed.length >= opts.checkpointEvery) {
                flushCheckpoints();
            }

            if (newlyFetchedArticles >= nextProgressLog) {
                console.log(
                    `[vov4${opts.shard ? `:${opts.shard}` : ''}] progress: +${newlyFetchedArticles} new (total=${existing.count + newlyFetchedArticles}, cachedSkip=${skippedAlreadyCached}, failed=${fetchFailures})`
                );
                while (nextProgressLog <= newlyFetchedArticles) {
                    nextProgressLog += 100;
                }
            }

            if (opts.delayMs > 0) {
                await sleep(opts.delayMs);
            }
        }
    };

    try {
        for (const slug of categories) {
            if (existing.count + newlyFetchedArticles >= opts.maxArticles) {
                break;
            }
            const baseUrl = `https://vov4.vov.vn/xodang/${slug}`;
            const { widgetLinkSet, detectedMaxPage } = await probeCategoryWidgetAndPager(baseUrl);

            const startPage = Math.max(0, opts.pageStart);
            const maxAllowedPage = startPage + opts.maxPages - 1;
            const endPage = opts.pageEnd !== null
                ? opts.pageEnd
                : detectedMaxPage !== null
                    ? Math.min(detectedMaxPage, maxAllowedPage)
                    : maxAllowedPage;

            let visitedPages = 0;
            let listedUrls = 0;
            let consecutiveEmpty = 0;
            const catSeenInRun = new Set();

            for (let page = startPage; page <= endPage; page += 1) {
                if (existing.count + newlyFetchedArticles >= opts.maxArticles) {
                    break;
                }
                const pageUrl = page === 0 ? baseUrl : `${baseUrl}?page=${page}`;
                try {
                    const res = await fetchWithRetry(pageUrl, 20000);
                    if (!res.ok) {
                        consecutiveEmpty += 1;
                        if (consecutiveEmpty >= 2) break;
                        continue;
                    }
                    visitedPages += 1;
                    const html = res.buffer.toString('utf8');
                    const rawLinks = extractArticleLinksFromHtml(html);

                    // Keep only main content links (exclude the ~8 sidebar widget links repeated on every page)
                    const pageQueue = [];
                    let newMainLinksOnPage = 0;

                    for (const link of rawLinks) {
                        if (widgetLinkSet.has(link)) continue;
                        if (catSeenInRun.has(link)) continue;
                        catSeenInRun.add(link);
                        newMainLinksOnPage += 1;
                        listedUrls += 1;
                        totalDiscoveredUrls += 1;

                        const linkCatMatch = link.match(/\/xodang\/([^/]+)\//);
                        const canonicalCat = linkCatMatch?.[1] || slug;
                        if (opts.pureOnly && EXCLUDED_MULTIMEDIA_CATS.has(canonicalCat)) {
                            continue;
                        }

                        const artId = extractArticleIdFromUrl(link);
                        if (seenUrls.has(link) || (artId && seenIds.has(artId))) {
                            skippedAlreadyCached += 1;
                            continue;
                        }
                        pageQueue.push([link, canonicalCat]);
                    }

                    if (newMainLinksOnPage === 0) {
                        consecutiveEmpty += 1;
                        if (consecutiveEmpty >= 2) break;
                    } else {
                        consecutiveEmpty = 0;
                    }

                    if (pageQueue.length > 0) {
                        await fetchArticleBatch(pageQueue);
                    }
                } catch {
                    consecutiveEmpty += 1;
                    if (consecutiveEmpty >= 2) break;
                }

                if (opts.delayMs > 0) {
                    await sleep(opts.delayMs);
                }
            }

            categoryStats[slug] = {
                listedUrls,
                visitedListPages: visitedPages,
                widgetLinksFiltered: widgetLinkSet.size,
                detectedMaxPage,
                pageRange: [startPage, endPage]
            };
        }
    } finally {
        flushCheckpoints();
    }

    return {
        fetchedAt: new Date().toISOString(),
        targetJsonl,
        failedJsonl,
        shard: opts.shard || null,
        previousCachedCount: existing.count,
        totalDiscoveredUrls,
        skippedAlreadyCached,
        newlyFetchedArticles,
        totalFetchedArticles: existing.count + newlyFetchedArticles,
        emptyParagraphSkipped,
        fetchFailures,
        newlyFetchedSentences,
        newlyFetchedWords,
        newlyFetchedWithAudio,
        categoryStats,
        actualByCategory
    };
}

async function crawlStarlingNobet(outDir, force) {
    const dest = path.join(outDir, 'starling_nobet.json');
    if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 500) {
        return JSON.parse(fs.readFileSync(dest, 'utf8'));
    }

    const entries = [];
    let pagesFetched = 0;
    let first = 1;
    while (first <= 920) {
        const url = `https://starlingdb.org/cgi-bin/response.cgi?root=config&morpho=0&basename=%5Cdata%5Caas%5Cbahnar%5Cnobet&first=${first}`;
        try {
            const res = await fetchWithRetry(url, 20000);
            if (!res.ok) break;
            const html = res.buffer.toString('utf8');
            pagesFetched += 1;
            const recordBlocks = [...html.matchAll(/<div\b[^>]*class=["']results_record["'][^>]*>([\s\S]*?)<\/div>/gi)];
            const rowBlocks = recordBlocks.length > 0 ? recordBlocks : [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
            let foundOnPage = 0;

            for (const match of rowBlocks) {
                const blockHtml = match[1];
                const cleanText = stripTags(blockHtml.replace(/<br\s*\/?>/gi, ' | ').replace(/<\/div>/gi, ' | '));
                if (!/Sedang|Todrah/i.test(cleanText)) continue;
                const pnbMatch = blockHtml.match(/(?:Proto-North Bahnaric|Proto[^:]*):\s*([^<\n]+)/i);
                const meanMatch = blockHtml.match(/(?:Meaning|English meaning|Gloss):\s*([^<\n]+)/i);
                const sedMatch = blockHtml.match(/Sedang:\s*([^<\n]+)/i);
                const tdrModraMatch = blockHtml.match(/Todrah\s*\(?Modra\)?:\s*([^<\n]+)/i);
                const tdrDidraMatch = blockHtml.match(/Todrah\s*\(?Didra\)?:\s*([^<\n]+)/i);
                const sedForm = sedMatch ? stripTags(sedMatch[1]) : '';
                const tdrModra = tdrModraMatch ? stripTags(tdrModraMatch[1]) : '';
                const tdrDidra = tdrDidraMatch ? stripTags(tdrDidraMatch[1]) : '';
                const meaning = meanMatch ? stripTags(meanMatch[1]) : '';
                const proto = pnbMatch ? stripTags(pnbMatch[1]) : '';

                if (sedForm || tdrModra || tdrDidra) {
                    entries.push({ first, proto, meaning, sedForm, tdrModra, tdrDidra, rawSnippet: cleanText.slice(0, 260) });
                    foundOnPage += 1;
                }
            }
            if (foundOnPage === 0 && !/Sedang|Proto/i.test(html)) break;
        } catch {
            break;
        }
        first += 20;
        await sleep(120);
    }

    const payload = { fetchedAt: new Date().toISOString(), pagesFetched, count: entries.length, entries };
    fs.writeFileSync(dest, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
}

async function fetchWiktionaryLive(outDir, force) {
    const dest = path.join(outDir, 'wiktionary_live.json');
    if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 200) {
        return JSON.parse(fs.readFileSync(dest, 'utf8'));
    }

    const categories = [
        'Thể_loại:Mục_từ_tiếng_Xơ_Đăng',
        'Thể_loại:Mục_từ_tiếng_Tơ_Đrá',
        'Thể_loại:Mục_từ_tiếng_Mơ_Nâm'
    ];
    const result = {};

    for (const cat of categories) {
        const members = [];
        let cmcontinue = '';
        for (let page = 0; page < 10; page += 1) {
            const apiUrl = `https://vi.wiktionary.org/w/api.php?action=query&list=categorymembers&cmtitle=${encodeURIComponent(cat)}&cmlimit=500&format=json${cmcontinue ? `&cmcontinue=${encodeURIComponent(cmcontinue)}` : ''}`;
            try {
                const res = await fetchWithRetry(apiUrl, 20000);
                if (!res.ok) break;
                const json = JSON.parse(res.buffer.toString('utf8'));
                for (const item of json?.query?.categorymembers || []) {
                    if (item?.title) members.push(String(item.title).normalize('NFC'));
                }
                cmcontinue = json?.continue?.cmcontinue || '';
                if (!cmcontinue) break;
            } catch {
                break;
            }
        }
        result[cat] = { count: members.length, titles: members };
    }

    const payload = { fetchedAt: new Date().toISOString(), categories: result };
    fs.writeFileSync(dest, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
}

async function main() {
    const opts = parseCliArgs(process.argv.slice(2));
    fs.mkdirSync(opts.outDir, { recursive: true });

    if (opts.vov4Only) {
        const vov4 = await crawlVov4Deep(opts.outDir, opts);
        const manifestName = opts.shard ? path.join('shards', `${opts.shard}.manifest.json`) : 'vov4_crawl_summary.json';
        writeCorpusManifest(path.join(opts.outDir, manifestName), vov4);
        console.log(JSON.stringify(vov4, null, 2));
        return;
    }

    const staticStatus = [];
    for (const item of STATIC_RESOURCES) {
        const dest = path.join(opts.outDir, item.filename);
        if (!opts.force && fs.existsSync(dest) && fs.statSync(dest).size > 200) {
            staticStatus.push({ id: item.id, filename: item.filename, status: 'cached', bytes: fs.statSync(dest).size });
            continue;
        }
        try {
            const res = await fetchWithRetry(item.url, 30000);
            if (!res.ok) {
                staticStatus.push({ id: item.id, filename: item.filename, status: `error_http_${res.status}`, bytes: 0 });
                continue;
            }
            const buf = res.buffer;
            const looksHtmlError = item.type === 'binary' && buf.slice(0, 64).toString('utf8').includes('<html');
            if (looksHtmlError) {
                staticStatus.push({ id: item.id, filename: item.filename, status: 'error_html_wrapper', bytes: buf.length });
                continue;
            }
            fs.writeFileSync(dest, buf);
            staticStatus.push({ id: item.id, filename: item.filename, status: 'ok', bytes: buf.length, contentType: res.contentType });
        } catch (err) {
            staticStatus.push({ id: item.id, filename: item.filename, status: `error_${err?.message || 'failed'}`, bytes: 0 });
        }
    }

    const starling = await crawlStarlingNobet(opts.outDir, opts.force);
    const wikt = await fetchWiktionaryLive(opts.outDir, opts.force);
    const vov4 = await crawlVov4Deep(opts.outDir, opts);

    const manifest = {
        generatedAt: new Date().toISOString(),
        staticResources: staticStatus,
        starlingNobet: { pagesFetched: starling.pagesFetched, count: starling.count },
        wiktionaryLive: Object.fromEntries(Object.entries(wikt.categories).map(([k, v]) => [k, v.count])),
        vov4
    };

    writeCorpusManifest(path.join(opts.outDir, 'expanded_manifest.json'), manifest);
    console.log(JSON.stringify(manifest, null, 2));
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
