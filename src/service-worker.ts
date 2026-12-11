const CACHE_NAME = 'tudien-modular-v10.0.5';
const AUDIO_CACHE_NAME = 'tudien-audio';
const RUNTIME_AUDIO_CACHE_NAME = 'tudien-audio-runtime';
const STT_RUNTIME_CACHE_NAME = 'tudien-stt-runtime';
const TRANSFORMERS_CACHE_NAME = 'transformers-cache';
const OFFLINE_URL = './offline.html';
const NETWORK_FIRST_TIMEOUT_MS = 3500;
const MAX_RUNTIME_AUDIO_CACHE_ENTRIES = 400;

// Populated at production build time by vite.config.ts with hashed shell JS/CSS assets
// so the app shell opens reliably offline after a single online visit.
const CORE_SHELL_ASSETS: string[] = ['__VITE_CORE_SHELL_PRECACHE__'].filter(
    (entry) => entry !== '__VITE_CORE_SHELL_PRECACHE__'
);

const STATIC_PRECACHE = [
    './',
    './index.html',
    './games.html',
    './offline.html',
    './manifest.json',
    './theme-init.js',
    './icons/icon-192x192.png',
    './fonts/be-vietnam-pro/be-vietnam-pro.css',
    './fonts/be-vietnam-pro/be-vietnam-pro-400.woff2',
    './fonts/be-vietnam-pro/be-vietnam-pro-500.woff2',
    './fonts/be-vietnam-pro/be-vietnam-pro-600.woff2',
    './fonts/be-vietnam-pro/be-vietnam-pro-700.woff2'
];

const CRITICAL_SHELL_URLS = new Set<string>([
    './',
    './index.html',
    './offline.html',
    './offline.js',
    './manifest.json',
    './theme-init.js'
]);

interface ExtendableEvent extends Event {
    waitUntil(fn: Promise<unknown>): void;
}

interface FetchEvent extends ExtendableEvent {
    request: Request;
    respondWith(response: Promise<Response> | Response): void;
}

interface SWClients {
    claim(): Promise<void>;
}

const sw = globalThis as unknown as {
    skipWaiting(): Promise<void>;
    clients: SWClients;
    location: Location;
    addEventListener(type: string, listener: (event: any) => void): void;
};

function isManagedAppCache(cacheName: string): boolean {
    return cacheName.startsWith('tudien-modular-') || /^tudien-\d/.test(cacheName);
}

function fetchWithDeadline(request: Request, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    return new Promise<Response>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
            controller.abort();
            reject(new Error('Service worker network timeout'));
        }, timeoutMs);

        fetch(request, { signal: controller.signal }).then(
            (response) => {
                clearTimeout(timeoutId);
                resolve(response);
            },
            (error) => {
                clearTimeout(timeoutId);
                reject(error);
            }
        );
    });
}

let versionedJsonWrite = Promise.resolve();

function putAndCleanupVersionedJson(
    request: Request,
    response: Response,
    requestUrl: URL
): Promise<void> {
    const dashboardData = requestUrl.pathname.includes('/data/dashboard/');
    if (!requestUrl.searchParams.has('v') && !dashboardData) {
        return caches.open(CACHE_NAME).then((cache) => cache.put(request, response));
    }

    versionedJsonWrite = versionedJsonWrite.then(async () => {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response);
        const existingKeys = await cache.keys();
        const deletions: Promise<boolean>[] = [];
        for (const existingReq of existingKeys) {
            const existingUrl = new URL(existingReq.url);
            if (
                existingUrl.origin === requestUrl.origin &&
                existingUrl.pathname === requestUrl.pathname &&
                existingUrl.href !== requestUrl.href &&
                (dashboardData || existingUrl.searchParams.has('v'))
            ) {
                deletions.push(cache.delete(existingReq));
            }
        }
        await Promise.all(deletions);
    }).catch(() => {});
    return versionedJsonWrite;
}

sw.addEventListener('install', (event: ExtendableEvent) => {
    sw.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            const critical = [
                ...STATIC_PRECACHE.filter((url) => CRITICAL_SHELL_URLS.has(url)),
                ...CORE_SHELL_ASSETS
            ];
            const optional = STATIC_PRECACHE.filter((url) => !CRITICAL_SHELL_URLS.has(url));
            await Promise.all(critical.map((url) => cache.add(url)));
            await Promise.allSettled(optional.map((url) => cache.add(url)));
        })
    );
});

