import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readXlsxWorkbook } from '../dictionary-audit/xlsx-reader.mjs';
import {
    normalizeNfc,
    normalizeXoDangVariants,
    stripParentheticalNotes,
    stripToSkeleton,
    tokenizeXoDang
} from '../dictionary-audit/normalizer.mjs';
import { iterateVov4Articles, resolveVov4CorpusPath } from './vov4-phrase-miner.mjs';

const DEFAULT_CACHE_DIR = path.resolve(process.env.VOV4_CACHE_DIR || 'data-cache/vov4');
const MAX_KWIC_SAMPLES_PER_TOKEN = 5;
const MAX_COLLOCATIONS_PER_TOKEN = 5;
const MAX_SURFACE_VARIANTS_PER_TOKEN = 12;
const DEFAULT_BIGRAM_PRUNE_THRESHOLD = 250_000;
const DEFAULT_TOKEN_PRUNE_THRESHOLD = 250_000;
const DEFAULT_PRUNE_BATCH_ARTICLES = 3_000;

const EXCLUDED_MULTIMEDIA_CATS = new Set([
    'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
    'video-clip-hodrue-xuang-video-clip-ca-nhac',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
]);

const PURE_VIET_DIACRITICS_RE = /(?:ươ|uyê|ngh|yêu|uyể|uỵ|nhữ|chứ|đượ|trườ|phườ|thườ|quyề|chuyể|nguyễ)/i;

const NOISE_TOKEN_SET = new Set([
    'vov', 'vov4', 'http', 'https', 'www', 'com', 'vn', 'html', 'htm', 'php', 'pdf',
    'mailto', 'email', 'covid', 'apec', 'asean', 'adb', 'kpi', 'ocop', 'grdp', 'unesco',
    'youtube', 'facebook', 'zalo', 'internet', 'video', 'clip', 'tour', 'logistics',
    'km', 'kg', 'ha', 'usd', 'vnd', 'radio', 'tivi', 'tv'
]);

const NOUN_PREV_CUES = new Set([
    'mâu', 'mau', 'khu', 'rêm', 'rem', 'tơrêm', 'tơrem', 'to', 'ngế'
]);

const VERB_ADJ_PREV_CUES = new Set([
    'hiăng', 'hiáng', 'híêng', 'hiă', 'hĭăng', 'dế', 'kô', 'châ', 'cha',
    'tro', 'vâ', 'va', 'athế', 'thế', 'pêi', 'lăm', 'lám'
]);

