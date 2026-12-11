import { normalizeUnicodeNFC, stripDiacritics } from './dictionary.service';
import { snapshotFallback } from '@snapshot/data';

export interface FaqItem {
    question: string;
    answer: string;
}

export type FaqMatchType = 'exact' | 'folded' | 'semantic' | 'fuzzy';

export interface FaqMatch {
    item: FaqItem;
    score: number;
    matchType: FaqMatchType;
}

export interface LexiconLookupIntent {
    term: string;
    directionHint: 'viet_to_ethnic' | 'ethnic_to_viet' | 'auto';
    isExplicit: boolean;
}

export const DEFAULT_FAQ_ITEMS: FaqItem[] = [
    {
        question: 'Xin chào bằng tiếng Xơ Đăng là gì?',
        answer: 'Xin chào trong tiếng Xơ Đăng là "Kôh" (hoặc "Koh eng" — chào hỏi). Ví dụ: "Kôh kơ eh!" (Xin chào anh/chị!).'
    },
    {
        question: 'Cảm ơn tiếng Xơ Đăng nói thế nào?',
        answer: 'Cảm ơn trong tiếng Xơ Đăng là "Mơnê". Ví dụ: "Mơnê kơ chiĕ!" (Cảm ơn bạn!).'
    },
    {
        question: 'Tạm biệt trong tiếng Xơ Đăng là gì?',
        answer: 'Tạm biệt trong tiếng Xơ Đăng là "Tơkla i ia".'
    },
    {
        question: 'Xin lỗi trong tiếng Xơ Đăng nói thế nào?',
        answer: 'Xin lỗi trong tiếng Xơ Đăng là "Môi ta nhó".'
    },
    {
        question: 'Bạn có khỏe không?',
        answer: '"Chiĕ rơdêi ôh?" (hoặc "Chíêng rơdêi ôh?") nghĩa là "Bạn có khỏe không?".'
    },
    {
        question: 'Ứng dụng có cần mạng không?',
        answer: 'Nhờ công nghệ PWA, bạn vẫn có thể tra cứu từ điển và hỏi đáp đã lưu ngay cả khi Offline (tắt mạng). Khi có mạng, ứng dụng sẽ đồng bộ thêm âm thanh và dữ liệu mới.'
    },
    {
        question: 'Làm sao bật chế độ tối?',
        answer: 'Bạn nhấn vào nút "Dark Mode" (Chế độ tối) trên thanh Menu để chuyển sang giao diện nền tối bảo vệ mắt nhé.'
    },
    {
        question: 'Dân tộc Xơ Đăng sống ở đâu?',
        answer: 'Người Xơ Đăng cư trú tập trung chủ yếu tại vùng Bắc Tây Nguyên (Kon Tum, nay thuộc tỉnh Quảng Ngãi) và một phần ở Quảng Nam.'
    }
];

const DIRECT_ANSWER_THRESHOLD = 0.56;
const SUGGESTION_THRESHOLD = 0.24;

const FAQ_STOP_WORDS = new Set([
    'la', 'gi', 'the', 'nao', 'bang', 'tieng', 'trong', 'xo', 'dang',
    'co', 'khong', 'duoc', 'de', 'lam', 'sao', 'toi', 'ban', 'nay',
    've', 'mot', 'cac', 'oi', 'cho', 'hoi', 'cua', 'minh', 'em', 'anh',
    'chi', 'ad', 'admin', 'bot', 'nhe', 'nha', 'nhi', 'vay', 'a', 'ah',
    'uh', 'da', 'hay', 'va', 'thi', 'ma', 'voi', 'tu', 'khi',
    'nhu', 'se', 'dang', 'bi', 'cai', 'con', 'nguoi', 'muon',
    'can', 'phai', 'dung', 'su', 'cach', 'gium', 'giup', 'xin', 'vui',
    'long', 'xem', 'biet', 'tai', 'vi', 'o', 'den', 'ra',
    'vao', 'len', 'xuong', 'qua', 'lai', 'het', 'rat', 'nhieu', 'it'
]);

// Whole-token Vietnamese chat shorthand expansions stored in a Map (prototype-safe: no Object.prototype collisions)
const CHAT_SHORTHAND_MAP = new Map<string, string>([
    ['ko', 'khong'],
    ['k', 'khong'],
    ['kh', 'khong'],
    ['kg', 'khong'],
    ['hok', 'khong'],
    ['hong', 'khong'],
    ['dc', 'duoc'],
    ['dk', 'duoc'],
    ['bn', 'bao nhieu'],
    ['bnhiu', 'bao nhieu'],
    ['bnhieu', 'bao nhieu'],
    ['ntn', 'the nao'],
    ['tn', 'the nao'],
    ['sd', 'su dung'],
    ['xai', 'su dung'],
    ['app', 'ung dung'],
    ['ud', 'ung dung'],
    ['dt', 'dien thoai'],
    ['dthoai', 'dien thoai'],
    ['mt', 'may tinh'],
    ['pc', 'may tinh'],
    ['laptop', 'may tinh'],
    ['mic', 'micro'],
    ['free', 'mien phi'],
    ['download', 'cai dat'],
    ['offline', 'ngoai tuyen'],
    ['darkmode', 'che do toi'],
    ['quiz', 'trac nghiem'],
    ['flashcard', 'the ghi nho'],
    ['fb', 'facebook'],
    ['ib', 'lien he'],
    ['inbox', 'lien he'],
    ['gg', 'google'],
    ['mk', 'minh'],
    ['mik', 'minh'],
    ['ng', 'nguoi'],
    ['vs', 'voi'],
    ['j', 'gi'],
    ['z', 'vay'],
    ['r', 'roi'],
    ['tks', 'cam on'],
    ['thanks', 'cam on'],
    ['thank', 'cam on'],
    ['hi', 'xin chao'],
    ['hello', 'xin chao'],
    ['bye', 'tam biet']
]);

