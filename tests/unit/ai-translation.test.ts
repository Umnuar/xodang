import path from 'path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import type { DictionaryEntry } from '@/services/dictionary.service';
import type { TranslationResult } from '@/services/translation.service';
import {
    buildMultiSenseGlossary,
    clearAiTranslationCache,
    requestAiTranslation,
    selectRelevantExamples,
    shouldAutoUpgradeToAi
} from '@/services/ai-translation.service';

const ORIGINAL_AI_URL = APP_CONFIG.AI_TRANSLATE_URL;

function setAiTranslateUrl(url: string): void {
    (APP_CONFIG as { AI_TRANSLATE_URL: string }).AI_TRANSLATE_URL = url;
}

function makeDraft(
    mode: string,
    overrides: Partial<TranslationResult> = {}
): TranslationResult {
    return {
        sourceText: 'pa kôh',
        translatedText: 'bố chào',
        direction: 'ethnic_to_viet',
        mode: mode as TranslationResult['mode'],
        confidence: 0.8,
        matchedCount: 2,
        totalCount: 2,
        segments: [],
        ...overrides
    };
}

describe('Phase 3 AI RAG Upgrades', () => {
    beforeEach(() => {
        clearAiTranslationCache();
        setAiTranslateUrl(ORIGINAL_AI_URL);
    });

    afterEach(() => {
        setAiTranslateUrl(ORIGINAL_AI_URL);
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    describe('selectRelevantExamples', () => {
        it('splits pipe-separated bilingual examples and skips parenthetical meta notes', () => {
            const corpus: DictionaryEntry[] = [
                {
                    viet: 'rừng',
                    ethnic: 'bri',
                    exampleViet:
                        '(Ghi chú: ví dụ về rừng) | Họ đi vào rừng lấy củi. | Nhà của tôi ở gần suối.',
                    exampleEthnic:
                        '(Note: forest usage) | Vâi lăm tung bri xo long. | Hnam dêi á ối kơtêk đak.'
                },
                {
                    viet: 'trường',
                    ethnic: 'trơăng',
                    exampleViet: '(Ghi chú ngữ cảnh trong làng)',
                    exampleEthnic: '(Context note about village)'
                }
            ];

            const results = selectRelevantExamples('Vâi lăm tung bri', 'ethnic_to_viet', corpus, 5);

            expect(results).toHaveLength(1);
            expect(results[0]).toEqual({
                source: 'Vâi lăm tung bri xo long.',
                target: 'Họ đi vào rừng lấy củi.'
            });
            expect(results[0].source).not.toContain('|');
            expect(results[0].target).not.toContain('|');
            expect(results.some((ex) => ex.source.startsWith('(') || ex.target.startsWith('('))).toBe(false);
        });

        it('keeps unsplit pair when pipe segment counts do not match', () => {
            const corpus: DictionaryEntry[] = [
                {
                    viet: 'nước',
                    ethnic: 'đak',
                    exampleViet: 'Uống nước sạch | Rửa tay bằng nước',
                    exampleEthnic: 'Ngă đak rơhêng.'
                }
            ];

            const results = selectRelevantExamples('Ngă đak rơhêng', 'ethnic_to_viet', corpus, 3);
            expect(results).toHaveLength(1);
            expect(results[0].source).toBe('Ngă đak rơhêng.');
            expect(results[0].target).toBe('Uống nước sạch | Rửa tay bằng nước');
        });
    });

    describe('buildMultiSenseGlossary', () => {
        const HOMONYM_CORPUS: DictionaryEntry[] = [
            { viet: 'bố', ethnic: 'pa' },
            { viet: 'cha', ethnic: 'pa' },
            { viet: 'xin', ethnic: 'pa' },
            { viet: 'khẩn cầu', ethnic: 'pa' },
            { viet: 'nài nỉ', ethnic: 'pa' },
            { viet: 'van xin', ethnic: 'pa' },
            { viet: 'chúng ta', ethnic: 'pá' },
            { viet: 'chào', ethnic: 'kôh' },
            { viet: 'thờ, vái', ethnic: 'kôh' },
            { viet: 'Dạng viết khác của kôh', ethnic: 'kôh' },
            { viet: 'Biến thể của pa', ethnic: 'pa' },
            { viet: 'Cách viết khác của pa', ethnic: 'pa' },
            { viet: 'Xem thêm kôh', ethnic: 'kôh' },
            { viet: 'rừng', ethnic: 'bri; brêi' },
            { viet: 'nhà', ethnic: 'hnam / hngêi' }
        ];

        it('attaches up to 4 clean homonym alternatives and omits meta cross-references', () => {
            const draft = makeDraft('phrase', {
                sourceText: 'pa kôh bri',
                translatedText: 'bố chào rừng',
                segments: [
                    { source: 'pa', target: 'bố', matched: true },
                    { source: ' ', target: ' ', matched: true, isPunctuation: true },
                    { source: 'kôh', target: 'chào', matched: true },
                    { source: ' ', target: ' ', matched: true, isPunctuation: true },
                    { source: 'bri', target: 'rừng', matched: true }
                ]
            });

            const glossary = buildMultiSenseGlossary(
                'pa kôh bri',
                'ethnic_to_viet',
                draft,
                HOMONYM_CORPUS
            );

            const paEntry = glossary.find((g) => g.source === 'pa');
            expect(paEntry).toBeDefined();
            expect(paEntry?.target).toBe('bố');
            expect(paEntry?.alternatives).toEqual(['cha', 'xin', 'khẩn cầu', 'nài nỉ']);
            expect(paEntry?.alternatives).toHaveLength(4);
            // Must not pull senses from accented "pá" or meta cross-references
            expect(paEntry?.alternatives).not.toContain('chúng ta');
            expect(paEntry?.alternatives?.some((a) => /biến thể|cách viết/i.test(a))).toBe(false);

            const kohEntry = glossary.find((g) => g.source === 'kôh');
            expect(kohEntry).toEqual({
                source: 'kôh',
                target: 'chào',
                alternatives: ['thờ', 'vái']
            });

            // Single-sense word omits alternatives property
            const briEntry = glossary.find((g) => g.source === 'bri');
            expect(briEntry).toEqual({ source: 'bri', target: 'rừng' });
            expect('alternatives' in (briEntry || {})).toBe(false);
        });

        it('includes dictionary guidance for unmatched tokens present in corpus (including split ; / keys)', () => {
            const draft = makeDraft('partial', {
                sourceText: 'pa hngêi xyz',
                translatedText: 'bố hngêi xyz',
                segments: [
                    { source: 'pa', target: 'bố', matched: true },
                    { source: 'hngêi', target: 'hngêi', matched: false },
                    { source: 'xyz', target: 'xyz', matched: false }
                ]
            });

            const glossary = buildMultiSenseGlossary(
                'pa hngêi xyz',
                'ethnic_to_viet',
                draft,
                HOMONYM_CORPUS
            );

            expect(glossary.map((g) => g.source)).toEqual(['pa', 'hngêi']);
            expect(glossary[1]).toEqual({ source: 'hngêi', target: 'nhà' });
        });
    });

    describe('shouldAutoUpgradeToAi', () => {
        it('returns false when AI translation endpoint is not configured', () => {
            setAiTranslateUrl('');
            expect(shouldAutoUpgradeToAi('tôi đi vào rừng', makeDraft('phrase'))).toBe(false);
        });

        it('evaluates exact, memory, empty, 1-word, 2-word partial/unmatched, and >=3-word inputs', () => {
            setAiTranslateUrl('https://ai.example.com/translate');

            // Never upgrade exact, memory, empty, or blank text
            expect(shouldAutoUpgradeToAi('tôi đi vào rừng', makeDraft('exact'))).toBe(false);
            expect(shouldAutoUpgradeToAi('tôi đi vào rừng', makeDraft('memory'))).toBe(false);
            expect(shouldAutoUpgradeToAi('tôi đi vào rừng', makeDraft('empty'))).toBe(false);
            expect(shouldAutoUpgradeToAi('   ', makeDraft('phrase'))).toBe(false);
            expect(shouldAutoUpgradeToAi('tôi đi vào rừng', null)).toBe(false);

            // 1-word inputs should stay offline
            expect(shouldAutoUpgradeToAi('rừng', makeDraft('unmatched'))).toBe(false);
            expect(shouldAutoUpgradeToAi('rừng', makeDraft('partial'))).toBe(false);
            expect(shouldAutoUpgradeToAi('rừng', makeDraft('phrase'))).toBe(false);

            // 2-word inputs: upgrade only when partial or unmatched
            expect(shouldAutoUpgradeToAi('đi rừng', makeDraft('phrase'))).toBe(false);
            expect(shouldAutoUpgradeToAi('đi rừng', makeDraft('partial'))).toBe(true);
            expect(shouldAutoUpgradeToAi('xyz abc', makeDraft('unmatched'))).toBe(true);

            // >=3-word inputs: upgrade phrase, partial, and unmatched
            expect(shouldAutoUpgradeToAi('tôi đi rừng', makeDraft('phrase'))).toBe(true);
            expect(shouldAutoUpgradeToAi('tôi đi vào rừng', makeDraft('partial'))).toBe(true);
            expect(shouldAutoUpgradeToAi('một hai ba', makeDraft('unmatched'))).toBe(true);
        });
    });

    describe('requestAiTranslation', () => {
        it('sends multi-sense alternatives in glossary payload and caches repeated requests', async () => {
            setAiTranslateUrl('https://ai.example.com/translate');

            const fetchMock = vi.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => ({
                    translatedText: 'Xin chào bố',
                    provider: 'gemini:gemini-2.5-flash'
                })
            });
            vi.stubGlobal('fetch', fetchMock);

            const corpus: DictionaryEntry[] = [
                {
                    viet: 'bố',
                    ethnic: 'pa',
                    exampleViet: '(Lưu ý) | Bố tôi đi vào rừng.',
                    exampleEthnic: '(Note) | Pa á lăm tung bri.'
                },
                { viet: 'cha', ethnic: 'pa' },
                { viet: 'xin', ethnic: 'pa' },
                { viet: 'chào', ethnic: 'kôh' },
                { viet: 'thờ', ethnic: 'kôh' },
                { viet: 'vái', ethnic: 'kôh' }
            ];

            const draft = makeDraft('phrase', {
                sourceText: 'kôh pa á',
                translatedText: 'chào bố tôi',
                segments: [
                    { source: 'kôh', target: 'chào', matched: true },
                    { source: 'pa', target: 'bố', matched: true }
                ]
            });

            const first = await requestAiTranslation('kôh pa á', 'ethnic_to_viet', draft, corpus);
            expect(first).toEqual({
                translatedText: 'Xin chào bố',
                provider: 'gemini:gemini-2.5-flash',
                fromCache: false
            });
            expect(fetchMock).toHaveBeenCalledTimes(1);

            const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
            const sentBody = JSON.parse(String(init.body)) as {
                text: string;
                direction: string;
                glossary: Array<{ source: string; target: string; alternatives?: string[] }>;
                examples: Array<{ source: string; target: string }>;
                draft: string;
            };

            expect(sentBody.glossary).toEqual([
                { source: 'kôh', target: 'chào', alternatives: ['thờ', 'vái'] },
                { source: 'pa', target: 'bố', alternatives: ['cha', 'xin'] }
            ]);
            expect(sentBody.examples).toEqual([
                { source: 'Pa á lăm tung bri.', target: 'Bố tôi đi vào rừng.' }
            ]);

            // Repeated identical request should hit session cache without calling fetch again
            const second = await requestAiTranslation('kôh pa á', 'ethnic_to_viet', draft, corpus);
            expect(second).toEqual({
                translatedText: 'Xin chào bố',
                provider: 'gemini:gemini-2.5-flash',
                fromCache: true
            });
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('caches multi-paragraph translations per paragraph so editing one paragraph keeps untouched paragraphs verbatim', async () => {
            setAiTranslateUrl('https://ai.example.com/translate');

            const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
                const body = JSON.parse(String(init?.body || '{}')) as { text: string };
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        translatedText: `[AI:${body.text}]`,
                        provider: 'gemini:gemini-2.5-flash'
                    })
                };
            });
            vi.stubGlobal('fetch', fetchMock);

            const first = await requestAiTranslation(
                'Đoạn một gốc.\n\nĐoạn hai đúng.\n\nĐoạn ba đúng.',
                'viet_to_ethnic'
            );
            expect(first.translatedText).toBe('[AI:Đoạn một gốc.]\n\n[AI:Đoạn hai đúng.]\n\n[AI:Đoạn ba đúng.]');
            expect(fetchMock).toHaveBeenCalledTimes(3);

            // User edits ONLY paragraph 1 -> paragraphs 2 & 3 MUST stay frozen from cache (only 1 new AI call!)
            const second = await requestAiTranslation(
                'Đoạn một đã sửa.\n\nĐoạn hai đúng.\n\nĐoạn ba đúng.',
                'viet_to_ethnic'
            );
            expect(second.translatedText).toBe('[AI:Đoạn một đã sửa.]\n\n[AI:Đoạn hai đúng.]\n\n[AI:Đoạn ba đúng.]');
            expect(fetchMock).toHaveBeenCalledTimes(4);
        });

        it('passes lockedSentences for unchanged sentences when editing inside a single multi-sentence paragraph', async () => {
            setAiTranslateUrl('https://ai.example.com/translate');

            const fetchMock = vi
                .fn()
                .mockResolvedValueOnce({
                    ok: true,
                    status: 200,
                    json: async () => ({
                        translatedText: 'Á lăm hok. Hngêi á ối kơtêk tea.',
                        provider: 'gemini:gemini-2.5-flash'
                    })
                })
                .mockResolvedValueOnce({
                    ok: true,
                    status: 200,
                    json: async () => ({
                        translatedText: 'Á lăm tung bri. Hngêi á ối kơtêk tea.',
                        provider: 'gemini:gemini-2.5-flash'
                    })
                });
            vi.stubGlobal('fetch', fetchMock);

            await requestAiTranslation('Tôi đi học. Nhà tôi ở gần suối.', 'viet_to_ethnic');
            await requestAiTranslation('Tôi đi vào rừng. Nhà tôi ở gần suối.', 'viet_to_ethnic');

            expect(fetchMock).toHaveBeenCalledTimes(2);
            const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
            const secondBody = JSON.parse(String(secondInit.body)) as {
                lockedSentences?: Array<{ source: string; target: string }>;
            };
            expect(secondBody.lockedSentences).toEqual([
                { source: 'Nhà tôi ở gần suối.', target: 'Hngêi á ối kơtêk tea.' }
            ]);
        });
    });

    describe('worker buildPrompt', () => {
        it('formats homonym alternatives and includes strengthened anti-fabrication rules', async () => {
            const absWorkerPath = path
                .resolve(__dirname, '../../workers/ai-translate-worker.js')
                .replace(/\\/g, '/');
            const workerUrl = `file:///${absWorkerPath.replace(/^\/+/, '')}`;
            const workerMod = (await import(/* @vite-ignore */ workerUrl)) as {
                buildPrompt: (
                    text: string,
                    direction: string,
                    glossary: Array<{ source: string; target: string; alternatives?: string[] }>,
                    examples: Array<{ source: string; target: string }>,
                    draft: string
                ) => { systemPrompt: string; userPrompt: string };
            };

            const { systemPrompt, userPrompt } = workerMod.buildPrompt(
                'kôh pa',
                'ethnic_to_viet',
                [
                    { source: 'pa', target: 'bố', alternatives: ['cha', 'xin', 'khẩn cầu', 'nài nỉ', 'thừa'] },
                    { source: 'bri', target: 'rừng' }
                ],
                [{ source: 'Pa á lăm tung bri.', target: 'Bố tôi đi vào rừng.' }],
                'chào bố'
            );

            expect(userPrompt).toContain('- pa = bố (nghĩa đồng âm khác: cha | xin | khẩn cầu | nài nỉ)');
            expect(userPrompt).not.toContain('thừa');
            expect(userPrompt).toContain('- bri = rừng');
            expect(systemPrompt).toMatch(/nghĩa đồng âm/i);
            expect(systemPrompt).toMatch(/không tự bịa/i);
        });

        it('serves repeated identical requests from Edge Cache without burning AI quota', async () => {
            const absWorkerPath = path
                .resolve(__dirname, '../../workers/ai-translate-worker.js')
                .replace(/\\/g, '/');
            const workerUrl = `file:///${absWorkerPath.replace(/^\/+/, '')}`;
            const workerMod = (await import(/* @vite-ignore */ workerUrl)) as {
                default: {
                    fetch: (
                        req: Request,
                        env: Record<string, unknown>,
                        ctx?: { waitUntil?: (p: Promise<unknown>) => void }
                    ) => Promise<Response>;
                };
            };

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

            const upstreamFetch = vi.fn().mockResolvedValue(
                new Response(
                    JSON.stringify({
                        choices: [{ message: { content: 'Xin chào cả lớp' } }]
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
            );
            vi.stubGlobal('fetch', upstreamFetch);

            const makeReq = () =>
                new Request('https://worker.example.test/', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' },
                    body: JSON.stringify({
                        text: 'Kôh túm lâm',
                        direction: 'ethnic_to_viet',
                        glossary: [],
                        examples: [],
                        draft: ''
                    })
                });

            const env = { GROQ_API_KEY: 'test-groq-key' };
            const firstResp = await workerMod.default.fetch(makeReq(), env);
            expect(firstResp.status).toBe(200);
            expect(firstResp.headers.get('X-Translation-Cache')).toBe('MISS');
            const firstJson = (await firstResp.json()) as { translatedText: string; cached?: boolean };
            expect(firstJson.translatedText).toBe('Xin chào cả lớp');
            expect(upstreamFetch).toHaveBeenCalledTimes(1);

            const secondResp = await workerMod.default.fetch(makeReq(), env);
            expect(secondResp.status).toBe(200);
            expect(secondResp.headers.get('X-Translation-Cache')).toBe('HIT');
            const secondJson = (await secondResp.json()) as { translatedText: string; cached?: boolean };
            expect(secondJson.translatedText).toBe('Xin chào cả lớp');
            expect(secondJson.cached).toBe(true);
            // Upstream LLM must NOT be called a second time
            expect(upstreamFetch).toHaveBeenCalledTimes(1);
        });
    });
});
