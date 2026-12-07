import {
    normalizeUnicodeNFC,
    stripDiacritics,
    type DictionaryEntry,
    type SearchDirection
} from './dictionary.service';

export type TranslationMode = 'exact' | 'memory' | 'phrase' | 'partial' | 'unmatched' | 'empty';

export interface TranslationSegment {
    source: string;
    target: string;
    matched: boolean;
    entry?: DictionaryEntry;
    pronunciation?: string;
    driveId?: string;
    isPunctuation?: boolean;
    alternatives?: string[];
}

export interface TranslationResult {
    sourceText: string;
    translatedText: string;
    direction: SearchDirection;
    mode: TranslationMode;
    confidence: number;
    matchedCount: number;
    totalCount: number;
    segments: TranslationSegment[];
    primaryEntry?: DictionaryEntry;
    alternatives?: string[];
}

export interface TranslationProvider {
    name: string;
    translate: (
        text: string,
        direction: SearchDirection,
        corpus: DictionaryEntry[]
    ) => Promise<TranslationResult> | TranslationResult;
}

interface TranslationMemoryEntry {
    source: string;
    target: string;
    entry: DictionaryEntry;
    tokens: Set<string>;
}

interface PhraseIndex {
    sourceLength: number;
    vietExact: Map<string, DictionaryEntry>;
    vietFolded: Map<string, DictionaryEntry>;
    ethnicExact: Map<string, DictionaryEntry>;
    ethnicDialect: Map<string, DictionaryEntry>;
    ethnicFolded: Map<string, DictionaryEntry>;
    vietSenses: Map<string, string[]>;
    ethnicSenses: Map<string, string[]>;
    tmVietExact: Map<string, TranslationMemoryEntry>;
    tmVietFolded: Map<string, TranslationMemoryEntry>;
    tmEthnicExact: Map<string, TranslationMemoryEntry>;
    tmEthnicFolded: Map<string, TranslationMemoryEntry>;
    maxVietWords: number;
    maxEthnicWords: number;
}

const phraseIndexCache = new WeakMap<DictionaryEntry[], PhraseIndex>();
const MAX_NGRAM_WORDS = 6;
const WORD_OR_PUNCT_REGEX = /(['‘’ʼ]?[\p{L}\p{N}\p{M}]+(?:[-'’‘ʼ][\p{L}\p{N}\p{M}]+)*)|(\s+)|([^\p{L}\p{N}\p{M}\s]+)/gu;
const CROSS_REF_REGEX = /^(?:dạng viết khác của|biến thể của|cách viết khác của|xem(?:\s+thêm)?)\s+(.+)$/iu;

// 18 core Xơ Đăng function-word disambiguation rules derived from docs/ngu-phap-tieng-xo-dang.md.
// These words already exist in the dictionary with multiple rare homonyms (e.g. "cho" = "là" vs "kẽ",
// "ai" = "có" vs "nãy", "dêi" = "của" vs "tự"); this map only pins their primary grammatical meaning.
const GRAMMAR_FUNCTION_WORDS_ETHNIC_TO_VIET: ReadonlyMap<string, string> = new Map([
    // Pronouns (Mục 2 — Đại từ nhân xưng)
    ['á', 'tôi'],
    ['gá', 'nó'],
    ['ngin', 'chúng tôi'],
    ['pin', 'chúng ta'],
    ['vâi', 'họ'],
    // Copula, possessive & existential (Mục 2 & 4)
    ['cho', 'là'],
    ['dêi', 'của'],
    ['ai', 'có'],
    ['ối', 'ở'],
    // Prepositions & conjunctions
    ['tung', 'trong'],
    ['a', 'ở'],
    ['ƀă', 'và'],
    ['bă', 'và'],
    // Quantifiers, relative & demonstratives (Mục 3)
    ['mâu', 'các'],
    ['rêm', 'mỗi'],
    ['mê', 'đó'],
    ['ki', 'mà'],
    // Core numerals
    ['môi', 'một'],
    ['péa', 'hai']
]);

// Vietnamese polite-prefix / courtesy idioms where "xin" is a politeness marker
// rather than the transitive verb "xin" (pa = "to beg/ask for", homonym of "bố").
// Only consulted when the full phrase itself is not an explicit entry in the corpus.
const VIET_POLITE_PHRASE_ALIASES: ReadonlyMap<string, readonly string[]> = new Map([
    ['xin chào', ['chào', 'chào hỏi']],
    ['xin chào hỏi', ['chào hỏi', 'chào']],
    ['xin cảm ơn', ['cảm ơn']],
    ['xin cám ơn', ['cảm ơn']],
    ['cám ơn', ['cảm ơn']],
    ['xin mời', ['mời']]
]);

const VIET_POLITE_PHRASE_ALIASES_FOLDED: ReadonlyMap<string, readonly string[]> = new Map([
    ['xin chao', ['chào', 'chào hỏi']],
    ['xin chao hoi', ['chào hỏi', 'chào']],
    ['xin cam on', ['cảm ơn']],
    ['cam on', ['cảm ơn']],
    ['xin moi', ['mời']]
]);

