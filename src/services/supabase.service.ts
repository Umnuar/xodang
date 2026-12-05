import { APP_CONFIG } from '@/shared/constants/config';

export type EntryKindOption = 'word' | 'phrase' | 'sentence';
export type ContributionStatusOption = 'pending' | 'approved' | 'rejected';

export interface SupabaseAdminSession {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    email: string;
}

export interface SupabaseDictionaryRow {
    id: number;
    source_index: number | null;
    viet: string;
    ethnic: string;
    entry_kind: EntryKindOption;
    pronunciation: string;
    audio_url: string;
    example_viet: string;
    example_ethnic: string;
    topic: string;
    dak_to_variant: string;
    vov4_variant: string;
    status: string;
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

function getSessionStorageSafely(): Storage | null {
    try {
        return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    } catch {
        return null;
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
            expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : 0,
            email: parsed.email
        };
    } catch {
        return null;
    }
}

function saveAdminSession(session: SupabaseAdminSession | null): void {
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
    return Boolean(session && session.accessToken && session.email);
}

export function getCurrentAdminEmail(): string | null {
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

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
    try {
        const text = await response.text();
        if (!text) return humanizeSupabaseError('', response.status, fallback);
        const parsed = JSON.parse(text) as {
            msg?: string;
            error_description?: string;
            message?: string;
            error?: string;
            code?: string;
            details?: string;
        };
        const raw = [parsed.code, parsed.error_description, parsed.message, parsed.msg, parsed.error, parsed.details]
            .filter(Boolean)
            .join(' ');
        return humanizeSupabaseError(raw, response.status, fallback);
    } catch {
        return humanizeSupabaseError('', response.status, fallback);
    }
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

export async function refreshAdminSessionIfNeeded(): Promise<SupabaseAdminSession | null> {
    if (!isSupabaseConfigured()) return null;
    const current = getStoredAdminSession();
    if (!current) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!current.expiresAt || current.expiresAt > nowSec + 60) {
        return current;
    }
    if (!current.refreshToken) {
        saveAdminSession(null);
        return null;
    }

    const { url, anonKey } = getBaseConfig();
    try {
        const res = await fetchWithTimeout(
            `${url}/auth/v1/token?grant_type=refresh_token`,
            {
                method: 'POST',
                headers: {
                    apikey: anonKey,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ refresh_token: current.refreshToken })
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
        if (!res.ok) {
            saveAdminSession(null);
            return null;
        }
        const data = (await res.json()) as {
            access_token?: string;
            refresh_token?: string;
            expires_in?: number;
            user?: { email?: string };
        };
        if (!data.access_token) {
            saveAdminSession(null);
            return null;
        }
        const next: SupabaseAdminSession = {
            accessToken: data.access_token,
            refreshToken: data.refresh_token || current.refreshToken,
            expiresAt: Math.floor(Date.now() / 1000) + (Number(data.expires_in) || 3600),
            email: data.user?.email || current.email
        };
        saveAdminSession(next);
        return next;
    } catch {
        return current;
    }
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
        user?: { email?: string };
    };
    const token = authPayload.access_token || '';
    const resolvedEmail = (authPayload.user?.email || cleanEmail).toLowerCase();
    if (!token) {
        throw new Error('Không nhận được phiên đăng nhập hợp lệ. Vui lòng thử lại.');
    }

    const adminCheckRes = await fetchWithTimeout(
        `${url}/rest/v1/admin_users?email=eq.${encodeURIComponent(resolvedEmail)}&select=email,display_name&limit=1`,
        {
            method: 'GET',
            headers: {
                apikey: anonKey,
                Authorization: `Bearer ${token}`
            }
        },
        APP_CONFIG.REQUEST_TIMEOUT_MS
    );

    if (!adminCheckRes.ok) {
        throw new Error('Không thể xác minh quyền quản trị viên. Vui lòng thử lại sau.');
    }

    const adminRows = (await adminCheckRes.json()) as Array<{ email: string }>;
    if (!Array.isArray(adminRows) || adminRows.length === 0) {
        throw new Error('Tài khoản này chưa được cấp quyền quản trị. Vui lòng liên hệ người phụ trách hệ thống.');
    }

    const session: SupabaseAdminSession = {
        accessToken: token,
        refreshToken: authPayload.refresh_token || '',
        expiresAt: Math.floor(Date.now() / 1000) + (Number(authPayload.expires_in) || 3600),
        email: resolvedEmail
    };
    saveAdminSession(session);
    return session;
}

