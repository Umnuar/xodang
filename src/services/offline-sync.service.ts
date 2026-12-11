import { APP_CONFIG, isAllowedContributionUrl, isAllowedHttpsOrigin } from '@/shared/constants/config';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { getStorageItemByKey, setStorageItemByKey } from './storage.service';
import { isSupabaseConfigured, submitSupabaseContribution } from './supabase.service';

export interface ContributionItem {
    id: string;
    type: 'vocab' | 'voice';
    vietnamese?: string;
    xodang?: string;
    readingContent?: string;
    name: string;
    blob: Blob;
    timestamp: number;
}

export function getAudioUrl(driveId: string): string {
    const cleanId = (driveId || '').trim();
    if (!cleanId || cleanId === 'null' || cleanId === 'undefined') {
        return '';
    }
    if (/^[a-z][a-z0-9+.-]*:|^[\\/]/i.test(cleanId)) {
        try {
            const parsed = new URL(cleanId);
            if (!isAllowedHttpsOrigin(cleanId) || /%2f|%5c/i.test(parsed.pathname)) return '';
            const supabaseOrigin = (APP_CONFIG.SUPABASE_URL || '').trim().replace(/\/+$/, '');
            for (const base of [
                APP_CONFIG.AUDIO_BASE_URL,
                supabaseOrigin && `${supabaseOrigin}/storage/v1/object/public/contributions-audio`
            ]) {
                if (!isAllowedHttpsOrigin(base)) continue;
                const allowed = new URL(base);
                const prefix = `${allowed.pathname.replace(/\/+$/, '')}/`;
                if (parsed.origin === allowed.origin && parsed.pathname.startsWith(prefix)) {
                    return parsed.href;
                }
            }
        } catch {
            return '';
        }
        return '';
    }
    return `${APP_CONFIG.AUDIO_BASE_URL}/${encodeURIComponent(cleanId)}.webm`;
}

export function filterValidDriveIds(driveIds: Array<string | undefined | null>): string[] {
    const seen = new Set<string>();
    const validIds: string[] = [];
    for (const rawId of driveIds) {
        const cleanId = (rawId || '').trim();
        if (!cleanId || cleanId === 'null' || cleanId === 'undefined' || seen.has(cleanId)) {
            continue;
        }
        seen.add(cleanId);
        validIds.push(cleanId);
    }
    return validIds;
}

export function sanitizeFilename(text: string): string {
    return (text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9]/g, '_')
        .toLowerCase()
        .substring(0, 30);
}

export function convertBlobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const base64 = result.split(',')[1] || '';
            resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function getExtensionFromMime(mimeType: string): string {
    const lower = (mimeType || '').toLowerCase();
    if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
    if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
    if (lower.includes('ogg')) return 'ogg';
    if (lower.includes('wav')) return 'wav';
    if (lower.includes('flac')) return 'flac';
    return 'webm';
}

export function isAppsScriptEndpoint(url: string): boolean {
    return url.includes('script.google.com');
}

export async function sendContribution(data: {
    type: 'vocab' | 'voice';
    vietnamese?: string;
    xodang?: string;
    readingContent?: string;
    name?: string;
    filename?: string;
    blob: Blob;
    endpointUrl?: string;
}): Promise<{ success: boolean; message: string }> {
    const mimeType = data.blob.type || 'audio/webm';
    const ext = getExtensionFromMime(mimeType);
    const baseName = sanitizeFilename(data.filename || data.name || 'audio') || 'audio';
    const filename = `${baseName}_${Date.now()}.${ext}`;

    if (!data.endpointUrl && isSupabaseConfigured()) {
        await submitSupabaseContribution({
            type: data.type,
            vietnamese: data.vietnamese,
            xodang: data.xodang,
            readingContent: data.readingContent,
            contributorName: data.name,
            filename,
            blob: data.blob
        });
        return {
            success: true,
            message: 'Đã gửi đóng góp thành công vào hàng chờ kiểm duyệt'
        };
    }

    const targetUrl = (data.endpointUrl || APP_CONFIG.CONTRIBUTE_API_URL || APP_CONFIG.CONTRIBUTE_URL).trim();
    if (!isAllowedContributionUrl(targetUrl)) throw new Error('Chưa cấu hình địa chỉ nhận đóng góp hợp lệ.');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), APP_CONFIG.UPLOAD_TIMEOUT_MS);

    try {
        let response: Response;
        if (!isAppsScriptEndpoint(targetUrl)) {
            const formData = new FormData();
            formData.append('type', data.type);
            formData.append('vietnamese', data.vietnamese || '');
            formData.append('xodang', data.xodang || '');
            formData.append('readingContent', data.readingContent || data.name || '');
            formData.append('filename', filename);
            formData.append('audio', data.blob, filename);

            response = await fetch(targetUrl, {
                method: 'POST',
                body: formData,
                signal: controller.signal
            });

        } else {
            const payload = {
                type: data.type,
                vietnamese: data.vietnamese || '',
                xodang: data.xodang || '',
                readingContent: data.readingContent || data.name || '',
                audioData: await convertBlobToBase64(data.blob),
                mimeType,
                filename
            };
            response = await fetch(targetUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(payload),
                signal: controller.signal
            });
        }

        const ack = await response.json().catch(() => null) as { success?: boolean; ok?: boolean; message?: string } | null;
        if (!response.ok || !ack || ack.success === false || ack.ok === false
            || (ack.success !== true && ack.ok !== true)) {
            throw new Error(ack?.message || 'Máy chủ chưa xác nhận đã nhận đóng góp.');
        }
        return { success: true, message: ack.message || 'Đã gửi đóng góp thành công' };
    } finally {
        clearTimeout(timeoutId);
    }
}

