import { APP_CONFIG } from '@/shared/constants/config';
import {
    STORAGE_BUCKET,
    SupabaseRestError,
    clearResolvedTableNames,
    extractAudioStoragePathFromUrl,
    fetchWithTimeout,
    getSupabaseBaseConfig,
    humanizeSupabaseError,
    isMissingTableResponse,
    isSafeAudioStoragePath,
    isSupabaseConfigured,
    parseContentRangeTotal,
    parseErrorMessage,
    resolveTableInPath,
    sanitizePostgrestPattern,
    supabaseRestRequest,
    uploadStorageAudio,
    validateAudioFileOrBlob
} from './supabase.service';
import type {
    ContributionStatusOption,
    EntryKindOption,
    SupabaseAdminSession,
    SupabaseChatFaqRow,
    SupabaseContributionRow,
    SupabaseDictionaryPageParams,
    SupabaseDictionaryPageResult,
    SupabaseDictionaryRow,
    SupabaseGameRow,
    SupabaseKwicDecisionRow,
    SupabaseLiveOverviewMetrics,
    SupabaseP0ReviewRow,
    SupabaseQuizRow,
    SupabaseRecentDictionaryItem
} from './supabase.service';

export {
    MAX_AUDIO_UPLOAD_BYTES,
    extractAudioStoragePathFromUrl,
    fetchSupabaseChatFaqs,
    fetchSupabaseGameItems,
    fetchSupabaseQuizItems,
    isSupabaseConfigured,
    validateAudioFileOrBlob
} from './supabase.service';

export type {
    ContributionStatusOption,
    EntryKindOption,
    SupabaseAdminSession,
    SupabaseChatFaqRow,
    SupabaseContributionRow,
    SupabaseDictionaryHealthFilter,
    SupabaseDictionaryPageParams,
    SupabaseDictionaryPageResult,
    SupabaseDictionaryRow,
    SupabaseGameRow,
    SupabaseKwicDecisionRow,
    SupabaseLiveOverviewMetrics,
    SupabaseP0ReviewRow,
    SupabaseQuizRow,
    SupabaseRecentDictionaryItem
} from './supabase.service';

const SESSION_STORAGE_KEY = 'xd_sb_admin_session_v1';
const DICTIONARY_OPTIONAL_COLUMN_NEGATIVE_TTL_MS = 5 * 60 * 1000;
type OptionalDictionaryColumn = 'audio_path' | 'review_notes';
const OPTIONAL_DICTIONARY_COLUMNS: readonly OptionalDictionaryColumn[] = ['audio_path', 'review_notes'];
const dictionaryOptionalColumnSupport = new Map<string, { supported: boolean; checkedAt: number }>();

let inFlightRefreshPromise: Promise<SupabaseAdminSession | null> | null = null;
let sessionEpoch = 0;
let volatileAdminSession: SupabaseAdminSession | null = null;
let sharedPagesCleaned = false;

function isSharedPagesOrigin(): boolean {
    return typeof location !== 'undefined' && location.hostname.endsWith('.github.io');
}

function getSessionStorageSafely(): Storage | null {
    try {
        return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    } catch {
        return null;
    }
}

function ensureSharedPagesSessionCleared(): void {
    if (sharedPagesCleaned) return;
    sharedPagesCleaned = true;
    if (isSharedPagesOrigin()) {
        try {
            getSessionStorageSafely()?.removeItem(SESSION_STORAGE_KEY);
        } catch {
        }
    }
}

export function resetSupabaseSchemaCachesForTests(): void {
    clearResolvedTableNames();
    dictionaryOptionalColumnSupport.clear();
}

function isDictionaryColumnSupported(url: string, column: OptionalDictionaryColumn): boolean {
    if (!url) return true;
    const key = `${url}::${column}`;
    const entry = dictionaryOptionalColumnSupport.get(key);
    if (!entry) return true;
    if (!entry.supported && Date.now() - entry.checkedAt >= DICTIONARY_OPTIONAL_COLUMN_NEGATIVE_TTL_MS) {
        dictionaryOptionalColumnSupport.delete(key);
        return true;
    }
    return entry.supported;
}

function markDictionaryColumnUnsupported(url: string, column: OptionalDictionaryColumn): void {
    if (!url) return;
    dictionaryOptionalColumnSupport.set(`${url}::${column}`, {
        supported: false,
        checkedAt: Date.now()
    });
}

function isMissingColumnError(
    status: number,
    code: string,
    rawBody: string,
    columnName: string
): boolean {
    if (status !== 400 && status !== 404) return false;
    const codeUpper = (code || '').trim().toUpperCase();
    if (codeUpper !== 'PGRST204' && codeUpper !== '42703') {
        return false;
    }
    const escapedCol = columnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const colIdentifierRegex = new RegExp(`(?:^|[^a-zA-Z0-9_])${escapedCol}(?:$|[^a-zA-Z0-9_])`, 'i');

    let primaryMessage = '';
    if (rawBody) {
        try {
            const parsed = JSON.parse(rawBody) as { message?: string; msg?: string; error?: string };
            primaryMessage = [parsed.message, parsed.msg, parsed.error].filter(Boolean).join(' ');
        } catch {
            primaryMessage = rawBody;
        }
    }

    return Boolean(primaryMessage && colIdentifierRegex.test(primaryMessage));
}

function isMissingColumnRestError(err: unknown, columnName: string): boolean {
    if (!(err instanceof SupabaseRestError)) {
        return false;
    }
    return isMissingColumnError(err.status, err.code, err.rawBody, columnName);
}

async function runWithOptionalDictionaryColumns<T>(
    url: string,
    payload: Record<string, unknown>,
    executor: (body: Record<string, unknown>) => Promise<T>
): Promise<T> {
    const activeBody: Record<string, unknown> = { ...payload };
    for (const col of OPTIONAL_DICTIONARY_COLUMNS) {
        if (col in activeBody && !isDictionaryColumnSupported(url, col)) {
            delete activeBody[col];
        }
    }

    for (let attempt = 0; attempt <= OPTIONAL_DICTIONARY_COLUMNS.length; attempt++) {
        try {
            return await executor(activeBody);
        } catch (err: unknown) {
            const missingCol = OPTIONAL_DICTIONARY_COLUMNS.find(
                (col) => col in activeBody && isMissingColumnRestError(err, col)
            );
            if (!missingCol) {
                throw err;
            }
            markDictionaryColumnUnsupported(url, missingCol);
            delete activeBody[missingCol];
        }
    }

    return executor(activeBody);
}

