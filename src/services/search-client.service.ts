import {
    getSuggestions,
    searchDictionaryPaginated,
    warmDictionaryIndex,
    type DictionaryEntry,
    type PaginatedSearchResult,
    type SearchDirection,
    type SearchPaginationOptions
} from './dictionary.service';
import type { SearchWorkerRequest, SearchWorkerResponse } from './search.worker';

interface PendingWorkerRequest {
    resolve: (response: SearchWorkerResponse) => void;
    reject: (error: Error) => void;
}

let workerInstance: Worker | null = null;
let workerDisabled = false;
let nextRequestId = 1;
let lastPostedCorpusRef: DictionaryEntry[] | null = null;
let lastPostedCorpusLength = -1;
let pendingCorpusPromise: Promise<void> | null = null;
const pendingRequests = new Map<number, PendingWorkerRequest>();

export function isSearchWorkerActive(): boolean {
    return typeof Worker !== 'undefined' && !workerDisabled;
}

function resetPostedCorpusState(): void {
    lastPostedCorpusRef = null;
    lastPostedCorpusLength = -1;
    pendingCorpusPromise = null;
}

function rejectAllPending(reason: string): void {
    const err = new Error(reason);
    pendingRequests.forEach((entry) => entry.reject(err));
    pendingRequests.clear();
}

function encodeCorpusPayload(entries: DictionaryEntry[]): {
    viets: string[];
    ethnics: string[];
    kinds: Uint8Array;
} {
    const count = entries.length;
    const viets = new Array<string>(count);
    const ethnics = new Array<string>(count);
    const kinds = new Uint8Array(count);

    for (let i = 0; i < count; i++) {
        const entry = entries[i];
        viets[i] = entry.viet;
        ethnics[i] = entry.ethnic;
        kinds[i] = entry.kind === 'word' ? 1 : entry.kind === 'phrase' ? 2 : 0;
    }

    return { viets, ethnics, kinds };
}

function getOrCreateWorker(): Worker | null {
    if (!isSearchWorkerActive()) {
        return null;
    }
    if (workerInstance) {
        return workerInstance;
    }
    try {
        const worker = new Worker(new URL('./search.worker.ts', import.meta.url), {
            type: 'module'
        });
        const handleWorkerFailure = (reason: string) => {
            workerDisabled = true;
            workerInstance?.terminate();
            workerInstance = null;
            resetPostedCorpusState();
            rejectAllPending(reason);
        };
        worker.addEventListener('message', (event: MessageEvent<SearchWorkerResponse>) => {
            const payload = event.data;
            const pending = pendingRequests.get(payload.id);
            if (!pending) return;
            pendingRequests.delete(payload.id);
            if (payload.type === 'error') {
                pending.reject(new Error(payload.message));
            } else {
                pending.resolve(payload);
            }
        });
        worker.addEventListener('error', (event) => {
            handleWorkerFailure(event.message || 'Search worker failed');
        });
        worker.addEventListener('messageerror', () => {
            handleWorkerFailure('Search worker message error');
        });
        workerInstance = worker;
        return worker;
    } catch {
        workerDisabled = true;
        workerInstance = null;
        resetPostedCorpusState();
        return null;
    }
}

function postWorkerRequest(
    request:
        | Omit<Extract<SearchWorkerRequest, { type: 'set_corpus' }>, 'id'>
        | Omit<Extract<SearchWorkerRequest, { type: 'search' }>, 'id'>
        | Omit<Extract<SearchWorkerRequest, { type: 'suggest' }>, 'id'>,
    transfer?: Transferable[]
): Promise<SearchWorkerResponse> {
    const worker = getOrCreateWorker();
    if (!worker) {
        return Promise.reject(new Error('Search worker unavailable'));
    }
    const id = nextRequestId++;
    const fullRequest = { ...request, id } as SearchWorkerRequest;
    return new Promise((resolve, reject) => {
        pendingRequests.set(id, { resolve, reject });
        try {
            if (transfer && transfer.length > 0) {
                worker.postMessage(fullRequest, transfer);
            } else {
                worker.postMessage(fullRequest);
            }
        } catch (error) {
            pendingRequests.delete(id);
            reject(error instanceof Error ? error : new Error(String(error)));
        }
    });
}