const XODANG_ORTHO_MARKER_RE = /(?:ơ̆|ư̆|ê̆|ô̆|ĕ|ĭ|ŏ|ŭ|ƀ|'|hl|hm|hn|hr|hb|hd|hv|hy|bl|br|dr|gl|gr|kl|kr|ml|mr|pl|pr|sr|tl|eă|iă|oă|êa|êi|âi|ôu|iâ|uâi|uâm|ă$)/i;
const PREFIX_RE = /^(tơ|kơ|pơ|mơ|rơ|hơ|lơ)(-?)(.+)$/i;
const URL_RE = new RegExp('https?:\\x2f\\x2f\\S+|www\\.\\S+', 'gi');
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const VOV_MASTHEAD_RE = /^VOV4?\.?\s*Xơ\s*Đăng\s*[-–—:]\s*/i;

function fixCaronToBreve(text) {
    return normalizeNfc(text)
        .replace(/ě/g, 'ĕ')
        .replace(/ǒ/g, 'ŏ')
        .replace(/ǎ/g, 'ă')
        .replace(/ǐ/g, 'ĭ')
        .replace(/ǔ/g, 'ŭ')
        .replace(/Ě/g, 'Ĕ')
        .replace(/Ǒ/g, 'Ŏ')
        .replace(/Ǎ/g, 'Ă')
        .replace(/Ǐ/g, 'Ĭ')
        .replace(/Ǔ/g, 'Ŭ')
        .normalize('NFC');
}

function normalizeDisplaySurface(rawToken) {
    return fixCaronToBreve(rawToken)
        .toLowerCase()
        .replace(/[’‘`]/g, "'");
}

function pushMapArray(map, key, val) {
    if (!key) return;
    let list = map.get(key);
    if (!list) {
        list = [];
        map.set(key, list);
    }
    list.push(val);
}

function detectMorphPrefix(word) {
    const clean = normalizeDisplaySurface(word).replace(/^'/, '');
    const m = clean.match(PREFIX_RE);
    if (!m) return 'Gốc đơn tiết';
    const prefix = m[1].toLowerCase();
    const hasHyphen = m[2] === '-';
    const rest = m[3];
    if (!rest || rest.length < 2) return 'Gốc đơn tiết';
    const restNfd = rest.normalize('NFD');
    const hasVowelInRest = /[aeiouy]/i.test(restNfd);
    if (!hasVowelInRest) return 'Gốc đơn tiết';
    if (!hasHyphen && /^[aeiouyơưêôâă]/i.test(rest)) return 'Gốc đơn tiết';
    return `${prefix}-`;
}

function hasXodangMarker(word, morphPrefix) {
    if (morphPrefix !== 'Gốc đơn tiết') return true;
    const clean = normalizeDisplaySurface(word);
    if (XODANG_ORTHO_MARKER_RE.test(clean)) return true;
    const nfd = clean.normalize('NFD');
    return /[eoôơuưi]\u0306/i.test(nfd);
}

function isHardNoiseToken(word) {
    const clean = normalizeDisplaySurface(word);
    if (!clean) return true;
    if (/\d/.test(clean)) return true;
    if (NOISE_TOKEN_SET.has(clean)) return true;
    const alphaCount = (clean.match(/\p{L}/gu) || []).length;
    if (alphaCount < 2) return true;
    if (PURE_VIET_DIACRITICS_RE.test(clean)) return true;
    const morphPrefix = detectMorphPrefix(clean);
    const nfd = clean.normalize('NFD');
    if (/\u0309/.test(nfd) && morphPrefix === 'Gốc đơn tiết') return true;
    if (/(?:^qu|c[eêi]|c$)/i.test(clean) && morphPrefix === 'Gốc đơn tiết') return true;
    return false;
}

function splitHeadwordParts(rawCell) {
    const clean = stripParentheticalNotes(fixCaronToBreve(rawCell ?? ''));
    if (!clean) return [];
    return clean
        .split(/[/;,|]|\s+hoặc\s+|\s+or\s+/i)
        .map((p) => p.replace(/\.+$/, '').trim())
        .filter((p) => p.length > 0 && !/^\.{2,}$/.test(p));
}

function addDictVariants(set, vars) {
    if (vars.exact) set.add(vars.exact);
    if (vars.orthographyUnified) set.add(vars.orthographyUnified);
    if (vars.dialectUnified) set.add(vars.dialectUnified);
}

function matchesVariantSet(set, vars) {
    return set.has(vars.exact)
        || set.has(vars.orthographyUnified)
        || set.has(vars.dialectUnified);
}

function buildDictionaryIndices(mergedWb, vxdWb) {
    const standaloneHeadwords = new Set();
    const allDictTokenForms = new Set();
    const standaloneSkeletons = new Set();
    const vxdStandaloneBySkeleton = new Map();
    const vxdCompoundBySkeleton = new Map();

    const vocabRows = mergedWb.sheets.get('Tu_Vung_Viet_Xo_Dang') || [];
    for (let i = 1; i < vocabRows.length; i += 1) {
        const r = vocabRows[i];
        for (const colIdx of [2, 3, 4]) {
            const parts = splitHeadwordParts(r[colIdx]);
            for (const part of parts) {
                const toks = tokenizeXoDang(part);
                if (toks.length === 1) {
                    const vars = normalizeXoDangVariants(toks[0]);
                    addDictVariants(standaloneHeadwords, vars);
                    if (vars.skeleton && vars.skeleton.length >= 2) {
                        standaloneSkeletons.add(vars.skeleton);
                    }
                }
                for (const tok of toks) {
                    const vars = normalizeXoDangVariants(tok);
                    addDictVariants(allDictTokenForms, vars);
                }
            }
        }
    }

    const vxdRows = vxdWb.sheets.get('Tu_Dien_Chi_Tiet') || [];
    let vxdEntriesIndexed = 0;
    for (let i = 1; i < vxdRows.length; i += 1) {
        const r = vxdRows[i];
        const page = normalizeNfc(r[1] ?? '');
        const vi = normalizeNfc(r[3] ?? '');
        const xd = fixCaronToBreve(r[6] ?? '');
        if (!xd) continue;
        vxdEntriesIndexed += 1;
        for (const part of splitHeadwordParts(xd)) {
            const toks = tokenizeXoDang(part);
            if (toks.length === 1) {
                const vars = normalizeXoDangVariants(toks[0]);
                if (vars.skeleton && vars.skeleton.length >= 2) {
                    standaloneSkeletons.add(vars.skeleton);
                    pushMapArray(vxdStandaloneBySkeleton, vars.skeleton, { xd: part, vi, page });
                }
            } else {
                for (const tok of toks) {
                    const vars = normalizeXoDangVariants(tok);
                    if (vars.skeleton && vars.skeleton.length >= 2) {
                        pushMapArray(vxdCompoundBySkeleton, vars.skeleton, { xd: part, vi, page });
                    }
                }
            }
        }
    }

    return {
        standaloneHeadwords,
        allDictTokenForms,
        standaloneSkeletons,
        vxdStandaloneBySkeleton,
        vxdCompoundBySkeleton,
        vxdEntriesIndexed
    };
}

function ipaToSkeletonVariants(ipa) {
    const base = String(ipa ?? '')
        .normalize('NFC')
        .toLowerCase()
        .replace(/[.¹²³⁴⁵⁶⁷⁸⁹⁰\s]+/g, ' ')
        .replace(/\.[a-z0-9]+$/g, '')
        .replace(/tɕ|tʃ|c/g, 'ch')
        .replace(/dʑ|ɟ/g, 'j')
        .replace(/ɲ/g, 'nh')
        .replace(/ŋ/g, 'ng')
        .replace(/ʂ/g, 'x')
        .replace(/ɓ/g, 'b')
        .replace(/ɗ/g, 'd')
        .replace(/ʔ([bd])/g, '$1')
        .replace(/ʔ/g, '')
        .replace(/kʰ/g, 'kh')
        .replace(/pʰ/g, 'ph')
        .replace(/tʰ/g, 'th')
        .replace(/ʰ/g, 'h')
        .replace(/ʷ/g, 'u')
        .replace(/ʲ/g, 'i')
        .replace(/ɡ/g, 'g')
        .replace(/ɾ/g, 'r')
        .replace(/ʋ|β/g, 'v');

    const mapVowels = (s) => s
        .replace(/[əɘɜɔɒ]/g, 'o')
        .replace(/[ɛæ]/g, 'e')
        .replace(/[ɨɯʊ]/g, 'u')
        .replace(/[ɪ]/g, 'i')
        .replace(/[ɐɑ]/g, 'a')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const variants = new Set();
    const rawSk = mapVowels(base);
    if (rawSk) variants.add(rawSk);
    const glideI = mapVowels(base.replace(/([aeiouəɛɔɨɯɪɐɑ])[\u0300-\u036f]*j\b/g, '$1i'));
    if (glideI) variants.add(glideI);
    const glideU = mapVowels(base.replace(/([aeiouəɛɔɨɯɪɐɑ])[\u0300-\u036f]*w\b/g, '$1u'));
    if (glideU) variants.add(glideU);
    const glideO = mapVowels(base.replace(/([aeiouəɛɔɨɯɪɐɑ])[\u0300-\u036f]*w\b/g, '$1o'));
    if (glideO) variants.add(glideO);
    const iaVar = mapVowels(base.replace(/iə/g, 'ia'));
    if (iaVar) variants.add(iaVar);
    return [...variants].filter((s) => s.length >= 2);
}

function buildSealangIndex(sealangPath) {
    const bySkeleton = new Map();
    let count = 0;
    if (!fs.existsSync(sealangPath)) {
        return { bySkeleton, count };
    }
    const lines = fs.readFileSync(sealangPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
        const m = line.match(/id="([^"]+)"[^>]*>.*?<ipa[^>]*>([^<]+)<\/ipa>\s*<gloss>([^<]*)<\/gloss>/i);
        if (!m) continue;
        const id = normalizeNfc(m[1]);
        const ipa = normalizeNfc(m[2]);
        const gloss = normalizeNfc(m[3]).trim();
        const skeletons = ipaToSkeletonVariants(ipa);
        if (skeletons.length === 0 || !gloss) continue;
        count += 1;
        const item = { id, ipa, gloss };
        for (const sk of skeletons) {
            pushMapArray(bySkeleton, sk, item);
        }
    }
    return { bySkeleton, count };
}

function buildCumTuIndex(mergedWb) {
    const byTokenKey = new Map();
    const phraseSet = new Set();
    const rows = mergedWb.sheets.get('Cum_Tu_Va_Thuat_Ngu_VOV4') || [];
    for (let i = 1; i < rows.length; i += 1) {
        const r = rows[i];
        const phrase = fixCaronToBreve(r[1] ?? '');
        const freq = Number(r[3] || 0);
        const toks = tokenizeXoDang(phrase);
        if (toks.length < 2 || toks.length > 3 || freq < 2) continue;
        const phraseClean = toks.join(' ');
        phraseSet.add(phraseClean);
        const seenToks = new Set();
        for (const tok of toks) {
            const key = normalizeXoDangVariants(tok).exact;
            if (!key || seenToks.has(key)) continue;
            seenToks.add(key);
            pushMapArray(byTokenKey, key, { phrase, freq, source: 'Cum_Tu_VOV4' });
        }
    }
    for (const list of byTokenKey.values()) {
        list.sort((a, b) => b.freq - a.freq);
    }
    return { byTokenKey, phraseSet };
}

function splitBilingualPairs(xdCell, viCell, enCell) {
    const xdRaw = fixCaronToBreve(xdCell ?? '');
    const viRaw = normalizeNfc(viCell ?? '');
    const enRaw = normalizeNfc(enCell ?? '');
    const transFallback = viRaw || enRaw;
    if (!xdRaw) return [];
    if (xdRaw.includes('|')) {
        const xdParts = xdRaw.split('|').map((s) => s.trim()).filter(Boolean);
        const viParts = viRaw.split('|').map((s) => s.trim());
        if (xdParts.length === viParts.length) {
            return xdParts.map((xdPart, idx) => ({
                sentence: xdPart,
                translationVi: viParts[idx] || transFallback
            }));
        }
    }
    return [{ sentence: xdRaw, translationVi: transFallback }];
}

function buildBilingualSentenceIndex(mergedWb) {
    const byTokenKey = new Map();
    const rows = mergedWb.sheets.get('Kho_Cau_Mau_Song_Ngu') || [];
    let scannedCount = 0;

    for (let i = 1; i < rows.length; i += 1) {
        const r = rows[i];
        const source = normalizeNfc(r[6] ?? '');
        const pairs = splitBilingualPairs(r[1], r[2], r[3]);
        for (const pair of pairs) {
            if (!pair.sentence) continue;
            scannedCount += 1;
            const rawWords = extractSurfaceTokens(pair.sentence);
            const seenKeys = new Set();
            for (const rawWord of rawWords) {
                const surface = normalizeDisplaySurface(rawWord);
                const vars = normalizeXoDangVariants(surface);
                if (!vars.exact || seenKeys.has(vars.exact)) continue;
                seenKeys.add(vars.exact);
                let rec = byTokenKey.get(vars.exact);
                if (!rec) {
                    rec = {
                        key: vars.exact,
                        vars,
                        surfaceCounts: new Map(),
                        freq: 0,
                        samples: []
                    };
                    byTokenKey.set(vars.exact, rec);
                }
                rec.freq += 1;
                rec.surfaceCounts.set(surface, (rec.surfaceCounts.get(surface) || 0) + 1);
                if (rec.samples.length < 6 && pair.sentence.length <= 200) {
                    const dup = rec.samples.some((s) => s.sentence.toLowerCase() === pair.sentence.toLowerCase());
                    if (!dup) {
                        rec.samples.push({
                            sentence: pair.sentence,
                            translationVi: pair.translationVi,
                            source
                        });
                    }
                }
            }
        }
    }

    for (const rec of byTokenKey.values()) {
        rec.samples.sort((a, b) => a.sentence.length - b.sentence.length);
        if (rec.samples.length > 2) rec.samples.length = 2;
    }

    return { byTokenKey, scannedCount };
}

function extractSurfaceTokens(sentenceText) {
    const prepared = fixCaronToBreve(sentenceText)
        .replace(URL_RE, ' ')
        .replace(EMAIL_RE, ' ')
        .replace(/''/g, '"')
        .replace(/[’‘`]/g, "'");
    const matches = prepared.match(/[']?[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) || [];
    return matches.map((t) => t.replace(/^-|-$/g, '')).filter(Boolean);
}

function cleanVovSentence(rawSent) {
    return fixCaronToBreve(normalizeNfc(rawSent))
        .replace(VOV_MASTHEAD_RE, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function isSentenceCleanForKwic(sent) {
    if (sent.length < 30 || sent.length > 180) return false;
    if (URL_RE.test(sent) || EMAIL_RE.test(sent)) {
        URL_RE.lastIndex = 0;
        EMAIL_RE.lastIndex = 0;
        return false;
    }
    URL_RE.lastIndex = 0;
    EMAIL_RE.lastIndex = 0;
    if (/^(?:[-–—*]|\d+[./-]\d+)/.test(sent)) return false;
    return true;
}

function computeKwicRank(sent) {
    const endsCleanly = /[.!?"”’]$/.test(sent) ? 0 : 40;
    const digitPenalty = (sent.match(/\d/g) || []).length * 4;
    return endsCleanly + digitPenalty + sent.length;
}

function pushKwicSample(list, item) {
    if (list.length >= MAX_KWIC_SAMPLES_PER_TOKEN && item.rank >= list[list.length - 1].rank) {
        return;
    }
    const lower = item.sentence.toLowerCase();
    if (list.some((x) => x.sentence.toLowerCase() === lower)) return;
    list.push(item);
    list.sort((a, b) => a.rank - b.rank);
    if (list.length > MAX_KWIC_SAMPLES_PER_TOKEN) {
        list.length = MAX_KWIC_SAMPLES_PER_TOKEN;
    }
}

function selectTopVovKwic(samples) {
    if (!samples || samples.length === 0) return [];
    const chosen = [];
    const usedUrls = new Set();
    for (const s of samples) {
        if (s.url && usedUrls.has(s.url)) continue;
        chosen.push({ sentence: s.sentence, title: s.title, url: s.url });
        if (s.url) usedUrls.add(s.url);
        if (chosen.length >= 3) return chosen;
    }
    for (const s of samples) {
        if (chosen.some((c) => c.sentence === s.sentence)) continue;
        chosen.push({ sentence: s.sentence, title: s.title, url: s.url });
        if (chosen.length >= 3) break;
    }
    return chosen;
}

function pushTopCollocation(map, tokKey, candidate) {
    if (!tokKey) return;
    let list = map.get(tokKey);
    if (!list) {
        map.set(tokKey, [candidate]);
        return;
    }
    if (list.length >= MAX_COLLOCATIONS_PER_TOKEN && candidate.freq <= list[list.length - 1].freq) {
        return;
    }
    if (list.some((x) => x.phrase === candidate.phrase)) return;
    list.push(candidate);
    list.sort((a, b) => b.freq - a.freq);
    if (list.length > MAX_COLLOCATIONS_PER_TOKEN) {
        list.length = MAX_COLLOCATIONS_PER_TOKEN;
    }
}

function pruneCountMap(map, threshold) {
    for (const [key, count] of map.entries()) {
        if (count <= 1) {
            map.delete(key);
        }
    }
    if (map.size > Math.floor(threshold * 1.5)) {
        for (const [key, count] of map.entries()) {
            if (count <= 2) {
                map.delete(key);
            }
        }
    }
}

function pruneTokenStatsMap(tokenStats, artIdx, pruneBatchArticles, protectedTokenKeys) {
    for (const [key, rec] of tokenStats.entries()) {
        if (
            rec.vovFreq <= 1
            && (artIdx - rec.lastArtIdx) > pruneBatchArticles
            && !(protectedTokenKeys && protectedTokenKeys.has(key))
        ) {
            tokenStats.delete(key);
        }
    }
}

export function processVov4Corpus(vov4CorpusPath, dictIndices, options = {}) {
    const tokenStats = new Map();
    const bigramCounts = new Map();
    const bigramByToken = new Map();

    let totalArticlesInCorpus = 0;
    let excludedMultimediaArticles = 0;
    let pureXodangArticles = 0;
    let pureXodangSentences = 0;
    let pureXodangTokens = 0;

    const resolvedCorpusPath = resolveVov4CorpusPath(vov4CorpusPath);
    if (!resolvedCorpusPath) {
        return {
            tokenStats,
            bigramCounts,
            bigramByToken,
            totalArticlesInCorpus,
            excludedMultimediaArticles,
            pureXodangArticles,
            pureXodangSentences,
            pureXodangTokens
        };
    }

    const bigramPruneThreshold = options.bigramPruneThreshold || DEFAULT_BIGRAM_PRUNE_THRESHOLD;
    const tokenPruneThreshold = options.tokenPruneThreshold || DEFAULT_TOKEN_PRUNE_THRESHOLD;
    const pruneBatchArticles = options.pruneBatchArticles || DEFAULT_PRUNE_BATCH_ARTICLES;
    const protectedTokenKeys = options.protectedTokenKeys || null;
    const standaloneHeadwords = dictIndices?.standaloneHeadwords || new Set();

    let artIdx = -1;
    let articlesSincePrune = 0;

    for (const art of iterateVov4Articles(resolvedCorpusPath, { chunkSize: options.chunkSize })) {
        totalArticlesInCorpus += 1;
        const cat = normalizeNfc(art?.category || '');
        if (EXCLUDED_MULTIMEDIA_CATS.has(cat)) {
            excludedMultimediaArticles += 1;
            continue;
        }
        artIdx += 1;
        pureXodangArticles += 1;
        articlesSincePrune += 1;

        const url = normalizeNfc(art?.url || '');
        const title = fixCaronToBreve(art?.title || '');
        const sentences = Array.isArray(art?.sentences) ? art.sentences : [];

        for (const rawSent of sentences) {
            const sent = cleanVovSentence(rawSent);
            if (!sent) continue;
            pureXodangSentences += 1;
            const cleanForKwic = isSentenceCleanForKwic(sent);
            const kwicRank = cleanForKwic ? computeKwicRank(sent) : 0;

            const rawClauses = sent.split(/[,.;:!?()“”"«»–—/]+/);
            let isFirstClauseOfSentence = true;

            for (const rawClause of rawClauses) {
                const rawTokens = extractSurfaceTokens(rawClause);
                if (rawTokens.length === 0) continue;

                const normTokens = rawTokens.map((rt) => {
                    const surface = normalizeDisplaySurface(rt);
                    const vars = normalizeXoDangVariants(surface);
                    return { raw: rt, surface, vars };
                });

                for (let i = 0; i < normTokens.length; i += 1) {
                    const cur = normTokens[i];
                    if (!cur.vars.exact) continue;
                    pureXodangTokens += 1;

                    let rec = tokenStats.get(cur.vars.exact);
                    if (!rec) {
                        rec = {
                            key: cur.vars.exact,
                            vars: cur.vars,
                            surfaceCounts: new Map(),
                            vovFreq: 0,
                            articleCount: 0,
                            lastArtIdx: -1,
                            lowercaseCount: 0,
                            nonInitialCapCount: 0,
                            allCapsCount: 0,
                            nounHits: 0,
                            verbAdjHits: 0,
                            conjAdvHits: 0,
                            kwicSamples: []
                        };
                        tokenStats.set(cur.vars.exact, rec);
                    }

                    rec.vovFreq += 1;
                    if (rec.surfaceCounts.has(cur.surface) || rec.surfaceCounts.size < MAX_SURFACE_VARIANTS_PER_TOKEN) {
                        rec.surfaceCounts.set(cur.surface, (rec.surfaceCounts.get(cur.surface) || 0) + 1);
                    }
                    if (rec.lastArtIdx !== artIdx) {
                        rec.articleCount += 1;
                        rec.lastArtIdx = artIdx;
                    }

                    const raw = cur.raw;
                    const isLower = raw === raw.toLowerCase();
                    const isAllCaps = raw.length >= 2 && raw === raw.toUpperCase() && !isLower;
                    const startsUpper = raw[0] && raw[0] !== raw[0].toLowerCase() && raw[0] === raw[0].toUpperCase();
                    const isSentenceStart = isFirstClauseOfSentence && i === 0;

                    if (isLower) {
                        rec.lowercaseCount += 1;
                    } else if (isAllCaps) {
                        rec.allCapsCount += 1;
                    } else if (startsUpper && !isSentenceStart) {
                        rec.nonInitialCapCount += 1;
                    }

                    if (i === 0) {
                        rec.conjAdvHits += 1;
                    }

                    const prev1 = i > 0 ? normTokens[i - 1].vars.exact : '';
                    const prev2 = i > 1 ? normTokens[i - 2].vars.exact : '';
                    const prevPair = prev2 ? `${prev2} ${prev1}` : '';

                    if (NOUN_PREV_CUES.has(prev1) || prevPair === 'tâi tâng' || prevPair === 'tai tang') {
                        rec.nounHits += 1;
                    }
                    if (
                        VERB_ADJ_PREV_CUES.has(prev1)
                        || prevPair === 'ôh tá'
                        || prevPair === 'ôh ta'
                        || prevPair === 'ôh ti'
                    ) {
                        rec.verbAdjHits += 1;
                    }

                    if (cleanForKwic) {
                        pushKwicSample(rec.kwicSamples, {
                            sentence: sent,
                            title,
                            url,
                            rank: kwicRank
                        });
                    }
                }

                for (let i = 0; i < normTokens.length - 1; i += 1) {
                    const a = normTokens[i];
                    const b = normTokens[i + 1];
                    if (isHardNoiseToken(a.surface) || isHardNoiseToken(b.surface)) continue;
                    const bgText = `${a.surface} ${b.surface}`;
                    bigramCounts.set(bgText, (bigramCounts.get(bgText) || 0) + 1);
                }

                isFirstClauseOfSentence = false;
            }
        }

        if (articlesSincePrune >= pruneBatchArticles || bigramCounts.size > bigramPruneThreshold * 2) {
            if (bigramCounts.size > bigramPruneThreshold) {
                pruneCountMap(bigramCounts, bigramPruneThreshold);
            }
            if (tokenStats.size > tokenPruneThreshold) {
                pruneTokenStatsMap(tokenStats, artIdx, pruneBatchArticles, protectedTokenKeys);
            }
            articlesSincePrune = 0;
        }
    }

    for (const [phrase, freq] of bigramCounts.entries()) {
        if (freq < 2) continue;
        const spaceIdx = phrase.indexOf(' ');
        if (spaceIdx <= 0) continue;
        const partA = phrase.slice(0, spaceIdx);
        const partB = phrase.slice(spaceIdx + 1);
        const varsA = normalizeXoDangVariants(partA);
        const varsB = normalizeXoDangVariants(partB);
        if (!varsA.exact || !varsB.exact || varsA.exact === varsB.exact) continue;

        const aValidPartner = matchesVariantSet(standaloneHeadwords, varsA)
            || hasXodangMarker(partA, detectMorphPrefix(partA));
        const bValidPartner = matchesVariantSet(standaloneHeadwords, varsB)
            || hasXodangMarker(partB, detectMorphPrefix(partB));

        if (bValidPartner) {
            pushTopCollocation(bigramByToken, varsA.exact, { phrase, freq, source: 'VOV4_Bigram' });
        }
        if (aValidPartner) {
            pushTopCollocation(bigramByToken, varsB.exact, { phrase, freq, source: 'VOV4_Bigram' });
        }
    }

    return {
        tokenStats,
        bigramCounts,
        bigramByToken,
        totalArticlesInCorpus,
        excludedMultimediaArticles,
        pureXodangArticles,
        pureXodangSentences,
        pureXodangTokens
    };
}

function inferPosTag(vovRec) {
    if (!vovRec || vovRec.vovFreq < 3) return 'Tổng hợp (cần xem ngữ cảnh)';
    const { nounHits, verbAdjHits, conjAdvHits, vovFreq } = vovRec;
    const cueTotal = nounHits + verbAdjHits;

    if (nounHits >= 2 && nounHits > verbAdjHits && nounHits / Math.max(1, cueTotal) >= 0.55 && nounHits >= conjAdvHits * 0.4) {
        return 'Danh từ';
    }
    if (verbAdjHits >= 2 && verbAdjHits > nounHits && verbAdjHits / Math.max(1, cueTotal) >= 0.55 && verbAdjHits >= conjAdvHits * 0.4) {
        return 'Động từ / Tính từ';
    }
    if (conjAdvHits / vovFreq >= 0.5 && (cueTotal === 0 || conjAdvHits > cueTotal * 2)) {
        return 'Liên từ / Trạng từ';
    }
    if (nounHits > 0 && nounHits >= verbAdjHits * 1.5) return 'Danh từ';
    if (verbAdjHits > 0 && verbAdjHits >= nounHits * 1.5) return 'Động từ / Tính từ';
    if (nounHits > verbAdjHits && nounHits >= 1) return 'Danh từ';
    if (verbAdjHits > nounHits && verbAdjHits >= 1) return 'Động từ / Tính từ';
    return 'Tổng hợp (cần xem ngữ cảnh)';
}

function selectDominantSurface(vovRec, bilRec) {
    const merged = new Map();
    if (vovRec) {
        for (const [s, c] of vovRec.surfaceCounts.entries()) {
            merged.set(s, (merged.get(s) || 0) + c);
        }
    }
    if (bilRec) {
        for (const [s, c] of bilRec.surfaceCounts.entries()) {
            merged.set(s, (merged.get(s) || 0) + c);
        }
    }
    let best = '';
    let bestCount = -1;
    for (const [s, c] of merged.entries()) {
        if (c > bestCount || (c === bestCount && s.includes('ƀ') && !best.includes('ƀ'))) {
            best = s;
            bestCount = c;
        }
    }
    return best;
}

function editDistanceAtMostOne(a, b) {
    if (a === b) return true;
    const lenDiff = Math.abs(a.length - b.length);
    if (lenDiff > 1) return false;
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            i += 1;
            j += 1;
        } else {
            edits += 1;
            if (edits > 1) return false;
            if (a.length > b.length) i += 1;
            else if (b.length > a.length) j += 1;
            else {
                i += 1;
                j += 1;
            }
        }
    }
    if (i < a.length || j < b.length) edits += 1;
    return edits <= 1;
}

function findClosestSkeletonKeys(targetSk, map) {
    if (!targetSk || targetSk.length < 4) return [];
    const hits = [];
    for (const key of map.keys()) {
        if (key === targetSk) continue;
        if (Math.abs(key.length - targetSk.length) <= 1 && key[0] === targetSk[0] && editDistanceAtMostOne(targetSk, key)) {
            hits.push(key);
            if (hits.length >= 2) break;
        }
    }
    return hits;
}

function buildPhoneticHints(skeleton, dictIndices, sealangIndex) {
    const hints = [];
    const seen = new Set();
    const pushHint = (text) => {
        const clean = fixCaronToBreve(text);
        if (!seen.has(clean)) {
            seen.add(clean);
            hints.push(clean);
        }
    };

    if (!skeleton || skeleton.length < 2) return hints;

    const exactVxd = dictIndices.vxdStandaloneBySkeleton.get(skeleton) || [];
    for (const item of exactVxd.slice(0, 3)) {
        pushHint(`VXD2008 tr.${item.page}: ${item.xd} ("${item.vi}")`);
    }
    if (exactVxd.length === 0) {
        const compVxd = dictIndices.vxdCompoundBySkeleton.get(skeleton) || [];
        for (const item of compVxd.slice(0, 2)) {
            pushHint(`VXD2008 (cụm) tr.${item.page}: ${item.xd} ("${item.vi}")`);
        }
        if (compVxd.length === 0) {
            for (const nearKey of findClosestSkeletonKeys(skeleton, dictIndices.vxdStandaloneBySkeleton)) {
                const nearItems = dictIndices.vxdStandaloneBySkeleton.get(nearKey) || [];
                if (nearItems[0]) {
                    pushHint(`VXD2008 (gần âm) tr.${nearItems[0].page}: ${nearItems[0].xd} ("${nearItems[0].vi}")`);
                }
            }
        }
    }

    const exactSea = sealangIndex.bySkeleton.get(skeleton) || [];
    for (const item of exactSea.slice(0, 3)) {
        pushHint(`SEALANG ${item.id}: /${item.ipa}/ "${item.gloss}"`);
    }
    if (exactSea.length === 0) {
        for (const nearKey of findClosestSkeletonKeys(skeleton, sealangIndex.bySkeleton)) {
            const nearItems = sealangIndex.bySkeleton.get(nearKey) || [];
            if (nearItems[0]) {
                pushHint(`SEALANG (gần âm) ${nearItems[0].id}: /${nearItems[0].ipa}/ "${nearItems[0].gloss}"`);
            }
        }
    }

    return hints;
}

function buildTopCollocations(tokenKey, cumTuIndex, vovResult) {
    const out = [];
    const seen = new Set();
    const sheetHits = cumTuIndex.byTokenKey.get(tokenKey) || [];
    for (const item of sheetHits) {
        const normP = item.phrase.toLowerCase();
        if (seen.has(normP)) continue;
        seen.add(normP);
        out.push({ phrase: item.phrase, freq: item.freq, source: item.source });
        if (out.length >= 3) return out;
    }
    const bigramHits = vovResult.bigramByToken.get(tokenKey) || [];
    for (const item of bigramHits) {
        const normP = item.phrase.toLowerCase();
        if (seen.has(normP)) continue;
        seen.add(normP);
        out.push({ phrase: item.phrase, freq: item.freq, source: item.source });
        if (out.length >= 3) break;
    }
    return out;
}

function computeReviewPriority(vovFreq) {
    if (vovFreq >= 50) return 'P1_RAT_PHO_BIEN';
    if (vovFreq >= 10) return 'P2_PHO_BIEN';
    return 'P3_BO_SUNG';
}

function readOptionalXlsxWorkbook(filePath) {
    if (filePath && fs.existsSync(filePath)) {
        return readXlsxWorkbook(filePath);
    }
    return { sheets: new Map(), sheetOrder: [] };
}

export function extractKwicWordCandidates(options = {}) {
    const cacheDir = options.cacheDir || DEFAULT_CACHE_DIR;
    const mergedXlsxPath = options.mergedXlsxPath || 'docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx';
    const vxd2008Path = options.vxd2008Path || 'docs/tu-dien-viet-xo-dang-2008.xlsx';
    const vov4CorpusPath = options.vov4CorpusPath
        || resolveVov4CorpusPath(cacheDir)
        || path.join(cacheDir, 'vov4_corpus.jsonl');
    const sealangPath = options.sealangPath || path.join(cacheDir, 'sealang_sedang.tsv');
    const outputPath = options.outputPath || path.join(cacheDir, 'extracted', 'vov4_kwic_candidates.json');
    const writeOutput = options.writeOutput !== false;

    const mergedWb = readOptionalXlsxWorkbook(mergedXlsxPath);
    const vxdWb = readOptionalXlsxWorkbook(vxd2008Path);

    const dictIndices = buildDictionaryIndices(mergedWb, vxdWb);
    const sealangIndex = buildSealangIndex(sealangPath);
    const cumTuIndex = buildCumTuIndex(mergedWb);
    const bilingualIndex = buildBilingualSentenceIndex(mergedWb);
    const vovResult = processVov4Corpus(vov4CorpusPath, dictIndices, {
        chunkSize: options.chunkSize,
        protectedTokenKeys: bilingualIndex.byTokenKey,
        bigramPruneThreshold: options.bigramPruneThreshold,
        tokenPruneThreshold: options.tokenPruneThreshold,
        pruneBatchArticles: options.pruneBatchArticles
    });

    const allCandidateKeys = new Set([
        ...vovResult.tokenStats.keys(),
        ...bilingualIndex.byTokenKey.keys()
    ]);

    const candidates = [];
    const byOriginType = {
        VOV4_MOI_HOAN_TOAN: 0,
        VOV4_BIEN_THE_CHINH_TA: 0,
        CAU_SONG_NGU_MOI: 0
    };
    const byReviewPriority = {
        P1_RAT_PHO_BIEN: 0,
        P2_PHO_BIEN: 0,
        P3_BO_SUNG: 0
    };
    let candidatesInDictionaryCompoundsOnly = 0;

    for (const key of allCandidateKeys) {
        const vovRec = vovResult.tokenStats.get(key);
        const bilRec = bilingualIndex.byTokenKey.get(key);
        const vovFreq = vovRec ? vovRec.vovFreq : 0;
        const articleCount = vovRec ? vovRec.articleCount : 0;
        const bilingualSentFreq = bilRec ? bilRec.freq : 0;

        if (vovFreq < 3 && bilingualSentFreq < 2) continue;

        const vars = (vovRec || bilRec).vars;
        if (matchesVariantSet(dictIndices.standaloneHeadwords, vars)) continue;

        const xdWord = selectDominantSurface(vovRec, bilRec);
        if (!xdWord || isHardNoiseToken(xdWord)) continue;

        if (
            vovFreq >= 3
            && bilingualSentFreq === 0
            && vovRec.lowercaseCount === 0
            && (vovRec.nonInitialCapCount > 0 || vovRec.allCapsCount > 0)
        ) {
            continue;
        }

        const morphPrefix = detectMorphPrefix(xdWord);
        const markerOk = hasXodangMarker(xdWord, morphPrefix);
        const topCollocations = buildTopCollocations(key, cumTuIndex, vovResult);
        const hasCollocation = topCollocations.length > 0;

        if (!markerOk && bilingualSentFreq < 2 && !hasCollocation) continue;

        const skeletonMatched = Boolean(vars.skeleton && vars.skeleton.length >= 2 && dictIndices.standaloneSkeletons.has(vars.skeleton));

        let wordOriginType;
        if (vovFreq < 3) {
            wordOriginType = 'CAU_SONG_NGU_MOI';
        } else if (skeletonMatched) {
            wordOriginType = 'VOV4_BIEN_THE_CHINH_TA';
        } else {
            wordOriginType = 'VOV4_MOI_HOAN_TOAN';
        }

        const reviewPriority = computeReviewPriority(vovFreq);
        const appearsInDictionaryTokens = matchesVariantSet(dictIndices.allDictTokenForms, vars);

        byOriginType[wordOriginType] += 1;
        byReviewPriority[reviewPriority] += 1;
        if (appearsInDictionaryTokens) candidatesInDictionaryCompoundsOnly += 1;

        const vovKwic = vovRec ? selectTopVovKwic(vovRec.kwicSamples) : [];
        const bilingualKwic = bilRec ? bilRec.samples.slice(0, 2) : [];

        candidates.push({
            xdWord,
            wordOriginType,
            reviewPriority,
            hasStandaloneHeadword: false,
            appearsInDictionaryTokens,
            vovFreq,
            articleCount,
            bilingualSentFreq,
            morphPrefix,
            inferredPos: inferPosTag(vovRec),
            topCollocations,
            kwicContexts: {
                vov4: vovKwic,
                bilingual: bilingualKwic
            },
            phoneticHints: buildPhoneticHints(vars.skeleton, dictIndices, sealangIndex)
        });
    }

    candidates.sort((a, b) => {
        if (b.vovFreq !== a.vovFreq) return b.vovFreq - a.vovFreq;
        if (b.bilingualSentFreq !== a.bilingualSentFreq) return b.bilingualSentFreq - a.bilingualSentFreq;
        if (b.articleCount !== a.articleCount) return b.articleCount - a.articleCount;
        return a.xdWord.localeCompare(b.xdWord, 'vi');
    });

    const result = {
        generatedAt: new Date().toISOString(),
        stats: {
            vovTotalArticlesInCorpus: vovResult.totalArticlesInCorpus,
            vovExcludedMultimediaArticles: vovResult.excludedMultimediaArticles,
            vovPureXodangArticles: vovResult.pureXodangArticles,
            vovPureXodangSentences: vovResult.pureXodangSentences,
            vovPureXodangTokens: vovResult.pureXodangTokens,
            dictionaryStandaloneHeadwords: dictIndices.standaloneHeadwords.size,
            dictionaryAllTokenForms: dictIndices.allDictTokenForms.size,
            bilingualSentencesScanned: bilingualIndex.scannedCount,
            sealangEntriesIndexed: sealangIndex.count,
            vxd2008EntriesIndexed: dictIndices.vxdEntriesIndexed,
            totalCandidates: candidates.length,
            candidatesInDictionaryCompoundsOnly,
            byOriginType,
            byReviewPriority
        },
        candidates
    };

    if (writeOutput && outputPath) {
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2).normalize('NFC')}\n`, 'utf8');
    }

    return result;
}

function parseCliArgs(argv) {
    const opts = {};
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--cache-dir' && argv[i + 1]) {
            opts.cacheDir = path.resolve(argv[++i]);
        } else if (arg === '--out' && argv[i + 1]) {
            opts.outputPath = path.resolve(argv[++i]);
        } else if (arg === '--merged-xlsx' && argv[i + 1]) {
            opts.mergedXlsxPath = path.resolve(argv[++i]);
        } else if (arg === '--vxd-xlsx' && argv[i + 1]) {
            opts.vxd2008Path = path.resolve(argv[++i]);
        } else if ((arg === '--corpus' || arg === '--vov4') && argv[i + 1]) {
            opts.vov4CorpusPath = path.resolve(argv[++i]);
        } else if (arg === '--sealang' && argv[i + 1]) {
            opts.sealangPath = path.resolve(argv[++i]);
        }
    }
    return opts;
}

const isDirectCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectCli) {
    const cliOpts = parseCliArgs(process.argv.slice(2));
    const res = extractKwicWordCandidates(cliOpts);
    console.log(JSON.stringify({
        ok: true,
        generatedAt: res.generatedAt,
        stats: res.stats,
        top20: res.candidates.slice(0, 20).map((c) => ({
            xdWord: c.xdWord,
            wordOriginType: c.wordOriginType,
            reviewPriority: c.reviewPriority,
            vovFreq: c.vovFreq,
            articleCount: c.articleCount,
            bilingualSentFreq: c.bilingualSentFreq,
            morphPrefix: c.morphPrefix,
            inferredPos: c.inferredPos
        }))
    }, null, 2));
}