export function getStoredAdminSession(): SupabaseAdminSession | null {
    ensureSharedPagesSessionCleared();
    if (isSharedPagesOrigin()) return volatileAdminSession;
    const storage = getSessionStorageSafely();
    if (!storage) return null;
    try {
        const raw = storage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<SupabaseAdminSession>;
        if (!parsed || typeof parsed.accessToken !== 'string' || typeof parsed.email !== 'string') {
            return null;
        }
        return {
            accessToken: parsed.accessToken,
            refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : '',
            expiresAt: typeof parsed.expiresAt === 'number' && Number.isFinite(parsed.expiresAt) ? parsed.expiresAt : 0,
            email: parsed.email,
            userId: typeof parsed.userId === 'string' ? parsed.userId : undefined
        };
    } catch {
        return null;
    }
}

function saveAdminSession(session: SupabaseAdminSession | null): void {
    ensureSharedPagesSessionCleared();
    if (isSharedPagesOrigin()) {
        volatileAdminSession = session;
        return;
    }
    const storage = getSessionStorageSafely();
    if (!storage) return;
    try {
        if (!session) {
            storage.removeItem(SESSION_STORAGE_KEY);
        } else {
            storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
        }
    } catch {
        return;
    }
}

export function isAdminAuthenticated(): boolean {
    const session = getStoredAdminSession();
    if (!session || !session.accessToken || !session.email) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    return Number.isFinite(session.expiresAt) && session.expiresAt > nowSec;
}

export function getCurrentAdminEmail(): string | null {
    if (!isAdminAuthenticated()) return null;
    return getStoredAdminSession()?.email || null;
}

