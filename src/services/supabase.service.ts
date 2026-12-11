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

export const STORAGE_BUCKET = 'contributions-audio';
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

export const LEGACY_TO_MODERN_TABLE_ALIASES: Record<string, string> = {
    p0_reviews: 'quality_reviews',
    quiz_items: 'quiz_questions',
    game_items: 'practice_cards',
    contributions: 'community_contributions',
    chat_faqs: 'assistant_faqs'
};
const resolvedTableNames = new Map<string, string>();

export function clearResolvedTableNames(): void {
    resolvedTableNames.clear();
}

export function resolveTableInPath(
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

export function isMissingTableResponse(status: number, bodyText: string, tableName: string): boolean {
    if (status !== 404) return false;
    const lower = (bodyText || '').toLowerCase();
    const mentionsMissingCode =
        lower.includes('pgrst205') ||
        lower.includes('42p01') ||
        lower.includes('could not find the table');
    if (!mentionsMissingCode) return false;
    return !tableName || lower.includes(tableName.toLowerCase()) || lower.includes('pgrst205');
}

export function getSupabaseBaseConfig(): { url: string; anonKey: string } {
    return {
        url: (APP_CONFIG.SUPABASE_URL || '').replace(/\/+$/, ''),
        anonKey: (APP_CONFIG.SUPABASE_ANON_KEY || '').trim()
    };
}

export function isSupabaseConfigured(): boolean {
    const { url, anonKey } = getSupabaseBaseConfig();
    return Boolean(url && anonKey && !url.includes('YOUR_SUPABASE_') && !anonKey.includes('YOUR_SUPABASE_'));
}

export function isSafeAudioStoragePath(pathValue: string): boolean {
    if (!pathValue || pathValue.length > 500) return false;
    if (pathValue.includes('..') || pathValue.includes('\\') || pathValue.startsWith('/')) return false;
    return SAFE_DELETE_OBJECT_PATH_REGEX.test(pathValue);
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
    const { url } = getSupabaseBaseConfig();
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

export async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timerId);
    }
}

export function humanizeSupabaseError(rawMessage: string, status: number, fallback: string): string {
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

export class SupabaseRestError extends Error {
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

export async function parseErrorDetails(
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

export async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
    const details = await parseErrorDetails(response, fallback);
    return details.message;
}

export function parseContentRangeTotal(contentRange: string | null): number | null {
    if (!contentRange) return null;
    const match = /\/(\d+)$/.exec(contentRange.trim());
    if (!match) return null;
    const num = Number.parseInt(match[1], 10);
    return Number.isFinite(num) ? num : null;
}

export function sanitizePostgrestPattern(raw: string): string {
    return raw
        .normalize('NFC')
        .replace(/[(),*%\\]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export async function supabaseRestRequest<T>(
    pathAndQuery: string,
    options: {
        method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'HEAD';
        body?: unknown;
        bearerToken?: string;
        onUnauthorized?: (token: string) => void;
        headers?: Record<string, string>;
        timeoutMs?: number;
    } = {}
): Promise<T> {
    const { url, anonKey } = getSupabaseBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kết nối máy chủ dữ liệu trực tuyến.');
    }
    const token = options.bearerToken || anonKey;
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
        if (res.status === 401 && options.onUnauthorized) {
            options.onUnauthorized(token);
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

export async function uploadStorageAudio(
    blob: Blob,
    filename: string,
    bearerToken?: string
): Promise<{ path: string; publicUrl: string }> {
    const { url, anonKey } = getSupabaseBaseConfig();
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
    const token = bearerToken || anonKey;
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

export async function uploadContributionAudio(
    blob: Blob,
    filename: string
): Promise<{ path: string; publicUrl: string }> {
    return uploadStorageAudio(blob, filename);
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
        const uploaded = await uploadContributionAudio(data.blob, data.filename || `${data.type}.webm`);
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

    await supabaseRestRequest<void>(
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
    const { url, anonKey } = getSupabaseBaseConfig();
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
    const { url, anonKey } = getSupabaseBaseConfig();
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
    const { url, anonKey } = getSupabaseBaseConfig();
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
            const chunk = await supabaseRestRequest<SupabaseQuizRow[]>(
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
    const rows = await supabaseRestRequest<SupabaseGameRow[]>('game_items?select=*&order=id.asc');
    return Array.isArray(rows) ? rows : [];
}

export async function fetchSupabaseChatFaqs(): Promise<SupabaseChatFaqRow[]> {
    const rows = await supabaseRestRequest<SupabaseChatFaqRow[]>('chat_faqs?select=*&order=id.asc');
    return Array.isArray(rows) ? rows : [];
}

// Lazy compatibility wrapper for tests importing signInAdmin from supabase.service without creating a static cycle.
export async function signInAdmin(email: string, password: string): Promise<SupabaseAdminSession> {
    const mod = await import('./supabase-admin.service');
    return mod.signInAdmin(email, password);
}
