import { APP_CONFIG } from '@/shared/constants/config';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { eventBus } from '@/utils/event-bus';
import { getStorageItemByKey, setRawStorageItem, removeStorageKeysByPrefix } from './storage.service';
import { classifyEntryKind, normalizeUnicodeNFC, type DictionaryEntry } from './dictionary.service';
type SnapshotFallbackData = typeof import('@snapshot/data').snapshotFallback;

let snapshotFallbackCache: SnapshotFallbackData | null = null;
async function loadSnapshotFallback(): Promise<SnapshotFallbackData | null> {
    if (snapshotFallbackCache) return snapshotFallbackCache;
    try {
        const mod = await import('@snapshot/data');
        snapshotFallbackCache = mod.snapshotFallback;
        return snapshotFallbackCache;
    } catch {
        return null;
    }
}
import {
    fetchSupabaseChatFaqs,
    fetchSupabaseDictionaryEntries,
    fetchSupabaseDictionaryEntriesSince,
    fetchSupabaseDictionarySignature,
    fetchSupabaseQuizItems,
    isSupabaseConfigured,
    type SupabaseDictionaryRow
} from './supabase.service';
import {
    clearDictionaryStore,
    isDictionaryStoreSupported,
    readStoredChunk,
    readStoredCloudDictionary,
    readStoredManifest,
    requestPersistentStorage,
    unpackVocabTuples,
    writeStoredChunk,
    writeStoredCloudDictionary,
    writeStoredManifest,
    type ChunkKey,
    type StaticChunkMeta,
    type StaticDictManifest
} from './dictionary-store.service';

interface SheetResponsePayload {
    values?: string[][];
}

interface PersistedSheetCache {
    timestamp: number;
    version: string;
    data: string[][];
}

export interface FetchSheetOptions {
    range?: string;
    apiKey?: string;
    sheetId?: string;
}

const MAX_PERSISTENT_CACHE_CHARS = 80_000;

const memoryCache = new Map<string, string[][]>();
const inFlightRequests = new Map<string, Promise<string[][]>>();
let dictionaryMemoryCache: DictionaryEntry[] | null = null;
let inFlightDictionaryPromise: Promise<DictionaryEntry[]> | null = null;
let inFlightManifestPromise: Promise<StaticDictManifest | null> | null = null;
let inFlightForcedManifestPromise: Promise<StaticDictManifest | null> | null = null;
let cachedStaticManifest: StaticDictManifest | null = null;
let inFlightDeltaSyncPromise: Promise<boolean> | null = null;
let inFlightSupabaseSyncPromise: Promise<boolean> | null = null;
let hasTriggeredBackgroundSync = false;
let hasCloudOverlayInMemory = false;
let cacheGeneration = 0;

export function onDictionaryUpdated(listener: (entries: DictionaryEntry[]) => void): () => void {
    return eventBus.on<DictionaryEntry[]>('dictionary:updated', (entries) => {
        if (Array.isArray(entries) && entries.length > 0) {
            listener(entries);
        }
    });
}

function notifyDictionaryUpdated(entries: DictionaryEntry[]): void {
    eventBus.emit('dictionary:updated', entries);
}

function readPersistentCache(range: string): string[][] | null {
    const parsed = getStorageItemByKey<PersistedSheetCache | null>(
        `${STORAGE_KEYS.SHEETS_CACHE_PREFIX}${range}`,
        null
    );
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.data) || parsed.data.length === 0) {
        return null;
    }
    return parsed.data;
}

function writePersistentCache(range: string, data: string[][]): void {
    if (data.length === 0 || data.length > 500) return;
    const payload: PersistedSheetCache = {
        timestamp: Date.now(),
        version: APP_CONFIG.APP_CACHE_NAME,
        data
    };
    let serialized = '';
    try {
        serialized = JSON.stringify(payload);
        if (serialized.length > MAX_PERSISTENT_CACHE_CHARS) {
            return;
        }
    } catch {
        return;
    }
    setRawStorageItem(`${STORAGE_KEYS.SHEETS_CACHE_PREFIX}${range}` as never, serialized);
}

