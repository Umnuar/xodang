import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    classifyEntryKind,
    getSuggestions,
    hasDictionaryMatch,
    searchDictionary,
    searchDictionaryPaginated,
    warmDictionaryIndex,
    type DictionaryEntry
} from '@/services/dictionary.service';
import {
    disposeSearchWorker,
    searchDictionaryAsync,
    setSearchCorpus
} from '@/services/search-client.service';
import type { SearchWorkerRequest, SearchWorkerResponse } from '@/services/search.worker';
import { getMemoryCardPairs, getQuestionsForLevel, setGameDictionary } from '@/features/games/game-data';
import { buildStaticDataPack, packVocabTuple } from '../../scripts/generate-snapshot';

function buildSyntheticCorpus(wordCount: number, phraseCount: number): DictionaryEntry[] {
    const entries: DictionaryEntry[] = [];
    const seeds = ['cơm', 'nước', 'rừng', 'nhà', 'cây', 'sông', 'mẹ', 'chim'];

    for (let i = 0; i < wordCount; i++) {
        const seed = seeds[i % seeds.length];
        entries.push({
            viet: i < seeds.length ? seed : `${seed} ${i}`,
            ethnic: i < seeds.length ? `x_${seed}` : `x_${seed}_${i}`,
            kind: 'word'
        });
    }

    for (let i = 0; i < phraseCount; i++) {
        const seed = seeds[i % seeds.length];
        entries.push({
            viet: `tôi thấy ${seed} rất đẹp ở vùng ${i}`,
            ethnic: `o hlo ${seed} lĕ a kơdrăm ${i}`,
            kind: 'phrase'
        });
    }

    return entries;
}

function percentile95(samples: number[]): number {
    const sorted = [...samples].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return sorted[idx];
}

