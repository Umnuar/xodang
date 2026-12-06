import { describe, expect, it } from 'vitest';
import {
    classifyEntryKind,
    searchDictionary,
    searchDictionaryPaginated,
    stripDiacritics,
    type DictionaryEntry
} from '@/services/dictionary.service';

function createRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (1664525 * state + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

describe('Implicit Invariants — Formal Verification & Counterexample Probing', () => {
    const sampleCorpus: DictionaryEntry[] = [
        { viet: 'ăn cơm', ethnic: 'ka pôr', kind: 'word' },
        { viet: 'rừng già', ethnic: 'bri kră', kind: 'word' },
        { viet: 'nước uống', ethnic: 'đak ôu', kind: 'word' },
        { viet: 'nhà rông', ethnic: 'hngêi rôông', kind: 'word' },
        { viet: 'xin chào cả nhà', ethnic: 'bơ rơ ha hngêi', kind: 'phrase' },
        { viet: 'đi làm rẫy', ethnic: 'pêi chiâk', kind: 'word' },
        { viet: 'mưa to lắm', ethnic: 'mĕ tơdrŏng', kind: 'phrase' },
        { viet: 'cái gùi', ethnic: 'kơpŏng', kind: 'word' },
        { viet: 'con chim', ethnic: 'chim', kind: 'word' },
        { viet: 'người lớn', ethnic: 'ngế kră', kind: 'word' },
        { viet: 'cây tre', ethnic: 'kơtŏng', kind: 'word' },
        { viet: 'bông hoa', ethnic: 'rang', kind: 'word' }
    ];

    it('Invariant 1 (Search NFC/NFD Equivalence & Pagination Slice Identity)', () => {
        const queries = ['ăn', 'rừng', 'nước', 'nhà', 'cơm', 'bri', 'pêi', 'mĕ', 'kơpŏng', 'ngế'];
        for (const q of queries) {
            for (const dir of ['viet_to_ethnic', 'ethnic_to_viet'] as const) {
                const nfcResults = searchDictionary(q.normalize('NFC'), dir, sampleCorpus);
                const nfdResults = searchDictionary(q.normalize('NFD'), dir, sampleCorpus);
                expect(nfcResults.map((e) => `${e.viet}|${e.ethnic}`)).toEqual(
                    nfdResults.map((e) => `${e.viet}|${e.ethnic}`)
                );

                const page1 = searchDictionaryPaginated(q, dir, sampleCorpus, { offset: 0, limit: 3 });
                const page2 = searchDictionaryPaginated(q, dir, sampleCorpus, { offset: 3, limit: 3 });
                expect(page1.total).toBe(nfcResults.length);
                expect(page1.entries.map((e) => `${e.viet}|${e.ethnic}`)).toEqual(
                    nfcResults.slice(0, 3).map((e) => `${e.viet}|${e.ethnic}`)
                );
                expect(page2.entries.map((e) => `${e.viet}|${e.ethnic}`)).toEqual(
                    nfcResults.slice(3, 6).map((e) => `${e.viet}|${e.ethnic}`)
                );
            }
        }
    });

    it('Invariant 2 (Search Score Monotonicity & Zero Duplicate Pairs)', () => {
        const rng = createRng(0x909);
        const tokens = ['ăn', 'rừng', 'nước', 'nhà', 'cơm', 'bri', 'kơ', 'tơ', 'mĕ', 'ngế', 'a', 'o'];

        for (let i = 0; i < 60; i++) {
            const q = tokens[Math.floor(rng() * tokens.length)];
            for (const dir of ['viet_to_ethnic', 'ethnic_to_viet'] as const) {
                const results = searchDictionary(q, dir, sampleCorpus);
                const seen = new Set<string>();
                for (let idx = 0; idx < results.length; idx++) {
                    const key = `${results[idx].viet.toLowerCase()}||${results[idx].ethnic.toLowerCase()}`;
                    expect(seen.has(key)).toBe(false);
                    seen.add(key);
                    if (idx > 0 && results[idx - 1].score !== undefined && results[idx].score !== undefined) {
                        expect(results[idx - 1].score!).toBeGreaterThanOrEqual(results[idx].score!);
                    }
                }
            }
        }
    });

    it('Invariant 3 (Exact-Match Recall): every corpus entry is retrievable by its own exact Viet or Xo Dang headword', () => {
        for (const entry of sampleCorpus) {
            const viHits = searchDictionary(entry.viet, 'viet_to_ethnic', sampleCorpus);
            expect(viHits.some((h) => h.viet === entry.viet && h.ethnic === entry.ethnic)).toBe(true);
            expect(viHits[0].viet).toBe(entry.viet);

            const xdHits = searchDictionary(entry.ethnic, 'ethnic_to_viet', sampleCorpus);
            expect(xdHits.some((h) => h.viet === entry.viet && h.ethnic === entry.ethnic)).toBe(true);
            expect(xdHits[0].ethnic).toBe(entry.ethnic);
        }
    });

    it('Invariant 4 (Counterexample Probe — Xo Dang ƀ/Ƀ folding in stripDiacritics): checks if VOV4/TMR ƀ folds to b', () => {
        expect(stripDiacritics('ƀa')).toBe('ba');
        expect(stripDiacritics('Ƀan')).toBe('Ban');
    });

    it('Invariant 5 (Counterexample Probe — classifyEntryKind sentence punctuation): checks if period "." classifies as phrase', () => {
        expect(classifyEntryKind('Tôi đi.', 'Á lăm.')).toBe('phrase');
    });
});