async function resolveOfflineOrPersistedFallback(range: string): Promise<string[][]> {
    const persisted = readPersistentCache(range);
    if (persisted && persisted.length > 0) {
        return persisted;
    }
    const snapshot = await loadSnapshotFallback();
    if (!snapshot) return [];
    if (range === APP_CONFIG.QUIZ_RANGE && Array.isArray(snapshot.quiz)) {
        return snapshot.quiz;
    }
    if (range === APP_CONFIG.CHAT_RANGE && Array.isArray(snapshot.chat)) {
        return snapshot.chat;
    }
    if (range === APP_CONFIG.DICTIONARY_RANGE && Array.isArray(snapshot.dictionary)) {
        return snapshot.dictionary.map((entry) => [
            entry.viet,
            entry.ethnic,
            entry.pronunciation || '',
            entry.driveId || '',
            entry.exampleViet || '',
            entry.exampleEthnic || ''
        ]);
    }
    return [];
}

async function fetchWithTimeout(url: string): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), APP_CONFIG.REQUEST_TIMEOUT_MS);
    try {
        return await fetch(url, { signal: controller.signal });
    } finally {
        clearTimeout(timeoutId);
    }
}

async function fetchStaticJson<T>(relativePath: string): Promise<T | null> {
    try {
        const cleanRel = relativePath.replace(/^\/+/, '');
        const url = `${APP_CONFIG.DATA_BASE_URL}/${cleanRel}`;
        const response = await fetchWithTimeout(url);
        if (!response || !response.ok) {
            return null;
        }
        return (await response.json()) as T;
    } catch {
        return null;
    }
}

function isValidManifest(candidate: unknown): candidate is StaticDictManifest {
    if (!candidate || typeof candidate !== 'object') return false;
    const obj = candidate as Partial<StaticDictManifest>;
    return Boolean(
        obj.chunks &&
            obj.chunks.words &&
            obj.chunks.phrases &&
            obj.chunks.quiz &&
            obj.chunks.chat
    );
}

export async function fetchStaticManifest(forceRefresh = false): Promise<StaticDictManifest | null> {
    if (!forceRefresh && cachedStaticManifest) {
        return cachedStaticManifest;
    }
    if (forceRefresh) {
        if (inFlightForcedManifestPromise) {
            return inFlightForcedManifestPromise;
        }
    } else if (inFlightForcedManifestPromise) {
        return inFlightForcedManifestPromise;
    } else if (inFlightManifestPromise) {
        return inFlightManifestPromise;
    }
    const gen = cacheGeneration;
    const manifestPromise = (async () => {
        const parsed = await fetchStaticJson<unknown>('dict-manifest.json');
        const valid = isValidManifest(parsed) ? parsed : null;
        if (valid && gen === cacheGeneration) {
            cachedStaticManifest = valid;
        }
        return valid;
    })();
    if (forceRefresh) {
        inFlightForcedManifestPromise = manifestPromise;
    } else {
        inFlightManifestPromise = manifestPromise;
    }
    try {
        return await manifestPromise;
    } finally {
        if (forceRefresh) {
            if (inFlightForcedManifestPromise === manifestPromise) inFlightForcedManifestPromise = null;
        } else {
            if (inFlightManifestPromise === manifestPromise) inFlightManifestPromise = null;
        }
    }
}

async function fetchStaticChunkRows(meta: StaticChunkMeta): Promise<string[][] | null> {
    const versionTag = meta.sha256 ? `?v=${encodeURIComponent(meta.sha256.slice(0, 12))}` : '';
    const parsed = await fetchStaticJson<unknown>(`${meta.path}${versionTag}`);
    return Array.isArray(parsed) ? (parsed as string[][]) : null;
}

async function mapSnapshotDictionaryFallback(): Promise<DictionaryEntry[]> {
    const snapshot = await loadSnapshotFallback();
    if (!snapshot || !Array.isArray(snapshot.dictionary)) {
        return [];
    }
    return snapshot.dictionary.map((entry) => {
        const viet = normalizeUnicodeNFC(entry.viet || '').trim();
        const ethnic = normalizeUnicodeNFC(entry.ethnic || '').trim();
        const mapped: DictionaryEntry = {
            viet,
            ethnic,
            kind: classifyEntryKind(viet, ethnic)
        };
        if (entry.pronunciation) mapped.pronunciation = normalizeUnicodeNFC(entry.pronunciation).trim();
        if (entry.driveId) mapped.driveId = entry.driveId.trim();
        if (entry.exampleViet) mapped.exampleViet = normalizeUnicodeNFC(entry.exampleViet).trim();
        if (entry.exampleEthnic) mapped.exampleEthnic = normalizeUnicodeNFC(entry.exampleEthnic).trim();
        return mapped;
    });
}