function resolveCanonicalAudioUrl(rawUrl: string): string {
    if (!rawUrl) return '';
    try {
        const url = new URL(rawUrl, window.location.href);
        url.hash = '';
        return url.href;
    } catch {
        return '';
    }
}

function getAudioCacheKey(request: Request): string {
    return resolveCanonicalAudioUrl(request.url);
}

async function getCachedAudioLookup(cache: Cache): Promise<Set<string>> {
    return new Set((await cache.keys()).map(getAudioCacheKey).filter(Boolean));
}

function isDriveIdCached(id: string, lookup: Set<string>): boolean {
    return lookup.has(resolveCanonicalAudioUrl(getAudioUrl(id)));
}

export interface AudioPackIndex {
    version: string;
    totalBytes: number;
    count: number;
    files: Record<string, [number, number, string]>;
}

const AUDIO_PACK_INDEX_URL = './audio-pack.index.json';
const AUDIO_PACK_BIN_URL = './audio-pack.bin';
const PACK_DOWNLOAD_THRESHOLD = 30;
const PACK_CACHE_WRITE_CONCURRENCY = 4;

let activeAudioSync: Promise<{ cached: number; total: number }> | null = null;
const activeProgressListeners = new Set<(loaded: number, total: number, percent: number) => void>();

export function shouldAutoDownloadOfflineAudio(): boolean {
    if (typeof window === 'undefined' || !('caches' in window)) {
        return false;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return false;
    }
    const nav = typeof navigator !== 'undefined'
        ? (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
        : undefined;
    const conn = nav?.connection;
    if (conn?.saveData === true) {
        return false;
    }
    if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') {
        return false;
    }
    return true;
}

function isQuotaExceededError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const candidate = err as { name?: string; code?: number; message?: string };
    return (
        candidate.name === 'QuotaExceededError' ||
        candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        candidate.code === 22 ||
        candidate.code === 1014 ||
        (typeof candidate.message === 'string' && /quota/i.test(candidate.message))
    );
}

export async function fetchAudioPackIndex(): Promise<AudioPackIndex | null> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), Math.min(APP_CONFIG.REQUEST_TIMEOUT_MS, 5000));
    try {
        const res = await fetch(AUDIO_PACK_INDEX_URL, {
            cache: 'no-store',
            signal: controller.signal
        });
        if (!res.ok) return null;
        const parsed = (await res.json()) as Partial<AudioPackIndex>;
        if (!parsed || typeof parsed.version !== 'string' || !parsed.files || typeof parsed.files !== 'object') {
            return null;
        }
        return {
            version: parsed.version,
            totalBytes: typeof parsed.totalBytes === 'number' ? parsed.totalBytes : 0,
            count: typeof parsed.count === 'number' ? parsed.count : Object.keys(parsed.files).length,
            files: parsed.files as Record<string, [number, number, string]>
        };
    } catch {
        return null;
    } finally {
        clearTimeout(timeoutId);
    }
}

