import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_OUT_DIR = 'C:\\Users\\umnuar\\.gemini\\antigravity-cli\\brain\\9f2735a4-e6c4-4737-b370-8a5b0d9f7750\\scratch\\audit_corpus';
const USER_AGENT = 'TuDienXoDangResearchHarvester/2.0 (+academic-language-preservation)';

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

const SEED_VOV4_CATEGORIES = [
    'todroang-neo-ai-pole-pola-thoi-su-xa-hoi',
    'troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song',
    'pei-chiak-nha-nong',
    'iva-suc-khoe',
    'thon-pole-neo-nong-thon-moi',
    'mohno-tua-lem-tro-van-hoa',
    'cheh-xo-ing-pole-pola-van-nghe-dan-gian',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
];

function parseCliArgs(argv) {
    const opts = {
        outDir: DEFAULT_OUT_DIR,
        maxPages: 45,
        maxArticles: 2600,
        force: false,
        delayMs: 100
    };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--out' && argv[i + 1]) {
            opts.outDir = path.resolve(argv[++i]);
        } else if (arg === '--max-pages' && argv[i + 1]) {
            opts.maxPages = Math.max(1, Number(argv[++i]) || 45);
        } else if (arg === '--max-articles' && argv[i + 1]) {
            opts.maxArticles = Math.max(1, Number(argv[++i]) || 2600);
        } else if (arg === '--delay-ms' && argv[i + 1]) {
            opts.delayMs = Math.max(0, Number(argv[++i]) || 100);
        } else if (arg === '--force') {
            opts.force = true;
        }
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
            buffer: Buffer.from(arrayBuf)
        };
    } finally {
        clearTimeout(timer);
    }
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
        'hơ\'muăn: nhat lisa',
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

function parseVov4Article(html, url, category) {
    const idMatch = url.match(/\-(\d+)\.vov4/i);
    const articleId = idMatch ? idMatch[1] : url;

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
        lead: leadMeta || dedupParagraphs[0] || '',
        paragraphs: dedupParagraphs,
        sentences,
        wordCount,
        fetchedAt: new Date().toISOString()
    };
}