async function revokeSupabaseToken(accessToken: string): Promise<boolean> {
    if (!accessToken || !isSupabaseConfigured()) return false;
    const { url, anonKey } = getSupabaseBaseConfig();
    try {
        const res = await fetchWithTimeout(
            `${url}/auth/v1/logout?scope=local`,
            {
                method: 'POST',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${accessToken}`
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
        if (!res.ok) {
            console.warn(`[Supabase] Logout failed with status ${res.status}`);
            return false;
        }
        return true;
    } catch {
        console.warn('[Supabase] Logout request failed');
        return false;
    }
}

async function hasAdminAccess(token: string, userId: string): Promise<boolean> {
    const { url, anonKey } = getSupabaseBaseConfig();
    const res = await fetchWithTimeout(
        `${url}/rest/v1/admin_users?user_id=eq.${encodeURIComponent(userId)}&select=user_id,email,display_name&limit=1`,
        { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } },
        APP_CONFIG.REQUEST_TIMEOUT_MS
    );
    if (!res.ok) throw new Error('Không thể xác minh quyền quản trị viên.');
    const rows = (await res.json()) as Array<{ user_id?: string }>;
    return Array.isArray(rows) && rows.some((row) => row?.user_id === userId);
}

export async function refreshAdminSessionIfNeeded(): Promise<SupabaseAdminSession | null> {
    if (!isSupabaseConfigured()) return null;
    const current = getStoredAdminSession();
    if (!current || !current.accessToken) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (Number.isFinite(current.expiresAt) && current.expiresAt > nowSec + 60) {
        return current;
    }
    if (!current.refreshToken) {
        if (!Number.isFinite(current.expiresAt) || current.expiresAt <= nowSec) {
            saveAdminSession(null);
            return null;
        }
        return current;
    }

    if (inFlightRefreshPromise) {
        return inFlightRefreshPromise;
    }

    const startEpoch = sessionEpoch;
    const refreshToken = current.refreshToken;
    const { url, anonKey } = getSupabaseBaseConfig();

    const pending = (async (): Promise<SupabaseAdminSession | null> => {
        let issuedToken = '';
        try {
            const res = await fetchWithTimeout(
                `${url}/auth/v1/token?grant_type=refresh_token`,
                {
                    method: 'POST',
                    headers: {
                        apikey: anonKey,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ refresh_token: refreshToken })
                },
                APP_CONFIG.REQUEST_TIMEOUT_MS
            );
            if (!res.ok) {
                if (startEpoch === sessionEpoch) saveAdminSession(null);
                return null;
            }
            const data = (await res.json()) as {
                access_token?: string;
                refresh_token?: string;
                expires_in?: number;
                user?: { id?: string; email?: string };
            };
            issuedToken = data.access_token || '';
            if (startEpoch !== sessionEpoch) {
                if (issuedToken) await revokeSupabaseToken(issuedToken);
                return null;
            }
            const expiresIn = Number(data.expires_in);
            const userId = data.user?.id || current.userId;
            if (!issuedToken || !userId || !Number.isFinite(expiresIn) || expiresIn <= 0
                || !(await hasAdminAccess(issuedToken, userId))) {
                if (startEpoch === sessionEpoch) saveAdminSession(null);
                if (issuedToken) await revokeSupabaseToken(issuedToken);
                return null;
            }
            if (startEpoch !== sessionEpoch) {
                await revokeSupabaseToken(issuedToken);
                return null;
            }
            const next: SupabaseAdminSession = {
                accessToken: issuedToken,
                refreshToken: data.refresh_token || refreshToken,
                expiresAt: Math.floor(Date.now() / 1000) + expiresIn,
                email: data.user?.email || current.email,
                userId
            };
            saveAdminSession(next);
            return next;
        } catch {
            if (issuedToken) {
                if (startEpoch === sessionEpoch) saveAdminSession(null);
                await revokeSupabaseToken(issuedToken);
                return null;
            }
            if (startEpoch !== sessionEpoch) {
                return null;
            }
            const nowAfter = Math.floor(Date.now() / 1000);
            if (!Number.isFinite(current.expiresAt) || current.expiresAt <= nowAfter) {
                saveAdminSession(null);
                return null;
            }
            return current;
        }
    })().finally(() => {
        if (inFlightRefreshPromise === pending) inFlightRefreshPromise = null;
    });

    inFlightRefreshPromise = pending;
    return pending;
}

async function getAdminBearerToken(): Promise<string> {
    const session = await refreshAdminSessionIfNeeded();
    if (!session || !session.accessToken) {
        throw new Error('Phiên đăng nhập quản trị đã hết hạn. Vui lòng đăng nhập lại.');
    }
    return session.accessToken;
}

export async function signInAdmin(email: string, password: string): Promise<SupabaseAdminSession> {
    if (!isSupabaseConfigured()) {
        throw new Error('Chưa cấu hình kết nối máy chủ trực tuyến cho ứng dụng.');
    }
    const cleanEmail = email.trim().toLowerCase();
    const { url, anonKey } = getSupabaseBaseConfig();
    const startEpoch = ++sessionEpoch;
    inFlightRefreshPromise = null;
    saveAdminSession(null);

    let authRes: Response;
    try {
        authRes = await fetchWithTimeout(
            `${url}/auth/v1/token?grant_type=password`,
            {
                method: 'POST',
                headers: {
                    apikey: anonKey,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ email: cleanEmail, password })
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
    } catch (err: unknown) {
        const raw = err instanceof Error ? err.message : '';
        throw new Error(humanizeSupabaseError(raw, 0, 'Không thể kết nối máy chủ đăng nhập. Vui lòng thử lại.'));
    }

    if (!authRes.ok) {
        const msg = await parseErrorMessage(authRes, 'Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra và thử lại.');
        throw new Error(msg);
    }

    const authPayload = (await authRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        user?: { id?: string; email?: string };
    };
    const token = authPayload.access_token || '';
    const userId = (authPayload.user?.id || '').trim();
    const resolvedEmail = (authPayload.user?.email || cleanEmail).toLowerCase();
    const expiresIn = Number(authPayload.expires_in);
    if (!token || !userId || !Number.isFinite(expiresIn) || expiresIn <= 0) {
        if (token) {
            await revokeSupabaseToken(token);
        }
        throw new Error('Không nhận được phiên đăng nhập hợp lệ.');
    }

    let isAdmin: boolean;
    try {
        isAdmin = await hasAdminAccess(token, userId);
    } catch {
        await revokeSupabaseToken(token);
        throw new Error('Không thể xác minh quyền quản trị viên.');
    }
    if (!isAdmin || startEpoch !== sessionEpoch) {
        await revokeSupabaseToken(token);
        throw new Error(isAdmin ? 'Yêu cầu đăng nhập đã bị hủy.' : 'Tài khoản này chưa được cấp quyền quản trị.');
    }

    const session: SupabaseAdminSession = {
        accessToken: token,
        refreshToken: authPayload.refresh_token || '',
        expiresAt: Math.floor(Date.now() / 1000) + expiresIn,
        email: resolvedEmail,
        userId
    };
    saveAdminSession(session);
    return session;
}

export async function signOutAdmin(): Promise<void> {
    const pending = inFlightRefreshPromise;
    sessionEpoch += 1;
    inFlightRefreshPromise = null;
    const session = getStoredAdminSession();
    saveAdminSession(null);
    if (!session || !session.accessToken || !isSupabaseConfigured()) return;
    const nowSec = Math.floor(Date.now() / 1000);
    if (session.expiresAt > nowSec) {
        await revokeSupabaseToken(session.accessToken);
        return;
    }
    if (pending || !session.refreshToken) return;
    const { url, anonKey } = getSupabaseBaseConfig();
    try {
        const res = await fetchWithTimeout(
            `${url}/auth/v1/token?grant_type=refresh_token`,
            {
                method: 'POST',
                headers: { apikey: anonKey, 'Content-Type': 'application/json' },
                body: JSON.stringify({ refresh_token: session.refreshToken })
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
        const data = res.ok ? await res.json() as { access_token?: string } : null;
        if (data?.access_token) await revokeSupabaseToken(data.access_token);
    } catch {
        console.warn('[Supabase] Failed to refresh the expired session for logout');
    }
}

async function adminRestRequest<T>(
    pathAndQuery: string,
    options: {
        method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'HEAD';
        body?: unknown;
        headers?: Record<string, string>;
        timeoutMs?: number;
    } = {}
): Promise<T> {
    const token = await getAdminBearerToken();
    return supabaseRestRequest<T>(pathAndQuery, {
        ...options,
        bearerToken: token,
        onUnauthorized: (usedToken) => {
            if (getStoredAdminSession()?.accessToken === usedToken) {
                saveAdminSession(null);
            }
        }
    });
}

export async function uploadAdminContributionAudio(
    blob: Blob,
    filename: string
): Promise<{ path: string; publicUrl: string }> {
    const token = await getAdminBearerToken();
    return uploadStorageAudio(blob, filename, token);
}

export async function uploadDictionaryEntryAudio(
    blob: Blob,
    options: {
        entryId?: number | null;
        viet?: string;
        ethnic?: string;
        filename?: string;
    } = {}
): Promise<{ path: string; publicUrl: string }> {
    const validation = validateAudioFileOrBlob(blob, options.filename);
    if (!validation.valid) {
        throw new Error(validation.error || 'Định dạng âm thanh không được hỗ trợ.');
    }
    const rawStem = options.filename || options.ethnic || options.viet || 'entry';
    const prefix = options.entryId && options.entryId > 0 ? `dict_${options.entryId}_` : 'dict_';
    const baseName = `${prefix}${rawStem}`;
    const hasExt = /\.[a-z0-9]{2,5}$/i.test(baseName);
    const resolvedFilename = hasExt ? baseName : `${baseName}.${validation.extension}`;
    return uploadAdminContributionAudio(blob, resolvedFilename);
}

async function deleteContributionAudioBestEffort(audioPath: string): Promise<void> {
    const trimmed = audioPath.trim();
    if (!isSafeAudioStoragePath(trimmed) || !isSupabaseConfigured()) return;
    const { url, anonKey } = getSupabaseBaseConfig();
    try {
        const token = await getAdminBearerToken();
        const encodedPath = trimmed
            .split('/')
            .map((segment) => encodeURIComponent(segment))
            .join('/');
        const res = await fetchWithTimeout(
            `${url}/storage/v1/object/${STORAGE_BUCKET}/${encodedPath}`,
            {
                method: 'DELETE',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${token}`
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
        if (!res.ok && res.status !== 404) {
            console.warn(`[Supabase] Storage cleanup returned status ${res.status}`);
        }
    } catch {
        console.warn('[Supabase] Storage cleanup request failed');
    }
}

export async function deleteSupabaseStorageAudio(audioPathOrUrl: string): Promise<void> {
    const trimmed = (audioPathOrUrl || '').trim();
    if (!trimmed) return;
    const resolvedPath = isSafeAudioStoragePath(trimmed)
        ? trimmed
        : extractAudioStoragePathFromUrl(trimmed);
    if (resolvedPath) {
        await deleteContributionAudioBestEffort(resolvedPath);
    }
}

export async function updateSupabaseDictionaryAudio(
    entryId: number,
    audioUrl: string,
    previousAudioUrl?: string,
    options?: { onlyIfAudioEmpty?: boolean }
): Promise<SupabaseDictionaryRow> {
    const cleanNext = (audioUrl || '').trim();
    if (cleanNext.startsWith('local-audio:')) {
        throw new Error('Không thể lưu đường dẫn âm thanh cục bộ lên máy chủ.');
    }
    const { url } = getSupabaseBaseConfig();
    const supportsAudioPath = isDictionaryColumnSupported(url, 'audio_path');
    const nextPath = cleanNext ? (extractAudioStoragePathFromUrl(cleanNext) || '') : '';
    const onlyIfEmpty = Boolean(options?.onlyIfAudioEmpty);

    const runPatch = async (patch: Partial<Omit<SupabaseDictionaryRow, 'id'>>): Promise<SupabaseDictionaryRow> => {
        if (!onlyIfEmpty) {
            const rows = await adminRestRequest<SupabaseDictionaryRow[]>(
                `dictionary_entries?id=eq.${encodeURIComponent(String(entryId))}&select=*`,
                {
                    method: 'PATCH',
                    headers: { Prefer: 'return=representation' },
                    body: {
                        ...patch,
                        updated_at: new Date().toISOString()
                    }
                }
            );
            if (!Array.isArray(rows) || !rows[0]) {
                throw new Error('Không tìm thấy mục từ cần cập nhật trên máy chủ.');
            }
            return rows[0];
        }
        const rows = await adminRestRequest<SupabaseDictionaryRow[]>(
            `dictionary_entries?id=eq.${encodeURIComponent(String(entryId))}&or=(audio_url.is.null,audio_url.eq.)&select=*`,
            {
                method: 'PATCH',
                headers: { Prefer: 'return=representation' },
                body: {
                    ...patch,
                    updated_at: new Date().toISOString()
                }
            }
        );
        if (!Array.isArray(rows) || !rows[0]) {
            throw new Error('Mục từ đã có giọng đọc mới hơn trên máy chủ nên bản thu cục bộ được giữ lại để tránh ghi đè.');
        }
        return rows[0];
    };

    let updated: SupabaseDictionaryRow;
    if (supportsAudioPath) {
        try {
            updated = await runPatch({
                audio_url: cleanNext,
                audio_path: nextPath
            });
        } catch (err: unknown) {
            if (isMissingColumnRestError(err, 'audio_path')) {
                markDictionaryColumnUnsupported(url, 'audio_path');
                updated = await runPatch({ audio_url: cleanNext });
            } else {
                throw err;
            }
        }
    } else {
        updated = await runPatch({ audio_url: cleanNext });
    }
    const prevPath = !onlyIfEmpty && previousAudioUrl && previousAudioUrl.trim() !== cleanNext
        ? extractAudioStoragePathFromUrl(previousAudioUrl)
        : null;
    if (prevPath) {
        await deleteContributionAudioBestEffort(prevPath);
    }
    return updated;
}

async function headTableCount(pathWithFilter: string, token: string, url: string, anonKey: string): Promise<number | null> {
    const { resolved, fallbackPath } = resolveTableInPath(url, pathWithFilter);
    const runHead = async (targetPath: string): Promise<Response> =>
        fetchWithTimeout(
            `${url}/rest/v1/${targetPath}`,
            {
                method: 'HEAD',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${token}`,
                    Prefer: 'count=exact'
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
    try {
        let res = await runHead(resolved);
        if (res.status === 404 && fallbackPath) {
            const retryRes = await runHead(fallbackPath);
            if (retryRes.ok) {
                res = retryRes;
            }
        }
        if (!res.ok) return null;
        return parseContentRangeTotal(res.headers?.get?.('content-range') ?? null);
    } catch {
        return null;
    }
}

export async function fetchSupabaseLiveOverviewMetrics(): Promise<SupabaseLiveOverviewMetrics | null> {
    if (!isSupabaseConfigured()) return null;
    const { url, anonKey } = getSupabaseBaseConfig();
    if (!url || !anonKey) return null;

    const token = isAdminAuthenticated()
        ? await getAdminBearerToken().catch(() => anonKey)
        : anonKey;

    const [
        dictTotal,
        dictWithAudio,
        dictWithPronunciation,
        dictWithExample,
        dictVerified,
        quizTotal,
        gameTotal,
        chatTotal,
        recentRes
    ] = await Promise.all([
        headTableCount('dictionary_entries?select=id&is_hidden=eq.false', token, url, anonKey),
        headTableCount('dictionary_entries?select=id&is_hidden=eq.false&audio_url=neq.', token, url, anonKey),
        headTableCount('dictionary_entries?select=id&is_hidden=eq.false&pronunciation=neq.', token, url, anonKey),
        headTableCount('dictionary_entries?select=id&is_hidden=eq.false&example_viet=neq.', token, url, anonKey),
        headTableCount('dictionary_entries?select=id&is_hidden=eq.false&status=eq.DA_XAC_THUC_DA_NGUON', token, url, anonKey),
        headTableCount('quiz_items?select=id', token, url, anonKey),
        headTableCount('game_items?select=id', token, url, anonKey),
        headTableCount('chat_faqs?select=id', token, url, anonKey),
        fetchWithTimeout(
            `${url}/rest/v1/dictionary_entries?select=id,viet,ethnic,entry_kind,status,updated_at&is_hidden=eq.false&order=updated_at.desc,id.desc&limit=10`,
            {
                method: 'GET',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${token}`
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        ).catch(() => null)
    ]);

    if (dictTotal === null && quizTotal === null && gameTotal === null && chatTotal === null) {
        return null;
    }

    let recentEntries: SupabaseRecentDictionaryItem[] = [];
    if (recentRes && recentRes.ok) {
        try {
            const text = await recentRes.text();
            const parsed = text ? (JSON.parse(text) as SupabaseRecentDictionaryItem[]) : [];
            if (Array.isArray(parsed)) {
                recentEntries = parsed;
            }
        } catch {
            recentEntries = [];
        }
    }

    return {
        dictTotal: dictTotal ?? 0,
        dictWithAudio: dictWithAudio ?? 0,
        dictWithPronunciation: dictWithPronunciation ?? 0,
        dictWithExample: dictWithExample ?? 0,
        dictVerified: dictVerified ?? 0,
        quizTotal: quizTotal ?? 0,
        gameTotal: gameTotal ?? 0,
        chatTotal: chatTotal ?? 0,
        recentEntries,
        fetchedAt: new Date().toISOString()
    };
}

export async function fetchSupabaseDictionaryPage(
    params: SupabaseDictionaryPageParams
): Promise<SupabaseDictionaryPageResult> {
    const { url, anonKey } = getSupabaseBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kết nối máy chủ dữ liệu trực tuyến.');
    }

    const safePageSize = Math.max(1, Math.floor(params.pageSize || 40));
    const safePage = Math.max(1, Math.floor(params.page || 1));
    const start = (safePage - 1) * safePageSize;
    const end = start + safePageSize - 1;

    const queryParts: string[] = [
        'select=*',
        'order=source_index.asc.nullsfirst,id.desc'
    ];
    if (!params.showHidden) {
        queryParts.push('is_hidden=eq.false');
    }
    if (params.audioOnly) {
        queryParts.push('audio_url=neq.');
    }
    const missingAudioOrClause = params.healthFilter === 'MISSING_AUDIO'
        ? 'audio_url.is.null,audio_url.eq.'
        : '';
    if (params.healthFilter === 'MISSING_PRONUNCIATION') {
        queryParts.push('pronunciation=eq.');
    } else if (params.healthFilter === 'MISSING_EXAMPLE') {
        queryParts.push('example_viet=eq.');
    } else if (params.healthFilter === 'PENDING_REVIEW') {
        queryParts.push('status=neq.DA_XAC_THUC_DA_NGUON');
    }
    if (params.kind && params.kind !== 'ALL') {
        queryParts.push(`entry_kind=eq.${encodeURIComponent(params.kind)}`);
    }
    if (params.status && params.status !== 'ALL') {
        queryParts.push(`status=eq.${encodeURIComponent(params.status)}`);
    }
    if (params.topic && params.topic !== 'ALL') {
        const cleanTopic = sanitizePostgrestPattern(params.topic);
        if (cleanTopic) {
            queryParts.push(`topic=ilike.${encodeURIComponent(cleanTopic)}`);
        }
    }
    const cleanSearch = sanitizePostgrestPattern(params.search || '');
    const searchOrClause = cleanSearch
        ? (() => {
              const pattern = encodeURIComponent(`*${cleanSearch}*`);
              return `viet.ilike.${pattern},ethnic.ilike.${pattern},pronunciation.ilike.${pattern},dak_to_variant.ilike.${pattern},vov4_variant.ilike.${pattern},topic.ilike.${pattern},example_viet.ilike.${pattern},example_ethnic.ilike.${pattern}`;
          })()
        : '';
    if (missingAudioOrClause && searchOrClause) {
        queryParts.push(`and=(or(${missingAudioOrClause}),or(${searchOrClause}))`);
    } else if (missingAudioOrClause) {
        queryParts.push(`or=(${missingAudioOrClause})`);
    } else if (searchOrClause) {
        queryParts.push(`or=(${searchOrClause})`);
    }

    const token = isAdminAuthenticated()
        ? await getAdminBearerToken().catch(() => anonKey)
        : anonKey;

    let res: Response;
    try {
        res = await fetchWithTimeout(
            `${url}/rest/v1/dictionary_entries?${queryParts.join('&')}`,
            {
                method: 'GET',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${token}`,
                    Range: `${start}-${end}`,
                    Prefer: 'count=exact'
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
    } catch (err: unknown) {
        const raw = err instanceof Error ? err.message : '';
        throw new Error(humanizeSupabaseError(raw, 0, 'Không thể tải danh sách từ điển từ máy chủ.'));
    }

    const headerTotal = parseContentRangeTotal(res.headers?.get?.('content-range') ?? null);
    if (res.status === 416) {
        return {
            rows: [],
            total: headerTotal ?? 0
        };
    }

    if (!res.ok) {
        const msg = await parseErrorMessage(res, 'Không thể tải danh sách từ điển từ máy chủ.');
        throw new Error(msg);
    }

    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as SupabaseDictionaryRow[]) : [];
    const rows = Array.isArray(parsed) ? parsed : [];
    return {
        rows,
        total: headerTotal ?? rows.length
    };
}

export async function fetchSupabaseDictionaryEntryById(
    id: number
): Promise<SupabaseDictionaryRow | null> {
    if (!Number.isFinite(id) || id <= 0) return null;
    const rows = await adminRestRequest<SupabaseDictionaryRow[]>(
        `dictionary_entries?select=*&id=eq.${encodeURIComponent(String(Math.floor(id)))}&limit=1`
    );
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function findSupabaseDictionaryBySourceIndex(
    sourceIndex: number
): Promise<SupabaseDictionaryRow | null> {
    if (!Number.isFinite(sourceIndex) || sourceIndex <= 0) return null;
    const rows = await adminRestRequest<SupabaseDictionaryRow[]>(
        `dictionary_entries?select=*&source_index=eq.${encodeURIComponent(String(Math.floor(sourceIndex)))}&limit=1`
    );
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function findSupabaseDictionaryDuplicate(
    viet: string,
    ethnic: string
): Promise<SupabaseDictionaryRow | null> {
    const cleanViet = viet.normalize('NFC').trim();
    const cleanEthnic = ethnic.normalize('NFC').trim();
    if (!cleanViet || !cleanEthnic) return null;
    const rows = await adminRestRequest<SupabaseDictionaryRow[]>(
        `dictionary_entries?select=id,source_index,viet,ethnic,entry_kind,pronunciation,audio_url,example_viet,example_ethnic,topic,dak_to_variant,vov4_variant,status,is_hidden&viet=ilike.${encodeURIComponent(cleanViet)}&ethnic=ilike.${encodeURIComponent(cleanEthnic)}&limit=1`
    );
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function countSupabasePendingContributions(): Promise<number> {
    const { url, anonKey } = getSupabaseBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kết nối máy chủ dữ liệu trực tuyến.');
    }
    const token = await getAdminBearerToken();

    const { resolved, fallbackPath } = resolveTableInPath(url, 'contributions?select=id&status=eq.pending');
    const runHead = (targetPath: string): Promise<Response> =>
        fetchWithTimeout(
            `${url}/rest/v1/${targetPath}`,
            {
                method: 'HEAD',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${token}`,
                    Range: '0-0',
                    Prefer: 'count=exact'
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );

    let res: Response;
    try {
        res = await runHead(resolved);
        if (res.status === 404 && fallbackPath) {
            const retryRes = await runHead(fallbackPath);
            if (retryRes.ok || retryRes.status === 416) {
                res = retryRes;
            }
        }
    } catch (err: unknown) {
        const raw = err instanceof Error ? err.message : '';
        throw new Error(humanizeSupabaseError(raw, 0, 'Không thể kiểm tra số lượng đóng góp chờ duyệt.'));
    }

    const headerTotal = parseContentRangeTotal(res.headers?.get?.('content-range') ?? null);
    if (res.status === 416) {
        return headerTotal ?? 0;
    }
    if (!res.ok) {
        if (res.status === 401) {
            saveAdminSession(null);
        }
        const msg = await parseErrorMessage(res, 'Không thể kiểm tra số lượng đóng góp chờ duyệt.');
        throw new Error(msg);
    }
    return headerTotal ?? 0;
}

export const SUPABASE_CONTRIBUTIONS_LIMIT = 500;

export async function listSupabaseContributions(
    status: ContributionStatusOption | 'all' = 'pending',
    options: { pageSize?: number; maxPages?: number; offset?: number } = {}
): Promise<SupabaseContributionRow[]> {
    const filter = status === 'all' ? '' : `&status=eq.${encodeURIComponent(status)}`;
    const pageSize = Math.min(Math.max(Math.trunc(options.pageSize ?? 200), 1), 500);
    const maxPages = Math.min(Math.max(Math.trunc(options.maxPages ?? 25), 1), 50);
    const baseOffset = Math.max(Math.trunc(options.offset ?? 0), 0);
    const all: SupabaseContributionRow[] = [];

    for (let page = 0; page < maxPages; page++) {
        const start = baseOffset + page * pageSize;
        const end = start + pageSize - 1;
        const chunk = await adminRestRequest<SupabaseContributionRow[]>(
            `contributions?select=*${filter}&order=created_at.desc,id.desc`,
            {
                headers: {
                    Range: `${start}-${end}`
                }
            }
        );
        if (!Array.isArray(chunk) || chunk.length === 0) {
            break;
        }
        all.push(...chunk);
        if (chunk.length < pageSize) {
            break;
        }
    }

    return all;
}

export async function approveSupabaseContribution(payload: {
    contributionId: string;
    viet: string;
    ethnic: string;
    entryKind: EntryKindOption;
    pronunciation?: string;
    topic?: string;
    exampleViet?: string;
    exampleEthnic?: string;
    dakToVariant?: string;
    vov4Variant?: string;
    reviewNote?: string;
}): Promise<number> {
    const result = await adminRestRequest<number>('rpc/approve_contribution', {
        method: 'POST',
        body: {
            p_contribution_id: payload.contributionId,
            p_viet: payload.viet.normalize('NFC').trim(),
            p_ethnic: payload.ethnic.normalize('NFC').trim(),
            p_entry_kind: payload.entryKind,
            p_pronunciation: (payload.pronunciation || '').normalize('NFC').trim(),
            p_topic: (payload.topic || '').normalize('NFC').trim(),
            p_example_viet: (payload.exampleViet || '').normalize('NFC').trim(),
            p_example_ethnic: (payload.exampleEthnic || '').normalize('NFC').trim(),
            p_dak_to_variant: (payload.dakToVariant || '').normalize('NFC').trim(),
            p_vov4_variant: (payload.vov4Variant || '').normalize('NFC').trim(),
            p_review_note: (payload.reviewNote || '').normalize('NFC').trim()
        }
    });
    return Number(result) || 0;
}

export async function rejectSupabaseContribution(
    contributionId: string,
    reviewNote: string
): Promise<void> {
    await adminRestRequest<unknown>('rpc/reject_contribution', {
        method: 'POST',
        body: {
            p_id: contributionId,
            p_note: reviewNote.normalize('NFC').trim().slice(0, 500)
        }
    });
}

export async function deleteSupabaseContribution(
    contributionId: string
): Promise<void> {
    const deletedRows = await adminRestRequest<Array<{ audio_path?: string }> | undefined>(
        `contributions?id=eq.${encodeURIComponent(contributionId)}&select=audio_path`,
        {
            method: 'DELETE',
            headers: { Prefer: 'return=representation' }
        }
    );
    const resolvedPath = deletedRows?.[0]?.audio_path?.trim();
    if (resolvedPath) {
        await deleteContributionAudioBestEffort(resolvedPath);
    }
}

export async function createSupabaseDictionaryEntry(
    entry: Omit<SupabaseDictionaryRow, 'id' | 'created_at' | 'updated_at'>
): Promise<SupabaseDictionaryRow> {
    const cleanAudioUrl = (entry.audio_url || '').trim();
    if (cleanAudioUrl.startsWith('local-audio:')) {
        throw new Error('Không thể lưu đường dẫn âm thanh cục bộ lên máy chủ.');
    }
    const { url } = getSupabaseBaseConfig();
    const baseBody: Record<string, unknown> = {
        ...entry,
        viet: entry.viet.normalize('NFC').trim(),
        ethnic: entry.ethnic.normalize('NFC').trim(),
        audio_url: cleanAudioUrl,
        updated_at: new Date().toISOString()
    };
    if (entry.audio_path === undefined && cleanAudioUrl) {
        const derivedPath = extractAudioStoragePathFromUrl(cleanAudioUrl);
        if (derivedPath) {
            baseBody.audio_path = derivedPath;
        }
    }
    if (typeof entry.review_notes === 'string') {
        baseBody.review_notes = entry.review_notes.normalize('NFC').trim();
    }

    const rows = await runWithOptionalDictionaryColumns(url, baseBody, (body) =>
        adminRestRequest<SupabaseDictionaryRow[]>('dictionary_entries?select=*', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body
        })
    );
    if (!Array.isArray(rows) || !rows[0]) {
        throw new Error('Máy chủ không xác nhận đã tạo mục từ mới.');
    }
    return rows[0];
}

export async function updateSupabaseDictionaryEntry(
    id: number,
    patch: Partial<Omit<SupabaseDictionaryRow, 'id'>>
): Promise<SupabaseDictionaryRow> {
    if (typeof patch.audio_url === 'string' && patch.audio_url.trim().startsWith('local-audio:')) {
        throw new Error('Không thể lưu đường dẫn âm thanh cục bộ lên máy chủ.');
    }
    const { url } = getSupabaseBaseConfig();
    const baseBody: Record<string, unknown> = {
        ...patch,
        updated_at: new Date().toISOString()
    };
    if (typeof patch.audio_url === 'string') {
        const cleanAudioUrl = patch.audio_url.trim();
        baseBody.audio_url = cleanAudioUrl;
        if (patch.audio_path === undefined) {
            baseBody.audio_path = cleanAudioUrl ? (extractAudioStoragePathFromUrl(cleanAudioUrl) || '') : '';
        }
    }
    if (typeof patch.review_notes === 'string') {
        baseBody.review_notes = patch.review_notes.normalize('NFC').trim();
    }

    const rows = await runWithOptionalDictionaryColumns(url, baseBody, (body) =>
        adminRestRequest<SupabaseDictionaryRow[]>(
            `dictionary_entries?id=eq.${encodeURIComponent(String(id))}&select=*`,
            {
                method: 'PATCH',
                headers: { Prefer: 'return=representation' },
                body
            }
        )
    );
    if (!Array.isArray(rows) || !rows[0]) {
        throw new Error('Không tìm thấy mục từ cần cập nhật trên máy chủ.');
    }
    return rows[0];
}

export async function deleteSupabaseDictionaryEntry(id: number): Promise<void> {
    await adminRestRequest<unknown>(
        `dictionary_entries?id=eq.${encodeURIComponent(String(id))}`,
        {
            method: 'DELETE'
        }
    );
}

export async function bulkCreateSupabaseDictionaryEntries(
    entries: Array<Omit<SupabaseDictionaryRow, 'id' | 'created_at' | 'updated_at'>>
): Promise<number> {
    if (!Array.isArray(entries) || entries.length === 0) return 0;
    const chunkSize = 200;
    const nowIso = new Date().toISOString();
    let inserted = 0;

    for (let i = 0; i < entries.length; i += chunkSize) {
        const chunk = entries.slice(i, i + chunkSize).map((entry) => ({
            ...entry,
            viet: entry.viet.normalize('NFC').trim(),
            ethnic: entry.ethnic.normalize('NFC').trim(),
            updated_at: nowIso
        }));
        await adminRestRequest<void>('dictionary_entries', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: chunk
        });
        inserted += chunk.length;
    }

    return inserted;
}

