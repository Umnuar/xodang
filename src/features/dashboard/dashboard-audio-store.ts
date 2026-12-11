const AUDIO_IDB_NAME = 'tudien-xedang-dashboard-audio';
const AUDIO_IDB_VERSION = 1;
const AUDIO_STORE_NAME = 'clips';
const LOCAL_AUDIO_PREFIX = 'local-audio:';
export const MAX_LOCAL_AUDIO_MEMORY_CACHE = 24;
export const MAX_LOCAL_AUDIO_QUEUE_BYTES_DEFAULT = 50 * 1024 * 1024;
export const MAX_LOCAL_AUDIO_QUEUE_BYTES_LOW_MEM = 20 * 1024 * 1024;
const MIN_FREE_STORAGE_MARGIN_BYTES = 2 * 1024 * 1024;

export interface LocalAudioClipRecord {
    id: string;
    entryKey: string;
    blob: Blob;
    mimeType: string;
    fileName: string;
    durationSec: number;
    createdAt: string;
    pendingSync: boolean;
}

export interface LocalAudioClipMeta {
    id: string;
    entryKey: string;
    mimeType: string;
    fileName: string;
    durationSec: number;
    createdAt: string;
    pendingSync: boolean;
    byteSize: number;
}

export function getMaxLocalAudioQueueBytes(): number {
    try {
        const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : null;
        const lowMem = typeof nav?.deviceMemory === 'number' && nav.deviceMemory <= 2;
        const liteMode = typeof document !== 'undefined' && Boolean(document.body?.classList?.contains('lite-mode'));
        if (lowMem || liteMode) {
            return MAX_LOCAL_AUDIO_QUEUE_BYTES_LOW_MEM;
        }
    } catch {
        void 0;
    }
    return MAX_LOCAL_AUDIO_QUEUE_BYTES_DEFAULT;
}

const memoryClips = new Map<string, LocalAudioClipRecord>();
const memoryOnlyClipIds = new Set<string>();
const objectUrlCache = new Map<string, string>();
const inflightUrlLookups = new Map<string, Promise<string | null>>();
let activePlayingLocalAudioRef: string | null = null;

export function setActivePlayingLocalAudioRef(audioRef: string | null): void {
    const trimmed = (audioRef || '').trim();
    activePlayingLocalAudioRef = isLocalAudioRef(trimmed) ? trimmed : null;
}

function touchMemoryClip(id: string, record: LocalAudioClipRecord, durableInIdb: boolean): void {
    memoryClips.delete(id);
    memoryClips.set(id, record);
    if (durableInIdb) {
        memoryOnlyClipIds.delete(id);
    } else {
        memoryOnlyClipIds.add(id);
    }
    evictOverflowMemoryClips();
}

function evictOverflowMemoryClips(): void {
    const evictableCount = (): number => {
        let count = 0;
        for (const key of memoryClips.keys()) {
            if (!memoryOnlyClipIds.has(key)) count += 1;
        }
        return count;
    };
    while (evictableCount() > MAX_LOCAL_AUDIO_MEMORY_CACHE) {
        let evictKey: string | undefined;
        for (const key of memoryClips.keys()) {
            if (key !== activePlayingLocalAudioRef && !memoryOnlyClipIds.has(key)) {
                evictKey = key;
                break;
            }
        }
        if (evictKey === undefined) break;
        memoryClips.delete(evictKey);
    }
}

function touchObjectUrl(id: string, url: string): void {
    objectUrlCache.delete(id);
    objectUrlCache.set(id, url);
    evictOverflowObjectUrls();
}

function evictOverflowObjectUrls(): void {
    while (objectUrlCache.size > MAX_LOCAL_AUDIO_MEMORY_CACHE) {
        let evictKey: string | undefined;
        for (const key of objectUrlCache.keys()) {
            if (key !== activePlayingLocalAudioRef) {
                evictKey = key;
                break;
            }
        }
        if (evictKey === undefined) break;
        revokeCachedUrl(evictKey);
    }
}

