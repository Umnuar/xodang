import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    getAudioUrl,
    filterValidDriveIds,
    fetchAudioPackIndex,
    getOfflineAudioStatus,
    hasOfflineAudioUpdates,
    downloadOfflineAudio,
    shouldAutoDownloadOfflineAudio,
    sanitizeFilename,
    sendContribution
} from '@/services/offline-sync.service';
import { isValidAudioFile, MAX_AUDIO_FILE_SIZE } from '@/features/contribute/contribute';
import { APP_CONFIG } from '@/shared/constants/config';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import * as sheetsService from '@/services/sheets.service';
import * as supabaseService from '@/services/supabase.service';
import * as dictionaryStore from '@/services/dictionary-store.service';

describe('Audio & Filename Utility Tests', () => {
    beforeEach(() => {
        if (!window.localStorage || typeof window.localStorage.clear !== 'function') {
            const store = new Map<string, string>();
            Object.defineProperty(window, 'localStorage', {
                value: {
                    getItem: (k: string) => store.get(k) ?? null,
                    setItem: (k: string, v: string) => store.set(k, String(v)),
                    removeItem: (k: string) => store.delete(k),
                    clear: () => store.clear(),
                    get length() { return store.size; },
                    key: (i: number) => Array.from(store.keys())[i] ?? null
                },
                configurable: true,
                writable: true
            });
        }
        window.localStorage.clear();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('constructs correct webm audio URLs and filters invalid driveIds', () => {
        expect(getAudioUrl('1a2b3c')).toBe('./audio/1a2b3c.webm');
        expect(getAudioUrl('  abc_123  ')).toBe('./audio/abc_123.webm');
        expect(getAudioUrl('')).toBe('');
        expect(getAudioUrl('null')).toBe('');
        expect(getAudioUrl('undefined')).toBe('');

        expect(filterValidDriveIds(['a', 'null', 'undefined', '  ', 'a', 'b'])).toEqual(['a', 'b']);
    });

    it('checks offline audio cache status in O(1) using a single cache.keys() call', async () => {
        const keysMock = vi.fn().mockResolvedValue([
            { url: new URL('./audio/id1.webm', window.location.href).href },
            { url: './audio/id3.webm' }
        ]);
        const matchMock = vi.fn();

        vi.stubGlobal('caches', {
            open: vi.fn().mockResolvedValue({
                keys: keysMock,
                match: matchMock
            })
        });

        const status = await getOfflineAudioStatus(['id1', 'id2', 'id3', 'null', '']);
        expect(keysMock).toHaveBeenCalledTimes(1);
        expect(matchMock).not.toHaveBeenCalled();
        expect(status).toEqual({ cached: 2, total: 3 });
    });

    it('sanitizes Vietnamese filename to ASCII-safe string', () => {
        expect(sanitizeFilename('Tiếng Xơ Đăng')).toBe('tieng_xo_dang');
        expect(sanitizeFilename('Đóng góp từ vựng mới!')).toBe('dong_gop_tu_vung_moi_');
        expect(sanitizeFilename('Bơ rơ ha')).toBe('bo_ro_ha');
    });

    it('validates audio files correctly and rejects malicious/oversized uploads (CODE-07)', () => {
        const validFile = { name: 'sample.mp3', size: 1024 * 1024, type: 'audio/mpeg' };
        expect(isValidAudioFile(validFile)).toEqual({ valid: true });

        const validWebm = { name: 'voice.webm', size: 500 * 1024, type: 'audio/webm' };
        expect(isValidAudioFile(validWebm)).toEqual({ valid: true });

        const hugeFile = { name: 'huge_song.wav', size: MAX_AUDIO_FILE_SIZE + 1, type: 'audio/wav' };
        const hugeResult = isValidAudioFile(hugeFile);
        expect(hugeResult.valid).toBe(false);
        expect(hugeResult.reason).toContain('vượt quá 10MB');

        const evilScript = { name: 'exploit.sh', size: 100, type: 'application/x-sh' };
        expect(isValidAudioFile(evilScript).valid).toBe(false);

        const evilHtml = { name: 'payload.html', size: 200, type: 'text/html' };
        expect(isValidAudioFile(evilHtml).valid).toBe(false);

        const evilExe = { name: 'trojan.exe', size: 5000, type: '' };
        expect(isValidAudioFile(evilExe).valid).toBe(false);
    });

    it('sends multipart FormData to Rust contribute API and surfaces HTTP errors', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            status: 202,
            json: async () => ({
                success: true,
                message: 'Đã nhận đóng góp và đang đồng bộ sang Google Sheet.'
            })
        });
        vi.stubGlobal('fetch', fetchMock);

        const blob = new Blob([new Uint8Array([0x1A, 0x45, 0xDF, 0xA3])], { type: 'audio/webm' });
        const result = await sendContribution({
            type: 'vocab',
            vietnamese: 'Nhà',
            xodang: 'Hnam',
            name: 'Nhà',
            blob,
            endpointUrl: 'https://contribute.example.com/api/contributions'
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://contribute.example.com/api/contributions');
        expect(init.method).toBe('POST');
        expect(init.mode).toBeUndefined();
        expect(init.body).toBeInstanceOf(FormData);
        const bodyForm = init.body as FormData;
        expect(bodyForm.get('type')).toBe('vocab');
        expect(bodyForm.get('vietnamese')).toBe('Nhà');
        expect(bodyForm.get('xodang')).toBe('Hnam');
        expect(bodyForm.get('audio')).toBeTruthy();
        expect(result.message).toContain('Google Sheet');

        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 415,
            json: async () => ({
                success: false,
                message: 'Định dạng file âm thanh không hợp lệ hoặc sai magic bytes.'
            })
        }));

        await expect(sendContribution({
            type: 'voice',
            readingContent: 'Đak',
            blob,
            endpointUrl: 'https://contribute.example.com/api/contributions'
        })).rejects.toThrow('magic bytes');
    });

    it('requires a readable acknowledgment from legacy Apps Script endpoints', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(new Response('<html>Error</html>'))
            .mockResolvedValueOnce(new Response('{"ok":true}'));
        vi.stubGlobal('fetch', fetchMock);

        const blob = new Blob(['test-audio'], { type: 'audio/webm' });
        const submission = {
            type: 'voice' as const,
            readingContent: 'Test',
            blob,
            endpointUrl: 'https://script.google.com/macros/s/test/exec'
        };
        await expect(sendContribution(submission)).rejects.toThrow('chưa xác nhận');
        await expect(sendContribution(submission)).resolves.toMatchObject({ success: true });

        expect(fetchMock).toHaveBeenCalledTimes(2);
        const [, init] = fetchMock.mock.calls[0];
        expect(init.mode).toBeUndefined();
        expect(init.headers['Content-Type']).toBe('text/plain;charset=utf-8');
        const payload = JSON.parse(init.body as string);
        expect(payload.readingContent).toBe('Test');
        expect(typeof payload.audioData).toBe('string');
        expect(payload.audioData.length).toBeGreaterThan(0);
    });

    it('downloads binary audio-pack.bin in 1 request when missing >= 30 audio files', async () => {
        const ids = Array.from({ length: 35 }, (_, idx) => `word_${idx}`);
        const chunks = ids.map((id, idx) => new Uint8Array([0x1A, 0x45, idx & 0xff, id.length]));
        const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
        const packed = new Uint8Array(totalBytes);
        const files: Record<string, [number, number, string]> = {};
        let offset = 0;
        ids.forEach((id, idx) => {
            packed.set(chunks[idx], offset);
            files[id] = [offset, chunks[idx].byteLength, `hash_${idx}`];
            offset += chunks[idx].byteLength;
        });

        const storedResponses = new Map<string, Response>();
        const putMock = vi.fn().mockImplementation(async (key: string, res: Response) => {
            storedResponses.set(key, res);
        });
        vi.stubGlobal('caches', {
            open: vi.fn().mockResolvedValue({
                keys: vi.fn().mockResolvedValue([]),
                put: putMock,
                delete: vi.fn().mockResolvedValue(true)
            })
        });

        const fetchMock = vi.fn().mockImplementation(async (url: string) => {
            if (url === './audio-pack.index.json') {
                return {
                    ok: true,
                    json: async () => ({ version: 'v1', totalBytes, count: ids.length, files })
                };
            }
            if (url === './audio-pack.bin') {
                return {
                    ok: true,
                    headers: { get: () => String(totalBytes) },
                    arrayBuffer: async () => packed.buffer.slice(0)
                };
            }
            throw new Error(`Unexpected individual fetch: ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const progressEvents: number[] = [];
        const result = await downloadOfflineAudio(ids, (_loaded, _total, percent) => {
            progressEvents.push(percent);
        });

        expect(result).toEqual({ cached: 35, total: 35 });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(putMock).toHaveBeenCalledTimes(35);
        const firstSlice = new Uint8Array(await storedResponses.get('./audio/word_0.webm')!.arrayBuffer());
        expect(Array.from(firstSlice)).toEqual(Array.from(chunks[0]));
        const savedHashes = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.AUDIO_PACK_HASHES) || '{}');
        expect(savedHashes.word_34).toBe('hash_34');
        expect(progressEvents[progressEvents.length - 1]).toBe(100);
    });

    it('downloads only delta files when < 30 items missing or hash-changed and prunes obsolete keys', async () => {
        const upToDateIds = Array.from({ length: 34 }, (_, idx) => `keep_${idx}`);
        const staleId = 'stale_1';
        const brandNewId = 'new_1';
        const allIds = [...upToDateIds, staleId, brandNewId];

        const initialHashes: Record<string, string> = {};
        const files: Record<string, [number, number, string]> = {};
        upToDateIds.forEach((id, idx) => {
            initialHashes[id] = `h_${idx}`;
            files[id] = [idx * 4, 4, `h_${idx}`];
        });
        initialHashes[staleId] = 'old_hash';
        files[staleId] = [1000, 4, 'new_hash'];
        files[brandNewId] = [1004, 4, 'brand_new_hash'];
        window.localStorage.setItem(STORAGE_KEYS.AUDIO_PACK_HASHES, JSON.stringify(initialHashes));

        const cachedReqs = [
            ...upToDateIds.map(id => ({ url: `./audio/${id}.webm` })),
            { url: `./audio/${staleId}.webm` },
            { url: './audio/removed_old.webm' }
        ];
        const deleteMock = vi.fn().mockResolvedValue(true);
        const putMock = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('caches', {
            open: vi.fn().mockResolvedValue({
                keys: vi.fn().mockResolvedValue(cachedReqs),
                put: putMock,
                delete: deleteMock
            })
        });

        const fetchMock = vi.fn().mockImplementation(async (url: string) => {
            if (url === './audio-pack.index.json') {
                return {
                    ok: true,
                    json: async () => ({ version: 'v2', totalBytes: 1008, count: allIds.length, files })
                };
            }
            if (url === `./audio/${staleId}.webm` || url === `./audio/${brandNewId}.webm`) {
                return {
                    ok: true,
                    clone: () => ({ ok: true })
                };
            }
            throw new Error(`Unexpected fetch URL: ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const updateCheck = await hasOfflineAudioUpdates(allIds);
        expect(updateCheck).toEqual({ needsSync: true, cached: 34, total: 36 });

        const result = await downloadOfflineAudio(allIds);
        expect(result).toEqual({ cached: 36, total: 36 });
        expect(fetchMock).toHaveBeenCalledTimes(4);
        expect(fetchMock.mock.calls.some(c => c[0] === './audio-pack.bin')).toBe(false);
        expect(putMock).toHaveBeenCalledTimes(2);
        expect(deleteMock).toHaveBeenCalledWith({ url: './audio/removed_old.webm' });
        const savedHashes = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.AUDIO_PACK_HASHES) || '{}');
        expect(savedHashes[staleId]).toBe('new_hash');
        expect(savedHashes[brandNewId]).toBe('brand_new_hash');
    });

    it('falls back cleanly to individual fetches when audio-pack.index.json is unavailable', async () => {
        const putMock = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('caches', {
            open: vi.fn().mockResolvedValue({
                keys: vi.fn().mockResolvedValue([]),
                put: putMock,
                delete: vi.fn().mockResolvedValue(true)
            })
        });

        const fetchMock = vi.fn().mockImplementation(async (url: string) => {
            if (url === './audio-pack.index.json') {
                return { ok: false, status: 404 };
            }
            return { ok: true, clone: () => ({ ok: true }) };
        });
        vi.stubGlobal('fetch', fetchMock);

        const result = await downloadOfflineAudio(['a1', 'a2']);
        expect(result).toEqual({ cached: 2, total: 2 });
        expect(putMock).toHaveBeenCalledTimes(2);
    });

    it('gates auto-download based on CacheStorage support, online status, and network conditions', () => {
        vi.stubGlobal('caches', {});
        Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
        Object.defineProperty(navigator, 'connection', {
            value: { saveData: false, effectiveType: '4g' },
            configurable: true
        });
        expect(shouldAutoDownloadOfflineAudio()).toBe(true);

        Object.defineProperty(navigator, 'connection', {
            value: { saveData: true, effectiveType: '4g' },
            configurable: true
        });
        expect(shouldAutoDownloadOfflineAudio()).toBe(false);

        Object.defineProperty(navigator, 'connection', {
            value: { saveData: false, effectiveType: '2g' },
            configurable: true
        });
        expect(shouldAutoDownloadOfflineAudio()).toBe(false);

        Object.defineProperty(navigator, 'connection', {
            value: { saveData: false, effectiveType: '4g' },
            configurable: true
        });
        Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
        expect(shouldAutoDownloadOfflineAudio()).toBe(false);
    });

    it('preserves full Supabase audio URLs across cache check and prune while removing obsolete entries', async () => {
        const originalSupabaseUrl = APP_CONFIG.SUPABASE_URL;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://proj.supabase.co';
        try {
            const supabaseUrl = 'https://proj.supabase.co/storage/v1/object/public/contributions-audio/word_cloud.webm?v=new';
            const obsoleteSupabaseUrl = 'https://proj.supabase.co/storage/v1/object/public/contributions-audio/word_cloud.webm?v=old';
            const storedMap = new Map<string, Response>([
                [obsoleteSupabaseUrl, new Response('old', { status: 200 })]
            ]);

            const deleteMock = vi.fn(async (req: Request | { url: string } | string) => {
                const url = typeof req === 'string' ? req : req.url;
                return storedMap.delete(url);
            });
            const putMock = vi.fn(async (url: string, res: Response) => {
                storedMap.set(url, res);
            });
            vi.stubGlobal('caches', {
                open: vi.fn().mockResolvedValue({
                    keys: vi.fn(async () => Array.from(storedMap.keys()).map((url) => ({ url }))),
                    put: putMock,
                    delete: deleteMock
                })
            });

            Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
            vi.stubGlobal('fetch', vi.fn(async (url: string) => {
                if (url === './audio-pack.index.json') {
                    return { ok: false, status: 404 };
                }
                if (url === supabaseUrl) {
                    return {
                        ok: true,
                        clone: () => new Response('cloud-audio', { status: 200 })
                    };
                }
                throw new Error(`Unexpected fetch: ${url}`);
            }));

            const result = await downloadOfflineAudio([supabaseUrl]);
            expect(result).toEqual({ cached: 1, total: 1 });
            expect(storedMap.has(supabaseUrl)).toBe(true);
            expect(storedMap.has(obsoleteSupabaseUrl)).toBe(false);

            const status = await getOfflineAudioStatus([supabaseUrl]);
            expect(status).toEqual({ cached: 1, total: 1 });
        } finally {
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalSupabaseUrl;
        }
    });

    it('aborts pack workers cleanly on QuotaExceededError without falling back to an individual request storm', async () => {
        const ids = Array.from({ length: 35 }, (_, idx) => `quota_${idx}`);
        const totalBytes = ids.length * 4;
        const packed = new Uint8Array(totalBytes);
        const files: Record<string, [number, number, string]> = {};
        ids.forEach((id, idx) => {
            files[id] = [idx * 4, 4, `qh_${idx}`];
        });

        let putCalls = 0;
        const putMock = vi.fn(async () => {
            putCalls++;
            if (putCalls >= 2) {
                throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
            }
        });
        vi.stubGlobal('caches', {
            open: vi.fn().mockResolvedValue({
                keys: vi.fn().mockResolvedValue([]),
                put: putMock,
                delete: vi.fn().mockResolvedValue(true)
            })
        });

        Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
        const fetchMock = vi.fn(async (url: string) => {
            if (url === './audio-pack.index.json') {
                return {
                    ok: true,
                    json: async () => ({ version: 'v1', totalBytes, count: ids.length, files })
                };
            }
            if (url === './audio-pack.bin') {
                return {
                    ok: true,
                    headers: { get: () => String(totalBytes) },
                    arrayBuffer: async () => packed.buffer.slice(0)
                };
            }
            throw new Error(`Individual fallback storm triggered for ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const result = await downloadOfflineAudio(ids);
        expect(result.cached).toBeLessThan(ids.length);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(putCalls).toBeLessThan(ids.length);
    });

    it('reuses prefetchedPackIndex across update check and download without fetching audio-pack.index.json twice', async () => {
        const ids = ['reuse_1', 'reuse_2'];
        const files: Record<string, [number, number, string]> = {
            reuse_1: [0, 4, 'h1'],
            reuse_2: [4, 4, 'h2']
        };

        const putMock = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('caches', {
            open: vi.fn().mockResolvedValue({
                keys: vi.fn().mockResolvedValue([]),
                put: putMock,
                delete: vi.fn().mockResolvedValue(true)
            })
        });

        Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
        const fetchMock = vi.fn(async (url: string) => {
            if (url === './audio-pack.index.json') {
                return {
                    ok: true,
                    json: async () => ({ version: 'v1', totalBytes: 8, count: 2, files })
                };
            }
            return { ok: true, clone: () => ({ ok: true }) };
        });
        vi.stubGlobal('fetch', fetchMock);

        const packIndex = await fetchAudioPackIndex();
        const check = await hasOfflineAudioUpdates(ids, packIndex);
        expect(check).toEqual({ needsSync: true, cached: 0, total: 2 });

        const dl = await downloadOfflineAudio(ids, undefined, packIndex);
        expect(dl).toEqual({ cached: 2, total: 2 });

        const indexFetchCount = fetchMock.mock.calls.filter((call) => call[0] === './audio-pack.index.json').length;
        expect(indexFetchCount).toBe(1);
    });

    it('downloads large sets of external audio URLs on explicit request', async () => {
        const originalSupabaseUrl = APP_CONFIG.SUPABASE_URL;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://example.supabase.co';
        try {
            const urls = Array.from(
                { length: 35 },
                (_, index) => `https://example.supabase.co/storage/v1/object/public/contributions-audio/${index}.webm`
            );
            const put = vi.fn().mockResolvedValue(undefined);
            vi.stubGlobal('caches', {
                open: vi.fn().mockResolvedValue({ keys: vi.fn().mockResolvedValue([]), put })
            });
            Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
            const fetchAudio = vi.fn(async () => new Response('audio'));
            vi.stubGlobal('fetch', fetchAudio);

            expect(await downloadOfflineAudio(urls, undefined, null)).toEqual({ cached: 35, total: 35 });
            expect(fetchAudio).toHaveBeenCalledTimes(35);
            expect(put).toHaveBeenCalledTimes(35);
        } finally {
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalSupabaseUrl;
        }
    });

    it('accepts Supabase Storage audio URLs even when SUPABASE_URL has a trailing slash and rejects traversal/untrusted origins', () => {
        const originalSupabaseUrl = APP_CONFIG.SUPABASE_URL;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://example.supabase.co///';
        try {
            const webmUrl = 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/word_1.webm';
            const m4aUrl = 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/word_2.m4a';
            expect(getAudioUrl(webmUrl)).toBe(webmUrl);
            expect(getAudioUrl(m4aUrl)).toBe(m4aUrl);
            expect(getAudioUrl('https://evil.example.com/storage/v1/object/public/contributions-audio/uploads/x.webm')).toBe('');
            expect(getAudioUrl('https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/%2e%2e%2fsecret.webm')).toBe('');
            expect(getAudioUrl('javascript:alert(1)')).toBe('');
        } finally {
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalSupabaseUrl;
        }
    });

    it('applies 600-row Supabase audio deltas incrementally when signature is stable and falls back on mid-page mutation, ambiguous duplicates, rename drift, >=5000 rows, or delta errors', async () => {
        sheetsService.clearSheetsCache(false);
        // Prevent background static manifest check from hitting localhost:3000 in jsdom
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => null })));

        const storedEntries = Array.from({ length: 700 }, (_, i) => ({
            viet: `Từ ${i}`,
            ethnic: `Eth ${i}`,
            kind: 'word' as const
        }));

        vi.spyOn(supabaseService, 'isSupabaseConfigured').mockReturnValue(true);
        vi.spyOn(dictionaryStore, 'readStoredChunk').mockResolvedValue(null);
        const writeCloudSpy = vi.spyOn(dictionaryStore, 'writeStoredCloudDictionary').mockResolvedValue(true);
        const readCloudSpy = vi.spyOn(dictionaryStore, 'readStoredCloudDictionary').mockResolvedValue({
            entries: storedEntries,
            signature: '700:700:2026-01-01T00:00:00.000Z',
            updatedAt: Date.now()
        });
        const sigSpy = vi.spyOn(supabaseService, 'fetchSupabaseDictionarySignature')
            .mockResolvedValue('700:700:2026-01-02T00:00:00.000Z');
        const makeRow = (
            id: number,
            source_index: number | null,
            viet: string,
            ethnic: string,
            audio_url: string
        ): supabaseService.SupabaseDictionaryRow => ({
            id,
            source_index,
            viet,
            ethnic,
            vov4_variant: '',
            dak_to_variant: '',
            entry_kind: 'word',
            pronunciation: '',
            audio_url,
            example_viet: '',
            example_ethnic: '',
            topic: '',
            status: 'published',
            is_hidden: false
        });
        const delta600 = Array.from({ length: 600 }, (_, i) =>
            makeRow(
                i + 1,
                i,
                `Từ ${i}`,
                `Eth ${i}`,
                `https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/${i}.webm`
            )
        );
        const deltaSpy = vi.spyOn(supabaseService, 'fetchSupabaseDictionaryEntriesSince')
            .mockResolvedValue(delta600);
        const fullSpy = vi.spyOn(supabaseService, 'fetchSupabaseDictionaryEntries')
            .mockResolvedValue([]);

        const updates: number[] = [];
        const unsub = sheetsService.onDictionaryUpdated((next) => {
            updates.push(next.filter((e) => Boolean(e.driveId)).length);
        });

        try {
            const initial = await sheetsService.fetchDictionaryData();
            expect(initial.length).toBe(700);
            await vi.waitFor(() => {
                expect(updates).toContain(600);
            });
            // Stable signature across pages allows incremental merge of 600 rows without full fetch
            expect(deltaSpy).toHaveBeenCalledTimes(1);
            expect(sigSpy).toHaveBeenCalledTimes(2);
            expect(fullSpy).not.toHaveBeenCalled();
            expect(writeCloudSpy).toHaveBeenLastCalledWith(
                expect.arrayContaining([expect.objectContaining({ viet: 'Từ 0', driveId: expect.stringContaining('0.webm') })]),
                '700:700:2026-01-02T00:00:00.000Z'
            );

            // Mid-pagination mutation (signature changes between pre-delta and post-delta checks) -> falls back to full sync!
            sheetsService.clearSheetsCache(false);
            readCloudSpy.mockResolvedValue({
                entries: storedEntries,
                signature: '700:700:2026-01-01T00:00:00.000Z',
                updatedAt: Date.now()
            });
            sigSpy
                .mockResolvedValueOnce('700:700:2026-01-02T01:00:00.000Z')
                .mockResolvedValueOnce('700:700:2026-01-02T01:00:05.000Z');
            deltaSpy.mockResolvedValueOnce(delta600);
            fullSpy.mockResolvedValueOnce(delta600.slice(0, 10));

            await sheetsService.fetchDictionaryData();
            await vi.waitFor(() => {
                expect(fullSpy).toHaveBeenCalledTimes(1);
            });

            // Ambiguous duplicate (viet, ethnic) key in existing corpus -> falls back to full sync instead of overwriting both!
            sheetsService.clearSheetsCache(false);
            const dupStored = [
                { viet: 'Đồng hồ', ethnic: 'Châu', exampleViet: 'Ex 1', kind: 'word' as const },
                { viet: 'Đồng hồ', ethnic: 'Châu', exampleViet: 'Ex 2', kind: 'word' as const }
            ];
            readCloudSpy.mockResolvedValue({
                entries: dupStored,
                signature: '2:2:2026-01-01T00:00:00.000Z',
                updatedAt: Date.now()
            });
            sigSpy.mockResolvedValueOnce('2:2:2026-01-02T02:00:00.000Z');
            deltaSpy.mockResolvedValueOnce([
                makeRow(1, 0, 'Đồng hồ', 'Châu', 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/c1.webm')
            ]);
            fullSpy.mockResolvedValueOnce([
                makeRow(1, 0, 'Đồng hồ', 'Châu', 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/c1.webm'),
                makeRow(2, 1, 'Đồng hồ', 'Châu', '')
            ]);

            await sheetsService.fetchDictionaryData();
            await vi.waitFor(() => {
                expect(fullSpy).toHaveBeenCalledTimes(2);
            });

            // Same-count rename drift (net delta mismatch) -> falls back to full sync and persists clean renamed corpus & signature
            sheetsService.clearSheetsCache(false);
            writeCloudSpy.mockClear();
            readCloudSpy.mockResolvedValue({
                entries: storedEntries,
                signature: '700:700:2026-01-01T00:00:00.000Z',
                updatedAt: Date.now()
            });
            sigSpy.mockResolvedValueOnce('700:700:2026-01-02T03:00:00.000Z');
            deltaSpy.mockResolvedValueOnce([
                makeRow(1, 0, 'Từ 0 (đã đổi tên)', 'Eth 0', 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/renamed.webm')
            ]);
            const fullAfterRename = Array.from({ length: 700 }, (_, i) =>
                makeRow(
                    i + 1,
                    i,
                    i === 0 ? 'Từ 0 (đã đổi tên)' : `Từ ${i}`,
                    `Eth ${i}`,
                    i === 0 ? 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/renamed.webm' : ''
                )
            );
            fullSpy.mockResolvedValueOnce(fullAfterRename);

            await sheetsService.fetchDictionaryData();
            await vi.waitFor(() => {
                expect(fullSpy).toHaveBeenCalledTimes(3);
                expect(writeCloudSpy).toHaveBeenCalledTimes(1);
            });
            const [persistedEntries, persistedSig] = writeCloudSpy.mock.calls[0];
            expect(persistedSig).toBe('700:700:2026-01-02T03:00:00.000Z');
            expect(persistedEntries.length).toBe(700);
            expect(persistedEntries.some((e) => e.viet === 'Từ 0 (đã đổi tên)')).toBe(true);
            expect(persistedEntries.some((e) => e.viet === 'Từ 0')).toBe(false);

            // Duplicate keys in applyIncrementalSupabaseDelta never create duplicate added rows
            const deduped = sheetsService.applyIncrementalSupabaseDelta(
                [{ viet: 'Nhà', ethnic: 'Hngêi', kind: 'word' }],
                [
                    makeRow(10, null, 'Mới', 'Nao', ''),
                    makeRow(
                        11,
                        null,
                        'Mới',
                        'Nao',
                        'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/nao.webm'
                    )
                ]
            );
            expect(deduped.length).toBe(2);
            expect(deduped[0].driveId).toContain('nao.webm');

            // Delta fetch error falls back cleanly to full sync without aborting
            sheetsService.clearSheetsCache(false);
            readCloudSpy.mockResolvedValue({
                entries: storedEntries,
                signature: '700:700:2026-01-01T00:00:00.000Z',
                updatedAt: Date.now()
            });
            sigSpy.mockResolvedValueOnce('700:700:2026-01-03T00:00:00.000Z');
            deltaSpy.mockRejectedValueOnce(new Error('delta timeout'));
            fullSpy.mockResolvedValueOnce(delta600.slice(0, 10));

            await sheetsService.fetchDictionaryData();
            await vi.waitFor(() => {
                expect(fullSpy).toHaveBeenCalledTimes(4);
            });

            // >= 5000 rows (truncated delta ceiling) also falls back cleanly to full sync
            sheetsService.clearSheetsCache(false);
            readCloudSpy.mockResolvedValue({
                entries: storedEntries,
                signature: '700:700:2026-01-01T00:00:00.000Z',
                updatedAt: Date.now()
            });
            sigSpy.mockResolvedValueOnce('700:700:2026-01-04T00:00:00.000Z');
            const hugeDelta = Array.from({ length: 5000 }, (_, i) => ({
                ...delta600[i % delta600.length],
                id: i + 1
            }));
            deltaSpy.mockResolvedValueOnce(hugeDelta);
            fullSpy.mockResolvedValueOnce(delta600.slice(0, 5));

            await sheetsService.fetchDictionaryData();
            await vi.waitFor(() => {
                expect(fullSpy).toHaveBeenCalledTimes(5);
            });
        } finally {
            unsub();
            sheetsService.clearSheetsCache(false);
        }
    });
});