export async function bulkUpdateSupabaseDictionaryEntries(
    ids: number[],
    patch: Partial<Omit<SupabaseDictionaryRow, 'id'>>
): Promise<number> {
    const cleanIds = Array.from(new Set(ids.filter((id) => Number.isFinite(id) && id > 0)));
    if (cleanIds.length === 0) return 0;
    const chunkSize = 100;
    const nowIso = new Date().toISOString();

    for (let i = 0; i < cleanIds.length; i += chunkSize) {
        const slice = cleanIds.slice(i, i + chunkSize);
        const idList = slice.join(',');
        await adminRestRequest<void>(`dictionary_entries?id=in.(${idList})`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: {
                ...patch,
                updated_at: nowIso
            }
        });
    }

    return cleanIds.length;
}

export async function bulkDeleteSupabaseDictionaryEntries(ids: number[]): Promise<number> {
    const cleanIds = Array.from(new Set(ids.filter((id) => Number.isFinite(id) && id > 0)));
    if (cleanIds.length === 0) return 0;
    const chunkSize = 100;

    for (let i = 0; i < cleanIds.length; i += chunkSize) {
        const slice = cleanIds.slice(i, i + chunkSize);
        const idList = slice.join(',');
        await adminRestRequest<void>(`dictionary_entries?id=in.(${idList})`, {
            method: 'DELETE'
        });
    }

    return cleanIds.length;
}

