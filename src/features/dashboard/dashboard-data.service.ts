import { APP_CONFIG } from '../../shared/constants/config';
import type {
    SupabaseDictionaryPageResult
} from '@/services/supabase.service';
import type {
    DashboardDatasetName,
    DashboardOverviewData,
    DashboardP0QaData,
    KwicRow,
    P0Item,
    TuDienRow
} from './dashboard-types';

const LARGE_DATASET_MIN_TIMEOUT_MS = 20000;

const CARON_TO_BREVE_MAP: Record<string, string> = {
    ě: 'ĕ',
    ǒ: 'ŏ',
    ǎ: 'ă',
    ǐ: 'ĭ',
    ǔ: 'ŭ',
    Ě: 'Ĕ',
    Ǒ: 'Ŏ',
    Ǎ: 'Ă',
    Ǐ: 'Ĭ',
    Ǔ: 'Ŭ'
};

const CARON_CHAR_PATTERN = /[ěǒǎǐǔĚǑǍǏǓ]/g;
const HAS_CARON_PATTERN = /[ěǒǎǐǔĚǑǍǏǓ\u030C]/;
const ELLIPSIS_PATTERN = /\.\.\.|\u2026/;

let cacheEpoch = 0;
const dataCache = new Map<DashboardDatasetName, unknown>();
const inflightCache = new Map<DashboardDatasetName, Promise<unknown>>();
const cloudDictionaryPageCache = new Map<string, SupabaseDictionaryPageResult>();
let p0OnlyCache: P0Item[] | null = null;
let p0OnlyInflight: Promise<P0Item[]> | null = null;

export function invalidateCloudDictionaryCache(): void {
    cloudDictionaryPageCache.clear();
}

export function getCachedCloudDictionaryPage(cacheKey: string): SupabaseDictionaryPageResult | null {
    return cloudDictionaryPageCache.get(cacheKey) ?? null;
}

export function setCachedCloudDictionaryPage(
    cacheKey: string,
    result: SupabaseDictionaryPageResult
): void {
    if (cloudDictionaryPageCache.size >= 40) {
        const oldestKey = cloudDictionaryPageCache.keys().next().value;
        if (oldestKey !== undefined) {
            cloudDictionaryPageCache.delete(oldestKey);
        }
    }
    cloudDictionaryPageCache.set(cacheKey, result);
}

export function updateCachedCloudDictionaryRowAudio(
    sbId: number | undefined,
    nextAudioUrl: string
): void {
    if (!sbId) return;
    const cleanUrl = (nextAudioUrl || '').trim();
    for (const page of cloudDictionaryPageCache.values()) {
        for (const row of page.rows) {
            if (row.id === sbId) {
                row.audio_url = cleanUrl;
            }
        }
    }
}

export function getCachedKwicData(): KwicRow[] | null {
    return (dataCache.get('kwic') as KwicRow[] | undefined) ?? null;
}

export function getCachedP0QaData(): DashboardP0QaData | null {
    return (dataCache.get('p0-qa') as DashboardP0QaData | undefined) ?? null;
}

export function clearDashboardDataCache(): void {
    cacheEpoch += 1;
    dataCache.clear();
    inflightCache.clear();
    cloudDictionaryPageCache.clear();
    p0OnlyCache = null;
    p0OnlyInflight = null;
}

export function normalizeOrthography(text: string): string {
    if (!text) {
        return '';
    }
    return text
        .normalize('NFC')
        .replace(CARON_CHAR_PATTERN, (char) => CARON_TO_BREVE_MAP[char] ?? char)
        .normalize('NFC');
}

export function inspectOrthography(text: string): {
    hasEllipsis: boolean;
    hasCaron: boolean;
    isUncombined: boolean;
} {
    if (!text) {
        return {
            hasEllipsis: false,
            hasCaron: false,
            isUncombined: false
        };
    }
    return {
        hasEllipsis: ELLIPSIS_PATTERN.test(text),
        hasCaron: HAS_CARON_PATTERN.test(text),
        isUncombined: text !== text.normalize('NFC')
    };
}

export function paginateList<T>(
    items: T[],
    page: number,
    pageSize: number
): {
    page: number;
    totalPages: number;
    totalItems: number;
    pageSize: number;
    items: T[];
} {
    const safePageSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : 1;
    const totalItems = items.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
    const requestedPage = Number.isFinite(page) ? Math.floor(page) : 1;
    const safePage = Math.min(Math.max(1, requestedPage), totalPages);
    const startIndex = (safePage - 1) * safePageSize;

    return {
        page: safePage,
        totalPages,
        totalItems,
        pageSize: safePageSize,
        items: items.slice(startIndex, startIndex + safePageSize)
    };
}

