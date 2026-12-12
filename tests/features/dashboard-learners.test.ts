import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import dashboardHtml from '@/features/dashboard/dashboard.html?raw';
import { initDashboard } from '@/features/dashboard/dashboard';
import { clearDashboardDataCache } from '@/features/dashboard/dashboard-data.service';
import { APP_CONFIG } from '@/shared/constants/config';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { resetSupabaseSchemaCachesForTests } from '@/services/supabase-admin.service';
import { eventBus } from '@/utils/event-bus';

const ADMIN_SESSION_KEY = 'xd_sb_admin_session_v1';

function installMemoryStorage(): void {
    const createMockStorage = (): Storage => {
        const map = new Map<string, string>();
        return {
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
        };
    };
    Object.defineProperty(window, 'localStorage', {
        value: createMockStorage(),
        configurable: true,
        writable: true
    });
    Object.defineProperty(window, 'sessionStorage', {
        value: createMockStorage(),
        configurable: true,
        writable: true
    });
}

function seedAdminSession(): void {
    window.sessionStorage.setItem(
        ADMIN_SESSION_KEY,
        JSON.stringify({
            accessToken: 'admin-jwt-learners',
            refreshToken: 'refresh-jwt',
            expiresAt: Math.floor(Date.now() / 1000) + 3600,
            email: 'admin@xodang.edu.vn',
            userId: 'admin-1'
        })
    );
}

const SAMPLE_OVERVIEW = {
    generatedAt: '2026-12-11T00:00:00.000Z',
    totalRows: 100,
    sheetCounts: {
        Tu_Dien: 10,
        Loi_P0_Can_Sua: 0,
        Game: 5,
        Data_Tracnghiem: 10,
        Data_Chat: 2,
        Tu_Don_VOV4_KWIC_Cho_Duyet: 0
    },
    tuDienAudio: 5,
    tuDienStatus: [],
    kwicPriority: [],
    kwicOrigin: [],
    gameStatus: { ok: 5, missingPrompt: 0, missingTone: 0, kuePrefix: 0 },
    vovCategories: [],
    dialectSubgroups: [],
    derivativePrefixes: [],
    sourceRows: []
};