export function isLocalAudioRef(audioRef: string | null | undefined): boolean {
    return typeof audioRef === 'string' && audioRef.trim().startsWith(LOCAL_AUDIO_PREFIX);
}

function getIndexedDbFactory(): IDBFactory | null {
    try {
        return typeof indexedDB !== 'undefined' && indexedDB ? indexedDB : null;
    } catch {
        return null;
    }
}

function closeDbQuietly(db: IDBDatabase): void {
    try {
        db.close();
    } catch {
        return;
    }
}

function openAudioDb(): Promise<IDBDatabase | null> {
    const factory = getIndexedDbFactory();
    if (!factory) {
        return Promise.resolve(null);
    }
    return new Promise((resolve) => {
        try {
            const req = factory.open(AUDIO_IDB_NAME, AUDIO_IDB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(AUDIO_STORE_NAME)) {
                    db.createObjectStore(AUDIO_STORE_NAME, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
            req.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

async function putClipInIdb(record: LocalAudioClipRecord): Promise<boolean> {
    const factory = getIndexedDbFactory();
    if (!factory) {
        // Environment without IndexedDB (e.g. lightweight test DOM): memory-only fallback is allowed.
        return true;
    }
    const db = await openAudioDb();
    if (!db) {
        return false;
    }
    return new Promise((resolve) => {
        let settled = false;
        const done = (ok: boolean): void => {
            if (!settled) {
                settled = true;
                resolve(ok);
            }
        };
        try {
            const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
            tx.objectStore(AUDIO_STORE_NAME).put(record);
            tx.oncomplete = () => {
                closeDbQuietly(db);
                done(true);
            };
            tx.onerror = () => {
                closeDbQuietly(db);
                done(false);
            };
            tx.onabort = () => {
                closeDbQuietly(db);
                done(false);
            };
        } catch {
            closeDbQuietly(db);
            done(false);
        }
    });
}

async function getClipFromIdb(id: string): Promise<LocalAudioClipRecord | null> {
    const db = await openAudioDb();
    if (!db) return null;
    return new Promise((resolve) => {
        let settled = false;
        const done = (val: LocalAudioClipRecord | null): void => {
            if (!settled) {
                settled = true;
                resolve(val);
            }
        };
        try {
            const tx = db.transaction(AUDIO_STORE_NAME, 'readonly');
            const req = tx.objectStore(AUDIO_STORE_NAME).get(id);
            req.onsuccess = () => {
                const res = req.result as LocalAudioClipRecord | undefined;
                done(res && res.blob instanceof Blob ? res : null);
            };
            req.onerror = () => done(null);
            tx.oncomplete = () => closeDbQuietly(db);
            tx.onerror = () => {
                closeDbQuietly(db);
                done(null);
            };
            tx.onabort = () => {
                closeDbQuietly(db);
                done(null);
            };
        } catch {
            closeDbQuietly(db);
            done(null);
        }
    });
}

async function getAllClipMetaFromIdb(): Promise<LocalAudioClipMeta[]> {
    const db = await openAudioDb();
    if (!db) return [];
    return new Promise((resolve) => {
        let settled = false;
        const results: LocalAudioClipMeta[] = [];
        const done = (rows: LocalAudioClipMeta[]): void => {
            if (!settled) {
                settled = true;
                resolve(rows);
            }
        };
        try {
            const tx = db.transaction(AUDIO_STORE_NAME, 'readonly');
            const store = tx.objectStore(AUDIO_STORE_NAME);
            if (typeof store.openCursor === 'function') {
                const req = store.openCursor();
                req.onsuccess = () => {
                    const cursor = req.result;
                    if (!cursor) {
                        done(results);
                        return;
                    }
                    const item = cursor.value as Partial<LocalAudioClipRecord> | undefined;
                    if (item && typeof item.id === 'string' && item.blob instanceof Blob) {
                        results.push({
                            id: item.id,
                            entryKey: String(item.entryKey || ''),
                            mimeType: String(item.mimeType || item.blob.type || 'audio/webm'),
                            fileName: String(item.fileName || ''),
                            durationSec: typeof item.durationSec === 'number' ? item.durationSec : 0,
                            createdAt: String(item.createdAt || ''),
                            pendingSync: item.pendingSync !== false,
                            byteSize: item.blob.size
                        });
                    }
                    cursor.continue();
                };
                req.onerror = () => done(results);
            } else {
                const req = store.getAll();
                req.onsuccess = () => {
                    const raw = Array.isArray(req.result) ? (req.result as LocalAudioClipRecord[]) : [];
                    for (const item of raw) {
                        if (item && typeof item.id === 'string' && item.blob instanceof Blob) {
                            results.push({
                                id: item.id,
                                entryKey: item.entryKey,
                                mimeType: item.mimeType,
                                fileName: item.fileName,
                                durationSec: item.durationSec,
                                createdAt: item.createdAt,
                                pendingSync: item.pendingSync !== false,
                                byteSize: item.blob.size
                            });
                        }
                    }
                    done(results);
                };
                req.onerror = () => done([]);
            }
            tx.oncomplete = () => closeDbQuietly(db);
            tx.onerror = () => {
                closeDbQuietly(db);
                done(results);
            };
            tx.onabort = () => {
                closeDbQuietly(db);
                done(results);
            };
        } catch {
            closeDbQuietly(db);
            done([]);
        }
    });
}

async function getPendingClipsFromIdb(): Promise<LocalAudioClipRecord[]> {
    const db = await openAudioDb();
    if (!db) return [];
    return new Promise((resolve) => {
        let settled = false;
        const rows: LocalAudioClipRecord[] = [];
        const done = (items: LocalAudioClipRecord[]): void => {
            if (!settled) {
                settled = true;
                resolve(items);
            }
        };
        try {
            const tx = db.transaction(AUDIO_STORE_NAME, 'readonly');
            const store = tx.objectStore(AUDIO_STORE_NAME);
            if (typeof store.openCursor === 'function') {
                const req = store.openCursor();
                req.onsuccess = () => {
                    const cursor = req.result;
                    if (!cursor) {
                        done(rows);
                        return;
                    }
                    const item = cursor.value as LocalAudioClipRecord | undefined;
                    if (item && typeof item.id === 'string' && item.blob instanceof Blob && item.pendingSync !== false) {
                        rows.push(item);
                    }
                    cursor.continue();
                };
                req.onerror = () => done(rows);
            } else {
                const req = store.getAll();
                req.onsuccess = () => {
                    const raw = Array.isArray(req.result) ? (req.result as LocalAudioClipRecord[]) : [];
                    done(raw.filter((item) => item && typeof item.id === 'string' && item.blob instanceof Blob && item.pendingSync !== false));
                };
                req.onerror = () => done([]);
            }
            tx.oncomplete = () => closeDbQuietly(db);
            tx.onerror = () => {
                closeDbQuietly(db);
                done(rows);
            };
            tx.onabort = () => {
                closeDbQuietly(db);
                done(rows);
            };
        } catch {
            closeDbQuietly(db);
            done([]);
        }
    });
}

async function deleteClipFromIdb(id: string): Promise<void> {
    const db = await openAudioDb();
    if (!db) return;
    return new Promise((resolve) => {
        let settled = false;
        const done = (): void => {
            if (!settled) {
                settled = true;
                resolve();
            }
        };
        try {
            const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
            tx.objectStore(AUDIO_STORE_NAME).delete(id);
            tx.oncomplete = () => {
                closeDbQuietly(db);
                done();
            };
            tx.onerror = () => {
                closeDbQuietly(db);
                done();
            };
            tx.onabort = () => {
                closeDbQuietly(db);
                done();
            };
        } catch {
            closeDbQuietly(db);
            done();
        }
    });
}

function revokeCachedUrl(id: string): void {
    const existing = objectUrlCache.get(id);
    if (!existing) return;
    objectUrlCache.delete(id);
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
            URL.revokeObjectURL(existing);
        } catch {
            void 0;
        }
    }
}

export async function listPendingLocalAudioMeta(): Promise<LocalAudioClipMeta[]> {
    const fromIdb = await getAllClipMetaFromIdb();
    const merged = new Map<string, LocalAudioClipMeta>();
    for (const meta of fromIdb) {
        if (meta.pendingSync !== false) {
            merged.set(meta.id, meta);
        }
    }
    for (const [id, rec] of memoryClips.entries()) {
        if (rec.pendingSync !== false && !merged.has(id)) {
            merged.set(id, {
                id: rec.id,
                entryKey: rec.entryKey,
                mimeType: rec.mimeType,
                fileName: rec.fileName,
                durationSec: rec.durationSec,
                createdAt: rec.createdAt,
                pendingSync: rec.pendingSync,
                byteSize: rec.blob.size
            });
        }
    }
    return Array.from(merged.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getLocalAudioQueueStats(): Promise<{
    count: number;
    totalBytes: number;
    maxBytes: number;
}> {
    const fromIdb = await getAllClipMetaFromIdb();
    const seen = new Map<string, number>();
    for (const meta of fromIdb) {
        seen.set(meta.id, meta.byteSize);
    }
    for (const [id, rec] of memoryClips.entries()) {
        if (!seen.has(id)) {
            seen.set(id, rec.blob.size);
        }
    }
    let totalBytes = 0;
    for (const size of seen.values()) {
        totalBytes += size;
    }
    return {
        count: seen.size,
        totalBytes,
        maxBytes: getMaxLocalAudioQueueBytes()
    };
}

export async function saveLocalEntryAudio(
    entryKey: string,
    blob: Blob,
    meta?: { fileName?: string; durationSec?: number }
): Promise<{ localAudioId: string; objectUrl: string }> {
    const queueStats = await getLocalAudioQueueStats();
    if (queueStats.totalBytes + blob.size > queueStats.maxBytes) {
        const limitMb = Math.round(queueStats.maxBytes / (1024 * 1024));
        throw new Error(
            `Bộ nhớ tạm bản thu cục bộ đã đạt giới hạn ${limitMb}MB. Vui lòng đồng bộ lên máy chủ hoặc xóa bớt bản thu cũ trước khi thu tiếp.`
        );
    }
    if (typeof navigator !== 'undefined' && typeof navigator.storage?.estimate === 'function') {
        try {
            const estimate = await navigator.storage.estimate();
            if (
                typeof estimate.quota === 'number' &&
                typeof estimate.usage === 'number' &&
                estimate.quota > 0 &&
                estimate.quota - estimate.usage < blob.size + MIN_FREE_STORAGE_MARGIN_BYTES
            ) {
                throw new Error(
                    'Bộ nhớ trống trên thiết bị không đủ để lưu thêm bản thu cục bộ. Vui lòng đồng bộ lên máy chủ hoặc giải phóng dung lượng.'
                );
            }
        } catch (err: unknown) {
            if (err instanceof Error && err.message.includes('Bộ nhớ trống')) {
                throw err;
            }
        }
    }

    const cleanKey = String(entryKey || 'entry').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
    const rand = Math.random().toString(36).slice(2, 7);
    const localAudioId = `${LOCAL_AUDIO_PREFIX}${cleanKey}_${Date.now()}_${rand}`;
    const record: LocalAudioClipRecord = {
        id: localAudioId,
        entryKey: cleanKey,
        blob,
        mimeType: blob.type || 'audio/webm',
        fileName: meta?.fileName || `${cleanKey}.webm`,
        durationSec: typeof meta?.durationSec === 'number' && Number.isFinite(meta.durationSec) ? meta.durationSec : 0,
        createdAt: new Date().toISOString(),
        pendingSync: true
    };

    const hasIdb = getIndexedDbFactory() !== null;
    const persisted = await putClipInIdb(record);
    if (!persisted) {
        throw new Error('Không thể lưu bản ghi âm vào bộ nhớ cục bộ của trình duyệt. Vui lòng thử lại.');
    }

    touchMemoryClip(localAudioId, record, hasIdb);

    let objectUrl = '';
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        objectUrl = URL.createObjectURL(blob);
        touchObjectUrl(localAudioId, objectUrl);
    }

    return { localAudioId, objectUrl };
}

export async function getLocalEntryAudioRecord(audioRef: string): Promise<LocalAudioClipRecord | null> {
    const trimmed = (audioRef || '').trim();
    if (!isLocalAudioRef(trimmed)) return null;
    const mem = memoryClips.get(trimmed);
    if (mem) {
        touchMemoryClip(trimmed, mem, !memoryOnlyClipIds.has(trimmed));
        return mem;
    }
    const fromIdb = await getClipFromIdb(trimmed);
    if (fromIdb) {
        touchMemoryClip(trimmed, fromIdb, true);
    }
    return fromIdb;
}

export async function listPendingLocalAudioClips(): Promise<LocalAudioClipRecord[]> {
    const fromIdb = await getPendingClipsFromIdb();
    const merged = new Map<string, LocalAudioClipRecord>();
    for (const rec of fromIdb) {
        if (rec.pendingSync !== false) {
            merged.set(rec.id, rec);
        }
    }
    for (const [id, rec] of memoryClips.entries()) {
        if (rec.pendingSync !== false && !merged.has(id)) {
            merged.set(id, rec);
        }
    }
    return Array.from(merged.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function resolveLocalAudioUrl(audioRef: string): Promise<string | null> {
    const trimmed = (audioRef || '').trim();
    if (!isLocalAudioRef(trimmed)) return null;

    const cached = objectUrlCache.get(trimmed);
    if (cached) {
        touchObjectUrl(trimmed, cached);
        return cached;
    }

    const inflight = inflightUrlLookups.get(trimmed);
    if (inflight) return inflight;

    let lookup!: Promise<string | null>;
    lookup = (async (): Promise<string | null> => {
        const record = await getLocalEntryAudioRecord(trimmed);
        if (inflightUrlLookups.get(trimmed) !== lookup) {
            return null;
        }
        if (!record || !record.blob) return null;
        const alreadyCached = objectUrlCache.get(trimmed);
        if (alreadyCached) {
            touchObjectUrl(trimmed, alreadyCached);
            return alreadyCached;
        }
        if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
            return null;
        }
        const url = URL.createObjectURL(record.blob);
        if (inflightUrlLookups.get(trimmed) !== lookup) {
            try {
                URL.revokeObjectURL(url);
            } catch {
                void 0;
            }
            return null;
        }
        touchObjectUrl(trimmed, url);
        return url;
    })().finally(() => {
        if (inflightUrlLookups.get(trimmed) === lookup) {
            inflightUrlLookups.delete(trimmed);
        }
    });

    inflightUrlLookups.set(trimmed, lookup);
    return lookup;
}

export async function deleteLocalEntryAudio(audioRef: string): Promise<void> {
    const trimmed = (audioRef || '').trim();
    if (!isLocalAudioRef(trimmed)) return;
    if (activePlayingLocalAudioRef === trimmed) {
        activePlayingLocalAudioRef = null;
    }
    inflightUrlLookups.delete(trimmed);
    revokeCachedUrl(trimmed);
    memoryClips.delete(trimmed);
    memoryOnlyClipIds.delete(trimmed);
    await deleteClipFromIdb(trimmed);
}

export function revokeAllLocalAudioUrls(): void {
    activePlayingLocalAudioRef = null;
    inflightUrlLookups.clear();
    for (const id of Array.from(objectUrlCache.keys())) {
        revokeCachedUrl(id);
    }
}

export function getLocalAudioCacheStatsForTests(): { memorySize: number; urlCacheSize: number } {
    return {
        memorySize: memoryClips.size,
        urlCacheSize: objectUrlCache.size
    };
}

export function clearMemoryLocalAudioClipsForTests(): void {
    revokeAllLocalAudioUrls();
    memoryClips.clear();
    memoryOnlyClipIds.clear();
}
