import { APP_CONFIG } from '@/shared/constants/config';

export type EntryKindOption = 'word' | 'phrase' | 'sentence';
export type ContributionStatusOption = 'pending' | 'approved' | 'rejected';

export interface SupabaseAdminSession {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    email: string;
    userId?: string;
}

export interface SupabaseDictionaryRow {
    id: number;
    source_index: number | null;
    viet: string;
    ethnic: string;
    entry_kind: EntryKindOption;
    pronunciation: string;
    audio_url: string;
    audio_path?: string;
    example_viet: string;
    example_ethnic: string;
    topic: string;
    dak_to_variant: string;
    vov4_variant: string;
    status: string;
    review_notes?: string;
    is_hidden: boolean;
    updated_at?: string;
    created_at?: string;
}

export interface SupabaseContributionRow {
    id: string;
    type: 'vocab' | 'voice';
    entry_kind: EntryKindOption;
    vietnamese: string;
    xodang: string;
    pronunciation: string;
    reading_content: string;
    contributor_name: string;
    audio_path: string;
    audio_url: string;
    status: ContributionStatusOption;
    review_note: string;
    approved_entry_id: number | null;
    reviewed_by: string | null;
    reviewed_at: string | null;
    created_at: string;
}

export interface SupabaseQuizRow {
    id: string;
    question: string;
    option_a: string;
    option_b: string;
    option_c: string;
    option_d: string;
    correct_answer: 'A' | 'B' | 'C' | 'D';
    category: string;
    note: string;
    explanation?: string;
    question_type?: string;
    difficulty?: string;
    updated_at?: string;
}

export interface SupabaseGameRow {
    id: string;
    mode: string;
    prompt: string;
    answer: string;
    block: number;
    category: string;
    status: string;
    updated_at?: string;
}

export interface SupabaseChatFaqRow {
    id: number;
    question: string;
    answer: string;
    updated_at?: string;
}

export interface SupabaseP0ReviewRow {
    id: number;
    sheet: string;
    orig_row: string;
    viet: string;
    ethnic_old: string;
    ethnic_fixed: string;
    audio_id: string;
    flag: string;
    note: string;
    resolved: boolean;
    updated_at?: string;
}

export interface SupabaseKwicDecisionRow {
    stt: number;
    word: string;
    priority: string;
    viet_meaning: string;
    decision: string;
    note: string;
    updated_at?: string;
}

