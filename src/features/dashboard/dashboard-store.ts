import { APP_CONFIG } from '../../shared/constants/config';
import { isAdminAuthenticated, isSupabaseConfigured } from '../../services/supabase-admin.service';
import type {
    ChatReviewItem,
    DashboardEditItem,
    DashboardOverviewData,
    DashboardPersistedState,
    GameReviewItem,
    KwicJudgment,
    QuizReviewItem,
    TuDienEdit,
    TuDienRow
} from './dashboard-types';

const IDB_NAME = 'tudien-xedang-dashboard';
const IDB_VERSION = 2;
const IDB_STORE_NAME = 'kv';
const IDB_STATE_KEY = 'state';
const LOCAL_STORAGE_STATE_KEY = 'xd_dashboard_state_v2';
const LOCAL_PREVIEW_UNLOCK_KEY = 'xd_dash_local_edit_v1';
const CSV_FILENAME = 'ket-qua-kiem-duyet-xo-dang.csv';
const CSV_HEADERS = ['Bảng', 'Mục', 'Nội dung cũ', 'Nội dung mới', 'Ghi chú', 'Thời gian'];

export function createEmptyPersistedState(): DashboardPersistedState {
    return {
        queue: [],
        p0Fixed: {},
        gameFixed: {},
        quizFixed: {},
        kwicJudgments: {},
        tuDienEdits: {},
        addedEntries: [],
        quizEdits: {},
        addedQuizzes: [],
        deletedQuizIds: [],
        gameEdits: {},
        addedGames: [],
        deletedGameIds: [],
        chatEdits: {},
        addedChats: [],
        deletedChatIds: []
    };
}

function normalizeStringRecord(value: unknown): Record<string, string> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return {};
    }
    const result: Record<string, string> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        if (typeof entry === 'string') {
            result[key] = entry;
        }
    }
    return result;
}

function normalizeObjectRecord<T>(value: unknown): Record<string, T> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return {};
    }
    return { ...(value as Record<string, T>) };
}

function normalizeNumericRecord<T>(value: unknown): Record<number, T> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return {};
    }
    return { ...(value as Record<number, T>) };
}

function normalizeArray<T>(value: unknown): T[] {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter((item): item is T => Boolean(item) && typeof item === 'object');
}

function normalizeStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.filter((x): x is string => typeof x === 'string');
}

function normalizeNumberArray(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return value.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
}

function normalizePersistedState(raw: unknown): DashboardPersistedState {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return createEmptyPersistedState();
    }
    const record = raw as Record<string, unknown>;
    return {
        queue: normalizeArray<DashboardEditItem>(record.queue),
        p0Fixed: normalizeStringRecord(record.p0Fixed),
        gameFixed: normalizeStringRecord(record.gameFixed),
        quizFixed: normalizeStringRecord(record.quizFixed),
        kwicJudgments: normalizeNumericRecord<KwicJudgment>(record.kwicJudgments),
        tuDienEdits: normalizeNumericRecord<TuDienEdit>(record.tuDienEdits),
        addedEntries: normalizeArray<TuDienRow>(record.addedEntries),
        quizEdits: normalizeObjectRecord<QuizReviewItem>(record.quizEdits),
        addedQuizzes: normalizeArray<QuizReviewItem>(record.addedQuizzes),
        deletedQuizIds: normalizeStringArray(record.deletedQuizIds),
        gameEdits: normalizeObjectRecord<GameReviewItem>(record.gameEdits),
        addedGames: normalizeArray<GameReviewItem>(record.addedGames),
        deletedGameIds: normalizeStringArray(record.deletedGameIds),
        chatEdits: normalizeNumericRecord<ChatReviewItem>(record.chatEdits),
        addedChats: normalizeArray<ChatReviewItem>(record.addedChats),
        deletedChatIds: normalizeNumberArray(record.deletedChatIds)
    };
}

