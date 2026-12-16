import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import { normalizeOrthography } from '@/services/translation/normalizer';
import {
    getSuggestions,
    hasDictionaryMatch,
    searchDictionary,
    type DictionaryEntry
} from '@/services/dictionary.service';
import {
    clearGrammarCache,
    fetchGrammarV4,
    getCachedGrammarAiRules,
    getGrammarAiRules,
    type GrammarV4Data
} from '@/services/grammar.service';
import {
    clearAiTranslationCache,
    requestAiTranslation
} from '@/services/ai-translation.service';

const ORIGINAL_AI_URL = APP_CONFIG.AI_TRANSLATE_URL;

function setAiTranslateUrl(url: string): void {
    (APP_CONFIG as { AI_TRANSLATE_URL: string }).AI_TRANSLATE_URL = url;
}

function makeSampleGrammarData(overrides: Partial<GrammarV4Data> = {}): GrammarV4Data {
    return {
        version: '4.0',
        generatedAt: '2026-12-16T00:00:00.000Z',
        corpusScale: {
            vov4Articles: 42013,
            vov4Sentences: 331777,
            vov4Words: 11613327,
            vov4Categories: 9,
            diachronicYears: [2015, 2026]
        },
        aiRules: [
            'Trật tự câu chuẩn SVO; định ngữ đứng sau danh từ trung tâm.',
            'Phân biệt bị động hưởng lợi với bị động chịu tác động theo ngữ cảnh động từ.',
            'Chuẩn hóa chính tả Unicode NFC, không dùng ký tự bộ gõ cũ.'
        ],
        sections: [
            {
                id: 'sec-1',
                title: 'Trật tự từ & Cú pháp',
                summary: 'Cấu trúc SVO chuẩn dựa trên 42.013 bài VOV4.'
            }
        ],
        diachronic: {
            yearRange: [2015, 2026],
            years: [{ year: 2026, articles: 2862, pureUnicodePct: 100 }]
        },
        terminology: [
            {
                group: 'Địa lý – Hành chính lãnh thổ',
                pattern: 'kong pơlê',
                totalFreq: 76959,
                articleCount: 22263
            }
        ],
        ...overrides
    };
}

async function importWorkerModule() {
    const absWorkerPath = path
        .resolve(__dirname, '../../workers/ai-translate-worker.js')
        .replace(/\\/g, '/');
    const workerUrl = `file:///${absWorkerPath.replace(/^\/+/, '')}`;
    return (await import(/* @vite-ignore */ workerUrl)) as {
        buildPrompt: (
            text: string,
            direction: string,
            glossary: Array<{ source: string; target: string; alternatives?: string[] }>,
            examples: Array<{ source: string; target: string }>,
            draft: string,
            lockedSentences?: Array<{ source: string; target: string }>,
            segments?: Array<{ source: string; target: string; matched?: boolean; matchTier?: string }>,
            grammarRules?: string[]
        ) => { systemPrompt: string; userPrompt: string };
        default: {
            fetch: (
                req: Request,
                env: Record<string, unknown>,
                ctx?: { waitUntil?: (p: Promise<unknown>) => void }
            ) => Promise<Response>;
        };
    };
}

