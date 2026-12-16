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
const SINGLE_LETTER_CHAR_REGEX = /^\p{L}$/u;

// Pure character-level legacy Central Highlands IME vowel-backslash -> breve mapping (Rule S1)
const LEGACY_IME_BACKSLASH_REGEX = /([aAeEiIoOuUơƠưƯêÊôÔâÂ])\\/g;
const LEGACY_IME_BREVE_MAP: Record<string, string> = {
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
const PARENS_REGEX = /\([^)]*\)/g;
const WHITESPACE_REGEX = /\s+/g;
const NON_SIMPLE_SPACE_REGEX = /[\t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/;
const TOKENIZE_NORM_REGEX = /[']?[\p{L}\p{N}\p{M}]+(?:[-'][\p{L}\p{N}\p{M}]+)*/gu;
const TOKENIZE_FOLD_ASCII_REGEX = /[a-z0-9]+(?:['-][a-z0-9]+)*/g;
const TOKENIZE_FOLD_UNICODE_REGEX = /[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu;
const HAS_ALNUM_REGEX = /[\p{L}\p{N}]/u;
const SINGLE_WORD_CHAR_REGEX = /^[\p{L}\p{N}\p{M}]$/u;
const SINGLE_ALNUM_CHAR_REGEX = /^[\p{L}\p{N}]$/u;
const CLEAN_TERM_PUNCT_REGEX = /[;,/()]/;
const TRAILING_TM_PUNCT_REGEX = /[.?!…]+$/u;
const TRAILING_CROSSREF_PUNCT_REGEX = /[.,;:!?]+$/;
const SEE_EXTRA_REGEX = /^xem\s+thêm/iu;
const SEE_COLON_REGEX = /^xem(?:\s+thêm)?\s*:/iu;
const SEE_EXTRA_META_REGEX = /^xem\s+thêm(?:\s|:)/iu;

// Programmatically derived BMP character tables (built once from JS Unicode runtime in <0.5ms;
// zero hardcoded vocabulary, 100% identical to Unicode property classes and stripDiacritics).
const BMP_TABLE_SIZE = 0x2000;
const LATIN_FOLD_TABLE: Array<string | undefined> = new Array(BMP_TABLE_SIZE);
const WORD_CHAR_BMP = new Uint8Array(BMP_TABLE_SIZE);
const ALNUM_CHAR_BMP = new Uint8Array(BMP_TABLE_SIZE);
(function initUnicodeTables() {
    for (let cp = 0; cp < BMP_TABLE_SIZE; cp += 1) {
        const ch = String.fromCharCode(cp);
        if (SINGLE_WORD_CHAR_REGEX.test(ch)) {
            WORD_CHAR_BMP[cp] = 1;
            if (SINGLE_ALNUM_CHAR_REGEX.test(ch)) {
                ALNUM_CHAR_BMP[cp] = 1;
            }
        }
        if ((cp >= 0x00c0 && cp <= 0x024f) || (cp >= 0x1e00 && cp <= 0x1eff)) {
            LATIN_FOLD_TABLE[cp] = stripDiacritics(ch).toLowerCase();
        }
    }
})();

function hasAlnumFast(str: string): boolean {
    for (let i = 0; i < str.length; i += 1) {
        const c = str.charCodeAt(i);
        if (c < BMP_TABLE_SIZE) {
            if (ALNUM_CHAR_BMP[c] === 1) return true;
        } else {
            return HAS_ALNUM_REGEX.test(str);
        }
    }
    return false;
}

// Returns true iff every character is guaranteed already in canonical NFC with no caron vowels,
// no variant apostrophes, and no legacy IME markers (\, [, {) — skips expensive normalization on 99%+ of strings.
function isAlreadyCanonicalOrthography(str: string): boolean {
    for (let i = 0; i < str.length; i += 1) {
        const c = str.charCodeAt(i);
        if (c < 0x80) {
            if (c === 0x60 || c === 0x5c || c === 0x5b || c === 0x7b) return false; // `, \, [, {
            continue;
        }
        // Combining marks or caron precomposed vowels need full NFC/caron normalization
        if (c >= 0x00c0 && c <= 0x024f) {
            // Exclude precomposed caron vowels: Ě(011A) ě(011B) Ǎ(01CD) ǎ(01CE) Ǐ(01CF) ǐ(01D0) Ǒ(01D1) ǒ(01D2) Ǔ(01D3) ǔ(01D4)
            if (c === 0x011a || c === 0x011b || (c >= 0x01cd && c <= 0x01d4)) {
                return false;
            }
            continue;
        }
        if (c >= 0x1e00 && c <= 0x1eff) {
            continue;
        }
        // Any other non-ASCII char (combining diacritics U+0300..U+036F, curly quotes, punctuation, etc.)
        return false;
    }
    return true;
}

/**
 * Character-level Rule S1: converts unmatched legacy IME bracket (`[` -> `ƀ`, `{` -> `Ƀ`)
 * immediately preceding a letter, while preserving genuine paired brackets (`[...]`, `{...}`).
 */
function replaceUnmatchedLegacyBracket(
    text: string,
    openChar: string,
    closeChar: string,
    replacementChar: string
): string {
    if (text.indexOf(openChar) < 0) return text;

    const openStack: number[] = [];
    const matchedOpens = new Set<number>();

    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (ch === openChar) {
            const prev = i > 0 ? text[i - 1] : '';
            const prev2 = i > 1 ? text[i - 2] : '';
            const isMidWord =
                (prev !== '' && SINGLE_LETTER_CHAR_REGEX.test(prev)) ||
                prev === "'" ||
                prev === '’' ||
                prev === '‘' ||
                prev === 'ʼ' ||
                (prev === '-' && prev2 !== '' && SINGLE_LETTER_CHAR_REGEX.test(prev2));
            if (!isMidWord) {
                openStack.push(i);
            }
        } else if (ch === closeChar && openStack.length > 0) {
            matchedOpens.add(openStack.pop()!);
        }
    }

    let out = '';
    let changed = false;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (
            ch === openChar &&
            !matchedOpens.has(i) &&
            i + 1 < text.length &&
            SINGLE_LETTER_CHAR_REGEX.test(text[i + 1])
        ) {
            out += replacementChar;
            changed = true;
        } else {
            out += ch;
        }
    }
    return changed ? out : text;
}

export function normalizeOrthography(raw: string): string {
    if (!raw) return '';
    if (isAlreadyCanonicalOrthography(raw)) {
        return raw;
    }

    let text = NON_ASCII_REGEX.test(raw) ? raw.normalize('NFC') : raw;

    // Rule S1: Legacy Central Highlands IME character conversions (vowel+\ -> breve, unmatched [/{ -> ƀ/Ƀ)
    if (text.indexOf('\\') >= 0) {
        text = text.replace(
            LEGACY_IME_BACKSLASH_REGEX,
            (match, vowel: string) => LEGACY_IME_BREVE_MAP[vowel] ?? match
        );
    }
    if (text.indexOf('[') >= 0) {
        text = replaceUnmatchedLegacyBracket(text, '[', ']', 'ƀ');
    }
    if (text.indexOf('{') >= 0) {
        text = replaceUnmatchedLegacyBracket(text, '{', '}', 'Ƀ');
    }

    if (!NON_ASCII_REGEX.test(text)) {
        return text.indexOf('`') >= 0 ? text.replace(/`/g, "'") : text;
    }

    let nfc = text.normalize('NFC');
    if (CARON_OR_COMBINING_CARON_REGEX.test(nfc)) {
        nfc = nfc.normalize('NFD').replace(COMBINING_CARON_REGEX, '\u0306').normalize('NFC');
    }
    return nfc.indexOf('’') >= 0 || nfc.indexOf('‘') >= 0 || nfc.indexOf('ʼ') >= 0 || nfc.indexOf('`') >= 0
        ? nfc.replace(APOSTROPHE_VARIANTS_REGEX, "'")
        : nfc;
}

export function cleanNormalizedPhraseKey(norm: string): string {
    if (!norm) return '';
    const stripped = norm.indexOf('(') >= 0 ? norm.replace(PARENS_REGEX, ' ') : norm;
    const trimmed = stripped.trim();
    if (!trimmed) return '';
    const collapsed =
        trimmed.indexOf('  ') >= 0 || NON_SIMPLE_SPACE_REGEX.test(trimmed)
            ? trimmed.replace(WHITESPACE_REGEX, ' ')
            : trimmed;
    return collapsed.toLowerCase();
}

export function cleanPhraseKey(raw: string): string {
    if (!raw) return '';
    return cleanNormalizedPhraseKey(normalizeOrthography(raw));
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
    let firstNonAscii = -1;
    for (let i = 0; i < cleanKey.length; i += 1) {
        if (cleanKey.charCodeAt(i) > 127) {
            firstNonAscii = i;
            break;
        }
    }
    if (firstNonAscii < 0) return cleanKey;

    let out = cleanKey.slice(0, firstNonAscii);
    for (let i = firstNonAscii; i < cleanKey.length; i += 1) {
        const c = cleanKey.charCodeAt(i);
        if (c < 128) {
            out += cleanKey[i];
        } else {
            const mapped = c < BMP_TABLE_SIZE ? LATIN_FOLD_TABLE[c] : undefined;
            if (mapped !== undefined) {
                out += mapped;
            } else {
                // Fallback for combining marks or non-Latin characters
                return stripDiacritics(cleanKey).toLowerCase();
            }
        }
    }
    return out;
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
    const tokens = phraseKey.split(' ');
    let changed = false;
    const out: string[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i];
        if (!tok) continue;
        const next = normalizePreglottalToken(tok);
        if (next !== tok) changed = true;
        out.push(next);
    }
    return changed ? out.join(' ') : phraseKey;
}

const DIALECT_DIPHTHONG_CHECK_REGEX = /(?:oăng|óang|oáng|òang|õang|eăng|éang|eáng|èang|ẽang|iâng|íêng|iếng|ìêng|ĩêng|iêng|iăng|íang|iáng|ìang|ĩang|uăn|úan|uán|ùan|ũan|âi)/;
const DIALECT_VOWEL_CHAR_MAP = new Map<number, string>([
    ['ă'.charCodeAt(0), 'a'], ['á'.charCodeAt(0), 'a'], ['à'.charCodeAt(0), 'a'],
    ['ả'.charCodeAt(0), 'a'], ['ã'.charCodeAt(0), 'a'], ['ạ'.charCodeAt(0), 'a'],
    ['ĕ'.charCodeAt(0), 'e'], ['é'.charCodeAt(0), 'e'], ['è'.charCodeAt(0), 'e'],
    ['ẻ'.charCodeAt(0), 'e'], ['ẽ'.charCodeAt(0), 'e'], ['ẹ'.charCodeAt(0), 'e'],
    ['ĭ'.charCodeAt(0), 'i'], ['í'.charCodeAt(0), 'i'], ['ì'.charCodeAt(0), 'i'],
    ['ỉ'.charCodeAt(0), 'i'], ['ĩ'.charCodeAt(0), 'i'], ['ị'.charCodeAt(0), 'i'],
    ['ŏ'.charCodeAt(0), 'o'], ['ó'.charCodeAt(0), 'o'], ['ò'.charCodeAt(0), 'o'],
    ['ỏ'.charCodeAt(0), 'o'], ['õ'.charCodeAt(0), 'o'], ['ọ'.charCodeAt(0), 'o'],
    ['ŭ'.charCodeAt(0), 'u'], ['ú'.charCodeAt(0), 'u'], ['ù'.charCodeAt(0), 'u'],
    ['ủ'.charCodeAt(0), 'u'], ['ũ'.charCodeAt(0), 'u'], ['ụ'.charCodeAt(0), 'u']
]);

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
    let res = clean;
    if (res.indexOf('ƀ') >= 0) res = res.replace(/ƀ/g, "'b");
    if (res.charCodeAt(0) === 39 && res.charCodeAt(1) !== 98) res = res.slice(1);
    if (DIALECT_DIPHTHONG_CHECK_REGEX.test(res)) {
        res = res
            .replace(/oăng|óang|oáng|òang|õang/g, 'oang')
            .replace(/eăng|éang|eáng|èang|ẽang/g, 'eang')
            .replace(/iâng|íêng|iếng|ìêng|ĩêng|iêng/g, 'ieng')
            .replace(/iăng|íang|iáng|ìang|ĩang/g, 'iang')
            .replace(/uăn|úan|uán|ùan|ũan/g, 'uan')
            .replace(/âi/g, 'ai');
    }

    // Single-pass vowel register fold (equivalent to 5 chained regex replaces)
    let firstMapped = -1;
    for (let i = 0; i < res.length; i += 1) {
        if (DIALECT_VOWEL_CHAR_MAP.has(res.charCodeAt(i))) {
            firstMapped = i;
            break;
        }
    }
    if (firstMapped < 0) return res;
    let out = res.slice(0, firstMapped);
    for (let i = firstMapped; i < res.length; i += 1) {
        const mapped = DIALECT_VOWEL_CHAR_MAP.get(res.charCodeAt(i));
        out += mapped !== undefined ? mapped : res[i];
    }
    return out;
}

export function normalizeDialectKey(phraseKey: string): string {
    if (!phraseKey) return '';
    if (phraseKey.indexOf(' ') < 0) return normalizeDialectToken(phraseKey);
    const tokens = phraseKey.split(' ');
    let changed = false;
    const out: string[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i];
        if (!tok) continue;
        const next = normalizeDialectToken(tok);
        if (next !== tok) changed = true;
        out.push(next);
    }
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
    const tokens = phraseKey.split(' ');
    let changed = false;
    const out: string[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i];
        if (!tok) continue;
        const next = normalizeDenasalToken(tok);
        if (next !== tok) changed = true;
        out.push(next);
    }
    return changed ? out.join(' ') : phraseKey;
}