function getSafeGlobal<T>(accessor: () => T | undefined): T | null {
    try {
        const value = accessor();
        return value !== undefined && value !== null ? value : null;
    } catch {
        return null;
    }
}

function getLocalStorageSafely(): Storage | null {
    return getSafeGlobal(() => (typeof localStorage !== 'undefined' ? localStorage : undefined));
}

function getSessionStorageSafely(): Storage | null {
    return getSafeGlobal(() => (typeof sessionStorage !== 'undefined' ? sessionStorage : undefined));
}

function getIndexedDbFactorySafely(): IDBFactory | null {
    return getSafeGlobal(() => (typeof indexedDB !== 'undefined' ? indexedDB : undefined));
}

function closeDbSafely(db: IDBDatabase): void {
    try {
        db.close();
    } catch {
        return;
    }
}

function openDashboardDb(): Promise<IDBDatabase | null> {
    const factory = getIndexedDbFactorySafely();
    if (!factory) {
        return Promise.resolve(null);
    }

    return new Promise((resolve) => {
        try {
            const request = factory.open(IDB_NAME, IDB_VERSION);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
                    db.createObjectStore(IDB_STORE_NAME);
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(null);
            request.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

async function readFromIndexedDb(): Promise<unknown | null> {
    const db = await openDashboardDb();
    if (!db) {
        return null;
    }

    return new Promise((resolve) => {
        let settled = false;
        const finish = (value: unknown | null): void => {
            if (!settled) {
                settled = true;
                resolve(value);
            }
        };

        try {
            const tx = db.transaction(IDB_STORE_NAME, 'readonly');
            const store = tx.objectStore(IDB_STORE_NAME);
            const request = store.get(IDB_STATE_KEY);

            request.onsuccess = () => finish(request.result ?? null);
            request.onerror = () => finish(null);
            tx.oncomplete = () => closeDbSafely(db);
            tx.onerror = () => {
                closeDbSafely(db);
                finish(null);
            };
            tx.onabort = () => {
                closeDbSafely(db);
                finish(null);
            };
        } catch {
            closeDbSafely(db);
            finish(null);
        }
    });
}

async function writeToIndexedDb(state: DashboardPersistedState): Promise<boolean> {
    if (typeof indexedDB === 'undefined' || !indexedDB) {
        return true;
    }
    const db = await openDashboardDb();
    if (!db) {
        return false;
    }

    return new Promise((resolve) => {
        let settled = false;
        const finish = (ok: boolean): void => {
            if (!settled) {
                settled = true;
                resolve(ok);
            }
        };

        try {
            const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
            const store = tx.objectStore(IDB_STORE_NAME);
            const request = store.put(state, IDB_STATE_KEY);

            request.onerror = () => finish(false);
            tx.oncomplete = () => {
                closeDbSafely(db);
                finish(true);
            };
            tx.onerror = () => {
                closeDbSafely(db);
                finish(false);
            };
            tx.onabort = () => {
                closeDbSafely(db);
                finish(false);
            };
        } catch {
            closeDbSafely(db);
            finish(false);
        }
    });
}

export async function loadDashboardState(): Promise<DashboardPersistedState> {
    const idbValue = await readFromIndexedDb();
    if (idbValue !== null && idbValue !== undefined) {
        return normalizePersistedState(idbValue);
    }

    const storage = getLocalStorageSafely();
    if (storage) {
        try {
            const serialized = storage.getItem(LOCAL_STORAGE_STATE_KEY);
            if (serialized) {
                return normalizePersistedState(JSON.parse(serialized));
            }
        } catch {
            return createEmptyPersistedState();
        }
    }

    return createEmptyPersistedState();
}

let cleanedLegacyLocalSnapshot = false;

export async function saveDashboardStateDurable(persisted: DashboardPersistedState): Promise<boolean> {
    const normalized = normalizePersistedState(persisted);
    const hasIdb = getIndexedDbFactorySafely() !== null;
    if (hasIdb) {
        const idbOk = await writeToIndexedDb(normalized);
        if (idbOk) {
            if (!cleanedLegacyLocalSnapshot) {
                cleanedLegacyLocalSnapshot = true;
                try {
                    getLocalStorageSafely()?.removeItem(LOCAL_STORAGE_STATE_KEY);
                } catch {
                    void 0;
                }
            }
            return true;
        }
        // Fallback to localStorage only when IndexedDB write fails.
        const storage = getLocalStorageSafely();
        if (storage) {
            try {
                storage.setItem(LOCAL_STORAGE_STATE_KEY, JSON.stringify(normalized));
                cleanedLegacyLocalSnapshot = false;
            } catch {
                void 0;
            }
        }
        return false;
    }

    const storage = getLocalStorageSafely();
    if (storage) {
        try {
            storage.setItem(LOCAL_STORAGE_STATE_KEY, JSON.stringify(normalized));
            return true;
        } catch {
            return false;
        }
    }
    return false;
}

export async function saveDashboardState(persisted: DashboardPersistedState): Promise<void> {
    await saveDashboardStateDurable(persisted);
}

export function isLocalPreviewUnlocked(): boolean {
    if (isSupabaseConfigured()) {
        return isAdminAuthenticated();
    }
    const storage = getSessionStorageSafely();
    if (!storage) {
        return false;
    }
    try {
        return storage.getItem(LOCAL_PREVIEW_UNLOCK_KEY) === '1';
    } catch {
        return false;
    }
}

export function setLocalPreviewUnlocked(unlocked: boolean): void {
    const storage = getSessionStorageSafely();
    if (!storage) return;
    try {
        if (unlocked) {
            storage.setItem(LOCAL_PREVIEW_UNLOCK_KEY, '1');
        } else {
            storage.removeItem(LOCAL_PREVIEW_UNLOCK_KEY);
        }
    } catch {
        return;
    }
}

export function isDashboardEditingAllowed(): boolean {
    return isSupabaseConfigured() ? isAdminAuthenticated() : isLocalPreviewUnlocked();
}

function escapeCsvCell(value: string): string {
    const raw = (value ?? '').normalize('NFC');
    const safe = /^(?:[ ]*[\t\r]|\s*[=+\-@])/.test(raw) ? `'${raw}` : raw;
    if (/[",\n\r\t]/.test(safe)) {
        return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
}

export function exportQueueAsCsv(
    items: DashboardEditItem[],
    overview?: DashboardOverviewData | null
): {
    filename: string;
    csv: string;
    count: number;
} {
    const rows: string[][] = [CSV_HEADERS];

    if (items.length === 0) {
        const totalTuDien = overview?.sheetCounts?.Tu_Dien || 9203;
        const summaryTime = overview?.generatedAt || new Date().toISOString();
        rows.push([
            'Tổng quan',
            'Từ điển chính',
            String(totalTuDien),
            'Chưa có chỉnh sửa chờ lưu',
            'Bảng tóm tắt dữ liệu hiện có',
            summaryTime
        ]);
    } else {
        for (const item of items) {
            const targetLabel = item.fieldLabel ? `${item.rowId} · ${item.fieldLabel}` : item.rowId;
            rows.push([
                item.sheetLabel || item.sheet,
                targetLabel,
                item.oldVal,
                item.newVal,
                item.note,
                item.ts
            ]);
        }
    }

    const csvBody = rows
        .map((row) => row.map(escapeCsvCell).join(','))
        .join('\n')
        .normalize('NFC');
    const csv = `\uFEFF${csvBody}`;

    if (
        typeof document !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function'
    ) {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const objectUrl = URL.createObjectURL(blob);
        try {
            const link = document.createElement('a');
            link.href = objectUrl;
            link.setAttribute('download', CSV_FILENAME);
            link.style.display = 'none';
            if (document.body) {
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            } else {
                link.click();
            }
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }

    return {
        filename: CSV_FILENAME,
        csv,
        count: items.length
    };
}

export function reconcileSyncedQueue(
    currentQueue: DashboardEditItem[],
    sentIds: ReadonlySet<string>
): DashboardEditItem[] {
    if (sentIds.size === 0) return currentQueue;
    return currentQueue.filter((item) => !sentIds.has(item.id));
}

export async function syncQueueToGoogleSheet(
    items: DashboardEditItem[]
): Promise<{
    mode: 'remote' | 'local';
    syncedCount: number;
    syncedIds: string[];
    message: string;
}> {
    if (items.length === 0) {
        return {
            mode: 'local',
            syncedCount: 0,
            syncedIds: [],
            message: 'Không có thay đổi nào cần gửi.'
        };
    }

    const batch = [...items];
    const batchIds = batch.map((item) => item.id);
    const syncUrl = APP_CONFIG.DASHBOARD_SYNC_URL;
    if (!syncUrl) {
        return {
            mode: 'local',
            syncedCount: batch.length,
            syncedIds: [],
            message: `Đã lưu cục bộ ${batch.length} mục. Có thể tải bảng Excel (.csv) để lưu trữ.`
        };
    }

    let timedOut = false;
    const controller = new AbortController();
    const timerId = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, APP_CONFIG.UPLOAD_TIMEOUT_MS);

    try {
        const response = await fetch(syncUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8'
            },
            body: JSON.stringify({
                action: 'dashboardBatchSync',
                items: batch
            }),
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error('Không thể gửi dữ liệu dự phòng. Vui lòng tải tệp Excel (.csv).');
        }

        const invalidResponse = 'Máy chủ dự phòng trả về phản hồi không hợp lệ. Hàng chờ vẫn được giữ nguyên.';
        const rawText = await response.text();
        let confirmation: {
            ok?: unknown;
            success?: unknown;
            error?: unknown;
            syncedCount?: unknown;
            syncedIds?: unknown;
        } | null;
        try {
            confirmation = JSON.parse(rawText);
        } catch {
            throw new Error(invalidResponse);
        }
        if (!confirmation || typeof confirmation !== 'object' || Array.isArray(confirmation)) {
            throw new Error(invalidResponse);
        }
        if (confirmation.ok === false || confirmation.success === false || confirmation.error) {
            throw new Error('Máy chủ dự phòng từ chối dữ liệu. Hàng chờ vẫn được giữ nguyên.');
        }
        if (confirmation.ok !== true && confirmation.success !== true) {
            throw new Error(invalidResponse);
        }
        if (confirmation.syncedCount !== undefined && confirmation.syncedCount !== batch.length) {
            throw new Error(invalidResponse);
        }
        if (confirmation.syncedIds !== undefined) {
            if (!Array.isArray(confirmation.syncedIds)) throw new Error(invalidResponse);
            const acknowledged = new Set(confirmation.syncedIds);
            if (acknowledged.size !== batchIds.length || !batchIds.every((id) => acknowledged.has(id))) {
                throw new Error(invalidResponse);
            }
        }

        return {
            mode: 'remote',
            syncedCount: batch.length,
            syncedIds: batchIds,
            message: `Đã gửi thành công ${batch.length} mục.`
        };
    } catch (error) {
        if (timedOut) {
            throw new Error('Quá thời gian gửi dữ liệu. Bản chỉnh sửa vẫn được giữ an toàn trên máy.');
        }
        if (
            error instanceof Error &&
            (error.message.startsWith('Không thể gửi dữ liệu') ||
                error.message.startsWith('Máy chủ dự phòng'))
        ) {
            throw error;
        }
        throw new Error('Không thể kết nối tới máy chủ dự phòng. Vui lòng thử lại hoặc tải tệp Excel (.csv).');
    } finally {
        clearTimeout(timerId);
    }
}