function unpackDictionaryChunks(wordsRows: string[][], phrasesRows: string[][]): DictionaryEntry[] {
    return [
        ...unpackVocabTuples(wordsRows, 'word'),
        ...unpackVocabTuples(phrasesRows, 'phrase')
    ];
}

async function persistManifestChunk(
    key: ChunkKey,
    data: string[][],
    sha256: string
): Promise<void> {
    if (!isDictionaryStoreSupported()) return;
    await writeStoredChunk(key, data, sha256);
}

export async function syncStaticCorpusDelta(): Promise<boolean> {
    if (inFlightDeltaSyncPromise) {
        return inFlightDeltaSyncPromise;
    }
    const generation = cacheGeneration;
    const deltaSyncPromise = (async () => {
        const remoteManifest = await fetchStaticManifest(true);
        if (!remoteManifest || generation !== cacheGeneration) {
            return false;
        }
        const [storedManifest, storedWords, storedPhrases] = await Promise.all([
            readStoredManifest(),
            readStoredChunk<string[][]>('words'),
            readStoredChunk<string[][]>('phrases')
        ]);

        const wordsDirty = !storedWords || storedWords.sha256 !== remoteManifest.chunks.words.sha256;
        const phrasesDirty = !storedPhrases || storedPhrases.sha256 !== remoteManifest.chunks.phrases.sha256;
        if (generation !== cacheGeneration) return false;

        if (!wordsDirty && !phrasesDirty) {
            if (!storedManifest || storedManifest.generatedAt !== remoteManifest.generatedAt) {
                await writeStoredManifest(remoteManifest);
            }
            return false;
        }

        const [nextWordsRows, nextPhrasesRows] = await Promise.all([
            wordsDirty ? fetchStaticChunkRows(remoteManifest.chunks.words) : Promise.resolve(storedWords.data),
            phrasesDirty ? fetchStaticChunkRows(remoteManifest.chunks.phrases) : Promise.resolve(storedPhrases.data)
        ]);

        if (!nextWordsRows || !nextPhrasesRows || generation !== cacheGeneration) {
            return false;
        }

        const writes: Promise<unknown>[] = [];
        if (wordsDirty) {
            writes.push(writeStoredChunk('words', nextWordsRows, remoteManifest.chunks.words.sha256));
        }
        if (phrasesDirty) {
            writes.push(writeStoredChunk('phrases', nextPhrasesRows, remoteManifest.chunks.phrases.sha256));
        }
        writes.push(writeStoredManifest(remoteManifest));
        await Promise.all(writes);

        if (generation !== cacheGeneration) {
            return false;
        }

        const updatedEntries = unpackDictionaryChunks(nextWordsRows, nextPhrasesRows);
        const storedCloud = await readStoredCloudDictionary();
        if (generation !== cacheGeneration) {
            return false;
        }

        if (hasCloudOverlayInMemory || storedCloud) {
            if (!dictionaryMemoryCache && storedCloud) {
                dictionaryMemoryCache = storedCloud.entries;
            }
        } else {
            dictionaryMemoryCache = updatedEntries;
            notifyDictionaryUpdated(updatedEntries);
        }

        if (isSupabaseConfigured()) {
            const parsedCloudSig = parseDictionarySignature(storedCloud?.signature);
            const isCloudAuthoritative = Boolean(
                storedCloud &&
                parsedCloudSig &&
                parsedCloudSig.total >= Math.max(100, Math.floor(updatedEntries.length * 0.5))
            );
            const refresh = () => generation === cacheGeneration
                ? isCloudAuthoritative
                    ? triggerBackgroundSupabaseRefresh(updatedEntries, storedCloud?.signature, storedCloud?.entries)
                    : triggerBackgroundSupabaseRefresh(updatedEntries)
                : false;
            if (inFlightSupabaseSyncPromise) {
                void inFlightSupabaseSyncPromise.then(refresh).catch(() => {});
            } else {
                void refresh();
            }
        }
        return true;
    })();

    inFlightDeltaSyncPromise = deltaSyncPromise;
    try {
        return await deltaSyncPromise;
    } finally {
        if (inFlightDeltaSyncPromise === deltaSyncPromise) inFlightDeltaSyncPromise = null;
    }
}

