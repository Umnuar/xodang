import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readXlsxWorkbook } from '../dictionary-audit/xlsx-reader.mjs';
import {
    normalizeLookupKey,
    normalizeNfc,
    normalizeXoDangVariants,
    stripParentheticalNotes,
    stripToSkeleton
} from '../dictionary-audit/normalizer.mjs';
import {
    DEFAULT_CORPUS_CACHE_DIR,
    forEachVov4ArticleSync,
    resolveVov4CorpusFile
} from '../dictionary-audit/corpus-reader.mjs';

const DEFAULT_MERGED_XLSX = 'docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx';
const DEFAULT_VXD_XLSX = 'docs/tu-dien-viet-xo-dang-2008.xlsx';
const DEFAULT_CACHE_DIR = DEFAULT_CORPUS_CACHE_DIR;

const EXCLUDED_MULTIMEDIA_CATS = new Set([
    'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
    'video-clip-hodrue-xuang-video-clip-ca-nhac',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
]);

const VOV_BOILERPLATE_TOKENS = new Set([
    'vov', 'vov4', 'xodang', 'http', 'https', 'www', 'html', 'com', 'vn',
    'video', 'clip', 'audio', 'radio', 'youtube', 'facebook', 'zalo', 'email',
    'covid', 'ocop', 'kpi', 'tivi', 'internet', 'km', 'kg', 'ha', 'usd'
]);

const PURE_VIET_CLUSTERS_RE = /(?:ươ|uyê|ngh|yêu|uyể|uỵ|iêu|uôi|ươi|oay|uây|uych|uynh|uyêt)/i;
const VIET_INITIAL_RE = /^(?:qu[aăâeêiíoôơuưy]|gi[aăâeêoôơuư])/i;
const XD_PREFIX_RE = /^(?:tơ|kơ|pơ|mơ|rơ|hơ|hl|hm|hn|hng|hnh)/i;
const VI_FUNCTION_WORDS_SKIP = new Set([
    'của', 'và', 'các', 'những', 'được', 'không', 'người', 'tỉnh', 'huyện',
    'ngày', 'tháng', 'năm', 'cũng', 'đang', 'này', 'nhưng', 'hoặc', 'trước',
    'giữa', 'ngoài', 'nhiều', 'việt', 'nam', 'hà', 'nội', 'gia', 'lai',
    'kon', 'tum', 'đắk', 'lắk', 'quảng', 'ngãi', 'tây', 'nguyên'
]);

const COMPOUND_VI_STOP_WORDS = new Set([
    'của', 'và', 'bị', 'được', 'là', 'cái', 'con', 'người', 'sự', 'việc',
    'một', 'các', 'những', 'làm', 'có', 'không', 'ở', 'cho', 'về', 'với',
    'để', 'như', 'ra', 'vào', 'lên', 'xuống', 'đi', 'lại', 'trong', 'ngoài',
    'trên', 'dưới', 'hay', 'hoặc', 'này', 'đó', 'kia', 'khi', 'nếu', 'mà',
    'thì', 'đã', 'đang', 'sẽ', 'từ', 'đến', 'bằng', 'theo', 'rất', 'lắm'
]);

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

function tokenizePreservingGlottal(text) {
    const cleaned = fixCaronToBreve(text)
        .toLowerCase()
        .replace(/[’‘`]/g, "'")
        .replace(/ƀ/g, "'b");
    const raw = cleaned.match(/[']?[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+){0,}/gu) || [];
    const out = [];
    for (const tok of raw) {
        let t = tok.replace(/^-+|-+$/g, '');
        if (t.endsWith("'")) {
            t = t.slice(0, -1);
            if (t.startsWith("'")) t = t.slice(1);
        }
        if (t) out.push(t);
    }
    return out;
}

function tokenizeVietnameseWords(text) {
    const cleaned = normalizeLookupKey(text);
    return cleaned.match(/[\p{L}]+/gu) || [];
}

function hasVietnameseHookOrDot(token) {
    const nfd = normalizeNfc(token).normalize('NFD');
    return /[\u0309\u0323]/.test(nfd);
}

function shouldSkipVovToken(token) {
    if (!token || token.length < 2) return true;
    if (/[\d_]/.test(token)) return true;
    const bare = token.replace(/['-]/g, '');
    if (VOV_BOILERPLATE_TOKENS.has(bare)) return true;
    if (PURE_VIET_CLUSTERS_RE.test(token)) return true;
    if (VIET_INITIAL_RE.test(token)) return true;
    if (VI_FUNCTION_WORDS_SKIP.has(token)) return true;
    if (hasVietnameseHookOrDot(token) && !(token.length >= 5 && XD_PREFIX_RE.test(token))) return true;
    return false;
}

function expandPhoneticSkeleton(raw) {
    const norm = fixCaronToBreve(raw)
        .toLowerCase()
        .replace(/[’‘`]/g, "'")
        .replace(/ƀ/g, "'b")
        .replace(/đ/g, 'd')
        .replace(/eăng|éang|êang|ěang/g, 'eang')
        .replace(/iâng|íêng|iêng|íang|iăng/g, 'iang')
        .replace(/oăng|óang|ôang/g, 'oang')
        .replace(/uâng|úêng|uêng/g, 'uang');
    const unified = normalizeXoDangVariants(norm).dialectUnified || norm;
    const primary = stripToSkeleton(norm).replace(/[\s-]/g, '');
    const dialect = stripToSkeleton(unified).replace(/[\s-]/g, '');
    return { primary, dialect };
}

