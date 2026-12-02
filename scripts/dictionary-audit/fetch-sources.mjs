import fs from 'fs';
import path from 'path';

const DEFAULT_OUT_DIR = path.resolve(process.cwd(), 'scratch_audit');
const USER_AGENT = 'TuDienXoDangAuditBot/1.0 (+research-dictionary-audit)';

const STATIC_RESOURCES = [
    {
        id: 'sealang_sedang_tsv',
        filename: 'sealang_sedang.tsv',
        url: 'http://www.sealang.net/monkhmer/database/retrieve.pl?format=tab&language=Sedang&sort=gloss',
        type: 'text'
    },
    {
        id: 'kaikki_xodang_jsonl',
        filename: 'kaikki_xodang.jsonl',
        url: 'https://kaikki.org/viwiktionary/Ti%E1%BA%BFng%20X%C6%A1%20%C4%90%C4%83ng/kaikki.org-dictionary-Ti%E1%BA%BFngX%C6%A1%C4%90%C4%83ng.jsonl',
        type: 'text'
    },
    {
        id: 'lexibank_sidwell_languages',
        filename: 'lexibank_sidwell_languages.csv',
        url: 'https://raw.githubusercontent.com/lexibank/sidwellbahnaric/main/cldf/languages.csv',
        type: 'text'
    },
    {
        id: 'lexibank_sidwell_forms',
        filename: 'lexibank_sidwell_forms.csv',
        url: 'https://raw.githubusercontent.com/lexibank/sidwellbahnaric/main/cldf/forms.csv',
        type: 'text'
    },
    {
        id: 'lexibank_sidwell_parameters',
        filename: 'lexibank_sidwell_parameters.csv',
        url: 'https://raw.githubusercontent.com/lexibank/sidwellbahnaric/main/cldf/parameters.csv',
        type: 'text'
    },
    {
        id: 'lexibank_peiros_languages',
        filename: 'lexibank_peiros_languages.csv',
        url: 'https://raw.githubusercontent.com/lexibank/peirosaustroasiatic/master/cldf/languages.csv',
        type: 'text'
    },
    {
        id: 'lexibank_peiros_forms',
        filename: 'lexibank_peiros_forms.csv',
        url: 'https://raw.githubusercontent.com/lexibank/peirosaustroasiatic/master/cldf/forms.csv',
        type: 'text'
    },
    {
        id: 'lexibank_peiros_parameters',
        filename: 'lexibank_peiros_parameters.csv',
        url: 'https://raw.githubusercontent.com/lexibank/peirosaustroasiatic/master/cldf/parameters.csv',
        type: 'text'
    },
    {
        id: 'sil_lcdd17_sedang_dictionary',
        filename: 'LCDD_17_Sedang_dictionary.pdf',
        url: 'https://www.sil.org/system/files/reapdata/22/41/46/22414697997140969018098443047634237180/LCDD_17_Sedang_dictionary.pdf',
        type: 'binary'
    },
    {
        id: 'smith_1979_sedang_grammar',
        filename: 'PL-B50.pdf',
        url: 'http://sealang.net/archives/pl/pdf/PL-B50.pdf',
        type: 'binary'
    },
    {
        id: 'smith_1969_sedang_affixation',
        filename: 'smith1969sedang.pdf',
        url: 'http://sealang.net/archives/mks/pdf/3:108-129.pdf',
        type: 'binary'
    },
    {
        id: 'smith_1976_sedang_pronouns',
        filename: 'smith1976pronouns.pdf',
        url: 'http://sealang.net/archives/mks/pdf/5:165-178.pdf',
        type: 'binary'
    },
    {
        id: 'chinh_diu_2017_questions',
        filename: 'chinh_diu_2017.pdf',
        url: 'https://jst-ud.vn/jst-ud/article/download/3195/3195/6674',
        type: 'binary'
    },
    {
        id: 'qd748_kontum_2023',
        filename: 'qd748_kontum.html',
        url: 'https://vanban.phaplyvn.com/vb/quyet-dinh-748-qd-ubnd-nam-2023-chon-tieng-dan-toc-thieu-so-de-trien-khai-boi-duong-va-ban-hanh-chuong-trinh-chi-tiet-boi-duong-tieng-dan-toc-thieu-so-tren-dia-ban-tinh-kon-tum',
        type: 'text'
    },
    {
        id: 'tudien_vov_home',
        filename: 'tudien_vov_home.html',
        url: 'https://tudien.vov.gov.vn/',
        type: 'text'
    }
];

