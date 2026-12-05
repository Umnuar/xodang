import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import dashboardHtml from '@/features/dashboard/dashboard.html?raw';
import { initDashboard } from '@/features/dashboard/dashboard';
import { clearDashboardDataCache } from '@/features/dashboard/dashboard-data.service';
import {
    createEmptyPersistedState,
    loadDashboardState,
    reconcileSyncedQueue,
    saveDashboardState,
    setLocalPreviewUnlocked,
    syncQueueToGoogleSheet
} from '@/features/dashboard/dashboard-store';
import type { DashboardEditItem } from '@/features/dashboard/dashboard-types';
import { eventBus } from '@/utils/event-bus';

function makeEditItem(id: string, rowId: string): DashboardEditItem {
    return {
        id,
        sheet: 'Tu_Dien',
        sheetLabel: 'Từ điển chính',
        rowId,
        fieldKey: 'Tu_Xo_Dang',
        fieldLabel: 'Từ Xơ Đăng sửa lại',
        oldVal: 'cu',
        newVal: `moi-${id}`,
        note: '',
        ts: '10:00:00'
    };
}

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

describe('Dashboard Queue Sync Race Regression Tests (CDX-05)', () => {
    const originalSyncUrl = APP_CONFIG.DASHBOARD_SYNC_URL;

    beforeEach(() => {
        installMemoryStorage();
        clearDashboardDataCache();
        eventBus.clear();
        (APP_CONFIG as unknown as Record<string, string>).DASHBOARD_SYNC_URL = 'https://sync.example.test/webhook';
        document.body.innerHTML = `<div id="toastContainer"></div><main>${dashboardHtml}</main>`;
    });

    afterEach(() => {
        (APP_CONFIG as unknown as Record<string, string>).DASHBOARD_SYNC_URL = originalSyncUrl;
        eventBus.clear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        clearDashboardDataCache();
    });

    it('reconciles only acknowledged IDs and preserves edits created mid-sync', () => {
        const item1 = makeEditItem('batch-1', 'ai');
        const item2 = makeEditItem('batch-2', 'em');
        const item3 = makeEditItem('mid-flight-3', 'nha');

        const sentIds = new Set([item1.id, item2.id]);
        const remaining = reconcileSyncedQueue([item3, item1, item2], sentIds);
        expect(remaining.map((x) => x.id)).toEqual(['mid-flight-3']);
    });

    it('rejects invalid or negative remote responses so the queue is never dropped', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({
                ok: true,
                text: async () => JSON.stringify({ ok: false, error: 'quota' })
            } as Response))
        );

        await expect(syncQueueToGoogleSheet([makeEditItem('1', 'ai')])).rejects.toThrow('từ chối');

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({
                ok: true,
                text: async () => '<html>invalid</html>'
            } as Response))
        );

        await expect(syncQueueToGoogleSheet([makeEditItem('1', 'ai')])).rejects.toThrow('không hợp lệ');
    });

    it.each(['', '{}', 'null', '[]', 'true', '{"ok":true,"syncedCount":0}'])(
        'keeps edits queued when the response does not acknowledge the full batch (%j)',
        async (body) => {
            vi.stubGlobal('fetch', vi.fn(async () => new Response(body)));
            await expect(syncQueueToGoogleSheet([makeEditItem('1', 'ai')])).rejects.toThrow('không hợp lệ');
        }
    );

    it('keeps edits added during an in-flight drawer sync in persisted queue', async () => {
        const initialPersisted = createEmptyPersistedState();
        initialPersisted.queue = [makeEditItem('initial-1', 'ai')];
        await saveDashboardState(initialPersisted);

        let resolveSync!: (res: Response) => void;
        const syncPromise = new Promise<Response>((resolve) => {
            resolveSync = resolve;
        });

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.includes('sync.example.test')) {
                    return syncPromise;
                }
                if (url.endsWith('p0-qa.json')) {
                    return {
                        ok: true,
                        json: async () => ({
                            p0: [
                                {
                                    id: 1,
                                    sheet: 'Tu_Dien',
                                    origRow: '2',
                                    vi: 'Xin chào',
                                    xd: '',
                                    audioId: '',
                                    flag: 'EMPTY_TARGET_XD',
                                    note: ''
                                }
                            ],
                            game: [],
                            quiz: [],
                            chat: []
                        })
                    } as Response;
                }
                if (url.endsWith('tudien.json')) {
                    return { ok: true, json: async () => [] } as Response;
                }
                return {
                    ok: true,
                    json: async () => ({
                        generatedAt: '2026-12-05T00:00:00.000Z',
                        totalRows: 10,
                        sheetCounts: { Tu_Dien: 1, Loi_P0_Can_Sua: 1, Game: 0, Data_Tracnghiem: 0, Data_Chat: 0, Tu_Don_VOV4_KWIC_Cho_Duyet: 0 },
                        tuDienAudio: 0,
                        tuDienStatus: [],
                        kwicPriority: [],
                        kwicOrigin: [],
                        gameStatus: { ok: 0, missingPrompt: 0, missingTone: 0, kuePrefix: 0 },
                        vovCategories: [],
                        dialectSubgroups: [],
                        derivativePrefixes: [],
                        sourceRows: []
                    })
                } as Response;
            })
        );

        setLocalPreviewUnlocked(true);
        await initDashboard();

        const dashboardEl = document.getElementById('dashboard')!;
        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelectorAll('[role="tab"]').length).toBe(3);
        });
        dashboardEl.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-table-p0')).not.toBeNull();
        });

        const queueBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-topbar-actions button')).find((b) =>
            b.textContent?.includes('Nhật ký')
        )!;
        queueBtn.click();

        const syncBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-drawer button')).find((b) =>
            b.textContent?.includes('Gửi dữ liệu dự phòng')
        )!;
        syncBtn.click();

        const p0Input = dashboardEl.querySelector<HTMLInputElement>('.dash-table-p0 input[type="text"]')!;
        p0Input.value = 'Bơ rơ ha';
        const p0SaveBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-table-p0 button')).find((b) =>
            b.textContent?.includes('Lưu')
        )!;
        p0SaveBtn.click();

        await vi.waitFor(async () => {
            const snap = await loadDashboardState();
            expect(snap.queue.length).toBe(2);
        });

        resolveSync({
            ok: true,
            text: async () => JSON.stringify({ ok: true })
        } as Response);

        await vi.waitFor(async () => {
            const after = await loadDashboardState();
            expect(after.queue.length).toBe(1);
            expect(after.queue[0].id).not.toBe('initial-1');
            expect(after.queue[0].newVal).toBe('Bơ rơ ha');
        });
    });
});
