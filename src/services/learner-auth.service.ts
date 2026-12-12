import { APP_CONFIG } from '@/shared/constants/config';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { eventBus } from '@/utils/event-bus';
import { getStorageItem, removeStorageItem, setStorageItem } from './storage.service';
import {
    fetchWithTimeout,
    getSupabaseBaseConfig,
    humanizeSupabaseError,
    isSupabaseConfigured,
    parseErrorDetails
} from './supabase.service';
import type { LearnerSession } from './learner-types';

export const LEARNER_AUTH_EVENT = 'learner:auth-change';
const REFRESH_LEEWAY_SECONDS = 60;
const MIN_PASSWORD_LENGTH = 6;

let inFlightRefreshPromise: Promise<LearnerSession | null> | null = null;
let learnerSessionEpoch = 0;

interface SupabaseAuthTokenPayload {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    expires_at?: number;
    user?: {
        id?: string;
        email?: string;
    };
    session?: {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        expires_at?: number;
        user?: { id?: string; email?: string };
    } | null;
}

function isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function parseSessionPayload(data: SupabaseAuthTokenPayload, fallbackEmail: string = '', fallbackUserId: string = ''): LearnerSession | null {
    const src = data.session && typeof data.session === 'object' ? data.session : data;
    const accessToken = typeof src.access_token === 'string' ? src.access_token.trim() : '';
    const refreshToken = typeof src.refresh_token === 'string' ? src.refresh_token.trim() : '';
    const userId = (src.user?.id || data.user?.id || fallbackUserId || '').trim();
    const email = (src.user?.email || data.user?.email || fallbackEmail || '').trim().toLowerCase();

    if (!accessToken || !userId || !email) {
        return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expiresIn = Number(src.expires_in);
    const rawExpiresAt = Number(src.expires_at);
    const expiresAt =
        Number.isFinite(rawExpiresAt) && rawExpiresAt > nowSec
            ? Math.floor(rawExpiresAt)
            : Number.isFinite(expiresIn) && expiresIn > 0
                ? nowSec + Math.floor(expiresIn)
                : nowSec + 3600;

    return {
        accessToken,
        refreshToken,
        expiresAt,
        userId,
        email
    };
}

function saveLearnerSession(session: LearnerSession | null, emitEvent: boolean = true): void {
    if (!session) {
        removeStorageItem(STORAGE_KEYS.LEARNER_SESSION);
    } else {
        setStorageItem(STORAGE_KEYS.LEARNER_SESSION, session);
    }
    if (emitEvent) {
        eventBus.emit(LEARNER_AUTH_EVENT, session);
    }
}

function humanizeLearnerAuthError(rawBody: string, rawMessage: string, status: number, fallback: string): string {
    const combined = `${rawBody} ${rawMessage}`.toLowerCase();
    if (combined.includes('user already registered') || combined.includes('already been registered')) {
        return 'Email này đã được đăng ký. Vui lòng chuyển sang Đăng nhập hoặc dùng email khác.';
    }
    if (combined.includes('email not confirmed')) {
        return 'Tài khoản chưa xác nhận email. Vui lòng kiểm tra hộp thư để kích hoạt trước khi đăng nhập.';
    }
    if (combined.includes('weak_password') || combined.includes('password should be at least')) {
        return `Mật khẩu cần tối thiểu ${MIN_PASSWORD_LENGTH} ký tự.`;
    }
    if (status === 429 || combined.includes('rate limit')) {
        return 'Bạn thao tác quá nhanh. Vui lòng đợi ít phút rồi thử lại.';
    }
    if (status === 401 || combined.includes('jwt expired') || combined.includes('invalid jwt')) {
        return 'Phiên học tập đã hết hạn. Vui lòng đăng nhập lại.';
    }
    return humanizeSupabaseError(rawMessage || rawBody, status, fallback);
}

export function getLearnerSession(): LearnerSession | null {
    const parsed = getStorageItem<Partial<LearnerSession> | null>(STORAGE_KEYS.LEARNER_SESSION, null);
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.accessToken !== 'string' || !parsed.accessToken.trim()) return null;
    if (typeof parsed.userId !== 'string' || !parsed.userId.trim()) return null;
    if (typeof parsed.email !== 'string' || !parsed.email.trim()) return null;
    return {
        accessToken: parsed.accessToken,
        refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : '',
        expiresAt: typeof parsed.expiresAt === 'number' && Number.isFinite(parsed.expiresAt) ? parsed.expiresAt : 0,
        userId: parsed.userId,
        email: parsed.email
    };
}

export function isLearnerAuthenticated(): boolean {
    const session = getLearnerSession();
    if (!session) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    return session.expiresAt > nowSec || Boolean(session.refreshToken);
}

export function onLearnerAuthChange(cb: (session: LearnerSession | null) => void): () => void {
    return eventBus.on<LearnerSession | null>(LEARNER_AUTH_EVENT, cb);
}

