import {
    getSuggestions,
    searchDictionaryPaginated,
    warmDictionaryIndex,
    type DictionaryEntry,
    type EntryKind,
    type SearchDirection
} from './dictionary.service';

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

export type SearchWorkerRequest =
    | { id: number; type: 'set_corpus'; viets: string[]; ethnics: string[]; kinds: Uint8Array }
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
      };

export type SearchWorkerResponse =
    | { id: number; type: 'corpus_ready'; count: number }
    | { id: number; type: 'search_result'; result: CompactPaginatedSearchResult }
    | { id: number; type: 'suggest_result'; suggestions: string[] }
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
            for (let i = 0; i < count; i++) {
                const kindCode = msg.kinds[i];
                nextCorpus[i] = {
                    viet: msg.viets[i],
                    ethnic: msg.ethnics[i],
                    kind: kindCode === 1 ? 'word' : kindCode === 2 ? 'phrase' : undefined,
                    sourceIndex: i
                };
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
        }
    } catch (error) {
        workerScope.postMessage({
            id: msg.id,
            type: 'error',
            message: error instanceof Error ? error.message : String(error)
        });
    }
});
