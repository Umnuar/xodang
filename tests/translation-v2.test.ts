import fs from 'fs';
import path from 'path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import type { DictionaryEntry } from '@/services/dictionary.service';
import {
    getCorpusIndex,
    retrieveRagContext,
    translateText
} from '@/services/translation.service';
import {
    buildMultiSenseGlossary,
    clearAiTranslationCache,
    requestAiTranslation
} from '@/services/ai-translation.service';

const REPO_ROOT = path.resolve(__dirname, '..');
const ORIGINAL_AI_URL = APP_CONFIG.AI_TRANSLATE_URL;
let fullCorpusFixture: DictionaryEntry[] | undefined;

function setAiTranslateUrl(url: string): void {
    (APP_CONFIG as { AI_TRANSLATE_URL: string }).AI_TRANSLATE_URL = url;
}

function loadFullCorpus(): DictionaryEntry[] {
    if (fullCorpusFixture) return fullCorpusFixture;
    const raw = JSON.parse(
        fs.readFileSync(path.join(REPO_ROOT, 'public/data/dashboard/tudien.json'), 'utf8')
    ) as Array<{
        v?: string;
        x?: string;
        b?: string;
        p?: string;
        a?: string;
        ev?: string;
        ex?: string;
    }>;
    fullCorpusFixture = raw.map((h) => ({
        viet: h.v || '',
        ethnic: h.x || '',
        vov4Variant: h.b || undefined,
        pronunciation: h.p || undefined,
        driveId: h.a || undefined,
        exampleViet: h.ev || undefined,
        exampleEthnic: h.ex || undefined
    }));
    return fullCorpusFixture;
}