export async function signOutAdmin(): Promise<void> {
    const session = getStoredAdminSession();
    saveAdminSession(null);
    if (!session || !isSupabaseConfigured()) return;
    const { url, anonKey } = getBaseConfig();
    try {
        await fetchWithTimeout(
            `${url}/auth/v1/logout`,
            {
                method: 'POST',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${session.accessToken}`
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
    } catch {
        return;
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

    let res: Response;
    try {
        res = await fetchWithTimeout(
            `${url}/rest/v1/${pathAndQuery}`,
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

    if (!res.ok) {
        if (res.status === 401 && options.requireAdmin) {
            saveAdminSession(null);
        }
        const msg = await parseErrorMessage(res, 'Không thể đồng bộ dữ liệu với máy chủ. Vui lòng thử lại sau.');
        throw new Error(msg);
    }

    const text = await res.text();
    if (!text) {
        return undefined as unknown as T;
    }
    return JSON.parse(text) as T;
}

function cleanAudioObjectName(filename: string): string {
    const base = (filename || 'audio')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '');
    const safeBase = base || 'audio.webm';
    const rand = Math.random().toString(36).slice(2, 8);
    return `uploads/${Date.now()}_${rand}_${safeBase}`;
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
    const objectPath = cleanAudioObjectName(filename);
    const token = useAdminToken ? await getAdminBearerToken() : anonKey;
    const uploadUrl = `${url}/storage/v1/object/${STORAGE_BUCKET}/${objectPath}`;

    const contentType = (blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const res = await fetchWithTimeout(
        uploadUrl,
        {
            method: 'POST',
            headers: {
                apikey: anonKey,
                Authorization: `Bearer ${token}`,
                'Content-Type': contentType,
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

export async function fetchSupabaseDictionaryEntries(): Promise<SupabaseDictionaryRow[]> {
    const all: SupabaseDictionaryRow[] = [];
    const pageSize = 1000;
    const maxPages = 25;

    for (let page = 0; page < maxPages; page++) {
        const start = page * pageSize;
        const end = start + pageSize - 1;
        const chunk = await restRequest<SupabaseDictionaryRow[]>(
            'dictionary_entries?select=*&order=id.asc',
            {
                headers: {
                    Range: `${start}-${end}`
                },
                timeoutMs: 20000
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

export async function fetchSupabaseQuizItems(): Promise<SupabaseQuizRow[]> {
    const rows = await restRequest<SupabaseQuizRow[]>('quiz_items?select=*&order=id.asc');
    return Array.isArray(rows) ? rows : [];
}

export async function fetchSupabaseGameItems(): Promise<SupabaseGameRow[]> {
    const rows = await restRequest<SupabaseGameRow[]>('game_items?select=*&order=id.asc');
    return Array.isArray(rows) ? rows : [];
}

export async function fetchSupabaseChatFaqs(): Promise<SupabaseChatFaqRow[]> {
    const rows = await restRequest<SupabaseChatFaqRow[]>('chat_faqs?select=*&order=id.asc');
    return Array.isArray(rows) ? rows : [];
}

export interface SupabaseDictionaryPageParams {
    page: number;
    pageSize: number;
    search?: string;
    kind?: EntryKindOption | 'ALL';
    status?: string;
    audioOnly?: boolean;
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
    if (params.kind && params.kind !== 'ALL') {
        queryParts.push(`entry_kind=eq.${encodeURIComponent(params.kind)}`);
    }
    if (params.status && params.status !== 'ALL') {
        queryParts.push(`status=eq.${encodeURIComponent(params.status)}`);
    }
    const cleanSearch = sanitizePostgrestPattern(params.search || '');
    if (cleanSearch) {
        const pattern = encodeURIComponent(`*${cleanSearch}*`);
        queryParts.push(
            `or=(viet.ilike.${pattern},ethnic.ilike.${pattern},pronunciation.ilike.${pattern},dak_to_variant.ilike.${pattern},vov4_variant.ilike.${pattern},topic.ilike.${pattern},example_viet.ilike.${pattern},example_ethnic.ilike.${pattern})`
        );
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

    let res: Response;
    try {
        res = await fetchWithTimeout(
            `${url}/rest/v1/contributions?select=id&status=eq.pending`,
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
    status: ContributionStatusOption | 'all' = 'pending'
): Promise<SupabaseContributionRow[]> {
    const filter = status === 'all' ? '' : `&status=eq.${encodeURIComponent(status)}`;
    const rows = await restRequest<SupabaseContributionRow[]>(
        `contributions?select=*${filter}&order=created_at.desc&limit=${SUPABASE_CONTRIBUTIONS_LIMIT}`,
        { requireAdmin: true }
    );
    return Array.isArray(rows) ? rows : [];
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
    const email = getCurrentAdminEmail() || '';
    await restRequest<unknown>(
        `contributions?id=eq.${encodeURIComponent(contributionId)}`,
        {
            method: 'PATCH',
            requireAdmin: true,
            body: {
                status: 'rejected',
                review_note: reviewNote.normalize('NFC').trim(),
                reviewed_by: email,
                reviewed_at: new Date().toISOString()
            }
        }
    );
}

export async function deleteSupabaseContribution(contributionId: string): Promise<void> {
    await restRequest<unknown>(
        `contributions?id=eq.${encodeURIComponent(contributionId)}`,
        {
            method: 'DELETE',
            requireAdmin: true
        }
    );
}

export async function createSupabaseDictionaryEntry(
    entry: Omit<SupabaseDictionaryRow, 'id' | 'created_at' | 'updated_at'>
): Promise<SupabaseDictionaryRow> {
    const rows = await restRequest<SupabaseDictionaryRow[]>(
        'dictionary_entries?select=*',
        {
            method: 'POST',
            requireAdmin: true,
            headers: { Prefer: 'return=representation' },
            body: {
                ...entry,
                viet: entry.viet.normalize('NFC').trim(),
                ethnic: entry.ethnic.normalize('NFC').trim(),
                updated_at: new Date().toISOString()
            }
        }
    );
    return rows[0];
}

export async function updateSupabaseDictionaryEntry(
    id: number,
    patch: Partial<Omit<SupabaseDictionaryRow, 'id'>>
): Promise<SupabaseDictionaryRow> {
    const rows = await restRequest<SupabaseDictionaryRow[]>(
        `dictionary_entries?id=eq.${encodeURIComponent(String(id))}&select=*`,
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

export async function deleteSupabaseDictionaryEntry(id: number): Promise<void> {
    await restRequest<unknown>(
        `dictionary_entries?id=eq.${encodeURIComponent(String(id))}`,
        {
            method: 'DELETE',
            requireAdmin: true
        }
    );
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

export async function upsertSupabaseQuizItem(item: SupabaseQuizRow): Promise<SupabaseQuizRow> {
    const rows = await restRequest<SupabaseQuizRow[]>(
        'quiz_items?on_conflict=id&select=*',
        {
            method: 'POST',
            requireAdmin: true,
            headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
            body: {
                ...item,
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

export async function upsertSupabaseGameItem(item: SupabaseGameRow): Promise<SupabaseGameRow> {
    const rows = await restRequest<SupabaseGameRow[]>(
        'game_items?on_conflict=id&select=*',
        {
            method: 'POST',
            requireAdmin: true,
            headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
            body: {
                ...item,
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
