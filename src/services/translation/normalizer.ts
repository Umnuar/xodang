import { normalizeUnicodeNFC, stripDiacritics } from '../dictionary.service';
import type { RawToken } from './types';

/**
 * Pure orthographic, tokenization, and structural metadata normalization.
 * Contains ZERO hardcoded Vietnamese or Xơ Đăng vocabulary words, phrase maps,
 * or preferred-sense tables. All transformations are strictly character-level,
 * Unicode-level, or phonological-orthography rules.
 */

const WORD_OR_PUNCT_REGEX =
    /([+-]?\d+\p{L}[\p{L}\p{N}\p{M}]*|[+-]?\d+(?:[.,:/-]\d+)*%?)|(['‘’ʼ]?[\p{L}\p{N}\p{M}]+(?:[-'’‘ʼ][\p{L}\p{N}\p{M}]+)*)|(\s+)|([^\p{L}\p{N}\p{M}\s]+)/gu;

const EXPLICIT_CROSS_REF_REGEX =
    /^(?:dạng viết khác của|biến thể của|cách viết khác của)\s+(.+)$/iu;

const SEE_CROSS_REF_REGEX = /^xem(?:\s+thêm)?(?:\s*:\s*|\s+)(.+)$/iu;

// Fast check: only run NFD -> caron-to-breve -> NFC when the string actually contains
// a precomposed caron vowel or combining caron (U+030C) or non-ASCII combining sequence.
const CARON_OR_COMBINING_CARON_REGEX = /[ěǒǎǐǔĚǑǍǏǓ\u030C]/;
const COMBINING_CARON_REGEX = /\u030C/g;
const APOSTROPHE_VARIANTS_REGEX = /[’‘ʼ`]/g;
const INTERNAL_HYPHEN_REGEX = /(?<=[\p{L}\p{M}])-(?=[\p{L}\p{M}])/gu;

// Pure orthographic shape markers for Sedang syllables (presyllable structure Cơ-, preglottal ƀ/'C,
// breve vowels, or diphthongs with register marks). Token-local only — operates on lowercased keys.
const SEDANG_PREGLOTTAL_MARKER_REGEX = /ƀ|(?:^|\s)'[a-z\u00c0-\u024f\u1e00-\u1eff]/;
const SEDANG_DIALECT_TOKEN_REGEX =
    /^(?:[tpkmrhl]ơ-?)|[ƀăĕĭŏŭ]|^'[a-z\u00c0-\u024f\u1e00-\u1eff]|(?:oăng|óang|oáng|òang|õang|eăng|éang|eáng|èang|ẽang|iâng|íêng|iếng|ìêng|ĩêng|iăng|íang|iáng|ìang|ĩang|uăn|úan|uán|ùan|ũan)/;
const DIALECT_REGISTER_CODA_REGEX =
    /[ăáàảãạĕéèẻẽẹĭíìỉĩịŏóòỏõọŭúùủũụ](?:ng|[mn])$/;

const PURE_NUMBER_REGEX = /^(?:[+-]?\d+(?:[.,:/-]\d+)*%?)$/;
const CODE_IDENTIFIER_REGEX = /^(?=.*\p{L})(?=.*\d)[\p{L}\d]+(?:[-_./][\p{L}\d]+)*$/u;

const NON_ASCII_REGEX = /[^\x00-\x7f]/;

export function normalizeOrthography(raw: string): string {
    if (!raw) return '';
    if (!NON_ASCII_REGEX.test(raw)) {
        return raw.indexOf('`') >= 0 ? raw.replace(/`/g, "'") : raw;
    }
    let nfc = raw.normalize('NFC');
    if (CARON_OR_COMBINING_CARON_REGEX.test(nfc)) {
        nfc = nfc.normalize('NFD').replace(COMBINING_CARON_REGEX, '\u0306').normalize('NFC');
    }
    return nfc.indexOf('’') >= 0 || nfc.indexOf('‘') >= 0 || nfc.indexOf('ʼ') >= 0 || nfc.indexOf('`') >= 0
        ? nfc.replace(APOSTROPHE_VARIANTS_REGEX, "'")
        : nfc;
}

export function cleanPhraseKey(raw: string): string {
    if (!raw) return '';
    const norm = normalizeOrthography(raw);
    const stripped = norm.indexOf('(') >= 0 ? norm.replace(/\([^)]*\)/g, ' ') : norm;
    return stripped.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function hasDiacritics(text: string): boolean {
    if (!text) return false;
    // Fast ASCII check: pure ASCII has zero diacritics
    let hasNonAscii = false;
    for (let i = 0; i < text.length; i += 1) {
        if (text.charCodeAt(i) > 127) {
            hasNonAscii = true;
            break;
        }
    }
    if (!hasNonAscii) return false;
    const clean = normalizeOrthography(text).toLowerCase();
    return stripDiacritics(clean).toLowerCase() !== clean;
}

