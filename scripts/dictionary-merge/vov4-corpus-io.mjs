import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

export const DEFAULT_CORPUS_CACHE_DIR = path.resolve(process.env.VOV4_CACHE_DIR || 'data-cache/vov4');

export const PURE_XODANG_VOV4_CATEGORIES = [
    'todroang-neo-ai-pole-pola-thoi-su-xa-hoi',
    'topui-ing-rojiu-phat-thanh',
    'mohno-tua-lem-tro-van-hoa',
    'troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song',
    'pei-chiak-nha-nong',
    'iva-suc-khoe',
    'thon-pole-neo-nong-thon-moi',
    'cheh-xo-ing-pole-pola-van-nghe-dan-gian',
    'pro-poro-san-khau-truyen-thanh'
];

export const EXCLUDED_MULTIMEDIA_CATS = new Set([
    'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
    'video-clip-hodrue-xuang-video-clip-ca-nhac',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
]);

const DEFAULT_READ_CHUNK_BYTES = 64 * 1024;

export function extractArticleIdFromUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    const match = raw.match(/-(\d+)\.vov4(?:\?|#|$)/i);
    return match ? match[1] : raw;
}

export function resolveVov4CorpusPath(cacheDirOrFile) {
    const target = path.resolve(cacheDirOrFile || DEFAULT_CORPUS_CACHE_DIR);
    if (fs.existsSync(target)) {
        const stat = fs.statSync(target);
        if (stat.isFile()) {
            return target;
        }
    } else if (/\.jsonl?$/i.test(target)) {
        return target;
    }

    const jsonlPath = path.join(target, 'vov4_corpus.jsonl');
    if (fs.existsSync(jsonlPath)) {
        return jsonlPath;
    }
    const jsonPath = path.join(target, 'vov4_corpus.json');
    if (fs.existsSync(jsonPath)) {
        return jsonPath;
    }
    return jsonlPath;
}

/**
 * Synchronously streams VOV4 articles one-by-one from a `.jsonl` file using a fixed-size
 * `fs.readSync` buffer (default 64 KB) + UTF-8 `StringDecoder` so multi-byte characters
 * crossing chunk boundaries decode cleanly without loading the entire file into RAM.
 * Falls back transparently to legacy `.json` files (`{ articles: [...] }` or `[...]`).
 */
export function forEachVov4Article(corpusPath, callback, options = {}) {
    if (!corpusPath || !fs.existsSync(corpusPath)) {
        return { count: 0, skippedInvalid: 0 };
    }

    const isLegacyJson = corpusPath.toLowerCase().endsWith('.json') && !corpusPath.toLowerCase().endsWith('.jsonl');
    if (isLegacyJson) {
        let count = 0;
        let skippedInvalid = 0;
        try {
            const parsed = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
            const list = Array.isArray(parsed)
                ? parsed
                : Array.isArray(parsed?.articles)
                    ? parsed.articles
                    : [];
            for (const item of list) {
                if (item && typeof item === 'object') {
                    callback(item, count);
                    count += 1;
                } else {
                    skippedInvalid += 1;
                }
            }
        } catch {
            skippedInvalid += 1;
        }
        return { count, skippedInvalid };
    }

    const rawChunkSize = Number(options.chunkSize);
    const chunkSize = Number.isFinite(rawChunkSize) && rawChunkSize >= 4
        ? Math.floor(rawChunkSize)
        : DEFAULT_READ_CHUNK_BYTES;

    const fd = fs.openSync(corpusPath, 'r');
    const buffer = Buffer.allocUnsafe(chunkSize);
    const decoder = new StringDecoder('utf8');
    let leftover = '';
    let count = 0;
    let skippedInvalid = 0;

    const emitLine = (rawLine) => {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1).trim() : rawLine.trim();
        if (!line) return;
        try {
            const parsed = JSON.parse(line);
            if (parsed && typeof parsed === 'object') {
                callback(parsed, count);
                count += 1;
            } else {
                skippedInvalid += 1;
            }
        } catch {
            skippedInvalid += 1;
        }
    };

    try {
        while (true) {
            const bytesRead = fs.readSync(fd, buffer, 0, chunkSize, null);
            if (bytesRead <= 0) break;
            leftover += decoder.write(buffer.subarray(0, bytesRead));

            let newlineIdx = leftover.indexOf('\n');
            while (newlineIdx !== -1) {
                emitLine(leftover.slice(0, newlineIdx));
                leftover = leftover.slice(newlineIdx + 1);
                newlineIdx = leftover.indexOf('\n');
            }
        }
        leftover += decoder.end();
        if (leftover.length > 0) {
            emitLine(leftover);
        }
    } finally {
        fs.closeSync(fd);
    }

    return { count, skippedInvalid };
}

export function loadExistingVov4Keys(jsonlPath) {
    const urls = new Set();
    const articleIds = new Set();
    let count = 0;

    if (!jsonlPath || !fs.existsSync(jsonlPath)) {
        return { urls, articleIds, count };
    }

    forEachVov4Article(jsonlPath, (article) => {
        count += 1;
        const url = typeof article.url === 'string' ? article.url.trim() : '';
        if (url) urls.add(url);
        const rawId = article.articleId != null ? String(article.articleId).trim() : '';
        const id = rawId || extractArticleIdFromUrl(url);
        if (id) articleIds.add(id);
    });

    return { urls, articleIds, count };
}

export function appendVov4ArticlesJsonl(jsonlPath, articles) {
    if (!jsonlPath) return 0;
    fs.mkdirSync(path.dirname(path.resolve(jsonlPath)), { recursive: true });
    if (!Array.isArray(articles) || articles.length === 0) {
        return 0;
    }

    let payload = '';
    let written = 0;
    for (const article of articles) {
        if (!article || typeof article !== 'object') continue;
        payload += `${JSON.stringify(article)}\n`;
        written += 1;
    }
    if (written > 0) {
        fs.appendFileSync(jsonlPath, payload, 'utf8');
    }
    return written;
}

export function writeCorpusManifest(manifestPath, manifest) {
    fs.mkdirSync(path.dirname(path.resolve(manifestPath)), { recursive: true });
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}