const SESSION_STORAGE_KEY = 'xd_sb_admin_session_v1';
const STORAGE_BUCKET = 'contributions-audio';
export const MAX_AUDIO_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_AUDIO_MIME_TO_EXT: Record<string, string> = {
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/wav': 'wav',
    'audio/flac': 'flac'
};
const AUDIO_MIME_ALIASES: Record<string, string> = {
    'audio/mp3': 'audio/mpeg',
    'audio/x-mpeg': 'audio/mpeg',
    'audio/x-wav': 'audio/wav',
    'audio/wave': 'audio/wav',
    'audio/vnd.wave': 'audio/wav',
    'audio/x-m4a': 'audio/mp4',
    'audio/m4a': 'audio/mp4'
};
const EXT_TO_CANONICAL_AUDIO_MIME: Record<string, string> = {
    webm: 'audio/webm',
    ogg: 'audio/ogg',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    flac: 'audio/flac'
};
const ALLOWED_AUDIO_EXTENSIONS = new Set<string>(['webm', 'ogg', 'mp3', 'm4a', 'wav', 'flac']);
const SAFE_UPLOAD_OBJECT_PATH_REGEX = /^uploads\/[0-9]{4}-[0-9]{2}-[0-9]{2}\/[a-zA-Z0-9._-]+\.(webm|ogg|mp3|m4a|wav|flac)$/;
const SAFE_DELETE_OBJECT_PATH_REGEX = /^uploads\/[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/;

const LEGACY_TO_MODERN_TABLE_ALIASES: Record<string, string> = {
    p0_reviews: 'quality_reviews',
    quiz_items: 'quiz_questions',
    game_items: 'practice_cards',
    contributions: 'community_contributions',
    chat_faqs: 'assistant_faqs'
};
const resolvedTableNames = new Map<string, string>();
const DICTIONARY_OPTIONAL_COLUMN_NEGATIVE_TTL_MS = 5 * 60 * 1000;
type OptionalDictionaryColumn = 'audio_path' | 'review_notes';
const OPTIONAL_DICTIONARY_COLUMNS: readonly OptionalDictionaryColumn[] = ['audio_path', 'review_notes'];
const dictionaryOptionalColumnSupport = new Map<string, { supported: boolean; checkedAt: number }>();

export function resetSupabaseSchemaCachesForTests(): void {
    resolvedTableNames.clear();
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

function resolveTableInPath(
    url: string,
    pathAndQuery: string
): { resolved: string; cacheKey: string | null; primaryTable: string | null; fallbackPath: string | null } {
    const qIdx = pathAndQuery.indexOf('?');
    const resource = qIdx >= 0 ? pathAndQuery.slice(0, qIdx) : pathAndQuery;
    const query = qIdx >= 0 ? pathAndQuery.slice(qIdx) : '';
    const alias = LEGACY_TO_MODERN_TABLE_ALIASES[resource];
    if (!alias) {
        return { resolved: pathAndQuery, cacheKey: null, primaryTable: null, fallbackPath: null };
    }
    const cacheKey = `${url}|${resource}`;
    const cached = resolvedTableNames.get(cacheKey);
    if (cached) {
        return {
            resolved: `${cached}${query}`,
            cacheKey,
            primaryTable: resource,
            fallbackPath: null
        };
    }
    return {
        resolved: pathAndQuery,
        cacheKey,
        primaryTable: resource,
        fallbackPath: `${alias}${query}`
    };
}

function isMissingTableResponse(status: number, bodyText: string, tableName: string): boolean {
    if (status !== 404) return false;
    const lower = (bodyText || '').toLowerCase();
    const mentionsMissingCode =
        lower.includes('pgrst205') ||
        lower.includes('42p01') ||
        lower.includes('could not find the table');
    if (!mentionsMissingCode) return false;
    return !tableName || lower.includes(tableName.toLowerCase()) || lower.includes('pgrst205');
}

export function validateAudioFileOrBlob(
    blob: Blob,
    filename?: string
): { valid: boolean; contentType: string; extension: string; error?: string } {
    if (!blob || blob.size <= 0) {
        return {
            valid: false,
            contentType: '',
            extension: '',
            error: 'Tệp âm thanh trống hoặc chưa có dữ liệu thu âm.'
        };
    }
    if (blob.size > MAX_AUDIO_UPLOAD_BYTES) {
        return {
            valid: false,
            contentType: '',
            extension: '',
            error: 'Tệp âm thanh vượt quá giới hạn tối đa 10MB.'
        };
    }

    const rawMime = (blob.type || '').split(';')[0].trim().toLowerCase();
    const mappedMime = AUDIO_MIME_ALIASES[rawMime] || rawMime;
    const rawName = (filename || '').trim();
    const lastDot = rawName.lastIndexOf('.');
    const rawExt = lastDot > 0 ? rawName.slice(lastDot + 1).toLowerCase() : '';

    let contentType = '';
    if (mappedMime && mappedMime in ALLOWED_AUDIO_MIME_TO_EXT) {
        contentType = mappedMime;
    } else if ((!mappedMime || mappedMime === 'application/octet-stream') && rawExt in EXT_TO_CANONICAL_AUDIO_MIME) {
        contentType = EXT_TO_CANONICAL_AUDIO_MIME[rawExt];
    }

    if (!contentType || !(contentType in ALLOWED_AUDIO_MIME_TO_EXT)) {
        return {
            valid: false,
            contentType: '',
            extension: '',
            error: 'Định dạng âm thanh không được hỗ trợ. Hãy dùng .webm, .mp3, .wav, .m4a, .ogg hoặc .flac.'
        };
    }

    // Always derive extension from canonical MIME so storage object name and Content-Type agree.
    const extension = ALLOWED_AUDIO_MIME_TO_EXT[contentType];
    return { valid: true, contentType, extension };
}

export function extractAudioStoragePathFromUrl(audioUrl: string): string | null {
    const trimmed = (audioUrl || '').trim();
    if (!trimmed) return null;
    const { url } = getBaseConfig();
    if (!url) return null;
    try {
        const parsed = new URL(trimmed);
        const configured = new URL(url);
        if (parsed.origin !== configured.origin) return null;
        const prefix = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
        if (!parsed.pathname.startsWith(prefix)) return null;
        const rawPath = parsed.pathname.slice(prefix.length);
        if (!rawPath) return null;
        const decoded = rawPath
            .split('/')
            .map((seg) => decodeURIComponent(seg))
            .join('/');
        return isSafeAudioStoragePath(decoded) ? decoded : null;
    } catch {
        return null;
    }
}

let inFlightRefreshPromise: Promise<SupabaseAdminSession | null> | null = null;
let sessionEpoch = 0;
let volatileAdminSession: SupabaseAdminSession | null = null;
const sharedPagesOrigin = typeof location !== 'undefined' && location.hostname.endsWith('.github.io');

function getSessionStorageSafely(): Storage | null {
    try {
        return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    } catch {
        return null;
    }
}

if (sharedPagesOrigin) {
    try {
        getSessionStorageSafely()?.removeItem(SESSION_STORAGE_KEY);
    } catch {
    }
}

function getBaseConfig(): { url: string; anonKey: string } {
    return {
        url: (APP_CONFIG.SUPABASE_URL || '').replace(/\/+$/, ''),
        anonKey: (APP_CONFIG.SUPABASE_ANON_KEY || '').trim()
    };
}

export function isSupabaseConfigured(): boolean {
    const { url, anonKey } = getBaseConfig();
    return Boolean(url && anonKey && !url.includes('YOUR_SUPABASE_') && !anonKey.includes('YOUR_SUPABASE_'));
}

export function getStoredAdminSession(): SupabaseAdminSession | null {
    if (sharedPagesOrigin) return volatileAdminSession;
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
    if (sharedPagesOrigin) {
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

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timerId);
    }
}

function humanizeSupabaseError(rawMessage: string, status: number, fallback: string): string {
    const normalized = (rawMessage || '').trim();
    const lower = normalized.toLowerCase();

    if (
        status === 409 ||
        lower.includes('23505') ||
        lower.includes('duplicate key') ||
        lower.includes('already exists')
    ) {
        return 'Mã hoặc dữ liệu này đã tồn tại trên hệ thống. Vui lòng kiểm tra lại hoặc dùng mã khác.';
    }
    if (
        lower.includes('invalid login credentials') ||
        lower.includes('invalid_grant')
    ) {
        return 'Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra và thử lại.';
    }
    if (
        status === 401 ||
        lower.includes('jwt expired') ||
        lower.includes('invalid jwt')
    ) {
        return 'Phiên đăng nhập quản trị đã hết hạn. Vui lòng đăng nhập lại.';
    }
    if (
        status === 403 ||
        lower.includes('permission denied') ||
        lower.includes('row-level security') ||
        lower.includes('unauthorized admin access')
    ) {
        return 'Tài khoản hiện tại không có quyền thực hiện thao tác này. Vui lòng đăng nhập bằng tài khoản quản trị.';
    }
    if (lower.includes('contribution not found')) {
        return 'Không tìm thấy bản đóng góp này. Có thể mục đã được xử lý hoặc xóa trước đó.';
    }
    if (
        lower.includes('failed to fetch') ||
        lower.includes('networkerror') ||
        lower.includes('aborterror')
    ) {
        return 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.';
    }
    if (status >= 500) {
        return 'Máy chủ đang tạm bận. Vui lòng thử lại sau ít phút.';
    }
    if (
        !normalized ||
        /\b(postgrest|postgres|supabase|jwt|rls|pgrst\d+|admin_users|sqlstate|column\s+"|relation\s+")/i.test(normalized)
    ) {
        return fallback;
    }
    return normalized;
}

class SupabaseRestError extends Error {
    readonly status: number;
    readonly code: string;
    readonly rawBody: string;

    constructor(message: string, status: number, code: string, rawBody: string) {
        super(message);
        this.name = 'SupabaseRestError';
        this.status = status;
        this.code = code;
        this.rawBody = rawBody;
    }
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

async function parseErrorDetails(
    response: Response,
    fallback: string
): Promise<{ message: string; code: string; rawBody: string }> {
    try {
        const text = await response.text();
        if (!text) {
            return {
                message: humanizeSupabaseError('', response.status, fallback),
                code: '',
                rawBody: ''
            };
        }
        try {
            const parsed = JSON.parse(text) as {
                msg?: string;
                error_description?: string;
                message?: string;
                error?: string;
                code?: string;
                details?: string;
            };
            const code = typeof parsed.code === 'string' ? parsed.code : '';
            const raw = [parsed.code, parsed.error_description, parsed.message, parsed.msg, parsed.error, parsed.details]
                .filter(Boolean)
                .join(' ');
            return {
                message: humanizeSupabaseError(raw, response.status, fallback),
                code,
                rawBody: text
            };
        } catch {
            return {
                message: humanizeSupabaseError(text, response.status, fallback),
                code: '',
                rawBody: text
            };
        }
    } catch {
        return {
            message: humanizeSupabaseError('', response.status, fallback),
            code: '',
            rawBody: ''
        };
    }
}

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
    const details = await parseErrorDetails(response, fallback);
    return details.message;
}

function parseContentRangeTotal(contentRange: string | null): number | null {
    if (!contentRange) return null;
    const match = /\/(\d+)$/.exec(contentRange.trim());
    if (!match) return null;
    const num = Number.parseInt(match[1], 10);
    return Number.isFinite(num) ? num : null;
}

function sanitizePostgrestPattern(raw: string): string {
    return raw
        .normalize('NFC')
        .replace(/[(),*%\\]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

async function revokeSupabaseToken(accessToken: string): Promise<boolean> {
    if (!accessToken || !isSupabaseConfigured()) return false;
    const { url, anonKey } = getBaseConfig();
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
    const { url, anonKey } = getBaseConfig();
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
    const { url, anonKey } = getBaseConfig();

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
    const { url, anonKey } = getBaseConfig();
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
    const { url, anonKey } = getBaseConfig();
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

async function restRequest<T>(
    pathAndQuery: string,
    options: {
        method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'HEAD';
        body?: unknown;
        requireAdmin?: boolean;
        headers?: Record<string, string>;
        timeoutMs?: number;
    } = {}
): Promise<T> {
    const { url, anonKey } = getBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kết nối máy chủ dữ liệu trực tuyến.');
    }
    const token = options.requireAdmin ? await getAdminBearerToken() : anonKey;
    const headers: Record<string, string> = {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
        ...options.headers
    };
    if (options.body !== undefined && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }

    const { resolved, cacheKey, primaryTable, fallbackPath } = resolveTableInPath(url, pathAndQuery);

    const executeRequest = async (targetPath: string): Promise<Response> => {
        try {
            return await fetchWithTimeout(
                `${url}/rest/v1/${targetPath}`,
                {
                    method: options.method || 'GET',
                    headers,
                    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
                },
                options.timeoutMs || APP_CONFIG.REQUEST_TIMEOUT_MS
            );
        } catch (err: unknown) {
            const raw = err instanceof Error ? err.message : '';
            throw new Error(humanizeSupabaseError(raw, 0, 'Không thể kết nối tới máy chủ dữ liệu. Vui lòng thử lại sau.'));
        }
    };

    let res = await executeRequest(resolved);

    if (!res.ok && res.status === 404) {
        const probeText = await res.clone().text().catch(() => '');
        if (fallbackPath && primaryTable && cacheKey && isMissingTableResponse(res.status, probeText, primaryTable)) {
            const retryRes = await executeRequest(fallbackPath);
            if (retryRes.ok) {
                const aliasTable = LEGACY_TO_MODERN_TABLE_ALIASES[primaryTable];
                if (aliasTable) {
                    resolvedTableNames.set(cacheKey, aliasTable);
                }
            }
            res = retryRes;
        } else if (cacheKey && resolvedTableNames.has(cacheKey) && isMissingTableResponse(res.status, probeText, resolvedTableNames.get(cacheKey) || '')) {
            resolvedTableNames.delete(cacheKey);
        }
    }

    if (!res.ok) {
        if (res.status === 401 && options.requireAdmin && getStoredAdminSession()?.accessToken === token) {
            saveAdminSession(null);
        }
        const details = await parseErrorDetails(res, 'Không thể đồng bộ dữ liệu với máy chủ. Vui lòng thử lại sau.');
        throw new SupabaseRestError(details.message, res.status, details.code, details.rawBody);
    }

    const text = await res.text();
    if (!text) {
        return undefined as unknown as T;
    }
    return JSON.parse(text) as T;
}

function cleanAudioObjectName(filename: string, contentType: string): string {
    const normalized = (filename || 'audio')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/\.{2,}/g, '.')
        .replace(/^[._]+|[._]+$/g, '');
    const defaultExt = ALLOWED_AUDIO_MIME_TO_EXT[contentType] || 'webm';
    const lastDot = normalized.lastIndexOf('.');
    const rawExt = lastDot > 0 ? normalized.slice(lastDot + 1).toLowerCase() : '';
    const hasAllowedExt = ALLOWED_AUDIO_EXTENSIONS.has(rawExt);
    const stemRaw = hasAllowedExt ? normalized.slice(0, lastDot) : normalized;
    const stem = (stemRaw.replace(/\.+/g, '_').replace(/^_+|_+$/g, '') || 'audio').slice(0, 100);
    const ext = defaultExt;
    const datePrefix = new Date().toISOString().slice(0, 10);
    const rand = Math.random().toString(36).slice(2, 8);
    return `uploads/${datePrefix}/${Date.now()}_${rand}_${stem}.${ext}`;
}

function isSafeAudioStoragePath(pathValue: string): boolean {
    if (!pathValue || pathValue.length > 500) return false;
    if (pathValue.includes('..') || pathValue.includes('\\') || pathValue.startsWith('/')) return false;
    return SAFE_DELETE_OBJECT_PATH_REGEX.test(pathValue);
}

export async function uploadContributionAudio(
    blob: Blob,
    filename: string,
    useAdminToken: boolean = false
): Promise<{ path: string; publicUrl: string }> {
    const { url, anonKey } = getBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kho lưu trữ âm thanh trực tuyến.');
    }
    const validation = validateAudioFileOrBlob(blob, filename);
    if (!validation.valid) {
        throw new Error(validation.error || 'Định dạng âm thanh không được hỗ trợ.');
    }
    const contentType = validation.contentType;
    const objectPath = cleanAudioObjectName(filename, contentType);
    if (!SAFE_UPLOAD_OBJECT_PATH_REGEX.test(objectPath) || objectPath.includes('..')) {
        throw new Error('Tên tệp âm thanh không hợp lệ.');
    }
    const token = useAdminToken ? await getAdminBearerToken() : anonKey;
    const uploadUrl = `${url}/storage/v1/object/${STORAGE_BUCKET}/${objectPath}`;

    const res = await fetchWithTimeout(
        uploadUrl,
        {
            method: 'POST',
            headers: {
                apikey: anonKey,
                Authorization: `Bearer ${token}`,
                'Content-Type': contentType,
                'cache-control': 'max-age=31536000',
                'x-upsert': 'false'
            },
            body: blob
        },
        APP_CONFIG.UPLOAD_TIMEOUT_MS
    );

    if (!res.ok) {
        const msg = await parseErrorMessage(res, 'Không thể tải tệp âm thanh lên hệ thống.');
        throw new Error(msg);
    }

    return {
        path: objectPath,
        publicUrl: `${url}/storage/v1/object/public/${STORAGE_BUCKET}/${objectPath}`
    };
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
    return uploadContributionAudio(blob, resolvedFilename, true);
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
    const { url } = getBaseConfig();
    const supportsAudioPath = isDictionaryColumnSupported(url, 'audio_path');
    const nextPath = cleanNext ? (extractAudioStoragePathFromUrl(cleanNext) || '') : '';
    const onlyIfEmpty = Boolean(options?.onlyIfAudioEmpty);

    const runPatch = async (patch: Partial<Omit<SupabaseDictionaryRow, 'id'>>): Promise<SupabaseDictionaryRow> => {
        if (!onlyIfEmpty) {
            const rows = await restRequest<SupabaseDictionaryRow[]>(
                `dictionary_entries?id=eq.${encodeURIComponent(String(entryId))}&select=*`,
                {
                    method: 'PATCH',
                    requireAdmin: true,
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
        const rows = await restRequest<SupabaseDictionaryRow[]>(
            `dictionary_entries?id=eq.${encodeURIComponent(String(entryId))}&or=(audio_url.is.null,audio_url.eq.)&select=*`,
            {
                method: 'PATCH',
                requireAdmin: true,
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

export async function submitSupabaseContribution(data: {
    type: 'vocab' | 'voice';
    entryKind?: EntryKindOption;
    vietnamese?: string;
    xodang?: string;
    pronunciation?: string;
    readingContent?: string;
    contributorName?: string;
    filename?: string;
    blob?: Blob | null;
}): Promise<{ id: string; audioUrl: string }> {
    let audioPath = '';
    let audioUrl = '';

    if (data.blob) {
        const uploaded = await uploadContributionAudio(data.blob, data.filename || `${data.type}.webm`, false);
        audioPath = uploaded.path;
        audioUrl = uploaded.publicUrl;
    }

    const payload = {
        type: data.type,
        entry_kind: data.entryKind || 'word',
        vietnamese: (data.vietnamese || '').normalize('NFC').trim(),
        xodang: (data.xodang || '').normalize('NFC').trim(),
        pronunciation: (data.pronunciation || '').normalize('NFC').trim(),
        reading_content: (data.readingContent || '').normalize('NFC').trim(),
        contributor_name: (data.contributorName || '').normalize('NFC').trim(),
        audio_path: audioPath,
        audio_url: audioUrl,
        status: 'pending'
    };

    await restRequest<void>(
        'contributions',
        {
            method: 'POST',
            body: payload,
            headers: { Prefer: 'return=minimal' },
            timeoutMs: APP_CONFIG.UPLOAD_TIMEOUT_MS
        }
    );

    return {
        id: '',
        audioUrl
    };
}

const DICTIONARY_PUBLIC_COLUMNS = 'id,source_index,viet,ethnic,vov4_variant,entry_kind,pronunciation,audio_url,example_viet,example_ethnic,is_hidden';

export async function fetchSupabaseDictionaryEntriesSince(sinceIso: string): Promise<SupabaseDictionaryRow[]> {
    const cleanSince = (sinceIso || '').trim();
    if (!cleanSince) return [];
    const { url, anonKey } = getBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kết nối máy chủ trực tuyến.');
    }

    const pageSize = 500;
    const maxPages = 10;
    const all: SupabaseDictionaryRow[] = [];

    for (let page = 0; page < maxPages; page++) {
        const start = page * pageSize;
        const end = start + pageSize - 1;
        const res = await fetchWithTimeout(
            `${url}/rest/v1/dictionary_entries?select=${DICTIONARY_PUBLIC_COLUMNS}&updated_at=gt.${encodeURIComponent(cleanSince)}&order=updated_at.asc,id.asc`,
            {
                method: 'GET',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${anonKey}`,
                    Range: `${start}-${end}`
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
        if (res.status === 416) {
            break;
        }
        if (!res.ok) {
            const msg = await parseErrorMessage(res, `Lỗi đồng bộ tăng dần (${res.status})`);
            throw new Error(msg);
        }
        const text = await res.text();
        const parsed = text ? (JSON.parse(text) as SupabaseDictionaryRow[]) : [];
        const rows = Array.isArray(parsed) ? parsed : [];
        if (rows.length === 0) break;
        all.push(...rows);
        if (rows.length < pageSize) break;
    }

    return all;
}

export async function fetchSupabaseDictionarySignature(): Promise<string | null> {
    if (!isSupabaseConfigured()) return null;
    const { url, anonKey } = getBaseConfig();
    if (!url || !anonKey) return null;

    try {
        const res = await fetchWithTimeout(
            `${url}/rest/v1/dictionary_entries?select=id,updated_at&order=updated_at.desc,id.desc&limit=1`,
            {
                method: 'GET',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${anonKey}`,
                    Range: '0-0',
                    Prefer: 'count=exact'
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
        if (!res.ok) return null;
        const total = parseContentRangeTotal(res.headers?.get?.('content-range') ?? null);
        const text = await res.text();
        const rows = text ? (JSON.parse(text) as Array<{ id?: number; updated_at?: string }>) : [];
        const top = Array.isArray(rows) ? rows[0] : null;
        if (total === null && !top) return null;
        return `${total ?? ''}:${top?.id ?? ''}:${top?.updated_at ?? ''}`;
    } catch {
        return null;
    }
}

export async function fetchSupabaseDictionaryEntries(): Promise<SupabaseDictionaryRow[]> {
    const pageSize = 1000;
    const maxPages = 25;
    const { url, anonKey } = getBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kết nối máy chủ trực tuyến.');
    }

    const fetchPage = async (page: number, withCount: boolean): Promise<{ rows: SupabaseDictionaryRow[]; total: number | null }> => {
        const start = page * pageSize;
        const end = start + pageSize - 1;
        const headers: Record<string, string> = {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
            Range: `${start}-${end}`
        };
        if (withCount) {
            headers.Prefer = 'count=exact';
        }
        const res = await fetchWithTimeout(
            `${url}/rest/v1/dictionary_entries?select=${DICTIONARY_PUBLIC_COLUMNS}&order=id.asc`,
            { method: 'GET', headers },
            20000
        );
        if (!res.ok) {
            const msg = await parseErrorMessage(res, `Lỗi kết nối cơ sở dữ liệu (${res.status})`);
            throw new Error(msg);
        }
        const total = withCount ? parseContentRangeTotal(res.headers?.get?.('content-range') ?? null) : null;
        const text = await res.text();
        const parsed = text ? (JSON.parse(text) as SupabaseDictionaryRow[]) : [];
        return { rows: Array.isArray(parsed) ? parsed : [], total };
    };

    const first = await fetchPage(0, true);
    if (first.rows.length === 0 || first.rows.length < pageSize) {
        return first.rows;
    }

    if (first.total !== null && first.total > pageSize) {
        const totalPages = Math.min(maxPages, Math.ceil(first.total / pageSize));
        const pagesToFetch: number[] = [];
        for (let p = 1; p < totalPages; p++) {
            pagesToFetch.push(p);
        }
        const results = new Array<SupabaseDictionaryRow[]>(totalPages);
        results[0] = first.rows;
        const concurrency = 4;
        let cursor = 0;

        const worker = async (): Promise<void> => {
            while (cursor < pagesToFetch.length) {
                const page = pagesToFetch[cursor++];
                const chunk = await fetchPage(page, false);
                results[page] = chunk.rows;
            }
        };

        await Promise.all(
            Array.from({ length: Math.min(concurrency, pagesToFetch.length) }, () => worker())
        );

        const all: SupabaseDictionaryRow[] = [];
        for (const chunk of results) {
            if (chunk && chunk.length > 0) {
                all.push(...chunk);
            }
        }
        return all;
    }

    const all: SupabaseDictionaryRow[] = [...first.rows];
    for (let page = 1; page < maxPages; page++) {
        const chunk = await fetchPage(page, false);
        if (chunk.rows.length === 0) {
            break;
        }
        all.push(...chunk.rows);
        if (chunk.rows.length < pageSize) {
            break;
        }
    }

    return all;
}

export async function fetchSupabaseQuizItems(): Promise<SupabaseQuizRow[]> {
    const pageSize = 1000;
    const maxPages = 10;
    const fetchAllFromTable = async (tableName: 'quiz_questions' | 'quiz_items'): Promise<SupabaseQuizRow[]> => {
        const all: SupabaseQuizRow[] = [];
        for (let page = 0; page < maxPages; page++) {
            const offset = page * pageSize;
            const chunk = await restRequest<SupabaseQuizRow[]>(
                `${tableName}?select=*&order=id.asc&limit=${pageSize}&offset=${offset}`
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
    };

    try {
        return await fetchAllFromTable('quiz_questions');
    } catch {
        return await fetchAllFromTable('quiz_items');
    }
}

export async function fetchSupabaseGameItems(): Promise<SupabaseGameRow[]> {
    const rows = await restRequest<SupabaseGameRow[]>('game_items?select=*&order=id.asc');
    return Array.isArray(rows) ? rows : [];
}

export async function fetchSupabaseChatFaqs(): Promise<SupabaseChatFaqRow[]> {
    const rows = await restRequest<SupabaseChatFaqRow[]>('chat_faqs?select=*&order=id.asc');
    return Array.isArray(rows) ? rows : [];
}

export type SupabaseDictionaryHealthFilter =
    | 'ALL'
    | 'MISSING_AUDIO'
    | 'MISSING_PRONUNCIATION'
    | 'MISSING_EXAMPLE'
    | 'PENDING_REVIEW';

export interface SupabaseRecentDictionaryItem {
    id: number;
    viet: string;
    ethnic: string;
    entry_kind: EntryKindOption;
    status: string;
    updated_at: string;
}

export interface SupabaseLiveOverviewMetrics {
    dictTotal: number;
    dictWithAudio: number;
    dictWithPronunciation: number;
    dictWithExample: number;
    dictVerified: number;
    quizTotal: number;
    gameTotal: number;
    chatTotal: number;
    recentEntries: SupabaseRecentDictionaryItem[];
    fetchedAt: string;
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
    const { url, anonKey } = getBaseConfig();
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

export interface SupabaseDictionaryPageParams {
    page: number;
    pageSize: number;
    search?: string;
    kind?: EntryKindOption | 'ALL';
    status?: string;
    topic?: string;
    audioOnly?: boolean;
    healthFilter?: SupabaseDictionaryHealthFilter;
    showHidden?: boolean;
}

export interface SupabaseDictionaryPageResult {
    rows: SupabaseDictionaryRow[];
    total: number;
}

export async function fetchSupabaseDictionaryPage(
    params: SupabaseDictionaryPageParams
): Promise<SupabaseDictionaryPageResult> {
    const { url, anonKey } = getBaseConfig();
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
    const rows = await restRequest<SupabaseDictionaryRow[]>(
        `dictionary_entries?select=*&id=eq.${encodeURIComponent(String(Math.floor(id)))}&limit=1`,
        { requireAdmin: true }
    );
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function findSupabaseDictionaryBySourceIndex(
    sourceIndex: number
): Promise<SupabaseDictionaryRow | null> {
    if (!Number.isFinite(sourceIndex) || sourceIndex <= 0) return null;
    const rows = await restRequest<SupabaseDictionaryRow[]>(
        `dictionary_entries?select=*&source_index=eq.${encodeURIComponent(String(Math.floor(sourceIndex)))}&limit=1`,
        { requireAdmin: true }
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
    const rows = await restRequest<SupabaseDictionaryRow[]>(
        `dictionary_entries?select=id,source_index,viet,ethnic,entry_kind,pronunciation,audio_url,example_viet,example_ethnic,topic,dak_to_variant,vov4_variant,status,is_hidden&viet=ilike.${encodeURIComponent(cleanViet)}&ethnic=ilike.${encodeURIComponent(cleanEthnic)}&limit=1`,
        { requireAdmin: true }
    );
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function countSupabasePendingContributions(): Promise<number> {
    const { url, anonKey } = getBaseConfig();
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
        const chunk = await restRequest<SupabaseContributionRow[]>(
            `contributions?select=*${filter}&order=created_at.desc,id.desc`,
            {
                requireAdmin: true,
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
    const result = await restRequest<number>('rpc/approve_contribution', {
        method: 'POST',
        requireAdmin: true,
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
    await restRequest<unknown>('rpc/reject_contribution', {
        method: 'POST',
        requireAdmin: true,
        body: {
            p_id: contributionId,
            p_note: reviewNote.normalize('NFC').trim().slice(0, 500)
        }
    });
}

async function deleteContributionAudioBestEffort(audioPath: string): Promise<void> {
    const trimmed = audioPath.trim();
    if (!isSafeAudioStoragePath(trimmed) || !isSupabaseConfigured()) return;
    const { url, anonKey } = getBaseConfig();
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

export async function deleteSupabaseContribution(
    contributionId: string
): Promise<void> {
    const deletedRows = await restRequest<Array<{ audio_path?: string }> | undefined>(
        `contributions?id=eq.${encodeURIComponent(contributionId)}&select=audio_path`,
        {
            method: 'DELETE',
            requireAdmin: true,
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
    const { url } = getBaseConfig();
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
        restRequest<SupabaseDictionaryRow[]>('dictionary_entries?select=*', {
            method: 'POST',
            requireAdmin: true,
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
    const { url } = getBaseConfig();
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
        restRequest<SupabaseDictionaryRow[]>(
            `dictionary_entries?id=eq.${encodeURIComponent(String(id))}&select=*`,
            {
                method: 'PATCH',
                requireAdmin: true,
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
    await restRequest<unknown>(
        `dictionary_entries?id=eq.${encodeURIComponent(String(id))}`,
        {
            method: 'DELETE',
            requireAdmin: true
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
        await restRequest<void>('dictionary_entries', {
            method: 'POST',
            requireAdmin: true,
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
        await restRequest<void>(`dictionary_entries?id=in.(${idList})`, {
            method: 'PATCH',
            requireAdmin: true,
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
        await restRequest<void>(`dictionary_entries?id=in.(${idList})`, {
            method: 'DELETE',
            requireAdmin: true
        });
    }

    return cleanIds.length;
}

export async function createSupabaseQuizItem(item: SupabaseQuizRow): Promise<SupabaseQuizRow> {
    const rows = await restRequest<SupabaseQuizRow[]>(
        'quiz_items?select=*',
        {
            method: 'POST',
            requireAdmin: true,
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
    const rows = await restRequest<SupabaseQuizRow[]>(
        `quiz_items?id=eq.${encodeURIComponent(id)}&select=*`,
        {
            method: 'PATCH',
            requireAdmin: true,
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
    await restRequest<unknown>(
        `quiz_items?id=eq.${encodeURIComponent(id)}`,
        {
            method: 'DELETE',
            requireAdmin: true
        }
    );
}

export async function createSupabaseGameItem(item: SupabaseGameRow): Promise<SupabaseGameRow> {
    const rows = await restRequest<SupabaseGameRow[]>(
        'game_items?select=*',
        {
            method: 'POST',
            requireAdmin: true,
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
    const rows = await restRequest<SupabaseGameRow[]>(
        `game_items?id=eq.${encodeURIComponent(id)}&select=*`,
        {
            method: 'PATCH',
            requireAdmin: true,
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
    await restRequest<unknown>(
        `game_items?id=eq.${encodeURIComponent(id)}`,
        {
            method: 'DELETE',
            requireAdmin: true
        }
    );
}

export async function createSupabaseChatFaq(item: {
    question: string;
    answer: string;
}): Promise<SupabaseChatFaqRow> {
    const rows = await restRequest<SupabaseChatFaqRow[]>(
        'chat_faqs?select=*',
        {
            method: 'POST',
            requireAdmin: true,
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
    const rows = await restRequest<SupabaseChatFaqRow[]>(
        `chat_faqs?id=eq.${encodeURIComponent(String(id))}&select=*`,
        {
            method: 'PATCH',
            requireAdmin: true,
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
    await restRequest<unknown>(
        `chat_faqs?id=eq.${encodeURIComponent(String(id))}`,
        {
            method: 'DELETE',
            requireAdmin: true
        }
    );
}

export async function upsertSupabaseP0Review(item: SupabaseP0ReviewRow): Promise<void> {
    await restRequest<unknown>(
        'p0_reviews?on_conflict=id',
        {
            method: 'POST',
            requireAdmin: true,
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
                ...item,
                updated_at: new Date().toISOString()
            }
        }
    );
}

export async function fetchSupabaseP0Reviews(): Promise<SupabaseP0ReviewRow[]> {
    const rows = await restRequest<SupabaseP0ReviewRow[]>(
        'p0_reviews?select=*&order=id.asc',
        { requireAdmin: true }
    );
    return Array.isArray(rows) ? rows : [];
}

export async function upsertSupabaseKwicDecision(item: SupabaseKwicDecisionRow): Promise<void> {
    await restRequest<unknown>(
        'kwic_decisions?on_conflict=stt',
        {
            method: 'POST',
            requireAdmin: true,
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
                ...item,
                updated_at: new Date().toISOString()
            }
        }
    );
}

export async function fetchSupabaseKwicDecisions(): Promise<SupabaseKwicDecisionRow[]> {
    const rows = await restRequest<SupabaseKwicDecisionRow[]>(
        'kwic_decisions?select=*&order=stt.asc',
        { requireAdmin: true }
    );
    return Array.isArray(rows) ? rows : [];
}
