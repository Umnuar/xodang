import {
    getSuggestions,
    searchDictionaryPaginated,
    warmDictionaryIndex,
    type DictionaryEntry,
    type EntryKind,
    type SearchDirection
} from './dictionary.service';
import {
    findSimilarMemoryMatches,
    getCorpusIndex,
    translateText,
    type TranslationResult,
    type TranslationSegment
} from './translation.service';

export interface CompactSearchHit {
    sourceIndex: number;
    kind?: EntryKind;
    matchType?: string;
    score?: number;
}

export interface CompactPaginatedSearchResult {
    hits: CompactSearchHit[];
    total: number;
    hasMore: boolean;
    nextOffset: number;
}

export interface CompactTranslationSegment extends Omit<TranslationSegment, 'entry'> {
    entrySourceIndex?: number;
}

export interface CompactTranslationResult extends Omit<TranslationResult, 'segments' | 'primaryEntry'> {
    segments: CompactTranslationSegment[];
    primaryEntrySourceIndex?: number;
}

export interface CompactSimilarMemory {
    source: string;
    target: string;
    score: number;
}

export type SearchWorkerRequest =
    | {
          id: number;
          type: 'set_corpus';
          viets: string[];
          ethnics: string[];
          kinds: Uint8Array;
          vov4Variants?: string[];
          pronunciations?: string[];
          driveIds?: string[];
          exampleViets?: string[];
          exampleEthnics?: string[];
      }
    | {
          id: number;
          type: 'search';
          query: string;
          direction: SearchDirection;
          offset?: number;
          limit?: number;
      }
    | {
          id: number;
          type: 'suggest';
          query: string;
          direction: SearchDirection;
          maxResults?: number;
      }
    | {
          id: number;
          type: 'translate';
          text: string;
          direction: SearchDirection;
          includeSimilar?: boolean;
      }
    | {
          id: number;
          type: 'warm_translator';
      };

export type SearchWorkerResponse =
    | { id: number; type: 'corpus_ready'; count: number }
    | { id: number; type: 'search_result'; result: CompactPaginatedSearchResult }
    | { id: number; type: 'suggest_result'; suggestions: string[] }
    | {
          id: number;
          type: 'translate_result';
          result: CompactTranslationResult;
          similarMemories: CompactSimilarMemory[];
      }
    | { id: number; type: 'translator_ready'; count: number }
    | { id: number; type: 'error'; message: string };

interface WorkerCorpusEntry extends DictionaryEntry {
    sourceIndex: number;
}

const workerScope = self as unknown as {
    postMessage: (message: SearchWorkerResponse) => void;
    addEventListener: (
        type: 'message',
        listener: (event: MessageEvent<SearchWorkerRequest>) => void
    ) => void;
};

let corpus: WorkerCorpusEntry[] = [];

workerScope.addEventListener('message', (event: MessageEvent<SearchWorkerRequest>) => {
    const msg = event.data;
    try {
        if (msg.type === 'set_corpus') {
            const count = Math.min(msg.viets.length, msg.ethnics.length);
            const nextCorpus: WorkerCorpusEntry[] = new Array(count);
            const vov4s = msg.vov4Variants;
            const prons = msg.pronunciations;
            const drives = msg.driveIds;
            const exViets = msg.exampleViets;
            const exEthnics = msg.exampleEthnics;
            for (let i = 0; i < count; i++) {
                const kindCode = msg.kinds[i];
                const entry: WorkerCorpusEntry = {
                    viet: msg.viets[i],
                    ethnic: msg.ethnics[i],
                    kind: kindCode === 1 ? 'word' : kindCode === 2 ? 'phrase' : undefined,
                    sourceIndex: i
                };
                if (vov4s && vov4s[i]) entry.vov4Variant = vov4s[i];
                if (prons && prons[i]) entry.pronunciation = prons[i];
                if (drives && drives[i]) entry.driveId = drives[i];
                if (exViets && exViets[i]) entry.exampleViet = exViets[i];
                if (exEthnics && exEthnics[i]) entry.exampleEthnic = exEthnics[i];
                nextCorpus[i] = entry;
            }
            corpus = nextCorpus;
            warmDictionaryIndex(corpus);
            workerScope.postMessage({
                id: msg.id,
                type: 'corpus_ready',
                count: corpus.length
            });
            return;
        }

        if (msg.type === 'search') {
            const page = searchDictionaryPaginated(msg.query, msg.direction, corpus, {
                offset: msg.offset,
                limit: msg.limit
            });
            const hits: CompactSearchHit[] = page.entries.map((entry) => ({
                sourceIndex: (entry as WorkerCorpusEntry).sourceIndex,
                kind: entry.kind,
                matchType: entry.matchType,
                score: entry.score
            }));
            workerScope.postMessage({
                id: msg.id,
                type: 'search_result',
                result: {
                    hits,
                    total: page.total,
                    hasMore: page.hasMore,
                    nextOffset: page.nextOffset
                }
            });
            return;
        }

        if (msg.type === 'suggest') {
            const suggestions = getSuggestions(
                msg.query,
                msg.direction,
                corpus,
                msg.maxResults ?? 8
            );
            workerScope.postMessage({
                id: msg.id,
                type: 'suggest_result',
                suggestions
            });
            return;
        }

        if (msg.type === 'warm_translator') {
            if (corpus.length > 0) {
                getCorpusIndex(corpus);
            }
            workerScope.postMessage({
                id: msg.id,
                type: 'translator_ready',
                count: corpus.length
            });
            return;
        }

        if (msg.type === 'translate') {
            const res = translateText(msg.text, msg.direction, corpus);
            const compactSegments: CompactTranslationSegment[] = res.segments.map((seg) => {
                const { entry, ...rest } = seg;
                const srcIdx = entry ? (entry as WorkerCorpusEntry).sourceIndex : undefined;
                return srcIdx !== undefined ? { ...rest, entrySourceIndex: srcIdx } : rest;
            });
            const primaryIdx = res.primaryEntry
                ? (res.primaryEntry as WorkerCorpusEntry).sourceIndex
                : undefined;
            const { segments: _s, primaryEntry: _p, ...resultRest } = res;
            const compactResult: CompactTranslationResult = {
                ...resultRest,
                segments: compactSegments,
                ...(primaryIdx !== undefined ? { primaryEntrySourceIndex: primaryIdx } : {})
            };

            const similarMemories: CompactSimilarMemory[] =
                msg.includeSimilar && (res.mode === 'partial' || res.mode === 'unmatched')
                    ? findSimilarMemoryMatches(msg.text, msg.direction, corpus, 2).filter(
                          (m) => m.score >= 0.45
                      )
                    : [];

            workerScope.postMessage({
                id: msg.id,
                type: 'translate_result',
                result: compactResult,
                similarMemories
            });
        }
    } catch (error) {
        workerScope.postMessage({
            id: msg.id,
            type: 'error',
            message: error instanceof Error ? error.message : String(error)
        });
    }
});
