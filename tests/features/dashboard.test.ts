import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import dashboardHtml from '@/features/dashboard/dashboard.html?raw';
import { router } from '@/router';
import { APP_CONFIG } from '@/shared/constants/config';
import {
    clearDashboardDataCache,
    inspectOrthography,
    normalizeOrthography
} from '@/features/dashboard/dashboard-data.service';
import {
    createEmptyPersistedState,
    exportQueueAsCsv,
    isDashboardEditingAllowed,
    isLocalPreviewUnlocked,
    loadDashboardState,
    saveDashboardState,
    setLocalPreviewUnlocked
} from '@/features/dashboard/dashboard-store';
import { initDashboard } from '@/features/dashboard/dashboard';
import { XODANG_DIACRITIC_KEYS } from '@/features/dashboard/dashboard-shared';
import { parseDictionaryImportText } from '@/features/dashboard/tabs/dictionary-import-modal';
import { signInAdmin } from '@/services/supabase.service';
import { eventBus } from '@/utils/event-bus';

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

function makeFixtures() {
    const xss = '<script>window.pwnedDash=true</script><img src="x" onerror="alert(1)">';
    return {
        overview: {
            generatedAt: '2026-11-27T00:00:00.000Z',
            totalRows: 35479,
            sheetCounts: {
                Tu_Dien: 9203,
                Loi_P0_Can_Sua: 29,
                Game: 153,
                Data_Tracnghiem: 221,
                Data_Chat: 39,
                Tu_Don_VOV4_KWIC_Cho_Duyet: 1755
            },
            tuDienAudio: 1242,
            tuDienStatus: [
                { key: 'DA_XAC_THUC_DA_NGUON', label: 'Đã kiểm chứng nhiều nguồn', count: 3862, color: '#1e7e48' },
                { key: 'CHUAN_NGUON_A', label: 'Chuẩn theo tài liệu gốc', count: 2271, color: '#2c5282' },
                { key: 'CAN_GIAO_VIEN_DUYET', label: 'Cần kiểm duyệt', count: 2015, color: '#d97706' }
            ],
            kwicPriority: [
                { key: 'P1_RAT_PHO_BIEN', label: 'Rất hay gặp', count: 387, color: '#c05621' },
                { key: 'P2_PHO_BIEN', label: 'Hay gặp', count: 432, color: '#d97706' },
                { key: 'P3_BO_SUNG', label: 'Bổ sung', count: 936, color: '#2c5282' }
            ],
            kwicOrigin: [
                { key: 'VOV4_MOI_HOAN_TOAN', label: 'Từ mới hoàn toàn', count: 692, color: '#1e7e48' },
                { key: 'VOV4_BIEN_THE_CHINH_TA', label: 'Cách viết khác trên báo', count: 612, color: '#c05621' },
                { key: 'CAU_SONG_NGU_MOI', label: 'Từ mới trong câu mẫu', count: 451, color: '#2c5282' }
            ],
            gameStatus: {
                ok: 120,
                missingPrompt: 14,
                missingTone: 6,
                kuePrefix: 13
            },
            vovCategories: [],
            dialectSubgroups: [],
            derivativePrefixes: [],
            sourceRows: [
                {
                    id: 1,
                    group: 'Sách từ điển chuẩn',
                    name: 'Từ điển Việt - Xơ Đăng (Lê Đông & Tạ Văn Thông 2008)',
                    tier: 'Độ tin cậy cao',
                    inCount: '5973',
                    outCount: '5999',
                    loc: 'Tài liệu lưu trong kho dự án',
                    note: 'Nền chuẩn Kon Tum'
                }
            ]
        },
        p0Qa: {
            p0: [
                {
                    id: 1,
                    sheet: 'Tu_Dien',
                    origRow: '2',
                    vi: xss,
                    xd: '',
                    audioId: '1tcpFIJQTq2gakySDg-us78wkyi7SzQkj',
                    flag: 'EMPTY_TARGET_XD',
                    note: 'Cần bổ sung nghĩa'
                }
            ],
            game: [
                {
                    id: '1',
                    mode: 'Bảo vệ cứ điểm',
                    prompt: '',
                    missingPrompt: true,
                    answer: 'Muán mơdráng nah',
                    block: 3,
                    cat: 'Khối 3',
                    status: 'P0_THIEU_CAU_HOI_GOC'
                }
            ],
            quiz: [
                {
                    id: '8',
                    q: 'Từ chỉ "Hôm nay" trong tiếng Xơ Đăng là từ nào?',
                    a: 'Hai hnah',
                    b: 'Hai kố',
                    c: 'So ah',
                    d: 'Hai péa',
                    ans: 'B',
                    cat: 'Thứ ngày',
                    note: 'Đáp án đúng là B'
                },
                {
                    id: '9',
                    q: 'Số "Một" trong tiếng Xơ Đăng là gì?',
                    a: 'Môi',
                    b: 'Péa',
                    c: 'Pái',
                    d: 'Pún',
                    ans: 'A',
                    cat: 'Số đếm',
                    note: 'OK_DA_CHUAN_HOA_NFC'
                }
            ],
            chat: [
                { id: 1, q: 'Xin chào?', a: 'Bơ rơ ha' }
            ]
        },
        kwic: [
            {
                stt: 1,
                word: 'mâu',
                origin: 'VOV4_BIEN_THE_CHINH_TA',
                priority: 'P1_RAT_PHO_BIEN',
                freq: 6383,
                articles: 1518,
                morph: 'Gốc đơn tiết',
                posGuess: 'Động từ / Tính từ',
                collocations: ['mâu tơdroăng (1.196)'],
                refs: ['Từ điển 2008 (tr. 83): mau — "các"'],
                autoVi: 'thường',
                autoNote: 'Gợi ý tự động từ báo song ngữ (độ tin cậy cao)',
                c1: `${xss} ôh tá xúa mâu kế ki mơdât.`,
                c2: 'Mâu tơdroăng pro xôi kô châ pơxâu.',
                c3: 'Rế hên hơnăm mâu ngế ki tro rế hên.',
                url: 'https://vov4.vov.vn/xodang/iva-suc-khoe/sample-500138.vov4',
                teacherInit: ''
            }
        ],
        tudien: [
            {
                i: 1,
                v: 'ai',
                x: 'Kơbố',
                p: 'Kơ-bố',
                a: '10CELkDEgNTNRwcPsvAbimQ85QZYLbsHW',
                ev: 'Ai đấy?',
                ex: 'kơbố me?',
                t: 'Vần A',
                d: 'kơbố',
                b: 'Kơbố',
                s: ['TUDIEN_APP', 'VXD2008'],
                f: 33,
                st: 'DA_XAC_THUC_DA_NGUON',
                tr: 'Từ điển 2008 (tr. 14)'
            }
        ]
    };
}