// Corpus-aware primary sense preferences for high-frequency Xơ Đăng homonyms.
// Only breaks ties when an entry with the preferred gloss actually exists in the corpus,
// preventing rare homonyms (e.g. "kôh" = "thờ" over "chào", "tea" = "vả" over "nước",
// "klai" = "Làm biếng" over "gì", "tíu" = "nếm" over "nơi") from hijacking everyday translations.
const PRIMARY_SENSE_PREFERENCES_ETHNIC_TO_VIET: ReadonlyMap<string, string> = new Map([
    ['kôh', 'chào'],
    ['kõh', 'chào'],
    ['tea', 'nước'],
    ['mot', 'vào'],
    ['klai', 'gì'],
    ['tíu', 'nơi'],
    ['chiêng', 'trở thành'],
    ['chiâng', 'trở thành'],
    ['troh', 'đến'],
    ['ngế', 'người'],
    ['túa', 'nét']
]);

function normalizeApostrophes(raw: string): string {
    return raw.replace(/[’‘ʼ`]/g, "'");
}

function cleanPhraseKey(raw: string): string {
    return normalizeApostrophes(normalizeUnicodeNFC(raw))
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function isMetaCrossRef(text: string): boolean {
    return CROSS_REF_REGEX.test(normalizeUnicodeNFC(text).trim());
}

function isTitleCaseWord(word: string): boolean {
    if (!word || word.length < 2) return false;
    const first = word[0];
    return first === first.toUpperCase() && first !== first.toLowerCase();
}

function hasDiacritics(text: string): boolean {
    const clean = normalizeUnicodeNFC(text).toLowerCase();
    return stripDiacritics(clean).toLowerCase() !== clean;
}

function cleanFoldedKey(raw: string): string {
    return stripDiacritics(cleanPhraseKey(raw)).toLowerCase().replace(/\s+/g, ' ').trim();
}

function normalizeTmKey(raw: string): string {
    return normalizeApostrophes(normalizeUnicodeNFC(raw))
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.?!…]+$/u, '')
        .trim()
        .toLowerCase();
}

function normalizeTmFoldedKey(raw: string): string {
    const key = normalizeTmKey(raw);
    return key ? stripDiacritics(key).toLowerCase().replace(/\s+/g, ' ').trim() : '';
}

function tokenizeTmText(text: string): Set<string> {
    const folded = stripDiacritics(normalizeApostrophes(normalizeUnicodeNFC(text)).toLowerCase());
    const tokens = folded.match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu) || [];
    return new Set(tokens);
}

function isSkippableExample(text: string): boolean {
    const trimmed = text.trim();
    return !trimmed || trimmed.startsWith('(');
}

function extractExamplePairs(entry: DictionaryEntry): Array<{ viet: string; ethnic: string }> {
    const rawViet = normalizeUnicodeNFC(entry.exampleViet || '').trim();
    const rawEthnic = normalizeUnicodeNFC(entry.exampleEthnic || '').trim();
    if (!rawViet || !rawEthnic) {
        return [];
    }

    if (rawViet.includes('|') || rawEthnic.includes('|')) {
        const vietParts = rawViet
            .split('|')
            .map((part) => part.trim())
            .filter(Boolean);
        const ethnicParts = rawEthnic
            .split('|')
            .map((part) => part.trim())
            .filter(Boolean);
        if (vietParts.length === 0 || vietParts.length !== ethnicParts.length) {
            return [];
        }

        const pairs: Array<{ viet: string; ethnic: string }> = [];
        for (let i = 0; i < vietParts.length; i += 1) {
            const viet = vietParts[i];
            const ethnic = ethnicParts[i];
            if (isSkippableExample(viet) || isSkippableExample(ethnic)) continue;
            pairs.push({ viet, ethnic });
        }
        return pairs;
    }

    if (isSkippableExample(rawViet) || isSkippableExample(rawEthnic)) {
        return [];
    }

    return [{ viet: rawViet, ethnic: rawEthnic }];
}

const XODANG_DIALECT_MARKER_REGEX = /^(?:tơ|pơ|kơ|mơ|rơ|hơ)|[ƀăĕĭŏŭ]|(?:oăng|óang|eăng|éang|iâng|íêng|iăng|íang|uăn|úan)/iu;

function normalizeXodangDialectKey(raw: string): string {
    return cleanPhraseKey(raw)
        .replace(/ƀ/g, 'b')
        .replace(/'b/g, 'b')
        .replace(/oăng|óang|oáng|òang|õang/g, 'oang')
        .replace(/eăng|éang|eáng|èang|ẽang/g, 'eang')
        .replace(/iâng|íêng|iếng|ìêng|ĩêng/g, 'ieng')
        .replace(/iăng|íang|iáng|ìang|ĩang/g, 'iang')
        .replace(/uăn|úan|uán|ùan|ũan/g, 'uan')
        .replace(/ă/g, 'a')
        .replace(/ĕ/g, 'e')
        .replace(/ĭ/g, 'i')
        .replace(/ŏ/g, 'o')
        .replace(/ŭ/g, 'u')
        .replace(/[áàảãạ]/g, 'a')
        .replace(/[éèẻẽẹ]/g, 'e')
        .replace(/[íìỉĩị]/g, 'i')
        .replace(/[óòỏõọ]/g, 'o')
        .replace(/[úùủũụ]/g, 'u');
}

function extractPrimaryGloss(raw: string): string {
    const clean = normalizeUnicodeNFC(raw)
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!clean) return '';
    const firstPart = clean.split(/[;/]/)[0]?.trim() || clean;
    const commaParts = firstPart.split(',');
    if (commaParts.length > 1 && commaParts[0].trim().length >= 2) {
        return commaParts[0].trim();
    }
    return firstPart;
}

function isSingleCleanTerm(raw: string): boolean {
    return !/[;,/()]/.test(normalizeUnicodeNFC(raw).trim());
}

function countCleanWords(raw: string): number {
    return cleanPhraseKey(raw).split(' ').filter(Boolean).length;
}

function extractCleanTargetGlosses(raw: string, direction: SearchDirection): string[] {
    const trimmed = normalizeUnicodeNFC(raw).trim();
    if (!trimmed) return [];
    if (direction === 'ethnic_to_viet' && isMetaCrossRef(trimmed)) {
        return [];
    }

    const withoutParens = trimmed.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!withoutParens) return [];

    const glosses: string[] = [];
    const seenKeys = new Set<string>();
    const addGloss = (candidate: string) => {
        const clean = candidate.replace(/\s+/g, ' ').trim();
        if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return;
        if (direction === 'ethnic_to_viet' && isMetaCrossRef(clean)) return;
        const key = cleanPhraseKey(clean);
        if (!key || seenKeys.has(key)) return;
        seenKeys.add(key);
        glosses.push(clean);
    };

    const primary = extractPrimaryGloss(withoutParens);
    if (primary) addGloss(primary);

    for (const semiPart of withoutParens.split(/[;/]/)) {
        const commaParts = semiPart
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
        if (commaParts.length > 1 && commaParts.every((part) => countCleanWords(part) <= 4)) {
            for (const commaPart of commaParts) {
                addGloss(commaPart);
            }
        } else {
            addGloss(semiPart);
        }
    }

    return glosses;
}

function appendUniqueGlosses(sensesMap: Map<string, string[]>, key: string, glosses: string[]): void {
    if (!key || glosses.length === 0) return;
    let bucket = sensesMap.get(key);
    if (!bucket) {
        bucket = [];
        sensesMap.set(key, bucket);
    }

    const existingKeys = new Set(bucket.map((item) => cleanPhraseKey(item)));
    for (const gloss of glosses) {
        const glossKey = cleanPhraseKey(gloss);
        if (!glossKey || existingKeys.has(glossKey)) continue;
        existingKeys.add(glossKey);
        bucket.push(gloss);
    }
}

function matchesPreferredPrimarySense(key: string, entry: DictionaryEntry, direction: SearchDirection): boolean {
    if (direction !== 'ethnic_to_viet') return false;
    const preferred = PRIMARY_SENSE_PREFERENCES_ETHNIC_TO_VIET.get(key);
    if (!preferred) return false;
    return cleanPhraseKey(extractPrimaryGloss(entry.viet)) === preferred;
}

function shouldPreferCandidate(
    key: string,
    next: DictionaryEntry,
    current: DictionaryEntry | undefined,
    direction: SearchDirection
): boolean {
    if (!current) return true;
    const nextIsMeta = direction === 'ethnic_to_viet' && isMetaCrossRef(next.viet);
    const curIsMeta = direction === 'ethnic_to_viet' && isMetaCrossRef(current.viet);
    if (nextIsMeta !== curIsMeta) return !nextIsMeta;

    const nextPreferred = matchesPreferredPrimarySense(key, next, direction);
    const curPreferred = matchesPreferredPrimarySense(key, current, direction);
    if (nextPreferred !== curPreferred) return nextPreferred;

    const nextHasAudio = Boolean(next.driveId && next.driveId.trim());
    const curHasAudio = Boolean(current.driveId && current.driveId.trim());
    if (nextHasAudio !== curHasAudio) return nextHasAudio;

    const nextSource = direction === 'viet_to_ethnic' ? next.viet : next.ethnic;
    const curSource = direction === 'viet_to_ethnic' ? current.viet : current.ethnic;
    const nextSourceClean = isSingleCleanTerm(nextSource);
    const curSourceClean = isSingleCleanTerm(curSource);
    if (nextSourceClean !== curSourceClean) return nextSourceClean;
    if (nextSource.length !== curSource.length) return nextSource.length < curSource.length;

    const nextTarget = direction === 'viet_to_ethnic' ? next.ethnic : next.viet;
    const curTarget = direction === 'viet_to_ethnic' ? current.ethnic : current.viet;
    const nextTargetClean = isSingleCleanTerm(nextTarget);
    const curTargetClean = isSingleCleanTerm(curTarget);
    if (nextTargetClean !== curTargetClean) return nextTargetClean;

    const nextTargetWords = countCleanWords(nextTarget);
    const curTargetWords = countCleanWords(curTarget);
    if (nextTargetWords !== curTargetWords) return nextTargetWords < curTargetWords;

    // Preserve canonical corpus order on equal word counts instead of preferring
    // arbitrarily shorter homonyms (e.g. "thờ" over "chào", "vả" over "nước").
    return false;
}

function registerTermVariants(
    rawText: string,
    entry: DictionaryEntry,
    exactMap: Map<string, DictionaryEntry>,
    foldedMap: Map<string, DictionaryEntry>,
    direction: SearchDirection,
    sensesMap: Map<string, string[]>,
    dialectMap?: Map<string, DictionaryEntry>
): number {
    let maxWords = 1;
    const normalized = normalizeUnicodeNFC(rawText).trim();
    if (!normalized) return maxWords;

    const candidates = new Set<string>();
    const fullClean = cleanPhraseKey(normalized);
    if (fullClean) candidates.add(fullClean);

    for (const part of normalized.split(/[;,/]/)) {
        const cleaned = cleanPhraseKey(part);
        if (cleaned) candidates.add(cleaned);
    }

    const targetRaw = direction === 'viet_to_ethnic' ? entry.ethnic : entry.viet;
    const targetGlosses = extractCleanTargetGlosses(targetRaw, direction);

    for (const key of candidates) {
        const wordCount = key.split(' ').filter(Boolean).length;
        if (wordCount > maxWords) maxWords = Math.min(wordCount, MAX_NGRAM_WORDS);

        if (shouldPreferCandidate(key, entry, exactMap.get(key), direction)) {
            exactMap.set(key, entry);
        }

        appendUniqueGlosses(sensesMap, key, targetGlosses);

        if (dialectMap) {
            const dialectKey = normalizeXodangDialectKey(key);
            if (dialectKey && dialectKey !== key && shouldPreferCandidate(key, entry, dialectMap.get(dialectKey), direction)) {
                dialectMap.set(dialectKey, entry);
            }
        }

        const folded = cleanFoldedKey(key);
        if (folded && shouldPreferCandidate(key, entry, foldedMap.get(folded), direction)) {
            foldedMap.set(folded, entry);
        }
    }

    return maxWords;
}

function getPhraseIndex(corpus: DictionaryEntry[]): PhraseIndex {
    const cached = phraseIndexCache.get(corpus);
    if (cached && cached.sourceLength === corpus.length) {
        return cached;
    }

    const vietExact = new Map<string, DictionaryEntry>();
    const vietFolded = new Map<string, DictionaryEntry>();
    const ethnicExact = new Map<string, DictionaryEntry>();
    const ethnicDialect = new Map<string, DictionaryEntry>();
    const ethnicFolded = new Map<string, DictionaryEntry>();
    const vietSenses = new Map<string, string[]>();
    const ethnicSenses = new Map<string, string[]>();
    const tmVietExact = new Map<string, TranslationMemoryEntry>();
    const tmVietFolded = new Map<string, TranslationMemoryEntry>();
    const tmEthnicExact = new Map<string, TranslationMemoryEntry>();
    const tmEthnicFolded = new Map<string, TranslationMemoryEntry>();
    let maxVietWords = 1;
    let maxEthnicWords = 1;

    for (const entry of corpus) {
        if (!entry || !entry.viet || !entry.ethnic) continue;
        const vw = registerTermVariants(entry.viet, entry, vietExact, vietFolded, 'viet_to_ethnic', vietSenses);
        const ew = registerTermVariants(
            entry.ethnic,
            entry,
            ethnicExact,
            ethnicFolded,
            'ethnic_to_viet',
            ethnicSenses,
            ethnicDialect
        );
        if (vw > maxVietWords) maxVietWords = vw;
        if (ew > maxEthnicWords) maxEthnicWords = ew;
        if (entry.vov4Variant) {
            const vovW = registerTermVariants(
                entry.vov4Variant,
                entry,
                ethnicExact,
                ethnicFolded,
                'ethnic_to_viet',
                ethnicSenses,
                ethnicDialect
            );
            if (vovW > maxEthnicWords) maxEthnicWords = vovW;
        }

        const hasAudio = Boolean(entry.driveId && entry.driveId.trim());
        for (const pair of extractExamplePairs(entry)) {
            const vietKey = normalizeTmKey(pair.viet);
            const ethnicKey = normalizeTmKey(pair.ethnic);
            if (!vietKey || !ethnicKey) continue;

            const vietRecord: TranslationMemoryEntry = {
                source: pair.viet,
                target: pair.ethnic,
                entry,
                tokens: tokenizeTmText(pair.viet)
            };
            const ethnicRecord: TranslationMemoryEntry = {
                source: pair.ethnic,
                target: pair.viet,
                entry,
                tokens: tokenizeTmText(pair.ethnic)
            };

            const existingViet = tmVietExact.get(vietKey);
            if (!existingViet || (!existingViet.entry.driveId && hasAudio)) {
                tmVietExact.set(vietKey, vietRecord);
            }

            const vietFoldedKey = normalizeTmFoldedKey(vietKey);
            if (vietFoldedKey) {
                const existingVietFolded = tmVietFolded.get(vietFoldedKey);
                if (!existingVietFolded || (!existingVietFolded.entry.driveId && hasAudio)) {
                    tmVietFolded.set(vietFoldedKey, vietRecord);
                }
            }

            const existingEthnic = tmEthnicExact.get(ethnicKey);
            if (!existingEthnic || (!existingEthnic.entry.driveId && hasAudio)) {
                tmEthnicExact.set(ethnicKey, ethnicRecord);
            }

            const ethnicFoldedKey = normalizeTmFoldedKey(ethnicKey);
            if (ethnicFoldedKey) {
                const existingEthnicFolded = tmEthnicFolded.get(ethnicFoldedKey);
                if (!existingEthnicFolded || (!existingEthnicFolded.entry.driveId && hasAudio)) {
                    tmEthnicFolded.set(ethnicFoldedKey, ethnicRecord);
                }
            }
        }
    }

    const built: PhraseIndex = {
        sourceLength: corpus.length,
        vietExact,
        vietFolded,
        ethnicExact,
        ethnicDialect,
        ethnicFolded,
        vietSenses,
        ethnicSenses,
        tmVietExact,
        tmVietFolded,
        tmEthnicExact,
        tmEthnicFolded,
        maxVietWords,
        maxEthnicWords
    };
    phraseIndexCache.set(corpus, built);
    return built;
}

function isAllTitleCaseProperName(text: string): boolean {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && words.every((w) => isTitleCaseWord(w))) {
        return true;
    }
    if (words.length === 1 && words[0].length >= 2) {
        const w = words[0];
        if (w === w.toUpperCase() && w !== w.toLowerCase()) {
            return true;
        }
    }
    return false;
}

function preserveInitialCase(source: string, target: string): string {
    if (!source || !target) return target;
    const firstSrc = source[0];
    if (firstSrc === firstSrc.toUpperCase() && firstSrc !== firstSrc.toLowerCase()) {
        return target[0].toUpperCase() + target.slice(1);
    }
    if (!isAllTitleCaseProperName(target)) {
        const firstTgt = target[0];
        if (firstTgt === firstTgt.toUpperCase() && firstTgt !== firstTgt.toLowerCase()) {
            return firstTgt.toLowerCase() + target.slice(1);
        }
    }
    return target;
}

function lookupPhrase(
    phrase: string,
    exactMap: Map<string, DictionaryEntry>,
    foldedMap: Map<string, DictionaryEntry>,
    dialectMap?: Map<string, DictionaryEntry>,
    direction?: SearchDirection
): DictionaryEntry | undefined {
    const exactKey = cleanPhraseKey(phrase);
    if (!exactKey) return undefined;
    const direct = exactMap.get(exactKey);
    if (direct) return direct;

    if (direction === 'viet_to_ethnic') {
        const aliases =
            VIET_POLITE_PHRASE_ALIASES.get(exactKey) ||
            (!hasDiacritics(exactKey) ? VIET_POLITE_PHRASE_ALIASES_FOLDED.get(cleanFoldedKey(exactKey)) : undefined);
        if (aliases) {
            for (const alias of aliases) {
                const aliasHit = exactMap.get(alias) || foldedMap.get(cleanFoldedKey(alias));
                if (aliasHit) return aliasHit;
            }
        }
    }

    // Bridge VOV4 (Tu Mơ Rông) <-> Đăk Tô (2008) orthography only when the phrase carries
    // Xơ Đăng morphological/dialect markers, preventing false matches on Vietnamese proper nouns.
    if (dialectMap && XODANG_DIALECT_MARKER_REGEX.test(exactKey)) {
        const dialectKey = normalizeXodangDialectKey(exactKey);
        if (dialectKey) {
            const dialectHit = dialectMap.get(dialectKey) || exactMap.get(dialectKey);
            if (dialectHit) return dialectHit;
        }
    }
    // Only use accent-insensitive fallback when the user typed ASCII without diacritics
    // so accented words like "Thị", "Lâm", "tũ" never falsely match unrelated words ("thi", "lam", "tu").
    if (hasDiacritics(exactKey)) {
        return undefined;
    }
    const foldedKey = cleanFoldedKey(exactKey);
    return foldedKey ? foldedMap.get(foldedKey) : undefined;
}

function resolveTargetText(
    entry: DictionaryEntry,
    direction: SearchDirection,
    index: PhraseIndex,
    preferPrimaryGloss: boolean,
    depth = 0
): string | null {
    const rawTarget = direction === 'viet_to_ethnic' ? entry.ethnic : entry.viet;
    const trimmed = normalizeUnicodeNFC(rawTarget).trim();
    if (!trimmed) return null;

    if (direction === 'ethnic_to_viet') {
        const refMatch = CROSS_REF_REGEX.exec(trimmed);
        if (refMatch) {
            if (depth >= 2) return null;
            const refWord = refMatch[1].replace(/[.,;:!?]+$/, '').trim();
            const refEntry = lookupPhrase(refWord, index.ethnicExact, index.ethnicFolded);
            if (!refEntry || refEntry === entry) return null;
            return resolveTargetText(refEntry, direction, index, preferPrimaryGloss, depth + 1);
        }
    }

    return preferPrimaryGloss ? extractPrimaryGloss(trimmed) : trimmed;
}

function getAlternativesForMatch(
    sourcePhrase: string,
    chosenTarget: string,
    matchedEntry: DictionaryEntry | undefined,
    direction: SearchDirection,
    index: PhraseIndex,
    maxCount = 5
): string[] | undefined {
    const sensesMap = direction === 'viet_to_ethnic' ? index.vietSenses : index.ethnicSenses;
    const exactKey = cleanPhraseKey(sourcePhrase);
    const candidateGlosses: string[] = [];

    if (exactKey) {
        const directSenses = sensesMap.get(exactKey);
        if (directSenses) {
            candidateGlosses.push(...directSenses);
        }
    }

    if (candidateGlosses.length === 0 && matchedEntry) {
        const matchedSource = direction === 'viet_to_ethnic' ? matchedEntry.viet : matchedEntry.ethnic;
        const matchedKeys = new Set<string>();
        const fullKey = cleanPhraseKey(matchedSource);
        if (fullKey) matchedKeys.add(fullKey);
        const primaryKey = cleanPhraseKey(extractPrimaryGloss(matchedSource));
        if (primaryKey) matchedKeys.add(primaryKey);

        for (const key of matchedKeys) {
            const senses = sensesMap.get(key);
            if (senses) candidateGlosses.push(...senses);
        }
    }

    if (candidateGlosses.length === 0) return undefined;

    const excludedKeys = new Set<string>();
    const chosenKey = cleanPhraseKey(chosenTarget);
    if (chosenKey) excludedKeys.add(chosenKey);
    for (const part of extractCleanTargetGlosses(chosenTarget, direction)) {
        const partKey = cleanPhraseKey(part);
        if (partKey) excludedKeys.add(partKey);
    }

    const alternatives: string[] = [];
    const seen = new Set<string>();
    for (const gloss of candidateGlosses) {
        const key = cleanPhraseKey(gloss);
        if (!key || excludedKeys.has(key) || seen.has(key)) continue;
        seen.add(key);
        alternatives.push(gloss);
        if (alternatives.length >= maxCount) break;
    }

    return alternatives.length > 0 ? alternatives : undefined;
}

export function getAlternativeMeanings(
    term: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[],
    maxCount = 5
): string[] {
    if (!corpus || corpus.length === 0 || maxCount <= 0) return [];
    const cleanTerm = normalizeUnicodeNFC(term || '').trim();
    if (!cleanTerm) return [];

    const exactKey = cleanPhraseKey(cleanTerm);
    if (!exactKey) return [];

    const index = getPhraseIndex(corpus);
    const exactMap = direction === 'viet_to_ethnic' ? index.vietExact : index.ethnicExact;
    const foldedMap = direction === 'viet_to_ethnic' ? index.vietFolded : index.ethnicFolded;
    const dialectMap = direction === 'ethnic_to_viet' ? index.ethnicDialect : undefined;
    const sensesMap = direction === 'viet_to_ethnic' ? index.vietSenses : index.ethnicSenses;

    const coreGloss =
        direction === 'ethnic_to_viet' ? GRAMMAR_FUNCTION_WORDS_ETHNIC_TO_VIET.get(exactKey) : undefined;
    const hit = lookupPhrase(cleanTerm, exactMap, foldedMap, dialectMap, direction);
    const primaryGloss =
        coreGloss || (hit ? resolveTargetText(hit, direction, index, true) : null);

    const results: string[] = [];
    const seen = new Set<string>();
    const pushGloss = (rawGloss: string) => {
        if (results.length >= maxCount) return;
        const clean = normalizeUnicodeNFC(rawGloss).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
        if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return;
        if (direction === 'ethnic_to_viet' && isMetaCrossRef(clean)) return;
        const key = cleanPhraseKey(clean);
        if (!key || seen.has(key)) return;
        seen.add(key);
        results.push(clean);
    };

    if (primaryGloss) {
        pushGloss(primaryGloss);
    }

    const directSenses = sensesMap.get(exactKey);
    if (directSenses) {
        for (const gloss of directSenses) {
            pushGloss(gloss);
        }
    } else if (hit) {
        const matchedSource = direction === 'viet_to_ethnic' ? hit.viet : hit.ethnic;
        const matchedKeys = new Set<string>();
        const fullKey = cleanPhraseKey(matchedSource);
        if (fullKey) matchedKeys.add(fullKey);
        const primaryKey = cleanPhraseKey(extractPrimaryGloss(matchedSource));
        if (primaryKey) matchedKeys.add(primaryKey);

        for (const key of matchedKeys) {
            const senses = sensesMap.get(key);
            if (!senses) continue;
            for (const gloss of senses) {
                pushGloss(gloss);
            }
        }

        const rawTarget = direction === 'viet_to_ethnic' ? hit.ethnic : hit.viet;
        for (const gloss of extractCleanTargetGlosses(rawTarget, direction)) {
            pushGloss(gloss);
        }
    }

    return results;
}

export function findSimilarMemoryMatches(
    text: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[],
    limit = 3
): Array<{ source: string; target: string; score: number }> {
    if (!corpus || corpus.length === 0 || limit <= 0) return [];
    const cleanText = normalizeUnicodeNFC(text || '').trim();
    if (!cleanText) return [];

    const queryTokens = tokenizeTmText(cleanText);
    if (queryTokens.size === 0) return [];

    const index = getPhraseIndex(corpus);
    const tmMap = direction === 'viet_to_ethnic' ? index.tmVietExact : index.tmEthnicExact;
    if (tmMap.size === 0) return [];

    const scored: Array<{ source: string; target: string; score: number; overlap: number }> = [];

    for (const record of tmMap.values()) {
        if (record.tokens.size === 0) continue;

        let intersection = 0;
        for (const token of queryTokens) {
            if (record.tokens.has(token)) {
                intersection += 1;
            }
        }
        if (intersection === 0) continue;

        const union = queryTokens.size + record.tokens.size - intersection;
        const rawScore = union > 0 ? intersection / union : 0;
        if (rawScore < 0.35) continue;

        const score = Math.round(rawScore * 1000) / 1000;
        scored.push({
            source: record.source,
            target: record.target,
            score,
            overlap: intersection
        });
    }

    scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.overlap !== a.overlap) return b.overlap - a.overlap;
        return a.source.length - b.source.length;
    });

    return scored.slice(0, limit).map(({ source, target, score }) => ({
        source,
        target,
        score
    }));
}

interface RawToken {
    kind: 'word' | 'space' | 'punct';
    text: string;
}

function tokenizeInput(text: string): RawToken[] {
    const tokens: RawToken[] = [];
    WORD_OR_PUNCT_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = WORD_OR_PUNCT_REGEX.exec(text)) !== null) {
        if (match[1]) {
            tokens.push({ kind: 'word', text: match[1] });
        } else if (match[2]) {
            tokens.push({ kind: 'space', text: match[2] });
        } else if (match[3]) {
            tokens.push({ kind: 'punct', text: match[3] });
        }
    }
    return tokens;
}

export function translateText(
    rawInput: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[]
): TranslationResult {
    const sourceText = normalizeUnicodeNFC(rawInput || '').trim();
    if (!sourceText) {
        return {
            sourceText: '',
            translatedText: '',
            direction,
            mode: 'empty',
            confidence: 0,
            matchedCount: 0,
            totalCount: 0,
            segments: []
        };
    }

    const index = getPhraseIndex(corpus);
    const exactMap = direction === 'viet_to_ethnic' ? index.vietExact : index.ethnicExact;
    const foldedMap = direction === 'viet_to_ethnic' ? index.vietFolded : index.ethnicFolded;
    const dialectMap = direction === 'ethnic_to_viet' ? index.ethnicDialect : undefined;
    const maxN = Math.max(
        direction === 'viet_to_ethnic' ? Math.max(index.maxVietWords, 3) : index.maxEthnicWords,
        direction === 'ethnic_to_viet' ? 5 : 1
    );

    const lookupVov4Core = (phrase: string): string | undefined => {
        if (direction !== 'ethnic_to_viet') return undefined;
        const key = cleanPhraseKey(phrase);
        if (!key) return undefined;
        return GRAMMAR_FUNCTION_WORDS_ETHNIC_TO_VIET.get(key);
    };

    // 1. Exact full-text match
    const directCore = lookupVov4Core(sourceText);
    const directHit = lookupPhrase(sourceText, exactMap, foldedMap, dialectMap, direction);
    if (directCore) {
        const alternatives = getAlternativesForMatch(sourceText, directCore, directHit, direction, index);
        return {
            sourceText,
            translatedText: directCore,
            direction,
            mode: 'exact',
            confidence: 1,
            matchedCount: 1,
            totalCount: 1,
            primaryEntry: directHit,
            ...(alternatives ? { alternatives } : {}),
            segments: [
                {
                    source: sourceText,
                    target: directCore,
                    matched: true,
                    entry: directHit,
                    pronunciation: directHit?.pronunciation,
                    driveId: directHit?.driveId,
                    ...(alternatives ? { alternatives } : {})
                }
            ]
        };
    }
    if (directHit) {
        const resolved = resolveTargetText(directHit, direction, index, isMetaCrossRef(directHit.viet));
        if (resolved && cleanPhraseKey(resolved) !== cleanPhraseKey(sourceText)) {
            const alternatives = getAlternativesForMatch(sourceText, resolved, directHit, direction, index);
            return {
                sourceText,
                translatedText: resolved,
                direction,
                mode: 'exact',
                confidence: 1,
                matchedCount: 1,
                totalCount: 1,
                primaryEntry: directHit,
                ...(alternatives ? { alternatives } : {}),
                segments: [
                    {
                        source: sourceText,
                        target: resolved,
                        matched: true,
                        entry: directHit,
                        pronunciation: directHit.pronunciation,
                        driveId: directHit.driveId,
                        ...(alternatives ? { alternatives } : {})
                    }
                ]
            };
        }
    }

    // 2. Exact Translation Memory match from bilingual examples
    const tmExactMap = direction === 'viet_to_ethnic' ? index.tmVietExact : index.tmEthnicExact;
    const tmFoldedMap = direction === 'viet_to_ethnic' ? index.tmVietFolded : index.tmEthnicFolded;
    const tmKey = normalizeTmKey(sourceText);
    if (tmKey) {
        let tmHit = tmExactMap.get(tmKey);
        if (!tmHit && !hasDiacritics(tmKey)) {
            const foldedTmKey = normalizeTmFoldedKey(tmKey);
            if (foldedTmKey) {
                tmHit = tmFoldedMap.get(foldedTmKey);
            }
        }
        if (tmHit) {
            return {
                sourceText,
                translatedText: tmHit.target,
                direction,
                mode: 'memory',
                confidence: 1,
                matchedCount: 1,
                totalCount: 1,
                primaryEntry: tmHit.entry,
                segments: [
                    {
                        source: sourceText,
                        target: tmHit.target,
                        matched: true,
                        entry: tmHit.entry,
                        pronunciation: tmHit.entry.pronunciation,
                        driveId: tmHit.entry.driveId
                    }
                ]
            };
        }
    }

    // 3. Clause-aware greedy longest-phrase matching
    const tokens = tokenizeInput(sourceText);
    const segments: TranslationSegment[] = [];
    const outputParts: string[] = [];
    let matchedCount = 0;
    let totalCount = 0;

    let i = 0;
    while (i < tokens.length) {
        const tok = tokens[i];
        if (tok.kind !== 'word') {
            outputParts.push(tok.text);
            if (tok.kind === 'punct') {
                segments.push({
                    source: tok.text,
                    target: tok.text,
                    matched: true,
                    isPunctuation: true
                });
            }
            i += 1;
            continue;
        }

        // Collect contiguous run of words separated only by single spaces (no punctuation/newlines)
        const runWordIndices: number[] = [i];
        let scan = i;
        while (
            runWordIndices.length < maxN &&
            scan + 2 < tokens.length &&
            tokens[scan + 1].kind === 'space' &&
            !/[\r\n]/.test(tokens[scan + 1].text) &&
            tokens[scan + 2].kind === 'word'
        ) {
            scan += 2;
            runWordIndices.push(scan);
        }

        // Detect multi-word proper nouns (e.g. "Dak Ndrung", "Lâm Đồng", "Thị Pyơn", "Đức An")
        // and preserve them verbatim unless the full sequence is an exact dictionary entry.
        if (isTitleCaseWord(tok.text)) {
            const titleRunIndices: number[] = [i];
            let tScan = i;
            while (
                tScan + 2 < tokens.length &&
                tokens[tScan + 1].kind === 'space' &&
                !/[\r\n]/.test(tokens[tScan + 1].text) &&
                tokens[tScan + 2].kind === 'word' &&
                isTitleCaseWord(tokens[tScan + 2].text)
            ) {
                tScan += 2;
                titleRunIndices.push(tScan);
            }
            if (titleRunIndices.length >= 2) {
                const properPhrase = titleRunIndices.map((idx) => tokens[idx].text).join(' ');
                const allExactEthnicWords =
                    direction === 'ethnic_to_viet' &&
                    titleRunIndices.every((idx) => {
                        const wKey = cleanPhraseKey(tokens[idx].text);
                        return Boolean(wKey && (exactMap.has(wKey) || GRAMMAR_FUNCTION_WORDS_ETHNIC_TO_VIET.has(wKey)));
                    });
                if (
                    !allExactEthnicWords &&
                    !lookupVov4Core(properPhrase) &&
                    !lookupPhrase(properPhrase, exactMap, foldedMap, dialectMap, direction)
                ) {
                    outputParts.push(properPhrase);
                    segments.push({
                        source: properPhrase,
                        target: properPhrase,
                        matched: false
                    });
                    totalCount += titleRunIndices.length;
                    i = titleRunIndices[titleRunIndices.length - 1] + 1;
                    continue;
                }
            }
        }

        let matchedEntry: DictionaryEntry | undefined;
        let matchedResolvedGloss = '';
        let matchedWordSpan = 0;
        let matchedSourcePhrase = '';

        for (let span = runWordIndices.length; span >= 1; span -= 1) {
            const candidatePhrase = runWordIndices
                .slice(0, span)
                .map((idx) => tokens[idx].text)
                .join(' ');
            const coreGloss = lookupVov4Core(candidatePhrase);
            const hit = lookupPhrase(candidatePhrase, exactMap, foldedMap, dialectMap, direction);
            if (coreGloss) {
                matchedEntry = hit;
                matchedResolvedGloss = coreGloss;
                matchedWordSpan = span;
                matchedSourcePhrase = candidatePhrase;
                break;
            }
            if (hit) {
                const resolved = resolveTargetText(hit, direction, index, true);
                if (resolved && cleanPhraseKey(resolved) !== cleanPhraseKey(candidatePhrase)) {
                    matchedEntry = hit;
                    matchedResolvedGloss = resolved;
                    matchedWordSpan = span;
                    matchedSourcePhrase = candidatePhrase;
                    break;
                }
            }
        }

        if (matchedWordSpan > 0 && matchedResolvedGloss) {
            const gloss = preserveInitialCase(matchedSourcePhrase, matchedResolvedGloss);
            const alternatives = getAlternativesForMatch(
                matchedSourcePhrase,
                gloss,
                matchedEntry,
                direction,
                index
            );
            outputParts.push(gloss);
            segments.push({
                source: matchedSourcePhrase,
                target: gloss,
                matched: true,
                entry: matchedEntry,
                pronunciation: matchedEntry?.pronunciation,
                driveId: matchedEntry?.driveId,
                ...(alternatives ? { alternatives } : {})
            });
            matchedCount += matchedWordSpan;
            totalCount += matchedWordSpan;
            i = runWordIndices[matchedWordSpan - 1] + 1;
        } else {
            outputParts.push(tok.text);
            segments.push({
                source: tok.text,
                target: tok.text,
                matched: false
            });
            totalCount += 1;
            i += 1;
        }
    }

    const translatedText = outputParts.join('').replace(/[ \t]{2,}/g, ' ').trim();
    const confidence = totalCount > 0 ? Math.round((matchedCount / totalCount) * 100) / 100 : 0;
    const mode: TranslationMode =
        matchedCount === 0
            ? 'unmatched'
            : matchedCount === totalCount
              ? 'phrase'
              : 'partial';

    return {
        sourceText,
        translatedText,
        direction,
        mode,
        confidence,
        matchedCount,
        totalCount,
        segments
    };
}