const VOV4_CATEGORIES = [
    { slug: 'todroang-neo-ai-pole-pola-thoi-su-xa-hoi', label: 'Thoi su xa hoi' },
    { slug: 'troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song', label: 'Chinh sach va cuoc song' },
    { slug: 'pei-chiak-nha-nong', label: 'Nha nong' },
    { slug: 'iva-suc-khoe', label: 'Suc khoe' },
    { slug: 'thon-pole-neo-nong-thon-moi', label: 'Nong thon moi' },
    { slug: 'mohno-tua-lem-tro-van-hoa', label: 'Van hoa' },
    { slug: 'cheh-xo-ing-pole-pola-van-nghe-dan-gian', label: 'Van nghe dan gian' }
];

function parseCliArgs(argv) {
    const opts = {
        outDir: DEFAULT_OUT_DIR,
        maxPages: 12,
        maxArticles: 420,
        force: false,
        delayMs: 150
    };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--out' && argv[i + 1]) {
            opts.outDir = path.resolve(argv[++i]);
        } else if (arg === '--max-pages' && argv[i + 1]) {
            opts.maxPages = Math.max(1, Number(argv[++i]) || 12);
        } else if (arg === '--max-articles' && argv[i + 1]) {
            opts.maxArticles = Math.max(1, Number(argv[++i]) || 420);
        } else if (arg === '--delay-ms' && argv[i + 1]) {
            opts.delayMs = Math.max(0, Number(argv[++i]) || 150);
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
            .replace(/<!--[\s\S]*?-->/g, ' ')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/\s+/g, ' ')
        .trim()
        .normalize('NFC');
}

async function fetchWithTimeout(url, timeoutMs = 30000) {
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

function extractArticleLinksFromHtml(html, categorySlug) {
    const links = new Set();
    const hrefRegex = /href=["']([^"']+\.vov4(?:\?[^"']*)?)["']/gi;
    let m;
    while ((m = hrefRegex.exec(html)) !== null) {
        let raw = m[1].split('?')[0].split('#')[0];
        if (raw.startsWith('/')) {
            raw = `https://vov4.vov.vn${raw}`;
        }
        if (raw.startsWith('https://vov4.vov.vn/xodang/') && /\-\d+\.vov4$/i.test(raw)) {
            if (!categorySlug || raw.includes(`/${categorySlug}/`)) {
                links.add(raw);
            } else {
                links.add(raw);
            }
        }
    }
    return [...links];
}

function extractNextPageUrls(html, categoryUrl) {
    const nextUrls = new Set();
    const pageRegex = /href=["']([^"']*[?&]page=(\d+)[^"']*)["']/gi;
    let m;
    while ((m = pageRegex.exec(html)) !== null) {
        const href = decodeHtmlEntities(m[1]);
        if (href.startsWith('http')) {
            nextUrls.add(href);
        } else if (href.startsWith('?')) {
            nextUrls.add(`${categoryUrl}${href}`);
        } else if (href.startsWith('/')) {
            nextUrls.add(`https://vov4.vov.vn${href}`);
        }
    }
    return [...nextUrls];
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

function isBoilerplateParagraph(text) {
    if (!text || text.length < 15) return true;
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
        'số điện thoại:',
        'theo dõi vov4 trên'
    ];
    return blocked.some((frag) => lowered.includes(frag));
}