sw.addEventListener('activate', (event: ExtendableEvent) => {
    const PRESERVED_CACHES = new Set([
        CACHE_NAME,
        AUDIO_CACHE_NAME,
        RUNTIME_AUDIO_CACHE_NAME,
        STT_RUNTIME_CACHE_NAME,
        TRANSFORMERS_CACHE_NAME
    ]);

    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.map((key) => {
                    if (!PRESERVED_CACHES.has(key) && isManagedAppCache(key)) {
                        return caches.delete(key);
                    }
                    return Promise.resolve(true);
                })
            );
        }).then(() => sw.clients.claim())
    );
});

const AUDIO_EXT_REGEX = /\.(?:webm|m4a|mp3|wav|ogg|flac)$/i;

function isAudioAssetRequest(request: Request, url: URL): boolean {
    return (
        request.destination === 'audio' ||
        url.pathname.includes('/audio/') ||
        url.pathname.includes('/storage/v1/object/public/contributions-audio/') ||
        AUDIO_EXT_REGEX.test(url.pathname)
    );
}

function matchesIfRange(cached: Response, ifRangeHeader: string): boolean {
    const validator = ifRangeHeader.trim();
    if (!validator) return true;
    const etag = cached.headers?.get?.('etag')?.trim() || '';
    if (validator.startsWith('"') || validator.startsWith('W/"')) {
        return Boolean(etag) && etag === validator;
    }
    const lastModified = cached.headers?.get?.('last-modified')?.trim() || '';
    return Boolean(lastModified) && lastModified === validator;
}

async function buildRangeResponse(fullResponse: Response, rangeHeader: string): Promise<Response> {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match || (!match[1] && !match[2])) {
        return fullResponse;
    }

    const buffer = await fullResponse.clone().arrayBuffer();
    const total = buffer.byteLength;
    if (total === 0) {
        return new Response(null, {
            status: 416,
            statusText: 'Range Not Satisfiable',
            headers: { 'Content-Range': 'bytes */0' }
        });
    }

    let start: number;
    let end: number;
    if (!match[1]) {
        const suffixLen = Number.parseInt(match[2], 10);
        if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
            return new Response(null, {
                status: 416,
                statusText: 'Range Not Satisfiable',
                headers: { 'Content-Range': `bytes */${total}` }
            });
        }
        start = Math.max(0, total - suffixLen);
        end = total - 1;
    } else {
        start = Number.parseInt(match[1], 10);
        end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1;
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
        return new Response(null, {
            status: 416,
            statusText: 'Range Not Satisfiable',
            headers: { 'Content-Range': `bytes */${total}` }
        });
    }

    const slice = buffer.slice(start, end + 1);
    const headers = new Headers();
    const contentType = fullResponse.headers?.get?.('content-type') || 'audio/webm';
    headers.set('Content-Type', contentType);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
    headers.set('Content-Length', String(slice.byteLength));
    return new Response(slice, {
        status: 206,
        statusText: 'Partial Content',
        headers
    });
}

async function putAudioWithLruCap(audioCache: Cache, key: string, response: Response): Promise<void> {
    try {
        await audioCache.put(key, response);
        if (typeof audioCache.keys === 'function' && typeof audioCache.delete === 'function') {
            const keys = await audioCache.keys();
            const excess = keys.length - MAX_RUNTIME_AUDIO_CACHE_ENTRIES;
            if (excess > 0) {
                await Promise.all(keys.slice(0, excess).map((req) => audioCache.delete(req)));
            }
        }
    } catch {
        // Ignore QuotaExceededError or transient CacheStorage failures
    }
}

