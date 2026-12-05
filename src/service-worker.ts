const CACHE_NAME = 'tudien-modular-v10.0.5';
const AUDIO_CACHE_NAME = 'tudien-audio';
const STT_RUNTIME_CACHE_NAME = 'tudien-stt-runtime';
const TRANSFORMERS_CACHE_NAME = 'transformers-cache';
const OFFLINE_URL = './offline.html';
const NETWORK_FIRST_TIMEOUT_MS = 3500;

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
        caches.open(CACHE_NAME).then((cache) =>
            Promise.allSettled(STATIC_PRECACHE.map((url) => cache.add(url)))
        )
    );
});

sw.addEventListener('activate', (event: ExtendableEvent) => {
    const PRESERVED_CACHES = new Set([
        CACHE_NAME,
        AUDIO_CACHE_NAME,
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

    if (event.request.destination === 'audio' || url.pathname.includes('/audio/') || url.pathname.endsWith('.webm')) {
        event.respondWith(
            caches.open(AUDIO_CACHE_NAME).then(async (audioCache) => {
                const cached = await audioCache.match(event.request);
                if (cached) return cached;

                try {
                    const response = await fetch(event.request);
                    if (response.ok && response.status !== 206) {
                        event.waitUntil(audioCache.put(event.request, response.clone()));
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
