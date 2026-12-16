import fs from 'node:fs';
import {
    normalizeLookupKey,
    normalizeNfc,
    normalizeXoDangVariants,
    stripParentheticalNotes,
    stripToSkeleton,
    tokenizeXoDang
} from '../dictionary-audit/normalizer.mjs';
import { forEachVov4ArticleSync, resolveVov4CorpusFile } from '../dictionary-audit/corpus-reader.mjs';

const ALLOWED_SUBGROUPS = /^(?:tơ\s*đrá|todrah|ca\s*dong|kayong|kơtua|mơ\s*nâm|monom)/i;
const EXCLUDED_EXTERNAL_LANGUAGES = /\b(?:hre|hal|halang|rengao|ren|jeh|cua|hadang|bahnar|jrai)\b/i;

const XD_MORPH_OR_DIACRITIC_RE = /(?:ơ̆|ơ|ư̆|ê̆|ô̆|ă|ŏ|ĕ|ĭ|ŭ|ƀ|kơ|tơ|pơ|mơ|rơ|hơ|lơ|hl|hm|hn|hng|hnh|hơ'|'b|'d|'m|'n|châ|túa|mâu|hiăng|xiâm|pêi|hriâm|pơlê|tơdroăng|kơnôm|laga|rêm|drêng|klêi|krâ|rơpŏng|tơnêi|tơmeăm|bêng|yăo|koăng|kêi)/i;
const PROPER_OR_NOISE_VI_RE = /^(?:việt|nam|đắk|lắk|gia|lai|lâm|đồng|khánh|hòa|quy|nhơn|ngọc|phú|tấn|cận|minh|tô|tập|festival|ratanakiri|josé|iii|tháng|năm|tỉnh|xã|động văn|trần văn|người khuyết|hnong|dakto|tum|việt nam)$/i;
const BOUND_OR_PARTIAL_VI_RE = /^(?:biên|cẩn|khe|ràng|rông|ngợi|trì|ti|viên|nguyện|cô giáo|dân phố|dự án|cồng chiêng|tỷ đồng|cau|mãi|mai|cửa|cuối|lớp|như|bóng|tiền)$/i;
const FUNCTION_OR_NAME_COLLISION_XD = new Set(['tau', 'kon', 'nam', 'viet', 'kơ', 'pú', 'hriam', 'nhóng', "kơ'băn", 'đô', 'tơvê', 'sầu', 'riêng', 'tày']);

const SENTENCE_GRAMMAR_TAGS = [
    ['Câu phức / Liên từ', /(?:^|[^\p{L}])(?:ôh\s+t[aá]\s+xê|rế\b[^.!?]*\brế|hlối\b[^.!?]*\bhlối|laga|kơnôm|me\s+lua|melua|méluâ|tâng|tang|x[uú]a)(?:$|[^\p{L}])/iu],
    ['Nghi vấn', /(?:^|[^\p{L}])(?:a\s+hôm|hôm|a\s+hài|kơbố|ki\s+kl[aâ]i|k[i]?l[aâ]i|u\s+l[aâ]i|to\s+l[aâ]i|ti\s+l[aâ]i|la\s+l[aâ]i)(?:$|[^\p{L}])|\?/iu],
    ['Phủ định / Cấm đoán', /(?:^|[^\p{L}])(?:ôh\s+t[aái]|ôh\s+tu|t[aá]\s+hài|ti\s+hai|ma\s+ta|p[ôo][iu]\s+t[aá])(?:$|[^\p{L}])/iu],
    ['Bị động / Kết quả', /(?:^|[^\p{L}])(?:tro|châ|cha)(?:$|[^\p{L}])/iu],
    ['Tương hỗ / Phản thân', /(?:^|[^\p{L}])(?:dêi\s+(?:rơ)?pó|x[eê]h|dêi)(?:$|[^\p{L}])/iu],
    ['Đại từ 3 số / Gộp-Trừ', /(?:^|[^\p{L}])(?:má|pá|ngin|ngiên|ngian|pin|piên|pian|préi|prếi|pó)(?:$|[^\p{L}])/iu],
    ['Thì-Thể (TAM)', /(?:^|[^\p{L}])(?:hiáng|híêng|hiăng|hiă|dế|neố|nếu|nếo|klei|klêi|kô)(?:$|[^\p{L}])/iu]
];

const SOURCE_RANK = {
    VXD2008: 1,
    SED1976_DIALECT: 2,
    QD748_KONTUM_2023: 2,
    SED1976: 2,
    CHINH_DIU_2017: 2,
    SMITH1969_AFFIX: 3,
    SMITH1976_PRONOUNS: 3,
    TUDIEN_APP: 4,
    TUDIEN_DATACU: 5,
    TUDIEN_COPYSHEET1: 6,
    WIKTIONARY_SED: 7,
    SENTENCE_INDUCTION: 8,
    VOV4_PARALLEL: 9
};

function fixCaron(text) {
    return normalizeNfc(text)
        .replace(/ě/g, 'ĕ')
        .replace(/ǒ/g, 'ŏ')
        .replace(/ǎ/g, 'ă')
        .replace(/ǐ/g, 'ĭ')
        .replace(/ǔ/g, 'ŭ')
        .normalize('NFC');
}

function ipaToSkeleton(ipa) {
    return String(ipa ?? '')
        .normalize('NFC')
        .toLowerCase()
        .replace(/[.¹²³⁴⁵⁶⁷⁸⁹⁰\s]+/g, ' ')
        .replace(/tɕ|tʃ|c/g, 'ch')
        .replace(/dʑ|ɟ/g, 'j')
        .replace(/ɲ/g, 'nh')
        .replace(/ŋ/g, 'ng')
        .replace(/ʔ([bd])/g, '$1')
        .replace(/ʔ/g, '')
        .replace(/kʰ/g, 'kh')
        .replace(/pʰ/g, 'ph')
        .replace(/tʰ/g, 'th')
        .replace(/ʰ/g, 'h')
        .replace(/[əɘɜɔɒ]/g, 'o')
        .replace(/[ɛæ]/g, 'e')
        .replace(/[ɨɯʊ]/g, 'u')
        .replace(/[ɪ]/g, 'i')
        .replace(/[ɐɑ]/g, 'a')
        .replace(/ɡ/g, 'g')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function buildVovTokenIndex(vov4CorpusPath) {
    const byExact = new Map();
    const byUnified = new Map();
    const resolvedCorpusPath = vov4CorpusPath ? resolveVov4CorpusFile(vov4CorpusPath) : '';
    if (!resolvedCorpusPath || !fs.existsSync(resolvedCorpusPath)) return { byExact, byUnified };
    const excludedMultimedia = new Set([
        'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
        'video-clip-hodrue-xuang-video-clip-ca-nhac',
        'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
    ]);
    forEachVov4ArticleSync(resolvedCorpusPath, (art) => {
        if (excludedMultimedia.has(normalizeNfc(art?.category || ''))) return;
        for (const s of art.sentences || []) {
            for (const tok of tokenizeXoDang(s)) {
                const vars = normalizeXoDangVariants(tok);
                if (vars.exact) byExact.set(vars.exact, (byExact.get(vars.exact) || 0) + 1);
                if (vars.orthographyUnified) byUnified.set(vars.orthographyUnified, (byUnified.get(vars.orthographyUnified) || 0) + 1);
                if (vars.dialectUnified && vars.dialectUnified !== vars.orthographyUnified) {
                    byUnified.set(vars.dialectUnified, (byUnified.get(vars.dialectUnified) || 0) + 1);
                }
            }
        }
    });
    return { byExact, byUnified };
}

function getPhraseVovFreq(xdRaw, vovIndex) {
    const clean = stripParentheticalNotes(xdRaw).split(/[\/;,]/)[0] || '';
    const toks = tokenizeXoDang(clean).filter((t) => !/^\d+$/.test(t));
    if (toks.length === 0) return 0;
    let minFreq = Infinity;
    for (const t of toks) {
        const vars = normalizeXoDangVariants(t);
        const f = vovIndex.byExact.get(vars.exact)
            || vovIndex.byUnified.get(vars.orthographyUnified)
            || vovIndex.byUnified.get(vars.dialectUnified)
            || 0;
        if (f < minFreq) minFreq = f;
    }
    return minFreq === Infinity ? 0 : minFreq;
}

function tagSentenceGrammar(xd, manualTag) {
    const tags = new Set();
    if (manualTag) tags.add(manualTag);
    const cleanLow = fixCaron(xd).replace(/[’‘`]/g, "'").toLowerCase();
    for (const [label, re] of SENTENCE_GRAMMAR_TAGS) {
        if (re.test(cleanLow)) tags.add(label);
    }
    return [...tags];
}

function computeIndependentClusterCount(clustersSet, vovFreq) {
    const effective = new Set(clustersSet);
    if (vovFreq >= 2) effective.add('VOV4');
    if (effective.has('VXD2008') && effective.has('APP_COPYSHEET1')) {
        effective.delete('APP_COPYSHEET1');
    }
    return effective.size;
}

function normalizeAsciiFold(s) {
    return String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase();
}

function countTitleSpecificAnchors(ap) {
    const xdN = normalizeAsciiFold(ap?.xdTitle);
    const viN = normalizeAsciiFold(ap?.viTitle);
    let hits = 0;
    for (const a of ap?.matchedAnchors || []) {
        const idx = String(a).indexOf(':');
        if (idx < 0) continue;
        const kind = a.slice(0, idx);
        const val = a.slice(idx + 1);
        if (kind === 'loc' || !val || val === '2025' || val === '2026' || val === '2027' || val === '1' || val === '2') continue;
        if (xdN.includes(val) && viN.includes(val)) hits += 1;
    }
    return hits;
}

function isCleanPhraseViHint(viText, xdPhrase) {
    const t = normalizeNfc(viText).trim();
    if (t.length < 3) return false;
    if (/^(?:tịch|cốt|dân|lệch|tộc|cẩm|tính|triển|sống|ngân|tỷ|nhơn|lai|lắk|nước tô|tộc thiểu|đồng bào dân|phường quy|tỉnh đắk|tỉnh gia|tỉnh lâm|tỉnh bình|tổng bí|m nông|tịch quốc|tịch nước)$/i.test(t)) return false;
    if (/^(?:tịch|cốt|tộc|lệch|tính)\s/i.test(t)) return false;
    const xdFold = normalizeAsciiFold(xdPhrase);
    const checks = [
        [/^việt nam$/i, 'viet nam'],
        [/^tô lâm$/i, 'to lam'],
        [/^đắk lắk$/i, 'dak lak'],
        [/^gia lai$/i, 'gia lai'],
        [/^lâm đồng$/i, 'lam dong']
    ];
    for (const [re, token] of checks) {
        if (re.test(t) && !xdFold.includes(token)) return false;
    }
    return true;
}

function isSafePromotedVovWord(item) {
    if (!item || !item.xdWord || !item.inducedVi) return false;
    const xd = fixCaron(item.xdWord).toLowerCase();
    const vi = normalizeNfc(item.inducedVi).toLowerCase();
    if (xd.length < 3 || /\d|-/.test(xd)) return false;
    if (FUNCTION_OR_NAME_COLLISION_XD.has(xd)) return false;
    if (!XD_MORPH_OR_DIACRITIC_RE.test(xd)) return false;
    if (PROPER_OR_NOISE_VI_RE.test(vi) || BOUND_OR_PARTIAL_VI_RE.test(vi) || vi.length < 2) return false;
    const skXd = stripToSkeleton(xd);
    const skVi = stripToSkeleton(vi);
    if (skXd && skXd === skVi) return false;
    return Number(item.matchedArticles || 0) >= 5 && Number(item.score || 0) >= 0.6;
}

function isSafePromotedSentenceWord(item) {
    if (!item || !item.xdWord || !item.inducedVi) return false;
    const xd = fixCaron(item.xdWord).toLowerCase();
    const vi = normalizeNfc(item.inducedVi).toLowerCase();
    if (item.confidence !== 'HIGH') return false;
    if (xd.length < 2 || /\d/.test(xd)) return false;
    if (FUNCTION_OR_NAME_COLLISION_XD.has(xd)) return false;
    if (PROPER_OR_NOISE_VI_RE.test(vi) || BOUND_OR_PARTIAL_VI_RE.test(vi) || vi.length < 2) return false;
    const skXd = stripToSkeleton(xd);
    const skVi = stripToSkeleton(vi);
    if (skXd && skXd === skVi) return false;
    if (!XD_MORPH_OR_DIACRITIC_RE.test(xd) && Number(item.diceScore || 0) < 0.5) return false;
    return Number(item.coOccurrence || 0) >= 4 && Number(item.diceScore || 0) >= 0.43;
}

export function mergeAllXoDangCorpora(options) {
    const {
        bundle,
        vov4Mining,
        academicPdfData = {},
        internalAligned = {},
        vovParallelAligned = {},
        vov4Kwic = {},
        vov4CorpusPath
    } = options;
    const vovIndex = buildVovTokenIndex(vov4CorpusPath);

    const verifiedVovPairIds = new Set();
    for (const ap of vovParallelAligned.matchedArticlePairs || []) {
        const tHits = countTitleSpecificAnchors(ap);
        const s = Number(ap.score || 0);
        const lex = Number(ap.seedLexicalScore || 0);
        const dd = ap.dateDiffDays === null || ap.dateDiffDays === undefined ? null : Number(ap.dateDiffDays);
        const ok = (s >= 22 && (tHits >= 1 || (Number(ap.alignedSentenceCount || 0) >= 4 && lex >= 0.35)))
            || (s >= 17 && tHits >= 2)
            || (s >= 17 && tHits >= 1 && lex >= 0.42 && dd !== null && dd <= 7);
        if (ok) verifiedVovPairIds.add(`${ap.xdArticleId}|${ap.viArticleId}`);
    }

    const strictParallelSentences = (vovParallelAligned.alignedSentences || [])
        .filter((s) => s && s.xd && s.vi && verifiedVovPairIds.has(`${s.xdArticleId}|${s.viArticleId}`) && (
            s.type === 'title'
            || (Number(s.score || 0) >= 5.5 && Number(s.lengthRatio || 0) >= 0.68 && Number(s.lengthRatio || 0) <= 1.45)
        ))
        .map((s) => ({
            xd: fixCaron(s.xd),
            vi: normalizeNfc(s.vi),
            en: '',
            sourceId: 'VOV4_PARALLEL',
            citation: `VOV4 ${s.xdArticleId || ''} ↔ VOV ${s.viArticleId || ''} (${s.xdUrl || ''})`,
            trustTier: 'B',
            dialectTag: s.type === 'title' ? 'Báo chí VOV4↔VOV (Tiêu đề)' : 'Báo chí VOV4↔VOV (Thân bài)',
            topicOrUnit: s.type === 'title' ? 'Tiêu đề song ngữ VOV' : 'Câu song ngữ VOV',
            wasRestoredFromVxd: false
        }));

    const extraPdfVocab = [];
    for (const s of academicPdfData.bilingualSentences || []) {
        const viStr = normalizeNfc(s.vi || '');
        const xdStr = fixCaron(s.xd || '');
        if (viStr.includes(':') && xdStr && !/[.?!]/.test(xdStr) && xdStr.split(/\s+/).length <= 3) {
            const glossPart = normalizeNfc(viStr.slice(viStr.indexOf(':') + 1)).replace(/\([^)]*\)/g, '').trim();
            if (glossPart) {
                extraPdfVocab.push({
                    vi: glossPart,
                    xdRaw: xdStr,
                    xdNormalized: normalizeXoDangVariants(xdStr).dialectUnified,
                    phonetic: '',
                    exVi: '',
                    exXd: '',
                    topic: s.grammarTag || 'Từ hỏi / Ngữ pháp',
                    sourceId: s.sourceId || 'CHINH_DIU_2017',
                    sourceDetail: `${s.sourceId || 'CHINH_DIU_2017'} ${s.page || ''}`.trim(),
                    trustTier: 'A',
                    dialectTag: 'Kon Tum (Chinh & Dịu 2017)',
                    clusterId: 'QD748_CHINHDIU',
                    wasRestoredFromVxd: false
                });
            }
        }
    }

    const vxdBySkeleton = new Map();
    const sortedCandidates = [...bundle.bilingualEntries, ...extraPdfVocab].sort(
        (a, b) => (SOURCE_RANK[a.sourceId] || 99) - (SOURCE_RANK[b.sourceId] || 99)
    );

    const mergedVocabMap = new Map();
    const existingSingleXdKeys = new Set();
    let restoredVocabCount = 0;

    for (const cand of sortedCandidates) {
        const viClean = normalizeNfc(cand.vi);
        const xdClean = fixCaron(cand.xdRaw);
        if (!viClean || !xdClean) continue;
        if (/(?:\.\.\.|…)$/.test(xdClean)) continue;

        const viKey = normalizeLookupKey(viClean) || viClean.toLowerCase();
        const xdVars = normalizeXoDangVariants(stripParentheticalNotes(xdClean));
        const xdKey = xdVars.dialectUnified || xdVars.skeleton || xdVars.exact;
        if (!xdKey) continue;

        if (!xdKey.includes(' ')) {
            existingSingleXdKeys.add(xdKey);
            if (xdVars.exact) existingSingleXdKeys.add(xdVars.exact);
        }

        if (cand.sourceId === 'VXD2008' && xdVars.skeleton) {
            let list = vxdBySkeleton.get(xdVars.skeleton);
            if (!list) {
                list = [];
                vxdBySkeleton.set(xdVars.skeleton, list);
            }
            if (list.length < 3 && !list.includes(viClean)) list.push(viClean);
        }

        const dedupeKey = `${viKey}|||${xdKey}`;
        let group = mergedVocabMap.get(dedupeKey);
        if (!group) {
            group = {
                vi: viClean,
                xdPrimary: xdClean,
                xdDakToVxd: '',
                xdTmrVov: '',
                phonetic: cand.phonetic || '',
                exVi: cand.exVi || '',
                exXd: cand.exXd || '',
                topic: cand.topic || '',
                sources: new Set(),
                clusters: new Set(),
                notes: new Set(),
                wasRestored: false,
                hasTierA: false,
                forcedStatus: ''
            };
            mergedVocabMap.set(dedupeKey, group);
        }

        group.sources.add(cand.sourceId);
        group.clusters.add(cand.clusterId);
        if (cand.trustTier === 'A') group.hasTierA = true;
        if (cand.sourceDetail) group.notes.add(cand.sourceDetail);
        if (cand.wasRestoredFromVxd) group.wasRestored = true;

        if (cand.sourceId === 'VXD2008' && !group.xdDakToVxd) {
            group.xdDakToVxd = xdClean;
            group.xdPrimary = xdClean;
        }
        if ((cand.sourceId === 'TUDIEN_APP' || cand.sourceId === 'QD748_KONTUM_2023') && !group.xdTmrVov) {
            group.xdTmrVov = xdClean;
        }
        if (cand.phonetic && !group.phonetic) group.phonetic = cand.phonetic;
        if (cand.topic && !group.topic) group.topic = cand.topic;
        if (cand.exVi && cand.exXd && (!group.exVi || (cand.sourceId === 'VXD2008' && !group.exXd))) {
            group.exVi = cand.exVi;
            group.exXd = cand.exXd;
        }
    }

    const safeVariantByVxdXd = new Map();
    for (const link of internalAligned.phoneticLinks || []) {
        if (link.confidence !== 'HIGH' || link.matchType !== 'EXACT_SKELETON' || !link.matchedVxdXd) continue;
        const cleanBare = link.matchedVxdXd.replace(/[^a-zA-ZÀ-ỹơưđ]/g, '');
        if (cleanBare.length < 4) continue;
        const vxdVars = normalizeXoDangVariants(link.matchedVxdXd);
        for (const k of [link.matchedVxdXd.toLowerCase().trim(), vxdVars.exact, vxdVars.dialectUnified]) {
            if (!k) continue;
            const prev = safeVariantByVxdXd.get(k);
            if (!prev || link.vovFreq > prev.vovFreq) {
                safeVariantByVxdXd.set(k, {
                    vovForm: fixCaron(link.vovForm),
                    vovFreq: Number(link.vovFreq || 0),
                    page: link.matchedVxdPage || ''
                });
            }
        }
    }

    let vovVariantsLinkedCount = 0;
    for (const group of mergedVocabMap.values()) {
        if (!group.xdTmrVov && group.xdDakToVxd && !group.xdDakToVxd.includes(' ')) {
            const vVars = normalizeXoDangVariants(group.xdDakToVxd);
            const match = safeVariantByVxdXd.get(group.xdDakToVxd.toLowerCase().trim())
                || safeVariantByVxdXd.get(vVars.exact)
                || safeVariantByVxdXd.get(vVars.dialectUnified);
            if (match && match.vovForm && match.vovForm.toLowerCase() !== group.xdDakToVxd.toLowerCase()) {
                group.xdTmrVov = match.vovForm;
                group.notes.add(`Liên kết biến thể VOV4 "${match.vovForm}" (${match.vovFreq} lượt)`);
                vovVariantsLinkedCount += 1;
            }
        }
    }

    let promotedInducedVocabCount = 0;
    const promotedViKeys = new Set();
    const promotedParallelCandidates = [];
    const strictSentenceKeySet = new Set(
        strictParallelSentences.map((s) => `${s.xd.toLowerCase()}|||${s.vi.toLowerCase()}`)
    );
    for (const w of vovParallelAligned.inducedWords || []) {
        if (!isSafePromotedVovWord(w)) continue;
        const xdClean = fixCaron(w.xdWord);
        const viClean = normalizeNfc(w.inducedVi);
        const xdVars = normalizeXoDangVariants(xdClean);
        const xdKey = xdVars.dialectUnified || xdVars.exact;
        const viKey = normalizeLookupKey(viClean) || viClean.toLowerCase();
        if (!xdKey || existingSingleXdKeys.has(xdKey) || existingSingleXdKeys.has(xdVars.exact) || promotedViKeys.has(viKey)) continue;
        existingSingleXdKeys.add(xdKey);
        promotedViKeys.add(viKey);
        const samples = w.sampleSentences || [];
        const verifiedSample = samples.find((ss) => (
            (ss?.xdArticleId && ss?.viArticleId && verifiedVovPairIds.has(`${ss.xdArticleId}|${ss.viArticleId}`))
            || strictSentenceKeySet.has(`${fixCaron(ss?.xd || '').toLowerCase()}|||${normalizeNfc(ss?.vi || '').toLowerCase()}`)
        )) || strictParallelSentences.find((sp) => (
            sp.xd.toLowerCase().includes(xdClean.toLowerCase()) && sp.vi.toLowerCase().includes(viClean.toLowerCase())
        ));
        promotedParallelCandidates.push({
            vi: viClean,
            xdPrimary: xdClean,
            xdDakToVxd: '',
            xdTmrVov: xdClean,
            phonetic: '',
            exVi: verifiedSample ? normalizeNfc(verifiedSample.vi || '') : '',
            exXd: verifiedSample ? fixCaron(verifiedSample.xd || '') : '',
            topic: 'Báo chí VOV4 (gióng song ngữ)',
            sources: new Set(['VOV4_PARALLEL']),
            clusters: new Set(['VOV4', 'VOV4_PARALLEL']),
            notes: new Set([
                `Gióng song ngữ VOV4↔VOV (${w.matchedArticles} bài, score=${w.score})`,
                verifiedSample && verifiedSample.citation ? verifiedSample.citation : (verifiedSample?.viUrl ? `VOV: ${verifiedSample.viUrl}` : '')
            ].filter(Boolean)),
            wasRestored: false,
            hasTierA: false,
            forcedStatus: 'DA_GIONG_BAO_SONG_NGU_VOV4'
        });
    }

    const promotedSentCandidates = [];
    const sortedSentenceInduced = [...(internalAligned.sentenceInducedWords || [])].sort((a, b) => {
        const d = Number(b.diceScore || 0) - Number(a.diceScore || 0);
        if (d !== 0) return d;
        return Number(b.coOccurrence || 0) - Number(a.coOccurrence || 0);
    });
    for (const s of sortedSentenceInduced) {
        if (!isSafePromotedSentenceWord(s)) continue;
        const xdClean = fixCaron(s.xdWord);
        const viClean = normalizeNfc(s.inducedVi);
        const xdVars = normalizeXoDangVariants(xdClean);
        const xdKey = xdVars.dialectUnified || xdVars.exact;
        const viKey = normalizeLookupKey(viClean) || viClean.toLowerCase();
        if (!xdKey || existingSingleXdKeys.has(xdKey) || existingSingleXdKeys.has(xdVars.exact) || promotedViKeys.has(viKey)) continue;
        existingSingleXdKeys.add(xdKey);
        promotedViKeys.add(viKey);
        const cit = (s.citations || [])[0] || {};
        promotedSentCandidates.push({
            vi: viClean,
            xdPrimary: xdClean,
            xdDakToVxd: '',
            xdTmrVov: '',
            phonetic: '',
            exVi: normalizeNfc(cit.vi || ''),
            exXd: fixCaron(cit.xd || ''),
            topic: 'Gióng từ câu song ngữ',
            sources: new Set(['SENTENCE_INDUCTION']),
            clusters: new Set(['SENTENCE_INDUCTION']),
            notes: new Set([
                `Gióng câu song ngữ (co=${s.coOccurrence}/${s.sentFreq}, dice=${s.diceScore})`,
                cit.source ? `Nguồn: ${cit.source}` : ''
            ].filter(Boolean)),
            wasRestored: false,
            hasTierA: true,
            forcedStatus: 'DA_GIONG_CAU_SONG_NGU'
        });
    }

    for (const extraGroup of [...promotedParallelCandidates, ...promotedSentCandidates]) {
        const viKey = normalizeLookupKey(extraGroup.vi) || extraGroup.vi.toLowerCase();
        const xdKey = normalizeXoDangVariants(extraGroup.xdPrimary).dialectUnified || extraGroup.xdPrimary.toLowerCase();
        const dedupeKey = `${viKey}|||${xdKey}`;
        if (!mergedVocabMap.has(dedupeKey)) {
            mergedVocabMap.set(dedupeKey, extraGroup);
            promotedInducedVocabCount += 1;
        }
    }

    const vocabRows = [];
    let multiClusterVerifiedVocabCount = 0;
    let tierAVocabCount = 0;
    let vovAttestedVocabCount = 0;

    for (const group of mergedVocabMap.values()) {
        const vovFreq = getPhraseVovFreq(group.xdTmrVov || group.xdPrimary, vovIndex);
        const independentClusters = computeIndependentClusterCount(group.clusters, vovFreq);
        if (group.wasRestored) restoredVocabCount += 1;
        if (group.hasTierA) tierAVocabCount += 1;
        if (vovFreq >= 2) vovAttestedVocabCount += 1;
        if (independentClusters >= 2) multiClusterVerifiedVocabCount += 1;

        let verificationStatus = group.forcedStatus || 'CAN_GIAO_VIEN_DUYET';
        if (!group.forcedStatus) {
            if (independentClusters >= 2) {
                verificationStatus = 'DA_XAC_THUC_DA_NGUON';
            } else if (group.wasRestored && group.sources.has('VXD2008')) {
                verificationStatus = 'DA_KHOI_PHUC_TU_VXD2008';
            } else if (group.hasTierA) {
                verificationStatus = 'CHUAN_NGUON_A';
            } else if (vovFreq >= 2) {
                verificationStatus = 'NGUON_VOV4_CHUAN_HOA';
            }
        }

        vocabRows.push({
            vi: group.vi,
            xdPrimary: group.xdPrimary,
            xdDakToVxd: group.xdDakToVxd,
            xdTmrVov: group.xdTmrVov,
            phonetic: group.phonetic,
            exVi: group.exVi,
            exXd: group.exXd,
            topic: group.topic,
            sources: [...group.sources].sort(),
            independentClusters,
            vovFrequency: vovFreq,
            verificationStatus,
            dialectNotes: [...group.notes].slice(0, 4).join(' ; ')
        });
    }

    vocabRows.sort((a, b) => {
        if (b.independentClusters !== a.independentClusters) return b.independentClusters - a.independentClusters;
        return a.vi.localeCompare(b.vi, 'vi');
    });

    const singleWordViMap = new Map();
    for (const v of vocabRows) {
        for (const form of [v.xdPrimary, v.xdDakToVxd, v.xdTmrVov]) {
            const clean = stripParentheticalNotes(form || '').split(/[\/;,]/)[0].trim().toLowerCase();
            if (!clean || clean.includes(' ')) continue;
            if (!singleWordViMap.has(clean)) singleWordViMap.set(clean, v.vi);
        }
    }

    const parallelPhraseMap = new Map();
    for (const p of vovParallelAligned.inducedPhrases || []) {
        if (!p.phrase || !p.inducedVi) continue;
        if (Number(p.matchedArticles || 0) < 5 || Number(p.score || 0) < 0.75) continue;
        const pKey = fixCaron(p.phrase).toLowerCase().trim();
        const viStr = normalizeNfc(p.inducedVi);
        const alts = (p.alternativeVi || []).map((a) => String(a).replace(/\s*\([\d.]+\)$/, '').trim()).filter(Boolean);
        const chosenVi = [viStr, ...alts].find((cand) => isCleanPhraseViHint(cand, pKey)) || '';
        if (!chosenVi) continue;
        parallelPhraseMap.set(pKey, `${chosenVi} [VOV ${p.matchedArticles} bài, sc=${p.score}]`);
    }

    let enrichedVovPhrasesCount = 0;
    const enrichedPhrases = vov4Mining.phrases.map((p) => {
        const key = fixCaron(p.phrase).toLowerCase().trim();
        let hint = parallelPhraseMap.get(key) || '';
        if (!hint) {
            const toks = tokenizeXoDang(key);
            const parts = toks.map((t) => singleWordViMap.get(t)).filter(Boolean);
            if (parts.length >= 2) {
                hint = `Ghép từ: ${parts.join(' + ')}`;
            }
        }
        if (hint) enrichedVovPhrasesCount += 1;
        return {
            ...p,
            inducedViHint: hint
        };
    });

    const academicMap = new Map();
    const pushAcademic = (entry) => {
        const xdOrIpa = fixCaron(entry.xdOrIpa);
        const english = normalizeNfc(entry.english);
        if (!xdOrIpa || !english) return;
        if (EXCLUDED_EXTERNAL_LANGUAGES.test(`${entry.sourceDetail} ${entry.category}`)) return;
        const sk = entry.skeleton || ipaToSkeleton(xdOrIpa) || stripToSkeleton(xdOrIpa);
        const key = `${english.toLowerCase()}|||${sk || xdOrIpa.toLowerCase()}`;
        let item = academicMap.get(key);
        if (!item) {
            const vxdHints = sk ? (vxdBySkeleton.get(sk) || []) : [];
            item = {
                xdOrIpa,
                english,
                viCrossMatchVxd: vxdHints.join('; '),
                category: normalizeNfc(entry.category || ''),
                baseForm: fixCaron(entry.baseForm || ''),
                sources: new Set(),
                pages: new Set(),
                trustTier: entry.trustTier || 'A'
            };
            academicMap.set(key, item);
        }
        item.sources.add(entry.sourceId);
        if (entry.pageOrId) item.pages.add(entry.pageOrId);
        if (entry.baseForm && !item.baseForm) item.baseForm = fixCaron(entry.baseForm);
    };

    for (const a of bundle.academicIpaEntries) {
        pushAcademic({
            xdOrIpa: a.ipa,
            english: a.english,
            skeleton: a.skeleton,
            category: a.topicOrPos,
            baseForm: '',
            sourceId: a.sourceId,
            sourceDetail: a.sourceDetail,
            pageOrId: a.sourceDetail,
            trustTier: a.trustTier
        });
    }

    for (const p of academicPdfData.academicVocabulary || []) {
        pushAcademic({
            xdOrIpa: p.xd,
            english: p.english,
            skeleton: '',
            category: p.category || 'PDF Academic',
            baseForm: p.baseForm || '',
            sourceId: p.sourceId || 'SMITH_PDF',
            sourceDetail: `${p.sourceId || 'SMITH_PDF'} ${p.page || ''}`,
            pageOrId: `${p.sourceId || 'SMITH_PDF'} ${p.page || ''}`.trim(),
            trustTier: 'A'
        });
    }

    for (const s of academicPdfData.subgroupTodrahEntries || []) {
        if (/^sedang$/i.test(normalizeNfc(s.subgroup || '')) || /^sed$/i.test(s.iso || '')) {
            pushAcademic({
                xdOrIpa: s.xdForm,
                english: s.glossEn || s.glossVi || '',
                skeleton: '',
                category: 'Comparative Sedang (MKS 4)',
                baseForm: '',
                sourceId: s.sourceId || 'MKS4_TODRAH_1973',
                sourceDetail: `Sedang comparatum (${s.page || 'MKS 4'})`,
                pageOrId: s.page || 'MKS 4',
                trustTier: 'A'
            });
        }
    }

    const academicRows = [...academicMap.values()]
        .map((x) => ({
            xdOrIpa: x.xdOrIpa,
            english: x.english,
            viCrossMatchVxd: x.viCrossMatchVxd,
            category: x.category,
            baseForm: x.baseForm,
            sources: [...x.sources].sort(),
            pageOrId: [...x.pages].slice(0, 3).join(' ; '),
            trustTier: x.trustTier
        }))
        .sort((a, b) => a.english.localeCompare(b.english, 'en'));

    const subgroupMap = new Map();
    const rawSubgroups = [
        ...bundle.subgroupEntries,
        ...(academicPdfData.subgroupTodrahEntries || []).map((s) => ({
            subgroup: normalizeNfc(s.subgroup),
            isoOrCode: s.iso || 'tdr',
            xdForm: fixCaron(s.xdForm),
            glossEn: normalizeNfc(s.glossEn || ''),
            glossVi: normalizeNfc(s.glossVi || ''),
            protoForm: '',
            sourceId: s.sourceId || 'MKS4_TODRAH_1973',
            sourceDetail: s.page || 'MKS 4:143-184',
            trustTier: 'A'
        }))
    ];

    for (const s of rawSubgroups) {
        if (!s.xdForm || !ALLOWED_SUBGROUPS.test(s.subgroup)) continue;
        if (EXCLUDED_EXTERNAL_LANGUAGES.test(`${s.subgroup} ${s.isoOrCode}`)) continue;
        const k = `${s.subgroup.toLowerCase()}|||${s.xdForm.toLowerCase()}|||${(s.glossEn || s.glossVi).toLowerCase()}`;
        if (!subgroupMap.has(k)) {
            subgroupMap.set(k, s);
        }
    }
    const subgroupRows = [...subgroupMap.values()].sort((a, b) => a.subgroup.localeCompare(b.subgroup, 'vi'));

    const allSentenceCandidates = [
        ...bundle.bilingualSentences,
        ...(academicPdfData.bilingualSentences || []).map((s) => ({
            xd: fixCaron(s.xd),
            vi: normalizeNfc(s.vi || ''),
            en: normalizeNfc(s.en || ''),
            sourceId: s.sourceId || 'ACADEMIC_PDF',
            citation: `${s.sourceId || 'PDF'} ${s.page || ''}`.trim(),
            trustTier: 'A',
            dialectTag: 'Học thuật',
            topicOrUnit: s.grammarTag || '',
            wasRestoredFromVxd: false
        })),
        ...strictParallelSentences
    ];

    const sentMap = new Map();
    let vovParallelSentencesAdded = 0;
    for (const s of allSentenceCandidates) {
        const xdClean = fixCaron(s.xd).replace(/[,;]+$/, '').trim();
        const viClean = normalizeNfc(s.vi).replace(/[,;]+$/, '').trim();
        const enClean = normalizeNfc(s.en).replace(/[,;]+$/, '').trim();
        if (!xdClean || (!viClean && !enClean)) continue;
        if (xdClean.split(/\s+/).length < 2 && !/[.?!]/.test(xdClean)) continue;
        if (/(?:\.\.\.|…)/.test(`${xdClean} ${viClean}`)) continue;
        if (/(?:lỗi sách|in đè lên|ví dụ cho từ)/i.test(xdClean)) continue;

        const key = `${xdClean.toLowerCase().replace(/[.!?]/g, '')}|||${(viClean || enClean).toLowerCase().replace(/[.!?]/g, '')}`;
        let group = sentMap.get(key);
        if (!group) {
            group = {
                xd: xdClean,
                vi: viClean,
                en: enClean,
                grammarTags: new Set(),
                topics: new Set(),
                sources: new Set(),
                trustTier: s.trustTier || 'A',
                dialectTags: new Set(),
                wasRestored: Boolean(s.wasRestoredFromVxd)
            };
            sentMap.set(key, group);
            if (s.sourceId === 'VOV4_PARALLEL') vovParallelSentencesAdded += 1;
        }
        for (const t of tagSentenceGrammar(xdClean, s.topicOrUnit)) {
            group.grammarTags.add(t);
        }
        if (s.topicOrUnit) group.topics.add(s.topicOrUnit);
        group.sources.add(s.citation || s.sourceId);
        if (s.dialectTag) group.dialectTags.add(s.dialectTag);
        if (s.trustTier === 'A') group.trustTier = 'A';
        if (s.en && !group.en) group.en = enClean;
        if (s.vi && !group.vi) group.vi = viClean;
    }

    const bilingualSentences = [...sentMap.values()]
        .map((g) => ({
            xd: g.xd,
            vi: g.vi,
            en: g.en,
            grammarTags: [...g.grammarTags].slice(0, 4),
            topicOrUnit: [...g.topics].slice(0, 2).join(', '),
            sources: [...g.sources].slice(0, 3),
            trustTier: g.trustTier,
            dialectTag: [...g.dialectTags].slice(0, 2).join(' / '),
            restoredFlag: g.wasRestored ? 'Khoi_phuc_VXD2008' : 'Nguyen_ban'
        }))
        .sort((a, b) => {
            if (a.trustTier !== b.trustTier) return a.trustTier.localeCompare(b.trustTier);
            return b.grammarTags.length - a.grammarTags.length;
        });

    const parallelWordMap = new Map();
    for (const w of vovParallelAligned.inducedWords || []) {
        if (!w.xdWord || !w.inducedVi) continue;
        parallelWordMap.set(fixCaron(w.xdWord).toLowerCase(), w);
    }
    const sentInducedWordMap = new Map();
    for (const s of internalAligned.sentenceInducedWords || []) {
        if (!s.xdWord || !s.inducedVi) continue;
        sentInducedWordMap.set(fixCaron(s.xdWord).toLowerCase(), s);
    }
    const compoundMorphMap = new Map();
    for (const m of internalAligned.compoundMorphemeHints || []) {
        if (!m.xdWord || !m.dominantViMorpheme) continue;
        compoundMorphMap.set(fixCaron(m.xdWord).toLowerCase(), m);
    }
    const phoneticHintMap = new Map();
    for (const p of internalAligned.phoneticLinks || []) {
        if (!p.vovForm) continue;
        const k = fixCaron(p.vovForm).toLowerCase();
        if (!phoneticHintMap.has(k)) phoneticHintMap.set(k, p);
    }

    const kwicTeacherRows = (vov4Kwic.candidates || []).map((c) => {
        const key = fixCaron(c.xdWord).toLowerCase();
        const pw = parallelWordMap.get(key);
        const sw = sentInducedWordMap.get(key);
        const cm = compoundMorphMap.get(key);
        const ph = phoneticHintMap.get(key);

        const skKey = stripToSkeleton(key);
        const pwClean = pw && !PROPER_OR_NOISE_VI_RE.test(pw.inducedVi) && !BOUND_OR_PARTIAL_VI_RE.test(pw.inducedVi)
            && !(skKey && skKey === stripToSkeleton(pw.inducedVi)) ? pw : null;
        const swClean = sw && !PROPER_OR_NOISE_VI_RE.test(sw.inducedVi) && !BOUND_OR_PARTIAL_VI_RE.test(sw.inducedVi)
            && !(skKey && skKey === stripToSkeleton(sw.inducedVi)) ? sw : null;
        const phSafe = ph && ph.matchedVxdVi && ph.confidence === 'HIGH' && ph.matchType === 'EXACT_SKELETON'
            && String(ph.matchedVxdXd || '').replace(/[^a-zA-ZÀ-ỹơưđ]/g, '').length >= 4 ? ph : null;

        let inducedVi = '';
        let inducedConfidence = '';
        if (pwClean) {
            inducedVi = normalizeNfc(pwClean.inducedVi);
            inducedConfidence = `Gióng báo VOV (${pwClean.matchedArticles} bài, ${pwClean.confidence}, sc=${pwClean.score})`;
        } else if (swClean) {
            inducedVi = normalizeNfc(swClean.inducedVi);
            inducedConfidence = `Gióng câu song ngữ (${swClean.coOccurrence}/${swClean.sentFreq}, ${swClean.confidence}, dice=${swClean.diceScore})`;
        } else if (cm) {
            inducedVi = `${cm.dominantViMorpheme} (từ ghép)`;
            inducedConfidence = `Hình vị từ ghép (${cm.compoundCount} cụm, ${Math.round((cm.shareRatio || 0) * 100)}%)`;
        } else if (phSafe) {
            inducedVi = `${phSafe.matchedVxdVi} (gần âm ${phSafe.matchedVxdXd})`;
            inducedConfidence = `VXD tr.${phSafe.matchedVxdPage || '?'} (${phSafe.matchType}, ${phSafe.confidence})`;
        }

        const vovCtxs = c.kwicContexts?.vov4 || [];
        const biCtxs = c.kwicContexts?.bilingual || [];
        const fmtVov = (item) => (item ? `[${item.title || ''}] ${item.sentence || ''}`.trim() : '');
        const fmtBi = (item) => (item ? `[Song ngữ] ${item.sentence || ''} => ${item.translationVi || ''}`.trim() : '');

        const kwic1 = fmtVov(vovCtxs[0]) || fmtBi(biCtxs[0]);
        const kwic2 = fmtVov(vovCtxs[1]) || fmtBi(biCtxs[1]) || fmtBi(biCtxs[0]);
        const kwic3 = fmtVov(vovCtxs[2]) || (vovCtxs[1] ? fmtBi(biCtxs[0]) : '');

        const hints = [...(c.phoneticHints || [])];
        if (ph && ph.matchedVxdXd && hints.length === 0) {
            hints.push(`VXD tr.${ph.matchedVxdPage || '?'}: ${ph.matchedVxdXd} ("${ph.matchedVxdVi}")`);
        }

        return {
            xdWord: fixCaron(c.xdWord),
            wordOriginType: c.wordOriginType || '',
            reviewPriority: c.reviewPriority || 'P3_BO_SUNG',
            vovFreq: Number(c.vovFreq || 0),
            articleCount: Number(c.articleCount || 0),
            morphPrefix: c.morphPrefix || 'Gốc đơn tiết',
            inferredPos: c.inferredPos || '',
            topCollocations: (c.topCollocations || []).map((x) => `${x.phrase} (${x.freq})`).join(' | '),
            phoneticHints: hints.slice(0, 3).join(' ; '),
            inducedVi,
            inducedConfidence,
            kwic1,
            kwic2,
            kwic3,
            sampleUrl: vovCtxs[0]?.url || '',
            teacherDecision: ''
        };
    });

    return {
        mergedAt: new Date().toISOString(),
        stats: {
            rawBilingualCandidateCount: sortedCandidates.length,
            mergedUniqueVocabCount: vocabRows.length,
            multiClusterVerifiedVocabCount,
            tierAVocabCount,
            restoredFromVxdVocabCount: restoredVocabCount,
            vovAttestedVocabCount,
            quarantinedAppCount: bundle.quarantinedAppRecords.length,
            vovVariantsLinkedCount,
            promotedInducedVocabCount,
            mergedAcademicIpaCount: academicRows.length,
            mergedSubgroupCount: subgroupRows.length,
            mergedVovPhrasesCount: enrichedPhrases.length,
            enrichedVovPhrasesCount,
            rawBilingualSentenceCount: allSentenceCandidates.length,
            mergedBilingualSentenceCount: bilingualSentences.length,
            vovParallelViArticles: Number(vovParallelAligned.stats?.viTotalArticles || 0),
            vovParallelMatchedArticles: Number(vovParallelAligned.stats?.matchedArticlePairsCount || 0),
            vovParallelSentencesAdded,
            kwicTeacherReviewCount: kwicTeacherRows.length,
            curatedVovSentenceCount: vov4Mining.curatedSentences.length,
            vovCorpusArticles: vov4Mining.totals.articles,
            vovCorpusSentences: vov4Mining.totals.sentences,
            vovCorpusWords: vov4Mining.totals.words
        },
        vocabRows,
        academicRows,
        subgroupRows,
        vovPhrases: enrichedPhrases,
        bilingualSentences,
        vovCuratedSentences: vov4Mining.curatedSentences,
        kwicTeacherRows,
        quarantinedAppRecords: bundle.quarantinedAppRecords,
        rawCountsBySource: bundle.countsBySource,
        academicIpaCandidatesRawCount: bundle.academicIpaEntries.length + (academicPdfData.academicVocabulary?.length || 0)
    };
}