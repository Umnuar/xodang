import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import {
    approveSupabaseContribution,
    getCurrentAdminEmail,
    isAdminAuthenticated,
    isSupabaseConfigured,
    signInAdmin,
    signOutAdmin,
    submitSupabaseContribution
} from '@/services/supabase.service';
import { getAudioUrl } from '@/services/offline-sync.service';

function installSessionStorage(): void {
    const map = new Map<string, string>();
    Object.defineProperty(window, 'sessionStorage', {
        value: {
            get length() {
                return map.size;
            },
            clear: () => map.clear(),
            getItem: (k: string) => map.get(k) ?? null,
            key: (i: number) => Array.from(map.keys())[i] ?? null,
            removeItem: (k: string) => {
                map.delete(k);
            },
            setItem: (k: string, v: string) => {
                map.set(k, String(v));
            }
        } as Storage,
        configurable: true,
        writable: true
    });
}

describe('Supabase Service & Two-Way Admin Auth Tests', () => {
    const originalUrl = APP_CONFIG.SUPABASE_URL;
    const originalKey = APP_CONFIG.SUPABASE_ANON_KEY;

    beforeEach(() => {
        installSessionStorage();
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-key-demo-123';
    });

    afterEach(() => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalUrl;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = originalKey;
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('detects configuration and resolves direct HTTP audio URLs alongside legacy Drive IDs', () => {
        expect(isSupabaseConfigured()).toBe(true);
        expect(getAudioUrl('https://demo-xodang.supabase.co/storage/v1/object/public/contributions-audio/test.webm')).toBe(
            'https://demo-xodang.supabase.co/storage/v1/object/public/contributions-audio/test.webm'
        );
        expect(getAudioUrl('1tcpFIJQTq2gakySDg-us78wkyi7SzQkj')).toBe(
            './audio/1tcpFIJQTq2gakySDg-us78wkyi7SzQkj.webm'
        );

        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = '';
        expect(isSupabaseConfigured()).toBe(false);
    });

    it('authenticates verified admin users against GoTrue and admin_users table and rejects non-admins', async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('/auth/v1/token')) {
                return {
                    ok: true,
                    json: async () => ({
                        access_token: 'jwt-admin-token',
                        refresh_token: 'refresh-admin-token',
                        expires_in: 3600,
                        user: { email: 'teacher@xodang.edu.vn' }
                    })
                } as Response;
            }
            if (url.includes('/rest/v1/admin_users')) {
                return {
                    ok: true,
                    json: async () => [{ email: 'teacher@xodang.edu.vn', display_name: 'Cô Hà' }]
                } as Response;
            }
            return { ok: true, json: async () => ({}) } as Response;
        });
        vi.stubGlobal('fetch', fetchMock);

        expect(isAdminAuthenticated()).toBe(false);
        const session = await signInAdmin('teacher@xodang.edu.vn', 'secret-pass');
        expect(session.email).toBe('teacher@xodang.edu.vn');
        expect(isAdminAuthenticated()).toBe(true);
        expect(getCurrentAdminEmail()).toBe('teacher@xodang.edu.vn');

        await signOutAdmin();
        expect(isAdminAuthenticated()).toBe(false);

        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('/auth/v1/token')) {
                return {
                    ok: true,
                    json: async () => ({
                        access_token: 'jwt-student',
                        expires_in: 3600,
                        user: { email: 'student@example.com' }
                    })
                } as Response;
            }
            return { ok: true, json: async () => [] } as Response;
        }));

        await expect(signInAdmin('student@example.com', 'pass')).rejects.toThrow('quyền quản trị');
        expect(isAdminAuthenticated()).toBe(false);
    });

    it('uploads contribution audio to Storage, inserts pending record, and calls approve_contribution RPC', async () => {
        const calls: Array<{ url: string; method: string; headers?: Record<string, string>; body?: unknown }> = [];
        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            const method = init?.method || 'GET';
            calls.push({
                url,
                method,
                headers: init?.headers as Record<string, string> | undefined,
                body: init?.body
            });

            if (url.includes('/auth/v1/token')) {
                return {
                    ok: true,
                    json: async () => ({
                        access_token: 'admin-bearer-1',
                        expires_in: 3600,
                        user: { email: 'admin@xodang.edu.vn' }
                    })
                } as Response;
            }
            if (url.includes('/rest/v1/admin_users')) {
                return {
                    ok: true,
                    json: async () => [{ email: 'admin@xodang.edu.vn' }]
                } as Response;
            }
            if (url.includes('/storage/v1/object/contributions-audio/')) {
                return { ok: true, text: async () => '' } as Response;
            }
            if (url.includes('/rest/v1/contributions')) {
                return {
                    ok: true,
                    text: async () => ''
                } as Response;
            }
            if (url.includes('/rest/v1/rpc/approve_contribution')) {
                return {
                    ok: true,
                    text: async () => '9204'
                } as Response;
            }
            return { ok: true, text: async () => '' } as Response;
        }));

        const blob = new Blob(['audio-data'], { type: 'audio/webm;codecs=opus' });
        const submitted = await submitSupabaseContribution({
            type: 'vocab',
            entryKind: 'phrase',
            vietnamese: 'Xin chào cả nhà',
            xodang: 'Bơ rơ ha hngêi',
            filename: 'xin-chao',
            blob
        });

        expect(submitted.audioUrl).toContain('contributions-audio');
        const uploadCall = calls.find((c) => c.url.includes('/storage/v1/object/contributions-audio/'));
        expect(uploadCall?.headers?.['Content-Type']).toBe('audio/webm');
        const contribCall = calls.find((c) => c.url.includes('/rest/v1/contributions'));
        expect(contribCall?.url.endsWith('/rest/v1/contributions')).toBe(true);
        expect(contribCall?.headers?.Prefer).toBe('return=minimal');

        await signInAdmin('admin@xodang.edu.vn', 'pass');
        const createdEntryId = await approveSupabaseContribution({
            contributionId: 'contrib-uuid-1',
            viet: 'Xin chào cả nhà',
            ethnic: 'Bơ rơ ha hngêi',
            entryKind: 'phrase',
            topic: 'Giao tiếp'
        });

        expect(createdEntryId).toBe(9204);
        const rpcCall = calls.find((c) => c.url.includes('/rest/v1/rpc/approve_contribution'));
        expect(rpcCall).toBeDefined();
        expect(rpcCall!.method).toBe('POST');
    });
});