function parseVov4Article(html, url, category) {
    const idMatch = url.match(/\-(\d+)\.vov4/i);
    const articleId = idMatch ? idMatch[1] : url;

    const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    const ogTitleMatch = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([\s\S]*?)["']/i)
        || html.match(/<meta\b[^>]*content=["']([\s\S]*?)["'][^>]*property=["']og:title["']/i);
    const titleTagMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    const title = stripTags(h1Match?.[1] || ogTitleMatch?.[1] || titleTagMatch?.[1] || '').replace(/\s*\|\s*VOV4.*$/i, '').trim();

    const dateMatch = html.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
    const date = dateMatch ? dateMatch[1] : '';

    const ogDescMatch = html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([\s\S]*?)["']/i)
        || html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([\s\S]*?)["']/i);
    const leadMeta = stripTags(ogDescMatch?.[1] || '');

    let bodyHtml = '';
    const articleContainerMatch = html.match(/<article\b[\s\S]*?<\/article>/i);
    if (articleContainerMatch) {
        bodyHtml = articleContainerMatch[0];
    } else {
        bodyHtml = html;
    }

    const rawParagraphs = [];
    const blockRegex = /<(?:p|div)\b[^>]*(?:field--name-body|sapo|lead|text-long|detail)[^>]*>([\s\S]*?)<\/(?:p|div)>/gi;
    const pRegex = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = pRegex.exec(bodyHtml)) !== null) {
        const clean = stripTags(m[1]);
        if (!isBoilerplateParagraph(clean)) {
            rawParagraphs.push(clean);
        }
    }

    if (rawParagraphs.length === 0) {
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

async function crawlVov4(outDir, opts) {
    const discovered = new Map();
    const categoryStats = {};
    let savedListSample = fs.existsSync(path.join(outDir, 'vov4_sample_list.html'));
    let savedArticleSample = fs.existsSync(path.join(outDir, 'vov4_sample_article.html'));

    const existingArticlesByUrl = new Map();
    const corpusPath = path.join(outDir, 'vov4_corpus.json');
    if (fs.existsSync(corpusPath) && !opts.force) {
        try {
            const prev = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
            for (const a of prev.articles || []) {
                if (a?.url && Array.isArray(a.paragraphs) && a.paragraphs.length > 0) {
                    const cleanParagraphs = a.paragraphs.filter((p) => !isBoilerplateParagraph(p));
                    const cleanSentences = splitSentences(cleanParagraphs);
                    const cleanWords = cleanSentences
                        .join(' ')
                        .split(/\s+/)
                        .map((w) => w.trim())
                        .filter(Boolean).length;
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

    for (const cat of VOV4_CATEGORIES) {
        const baseUrl = `https://vov4.vov.vn/xodang/${cat.slug}`;
        const queue = [baseUrl];
        for (let p = 1; p < opts.maxPages; p += 1) {
            queue.push(`${baseUrl}?page=${p}`);
        }
        const visitedListPages = new Set();
        let catFound = 0;

        while (queue.length > 0 && visitedListPages.size < opts.maxPages) {
            const pageUrl = queue.shift();
            if (!pageUrl || visitedListPages.has(pageUrl)) continue;
            visitedListPages.add(pageUrl);
            try {
                const res = await fetchWithTimeout(pageUrl, 25000);
                if (!res.ok) continue;
                const html = res.buffer.toString('utf8');
                if (!savedListSample) {
                    fs.writeFileSync(path.join(outDir, 'vov4_sample_list.html'), html, 'utf8');
                    savedListSample = true;
                }
                const links = extractArticleLinksFromHtml(html, cat.slug);
                if (links.length === 0 && pageUrl !== baseUrl) {
                    break;
                }
                let addedOnPage = 0;
                for (const link of links) {
                    if (!discovered.has(link)) {
                        const targetCat = link.includes(`/${cat.slug}/`) ? cat.slug : (link.match(/\/xodang\/([^/]+)\//)?.[1] || cat.slug);
                        discovered.set(link, targetCat);
                        addedOnPage += 1;
                        if (targetCat === cat.slug) catFound += 1;
                    }
                }
                const extraPages = extractNextPageUrls(html, baseUrl);
                for (const np of extraPages) {
                    if (!visitedListPages.has(np) && !queue.includes(np)) {
                        queue.push(np);
                    }
                }
                if (addedOnPage === 0 && visitedListPages.size >= 3) {
                    break;
                }
            } catch {
            }
            if (opts.delayMs > 0) await sleep(opts.delayMs);
        }
        categoryStats[cat.slug] = { discovered: catFound, visitedListPages: visitedListPages.size };
    }

    const articleUrls = [...discovered.entries()].slice(0, opts.maxArticles);
    const articles = [];
    const toFetch = [];
    for (const [url, cat] of articleUrls) {
        const cached = existingArticlesByUrl.get(url);
        if (cached) {
            articles.push(cached);
        } else {
            toFetch.push([url, cat]);
        }
    }
    let fetchFailures = 0;
    const concurrency = 4;

    for (let i = 0; i < toFetch.length; i += concurrency) {
        const batch = toFetch.slice(i, i + concurrency);
        const results = await Promise.all(
            batch.map(async ([url, cat]) => {
                try {
                    const res = await fetchWithTimeout(url, 25000);
                    if (!res.ok) {
                        return { error: `HTTP ${res.status}`, url };
                    }
                    const html = res.buffer.toString('utf8');
                    if (!savedArticleSample) {
                        fs.writeFileSync(path.join(outDir, 'vov4_sample_article.html'), html, 'utf8');
                        savedArticleSample = true;
                    }
                    const parsed = parseVov4Article(html, url, cat);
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

    const corpusPayload = {
        fetchedAt: new Date().toISOString(),
        totalDiscoveredUrls: discovered.size,
        totalFetchedArticles: articles.length,
        fetchFailures,
        totalSentences: articles.reduce((acc, a) => acc + a.sentences.length, 0),
        totalWords: articles.reduce((acc, a) => acc + a.wordCount, 0),
        categoryStats,
        articles
    };
    fs.writeFileSync(corpusPath, JSON.stringify(corpusPayload, null, 2), 'utf8');
    return corpusPayload;
}

async function main() {
    const opts = parseCliArgs(process.argv.slice(2));
    fs.mkdirSync(opts.outDir, { recursive: true });

    const resourceManifest = [];
    for (const item of STATIC_RESOURCES) {
        const dest = path.join(opts.outDir, item.filename);
        if (!opts.force && fs.existsSync(dest) && fs.statSync(dest).size > 200) {
            resourceManifest.push({
                id: item.id,
                filename: item.filename,
                url: item.url,
                status: 'cached',
                bytes: fs.statSync(dest).size
            });
            continue;
        }
        try {
            const res = await fetchWithTimeout(item.url, 45000);
            if (!res.ok) {
                resourceManifest.push({
                    id: item.id,
                    filename: item.filename,
                    url: item.url,
                    status: `error_http_${res.status}`,
                    bytes: 0
                });
            } else {
                fs.writeFileSync(dest, res.buffer);
                resourceManifest.push({
                    id: item.id,
                    filename: item.filename,
                    url: item.url,
                    finalUrl: res.finalUrl,
                    status: 'ok',
                    contentType: res.contentType,
                    bytes: res.buffer.length
                });
            }
        } catch (err) {
            resourceManifest.push({
                id: item.id,
                filename: item.filename,
                url: item.url,
                status: `error_${err?.message || 'network'}`,
                bytes: 0
            });
        }
        if (opts.delayMs > 0) await sleep(opts.delayMs);
    }

    const vov4Summary = await crawlVov4(opts.outDir, opts);

    const manifest = {
        generatedAt: new Date().toISOString(),
        outDir: opts.outDir,
        resources: resourceManifest,
        vov4: {
            totalDiscoveredUrls: vov4Summary.totalDiscoveredUrls,
            totalFetchedArticles: vov4Summary.totalFetchedArticles,
            fetchFailures: vov4Summary.fetchFailures,
            totalSentences: vov4Summary.totalSentences,
            totalWords: vov4Summary.totalWords,
            categoryStats: vov4Summary.categoryStats
        }
    };
    fs.writeFileSync(path.join(opts.outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    console.log(JSON.stringify(manifest, null, 2));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