export async function fetchSheetValues(options: FetchSheetOptions = {}): Promise<string[][]> {
    const range = options.range || APP_CONFIG.DICTIONARY_RANGE;
    const apiKey = options.apiKey ?? APP_CONFIG.GOOGLE_API_KEY;
    const sheetId = options.sheetId || APP_CONFIG.SHEET_ID;

    if (memoryCache.has(range)) {
        return memoryCache.get(range)!;
    }

    if (inFlightRequests.has(range)) {
        return inFlightRequests.get(range)!;
    }

    const requestPromise = (async (): Promise<string[][]> => {
        if (!apiKey || apiKey === 'YOUR_GOOGLE_SHEETS_API_KEY_HERE') {
            const fallback = await resolveOfflineOrPersistedFallback(range);
            if (fallback.length > 0) memoryCache.set(range, fallback);
            return fallback;
        }

        try {
            const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}?key=${encodeURIComponent(apiKey)}`;
            const response = await fetchWithTimeout(url);
            if (!response.ok) {
                const fallback = await resolveOfflineOrPersistedFallback(range);
                if (fallback.length > 0) memoryCache.set(range, fallback);
                return fallback;
            }
            const payload = (await response.json()) as SheetResponsePayload;
            const values = Array.isArray(payload.values) ? payload.values : [];
            if (values.length > 0) {
                memoryCache.set(range, values);
                writePersistentCache(range, values);
                return values;
            }
            const fallback = await resolveOfflineOrPersistedFallback(range);
            if (fallback.length > 0) memoryCache.set(range, fallback);
            return fallback;
        } catch {
            const fallback = await resolveOfflineOrPersistedFallback(range);
            if (fallback.length > 0) memoryCache.set(range, fallback);
            return fallback;
        }
    })();

    inFlightRequests.set(range, requestPromise);
    try {
        return await requestPromise;
    } finally {
        inFlightRequests.delete(range);
    }
}

async function fetchStaticRowChunkWithCache(
    chunkKey: 'quiz' | 'chat',
    fallbackRange: string,
    snapshotField: 'quiz' | 'chat'
): Promise<string[][]> {
    if (memoryCache.has(fallbackRange)) {
        return memoryCache.get(fallbackRange)!;
    }

    if (inFlightRequests.has(fallbackRange)) {
        return inFlightRequests.get(fallbackRange)!;
    }

    const requestPromise = (async (): Promise<string[][]> => {
        const stored = await readStoredChunk<string[][]>(chunkKey);
        if (stored && stored.data.length > 0) {
            memoryCache.set(fallbackRange, stored.data);
            void (async () => {
                const manifest = await fetchStaticManifest();
                if (!manifest) return;
                const remoteMeta = manifest.chunks[chunkKey];
                if (remoteMeta.sha256 === stored.sha256) return;
                const fresh = await fetchStaticChunkRows(remoteMeta);
                if (!fresh || fresh.length === 0) return;
                await persistManifestChunk(chunkKey, fresh, remoteMeta.sha256);
                memoryCache.set(fallbackRange, fresh);
            })().catch(() => {});
            return stored.data;
        }

        const manifest = await fetchStaticManifest();
        if (manifest) {
            const rows = await fetchStaticChunkRows(manifest.chunks[chunkKey]);
            if (rows && rows.length > 0) {
                memoryCache.set(fallbackRange, rows);
                writePersistentCache(fallbackRange, rows);
                await persistManifestChunk(chunkKey, rows, manifest.chunks[chunkKey].sha256);
                return rows;
            }
        }

        const persisted = readPersistentCache(fallbackRange);
        if (persisted && persisted.length > 0) {
            memoryCache.set(fallbackRange, persisted);
            return persisted;
        }

        const snapshot = await loadSnapshotFallback();
        const snapshotRows = snapshot ? snapshot[snapshotField] : null;
        if (Array.isArray(snapshotRows) && snapshotRows.length > 0) {
            memoryCache.set(fallbackRange, snapshotRows);
            return snapshotRows;
        }

        return [];
    })();

    inFlightRequests.set(fallbackRange, requestPromise);
    try {
        return await requestPromise;
    } finally {
        inFlightRequests.delete(fallbackRange);
    }
}

export function clearSheetsCache(clearPersistent: boolean = false): void {
    cacheGeneration++;
    memoryCache.clear();
    dictionaryMemoryCache = null;
    inFlightDictionaryPromise = null;
    inFlightManifestPromise = null;
    inFlightForcedManifestPromise = null;
    cachedStaticManifest = null;
    inFlightDeltaSyncPromise = null;
    inFlightSupabaseSyncPromise = null;
    hasTriggeredBackgroundSync = false;
    hasCloudOverlayInMemory = false;
    if (clearPersistent) {
        removeStorageKeysByPrefix(STORAGE_KEYS.SHEETS_CACHE_PREFIX);
        void clearDictionaryStore();
    }
}

function mapSupabaseDictRow(row: SupabaseDictionaryRow): DictionaryEntry {
    const viet = normalizeUnicodeNFC(row.viet || '').trim();
    const ethnic = normalizeUnicodeNFC(row.ethnic || '').trim();
    const mappedKind = row.entry_kind === 'word'
        ? 'word'
        : (row.entry_kind === 'phrase' || row.entry_kind === 'sentence'
            ? 'phrase'
            : classifyEntryKind(viet, ethnic));
    const entry: DictionaryEntry = {
        viet,
        ethnic,
        kind: mappedKind
    };
    if (row.vov4_variant) entry.vov4Variant = normalizeUnicodeNFC(row.vov4_variant).trim();
    if (row.pronunciation) entry.pronunciation = normalizeUnicodeNFC(row.pronunciation).trim();
    if (row.audio_url) entry.driveId = row.audio_url.trim();
    if (row.example_viet) entry.exampleViet = normalizeUnicodeNFC(row.example_viet).trim();
    if (row.example_ethnic) entry.exampleEthnic = normalizeUnicodeNFC(row.example_ethnic).trim();
    return entry;
}

export function mergeSupabaseDictionaryRows(
    baseEntries: DictionaryEntry[],
    sbRows: SupabaseDictionaryRow[]
): DictionaryEntry[] {
    const visibleRows = sbRows.filter((row) => !row.is_hidden);
    if (visibleRows.length >= Math.max(100, Math.floor(baseEntries.length * 0.5))) {
        const added = visibleRows
            .filter((row) => row.source_index === null)
            .sort((a, b) => b.id - a.id)
            .map(mapSupabaseDictRow);
        const core = visibleRows
            .filter((row) => row.source_index !== null)
            .map(mapSupabaseDictRow);
        return [...added, ...core];
    }

    const overlayByKey = new Map<string, SupabaseDictionaryRow>();
    for (const row of sbRows) {
        const key = `${normalizeUnicodeNFC(row.viet).trim().toLowerCase()}||${normalizeUnicodeNFC(row.ethnic).trim().toLowerCase()}`;
        overlayByKey.set(key, row);
    }

    const consumedKeys = new Set<string>();
    const merged: DictionaryEntry[] = [];

    for (const base of baseEntries) {
        const key = `${normalizeUnicodeNFC(base.viet).trim().toLowerCase()}||${normalizeUnicodeNFC(base.ethnic).trim().toLowerCase()}`;
        const override = overlayByKey.get(key);
        if (override) {
            consumedKeys.add(key);
            if (!override.is_hidden) {
                merged.push(mapSupabaseDictRow(override));
            }
        } else {
            merged.push(base);
        }
    }

    const extraAdded: DictionaryEntry[] = [];
    for (const row of sbRows) {
        const key = `${normalizeUnicodeNFC(row.viet).trim().toLowerCase()}||${normalizeUnicodeNFC(row.ethnic).trim().toLowerCase()}`;
        if (!consumedKeys.has(key) && !row.is_hidden) {
            extraAdded.push(mapSupabaseDictRow(row));
        }
    }

    return [...extraAdded.reverse(), ...merged];
}

interface ParsedDictionarySignature {
    total: number;
    topId: string;
    updatedAt: string;
}

function parseDictionarySignature(raw?: string | null): ParsedDictionarySignature | null {
    if (!raw) return null;
    const firstColon = raw.indexOf(':');
    if (firstColon <= 0) return null;
    const secondColon = raw.indexOf(':', firstColon + 1);
    if (secondColon <= firstColon) return null;
    const total = Number.parseInt(raw.slice(0, firstColon), 10);
    const topId = raw.slice(firstColon + 1, secondColon).trim();
    const updatedAt = raw.slice(secondColon + 1).trim();
    if (!Number.isFinite(total) || total < 0 || !updatedAt) {
        return null;
    }
    return { total, topId, updatedAt };
}

// Must match fetchSupabaseDictionaryEntriesSince's pagination geometry (pageSize 500 * maxPages 10).
// Single-page deltas (< 500) are atomic; multi-page deltas (500..4999) verify signature stability
// after paging so concurrent edits cannot cause offset-skipped rows.
const INCREMENTAL_DELTA_PAGE_SIZE = 500;
const INCREMENTAL_DELTA_MAX_ROWS = 5000;

function isGuaranteedNfcLatin(str: string): boolean {
    for (let i = 0; i < str.length; i += 1) {
        const c = str.charCodeAt(i);
        if (c < 0x80) continue;
        if ((c >= 0x00c0 && c <= 0x024f) || (c >= 0x1e00 && c <= 0x1eff)) continue;
        return false;
    }
    return true;
}

function buildDictPairKey(viet?: string | null, ethnic?: string | null): string {
    const rawV = viet || '';
    const rawE = ethnic || '';
    const v = isGuaranteedNfcLatin(rawV)
        ? rawV.trim().toLowerCase()
        : normalizeUnicodeNFC(rawV).trim().toLowerCase();
    const e = isGuaranteedNfcLatin(rawE)
        ? rawE.trim().toLowerCase()
        : normalizeUnicodeNFC(rawE).trim().toLowerCase();
    return `${v}||${e}`;
}

function hasAmbiguousDeltaKeys(
    existingEntries: DictionaryEntry[],
    deltaRows: SupabaseDictionaryRow[]
): boolean {
    const deltaKeyIds = new Map<string, number>();
    for (const row of deltaRows) {
        const key = buildDictPairKey(row.viet, row.ethnic);
        const prevId = deltaKeyIds.get(key);
        if (prevId !== undefined && prevId !== row.id) {
            return true;
        }
        deltaKeyIds.set(key, row.id);
    }

    const existingHits = new Map<string, number>();
    for (const entry of existingEntries) {
        const key = buildDictPairKey(entry.viet, entry.ethnic);
        if (!deltaKeyIds.has(key)) continue;
        const count = (existingHits.get(key) || 0) + 1;
        if (count > 1) return true;
        existingHits.set(key, count);
    }
    return false;
}

export function applyIncrementalSupabaseDelta(
    existingEntries: DictionaryEntry[],
    deltaRows: SupabaseDictionaryRow[]
): DictionaryEntry[] {
    if (!Array.isArray(deltaRows) || deltaRows.length === 0) {
        return existingEntries;
    }

    const deltaByKey = new Map<string, SupabaseDictionaryRow>();
    for (const row of deltaRows) {
        const key = buildDictPairKey(row.viet, row.ethnic);
        deltaByKey.set(key, row);
    }

    const consumedKeys = new Set<string>();
    const updated: DictionaryEntry[] = [];

    for (const entry of existingEntries) {
        const key = buildDictPairKey(entry.viet, entry.ethnic);
        const changed = deltaByKey.get(key);
        if (changed) {
            consumedKeys.add(key);
            if (!changed.is_hidden) {
                updated.push(mapSupabaseDictRow(changed));
            }
        } else {
            updated.push(entry);
        }
    }

    const added: DictionaryEntry[] = [];
    for (const [key, row] of deltaByKey) {
        if (!consumedKeys.has(key) && !row.is_hidden) {
            added.push(mapSupabaseDictRow(row));
        }
    }

    return added.length > 0 ? [...added.reverse(), ...updated] : updated;
}

function triggerBackgroundSupabaseRefresh(
    knownStaticBase?: DictionaryEntry[],
    storedSignature?: string,
    storedCloudEntries?: DictionaryEntry[]
): Promise<boolean> {
    if (!isSupabaseConfigured()) {
        return Promise.resolve(false);
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return Promise.resolve(false);
    }
    if (inFlightSupabaseSyncPromise) {
        return inFlightSupabaseSyncPromise;
    }

    const generation = cacheGeneration;
    let syncPromise: Promise<boolean> | null = null;
    syncPromise = (async (): Promise<boolean> => {
        try {
            const remoteSignature = await fetchSupabaseDictionarySignature();
            if (generation !== cacheGeneration) {
                return false;
            }
            if (storedSignature && remoteSignature && remoteSignature === storedSignature) {
                return false;
            }

            const prevSig = parseDictionarySignature(storedSignature);
            const nextSig = parseDictionarySignature(remoteSignature);
            if (
                storedCloudEntries &&
                storedCloudEntries.length > 0 &&
                prevSig &&
                nextSig &&
                nextSig.total >= prevSig.total
            ) {
                let deltaRows: SupabaseDictionaryRow[] | null = null;
                try {
                    deltaRows = await fetchSupabaseDictionaryEntriesSince(prevSig.updatedAt);
                } catch {
                    // Fall back cleanly to full sync when incremental delta query fails
                    deltaRows = null;
                }
                if (generation !== cacheGeneration) {
                    return false;
                }
                if (
                    Array.isArray(deltaRows) &&
                    deltaRows.length > 0 &&
                    deltaRows.length < INCREMENTAL_DELTA_MAX_ROWS &&
                    !hasAmbiguousDeltaKeys(storedCloudEntries, deltaRows)
                ) {
                    // Multi-page deltas (>= 500 rows) use offset pagination on updated_at; verify the
                    // remote signature stayed stable across pages so no concurrent edit shifted an offset.
                    let snapshotStable = true;
                    if (deltaRows.length >= INCREMENTAL_DELTA_PAGE_SIZE) {
                        try {
                            const postDeltaSignature = await fetchSupabaseDictionarySignature();
                            if (generation !== cacheGeneration) {
                                return false;
                            }
                            snapshotStable = Boolean(postDeltaSignature && postDeltaSignature === remoteSignature);
                        } catch {
                            snapshotStable = false;
                        }
                    }

                    if (snapshotStable) {
                        const incrementallyMerged = applyIncrementalSupabaseDelta(storedCloudEntries, deltaRows);
                        const expectedNetDelta = nextSig.total - prevSig.total;
                        const actualNetDelta = incrementallyMerged.length - storedCloudEntries.length;
                        if (incrementallyMerged.length > 0 && actualNetDelta === expectedNetDelta) {
                            dictionaryMemoryCache = incrementallyMerged;
                            hasCloudOverlayInMemory = true;
                            await writeStoredCloudDictionary(incrementallyMerged, remoteSignature ?? undefined);
                            if (generation !== cacheGeneration) {
                                return false;
                            }
                            notifyDictionaryUpdated(incrementallyMerged);
                            return true;
                        }
                    }
                }
            }

            const sbRows = await fetchSupabaseDictionaryEntries();
            if (generation !== cacheGeneration || !Array.isArray(sbRows) || sbRows.length === 0) {
                return false;
            }

            let baseEntries = knownStaticBase;
            if (!baseEntries?.length) {
                const [storedWords, storedPhrases] = await Promise.all([
                    readStoredChunk<string[][]>('words'),
                    readStoredChunk<string[][]>('phrases')
                ]);
                if (storedWords && storedPhrases) {
                    const unpackedStatic = unpackDictionaryChunks(storedWords.data, storedPhrases.data);
                    if (unpackedStatic.length > 0) {
                        baseEntries = unpackedStatic;
                    }
                }
            }

            const merged = mergeSupabaseDictionaryRows(
                baseEntries ?? (await mapSnapshotDictionaryFallback()),
                sbRows
            );
            if (generation !== cacheGeneration || merged.length === 0) {
                return false;
            }

            dictionaryMemoryCache = merged;
            hasCloudOverlayInMemory = true;
            await writeStoredCloudDictionary(merged, remoteSignature ?? undefined);
            if (generation !== cacheGeneration) {
                return false;
            }

            notifyDictionaryUpdated(merged);
            return true;
        } catch {
            return false;
        } finally {
            if (inFlightSupabaseSyncPromise === syncPromise) {
                inFlightSupabaseSyncPromise = null;
            }
        }
    })();

    inFlightSupabaseSyncPromise = syncPromise;
    return syncPromise;
}

export async function fetchDictionaryData(): Promise<DictionaryEntry[]> {
    if (dictionaryMemoryCache && dictionaryMemoryCache.length > 0) {
        return dictionaryMemoryCache;
    }

    if (inFlightDictionaryPromise) {
        return inFlightDictionaryPromise;
    }

    const generation = cacheGeneration;
    const dictionaryPromise = (async (): Promise<DictionaryEntry[]> => {
        const [storedWords, storedPhrases, storedCloud] = await Promise.all([
            readStoredChunk<string[][]>('words'),
            readStoredChunk<string[][]>('phrases'),
            readStoredCloudDictionary()
        ]);

        if (storedCloud && storedCloud.entries.length > 0) {
            if (generation === cacheGeneration) {
                dictionaryMemoryCache = storedCloud.entries;
                hasCloudOverlayInMemory = true;
                void triggerBackgroundSupabaseRefresh(undefined, storedCloud.signature, storedCloud.entries).catch(() => {});
                if (!hasTriggeredBackgroundSync) {
                    hasTriggeredBackgroundSync = true;
                    void syncStaticCorpusDelta().catch(() => {});
                }
            }
            return storedCloud.entries;
        }

        if (storedWords && storedPhrases) {
            const baseEntries = unpackDictionaryChunks(storedWords.data, storedPhrases.data);
            if (baseEntries.length > 0) {
                if (generation === cacheGeneration) {
                    dictionaryMemoryCache = baseEntries;
                    void triggerBackgroundSupabaseRefresh(baseEntries).catch(() => {});
                    if (!hasTriggeredBackgroundSync) {
                        hasTriggeredBackgroundSync = true;
                        void syncStaticCorpusDelta().catch(() => {});
                    }
                }
                return baseEntries;
            }
        }

        const manifest = await fetchStaticManifest();
        if (manifest) {
            const [wordsRows, phrasesRows] = await Promise.all([
                storedWords && storedWords.sha256 === manifest.chunks.words.sha256
                    ? Promise.resolve(storedWords.data)
                    : fetchStaticChunkRows(manifest.chunks.words),
                storedPhrases && storedPhrases.sha256 === manifest.chunks.phrases.sha256
                    ? Promise.resolve(storedPhrases.data)
                    : fetchStaticChunkRows(manifest.chunks.phrases)
            ]);

            if (wordsRows && phrasesRows) {
                const baseEntries = unpackDictionaryChunks(wordsRows, phrasesRows);
                if (generation === cacheGeneration && isDictionaryStoreSupported()) {
                    await Promise.all([
                        persistManifestChunk('words', wordsRows, manifest.chunks.words.sha256),
                        persistManifestChunk('phrases', phrasesRows, manifest.chunks.phrases.sha256),
                        writeStoredManifest(manifest)
                    ]);
                    void requestPersistentStorage();
                }
                if (generation === cacheGeneration) {
                    dictionaryMemoryCache = baseEntries;
                    void triggerBackgroundSupabaseRefresh(baseEntries).catch(() => {});
                }
                return baseEntries;
            }
        }

        const fallback = await mapSnapshotDictionaryFallback();
        if (generation === cacheGeneration) {
            if (fallback.length > 0) {
                dictionaryMemoryCache = fallback;
            }
            void triggerBackgroundSupabaseRefresh(fallback).catch(() => {});
        }
        return fallback;
    })();

    inFlightDictionaryPromise = dictionaryPromise;
    try {
        return await dictionaryPromise;
    } finally {
        if (inFlightDictionaryPromise === dictionaryPromise) {
            inFlightDictionaryPromise = null;
        }
    }
}

export async function fetchChatData(): Promise<string[][]> {
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        try {
            const sbFaqs = await fetchSupabaseChatFaqs();
            if (Array.isArray(sbFaqs) && sbFaqs.length > 0) {
                const rows = sbFaqs.map((row) => [
                    normalizeUnicodeNFC(row.question || '').trim(),
                    normalizeUnicodeNFC(row.answer || '').trim()
                ]);
                memoryCache.set(APP_CONFIG.CHAT_RANGE, rows);
                return rows;
            }
        } catch {
            void 0;
        }
    }
    return fetchStaticRowChunkWithCache('chat', APP_CONFIG.CHAT_RANGE, 'chat');
}

export async function fetchQuizData(): Promise<string[][]> {
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        try {
            const sbQuizzes = await fetchSupabaseQuizItems();
            if (Array.isArray(sbQuizzes) && sbQuizzes.length > 0) {
                const rows = sbQuizzes.map((row) => [
                    String(row.id || ''),
                    normalizeUnicodeNFC(row.question || '').trim(),
                    normalizeUnicodeNFC(row.option_a || '').trim(),
                    normalizeUnicodeNFC(row.option_b || '').trim(),
                    normalizeUnicodeNFC(row.option_c || '').trim(),
                    normalizeUnicodeNFC(row.option_d || '').trim(),
                    String(row.correct_answer || 'A'),
                    normalizeUnicodeNFC(row.category || 'Chung').trim(),
                    normalizeUnicodeNFC(row.explanation || row.note || '').trim(),
                    String(row.question_type || ''),
                    String(row.difficulty || '')
                ]);
                memoryCache.set(APP_CONFIG.QUIZ_RANGE, rows);
                return rows;
            }
        } catch {
            void 0;
        }
    }
    return fetchStaticRowChunkWithCache('quiz', APP_CONFIG.QUIZ_RANGE, 'quiz');
}