interface DomainConceptRule {
    tag: string;
    patterns: RegExp[];
}

// High-precision domain concept tags for conversational Vietnamese queries about Sedang & this PWA.
// Concepts are ADDED alongside raw tokens so exact vocabulary always dominates.
const DOMAIN_CONCEPT_RULES: DomainConceptRule[] = [
    {
        tag: '__offline__',
        patterns: [
            /\b(?:ngoai tuyen|tat mang|mat mang|khong co mang|khong mang|khong can mang|can mang|khong wifi|mat wifi|khong internet|mat internet|che do may bay)\b/
        ]
    },
    {
        tag: '__darkmode__',
        patterns: [
            /\b(?:che do toi|dark mode|nen toi|giao dien toi|mau toi|ban dem|chuyen sang toi|giao dien sang toi)\b/
        ]
    },
    {
        tag: '__pricing__',
        patterns: [
            /\b(?:mien phi|thu phi|mat tien|ton tien|tinh phi|tra phi|tra tien|quang cao|phi loi nhuan)\b/
        ]
    },
    {
        tag: '__install__',
        patterns: [
            /\b(?:cai dat|cai ung dung|tai ung dung|tai ve|them vao man hinh chinh|man hinh chinh|cai len dien thoai|cai tren dien thoai)\b/
        ]
    },
    {
        tag: '__audio_record__',
        patterns: [
            /\b(?:thu am|ghi am|giong doc|micro|tai len|file mp3|file wav|mp3|wav)\b/
        ]
    },
    {
        tag: '__audio_playback__',
        patterns: [
            /\b(?:khong nghe duoc|khong co tieng|mat tieng|khong phat am thanh|im lang|loa dien thoai|bat loa|mo loa|nghe duoc tieng|nghe tieng)\b/
        ]
    },
    {
        tag: '__contact__',
        patterns: [
            /\b(?:lien he|tac gia|facebook|email|footer|cuoi trang|bao loi|gop y)\b/
        ]
    },
    {
        tag: '__location__',
        patterns: [
            /\b(?:song o dau|cu tru|o tinh nao|tinh nao|vung nao|kon tum|quang ngai|quang nam|tay nguyen)\b/,
            /\b(?:xo dang|dan toc)\s+(?:song\s+)?o dau\b|\bo dau\b.{0,20}\b(?:dan toc)\b/
        ]
    },
    {
        tag: '__device__',
        patterns: [
            /\b(?:may tinh|may tinh bang|iphone|android|trinh duyet|thiet bi)\b/
        ]
    },
    {
        tag: '__lang_family__',
        patterns: [
            /\b(?:ngu he|thuoc he|nhom ngon ngu|mon khmer|nam a|ho ngon ngu)\b/
        ]
    },
    {
        tag: '__culture__',
        patterns: [
            /\b(?:van hoa|dac trung|cong chieng|le hoi|mung lua moi|dam trau)\b/
        ]
    },
    {
        tag: '__nha_rong__',
        patterns: [/\b(?:nha rong|gia lang|sinh hoat cong dong)\b/]
    },
    {
        tag: '__pronunciation__',
        patterns: [
            /\b(?:phat am|cach doc|doc dung|doc the nao|doc sao|doc nhu the nao|loi phat am)\b/
        ]
    },
    {
        tag: '__consonant_cluster__',
        patterns: [/\b(?:phu am kep|phu am ghep|bl|kr|gl|kl|pr)\b/]
    },
    {
        tag: '__disyllabic__',
        patterns: [/\b(?:song tiet|hai am tiet|am luot|am phu|am chinh)\b/]
    },
    {
        tag: '__diacritics__',
        patterns: [
            /\b(?:dau thanh|dau phu|dau sac|dau trang|dau phay|dau gach noi|gach noi|thanh dieu)\b/
        ]
    },
    {
        tag: '__address_terms__',
        patterns: [/\b(?:xung ho|vai ve|goi ban|goi ong|goi ba)\b/]
    },
    {
        tag: '__learning_tips__',
        patterns: [
            /\b(?:nho tu vung|lau quen|nho nhanh|meo hoc|lo trinh|moi bat dau|bat dau tu dau|hoc tu dau|the ghi nho)\b/
        ]
    },
    {
        tag: '__adjective_pos__',
        patterns: [/\b(?:tinh tu|vi tri.*tinh tu|bo nghia.*danh tu)\b/]
    },
    {
        tag: '__word_order__',
        patterns: [/\b(?:trat tu tu|cau truc cau|chu ngu|dong tu|tan ngu)\b/]
    },
    {
        tag: '__word_formation__',
        patterns: [/\b(?:ghep tu|tu ghep|tu don|tu lay|tu phai sinh|cau tao tu)\b/]
    },
    {
        tag: '__contribute__',
        patterns: [/\b(?:dong gop|gui file|gui tu|bo sung tu)\b/]
    },
    {
        tag: '__quiz_retry__',
        patterns: [/\b(?:tra loi sai|choi lai|lam lai|on tap|qua ai|diem so|trac nghiem)\b/]
    },
    {
        tag: '__count__',
        patterns: [/\b(?:bao nhieu tu|so luong tu|may tu|tong so tu|co may tu)\b/]
    },
    {
        tag: '__greeting__',
        patterns: [/\b(?:xin chao|chao hoi|chao ban)\b/]
    },
    {
        tag: '__thanks__',
        patterns: [/\b(?:cam on|cam ta|tri an)\b/]
    },
    {
        tag: '__goodbye__',
        patterns: [/\b(?:tam biet|hen gap lai)\b/]
    },
    {
        tag: '__apology__',
        patterns: [/\b(?:xin loi|ta loi)\b/]
    }
];

