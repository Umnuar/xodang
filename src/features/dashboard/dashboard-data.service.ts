import { APP_CONFIG } from '../../shared/constants/config';
import type {
    DashboardDatasetName,
    DashboardOverviewData,
    DashboardP0QaData,
    KwicRow,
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

export function clearDashboardDataCache(): void {
    cacheEpoch += 1;
    dataCache.clear();
    inflightCache.clear();
}

export function normalizeOrthography(text: string): string {
    if (!text) {
        return '';
    }
    return text.normalize('NFC').replace(CARON_CHAR_PATTERN, (char) => CARON_TO_BREVE_MAP[char] ?? char);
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