function ipaToExpandedSkeleton(ipa) {
    const raw = normalizeNfc(ipa).toLowerCase().trim();
    if (!raw || /\s/.test(raw)) return '';
    const mapped = raw
        .replace(/[.¹²³⁴⁵⁶⁷⁸⁹⁰ːˑˈˌ\u0330\u0303]/g, '')
        .replace(/tɕ|tʃ|c/g, 'ch')
        .replace(/dʑ|ɟ/g, 'j')
        .replace(/ɲ/g, 'nh')
        .replace(/ŋ/g, 'ng')
        .replace(/ʔ([bdmn])/g, '$1')
        .replace(/ʔ/g, '')
        .replace(/kʰ/g, 'kh')
        .replace(/pʰ/g, 'ph')
        .replace(/tʰ/g, 'th')
        .replace(/ʰ/g, 'h')
        .replace(/iə|iɛ/g, 'ia')
        .replace(/uə/g, 'ua')
        .replace(/ɔə|oə/g, 'oa')
        .replace(/[əɘɜɔɒ]/g, 'o')
        .replace(/[ɛæ]/g, 'e')
        .replace(/[ɨɯʊ]/g, 'u')
        .replace(/[ɪɩ]/g, 'i')
        .replace(/[ɐɑ]/g, 'a')
        .replace(/ɡ/g, 'g')
        .replace(/ɾ/g, 'r')
        .replace(/ʋ|β/g, 'v')
        .replace(/([aeiou])j$/g, '$1i')
        .replace(/([aeiou])w$/g, '$1u')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    return mapped;
}