export function foldCleanKeyToAscii(cleanKey: string): string {
    if (!cleanKey) return '';
    // Fast ASCII path: skip NFD allocation when already pure ASCII
    let isAscii = true;
    for (let i = 0; i < cleanKey.length; i += 1) {
        if (cleanKey.charCodeAt(i) > 127) {
            isAscii = false;
            break;
        }
    }
    if (isAscii) return cleanKey;
    return stripDiacritics(cleanKey).toLowerCase();
}

export function cleanFoldedKey(raw: string): string {
    const key = cleanPhraseKey(raw);
    if (!key) return '';
    return foldCleanKeyToAscii(key);
}

export function foldInternalHyphens(key: string): string {
    if (key.indexOf('-') < 0) return key;
    return key.replace(INTERNAL_HYPHEN_REGEX, '');
}

/**
 * Narrow orthographic equivalence: preglottal ƀ <-> 'b and leading glottal apostrophe.
 * Strictly narrower than full dialect neutralization to minimize collisions.
 */
export function normalizePreglottalToken(token: string): string {
    const lower = foldInternalHyphens(token);
    if (!SEDANG_PREGLOTTAL_MARKER_REGEX.test(lower)) return lower;
    return lower
        .replace(/ƀ/g, "'b")
        .replace(/^'(?=[^b])/u, '');
}

export function normalizePreglottalKey(phraseKey: string): string {
    if (!phraseKey || (phraseKey.indexOf('ƀ') < 0 && phraseKey.indexOf("'") < 0)) return phraseKey;
    if (phraseKey.indexOf(' ') < 0) return normalizePreglottalToken(phraseKey);
    const tokens = phraseKey.split(' ').filter(Boolean);
    let changed = false;
    const out = tokens.map((tok) => {
        const next = normalizePreglottalToken(tok);
        if (next !== tok) changed = true;
        return next;
    });
    return changed ? out.join(' ') : phraseKey;
}

/**
 * Token-local Sedang dialect orthographic normalization (Đăk Tô 2008 <-> Tu Mơ Rông / VOV4).
 * Applies phonological vowel/register equivalences ONLY to tokens carrying Sedang orthographic
 * markers, ensuring Vietnamese words and proper nouns remain untouched.
 */
export function normalizeDialectToken(token: string): string {
    const clean = foldInternalHyphens(token);
    if (!SEDANG_DIALECT_TOKEN_REGEX.test(clean) && !DIALECT_REGISTER_CODA_REGEX.test(clean)) return clean;

    // Preserve preglottal 'b (distinct phoneme from plain b in Sedang phonology) while
    // unifying ƀ <-> 'b and stripping stray leading glottal marks before non-b consonants.
    return clean
        .replace(/ƀ/g, "'b")
        .replace(/^'(?=[^b])/u, '')
        .replace(/oăng|óang|oáng|òang|õang/g, 'oang')
        .replace(/eăng|éang|eáng|èang|ẽang/g, 'eang')
        .replace(/iâng|íêng|iếng|ìêng|ĩêng|iêng/g, 'ieng')
        .replace(/iăng|íang|iáng|ìang|ĩang/g, 'iang')
        .replace(/uăn|úan|uán|ùan|ũan/g, 'uan')
        .replace(/âi/g, 'ai')
        .replace(/[ăáàảãạ]/g, 'a')
        .replace(/[ĕéèẻẽẹ]/g, 'e')
        .replace(/[ĭíìỉĩị]/g, 'i')
        .replace(/[ŏóòỏõọ]/g, 'o')
        .replace(/[ŭúùủũụ]/g, 'u');
}

export function normalizeDialectKey(phraseKey: string): string {
    if (!phraseKey) return '';
    if (phraseKey.indexOf(' ') < 0) return normalizeDialectToken(phraseKey);
    const tokens = phraseKey.split(' ').filter(Boolean);
    let changed = false;
    const out = tokens.map((tok) => {
        const next = normalizeDialectToken(tok);
        if (next !== tok) changed = true;
        return next;
    });
    return changed ? out.join(' ') : phraseKey;
}

const DENASAL_SUFFIX_REGEX = /(?:ă|ăng|áng|ŏ|ŏng|óng)$/;

/**
 * Token-local denasolaryngealisation equivalence (Smith 1979, Sedang Grammar Ch. 5):
 * Tu Mơ Rông/VOV4 short glottalized vowel endings (-ă/-ŏ) <-> Đăk Tô nasal codas (-ăng/-áng/-ŏng/-óng).
 * Strictly gated to tokens with explicit Sedang preglottal/presyllable/breve markers and matching
 * short-breve/nasal coda shape so open-vowel acute words (e.g. 'bá) and Vietnamese words (e.g. Hằng)
 * never collide.
 */
export function normalizeDenasalToken(token: string): string {
    const clean = foldInternalHyphens(token);
    if (!clean || !DENASAL_SUFFIX_REGEX.test(clean)) return clean;

    const hasStrongSedangMarker =
        /ƀ|^'b|^(?:[tpkmrhl]ơ)|(?:oă|eă|iă|uă|ă|ŏ)$/.test(clean);
    if (!hasStrongSedangMarker) return clean;

    const preglottalUnified = clean
        .replace(/ƀ/g, "'b")
        .replace(/^'(?=[^b])/u, '')
        .replace(/oăng|óang|oáng/g, 'oă')
        .replace(/eăng|éang|eáng/g, 'eă')
        .replace(/iăng|íang|iáng/g, 'iă')
        .replace(/ăng|áng/g, 'ă')
        .replace(/ŏng|óng/g, 'ŏ');

    return preglottalUnified;
}

export function normalizeDenasalKey(phraseKey: string): string {
    if (!phraseKey) return '';
    if (phraseKey.indexOf(' ') < 0) return normalizeDenasalToken(phraseKey);
    const tokens = phraseKey.split(' ').filter(Boolean);
    let changed = false;
    const out = tokens.map((tok) => {
        const next = normalizeDenasalToken(tok);
        if (next !== tok) changed = true;
        return next;
    });
    return changed ? out.join(' ') : phraseKey;
}

export function normalizeTmKey(raw: string): string {
    return normalizeOrthography(raw)
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.?!…]+$/u, '')
        .trim()
        .toLowerCase();
}

export function normalizeTmFoldedKey(raw: string): string {
    const key = normalizeTmKey(raw);
    return key ? stripDiacritics(key).toLowerCase().replace(/\s+/g, ' ').trim() : '';
}

export function applyTrailingPunctuation(source: string, target: string, keepTargetEnding = false): string {
    const ending = source.trimEnd().match(/[.?!…]+$/u)?.[0];
    if (!ending && keepTargetEnding) return target;
    return target.trimEnd().replace(/[.?!…]+$/u, '') + (ending ?? '');
}

export function tokenizeInput(text: string): RawToken[] {
    const normalized = normalizeUnicodeNFC(text);
    const tokens: RawToken[] = [];
    WORD_OR_PUNCT_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = WORD_OR_PUNCT_REGEX.exec(normalized)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (match[1] || match[2]) {
            tokens.push({ kind: 'word', text: match[1] || match[2], start, end });
        } else if (match[3]) {
            tokens.push({ kind: 'space', text: match[3], start, end });
        } else if (match[4]) {
            tokens.push({ kind: 'punct', text: match[4], start, end });
        }
    }
    return tokens;
}

