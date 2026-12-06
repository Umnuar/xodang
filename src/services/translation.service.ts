import {
    normalizeUnicodeNFC,
    stripDiacritics,
    type DictionaryEntry,
    type SearchDirection
} from './dictionary.service';

export type TranslationMode = 'exact' | 'phrase' | 'partial' | 'unmatched' | 'empty';

export interface TranslationSegment {
    source: string;
    target: string;
    matched: boolean;
    entry?: DictionaryEntry;
    pronunciation?: string;
    driveId?: string;
    isPunctuation?: boolean;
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
}

export interface TranslationProvider {
    name: string;
    translate: (
        text: string,
        direction: SearchDirection,
        corpus: DictionaryEntry[]
    ) => Promise<TranslationResult> | TranslationResult;
}

interface PhraseIndex {
    sourceLength: number;
    vietExact: Map<string, DictionaryEntry>;
    vietFolded: Map<string, DictionaryEntry>;
    ethnicExact: Map<string, DictionaryEntry>;
    ethnicFolded: Map<string, DictionaryEntry>;
    maxVietWords: number;
    maxEthnicWords: number;
}

const phraseIndexCache = new WeakMap<DictionaryEntry[], PhraseIndex>();
const MAX_NGRAM_WORDS = 6;
const WORD_OR_PUNCT_REGEX = /(['‘’ʼ]?[\p{L}\p{N}\p{M}]+(?:[-'’‘ʼ][\p{L}\p{N}\p{M}]+)*)|(\s+)|([^\p{L}\p{N}\p{M}\s]+)/gu;
const CROSS_REF_REGEX = /^(?:dạng viết khác của|biến thể của|cách viết khác của|xem(?:\s+thêm)?)\s+(.+)$/iu;