export async function signUpLearner(
    email: string,
    password: string,
    displayName: string
): Promise<{ session: LearnerSession | null; requiresEmailConfirmation: boolean }> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (displayName || '').normalize('NFC').trim().slice(0, 120) || 'Người học Xơ Đăng';

    if (!isValidEmail(cleanEmail)) {
        throw new Error('Địa chỉ email chưa hợp lệ. Vui lòng kiểm tra lại.');
    }
    if (!password || password.length < MIN_PASSWORD_LENGTH) {
        throw new Error(`Mật khẩu cần tối thiểu ${MIN_PASSWORD_LENGTH} ký tự.`);
    }
    if (!isSupabaseConfigured()) {
        throw new Error('Chưa cấu hình kết nối máy chủ tài khoản trực tuyến.');
    }

    const { url, anonKey } = getSupabaseBaseConfig();
    let res: Response;
    try {
        res = await fetchWithTimeout(
            `${url}/auth/v1/signup`,
            {
                method: 'POST',
                headers: {
                    apikey: anonKey,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    email: cleanEmail,
                    password,
                    data: { display_name: cleanName }
                })
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
    } catch (err: unknown) {
        const raw = err instanceof Error ? err.message : '';
        throw new Error(humanizeSupabaseError(raw, 0, 'Không thể kết nối máy chủ đăng ký. Vui lòng thử lại.'));
    }

    if (!res.ok) {
        const details = await parseErrorDetails(res, 'Không thể tạo tài khoản học tập lúc này.');
        throw new Error(humanizeLearnerAuthError(details.rawBody, details.message, res.status, 'Không thể tạo tài khoản học tập lúc này.'));
    }

    const payload = (await res.json()) as SupabaseAuthTokenPayload;
    const session = parseSessionPayload(payload, cleanEmail);

    if (session) {
        learnerSessionEpoch += 1;
        saveLearnerSession(session, true);
        return { session, requiresEmailConfirmation: false };
    }

    return { session: null, requiresEmailConfirmation: true };
}

export async function signInLearner(email: string, password: string): Promise<LearnerSession> {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!isValidEmail(cleanEmail) || !password) {
        throw new Error('Vui lòng nhập đầy đủ email và mật khẩu.');
    }
    if (!isSupabaseConfigured()) {
        throw new Error('Chưa cấu hình kết nối máy chủ tài khoản trực tuyến.');
    }

    const { url, anonKey } = getSupabaseBaseConfig();
    let res: Response;
    try {
        res = await fetchWithTimeout(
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

    if (!res.ok) {
        const details = await parseErrorDetails(res, 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.');
        throw new Error(humanizeLearnerAuthError(details.rawBody, details.message, res.status, 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.'));
    }

    const payload = (await res.json()) as SupabaseAuthTokenPayload;
    const session = parseSessionPayload(payload, cleanEmail);
    if (!session) {
        throw new Error('Phản hồi đăng nhập không hợp lệ từ máy chủ.');
    }

    learnerSessionEpoch += 1;
    saveLearnerSession(session, true);
    return session;
}

export async function refreshLearnerSessionIfNeeded(force: boolean = false): Promise<LearnerSession | null> {
    const current = getLearnerSession();
    if (!current) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (!force && current.expiresAt > nowSec + REFRESH_LEEWAY_SECONDS) {
        return current;
    }
    if (!current.refreshToken || !isSupabaseConfigured()) {
        if (current.expiresAt <= nowSec) {
            saveLearnerSession(null, true);
            return null;
        }
        return current;
    }

    if (inFlightRefreshPromise) {
        return inFlightRefreshPromise;
    }

    const startEpoch = learnerSessionEpoch;
    const { url, anonKey } = getSupabaseBaseConfig();

    const pending = (async (): Promise<LearnerSession | null> => {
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

            if (startEpoch !== learnerSessionEpoch) {
                return null;
            }

            if (!res.ok) {
                if (res.status === 400 || res.status === 401 || res.status === 403) {
                    saveLearnerSession(null, true);
                    return null;
                }
                return current.expiresAt > Math.floor(Date.now() / 1000) ? current : null;
            }

            const data = (await res.json()) as SupabaseAuthTokenPayload;
            if (startEpoch !== learnerSessionEpoch) {
                return null;
            }

            const refreshed = parseSessionPayload(data, current.email, current.userId);
            if (!refreshed) {
                saveLearnerSession(null, true);
                return null;
            }
            const nextSession: LearnerSession = {
                ...refreshed,
                refreshToken: refreshed.refreshToken || current.refreshToken
            };
            saveLearnerSession(nextSession, true);
            return nextSession;
        } catch {
            return current.expiresAt > Math.floor(Date.now() / 1000) ? current : null;
        }
    })();

    inFlightRefreshPromise = pending;
    return pending.finally(() => {
        if (inFlightRefreshPromise === pending) {
            inFlightRefreshPromise = null;
        }
    });
}

export async function signOutLearner(): Promise<void> {
    learnerSessionEpoch += 1;
    inFlightRefreshPromise = null;
    const existing = getLearnerSession();
    saveLearnerSession(null, true);

    if (!existing?.accessToken || !isSupabaseConfigured()) {
        return;
    }

    const { url, anonKey } = getSupabaseBaseConfig();
    try {
        await fetchWithTimeout(
            `${url}/auth/v1/logout?scope=local`,
            {
                method: 'POST',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${existing.accessToken}`
                }
            },
            APP_CONFIG.REQUEST_TIMEOUT_MS
        );
    } catch {
        // Best-effort token revocation; local session is already cleared.
    }
}