async function readResponseBytes(
    response: Response,
    totalBytesHint: number,
    onFraction: (fraction: number) => void
): Promise<ArrayBuffer> {
    const contentLenHeader = response.headers?.get('content-length');
    const parsedHeaderLength = contentLenHeader ? Number.parseInt(contentLenHeader, 10) : 0;
    const contentLength = Number.isFinite(parsedHeaderLength) && parsedHeaderLength > 0 ? parsedHeaderLength : 0;
    const expectedTotal = contentLength || totalBytesHint;
    if (!response.body || typeof response.body.getReader !== 'function') {
        const buf = await response.arrayBuffer();
        onFraction(1);
        return buf;
    }

    const reader = response.body.getReader();
    if (contentLength > 0) {
        let buffer = new Uint8Array(contentLength);
        let offset = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
                if (offset + value.byteLength > buffer.byteLength) {
                    const grown = new Uint8Array(Math.max(buffer.byteLength * 2, offset + value.byteLength));
                    grown.set(buffer.subarray(0, offset), 0);
                    buffer = grown;
                }
                buffer.set(value, offset);
                offset += value.byteLength;
                if (expectedTotal > 0) {
                    onFraction(Math.min(1, offset / expectedTotal));
                }
            }
        }
        onFraction(1);
        return offset === buffer.byteLength ? buffer.buffer : buffer.slice(0, offset).buffer;
    }

    const chunks: Uint8Array[] = [];
    let received = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
            chunks.push(value);
            received += value.byteLength;
            if (expectedTotal > 0) {
                onFraction(Math.min(1, received / expectedTotal));
            }
        }
    }

    if (chunks.length === 1 && chunks[0].byteOffset === 0 && chunks[0].byteLength === chunks[0].buffer.byteLength) {
        onFraction(1);
        return chunks[0].buffer as ArrayBuffer;
    }

    const combined = new Uint8Array(received);
    let cursor = 0;
    for (let i = 0; i < chunks.length; i += 1) {
        const chunk = chunks[i];
        combined.set(chunk, cursor);
        cursor += chunk.byteLength;
        // Release each chunk immediately to avoid retaining 2 full copies during large pack assembly
        chunks[i] = new Uint8Array(0);
    }
    chunks.length = 0;
    onFraction(1);
    return combined.buffer;
}

async function hasSufficientStorageQuota(requiredBytes: number): Promise<boolean> {
    if (
        requiredBytes <= 0 ||
        typeof navigator === 'undefined' ||
        !navigator.storage ||
        typeof navigator.storage.estimate !== 'function'
    ) {
        return true;
    }
    try {
        const est = await navigator.storage.estimate();
        if (typeof est.quota === 'number' && typeof est.usage === 'number' && est.quota > 0) {
            const available = est.quota - est.usage;
            return available >= requiredBytes * 1.15;
        }
    } catch {
        return true;
    }
    return true;
}

async function pruneObsoleteAudioCache(
    cache: Cache,
    validIdSet: Set<string>,
    storedHashes: Record<string, string>
): Promise<boolean> {
    let hashesChanged = false;
    const validUrlSet = new Set(Array.from(validIdSet, (id) => resolveCanonicalAudioUrl(getAudioUrl(id))));
    if (typeof cache.delete === 'function') {
        for (const request of await cache.keys()) {
            if (!validUrlSet.has(getAudioCacheKey(request))) {
                await cache.delete(request);
            }
        }
    }

    for (const key of Object.keys(storedHashes)) {
        if (!validIdSet.has(key)) {
            delete storedHashes[key];
            hashesChanged = true;
        }
    }
    return hashesChanged;
}

function isEntryUpToDate(
    id: string,
    lookup: Set<string>,
    storedHashes: Record<string, string>,
    packIndex: AudioPackIndex | null
): boolean {
    if (!isDriveIdCached(id, lookup)) {
        return false;
    }
    const indexEntry = packIndex?.files[id];
    if (indexEntry && storedHashes[id] !== indexEntry[2]) {
        return false;
    }
    return true;
}

export async function getOfflineAudioStatus(
    driveIds: Array<string | undefined | null>
): Promise<{ cached: number; total: number }> {
    const validIds = filterValidDriveIds(driveIds);
    if (typeof window === 'undefined' || !('caches' in window) || validIds.length === 0) {
        return { cached: 0, total: validIds.length };
    }
    try {
        const cache = await caches.open(APP_CONFIG.AUDIO_CACHE_NAME);
        const lookup = await getCachedAudioLookup(cache);
        let cached = 0;
        for (const id of validIds) {
            if (isDriveIdCached(id, lookup)) {
                cached++;
            }
        }
        return { cached, total: validIds.length };
    } catch {
        return { cached: 0, total: validIds.length };
    }
}