export function tokenizeNormalizedWords(text: string): string[] {
    const clean = normalizeOrthography(text).toLowerCase();
    const matches = clean.match(/[']?[\p{L}\p{N}\p{M}]+(?:[-'][\p{L}\p{N}\p{M}]+)*/gu);
    return matches ? matches : [];
}

export function tokenizeFoldedWords(text: string): string[] {
    const folded = stripDiacritics(normalizeOrthography(text).toLowerCase());
    const matches = folded.match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu);
    return matches ? matches : [];
}

export function isSkippableExample(text: string): boolean {
    const trimmed = text.trim();
    return !trimmed || trimmed.startsWith('(');
}

export function isSingleCleanTerm(raw: string): boolean {
    return !/[;,/()]/.test(normalizeOrthography(raw).trim());
}

export function countCleanWords(raw: string): number {
    return cleanPhraseKey(raw).split(' ').filter(Boolean).length;
}

export function isTitleCaseWord(word: string): boolean {
    return /^\p{Lu}\p{M}*\p{Ll}[\p{Ll}\p{M}]*(?:[-'’‘ʼ]\p{Ll}[\p{Ll}\p{M}]*)*$/u.test(word);
}

export function isAllCapsAcronym(word: string): boolean {
    if (!word || word.length < 2) return false;
    return word === word.toUpperCase() && word !== word.toLowerCase() && /[\p{L}]/u.test(word);
}

export function isProtectedLiteralToken(word: string): boolean {
    return PURE_NUMBER_REGEX.test(word) || CODE_IDENTIFIER_REGEX.test(word.replace(/^[+-]/, ''));
}

export function hasTitleCaseWords(text: string): boolean {
    return /^\p{Lu}/u.test(text) && /\s/u.test(text) && text.split(/\s+/).every(isTitleCaseWord);
}

export function preserveInitialCase(source: string, target: string): string {
    if (!source || !target) return target;
    const display = hasTitleCaseWords(target) ? target.toLowerCase() : target;
    const firstSrc = source[0];
    if (firstSrc === firstSrc.toUpperCase() && firstSrc !== firstSrc.toLowerCase()) {
        return display[0].toUpperCase() + display.slice(1);
    }
    if (!/\s/u.test(display) && isAllCapsAcronym(display)) return display;
    return display[0].toLowerCase() + display.slice(1);
}

/**
 * Structural dictionary cross-reference extractor.
 * Explicit editorial markers ("dạng viết khác của", "biến thể của", "cách viết khác của")
 * always resolve as cross-references. Short "xem <target>" notes are only treated as
 * cross-references when `<target>` is a known ethnic headword AND NOT a standalone Vietnamese
 * headword, preventing real Vietnamese phrases like "Xem phim" or "Xem lại" from being dropped.
 */
export function extractCrossRefTarget(
    rawViet: string,
    ethnicHeadwords?: ReadonlySet<string>,
    vietHeadwords?: ReadonlySet<string>
): string | null {
    const trimmed = normalizeOrthography(rawViet).trim();
    if (!trimmed) return null;

    const explicitMatch = EXPLICIT_CROSS_REF_REGEX.exec(trimmed);
    if (explicitMatch) {
        return explicitMatch[1].replace(/[.,;:!?]+$/, '').trim() || null;
    }

    const seeMatch = SEE_CROSS_REF_REGEX.exec(trimmed);
    if (!seeMatch) return null;

    const candidate = seeMatch[1].replace(/[.,;:!?]+$/, '').trim();
    if (!candidate) return null;

    if (!ethnicHeadwords) {
        // Without corpus verification, only treat explicit "xem thêm ..." as cross-ref
        return /^xem\s+thêm/iu.test(trimmed) ? candidate : null;
    }

    const candKey = cleanPhraseKey(candidate);
    if (!candKey) return null;

    const isKnownEthnic = ethnicHeadwords.has(candKey);
    const isKnownViet = vietHeadwords ? vietHeadwords.has(candKey) : false;

    // Require target to exist in ethnic lexicon and not be an everyday Vietnamese word
    // (unless the notation explicitly says "xem thêm:" or "xem:")
    if (isKnownEthnic && (!isKnownViet || /^xem(?:\s+thêm)?\s*:/iu.test(trimmed))) {
        return candidate;
    }

    return null;
}

export function isExplicitMetaCrossRef(raw: string): boolean {
    const trimmed = normalizeOrthography(raw).trim();
    return EXPLICIT_CROSS_REF_REGEX.test(trimmed) || /^xem\s+thêm(?:\s|:)/iu.test(trimmed);
}

export function extractPrimaryGloss(raw: string): string {
    const clean = normalizeOrthography(raw)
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

export function extractCleanTargetGlosses(
    raw: string,
    isEthnicToViet: boolean,
    ethnicHeadwords?: ReadonlySet<string>,
    vietHeadwords?: ReadonlySet<string>
): string[] {
    const trimmed = normalizeOrthography(raw).trim();
    if (!trimmed) return [];
    if (isEthnicToViet && extractCrossRefTarget(trimmed, ethnicHeadwords, vietHeadwords)) {
        return [];
    }

    const withoutParens = trimmed.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!withoutParens) return [];

    const glosses: string[] = [];
    const seenKeys = new Set<string>();
    const addGloss = (candidate: string) => {
        const clean = candidate.replace(/\s+/g, ' ').trim();
        if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return;
        if (isEthnicToViet && extractCrossRefTarget(clean, ethnicHeadwords, vietHeadwords)) return;
        const key = cleanPhraseKey(clean);
        if (!key || seenKeys.has(key)) return;
        seenKeys.add(key);
        glosses.push(clean);
    };

    const primary = extractPrimaryGloss(withoutParens);
    if (primary) addGloss(primary);

    for (const semiPart of withoutParens.split(/[;/]/)) {
        const trimmedSemi = semiPart.trim();
        if (!trimmedSemi) continue;
        const commaParts = trimmedSemi
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
        const looksLikeGlossList =
            commaParts.length > 1 &&
            !/[.?!]$/.test(trimmedSemi) &&
            commaParts.every((part) => countCleanWords(part) <= 4);

        if (looksLikeGlossList) {
            for (const commaPart of commaParts) {
                addGloss(commaPart);
            }
        } else {
            addGloss(trimmedSemi);
        }
    }

    return glosses;
}