sw.addEventListener('fetch', (event: FetchEvent) => {
    if (event.request.method !== 'GET') return;

    const url = new URL(event.request.url);
    if (url.pathname.endsWith('/audio-pack.bin') || url.pathname.endsWith('/audio-pack.index.json')) return;
    if (event.request.cache === 'no-store') {
        event.respondWith(fetch(event.request));
        return;
    }

    if (
        url.origin === 'https://cdn.jsdelivr.net' &&
        (url.pathname.includes('transformers') || url.pathname.includes('onnxruntime-web'))
    ) {
        event.respondWith(
            caches.open(STT_RUNTIME_CACHE_NAME).then(async (sttCache) => {
                const cached = await sttCache.match(event.request);
                if (cached) return cached;

                try {
                    const response = await fetch(event.request);
                    if (response.ok) {
                        event.waitUntil(sttCache.put(event.request, response.clone()));
                    }
                    return response;
                } catch {
                    return new Response('', { status: 503, statusText: 'STT Runtime Offline Unavailable' });
                }
            })
        );
        return;
    }

    if (
        url.pathname.endsWith('/dict-manifest.json') ||
        (url.pathname.includes('/data/') && url.pathname.endsWith('.json'))
    ) {
        event.respondWith(
            fetchWithDeadline(event.request, NETWORK_FIRST_TIMEOUT_MS)
                .then((response) => {
                    if (response && response.ok && url.origin === sw.location.origin) {
                        const copy = response.clone();
                        event.waitUntil(putAndCleanupVersionedJson(event.request, copy, url));
                    }
                    return response;
                })
                .catch(() =>
                    caches.match(event.request).then(
                        (cached) =>
                            cached ||
                            new Response(JSON.stringify({ error: 'Offline' }), {
                                status: 503,
                                headers: { 'Content-Type': 'application/json' }
                            })
                    )
                )
        );
        return;
    }

    if (isAudioAssetRequest(event.request, url)) {
        const rangeHeader = event.request.headers?.get?.('range') || '';
        const ifRangeHeader = event.request.headers?.get?.('if-range') || '';
        event.respondWith(
            Promise.all([
                caches.open(AUDIO_CACHE_NAME),
                caches.open(RUNTIME_AUDIO_CACHE_NAME)
            ]).then(async ([offlineAudioCache, runtimeAudioCache]) => {
                const offlineCached = await offlineAudioCache.match(event.request.url);
                const cached = offlineCached || (await runtimeAudioCache.match(event.request.url));
                if (cached) {
                    if (rangeHeader && cached.type !== 'opaque') {
                        if (!ifRangeHeader || matchesIfRange(cached, ifRangeHeader)) {
                            return buildRangeResponse(cached, rangeHeader);
                        }
                        // If-Range validator mismatch: revalidate from network first, fallback to full cached 200 offline
                        try {
                            const fresh = await fetch(event.request);
                            if (fresh.ok && fresh.status !== 206 && fresh.type !== 'opaque') {
                                if (offlineCached) {
                                    // Preserve explicit offline pack entries without runtime LRU eviction
                                    event.waitUntil(offlineAudioCache.put(event.request.url, fresh.clone()).catch(() => {}));
                                } else {
                                    event.waitUntil(putAudioWithLruCap(runtimeAudioCache, event.request.url, fresh.clone()));
                                }
                            }
                            return fresh;
                        } catch {
                            return cached;
                        }
                    }
                    return cached;
                }

                try {
                    const response = await fetch(event.request);
                    if (
                        !rangeHeader &&
                        response.ok &&
                        response.status !== 206 &&
                        response.type !== 'opaque'
                    ) {
                        event.waitUntil(putAudioWithLruCap(runtimeAudioCache, event.request.url, response.clone()));
                    }
                    return response;
                } catch {
                    return new Response('', { status: 404, statusText: 'Audio Offline Unavailable' });
                }
            })
        );
        return;
    }

    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetchWithDeadline(event.request, NETWORK_FIRST_TIMEOUT_MS)
                .then((networkResponse) => {
                    if (networkResponse.ok) {
                        const copy = networkResponse.clone();
                        event.waitUntil(
                            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy))
                        );
                    }
                    return networkResponse;
                })
                .catch(async () => {
                    const cachedPage = await caches.match(event.request);
                    if (cachedPage) return cachedPage;

                    const offlinePage = await caches.match(OFFLINE_URL);
                    if (offlinePage) return offlinePage;

                    return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
                })
        );
        return;
    }

    if (url.origin === sw.location.origin) {
        const networkResponse = fetch(event.request).catch(() => undefined);
        event.waitUntil(
            networkResponse.then(async (networkResponse) => {
                if (networkResponse?.ok && networkResponse.status !== 206) {
                    const copy = networkResponse.clone();
                    const cache = await caches.open(CACHE_NAME);
                    await cache.put(event.request, copy);
                }
            }).catch(() => {})
        );

        event.respondWith(
            caches.match(event.request).then(async (cachedResponse) => {
                const response = cachedResponse || (await networkResponse);
                return response || new Response('', { status: 404 });
            })
        );
    }
});

export {};
