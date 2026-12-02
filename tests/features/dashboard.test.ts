import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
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
});