export async function setSearchCorpus(entries: DictionaryEntry[]): Promise<void> {
    if (!isSearchWorkerActive()) {
        warmDictionaryIndex(entries);
        return;
    }
    if (
        workerInstance !== null &&
        lastPostedCorpusRef === entries &&
        lastPostedCorpusLength === entries.length
    ) {
        if (pendingCorpusPromise) {
            await pendingCorpusPromise;
        }
        return;
    }

    const expectedRef = entries;
    const expectedLen = entries.length;
    lastPostedCorpusRef = expectedRef;
    lastPostedCorpusLength = expectedLen;

    const { viets, ethnics, kinds } = encodeCorpusPayload(entries);
    const transfer: Transferable[] = kinds.buffer instanceof ArrayBuffer ? [kinds.buffer] : [];

    const requestPromise = postWorkerRequest(
        { type: 'set_corpus', viets, ethnics, kinds },
        transfer
    )
        .then(() => undefined)
        .catch(() => {
            if (lastPostedCorpusRef === expectedRef && lastPostedCorpusLength === expectedLen) {
                resetPostedCorpusState();
            }
            workerDisabled = true;
            warmDictionaryIndex(entries);
        })
        .finally(() => {
            if (pendingCorpusPromise === requestPromise) {
                pendingCorpusPromise = null;
            }
        });

    pendingCorpusPromise = requestPromise;
    await requestPromise;
}

export async function searchDictionaryAsync(
    query: string,
    direction: SearchDirection,
    entries: DictionaryEntry[],
    options: SearchPaginationOptions = {}
): Promise<PaginatedSearchResult> {
    if (!isSearchWorkerActive()) {
        return searchDictionaryPaginated(query, direction, entries, options);
    }
    if (
        workerInstance === null ||
        lastPostedCorpusRef !== entries ||
        lastPostedCorpusLength !== entries.length
    ) {
        void setSearchCorpus(entries);
        if (!isSearchWorkerActive()) {
            return searchDictionaryPaginated(query, direction, entries, options);
        }
    }
    try {
        const [res] = await Promise.all([postWorkerRequest({
            type: 'search',
            query,
            direction,
            offset: options.offset,
            limit: options.limit
        }), pendingCorpusPromise]);
        if (isSearchWorkerActive() && res.type === 'search_result') {
            const hydrated: DictionaryEntry[] = [];
            let valid = true;
            for (let i = 0; i < res.result.hits.length; i++) {
                const hit = res.result.hits[i];
                const source = entries[hit.sourceIndex];
                if (!source) {
                    valid = false;
                    break;
                }
                hydrated.push({
                    ...source,
                    kind: hit.kind,
                    matchType: hit.matchType,
                    score: hit.score
                });
            }
            if (valid) {
                return {
                    entries: hydrated,
                    total: res.result.total,
                    hasMore: res.result.hasMore,
                    nextOffset: res.result.nextOffset
                };
            }
        }
    } catch {
        workerDisabled = true;
        resetPostedCorpusState();
    }
    return searchDictionaryPaginated(query, direction, entries, options);
}

export async function getSuggestionsAsync(
    query: string,
    direction: SearchDirection,
    entries: DictionaryEntry[],
    maxResults: number = 8
): Promise<string[]> {
    if (!isSearchWorkerActive()) {
        return getSuggestions(query, direction, entries, maxResults);
    }
    if (
        workerInstance === null ||
        lastPostedCorpusRef !== entries ||
        lastPostedCorpusLength !== entries.length
    ) {
        void setSearchCorpus(entries);
        if (!isSearchWorkerActive()) {
            return getSuggestions(query, direction, entries, maxResults);
        }
    }
    try {
        const [res] = await Promise.all([postWorkerRequest({
            type: 'suggest',
            query,
            direction,
            maxResults
        }), pendingCorpusPromise]);
        if (isSearchWorkerActive() && res.type === 'suggest_result') {
            return res.suggestions;
        }
    } catch {
        workerDisabled = true;
        resetPostedCorpusState();
    }
    return getSuggestions(query, direction, entries, maxResults);
}

export function disposeSearchWorker(): void {
    rejectAllPending('Search worker disposed');
    if (workerInstance) {
        workerInstance.terminate();
        workerInstance = null;
    }
    resetPostedCorpusState();
    workerDisabled = false;
}
