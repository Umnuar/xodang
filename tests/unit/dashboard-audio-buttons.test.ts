import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import dashboardHtml from '@/features/dashboard/dashboard.html?raw';
import { initDashboard } from '@/features/dashboard/dashboard';
import { clearDashboardDataCache } from '@/features/dashboard/dashboard-data.service';
import { syncAudioButtons } from '@/features/dashboard/dashboard-shared';
import { setLocalPreviewUnlocked } from '@/features/dashboard/dashboard-store';
import { el, iconNode } from '@/features/dashboard/dashboard-dom';
import { eventBus } from '@/utils/event-bus';

class MockAudio {
    static instances: MockAudio[] = [];
    src: string;
    paused = false;
    private listeners = new Map<string, Array<() => void>>();

    constructor(src: string) {
        this.src = src;
        MockAudio.instances.push(this);
    }

    addEventListener(type: string, cb: () => void): void {
        const list = this.listeners.get(type) || [];
        list.push(cb);
        this.listeners.set(type, list);
    }

    play(): Promise<void> {
        this.paused = false;
        return Promise.resolve();
    }

    pause(): void {
        this.paused = true;
    }

    emit(type: string): void {
        for (const cb of this.listeners.get(type) || []) {
            cb();
        }
    }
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

describe('Dashboard Audio In-Place Sync Regression Tests (ADM-01 / A2-1)', () => {
    beforeEach(() => {
        installMemoryStorage();
        clearDashboardDataCache();
        eventBus.clear();
        MockAudio.instances = [];
        vi.stubGlobal('Audio', MockAudio);
        document.body.innerHTML = `<div id="toastContainer"></div><main>${dashboardHtml}</main>`;
    });

    afterEach(() => {
        eventBus.clear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        clearDashboardDataCache();
    });

    it('updates pill, icon, and button audio variants in-place via syncAudioButtons', () => {
        const pillBtn = el('button', {
            type: 'button',
            className: 'dash-audio-pill',
            'data-audio-id': 'audio-1',
            'data-audio-variant': 'pill',
            'aria-pressed': 'false'
        }, [iconNode('volume-2', 13), el('span', { textContent: 'Nghe' })]);

        const iconBtn = el('button', {
            type: 'button',
            className: 'dash-icon-btn dash-icon-btn-sm',
            'data-audio-id': 'audio-2',
            'data-audio-variant': 'icon',
            'aria-pressed': 'false'
        }, [iconNode('volume-2', 14)]);

        const fullBtn = el('button', {
            type: 'button',
            className: 'dash-btn dash-btn-secondary dash-btn-sm',
            'data-audio-id': 'audio-1',
            'data-audio-variant': 'button',
            'data-audio-idle-label': 'Nghe bản thu âm',
            'data-audio-playing-label': 'Đang phát...',
            'aria-pressed': 'false'
        }, [iconNode('volume-2', 14), el('span', { textContent: 'Nghe bản thu âm' })]);

        document.body.append(pillBtn, iconBtn, fullBtn);

        syncAudioButtons('audio-1');
        expect(pillBtn.classList.contains('is-playing')).toBe(true);
        expect(pillBtn.classList.contains('playing')).toBe(true);
        expect(pillBtn.getAttribute('aria-pressed')).toBe('true');
        expect(pillBtn.textContent).toContain('Đang phát');

        expect(fullBtn.classList.contains('is-playing')).toBe(true);
        expect(fullBtn.getAttribute('aria-pressed')).toBe('true');
        expect(fullBtn.textContent).toContain('Đang phát...');

        expect(iconBtn.classList.contains('is-playing')).toBe(false);
        expect(iconBtn.getAttribute('aria-pressed')).toBe('false');

        syncAudioButtons('audio-2');
        expect(pillBtn.classList.contains('is-playing')).toBe(false);
        expect(pillBtn.textContent).toContain('Nghe');
        expect(iconBtn.classList.contains('is-playing')).toBe(true);
        expect(iconBtn.classList.contains('dash-audio-icon-playing')).toBe(true);
        expect(iconBtn.getAttribute('aria-pressed')).toBe('true');

        syncAudioButtons(null);
        expect(iconBtn.classList.contains('is-playing')).toBe(false);
        expect(iconBtn.getAttribute('aria-pressed')).toBe('false');
    });

    it('preserves unsaved P0 input text and DOM nodes across play, ended, and stop without re-rendering', async () => {
        const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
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
                                audioId: '1tcpFIJQTq2gakySDg-us78wkyi7SzQkj',
                                flag: 'EMPTY_TARGET_XD',
                                note: 'Cần bổ sung'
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
                    tuDienAudio: 1,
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
        });
        vi.stubGlobal('fetch', fetchSpy);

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

        const inputBefore = dashboardEl.querySelector<HTMLInputElement>('.dash-table-p0 input[type="text"]')!;
        const audioBtn = dashboardEl.querySelector<HTMLButtonElement>('button[data-audio-id]')!;
        expect(inputBefore).not.toBeNull();
        expect(audioBtn).not.toBeNull();

        inputBefore.value = 'Bơ rơ ha đang gõ dở';
        const fetchCountBefore = fetchSpy.mock.calls.length;

        audioBtn.click();
        expect(audioBtn.classList.contains('is-playing')).toBe(true);
        expect(audioBtn.getAttribute('aria-pressed')).toBe('true');
        expect(dashboardEl.querySelector<HTMLInputElement>('.dash-table-p0 input[type="text"]')).toBe(inputBefore);
        expect(inputBefore.value).toBe('Bơ rơ ha đang gõ dở');
        expect(fetchSpy.mock.calls.length).toBe(fetchCountBefore);

        MockAudio.instances[0].emit('ended');
        expect(audioBtn.classList.contains('is-playing')).toBe(false);
        expect(audioBtn.getAttribute('aria-pressed')).toBe('false');
        expect(inputBefore.value).toBe('Bơ rơ ha đang gõ dở');
        expect(fetchSpy.mock.calls.length).toBe(fetchCountBefore);

        audioBtn.click();
        expect(audioBtn.classList.contains('is-playing')).toBe(true);
        audioBtn.click();
        expect(audioBtn.classList.contains('is-playing')).toBe(false);
        expect(inputBefore.value).toBe('Bơ rơ ha đang gõ dở');
        expect(fetchSpy.mock.calls.length).toBe(fetchCountBefore);
    });
});
