const AUDIO_IDB_NAME = 'tudien-xedang-dashboard-audio';
const AUDIO_IDB_VERSION = 1;
const AUDIO_STORE_NAME = 'clips';
const LOCAL_AUDIO_PREFIX = 'local-audio:';
export const MAX_LOCAL_AUDIO_MEMORY_CACHE = 24;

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

async function getAllClipsFromIdb(): Promise<LocalAudioClipRecord[]> {
    const db = await openAudioDb();
    if (!db) return [];
    return new Promise((resolve) => {
        let settled = false;
        const done = (rows: LocalAudioClipRecord[]): void => {
            if (!settled) {
                settled = true;
                resolve(rows);
            }
        };
        try {
            const tx = db.transaction(AUDIO_STORE_NAME, 'readonly');
            const req = tx.objectStore(AUDIO_STORE_NAME).getAll();
            req.onsuccess = () => {
                const raw = Array.isArray(req.result) ? (req.result as LocalAudioClipRecord[]) : [];
                done(raw.filter((item) => item && typeof item.id === 'string' && item.blob instanceof Blob));
            };
            req.onerror = () => done([]);
            tx.oncomplete = () => closeDbQuietly(db);
            tx.onerror = () => {
                closeDbQuietly(db);
                done([]);
            };
            tx.onabort = () => {
                closeDbQuietly(db);
                done([]);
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

export async function saveLocalEntryAudio(
    entryKey: string,
    blob: Blob,
    meta?: { fileName?: string; durationSec?: number }
): Promise<{ localAudioId: string; objectUrl: string }> {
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
    const fromIdb = await getAllClipsFromIdb();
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