export async function hasOfflineAudioUpdates(
    driveIds: Array<string | undefined | null>,
    prefetchedPackIndex?: AudioPackIndex | null
): Promise<{ needsSync: boolean; cached: number; total: number }> {
    const validIds = filterValidDriveIds(driveIds);
    const total = validIds.length;
    if (typeof window === 'undefined' || !('caches' in window) || total === 0) {
        return { needsSync: false, cached: 0, total };
    }
    try {
        const cache = await caches.open(APP_CONFIG.AUDIO_CACHE_NAME);
        const lookup = await getCachedAudioLookup(cache);
        const storedHashes = getStorageItemByKey<Record<string, string>>(STORAGE_KEYS.AUDIO_PACK_HASHES, {});
        const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
        const packIndex = prefetchedPackIndex !== undefined
            ? prefetchedPackIndex
            : (isOnline ? await fetchAudioPackIndex() : null);
        let upToDate = 0;
        for (const id of validIds) {
            if (isEntryUpToDate(id, lookup, storedHashes, packIndex)) {
                upToDate++;
            }
        }
        return {
            needsSync: upToDate < total,
            cached: upToDate,
            total
        };
    } catch {
        return { needsSync: false, cached: 0, total };
    }
}

function notifyProgress(loaded: number, total: number, percent: number): void {
    activeProgressListeners.forEach(listener => listener(loaded, total, percent));
}

function createThrottledProgressEmitter(): (loaded: number, total: number, percent: number, force?: boolean) => void {
    let lastReportedPercent = -1;
    return (loaded: number, total: number, percent: number, force: boolean = false) => {
        const flooredPercent = Math.max(0, Math.min(100, Math.floor(percent)));
        if (!force && flooredPercent === lastReportedPercent) {
            return;
        }
        lastReportedPercent = flooredPercent;
        notifyProgress(loaded, total, flooredPercent);
    };
}

async function fetchIndividualAudioIds(
    ids: string[],
    cache: Cache,
    storedHashes: Record<string, string>,
    packIndex: AudioPackIndex | null,
    baseLoaded: number,
    total: number,
    emitProgress: (loaded: number, total: number, percent: number, force?: boolean) => void
): Promise<{ added: number; quotaExceeded: boolean }> {
    if (ids.length === 0) return { added: 0, quotaExceeded: false };
    let cursor = 0;
    let loaded = baseLoaded;
    let added = 0;
    let aborted = false;
    let quotaExceeded = false;
    const abortController = new AbortController();
    const concurrency = 4;

    async function worker(): Promise<void> {
        while (!aborted && cursor < ids.length) {
            const id = ids[cursor++];
            const url = getAudioUrl(id);
            if (!url) continue;
            try {
                const res = await fetch(url, { cache: 'no-store', signal: abortController.signal });
                if (aborted) break;
                if (res.ok && res.status !== 206 && res.type !== 'opaque') {
                    await cache.put(url, res.clone());
                    const entry = packIndex?.files[id];
                    if (entry) {
                        storedHashes[id] = entry[2];
                    }
                    added++;
                    loaded++;
                    emitProgress(loaded, total, (loaded / total) * 100, loaded >= total);
                }
            } catch (err) {
                if (isQuotaExceededError(err)) {
                    quotaExceeded = true;
                    aborted = true;
                    cursor = ids.length;
                    abortController.abort();
                    break;
                }
            }
        }
    }

    const workers = Array.from({ length: Math.min(concurrency, ids.length) }, () => worker());
    await Promise.all(workers);
    return { added, quotaExceeded };
}

