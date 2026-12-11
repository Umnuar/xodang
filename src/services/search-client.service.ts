import {
    getSuggestions,
    searchDictionaryPaginated,
    warmDictionaryIndex,
    type DictionaryEntry,
    type PaginatedSearchResult,
    type SearchDirection,
    type SearchPaginationOptions
} from './dictionary.service';
import {
    findSimilarMemoryMatches,
    translateText,
    type TranslationResult
} from './translation.service';
import type {
    CompactSimilarMemory,
    SearchWorkerRequest,
    SearchWorkerResponse
} from './search.worker';

export interface AsyncTranslationBundle {
    result: TranslationResult;
    similarMemories: CompactSimilarMemory[];
}

export function isLowEndDevice(): boolean {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as Navigator & { deviceMemory?: number };
    const lowMem = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
    const lowCpu = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2;
    return lowMem || lowCpu;
}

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
    vov4Variants: string[];
    pronunciations: string[];
    driveIds: string[];
    exampleViets: string[];
    exampleEthnics: string[];
} {
    const count = entries.length;
    const viets = new Array<string>(count);
    const ethnics = new Array<string>(count);
    const kinds = new Uint8Array(count);
    const vov4Variants = new Array<string>(count);
    const pronunciations = new Array<string>(count);
    const driveIds = new Array<string>(count);
    const exampleViets = new Array<string>(count);
    const exampleEthnics = new Array<string>(count);

    for (let i = 0; i < count; i++) {
        const entry = entries[i];
        viets[i] = entry.viet;
        ethnics[i] = entry.ethnic;
        kinds[i] = entry.kind === 'word' ? 1 : entry.kind === 'phrase' ? 2 : 0;
        vov4Variants[i] = entry.vov4Variant || '';
        pronunciations[i] = entry.pronunciation || '';
        driveIds[i] = entry.driveId || '';
        exampleViets[i] = entry.exampleViet || '';
        exampleEthnics[i] = entry.exampleEthnic || '';
    }

    return { viets, ethnics, kinds, vov4Variants, pronunciations, driveIds, exampleViets, exampleEthnics };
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
        | Omit<Extract<SearchWorkerRequest, { type: 'suggest' }>, 'id'>
        | Omit<Extract<SearchWorkerRequest, { type: 'translate' }>, 'id'>
        | Omit<Extract<SearchWorkerRequest, { type: 'warm_translator' }>, 'id'>,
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

    const payload = encodeCorpusPayload(entries);
    const transfer: Transferable[] = payload.kinds.buffer instanceof ArrayBuffer ? [payload.kinds.buffer] : [];

    const requestPromise = postWorkerRequest(
        { type: 'set_corpus', ...payload },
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

export async function warmTranslatorAsync(entries: DictionaryEntry[]): Promise<void> {
    if (entries.length === 0 || !isSearchWorkerActive() || isLowEndDevice()) {
        return;
    }
    if (
        workerInstance === null ||
        lastPostedCorpusRef !== entries ||
        lastPostedCorpusLength !== entries.length
    ) {
        void setSearchCorpus(entries);
        if (!isSearchWorkerActive()) return;
    }
    try {
        await Promise.all([
            postWorkerRequest({ type: 'warm_translator' }),
            pendingCorpusPromise
        ]);
    } catch {
        // Silent best-effort warmup; translation will fall back cleanly on demand
    }
}

interface QueuedTranslateTask {
    text: string;
    direction: SearchDirection;
    entries: DictionaryEntry[];
    includeSimilar: boolean;
    resolve: (bundle: AsyncTranslationBundle) => void;
}

let translateInFlight = false;
let queuedTranslateTask: QueuedTranslateTask | null = null;

function makeSupersededEmptyBundle(text: string, direction: SearchDirection): AsyncTranslationBundle {
    return {
        result: {
            sourceText: text,
            translatedText: '',
            direction,
            mode: 'empty',
            confidence: 0,
            matchedCount: 0,
            totalCount: 0,
            segments: []
        },
        similarMemories: []
    };
}

async function runSingleWorkerTranslate(
    text: string,
    direction: SearchDirection,
    entries: DictionaryEntry[],
    includeSimilar: boolean
): Promise<AsyncTranslationBundle> {
    const runSyncFallback = (): AsyncTranslationBundle => {
        const result = translateText(text, direction, entries);
        const similarMemories =
            includeSimilar && (result.mode === 'partial' || result.mode === 'unmatched')
                ? findSimilarMemoryMatches(text, direction, entries, 2).filter((m) => m.score >= 0.45)
                : [];
        return { result, similarMemories };
    };

    if (!isSearchWorkerActive()) {
        return runSyncFallback();
    }
    if (
        workerInstance === null ||
        lastPostedCorpusRef !== entries ||
        lastPostedCorpusLength !== entries.length
    ) {
        void setSearchCorpus(entries);
        if (!isSearchWorkerActive()) {
            return runSyncFallback();
        }
    }
    try {
        const [res] = await Promise.all([
            postWorkerRequest({
                type: 'translate',
                text,
                direction,
                includeSimilar
            }),
            pendingCorpusPromise
        ]);
        if (isSearchWorkerActive() && res.type === 'translate_result') {
            const compact = res.result;
            const segments = compact.segments.map((seg) => {
                const { entrySourceIndex, ...rest } = seg;
                const entry = entrySourceIndex !== undefined ? entries[entrySourceIndex] : undefined;
                return entry ? { ...rest, entry } : rest;
            });
            const primaryEntry =
                compact.primaryEntrySourceIndex !== undefined
                    ? entries[compact.primaryEntrySourceIndex]
                    : undefined;
            const { primaryEntrySourceIndex: _p, segments: _s, ...restResult } = compact;
            return {
                result: {
                    ...restResult,
                    segments,
                    ...(primaryEntry ? { primaryEntry } : {})
                },
                similarMemories: res.similarMemories
            };
        }
    } catch {
        workerDisabled = true;
        resetPostedCorpusState();
    }
    return runSyncFallback();
}

function drainQueuedTranslate(): void {
    if (translateInFlight || !queuedTranslateTask) return;
    const task = queuedTranslateTask;
    queuedTranslateTask = null;
    translateInFlight = true;
    void runSingleWorkerTranslate(task.text, task.direction, task.entries, task.includeSimilar)
        .then(
            (bundle) => task.resolve(bundle),
            () => task.resolve(makeSupersededEmptyBundle(task.text, task.direction))
        )
        .finally(() => {
            translateInFlight = false;
            if (queuedTranslateTask) {
                drainQueuedTranslate();
            }
        });
}

export async function translateTextAsync(
    text: string,
    direction: SearchDirection,
    entries: DictionaryEntry[],
    includeSimilar: boolean = true
): Promise<AsyncTranslationBundle> {
    if (!isSearchWorkerActive()) {
        return runSingleWorkerTranslate(text, direction, entries, includeSimilar);
    }
    return new Promise<AsyncTranslationBundle>((resolve) => {
        if (queuedTranslateTask) {
            const superseded = queuedTranslateTask;
            queuedTranslateTask = null;
            superseded.resolve(makeSupersededEmptyBundle(superseded.text, superseded.direction));
        }
        queuedTranslateTask = { text, direction, entries, includeSimilar, resolve };
        drainQueuedTranslate();
    });
}

export function disposeSearchWorker(): void {
    if (queuedTranslateTask) {
        const dropped = queuedTranslateTask;
        queuedTranslateTask = null;
        dropped.resolve(makeSupersededEmptyBundle(dropped.text, dropped.direction));
    }
    translateInFlight = false;
    rejectAllPending('Search worker disposed');
    if (workerInstance) {
        workerInstance.terminate();
        workerInstance = null;
    }
    resetPostedCorpusState();
    workerDisabled = false;
}