describe('Zero-Hardcoded Translator v2 — Architecture, WSD, Orthography, TM Templates & Performance', () => {
    beforeEach(() => {
        clearAiTranslationCache();
        setAiTranslateUrl(ORIGINAL_AI_URL);
    });

    afterEach(() => {
        setAiTranslateUrl(ORIGINAL_AI_URL);
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    describe('1. Zero-Hardcoded Lexical Invariants (Static + Behavioral Audit)', () => {
        it('contains zero hardcoded vocabulary tables, phrase aliases, or proper-noun examples across translation source & worker', () => {
            const filesToAudit = [
                'src/services/translation.service.ts',
                'src/services/translation/types.ts',
                'src/services/translation/normalizer.ts',
                'src/services/translation/alignment-model.ts',
                'src/services/translation/corpus-index.ts',
                'src/services/translation/tm-engine.ts',
                'src/services/translation/viterbi-decoder.ts',
                'src/services/ai-translation.service.ts',
                'workers/ai-translate-worker.js'
            ];

            const forbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
                {
                    label: 'Legacy hardcoded grammar function word map',
                    regex: /GRAMMAR_FUNCTION_WORDS_ETHNIC_TO_VIET/
                },
                {
                    label: 'Legacy hardcoded polite phrase alias map',
                    regex: /VIET_POLITE_PHRASE_ALIASES/
                },
                {
                    label: 'Legacy hardcoded primary sense preference map',
                    regex: /PRIMARY_SENSE_PREFERENCES_ETHNIC_TO_VIET/
                },
                {
                    label: 'Hardcoded Vietnamese/Xơ Đăng vocabulary Map literal',
                    regex: /new\s+Map\s*(?:<[^>]+>)?\s*\(\s*\[\s*\[\s*['"](?:xin\s+chào|kôh|tea|klai|tíu|tơdroăng|dêi|ngin|mâu|rêm|vâi)['"]/i
                },
                {
                    label: 'Hardcoded worker grammar vocabulary table',
                    regex: /Đại từ:\s*á\s*\(tôi\)|Danh hóa cốt lõi:\s*tơdroăng|Hệ từ & Thì-Thể:\s*cho\s*\(là\)/i
                },
                {
                    label: 'Hardcoded worker proper-noun examples',
                    regex: /Phan Điền|Raglai|M’Nông/
                }
            ];

            for (const relPath of filesToAudit) {
                const fullPath = path.join(REPO_ROOT, relPath);
                const source = fs.readFileSync(fullPath, 'utf8');
                for (const rule of forbiddenPatterns) {
                    expect(source, `${relPath} violated rule: ${rule.label}`).not.toMatch(rule.regex);
                }
            }

            // Strict lexical-purity check across all translation engine modules:
            // ZERO hardcoded Vietnamese/Xơ Đăng polite/greeting/pronoun vocabulary literals.
            const engineModules = [
                'src/services/translation/types.ts',
                'src/services/translation/normalizer.ts',
                'src/services/translation/alignment-model.ts',
                'src/services/translation/corpus-index.ts',
                'src/services/translation/tm-engine.ts',
                'src/services/translation/viterbi-decoder.ts'
            ];
            const forbiddenEngineLiterals =
                /['"`](?:xin|chào|xin\s+chào|cảm\s+ơn|xin\s+cảm\s+ơn|kôh|mơnê|pa|bố|hngêi|tơpla)['"`]/i;
            for (const relPath of engineModules) {
                const source = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
                expect(
                    source,
                    `${relPath} must not contain hardcoded Vietnamese/Xơ Đăng lexical literals`
                ).not.toMatch(forbiddenEngineLiterals);
            }
        });

        it('derives every translation & AI glossary entry exclusively from the active corpus and invalidates AI cache when corpus changes', async () => {
            // Empty corpus produces unmatched passthrough
            const emptyRes = translateText('kôh tea', 'ethnic_to_viet', []);
            expect(emptyRes.mode).toBe('unmatched');
            expect(emptyRes.translatedText).toBe('kôh tea');

            // Two disjoint synthetic corpora assigning opposite targets to the same tokens
            const corpusA: DictionaryEntry[] = [
                { viet: 'sao trời', ethnic: 'kôh' },
                { viet: 'gió mát', ethnic: 'tea' }
            ];
            const corpusB: DictionaryEntry[] = [
                { viet: 'bông hoa', ethnic: 'kôh' },
                { viet: 'ngọn núi', ethnic: 'tea' }
            ];

            const resA = translateText('kôh tea', 'ethnic_to_viet', corpusA);
            const resB = translateText('kôh tea', 'ethnic_to_viet', corpusB);
            expect(resA.translatedText).toBe('sao trời gió mát');
            expect(resB.translatedText).toBe('bông hoa ngọn núi');

            const glossA = buildMultiSenseGlossary('kôh tea', 'ethnic_to_viet', resA, corpusA);
            const glossB = buildMultiSenseGlossary('kôh tea', 'ethnic_to_viet', resB, corpusB);
            expect(glossA.map((g) => g.target)).toEqual(['sao trời', 'gió mát']);
            expect(glossB.map((g) => g.target)).toEqual(['bông hoa', 'ngọn núi']);

            // Back-to-back AI requests with different corpora MUST NOT hit stale session cache
            setAiTranslateUrl('https://ai.example.test/translate');
            const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
                const body = JSON.parse(String(init?.body || '{}')) as {
                    glossary: Array<{ target: string }>;
                    corpusVersion?: string;
                };
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        translatedText: body.glossary.map((g) => g.target).join(' '),
                        provider: 'mock-ai'
                    })
                };
            });
            vi.stubGlobal('fetch', fetchMock);

            const aiA = await requestAiTranslation('kôh tea', 'ethnic_to_viet', resA, corpusA);
            const aiB = await requestAiTranslation('kôh tea', 'ethnic_to_viet', resB, corpusB);
            expect(aiA.translatedText).toBe('sao trời gió mát');
            expect(aiB.translatedText).toBe('bông hoa ngọn núi');
            expect(aiB.fromCache).toBe(false);
            expect(fetchMock).toHaveBeenCalledTimes(2);
        });
    });

    describe('2. Contextual Homonym Disambiguation (WSD) & Viterbi Global Decoding', () => {
        it('disambiguates homonym "kôh" differently across greeting vs worship contexts', () => {
            const wsdCorpus: DictionaryEntry[] = [
                {
                    viet: 'chào',
                    ethnic: 'kôh',
                    exampleViet: 'Chào bạn mới | Chào các em',
                    exampleEthnic: 'Kôh chiĕ nếo | Kôh mâu o'
                },
                {
                    viet: 'thờ',
                    ethnic: 'kôh',
                    exampleViet: 'Thờ tổ tiên ông bà | Thờ cúng ông bà',
                    exampleEthnic: 'Kôh kơ ja poa | Kôh kơ ja poa nah'
                },
                { viet: 'bạn', ethnic: 'chiĕ' },
                { viet: 'ông bà', ethnic: 'ja poa' },
                { viet: 'của', ethnic: 'kơ' },
                { viet: 'nhiều', ethnic: 'hên' }
            ];

            // Novel greeting clause (not exact TM)
            const greeting = translateText('kôh chiĕ hên', 'ethnic_to_viet', wsdCorpus);
            expect(greeting.translatedText.toLowerCase()).toContain('chào');
            expect(greeting.translatedText.toLowerCase()).not.toContain('thờ');

            // Novel worship clause (not exact TM)
            const worship = translateText('kôh kơ ja poa hên', 'ethnic_to_viet', wsdCorpus);
            expect(worship.translatedText.toLowerCase()).toContain('thờ');
            expect(worship.translatedText.toLowerCase()).not.toContain('chào');
        });

        it('disambiguates homonym "tea" in drinking vs slapping contexts independent of corpus order or audio metadata', () => {
            const entries: DictionaryEntry[] = [
                {
                    viet: 'tát',
                    ethnic: 'tea',
                    driveId: 'aud-slap',
                    exampleViet: 'Tát vào mặt | Tát mạnh vào má',
                    exampleEthnic: 'Tea a ngia | Tea prăng a ngia'
                },
                {
                    viet: 'nước',
                    ethnic: 'tea',
                    exampleViet: 'Uống nước mát | Uống nước suối | Lấy nước sạch',
                    exampleEthnic: 'Âu tea rơ-ngă | Âu tea kroáng | Xo tea rơhêng'
                },
                { viet: 'uống', ethnic: 'âu' },
                { viet: 'ở', ethnic: 'a' },
                { viet: 'mặt', ethnic: 'ngia' },
                { viet: 'nhiều', ethnic: 'hên' }
            ];

            for (const variant of [entries, [...entries].reverse()]) {
                const drink = translateText('âu tea hên', 'ethnic_to_viet', variant);
                expect(drink.translatedText.toLowerCase()).toContain('nước');
                expect(drink.translatedText.toLowerCase()).not.toContain('tát');

                const slap = translateText('tea a ngia hên', 'ethnic_to_viet', variant);
                expect(slap.translatedText.toLowerCase()).toContain('tát');
                expect(slap.translatedText.toLowerCase()).not.toContain('nước');
            }
        });

        it('outperforms greedy left-to-right matching via Viterbi global lattice optimization', () => {
            // Greedy left-to-right would pick "nhà trường" (2 words) leaving "học" unmatched,
            // whereas Viterbi global DP chooses "nhà" + "trường học" covering all 3 words cleanly.
            const latticeCorpus: DictionaryEntry[] = [
                { viet: 'nhà trường', ethnic: 'hngêi-trơăng' },
                { viet: 'nhà', ethnic: 'hngêi' },
                { viet: 'trường học', ethnic: 'hngêi hok' },
                { viet: 'mới', ethnic: 'nếo' }
            ];

            const res = translateText('nhà trường học mới', 'viet_to_ethnic', latticeCorpus);
            expect(res.mode).toBe('phrase');
            expect(res.matchedCount).toBe(4);
            expect(res.totalCount).toBe(4);
            expect(res.translatedText).toBe('hngêi hngêi hok nếo');
        });

        it('never accidentally deletes modifiers on compositional phrases like "xin tiền" or "con tôi"', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'xin', ethnic: 'pa', exampleViet: 'Xin cơm', exampleEthnic: 'pa hme' },
                { viet: 'tiền', ethnic: 'liăn' },
                { viet: 'cơm', ethnic: 'hme' },
                { viet: 'con', ethnic: 'kuăn' },
                { viet: 'tôi', ethnic: 'á' },
                { viet: 'con bò', ethnic: 'ro' },
                { viet: 'bò', ethnic: 'ro' }
            ];

            expect(translateText('xin cơm', 'viet_to_ethnic', corpus).translatedText).toBe('pa hme');
            expect(translateText('xin tiền', 'viet_to_ethnic', corpus).translatedText).toBe('pa liăn');
            expect(translateText('con tôi', 'viet_to_ethnic', corpus).translatedText).toBe('kuăn á');
        });
    });

    describe('3. Pure Orthographic Normalization (Hyphen, Caron/Breve, Dialect & Protected Spans)', () => {
        it('respects exact hyphen collisions and falls back for hyphen, precomposed caron, and decomposed caron', () => {
            const collisionCorpus: DictionaryEntry[] = [
                { viet: 'nghĩa liền', ethnic: 'pơtă' },
                { viet: 'nghĩa gạch nối', ethnic: 'pơ-tă' }
            ];
            expect(translateText('pơtă', 'ethnic_to_viet', collisionCorpus).translatedText).toBe('nghĩa liền');
            expect(translateText('pơ-tă', 'ethnic_to_viet', collisionCorpus).translatedText).toBe('nghĩa gạch nối');

            // Without exact "pơ-tă", hyphenated + precomposed caron (ǎ) + decomposed caron (a\u030C) resolve to pơtă
            const fallbackCorpus: DictionaryEntry[] = [{ viet: 'nghĩa liền', ethnic: 'pơtă' }];
            expect(translateText('pơ-tă', 'ethnic_to_viet', fallbackCorpus).translatedText).toBe('nghĩa liền');
            expect(translateText('pơ-tǎ', 'ethnic_to_viet', fallbackCorpus).translatedText).toBe('nghĩa liền');
            expect(translateText('pơ-ta\u030C', 'ethnic_to_viet', fallbackCorpus).translatedText).toBe('nghĩa liền');
        });

        it('prevents dialect/denasal fallback from overriding exact matches and keeps Vietnamese names intact', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'đã', ethnic: 'hiáng', vov4Variant: 'hiăng' },
                { viet: 'nghĩa riêng hiă', ethnic: 'hiă' },
                { viet: 'đi', ethnic: 'lám' }
            ];

            // Exact "hiă" must NOT be displaced by denasal fallback from "hiáng"/"hiăng"
            expect(translateText('hiă', 'ethnic_to_viet', corpus).translatedText).toBe('nghĩa riêng hiă');
            expect(translateText('hiăng', 'ethnic_to_viet', corpus).translatedText).toBe('đã');
            expect(translateText('hiáng', 'ethnic_to_viet', corpus).translatedText).toBe('đã');

            // Vietnamese proper name "Hằng" must stay verbatim in mixed text
            const mixed = translateText('Hằng hiăng lám', 'ethnic_to_viet', corpus);
            expect(mixed.translatedText).toBe('Hằng đã đi');
        });

        it('preserves proper nouns, alphanumeric identifiers, and formatted numbers byte-for-byte', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'bạn', ethnic: 'chiĕ' },
                { viet: 'ở', ethnic: 'ối' },
                { viet: 'mã', ethnic: 'mã số' },
                { viet: 'lớp', ethnic: 'lam' }
            ];

            const res = translateText('Bạn ở Lâm Đồng, mã XQ-17, 1.234,50 kg.', 'viet_to_ethnic', corpus);
            expect(res.translatedText).toContain('Lâm Đồng');
            expect(res.translatedText).toContain('XQ-17');
            expect(res.translatedText).toContain('1.234,50');
            expect(res.translatedText).toContain('Chiĕ');
            expect(res.translatedText).toContain('ối');
        });

        it('handles cross-reference notes safely without dropping real Vietnamese phrases or looping on cycles', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'Xem phim', ethnic: 'Ngán um' },
                { viet: 'Xem lại', ethnic: 'Ngán nếu' },
                { viet: 'phim', ethnic: 'phim' }, // even if "phim" exists as ethnic headword, "Xem phim" stays valid!
                { viet: 'Dạng viết khác của rơngêi', ethnic: 'rơngê' },
                { viet: 'giỏi, hay', ethnic: 'rơngêi' },
                { viet: 'Dạng viết khác của cycB', ethnic: 'cycA' },
                { viet: 'Dạng viết khác của cycA', ethnic: 'cycB' }
            ];

            expect(translateText('Ngán um', 'ethnic_to_viet', corpus).translatedText).toBe('Xem phim');
            expect(translateText('Xem phim', 'viet_to_ethnic', corpus).translatedText).toBe('Ngán um');
            expect(translateText('Ngán nếu', 'ethnic_to_viet', corpus).translatedText).toBe('Xem lại');
            expect(translateText('rơngê', 'ethnic_to_viet', corpus).translatedText).toBe('giỏi');

            // Cross-reference cycle terminates safely as unmatched
            const cycRes = translateText('cycA', 'ethnic_to_viet', corpus);
            expect(cycRes.mode).toBe('unmatched');
            expect(cycRes.translatedText).toBe('cycA');
        });
    });

    describe('4. Translation Memory Template Slot Induction & Safety Abstention', () => {
        it('performs 1-slot substitution on high-overlap bilingual templates', () => {
            const corpus: DictionaryEntry[] = [
                {
                    viet: 'rừng',
                    ethnic: 'bri',
                    exampleViet: 'Tôi đi vào rừng.',
                    exampleEthnic: 'Á lăm tung bri.'
                },
                { viet: 'tôi', ethnic: 'á' },
                { viet: 'đi', ethnic: 'lăm' },
                { viet: 'vào', ethnic: 'tung' },
                { viet: 'nhà', ethnic: 'hngêi' }
            ];

            const res = translateText('Tôi đi vào nhà.', 'viet_to_ethnic', corpus);
            expect(res.mode).toBe('memory');
            expect(res.translatedText).toBe('Á lăm tung hngêi.');
            expect(res.segments[0].matchTier).toBe('template');
        });

        it('handles reordered 1-to-2 target slot substitution cleanly without leaving stray old tokens', () => {
            const corpus: DictionaryEntry[] = [
                {
                    viet: 'alpha',
                    ethnic: 'a',
                    exampleViet: 'alpha beta gamma delta',
                    exampleEthnic: 'd b1 b2 a c'
                },
                { viet: 'beta', ethnic: 'b1 b2' },
                { viet: 'gamma', ethnic: 'c' },
                { viet: 'delta', ethnic: 'd' },
                { viet: 'epsilon', ethnic: 'e' }
            ];

            const res = translateText('alpha epsilon gamma delta', 'viet_to_ethnic', corpus);
            expect(res.mode).toBe('memory');
            expect(res.translatedText).toBe('d e a c');
            expect(res.translatedText).not.toContain('b1');
            expect(res.translatedText).not.toContain('b2');
        });

        it('abstains from ambiguous repeated-anchor 2-slot substitution and falls back cleanly to Viterbi decoding', () => {
            const corpus: DictionaryEntry[] = [
                {
                    viet: 'alpha',
                    ethnic: 'a',
                    exampleViet: 'alpha beta alpha gamma delta',
                    exampleEthnic: 'd a b a c'
                },
                { viet: 'beta', ethnic: 'b' },
                { viet: 'gamma', ethnic: 'c' },
                { viet: 'delta', ethnic: 'd' },
                { viet: 'epsilon', ethnic: 'e' },
                { viet: 'zeta', ethnic: 'f' }
            ];

            const res = translateText('epsilon beta zeta gamma delta', 'viet_to_ethnic', corpus);
            // Template substitution MUST abstain because repeated token "alpha" is ambiguous across slots
            expect(res.mode).toBe('phrase');
            expect(res.translatedText).toBe('e b f c d');
        });
    });

    describe('5. Real Full Corpus Verification (9,203 Entries) & Performance Budget', () => {
        beforeAll(() => {
            // Cold indexing is separate from the warm translation latency check.
            getCorpusIndex(loadFullCorpus());
        }, 15_000);

        it('induces primary homonym senses, dialect cognates, RAG bundles, and decodes novel sentences within latency budget', () => {
            const fullCorpus = loadFullCorpus();
            expect(fullCorpus.length).toBeGreaterThan(9000);

            // Warm index
            const index = getCorpusIndex(fullCorpus);
            expect(index.alignment.pairCount).toBeGreaterThan(5000);

            // Key homonyms induced purely from bilingual example statistics (zero hardcode!)
            expect(translateText('kôh', 'ethnic_to_viet', fullCorpus).translatedText).toBe('chào');
            expect(translateText('tea', 'ethnic_to_viet', fullCorpus).translatedText).toBe('nước');
            expect(translateText('klai', 'ethnic_to_viet', fullCorpus).translatedText).toBe('gì');
            expect(translateText('tíu', 'ethnic_to_viet', fullCorpus).translatedText).toBe('nơi');
            expect(translateText('mot', 'ethnic_to_viet', fullCorpus).translatedText).toBe('vào');
            expect(translateText('tôu', 'ethnic_to_viet', fullCorpus).translatedText).toBe('nắng');
            expect(translateText('ngế', 'ethnic_to_viet', fullCorpus).translatedText).toBe('người');
            expect(translateText('cho', 'ethnic_to_viet', fullCorpus).translatedText).toBe('là');
            expect(translateText('ối', 'ethnic_to_viet', fullCorpus).translatedText).toBe('ở');
            expect(translateText('môi', 'ethnic_to_viet', fullCorpus).translatedText).toBe('một');
            expect(translateText('péa', 'ethnic_to_viet', fullCorpus).translatedText).toBe('hai');
            expect(translateText('tung', 'ethnic_to_viet', fullCorpus).translatedText).toBe('trong');
            expect(translateText('á', 'ethnic_to_viet', fullCorpus).translatedText).toBe('tôi');
            expect(translateText('gá', 'ethnic_to_viet', fullCorpus).translatedText).toBe('nó');

            // VOV4 dialect cognates induced via pure orthographic rules + surface IBM1 evidence
            expect(translateText('ƀă', 'ethnic_to_viet', fullCorpus).translatedText).toBe('và');
            expect(translateText('tơdroăng', 'ethnic_to_viet', fullCorpus).translatedText).toBe('chuyện');
            expect(translateText('pơ-eăng', 'ethnic_to_viet', fullCorpus).translatedText).toBe('khen');

            // Polite greetings & disambiguation on the enriched corpus (Cách 1 + Cách 2)
            expect(translateText('xin chào', 'viet_to_ethnic', fullCorpus).translatedText.toLowerCase()).toBe('kôh');
            expect(translateText('xin cảm ơn', 'viet_to_ethnic', fullCorpus).translatedText.toLowerCase()).toBe('mơnê');
            expect(translateText('xin cơm', 'viet_to_ethnic', fullCorpus).translatedText.toLowerCase()).toBe('pa hme');

            // Dynamic RAG bundle retrieval
            const rag = retrieveRagContext('Tôi đi học ở trường Kon Tum.', 'viet_to_ethnic', fullCorpus);
            expect(rag.corpusVersion).toMatch(new RegExp(`^${fullCorpus.length}:`));
            expect(rag.glossary.length).toBeGreaterThanOrEqual(3);
            expect(rag.examples.length).toBeGreaterThanOrEqual(1);

            // Warm per-sentence translation latency budget (< 15ms average on complex sentences)
            const probes = [
                'Tôi đi vào nhà uống nước với bạn ở Kon Tum.',
                'Hôm nay trời nắng, bố mẹ về nhà ăn cơm.',
                'Thị Pyơn ối a Kon Tum, gá lăm tung bri.',
                'Học sinh đọc sách trong lớp học.'
            ];
            const start = performance.now();
            for (let r = 0; r < 10; r += 1) {
                for (const p of probes) {
                    translateText(p, r % 2 === 0 ? 'viet_to_ethnic' : 'ethnic_to_viet', fullCorpus);
                }
            }
            const avgMs = (performance.now() - start) / (10 * probes.length);
            expect(avgMs).toBeLessThan(15);
        });
    });

    describe('Real-usage translation regressions', () => {
        let fullCorpus: DictionaryEntry[];

        beforeAll(() => {
            fullCorpus = loadFullCorpus();
            getCorpusIndex(fullCorpus);
        }, 15_000);

        it('QA-006 translates uppercase and title-cased clauses and separates an opening verb from a name', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'chào', ethnic: 'kôh' },
                { viet: 'xin', ethnic: 'pa' },
                { viet: 'bạn', ethnic: 'chiĕ' },
                { viet: 'tôi', ethnic: 'á' },
                { viet: 'đi', ethnic: 'lám' },
                { viet: 'học', ethnic: 'hok' }
            ];
            expect(translateText('Chào Minh!', 'viet_to_ethnic', corpus).translatedText).toBe('Kôh Minh!');
            expect(translateText('XIN CHÀO BẠN', 'viet_to_ethnic', corpus).translatedText.toLowerCase()).toBe('pa kôh chiĕ');
            for (const input of ['TOI DI HOC', 'Tôi Đi Học']) {
                expect(translateText(input, 'viet_to_ethnic', corpus).translatedText.toLowerCase()).toBe('á lám hok');
            }
            expect(translateText('Việt Nam có 54 dân tộc.', 'viet_to_ethnic', fullCorpus).translatedText)
                .toMatch(/^Việt Nam /);
            expect(translateText('Cô Lan dạy học ở Tu Mơ Rông.', 'viet_to_ethnic', fullCorpus).translatedText)
                .toContain('Tu Mơ Rông.');
        });

        it('QA-007 protects title-cased names from folded collisions in direct and clause lookup', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'mình', ethnic: 'cha' },
                { viet: 'lẩn', ethnic: 'hliu' },
                { viet: 'chào', ethnic: 'kôh' }
            ];
            for (const name of ['Minh', 'Lan']) {
                const standalone = translateText(name, 'viet_to_ethnic', corpus);
                expect(standalone.translatedText).toBe(name);
                expect(standalone.segments[0].matchTier).toBe('preserved');
                expect(translateText(`chào ${name}!`, 'viet_to_ethnic', corpus).translatedText).toBe(`kôh ${name}!`);
            }
        });

        it('QA-008 resolves marked dialect forms and attested parenthetical spellings without changing the unmarked headword', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'lớp học', ethnic: 'lam' },
                { viet: 'đi', ethnic: 'lám' },
                { viet: 'đi học', ethnic: 'Lám hok (lă hok)', exampleViet: 'Em đi học', exampleEthnic: 'O lă hok' },
                { viet: 'gánh', ethnic: 'păm' }
            ];
            for (const [input, output] of [
                ['lăm', 'đi'], ['lám', 'đi'], ['lam', 'lớp học'], ['pám', 'gánh'], ['lă hok', 'đi học']
            ]) {
                expect(translateText(input, 'ethnic_to_viet', corpus).translatedText.toLowerCase()).toBe(output);
            }
            expect(translateText('lă hok', 'ethnic_to_viet', corpus).segments[0].matchTier).toBe('exact');
        });

        it('QA-009 gives attested folded spans a chance against exact ASCII homographs', () => {
            const thanks = translateText('cam on ban nhieu', 'viet_to_ethnic', fullCorpus);
            expect(thanks.segments[0]).toMatchObject({
                source: 'cam on', matchTier: 'folded', entry: { viet: expect.stringMatching(/^cảm ơn$/i) }
            });
            expect(thanks.segments[1]).toMatchObject({
                source: 'ban', matchTier: 'folded', entry: { viet: expect.stringMatching(/^bạn$/i) }
            });
            const school = translateText('toi di hoc o truong', 'viet_to_ethnic', fullCorpus);
            expect(school.segments[0]).toMatchObject({
                source: 'toi', matchTier: 'folded', entry: { viet: expect.stringMatching(/^tôi$/i) }
            });
        });

        it('QA-010 retains strong contextual sense evidence above the previous ceiling', () => {
            // Real-corpus check: "gá ối a hngêi" cleanly renders "nó ở nhà" (induced "ối a hngêi -> ở nhà")
            const realResult = translateText('gá ối a hngêi', 'ethnic_to_viet', fullCorpus);
            expect(realResult.translatedText).toBe('nó ở nhà');

            // Controlled WSD tail check above the compression knee (basePrior >= 8 for both senses):
            // Sense A appears with context "ctxA" across multiple examples while Sense B has slightly
            // earlier corpusOrder & higher raw basePrior via "ctxB". Context "ctxA" MUST push Sense A
            // above Sense B in the >8 logarithmic tail (a hard cap at 8 would tie and pick Sense B).
            const wsdTailCorpus: DictionaryEntry[] = [
                {
                    ethnic: 'tok',
                    viet: 'senseB',
                    exampleEthnic: 'tok p1 m1 ctxb',
                    exampleViet: 'senseB b1 n1 cb'
                },
                {
                    ethnic: 'tok',
                    viet: 'senseB',
                    exampleEthnic: 'ctxb p2 tok m2',
                    exampleViet: 'cb b2 senseB n2'
                },
                {
                    ethnic: 'tok',
                    viet: 'senseB',
                    exampleEthnic: 'p3 tok m3 ctxb',
                    exampleViet: 'b3 senseB n3 cb'
                },
                {
                    ethnic: 'tok',
                    viet: 'senseB',
                    exampleEthnic: 'ctxb m4 p4 tok',
                    exampleViet: 'cb n4 b4 senseB'
                },
                {
                    ethnic: 'tok',
                    viet: 'senseA',
                    exampleEthnic: 'tok r1 u1 ctxa',
                    exampleViet: 'senseA a1 v1 ca'
                },
                {
                    ethnic: 'tok',
                    viet: 'senseA',
                    exampleEthnic: 'ctxa r2 tok u2',
                    exampleViet: 'ca a2 senseA v2'
                },
                {
                    ethnic: 'tok',
                    viet: 'senseA',
                    exampleEthnic: 'r3 tok u3 ctxa',
                    exampleViet: 'a3 senseA v3 ca'
                },
                { ethnic: 'ctxa', viet: 'ca' },
                { ethnic: 'ctxb', viet: 'cb' },
                { ethnic: 'mid', viet: 'middle' }
            ];
            const wsdResult = translateText('ctxa mid tok', 'ethnic_to_viet', wsdTailCorpus);
            expect(wsdResult.segments.find((segment) => segment.source === 'tok')?.target).toBe(
                'senseA'
            );
        });

        it('QA-012 normalizes display capitalization and keeps an attested phrase together inside a clause', () => {
            expect(translateText('hôm nay', 'viet_to_ethnic', fullCorpus).translatedText).toBe('hai kố');
            const result = translateText('hme hai kố', 'ethnic_to_viet', fullCorpus);
            expect(result.segments).toContainEqual(expect.objectContaining({ source: 'hai kố', target: 'hôm nay' }));
            expect(translateText('Eh lăm a lăi? Á ôh ti lĕ.', 'ethnic_to_viet', fullCorpus).segments)
                .toContainEqual(expect.objectContaining({ source: 'ôh ti', target: 'chẳng' }));
        });

        it('QA-016 applies query punctuation to exact and template TM targets without ending punctuation', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'alpha', ethnic: 'a', exampleViet: 'alpha beta gamma delta', exampleEthnic: 'a b c d' },
                { viet: 'beta', ethnic: 'b' },
                { viet: 'gamma', ethnic: 'c' },
                { viet: 'delta', ethnic: 'd' },
                { viet: 'epsilon', ethnic: 'e' }
            ];
            for (const punctuation of ['!', '?', '.']) {
                const exact = translateText(`alpha beta gamma delta${punctuation}`, 'viet_to_ethnic', corpus);
                expect(exact).toMatchObject({ mode: 'memory', translatedText: `a b c d${punctuation}` });
                const template = translateText(`alpha epsilon gamma delta${punctuation}`, 'viet_to_ethnic', corpus);
                expect(template).toMatchObject({ mode: 'memory', translatedText: `a e c d${punctuation}` });
                expect(template.segments[0].matchTier).toBe('template');
            }
        });

        it('QA-018 distinguishes preserved literals from unknowns and discounts a direct folded hit', () => {
            const corpus: DictionaryEntry[] = [
                { viet: 'đi', ethnic: 'lám' },
                { viet: 'chó', ethnic: 'choa' }
            ];
            const result = translateText('Minh đi 5km 30.', 'viet_to_ethnic', corpus);
            expect(result).toMatchObject({ confidence: 1, matchedCount: 1, totalCount: 4, mode: 'phrase' });
            expect(result.segments.filter((segment) => segment.matchTier === 'preserved').map((segment) => segment.source))
                .toEqual(['Minh', '5km', '30']);
            expect(translateText('đi 5km qzx', 'viet_to_ethnic', corpus).confidence).toBe(0.5);
            const folded = translateText('cho', 'viet_to_ethnic', corpus);
            expect(folded.segments[0].matchTier).toBe('folded');
            expect(folded.confidence).toBeLessThan(1);
            const foldedMemory = translateText('toi di', 'viet_to_ethnic', [
                { viet: 'tôi', ethnic: 'á', exampleViet: 'Tôi đi', exampleEthnic: 'Á lám' }
            ]);
            expect(foldedMemory.mode).toBe('memory');
            expect(foldedMemory.segments[0].matchTier).toBe('folded');
            expect(foldedMemory.confidence).toBeLessThan(1);
        });
    });

    describe('6. Worker Edge Cache Invalidation & Zero-Hardcoded Prompt Verification', () => {
        it('invalidates worker Edge Cache when corpusVersion or glossary evidence changes', async () => {
            const absWorkerPath = path
                .resolve(__dirname, '../workers/ai-translate-worker.js')
                .replace(/\\/g, '/');
            const workerUrl = `file:///${absWorkerPath.replace(/^\/+/, '')}`;
            const workerMod = (await import(/* @vite-ignore */ workerUrl)) as {
                buildPrompt: (
                    text: string,
                    direction: string,
                    glossary: Array<{ source: string; target: string; alternatives?: string[] }>,
                    examples: Array<{ source: string; target: string }>,
                    draft: string,
                    lockedSentences?: Array<{ source: string; target: string }>,
                    segments?: Array<{ source: string; target: string; matched: boolean; matchTier?: string }>
                ) => { systemPrompt: string; userPrompt: string };
                default: {
                    fetch: (
                        req: Request,
                        env: Record<string, unknown>
                    ) => Promise<Response>;
                };
            };

            const prompt = workerMod.buildPrompt(
                'kôh chiĕ',
                'ethnic_to_viet',
                [{ source: 'kôh', target: 'chào', alternatives: ['thờ'] }],
                [{ source: 'Kôh chiĕ', target: 'Chào bạn' }],
                'chào bạn',
                [],
                [
                    { source: 'kôh', target: 'chào', matched: true, matchTier: 'exact' },
                    { source: 'chiĕ', target: 'bạn', matched: true, matchTier: 'exact' }
                ]
            );
            expect(prompt.userPrompt).toContain('Phân đoạn tham khảo');
            expect(prompt.userPrompt).toContain('kôh -> chào [exact]');
            expect(prompt.systemPrompt).not.toMatch(/tơdroăng|Phan Điền|Raglai/i);

            const memStore = new Map<string, Response>();
            const mockCache = {
                match: vi.fn(async (keyReq: Request) => {
                    const hit = memStore.get(keyReq.url);
                    return hit ? hit.clone() : undefined;
                }),
                put: vi.fn(async (keyReq: Request, resp: Response) => {
                    memStore.set(keyReq.url, resp.clone());
                })
            };
            vi.stubGlobal('caches', { default: mockCache });

            let callCount = 0;
            const upstreamFetch = vi.fn().mockImplementation(async () => {
                callCount += 1;
                return new Response(
                    JSON.stringify({
                        choices: [{ message: { content: `Result v${callCount}` } }]
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            });
            vi.stubGlobal('fetch', upstreamFetch);

            const makeReq = (corpusVersion: string, targetGloss: string) =>
                new Request('https://worker.example.test/', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.1' },
                    body: JSON.stringify({
                        text: 'kôh',
                        direction: 'ethnic_to_viet',
                        corpusVersion,
                        glossary: [{ source: 'kôh', target: targetGloss }],
                        examples: [],
                        draft: targetGloss
                    })
                });

            const env = { GROQ_API_KEY: 'test-key' };
            const r1 = await workerMod.default.fetch(makeReq('v1', 'chào'), env);
            expect(r1.headers.get('X-Translation-Cache')).toBe('MISS');
            const r2 = await workerMod.default.fetch(makeReq('v1', 'chào'), env);
            expect(r2.headers.get('X-Translation-Cache')).toBe('HIT');
            // Updated corpusVersion MUST bypass old cache entry
            const r3 = await workerMod.default.fetch(makeReq('v2', 'thờ'), env);
            expect(r3.headers.get('X-Translation-Cache')).toBe('MISS');
            expect(upstreamFetch).toHaveBeenCalledTimes(2);

            // Changing ONLY a glossary alternative under the same corpusVersion MUST bypass cache
            const reqAlt = new Request('https://worker.example.test/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.1' },
                body: JSON.stringify({
                    text: 'kôh',
                    direction: 'ethnic_to_viet',
                    corpusVersion: 'v2',
                    glossary: [{ source: 'kôh', target: 'thờ', alternatives: ['vái'] }],
                    examples: [],
                    draft: 'thờ'
                })
            });
            const r4 = await workerMod.default.fetch(reqAlt, env);
            expect(r4.headers.get('X-Translation-Cache')).toBe('MISS');
            expect(upstreamFetch).toHaveBeenCalledTimes(3);
        });
    });

    describe('7. Audit Hardening Regressions (Cache Invalidation, Numeric Protection, Cycles, Punctuation & Co-occurrence)', () => {
        it('invalidates offline index and AI session cache on in-place array mutations and example-only edits', async () => {
            const mutableCorpus: DictionaryEntry[] = [
                { viet: 'nhà', ethnic: 'hngêi', exampleViet: 'Nhà mới', exampleEthnic: 'Hngêi nếo' }
            ];
            expect(translateText('nhà', 'viet_to_ethnic', mutableCorpus).translatedText).toBe('hngêi');

            // Same-length in-place mutation must invalidate WeakMap cache
            mutableCorpus[0] = {
                viet: 'nhà',
                ethnic: 'hnam',
                exampleViet: 'Nhà mới',
                exampleEthnic: 'Hnam nếo'
            };
            expect(translateText('nhà', 'viet_to_ethnic', mutableCorpus).translatedText).toBe('hnam');

            // Example-only edit on a fresh array must produce a new corpusVersion & bypass AI cache
            setAiTranslateUrl('https://ai.example.test/translate');
            let calls = 0;
            vi.stubGlobal(
                'fetch',
                vi.fn().mockImplementation(async () => {
                    calls += 1;
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({ translatedText: `AI-${calls}`, provider: 'mock' })
                    };
                })
            );
            const c1: DictionaryEntry[] = [
                {
                    viet: 'nhà',
                    ethnic: 'hngêi',
                    exampleViet: 'Nhà rất đẹp ở gần sông.',
                    exampleEthnic: 'Hngêi lĕm a kroáng.'
                }
            ];
            const c2: DictionaryEntry[] = [
                {
                    viet: 'nhà',
                    ethnic: 'hngêi',
                    exampleViet: 'Nhà rất đẹp ở gần núi.',
                    exampleEthnic: 'Hngêi lĕm a ngok.'
                }
            ];
            const a1 = await requestAiTranslation('nhà đẹp', 'viet_to_ethnic', null, c1);
            const a2 = await requestAiTranslation('nhà đẹp', 'viet_to_ethnic', null, c2);
            expect(a1.translatedText).toBe('AI-1');
            expect(a2.translatedText).toBe('AI-2');
            expect(a2.fromCache).toBe(false);
        });

        it('protects formatted numbers atomically even when a sub-number exists in the dictionary', () => {
            const corpus: DictionaryEntry[] = [
                { viet: '234', ethnic: 'qq' },
                { viet: 'bạn', ethnic: 'chiĕ' }
            ];
            const res = translateText('Bạn 1.234,50 kg.', 'viet_to_ethnic', corpus);
            expect(res.translatedText).toContain('1.234,50');
            expect(res.translatedText).not.toContain('qq');
        });

        it('handles deep cross-reference chains iteratively without stack overflow and preserves empty-corpus punctuation segments', () => {
            const deepChain: DictionaryEntry[] = [];
            for (let i = 0; i < 600; i += 1) {
                deepChain.push({ viet: `Dạng viết khác của w${i + 1}`, ethnic: `w${i}` });
            }
            deepChain.push({ viet: 'đích cuối', ethnic: 'w600' });

            // Must not throw RangeError
            expect(() => translateText('w0', 'ethnic_to_viet', deepChain)).not.toThrow();
            expect(translateText('w595', 'ethnic_to_viet', deepChain).translatedText).toBe('đích cuối');

            // Empty corpus preserves word + punctuation segment boundaries
            const emptyRes = translateText('xin chào, bạn!', 'viet_to_ethnic', []);
            expect(emptyRes.mode).toBe('unmatched');
            expect(emptyRes.segments.some((s) => s.isPunctuation && s.source === ',')).toBe(true);
            expect(emptyRes.segments.some((s) => s.isPunctuation && s.source === '!')).toBe(true);
            expect(emptyRes.totalCount).toBe(3);
        });

        it('does not erase commas during TM slot substitution and deduplicates per-sentence co-occurrence counts', () => {
            const corpus: DictionaryEntry[] = [
                {
                    viet: 'alpha',
                    ethnic: 'a',
                    exampleViet: 'alpha beta gamma delta',
                    exampleEthnic: 'a b1, b2 c d'
                },
                { viet: 'beta', ethnic: 'b1 b2' },
                { viet: 'epsilon', ethnic: 'e' },
                { viet: 'gamma', ethnic: 'c' },
                { viet: 'delta', ethnic: 'd' },
                {
                    viet: 'lặp',
                    ethnic: 'rep',
                    exampleViet: 'lặp lặp lặp mới',
                    exampleEthnic: 'rep rep rep neo'
                }
            ];

            // Query has comma that template lacks -> must abstain from template substitution and keep comma
            const withComma = translateText('alpha, epsilon gamma delta', 'viet_to_ethnic', corpus);
            expect(withComma.translatedText).toContain(',');

            // Repeated token inside a single sentence must count as 1 distinct sentence co-occurrence, not 3
            const idx = getCorpusIndex(corpus);
            const sc = idx.alignment.getScore('viet_to_ethnic', 'lặp', 'rep');
            expect(sc?.coocCount).toBe(1);
        });
    });

    describe('8. Statistical Bilingual Phrase Table Induction & Calibrated NULL-Alignment (0% Hardcode)', () => {
        it('induces NULL-boundary phrase compression purely statistically on a nonsensical conlang while preserving content usage', () => {
            // Completely synthetic language with zero Vietnamese or Xơ Đăng vocabulary.
            // "blorp" is a real content word ("glim"), but is dropped before "zax" and "kex"
            // across bilingual examples. There is NO explicit "blorp zax" dictionary headword.
            const conlang: DictionaryEntry[] = [
                { viet: 'blorp', ethnic: 'glim', exampleViet: 'blorp hme', exampleEthnic: 'glim hme' },
                { viet: 'zax', ethnic: 'quux', exampleViet: 'blorp zax foo', exampleEthnic: 'quux bar' },
                { viet: 'foo', ethnic: 'bar', exampleViet: 'blorp zax plin', exampleEthnic: 'quux vorp' },
                { viet: 'plin', ethnic: 'vorp', exampleViet: 'blorp zax dax', exampleEthnic: 'quux krel' },
                { viet: 'kex', ethnic: 'narn', exampleViet: 'blorp kex foo', exampleEthnic: 'narn bar' },
                { viet: 'dax', ethnic: 'krel', exampleViet: 'blorp kex plin', exampleEthnic: 'narn vorp' },
                { viet: 'mox', ethnic: 'wip', exampleViet: 'blorp kex dax', exampleEthnic: 'narn krel' },
                { viet: 'vex', ethnic: 'zul', exampleViet: 'blorp mox', exampleEthnic: 'glim wip' },
                { viet: 'tov', ethnic: 'bren', exampleViet: 'dax plin', exampleEthnic: 'krel vorp' }
            ];

            const index = getCorpusIndex(conlang);
            const pNullBlorp = index.alignment.getNullProb('viet_to_ethnic', 'blorp');
            const pNullZax = index.alignment.getNullProb('viet_to_ethnic', 'zax');
            expect(pNullBlorp).toBeGreaterThan(0.35);
            expect(pNullZax).toBeLessThan(0.25);

            const induced = index.alignment.getInducedPhrases('viet_to_ethnic');
            const blorpZax = induced.find((p) => p.sourcePhrase === 'blorp zax');
            expect(blorpZax).toBeDefined();
            expect(blorpZax?.targetPhrase).toBe('quux');
            expect(blorpZax?.hasNullBoundary).toBe(true);
            expect(blorpZax?.count).toBeGreaterThanOrEqual(3);

            // Statistically induced phrase beats naive single-word split ("glim quux")
            const phraseRes = translateText('blorp zax', 'viet_to_ethnic', conlang);
            expect(phraseRes.translatedText).toBe('quux');
            expect(phraseRes.mode).toBe('phrase');
            expect(phraseRes.segments[0]?.matchTier).toBe('induced');

            // Works when embedded inside a novel multi-word sentence
            const embeddedRes = translateText('blorp zax mox', 'viet_to_ethnic', conlang);
            expect(embeddedRes.translatedText).toBe('quux wip');

            // Negative controls: content uses of "blorp" MUST NOT be deleted
            expect(translateText('blorp hme', 'viet_to_ethnic', conlang).translatedText).toBe('glim hme');
            expect(translateText('blorp mox', 'viet_to_ethnic', conlang).translatedText).toBe('glim wip');
            expect(translateText('blorp vex', 'viet_to_ethnic', conlang).translatedText).toBe('glim zul');
        });

        it('induces polite greeting/gratitude phrases purely from bilingual examples without explicit headwords or hardcoding', () => {
            const fullCorpus = loadFullCorpus().filter((entry) => {
                const v = entry.viet.trim().toLowerCase();
                return v !== 'xin chào' && v !== 'xin cảm ơn';
            });
            const politeExamples: DictionaryEntry[] = [
                { ethnic: 'kôh', viet: 'chào', exampleViet: 'Xin chào anh!', exampleEthnic: 'Kôh kơ eh!' },
                { ethnic: 'kôh', viet: 'chào', exampleViet: 'Xin chào em!', exampleEthnic: 'Kôh kơ o!' },
                { ethnic: 'kôh', viet: 'chào', exampleViet: 'Xin chào mẹ!', exampleEthnic: 'Kôh kơ nôu!' },
                { ethnic: 'mơnê', viet: 'cảm ơn', exampleViet: 'Xin cảm ơn anh!', exampleEthnic: 'Mơnê kơ eh!' },
                { ethnic: 'mơnê', viet: 'cảm ơn', exampleViet: 'Xin cảm ơn em!', exampleEthnic: 'Mơnê kơ o!' },
                { ethnic: 'mơnê', viet: 'cảm ơn', exampleViet: 'Xin cảm ơn mẹ!', exampleEthnic: 'Mơnê kơ nôu!' }
            ];
            const augmented = [...fullCorpus, ...politeExamples];

            // 2-word & 3-word polite expressions induced purely from examples (NO "pa kôh" / "pa mơnê")
            const helloRes = translateText('xin chào', 'viet_to_ethnic', augmented);
            expect(helloRes.translatedText).toBe('kôh');
            expect(helloRes.segments[0]?.matchTier).toBe('induced');

            const thanksRes = translateText('xin cảm ơn', 'viet_to_ethnic', augmented);
            expect(thanksRes.translatedText).toBe('mơnê');
            expect(thanksRes.segments[0]?.matchTier).toBe('induced');

            // Exact TM and compositional content requests remain 100% protected
            expect(translateText('xin cơm', 'viet_to_ethnic', augmented).translatedText).toBe('pa hme');
            expect(translateText('xin tiền', 'viet_to_ethnic', augmented).translatedText).toBe('pa líên');
            expect(translateText('con tôi', 'viet_to_ethnic', augmented).translatedText).toBe('kúên á');
        }, 15000);

        it('enforces explicit dictionary > exact TM > induced phrase precedence, protects overlapping dictionary spans, and blocks copied-content deletion', () => {
            // 1. Explicit dictionary entry on the same span ALWAYS overrides an induced phrase
            const corpusWithDictOverride: DictionaryEntry[] = [
                { viet: 'blorp', ethnic: 'glim', exampleViet: 'blorp hme', exampleEthnic: 'glim hme' },
                { viet: 'zax', ethnic: 'quux', exampleViet: 'blorp zax foo', exampleEthnic: 'quux bar' },
                { viet: 'foo', ethnic: 'bar', exampleViet: 'blorp zax plin', exampleEthnic: 'quux vorp' },
                { viet: 'plin', ethnic: 'vorp', exampleViet: 'blorp zax dax', exampleEthnic: 'quux krel' },
                { viet: 'kex', ethnic: 'narn', exampleViet: 'blorp kex foo', exampleEthnic: 'narn bar' },
                { viet: 'dax', ethnic: 'krel', exampleViet: 'blorp kex plin', exampleEthnic: 'narn vorp' },
                { viet: 'mox', ethnic: 'wip', exampleViet: 'blorp kex dax', exampleEthnic: 'narn krel' },
                // Explicit dictionary entry for "blorp zax" must ALWAYS override induced "quux"
                { viet: 'blorp zax', ethnic: 'explicit_target' }
            ];

            const dictIndex = getCorpusIndex(corpusWithDictOverride);
            expect(dictIndex.vietTables.inducedPhrases.get('blorp zax')).toBeUndefined();

            const direct = translateText('blorp zax', 'viet_to_ethnic', corpusWithDictOverride);
            expect(direct.mode).toBe('exact');
            expect(direct.translatedText).toBe('explicit_target');

            const inClause = translateText('blorp zax mox', 'viet_to_ethnic', corpusWithDictOverride);
            expect(inClause.translatedText).toBe('explicit_target wip');
            expect(inClause.segments[0]?.matchTier).toBe('exact');

            // 2. Copied unaligned content token appearing >= 3 times must STILL be blocked by Lost-Translation Guard
            const copiedContentCorpus: DictionaryEntry[] = [
                { viet: 'blorp', ethnic: 'glim', exampleViet: 'blorp hme foo', exampleEthnic: 'glim hme bar' },
                { viet: 'foo', ethnic: 'bar', exampleViet: 'blorp hme plin', exampleEthnic: 'glim hme vorp' },
                { viet: 'plin', ethnic: 'vorp', exampleViet: 'blorp hme dax', exampleEthnic: 'glim hme krel' },
                { viet: 'dax', ethnic: 'krel', exampleViet: 'dax plin', exampleEthnic: 'krel vorp' }
            ];
            const copiedIdx = getCorpusIndex(copiedContentCorpus);
            expect(
                copiedIdx.alignment
                    .getInducedPhrases('viet_to_ethnic')
                    .some((p) => p.sourcePhrase === 'blorp hme' && p.targetPhrase === 'glim')
            ).toBe(false);
            expect(translateText('blorp hme', 'viet_to_ethnic', copiedContentCorpus).translatedText).toBe(
                'glim hme'
            );

            // 3. Exact TM hit takes precedence over an induced phrase when no explicit headword exists
            const corpusWithTmOverride: DictionaryEntry[] = [
                { viet: 'blorp', ethnic: 'glim', exampleViet: 'blorp zax', exampleEthnic: 'exact_tm_target' },
                { viet: 'zax', ethnic: 'quux', exampleViet: 'blorp zax foo', exampleEthnic: 'quux bar' },
                { viet: 'foo', ethnic: 'bar', exampleViet: 'blorp zax plin', exampleEthnic: 'quux vorp' },
                { viet: 'plin', ethnic: 'vorp', exampleViet: 'blorp zax dax', exampleEthnic: 'quux krel' },
                { viet: 'kex', ethnic: 'narn', exampleViet: 'blorp kex foo', exampleEthnic: 'narn bar' },
                { viet: 'dax', ethnic: 'krel', exampleViet: 'blorp kex plin', exampleEthnic: 'narn vorp' },
                { viet: 'mox', ethnic: 'wip', exampleViet: 'blorp kex dax', exampleEthnic: 'narn krel' }
            ];
            const tmHit = translateText('blorp zax', 'viet_to_ethnic', corpusWithTmOverride);
            expect(tmHit.mode).toBe('memory');
            expect(tmHit.translatedText).toBe('exact_tm_target');

            // 4. Real-corpus regression guards: induced phrases must neither displace overlapping
            // explicit multi-word dictionary entries nor delete content nouns/verbs
            const fullCorpus = loadFullCorpus();
            expect(translateText('Làm nhà dài hôm nay', 'viet_to_ethnic', fullCorpus).translatedText).toBe(
                'Pro rơpóng hai kố'
            );
            expect(
                translateText('xo lóang khuih to ếu hai kố', 'ethnic_to_viet', fullCorpus).translatedText
            ).toContain('gậy');
            expect(
                translateText('á bá kơpén hai kố', 'ethnic_to_viet', fullCorpus).translatedText
            ).toContain('quấn');
        });
    });
});