async function executeOfflineAudioDownload(
    validIds: string[],
    prefetchedPackIndex?: AudioPackIndex | null
): Promise<{ cached: number; total: number }> {
    const total = validIds.length;
    const validIdSet = new Set(validIds);
    const emitProgress = createThrottledProgressEmitter();
    const cache = await caches.open(APP_CONFIG.AUDIO_CACHE_NAME);
    const lookup = await getCachedAudioLookup(cache);
    const storedHashes = getStorageItemByKey<Record<string, string>>(STORAGE_KEYS.AUDIO_PACK_HASHES, {});
    const packIndex = prefetchedPackIndex !== undefined ? prefetchedPackIndex : await fetchAudioPackIndex();

    let upToDateCount = 0;
    const needsDownload: string[] = [];
    for (const id of validIds) {
        if (isEntryUpToDate(id, lookup, storedHashes, packIndex)) {
            upToDateCount++;
        } else {
            needsDownload.push(id);
        }
    }

    if (needsDownload.length === 0) {
        const pruned = await pruneObsoleteAudioCache(cache, validIdSet, storedHashes);
        if (pruned) {
            setStorageItemByKey(STORAGE_KEYS.AUDIO_PACK_HASHES, storedHashes);
        }
        emitProgress(total, total, 100, true);
        return { cached: total, total };
    }

    let cached = upToDateCount;
    const packableIds = packIndex
        ? needsDownload.filter(id => Boolean(packIndex.files[id]))
        : [];
    const packedIds = new Set<string>();
    let quotaExceeded = false;
    let allowPackDownload = Boolean(packIndex && packableIds.length >= PACK_DOWNLOAD_THRESHOLD);
    if (allowPackDownload && packIndex) {
        let missingPackBytes = 0;
        for (let i = 0; i < packableIds.length; i += 1) {
            const entry = packIndex.files[packableIds[i]];
            if (Array.isArray(entry) && Number.isFinite(entry[1]) && entry[1] > 0) {
                missingPackBytes += entry[1];
            }
        }
        // Only check storage needed for clips not yet cached; if preflight rejects pack,
        // fall through to incremental individual clip downloads rather than aborting completely.
        const requiredBytes = missingPackBytes > 0 ? missingPackBytes : packIndex.totalBytes;
        allowPackDownload = await hasSufficientStorageQuota(requiredBytes);
    }
    if (allowPackDownload && packIndex && packableIds.length >= PACK_DOWNLOAD_THRESHOLD) {
        try {
            const packRes = await fetch(AUDIO_PACK_BIN_URL, { cache: 'no-store' });
            if (packRes.ok) {
                let packBuffer: ArrayBuffer | null = await readResponseBytes(packRes, packIndex.totalBytes, (fraction) => {
                    emitProgress(upToDateCount, total, fraction * 60);
                });

                let packCursor = 0;
                let aborted = false;

                const putWorker = async (): Promise<void> => {
                    while (!aborted && packBuffer && packCursor < packableIds.length) {
                        const id = packableIds[packCursor++];
                        const entry = packIndex.files[id];
                        if (!Array.isArray(entry)) continue;
                        const [offset, len, hash] = entry;
                        if (Number.isSafeInteger(offset) && Number.isSafeInteger(len) &&
                            offset >= 0 && len > 0 && offset + len <= packBuffer.byteLength) {
                            const slice = packBuffer.slice(offset, offset + len);
                            const response = new Response(slice, {
                                status: 200,
                                headers: {
                                    'Content-Type': 'audio/webm',
                                    'Content-Length': String(len)
                                }
                            });
                            try {
                                await cache.put(getAudioUrl(id), response);
                            } catch (err) {
                                aborted = true;
                                packCursor = packableIds.length;
                                if (isQuotaExceededError(err)) {
                                    quotaExceeded = true;
                                    break;
                                }
                                throw err;
                            }
                            storedHashes[id] = hash;
                            packedIds.add(id);
                            cached++;
                            const writeFraction = packedIds.size / packableIds.length;
                            emitProgress(cached, total, 60 + writeFraction * 35);
                        }
                    }
                };

                const putWorkers = Array.from(
                    { length: Math.min(PACK_CACHE_WRITE_CONCURRENCY, packableIds.length) },
                    () => putWorker()
                );
                await Promise.allSettled(putWorkers);
                // Release pack ArrayBuffer promptly before any fallback individual fetches
                packBuffer = null;
            }
        } catch (err) {
            if (isQuotaExceededError(err)) {
                quotaExceeded = true;
            }
        }
    }

    if (!quotaExceeded && cached < total) {
        const individualResult = await fetchIndividualAudioIds(
            needsDownload.filter(id => !packedIds.has(id)),
            cache,
            storedHashes,
            packIndex,
            cached,
            total,
            emitProgress
        );
        cached += individualResult.added;
    }

    if (cached >= total) {
        emitProgress(total, total, 100);
        await pruneObsoleteAudioCache(cache, validIdSet, storedHashes);
    }
    setStorageItemByKey(STORAGE_KEYS.AUDIO_PACK_HASHES, storedHashes);
    return { cached, total };
}

export async function downloadOfflineAudio(
    driveIds: Array<string | undefined | null>,
    onProgress?: (loaded: number, total: number, percent: number) => void,
    prefetchedPackIndex?: AudioPackIndex | null
): Promise<{ cached: number; total: number }> {
    const validIds = filterValidDriveIds(driveIds);
    const total = validIds.length;
    if (typeof window === 'undefined' || !('caches' in window) || total === 0) {
        return { cached: 0, total };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return getOfflineAudioStatus(validIds);
    }

    if (onProgress) {
        activeProgressListeners.add(onProgress);
    }

    if (!activeAudioSync) {
        activeAudioSync = executeOfflineAudioDownload(validIds, prefetchedPackIndex).finally(() => {
            activeAudioSync = null;
        });
    }

    try {
        return await activeAudioSync;
    } finally {
        if (onProgress) {
            activeProgressListeners.delete(onProgress);
        }
    }
}