// High-frequency Xơ Đăng VOV4 function words & journalistic phrases.
// Checked ahead of ambiguous single-word homonyms so sentences read accurately.
const VOV4_CORE_ETHNIC_TO_VIET: ReadonlyMap<string, string> = new Map([
    ['rơngêi ting ting', 'hát dân ca'],
    ['rơngê ting ting', 'hát dân ca'],
    ['ngế nhân ưu tũ', 'Nghệ nhân Ưu tú'],
    ['pơtê mơhriâm', 'nghỉ học'],
    ['mơ\'nui măng tĩng', 'buổi tối rảnh rỗi'],
    ['hnoăng cheăng', 'công việc'],
    ['tơnêi têa', 'Nhà nước'],
    ['pôk pơto', 'phong tặng'],
    ['pêi pro', 'thực hiện'],
    ['tơdjâk troh', 'liên quan đến'],
    ['hnê mơhno', 'truyền dạy'],
    ['mơhno', 'truyền dạy'],
    ['mơhriâm', 'học tập'],
    ['jâ', 'bà'],
    ['liăn', 'tiền'],
    ['lăm', 'đi'],
    ['túa lĕm tro', 'nét đẹp văn hóa'],
    ['túa lem tro', 'nét đẹp văn hóa'],
    ['hdrông kuăn ngo', 'đồng bào dân tộc thiểu số'],
    ['kuăn pơlê hdrông kuăn ngo', 'người dân các dân tộc thiểu số'],
    ['ngế pơkuâ hngêi trung', 'hiệu trưởng'],
    ['hngêi trung hnê hriâm', 'trường học'],
    ['hngêi trung', 'trường học'],
    ['râ má môi', 'tiểu học'],
    ['râ má péa', 'THCS'],
    ['râ mấ péa', 'THCS'],
    ['ăm \'nâi', 'cho biết'],
    ['tơdroăng rêh ối', 'đời sống'],
    ['rêh ối', 'đời sống'],
    ['mơđah tơbleăng', 'trưng bày'],
    ['hâk tơngăm', 'tự hào'],
    ['hâk vâ', 'vui mừng'],
    ['rak vế', 'gìn giữ'],
    ['tơdjuôm ivá', 'chung sức'],
    ['chêng koăng', 'cồng chiêng'],
    ['kong pơlê', 'tỉnh'],
    ['ôh tá xê', 'không chỉ là'],
    ['ôh tá', 'không'],
    ['tung mê', 'trong đó'],
    ['ki hên', 'phần lớn'],
    ['mâu vâi', 'các bạn'],
    ['môi tiah', 'như là'],
    ['rơtế amê', 'bên cạnh đó'],
    ['rơtế ƀă', 'cùng với'],
    ['mâu kế tơmeăm', 'các vật dụng'],
    ['kế tơmeăm', 'đồ vật'],
    ['pơtê hriâm', 'ra chơi'],
    ['chôu pơtê hriâm', 'giờ ra chơi'],
    ['ngăn xêh', 'thật sự'],
    ['á', 'tôi'],
    ['ai', 'có'],
    ['cho', 'là'],
    ['dêi', 'của'],
    ['tung', 'trong'],
    ['ƀă', 'và'],
    ['bă', 'và'],
    ['mê', 'đó'],
    ['ngế', 'người'],
    ['mơngế', 'người'],
    ['môi', 'một'],
    ['péa', 'hai'],
    ['pếa', 'hai'],
    ['hên', 'nhiều'],
    ['lĕm', 'đẹp'],
    ['lem', 'đẹp'],
    ['hriâm', 'học'],
    ['hnê', 'dạy'],
    ['kuăn', 'con'],
    ['hdrông', 'dân tộc'],
    ['châ', 'được'],
    ['vâ', 'muốn'],
    ['xuân', 'cũng'],
    ['khât', 'rất'],
    ['rơtế', 'cùng nhau'],
    ['rak', 'giữ gìn'],
    ['vế', 'lại'],
    ['tơdroăng', 'công việc'],
    ['nôkố', 'hiện nay'],
    ['mâu', 'các'],
    ['vâi', 'bạn'],
    ['pơkuâ', 'quản lý'],
    ['tơtrŏng', 'chú trọng'],
    ['mơjiâng', 'xây dựng'],
    ['pakĭng', 'bên cạnh'],
    ['cheăng', 'công việc'],
    ['mơdêk', 'nâng cao'],
    ['rơkê', 'chất lượng'],
    ['veăng', 'tham gia'],
    ['tơhrâ', 'quyết tâm'],
    ['tơdjuôm', 'chung tay'],
    ['ivá', 'sức lực'],
    ['hâk', 'vui'],
    ['drêng', 'khi'],
    ['tơná', 'mình'],
    ['kô', 'sẽ'],
    ['ki', 'mà'],
    ['rêm', 'mỗi'],
    ['pơlê', 'làng'],
    ['cheăm', 'xã'],
    ['hmâ', 'thường'],
    ['chê', 'gắn liền'],
    ['troh', 'đến'],
    ['tíu', 'nơi'],
    ['tơmeăm', 'vật dụng'],
    ['xúa', 'dùng'],
    ['kơƀeăng', 'góc'],
    ['tăng', 'nghe'],
    ['tơkŭm', 'tập trung'],
    ['tơdrá', 'điệu'],
    ['prôa', 'đàn'],
    ['proâ', 'đàn'],
    ['tiô', 'theo'],
    ['tơngăm', 'tự hào'],
    ['ngăn', 'rất'],
    ['tơviah', 'quen thuộc'],
    ['\'na', 'về'],
    ['\'nâi', 'biết'],
    ['ăm', 'cho'],
    ['a', 'ở'],
    ['ối', 'còn'],
    ['hiăng', 'đã'],
    ['tŏn', 'được'],
    ['o', 'em'],
    ['pú', 'bạn'],
    ['lâm', 'lớp'],
    ['hok tro', 'học sinh']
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

function shouldPreferCandidate(next: DictionaryEntry, current: DictionaryEntry | undefined, direction: SearchDirection): boolean {
    if (!current) return true;
    const nextIsMeta = direction === 'ethnic_to_viet' && isMetaCrossRef(next.viet);
    const curIsMeta = direction === 'ethnic_to_viet' && isMetaCrossRef(current.viet);
    if (nextIsMeta !== curIsMeta) return !nextIsMeta;

    const nextHasAudio = Boolean(next.driveId && next.driveId.trim());
    const curHasAudio = Boolean(current.driveId && current.driveId.trim());
    if (nextHasAudio !== curHasAudio) return nextHasAudio;

    const nextSourceLen = (direction === 'viet_to_ethnic' ? next.viet : next.ethnic).length;
    const curSourceLen = (direction === 'viet_to_ethnic' ? current.viet : current.ethnic).length;
    if (nextSourceLen !== curSourceLen) return nextSourceLen < curSourceLen;

    const nextTargetLen = (direction === 'viet_to_ethnic' ? next.ethnic : next.viet).length;
    const curTargetLen = (direction === 'viet_to_ethnic' ? current.ethnic : current.viet).length;
    return nextTargetLen < curTargetLen;
}

function registerTermVariants(
    rawText: string,
    entry: DictionaryEntry,
    exactMap: Map<string, DictionaryEntry>,
    foldedMap: Map<string, DictionaryEntry>,
    direction: SearchDirection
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

    for (const key of candidates) {
        const wordCount = key.split(' ').filter(Boolean).length;
        if (wordCount > maxWords) maxWords = Math.min(wordCount, MAX_NGRAM_WORDS);

        if (shouldPreferCandidate(entry, exactMap.get(key), direction)) {
            exactMap.set(key, entry);
        }

        const folded = cleanFoldedKey(key);
        if (folded && shouldPreferCandidate(entry, foldedMap.get(folded), direction)) {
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
    const ethnicFolded = new Map<string, DictionaryEntry>();
    let maxVietWords = 1;
    let maxEthnicWords = 1;

    for (const entry of corpus) {
        if (!entry || !entry.viet || !entry.ethnic) continue;
        const vw = registerTermVariants(entry.viet, entry, vietExact, vietFolded, 'viet_to_ethnic');
        const ew = registerTermVariants(entry.ethnic, entry, ethnicExact, ethnicFolded, 'ethnic_to_viet');
        if (vw > maxVietWords) maxVietWords = vw;
        if (ew > maxEthnicWords) maxEthnicWords = ew;
        if (entry.vov4Variant) {
            const vovW = registerTermVariants(entry.vov4Variant, entry, ethnicExact, ethnicFolded, 'ethnic_to_viet');
            if (vovW > maxEthnicWords) maxEthnicWords = vovW;
        }
    }

    const built: PhraseIndex = {
        sourceLength: corpus.length,
        vietExact,
        vietFolded,
        ethnicExact,
        ethnicFolded,
        maxVietWords,
        maxEthnicWords
    };
    phraseIndexCache.set(corpus, built);
    return built;
}

function preserveInitialCase(source: string, target: string): string {
    if (!source || !target) return target;
    const firstSrc = source[0];
    if (firstSrc === firstSrc.toUpperCase() && firstSrc !== firstSrc.toLowerCase()) {
        return target[0].toUpperCase() + target.slice(1);
    }
    return target;
}

function lookupPhrase(
    phrase: string,
    exactMap: Map<string, DictionaryEntry>,
    foldedMap: Map<string, DictionaryEntry>
): DictionaryEntry | undefined {
    const exactKey = cleanPhraseKey(phrase);
    if (!exactKey) return undefined;
    const direct = exactMap.get(exactKey);
    if (direct) return direct;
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
    corpus: DictionaryEntry[],
    vov4Glossary?: ReadonlyMap<string, string>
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
    const maxN = Math.max(
        direction === 'viet_to_ethnic' ? index.maxVietWords : index.maxEthnicWords,
        direction === 'ethnic_to_viet' ? 5 : 1
    );

    const lookupVov4Core = (phrase: string): string | undefined => {
        if (direction !== 'ethnic_to_viet') return undefined;
        const key = cleanPhraseKey(phrase);
        if (!key) return undefined;
        return VOV4_CORE_ETHNIC_TO_VIET.get(key);
    };

    const lookupVov4Fallback = (phrase: string): string | undefined => {
        if (direction !== 'ethnic_to_viet' || !vov4Glossary || vov4Glossary.size === 0) return undefined;
        const key = cleanPhraseKey(phrase);
        if (!key) return undefined;
        const hit = vov4Glossary.get(key);
        if (!hit || cleanPhraseKey(hit) === key) return undefined;
        return hit;
    };

    // 1. Exact full-text match
    const directCore = lookupVov4Core(sourceText);
    const directHit = lookupPhrase(sourceText, exactMap, foldedMap);
    if (directCore) {
        return {
            sourceText,
            translatedText: directCore,
            direction,
            mode: 'exact',
            confidence: 1,
            matchedCount: 1,
            totalCount: 1,
            primaryEntry: directHit,
            segments: [
                {
                    source: sourceText,
                    target: directCore,
                    matched: true,
                    entry: directHit,
                    pronunciation: directHit?.pronunciation,
                    driveId: directHit?.driveId
                }
            ]
        };
    }
    if (directHit) {
        const resolved = resolveTargetText(directHit, direction, index, isMetaCrossRef(directHit.viet));
        if (resolved && cleanPhraseKey(resolved) !== cleanPhraseKey(sourceText)) {
            return {
                sourceText,
                translatedText: resolved,
                direction,
                mode: 'exact',
                confidence: 1,
                matchedCount: 1,
                totalCount: 1,
                primaryEntry: directHit,
                segments: [
                    {
                        source: sourceText,
                        target: resolved,
                        matched: true,
                        entry: directHit,
                        pronunciation: directHit.pronunciation,
                        driveId: directHit.driveId
                    }
                ]
            };
        }
    }

    // 2. Clause-aware greedy longest-phrase matching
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
                if (!lookupVov4Core(properPhrase) && !lookupPhrase(properPhrase, exactMap, foldedMap)) {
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
            const hit = lookupPhrase(candidatePhrase, exactMap, foldedMap);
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
            const fallbackGloss = lookupVov4Fallback(candidatePhrase);
            if (fallbackGloss) {
                matchedEntry = undefined;
                matchedResolvedGloss = fallbackGloss;
                matchedWordSpan = span;
                matchedSourcePhrase = candidatePhrase;
                break;
            }
        }

        if (matchedWordSpan > 0 && matchedResolvedGloss) {
            const gloss = preserveInitialCase(matchedSourcePhrase, matchedResolvedGloss);
            outputParts.push(gloss);
            segments.push({
                source: matchedSourcePhrase,
                target: gloss,
                matched: true,
                entry: matchedEntry,
                pronunciation: matchedEntry?.pronunciation,
                driveId: matchedEntry?.driveId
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