describe('Grammar v4.0 Integration — Normalizer S1-S4, grammar.service & Dynamic AI RAG', () => {
    beforeEach(() => {
        clearGrammarCache();
        clearAiTranslationCache();
        setAiTranslateUrl(ORIGINAL_AI_URL);
    });

    afterEach(() => {
        clearGrammarCache();
        clearAiTranslationCache();
        setAiTranslateUrl(ORIGINAL_AI_URL);
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    describe('1. Pure character-level S1-S4 legacy Central Highlands IME normalization', () => {
        it('converts legacy backslash breve and unmatched [/{ implosive markers while preserving genuine paired brackets', () => {
            expect(normalizeOrthography('[a\\ng')).toBe('ƀăng');
            expect(normalizeOrthography('tơru\\m')).toBe('tơrŭm');
            expect(normalizeOrthography('kơdre\\ng')).toBe('kơdrĕng');
            expect(normalizeOrthography('{uôn')).toBe('Ƀuôn');
            expect(normalizeOrthography('{ă')).toBe('Ƀă');
            expect(normalizeOrthography('kơ-[ăn')).toBe('kơ-ƀăn');
            expect(normalizeOrthography('K[uôr')).toBe('Kƀuôr');
            expect(normalizeOrthography('[lêi')).toBe('ƀlêi');
            expect(normalizeOrthography('H’{inh')).toBe("H'Ƀinh");

            // Extended vowel + backslash combinations (including uppercase & Vietnamese vowels)
            expect(normalizeOrthography('A\\ e\\ i\\ o\\ u\\ ơ\\ ư\\ ê\\ ô\\ â\\')).toBe(
                'Ă ĕ ĭ ŏ ŭ ơ\u0306 ư\u0306 ê\u0306 ô\u0306 â\u0306'.normalize('NFC')
            );

            // Genuine paired brackets MUST remain untouched
            expect(normalizeOrthography('[Ảnh minh họa]')).toBe('[Ảnh minh họa]');
            expect(normalizeOrthography('[chưa khớp]')).toBe('[chưa khớp]');
            expect(normalizeOrthography('{key}')).toBe('{key}');
            expect(normalizeOrthography('[Ảnh] và [ă')).toBe('[Ảnh] và ƀă');
            expect(normalizeOrthography('Mục [1] và kơ-[ăn')).toBe('Mục [1] và kơ-ƀăn');

            // Already-canonical text remains intact
            expect(normalizeOrthography('Tơdroăng pơkâ pơlê ƀă hngêi rông')).toBe(
                'Tơdroăng pơkâ pơlê ƀă hngêi rông'
            );
        });
    });

    describe('2. grammar.service.ts lazy loader, single-flight cache & safe fallback', () => {
        it('deduplicates concurrent fetches, caches for session, and clears cleanly', async () => {
            const sample = makeSampleGrammarData();
            const fetchMock = vi.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => sample
            });
            vi.stubGlobal('fetch', fetchMock);

            const [first, second] = await Promise.all([fetchGrammarV4(), fetchGrammarV4()]);
            expect(first).toEqual(sample);
            expect(second).toEqual(sample);
            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(String(fetchMock.mock.calls[0][0])).toContain('grammar-v4.json');

            // Subsequent getGrammarAiRules uses session cache with 0 extra network calls
            const aiRules = await getGrammarAiRules();
            expect(aiRules).toEqual({
                version: '4.0',
                rules: sample.aiRules
            });
            expect(getCachedGrammarAiRules()).toEqual(aiRules);
            expect(fetchMock).toHaveBeenCalledTimes(1);

            // After clearGrammarCache, next call fetches again
            clearGrammarCache();
            expect(getCachedGrammarAiRules()).toBeNull();
            await fetchGrammarV4();
            expect(fetchMock).toHaveBeenCalledTimes(2);
        });

        it('falls back silently to null on offline/404/network error without poisoning cache', async () => {
            const fetchMock = vi
                .fn()
                .mockRejectedValueOnce(new Error('Network offline'))
                .mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) })
                .mockResolvedValueOnce({
                    ok: true,
                    status: 200,
                    json: async () => makeSampleGrammarData()
                });
            vi.stubGlobal('fetch', fetchMock);

            expect(await fetchGrammarV4()).toBeNull();
            expect(await getGrammarAiRules()).toBeNull();
            // Recovers automatically once network returns
            const recovered = await getGrammarAiRules();
            expect(recovered?.version).toBe('4.0');
            expect(recovered?.rules.length).toBe(3);
            expect(fetchMock).toHaveBeenCalledTimes(3);
        });
    });

    describe('3. Dynamic grammarRules injection in ai-translation.service.ts', () => {
        it('attaches preloaded grammarRules (capped at 16) and grammarVersion to AI POST payload', async () => {
            setAiTranslateUrl('https://ai.example.test/translate');
            const twentyRules = Array.from({ length: 20 }, (_, i) => `Quy tắc động số ${i + 1}`);
            const grammarMock = vi.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => makeSampleGrammarData({ aiRules: twentyRules })
            });
            vi.stubGlobal('fetch', grammarMock);
            await fetchGrammarV4();

            const aiFetchMock = vi.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => ({
                    translatedText: 'Bản dịch có ngữ pháp động',
                    provider: 'gemini:gemini-2.5-flash'
                })
            });
            vi.stubGlobal('fetch', aiFetchMock);

            const res = await requestAiTranslation('Câu cần dịch thử nghiệm.', 'viet_to_ethnic');
            expect(res.translatedText).toBe('Bản dịch có ngữ pháp động');
            expect(aiFetchMock).toHaveBeenCalledTimes(1);

            const [, init] = aiFetchMock.mock.calls[0] as [string, RequestInit];
            const body = JSON.parse(String(init.body)) as {
                grammarVersion?: string;
                grammarRules?: string[];
            };
            expect(body.grammarVersion).toBe('4.0');
            expect(body.grammarRules).toHaveLength(16);
            expect(body.grammarRules?.[0]).toBe('Quy tắc động số 1');
            expect(body.grammarRules?.[15]).toBe('Quy tắc động số 16');
        });
    });

    describe('4. Worker buildPrompt & v4 Edge Cache scoping', () => {
        it('injects dynamic grammarRules block into userPrompt and leaves behavior unchanged when empty', async () => {
            const workerMod = await importWorkerModule();

            const withoutRules = workerMod.buildPrompt(
                'Mẫu câu kiểm thử',
                'viet_to_ethnic',
                [],
                [],
                '',
                [],
                [],
                []
            );
            expect(withoutRules.userPrompt).not.toContain('Quy tắc ngữ pháp chuẩn truy hồi động');

            const longRule = 'A'.repeat(320);
            const rules = Array.from({ length: 24 }, (_, idx) => (idx === 0 ? longRule : `Rule #${idx + 1}`));
            const withRules = workerMod.buildPrompt(
                'Mẫu câu kiểm thử',
                'viet_to_ethnic',
                [],
                [],
                '',
                [],
                [],
                rules
            );

            expect(withRules.userPrompt).toContain(
                'Quy tắc ngữ pháp chuẩn truy hồi động (áp dụng cho trật tự từ, thì-thể, bị động và chính tả):'
            );
            expect(withRules.userPrompt).toContain(`- ${'A'.repeat(260)}`);
            expect(withRules.userPrompt).not.toContain('A'.repeat(261));
            expect(withRules.userPrompt).toContain('- Rule #20');
            expect(withRules.userPrompt).not.toContain('- Rule #21');
        });

        it('uses /v4/ Edge Cache namespace and invalidates cache when grammarRules change', async () => {
            const workerMod = await importWorkerModule();

            const cacheKeys: string[] = [];
            const memStore = new Map<string, Response>();
            const mockCache = {
                match: vi.fn(async (keyReq: Request) => {
                    cacheKeys.push(keyReq.url);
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
                        choices: [{ message: { content: `Bản dịch lần ${callCount}` } }]
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            });
            vi.stubGlobal('fetch', upstreamFetch);

            const makeReq = (grammarVersion: string, grammarRules: string[]) =>
                new Request('https://worker.example.test/', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.1' },
                    body: JSON.stringify({
                        text: 'Câu kiểm thử cache v4',
                        direction: 'viet_to_ethnic',
                        glossary: [],
                        examples: [],
                        draft: '',
                        grammarVersion,
                        grammarRules
                    })
                });

            const env = { GROQ_API_KEY: 'test-key' };

            const r1 = await workerMod.default.fetch(makeReq('4.0', ['Rule A']), env);
            expect(r1.headers.get('X-Translation-Cache')).toBe('MISS');

            // Same rules -> HIT
            const r2 = await workerMod.default.fetch(makeReq('4.0', ['Rule A']), env);
            expect(r2.headers.get('X-Translation-Cache')).toBe('HIT');
            expect(upstreamFetch).toHaveBeenCalledTimes(1);

            // Different grammarRules -> MISS (cache invalidated!)
            const r3 = await workerMod.default.fetch(makeReq('4.0', ['Rule B']), env);
            expect(r3.headers.get('X-Translation-Cache')).toBe('MISS');
            expect(upstreamFetch).toHaveBeenCalledTimes(2);

            // All cache keys use /v4/ namespace
            expect(cacheKeys.length).toBeGreaterThanOrEqual(3);
            expect(cacheKeys.every((url) => url.includes('/v4/'))).toBe(true);
        });
    });

    describe('5. Dictionary card search & suggestions with legacy VOV4 IME queries', () => {
        const sampleDict: DictionaryEntry[] = [
            { viet: 'Tay', ethnic: 'kŏ' },
            { viet: 'Thứ tư', ethnic: 'hai pŭn' },
            { viet: 'Tham gia', ethnic: 'mot ƀă' }
        ];

        it('normalizes legacy IME queries in searchDictionary, hasDictionaryMatch, and getSuggestions', () => {
            expect(searchDictionary('ko\\', 'ethnic_to_viet', sampleDict)[0]?.viet).toBe('Tay');
            expect(searchDictionary('hai pu\\n', 'ethnic_to_viet', sampleDict)[0]?.viet).toBe('Thứ tư');
            expect(searchDictionary('mot [ă', 'ethnic_to_viet', sampleDict)[0]?.viet).toBe('Tham gia');
            expect(hasDictionaryMatch('mot [ă', 'ethnic_to_viet', sampleDict)).toBe(true);
            expect(getSuggestions('ko\\', 'ethnic_to_viet', sampleDict)).toContain('kŏ');
            expect(getSuggestions('mot [ă', 'ethnic_to_viet', sampleDict)).toContain('mot ƀă');
        });
    });
});
