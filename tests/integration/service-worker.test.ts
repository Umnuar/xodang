import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fetchSheetValues, clearSheetsCache } from '@/services/sheets.service';
import { APP_CONFIG } from '@/shared/constants/config';

function rangeCoversCodePoint(unicodeRangeValue: string, codePoint: number): boolean {
    const tokens = unicodeRangeValue.split(',').map((t) => t.trim());
    for (const token of tokens) {
        const match = token.match(/^U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?$/);
        if (!match) continue;
        const start = Number.parseInt(match[1], 16);
        const end = match[2] ? Number.parseInt(match[2], 16) : start;
        if (codePoint >= start && codePoint <= end) {
            return true;
        }
    }
    return false;
}

describe('PWA Service Worker & Cache Preservation Tests (Rule 8 Compliance)', () => {
    beforeEach(() => {
        if (!window.localStorage || typeof window.localStorage.clear !== 'function') {
            const store = new Map<string, string>();
            const mockStorage = {
                getItem: (k: string) => store.get(k) ?? null,
                setItem: (k: string, v: string) => store.set(k, String(v)),
                removeItem: (k: string) => store.delete(k),
                clear: () => store.clear(),
                get length() { return store.size; },
                key: (i: number) => Array.from(store.keys())[i] ?? null
            };
            Object.defineProperty(window, 'localStorage', {
                value: mockStorage,
                configurable: true,
                writable: true
            });
        }
        window.localStorage.clear();
        clearSheetsCache(true);
    });

    it('RULE 8: Eviction logic deletes legacy version caches but preserves tudien-audio cache', async () => {
        const CURRENT_CACHE = APP_CONFIG.APP_CACHE_NAME;
        const AUDIO_CACHE = 'tudien-audio';
        const PRESERVED_CACHES = new Set([CURRENT_CACHE, AUDIO_CACHE]);

        const allCaches = [
            'tudien-10.0.3',
            'tudien-9.1.0',
            'tudien-audio',
            CURRENT_CACHE,
            'random-temp-cache'
        ];

        const deletedCaches: string[] = [];
        const keptCaches: string[] = [];

        for (const cacheName of allCaches) {
            if (!PRESERVED_CACHES.has(cacheName)) {
                deletedCaches.push(cacheName);
            } else {
                keptCaches.push(cacheName);
            }
        }

        expect(deletedCaches).toContain('tudien-10.0.3');
        expect(deletedCaches).toContain('tudien-9.1.0');
        expect(deletedCaches).toContain('random-temp-cache');

        expect(keptCaches).toContain('tudien-audio');
        expect(keptCaches).toContain(CURRENT_CACHE);
        expect(deletedCaches).not.toContain('tudien-audio');
    });

    it('keeps APP_CONFIG.APP_CACHE_NAME synchronized with service-worker CACHE_NAME and verifies all precache assets exist', () => {
        const swSource = fs.readFileSync(path.resolve(__dirname, '../../src/service-worker.ts'), 'utf-8');
        const cacheMatch = swSource.match(/const CACHE_NAME\s*=\s*'([^']+)'/);
        expect(cacheMatch?.[1]).toBe(APP_CONFIG.APP_CACHE_NAME);

        const precacheMatch = swSource.match(/const STATIC_PRECACHE\s*=\s*\[([\s\S]*?)\];/);
        expect(precacheMatch).not.toBeNull();
        const urls = Array.from(precacheMatch![1].matchAll(/'([^']+)'/g)).map(m => m[1]);
        expect(urls.length).toBeGreaterThan(5);

        expect(urls).toContain('./theme-init.js');
        expect(urls).toContain('./fonts/be-vietnam-pro/be-vietnam-pro.css');
        for (const weight of ['400', '500', '600', '700']) {
            expect(urls).toContain(`./fonts/be-vietnam-pro/be-vietnam-pro-${weight}.woff2`);
        }

        urls.forEach((entry) => {
            if (entry === './') return;
            const rel = entry.replace(/^\.\//, '');
            const inPublic = fs.existsSync(path.resolve(__dirname, '../../public', rel));
            const inRoot = fs.existsSync(path.resolve(__dirname, '../..', rel));
            expect(inPublic || inRoot, `Missing precache file for ${entry}`).toBe(true);
        });

        expect(swSource).toContain("'/audio-pack.bin'");
        expect(swSource).toContain("'/audio-pack.index.json'");
        expect(swSource).toContain("const STT_RUNTIME_CACHE_NAME = 'tudien-stt-runtime';");
        expect(swSource).toContain("const TRANSFORMERS_CACHE_NAME = 'transformers-cache';");
        expect(swSource).toContain('TRANSFORMERS_CACHE_NAME');
        expect(swSource).toContain("url.origin === 'https://cdn.jsdelivr.net'");
    });

    it('self-hosts Be Vietnam Pro weights 400..700 with U+0306 unicode-range and removes legacy jakarta fonts', () => {
        const jakartaDir = path.resolve(__dirname, '../../public/fonts/jakarta');
        expect(fs.existsSync(jakartaDir)).toBe(false);

        const fontCssPath = path.resolve(__dirname, '../../public/fonts/be-vietnam-pro/be-vietnam-pro.css');
        const fontCss = fs.readFileSync(fontCssPath, 'utf-8');
        expect(fontCss).not.toContain('url(/fonts/');
        expect(fontCss).not.toContain('cyrillic-ext');

        const faceBlocks = fontCss.match(/@font-face\s*\{[\s\S]*?\}/g) || [];
        expect(faceBlocks.length).toBe(4);

        const weights = new Set<string>();
        for (const block of faceBlocks) {
            const weightMatch = block.match(/font-weight:\s*(\d+)/);
            const srcMatch = block.match(/src:\s*url\(\.\/(be-vietnam-pro-\d+\.woff2)\)/);
            const rangeMatch = block.match(/unicode-range:\s*([^;]+);/);

            expect(weightMatch).not.toBeNull();
            expect(srcMatch).not.toBeNull();
            expect(rangeMatch).not.toBeNull();

            weights.add(weightMatch![1]);
            expect(srcMatch![1]).toBe(`be-vietnam-pro-${weightMatch![1]}.woff2`);
            expect(
                fs.existsSync(path.resolve(__dirname, '../../public/fonts/be-vietnam-pro', srcMatch![1]))
            ).toBe(true);
            expect(rangeCoversCodePoint(rangeMatch![1], 0x0306)).toBe(true);
        }

        expect(weights).toEqual(new Set(['400', '500', '600', '700']));

        const baseCss = fs.readFileSync(path.resolve(__dirname, '../../src/styles/base.css'), 'utf-8');
        expect(baseCss).not.toContain('/fonts/jakarta/');
        const tokensCss = fs.readFileSync(path.resolve(__dirname, '../../src/styles/tokens.css'), 'utf-8');
        expect(tokensCss).toContain('Be Vietnam Pro');
    });

    it('deduplicates concurrent sheet fetches and serves persisted offline dictionary entries (>20) across reloads', async () => {
        const largeRows = Array.from({ length: 35 }, (_, idx) => [`Từ ${idx}`, `Ethnic ${idx}`, '', '', '', '']);
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ values: largeRows })
        });
        vi.stubGlobal('fetch', fetchMock);

        const [resA, resB] = await Promise.all([
            fetchSheetValues({ apiKey: 'test-key', range: 'Tu_Dien!A2:F' }),
            fetchSheetValues({ apiKey: 'test-key', range: 'Tu_Dien!A2:F' })
        ]);

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(resA.length).toBe(35);
        expect(resB.length).toBe(35);

        clearSheetsCache(false);
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network offline')));

        const offlineRows = await fetchSheetValues({ apiKey: 'test-key', range: 'Tu_Dien!A2:F' });
        expect(offlineRows.length).toBe(35);
        expect(offlineRows[0][0]).toBe('Từ 0');

        vi.unstubAllGlobals();
    });

    it('preserves transformers-cache and external caches on activate, bypasses cache on no-store audio, wraps SWR with waitUntil, prunes stale ?v= JSON, and times out stalled network-first', async () => {
        const listeners = new Map<string, (event: any) => void>();
        const cacheStores = new Map<string, Map<string, Response>>();

        const makeCacheFacade = (name: string) => {
            if (!cacheStores.has(name)) {
                cacheStores.set(name, new Map());
            }
            const map = cacheStores.get(name)!;
            return {
                match: vi.fn(async (req: Request | string) => {
                    const key = typeof req === 'string' ? req : req.url;
                    return map.get(key);
                }),
                put: vi.fn(async (req: Request | string, res: Response) => {
                    const key = typeof req === 'string' ? req : req.url;
                    map.set(key, res);
                }),
                keys: vi.fn(async () => Array.from(map.keys()).map((url) => ({ url }))),
                delete: vi.fn(async (req: Request | string) => {
                    const key = typeof req === 'string' ? req : req.url;
                    return map.delete(key);
                }),
                add: vi.fn(async () => {})
            };
        };

        const facades = new Map<string, ReturnType<typeof makeCacheFacade>>();
        const getFacade = (name: string) => {
            if (!facades.has(name)) {
                facades.set(name, makeCacheFacade(name));
            }
            return facades.get(name)!;
        };

        cacheStores.set('tudien-modular-v10.0.4', new Map());
        cacheStores.set('tudien-10.0.3', new Map());
        cacheStores.set(APP_CONFIG.APP_CACHE_NAME, new Map());
        cacheStores.set('tudien-audio', new Map());
        cacheStores.set('tudien-stt-runtime', new Map());
        cacheStores.set('transformers-cache', new Map());
        cacheStores.set('third-party-cache', new Map());

        const deletedCacheNames: string[] = [];
        vi.stubGlobal('caches', {
            open: vi.fn(async (name: string) => getFacade(name)),
            keys: vi.fn(async () => Array.from(cacheStores.keys())),
            delete: vi.fn(async (name: string) => {
                deletedCacheNames.push(name);
                return cacheStores.delete(name);
            }),
            match: vi.fn(async (req: Request | string) => {
                const key = typeof req === 'string' ? req : req.url;
                for (const map of cacheStores.values()) {
                    if (map.has(key)) return map.get(key);
                }
                return undefined;
            })
        });

        const origAddEventListener = globalThis.addEventListener;
        const origSkipWaiting = (globalThis as Record<string, unknown>).skipWaiting;
        const origClients = (globalThis as Record<string, unknown>).clients;

        (globalThis as Record<string, unknown>).addEventListener = (type: string, cb: (event: any) => void) => {
            listeners.set(type, cb);
        };
        (globalThis as Record<string, unknown>).skipWaiting = vi.fn(async () => {});
        (globalThis as Record<string, unknown>).clients = { claim: vi.fn(async () => {}) };

        try {
            vi.resetModules();
            await import('@/service-worker');

            const activateHandler = listeners.get('activate')!;
            const activatePromises: Promise<unknown>[] = [];
            activateHandler({
                waitUntil: (p: Promise<unknown>) => activatePromises.push(p)
            });
            await Promise.all(activatePromises);

            expect(deletedCacheNames).toContain('tudien-modular-v10.0.4');
            expect(deletedCacheNames).toContain('tudien-10.0.3');
            expect(deletedCacheNames).not.toContain(APP_CONFIG.APP_CACHE_NAME);
            expect(deletedCacheNames).not.toContain('tudien-audio');
            expect(deletedCacheNames).not.toContain('tudien-stt-runtime');
            expect(deletedCacheNames).not.toContain('transformers-cache');
            expect(deletedCacheNames).not.toContain('third-party-cache');

            const fetchHandler = listeners.get('fetch')!;

            const audioCache = getFacade('tudien-audio');
            audioCache.put.mockClear();
            audioCache.match.mockClear();
            const origin = window.location.origin;
            const noStoreAudioUrl = `${origin}/audio/test-no-store.webm`;
            cacheStores.get('tudien-audio')!.set(noStoreAudioUrl, new Response('cached-audio', { status: 200 }));

            const fetchMock = vi.fn(async () => new Response('fresh-audio', { status: 200 }));
            vi.stubGlobal('fetch', fetchMock);

            let noStoreResponsePromise: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: noStoreAudioUrl,
                    cache: 'no-store',
                    mode: 'cors'
                },
                waitUntil: () => {},
                respondWith: (p: Promise<Response> | Response) => {
                    noStoreResponsePromise = p;
                }
            });
            const noStoreRes = await noStoreResponsePromise!;
            expect(await noStoreRes.text()).toBe('fresh-audio');
            expect(audioCache.match).not.toHaveBeenCalled();
            expect(audioCache.put).not.toHaveBeenCalled();

            const oldVersionUrl = `${origin}/data/words.json?v=oldhash`;
            const newVersionUrl = `${origin}/data/words.json?v=newhash`;
            cacheStores.get(APP_CONFIG.APP_CACHE_NAME)!.set(oldVersionUrl, new Response('["old"]', { status: 200 }));

            vi.stubGlobal('fetch', vi.fn(async () => new Response('["new"]', { status: 200 })));
            const versionWaitUntil: Promise<unknown>[] = [];
            let versionResp: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: newVersionUrl,
                    cache: 'default',
                    mode: 'cors'
                },
                waitUntil: (p: Promise<unknown>) => versionWaitUntil.push(p),
                respondWith: (p: Promise<Response> | Response) => {
                    versionResp = p;
                }
            });
            await versionResp;
            await Promise.all(versionWaitUntil);
            expect(cacheStores.get(APP_CONFIG.APP_CACHE_NAME)!.has(newVersionUrl)).toBe(true);
            expect(cacheStores.get(APP_CONFIG.APP_CACHE_NAME)!.has(oldVersionUrl)).toBe(false);

            const swrAssetUrl = `${origin}/assets/app.js`;
            cacheStores.get(APP_CONFIG.APP_CACHE_NAME)!.set(swrAssetUrl, new Response('old-js', { status: 200 }));
            vi.stubGlobal('fetch', vi.fn(async () => new Response('new-js', { status: 200 })));
            const swrWaitUntil: Promise<unknown>[] = [];
            let swrResp: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: swrAssetUrl,
                    cache: 'default',
                    mode: 'cors'
                },
                waitUntil: (p: Promise<unknown>) => swrWaitUntil.push(p),
                respondWith: (p: Promise<Response> | Response) => {
                    swrResp = p;
                }
            });
            expect(swrWaitUntil.length).toBeGreaterThan(0);
            const immediateSwrRes = await swrResp!;
            expect(await immediateSwrRes.text()).toBe('old-js');
            await Promise.all(swrWaitUntil);
            expect(await cacheStores.get(APP_CONFIG.APP_CACHE_NAME)!.get(swrAssetUrl)!.text()).toBe('new-js');

            vi.useFakeTimers();
            const manifestUrl = `${origin}/data/dict-manifest.json`;
            cacheStores.get(APP_CONFIG.APP_CACHE_NAME)!.set(manifestUrl, new Response('{"version":1}', { status: 200 }));
            vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
            let timeoutResp: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: manifestUrl,
                    cache: 'default',
                    mode: 'cors'
                },
                waitUntil: () => {},
                respondWith: (p: Promise<Response> | Response) => {
                    timeoutResp = p;
                }
            });
            await vi.advanceTimersByTimeAsync(3600);
            const fallbackManifestRes = await timeoutResp!;
            expect(await fallbackManifestRes.text()).toBe('{"version":1}');
            vi.useRealTimers();

            // Supabase Storage audio URL caching + 206 Partial Content Range slicing + If-Range + opaque guard
            const supaAudioUrl = 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/word_1.m4a';
            const audioBytes = new Uint8Array([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
            audioCache.put.mockClear();
            vi.stubGlobal('fetch', vi.fn(async () => new Response(audioBytes, {
                status: 200,
                headers: { 'Content-Type': 'audio/mp4', ETag: '"v1-audio"' }
            })));

            const audioWaitUntil: Promise<unknown>[] = [];
            let fullAudioResp: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: supaAudioUrl,
                    destination: 'audio',
                    cache: 'default',
                    mode: 'cors',
                    headers: new Headers()
                },
                waitUntil: (p: Promise<unknown>) => audioWaitUntil.push(p),
                respondWith: (p: Promise<Response> | Response) => {
                    fullAudioResp = p;
                }
            });
            const firstAudio = await fullAudioResp!;
            expect(firstAudio.status).toBe(200);
            await Promise.all(audioWaitUntil);
            expect(cacheStores.get('tudien-audio-runtime')!.has(supaAudioUrl)).toBe(true);

            // Range request against cached Supabase audio with matching If-Range returns 206 Partial Content slice
            let rangeResp: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: supaAudioUrl,
                    destination: 'audio',
                    cache: 'default',
                    mode: 'cors',
                    headers: new Headers({ Range: 'bytes=2-5', 'If-Range': '"v1-audio"' })
                },
                waitUntil: () => {},
                respondWith: (p: Promise<Response> | Response) => {
                    rangeResp = p;
                }
            });
            const partialAudio = await rangeResp!;
            expect(partialAudio.status).toBe(206);
            expect(partialAudio.headers.get('Content-Range')).toBe('bytes 2-5/10');
            expect(partialAudio.headers.get('Accept-Ranges')).toBe('bytes');
            expect(Array.from(new Uint8Array(await partialAudio.arrayBuffer()))).toEqual([12, 13, 14, 15]);

            // Mismatched If-Range forwards to network instead of returning stale 206 slice
            const freshBytes = new Uint8Array([99, 98, 97]);
            const ifRangeFetch = vi.fn(async () => new Response(freshBytes, {
                status: 200,
                headers: { 'Content-Type': 'audio/mp4', ETag: '"v2-audio"' }
            }));
            vi.stubGlobal('fetch', ifRangeFetch);
            const ifRangeWaitUntil: Promise<unknown>[] = [];
            let ifRangeResp: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: supaAudioUrl,
                    destination: 'audio',
                    cache: 'default',
                    mode: 'cors',
                    headers: new Headers({ Range: 'bytes=2-5', 'If-Range': '"v2-audio"' })
                },
                waitUntil: (p: Promise<unknown>) => ifRangeWaitUntil.push(p),
                respondWith: (p: Promise<Response> | Response) => {
                    ifRangeResp = p;
                }
            });
            const revalidatedAudio = await ifRangeResp!;
            expect(ifRangeFetch).toHaveBeenCalledTimes(1);
            expect(revalidatedAudio.status).toBe(200);
            await Promise.all(ifRangeWaitUntil);

            // Uncached Range request passes straight through to network and does NOT cache 206 or opaque responses
            const uncachedSupaUrl = 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/stream_only.webm';
            const opaqueMockResponse = {
                ok: true,
                status: 200,
                type: 'opaque',
                clone: () => opaqueMockResponse
            } as unknown as Response;
            const opaqueNetFetch = vi.fn(async () => opaqueMockResponse);
            vi.stubGlobal('fetch', opaqueNetFetch);
            const streamWaitUntil: Promise<unknown>[] = [];
            let streamResp: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: uncachedSupaUrl,
                    destination: 'audio',
                    cache: 'default',
                    mode: 'no-cors',
                    headers: new Headers()
                },
                waitUntil: (p: Promise<unknown>) => streamWaitUntil.push(p),
                respondWith: (p: Promise<Response> | Response) => {
                    streamResp = p;
                }
            });
            const streamed = await streamResp!;
            expect(streamed.type).toBe('opaque');
            expect(opaqueNetFetch).toHaveBeenCalledTimes(1);
            await Promise.all(streamWaitUntil);
            expect(cacheStores.get('tudien-audio-runtime')!.has(uncachedSupaUrl)).toBe(false);

            // Runtime audio cache LRU cap evicts oldest runtime entries once count exceeds 400
            // WITHOUT touching explicit offline pack downloads in `tudien-audio`.
            const offlineAudioMap = cacheStores.get('tudien-audio')!;
            offlineAudioMap.clear();
            for (let i = 0; i < 450; i += 1) {
                offlineAudioMap.set(`${origin}/audio/offline_pack_${i}.webm`, new Response('pack', { status: 200 }));
            }
            const runtimeAudioMap = cacheStores.get('tudien-audio-runtime')!;
            runtimeAudioMap.clear();
            for (let i = 0; i < 405; i += 1) {
                runtimeAudioMap.set(`${origin}/audio/lru_${i}.webm`, new Response('x', { status: 200 }));
            }
            const lruUrl = `${origin}/audio/lru_new.webm`;
            vi.stubGlobal('fetch', vi.fn(async () => new Response('fresh', { status: 200 })));
            const lruWaitUntil: Promise<unknown>[] = [];
            let lruResp: Promise<Response> | Response | undefined;
            fetchHandler({
                request: {
                    method: 'GET',
                    url: lruUrl,
                    destination: 'audio',
                    cache: 'default',
                    mode: 'cors',
                    headers: new Headers()
                },
                waitUntil: (p: Promise<unknown>) => lruWaitUntil.push(p),
                respondWith: (p: Promise<Response> | Response) => {
                    lruResp = p;
                }
            });
            await lruResp!;
            await Promise.all(lruWaitUntil);
            expect(runtimeAudioMap.size).toBeLessThanOrEqual(400);
            expect(runtimeAudioMap.has(lruUrl)).toBe(true);
            expect(runtimeAudioMap.has(`${origin}/audio/lru_0.webm`)).toBe(false);
            // Explicit offline pack clips in tudien-audio remain 100% intact!
            expect(offlineAudioMap.size).toBe(450);
        } finally {
            (globalThis as Record<string, unknown>).addEventListener = origAddEventListener;
            (globalThis as Record<string, unknown>).skipWaiting = origSkipWaiting;
            (globalThis as Record<string, unknown>).clients = origClients;
            vi.useRealTimers();
            vi.unstubAllGlobals();
        }
    });
});
