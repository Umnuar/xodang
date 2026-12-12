import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { eventBus } from '@/utils/event-bus';
import * as supabaseService from '@/services/supabase.service';
import {
    getLearnerSession,
    isLearnerAuthenticated,
    signUpLearner,
    signInLearner,
    refreshLearnerSessionIfNeeded,
    signOutLearner,
    onLearnerAuthChange
} from '@/services/learner-auth.service';

const ADMIN_SESSION_KEY = 'xd_sb_admin_session_v1';

function createMemoryStorage(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
            store.set(k, String(v));
        },
        removeItem: (k: string) => {
            store.delete(k);
        },
        clear: () => {
            store.clear();
        },
        get length() {
            return store.size;
        },
        key: (i: number) => Array.from(store.keys())[i] ?? null
    };
}

describe('learner-auth.service (isolated learner Supabase Auth)', () => {
    beforeEach(() => {
        const localMock = createMemoryStorage();
        const sessionMock = createMemoryStorage();
        Object.defineProperty(window, 'localStorage', { value: localMock, configurable: true, writable: true });
        Object.defineProperty(globalThis, 'localStorage', { value: localMock, configurable: true, writable: true });
        Object.defineProperty(window, 'sessionStorage', { value: sessionMock, configurable: true, writable: true });
        Object.defineProperty(globalThis, 'sessionStorage', { value: sessionMock, configurable: true, writable: true });
        eventBus.clear();
        vi.spyOn(supabaseService, 'isSupabaseConfigured').mockReturnValue(true);
        vi.spyOn(supabaseService, 'getSupabaseBaseConfig').mockReturnValue({
            url: 'https://example.supabase.co',
            anonKey: 'anon-public-key'
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        eventBus.clear();
    });

    it('supports immediate sign-up and email-confirmation-required sign-up flows', async () => {
        const authEvents: Array<string | null> = [];
        const unsub = onLearnerAuthChange((s) => authEvents.push(s?.email ?? null));

        // 1. Requires email confirmation (Supabase returns user without session)
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({ id: 'u-1', email: 'confirm@example.com' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            })
        );
        const confirmRes = await signUpLearner('confirm@example.com', 'secret123', 'A Bình');
        expect(confirmRes.requiresEmailConfirmation).toBe(true);
        expect(confirmRes.session).toBeNull();
        expect(getLearnerSession()).toBeNull();

        // 2. Immediate session on sign-up
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    access_token: 'tok-signup',
                    refresh_token: 'ref-signup',
                    expires_in: 3600,
                    user: { id: 'u-2', email: 'learner@example.com' }
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
        );
        const immediateRes = await signUpLearner('Learner@Example.com', 'secret123', 'Y Lan');
        expect(immediateRes.requiresEmailConfirmation).toBe(false);
        expect(immediateRes.session?.userId).toBe('u-2');
        expect(isLearnerAuthenticated()).toBe(true);
        expect(authEvents).toEqual(['learner@example.com']);
        unsub();
    });

    it('signs in, deduplicates concurrent token refreshes, and keeps admin session untouched on sign-out', async () => {
        // Seed an active Admin session to prove strict isolation
        const adminSessionJson = JSON.stringify({
            accessToken: 'admin-jwt',
            refreshToken: 'admin-ref',
            expiresAt: Math.floor(Date.now() / 1000) + 3600,
            email: 'admin@hoctiengxodang.online'
        });
        sessionStorage.setItem(ADMIN_SESSION_KEY, adminSessionJson);

        const fetchMock = vi.spyOn(globalThis, 'fetch')
            // Sign-in response (expires in 10s -> triggers refresh)
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        access_token: 'tok-old',
                        refresh_token: 'ref-1',
                        expires_in: 10,
                        user: { id: 'u-learner', email: 'hocvien@example.com' }
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
            )
            // Single refresh response for concurrent callers
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        access_token: 'tok-fresh',
                        refresh_token: 'ref-2',
                        expires_in: 3600,
                        user: { id: 'u-learner', email: 'hocvien@example.com' }
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
            )
            // Logout revoke response
            .mockResolvedValueOnce(new Response('', { status: 204 }));

        const signedIn = await signInLearner('hocvien@example.com', 'pass1234');
        expect(signedIn.accessToken).toBe('tok-old');
        expect(localStorage.getItem(STORAGE_KEYS.LEARNER_SESSION)).toContain('tok-old');

        // Concurrent refresh calls must collapse into a single network request
        const [r1, r2] = await Promise.all([
            refreshLearnerSessionIfNeeded(),
            refreshLearnerSessionIfNeeded()
        ]);
        expect(r1?.accessToken).toBe('tok-fresh');
        expect(r2?.accessToken).toBe('tok-fresh');
        expect(fetchMock).toHaveBeenCalledTimes(2);

        await signOutLearner();
        expect(getLearnerSession()).toBeNull();
        expect(isLearnerAuthenticated()).toBe(false);
        expect(localStorage.getItem(STORAGE_KEYS.LEARNER_SESSION)).toBeNull();

        // Admin session in sessionStorage MUST remain completely intact
        expect(sessionStorage.getItem(ADMIN_SESSION_KEY)).toBe(adminSessionJson);
    });

    it('validates inputs and humanizes auth errors cleanly', async () => {
        await expect(signUpLearner('not-an-email', '123456', 'Test')).rejects.toThrow(/email/i);
        await expect(signUpLearner('ok@example.com', '123', 'Test')).rejects.toThrow(/tối thiểu 6/i);

        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({ error_description: 'Invalid login credentials' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' }
            })
        );
        await expect(signInLearner('ok@example.com', 'wrongpass')).rejects.toThrow(/chưa chính xác/i);
    });
});
