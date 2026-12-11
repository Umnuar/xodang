import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import {
    parseFaqRows,
    findFaqAnswer,
    findFaqMatch,
    findTopFaqMatches,
    searchFaqMatches,
    extractLexiconLookupIntent,
    getRandomFaqSuggestions,
    DEFAULT_FAQ_ITEMS,
    type FaqItem
} from '@/services/faq.service';

const CHAT_JSON_PATH = path.resolve(__dirname, '../../public/data/chat.json');
const REAL_CHAT_FAQS = parseFaqRows(
    JSON.parse(fs.readFileSync(CHAT_JSON_PATH, 'utf8')) as string[][]
);

describe('FAQ Service Unit Tests', () => {
    const rawRows = [
        ['Xin chào bằng tiếng Xơ Đăng là gì?', 'Kôh (hoặc Koh eng)'],
        ['Cảm ơn tiếng Xơ Đăng nói thế nào?', 'Mơnê'],
        ['Tạm biệt trong tiếng Xơ Đăng là gì?', 'Tơkla i ia']
    ];

    it('parses raw sheet rows into FaqItem array', () => {
        const faqs = parseFaqRows(rawRows);
        expect(faqs.length).toBe(3);
        expect(faqs[0].question).toBe('Xin chào bằng tiếng Xơ Đăng là gì?');
        expect(faqs[0].answer).toBe('Kôh (hoặc Koh eng)');
    });

    it('falls back to DEFAULT_FAQ_ITEMS if rows are empty', () => {
        const faqs = parseFaqRows([]);
        expect(faqs.length).toBe(DEFAULT_FAQ_ITEMS.length);
    });

    it('uses verified Sedang vocabulary in DEFAULT_FAQ_ITEMS without legacy wrong terms', () => {
        const combined = DEFAULT_FAQ_ITEMS.map((item) => `${item.question} ${item.answer}`).join(' ');
        expect(combined).not.toMatch(/Bơ rơ ha|Hơ măn ơn|Brơi/i);
        expect(combined).toContain('Kôh');
        expect(combined).toContain('Mơnê');
        expect(combined).toContain('Tơkla i ia');
        expect(combined).toContain('Môi ta nhó');
    });

    it('finds answer with case, punctuation, and whitespace insensitivity (Tier 1 exact/folded)', () => {
        const faqs = parseFaqRows(rawRows);
        const exact = findFaqMatch('  xIn chÀo bằng TIẾNG xơ đăng LÀ GÌ?  ', faqs);
        expect(exact?.matchType).toBe('exact');
        expect(exact?.score).toBe(1);
        expect(exact?.item.answer).toBe('Kôh (hoặc Koh eng)');

        const folded = findFaqMatch('xin chao bang tieng xo dang la gi', faqs);
        expect(folded?.matchType).toBe('folded');
        expect(folded?.item.answer).toBe('Kôh (hoặc Koh eng)');
    });

    it('returns null when question is not found', () => {
        const faqs = parseFaqRows(rawRows);
        const ans = findFaqAnswer('Câu hỏi không tồn tại', faqs);
        expect(ans).toBeNull();
    });

    it('provides distinct random suggestions', () => {
        const faqs = parseFaqRows(rawRows);
        const used = new Set<string>();
        const suggestions = getRandomFaqSuggestions(faqs, 2, used);

        expect(suggestions.length).toBe(2);
        expect(used.size).toBe(2);
    });

    it('matches accent-insensitive short keyword queries without false positives', () => {
        const faqs = parseFaqRows(rawRows);
        expect(findFaqAnswer('xin chào', faqs)).toBe('Kôh (hoặc Koh eng)');
        expect(findFaqAnswer('cam on', faqs)).toBe('Mơnê');
        expect(findFaqAnswer('tạm biệt', faqs)).toBe('Tơkla i ia');
        expect(findFaqAnswer('tiếng Xơ Đăng', faqs)).toBeNull();
    });

    describe('Multi-signal natural-language FAQ retrieval on real chat.json', () => {
        it('understands Vietnamese chat shorthand & offline/network synonyms', () => {
            const m1 = findFaqMatch('tắt mạng dùng đc ko', REAL_CHAT_FAQS);
            expect(m1?.item.question).toContain('cần mạng');

            const m2 = findFaqMatch('mất mạng có tra được không', REAL_CHAT_FAQS);
            expect(m2?.item.question).toContain('cần mạng');

            const m3 = findFaqMatch('khong wifi xai dc k', REAL_CHAT_FAQS);
            expect(m3?.item.question).toContain('cần mạng');
        });

        it('understands pricing, installation, dark mode, device, and contact paraphrases', () => {
            expect(findFaqMatch('app nay co free ko', REAL_CHAT_FAQS)?.item.question).toContain('thu phí');
            expect(findFaqMatch('ứng dụng có mất tiền không', REAL_CHAT_FAQS)?.item.question).toContain('thu phí');
            expect(findFaqMatch('bật nền tối sao vậy', REAL_CHAT_FAQS)?.item.question).toContain('chế độ tối');
            expect(findFaqMatch('giao diện dark mode ở đâu', REAL_CHAT_FAQS)?.item.question).toContain('chế độ tối');
            expect(findFaqMatch('cài app lên điện thoại kiểu gì', REAL_CHAT_FAQS)?.item.question).toContain('cài ứng dụng');
            expect(findFaqMatch('chơi trên laptop được ko', REAL_CHAT_FAQS)?.item.question).toContain('máy tính');
            expect(findFaqMatch('liên hệ admin qua facebook', REAL_CHAT_FAQS)?.item.question).toContain('liên hệ');
        });

        it('matches audio, recording, and playback troubleshooting naturally', () => {
            expect(findFaqMatch('không nghe được tiếng phải làm sao', REAL_CHAT_FAQS)?.item.question).toContain('nghe được tiếng');
            expect(findFaqMatch('muốn gửi file mp3 ghi âm', REAL_CHAT_FAQS)?.item.question).toContain('file ghi âm');
            expect(findFaqMatch('sao khong bam nut micro thu am duoc', REAL_CHAT_FAQS)?.item.question).toContain('thu âm');
        });

        it('matches Sedang culture, geography, and language family queries with natural phrasing & typos', () => {
            expect(findFaqMatch('nhà rồng', REAL_CHAT_FAQS)?.item.question).toContain('Nhà Rông');
            expect(findFaqMatch('nha rong de lam gi', REAL_CHAT_FAQS)?.item.question).toContain('Nhà Rông');
            expect(findFaqMatch('xơ đăng ở đâu', REAL_CHAT_FAQS)?.item.question).toContain('sống ở đâu');
            expect(findFaqMatch('nguoi xo dang song o tinh nao', REAL_CHAT_FAQS)?.item.question).toContain('sống ở đâu');
            expect(findFaqMatch('tiếng xơ đăng thuộc ngữ hệ nào', REAL_CHAT_FAQS)?.item.question).toContain('thuộc hệ nào');
            expect(findFaqMatch('văn hóa cồng chiêng', REAL_CHAT_FAQS)?.item.question).toMatch(/Văn hóa đặc trưng|Cồng chiêng/i);
        });

        it('matches pronunciation, diacritics, and grammar queries including answer-body terms and 1-2 char typos', () => {
            expect(findFaqMatch('phụ âm kep', REAL_CHAT_FAQS)?.item.question).toContain('phụ âm ghép');
            expect(findFaqMatch('cách phát am', REAL_CHAT_FAQS)?.item.question).toContain('phát âm');
            expect(findFaqMatch('cách đọc từ tơpui', REAL_CHAT_FAQS)?.item.question).toContain('tơpui');
            expect(findFaqMatch('dấu trăng là gì', REAL_CHAT_FAQS)?.item.question).toContain('dấu trăng');
            expect(findFaqMatch('làm sao nhớ từ vựng lâu quên', REAL_CHAT_FAQS)?.item.question).toContain('lâu quên');
            expect(findFaqMatch('trật tự tính từ trong câu', REAL_CHAT_FAQS)?.item.question).toContain('tính từ');
            expect(findFaqMatch('về làng pơlê', REAL_CHAT_FAQS)?.item.question).toContain('Pơlê');
            expect(findFaqMatch('từ loáng chỉ cây', REAL_CHAT_FAQS)?.item.question).toContain('Loáng');
            // Real 1-char edit-distance typos (not just accent removal)
            expect(findFaqMatch('cách đọc phụ âm ghếp', REAL_CHAT_FAQS)?.item.question).toContain('phụ âm ghép');
            expect(findTopFaqMatches('kon tumm', REAL_CHAT_FAQS, 3)[0]?.item.question).toContain('sống ở đâu');
            expect(findFaqMatch('nghe am thnah khong duoc', REAL_CHAT_FAQS)?.item.question).toContain('nghe được tiếng');
        });

        it('returns ranked top-K matches via findTopFaqMatches / searchFaqMatches', () => {
            const top = findTopFaqMatches('học phát âm từ song tiết', REAL_CHAT_FAQS, 3);
            expect(top.length).toBeGreaterThanOrEqual(2);
            expect(top.length).toBeLessThanOrEqual(3);
            for (let i = 1; i < top.length; i += 1) {
                expect(top[i - 1].score).toBeGreaterThanOrEqual(top[i].score);
            }
            expect(searchFaqMatches('học phát âm từ song tiết', REAL_CHAT_FAQS, 3)).toEqual(top);
        });

        it('rejects gibberish, stop-word-only, and completely off-topic queries without false positives', () => {
            const offTopicQueries = [
                '',
                '   ',
                '???',
                'asdfghjkl',
                'qwerty zxcvbn',
                'tiếng Xơ Đăng',
                'là gì',
                'thời tiết hôm nay ở Mỹ',
                'giá vàng hôm nay bao nhiêu',
                'bóng đá tối nay mấy giờ',
                'mua vé máy bay đi Hà Nội',
                'hà nội ở đâu',
                'loa',
                'constructor',
                'toString',
                '__proto__'
            ];
            for (const query of offTopicQueries) {
                expect(findFaqAnswer(query, REAL_CHAT_FAQS), `unexpected match for "${query}"`).toBeNull();
            }
        });

        it('handles prototype property names safely and invalidates cache on in-place FAQ mutations', () => {
            // Prototype keys must never crash shorthand lookup in either query or FAQ items
            const protoFaqs = parseFaqRows([
                ['Hàm constructor là gì?', 'Giải thích constructor'],
                ['Ứng dụng có cần mạng không?', 'Dùng Offline được']
            ]);
            expect(() => findFaqMatch('constructor toString valueOf', protoFaqs)).not.toThrow();

            // In-place array mutation (middle item replacement & same-length answer edit) must invalidate cache
            const mutableFaqs = parseFaqRows([
                ['Câu hỏi một về âm thanh?', 'Kiểm tra âm lượng loa'],
                ['Câu hỏi hai về nhà rông?', 'Nhà rông của buôn làng'],
                ['Câu hỏi ba về chế độ tối?', 'Bật Dark Mode trên thanh menu'],
                ['Câu hỏi bốn về ngoại tuyến?', 'Dùng tốt khi tắt mạng'],
                ['Câu hỏi năm về liên hệ?', 'Xem Facebook ở cuối trang']
            ]);
            expect(findFaqMatch('nhà rông', mutableFaqs)?.item.question).toContain('nhà rông');

            mutableFaqs[1] = {
                question: 'Câu hỏi hai về cồng chiêng?',
                answer: 'Lễ hội cồng chiêng Tây Nguyên'
            };
            expect(findFaqMatch('nhà rông', mutableFaqs)).toBeNull();
            expect(findFaqMatch('cồng chiêng', mutableFaqs)?.item.question).toContain('cồng chiêng');

            // Same-length edit to first item answer
            mutableFaqs[0] = {
                question: mutableFaqs[0].question,
                answer: 'Kiểm tra micro ghi âm'
            };
            expect(findFaqMatch('micro ghi âm', mutableFaqs)?.item.question).toContain('âm thanh');
        });
    });

    describe('Lexicon lookup intent extraction', () => {
        it('extracts Vietnamese-to-Sedang, Sedang-to-Vietnamese, and direct translate intents cleanly', () => {
            expect(extractLexiconLookupIntent('nhà tiếng xơ đăng là gì?')).toEqual({
                term: 'nhà',
                directionHint: 'viet_to_ethnic',
                isExplicit: true
            });
            expect(extractLexiconLookupIntent('dịch nhà sang tiếng Xơ Đăng')).toEqual({
                term: 'nhà',
                directionHint: 'viet_to_ethnic',
                isExplicit: true
            });
            expect(extractLexiconLookupIntent('dich nha sang tieng xo dang')).toEqual({
                term: 'nha',
                directionHint: 'viet_to_ethnic',
                isExplicit: true
            });
            expect(extractLexiconLookupIntent('nha tieng xo dang la gi')).toEqual({
                term: 'nha',
                directionHint: 'viet_to_ethnic',
                isExplicit: true
            });
            expect(extractLexiconLookupIntent('con gà nói thế nào')).toEqual({
                term: 'con gà',
                directionHint: 'viet_to_ethnic',
                isExplicit: true
            });
            expect(extractLexiconLookupIntent('hngêi là gì?')).toEqual({
                term: 'hngêi',
                directionHint: 'auto',
                isExplicit: true
            });
            expect(extractLexiconLookupIntent('dịch cảm ơn')).toEqual({
                term: 'cảm ơn',
                directionHint: 'auto',
                isExplicit: true
            });
            expect(extractLexiconLookupIntent('dịch hngêi sang tiếng việt')).toEqual({
                term: 'hngêi',
                directionHint: 'ethnic_to_viet',
                isExplicit: true
            });
        });

        it('does not hijack broad app/culture/encyclopedia questions as lexicon lookups', () => {
            expect(extractLexiconLookupIntent('ứng dụng này là gì?')).toBeNull();
            expect(extractLexiconLookupIntent('văn hóa đặc trưng là gì?')).toBeNull();
            expect(extractLexiconLookupIntent('dấu trăng là gì?')).toBeNull();
            expect(extractLexiconLookupIntent('thủ đô là gì?')).toBeNull();
        });

        it('invalidates cached index immediately on in-place edits inside large (>64) FAQ arrays', () => {
            const largeFaqs: FaqItem[] = Array.from({ length: 70 }, (_, idx) => ({
                question: `Câu hỏi mẫu số ${idx} về ngôn ngữ bản địa`,
                answer: `Đây là nội dung giải đáp mặc định số ${idx} cho bộ thử nghiệm lớn.`
            }));
            expect(findFaqAnswer('câu hỏi mật mã đặc biệt', largeFaqs)).toBeNull();
            largeFaqs[1] = {
                question: 'Câu hỏi mật mã đặc biệt là gì?',
                answer: 'Kết quả sau khi cập nhật trực tiếp tại chỉ số 1.'
            };
            expect(findFaqAnswer('câu hỏi mật mã đặc biệt', largeFaqs)).toBe(
                'Kết quả sau khi cập nhật trực tiếp tại chỉ số 1.'
            );
        });
    });
});
