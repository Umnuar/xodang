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

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
    try {
        const text = await response.text();
        if (!text) return fallback;
        const parsed = JSON.parse(text) as {
            msg?: string;
            error_description?: string;
            message?: string;
            error?: string;
        };
        return parsed.error_description || parsed.message || parsed.msg || parsed.error || fallback;
    } catch {
        return fallback;
    }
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
        throw new Error('Chưa cấu hình kết nối Supabase cho ứng dụng.');
    }
    const cleanEmail = email.trim().toLowerCase();
    const { url, anonKey } = getBaseConfig();

    const authRes = await fetchWithTimeout(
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

    if (!authRes.ok) {
        const msg = await parseErrorMessage(authRes, 'Email hoặc mật khẩu không chính xác.');
        throw new Error(msg.includes('Invalid login credentials') ? 'Email hoặc mật khẩu không chính xác.' : msg);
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
        throw new Error('Không nhận được phiên đăng nhập hợp lệ.');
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
        throw new Error('Không thể xác minh quyền quản trị viên.');
    }

    const adminRows = (await adminCheckRes.json()) as Array<{ email: string }>;
    if (!Array.isArray(adminRows) || adminRows.length === 0) {
        throw new Error('Tài khoản này chưa được cấp quyền quản trị (admin_users).');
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
        method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
        body?: unknown;
        requireAdmin?: boolean;
        headers?: Record<string, string>;
        timeoutMs?: number;
    } = {}
): Promise<T> {
    const { url, anonKey } = getBaseConfig();
    if (!url || !anonKey) {
        throw new Error('Chưa cấu hình kết nối Supabase.');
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

    const res = await fetchWithTimeout(
        `${url}/rest/v1/${pathAndQuery}`,
        {
            method: options.method || 'GET',
            headers,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined
        },
        options.timeoutMs || APP_CONFIG.REQUEST_TIMEOUT_MS
    );

    if (!res.ok) {
        if (res.status === 401 && options.requireAdmin) {
            saveAdminSession(null);
        }
        const msg = await parseErrorMessage(res, `Lỗi kết nối cơ sở dữ liệu (${res.status})`);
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
        throw new Error('Chưa cấu hình Supabase Storage.');
    }
    const objectPath = cleanAudioObjectName(filename);
    const token = useAdminToken ? await getAdminBearerToken() : anonKey;
    const uploadUrl = `${url}/storage/v1/object/${STORAGE_BUCKET}/${objectPath}`;

    const res = await fetchWithTimeout(
        uploadUrl,
        {
            method: 'POST',
            headers: {
                apikey: anonKey,
                Authorization: `Bearer ${token}`,
                'Content-Type': blob.type || 'audio/webm',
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

    const inserted = await restRequest<SupabaseContributionRow[]>(
        'contributions?select=id,audio_url',
        {
            method: 'POST',
            body: payload,
            headers: { Prefer: 'return=representation' },
            timeoutMs: APP_CONFIG.UPLOAD_TIMEOUT_MS
        }
    );

    const first = Array.isArray(inserted) ? inserted[0] : null;
    return {
        id: first?.id || '',
        audioUrl: first?.audio_url || audioUrl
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

export async function listSupabaseContributions(
    status: ContributionStatusOption | 'all' = 'pending'
): Promise<SupabaseContributionRow[]> {
    const filter = status === 'all' ? '' : `&status=eq.${encodeURIComponent(status)}`;
    const rows = await restRequest<SupabaseContributionRow[]>(
        `contributions?select=*${filter}&order=created_at.desc&limit=500`,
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
