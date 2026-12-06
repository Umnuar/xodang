import { describe, it, expect } from 'vitest';
import { translateText } from '@/services/translation.service';
import { selectRelevantExamples } from '@/services/ai-translation.service';
import type { DictionaryEntry } from '@/services/dictionary.service';

const SAMPLE_CORPUS: DictionaryEntry[] = [
    { viet: 'xin chào', ethnic: 'bơ rơ ha', pronunciation: 'bơ rơ ha', driveId: 'aud-hello' },
    { viet: 'đi vào', ethnic: 'lám tung', pronunciation: 'lám tung', driveId: 'aud-go-into' },
    { viet: 'rừng', ethnic: 'bri', pronunciation: 'bri', driveId: 'aud-forest' },
    { viet: 'nước', ethnic: 'đak', pronunciation: 'đak', driveId: 'aud-water' },
    { viet: 'uống nước', ethnic: 'ngă đak', pronunciation: 'ngă đak', driveId: 'aud-drink-water' },
    { viet: 'tôi', ethnic: 'á', pronunciation: 'á' },
    { viet: 'nhà', ethnic: 'hnam', pronunciation: 'hnam', driveId: 'aud-house' }
];

describe('Bidirectional Offline Translation Engine', () => {
    it('returns exact match with audio and confidence 1', () => {
        const res = translateText('xin chào', 'viet_to_ethnic', SAMPLE_CORPUS);
        expect(res.mode).toBe('exact');
        expect(res.confidence).toBe(1);
        expect(res.translatedText).toBe('bơ rơ ha');
        expect(res.segments).toHaveLength(1);
        expect(res.segments[0].driveId).toBe('aud-hello');
    });

    it('translates multi-word sentences using greedy longest-phrase matching and preserves punctuation', () => {
        const res = translateText('Tôi uống nước, đi vào rừng.', 'viet_to_ethnic', SAMPLE_CORPUS);
        expect(res.mode).toBe('phrase');
        expect(res.confidence).toBe(1);
        expect(res.translatedText).toBe('Á ngă đak, lám tung bri.');
        const matchedWords = res.segments.filter((s) => !s.isPunctuation);
        expect(matchedWords.map((s) => s.target)).toEqual(['Á', 'ngă đak', 'lám tung', 'bri']);
    });

    it('supports reverse ethnic_to_viet translation and accent-insensitive fallback', () => {
        const res = translateText('lam tung bri', 'ethnic_to_viet', SAMPLE_CORPUS);
        expect(res.mode).toBe('phrase');
        expect(res.translatedText).toBe('đi vào rừng');
    });

    it('handles partial matches cleanly without dropping unknown words', () => {
        const res = translateText('tôi thích rừng', 'viet_to_ethnic', SAMPLE_CORPUS);
        expect(res.mode).toBe('partial');
        expect(res.matchedCount).toBe(2);
        expect(res.totalCount).toBe(3);
        expect(res.translatedText).toBe('á thích bri');
        const unmatched = res.segments.filter((s) => !s.matched);
        expect(unmatched).toHaveLength(1);
        expect(unmatched[0].source).toBe('thích');
    });

    it('returns empty and unmatched states cleanly', () => {
        expect(translateText('   ', 'viet_to_ethnic', SAMPLE_CORPUS).mode).toBe('empty');
        const unknown = translateText('xyzabc', 'viet_to_ethnic', SAMPLE_CORPUS);
        expect(unknown.mode).toBe('unmatched');
        expect(unknown.confidence).toBe(0);
    });

    it('normalizes curly apostrophes (U+2019) inside Xơ Đăng words like mơ’nui', () => {
        const corpus: DictionaryEntry[] = [
            ...SAMPLE_CORPUS,
            { viet: 'ban đêm', ethnic: "mơ'nui" }
        ];
        const res = translateText('a mơ’nui', 'ethnic_to_viet', corpus);
        expect(res.translatedText).toContain('ban đêm');
    });

    it('follows dictionary cross-reference notes instead of leaking "Dạng viết khác của ..."', () => {
        const corpus: DictionaryEntry[] = [
            { viet: 'Dạng viết khác của rơngêi', ethnic: 'rơngê' },
            { viet: 'giỏi, hay', ethnic: 'rơngêi' }
        ];
        const res = translateText('rơngê', 'ethnic_to_viet', corpus);
        expect(res.translatedText).toBe('giỏi');
        expect(res.translatedText).not.toContain('Dạng viết khác');
    });

    it('does not fold-match short diacritic words or mistranslate multi-word proper nouns', () => {
        const corpus: DictionaryEntry[] = [
            { viet: 'Bí đao', ethnic: 'thi' },
            { viet: 'Lớp học', ethnic: 'lam' },
            { viet: 'Nước', ethnic: 'dak' },
            { viet: 'tỉnh', ethnic: 'kong pơlê' },
            { viet: 'xóm', ethnic: 'pơlê' }
        ];
        const res = translateText('ối pơlê Dak Ndrung, kong pơlê Lâm Đồng, Thị Pyơn', 'ethnic_to_viet', corpus);
        expect(res.translatedText).toContain('Dak Ndrung');
        expect(res.translatedText).toContain('Lâm Đồng');
        expect(res.translatedText).toContain('Thị Pyơn');
        expect(res.translatedText).not.toContain('Bí đao');
        expect(res.translatedText).not.toContain('Lớp học');
    });

    it('bridges VOV4 (Tu Mơ Rông) and Đăk Tô (2008) dialect orthography without false positives', () => {
        const corpus: DictionaryEntry[] = [
            { viet: 'chuyện', ethnic: 'tơdróang' },
            { viet: 'trở thành', ethnic: 'chíêng' },
            { viet: 'đã', ethnic: 'hiáng' }
        ];
        const res = translateText('tơdroăng hiăng chiâng', 'ethnic_to_viet', corpus);
        expect(res.mode).toBe('phrase');
        expect(res.translatedText).toBe('chuyện đã trở thành');
    });

    it('retrieves most relevant bilingual few-shot examples for AI RAG', () => {
        const corpus: DictionaryEntry[] = [
            {
                viet: 'rừng',
                ethnic: 'bri',
                exampleViet: 'Họ đi vào rừng lấy củi.',
                exampleEthnic: 'Vâi lăm tung bri xo long.'
            },
            {
                viet: 'nhà',
                ethnic: 'hnam',
                exampleViet: 'Nhà của tôi ở gần suối.',
                exampleEthnic: 'Hnam dêi á ối kơtêk đak.'
            }
        ];
        const examples = selectRelevantExamples('Vâi lăm tung bri', 'ethnic_to_viet', corpus, 3);
        expect(examples).toHaveLength(1);
        expect(examples[0].source).toContain('tung bri');
        expect(examples[0].target).toContain('đi vào rừng');
    });
});
