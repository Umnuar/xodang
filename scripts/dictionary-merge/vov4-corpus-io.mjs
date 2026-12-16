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

const VOV4_CATEGORY_ALIASES = {
    'troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song':
        'troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song'
};

// Full HTML4 / Latin-1 / typography named entity table (case-sensitive)
const HTML_NAMED_ENTITIES = {
    // Core XML & spacing
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ensp: ' ',
    emsp: ' ',
    thinsp: ' ',
    shy: '',
    zwnj: '',
    zwj: '',

    // Punctuation, quotes, dashes, ellipsis, symbols
    ndash: '–',
    mdash: '—',
    hellip: '…',
    lsquo: '‘',
    rsquo: '’',
    sbquo: '‚',
    ldquo: '“',
    rdquo: '”',
    bdquo: '„',
    lsaquo: '‹',
    rsaquo: '›',
    laquo: '«',
    raquo: '»',
    bull: '•',
    middot: '·',
    prime: '′',
    Prime: '″',
    permil: '‰',
    deg: '°',
    ordm: 'º',
    ordf: 'ª',
    copy: '©',
    reg: '®',
    trade: '™',
    sect: '§',
    para: '¶',
    dagger: '†',
    Dagger: '‡',
    plusmn: '±',
    times: '×',
    divide: '÷',
    micro: 'µ',
    sup1: '¹',
    sup2: '²',
    sup3: '³',
    frac14: '¼',
    frac12: '½',
    frac34: '¾',
    iexcl: '¡',
    iquest: '¿',
    cent: '¢',
    pound: '£',
    curren: '¤',
    yen: '¥',
    euro: '€',
    brvbar: '¦',
    uml: '¨',
    macr: '¯',
    acute: '´',
    cedil: '¸',
    not: '¬',
    circ: 'ˆ',
    tilde: '˜',

    // Latin-1 uppercase
    Agrave: 'À',
    Aacute: 'Á',
    Acirc: 'Â',
    Atilde: 'Ã',
    Auml: 'Ä',
    Aring: 'Å',
    AElig: 'Æ',
    Ccedil: 'Ç',
    Egrave: 'È',
    Eacute: 'É',
    Ecirc: 'Ê',
    Euml: 'Ë',
    Igrave: 'Ì',
    Iacute: 'Í',
    Icirc: 'Î',
    Iuml: 'Ï',
    ETH: 'Ð',
    Ntilde: 'Ñ',
    Ograve: 'Ò',
    Oacute: 'Ó',
    Ocirc: 'Ô',
    Otilde: 'Õ',
    Ouml: 'Ö',
    Oslash: 'Ø',
    Ugrave: 'Ù',
    Uacute: 'Ú',
    Ucirc: 'Û',
    Uuml: 'Ü',
    Yacute: 'Ý',
    THORN: 'Þ',
    szlig: 'ß',

    // Latin-1 lowercase
    agrave: 'à',
    aacute: 'á',
    acirc: 'â',
    atilde: 'ã',
    auml: 'ä',
    aring: 'å',
    aelig: 'æ',
    ccedil: 'ç',
    egrave: 'è',
    eacute: 'é',
    ecirc: 'ê',
    euml: 'ë',
    igrave: 'ì',
    iacute: 'í',
    icirc: 'î',
    iuml: 'ï',
    eth: 'ð',
    ntilde: 'ñ',
    ograve: 'ò',
    oacute: 'ó',
    ocirc: 'ô',
    otilde: 'õ',
    ouml: 'ö',
    oslash: 'ø',
    ugrave: 'ù',
    uacute: 'ú',
    ucirc: 'û',
    uuml: 'ü',
    yacute: 'ý',
    thorn: 'þ',
    yuml: 'ÿ',

    // Latin Extended HTML4 entities
    OElig: 'Œ',
    oelig: 'œ',
    Scaron: 'Š',
    scaron: 'š',
    Yuml: 'Ÿ',
    fnof: 'ƒ'
};

// Case-insensitive fallback only for non-letter XML/typography entities (e.g. &NBSP;, &AMP;)
const HTML_CASE_INSENSITIVE_ENTITIES = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    hellip: '…',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”'
};

