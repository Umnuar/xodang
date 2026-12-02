import fs from 'node:fs';
import { normalizeNfc, tokenizeXoDang } from '../dictionary-audit/normalizer.mjs';

const EXCLUDED_MULTIMEDIA_CATS = new Set([
    'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
    'video-clip-hodrue-xuang-video-clip-ca-nhac',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
]);

const FOLK_CULTURE_CATS = new Set([
    'cheh-xo-ing-pole-pola-van-nghe-dan-gian',
    'mohno-tua-lem-tro-van-hoa',
    'pro-poro-san-khau-truyen-thanh'
]);

const BOUNDARY_FUNCTION_WORDS = new Set([
    'a', 'u', 'cho', 'la', 'mê', 'xua', 'ing', 'tung', 'dêi', 'ki', 'ƀă', "'bă", "'báng", 'va', 'vâ', 'nếo'
]);

const XO_DANG_MARKER_RE = /(?:ơ̆|ơ|ư̆|ê̆|ô̆|ă|ŏ|ĕ|ĭ|ŭ|ƀ|kơ|tơ|pơ|mơ|rơ|hơ|lơ|hl|hm|hn|hng|hnh|hơ'|'b|'d|'m|'n|gá|vâi|nôkố|nốkố|dêi|châ|túa|mâu|hiăng|xiâm|pêi|hriâm|pơlê|tơdroăng|kơnôm|laga|rêm)/i;
const PURE_VIET_ONLY_DIACRITICS_RE = /(?:ươ|uyê|ngh|yêu|uyể|uỵ)/i;

const GENRE_METRICS = [
    { metric: 'pron_1sg', label: 'Đại từ ngôi 1 ít (á / áu)', re: '(?:^|[^\\p{L}])(?:á|áu)(?=[^\\p{L}]|$)' },
    { metric: 'pron_1du_ma', label: 'Đại từ ngôi 1 đôi trừ (má)', re: '(?:^|[^\\p{L}])má(?=[^\\p{L}]|$)' },
    { metric: 'pron_3sg_ga', label: 'Đại từ ngôi 3 & lặp chủ đề (gá)', re: '(?:^|[^\\p{L}])gá(?=[^\\p{L}]|$)' },
    { metric: 'pron_3pl_vai', label: 'Đại từ ngôi 3 nhiều (vâi / vai)', re: '(?:^|[^\\p{L}])(?:vâi|vai)(?=[^\\p{L}]|$)' },
    { metric: 'copula_cho', label: 'Hệ từ định danh (cho)', re: '(?:^|[^\\p{L}])cho(?=[^\\p{L}]|$)' },
    { metric: 'poss_dei', label: 'Giới từ sở hữu trang trọng (dêi)', re: '(?:^|[^\\p{L}])dêi(?=[^\\p{L}]|$)' },
    { metric: 'rel_ki', label: 'Từ quan hệ / xác định (ki)', re: '(?:^|[^\\p{L}])ki(?=[^\\p{L}]|$)' },
    { metric: 'nom_todroang', label: 'Danh hóa sự việc (tơdroăng)', re: '(?:^|[^\\p{L}])tơdr(?:oăng|óang|ôang|oă)(?=[^\\p{L}]|$)' },
    { metric: 'nom_tua', label: 'Danh hóa mô hình / nơi chốn (túa)', re: '(?:^|[^\\p{L}])túa(?=[^\\p{L}]|$)' },
    { metric: 'pass_cha', label: 'Bị động tích cực / đạt được (châ)', re: '(?:^|[^\\p{L}])châ(?=[^\\p{L}]|$)' },
    { metric: 'pass_tro', label: 'Bị động / chịu tác động (tro)', re: '(?:^|[^\\p{L}])tro(?=[^\\p{L}]|$)' },
    { metric: 'conj_laga', label: 'Liên từ tương phản (laga)', re: '(?:^|[^\\p{L}])laga(?=[^\\p{L}]|$)' },
    { metric: 'conj_konom', label: 'Liên từ nguyên nhân tích cực (kơnôm)', re: '(?:^|[^\\p{L}])kơnôm(?=[^\\p{L}]|$)' },
    { metric: 'corr_re_hia_re', label: 'Tăng tiến ngày càng (rế hía rế)', re: '(?:^|[^\\p{L}])rế\\s+hía\\s+rế(?=[^\\p{L}]|$)' },
    { metric: 'neg_oh_ta', label: 'Phủ định chuẩn (ôh tá / ôh ta)', re: '(?:^|[^\\p{L}])ôh\\s+t[aá](?=[^\\p{L}]|$)' }
];

const GRAMMAR_TAG_SPECS = [
    ['[Câu phức: Không những... mà còn]', /(?:^|[^\p{L}])ôh\s+t[aá]\s+xê\s+(?:to|tô)[^.!?]*?mê\s+(?:ối|xun)/iu],
    ['[Tăng tiến: Rế... rế]', /(?:^|[^\p{L}])rế(?=[^\p{L}])[^.!?]*?(?:^|[^\p{L}])rế(?:$|[^\p{L}])/iu],
    ['[Song hành: Hlối... hlối]', /(?:^|[^\p{L}])hlối(?=[^\p{L}])[^.!?]*?(?:^|[^\p{L}])hlối(?:$|[^\p{L}])/iu],
    ['[Tương phản: Laga/Méluâ]', /(?:^|[^\p{L}])(?:laga|méluâ|melua)(?:$|[^\p{L}])/iu],
    ['[Nguyên nhân: Kơnôm/Xua]', /(?:^|[^\p{L}])(?:kơnôm|x[uú]a)(?:$|[^\p{L}])/iu],
    ['[Điều kiện: Tâng]', /(?:^|[^\p{L}])(?:tâng|tang)(?:$|[^\p{L}])/iu],
    ['[Nghi vấn]', /(?:^|[^\p{L}])(?:hôm|kơbố|ki\s+kl[aâ]i|ti\s+l[aâ]i|to\s+l[aâ]i|la\s+l[aâ]i)(?:$|[^\p{L}])|\?/iu],
    ['[Bị động: Châ/Tro]', /(?:^|[^\p{L}])(?:châ|tro)(?:$|[^\p{L}])/iu],
    ['[Tương hỗ: Dêi pó/rơpó]', /(?:^|[^\p{L}])dêi\s+(?:rơ)?pó(?:$|[^\p{L}])/iu],
    ['[Phủ định: Ôh tá/ti]', /(?:^|[^\p{L}])(?:ôh\s+t[aái]|pôi\s+t[aá])(?:$|[^\p{L}])/iu],
    ['[Ngôi 1/2/3]', /(?:^|[^\p{L}])(?:á|má|ngin|pá|pin|pó|gá|prếi|vâi)(?:$|[^\p{L}])/iu]
];

const V1_LIST = new Set(['lăm', 'lám', 'troh', 'pêi', 'xo', 'vêh', 'kơtau', 'mot', 'lo', 'tăk', 'chu', 'châ', 'va', 'thế', 'hro']);
const V2_LIST = new Set(['lăm', 'lám', 'troh', 'pêi', 'lo', 'pro', 'klêi', 'kâ', 'ôu', 'ngăn', 'hriâm', "hơ'muăn", 'tối', 'xo', 'mot', 'tăk', 'chu', 'vêh', 'gum', 'rêh', 'ối', 'pơkâ', 'tơbleăng', 'tơkŭm', 'mơnhông']);

function classifyPhraseDomain(phrase, categories) {
    const low = phrase.toLowerCase();
    if (/^(?:ôh\s+t[aá]|rế\s+hía|hlối|tâng|xua|laga|kơnôm|méluâ|mâu\s+|tâi\s+tâng|klêi\s+kơ|tơdrêng|sap\s+ing|pakĭng)/.test(low)) {
        return 'Ngữ pháp & Liên từ';
    }
    if (/(?:kăn\s+xiâm|hnê\s+ngăn|pơkuâ|chin\s+phuh|kuô̆k\s+hô̆i|hô̆i\s+đong|vi\s+ƀan|cheăm|tơdroăng\s+pơkâ|tơnêi\s+têa|kong\s+pơlê|hnoăng\s+cheăng|mô\s+đô̆i|đảng)/.test(low)) {
        return 'Hành chính & Quản trị';
    }
    if (/(?:chiâk|báu|loăng|kơphế|pêt|păn|tơnêi|têa|mơnăn|ká\s+xi|plâi|kong\s+prâi|rơnó)/.test(low)) {
        return 'Nông nghiệp & Thiên nhiên';
    }
    if (/(?:hok|pơkeăng|trạm\s+y|iv[aá]|mơhriâm|chu\s+chêh|kơƀăng|pơreăng|hngêi\s+trung|thái\s+cô)/.test(low)) {
        return 'Giáo dục & Sức khỏe';
    }
    if (/(?:hơ'muăn|hơdruê|chêng|xoăng|khôi\s+túa|túa\s+lĕm\s+tro|kơxĭ|vâi\s+krâ|hngêi\s+rông|ôm\s+hyô|hdrông\s+mơngế)/.test(low) || (categories.length > 0 && categories.every((c) => FOLK_CULTURE_CATS.has(c)))) {
        return 'Văn hóa & Dân gian';
    }
    return 'Xã hội & Đời sống';
}

function isValidXodangPhrase(tokens) {
    if (tokens.length < 2 || tokens.length > 4) return false;
    if (BOUNDARY_FUNCTION_WORDS.has(tokens[0]) || BOUNDARY_FUNCTION_WORDS.has(tokens[tokens.length - 1])) {
        return false;
    }
    if (tokens.every((t) => t.length <= 2 || /^\d+$/.test(t))) return false;
    if (tokens.some((t) => /^\d+$/.test(t) || t.includes('vov'))) return false;
    const joined = tokens.join(' ');
    if (PURE_VIET_ONLY_DIACRITICS_RE.test(joined)) return false;
    const markerHits = tokens.filter((t) => XO_DANG_MARKER_RE.test(t)).length;
    return markerHits >= 1;
}

function splitCleanClauses(sentence) {
    const normalized = normalizeNfc(sentence)
        .replace(/^VOV4?\.\s*Xơ\s*Đăng\s*[-–—:]\s*/i, '')
        .replace(/[’‘`]/g, "'");
    const rawClauses = normalized.split(/[,.;:!?()“”"«»–—/]+/);
    const out = [];
    for (const c of rawClauses) {
        const toks = tokenizeXoDang(c.toLowerCase()).filter((t) => t && !/^-+$/.test(t));
        if (toks.length >= 2) out.push(toks);
    }
    return out;
}

export function mineVov4PhrasesAndGrammar(options) {
    const maxPhrases = options.maxPhrases || 1800;
    const maxCuratedSentences = options.maxCuratedSentences || 4000;
    const corpus = JSON.parse(fs.readFileSync(options.vov4CorpusPath, 'utf8'));
    const articles = Array.isArray(corpus.articles) ? corpus.articles : [];

    const catStatsMap = new Map();
    const genreWordTotals = { DanGian_VanHoa: 0, ThoiSu_ChinhSach_KinhTe: 0 };
    const genreMetricCounts = GENRE_METRICS.map((m) => ({
        spec: m,
        re: new RegExp(m.re, 'giu'),
        danGian: 0,
        thoiSu: 0
    }));
    const svcMap = new Map();
    const ngramMap = new Map();
    const curatedCandidates = [];
    const seenSentences = new Set();

    let totalArticles = 0;
    let totalSentences = 0;
    let totalWords = 0;

    for (const art of articles) {
        const cat = normalizeNfc(art.category || 'khac');
        if (EXCLUDED_MULTIMEDIA_CATS.has(cat)) continue;
        totalArticles += 1;
        const genreGroup = FOLK_CULTURE_CATS.has(cat) ? 'DanGian_VanHoa' : 'ThoiSu_ChinhSach_KinhTe';
        const url = normalizeNfc(art.url || '');
        const title = normalizeNfc(art.title || '');
        const sents = Array.isArray(art.sentences) ? art.sentences : [];

        let catRow = catStatsMap.get(cat);
        if (!catRow) {
            catRow = { category: cat, genreGroup, articles: 0, sentences: 0, words: 0 };
            catStatsMap.set(cat, catRow);
        }
        catRow.articles += 1;

        for (const rawSent of sents) {
            const sent = normalizeNfc(rawSent)
                .replace(/^VOV4?\.\s*Xơ\s*Đăng\s*[-–—:]\s*/i, '')
                .trim();
            if (sent.length < 12) continue;

            const sentTokens = tokenizeXoDang(sent);
            if (sentTokens.length < 3) continue;

            totalSentences += 1;
            totalWords += sentTokens.length;
            catRow.sentences += 1;
            catRow.words += sentTokens.length;
            genreWordTotals[genreGroup] += sentTokens.length;

            const cleanLower = sent.replace(/[’‘`]/g, "'").toLowerCase();
            for (const gm of genreMetricCounts) {
                gm.re.lastIndex = 0;
                const m = cleanLower.match(gm.re);
                if (m) {
                    if (genreGroup === 'DanGian_VanHoa') gm.danGian += m.length;
                    else gm.thoiSu += m.length;
                }
            }

            const clauses = splitCleanClauses(sent);
            for (const toks of clauses) {
                for (let i = 0; i < toks.length - 1; i += 1) {
                    const a = toks[i];
                    const b = toks[i + 1];
                    if (V1_LIST.has(a) && V2_LIST.has(b) && a !== b) {
                        const key = `${a} ${b}`;
                        let sv = svcMap.get(key);
                        if (!sv) {
                            sv = { pattern: key, count: 0, sampleSentence: sent, sampleUrl: url };
                            svcMap.set(key, sv);
                        }
                        sv.count += 1;
                    }
                }

                for (const n of [2, 3, 4]) {
                    if (toks.length < n) continue;
                    for (let i = 0; i <= toks.length - n; i += 1) {
                        const slice = toks.slice(i, i + n);
                        if (!isValidXodangPhrase(slice)) continue;
                        const phrase = slice.join(' ');
                        let item = ngramMap.get(phrase);
                        if (!item) {
                            item = {
                                phrase,
                                tokenCount: n,
                                totalFreq: 0,
                                articleUrls: new Set(),
                                categories: new Set(),
                                sampleSentence: sent,
                                sampleTitle: title,
                                sampleUrl: url
                            };
                            ngramMap.set(phrase, item);
                        }
                        item.totalFreq += 1;
                        item.articleUrls.add(url);
                        item.categories.add(cat);
                        if (sent.length < item.sampleSentence.length && sent.length >= 25) {
                            item.sampleSentence = sent;
                            item.sampleTitle = title;
                            item.sampleUrl = url;
                        }
                    }
                }
            }

            const sentKey = cleanLower;
            if (!seenSentences.has(sentKey) && sent.length >= 20 && sent.length <= 240 && /[.!?]$/.test(sent)) {
                seenSentences.add(sentKey);
                const grammarTags = [];
                for (const [tag, re] of GRAMMAR_TAG_SPECS) {
                    if (re.test(cleanLower)) grammarTags.push(tag);
                }
                const xdTokenRatio = sentTokens.filter((t) => XO_DANG_MARKER_RE.test(t)).length / sentTokens.length;
                if (xdTokenRatio >= 0.25) {
                    const priorityBoost = (genreGroup === 'DanGian_VanHoa' ? 10 : 0) + (grammarTags.length * 3) + (sentTokens.length >= 7 && sentTokens.length <= 26 ? 2 : 0);
                    curatedCandidates.push({
                        category: cat,
                        genreGroup,
                        grammarTags,
                        xd: sent,
                        title,
                        url,
                        wordCount: sentTokens.length,
                        score: priorityBoost
                    });
                }
            }
        }
    }

    const rawPhrases = [...ngramMap.values()]
        .filter((p) => p.articleUrls.size >= 4 && p.totalFreq >= 6)
        .sort((a, b) => (b.articleUrls.size * b.tokenCount * 10 + b.totalFreq) - (a.articleUrls.size * a.tokenCount * 10 + a.totalFreq));

    const keptPhrases = [];
    const seenPhraseFreqs = [];
    for (const p of rawPhrases) {
        const coveredByLonger = seenPhraseFreqs.some((longer) => (
            longer.tokenCount > p.tokenCount
            && longer.phrase.includes(p.phrase)
            && longer.totalFreq >= p.totalFreq * 0.78
        ));
        if (coveredByLonger) continue;
        const cats = [...p.categories].sort();
        keptPhrases.push({
            phrase: p.phrase,
            tokenCount: p.tokenCount,
            totalFreq: p.totalFreq,
            articleCount: p.articleUrls.size,
            categories: cats,
            semanticGroup: classifyPhraseDomain(p.phrase, cats),
            sampleSentence: p.sampleSentence,
            sampleTitle: p.sampleTitle,
            sampleUrl: p.sampleUrl
        });
        seenPhraseFreqs.push({ phrase: p.phrase, tokenCount: p.tokenCount, totalFreq: p.totalFreq });
        if (keptPhrases.length >= maxPhrases) break;
    }

    const byCategoryOrder = [];
    const catBuckets = new Map();
    for (const s of curatedCandidates.sort((a, b) => b.score - a.score)) {
        let arr = catBuckets.get(s.category);
        if (!arr) {
            arr = [];
            catBuckets.set(s.category, arr);
        }
        arr.push(s);
    }

    const catPtrs = new Map([...catBuckets.keys()].map((k) => [k, 0]));
    let added = true;
    while (byCategoryOrder.length < maxCuratedSentences && added) {
        added = false;
        for (const [cat, list] of catBuckets.entries()) {
            const idx = catPtrs.get(cat) || 0;
            if (idx < list.length) {
                catPtrs.set(cat, idx + 1);
                added = true;
                const { score: _drop, ...cleanItem } = list[idx];
                byCategoryOrder.push(cleanItem);
                if (byCategoryOrder.length >= maxCuratedSentences) break;
            }
        }
    }

    const roundRate = (count, denom) => (denom > 0 ? Number(((count / denom) * 1000).toFixed(2)) : 0);

    return {
        minedAt: new Date().toISOString(),
        totals: {
            articles: totalArticles,
            sentences: totalSentences,
            words: totalWords,
            byCategory: [...catStatsMap.values()].sort((a, b) => b.sentences - a.sentences)
        },
        genreComparison: genreMetricCounts.map((gm) => ({
            metric: gm.spec.metric,
            label: gm.spec.label,
            danGianVanHoaCount: gm.danGian,
            danGianPer1kWords: roundRate(gm.danGian, genreWordTotals.DanGian_VanHoa),
            thoiSuKinhTeCount: gm.thoiSu,
            thoiSuPer1kWords: roundRate(gm.thoiSu, genreWordTotals.ThoiSu_ChinhSach_KinhTe)
        })),
        serialVerbPatterns: [...svcMap.values()]
            .filter((x) => x.count >= 5)
            .sort((a, b) => b.count - a.count)
            .slice(0, 60),
        phrases: keptPhrases,
        curatedSentences: byCategoryOrder
    };
}