export async function createSupabaseQuizItem(item: SupabaseQuizRow): Promise<SupabaseQuizRow> {
    const rows = await adminRestRequest<SupabaseQuizRow[]>(
        'quiz_items?select=*',
        {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: {
                ...item,
                updated_at: new Date().toISOString()
            }
        }
    );
    return rows[0];
}

export async function updateSupabaseQuizItem(
    id: string,
    patch: Omit<SupabaseQuizRow, 'id' | 'updated_at'>
): Promise<SupabaseQuizRow> {
    const rows = await adminRestRequest<SupabaseQuizRow[]>(
        `quiz_items?id=eq.${encodeURIComponent(id)}&select=*`,
        {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: {
                ...patch,
                updated_at: new Date().toISOString()
            }
        }
    );
    return rows[0];
}

export async function deleteSupabaseQuizItem(id: string): Promise<void> {
    await adminRestRequest<unknown>(
        `quiz_items?id=eq.${encodeURIComponent(id)}`,
        {
            method: 'DELETE'
        }
    );
}

export async function createSupabaseGameItem(item: SupabaseGameRow): Promise<SupabaseGameRow> {
    const rows = await adminRestRequest<SupabaseGameRow[]>(
        'game_items?select=*',
        {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: {
                ...item,
                updated_at: new Date().toISOString()
            }
        }
    );
    return rows[0];
}