const LEGACY_BREVE_MAP = {
    a: 'ă',
    A: 'Ă',
    e: 'ĕ',
    E: 'Ĕ',
    i: 'ĭ',
    I: 'Ĭ',
    o: 'ŏ',
    O: 'Ŏ',
    u: 'ŭ',
    U: 'Ŭ',
    ơ: 'ơ\u0306',
    Ơ: 'Ơ\u0306',
    ư: 'ư\u0306',
    Ư: 'Ư\u0306',
    ê: 'ê\u0306',
    Ê: 'Ê\u0306',
    ô: 'ô\u0306',
    Ô: 'Ô\u0306',
    â: 'â\u0306',
    Â: 'Â\u0306'
};

const UNICODE_LETTER_RE = /\p{L}/u;

export function decodeVov4HtmlEntities(text) {
    const raw = String(text ?? '');
    if (!raw.includes('&')) return raw;

    return raw.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z][a-zA-Z0-9]*));/g, (match, hex, dec, name) => {
        if (hex) {
            const cp = Number.parseInt(hex, 16);
            if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
                return cp === 0xa0 ? ' ' : String.fromCodePoint(cp);
            }
            return match;
        }
        if (dec) {
            const cp = Number.parseInt(dec, 10);
            if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
                return cp === 0xa0 ? ' ' : String.fromCodePoint(cp);
            }
            return match;
        }
        if (name) {
            if (Object.prototype.hasOwnProperty.call(HTML_NAMED_ENTITIES, name)) {
                return HTML_NAMED_ENTITIES[name];
            }
            const lowered = name.toLowerCase();
            if (Object.prototype.hasOwnProperty.call(HTML_CASE_INSENSITIVE_ENTITIES, lowered)) {
                return HTML_CASE_INSENSITIVE_ENTITIES[lowered];
            }
        }
        return match;
    });
}

function replaceUnmatchedLegacyBracket(text, openChar, closeChar, replacementChar) {
    if (!text.includes(openChar)) return text;

    const openStack = [];
    const matchedOpens = new Set();

    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (ch === openChar) {
            const prevChar = i > 0 ? text[i - 1] : '';
            const prev2 = i > 1 ? text[i - 2] : '';
            const isMidWord =
                UNICODE_LETTER_RE.test(prevChar) ||
                prevChar === "'" ||
                prevChar === '’' ||
                (prevChar === '-' && UNICODE_LETTER_RE.test(prev2));
            if (!isMidWord) {
                openStack.push(i);
            }
        } else if (ch === closeChar && openStack.length > 0) {
            matchedOpens.add(openStack.pop());
        }
    }

    let out = '';
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (
            ch === openChar &&
            !matchedOpens.has(i) &&
            i + 1 < text.length &&
            UNICODE_LETTER_RE.test(text[i + 1])
        ) {
            out += replacementChar;
        } else {
            out += ch;
        }
    }
    return out;
}

/**
 * Decodes HTML4/Latin-1 entities and normalizes legacy VOV4 Central Highlands IME encoding
 * (vowel + `\` -> breve, unmatched `[` before letter -> `ƀ`, unmatched `{` before letter -> `Ƀ`)
 * while preserving genuine bracketed expressions such as `[Ảnh minh họa]` or `{note}`.
 */
export function normalizeVov4LegacyEncoding(text) {
    let out = decodeVov4HtmlEntities(text).normalize('NFC');

    if (out.includes('\\')) {
        out = out.replace(/([aAeEiIoOuUơƠưƯêÊôÔâÂ])\\/g, (_, vowel) => LEGACY_BREVE_MAP[vowel] || `${vowel}\\`);
    }

    out = replaceUnmatchedLegacyBracket(out, '[', ']', 'ƀ');
    out = replaceUnmatchedLegacyBracket(out, '{', '}', 'Ƀ');

    return out.normalize('NFC');
}

export function canonicalizeVov4Category(slug) {
    const cleaned = String(slug || '').normalize('NFC').trim();
    if (!cleaned) return '';
    return VOV4_CATEGORY_ALIASES[cleaned] || cleaned;
}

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