describe('Phase 1 scale, ranking, pagination, and static pack', () => {
    afterEach(() => {
        setGameDictionary([]);
        disposeSearchWorker();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('classifies words vs phrases and builds valid static tuple pack', () => {
        expect(classifyEntryKind('ăn', 'ka')).toBe('word');
        expect(classifyEntryKind('Say mê (sảng khoái)', 'Rơhú')).toBe('word');
        expect(classifyEntryKind('làm cha, làm mẹ', 'pơja')).toBe('phrase');
        expect(classifyEntryKind('Em thức dậy vào sáng sớm', 'O xông koi')).toBe('phrase');

        expect(
            packVocabTuple({
                viet: 'ăn',
                ethnic: 'ka',
                pronunciation: 'ka',
                driveId: '',
                exampleViet: '',
                exampleEthnic: ''
            })
        ).toEqual(['ăn', 'ka', 'ka']);

        const pack = buildStaticDataPack(
            [
                ['ăn', 'ka', '', 'drv1'],
                ['Em thức dậy sớm', 'O xông koi kơso', '', ''],
                ['', 'empty-viet']
            ],
            [['1', 'Câu hỏi', 'A', 'B', 'C', 'D', 'A', 'Giải thích']],
            [['Xin chào', 'Hơtô']],
            '2026-11-26T00:00:00.000Z'
        );

        expect(pack.manifest.totalEntries).toBe(2);
        expect(pack.manifest.chunks.words.count).toBe(1);
        expect(pack.manifest.chunks.phrases.count).toBe(1);
        expect(pack.manifest.chunks.quiz.count).toBe(1);
        expect(pack.manifest.chunks.chat.count).toBe(1);
        expect(pack.manifest.chunks.words.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(new TextEncoder().encode(pack.files['words.json']).byteLength).toBe(
            pack.manifest.chunks.words.bytes
        );
    });

    it('ranks word entries before phrase entries and handles pagination cleanly', () => {
        const sample: DictionaryEntry[] = [
            { viet: 'nước chảy xiết qua khe đá lớn', ethnic: 'dak kơtơng', kind: 'phrase' },
            { viet: 'nước', ethnic: 'dak', kind: 'word' },
            { viet: 'uống nước', ethnic: 'ngă dak', kind: 'word' }
        ];

        const ranked = searchDictionary('nước', 'viet_to_ethnic', sample);
        expect(ranked.map((e) => e.viet)).toEqual([
            'nước',
            'uống nước',
            'nước chảy xiết qua khe đá lớn'
        ]);

        const manyWords: DictionaryEntry[] = Array.from({ length: 45 }, (_, i) => ({
            viet: `mưa ${i}`,
            ethnic: `mơ-giă ${i}`,
            kind: 'word'
        }));

        const page1 = searchDictionaryPaginated('mưa', 'viet_to_ethnic', manyWords, {
            offset: 0,
            limit: 30
        });
        expect(page1.total).toBe(45);
        expect(page1.entries).toHaveLength(30);
        expect(page1.hasMore).toBe(true);
        expect(page1.nextOffset).toBe(30);

        const page2 = searchDictionaryPaginated('mưa', 'viet_to_ethnic', manyWords, {
            offset: page1.nextOffset,
            limit: 30
        });
        expect(page2.entries).toHaveLength(15);
        expect(page2.hasMore).toBe(false);
        expect(page2.nextOffset).toBe(45);
    });

    it('benchmarks 25,000 entries under 10ms p95 for search and prefix suggestions', () => {
        const corpus = buildSyntheticCorpus(10_000, 15_000);
        warmDictionaryIndex(corpus);

        const queries: Array<[string, 'viet_to_ethnic' | 'ethnic_to_viet']> = [
            ['cơm', 'viet_to_ethnic'],
            ['com', 'viet_to_ethnic'],
            ['nước', 'viet_to_ethnic'],
            ['nuoc', 'viet_to_ethnic'],
            ['rừng', 'viet_to_ethnic'],
            ['nhà', 'viet_to_ethnic'],
            ['500', 'viet_to_ethnic'],
            ['x_cơm', 'ethnic_to_viet'],
            ['x_nước', 'ethnic_to_viet'],
            ['khongtontai', 'viet_to_ethnic']
        ];

        for (const [q, dir] of queries) {
            searchDictionaryPaginated(q, dir, corpus, { offset: 0, limit: 30 });
            getSuggestions(q, dir, corpus, 8);
        }

        const searchTimesMs: number[] = [];
        const suggestTimesMs: number[] = [];

        for (let round = 0; round < 5; round++) {
            for (const [q, dir] of queries) {
                const t0 = performance.now();
                searchDictionaryPaginated(q, dir, corpus, { offset: 0, limit: 30 });
                searchTimesMs.push(performance.now() - t0);

                const s0 = performance.now();
                getSuggestions(q, dir, corpus, 8);
                suggestTimesMs.push(performance.now() - s0);
            }
        }

        const searchP95 = percentile95(searchTimesMs);
        const suggestP95 = percentile95(suggestTimesMs);

        expect(searchP95).toBeLessThan(10);
        expect(suggestP95).toBeLessThan(10);
    });

    it('scales game question generation over 25,000 entries and prioritizes words in level 1', () => {
        const corpus = buildSyntheticCorpus(10_000, 15_000);
        setGameDictionary(corpus);

        const coldStart = performance.now();
        const questions = getQuestionsForLevel(1, 10, 'viet_to_ethnic');
        const coldElapsedMs = performance.now() - coldStart;

        const warmStart = performance.now();
        const warmQuestions = getQuestionsForLevel(1, 10, 'viet_to_ethnic');
        const warmElapsedMs = performance.now() - warmStart;

        expect(questions).toHaveLength(10);
        expect(warmQuestions).toHaveLength(10);
        for (const q of questions) {
            expect(q.wrongs).toHaveLength(3);
            expect(q.wrongs).not.toContain(q.correct);
            expect(q.question.split(/\s+/).length).toBeLessThanOrEqual(2);
        }

        const memoryPairs = getMemoryCardPairs(1, 6);
        expect(memoryPairs).toHaveLength(12);
        expect(coldElapsedMs).toBeLessThan(600);
        expect(warmElapsedMs).toBeLessThan(150);
    });

    it('A2-2: hasDictionaryMatch checks both directions with accents/unaccented text and exits early without indexing', () => {
        const sample: DictionaryEntry[] = [
            { viet: 'Xin chào', ethnic: 'Bơ rơ ha' },
            { viet: 'Nước', ethnic: 'Đak' },
            { viet: 'Rừng già', ethnic: 'Bri kơdrăm' },
            { viet: 'Nhà'.normalize('NFD'), ethnic: 'Hngêi'.normalize('NFD') },
            { viet: 'nhàn rỗi', ethnic: 'brila' }
        ];

        expect(hasDictionaryMatch('xin chào', 'viet_to_ethnic', sample)).toBe(true);
        expect(hasDictionaryMatch('xin chao', 'viet_to_ethnic', sample)).toBe(true);
        expect(hasDictionaryMatch('nuoc', 'viet_to_ethnic', sample)).toBe(true);
        expect(hasDictionaryMatch('nhà', 'viet_to_ethnic', sample)).toBe(true);
        expect(hasDictionaryMatch('bơ rơ ha', 'ethnic_to_viet', sample)).toBe(true);
        expect(hasDictionaryMatch('bo ro ha', 'ethnic_to_viet', sample)).toBe(true);
        expect(hasDictionaryMatch('dak', 'ethnic_to_viet', sample)).toBe(true);
        expect(hasDictionaryMatch('đak', 'ethnic_to_viet', sample)).toBe(true);
        expect(hasDictionaryMatch('hngêi', 'ethnic_to_viet', sample)).toBe(true);
        expect(hasDictionaryMatch('hngei', 'ethnic_to_viet', sample)).toBe(true);
        expect(hasDictionaryMatch('bri', 'ethnic_to_viet', sample)).toBe(true);
        expect(hasDictionaryMatch('rừng', 'viet_to_ethnic', sample)).toBe(true);
        expect(hasDictionaryMatch('khongtontai', 'viet_to_ethnic', sample)).toBe(false);
        expect(hasDictionaryMatch('khongtontai', 'ethnic_to_viet', sample)).toBe(false);
        expect(hasDictionaryMatch('   ', 'viet_to_ethnic', sample)).toBe(false);
        expect(hasDictionaryMatch('', 'ethnic_to_viet', sample)).toBe(false);
        expect(hasDictionaryMatch('a'.repeat(101), 'viet_to_ethnic', sample)).toBe(false);

        const boundaryOnlySample: DictionaryEntry[] = [
            { viet: 'nhàn rỗi', ethnic: 'brila' }
        ];
        expect(hasDictionaryMatch('nhà', 'viet_to_ethnic', boundaryOnlySample)).toBe(false);
        expect(hasDictionaryMatch('bri', 'ethnic_to_viet', boundaryOnlySample)).toBe(false);

        const coldLargeCorpus = buildSyntheticCorpus(10_000, 15_000);
        const start = performance.now();
        const foundViet = hasDictionaryMatch('cơm', 'viet_to_ethnic', coldLargeCorpus);
        const foundEthnic = hasDictionaryMatch('x_nước', 'ethnic_to_viet', coldLargeCorpus);
        const elapsedMs = performance.now() - start;

        expect(foundViet).toBe(true);
        expect(foundEthnic).toBe(true);
        expect(elapsedMs).toBeLessThan(10);
    });

    it('A2-9: setSearchCorpus skips redundant postMessage for identical reference and preserves full DictionaryEntry fields', async () => {
        const postedRequests: SearchWorkerRequest[] = [];
        let workerCorpus: Array<DictionaryEntry & { sourceIndex: number }> = [];

        class MockSearchWorker {
            private listeners = new Map<string, Set<(event: unknown) => void>>();

            addEventListener(type: string, listener: (event: unknown) => void): void {
                let set = this.listeners.get(type);
                if (!set) {
                    set = new Set();
                    this.listeners.set(type, set);
                }
                set.add(listener);
            }

            postMessage(request: SearchWorkerRequest): void {
                postedRequests.push(request);
                let response: SearchWorkerResponse;
                if (request.type === 'set_corpus') {
                    workerCorpus = request.viets.map((viet, index) => ({
                        viet,
                        ethnic: request.ethnics[index],
                        kind: request.kinds[index] === 1 ? 'word' : request.kinds[index] === 2 ? 'phrase' : undefined,
                        sourceIndex: index
                    }));
                    response = { id: request.id, type: 'corpus_ready', count: workerCorpus.length };
                } else if (request.type === 'search') {
                    const page = searchDictionaryPaginated(request.query, request.direction, workerCorpus, {
                        offset: request.offset,
                        limit: request.limit
                    });
                    response = {
                        id: request.id,
                        type: 'search_result',
                        result: {
                            hits: page.entries.map((entry) => ({
                                sourceIndex: (entry as DictionaryEntry & { sourceIndex: number }).sourceIndex,
                                kind: entry.kind,
                                matchType: entry.matchType,
                                score: entry.score
                            })),
                            total: page.total,
                            hasMore: page.hasMore,
                            nextOffset: page.nextOffset
                        }
                    };
                } else {
                    response = { id: request.id, type: 'suggest_result', suggestions: [] };
                }
                queueMicrotask(() => {
                    this.listeners.get('message')?.forEach((fn) => fn({ data: response }));
                });
            }

            terminate = vi.fn();
        }

        vi.stubGlobal('Worker', MockSearchWorker);

        const entries: DictionaryEntry[] = [
            {
                viet: 'nước',
                ethnic: 'đak',
                pronunciation: 'đak',
                driveId: 'drv_water',
                exampleViet: 'Uống nước',
                exampleEthnic: 'Ngă đak',
                kind: 'word'
            },
            {
                viet: 'nhà',
                ethnic: 'hngêi',
                pronunciation: 'h-ngêi',
                driveId: 'drv_house',
                kind: 'word'
            }
        ];

        await setSearchCorpus(entries);
        await setSearchCorpus(entries);

        const corpusPosts = postedRequests.filter((r) => r.type === 'set_corpus');
        expect(corpusPosts).toHaveLength(1);

        const result = await searchDictionaryAsync('nước', 'viet_to_ethnic', entries, { offset: 0, limit: 10 });
        expect(result.total).toBe(1);
        expect(result.entries).toHaveLength(1);
        expect(result.entries[0]).toEqual({
            viet: 'nước',
            ethnic: 'đak',
            pronunciation: 'đak',
            driveId: 'drv_water',
            exampleViet: 'Uống nước',
            exampleEthnic: 'Ngă đak',
            kind: 'word',
            matchType: 'exact',
            score: 20
        });

        entries.push({ viet: 'núi', ethnic: 'ngo', kind: 'word' });
        await setSearchCorpus(entries);
        expect(postedRequests.filter((r) => r.type === 'set_corpus')).toHaveLength(2);

        const firstCorpus = [{ viet: 'suối', ethnic: 'dak tia' }];
        const secondCorpus = [{ viet: 'đường', ethnic: 'trong' }];
        const [firstPage, secondPage] = await Promise.all([
            searchDictionaryAsync('suối', 'viet_to_ethnic', firstCorpus, { offset: 0, limit: 10 }),
            searchDictionaryAsync('đường', 'viet_to_ethnic', secondCorpus, { offset: 0, limit: 10 })
        ]);
        expect(firstPage.entries[0]?.ethnic).toBe('dak tia');
        expect(secondPage.entries[0]?.ethnic).toBe('trong');
    });
});