export async function updateSupabaseGameItem(
    id: string,
    patch: Omit<SupabaseGameRow, 'id' | 'updated_at'>
): Promise<SupabaseGameRow> {
    const rows = await adminRestRequest<SupabaseGameRow[]>(
        `game_items?id=eq.${encodeURIComponent(id)}&select=*`,
        {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: {
                ...patch,
                updated_at: new Date().toISOString()
            }
        }
    );
    return rows[0];
}

export async function deleteSupabaseGameItem(id: string): Promise<void> {
    await adminRestRequest<unknown>(
        `game_items?id=eq.${encodeURIComponent(id)}`,
        {
            method: 'DELETE'
        }
    );
}

export async function createSupabaseChatFaq(item: {
    question: string;
    answer: string;
}): Promise<SupabaseChatFaqRow> {
    const rows = await adminRestRequest<SupabaseChatFaqRow[]>(
        'chat_faqs?select=*',
        {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: {
                question: item.question.normalize('NFC').trim(),
                answer: item.answer.normalize('NFC').trim(),
                updated_at: new Date().toISOString()
            }
        }
    );
    return rows[0];
}

export async function updateSupabaseChatFaq(
    id: number,
    patch: { question: string; answer: string }
): Promise<SupabaseChatFaqRow> {
    const rows = await adminRestRequest<SupabaseChatFaqRow[]>(
        `chat_faqs?id=eq.${encodeURIComponent(String(id))}&select=*`,
        {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: {
                question: patch.question.normalize('NFC').trim(),
                answer: patch.answer.normalize('NFC').trim(),
                updated_at: new Date().toISOString()
            }
        }
    );
    return rows[0];
}

