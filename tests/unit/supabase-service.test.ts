import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import {
    isSupabaseConfigured,
    submitSupabaseContribution,
    uploadContributionAudio
} from '@/services/supabase.service';
import {
    approveSupabaseContribution,
    deleteSupabaseContribution,
    fetchSupabaseDictionaryPage,
    getCurrentAdminEmail,
    isAdminAuthenticated,
    listSupabaseContributions,
    refreshAdminSessionIfNeeded,
    rejectSupabaseContribution,
    resetSupabaseSchemaCachesForTests,
    signInAdmin,
    signOutAdmin,
    updateSupabaseDictionaryAudio,
    updateSupabaseDictionaryEntry,
    uploadAdminContributionAudio
} from '@/services/supabase-admin.service';
import { getAudioUrl } from '@/services/offline-sync.service';

const SESSION_KEY = 'xd_sb_admin_session_v1';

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
        resetSupabaseSchemaCachesForTests();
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
        expect(getAudioUrl('https://other.example/storage/v1/object/public/contributions-audio/test.webm')).toBe('');
        expect(getAudioUrl('https://demo-xodang.supabase.co/storage/v1/object/public/other/test.webm')).toBe('');

        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = '';
        expect(isSupabaseConfigured()).toBe(false);
    });

    it('authenticates verified admin users by user_id and revokes tokens when non-admin login fails', async () => {
        const calls: string[] = [];
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            calls.push(url);
            if (url.includes('/auth/v1/token')) {
                return {
                    ok: true,
                    json: async () => ({
                        access_token: 'jwt-admin-token',
                        refresh_token: 'refresh-admin-token',
                        expires_in: 3600,
                        user: { id: 'uid-admin-1', email: 'teacher@xodang.edu.vn' }
                    })
                } as Response;
            }
            if (url.includes('/rest/v1/admin_users')) {
                return {
                    ok: true,
                    json: async () => [{ user_id: 'uid-admin-1', email: 'teacher@xodang.edu.vn', display_name: 'Cô Hà' }]
                } as Response;
            }
            return { ok: true, json: async () => ({}) } as Response;
        });
        vi.stubGlobal('fetch', fetchMock);

        expect(isAdminAuthenticated()).toBe(false);
        const session = await signInAdmin('teacher@xodang.edu.vn', 'secret-pass');
        expect(session.email).toBe('teacher@xodang.edu.vn');
        expect(session.userId).toBe('uid-admin-1');
        expect(isAdminAuthenticated()).toBe(true);
        expect(getCurrentAdminEmail()).toBe('teacher@xodang.edu.vn');
        expect(calls.some((u) => u.includes('/rest/v1/admin_users?user_id=eq.uid-admin-1'))).toBe(true);

        await signOutAdmin();
        expect(isAdminAuthenticated()).toBe(false);
        expect(calls.some((u) => u.includes('/auth/v1/logout'))).toBe(true);

        const nonAdminCalls: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            nonAdminCalls.push(url);
            if (url.includes('/auth/v1/token')) {
                return {
                    ok: true,
                    json: async () => ({
                        access_token: 'jwt-student',
                        expires_in: 3600,
                        user: { id: 'uid-student-1', email: 'student@example.com' }
                    })
                } as Response;
            }
            if (url.includes('/rest/v1/admin_users')) {
                return { ok: true, json: async () => [] } as Response;
            }
            return { ok: true, json: async () => ({}) } as Response;
        }));

        await expect(signInAdmin('student@example.com', 'pass')).rejects.toThrow('quyền quản trị');
        expect(isAdminAuthenticated()).toBe(false);
        expect(nonAdminCalls.some((u) => u.includes('/auth/v1/logout'))).toBe(true);
    });

    it('rejects expired or zero-expiry sessions in isAdminAuthenticated and refreshAdminSessionIfNeeded', async () => {
        window.sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                accessToken: 'stale-token',
                refreshToken: 'stale-refresh',
                expiresAt: 0,
                email: 'admin@xodang.edu.vn'
            })
        );
        expect(isAdminAuthenticated()).toBe(false);
        expect(getCurrentAdminEmail()).toBeNull();

        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new Error('network down');
        }));
        const refreshed = await refreshAdminSessionIfNeeded();
        expect(refreshed).toBeNull();
        expect(window.sessionStorage.getItem(SESSION_KEY)).toBeNull();

        const pastExpiry = Math.floor(Date.now() / 1000) - 30;
        window.sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                accessToken: 'expired-token',
                refreshToken: 'expired-refresh',
                expiresAt: pastExpiry,
                email: 'admin@xodang.edu.vn'
            })
        );
        expect(isAdminAuthenticated()).toBe(false);
        const refreshedExpired = await refreshAdminSessionIfNeeded();
        expect(refreshedExpired).toBeNull();
        expect(window.sessionStorage.getItem(SESSION_KEY)).toBeNull();
    });

    it('coalesces concurrent session refreshes and prevents signOut race from restoring session', async () => {
        const soonExpiry = Math.floor(Date.now() / 1000) + 10;
        window.sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                accessToken: 'expiring-token',
                refreshToken: 'refresh-1',
                expiresAt: soonExpiry,
                email: 'admin@xodang.edu.vn',
                userId: 'uid-admin-1'
            })
        );

        let refreshCount = 0;
        let resolveRefresh!: (res: Response) => void;
        vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('grant_type=refresh_token')) {
                refreshCount += 1;
                return new Promise<Response>((resolve) => {
                    resolveRefresh = resolve;
                });
            }
            return Promise.resolve({ ok: true, json: async () => [{ user_id: 'uid-admin-1' }] } as Response);
        }));

        const p1 = refreshAdminSessionIfNeeded();
        const p2 = refreshAdminSessionIfNeeded();
        expect(refreshCount).toBe(1);

        resolveRefresh({
            ok: true,
            json: async () => ({
                access_token: 'fresh-token',
                refresh_token: 'refresh-2',
                expires_in: 3600,
                user: { id: 'uid-admin-1', email: 'admin@xodang.edu.vn' }
            })
        } as Response);

        const [r1, r2] = await Promise.all([p1, p2]);
        expect(r1?.accessToken).toBe('fresh-token');
        expect(r2?.accessToken).toBe('fresh-token');

        window.sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                accessToken: 'expiring-token-2',
                refreshToken: 'refresh-2',
                expiresAt: Math.floor(Date.now() / 1000) + 10,
                email: 'admin@xodang.edu.vn',
                userId: 'uid-admin-1'
            })
        );

        let resolveRaceRefresh!: (res: Response) => void;
        vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('grant_type=refresh_token')) {
                return new Promise<Response>((resolve) => {
                    resolveRaceRefresh = resolve;
                });
            }
            return Promise.resolve({ ok: true, json: async () => ({}) } as Response);
        }));

        const inFlight = refreshAdminSessionIfNeeded();
        await signOutAdmin();
        resolveRaceRefresh({
            ok: true,
            json: async () => ({
                access_token: 'zombie-token',
                refresh_token: 'zombie-refresh',
                expires_in: 3600,
                user: { id: 'uid-admin-1', email: 'admin@xodang.edu.vn' }
            })
        } as Response);

        expect(await inFlight).toBeNull();
        expect(isAdminAuthenticated()).toBe(false);
    });

    it('uploads contribution audio with safe dated path, validates MIME, inserts pending record, and calls approve/reject RPCs', async () => {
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
                        user: { id: 'uid-admin-2', email: 'admin@xodang.edu.vn' }
                    })
                } as Response;
            }
            if (url.includes('/rest/v1/admin_users')) {
                return {
                    ok: true,
                    json: async () => [{ user_id: 'uid-admin-2', email: 'admin@xodang.edu.vn' }]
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
            if (url.includes('/rest/v1/rpc/reject_contribution')) {
                return {
                    ok: true,
                    text: async () => ''
                } as Response;
            }
            return { ok: true, text: async () => '' } as Response;
        }));

        const badBlob = new Blob(['<script>alert(1)</script>'], { type: 'text/html' });
        await expect(uploadContributionAudio(badBlob, 'evil.html')).rejects.toThrow('không được hỗ trợ');

        const blob = new Blob(['audio-data'], { type: 'audio/webm;codecs=opus' });
        const submitted = await submitSupabaseContribution({
            type: 'vocab',
            entryKind: 'phrase',
            vietnamese: 'Xin chào cả nhà',
            xodang: 'Bơ rơ ha hngêi',
            filename: '../xin-chao',
            blob
        });

        expect(submitted.audioUrl).toMatch(
            /\/storage\/v1\/object\/public\/contributions-audio\/uploads\/[0-9]{4}-[0-9]{2}-[0-9]{2}\/[a-zA-Z0-9._-]+\.webm$/
        );
        expect(submitted.audioUrl).not.toContain('..');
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
        const approveRpc = calls.find((c) => c.url.includes('/rest/v1/rpc/approve_contribution'));
        expect(approveRpc?.method).toBe('POST');

        await rejectSupabaseContribution('contrib-uuid-2', 'Thiếu phiên âm');
        const rejectRpc = calls.find((c) => c.url.includes('/rest/v1/rpc/reject_contribution'));
        expect(rejectRpc?.method).toBe('POST');
        expect(JSON.parse(String(rejectRpc?.body))).toEqual({
            p_id: 'contrib-uuid-2',
            p_note: 'Thiếu phiên âm'
        });
    });

    it('cleans up orphan audio on deleteSupabaseContribution and paginates listSupabaseContributions', async () => {
        const calls: Array<{ url: string; method: string; headers?: Record<string, string> }> = [];
        window.sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                accessToken: 'admin-token-live',
                refreshToken: 'refresh-live',
                expiresAt: Math.floor(Date.now() / 1000) + 3600,
                email: 'admin@xodang.edu.vn',
                userId: 'uid-admin-3'
            })
        );

        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            const method = init?.method || 'GET';
            const headers = init?.headers as Record<string, string> | undefined;
            calls.push({ url, method, headers });

            if (method === 'DELETE' && url.includes('/rest/v1/contributions?id=eq.del-1')) {
                return {
                    ok: true,
                    text: async () => JSON.stringify([{ audio_path: 'uploads/2026-12-05/123_abc_voice.webm' }])
                } as Response;
            }
            if (method === 'DELETE' && url.includes('/rest/v1/contributions?id=eq.del-traversal')) {
                return {
                    ok: true,
                    text: async () => JSON.stringify([{ audio_path: 'uploads/../../secret.webm' }])
                } as Response;
            }
            if (method === 'DELETE' && url.includes('/storage/v1/object/contributions-audio/')) {
                return { ok: false, status: 404, text: async () => '' } as Response;
            }
            if (method === 'GET' && url.includes('/rest/v1/contributions?select=*')) {
                if (headers?.Range === '0-1') {
                    return {
                        ok: true,
                        text: async () => JSON.stringify([{ id: 'c1' }, { id: 'c2' }])
                    } as Response;
                }
                if (headers?.Range === '2-3') {
                    return {
                        ok: true,
                        text: async () => JSON.stringify([{ id: 'c3' }])
                    } as Response;
                }
            }
            return { ok: true, text: async () => '[]' } as Response;
        }));

        await deleteSupabaseContribution('del-1');
        expect(
            calls.some(
                (c) =>
                    c.method === 'DELETE' &&
                    c.url.endsWith('/storage/v1/object/contributions-audio/uploads/2026-12-05/123_abc_voice.webm')
            )
        ).toBe(true);

        const storageCallsBefore = calls.filter((c) => c.url.includes('/storage/v1/object/')).length;
        await deleteSupabaseContribution('del-traversal');
        const storageCallsAfter = calls.filter((c) => c.url.includes('/storage/v1/object/')).length;
        expect(storageCallsAfter).toBe(storageCallsBefore);

        const listed = await listSupabaseContributions('pending', { pageSize: 2, maxPages: 5 });
        expect(listed.map((r) => r.id)).toEqual(['c1', 'c2', 'c3']);
        const listCalls = calls.filter((c) => c.method === 'GET' && c.url.includes('/rest/v1/contributions'));
        expect(listCalls).toHaveLength(2);
        expect(listCalls[0]?.url).not.toContain('limit=500');
        expect(listCalls[0]?.headers?.Range).toBe('0-1');
        expect(listCalls[1]?.headers?.Range).toBe('2-3');
        expect(listCalls[0]?.url).toContain('order=created_at.desc,id.desc');
    });

    it('falls back cleanly when audio_path column returns 400 PGRST204, caches schema support, sends immutable cache-control, and queries NULL+empty MISSING_AUDIO', async () => {
        window.sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                accessToken: 'admin-jwt-p0',
                refreshToken: 'refresh-p0',
                expiresAt: Math.floor(Date.now() / 1000) + 3600,
                email: 'admin@xodang.edu.vn',
                userId: 'uid-admin-p0'
            })
        );

        const patchBodies: Array<Record<string, unknown>> = [];
        const recordedCalls: Array<{ url: string; method: string; headers?: Record<string, string> }> = [];

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = init?.method || 'GET';
                const headers = init?.headers as Record<string, string> | undefined;
                recordedCalls.push({ url, method, headers });

                if (url.includes('/storage/v1/object/contributions-audio/') && method === 'POST') {
                    return { ok: true, text: async () => '' } as Response;
                }

                if (url.includes('/rest/v1/dictionary_entries') && method === 'PATCH') {
                    const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
                    patchBodies.push(body);
                    if ('audio_path' in body) {
                        const errBody = JSON.stringify({
                            code: 'PGRST204',
                            details: null,
                            hint: null,
                            message: "Could not find the 'audio_path' column of 'dictionary_entries' in the schema cache"
                        });
                        return {
                            ok: false,
                            status: 400,
                            text: async () => errBody
                        } as Response;
                    }
                    if (url.includes('id=eq.999') && url.includes('or=(audio_url.is.null,audio_url.eq.)')) {
                        return { ok: true, text: async () => '[]' } as Response;
                    }
                    return {
                        ok: true,
                        text: async () => JSON.stringify([{ id: 101, audio_url: body.audio_url }])
                    } as Response;
                }

                if (url.includes('/rest/v1/dictionary_entries') && method === 'GET') {
                    return {
                        ok: true,
                        headers: new Headers({ 'content-range': '0-0/8053' }),
                        text: async () => JSON.stringify([])
                    } as Response;
                }

                return { ok: true, text: async () => '[]' } as Response;
            })
        );

        // P1-4: immutable 1-year cache-control header on upload
        const uploaded = await uploadAdminContributionAudio(new Blob(['opus-bytes'], { type: 'audio/webm' }), 'tu-moi.webm');
        const uploadCall = recordedCalls.find((c) => c.method === 'POST' && c.url.includes('/storage/v1/object/'));
        expect(uploadCall?.headers?.['cache-control']).toBe('max-age=31536000');

        // P0-1 call #1: sends audio_url + audio_path -> 400 PGRST204 -> auto-retries with audio_url only and succeeds!
        const firstUpdate = await updateSupabaseDictionaryAudio(101, uploaded.publicUrl);
        expect(firstUpdate.audio_url).toBe(uploaded.publicUrl);
        expect(patchBodies).toHaveLength(2);
        expect('audio_path' in patchBodies[0]).toBe(true);
        expect('audio_path' in patchBodies[1]).toBe(false);
        expect(patchBodies[1].audio_url).toBe(uploaded.publicUrl);
        // Must NOT delete the newly uploaded file on successful fallback
        expect(recordedCalls.some((c) => c.method === 'DELETE' && c.url.includes('/storage/v1/object/'))).toBe(false);

        // P0-1 call #2: schema cache remembers audio_path is unsupported -> sends ONLY 1 PATCH without audio_path!
        const secondUrl = 'https://demo-xodang.supabase.co/storage/v1/object/public/contributions-audio/uploads/2026-12-11/2_clip.webm';
        const secondUpdate = await updateSupabaseDictionaryAudio(101, secondUrl);
        expect(secondUpdate.audio_url).toBe(secondUrl);
        expect(patchBodies).toHaveLength(3);
        expect('audio_path' in patchBodies[2]).toBe(false);
        expect(patchBodies[2].audio_url).toBe(secondUrl);

        // H1: atomic conditional PATCH rejects without overwriting if row already has audio on server
        await expect(
            updateSupabaseDictionaryAudio(999, secondUrl, undefined, { onlyIfAudioEmpty: true })
        ).rejects.toThrow('tránh ghi đè');

        // P0-3: MISSING_AUDIO uses or=(audio_url.is.null,audio_url.eq.) and combines safely with search via and=(...)
        await fetchSupabaseDictionaryPage({ page: 1, pageSize: 40, healthFilter: 'MISSING_AUDIO' });
        await fetchSupabaseDictionaryPage({ page: 1, pageSize: 40, healthFilter: 'MISSING_AUDIO', search: 'sông' });
        const pageGets = recordedCalls.filter((c) => c.method === 'GET' && c.url.includes('/rest/v1/dictionary_entries'));
        expect(pageGets[0]?.url).toContain('or=(audio_url.is.null,audio_url.eq.)');
        expect(pageGets[1]?.url).toContain('and=(or(audio_url.is.null,audio_url.eq.),or(');
    });

    it('NEW-P1-3: syncs review_notes & audio_path in updateSupabaseDictionaryEntry and caches PGRST204 fallback for both optional columns', async () => {
        window.sessionStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                accessToken: 'admin-jwt-p13',
                refreshToken: 'refresh-p13',
                expiresAt: Math.floor(Date.now() / 1000) + 3600,
                email: 'admin@xodang.edu.vn',
                userId: 'uid-admin-p13'
            })
        );

        const patchBodies: Array<Record<string, unknown>> = [];
        let schemaHasOptionalCols = false;

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = init?.method || 'GET';
                if (url.includes('/rest/v1/dictionary_entries') && method === 'PATCH') {
                    const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
                    patchBodies.push(body);
                    if (!schemaHasOptionalCols && 'audio_path' in body) {
                        return {
                            ok: false,
                            status: 400,
                            text: async () =>
                                JSON.stringify({
                                    code: 'PGRST204',
                                    message: "Could not find the 'audio_path' column of 'dictionary_entries' in the schema cache"
                                })
                        } as Response;
                    }
                    if (!schemaHasOptionalCols && 'review_notes' in body) {
                        return {
                            ok: false,
                            status: 400,
                            text: async () =>
                                JSON.stringify({
                                    code: 'PGRST204',
                                    message: "Could not find the 'review_notes' column of 'dictionary_entries' in the schema cache"
                                })
                        } as Response;
                    }
                    return {
                        ok: true,
                        text: async () =>
                            JSON.stringify([
                                {
                                    id: 77,
                                    audio_url: body.audio_url ?? '',
                                    ...(schemaHasOptionalCols ? { audio_path: body.audio_path ?? '', review_notes: body.review_notes ?? '' } : {})
                                }
                            ])
                    } as Response;
                }
                return { ok: true, text: async () => '[]' } as Response;
            })
        );

        const newAudioUrl =
            'https://demo-xodang.supabase.co/storage/v1/object/public/contributions-audio/uploads/2026-12-11/77_voice.webm';

        // Pre-migration schema: strips audio_path (PGRST204), then strips review_notes (PGRST204), succeeds on 3rd attempt
        const res1 = await updateSupabaseDictionaryEntry(77, {
            audio_url: newAudioUrl,
            review_notes: 'Đã kiểm duyệt nghệ nhân'
        });
        expect(res1.id).toBe(77);
        expect(patchBodies).toHaveLength(3);
        expect(patchBodies[0]).toMatchObject({
            audio_url: newAudioUrl,
            audio_path: 'uploads/2026-12-11/77_voice.webm',
            review_notes: 'Đã kiểm duyệt nghệ nhân'
        });
        expect('audio_path' in patchBodies[1]).toBe(false);
        expect('review_notes' in patchBodies[1]).toBe(true);
        expect('audio_path' in patchBodies[2]).toBe(false);
        expect('review_notes' in patchBodies[2]).toBe(false);

        // Second call uses cached unsupported flags -> sends ONLY 1 request without audio_path or review_notes
        await updateSupabaseDictionaryEntry(77, { audio_url: '', review_notes: '' });
        expect(patchBodies).toHaveLength(4);
        expect('audio_path' in patchBodies[3]).toBe(false);
        expect('review_notes' in patchBodies[3]).toBe(false);

        // Post-migration schema (after cache reset): sends both audio_path='' and review_notes='' in 1 request
        resetSupabaseSchemaCachesForTests();
        schemaHasOptionalCols = true;
        const res3 = await updateSupabaseDictionaryEntry(77, { audio_url: '', review_notes: '' });
        expect(res3.review_notes).toBe('');
        expect(patchBodies).toHaveLength(5);
        expect(patchBodies[4]).toMatchObject({ audio_url: '', audio_path: '', review_notes: '' });
    });

    it('P0-3: keeps admin CRUD/moderation isolated in supabase-admin.service.ts out of lean public supabase.service.ts', async () => {
        const publicMod = await import('@/services/supabase.service');
        const adminMod = await import('@/services/supabase-admin.service');

        // Public module retains read-only & public contribution helpers
        expect(typeof publicMod.isSupabaseConfigured).toBe('function');
        expect(typeof publicMod.fetchSupabaseDictionaryEntries).toBe('function');
        expect(typeof publicMod.submitSupabaseContribution).toBe('function');

        // Heavy admin CRUD/moderation/metrics live in supabase-admin.service.ts, not public supabase.service.ts
        expect('fetchSupabaseLiveOverviewMetrics' in publicMod).toBe(false);
        expect('createSupabaseDictionaryEntry' in publicMod).toBe(false);
        expect('approveSupabaseContribution' in publicMod).toBe(false);
        expect('bulkUpdateSupabaseDictionaryEntries' in publicMod).toBe(false);

        expect(typeof adminMod.fetchSupabaseLiveOverviewMetrics).toBe('function');
        expect(typeof adminMod.createSupabaseDictionaryEntry).toBe('function');
        expect(typeof adminMod.approveSupabaseContribution).toBe('function');
        expect(typeof adminMod.bulkUpdateSupabaseDictionaryEntries).toBe('function');
    });
});