describe('4-Tab Admin Dashboard & Security Refactor Tests', () => {
    beforeEach(() => {
        installMemoryStorage();
        clearDashboardDataCache();
        eventBus.clear();
        window.location.hash = '';
        document.body.innerHTML = `<div id="toastContainer"></div><main>${dashboardHtml}</main>`;
    });

    afterEach(() => {
        eventBus.clear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        clearDashboardDataCache();
        window.location.hash = '';
    });

    it('resolves #dashboard and #admin aliases and removes hardcoded client PIN config', () => {
        expect((APP_CONFIG as Record<string, unknown>).DASHBOARD_PIN).toBeUndefined();

        const seen: string[] = [];
        router.init((route) => {
            seen.push(route);
        });

        router.navigate('dashboard');
        expect(seen[seen.length - 1]).toBe('dashboard');

        window.location.hash = '#/ADMIN?focus=kwic';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        expect(seen[seen.length - 1]).toBe('dashboard');

        window.location.hash = '#unknown-page-xyz';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        expect(seen[seen.length - 1]).toBe('home');
    });

    it('normalizes caron vowels to breve NFC and detects orthography defects', () => {
        const rawNfd = 'k\u014fpo\u0302 e\u030c \u011b\u01d2\u01ce\u01d0\u01d4';
        const fixed = normalizeOrthography(rawNfd);
        expect(fixed).toBe(fixed.normalize('NFC'));
        expect(fixed).toContain('ĕŏăĭŭ');

        const diag = inspectOrthography('a\u0301 test ě ...');
        expect(diag.hasCaron).toBe(true);
        expect(diag.hasEllipsis).toBe(true);
        expect(diag.isUncombined).toBe(true);
    });

    it('supports local preview unlock, full persisted CRUD state, and UTF-8 BOM CSV export', async () => {
        expect(isLocalPreviewUnlocked()).toBe(false);
        expect(isDashboardEditingAllowed()).toBe(false);

        setLocalPreviewUnlocked(true);
        expect(isLocalPreviewUnlocked()).toBe(true);
        expect(isDashboardEditingAllowed()).toBe(true);

        const state = createEmptyPersistedState();
        state.p0Fixed['1'] = 'Kơbố';
        state.addedEntries.push({
            i: -100,
            v: 'Xin chào',
            x: 'Bơ rơ ha',
            kind: 'phrase',
            p: 'bơ-rơ-ha',
            a: '',
            ev: '',
            ex: '',
            t: 'Giao tiếp',
            d: '',
            b: '',
            s: [],
            f: 0,
            st: 'DA_XAC_THUC_DA_NGUON',
            tr: ''
        });
        await saveDashboardState(state);
        const reloaded = await loadDashboardState();
        expect(reloaded.p0Fixed['1']).toBe('Kơbố');
        expect(reloaded.addedEntries.length).toBe(1);
        expect(reloaded.addedEntries[0].x).toBe('Bơ rơ ha');

        const result = exportQueueAsCsv([
            {
                id: '1',
                sheet: 'Tu_Dien',
                sheetLabel: 'Từ điển chính',
                rowId: 'ai',
                fieldKey: 'DakTo_Trang_Thai',
                fieldLabel: 'Cách viết Kon Tum & Trạng thái',
                oldVal: '(trống)',
                newVal: 'kơbố, "chuẩn"',
                note: 'Kiểm tra xong',
                ts: '10:00:00'
            }
        ]);
        expect(result.filename).toBe('ket-qua-kiem-duyet-xo-dang.csv');
        expect(result.csv.charCodeAt(0)).toBe(0xfeff);
        expect(result.csv).toContain('"kơbố, ""chuẩn"""');

        setLocalPreviewUnlocked(false);
        expect(isLocalPreviewUnlocked()).toBe(false);
    });

    it('renders all 4 admin tabs cleanly, resists XSS, supports adding a dictionary entry, and exposes zero technical jargon', async () => {
        const fixtures = makeFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                let data: unknown = fixtures.overview;
                if (url.endsWith('p0-qa.json')) data = fixtures.p0Qa;
                else if (url.endsWith('kwic.json')) data = fixtures.kwic;
                else if (url.endsWith('tudien.json')) data = fixtures.tudien;
                return {
                    ok: true,
                    json: async () => data
                } as Response;
            })
        );

        setLocalPreviewUnlocked(true);
        await initDashboard();

        const dashboardEl = document.getElementById('dashboard')!;
        const visibleSnapshots: string[] = [];

        const recordVisibleDom = (): void => {
            expect(dashboardEl.querySelectorAll('script').length).toBe(0);
            expect(dashboardEl.querySelectorAll('img').length).toBe(0);
            visibleSnapshots.push(dashboardEl.textContent || '');
            dashboardEl.querySelectorAll('input').forEach((inp) => {
                if (inp.placeholder) visibleSnapshots.push(inp.placeholder);
                if (inp.value) visibleSnapshots.push(inp.value);
            });
        };

        recordVisibleDom();

        const navCount = dashboardEl.querySelectorAll('.dash-rail-item').length;
        expect(navCount).toBe(4);

        const themeBtn = document.getElementById('dashThemeToggle') as HTMLButtonElement | null;
        expect(themeBtn).not.toBeNull();
        themeBtn!.click();
        expect(document.documentElement.classList.contains('dark-mode')).toBe(true);
        themeBtn!.click();
        expect(document.documentElement.classList.contains('dark-mode')).toBe(false);

        for (let idx = 0; idx < navCount; idx += 1) {
            const navBtns = dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item');
            navBtns[idx].click();
            await vi.waitFor(() => {
                expect(dashboardEl.querySelector('.dash-loading')).toBeNull();
            });
            recordVisibleDom();

            const subtabCount = dashboardEl.querySelectorAll('.dash-subtab').length;
            for (let s = 0; s < subtabCount; s += 1) {
                const subtabs = dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-subtab');
                subtabs[s].click();
                await vi.waitFor(() => {
                    expect(dashboardEl.querySelector('.dash-loading')).toBeNull();
                });
                if (idx === 2 && s === 2) {
                    expect(dashboardEl.querySelector('.dash-kwic-split')).not.toBeNull();
                    expect(dashboardEl.querySelectorAll('mark.dash-kwic-hit').length).toBeGreaterThan(0);
                }
                recordVisibleDom();
            }
        }

        const navBtns = dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item');
        navBtns[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-loading')).toBeNull();
            expect(dashboardEl.querySelectorAll('.dash-subtab').length).toBeGreaterThan(0);
        });
        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-subtab')[0].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-loading')).toBeNull();
            expect(dashboardEl.textContent).toContain('Thêm từ / cụm từ / câu');
        });
        const addDictBtn = Array.from(dashboardEl.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Thêm từ / cụm từ / câu')
        );
        expect(addDictBtn).toBeDefined();
        addDictBtn!.click();

        const modal = document.querySelector('.dash-modal-backdrop.open form') as HTMLFormElement | null;
        expect(modal).not.toBeNull();
        const modalInputs = modal!.querySelectorAll<HTMLInputElement>('input[type="text"]');
        modalInputs[0].value = 'Hôm nay trời đẹp';
        modalInputs[1].value = 'Hai kố plêh lĕm';
        modal!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        await vi.waitFor(() => {
            expect(dashboardEl.textContent).toContain('Hôm nay trời đẹp');
            expect(dashboardEl.textContent).toContain('Hai kố plêh lĕm');
        });

        const joined = visibleSnapshots.join('\n');
        expect(joined.match(/[A-Z]{2,}_[A-Z0-9_]+/g)).toBeNull();
        expect(joined.match(/\b(JSON|NFC|NFD|KWIC|OOXML|Outbox|Apps Script|sessionStorage|caron|breve|Tier [A-D]|dice=|sc=)\b/gi)).toBeNull();
        expect(joined).not.toContain('todroang-neo-ai-pole-pola-thoi-su-xa-hoi');
        expect(joined).not.toContain('iva-suc-khoe');
        expect(joined).not.toContain('[CAN_GIAO_VIEN_BO_SUNG_CAU_HOI]');
    });

    it('QA-002: renders the published quiz bank in Overview and Content', async () => {
        const data = (path: string) => JSON.parse(fs.readFileSync(`public/data/${path}.json`, 'utf8'));
        const quiz = data('quiz');
        const topics = data('topics').topics;
        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
            ok: true,
            json: async () => data(`dashboard/${String(input).match(/([^/]+)\.json$/)?.[1]}`)
        })));

        await initDashboard();
        const count = quiz.length.toLocaleString('vi-VN');
        expect(document.getElementById('dashboard')?.textContent).toContain(`${count} trắc nghiệm`);
        expect(document.getElementById('dashboard')?.textContent).toContain(`${topics.length} chủ đề`);
        document.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[3].click();
        await vi.waitFor(() => {
            expect(document.getElementById('dashContentTab-quiz')?.textContent).toContain(count);
            expect(document.querySelector('#dashContentTabPanel .dash-table-quiz')?.textContent).toContain(quiz[0][1]);
            expect(document.getElementById('dashContentTabPanel')?.textContent).toContain(`${topics.length} chủ đề`);
        });
    });

    it('QA-004 / QA-005 / QA-015: prioritizes headwords, cleans topic options, and replaces the detail drawer', async () => {
        const fixtures = makeFixtures();
        const example = { ...fixtures.tudien[0], ex: 'a hngêi' };
        fixtures.tudien = [
            example,
            { ...example, i: 4, v: 'Ngôi nhà', x: 'Hngêi', t: 'DakTo <-> Tou-mo-rong' },
            { ...example, i: 2, v: 'bếp', x: 'Hngêi plôi', t: 'yes_no_question_marker_hai' },
            { ...example, i: 3, v: 'nhà', x: 'Hngêi', t: 'Gia đình' }
        ];
        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
            ok: true,
            json: async () => String(input).endsWith('tudien.json') ? fixtures.tudien : fixtures.overview
        })));

        setLocalPreviewUnlocked(true);
        await initDashboard();
        document.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        const detailButtons = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.dash-table-dict button[aria-label^="Chi tiết"]'));
        await vi.waitFor(() => expect(detailButtons()).toHaveLength(4));
        const options = Array.from(document.querySelectorAll<HTMLOptionElement>('select[aria-label="Lọc theo chủ đề"] option'), (option) => option.value);
        expect(options).toContain('Gia đình');
        expect(options).not.toContain('Vần A');
        expect(options).not.toContain('yes_no_question_marker_hai');
        expect(options).not.toContain('DakTo <-> Tou-mo-rong');

        const search = document.querySelector<HTMLInputElement>('.dash-dict-filter-bar input')!;
        search.value = 'hngêi';
        search.dispatchEvent(new Event('input'));
        await vi.waitFor(() => expect(detailButtons()[0]?.getAttribute('aria-label')).toBe('Chi tiết nhà'));
        expect(detailButtons().map((button) => button.getAttribute('aria-label'))).toEqual([
            'Chi tiết nhà', 'Chi tiết Ngôi nhà', 'Chi tiết bếp', 'Chi tiết ai'
        ]);

        detailButtons()[0].click();
        const firstDrawer = document.querySelector('.dash-drawer-backdrop.open');
        expect(firstDrawer).not.toBeNull();
        detailButtons()[2].click();
        expect(firstDrawer?.isConnected).toBe(false);
        expect(document.querySelectorAll('.dash-drawer-backdrop.open')).toHaveLength(1);
        expect(document.querySelector('.dash-detail-title-vi')?.textContent).toBe('bếp');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(document.querySelector('.dash-drawer-backdrop.open')).toBeNull();
    });

    it('uses safe maxId+1 insert, blocks duplicate quiz IDs and empty correct options, and uses PATCH on edit (ADM-03 / CDX-02)', async () => {
        const originalUrl = APP_CONFIG.SUPABASE_URL;
        const originalKey = APP_CONFIG.SUPABASE_ANON_KEY;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-key-demo';

        const fixtures = makeFixtures();
        const requests: Array<{ url: string; method: string; headers?: Record<string, string> }> = [];
        let rejectInsertConflict = false;

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = init?.method || 'GET';
                const headers = (init?.headers || {}) as Record<string, string>;
                requests.push({ url, method, headers });

                if (url.includes('/auth/v1/token')) {
                    return {
                        ok: true,
                        json: async () => ({
                            access_token: 'admin-token',
                            expires_in: 3600,
                            user: { id: 'admin-uid-1', email: 'admin@xodang.edu.vn' }
                        })
                    } as Response;
                }
                if (url.includes('/rest/v1/admin_users')) {
                    return { ok: true, json: async () => [{ user_id: 'admin-uid-1', email: 'admin@xodang.edu.vn' }] } as Response;
                }
                if (url.includes('/rest/v1/contributions') && method === 'HEAD') {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'Content-Range': '0-0/2' }),
                        text: async () => ''
                    } as Response;
                }
                if (url.includes('/rest/v1/p0_reviews') || url.includes('/rest/v1/kwic_decisions')) {
                    return { ok: true, text: async () => '[]' } as Response;
                }
                if (url.includes('/rest/v1/quiz_items') && method === 'GET') {
                    return {
                        ok: true,
                        text: async () => JSON.stringify([
                            { id: '8', question: 'Q8', option_a: 'A8', option_b: 'B8', option_c: 'C8', option_d: '', correct_answer: 'B', category: 'Chung', note: '' },
                            { id: '9', question: 'Q9', option_a: 'A9', option_b: 'B9', option_c: '', option_d: '', correct_answer: 'A', category: 'Chung', note: '' }
                        ])
                    } as Response;
                }
                if (url.includes('/rest/v1/quiz_items') && method === 'POST') {
                    if (rejectInsertConflict) {
                        return {
                            ok: false,
                            status: 409,
                            text: async () => JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint' })
                        } as Response;
                    }
                    return { ok: true, text: async () => JSON.stringify([JSON.parse(String(init?.body || '{}'))]) } as Response;
                }
                if (url.includes('/rest/v1/quiz_items') && method === 'PATCH') {
                    return { ok: true, text: async () => JSON.stringify([JSON.parse(String(init?.body || '{}'))]) } as Response;
                }
                if (url.includes('/rest/v1/game_items') || url.includes('/rest/v1/chat_faqs')) {
                    return { ok: true, text: async () => '[]' } as Response;
                }
                if (url.endsWith('p0-qa.json')) {
                    return { ok: true, json: async () => fixtures.p0Qa } as Response;
                }
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        try {
            await signInAdmin('admin@xodang.edu.vn', 'pass');
            await initDashboard();

            const dashboardEl = document.getElementById('dashboard')!;
            dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[3].click();
            await vi.waitFor(() => {
                expect(dashboardEl.textContent).toContain('Thêm câu trắc nghiệm');
            });

            const addQuizBtn = Array.from(dashboardEl.querySelectorAll('button')).find((b) =>
                b.textContent?.includes('Thêm câu trắc nghiệm')
            )!;
            addQuizBtn.click();

            const modalForm = document.querySelector<HTMLFormElement>('.dash-modal-backdrop.open form')!;
            const idInput = modalForm.querySelector<HTMLInputElement>('input[type="text"]')!;
            expect(idInput.value).toBe('10');

            const textarea = modalForm.querySelector<HTMLTextAreaElement>('textarea')!;
            const textInputs = Array.from(modalForm.querySelectorAll<HTMLInputElement>('input[type="text"]'));
            const select = modalForm.querySelector<HTMLSelectElement>('select')!;

            textarea.value = 'Câu kiểm tra mới';
            textInputs[2].value = 'Phương án A';
            textInputs[3].value = 'Phương án B';
            textInputs[4].value = '';
            select.value = 'C';
            modalForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

            await vi.waitFor(() => {
                const errBanner = modalForm.querySelector('[role="alert"]');
                expect(errBanner?.textContent).toContain('Đáp án C đang trống');
            });
            expect(document.querySelector('.dash-modal-backdrop.open')).not.toBeNull();

            select.value = 'A';
            rejectInsertConflict = true;
            modalForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

            await vi.waitFor(() => {
                const errBanner = modalForm.querySelector('[role="alert"]');
                expect(errBanner?.textContent).toContain('đã tồn tại');
            });
            expect(document.querySelector('.dash-modal-backdrop.open')).not.toBeNull();

            const postReq = requests.find((r) => r.url.includes('/rest/v1/quiz_items') && r.method === 'POST')!;
            expect(postReq.url).not.toContain('on_conflict');
            expect(postReq.headers?.Prefer || '').not.toContain('merge-duplicates');

            rejectInsertConflict = false;
            modalForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await vi.waitFor(() => {
                expect(document.querySelector('.dash-modal-backdrop.open')).toBeNull();
            });

            const editQuizBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-table-quiz button')).find((b) =>
                b.textContent?.includes('Sửa')
            )!;
            editQuizBtn.click();

            const editForm = document.querySelector<HTMLFormElement>('.dash-modal-backdrop.open form')!;
            editForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await vi.waitFor(() => {
                expect(document.querySelector('.dash-modal-backdrop.open')).toBeNull();
            });

            const patchReq = requests.find((r) => r.url.includes('/rest/v1/quiz_items') && r.method === 'PATCH');
            expect(patchReq).toBeDefined();
        } finally {
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalUrl;
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = originalKey;
        }
    });

    it('prevents stale filter responses from overwriting newer contribution filters and preserves other drafts on moderation (CDX-03 / ADM-07)', async () => {
        const originalUrl = APP_CONFIG.SUPABASE_URL;
        const originalKey = APP_CONFIG.SUPABASE_ANON_KEY;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-key-demo';

        const fixtures = makeFixtures();
        let resolvePendingFirst!: (res: Response) => void;
        let resolveApprovedSecond!: (res: Response) => void;
        let pendingCallCount = 0;
        const pendingIds = ['first', 'second', ...Array.from({ length: 498 }, (_, idx) => `pending-${idx}`)];
        const pendingRows = pendingIds.map((id) => ({
            id,
            type: 'vocab',
            entry_kind: 'word',
            vietnamese: id,
            xodang: 'Kơbố',
            status: 'pending',
            created_at: '2026-12-04T00:00:00Z'
        }));


        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = init?.method || 'GET';

                if (url.includes('/auth/v1/token')) {
                    return {
                        ok: true,
                        json: async () => ({
                            access_token: 'admin-token',
                            expires_in: 3600,
                            user: { id: 'admin-uid-1', email: 'admin@xodang.edu.vn' }
                        })
                    } as Response;
                }
                if (url.includes('/rest/v1/admin_users')) {
                    return { ok: true, json: async () => [{ user_id: 'admin-uid-1', email: 'admin@xodang.edu.vn' }] } as Response;
                }
                if (url.includes('/rest/v1/contributions') && method === 'HEAD') {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'Content-Range': '0-0/501' }),
                        text: async () => ''
                    } as Response;
                }
                if (url.includes('/rest/v1/rpc/reject_contribution') && method === 'POST') {
                    return new Response(null, { status: 204 });
                }
                if (url.includes('/rest/v1/contributions') && method === 'PATCH') {
                    return new Response(null, { status: 204 });
                }
                if (url.includes('/rest/v1/contributions') && url.includes('status=eq.pending')) {
                    pendingCallCount += 1;
                    if (pendingCallCount === 1) {
                        return new Promise<Response>((resolve) => {
                            resolvePendingFirst = resolve;
                        });
                    }
                    return { ok: true, text: async () => JSON.stringify(pendingRows) } as Response;
                }
                if (url.includes('/rest/v1/contributions') && url.includes('status=eq.approved')) {
                    return new Promise<Response>((resolve) => {
                        resolveApprovedSecond = resolve;
                    });
                }
                if (url.includes('/rest/v1/p0_reviews') || url.includes('/rest/v1/kwic_decisions')) {
                    return { ok: true, text: async () => '[]' } as Response;
                }
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        try {
            await signInAdmin('admin@xodang.edu.vn', 'pass');
            await initDashboard();

            const dashboardEl = document.getElementById('dashboard')!;
            dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[1].click();

            await vi.waitFor(() => {
                expect(resolvePendingFirst).toBeTypeOf('function');
            });

            const approvedBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-subtab')).find((b) =>
                b.textContent === 'Đã duyệt'
            )!;
            approvedBtn.click();

            await vi.waitFor(() => {
                expect(resolveApprovedSecond).toBeTypeOf('function');
            });

            resolveApprovedSecond({
                ok: true,
                text: async () => JSON.stringify([
                    {
                        id: 'c-approved',
                        type: 'vocab',
                        entry_kind: 'word',
                        vietnamese: 'Mục đã duyệt mới nhất',
                        xodang: 'Bơ rơ ha',
                        pronunciation: '',
                        reading_content: '',
                        contributor_name: 'Cô Lan',
                        audio_path: '',
                        audio_url: '',
                        status: 'approved',
                        review_note: '',
                        approved_entry_id: 100,
                        reviewed_by: 'admin@xodang.edu.vn',
                        reviewed_at: '2026-12-05T00:00:00Z',
                        created_at: '2026-12-05T00:00:00Z'
                    }
                ])
            } as Response);

            await vi.waitFor(() => {
                const inputs = Array.from(dashboardEl.querySelectorAll<HTMLInputElement>('.dash-contrib-list input'));
                expect(inputs.some((i) => i.value === 'Mục đã duyệt mới nhất')).toBe(true);
            });

            resolvePendingFirst({
                ok: true,
                text: async () => JSON.stringify([
                    {
                        id: 'c-stale-1',
                        type: 'vocab',
                        entry_kind: 'word',
                        vietnamese: 'Mục cũ trả về trễ',
                        xodang: 'Kơbố',
                        pronunciation: '',
                        reading_content: '',
                        contributor_name: 'Người cũ',
                        audio_path: '',
                        audio_url: '',
                        status: 'pending',
                        review_note: '',
                        approved_entry_id: null,
                        reviewed_by: null,
                        reviewed_at: null,
                        created_at: '2026-12-04T00:00:00Z'
                    },
                    {
                        id: 'c-stale-2',
                        type: 'vocab',
                        entry_kind: 'word',
                        vietnamese: 'Mục cũ thứ hai',
                        xodang: 'Pơlê',
                        pronunciation: '',
                        reading_content: '',
                        contributor_name: 'Người cũ',
                        audio_path: '',
                        audio_url: '',
                        status: 'pending',
                        review_note: '',
                        approved_entry_id: null,
                        reviewed_by: null,
                        reviewed_at: null,
                        created_at: '2026-12-04T00:00:00Z'
                    }
                ])
            } as Response);

            await new Promise((r) => setTimeout(r, 20));
            const inputsAfter = Array.from(dashboardEl.querySelectorAll<HTMLInputElement>('.dash-contrib-list input'));
            expect(inputsAfter.some((i) => i.value === 'Mục đã duyệt mới nhất')).toBe(true);
            expect(inputsAfter.some((i) => i.value === 'Mục cũ trả về trễ')).toBe(false);

            const contribNavBadge = dashboardEl.querySelectorAll('.dash-rail-item')[1].querySelector('.dash-pill');
            expect(contribNavBadge?.textContent).toBe('501 chờ');

            const pendingTab = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-subtab')).find((b) =>
                b.textContent === 'Chờ duyệt'
            )!;
            pendingTab.click();
            const firstCard = await vi.waitFor(() => {
                const card = dashboardEl.querySelector<HTMLElement>('[data-contrib-id="first"]');
                expect(card).not.toBeNull();
                return card!;
            });
            const secondCard = dashboardEl.querySelector<HTMLElement>('[data-contrib-id="second"]')!;
            const currentContribBadge = () => dashboardEl.querySelectorAll('.dash-rail-item')[1].querySelector('.dash-pill');
            expect(currentContribBadge()?.textContent).toBe('501 chờ');
            const draftInput = secondCard.querySelector<HTMLInputElement>('input')!;
            draftInput.value = 'Đang sửa';
            const reject = Array.from(firstCard.querySelectorAll('button')).find((b) => b.textContent === 'Từ chối')!;
            reject.click();

            await vi.waitFor(() => {
                expect(firstCard.isConnected).toBe(false);
                expect(draftInput.isConnected).toBe(true);
                expect(draftInput.value).toBe('Đang sửa');
                expect(document.activeElement).toBe(secondCard);
                expect(currentContribBadge()?.textContent).toBe('500 chờ');
            });

        } finally {
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalUrl;
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = originalKey;
        }
    });

    it('requires confirmation before clearing Queue Drawer and handles inert + single-layer Escape stack (ADM-08 / ADM-11 / PUB-13 / ADM-09)', async () => {
        const fixtures = makeFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.endsWith('p0-qa.json')) return { ok: true, json: async () => fixtures.p0Qa } as Response;
                if (url.endsWith('kwic.json')) return { ok: true, json: async () => fixtures.kwic } as Response;
                if (url.endsWith('tudien.json')) return { ok: true, json: async () => fixtures.tudien } as Response;
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        const initialState = createEmptyPersistedState();
        initialState.queue = [
            {
                id: 'q-1',
                sheet: 'Tu_Dien',
                sheetLabel: 'Từ điển chính',
                rowId: 'ai',
                fieldKey: 'Tu_Xo_Dang',
                fieldLabel: 'Từ Xơ Đăng sửa lại',
                oldVal: 'cu',
                newVal: 'Kơbố',
                note: '',
                ts: '09:00:00'
            }
        ];
        await saveDashboardState(initialState);

        Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true, writable: true });
        setLocalPreviewUnlocked(true);
        await initDashboard();

        const dashboardEl = document.getElementById('dashboard')!;
        const sidebar = document.getElementById('dashSidebar')!;
        const menuBtn = dashboardEl.querySelector<HTMLButtonElement>('.dash-mobile-menu-btn')!;
        const drawerBackdrop = dashboardEl.querySelector<HTMLElement>('.dash-drawer-backdrop')!;

        expect(sidebar.hasAttribute('inert')).toBe(true);
        expect(drawerBackdrop.hasAttribute('inert')).toBe(true);
        expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

        menuBtn.click();
        expect(sidebar.classList.contains('open')).toBe(true);
        expect(sidebar.hasAttribute('inert')).toBe(false);
        expect(menuBtn.getAttribute('aria-expanded')).toBe('true');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(sidebar.classList.contains('open')).toBe(false);
        expect(sidebar.hasAttribute('inert')).toBe(true);
        expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

        const queueBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-topbar-actions button')).find((b) =>
            b.textContent?.includes('Nhật ký')
        )!;
        queueBtn.click();
        expect(drawerBackdrop.classList.contains('open')).toBe(true);
        expect(drawerBackdrop.hasAttribute('inert')).toBe(false);

        const clearBtn = Array.from(drawerBackdrop.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent === 'Xóa danh sách'
        )!;
        clearBtn.click();

        const confirmDialog = document.querySelector<HTMLElement>('body > .dash-modal-backdrop.open')!;
        expect(confirmDialog).not.toBeNull();

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(document.querySelector('body > .dash-modal-backdrop.open')).toBeNull();
        expect(drawerBackdrop.classList.contains('open')).toBe(true);
        expect((await loadDashboardState()).queue.length).toBe(1);

        clearBtn.click();
        const confirmBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('body > .dash-modal-backdrop.open button')).find((b) =>
            b.textContent === 'Xóa danh sách'
        )!;
        confirmBtn.click();

        await vi.waitFor(async () => {
            expect((await loadDashboardState()).queue.length).toBe(0);
        });

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(drawerBackdrop.classList.contains('open')).toBe(false);
        expect(drawerBackdrop.hasAttribute('inert')).toBe(true);

        const skipLink = dashboardEl.querySelector<HTMLAnchorElement>('.dash-skip-link')!;
        const dashMain = document.getElementById('dashMain')!;
        expect(dashMain.tagName).toBe('MAIN');
        const hashBefore = window.location.hash;
        skipLink.click();
        expect(document.activeElement).toBe(dashMain);
        expect(window.location.hash).toBe(hashBefore);

        for (const ch of ['ƀ', 'ê̆', 'ô̆', 'ơ̆', 'â̆', 'ư̆']) {
            expect(XODANG_DIACRITIC_KEYS).toContain(ch);
        }

        const donutSlices = dashboardEl.querySelectorAll('.dash-donut-slice');
        donutSlices.forEach((slice) => {
            expect(slice.hasAttribute('tabindex')).toBe(false);
        });
        const firstLegendBtn = dashboardEl.querySelector<HTMLButtonElement>('.dash-legend-trigger')!;
        const firstKey = firstLegendBtn.dataset.donutKey!;
        firstLegendBtn.click();
        expect((document.activeElement as HTMLElement | null)?.dataset.donutKey).toBe(firstKey);
    });

    it('renders quick actions, clickable health filters, mobile bottom nav, and legacy tool toggle (Group B)', async () => {
        const fixtures = makeFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                let data: unknown = fixtures.overview;
                if (url.endsWith('p0-qa.json')) data = fixtures.p0Qa;
                else if (url.endsWith('kwic.json')) data = fixtures.kwic;
                else if (url.endsWith('tudien.json')) data = fixtures.tudien;
                return {
                    ok: true,
                    json: async () => data
                } as Response;
            })
        );

        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        expect(dashboardEl.querySelector('.dash-quick-actions')).not.toBeNull();
        expect(dashboardEl.querySelectorAll('.dash-mobile-nav-item').length).toBe(4);
        expect(dashboardEl.querySelector('.dash-health-panel')).not.toBeNull();
        expect(dashboardEl.querySelector('.dash-activity-panel')).not.toBeNull();

        const firstHealthRow = dashboardEl.querySelector<HTMLButtonElement>('.dash-health-row');
        expect(firstHealthRow).not.toBeNull();
        firstHealthRow!.click();

        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-loading')).toBeNull();
            expect(dashboardEl.querySelector('.dash-health-chips')).not.toBeNull();
        });

        const activeChip = dashboardEl.querySelector<HTMLButtonElement>('.dash-health-chips .dash-toggle-chip.active');
        expect(activeChip).not.toBeNull();
        expect(activeChip!.textContent).toContain('Thiếu giọng đọc');

        const legacyToggle = dashboardEl.querySelector<HTMLButtonElement>('.dash-legacy-toggle-btn');
        expect(legacyToggle).not.toBeNull();
        expect(legacyToggle!.getAttribute('aria-expanded')).toBe('false');
        legacyToggle!.click();
        expect(legacyToggle!.getAttribute('aria-expanded')).toBe('true');
    });

    it('parses CSV and JSON import batches with orthography normalization and supports bulk actions & batch import modal (Group C)', async () => {
        const csvParsed = parseDictionaryImportText(
            '\uFEFFTiếng Việt,Tiếng Xơ Đăng,Chủ đề\n"mặt trời, ánh nắng",lěm,Thiên nhiên\n,thiếu nghĩa,\ncon suối,đak,Thiên nhiên'
        );
        expect(csvParsed.error).toBeUndefined();
        expect(csvParsed.items).toHaveLength(2);
        expect(csvParsed.skipped).toBe(1);
        expect(csvParsed.normalizedCount).toBe(1);
        expect(csvParsed.items[0].viet).toBe('mặt trời, ánh nắng');
        expect(csvParsed.items[0].ethnic).toBe('lĕm');

        const jsonParsed = parseDictionaryImportText(
            JSON.stringify([{ viet: 'ngọn núi', ethnic: 'ngok', pronunciation: 'ngok' }])
        );
        expect(jsonParsed.items).toHaveLength(1);
        expect(jsonParsed.items[0].viet).toBe('ngọn núi');

        const fixtures = makeFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                let data: unknown = fixtures.overview;
                if (url.endsWith('p0-qa.json')) data = fixtures.p0Qa;
                else if (url.endsWith('kwic.json')) data = fixtures.kwic;
                else if (url.endsWith('tudien.json')) data = fixtures.tudien;
                return {
                    ok: true,
                    json: async () => data
                } as Response;
            })
        );

        setLocalPreviewUnlocked(true);
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-loading')).toBeNull();
            expect(dashboardEl.querySelectorAll('.dash-td-check .dash-checkbox').length).toBeGreaterThan(0);
        });

        const firstCheckbox = dashboardEl.querySelector<HTMLInputElement>('.dash-td-check .dash-checkbox')!;
        firstCheckbox.checked = true;
        firstCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

        const bulkBar = dashboardEl.querySelector<HTMLElement>('.dash-bulk-bar')!;
        expect(bulkBar.style.display).toBe('flex');
        expect(bulkBar.textContent).toContain('Đã chọn 1 mục');

        const verifyBtn = Array.from(bulkBar.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Xác thực')
        )!;
        verifyBtn.click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector<HTMLElement>('.dash-bulk-bar')?.style.display).toBe('none');
        });

        const importBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Nhập hàng loạt')
        )!;
        importBtn.click();

        const importModal = document.querySelector<HTMLFormElement>('body > .dash-modal-backdrop.open form')!;
        expect(importModal).not.toBeNull();
        const textarea = importModal.querySelector<HTMLTextAreaElement>('textarea')!;
        textarea.value = 'Tiếng Việt,Tiếng Xơ Đăng\nchim đại bàng,klăng';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));

        expect(importModal.textContent).toContain('1 mục hợp lệ');
        importModal.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        await vi.waitFor(() => {
            expect(dashboardEl.textContent).toContain('chim đại bàng');
            expect(dashboardEl.textContent).toContain('klăng');
        });
    });
});