function loadDataset<T>(
    dataset: DashboardDatasetName,
    timeoutMs: number,
    friendlyLabel: string
): Promise<T> {
    if (dataCache.has(dataset)) {
        return Promise.resolve(dataCache.get(dataset) as T);
    }

    const existingInflight = inflightCache.get(dataset);
    if (existingInflight) {
        return existingInflight as Promise<T>;
    }

    const requestEpoch = cacheEpoch;
    const url = `${APP_CONFIG.DATA_BASE_URL}/dashboard/${dataset}.json`;

    const runLoad = async (): Promise<T> => {
        let timedOut = false;
        const controller = new AbortController();
        const timerId = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs);

        try {
            const response = await fetch(url, {
                method: 'GET',
                signal: controller.signal
            });
            if (!response.ok) {
                throw new Error(`Không thể tải dữ liệu ${friendlyLabel}. Vui lòng thử lại sau.`);
            }
            const data = (await response.json()) as T;
            if (requestEpoch === cacheEpoch) {
                dataCache.set(dataset, data);
            }
            return data;
        } catch (error) {
            if (timedOut) {
                throw new Error(`Tải dữ liệu ${friendlyLabel} mất quá nhiều thời gian. Vui lòng thử lại.`);
            }
            if (error instanceof Error && error.message.startsWith('Không thể tải dữ liệu ')) {
                throw error;
            }
            throw new Error(`Không thể tải dữ liệu ${friendlyLabel}. Vui lòng kiểm tra kết nối và thử lại.`);
        } finally {
            clearTimeout(timerId);
        }
    };

    const pending = runLoad();
    inflightCache.set(dataset, pending);
    return pending.finally(() => {
        if (inflightCache.get(dataset) === pending) {
            inflightCache.delete(dataset);
        }
    });
}

export function loadOverviewData(): Promise<DashboardOverviewData> {
    return loadDataset<DashboardOverviewData>(
        'overview',
        APP_CONFIG.REQUEST_TIMEOUT_MS,
        'tổng quan hệ thống'
    );
}

export function loadP0QaData(): Promise<DashboardP0QaData> {
    return loadDataset<DashboardP0QaData>(
        'p0-qa',
        APP_CONFIG.REQUEST_TIMEOUT_MS,
        'danh sách cần sửa gấp'
    );
}

export function loadP0OnlyData(): Promise<P0Item[]> {
    if (p0OnlyCache) {
        return Promise.resolve(p0OnlyCache);
    }
    const cachedFull = dataCache.get('p0-qa') as DashboardP0QaData | undefined;
    if (cachedFull && Array.isArray(cachedFull.p0)) {
        p0OnlyCache = cachedFull.p0;
        return Promise.resolve(p0OnlyCache);
    }
    if (p0OnlyInflight) {
        return p0OnlyInflight;
    }

    const requestEpoch = cacheEpoch;
    const url = `${APP_CONFIG.DATA_BASE_URL}/dashboard/p0-only.json`;

    const run = async (): Promise<P0Item[]> => {
        const controller = new AbortController();
        const timerId = setTimeout(() => controller.abort(), APP_CONFIG.REQUEST_TIMEOUT_MS);
        try {
            const response = await fetch(url, {
                method: 'GET',
                signal: controller.signal
            });
            if (response.ok) {
                const parsed = (await response.json()) as P0Item[] | { p0?: P0Item[] };
                const items = Array.isArray(parsed)
                    ? parsed
                    : Array.isArray(parsed?.p0)
                      ? parsed.p0
                      : null;
                if (items) {
                    if (requestEpoch === cacheEpoch) {
                        p0OnlyCache = items;
                    }
                    return items;
                }
            }
        } catch {
            // Fall through to full p0-qa.json bundle when lightweight p0-only.json is absent.
        } finally {
            clearTimeout(timerId);
        }

        const full = await loadP0QaData();
        const items = Array.isArray(full?.p0) ? full.p0 : [];
        if (requestEpoch === cacheEpoch) {
            p0OnlyCache = items;
        }
        return items;
    };

    const pending = run();
    p0OnlyInflight = pending;
    return pending.finally(() => {
        if (p0OnlyInflight === pending) {
            p0OnlyInflight = null;
        }
    });
}

export function loadKwicData(): Promise<KwicRow[]> {
    return loadDataset<KwicRow[]>(
        'kwic',
        Math.max(APP_CONFIG.REQUEST_TIMEOUT_MS, LARGE_DATASET_MIN_TIMEOUT_MS),
        'từ mới báo VOV4'
    );
}

export function loadTuDienData(): Promise<TuDienRow[]> {
    return loadDataset<TuDienRow[]>(
        'tudien',
        Math.max(APP_CONFIG.REQUEST_TIMEOUT_MS, LARGE_DATASET_MIN_TIMEOUT_MS),
        'từ điển chính'
    );
}
