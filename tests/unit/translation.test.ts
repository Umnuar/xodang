import { describe, it, expect } from 'vitest';
import {
    translateText,
    findSimilarMemoryMatches,
    getAlternativeMeanings
} from '@/services/translation.service';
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

    it('learns primary senses from bilingual example statistics and round-trips homonyms cleanly without hardcoded overrides', () => {
        const realisticCorpus: DictionaryEntry[] = [
            {
                viet: 'bố',
                ethnic: 'Pa',
                pronunciation: 'Pa',
                driveId: 'aud-pa',
                exampleViet: 'Bố đi làm | Bố ăn cơm | Bố ở nhà',
                exampleEthnic: 'Pa lám pêi | Pa ka hme | Pa ối hngêi'
            },
            { viet: 'Chào hỏi', ethnic: 'Koh eng', pronunciation: 'Koh eng', driveId: 'aud-koh-eng' },
            {
                viet: 'cảm ơn',
                ethnic: 'Mơnê',
                pronunciation: 'Mơ-nê',
                driveId: 'aud-mone',
                exampleViet: 'Cảm ơn bạn',
                exampleEthnic: 'Mơnê chiĕ'
            },
            {
                viet: 'cơm',
                ethnic: 'hme',
                pronunciation: 'hme',
                driveId: 'aud-hme',
                exampleViet: 'Xin cơm',
                exampleEthnic: 'pa hme'
            },
            {
                viet: 'chào',
                ethnic: 'kôh',
                exampleViet: 'Chào bạn | Chào bố | Nó vẫy tay chào',
                exampleEthnic: 'Kôh chiĕ | Kôh pa | Gá kơpah kŏ kôh'
            },
            { viet: 'thờ', ethnic: 'kôh', pronunciation: 'cố' },
            { viet: 'vái', ethnic: 'kôh', pronunciation: 'cố' },
            { viet: 'xin', ethnic: 'pa', pronunciation: 'pa' },
            { viet: 'mời', ethnic: 'pơto' },
            {
                viet: 'bạn',
                ethnic: 'Chiĕ',
                driveId: 'aud-ban',
                exampleViet: 'Bạn đi học',
                exampleEthnic: 'Chiĕ lám hok'
            }
        ];

        const fwd = translateText('chào', 'viet_to_ethnic', realisticCorpus);
        expect(fwd.mode).toBe('exact');
        expect(fwd.translatedText).toBe('kôh');

        const back = translateText(fwd.translatedText, 'ethnic_to_viet', realisticCorpus);
        expect(back.mode).toBe('exact');
        expect(back.translatedText).toBe('chào');

        // Exact TM match for greeting sentence and clean round-trip
        const sentenceFwd = translateText('Chào bạn', 'viet_to_ethnic', realisticCorpus);
        expect(sentenceFwd.translatedText.toLowerCase()).toBe('kôh chiĕ');
        const sentenceBack = translateText(sentenceFwd.translatedText, 'ethnic_to_viet', realisticCorpus);
        expect(sentenceBack.translatedText.toLowerCase()).toBe('chào bạn');

        // Title-cased Xơ Đăng words that are all exact dictionary entries should still translate
        const titleCaseBack = translateText('Kôh Chiĕ', 'ethnic_to_viet', realisticCorpus);
        expect(titleCaseBack.translatedText.toLowerCase()).toBe('chào bạn');

        const thankFwd = translateText('cảm ơn', 'viet_to_ethnic', realisticCorpus);
        expect(thankFwd.translatedText).toBe('Mơnê');
        expect(thankFwd.segments[0].driveId).toBe('aud-mone');

        // Transitive verb "xin" (beg/ask for) via exact TM & compositional decoding
        const askFood = translateText('xin cơm', 'viet_to_ethnic', realisticCorpus);
        expect(askFood.translatedText).toBe('pa hme');
    });

    it('translates greetings strictly from corpus entries without fabricating missing aliases', () => {
        const offlinePackCorpus: DictionaryEntry[] = [
            { viet: 'Chào hỏi', ethnic: 'Koh eng', pronunciation: 'Koh eng', driveId: 'aud-koh-eng' },
            { viet: 'xin', ethnic: 'pa' }
        ];
        const exactPhrase = translateText('chào hỏi', 'viet_to_ethnic', offlinePackCorpus);
        expect(exactPhrase.mode).toBe('exact');
        expect(exactPhrase.translatedText).toBe('Koh eng');
        expect(exactPhrase.segments[0].driveId).toBe('aud-koh-eng');

        const back = translateText(exactPhrase.translatedText, 'ethnic_to_viet', offlinePackCorpus);
        expect(back.translatedText).toBe('Chào hỏi');

        // Without a "xin chào" or "chào" entry in the corpus, no hardcoded alias is injected
        const missing = translateText('xin chào', 'viet_to_ethnic', offlinePackCorpus);
        expect(missing.mode).toBe('partial');
    });

    it('disambiguates high-frequency Xơ Đăng homonyms purely via corpus alignment without audio hijacking', () => {
        const homonymCorpus: DictionaryEntry[] = [
            { viet: 'vả', ethnic: 'tea' },
            {
                viet: 'nước',
                ethnic: 'tea',
                exampleViet: 'Uống nước sạch | Nước sông trong | Lấy nước về nhà',
                exampleEthnic: 'Âu tea rơhêng | Tea kroáng rơhêng | Xo tea veh hngêi'
            },
            { viet: 'Làm biếng', ethnic: 'Klai', driveId: 'aud-lazy' },
            {
                viet: 'gì',
                ethnic: 'klai',
                exampleViet: 'Làm gì đấy | Ăn cái gì | Nói gì thế',
                exampleEthnic: 'Pêi klai me | Ka kế klai | Tơpui klai me'
            },
            { viet: 'nếm', ethnic: 'tíu', driveId: 'aud-taste' },
            {
                viet: 'nơi',
                ethnic: 'tíu',
                exampleViet: 'Nơi này đẹp | Đến nơi rồi | Nơi ở mới',
                exampleEthnic: 'Tíu kố lĕm | Trôh tíu hiăng | Tíu ối nếo'
            },
            { viet: 'đẩy', ethnic: 'mot' },
            {
                viet: 'vào',
                ethnic: 'mot',
                exampleViet: 'Đi vào nhà | Vào trong rừng | Vào lớp học',
                exampleEthnic: 'Lám mot hngêi | Mot tung bri | Mot lâm hok'
            },
            { viet: 'thờ', ethnic: 'kôh' },
            {
                viet: 'chào',
                ethnic: 'kôh',
                exampleViet: 'Chào bạn | Chào cô | Chào buổi sáng',
                exampleEthnic: 'Kôh chiĕ | Kôh nâ | Kôh kơso'
            },
            { viet: 'Thông minh', ethnic: 'Troh', driveId: 'aud-smart' },
            {
                viet: 'đến',
                ethnic: 'troh',
                exampleViet: 'Đi đến trường | Đến nhà bạn | Về đến làng',
                exampleEthnic: 'Lám troh trơăng | Troh hngêi chiĕ | Veh troh pơlê'
            },
            { viet: 'kẻ', ethnic: 'ngế' },
            {
                viet: 'người',
                ethnic: 'ngế',
                exampleViet: 'Nhiều người đến | Một người bạn | Người trong làng',
                exampleEthnic: 'Hên ngế troh | Môi ngế chiĕ | Ngế tung pơlê'
            },
            { viet: 'giống', ethnic: 'túa' },
            {
                viet: 'nét',
                ethnic: 'túa',
                exampleViet: 'Nét đẹp văn hóa | Giữ nét xưa',
                exampleEthnic: 'Túa lĕm mơhno | Rak túa nah'
            }
        ];

        expect(translateText('tea', 'ethnic_to_viet', homonymCorpus).translatedText).toBe('nước');
        expect(translateText('klai', 'ethnic_to_viet', homonymCorpus).translatedText).toBe('gì');
        expect(translateText('tíu', 'ethnic_to_viet', homonymCorpus).translatedText).toBe('nơi');
        expect(translateText('mot', 'ethnic_to_viet', homonymCorpus).translatedText).toBe('vào');
        expect(translateText('kôh', 'ethnic_to_viet', homonymCorpus).translatedText).toBe('chào');
        expect(translateText('troh', 'ethnic_to_viet', homonymCorpus).translatedText).toBe('đến');
        expect(translateText('ngế', 'ethnic_to_viet', homonymCorpus).translatedText).toBe('người');
        expect(translateText('túa', 'ethnic_to_viet', homonymCorpus).translatedText).toBe('nét');
    });

    it('matches exact Translation Memory pairs in both directions, splits pipe examples, ignores trailing punctuation, and skips parenthetical meta notes', () => {
        const tmCorpus: DictionaryEntry[] = [
            {
                viet: 'ai',
                ethnic: 'kơbố',
                pronunciation: 'kơ-bố',
                driveId: 'aud-who',
                exampleViet: 'Ai đấy? | Ai là bố nó?',
                exampleEthnic: 'kơbố me? | kơbố cho pa gá?'
            },
            {
                viet: 'ban đêm',
                ethnic: "mơ'nui",
                exampleViet: 'Đêm nay trời lạnh.',
                exampleEthnic: "Mơ'nui me kơngăt."
            },
            {
                viet: 'ghi chú',
                ethnic: 'chơng',
                exampleViet: '(Chú thích không phải câu ví dụ)',
                exampleEthnic: '(Meta note)'
            },
            {
                viet: 'lệch',
                ethnic: 'lêch',
                exampleViet: 'Câu một | Câu hai',
                exampleEthnic: 'Chỉ có một đoạn'
            }
        ];

        // Viet -> Ethnic exact TM match from pipe-separated example, ignoring trailing '?'
        const v2e1 = translateText('Ai đấy', 'viet_to_ethnic', tmCorpus);
        expect(v2e1.mode).toBe('memory');
        expect(v2e1.confidence).toBe(1);
        expect(v2e1.matchedCount).toBe(1);
        expect(v2e1.totalCount).toBe(1);
        expect(v2e1.translatedText).toBe('kơbố me?');
        expect(v2e1.primaryEntry?.ethnic).toBe('kơbố');
        expect(v2e1.segments).toHaveLength(1);
        expect(v2e1.segments[0]).toMatchObject({
            source: 'Ai đấy',
            target: 'kơbố me?',
            matched: true,
            pronunciation: 'kơ-bố',
            driveId: 'aud-who'
        });

        // Second pipe segment with trailing punctuation
        const v2e2 = translateText('Ai là bố nó?', 'viet_to_ethnic', tmCorpus);
        expect(v2e2.mode).toBe('memory');
        expect(v2e2.translatedText).toBe('kơbố cho pa gá?');

        // Ethnic -> Viet exact TM match ignoring trailing punctuation & curly apostrophe
        const e2v1 = translateText('kơbố cho pa gá', 'ethnic_to_viet', tmCorpus);
        expect(e2v1.mode).toBe('memory');
        expect(e2v1.translatedText).toBe('Ai là bố nó?');

        const e2v2 = translateText('Mơ’nui me kơngăt...', 'ethnic_to_viet', tmCorpus);
        expect(e2v2.mode).toBe('memory');
        expect(e2v2.translatedText).toBe('Đêm nay trời lạnh.');

        // Folded ASCII fallback works only when input has no diacritics
        const asciiTm = translateText('ai la bo no', 'viet_to_ethnic', tmCorpus);
        expect(asciiTm.mode).toBe('memory');
        expect(asciiTm.translatedText).toBe('kơbố cho pa gá?');

        const wrongDiacritic = translateText('ai là bỏ nó', 'viet_to_ethnic', tmCorpus);
        expect(wrongDiacritic.mode).not.toBe('memory');

        // Parenthetical meta notes and mismatched pipe examples are skipped
        const metaNote = translateText('(Chú thích không phải câu ví dụ)', 'viet_to_ethnic', tmCorpus);
        expect(metaNote.mode).not.toBe('memory');

        const mismatched = translateText('Câu một', 'viet_to_ethnic', tmCorpus);
        expect(mismatched.mode).not.toBe('memory');
    });

    it('ranks similar bilingual examples with findSimilarMemoryMatches', () => {
        const tmCorpus: DictionaryEntry[] = [
            {
                viet: 'rừng',
                ethnic: 'bri',
                exampleViet: 'Họ đi vào rừng lấy củi.',
                exampleEthnic: 'Vâi lăm tung bri xo long.'
            },
            {
                viet: 'đi rừng',
                ethnic: 'lăm bri',
                exampleViet: 'Họ đi vào rừng.',
                exampleEthnic: 'Vâi lăm tung bri.'
            },
            {
                viet: 'nhà',
                ethnic: 'hnam',
                exampleViet: 'Nhà của tôi ở gần suối.',
                exampleEthnic: 'Hnam dêi á ối kơtêk đak.'
            },
            {
                viet: 'ghi chú',
                ethnic: 'note',
                exampleViet: '(Họ đi vào rừng)',
                exampleEthnic: '(Vâi lăm tung bri)'
            }
        ];

        const vietMatches = findSimilarMemoryMatches('Họ đi vào rừng', 'viet_to_ethnic', tmCorpus, 3);
        expect(vietMatches).toHaveLength(2);
        expect(vietMatches[0].source).toBe('Họ đi vào rừng.');
        expect(vietMatches[0].target).toBe('Vâi lăm tung bri.');
        expect(vietMatches[0].score).toBe(1);
        expect(vietMatches[1].source).toBe('Họ đi vào rừng lấy củi.');
        expect(vietMatches[1].score).toBeGreaterThanOrEqual(0.35);
        expect(vietMatches[0].score).toBeGreaterThan(vietMatches[1].score);

        // Reverse direction and limit enforcement
        const ethnicMatches = findSimilarMemoryMatches('Vâi lăm tung bri', 'ethnic_to_viet', tmCorpus, 1);
        expect(ethnicMatches).toHaveLength(1);
        expect(ethnicMatches[0].source).toBe('Vâi lăm tung bri.');
        expect(ethnicMatches[0].target).toBe('Họ đi vào rừng.');

        // Unrelated query below 0.35 threshold returns empty
        expect(findSimilarMemoryMatches('Tôi ăn cơm tối nay', 'viet_to_ethnic', tmCorpus)).toEqual([]);
    });

    it('attaches multi-sense alternatives on homonyms for both exact and phrase matches while skipping meta cross-refs', () => {
        const multiSenseCorpus: DictionaryEntry[] = [
            {
                viet: 'bố',
                ethnic: 'Pa',
                pronunciation: 'Pa',
                driveId: 'aud-pa',
                exampleViet: 'Bố đi làm | Bố ở nhà',
                exampleEthnic: 'Pa lám pêi | Pa ối hngêi'
            },
            { viet: 'xin', ethnic: 'pa', pronunciation: 'pa' },
            { viet: 'cha', ethnic: 'pa' },
            { viet: 'Dạng viết khác của pa2', ethnic: 'pa' },
            { viet: 'thờ', ethnic: 'kôh', pronunciation: 'cố' },
            { viet: 'vái', ethnic: 'kôh', pronunciation: 'cố' },
            {
                viet: 'chào',
                ethnic: 'kôh',
                exampleViet: 'Chào bạn | Chào bố',
                exampleEthnic: 'Kôh chiĕ | Kôh pa'
            },
            { viet: 'rừng', ethnic: 'bri', driveId: 'aud-bri' }
        ];

        // Exact match on homonym "pa" -> primary "bố", alternatives include "xin" and "cha"
        const paRes = translateText('pa', 'ethnic_to_viet', multiSenseCorpus);
        expect(paRes.mode).toBe('exact');
        expect(paRes.translatedText).toBe('bố');
        expect(paRes.alternatives).toEqual(['xin', 'cha']);
        expect(paRes.segments[0].alternatives).toEqual(['xin', 'cha']);

        // Exact match on homonym "kôh" -> primary "chào", alternatives include "thờ" and "vái"
        const kohRes = translateText('kôh', 'ethnic_to_viet', multiSenseCorpus);
        expect(kohRes.mode).toBe('exact');
        expect(kohRes.translatedText).toBe('chào');
        expect(kohRes.alternatives).toEqual(['thờ', 'vái']);
        expect(kohRes.segments[0].alternatives).toEqual(['thờ', 'vái']);

        // Phrase-level segments also receive per-segment alternatives
        const phraseRes = translateText('kôh pa bri', 'ethnic_to_viet', multiSenseCorpus);
        expect(phraseRes.mode).toBe('phrase');
        expect(phraseRes.translatedText).toBe('chào bố rừng');
        expect(phraseRes.alternatives).toBeUndefined();
        expect(phraseRes.segments[0].alternatives).toEqual(['thờ', 'vái']);
        expect(phraseRes.segments[1].alternatives).toEqual(['xin', 'cha']);
        expect(phraseRes.segments[2].alternatives).toBeUndefined();

        // Single-sense exact match omits alternatives
        const briRes = translateText('bri', 'ethnic_to_viet', multiSenseCorpus);
        expect(briRes.mode).toBe('exact');
        expect(briRes.alternatives).toBeUndefined();
        expect(briRes.segments[0].alternatives).toBeUndefined();
    });

    it('returns ordered distinct clean glosses (primary first) via getAlternativeMeanings', () => {
        const corpus: DictionaryEntry[] = [
            {
                viet: 'bố',
                ethnic: 'Pa',
                driveId: 'aud-pa',
                exampleViet: 'Bố ở nhà | Bố đi rừng',
                exampleEthnic: 'Pa ối hngêi | Pa lám bri'
            },
            { viet: 'xin', ethnic: 'pa' },
            { viet: 'cha', ethnic: 'pa' },
            { viet: 'Dạng viết khác của pa2', ethnic: 'pa' },
            { viet: 'thờ', ethnic: 'kôh' },
            { viet: 'vái', ethnic: 'kôh' },
            {
                viet: 'chào',
                ethnic: 'kôh',
                exampleViet: 'Chào bạn | Chào bố',
                exampleEthnic: 'Kôh chiĕ | Kôh pa'
            },
            { viet: 'cúng', ethnic: 'kôh' },
            { viet: 'lạy', ethnic: 'kôh' },
            { viet: 'kính lễ', ethnic: 'kôh' },
            { viet: 'chào', ethnic: 'koh eng' }
        ];

        expect(getAlternativeMeanings('pa', 'ethnic_to_viet', corpus)).toEqual(['bố', 'xin', 'cha']);
        expect(getAlternativeMeanings('kôh', 'ethnic_to_viet', corpus)).toEqual([
            'chào',
            'thờ',
            'vái',
            'cúng',
            'lạy'
        ]);
        expect(getAlternativeMeanings('kôh', 'ethnic_to_viet', corpus, 3)).toEqual(['chào', 'thờ', 'vái']);
        expect(getAlternativeMeanings('chào', 'viet_to_ethnic', corpus)).toEqual(['kôh', 'koh eng']);
        expect(getAlternativeMeanings('unknownword', 'ethnic_to_viet', corpus)).toEqual([]);
    });
});