export async function deleteSupabaseChatFaq(id: number): Promise<void> {
    await adminRestRequest<unknown>(
        `chat_faqs?id=eq.${encodeURIComponent(String(id))}`,
        {
            method: 'DELETE'
        }
    );
}

export async function upsertSupabaseP0Review(item: SupabaseP0ReviewRow): Promise<void> {
    await adminRestRequest<unknown>(
        'p0_reviews?on_conflict=id',
        {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
                ...item,
                updated_at: new Date().toISOString()
            }
        }
    );
}

export async function fetchSupabaseP0Reviews(): Promise<SupabaseP0ReviewRow[]> {
    const rows = await adminRestRequest<SupabaseP0ReviewRow[]>(
        'p0_reviews?select=*&order=id.asc'
    );
    return Array.isArray(rows) ? rows : [];
}

export async function upsertSupabaseKwicDecision(item: SupabaseKwicDecisionRow): Promise<void> {
    await adminRestRequest<unknown>(
        'kwic_decisions?on_conflict=stt',
        {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
                ...item,
                updated_at: new Date().toISOString()
            }
        }
    );
}

export async function fetchSupabaseKwicDecisions(): Promise<SupabaseKwicDecisionRow[]> {
    const rows = await adminRestRequest<SupabaseKwicDecisionRow[]>(
        'kwic_decisions?select=*&order=stt.asc'
    );
    return Array.isArray(rows) ? rows : [];
}