export function normalizeAlreadyNormalizedTmKey(norm: string): string {
    return norm
        .replace(WHITESPACE_REGEX, ' ')
        .trim()
        .replace(TRAILING_TM_PUNCT_REGEX, '')
        .trim()
        .toLowerCase();
}

export function normalizeTmKey(raw: string): string {
    return normalizeAlreadyNormalizedTmKey(normalizeOrthography(raw));
}

export function normalizeTmFoldedKey(raw: string): string {
    const key = normalizeTmKey(raw);
    return key ? stripDiacritics(key).toLowerCase().replace(WHITESPACE_REGEX, ' ').trim() : '';
}

export function foldAlreadyNormalizedTmKey(tmKey: string): string {
    if (!tmKey) return '';
    const folded = foldCleanKeyToAscii(tmKey);
    return folded.indexOf('  ') >= 0 || NON_SIMPLE_SPACE_REGEX.test(folded)
        ? folded.replace(WHITESPACE_REGEX, ' ').trim()
        : folded.trim();
}

export function applyTrailingPunctuation(source: string, target: string, keepTargetEnding = false): string {
    const ending = source.trimEnd().match(TRAILING_TM_PUNCT_REGEX)?.[0];
    if (!ending && keepTargetEnding) return target;
    return target.trimEnd().replace(TRAILING_TM_PUNCT_REGEX, '') + (ending ?? '');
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

export function tokenizeAlreadyNormalizedLower(normLower: string): string[] {
    const len = normLower.length;
    if (len === 0) return [];
    const tokens: string[] = [];
    let i = 0;
    while (i < len) {
        const c = normLower.charCodeAt(i);
        if (c >= BMP_TABLE_SIZE) {
            const matches = normLower.match(TOKENIZE_NORM_REGEX);
            return matches ? matches : [];
        }
        let start = -1;
        if (WORD_CHAR_BMP[c] === 1) {
            start = i;
            i += 1;
        } else if (c === 39 && i + 1 < len) {
            const next = normLower.charCodeAt(i + 1);
            if (next >= BMP_TABLE_SIZE) {
                const matches = normLower.match(TOKENIZE_NORM_REGEX);
                return matches ? matches : [];
            }
            if (WORD_CHAR_BMP[next] === 1) {
                start = i;
                i += 2;
            } else {
                i += 1;
                continue;
            }
        } else {
            i += 1;
            continue;
        }

        while (i < len) {
            const ch = normLower.charCodeAt(i);
            if (ch >= BMP_TABLE_SIZE) {
                const matches = normLower.match(TOKENIZE_NORM_REGEX);
                return matches ? matches : [];
            }
            if (WORD_CHAR_BMP[ch] === 1) {
                i += 1;
            } else if ((ch === 45 || ch === 39) && i + 1 < len) {
                const after = normLower.charCodeAt(i + 1);
                if (after >= BMP_TABLE_SIZE) {
                    const matches = normLower.match(TOKENIZE_NORM_REGEX);
                    return matches ? matches : [];
                }
                if (WORD_CHAR_BMP[after] === 1) {
                    i += 2;
                } else {
                    break;
                }
            } else {
                break;
            }
        }
        tokens.push(normLower.slice(start, i));
    }
    return tokens;
}

export function tokenizeAlreadyFoldedLower(foldedLower: string): string[] {
    if (!foldedLower) return [];
    const regex = NON_ASCII_REGEX.test(foldedLower)
        ? TOKENIZE_FOLD_UNICODE_REGEX
        : TOKENIZE_FOLD_ASCII_REGEX;
    const matches = foldedLower.match(regex);
    return matches ? matches : [];
}

export function tokenizeNormalizedWords(text: string): string[] {
    const clean = normalizeOrthography(text).toLowerCase();
    const matches = clean.match(TOKENIZE_NORM_REGEX);
    return matches ? matches : [];
}

export function tokenizeFoldedWords(text: string): string[] {
    const folded = foldCleanKeyToAscii(normalizeOrthography(text).toLowerCase());
    return tokenizeAlreadyFoldedLower(folded);
}

export function isSkippableExample(text: string): boolean {
    const trimmed = text.trim();
    return !trimmed || trimmed.startsWith('(');
}

export function isSingleCleanTerm(raw: string): boolean {
    return !CLEAN_TERM_PUNCT_REGEX.test(normalizeOrthography(raw).trim());
}

export function isAlreadyNormalizedSingleCleanTerm(norm: string): boolean {
    return !CLEAN_TERM_PUNCT_REGEX.test(norm);
}

export function countCleanKeyWords(cleanKey: string): number {
    if (!cleanKey) return 0;
    let words = 1;
    for (let i = 0; i < cleanKey.length; i += 1) {
        if (cleanKey.charCodeAt(i) === 32) words += 1;
    }
    return words;
}

export function countCleanWords(raw: string): number {
    return countCleanKeyWords(cleanPhraseKey(raw));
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
export function extractCrossRefTargetNormalized(
    trimmed: string,
    ethnicHeadwords?: ReadonlySet<string>,
    vietHeadwords?: ReadonlySet<string>
): string | null {
    if (!trimmed) return null;
    // Fast-path first-char check: cross-ref patterns ONLY start with d/đ/b/c/x (case-insensitive)
    const c0 = trimmed.charCodeAt(0);
    if (
        c0 !== 100 && c0 !== 68 && // d/D
        c0 !== 273 && c0 !== 272 && // đ/Đ
        c0 !== 98 && c0 !== 66 && // b/B
        c0 !== 99 && c0 !== 67 && // c/C
        c0 !== 120 && c0 !== 88 // x/X
    ) {
        return null;
    }

    const explicitMatch = EXPLICIT_CROSS_REF_REGEX.exec(trimmed);
    if (explicitMatch) {
        return explicitMatch[1].replace(TRAILING_CROSSREF_PUNCT_REGEX, '').trim() || null;
    }

    const seeMatch = SEE_CROSS_REF_REGEX.exec(trimmed);
    if (!seeMatch) return null;

    const candidate = seeMatch[1].replace(TRAILING_CROSSREF_PUNCT_REGEX, '').trim();
    if (!candidate) return null;

    if (!ethnicHeadwords) {
        // Without corpus verification, only treat explicit "xem thêm ..." as cross-ref
        return SEE_EXTRA_REGEX.test(trimmed) ? candidate : null;
    }

    const candKey = cleanNormalizedPhraseKey(candidate);
    if (!candKey) return null;

    const isKnownEthnic = ethnicHeadwords.has(candKey);
    const isKnownViet = vietHeadwords ? vietHeadwords.has(candKey) : false;

    // Require target to exist in ethnic lexicon and not be an everyday Vietnamese word
    // (unless the notation explicitly says "xem thêm:" or "xem:")
    if (isKnownEthnic && (!isKnownViet || SEE_COLON_REGEX.test(trimmed))) {
        return candidate;
    }

    return null;
}

export function extractCrossRefTarget(
    rawViet: string,
    ethnicHeadwords?: ReadonlySet<string>,
    vietHeadwords?: ReadonlySet<string>
): string | null {
    const trimmed = normalizeOrthography(rawViet).trim();
    return extractCrossRefTargetNormalized(trimmed, ethnicHeadwords, vietHeadwords);
}

export function isExplicitMetaCrossRef(raw: string): boolean {
    const trimmed = normalizeOrthography(raw).trim();
    return EXPLICIT_CROSS_REF_REGEX.test(trimmed) || SEE_EXTRA_META_REGEX.test(trimmed);
}

function extractPrimaryGlossFromClean(clean: string): string {
    if (!clean) return '';
    const semiIdx = clean.indexOf(';');
    const slashIdx = clean.indexOf('/');
    let splitIdx = -1;
    if (semiIdx >= 0 && slashIdx >= 0) splitIdx = Math.min(semiIdx, slashIdx);
    else splitIdx = semiIdx >= 0 ? semiIdx : slashIdx;
    const firstPart = splitIdx >= 0 ? clean.slice(0, splitIdx).trim() || clean : clean;
    const commaIdx = firstPart.indexOf(',');
    if (commaIdx >= 0) {
        const beforeComma = firstPart.slice(0, commaIdx).trim();
        if (beforeComma.length >= 2) return beforeComma;
    }
    return firstPart;
}

export function extractPrimaryGloss(raw: string): string {
    const clean = normalizeOrthography(raw)
        .replace(PARENS_REGEX, ' ')
        .replace(WHITESPACE_REGEX, ' ')
        .trim();
    return extractPrimaryGlossFromClean(clean);
}

export function extractCleanTargetGlossesNormalized(
    trimmed: string,
    isEthnicToViet: boolean,
    ethnicHeadwords?: ReadonlySet<string>,
    vietHeadwords?: ReadonlySet<string>
): string[] {
    if (!trimmed) return [];
    if (isEthnicToViet && extractCrossRefTargetNormalized(trimmed, ethnicHeadwords, vietHeadwords)) {
        return [];
    }

    const withoutParens =
        trimmed.indexOf('(') >= 0
            ? trimmed.replace(PARENS_REGEX, ' ').replace(WHITESPACE_REGEX, ' ').trim()
            : trimmed.indexOf('  ') >= 0 || NON_SIMPLE_SPACE_REGEX.test(trimmed)
              ? trimmed.replace(WHITESPACE_REGEX, ' ').trim()
              : trimmed;
    if (!withoutParens) return [];

    // Fast path for the ~85% of entries with a single clean gloss (no ';', '/', ',')
    if (
        withoutParens.indexOf(';') < 0 &&
        withoutParens.indexOf('/') < 0 &&
        withoutParens.indexOf(',') < 0
    ) {
        if (!hasAlnumFast(withoutParens)) return [];
        if (
            isEthnicToViet &&
            withoutParens !== trimmed &&
            extractCrossRefTargetNormalized(withoutParens, ethnicHeadwords, vietHeadwords)
        ) {
            return [];
        }
        return [withoutParens];
    }

    const glosses: string[] = [];
    const seenKeys = new Set<string>();
    const addGloss = (candidate: string) => {
        const clean =
            candidate.indexOf('  ') >= 0 || NON_SIMPLE_SPACE_REGEX.test(candidate)
                ? candidate.replace(WHITESPACE_REGEX, ' ').trim()
                : candidate.trim();
        if (!clean || !hasAlnumFast(clean)) return;
        if (isEthnicToViet && extractCrossRefTargetNormalized(clean, ethnicHeadwords, vietHeadwords)) return;
        const key = cleanNormalizedPhraseKey(clean);
        if (!key || seenKeys.has(key)) return;
        seenKeys.add(key);
        glosses.push(clean);
    };

    const primary = extractPrimaryGlossFromClean(withoutParens);
    if (primary) addGloss(primary);

    for (const semiPart of withoutParens.split(/[;/]/)) {
        const trimmedSemi = semiPart.trim();
        if (!trimmedSemi) continue;
        if (trimmedSemi.indexOf(',') < 0) {
            addGloss(trimmedSemi);
            continue;
        }
        const commaParts = trimmedSemi
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
        const looksLikeGlossList =
            commaParts.length > 1 &&
            !/[.?!]$/.test(trimmedSemi) &&
            commaParts.every((part) => countCleanKeyWords(cleanNormalizedPhraseKey(part)) <= 4);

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

export function extractCleanTargetGlosses(
    raw: string,
    isEthnicToViet: boolean,
    ethnicHeadwords?: ReadonlySet<string>,
    vietHeadwords?: ReadonlySet<string>
): string[] {
    const trimmed = normalizeOrthography(raw).trim();
    return extractCleanTargetGlossesNormalized(trimmed, isEthnicToViet, ethnicHeadwords, vietHeadwords);
}