describe('Step 11 — Admin Dashboard Learners & Certificates Tab', () => {
    const origUrl = APP_CONFIG.SUPABASE_URL;
    const origKey = APP_CONFIG.SUPABASE_ANON_KEY;

    beforeEach(() => {
        installMemoryStorage();
        clearDashboardDataCache();
        resetSupabaseSchemaCachesForTests();
        eventBus.clear();
        document.body.innerHTML = `<div id="toastContainer"></div>${dashboardHtml}`;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = '';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = '';
    });

    afterEach(() => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = origUrl;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = origKey;
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('renders Cloud learners with masked emails, escapes XSS safely, and filters certificates with 200ms debounce', async () => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-demo-key';
        seedAdminSession();

        const requestedCertUrls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = (init?.method || 'GET').toUpperCase();
                if (url.includes('/dashboard/overview.json')) {
                    return { ok: true, json: async () => SAMPLE_OVERVIEW } as Response;
                }
                if (method === 'HEAD') {
                    return { ok: true, headers: new Headers({ 'content-range': '0-0/1' }), text: async () => '' } as Response;
                }
                if (url.includes('/rest/v1/learner_profiles')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-range': '0-0/2' }),
                        text: async () =>
                            JSON.stringify([
                                {
                                    user_id: 'u-1',
                                    display_name: '<img src=x onerror=alert(1)> Y Lan',
                                    email: 'ylan.secret@school.vn',
                                    updated_at: '2026-12-11T08:00:00Z',
                                    last_synced_at: '2026-12-11T09:00:00Z'
                                }
                            ])
                    } as Response;
                }
                if (url.includes('/rest/v1/learner_certificates')) {
                    requestedCertUrls.push(url);
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-range': '0-0/3' }),
                        text: async () =>
                            JSON.stringify([
                                {
                                    id: 'c-1',
                                    cert_code: 'XEDANG-EDU-9911AA',
                                    source_type: 'quiz',
                                    title: 'Gia đình <script>evil()</script>',
                                    student_name: 'A Tùng',
                                    score: 95,
                                    level: 1,
                                    issued_date: '11/12/2026',
                                    issued_at: '2026-12-11T10:00:00Z'
                                }
                            ])
                    } as Response;
                }
                return { ok: true, text: async () => '[]', json: async () => [] } as Response;
            })
        );

        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;
        const railBtns = dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item');
        expect(railBtns).toHaveLength(5);
        railBtns[4].click();

        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-table-learners')).not.toBeNull();
        });

        // Masked email shown, raw email absent, XSS escaped as text
        const learnersTable = dashboardEl.querySelector('.dash-table-learners')!;
        expect(learnersTable.textContent).toContain('y***@school.vn');
        expect(learnersTable.textContent).not.toContain('ylan.secret@school.vn');
        expect(learnersTable.textContent).toContain('<img src=x onerror=alert(1)> Y Lan');
        expect(learnersTable.querySelector('img')).toBeNull();

        // KPI counts rendered
        expect(dashboardEl.querySelector('[data-kpi="learners"] .dash-kpi-num')?.textContent).toBe('2');
        expect(dashboardEl.querySelector('[data-kpi="certificates"] .dash-kpi-num')?.textContent).toBe('3');

        // Switch to Certificates subtab
        dashboardEl.querySelector<HTMLButtonElement>('#dashLearnersTab-certificates')!.click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-table-certificates')).not.toBeNull();
        });
        const certsTable = dashboardEl.querySelector('.dash-table-certificates')!;
        expect(certsTable.textContent).toContain('XEDANG-EDU-9911AA');
        expect(certsTable.textContent).toContain('Trắc nghiệm');
        expect(certsTable.querySelector('script')).toBeNull();

        // Filter by sourceType = quiz and search by cert code (debounced 200ms)
        const sourceSelect = dashboardEl.querySelector<HTMLSelectElement>('select[aria-label="Lọc nguồn chứng chỉ"]')!;
        sourceSelect.value = 'quiz';
        sourceSelect.dispatchEvent(new Event('change', { bubbles: true }));
        await vi.waitFor(() => {
            expect(requestedCertUrls.some((u) => u.includes('source_type=eq.quiz'))).toBe(true);
        });

        const searchInput = dashboardEl.querySelector<HTMLInputElement>('input[type="search"]')!;
        const beforeSearchCalls = requestedCertUrls.length;
        searchInput.value = 'XEDANG-EDU-9911AA';
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
        // Debounce prevents immediate fetch
        expect(requestedCertUrls.length).toBe(beforeSearchCalls);

        await vi.waitFor(() => {
            expect(requestedCertUrls.some((u) => decodeURIComponent(u).includes('XEDANG-EDU-9911AA'))).toBe(true);
        });
    });

    it('degrades gracefully when Supabase migration 003 has not been applied (schemaMissing)', async () => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-demo-key';
        seedAdminSession();

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = (init?.method || 'GET').toUpperCase();
                if (url.includes('/dashboard/overview.json')) {
                    return { ok: true, json: async () => SAMPLE_OVERVIEW } as Response;
                }
                if (method === 'HEAD') {
                    return { ok: true, headers: new Headers({ 'content-range': '0-0/0' }), text: async () => '' } as Response;
                }
                if (url.includes('/rest/v1/learner_profiles') || url.includes('/rest/v1/learner_certificates')) {
                    return {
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
                    } as unknown as Response;
                }
                return { ok: true, text: async () => '[]', json: async () => [] } as Response;
            })
        );

        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;
        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[4].click();

        await vi.waitFor(() => {
            expect(dashboardEl.textContent).toContain('chưa khởi tạo bảng học viên');
        });
        expect(dashboardEl.textContent).not.toContain('PGRST205');
    });

    it('shows local device certificates in Local/Offline mode with mobile 20-row pagination', async () => {
        const localCerts = Array.from({ length: 25 }, (_, i) => ({
            id: `cert_${1000 + i}`,
            certCode: `XEDANG-EDU-LOC${String(i + 1).padStart(2, '0')}`,
            sourceType: i % 2 === 0 ? 'quiz' : 'game',
            gameTitle: i % 2 === 0 ? `Chủ đề ${i + 1}` : `Mưa Từ Vựng ${i + 1}`,
            studentName: `Học viên ${i + 1}`,
            score: 80 + i,
            level: 1,
            date: '11/12/2026',
            timestamp: Date.now() - i * 1000
        }));
        window.localStorage.setItem(STORAGE_KEYS.GAME_CERTIFICATES, JSON.stringify(localCerts));

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                if (String(input).includes('/dashboard/overview.json')) {
                    return { ok: true, json: async () => SAMPLE_OVERVIEW } as Response;
                }
                return { ok: false, status: 404, json: async () => ({}) } as Response;
            })
        );

        const origWidth = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
        try {
            await initDashboard();
            const dashboardEl = document.getElementById('dashboard')!;
            dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[4].click();

            await vi.waitFor(() => {
                expect(dashboardEl.querySelector('[data-kpi="certificates"] .dash-kpi-num')?.textContent).toBe('25');
            });

            // Click Certificates KPI card to open local certificates table
            dashboardEl.querySelector<HTMLButtonElement>('[data-kpi="certificates"]')!.click();
            await vi.waitFor(() => {
                expect(dashboardEl.querySelectorAll('.dash-table-certificates tbody tr')).toHaveLength(20);
            });
            expect(dashboardEl.querySelector('.dash-table-wrap')).not.toBeNull();
            expect(dashboardEl.textContent).toContain('XEDANG-EDU-LOC01');
        } finally {
            Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
        }
    });

    it('clears pending debounce timers and leaks zero listeners across repeated tab switches', async () => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-demo-key';
        seedAdminSession();

        let learnerFetchCount = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = (init?.method || 'GET').toUpperCase();
                if (url.includes('/dashboard/overview.json')) {
                    return { ok: true, json: async () => SAMPLE_OVERVIEW } as Response;
                }
                if (method === 'HEAD') {
                    return { ok: true, headers: new Headers({ 'content-range': '0-0/1' }), text: async () => '' } as Response;
                }
                if (url.includes('/rest/v1/learner_profiles')) {
                    learnerFetchCount += 1;
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-range': '0-0/0' }),
                        text: async () => '[]'
                    } as Response;
                }
                if (url.includes('/rest/v1/learner_certificates')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-range': '0-0/0' }),
                        text: async () => '[]'
                    } as Response;
                }
                return { ok: true, text: async () => '[]', json: async () => [] } as Response;
            })
        );

        const activeDocKeyListeners = new Set<EventListenerOrEventListenerObject>();
        const origAdd = document.addEventListener.bind(document);
        const origRemove = document.removeEventListener.bind(document);
        vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
            if (listener) activeDocKeyListeners.add(listener);
            return origAdd(type, listener, options);
        });
        vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) => {
            if (listener) activeDocKeyListeners.delete(listener);
            return origRemove(type, listener, options);
        });

        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;
        const baselineListeners = activeDocKeyListeners.size;

        for (let i = 0; i < 6; i += 1) {
            dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[4].click();
            await vi.waitFor(() => {
                expect(dashboardEl.querySelector('#dashLearnersTab-learners')).not.toBeNull();
                expect(dashboardEl.querySelector('.dash-loading')).toBeNull();
            });
            // Type into search and immediately leave tab before 200ms debounce fires
            const input = dashboardEl.querySelector<HTMLInputElement>('input[type="search"]')!;
            input.value = `pending-${i}`;
            input.dispatchEvent(new Event('input', { bubbles: true }));

            const countBeforeLeave = learnerFetchCount;
            dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[0].click();

            // Wait past 200ms debounce window and confirm cancelled timer did not fire a stale fetch
            await new Promise((r) => setTimeout(r, 240));
            expect(learnerFetchCount).toBe(countBeforeLeave);
        }

        expect(activeDocKeyListeners.size).toBe(baselineListeners);
    });
});