function foldForMatch(text: string): string {
    return stripDiacritics(normalizeUnicodeNFC(text))
        .toLowerCase()
        .replace(/[đĐ]/g, 'd')
        .replace(/['’‘`\-_]/g, ' ')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeExactText(text: string): string {
    return normalizeUnicodeNFC(text)
        .toLowerCase()
        .trim()
        .replace(/[?!.,;:…]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function expandShorthand(foldedText: string): string {
    if (!foldedText) return '';
    const rawTokens = foldedText.split(' ');
    const expanded: string[] = [];
    for (let i = 0; i < rawTokens.length; i += 1) {
        const tok = rawTokens[i];
        if (!tok) continue;
        const mapped = CHAT_SHORTHAND_MAP.get(tok);
        if (mapped !== undefined) {
            if (mapped) expanded.push(...mapped.split(' '));
        } else {
            expanded.push(tok);
        }
    }
    return expanded.join(' ');
}

function extractConcepts(expandedFoldedText: string): string[] {
    if (!expandedFoldedText) return [];
    const concepts: string[] = [];
    for (let i = 0; i < DOMAIN_CONCEPT_RULES.length; i += 1) {
        const rule = DOMAIN_CONCEPT_RULES[i];
        for (let j = 0; j < rule.patterns.length; j += 1) {
            if (rule.patterns[j].test(expandedFoldedText)) {
                concepts.push(rule.tag);
                break;
            }
        }
    }
    return concepts;
}

function extractContentTokensFromExpanded(expandedFoldedText: string): string[] {
    if (!expandedFoldedText) return [];
    return expandedFoldedText
        .split(' ')
        .filter((token) => token.length >= 2 && !FAQ_STOP_WORDS.has(token));
}

function extractBigrams(tokens: string[]): Set<string> {
    const bigrams = new Set<string>();
    for (let i = 0; i + 1 < tokens.length; i += 1) {
        bigrams.add(`${tokens[i]} ${tokens[i + 1]}`);
    }
    return bigrams;
}

function extractCharTrigrams(text: string): Set<string> {
    const clean = text.replace(/\s+/g, ' ').trim();
    const trigrams = new Set<string>();
    if (clean.length < 3) return trigrams;
    const padded = ` ${clean} `;
    for (let i = 0; i + 3 <= padded.length; i += 1) {
        trigrams.add(padded.slice(i, i + 3));
    }
    return trigrams;
}

function diceSimilarity(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let overlap = 0;
    const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
    smaller.forEach((gram) => {
        if (larger.has(gram)) overlap += 1;
    });
    return (2 * overlap) / (a.size + b.size);
}

// Bounded Damerau-Levenshtein distance (returns maxDist + 1 early if exceeded)
const ED_SCRATCH_CAP = 64;
const edPrev2 = new Int32Array(ED_SCRATCH_CAP);
const edPrev1 = new Int32Array(ED_SCRATCH_CAP);
const edCurr = new Int32Array(ED_SCRATCH_CAP);

function boundedEditDistance(a: string, b: string, maxDist: number): number {
    const lenA = a.length;
    const lenB = b.length;
    if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
    if (a === b) return 0;

    const prev2 = lenB + 1 <= ED_SCRATCH_CAP ? edPrev2 : new Int32Array(lenB + 1);
    const prev1 = lenB + 1 <= ED_SCRATCH_CAP ? edPrev1 : new Int32Array(lenB + 1);
    const curr = lenB + 1 <= ED_SCRATCH_CAP ? edCurr : new Int32Array(lenB + 1);

    for (let j = 0; j <= lenB; j += 1) prev1[j] = j;

    for (let i = 1; i <= lenA; i += 1) {
        curr[0] = i;
        let rowMin = curr[0];
        const ca = a.charCodeAt(i - 1);

        for (let j = 1; j <= lenB; j += 1) {
            const cb = b.charCodeAt(j - 1);
            const cost = ca === cb ? 0 : 1;
            let best = prev1[j] + 1; // deletion
            const ins = curr[j - 1] + 1; // insertion
            if (ins < best) best = ins;
            const sub = prev1[j - 1] + cost; // substitution
            if (sub < best) best = sub;

            // Adjacent transposition (Damerau)
            if (
                i > 1 &&
                j > 1 &&
                ca === b.charCodeAt(j - 2) &&
                a.charCodeAt(i - 2) === cb
            ) {
                const trans = prev2[j - 2] + 1;
                if (trans < best) best = trans;
            }

            curr[j] = best;
            if (best < rowMin) rowMin = best;
        }

        if (rowMin > maxDist) return maxDist + 1;
        for (let j = 0; j <= lenB; j += 1) {
            prev2[j] = prev1[j];
            prev1[j] = curr[j];
        }
    }

    return prev1[lenB];
}

function collapseRepeatedChars(str: string): string {
    let hasRepeat = false;
    for (let i = 1; i < str.length; i += 1) {
        if (str.charCodeAt(i) === str.charCodeAt(i - 1)) {
            hasRepeat = true;
            break;
        }
    }
    if (!hasRepeat) return str;
    let out = str[0];
    for (let i = 1; i < str.length; i += 1) {
        if (str.charCodeAt(i) !== str.charCodeAt(i - 1)) {
            out += str[i];
        }
    }
    return out;
}

function isFuzzyTokenMatch(qTok: string, dTok: string, qCollapsed?: string): boolean {
    const lenQ = qTok.length;
    const lenD = dTok.length;
    const minLen = lenQ < lenD ? lenQ : lenD;
    const maxLen = lenQ > lenD ? lenQ : lenD;
    if (maxLen < 4 || minLen < 3) return false;
    // Short 3-4 letter Vietnamese words easily collide across unrelated meanings
    // (e.g. "gia"/"gian", "vang"/"vung"). Allow only repeated-keystroke collapse
    // (e.g. "tumm" -> "tum") or exact adjacent transposition on short words.
    if (minLen <= 4) {
        const cQ0 = qTok.charCodeAt(0);
        const cD0 = dTok.charCodeAt(0);
        if (cQ0 !== cD0) {
            return (
                lenQ === 4 &&
                lenD === 4 &&
                cQ0 === dTok.charCodeAt(1) &&
                qTok.charCodeAt(1) === cD0 &&
                qTok.charCodeAt(2) === dTok.charCodeAt(2) &&
                qTok.charCodeAt(3) === dTok.charCodeAt(3)
            );
        }
        const collapsedQ = qCollapsed !== undefined ? qCollapsed : collapseRepeatedChars(qTok);
        const collapsedD = collapseRepeatedChars(dTok);
        if (collapsedQ === collapsedD && collapsedQ.length >= 3) {
            return true;
        }
        if (lenQ === 4 && lenD === 4) {
            let d0 = -1;
            let d1 = -1;
            let count = 0;
            for (let i = 1; i < 4; i += 1) {
                if (qTok.charCodeAt(i) !== dTok.charCodeAt(i)) {
                    if (count === 0) d0 = i;
                    else if (count === 1) d1 = i;
                    count += 1;
                    if (count > 2) return false;
                }
            }
            return (
                count === 2 &&
                d1 === d0 + 1 &&
                qTok.charCodeAt(d0) === dTok.charCodeAt(d1) &&
                qTok.charCodeAt(d1) === dTok.charCodeAt(d0)
            );
        }
        return false;
    }
    const maxDist = minLen >= 7 ? 2 : 1;
    if (maxLen - minLen > maxDist) return false;
    return boundedEditDistance(qTok, dTok, maxDist) <= maxDist;
}

interface IndexedFaqDoc {
    item: FaqItem;
    exactNormQ: string;
    foldedQ: string;
    expandedQ: string;
    qTokens: string[];
    qUniqueTokens: string[];
    qTokenSet: Set<string>;
    qBigrams: Set<string>;
    qContentStr: string;
    qCharTrigrams: Set<string>;
    qConcepts: Set<string>;
    aTokens: string[];
    aUniqueTokens: string[];
    aTokenSet: Set<string>;
    aBigrams: Set<string>;
    aConcepts: Set<string>;
    totalQIdf: number;
}

interface FaqCorpusIndex {
    length: number;
    fingerprint: number;
    docs: IndexedFaqDoc[];
    idf: Map<string, number>;
    defaultIdf: number;
}

const faqIndexCache = new WeakMap<FaqItem[], FaqCorpusIndex>();

// Exact full-content FNV-1a hash across all FAQ questions and answers so any in-place edit
// at any index or offset invalidates the cached index immediately (~0.08ms for 200 FAQs).
function computeFaqFingerprint(faqs: FaqItem[]): number {
    const len = faqs.length;
    let hash = 2166136261;
    for (let i = 0; i < len; i += 1) {
        const item = faqs[i];
        const q = item.question;
        for (let j = 0; j < q.length; j += 1) {
            hash ^= q.charCodeAt(j);
            hash = Math.imul(hash, 16777619);
        }
        hash ^= 0x1f;
        hash = Math.imul(hash, 16777619);
        const a = item.answer;
        for (let j = 0; j < a.length; j += 1) {
            hash ^= a.charCodeAt(j);
            hash = Math.imul(hash, 16777619);
        }
        hash ^= 0x1e;
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function getFaqIndex(faqs: FaqItem[]): FaqCorpusIndex {
    const fp = computeFaqFingerprint(faqs);
    const cached = faqIndexCache.get(faqs);
    if (cached && cached.length === faqs.length && cached.fingerprint === fp) {
        return cached;
    }

    const docFreq = new Map<string, number>();
    const rawDocs = faqs.map((item) => {
        const exactNormQ = normalizeExactText(item.question);
        const foldedQ = foldForMatch(item.question);
        const expandedQ = expandShorthand(foldedQ);
        const qTokens = extractContentTokensFromExpanded(expandedQ);
        const qTokenSet = new Set(qTokens);
        const qBigrams = extractBigrams(qTokens);
        const qContentStr = qTokens.join(' ');
        const qCharTrigrams = extractCharTrigrams(qContentStr || foldedQ);
        const qConcepts = new Set(extractConcepts(expandedQ));

        const foldedA = foldForMatch(item.answer);
        const expandedA = expandShorthand(foldedA);
        const aTokens = extractContentTokensFromExpanded(expandedA);
        const aTokenSet = new Set(aTokens);
        const aBigrams = extractBigrams(aTokens);
        const aConcepts = new Set(extractConcepts(expandedA));

        const combinedDocTokens = new Set<string>();
        qTokenSet.forEach((t) => combinedDocTokens.add(t));
        aTokenSet.forEach((t) => combinedDocTokens.add(t));
        combinedDocTokens.forEach((t) => {
            docFreq.set(t, (docFreq.get(t) || 0) + 1);
        });

        return {
            item,
            exactNormQ,
            foldedQ,
            expandedQ,
            qTokens,
            qUniqueTokens: Array.from(qTokenSet),
            qTokenSet,
            qBigrams,
            qContentStr,
            qCharTrigrams,
            qConcepts,
            aTokens,
            aUniqueTokens: Array.from(aTokenSet),
            aTokenSet,
            aBigrams,
            aConcepts,
            totalQIdf: 0
        };
    });

    const N = Math.max(1, faqs.length);
    const idf = new Map<string, number>();
    docFreq.forEach((df, token) => {
        // Smoothed BM25-style IDF (always >= 0.35 so tiny 3-item test corpora remain well-scaled)
        const val = Math.max(0.35, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
        idf.set(token, val);
    });
    const defaultIdf = Math.max(0.8, Math.log(1 + (N + 0.5) / 0.5));

    for (let i = 0; i < rawDocs.length; i += 1) {
        const doc = rawDocs[i];
        let total = 0;
        doc.qTokenSet.forEach((t) => {
            total += idf.get(t) ?? defaultIdf;
        });
        doc.totalQIdf = total;
    }

    const index: FaqCorpusIndex = {
        length: faqs.length,
        fingerprint: fp,
        docs: rawDocs,
        idf,
        defaultIdf
    };
    faqIndexCache.set(faqs, index);
    return index;
}

export function parseFaqRows(rows: string[][]): FaqItem[] {
    const items = rows
        .map((row) => ({
            question: normalizeUnicodeNFC(row[0] || '').trim(),
            answer: normalizeUnicodeNFC(row[1] || '').trim()
        }))
        .filter((item) => item.question.length > 0 && item.answer.length > 0);

    return items.length > 0 ? items : [...DEFAULT_FAQ_ITEMS];
}

export function searchFaqMatches(
    query: string,
    faqs: FaqItem[],
    limit: number = 3
): FaqMatch[] {
    if (!query || faqs.length === 0 || limit <= 0) return [];
    const exactNormQuery = normalizeExactText(query);
    if (!exactNormQuery) return [];

    const index = getFaqIndex(faqs);
    const foldedQuery = foldForMatch(query);
    const expandedQuery = expandShorthand(foldedQuery);
    const qTokens = extractContentTokensFromExpanded(expandedQuery);
    const qUniqueTokens = Array.from(new Set(qTokens));
    const qBigrams = extractBigrams(qTokens);
    const qConcepts = extractConcepts(expandedQuery);

    const results: FaqMatch[] = [];
    const matchedDocIndices = new Set<number>();

    // Tier 1: Exact normalized or diacritic-folded full-question match
    for (let i = 0; i < index.docs.length; i += 1) {
        const doc = index.docs[i];
        if (doc.exactNormQ === exactNormQuery) {
            results.push({ item: doc.item, score: 1.0, matchType: 'exact' });
            matchedDocIndices.add(i);
        } else if (foldedQuery && (doc.foldedQ === foldedQuery || doc.expandedQ === expandedQuery)) {
            results.push({ item: doc.item, score: 0.97, matchType: 'folded' });
            matchedDocIndices.add(i);
        }
    }

    // If query consists solely of stop words / punctuation with zero content tokens & zero domain concepts,
    // only Tier 1 exact matches are valid (prevents false positives on "tiếng Xơ Đăng" or "là gì").
    if (qUniqueTokens.length === 0 && qConcepts.length === 0) {
        results.sort((a, b) => b.score - a.score);
        return results.slice(0, limit);
    }

    const qContentStr = qTokens.join(' ');
    const qCharTrigrams = qContentStr.length >= 4 ? extractCharTrigrams(qContentStr) : new Set<string>();

    let totalQueryIdf = 0;
    const qTokenWeights = new Float64Array(qUniqueTokens.length);
    const qCollapsedTokens: string[] = new Array(qUniqueTokens.length);
    for (let i = 0; i < qUniqueTokens.length; i += 1) {
        const w = index.idf.get(qUniqueTokens[i]) ?? index.defaultIdf;
        qTokenWeights[i] = w;
        totalQueryIdf += w;
        qCollapsedTokens[i] = collapseRepeatedChars(qUniqueTokens[i]);
    }

    // Tier 2 & 3: BM25/IDF token + concept + bigram + bounded fuzzy + char 3-gram scoring
    for (let dIdx = 0; dIdx < index.docs.length; dIdx += 1) {
        if (matchedDocIndices.has(dIdx)) continue;
        const doc = index.docs[dIdx];

        let matchedWeight = 0;
        let qExactMatchedWeight = 0;
        let exactQHits = 0;
        let fuzzyQHits = 0;
        let exactAHits = 0;
        let fuzzyAHits = 0;

        for (let qi = 0; qi < qUniqueTokens.length; qi += 1) {
            const qt = qUniqueTokens[qi];
            const w = qTokenWeights[qi];

            if (doc.qTokenSet.has(qt)) {
                matchedWeight += w;
                qExactMatchedWeight += w;
                exactQHits += 1;
                continue;
            }

            let foundFuzzyQ = false;
            if (qt.length >= 3) {
                const qUniq = doc.qUniqueTokens;
                const qc = qCollapsedTokens[qi];
                for (let di = 0; di < qUniq.length; di += 1) {
                    if (isFuzzyTokenMatch(qt, qUniq[di], qc)) {
                        foundFuzzyQ = true;
                        break;
                    }
                }
            }
            if (foundFuzzyQ) {
                matchedWeight += w * 0.8;
                qExactMatchedWeight += w * 0.72;
                fuzzyQHits += 1;
                continue;
            }

            if (doc.aTokenSet.has(qt)) {
                matchedWeight += w * 0.56;
                exactAHits += 1;
                continue;
            }

            if (qt.length >= 3) {
                let foundFuzzyA = false;
                const aUniq = doc.aUniqueTokens;
                const qc = qCollapsedTokens[qi];
                for (let di = 0; di < aUniq.length; di += 1) {
                    if (isFuzzyTokenMatch(qt, aUniq[di], qc)) {
                        foundFuzzyA = true;
                        break;
                    }
                }
                if (foundFuzzyA) {
                    matchedWeight += w * 0.44;
                    fuzzyAHits += 1;
                }
            }
        }

        // Domain concept overlap (question concept hit weighted clearly higher than answer-only hit)
        let conceptCredit = 0;
        let conceptHits = 0;
        if (qConcepts.length > 0) {
            for (let ci = 0; ci < qConcepts.length; ci += 1) {
                const tag = qConcepts[ci];
                if (doc.qConcepts.has(tag)) {
                    conceptCredit += 1.0;
                    conceptHits += 1;
                } else if (doc.aConcepts.has(tag)) {
                    conceptCredit += 0.72;
                    conceptHits += 1;
                }
            }
        }

        const totalTokenHits = exactQHits + fuzzyQHits + exactAHits + fuzzyAHits;
        // Hard anti-false-positive gate: require at least one concrete lexical or domain concept hit
        if (totalTokenHits === 0 && conceptHits === 0) continue;

        const tokenRecall = totalQueryIdf > 0 ? matchedWeight / totalQueryIdf : 0;
        const questionPrecision = doc.totalQIdf > 0 ? qExactMatchedWeight / doc.totalQIdf : 0;
        const conceptRecall = qConcepts.length > 0 ? conceptCredit / qConcepts.length : 0;

        // Contiguous phrase/bigram match bonus
        let qBigramHits = 0;
        let aBigramHits = 0;
        qBigrams.forEach((bg) => {
            if (doc.qBigrams.has(bg)) qBigramHits += 1;
            else if (doc.aBigrams.has(bg)) aBigramHits += 1;
        });
        const bigramBonus =
            Math.min(0.18, qBigramHits * 0.11) + Math.min(0.09, aBigramHits * 0.055);

        // Character 3-gram similarity (secondary tie-breaker + mild typo support)
        const charSim =
            qCharTrigrams.size > 0 && doc.qCharTrigrams.size > 0
                ? diceSimilarity(qCharTrigrams, doc.qCharTrigrams)
                : 0;

        let rawScore = 0;
        if (conceptHits > 0) {
            const lexicalBlend =
                qUniqueTokens.length > 0
                    ? tokenRecall * 0.36 + questionPrecision * 0.16
                    : 0.28;
            rawScore = conceptRecall * 0.56 + lexicalBlend + bigramBonus + charSim * 0.12;
            // Damp incidental concept hit on long off-topic queries with near-zero lexical overlap
            if (qUniqueTokens.length >= 4 && tokenRecall < 0.18 && exactQHits === 0) {
                rawScore *= 0.65;
            }
        } else {
            rawScore =
                tokenRecall * 0.62 +
                questionPrecision * 0.24 +
                bigramBonus +
                charSim * 0.14;
        }

        // Guard against answer-only accidental overlap without question or concept corroboration:
        // - Single-token answer-only hit (e.g. "loa" matching "Loă" inside an answer) stays suggestion-tier only
        // - Multi-word query with only 1 answer-only token hit is heavily damped
        if (conceptHits === 0 && exactQHits === 0 && fuzzyQHits === 0) {
            if (exactAHits + fuzzyAHits <= 1) {
                rawScore = Math.min(rawScore * 0.72, 0.45);
            } else {
                // When multiple query tokens match inside an answer (e.g. "kon tumm"),
                // prefer topical FAQs whose question shares a concept with its answer over tangential mentions.
                let topicalOverlap = false;
                doc.qConcepts.forEach((tag) => {
                    if (doc.aConcepts.has(tag)) topicalOverlap = true;
                });
                if (topicalOverlap) {
                    rawScore += 0.04;
                }
            }
        }

        // Guard against single-token partial match on long multi-word queries without concept match
        if (
            conceptHits === 0 &&
            qUniqueTokens.length >= 3 &&
            totalTokenHits === 1 &&
            questionPrecision < 0.45
        ) {
            rawScore = Math.min(rawScore, 0.42);
        }

        // Guard against scattered single-syllable bag-of-words collisions on multi-word off-topic
        // queries (e.g. "Hà Nội ở đâu" accidentally hitting "Hà Lăng ... nơi ... ở đâu") when there
        // is zero domain-concept match, zero contiguous bigram match, and low question precision.
        if (
            conceptHits === 0 &&
            qUniqueTokens.length >= 2 &&
            qBigramHits === 0 &&
            aBigramHits === 0 &&
            questionPrecision < 0.25
        ) {
            rawScore = Math.min(rawScore, 0.48);
        }

        // Smooth monotonic compression into (0, 0.95) so higher lexical precision always wins ties
        const displayScore =
            rawScore <= 0.85
                ? rawScore
                : 0.85 + 0.1 * (1 - Math.exp(-(rawScore - 0.85) * 2.5));
        const finalScore = Math.min(0.95, Math.round(displayScore * 1000) / 1000);
        if (finalScore >= SUGGESTION_THRESHOLD) {
            const matchType: FaqMatchType =
                conceptHits > 0 || exactQHits > 0 || exactAHits > 0 ? 'semantic' : 'fuzzy';
            results.push({
                item: doc.item,
                score: finalScore,
                matchType
            });
        }
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, limit);
}

export function findTopFaqMatches(
    query: string,
    faqs: FaqItem[],
    limit: number = 3
): FaqMatch[] {
    return searchFaqMatches(query, faqs, limit);
}

export function findFaqMatch(query: string, faqs: FaqItem[]): FaqMatch | null {
    const matches = searchFaqMatches(query, faqs, 1);
    if (matches.length === 0) return null;
    return matches[0].score >= DIRECT_ANSWER_THRESHOLD ? matches[0] : null;
}

export function findFaqAnswer(query: string, faqs: FaqItem[]): string | null {
    return findFaqMatch(query, faqs)?.item.answer ?? null;
}

/**
 * Extracts a dictionary/translation lookup intent from natural Vietnamese chat queries, e.g.:
 * - "nhà tiếng xơ đăng là gì?" -> { term: "nhà", directionHint: "viet_to_ethnic", isExplicit: true }
 * - "dịch nhà sang tiếng Xơ Đăng" -> { term: "nhà", directionHint: "viet_to_ethnic", isExplicit: true }
 * - "dịch kơtŏng sang tiếng Việt" -> { term: "kơtŏng", directionHint: "ethnic_to_viet", isExplicit: true }
 * - "con gà nói thế nào" -> { term: "con gà", directionHint: "viet_to_ethnic", isExplicit: true }
 * - "hngêi là gì?" -> { term: "hngêi", directionHint: "auto", isExplicit: true }
 * - "dịch cảm ơn" -> { term: "cảm ơn", directionHint: "auto", isExplicit: true }
 */
export function extractLexiconLookupIntent(query: string): LexiconLookupIntent | null {
    const cleaned = normalizeUnicodeNFC(query)
        .replace(/[?!.,;:…]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned || cleaned.length > 90) return null;

    const cleanTerm = (raw: string): string =>
        raw
            .replace(/^["'“”‘’«»()[\]]+|["'“”‘’«»()[\]]+$/g, '')
            .replace(
                /^(?:cho\s+(?:mình|minh|tôi|toi|em)\s+(?:hỏi|hoi)\s+)?(?:dịch|dich|tra\s+(?:từ|tu|nghĩa|nghia)|từ|tu|cụm từ|cum tu|câu|cau|chữ|chu|nghĩa của từ|nghia cua tu|nghĩa của|nghia cua|nghĩa từ|nghia tu)\s+/i,
                ''
            )
            .replace(/\s+/g, ' ')
            .trim();

    // Put explicit "dịch/tra <term> sang/qua tiếng Xơ Đăng" FIRST so "dịch" is never captured inside <term>
    const vietToEthnicPatterns: RegExp[] = [
        /^(?:dịch|dich|tra(?:\s+(?:từ|tu))?)(?:\s+(?:giúp|giup|giùm|gium))?\s+(.+?)\s+(?:sang|qua)\s+(?:tiếng|tieng)\s+(?:xơ|xo)\s+(?:đăng|dang)$/i,
        /^(?:cho\s+(?:mình|minh|tôi|toi|em)\s+(?:hỏi|hoi)\s+)?(?:từ\s+|tu\s+|cụm từ\s+|cum tu\s+|chữ\s+|chu\s+)?(.+?)\s+(?:(?:trong|bằng|bang|sang|qua)\s+)?(?:tiếng|tieng)\s+(?:xơ|xo)\s+(?:đăng|dang)(?:\s+(?:là\s+gì|la\s+gi|nói\s+thế\s+nào|noi\s+the\s+nao|nói\s+sao|noi\s+sao|gọi\s+là\s+gì|goi\s+la\s+gi|viết\s+thế\s+nào|viet\s+the\s+nao|viết\s+sao|viet\s+sao|đọc\s+là\s+gì|doc\s+la\s+gi|đọc\s+thế\s+nào|doc\s+the\s+nao))?$/i,
        /^(?:từ\s+|tu\s+|cụm từ\s+|cum tu\s+)?(.+?)\s+(?:(?:tiếng|tieng)\s+(?:xơ|xo)\s+(?:đăng|dang)\s+)?(?:nói\s+thế\s+nào|noi\s+the\s+nao|nói\s+sao|noi\s+sao|gọi\s+là\s+gì|goi\s+la\s+gi)$/i
    ];

    for (const pattern of vietToEthnicPatterns) {
        const match = cleaned.match(pattern);
        if (match && match[1]) {
            const term = cleanTerm(match[1]);
            const words = term.split(/\s+/).filter(Boolean);
            const foldedTerm = foldForMatch(term);
            if (
                term.length >= 1 &&
                words.length <= 6 &&
                !/^(?:tieng|xo|dang|tieng xo dang|la|gi)$/.test(foldedTerm)
            ) {
                return { term, directionHint: 'viet_to_ethnic', isExplicit: true };
            }
        }
    }

    const ethnicToVietPatterns: RegExp[] = [
        /^(?:dịch|dich|tra(?:\s+(?:từ|tu))?)(?:\s+(?:giúp|giup|giùm|gium))?\s+(.+?)\s+(?:sang|qua)\s+(?:tiếng|tieng)\s+(?:việt|viet)$/i,
        /^(?:từ\s+|tu\s+|cụm từ\s+|cum tu\s+)?(.+?)\s+(?:trong\s+)?(?:tiếng|tieng)\s+(?:việt|viet)(?:\s+(?:là\s+gì|la\s+gi|nghĩa\s+là\s+gì|nghia\s+la\s+gi))?$/i
    ];

    for (const pattern of ethnicToVietPatterns) {
        const match = cleaned.match(pattern);
        if (match && match[1]) {
            const term = cleanTerm(match[1]);
            const words = term.split(/\s+/).filter(Boolean);
            if (term.length >= 1 && words.length <= 6) {
                return { term, directionHint: 'ethnic_to_viet', isExplicit: true };
            }
        }
    }

    const directTranslatePatterns: RegExp[] = [
        /^(?:dịch|dich)(?:\s+(?:giúp|giup|giùm|gium))?\s+(.+)$/i,
        /^(?:tra\s+(?:từ|tu|nghĩa|nghia))\s+(.+)$/i,
        /^(?:nghĩa\s+của\s+(?:từ\s+)?|nghia\s+cua\s+(?:tu\s+)?|nghĩa\s+từ\s+|nghia\s+tu\s+)(.+?)(?:\s+(?:là\s+gì|la\s+gi))?$/i,
        /^(?:từ\s+|tu\s+|chữ\s+|chu\s+)?(.+?)\s+(?:(?:có|co)\s+)?(?:nghĩa|nghia)\s+(?:là\s+gì|la\s+gi)$/i
    ];

    for (const pattern of directTranslatePatterns) {
        const match = cleaned.match(pattern);
        if (match && match[1]) {
            const term = cleanTerm(match[1]);
            const words = term.split(/\s+/).filter(Boolean);
            if (term.length >= 1 && words.length <= 6) {
                return { term, directionHint: 'auto', isExplicit: true };
            }
        }
    }

    // Explicit "<từ/chữ> <X> là gì" OR single-word "<X> là gì" (e.g. "hngêi là gì", "pơlê là gì").
    // Avoid hijacking multi-word Vietnamese encyclopedia questions like "thủ đô là gì?" or "ứng dụng này là gì?".
    const explicitWordDefMatch = cleaned.match(/^(?:từ|tu|chữ|chu)\s+(.+?)\s+(?:là\s+gì|la\s+gi)$/i);
    if (explicitWordDefMatch && explicitWordDefMatch[1]) {
        const term = cleanTerm(explicitWordDefMatch[1]);
        const words = term.split(/\s+/).filter(Boolean);
        if (term.length >= 1 && words.length <= 4) {
            return { term, directionHint: 'auto', isExplicit: true };
        }
    }

    const singleWordDefMatch = cleaned.match(/^([^\s]+)\s+(?:là\s+gì|la\s+gi)$/i);
    if (singleWordDefMatch && singleWordDefMatch[1]) {
        const term = cleanTerm(singleWordDefMatch[1]);
        const folded = expandShorthand(foldForMatch(term));
        if (
            term.length >= 2 &&
            extractConcepts(folded).length === 0 &&
            !/^(?:ung|du|he|trang|van|dan|lich|thoi|ai|gi|sao|nao)$/.test(folded)
        ) {
            return { term, directionHint: 'auto', isExplicit: true };
        }
    }

    // Implicit short term lookup (1–3 words without question words or domain FAQ concepts)
    const folded = expandShorthand(foldForMatch(cleaned));
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (
        words.length >= 1 &&
        words.length <= 3 &&
        !/[?？]$/.test(query.trim()) &&
        extractConcepts(folded).length === 0 &&
        !/\b(?:sao|tai sao|lam sao|the nao|o dau|bao nhieu|khi nao|ai|duoc khong|co khong)\b/.test(folded)
    ) {
        return { term: cleanTerm(cleaned), directionHint: 'auto', isExplicit: false };
    }

    return null;
}

export function getRandomFaqSuggestions(
    faqs: FaqItem[],
    count: number = 3,
    usedQuestions: Set<string> = new Set()
): FaqItem[] {
    if (faqs.length === 0) return [];

    let available = faqs.filter((q) => !usedQuestions.has(q.question));
    if (available.length < count) {
        usedQuestions.clear();
        available = [...faqs];
    }

    const shuffled = [...available];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const selected = shuffled.slice(0, count);
    selected.forEach((q) => usedQuestions.add(q.question));
    return selected;
}

export function getInitialFaqItems(): FaqItem[] {
    if (snapshotFallback?.chat && snapshotFallback.chat.length > 0) {
        return parseFaqRows(snapshotFallback.chat);
    }
    return [...DEFAULT_FAQ_ITEMS];
}

export type BotFAQ = FaqItem;
export const pickRandomFaqSuggestions = getRandomFaqSuggestions;