export interface SupabaseLearnerSummaryRow {
    user_id: string;
    display_name: string;
    email_masked: string;
    updated_at: string;
    last_synced_at: string | null;
}

export interface SupabaseLearnerCertificateAdminRow {
    id: string;
    cert_code: string;
    source_type: 'game' | 'quiz';
    title: string;
    student_name: string;
    score: number;
    level: number;
    issued_date: string;
    issued_at: string;
}

export function maskEmailForAdmin(email: string | null | undefined): string {
    const clean = (email || '').trim();
    if (!clean) return '';
    const atIndex = clean.indexOf('@');
    if (atIndex <= 0 || atIndex === clean.length - 1) {
        return `${clean[0]}***`;
    }
    const local = clean.slice(0, atIndex);
    const domain = clean.slice(atIndex + 1);
    return `${local[0]}***@${domain}`;
}

async function fetchAdminRangePage<TRaw>(
    tableName: string,
    queryParts: string[],
    page: number,
    pageSize: number,
    fallbackError: string
): Promise<{ rows: TRaw[]; total: number; schemaMissing?: boolean }> {
    const { url, anonKey } = getSupabaseBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kết nối máy chủ dữ liệu trực tuyến.');
    }
    const token = await getAdminBearerToken();
    const safePageSize = Math.max(1, Math.min(100, Math.floor(pageSize || 40)));
    const safePage = Math.max(1, Math.floor(page || 1));
    const start = (safePage - 1) * safePageSize;
    const end = start + safePageSize - 1;

    let res: Response;
    try {
        res = await fetchWithTimeout(
            `${url}/rest/v1/${tableName}?${queryParts.join('&')}`,
            {
                method: 'GET',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${token}`,
                    Range: `${start}-${end}`,
                    Prefer: 'count=exact'
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
    } catch (err: unknown) {
        const raw = err instanceof Error ? err.message : '';
        throw new Error(humanizeSupabaseError(raw, 0, fallbackError));
    }

    const headerTotal = parseContentRangeTotal(res.headers?.get?.('content-range') ?? null);
    if (res.status === 416) {
        return { rows: [], total: headerTotal ?? 0 };
    }

    if (!res.ok) {
        if (res.status === 401 && getStoredAdminSession()?.accessToken === token) {
            saveAdminSession(null);
        }
        const bodyText = await res.clone().text().catch(() => '');
        if (isMissingTableResponse(res.status, bodyText, tableName)) {
            return { rows: [], total: 0, schemaMissing: true };
        }
        const msg = await parseErrorMessage(res, fallbackError);
        throw new Error(msg);
    }

    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as TRaw[]) : [];
    const rows = Array.isArray(parsed) ? parsed : [];
    return {
        rows,
        total: headerTotal ?? rows.length
    };
}

export async function fetchSupabaseLearnersPage(params: {
    page: number;
    pageSize: number;
    search?: string;
}): Promise<{ rows: SupabaseLearnerSummaryRow[]; total: number; schemaMissing?: boolean }> {
    const queryParts: string[] = [
        'select=user_id,display_name,email,updated_at,last_synced_at',
        'order=last_synced_at.desc.nullslast,updated_at.desc'
    ];
    const cleanSearch = sanitizePostgrestPattern(params.search || '');
    if (cleanSearch) {
        const pattern = encodeURIComponent(`*${cleanSearch}*`);
        queryParts.push(`or=(display_name.ilike.${pattern},email.ilike.${pattern})`);
    }

    const res = await fetchAdminRangePage<{
        user_id?: string;
        display_name?: string;
        email?: string;
        updated_at?: string;
        last_synced_at?: string | null;
    }>(
        'learner_profiles',
        queryParts,
        params.page,
        params.pageSize,
        'Không thể tải danh sách học viên từ máy chủ.'
    );

    if (res.schemaMissing) {
        return { rows: [], total: 0, schemaMissing: true };
    }

    return {
        rows: res.rows.map((row) => ({
            user_id: String(row.user_id || ''),
            display_name: String(row.display_name || ''),
            email_masked: maskEmailForAdmin(row.email),
            updated_at: String(row.updated_at || ''),
            last_synced_at: row.last_synced_at ?? null
        })),
        total: res.total
    };
}

export async function fetchSupabaseLearnerCertificatesPage(params: {
    page: number;
    pageSize: number;
    search?: string;
    sourceType?: 'ALL' | 'game' | 'quiz';
}): Promise<{ rows: SupabaseLearnerCertificateAdminRow[]; total: number; schemaMissing?: boolean }> {
    const queryParts: string[] = [
        'select=id,cert_code,source_type,title,student_name,score,level,issued_date,issued_at',
        'order=issued_at.desc,id.desc'
    ];
    if (params.sourceType === 'game' || params.sourceType === 'quiz') {
        queryParts.push(`source_type=eq.${params.sourceType}`);
    }
    const cleanSearch = sanitizePostgrestPattern(params.search || '');
    if (cleanSearch) {
        const pattern = encodeURIComponent(`*${cleanSearch}*`);
        queryParts.push(`or=(cert_code.ilike.${pattern},student_name.ilike.${pattern},title.ilike.${pattern})`);
    }

    const res = await fetchAdminRangePage<{
        id?: string;
        cert_code?: string;
        source_type?: string;
        title?: string;
        student_name?: string;
        score?: number;
        level?: number;
        issued_date?: string;
        issued_at?: string;
    }>(
        'learner_certificates',
        queryParts,
        params.page,
        params.pageSize,
        'Không thể tải danh sách chứng chỉ từ máy chủ.'
    );

    if (res.schemaMissing) {
        return { rows: [], total: 0, schemaMissing: true };
    }

    return {
        rows: res.rows.map((row) => ({
            id: String(row.id || ''),
            cert_code: String(row.cert_code || ''),
            source_type: row.source_type === 'quiz' ? 'quiz' : 'game',
            title: String(row.title || ''),
            student_name: String(row.student_name || ''),
            score: Number(row.score) || 0,
            level: Number(row.level) || 1,
            issued_date: String(row.issued_date || ''),
            issued_at: String(row.issued_at || '')
        })),
        total: res.total
    };
}
