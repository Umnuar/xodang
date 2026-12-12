import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import {
    fetchSupabaseLearnerCertificatesPage,
    fetchSupabaseLearnersPage,
    maskEmailForAdmin,
    resetSupabaseSchemaCachesForTests
} from '@/services/supabase-admin.service';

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
        },
        configurable: true,
        writable: true
    });
}

function seedAdminSession(): void {
    window.sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
            accessToken: 'admin-jwt-token',
            refreshToken: 'admin-refresh-token',
            expiresAt: Math.floor(Date.now() / 1000) + 3600,
            email: 'admin@xodang.edu.vn',
            userId: 'admin-uid-1'
        })
    );
}

describe('Step 10 — Admin Supabase Learners & Certificates Read APIs', () => {
    const origUrl = APP_CONFIG.SUPABASE_URL;
    const origKey = APP_CONFIG.SUPABASE_ANON_KEY;

    beforeEach(() => {
        installSessionStorage();
        resetSupabaseSchemaCachesForTests();
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-demo-key';
        seedAdminSession();
    });

    afterEach(() => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = origUrl;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = origKey;
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('masks learner email addresses consistently for admin privacy', () => {
        expect(maskEmailForAdmin('an.nguyen@gmail.com')).toBe('a***@gmail.com');
        expect(maskEmailForAdmin('  X@school.edu.vn ')).toBe('X***@school.edu.vn');
        expect(maskEmailForAdmin('no-at-symbol')).toBe('n***');
        expect(maskEmailForAdmin('')).toBe('');
        expect(maskEmailForAdmin(null)).toBe('');
        expect(maskEmailForAdmin(undefined)).toBe('');
    });

    it('paginates learner_profiles, sanitizes search pattern, and never exposes raw email', async () => {
        const calls: Array<{ url: string; headers: Record<string, string> }> = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                calls.push({
                    url: String(input),
                    headers: (init?.headers as Record<string, string>) || {}
                });
                return {
                    ok: true,
                    status: 200,
                    headers: new Headers({ 'content-range': '20-20/45' }),
                    text: async () =>
                        JSON.stringify([
                            {
                                user_id: 'u-1',
                                display_name: 'A Blơng',
                                email: 'ablong.student@example.org',
                                updated_at: '2026-12-10T08:00:00Z',
                                last_synced_at: '2026-12-11T09:30:00Z'
                            }
                        ])
                } as Response;
            })
        );

        const res = await fetchSupabaseLearnersPage({
            page: 2,
            pageSize: 20,
            search: 'A Blơng,(*%\\)'
        });

        expect(res.schemaMissing).toBeUndefined();
        expect(res.total).toBe(45);
        expect(res.rows).toHaveLength(1);
        expect(res.rows[0]).toEqual({
            user_id: 'u-1',
            display_name: 'A Blơng',
            email_masked: 'a***@example.org',
            updated_at: '2026-12-10T08:00:00Z',
            last_synced_at: '2026-12-11T09:30:00Z'
        });
        expect('email' in res.rows[0]).toBe(false);

        expect(calls).toHaveLength(1);
        expect(calls[0].headers.Range).toBe('20-39');
        expect(calls[0].headers.Prefer).toBe('count=exact');
        expect(calls[0].headers.Authorization).toBe('Bearer admin-jwt-token');
        expect(calls[0].url).toContain('/rest/v1/learner_profiles?');
        expect(calls[0].url).toContain('or=(display_name.ilike.');
        const decodedUrl = decodeURIComponent(calls[0].url);
        expect(decodedUrl).toContain('display_name.ilike.*A Blơng*');
        expect(decodedUrl).not.toContain('(*%\\)');
    });

    it('filters and searches learner_certificates by sourceType and sanitized query', async () => {
        const urls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                urls.push(String(input));
                return {
                    ok: true,
                    status: 200,
                    headers: new Headers({ 'content-range': '0-0/12' }),
                    text: async () =>
                        JSON.stringify([
                            {
                                id: 'cert-1',
                                cert_code: 'XEDANG-EDU-AB12CD',
                                source_type: 'quiz',
                                title: 'Gia đình',
                                student_name: 'Y Hoa',
                                score: 90,
                                level: 1,
                                issued_date: '11/12/2026',
                                issued_at: '2026-12-11T10:00:00Z'
                            }
                        ])
                } as Response;
            })
        );

        const quizRes = await fetchSupabaseLearnerCertificatesPage({
            page: 1,
            pageSize: 40,
            search: 'XEDANG-EDU-AB12CD',
            sourceType: 'quiz'
        });
        expect(quizRes.total).toBe(12);
        expect(quizRes.rows[0].source_type).toBe('quiz');
        expect(quizRes.rows[0].cert_code).toBe('XEDANG-EDU-AB12CD');
        expect(urls[0]).toContain('source_type=eq.quiz');
        expect(decodeURIComponent(urls[0])).toContain('cert_code.ilike.*XEDANG-EDU-AB12CD*');

        await fetchSupabaseLearnerCertificatesPage({
            page: 1,
            pageSize: 40,
            sourceType: 'ALL'
        });
        expect(urls[1]).not.toContain('source_type=eq.');
    });

    it('returns graceful schemaMissing=true when migration 003 tables are absent (PGRST205 / 42P01)', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({
                ok: false,
                status: 404,
                headers: new Headers(),
                clone() {
                    return this;
                },
                text: async () =>
                    JSON.stringify({
                        code: 'PGRST205',
                        message: "Could not find the table 'public.learner_profiles' in the schema cache"
                    })
            })) as unknown as typeof fetch
        );

        const learnersRes = await fetchSupabaseLearnersPage({ page: 1, pageSize: 20 });
        expect(learnersRes).toEqual({ rows: [], total: 0, schemaMissing: true });

        const certsRes = await fetchSupabaseLearnerCertificatesPage({ page: 1, pageSize: 20 });
        expect(certsRes).toEqual({ rows: [], total: 0, schemaMissing: true });
    });

    it('returns empty rows cleanly on HTTP 416 range-not-satisfiable', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({
                ok: false,
                status: 416,
                headers: new Headers({ 'content-range': '*/0' }),
                text: async () => ''
            })) as unknown as typeof fetch
        );

        const res = await fetchSupabaseLearnersPage({ page: 3, pageSize: 20 });
        expect(res).toEqual({ rows: [], total: 0 });
    });
});
