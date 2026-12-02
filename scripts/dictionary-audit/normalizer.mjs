export function normalizeNfc(text) {
    return String(text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function stripParentheticalNotes(text) {
    return normalizeNfc(String(text ?? '').replace(/\([^)]*\)/g, ' '));
}

export function normalizeLookupKey(text) {
    return stripParentheticalNotes(text)
        .toLowerCase()
        .replace(/[.,!?;:"“”‘’]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function stripToSkeleton(text) {
    return normalizeNfc(text)
        .toLowerCase()
        .replace(/['’`]/g, '')
        .replace(/ƀ/g, 'b')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/[^a-z0-9\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeApostrophes(text) {
    return text.replace(/[’‘`]/g, "'");
}

export function normalizeXoDangVariants(text) {
    const base = normalizeApostrophes(normalizeNfc(text).toLowerCase())
        .replace(/[.,!?;:"“”()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!base) {
        return { exact: '', orthographyUnified: '', dialectUnified: '', skeleton: '' };
    }

    const orthographyUnified = base
        .replace(/ƀ/g, "'b")
        .replace(/\b'b([aeiouyơưêôâă])/g, "'b$1")
        .replace(/híêng/g, 'hiáng')
        .replace(/hiăng/g, 'hiáng')
        .replace(/hĭăng/g, 'hiáng')
        .replace(/hiă(?!ng)/g, 'hiáng')
        .replace(/tơdróang/g, 'tơdroăng')
        .replace(/tơdrôang/g, 'tơdroăng')
        .replace(/tơdroă(?!ng)/g, 'tơdroăng')
        .replace(/vâ\b/g, 'va')
        .replace(/\bôi\b/g, 'ối')
        .replace(/ě/g, 'ĕ')
        .replace(/ǒ/g, 'ŏ')
        .replace(/ǎ/g, 'ă')
        .replace(/ǐ/g, 'ĭ')
        .replace(/ǔ/g, 'ŭ');

    const dialectUnified = orthographyUnified
        .split(/\s+/)
        .map((tok) => {
            if (tok === "'bă") return "'báng";
            if (tok === 'mă') return 'máng';
            if (tok === 'kŏ') return 'kóng';
            if (tok === 'rơteă') return 'rơtéang';
            if (tok === 'aŏ') return 'ám';
            if (tok === 'pơtaŏ') return 'pơtám';
            if (tok === 'leŏ' || tok === 'lĕm') return 'lém';
            if (tok === 'tơmeŏ' || tok === 'tơmeăm') return 'tơméam';
            if (tok === 'tiŏ') return 'tíng';
            if (tok === 'puĭ' || tok === 'pŭn') return 'pún';
            if (tok === 'kuĕ' || tok === 'kuăn') return 'kuán';
            if (tok === 'ngaĭ') return 'ngán';
            if (tok === 'liĕ' || tok === 'liăn') return 'lián';
            if (tok === 'loă') return 'lóang';
            if (tok === 'veă') return 'véang';
            if (tok === 'tơdroă') return 'tơdróang';
            if (tok === 'cheăng') return 'chéang';
            if (tok === 'têa') return 'tea';
            if (tok === 'kŏng' || tok === 'kông') return tok;
            if (tok.endsWith('ă')) return `${tok.slice(0, -1)}áng`;
            if (tok.endsWith('ŏ')) return `${tok.slice(0, -1)}óng`;
            return tok;
        })
        .join(' ');

    return {
        exact: base,
        orthographyUnified,
        dialectUnified,
        skeleton: stripToSkeleton(dialectUnified)
    };
}

export function tokenizeXoDang(text) {
    const cleaned = normalizeApostrophes(normalizeNfc(text).toLowerCase())
        .replace(/ƀ/g, "'b");
    const tokens = cleaned.match(/[']?[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) || [];
    return tokens.map((t) => t.replace(/^-|-$/g, '')).filter(Boolean);
}

const VALID_PAIRED_ELLIPSIS_TERMS = new Set([
    'rế... rế',
    'hai... iêh',
    'to... xo',
    'xo, to... xo',
    'ôh ti xê to...',
    'ôh tá xê to...',
    'chía... ia',
    'me... xun'
]);

const PERMITTED_INTERNATIONAL_LOANS = new Set([
    'internet',
    'facebook',
    'taxi',
    'robot',
    'vali',
    'video',
    'youtube',
    'zalo',
    'vietgap',
    'covid',
    'km',
    'kg',
    'ha',
    'radio',
    'tivi'
]);

export function detectFormattingIssues(row, sheetName, isHeaderRow = false) {
    const issues = [];
    const viRaw = normalizeNfc(row[0] ?? '');
    const xdRaw = normalizeNfc(row[1] ?? '');
    const phonRaw = normalizeNfc(row[2] ?? '');
    const exViRaw = normalizeNfc(row[4] ?? '');
    const exXdRaw = normalizeNfc(row[5] ?? '');
    const topicRaw = normalizeNfc(row[6] ?? '');

    if (isHeaderRow) {
        if (sheetName === 'Tu_Dien' && viRaw === 'ư') {
            issues.push('HEADER_TYPO_A1');
        }
        return issues;
    }

    if (!viRaw) issues.push('EMPTY_HEADWORD_VI');
    if (!xdRaw) issues.push('EMPTY_TARGET_XD');
    if (!phonRaw) issues.push('MISSING_PHONETIC');
    if (!topicRaw) issues.push('MISSING_TOPIC');
    if (!exViRaw && !exXdRaw) {
        issues.push('MISSING_EXAMPLE_PAIR');
    } else if (!exViRaw || !exXdRaw) {
        issues.push('PARTIAL_EXAMPLE');
    }

    const metaRegex = /(in đè lên|ví dụ ở đây|lỗi sách|ví dụ cho từ|bị thiếu|không rõ từ|ghi chú:)/i;
    if (metaRegex.test(xdRaw) || metaRegex.test(exXdRaw) || metaRegex.test(phonRaw)) {
        issues.push('META_COMMENT_LEAK');
    }

    if (/[ěǒǎǐǔĚǑǍǏǓ]/.test(`${xdRaw} ${exXdRaw}`)) {
        issues.push('CARON_INSTEAD_OF_BREVE');
    }

    const xdLower = normalizeApostrophes(xdRaw.toLowerCase());
    if (/(?:\.\.\.|…)/.test(xdRaw)) {
        const isValidPattern = [...VALID_PAIRED_ELLIPSIS_TERMS].some((p) => xdLower.includes(p))
            || /\b[a-zà-ỹơưđơ̆ŏĕăẽõũọ́ẹịŭĭâêôƀ']+\.\.\.\s*[a-zà-ỹơưđơ̆ŏĕăẽõũọ́ẹịŭĭâêôƀ']+/i.test(xdLower);
        if (!isValidPattern || xdLower.endsWith('...') || xdLower.endsWith('…')) {
            issues.push('TRUNCATED_HEADWORD_ELLIPSIS');
        }
    }

    if (/(?:\.\.\.|…)/.test(exViRaw) || /(?:\.\.\.|…)/.test(exXdRaw)) {
        issues.push('TRUNCATED_EXAMPLE_ELLIPSIS');
    }

    if (/[,;]$/.test(exXdRaw) || /[,;]$/.test(exViRaw)) {
        issues.push('TRAILING_PUNCT_IN_EXAMPLE');
    }

    if (viRaw && xdRaw) {
        const viNorm = normalizeLookupKey(viRaw);
        const xdNorm = normalizeLookupKey(xdRaw);
        if (viNorm && viNorm === xdNorm && !PERMITTED_INTERNATIONAL_LOANS.has(xdNorm)) {
            issues.push('IDENTICAL_VI_XD_POSSIBLE_UNTRANSLATED');
        }
    }

    if (/\b(?:tieu hoc|thuong xuyen|giao duc|su nghiep|phuong phap)\b/i.test(`${xdRaw} ${exXdRaw}`)) {
        issues.push('UNACCENTED_VIETNAMESE_LEAK');
    }

    if (String(row[1] ?? '').trimEnd() !== String(row[1] ?? '') || String(row[0] ?? '').trimEnd() !== String(row[0] ?? '')) {
        issues.push('TRAILING_WHITESPACE');
    }

    return issues;
}