function splitPrefixAndStem(rawToken, skeleton) {
    const lower = fixCaronToBreve(rawToken).toLowerCase().replace(/[’‘`']/g, '');
    const accMatch = lower.match(/^(tơ|kơ|pơ|mơ|rơ|hơ)-?(.+)$/);
    if (accMatch) {
        const prefixSk = stripToSkeleton(accMatch[1]).replace(/\s/g, '');
        const stemSk = expandPhoneticSkeleton(accMatch[2]).primary;
        if (stemSk.length >= 2 && /[aeiou]/.test(stemSk)) {
            return { prefix: prefixSk, stem: stemSk };
        }
    }
    const skMatch = skeleton.match(/^(to|ko|po|mo|ro|ho)(.+)$/);
    if (skMatch && skMatch[2].length >= 3 && /[aeiou]/.test(skMatch[2])) {
        return { prefix: skMatch[1], stem: skMatch[2] };
    }
    return { prefix: '', stem: skeleton };
}

function buildCodaEquivalenceKeys(stem) {
    const keys = [];
    if (stem.length < 3) return keys;
    if (/(?:ng|m|n|p|t|k)$/.test(stem)) {
        keys.push(
            stem.replace(/ng$/, 'G').replace(/k$/, 'G').replace(/m$/, 'B').replace(/p$/, 'B').replace(/n$/, 'D').replace(/t$/, 'D')
        );
    }
    return keys;
}

function levenshtein(a, b) {
    if (a === b) return 0;
    const al = a.length;
    const bl = b.length;
    if (Math.abs(al - bl) > 1) return 2;
    const prev = new Array(bl + 1);
    const curr = new Array(bl + 1);
    for (let j = 0; j <= bl; j += 1) prev[j] = j;
    for (let i = 1; i <= al; i += 1) {
        curr[0] = i;
        let rowMin = curr[0];
        for (let j = 1; j <= bl; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
            curr[j] = val;
            if (val < rowMin) rowMin = val;
        }
        if (rowMin > 1) return 2;
        for (let j = 0; j <= bl; j += 1) prev[j] = curr[j];
    }
    return prev[bl];
}

function addToIndexList(map, key, val, allowEmpty = false) {
    if (key === undefined || key === null || (!allowEmpty && !key)) return;
    let arr = map.get(key);
    if (!arr) {
        arr = [];
        map.set(key, arr);
    }
    arr.push(val);
}

function buildKnownLexiconStructures(tvRows, vxdRows) {
    const standaloneKeys = new Set();
    const xdToViKnown = new Map();
    const globalViHeadwordFreq = new Map();

    const recordXdToVi = (xdText, viText) => {
        const xdToks = tokenizePreservingGlottal(stripParentheticalNotes(xdText));
        const viWords = tokenizeVietnameseWords(viText);
        if (xdToks.length === 0 || viWords.length === 0) return;
        for (const xt of xdToks) {
            const vars = normalizeXoDangVariants(xt);
            for (const key of [vars.exact, vars.orthographyUnified, vars.dialectUnified]) {
                if (!key) continue;
                let set = xdToViKnown.get(key);
                if (!set) {
                    set = new Set();
                    xdToViKnown.set(key, set);
                }
                for (const vw of viWords) set.add(vw);
            }
        }
    };

    for (let i = 1; i < tvRows.length; i += 1) {
        const vi = normalizeNfc(tvRows[i][1] || '');
        for (const vw of new Set(tokenizeVietnameseWords(vi))) {
            globalViHeadwordFreq.set(vw, (globalViHeadwordFreq.get(vw) || 0) + 1);
        }
        for (const colIdx of [2, 3, 4]) {
            const cell = normalizeNfc(tvRows[i][colIdx] || '');
            if (!cell) continue;
            const clean = stripParentheticalNotes(cell);
            for (const part of clean.split(/[\/,;]+/)) {
                const toks = tokenizePreservingGlottal(part);
                if (toks.length === 1) {
                    const vars = normalizeXoDangVariants(toks[0]);
                    if (vars.exact) standaloneKeys.add(vars.exact);
                    if (vars.orthographyUnified) standaloneKeys.add(vars.orthographyUnified);
                    if (vars.dialectUnified) standaloneKeys.add(vars.dialectUnified);
                    recordXdToVi(toks[0], vi);
                } else if (toks.length >= 2) {
                    recordXdToVi(part, vi);
                }
            }
        }
    }

    const vxdSingleEntries = [];
    const vxdBySkeleton = new Map();
    const vxdByPrefix = new Map();
    const vxdByCodaKey = new Map();
    const seenVxdPairs = new Set();

    for (let i = 1; i < vxdRows.length; i += 1) {
        const page = normalizeNfc(vxdRows[i][1] || '');
        const vi = normalizeNfc(vxdRows[i][3] || '');
        const xd = fixCaronToBreve(vxdRows[i][6] || '');
        if (!vi || !xd || /^(?:xem|như)\s+/i.test(xd)) continue;
        const clean = stripParentheticalNotes(xd);
        for (const part of clean.split(/[\/,;]+/)) {
            recordXdToVi(part, vi);
            const toks = tokenizePreservingGlottal(part);
            if (toks.length !== 1) continue;
            const tok = toks[0];
            if (tok.length < 2 || /\d/.test(tok)) continue;
            const dedupe = `${tok}|||${vi}`;
            if (seenVxdPairs.has(dedupe)) continue;
            seenVxdPairs.add(dedupe);
            const sk = expandPhoneticSkeleton(tok);
            if (!sk.primary) continue;
            const parts = splitPrefixAndStem(tok, sk.primary);
            const item = {
                vi,
                xd: tok,
                page,
                primarySk: sk.primary,
                dialectSk: sk.dialect,
                prefix: parts.prefix,
                stem: parts.stem,
                viWords: new Set(tokenizeVietnameseWords(vi))
            };
            vxdSingleEntries.push(item);
            addToIndexList(vxdBySkeleton, sk.primary, item);
            if (sk.dialect && sk.dialect !== sk.primary) {
                addToIndexList(vxdBySkeleton, sk.dialect, item);
            }
            addToIndexList(vxdByPrefix, parts.prefix, item, true);
            for (const ck of buildCodaEquivalenceKeys(parts.stem)) {
                addToIndexList(vxdByCodaKey, `${parts.prefix}|${ck}`, item);
            }
        }
    }

    return {
        standaloneKeys,
        xdToViKnown,
        globalViHeadwordFreq,
        vxdSingleEntries,
        vxdBySkeleton,
        vxdByPrefix,
        vxdByCodaKey
    };
}

function loadSealangEntries(sealangPath) {
    const entries = [];
    const bySkeleton = new Map();
    const byPrefix = new Map();
    const byCodaKey = new Map();
    if (!fs.existsSync(sealangPath)) {
        return { entries, bySkeleton, byPrefix, byCodaKey };
    }
    const content = fs.readFileSync(sealangPath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
        const m = line.match(/id="([^"]+)"[^>]*>.*?<ipa[^>]*>([^<]+)<\/ipa>\s*<gloss>([^<]*)<\/gloss>/i);
        if (!m) continue;
        const id = normalizeNfc(m[1]);
        const ipa = normalizeNfc(m[2]);
        const gloss = normalizeNfc(m[3]).trim();
        if (!ipa || !gloss) continue;
        const sk = ipaToExpandedSkeleton(ipa);
        if (!sk || sk.length < 2) continue;
        const parts = splitPrefixAndStem(sk, sk);
        const item = { id, ipa, en: gloss, skeleton: sk, prefix: parts.prefix, stem: parts.stem };
        entries.push(item);
        addToIndexList(bySkeleton, sk, item);
        addToIndexList(byPrefix, parts.prefix, item, true);
        for (const ck of buildCodaEquivalenceKeys(parts.stem)) {
            addToIndexList(byCodaKey, `${parts.prefix}|${ck}`, item);
        }
    }
    return { entries, bySkeleton, byPrefix, byCodaKey };
}

function isKnownInStandalone(token, standaloneKeys) {
    const vars = normalizeXoDangVariants(token);
    return Boolean(
        (vars.exact && standaloneKeys.has(vars.exact))
        || (vars.orthographyUnified && standaloneKeys.has(vars.orthographyUnified))
        || (vars.dialectUnified && standaloneKeys.has(vars.dialectUnified))
    );
}

function runVovPhoneticLinker(vov4CorpusPath, lex, sealang) {
    const tokenCounts = new Map();
    let vovArticlesIncluded = 0;
    let vovArticlesExcluded = 0;

    const resolvedVovPath = vov4CorpusPath ? resolveVov4CorpusFile(vov4CorpusPath) : '';
    if (resolvedVovPath && fs.existsSync(resolvedVovPath)) {
        forEachVov4ArticleSync(resolvedVovPath, (art) => {
            const cat = normalizeNfc(art?.category || '');
            if (EXCLUDED_MULTIMEDIA_CATS.has(cat)) {
                vovArticlesExcluded += 1;
                return;
            }
            vovArticlesIncluded += 1;
            const sents = Array.isArray(art?.sentences) ? art.sentences : [];
            for (const rawSent of sents) {
                const sent = normalizeNfc(rawSent)
                    .replace(/^VOV4?\.\s*Xơ\s*Đăng\s*[-–—:]\s{0,}/i, '')
                    .trim();
                if (!sent) continue;
                for (const tok of tokenizePreservingGlottal(sent)) {
                    tokenCounts.set(tok, (tokenCounts.get(tok) || 0) + 1);
                }
            }
        });
    }

    const candidates = [];
    for (const [tok, freq] of tokenCounts.entries()) {
        if (freq < 3) continue;
        if (shouldSkipVovToken(tok)) continue;
        if (isKnownInStandalone(tok, lex.standaloneKeys)) continue;
        candidates.push({ tok, freq });
    }

    const phoneticLinks = [];
    for (const { tok, freq } of candidates) {
        const sk = expandPhoneticSkeleton(tok);
        if (!sk.primary || sk.primary.length < 2) continue;
        const parts = splitPrefixAndStem(tok, sk.primary);

        const exactVxd = (lex.vxdBySkeleton.get(sk.primary) || [])[0]
            || (sk.dialect ? (lex.vxdBySkeleton.get(sk.dialect) || [])[0] : undefined);

        const exactSealang = (sealang.bySkeleton.get(sk.primary) || [])[0]
            || (sk.dialect ? (sealang.bySkeleton.get(sk.dialect) || [])[0] : undefined);

        if (exactVxd) {
            phoneticLinks.push({
                vovForm: tok,
                vovFreq: freq,
                matchedVxdVi: exactVxd.vi,
                matchedVxdXd: exactVxd.xd,
                matchedVxdPage: exactVxd.page,
                matchedSealangIpa: exactSealang ? exactSealang.ipa : '',
                matchedSealangEn: exactSealang ? exactSealang.en : '',
                matchType: 'EXACT_SKELETON',
                confidence: 'HIGH'
            });
            continue;
        }

        let nearVxd = null;
        let nearIsCoda = false;
        const minStemLen = parts.prefix ? 2 : 3;
        if (parts.stem.length >= minStemLen) {
            let bestRank = -1;
            const pool = lex.vxdByPrefix.get(parts.prefix) || [];
            const firstChar = parts.stem[0];
            const lastChar = parts.stem.slice(-1);
            for (const cand of pool) {
                if (cand.stem.length < minStemLen) continue;
                const dist = levenshtein(parts.stem, cand.stem);
                if (dist <= 1) {
                    const rank = ((1 - dist) * 100)
                        + ((cand.stem.endsWith(parts.stem) || parts.stem.endsWith(cand.stem)) ? 15 : 0)
                        + (cand.stem[0] === firstChar ? 10 : 0)
                        + (cand.stem.length === parts.stem.length ? 4 : 0)
                        + (cand.stem.slice(-1) === lastChar ? 2 : 0);
                    if (rank > bestRank) {
                        bestRank = rank;
                        nearVxd = cand;
                    }
                }
            }
            if (!nearVxd && parts.stem.length >= 3) {
                for (const ck of buildCodaEquivalenceKeys(parts.stem)) {
                    const hit = (lex.vxdByCodaKey.get(`${parts.prefix}|${ck}`) || [])[0];
                    if (hit) {
                        nearVxd = hit;
                        nearIsCoda = true;
                        break;
                    }
                }
            }
        }

        if (nearVxd) {
            const sealangNear = exactSealang || (nearVxd.primarySk ? (sealang.bySkeleton.get(nearVxd.primarySk) || [])[0] : undefined);
            phoneticLinks.push({
                vovForm: tok,
                vovFreq: freq,
                matchedVxdVi: nearVxd.vi,
                matchedVxdXd: nearVxd.xd,
                matchedVxdPage: nearVxd.page,
                matchedSealangIpa: sealangNear ? sealangNear.ipa : '',
                matchedSealangEn: sealangNear ? sealangNear.en : '',
                matchType: 'PHONETIC_NEAR_1',
                confidence: (nearIsCoda || parts.stem.length >= 5) ? 'HIGH' : 'MEDIUM'
            });
            continue;
        }

        if (exactSealang) {
            phoneticLinks.push({
                vovForm: tok,
                vovFreq: freq,
                matchedVxdVi: '',
                matchedVxdXd: '',
                matchedVxdPage: '',
                matchedSealangIpa: exactSealang.ipa,
                matchedSealangEn: exactSealang.en,
                matchType: 'SEALANG_IPA',
                confidence: 'HIGH'
            });
            continue;
        }

        let nearSealang = null;
        if (parts.stem.length >= 4) {
            for (const ck of buildCodaEquivalenceKeys(parts.stem)) {
                const hit = (sealang.byCodaKey.get(`${parts.prefix}|${ck}`) || [])[0];
                if (hit) {
                    nearSealang = hit;
                    break;
                }
            }
            if (!nearSealang) {
                const pool = sealang.byPrefix.get(parts.prefix) || [];
                for (const cand of pool) {
                    if (cand.stem.length < 4) continue;
                    if (levenshtein(parts.stem, cand.stem) <= 1) {
                        nearSealang = cand;
                        break;
                    }
                }
            }
        }

        if (nearSealang) {
            phoneticLinks.push({
                vovForm: tok,
                vovFreq: freq,
                matchedVxdVi: '',
                matchedVxdXd: '',
                matchedVxdPage: '',
                matchedSealangIpa: nearSealang.ipa,
                matchedSealangEn: nearSealang.en,
                matchType: 'SEALANG_IPA',
                confidence: 'MEDIUM'
            });
        }
    }

    phoneticLinks.sort((a, b) => {
        if (a.confidence !== b.confidence) return a.confidence === 'HIGH' ? -1 : 1;
        if (b.vovFreq !== a.vovFreq) return b.vovFreq - a.vovFreq;
        return a.vovForm.localeCompare(b.vovForm, 'vi');
    });

    return {
        vovArticlesIncluded,
        vovArticlesExcluded,
        vovCandidateTokensCount: candidates.length,
        phoneticLinks
    };
}

function isCorroboratedByLexOrSealang(xdWord, viWord, lex, sealang) {
    const sk = expandPhoneticSkeleton(xdWord);
    const vxdHits = [
        ...(lex.vxdBySkeleton.get(sk.primary) || []),
        ...(sk.dialect ? (lex.vxdBySkeleton.get(sk.dialect) || []) : [])
    ];
    for (const h of vxdHits) {
        if (h.viWords.has(viWord)) return true;
    }
    const parts = splitPrefixAndStem(xdWord, sk.primary);
    for (const ck of buildCodaEquivalenceKeys(parts.stem)) {
        for (const h of lex.vxdByCodaKey.get(`${parts.prefix}|${ck}`) || []) {
            if (h.viWords.has(viWord)) return true;
        }
    }
    if ((sealang.bySkeleton.get(sk.primary) || []).length > 0) return true;
    return false;
}

function runSentenceWordInduction(kcRows, lex, sealang) {
    const clausePairs = [];
    for (let i = 1; i < kcRows.length; i += 1) {
        const xdRaw = normalizeNfc(kcRows[i][1] || '');
        const viRaw = normalizeNfc(kcRows[i][2] || '');
        const citation = normalizeNfc(kcRows[i][6] || '');
        if (!xdRaw || !viRaw) continue;
        const xdParts = xdRaw.split('|').map((s) => s.trim()).filter(Boolean);
        const viParts = viRaw.split('|').map((s) => s.trim()).filter(Boolean);
        if (xdParts.length > 1 && xdParts.length === viParts.length) {
            for (let j = 0; j < xdParts.length; j += 1) {
                clausePairs.push({ xd: xdParts[j], vi: viParts[j], citation });
            }
        } else {
            clausePairs.push({ xd: xdRaw, vi: viRaw, citation });
        }
    }

    const xdFreq = new Map();
    const viFreq = new Map();
    const pairStats = new Map();

    for (const pair of clausePairs) {
        const xToks = tokenizePreservingGlottal(pair.xd).filter((t) => t.length >= 2 && !/^\d+$/.test(t));
        const vToks = tokenizeVietnameseWords(pair.vi).filter((t) => t.length >= 2);
        if (xToks.length === 0 || vToks.length === 0) continue;

        const missingX = new Set();
        const explainedVi = new Set();

        for (const xt of xToks) {
            const vars = normalizeXoDangVariants(xt);
            if (isKnownInStandalone(xt, lex.standaloneKeys)) {
                const mapped = lex.xdToViKnown.get(vars.dialectUnified)
                    || lex.xdToViKnown.get(vars.orthographyUnified)
                    || lex.xdToViKnown.get(vars.exact);
                if (mapped) {
                    for (const mw of mapped) explainedVi.add(mw);
                }
            } else {
                missingX.add(vars.exact || xt);
            }
        }

        if (missingX.size === 0) continue;

        const uniqV = new Set(vToks);
        for (const xt of missingX) xdFreq.set(xt, (xdFreq.get(xt) || 0) + 1);
        for (const vt of uniqV) viFreq.set(vt, (viFreq.get(vt) || 0) + 1);

        const residualV = [...uniqV].filter((vt) => !explainedVi.has(vt));
        const targetV = residualV.length > 0 ? residualV : [...uniqV];
        const residualSet = new Set(residualV);
        const isOneToOne = missingX.size === 1 && residualV.length === 1;

        for (const xt of missingX) {
            for (const vt of targetV) {
                const key = `${xt}|||${vt}`;
                let st = pairStats.get(key);
                if (!st) {
                    st = {
                        xdWord: xt,
                        viWord: vt,
                        coOcc: 0,
                        residualCoOcc: 0,
                        exactOneToOne: 0,
                        citations: []
                    };
                    pairStats.set(key, st);
                }
                st.coOcc += 1;
                if (residualSet.has(vt)) st.residualCoOcc += 1;
                if (isOneToOne) st.exactOneToOne += 1;
                if (st.citations.length < 3) {
                    st.citations.push({ xd: pair.xd, vi: pair.vi, citation: pair.citation });
                }
            }
        }
    }

    const totalClauses = Math.max(1, clausePairs.length);
    const bestByXd = new Map();

    for (const st of pairStats.values()) {
        if (st.xdWord === st.viWord) continue;
        const fx = xdFreq.get(st.xdWord) || 0;
        const fv = viFreq.get(st.viWord) || 0;
        if (fx < 2) continue;

        const corroborated = isCorroboratedByLexOrSealang(st.xdWord, st.viWord, lex, sealang);
        const passesCoOcc = st.coOcc >= 2;
        const passesOneToOne = st.exactOneToOne >= 1 && corroborated;
        if (!passesCoOcc && !passesOneToOne) continue;

        const dice = (2 * st.coOcc) / (fx + fv);
        const pmi = Math.log2((st.coOcc * totalClauses) / (fx * fv));

        const minDice = fv > 200 ? 0.20 : 0.18;
        const strongCoOcc = st.coOcc >= 2 && dice >= minDice && pmi >= 3.0;
        const strongResidual = st.exactOneToOne >= 2 && dice >= minDice && pmi >= 3.0;
        if (!strongCoOcc && !strongResidual && !passesOneToOne) continue;

        const score = (dice * 5)
            + (Math.min(pmi, 12) * 0.25)
            + ((st.residualCoOcc / Math.max(fx, fv)) * 1.5)
            + (Math.min(st.exactOneToOne, 5) * 0.25)
            + (corroborated ? 0.9 : 0);

        const prev = bestByXd.get(st.xdWord);
        if (!prev || score > prev.score) {
            const isHigh = (st.coOcc >= 3 && dice >= 0.35)
                || st.exactOneToOne >= 2
                || (corroborated && st.coOcc >= 2)
                || passesOneToOne;

            bestByXd.set(st.xdWord, {
                xdWord: st.xdWord,
                inducedVi: st.viWord,
                coOccurrence: st.coOcc,
                sentFreq: fx,
                diceScore: Number(dice.toFixed(4)),
                pmiScore: Number(pmi.toFixed(3)),
                confidence: isHigh ? 'HIGH' : 'MEDIUM',
                citations: st.citations,
                score
            });
        }
    }

    const sentenceInducedWords = [...bestByXd.values()]
        .sort((a, b) => {
            if (a.confidence !== b.confidence) return a.confidence === 'HIGH' ? -1 : 1;
            if (b.coOccurrence !== a.coOccurrence) return b.coOccurrence - a.coOccurrence;
            return b.diceScore - a.diceScore;
        })
        .map(({ score: _drop, ...entry }) => entry);

    return {
        khoCauPairsProcessed: clausePairs.length,
        sentenceInducedWords
    };
}

function runCompoundMorphemeInduction(tvRows, lex) {
    const xdToCompounds = new Map();
    const seenCompoundPairs = new Set();
    let compoundRowsScanned = 0;

    for (let i = 1; i < tvRows.length; i += 1) {
        const vi = normalizeNfc(tvRows[i][1] || '');
        const xd = normalizeNfc(tvRows[i][2] || '');
        if (!vi || !xd) continue;

        const cleanXd = stripParentheticalNotes(xd);
        const multiTokenParts = cleanXd
            .split(/[\/,;]+/)
            .map((p) => tokenizePreservingGlottal(p))
            .filter((toks) => toks.length >= 2);

        if (multiTokenParts.length === 0) continue;

        const dedupeKey = `${normalizeLookupKey(vi)}|||${normalizeXoDangVariants(cleanXd).exact}`;
        if (seenCompoundPairs.has(dedupeKey)) continue;
        seenCompoundPairs.add(dedupeKey);

        compoundRowsScanned += 1;

        const viTokens = [...new Set(
            tokenizeVietnameseWords(vi).filter((w) => w.length >= 2 && !COMPOUND_VI_STOP_WORDS.has(w))
        )];
        if (viTokens.length === 0) continue;

        const unknownTokensInRow = new Set();
        const knownViInRow = new Set();
        for (const toks of multiTokenParts) {
            for (const tok of toks) {
                if (tok.length < 2 || /^\d+$/.test(tok)) continue;
                if (isKnownInStandalone(tok, lex.standaloneKeys)) {
                    const vars = normalizeXoDangVariants(tok);
                    const mapped = lex.xdToViKnown.get(vars.dialectUnified)
                        || lex.xdToViKnown.get(vars.orthographyUnified)
                        || lex.xdToViKnown.get(vars.exact);
                    if (mapped) {
                        for (const mw of mapped) knownViInRow.add(mw);
                    }
                } else {
                    const vars = normalizeXoDangVariants(tok);
                    unknownTokensInRow.add(vars.exact || tok);
                }
            }
        }

        for (const xt of unknownTokensInRow) {
            let list = xdToCompounds.get(xt);
            if (!list) {
                list = [];
                xdToCompounds.set(xt, list);
            }
            list.push({ xd, vi, viTokens, knownViInRow });
        }
    }

    const compoundMorphemeHints = [];
    for (const [xdWord, comps] of xdToCompounds.entries()) {
        if (comps.length < 3) continue;
        const viCounts = new Map();
        const unexplainedCounts = new Map();
        for (const c of comps) {
            for (const vw of c.viTokens) {
                viCounts.set(vw, (viCounts.get(vw) || 0) + 1);
                if (!c.knownViInRow.has(vw)) {
                    unexplainedCounts.set(vw, (unexplainedCounts.get(vw) || 0) + 1);
                }
            }
        }

        let bestVi = '';
        let bestCount = 0;
        let bestUnexplained = -1;
        let bestGlobalFreq = Infinity;

        for (const [vw, cnt] of viCounts.entries()) {
            const unexp = unexplainedCounts.get(vw) || 0;
            const gFreq = lex.globalViHeadwordFreq.get(vw) || 0;
            const isBetter = cnt > bestCount
                || (cnt === bestCount && unexp > bestUnexplained)
                || (cnt === bestCount && unexp === bestUnexplained && gFreq < bestGlobalFreq);
            if (isBetter) {
                bestVi = vw;
                bestCount = cnt;
                bestUnexplained = unexp;
                bestGlobalFreq = gFreq;
            }
        }

        const shareRatio = bestCount / comps.length;
        if (shareRatio >= 0.6 && bestCount >= 2 && bestVi) {
            compoundMorphemeHints.push({
                xdWord,
                compoundCount: comps.length,
                dominantViMorpheme: bestVi,
                shareRatio: Number(shareRatio.toFixed(4)),
                sampleCompounds: comps.slice(0, 5).map((c) => ({ xd: c.xd, vi: c.vi }))
            });
        }
    }

    compoundMorphemeHints.sort((a, b) => {
        const sa = a.compoundCount * a.shareRatio;
        const sb = b.compoundCount * b.shareRatio;
        if (sb !== sa) return sb - sa;
        return a.xdWord.localeCompare(b.xdWord, 'vi');
    });

    return {
        compoundRowsScanned,
        compoundMorphemeHints
    };
}

export function runInternalWordAlignment(customOptions = {}) {
    const cacheDir = customOptions.cacheDir || DEFAULT_CACHE_DIR;
    const mergedXlsxPath = customOptions.mergedXlsxPath || DEFAULT_MERGED_XLSX;
    const vxd2008Path = customOptions.vxd2008Path || DEFAULT_VXD_XLSX;
    const vov4CorpusPath = customOptions.vov4CorpusPath
        ? resolveVov4CorpusFile(customOptions.vov4CorpusPath)
        : resolveVov4CorpusFile(cacheDir);
    const sealangPath = customOptions.sealangPath || path.join(cacheDir, 'sealang_sedang.tsv');
    const outputPath = customOptions.outputPath || path.join(cacheDir, 'extracted', 'internal_aligned_words.json');

    const mergedWb = readXlsxWorkbook(mergedXlsxPath);
    const tvRows = mergedWb.sheets.get('Tu_Vung_Viet_Xo_Dang') || [];
    const kcRows = mergedWb.sheets.get('Kho_Cau_Mau_Song_Ngu') || [];
    const vxdWb = readXlsxWorkbook(vxd2008Path);
    const vxdRows = vxdWb.sheets.get('Tu_Dien_Chi_Tiet') || [];

    const lex = buildKnownLexiconStructures(tvRows, vxdRows);
    const sealang = loadSealangEntries(sealangPath);

    const vovRes = runVovPhoneticLinker(vov4CorpusPath, lex, sealang);
    const sentRes = runSentenceWordInduction(kcRows, lex, sealang);
    const compRes = runCompoundMorphemeInduction(tvRows, lex);

    const phoneticLinksByType = { EXACT_SKELETON: 0, PHONETIC_NEAR_1: 0, SEALANG_IPA: 0 };
    const phoneticLinksByConfidence = { HIGH: 0, MEDIUM: 0 };
    for (const item of vovRes.phoneticLinks) {
        phoneticLinksByType[item.matchType] += 1;
        phoneticLinksByConfidence[item.confidence] += 1;
    }

    const sentenceInducedByConfidence = { HIGH: 0, MEDIUM: 0 };
    for (const item of sentRes.sentenceInducedWords) {
        sentenceInducedByConfidence[item.confidence] += 1;
    }

    const payload = {
        generatedAt: new Date().toISOString(),
        stats: {
            vovArticlesIncluded: vovRes.vovArticlesIncluded,
            vovArticlesExcluded: vovRes.vovArticlesExcluded,
            vovCandidateTokensCount: vovRes.vovCandidateTokensCount,
            phoneticLinksCount: vovRes.phoneticLinks.length,
            phoneticLinksByType,
            phoneticLinksByConfidence,
            khoCauPairsProcessed: sentRes.khoCauPairsProcessed,
            sentenceInducedWordsCount: sentRes.sentenceInducedWords.length,
            sentenceInducedByConfidence,
            compoundRowsScanned: compRes.compoundRowsScanned,
            compoundMorphemeHintsCount: compRes.compoundMorphemeHints.length
        },
        phoneticLinks: vovRes.phoneticLinks,
        sentenceInducedWords: sentRes.sentenceInducedWords,
        compoundMorphemeHints: compRes.compoundMorphemeHints
    };

    const jsonText = `${JSON.stringify(payload, null, 2).normalize('NFC')}\n`;
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, jsonText, 'utf8');

    return {
        outputPath,
        ...payload
    };
}

function parseCliArgs(argv) {
    const opts = {};
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--cache-dir' && argv[i + 1]) {
            opts.cacheDir = path.resolve(argv[i + 1]);
            i += 1;
        } else if (arg === '--out' && argv[i + 1]) {
            opts.outputPath = path.resolve(argv[i + 1]);
            i += 1;
        } else if (arg === '--merged-xlsx' && argv[i + 1]) {
            opts.mergedXlsxPath = path.resolve(argv[i + 1]);
            i += 1;
        } else if (arg === '--vxd-xlsx' && argv[i + 1]) {
            opts.vxd2008Path = path.resolve(argv[i + 1]);
            i += 1;
        }
    }
    return opts;
}

const isDirectCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectCli) {
    const cliOpts = parseCliArgs(process.argv.slice(2));
    const res = runInternalWordAlignment(cliOpts);
    console.log(JSON.stringify({
        ok: true,
        outputPath: res.outputPath,
        stats: res.stats
    }, null, 2));
}