function extractArticleLinksFromHtml(html) {
    const links = new Set();
    const hrefRegex = /href=["']([^"']+\.vov4(?:\?[^"']*)?)["']/gi;
    let m;
    while ((m = hrefRegex.exec(html)) !== null) {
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

async function discoverVov4Categories() {
    const catSet = new Set(SEED_VOV4_CATEGORIES);
    try {
        const res = await fetchWithTimeout('https://vov4.vov.vn/xodang', 20000);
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
    }
    return [...catSet];
}

async function crawlVov4Deep(outDir, opts) {
    const corpusPath = path.join(outDir, 'vov4_corpus.json');
    const existingArticlesByUrl = new Map();
    if (fs.existsSync(corpusPath) && !opts.force) {
        try {
            const prev = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
            for (const a of prev.articles || []) {
                if (a?.url && Array.isArray(a.paragraphs) && a.paragraphs.length > 0) {
                    const cleanParagraphs = a.paragraphs.filter((p) => !isBoilerplateParagraph(p));
                    const cleanSentences = splitSentences(cleanParagraphs);
                    const cleanWords = cleanParagraphs.join(' ').split(/\s+/).filter(Boolean).length;
                    existingArticlesByUrl.set(a.url, {
                        ...a,
                        paragraphs: cleanParagraphs,
                        sentences: cleanSentences,
                        wordCount: cleanWords
                    });
                }
            }
        } catch {
        }
    }

    const categories = await discoverVov4Categories();
    const discoveredAll = new Map();
    const discoveredByCat = new Map();
    const categoryStats = {};

    for (const slug of categories) {
        const baseUrl = `https://vov4.vov.vn/xodang/${slug}`;
        const catUrls = [];
        const catSeen = new Set();
        let visitedPages = 0;
        let consecutiveEmpty = 0;

        for (let page = 0; page < opts.maxPages; page += 1) {
            const pageUrl = page === 0 ? baseUrl : `${baseUrl}?page=${page}`;
            try {
                const res = await fetchWithTimeout(pageUrl, 20000);
                if (!res.ok) {
                    consecutiveEmpty += 1;
                    if (consecutiveEmpty >= 2) break;
                    continue;
                }
                visitedPages += 1;
                const html = res.buffer.toString('utf8');
                const links = extractArticleLinksFromHtml(html);
                let newInCat = 0;
                for (const link of links) {
                    const linkCatMatch = link.match(/\/xodang\/([^/]+)\//);
                    const canonicalCat = linkCatMatch?.[1] || slug;
                    if (!discoveredAll.has(link)) {
                        discoveredAll.set(link, canonicalCat);
                    }
                    if (!catSeen.has(link)) {
                        catSeen.add(link);
                        catUrls.push([link, canonicalCat]);
                        newInCat += 1;
                    }
                }
                if (newInCat === 0) {
                    consecutiveEmpty += 1;
                    if (page > 0 && consecutiveEmpty >= 2) break;
                } else {
                    consecutiveEmpty = 0;
                }
            } catch {
                consecutiveEmpty += 1;
                if (consecutiveEmpty >= 2) break;
            }
            if (opts.delayMs > 0) await sleep(opts.delayMs);
        }

        discoveredByCat.set(slug, catUrls);
        categoryStats[slug] = { listedUrls: catUrls.length, visitedListPages: visitedPages };
    }

    const roundRobinSelection = [];
    const selectedSet = new Set();
    for (const [url, cat] of existingArticlesByUrl.entries() ? [...existingArticlesByUrl.entries()].map(([u, a]) => [u, a.category || 'khac']) : []) {
        if (!selectedSet.has(url)) {
            selectedSet.add(url);
            roundRobinSelection.push([url, discoveredAll.get(url) || cat]);
        }
    }

    const pointers = new Map([...discoveredByCat.keys()].map((k) => [k, 0]));
    let progressed = true;
    while (roundRobinSelection.length < opts.maxArticles && progressed) {
        progressed = false;
        for (const [slug, list] of discoveredByCat.entries()) {
            const idx = pointers.get(slug) || 0;
            if (idx < list.length) {
                pointers.set(slug, idx + 1);
                progressed = true;
                const [url, cat] = list[idx];
                if (!selectedSet.has(url)) {
                    selectedSet.add(url);
                    roundRobinSelection.push([url, cat]);
                    if (roundRobinSelection.length >= opts.maxArticles) break;
                }
            }
        }
    }

    const articles = [];
    const toFetch = [];
    for (const [url, cat] of roundRobinSelection) {
        const cached = existingArticlesByUrl.get(url);
        if (cached) {
            articles.push(cached);
        } else {
            toFetch.push([url, cat]);
        }
    }

    let fetchFailures = 0;
    const concurrency = 6;
    for (let i = 0; i < toFetch.length; i += concurrency) {
        const batch = toFetch.slice(i, i + concurrency);
        const results = await Promise.all(
            batch.map(async ([url, cat]) => {
                try {
                    const res = await fetchWithTimeout(url, 20000);
                    if (!res.ok) return { error: `HTTP ${res.status}`, url };
                    const parsed = parseVov4Article(res.buffer.toString('utf8'), url, cat);
                    return { article: parsed };
                } catch (err) {
                    return { error: err?.message || 'fetch error', url };
                }
            })
        );
        for (const item of results) {
            if (item.article && item.article.paragraphs.length > 0) {
                articles.push(item.article);
            } else if (item.error) {
                fetchFailures += 1;
            }
        }
        if (opts.delayMs > 0) await sleep(opts.delayMs);
    }

    const actualByCategory = {};
    for (const a of articles) {
        const c = a.category || 'khac';
        actualByCategory[c] = (actualByCategory[c] || 0) + 1;
    }

    const payload = {
        fetchedAt: new Date().toISOString(),
        previousCachedCount: existingArticlesByUrl.size,
        totalDiscoveredUrls: discoveredAll.size,
        totalFetchedArticles: articles.length,
        newlyFetchedArticles: articles.length - existingArticlesByUrl.size,
        fetchFailures,
        totalSentences: articles.reduce((acc, a) => acc + (a.sentences?.length || 0), 0),
        totalWords: articles.reduce((acc, a) => acc + (a.wordCount || 0), 0),
        categoryStats,
        actualByCategory,
        articles
    };
    fs.writeFileSync(corpusPath, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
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
            const res = await fetchWithTimeout(url, 20000);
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
                const res = await fetchWithTimeout(apiUrl, 20000);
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

    const staticStatus = [];
    for (const item of STATIC_RESOURCES) {
        const dest = path.join(opts.outDir, item.filename);
        if (!opts.force && fs.existsSync(dest) && fs.statSync(dest).size > 200) {
            staticStatus.push({ id: item.id, filename: item.filename, status: 'cached', bytes: fs.statSync(dest).size });
            continue;
        }
        try {
            const res = await fetchWithTimeout(item.url, 30000);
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
        vov4: {
            previousCachedCount: vov4.previousCachedCount,
            totalDiscoveredUrls: vov4.totalDiscoveredUrls,
            totalFetchedArticles: vov4.totalFetchedArticles,
            newlyFetchedArticles: vov4.newlyFetchedArticles,
            fetchFailures: vov4.fetchFailures,
            totalSentences: vov4.totalSentences,
            totalWords: vov4.totalWords,
            categoryStats: vov4.categoryStats,
            actualByCategory: vov4.actualByCategory
        }
    };

    fs.writeFileSync(path.join(opts.outDir, 'expanded_manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    console.log(JSON.stringify(manifest, null, 2));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
