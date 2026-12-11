import * as nodeFs from 'fs';
import * as nodePath from 'path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import dashboardHtml from '@/features/dashboard/dashboard.html?raw';
import { APP_CONFIG } from '@/shared/constants/config';
import { AudioRecorder, SPEECH_AUDIO_BITS_PER_SECOND } from '@/features/contribute/recorder';
import { initDashboard } from '@/features/dashboard/dashboard';
import {
    clearMemoryLocalAudioClipsForTests,
    getLocalAudioCacheStatsForTests,
    getLocalAudioQueueStats,
    isLocalAudioRef,
    listPendingLocalAudioClips,
    MAX_LOCAL_AUDIO_MEMORY_CACHE,
    MAX_LOCAL_AUDIO_QUEUE_BYTES_LOW_MEM,
    resolveLocalAudioUrl,
    saveLocalEntryAudio,
    setActivePlayingLocalAudioRef
} from '@/features/dashboard/dashboard-audio-store';
import { clearDashboardDataCache, loadP0OnlyData } from '@/features/dashboard/dashboard-data.service';
import { setLocalPreviewUnlocked } from '@/features/dashboard/dashboard-store';
import { renderAudioStudioPanel } from '@/features/dashboard/tabs/audio-studio-section';
import {
    createSupabaseDictionaryEntry,
    extractAudioStoragePathFromUrl,
    fetchSupabaseQuizItems,
    resetSupabaseSchemaCachesForTests,
    signInAdmin,
    updateSupabaseDictionaryAudio,
    uploadDictionaryEntryAudio,
    validateAudioFileOrBlob
} from '@/services/supabase-admin.service';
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

class MockTrack {
    stopped = false;
    stop(): void {
        this.stopped = true;
    }
}

class MockMediaStream {
    tracks: MockTrack[];
    constructor() {
        this.tracks = [new MockTrack()];
    }
    getTracks(): MockTrack[] {
        return this.tracks;
    }
}

class MockMediaRecorder {
    static instances: MockMediaRecorder[] = [];
    static isTypeSupported = vi.fn((mime: string) => mime.includes('audio/webm'));

    state: 'inactive' | 'recording' = 'inactive';
    mimeType: string;
    options?: { mimeType?: string; audioBitsPerSecond?: number };
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;

    constructor(_stream: MediaStream, opts?: { mimeType?: string; audioBitsPerSecond?: number }) {
        this.mimeType = opts?.mimeType || 'audio/webm';
        this.options = opts;
        MockMediaRecorder.instances.push(this);
    }

    start(): void {
        this.state = 'recording';
    }

    stop(): void {
        if (this.state === 'inactive') return;
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['recorded-voice-bytes'], { type: this.mimeType }) });
        this.onstop?.();
    }
}

class MockAudio {
    static instances: MockAudio[] = [];
    src: string;
    paused = false;
    currentTime = 0;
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
}

function makeDashboardFixtures() {
    return {
        overview: {
            generatedAt: '2026-12-09T00:00:00.000Z',
            totalRows: 100,
            sheetCounts: {
                Tu_Dien: 3,
                Loi_P0_Can_Sua: 1,
                Game: 2,
                Data_Tracnghiem: 2,
                Data_Chat: 1,
                Tu_Don_VOV4_KWIC_Cho_Duyet: 1
            },
            tuDienAudio: 1,
            tuDienStatus: [
                { key: 'DA_XAC_THUC_DA_NGUON', label: 'Đã kiểm chứng nhiều nguồn', count: 2, color: '#1e7e48' },
                { key: 'CAN_GIAO_VIEN_DUYET', label: 'Cần kiểm duyệt', count: 1, color: '#d97706' }
            ],
            kwicPriority: [{ key: 'P1_RAT_PHO_BIEN', label: 'Rất hay gặp', count: 1, color: '#c05621' }],
            kwicOrigin: [{ key: 'VOV4_MOI_HOAN_TOAN', label: 'Từ mới hoàn toàn', count: 1, color: '#1e7e48' }],
            gameStatus: { ok: 2, missingPrompt: 0, missingTone: 0, kuePrefix: 0 },
            vovCategories: [],
            dialectSubgroups: [],
            derivativePrefixes: [],
            sourceRows: []
        },
        p0Qa: { p0: [], game: [], quiz: [], chat: [] },
        kwic: [],
        tudien: [
            {
                i: 1,
                v: 'con sông',
                x: 'Kơrông',
                kind: 'word' as const,
                p: 'Kơ-rông',
                a: 'audio_existing_1',
                ev: 'Con sông chảy qua làng.',
                ex: 'Kơrông tơlêi pơlê.',
                t: 'Thiên nhiên',
                d: 'krông',
                b: 'kơrông',
                s: ['TUDIEN_APP', 'VXD2008'],
                f: 12,
                st: 'DA_XAC_THUC_DA_NGUON',
                tr: 'Từ điển 2008 (tr. 55)'
            },
            {
                i: 2,
                v: 'xin chào buổi sáng',
                x: 'Bơ rơ ha hơgê',
                kind: 'phrase' as const,
                p: 'bơ-rơ-ha hơ-gê',
                a: '',
                ev: 'Xin chào buổi sáng mọi người.',
                ex: 'Bơ rơ ha hơgê mâu ngế.',
                t: 'Giao tiếp',
                d: 'bơrơha',
                b: '',
                s: ['CHINH_DIU_2017'],
                f: 4,
                st: 'CAN_GIAO_VIEN_DUYET',
                tr: 'Tài liệu hội thoại'
            },
            {
                i: 3,
                v: 'Hôm nay trời rất đẹp.',
                x: 'Hai kố plêh lĕm pá.',
                kind: 'sentence' as const,
                p: 'hai kố plêh lĕm pá',
                a: '',
                ev: '',
                ex: '',
                t: 'Đời sống',
                d: '',
                b: '',
                s: [],
                f: 1,
                st: 'CHUAN_NGUON_A',
                tr: ''
            }
        ]
    };
}

describe('Thread 4 — Dashboard Redesign & Direct Entry Voice Recording', () => {
    const originalUrl = APP_CONFIG.SUPABASE_URL;
    const originalKey = APP_CONFIG.SUPABASE_ANON_KEY;
    let createdObjectUrls: string[] = [];
    let revokedObjectUrls: string[] = [];
    let activeStreams: MockMediaStream[] = [];

    beforeEach(() => {
        installMemoryStorage();
        clearDashboardDataCache();
        clearMemoryLocalAudioClipsForTests();
        resetSupabaseSchemaCachesForTests();
        eventBus.clear();
        MockMediaRecorder.instances = [];
        MockAudio.instances = [];
        createdObjectUrls = [];
        revokedObjectUrls = [];
        activeStreams = [];

        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = '';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = '';

        vi.stubGlobal('Audio', MockAudio);
        vi.stubGlobal('MediaRecorder', MockMediaRecorder);
        Object.defineProperty(navigator, 'mediaDevices', {
            value: {
                getUserMedia: vi.fn(async () => {
                    const stream = new MockMediaStream();
                    activeStreams.push(stream);
                    return stream as unknown as MediaStream;
                })
            },
            configurable: true
        });
        vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
            const url = `blob:mock-audio-${createdObjectUrls.length + 1}`;
            createdObjectUrls.push(url);
            return url;
        });
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
            revokedObjectUrls.push(url);
        });

        document.body.innerHTML = `<div id="toastContainer"></div><main>${dashboardHtml}</main>`;
    });

    afterEach(() => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalUrl;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = originalKey;
        clearMemoryLocalAudioClipsForTests();
        clearDashboardDataCache();
        eventBus.clear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('renders the clean 6-column dictionary table, filters by topic & voice, and opens the Detail Drawer with secondary info', async () => {
        const fixtures = makeDashboardFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.endsWith('tudien.json')) return { ok: true, json: async () => fixtures.tudien } as Response;
                if (url.endsWith('p0-qa.json')) return { ok: true, json: async () => fixtures.p0Qa } as Response;
                if (url.endsWith('kwic.json')) return { ok: true, json: async () => fixtures.kwic } as Response;
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        setLocalPreviewUnlocked(true);
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        expect(dashboardEl.textContent).toContain('Thiếu giọng đọc');
        expect(dashboardEl.textContent).toContain('Thu âm nhanh (Phòng thu)');

        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-table-dict')).not.toBeNull();
        });

        const headers = Array.from(dashboardEl.querySelectorAll('.dash-table-dict thead th')).map(
            (th) => th.textContent?.trim() || ''
        );
        expect(headers).toHaveLength(6);
        expect(headers.slice(1)).toEqual(['Từ vựng', 'Chủ đề', 'Giọng đọc', 'Trạng thái', 'Thao tác']);

        const rows = dashboardEl.querySelectorAll('.dash-table-dict tbody tr');
        expect(rows).toHaveLength(3);

        // Row 1 has existing audio -> Nghe button + compact kind badge + friendly short status
        expect(rows[0].textContent).toContain('con sông');
        expect(rows[0].textContent).toContain('Kơrông');
        expect(rows[0].textContent).toContain('Từ');
        expect(rows[0].textContent).toContain('Nghe');
        expect(rows[0].textContent).toContain('Đã xác thực');
        expect(rows[0].textContent).not.toContain('DA_XAC_THUC_DA_NGUON');

        // Row 2 has no audio -> Thu âm button
        expect(rows[1].textContent).toContain('Thu âm');
        expect(rows[1].textContent).toContain('Cụm');
        expect(rows[1].textContent).toContain('Cần duyệt');

        // Click vocabulary cell on Row 1 -> opens Detail Drawer with pronunciation, examples, dialects & sources
        const vocabBtn = rows[0].querySelector<HTMLButtonElement>('.dash-vocab-cell-btn')!;
        vocabBtn.click();

        const drawer = document.querySelector<HTMLElement>('.dash-detail-drawer');
        expect(drawer).not.toBeNull();
        expect(drawer!.textContent).toContain('Kơ-rông');
        expect(drawer!.textContent).toContain('Kơrông tơlêi pơlê.');
        expect(drawer!.textContent).toContain('Con sông chảy qua làng.');
        expect(drawer!.textContent).toContain('krông');
        expect(drawer!.textContent).toContain('Từ điển 2008');

        // Close drawer with Escape
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(document.querySelector('.dash-detail-drawer')).toBeNull();

        // Filter by Topic = "Giao tiếp"
        const topicSelect = dashboardEl.querySelector<HTMLSelectElement>('select[aria-label="Lọc theo chủ đề"]')!;
        topicSelect.value = 'Giao tiếp';
        topicSelect.dispatchEvent(new Event('change', { bubbles: true }));
        await vi.waitFor(() => {
            expect(dashboardEl.querySelectorAll('.dash-table-dict tbody tr')).toHaveLength(1);
            expect(dashboardEl.querySelector('.dash-table-dict tbody')?.textContent).toContain('xin chào buổi sáng');
        });
    });

    it('records voice directly from a row, releases MediaStream tracks, saves locally, plays back, and deletes with confirmation', async () => {
        const fixtures = makeDashboardFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.endsWith('tudien.json')) return { ok: true, json: async () => fixtures.tudien } as Response;
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        setLocalPreviewUnlocked(true);
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelectorAll('.dash-table-dict tbody tr')).toHaveLength(3);
        });

        // Click "Thu âm" on Row 2 ("xin chào buổi sáng")
        const row2RecordBtn = dashboardEl.querySelectorAll('.dash-table-dict tbody tr')[1]
            .querySelector<HTMLButtonElement>('.dash-audio-record-pill')!;
        row2RecordBtn.click();

        const voiceModal = document.querySelector<HTMLElement>('.dash-modal-voice');
        expect(voiceModal).not.toBeNull();
        expect(voiceModal!.textContent).toContain('xin chào buổi sáng');
        expect(voiceModal!.textContent).toContain('Bơ rơ ha hơgê');
        expect(voiceModal!.textContent).toContain('bơ-rơ-ha hơ-gê');

        // Start recording
        const startBtn = Array.from(voiceModal!.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Bắt đầu thu âm')
        )!;
        startBtn.click();

        await vi.waitFor(() => {
            expect(voiceModal!.querySelector('[data-rec-state="recording"]')).not.toBeNull();
        });
        expect(activeStreams).toHaveLength(1);
        expect(activeStreams[0].tracks[0].stopped).toBe(false);

        // Stop recording -> stream tracks MUST be stopped immediately
        const stopBtn = Array.from(voiceModal!.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Dừng thu')
        )!;
        stopBtn.click();

        await vi.waitFor(() => {
            expect(voiceModal!.querySelector('[data-rec-state="recorded"]')).not.toBeNull();
        });
        expect(activeStreams[0].tracks[0].stopped).toBe(true);

        // Preview playback
        const previewBtn = Array.from(voiceModal!.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Nghe lại bản thu')
        )!;
        previewBtn.click();
        expect(MockAudio.instances.length).toBeGreaterThanOrEqual(1);

        // Save to entry -> modal closes, row immediately updates to show Nghe + Cục bộ
        const saveBtn = Array.from(voiceModal!.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Lưu vào từ này')
        )!;
        saveBtn.click();

        await vi.waitFor(() => {
            expect(document.querySelector('.dash-modal-voice')).toBeNull();
        });

        const updatedRow2 = dashboardEl.querySelectorAll('.dash-table-dict tbody tr')[1];
        const playPill = updatedRow2.querySelector<HTMLButtonElement>('button[data-audio-id]');
        expect(playPill).not.toBeNull();
        expect(isLocalAudioRef(playPill!.dataset.audioId)).toBe(true);
        expect(updatedRow2.textContent).toContain('Cục bộ');

        // Clicking Nghe resolves local audio URL and starts playback
        const resolvedUrl = await resolveLocalAudioUrl(playPill!.dataset.audioId!);
        expect(resolvedUrl).toContain('blob:mock-audio-');
        playPill!.click();
        await vi.waitFor(() => {
            expect(playPill!.classList.contains('is-playing')).toBe(true);
        });

        // Open recorder again via inline mic button -> delete audio with confirmation
        const retakeInlineBtn = updatedRow2.querySelector<HTMLButtonElement>('.dash-record-inline-btn')!;
        retakeInlineBtn.click();
        const modalAgain = document.querySelector<HTMLElement>('.dash-modal-voice')!;
        const removeOldBtn = Array.from(modalAgain.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Xóa giọng cũ')
        )!;
        removeOldBtn.click();

        const confirmBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('body > .dash-modal-backdrop.open button')).find(
            (b) => b.textContent === 'Xóa giọng đọc'
        )!;
        confirmBtn.click();

        await vi.waitFor(() => {
            const rowAfterDelete = dashboardEl.querySelectorAll('.dash-table-dict tbody tr')[1];
            expect(rowAfterDelete.querySelector('.dash-audio-record-pill')).not.toBeNull();
        });
    });

    it('cleans up MediaStream and revokes preview ObjectURL when closing recorder modal mid-recording', async () => {
        const fixtures = makeDashboardFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.endsWith('tudien.json')) return { ok: true, json: async () => fixtures.tudien } as Response;
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        setLocalPreviewUnlocked(true);
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelectorAll('.dash-table-dict tbody tr')).toHaveLength(3);
        });

        dashboardEl.querySelectorAll('.dash-table-dict tbody tr')[1]
            .querySelector<HTMLButtonElement>('.dash-audio-record-pill')!
            .click();

        const voiceModal = document.querySelector<HTMLElement>('.dash-modal-voice')!;
        const startBtn = Array.from(voiceModal.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Bắt đầu thu âm')
        )!;
        startBtn.click();

        await vi.waitFor(() => {
            expect(voiceModal.querySelector('[data-rec-state="recording"]')).not.toBeNull();
        });

        // Close modal mid-recording via Escape -> tracks MUST stop cleanly
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(document.querySelector('.dash-modal-voice')).toBeNull();
        expect(activeStreams[0].tracks[0].stopped).toBe(true);
    });

    it('supports sequential Audio Studio mode and complete Dictionary Edit Modal with reviewNote & topic datalist', async () => {
        const fixtures = makeDashboardFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.endsWith('tudien.json')) return { ok: true, json: async () => fixtures.tudien } as Response;
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        setLocalPreviewUnlocked(true);
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        // Launch Audio Studio directly from Overview quick action
        const studioLaunchBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Thu âm nhanh (Phòng thu)')
        )!;
        studioLaunchBtn.click();

        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-studio-panel')).not.toBeNull();
        });

        const studio = dashboardEl.querySelector<HTMLElement>('.dash-studio-panel')!;
        expect(studio.textContent).toContain('Mục 1 / 2');
        expect(studio.textContent).toContain('xin chào buổi sáng');

        // Upload an existing audio file in Studio and save & advance
        const fileInput = studio.querySelector<HTMLInputElement>('input[type="file"]')!;
        const validFile = new File(['mp3-bytes'], 'xin-chao.mp3', { type: 'audio/mpeg' });
        Object.defineProperty(fileInput, 'files', { value: [validFile], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));

        await vi.waitFor(() => {
            expect(studio.querySelector('[data-rec-state="recorded"]')).not.toBeNull();
        });

        const saveNextBtn = Array.from(studio.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Lưu & sang từ tiếp theo')
        )!;
        saveNextBtn.click();

        await vi.waitFor(() => {
            const studioAfter = dashboardEl.querySelector<HTMLElement>('.dash-studio-panel');
            expect(studioAfter?.textContent).toContain('Hôm nay trời rất đẹp.');
        });

        // Close Studio and verify Dictionary Modal has topic datalist + reviewNote + recorder widget
        const closeStudioBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Đóng phòng thu')
        )!;
        closeStudioBtn.click();
        expect(dashboardEl.querySelector('.dash-studio-panel')).toBeNull();

        const editBtn = dashboardEl.querySelector<HTMLButtonElement>('button[aria-label^="Sửa "]')!;
        editBtn.click();

        const editModal = document.querySelector<HTMLFormElement>('.dash-modal-backdrop.open form')!;
        expect(editModal).not.toBeNull();
        expect(editModal.querySelector('datalist')).not.toBeNull();
        expect(editModal.querySelector('.dash-rec-widget')).not.toBeNull();
        const noteArea = Array.from(editModal.querySelectorAll<HTMLTextAreaElement>('textarea')).find((t) =>
            t.placeholder.includes('Ghi chú kiểm duyệt')
        )!;
        expect(noteArea).toBeDefined();
        noteArea.value = 'Đã xác nhận bởi nghệ nhân làng Kon Rẫy';
        editModal.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        await vi.waitFor(() => {
            expect(document.querySelector('.dash-modal-backdrop.open')).toBeNull();
        });
    });

    it('validates audio files, uploads entry audio to Supabase, cleans up replaced audio, and falls back to modern table aliases on 404', async () => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-key-demo';

        // Validation checks
        expect(validateAudioFileOrBlob(new Blob([], { type: 'audio/webm' }), 'empty.webm').valid).toBe(false);
        expect(validateAudioFileOrBlob(new Blob(['x'], { type: 'text/html' }), 'bad.html').valid).toBe(false);
        expect(validateAudioFileOrBlob(new Blob(['x'], { type: 'audio/x-m4a' }), 'voice.m4a')).toMatchObject({
            valid: true,
            contentType: 'audio/mp4',
            extension: 'm4a'
        });
        const hugeBlob = new Blob([new Uint8Array(10 * 1024 * 1024 + 5)], { type: 'audio/mpeg' });
        expect(validateAudioFileOrBlob(hugeBlob, 'huge.mp3').valid).toBe(false);

        const calls: Array<{ url: string; method: string }> = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = init?.method || 'GET';
                calls.push({ url, method });

                if (url.includes('/auth/v1/token')) {
                    return {
                        ok: true,
                        json: async () => ({
                            access_token: 'admin-jwt-t4',
                            expires_in: 3600,
                            user: { id: 'admin-t4', email: 'admin@xodang.edu.vn' }
                        })
                    } as Response;
                }
                if (url.includes('/rest/v1/admin_users')) {
                    return { ok: true, json: async () => [{ user_id: 'admin-t4', email: 'admin@xodang.edu.vn' }] } as Response;
                }
                if (url.includes('/storage/v1/object/contributions-audio/') && method === 'POST') {
                    return { ok: true, text: async () => '' } as Response;
                }
                if (url.includes('/storage/v1/object/contributions-audio/') && method === 'DELETE') {
                    return { ok: true, text: async () => '' } as Response;
                }
                if (url.includes('/rest/v1/dictionary_entries') && method === 'PATCH') {
                    return {
                        ok: true,
                        text: async () => JSON.stringify([{ id: 42, audio_url: JSON.parse(String(init?.body)).audio_url }])
                    } as Response;
                }
                if (url.includes('/rest/v1/quiz_items')) {
                    const body = JSON.stringify({ code: 'PGRST205', message: 'Could not find the table public.quiz_items' });
                    return {
                        ok: false,
                        status: 404,
                        clone: () => ({ text: async () => body }),
                        text: async () => body
                    } as unknown as Response;
                }
                if (url.includes('/rest/v1/quiz_questions')) {
                    return {
                        ok: true,
                        text: async () => JSON.stringify([{ id: '1', question: 'Q1', option_a: 'A', option_b: 'B', option_c: '', option_d: '', correct_answer: 'A', category: 'Chung', note: '' }])
                    } as Response;
                }
                return { ok: true, text: async () => '[]' } as Response;
            })
        );

        await signInAdmin('admin@xodang.edu.vn', 'secret');
        const uploaded = await uploadDictionaryEntryAudio(new Blob(['voice-data'], { type: 'audio/webm;codecs=opus' }), {
            entryId: 42,
            viet: 'xin chào',
            ethnic: 'Bơ rơ ha'
        });
        expect(uploaded.path).toMatch(/^uploads\/[0-9]{4}-[0-9]{2}-[0-9]{2}\/[0-9]+_[a-z0-9]+_dict_42_.*\.webm$/);
        expect(uploaded.publicUrl).toContain('/storage/v1/object/public/contributions-audio/');

        const oldUrl = 'https://demo-xodang.supabase.co/storage/v1/object/public/contributions-audio/uploads/2026-12-01/111_old.webm';
        const updated = await updateSupabaseDictionaryAudio(42, uploaded.publicUrl, oldUrl);
        expect(updated.audio_url).toBe(uploaded.publicUrl);
        expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('uploads/2026-12-01/111_old.webm'))).toBe(true);

        // Table alias fallback check: quiz_items (404 PGRST205) -> quiz_questions (200)
        const quizzes = await fetchSupabaseQuizItems();
        expect(quizzes).toHaveLength(1);
        expect(calls.some((c) => c.url.includes('/rest/v1/quiz_questions'))).toBe(true);

        // Origin guard & local-audio cloud write guard
        expect(
            extractAudioStoragePathFromUrl(
                'https://evil.example/storage/v1/object/public/contributions-audio/uploads/2026-12-01/111_old.webm'
            )
        ).toBeNull();
        await expect(
            updateSupabaseDictionaryAudio(42, 'local-audio:row_1_123')
        ).rejects.toThrow('cục bộ');
        await expect(
            createSupabaseDictionaryEntry({
                source_index: null,
                viet: 'test',
                ethnic: 'test',
                entry_kind: 'word',
                pronunciation: '',
                audio_url: 'local-audio:row_1_123',
                example_viet: '',
                example_ethnic: '',
                topic: '',
                dak_to_variant: '',
                vov4_variant: '',
                status: 'DA_XAC_THUC_DA_NGUON',
                is_hidden: false
            })
        ).rejects.toThrow('cục bộ');
    });

    it('stops Audio Studio mic on tab/route exit and preserves existing local clip when Edit Modal is canceled', async () => {
        const fixtures = makeDashboardFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.endsWith('tudien.json')) return { ok: true, json: async () => fixtures.tudien } as Response;
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        setLocalPreviewUnlocked(true);
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        // 1. Open Studio and start recording
        const studioLaunchBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Thu âm nhanh (Phòng thu)')
        )!;
        studioLaunchBtn.click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-studio-panel')).not.toBeNull();
        });

        const startRecBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-studio-panel button')).find((b) =>
            b.textContent?.includes('Bắt đầu thu âm')
        )!;
        startRecBtn.click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-studio-panel [data-rec-state="recording"]')).not.toBeNull();
        });
        expect(activeStreams[0].tracks[0].stopped).toBe(false);

        // Switch away to Overview tab -> Studio MUST stop mic immediately
        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[0].click();
        expect(activeStreams[0].tracks[0].stopped).toBe(true);

        // 2. Record & save local clip on Row 2, then open Edit Modal -> mark audio removed -> Cancel -> clip MUST remain playable!
        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-table-dict')).not.toBeNull();
        });
        // Close studio & toggle off active "Thiếu giọng đọc" filter so saved rows stay visible
        const closeStudio = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Đóng phòng thu')
        );
        closeStudio?.click();
        const activeMissingChip = dashboardEl.querySelector<HTMLButtonElement>('.dash-health-chips .dash-toggle-chip.active');
        activeMissingChip?.click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelectorAll('.dash-table-dict tbody tr')).toHaveLength(3);
        });

        const firstRowRecordBtn = dashboardEl.querySelector<HTMLButtonElement>('.dash-audio-record-pill')!;
        firstRowRecordBtn.click();
        const voiceModal = document.querySelector<HTMLElement>('.dash-modal-voice')!;
        const fileInput = voiceModal.querySelector<HTMLInputElement>('input[type="file"]')!;
        const sampleFile = new File(['sample-mp3'], 'sample.mp3', { type: 'audio/mpeg' });
        Object.defineProperty(fileInput, 'files', { value: [sampleFile], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        await vi.waitFor(() => {
            expect(voiceModal.querySelector('[data-rec-state="recorded"]')).not.toBeNull();
        });
        Array.from(voiceModal.querySelectorAll<HTMLButtonElement>('button'))
            .find((b) => b.textContent?.includes('Lưu vào từ này'))!
            .click();
        await vi.waitFor(() => {
            expect(document.querySelector('.dash-modal-voice')).toBeNull();
        });

        const savedPlayBtn = dashboardEl.querySelector<HTMLButtonElement>('button[data-audio-id^="local-audio:"]')!;
        const savedLocalId = savedPlayBtn.dataset.audioId!;
        expect(await resolveLocalAudioUrl(savedLocalId)).not.toBeNull();

        // Open Edit Modal for that row, click "Xóa giọng cũ", confirm, then CANCEL the edit modal
        const rowEl = savedPlayBtn.closest('tr')!;
        rowEl.querySelector<HTMLButtonElement>('button[aria-label^="Sửa "]')!.click();
        const editForm = document.querySelector<HTMLFormElement>('.dash-modal-backdrop.open form')!;
        Array.from(editForm.querySelectorAll<HTMLButtonElement>('button'))
            .find((b) => b.textContent?.includes('Xóa giọng cũ'))!
            .click();
        Array.from(document.querySelectorAll<HTMLButtonElement>('body > .dash-modal-backdrop.open button'))
            .find((b) => b.textContent === 'Xóa giọng đọc')!
            .click();
        await vi.waitFor(() => {
            expect(document.querySelectorAll('body > .dash-modal-backdrop.open').length).toBe(1);
        });
        // Cancel edit modal
        Array.from(editForm.querySelectorAll<HTMLButtonElement>('button'))
            .find((b) => b.textContent === 'Hủy')!
            .click();

        // Original local clip MUST still be intact!
        expect(await resolveLocalAudioUrl(savedLocalId)).not.toBeNull();
    });

    it('toggles collapsible desktop sidebar, persists state in localStorage, and uses auto table layout without line-clamp truncation', async () => {
        // 1. Verify dashboard.css uses table-layout: auto everywhere (no fixed clipping) and defines collapsible desktop sidebar
        const cssPath = (nodePath as unknown as { resolve: (...p: string[]) => string }).resolve(
            __dirname,
            '../src/styles/features/dashboard.css'
        );
        const dashboardCss = (nodeFs as unknown as { readFileSync: (p: string, enc: string) => string }).readFileSync(
            cssPath,
            'utf8'
        );
        expect(dashboardCss).toContain('table-layout: auto;');
        expect(dashboardCss).not.toMatch(/table-layout\s*:\s*fixed/);
        expect(dashboardCss).toMatch(/\.dash-table-wrap\s*\{[^}]*overflow-x:\s*auto;/s);
        expect(dashboardCss).toMatch(/\.dash-table-wrap\s*\{[^}]*max-width:\s*100%;/s);
        expect(dashboardCss).toContain('.dashboard-shell.sidebar-collapsed');

        const fixtures = makeDashboardFixtures();
        const p0QaFixture = {
            p0: [
                {
                    id: 1,
                    sheet: 'Tu_Dien',
                    origRow: '12',
                    vi: 'Câu tiếng Việt dài cần hiển thị đầy đủ không bị cắt',
                    xd: 'Bơ rơ ha',
                    audioId: '',
                    flag: 'UNACCENTED_VIETNAMESE_LEAK',
                    note: 'Ghi chú kiểm duyệt đầy đủ để giáo viên đọc hết không bị che mất.'
                }
            ],
            quiz: [
                {
                    id: '1',
                    q: 'Câu hỏi trắc nghiệm dài để kiểm tra không bị cắt dòng trong bảng dữ liệu?',
                    a: 'Đáp án A đầy đủ',
                    b: 'Đáp án B đầy đủ',
                    c: '',
                    d: '',
                    ans: 'A',
                    cat: 'Giao tiếp hằng ngày',
                    note: 'Giải thích đầy đủ không bị cắt ngắn.'
                }
            ],
            game: [
                {
                    id: '1',
                    mode: 'Thẻ học',
                    prompt: 'Câu hỏi thẻ học đầy đủ để học sinh và giáo viên đọc rõ',
                    missingPrompt: false,
                    answer: 'Bơ rơ ha hơgê',
                    block: 1,
                    cat: 'Khối 1',
                    status: 'OK_DA_CHUAN_HOA_NFC'
                }
            ],
            chat: [
                {
                    id: 1,
                    q: 'Làm sao nói xin chào buổi sáng bằng tiếng Xơ Đăng?',
                    a: 'Bạn có thể nói Bơ rơ ha hơgê khi gặp mọi người vào buổi sáng.'
                }
            ]
        };

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.endsWith('tudien.json')) return { ok: true, json: async () => fixtures.tudien } as Response;
                if (url.endsWith('p0-qa.json')) return { ok: true, json: async () => p0QaFixture } as Response;
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;
        const shell = dashboardEl.querySelector<HTMLElement>('.dashboard-shell')!;
        const sidebar = document.getElementById('dashSidebar')!;
        const collapseBtn = document.getElementById('dashSidebarCollapseBtn') as HTMLButtonElement | null;

        expect(collapseBtn).not.toBeNull();
        expect(collapseBtn!.getAttribute('aria-controls')).toBe('dashSidebar');
        expect(collapseBtn!.getAttribute('aria-expanded')).toBe('true');
        expect(collapseBtn!.getAttribute('aria-label')).toBe('Thu gọn thanh bên');
        expect(collapseBtn!.title).toBe('Thu gọn thanh bên');
        expect(shell.classList.contains('sidebar-collapsed')).toBe(false);
        expect(sidebar.dataset.collapsed).toBe('false');

        // Every nav item & back link has a tooltip title for collapsed icon-only hover
        const railItems = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item'));
        expect(railItems.length).toBe(4);
        for (const item of railItems) {
            expect(item.title.trim().length).toBeGreaterThan(0);
        }
        const backBtn = dashboardEl.querySelector<HTMLButtonElement>('.dash-back-link')!;
        expect(backBtn.title).toBe('Về trang tra cứu');

        // Collapse sidebar -> updates classes, ARIA attributes, and persists in localStorage
        collapseBtn!.click();
        expect(shell.classList.contains('sidebar-collapsed')).toBe(true);
        expect(sidebar.classList.contains('collapsed')).toBe(true);
        expect(sidebar.dataset.collapsed).toBe('true');
        expect(collapseBtn!.getAttribute('aria-expanded')).toBe('false');
        expect(collapseBtn!.getAttribute('aria-label')).toBe('Mở rộng thanh bên');
        expect(collapseBtn!.title).toBe('Mở rộng thanh bên');
        expect(window.localStorage.getItem('xodang_dashboard_sidebar_collapsed')).toBe('1');

        // Re-initializing Dashboard restores collapsed state from localStorage
        await initDashboard();
        const shellReloaded = document.getElementById('dashboard')!.querySelector<HTMLElement>('.dashboard-shell')!;
        const collapseBtnReloaded = document.getElementById('dashSidebarCollapseBtn') as HTMLButtonElement;
        expect(shellReloaded.classList.contains('sidebar-collapsed')).toBe(true);
        expect(collapseBtnReloaded.getAttribute('aria-expanded')).toBe('false');

        // Expand back -> persists '0'
        collapseBtnReloaded.click();
        expect(shellReloaded.classList.contains('sidebar-collapsed')).toBe(false);
        expect(collapseBtnReloaded.getAttribute('aria-expanded')).toBe('true');
        expect(window.localStorage.getItem('xodang_dashboard_sidebar_collapsed')).toBe('0');

        // Verify Dictionary table, P0 table, and Content tables have ZERO dash-clamp-1 / dash-clamp-2 inside cells
        const dashRoot = document.getElementById('dashboard')!;
        dashRoot.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashRoot.querySelector('.dash-table-dict')).not.toBeNull();
        });
        expect(dashRoot.querySelectorAll('.dash-table-dict td .dash-clamp-1, .dash-table-dict td .dash-clamp-2')).toHaveLength(0);

        // P0 table
        dashRoot.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click();
        await vi.waitFor(() => {
            expect(dashRoot.querySelector('.dash-table-p0')).not.toBeNull();
        });
        expect(dashRoot.querySelectorAll('.dash-table-p0 td .dash-clamp-1, .dash-table-p0 td .dash-clamp-2')).toHaveLength(0);

        // Content tab: Quiz, Game, Chat tables
        dashRoot.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[3].click();
        await vi.waitFor(() => {
            expect(dashRoot.querySelector('.dash-table-quiz')).not.toBeNull();
        });
        expect(dashRoot.querySelectorAll('.dash-table-quiz td .dash-clamp-1, .dash-table-quiz td .dash-clamp-2')).toHaveLength(0);

        dashRoot.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1].click();
        await vi.waitFor(() => {
            expect(dashRoot.querySelector('.dash-table-game')).not.toBeNull();
        });
        expect(dashRoot.querySelectorAll('.dash-table-game td .dash-clamp-1, .dash-table-game td .dash-clamp-2')).toHaveLength(0);

        dashRoot.querySelectorAll<HTMLButtonElement>('[role="tab"]')[2].click();
        await vi.waitFor(() => {
            expect(dashRoot.querySelector('.dash-table-chat')).not.toBeNull();
        });
        expect(dashRoot.querySelectorAll('.dash-table-chat td .dash-clamp-1, .dash-table-chat td .dash-clamp-2')).toHaveLength(0);
    });

    it('P1-1: configures 32 kbps mono speech recording with noise filters and falls back cleanly on unsupported constraints or bitrate', async () => {
        const getUserMediaMock = vi.fn(async (constraints?: MediaStreamConstraints) => {
            if (constraints && typeof constraints.audio === 'object') {
                const err = new Error('Overconstrained');
                err.name = 'OverconstrainedError';
                throw err;
            }
            const stream = new MockMediaStream();
            activeStreams.push(stream);
            return stream as unknown as MediaStream;
        });
        Object.defineProperty(navigator, 'mediaDevices', {
            value: { getUserMedia: getUserMediaMock },
            configurable: true
        });

        const ctorOpts: Array<MediaRecorderOptions | undefined> = [];
        class BitrateFallbackMediaRecorder extends MockMediaRecorder {
            constructor(stream: MediaStream, opts?: MediaRecorderOptions) {
                ctorOpts.push(opts);
                if (opts?.audioBitsPerSecond) {
                    throw new Error('audioBitsPerSecond unsupported');
                }
                super(stream, opts);
            }
        }
        vi.stubGlobal('MediaRecorder', BitrateFallbackMediaRecorder);

        const rec = new AudioRecorder();
        await rec.start(() => {});

        expect(getUserMediaMock).toHaveBeenCalledTimes(2);
        expect(getUserMediaMock.mock.calls[0]?.[0]).toEqual({
            audio: {
                channelCount: 1,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });
        expect(getUserMediaMock.mock.calls[1]?.[0]).toEqual({ audio: true });
        expect(ctorOpts[0]?.audioBitsPerSecond).toBe(SPEECH_AUDIO_BITS_PER_SECOND);
        expect(ctorOpts[1]?.audioBitsPerSecond).toBeUndefined();
        rec.cancel();
        expect(activeStreams[0].tracks[0].stopped).toBe(true);
    });

    it('P0-2: avoids 9,295-row fetchDictionaryData, 9 HEAD metrics, and table reloads per Studio clip, flushing once on Studio close', async () => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-key-demo';

        const fixtures = makeDashboardFixtures();
        const networkLog: Array<{ url: string; method: string }> = [];
        const cloudRows = [
            {
                id: 501,
                source_index: 10,
                viet: 'cái nhà',
                ethnic: 'Hngêi',
                entry_kind: 'word',
                pronunciation: 'h-ngêi',
                audio_url: '',
                example_viet: '',
                example_ethnic: '',
                topic: 'Đời sống',
                dak_to_variant: '',
                vov4_variant: '',
                status: 'DA_XAC_THUC_DA_NGUON',
                is_hidden: false
            },
            {
                id: 502,
                source_index: 11,
                viet: 'ngọn núi',
                ethnic: 'Ngŏk',
                entry_kind: 'word',
                pronunciation: 'ngŏk',
                audio_url: '',
                example_viet: '',
                example_ethnic: '',
                topic: 'Thiên nhiên',
                dak_to_variant: '',
                vov4_variant: '',
                status: 'DA_XAC_THUC_DA_NGUON',
                is_hidden: false
            }
        ];

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = init?.method || 'GET';
                networkLog.push({ url, method });

                if (url.includes('/auth/v1/token')) {
                    return {
                        ok: true,
                        json: async () => ({
                            access_token: 'admin-jwt-p02',
                            expires_in: 3600,
                            user: { id: 'admin-p02', email: 'admin@xodang.edu.vn' }
                        })
                    } as Response;
                }
                if (url.includes('/rest/v1/admin_users')) {
                    return { ok: true, json: async () => [{ user_id: 'admin-p02', email: 'admin@xodang.edu.vn' }] } as Response;
                }
                if (url.endsWith('overview.json')) {
                    return { ok: true, json: async () => fixtures.overview } as Response;
                }
                if (method === 'HEAD') {
                    const count = url.includes('audio_url=neq.') ? '1200' : '9253';
                    return {
                        ok: true,
                        headers: new Headers({ 'content-range': `0-0/${count}` }),
                        text: async () => ''
                    } as Response;
                }
                if (url.includes('/storage/v1/object/contributions-audio/') && method === 'POST') {
                    return { ok: true, text: async () => '' } as Response;
                }
                if (url.includes('/rest/v1/dictionary_entries') && method === 'PATCH') {
                    const body = JSON.parse(String(init?.body || '{}')) as { audio_url?: string };
                    const target = cloudRows.find((r) => url.includes(`id=eq.${r.id}`));
                    if (target && typeof body.audio_url === 'string') {
                        target.audio_url = body.audio_url;
                    }
                    return {
                        ok: true,
                        text: async () => JSON.stringify([target || { id: 501, audio_url: body.audio_url }])
                    } as Response;
                }
                if (url.includes('/rest/v1/dictionary_entries') && method === 'GET') {
                    const missing = cloudRows.filter((r) => !r.audio_url);
                    return {
                        ok: true,
                        headers: new Headers({ 'content-range': `0-${Math.max(0, missing.length - 1)}/${missing.length}` }),
                        text: async () => JSON.stringify(missing)
                    } as Response;
                }
                return { ok: true, text: async () => '[]', json: async () => [] } as Response;
            })
        );

        await signInAdmin('admin@xodang.edu.vn', 'secret');
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        // Open Audio Studio from Overview
        const studioLaunchBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Thu âm nhanh (Phòng thu)')
        )!;
        studioLaunchBtn.click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-studio-panel')).not.toBeNull();
        });

        // Clear network log right before saving clip #1 inside Studio
        networkLog.length = 0;
        const studio = dashboardEl.querySelector<HTMLElement>('.dash-studio-panel')!;
        const fileInput = studio.querySelector<HTMLInputElement>('input[type="file"]')!;
        const clipFile = new File(['opus-voice-1'], 'cai-nha.webm', { type: 'audio/webm' });
        Object.defineProperty(fileInput, 'files', { value: [clipFile], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));

        await vi.waitFor(() => {
            expect(studio.querySelector('[data-rec-state="recorded"]')).not.toBeNull();
        });

        const saveNextBtn = Array.from(studio.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Lưu & sang từ tiếp theo')
        )!;
        saveNextBtn.click();

        await vi.waitFor(() => {
            expect(dashboardEl.querySelector('.dash-studio-panel')?.textContent).toContain('ngọn núi');
        });

        // Assert ONLY upload POST + entry PATCH happened — ZERO HEAD metrics, ZERO 9,295-row full fetch, ZERO table page reload!
        expect(networkLog.some((c) => c.method === 'HEAD')).toBe(false);
        expect(networkLog.some((c) => c.url.includes('limit=1000') || c.url.endsWith('words.json'))).toBe(false);
        expect(
            networkLog.filter((c) => c.method === 'GET' && c.url.includes('/rest/v1/dictionary_entries'))
        ).toHaveLength(0);
        expect(networkLog.filter((c) => c.method === 'POST' && c.url.includes('/storage/v1/object/'))).toHaveLength(1);
        expect(networkLog.filter((c) => c.method === 'PATCH' && c.url.includes('/rest/v1/dictionary_entries'))).toHaveLength(1);

        // Close Studio after recording -> triggers single flush (table reload + live metrics refresh)
        networkLog.length = 0;
        const closeBtn = Array.from(dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-studio-panel button')).find((b) =>
            b.textContent?.includes('Đóng phòng thu')
        )!;
        closeBtn.click();

        await vi.waitFor(() => {
            expect(networkLog.some((c) => c.method === 'HEAD')).toBe(true);
            expect(networkLog.some((c) => c.method === 'GET' && c.url.includes('/rest/v1/dictionary_entries'))).toBe(true);
        });
    });

    it('P0-3: auto-fetches next batch seamlessly, supports Space/R/Enter/Arrow shortcuts with input guards & cleanup, and shows local-mode warning banner', async () => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-key-demo';

        const host = document.createElement('div');
        document.body.appendChild(host);
        const openAuthSpy = vi.fn();
        const notifySpy = vi.fn();

        const batch1 = [
            { i: 1, sbId: 1, v: 'nước', x: 'Đăk', p: 'đăk', a: '', ev: '', ex: '', t: 'Thiên nhiên', d: '', b: '', s: [], f: 0, st: 'DA_XAC_THUC_DA_NGUON', tr: '' },
            { i: 2, sbId: 2, v: 'lửa', x: 'Ùnh', p: 'ùnh', a: '', ev: '', ex: '', t: 'Thiên nhiên', d: '', b: '', s: [], f: 0, st: 'DA_XAC_THUC_DA_NGUON', tr: '' }
        ];
        const batch2 = [
            { i: 3, sbId: 3, v: 'mưa', x: 'Mêi', p: 'mêi', a: '', ev: '', ex: '', t: 'Thiên nhiên', d: '', b: '', s: [], f: 0, st: 'DA_XAC_THUC_DA_NGUON', tr: '' }
        ];

        let resolveBatch2!: (val: { rows: typeof batch2; totalMissing: number; hasMore: boolean }) => void;
        const loadMoreEntries = vi.fn(
            () =>
                new Promise<{ rows: typeof batch2; totalMissing: number; hasMore: boolean }>((resolve) => {
                    resolveBatch2 = resolve;
                })
        );

        const stubCtx = {
            state: { playingAudioId: null } as unknown as Parameters<typeof renderAudioStudioPanel>[0]['ctx']['state'],
            persisted: {
                queue: [],
                p0Fixed: {},
                gameFixed: {},
                quizFixed: {},
                kwicJudgments: {},
                tuDienEdits: {},
                addedEntries: [],
                quizEdits: {},
                addedQuizzes: [],
                deletedQuizIds: [],
                gameEdits: {},
                addedGames: [],
                deletedGameIds: [],
                chatEdits: {},
                addedChats: [],
                deletedChatIds: []
            },
            overview: null,
            rerender: vi.fn(),
            rerenderChrome: vi.fn(),
            jumpToTab: vi.fn(),
            exportCsv: vi.fn(),
            stageEdit: vi.fn(() => true),
            savePersisted: vi.fn(async () => {}),
            playAudio: vi.fn(),
            syncAudioButtons: vi.fn(),
            notify: notifySpy,
            openAuthModal: openAuthSpy,
            refreshAppData: vi.fn(),
            setPendingCount: vi.fn(),
            setCloudSyncStatus: vi.fn(),
            setP0TotalCount: vi.fn(),
            registerViewCleanup: vi.fn(() => () => {}),
            registerOverlayCleanup: vi.fn(() => () => {})
        };

        const handle = renderAudioStudioPanel({
            host,
            entries: batch1,
            totalMissingCount: 8053,
            loadMoreEntries,
            ctx: stubCtx,
            ensureCanEdit: () => true,
            onEntrySaved: vi.fn(),
            onCloseStudio: vi.fn()
        });

        // Banner visible because Supabase configured & admin not logged in
        expect(host.textContent).toContain('Đang ở chế độ lưu cục bộ trên máy (chưa đăng nhập quản trị)');
        const loginBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Đăng nhập ngay')
        )!;
        loginBtn.click();
        expect(openAuthSpy).toHaveBeenCalledTimes(1);

        // Progress reflects true filtered totalMissingCount (8,053), and prefetch triggered because initial queue <= 3
        expect(host.textContent).toContain('Đã thu 0 từ phiên này · Còn 8.053 mục thiếu giọng đọc');
        expect(loadMoreEntries).toHaveBeenCalledTimes(1);

        // Shortcuts ignored while focused inside an <input>
        const externalInput = document.createElement('input');
        document.body.appendChild(externalInput);
        externalInput.focus();
        externalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(host.textContent).toContain('nước');
        externalInput.blur();
        externalInput.remove();

        // ArrowRight skips to entry #2 ("lửa"), ArrowLeft returns to entry #1 ("nước")
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(host.textContent).toContain('lửa');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        expect(host.textContent).toContain('nước');

        // Space starts recording, Space stops recording, R plays preview, Enter saves & advances!
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
        await vi.waitFor(() => {
            expect(host.querySelector('[data-rec-state="recording"]')).not.toBeNull();
        });
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
        await vi.waitFor(() => {
            expect(host.querySelector('[data-rec-state="recorded"]')).not.toBeNull();
        });
        const audioBeforeR = MockAudio.instances.length;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
        expect(MockAudio.instances.length).toBeGreaterThan(audioBeforeR);

        // Save #1 via Enter -> advances to #2
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await vi.waitFor(() => {
            expect(host.textContent).toContain('lửa');
        });

        // Save #2 BEFORE batch2 resolves (H3 regression test: queue becomes empty while prefetch in flight -> shows loading -> renders batch2 cleanly!)
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
        await vi.waitFor(() => expect(host.querySelector('[data-rec-state="recording"]')).not.toBeNull());
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
        await vi.waitFor(() => expect(host.querySelector('[data-rec-state="recorded"]')).not.toBeNull());
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

        await vi.waitFor(() => {
            expect(host.textContent).toContain('Đang tự động nạp lô từ thiếu giọng đọc tiếp theo');
        });

        resolveBatch2({ rows: batch2, totalMissing: 8053, hasMore: false });
        await vi.waitFor(() => {
            expect(host.textContent).toContain('mưa');
            expect(host.textContent).toContain('Đã thu 2 từ phiên này · Còn 8.051 mục thiếu giọng đọc');
        });

        // destroy() removes keydown listener so Space does NOT trigger getUserMedia afterwards
        const streamsBeforeDestroy = activeStreams.length;
        handle.destroy();
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }));
        await Promise.resolve();
        expect(activeStreams.length).toBe(streamsBeforeDestroy);
        host.remove();
    });

    it('P1-2: caps LRU audio cache at 24 entries while preserving active playing clip, and syncs pending local clips to Supabase Cloud', async () => {
        // Install lightweight fake IndexedDB so saveLocalEntryAudio marks clips durable & exercises memory+URL LRU eviction
        const idbRecords = new Map<string, unknown>();
        const fakeIdb: IDBFactory = {
            open: () => {
                const req = {} as IDBOpenDBRequest;
                queueMicrotask(() => {
                    const fakeDb = {
                        objectStoreNames: { contains: () => true },
                        createObjectStore: () => ({}),
                        close: () => {},
                        transaction: () => {
                            const tx = {} as IDBTransaction;
                            const store = {
                                put: (val: { id: string }) => {
                                    idbRecords.set(val.id, val);
                                    queueMicrotask(() => tx.oncomplete?.(new Event('complete')));
                                    return {} as IDBRequest;
                                },
                                get: (id: string) => {
                                    const gReq = {} as IDBRequest;
                                    queueMicrotask(() => {
                                        (gReq as unknown as { result: unknown }).result = idbRecords.get(id);
                                        gReq.onsuccess?.(new Event('success'));
                                        tx.oncomplete?.(new Event('complete'));
                                    });
                                    return gReq;
                                },
                                getAll: () => {
                                    const aReq = {} as IDBRequest;
                                    queueMicrotask(() => {
                                        (aReq as unknown as { result: unknown[] }).result = Array.from(idbRecords.values());
                                        aReq.onsuccess?.(new Event('success'));
                                        tx.oncomplete?.(new Event('complete'));
                                    });
                                    return aReq;
                                },
                                delete: (id: string) => {
                                    idbRecords.delete(id);
                                    queueMicrotask(() => tx.oncomplete?.(new Event('complete')));
                                    return {} as IDBRequest;
                                }
                            };
                            (tx as unknown as { objectStore: () => unknown }).objectStore = () => store;
                            return tx;
                        }
                    } as unknown as IDBDatabase;
                    (req as unknown as { result: IDBDatabase }).result = fakeDb;
                    req.onsuccess?.(new Event('success'));
                });
                return req;
            }
        } as unknown as IDBFactory;

        const originalIdb = globalThis.indexedDB;
        Object.defineProperty(globalThis, 'indexedDB', { value: fakeIdb, configurable: true, writable: true });

        try {
            const savedIds: string[] = [];
            const savedUrls: string[] = [];
            for (let idx = 0; idx < MAX_LOCAL_AUDIO_MEMORY_CACHE + 3; idx++) {
                const saved = await saveLocalEntryAudio(`row_${idx}`, new Blob([`clip-${idx}`], { type: 'audio/webm' }), {
                    fileName: `clip_${idx}.webm`
                });
                savedIds.push(saved.localAudioId);
                savedUrls.push(saved.objectUrl);
                if (idx === 0) {
                    setActivePlayingLocalAudioRef(saved.localAudioId);
                }
            }

            const stats = getLocalAudioCacheStatsForTests();
            expect(stats.memorySize).toBeLessThanOrEqual(MAX_LOCAL_AUDIO_MEMORY_CACHE);
            expect(stats.urlCacheSize).toBeLessThanOrEqual(MAX_LOCAL_AUDIO_MEMORY_CACHE);
            // Pinned clip #0 URL was NOT revoked; unpinned oldest clip #1 URL WAS revoked
            expect(revokedObjectUrls).not.toContain(savedUrls[0]);
            expect(revokedObjectUrls).toContain(savedUrls[1]);

            const pendingList = await listPendingLocalAudioClips();
            expect(pendingList.length).toBe(MAX_LOCAL_AUDIO_MEMORY_CACHE + 3);
            setActivePlayingLocalAudioRef(null);
        } finally {
            Object.defineProperty(globalThis, 'indexedDB', { value: originalIdb, configurable: true, writable: true });
        }

        // Now verify the "Đồng bộ X bản thu cục bộ" toolbar button end-to-end
        clearMemoryLocalAudioClipsForTests();
        const fixtures = makeDashboardFixtures();
        const localSaved = await saveLocalEntryAudio('row_2', new Blob(['local-voice-sync'], { type: 'audio/webm' }), {
            fileName: 'xin_chao.webm'
        });
        window.localStorage.setItem(
            'xd_dashboard_state_v2',
            JSON.stringify({
                queue: [],
                p0Fixed: {},
                gameFixed: {},
                quizFixed: {},
                kwicJudgments: {},
                tuDienEdits: {
                    2: {
                        viet: 'xin chào buổi sáng',
                        ethnic: 'Bơ rơ ha hơgê',
                        audioUrl: localSaved.localAudioId,
                        dakTo: 'bơrơha',
                        status: 'CAN_GIAO_VIEN_DUYET'
                    }
                },
                addedEntries: [],
                quizEdits: {},
                addedQuizzes: [],
                deletedQuizIds: [],
                gameEdits: {},
                addedGames: [],
                deletedGameIds: [],
                chatEdits: {},
                addedChats: [],
                deletedChatIds: []
            })
        );

        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-key-demo';

        const syncCalls: Array<{ url: string; method: string }> = [];
        const cloudEntry = {
            id: 202,
            source_index: 2,
            viet: 'xin chào buổi sáng',
            ethnic: 'Bơ rơ ha hơgê',
            entry_kind: 'phrase',
            pronunciation: 'bơ-rơ-ha hơ-gê',
            audio_url: '',
            example_viet: '',
            example_ethnic: '',
            topic: 'Giao tiếp',
            dak_to_variant: 'bơrơha',
            vov4_variant: '',
            status: 'CAN_GIAO_VIEN_DUYET',
            is_hidden: false
        };

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = init?.method || 'GET';
                syncCalls.push({ url, method });

                if (url.includes('/auth/v1/token')) {
                    return {
                        ok: true,
                        json: async () => ({
                            access_token: 'admin-jwt-sync',
                            expires_in: 3600,
                            user: { id: 'admin-sync', email: 'admin@xodang.edu.vn' }
                        })
                    } as Response;
                }
                if (url.includes('/rest/v1/admin_users')) {
                    return { ok: true, json: async () => [{ user_id: 'admin-sync', email: 'admin@xodang.edu.vn' }] } as Response;
                }
                if (url.endsWith('overview.json')) {
                    return { ok: true, json: async () => fixtures.overview } as Response;
                }
                if (method === 'HEAD') {
                    return { ok: true, headers: new Headers({ 'content-range': '0-0/1' }), text: async () => '' } as Response;
                }
                if (url.includes('/storage/v1/object/contributions-audio/') && method === 'POST') {
                    return { ok: true, text: async () => '' } as Response;
                }
                if (url.includes('/rest/v1/dictionary_entries') && method === 'PATCH') {
                    const body = JSON.parse(String(init?.body || '{}')) as { audio_url?: string };
                    cloudEntry.audio_url = body.audio_url || '';
                    return { ok: true, text: async () => JSON.stringify([cloudEntry]) } as Response;
                }
                if (url.includes('/rest/v1/dictionary_entries') && method === 'GET') {
                    return {
                        ok: true,
                        headers: new Headers({ 'content-range': '0-0/1' }),
                        text: async () => JSON.stringify([cloudEntry])
                    } as Response;
                }
                return { ok: true, text: async () => '[]', json: async () => [] } as Response;
            })
        );

        await signInAdmin('admin@xodang.edu.vn', 'secret');
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;
        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();

        await vi.waitFor(() => {
            const btn = dashboardEl.querySelector<HTMLButtonElement>('.dash-sync-local-btn');
            expect(btn).not.toBeNull();
            expect(btn!.style.display).not.toBe('none');
            expect(btn!.textContent).toContain('Đồng bộ 1 bản thu cục bộ');
        });

        const syncBtn = dashboardEl.querySelector<HTMLButtonElement>('.dash-sync-local-btn')!;
        syncBtn.click();

        await vi.waitFor(() => {
            expect(syncBtn.style.display).toBe('none');
        });

        expect(syncCalls.some((c) => c.method === 'POST' && c.url.includes('/storage/v1/object/contributions-audio/'))).toBe(true);
        expect(
            syncCalls.some(
                (c) =>
                    c.method === 'PATCH' &&
                    c.url.includes('/rest/v1/dictionary_entries?id=eq.202') &&
                    c.url.includes('or=(audio_url.is.null,audio_url.eq.)')
            )
        ).toBe(true);
        expect(cloudEntry.audio_url).toContain('/storage/v1/object/public/contributions-audio/');
        expect(await resolveLocalAudioUrl(localSaved.localAudioId)).toBeNull();
    });

    it('NEW-P2-1: opens Edit Modal on the very first click in local mode without swallowing the click or showing a warning toast', async () => {
        const fixtures = makeDashboardFixtures();
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.endsWith('tudien.json')) return { ok: true, json: async () => fixtures.tudien } as Response;
                return { ok: true, json: async () => fixtures.overview } as Response;
            })
        );

        // Explicitly start locked in local mode
        setLocalPreviewUnlocked(false);
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;

        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelectorAll('.dash-table-dict tbody tr')).toHaveLength(3);
        });

        // First click on Edit button must unlock AND immediately open the Edit Modal (no warning toast)
        const firstEditBtn = dashboardEl.querySelector<HTMLButtonElement>('button[aria-label^="Sửa "]')!;
        firstEditBtn.click();

        const editForm = document.querySelector<HTMLFormElement>('.dash-modal-backdrop.open form');
        expect(editForm).not.toBeNull();
        expect(document.getElementById('toastContainer')?.textContent || '').not.toContain('Mở khóa chế độ chỉnh sửa để thực hiện thao tác này');
    });

    it('NEW-P2-2: prompts before discarding an unsaved recording on Prev/Skip/Close/Arrows, prevents duplicate modals, and aborts dialog on Studio destroy', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);

        const entries = [
            { i: 1, sbId: 1, v: 'nước', x: 'Đăk', p: 'đăk', a: '', ev: '', ex: '', t: 'Thiên nhiên', d: '', b: '', s: [], f: 0, st: 'DA_XAC_THUC_DA_NGUON', tr: '' },
            { i: 2, sbId: 2, v: 'lửa', x: 'Ùnh', p: 'ùnh', a: '', ev: '', ex: '', t: 'Thiên nhiên', d: '', b: '', s: [], f: 0, st: 'DA_XAC_THUC_DA_NGUON', tr: '' }
        ];
        const closeSpy = vi.fn();

        const stubCtx = {
            state: { playingAudioId: null } as unknown as Parameters<typeof renderAudioStudioPanel>[0]['ctx']['state'],
            persisted: {
                queue: [],
                p0Fixed: {},
                gameFixed: {},
                quizFixed: {},
                kwicJudgments: {},
                tuDienEdits: {},
                addedEntries: [],
                quizEdits: {},
                addedQuizzes: [],
                deletedQuizIds: [],
                gameEdits: {},
                addedGames: [],
                deletedGameIds: [],
                chatEdits: {},
                addedChats: [],
                deletedChatIds: []
            },
            overview: null,
            rerender: vi.fn(),
            rerenderChrome: vi.fn(),
            jumpToTab: vi.fn(),
            exportCsv: vi.fn(),
            stageEdit: vi.fn(() => true),
            savePersisted: vi.fn(async () => {}),
            playAudio: vi.fn(),
            syncAudioButtons: vi.fn(),
            notify: vi.fn(),
            openAuthModal: vi.fn(),
            refreshAppData: vi.fn(),
            setPendingCount: vi.fn(),
            setCloudSyncStatus: vi.fn(),
            setP0TotalCount: vi.fn(),
            registerViewCleanup: vi.fn(() => () => {}),
            registerOverlayCleanup: vi.fn(() => () => {})
        };

        const handle = renderAudioStudioPanel({
            host,
            entries,
            totalMissingCount: 2,
            ctx: stubCtx,
            ensureCanEdit: () => true,
            onEntrySaved: vi.fn(),
            onCloseStudio: closeSpy
        });

        // Capture a clip via file upload without saving
        const fileInput = host.querySelector<HTMLInputElement>('input[type="file"]')!;
        const clipFile = new File(['unsaved-take'], 'nuoc.webm', { type: 'audio/webm' });
        Object.defineProperty(fileInput, 'files', { value: [clipFile], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        await vi.waitFor(() => {
            expect(host.querySelector('[data-rec-state="recorded"]')).not.toBeNull();
        });

        // Press ArrowRight twice rapidly -> opens exactly ONE confirmation modal
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

        const dialogs = document.querySelectorAll('.dash-modal-backdrop.open');
        expect(dialogs).toHaveLength(1);
        expect(dialogs[0].textContent).toContain('Bỏ bản thu âm chưa lưu?');
        expect(dialogs[0].textContent).toContain('nước');

        // Click "Ở lại để lưu" -> stays on "nước" with clip preserved
        const stayBtn = Array.from(dialogs[0].querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent === 'Ở lại để lưu'
        )!;
        stayBtn.click();
        await vi.waitFor(() => {
            expect(document.querySelectorAll('.dash-modal-backdrop.open')).toHaveLength(0);
        });
        expect(host.textContent).toContain('nước');
        expect(host.querySelector('[data-rec-state="recorded"]')).not.toBeNull();

        // Click "Bỏ qua từ này" -> click "Bỏ bản thu" -> advances to "lửa"
        const skipBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
            b.textContent?.includes('Bỏ qua từ này')
        )!;
        skipBtn.click();
        const discardBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.dash-modal-backdrop.open button')).find((b) =>
            b.textContent === 'Bỏ bản thu'
        )!;
        discardBtn.click();

        await vi.waitFor(() => {
            expect(host.textContent).toContain('lửa');
        });

        // Record unsaved clip on "lửa", click Close, then destroy Studio -> confirm modal is aborted and removed cleanly!
        const fileInput2 = host.querySelector<HTMLInputElement>('input[type="file"]')!;
        Object.defineProperty(fileInput2, 'files', { value: [new File(['unsaved-2'], 'lua.webm', { type: 'audio/webm' })], configurable: true });
        fileInput2.dispatchEvent(new Event('change', { bubbles: true }));
        await vi.waitFor(() => {
            expect(host.querySelector('[data-rec-state="recorded"]')).not.toBeNull();
        });

        handle.requestClose();
        expect(document.querySelectorAll('.dash-modal-backdrop.open')).toHaveLength(1);
        handle.destroy();
        expect(document.querySelectorAll('.dash-modal-backdrop.open')).toHaveLength(0);
        expect(closeSpy).not.toHaveBeenCalled();
        host.remove();
    });

    it('NEW-P1-3: Cloud Edit Modal syncs review_notes (including clear), replaces audio_path, and cleans up old storage file after DB commit', async () => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-key-demo';

        const fixtures = makeDashboardFixtures();
        const oldStorageUrl =
            'https://demo-xodang.supabase.co/storage/v1/object/public/contributions-audio/uploads/2026-12-01/old_clip.webm';
        const cloudRow = {
            id: 301,
            source_index: 1,
            viet: 'con sông',
            ethnic: 'Kơrông',
            entry_kind: 'word',
            pronunciation: 'Kơ-rông',
            audio_url: oldStorageUrl,
            audio_path: 'uploads/2026-12-01/old_clip.webm',
            example_viet: '',
            example_ethnic: '',
            topic: 'Thiên nhiên',
            dak_to_variant: '',
            vov4_variant: '',
            status: 'DA_XAC_THUC_DA_NGUON',
            review_notes: 'Ghi chú cũ',
            is_hidden: false
        };

        const patchBodies: Array<Record<string, unknown>> = [];
        const deletedUrls: string[] = [];

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input);
                const method = init?.method || 'GET';

                if (url.includes('/auth/v1/token')) {
                    return {
                        ok: true,
                        json: async () => ({
                            access_token: 'admin-jwt-p13-ui',
                            expires_in: 3600,
                            user: { id: 'admin-p13-ui', email: 'admin@xodang.edu.vn' }
                        })
                    } as Response;
                }
                if (url.includes('/rest/v1/admin_users')) {
                    return { ok: true, json: async () => [{ user_id: 'admin-p13-ui', email: 'admin@xodang.edu.vn' }] } as Response;
                }
                if (url.endsWith('overview.json')) {
                    return { ok: true, json: async () => fixtures.overview } as Response;
                }
                if (method === 'HEAD') {
                    return { ok: true, headers: new Headers({ 'content-range': '0-0/1' }), text: async () => '' } as Response;
                }
                if (url.includes('/storage/v1/object/contributions-audio/') && method === 'POST') {
                    return { ok: true, text: async () => '' } as Response;
                }
                if (url.includes('/storage/v1/object/contributions-audio/') && method === 'DELETE') {
                    deletedUrls.push(url);
                    return { ok: true, text: async () => '' } as Response;
                }
                if (url.includes('/rest/v1/dictionary_entries') && method === 'PATCH') {
                    const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
                    patchBodies.push(body);
                    Object.assign(cloudRow, body);
                    return { ok: true, text: async () => JSON.stringify([cloudRow]) } as Response;
                }
                if (url.includes('/rest/v1/dictionary_entries') && method === 'GET') {
                    return {
                        ok: true,
                        headers: new Headers({ 'content-range': '0-0/1' }),
                        text: async () => JSON.stringify([cloudRow])
                    } as Response;
                }
                return { ok: true, text: async () => '[]', json: async () => [] } as Response;
            })
        );

        await signInAdmin('admin@xodang.edu.vn', 'secret');
        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;
        dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
        await vi.waitFor(() => {
            expect(dashboardEl.querySelectorAll('.dash-table-dict tbody tr')).toHaveLength(1);
        });

        // Open Edit Modal on row 1, upload replacement clip & clear reviewNote
        dashboardEl.querySelector<HTMLButtonElement>('button[aria-label^="Sửa "]')!.click();
        const editForm = document.querySelector<HTMLFormElement>('.dash-modal-backdrop.open form')!;
        expect(editForm).not.toBeNull();

        const noteArea = Array.from(editForm.querySelectorAll<HTMLTextAreaElement>('textarea')).find((t) =>
            t.placeholder.includes('Ghi chú kiểm duyệt')
        )!;
        expect(noteArea.value).toBe('Ghi chú cũ');
        noteArea.value = '';

        const fileInput = editForm.querySelector<HTMLInputElement>('input[type="file"]')!;
        Object.defineProperty(fileInput, 'files', {
            value: [new File(['replacement-audio'], 'new_clip.webm', { type: 'audio/webm' })],
            configurable: true
        });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        await vi.waitFor(() => {
            expect(editForm.querySelector('[data-rec-state="recorded"]')).not.toBeNull();
        });

        editForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await vi.waitFor(() => {
            expect(document.querySelector('.dash-modal-backdrop.open')).toBeNull();
        });

        expect(patchBodies).toHaveLength(1);
        expect(patchBodies[0].review_notes).toBe('');
        expect(String(patchBodies[0].audio_path || '')).toMatch(/^uploads\/\d{4}-\d{2}-\d{2}\/.*\.webm$/);
        expect(deletedUrls.some((u) => u.endsWith('uploads/2026-12-01/old_clip.webm'))).toBe(true);
    });

    it('P1-1: KWIC tab registers view cleanup and leaks zero keydown listeners across repeated tab switches', async () => {
        const addedKeyListeners = new Set<EventListenerOrEventListenerObject>();
        const origAdd = document.addEventListener.bind(document);
        const origRemove = document.removeEventListener.bind(document);

        vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
            if (type === 'keydown' && listener) {
                addedKeyListeners.add(listener);
            }
            return origAdd(type, listener, options);
        });
        vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) => {
            if (type === 'keydown' && listener) {
                addedKeyListeners.delete(listener);
            }
            return origRemove(type, listener, options);
        });

        const fixtures = makeDashboardFixtures();
        const kwicMock = [
            {
                stt: 1,
                word: 'kơdra',
                origin: 'VOV4_MOI_HOAN_TOAN',
                priority: 'P1_RAT_PHO_BIEN',
                freq: 12,
                articles: 3,
                morph: '',
                posGuess: 'Danh từ',
                collocations: ['kơdra bơng'],
                refs: [],
                autoVi: 'trời',
                autoNote: '',
                c1: 'kơdra bơng lĕm',
                c2: '',
                c3: '',
                url: '',
                teacherInit: ''
            }
        ];

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.includes('/dashboard/overview.json')) {
                    return { ok: true, json: async () => fixtures.overview } as Response;
                }
                if (url.includes('/dashboard/tudien.json')) {
                    return { ok: true, json: async () => fixtures.tudien } as Response;
                }
                if (url.includes('/dashboard/kwic.json')) {
                    return { ok: true, json: async () => kwicMock } as Response;
                }
                return { ok: false, status: 404, json: async () => ({}) } as Response;
            })
        );

        await initDashboard();
        const dashboardEl = document.getElementById('dashboard')!;
        const baselineCount = addedKeyListeners.size;

        // Repeatedly enter Dictionary -> KWIC and switch away (subtabs + main tabs) 10 cycles (= 20 transitions)
        for (let cycle = 0; cycle < 10; cycle += 1) {
            dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
            await vi.waitFor(() => {
                expect(dashboardEl.querySelector('#dashDictTab-kwic')).not.toBeNull();
            });
            dashboardEl.querySelector<HTMLButtonElement>('#dashDictTab-kwic')!.click();
            await vi.waitFor(() => {
                expect(dashboardEl.querySelector('.dash-kwic-desk')).not.toBeNull();
            });
            // Switch subtab back to entries on even cycles, or main tab to overview on odd cycles
            if (cycle % 2 === 0) {
                dashboardEl.querySelector<HTMLButtonElement>('#dashDictTab-entries')!.click();
            } else {
                dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[0].click();
            }
            await vi.waitFor(() => {
                expect(addedKeyListeners.size).toBe(baselineCount);
            });
        }

        expect(addedKeyListeners.size).toBe(baselineCount);
    });

    it('P1-2: loadP0OnlyData prefers lightweight p0-only.json and falls back seamlessly to p0-qa.json', async () => {
        clearDashboardDataCache();
        const requestedUrls: string[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                requestedUrls.push(url);
                if (url.includes('/dashboard/p0-only.json')) {
                    return {
                        ok: true,
                        json: async () => [{ id: 1, sheet: 'Tu_Dien', origRow: '10', vi: 'Nước', xd: 'Đak', audioId: '', flag: 'CARON', note: '' }]
                    } as Response;
                }
                return { ok: false, status: 404, json: async () => ({}) } as Response;
            })
        );

        const lightItems = await loadP0OnlyData();
        expect(lightItems).toHaveLength(1);
        expect(requestedUrls.some((u) => u.includes('p0-only.json'))).toBe(true);
        expect(requestedUrls.some((u) => u.includes('p0-qa.json'))).toBe(false);

        // Now verify automatic fallback when p0-only.json returns 404
        clearDashboardDataCache();
        requestedUrls.length = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                requestedUrls.push(url);
                if (url.includes('/dashboard/p0-only.json')) {
                    return { ok: false, status: 404, json: async () => ({}) } as Response;
                }
                if (url.includes('/dashboard/p0-qa.json')) {
                    return {
                        ok: true,
                        json: async () => ({
                            p0: [{ id: 2, sheet: 'Tu_Dien', origRow: '20', vi: 'Lửa', xd: 'Ùnh', audioId: '', flag: 'CARON', note: '' }],
                            quiz: [],
                            game: [],
                            chat: []
                        })
                    } as Response;
                }
                return { ok: false, status: 404, json: async () => ({}) } as Response;
            })
        );

        const fallbackItems = await loadP0OnlyData();
        expect(fallbackItems).toHaveLength(1);
        expect(fallbackItems[0].id).toBe(2);
        expect(requestedUrls.some((u) => u.includes('p0-only.json'))).toBe(true);
        expect(requestedUrls.some((u) => u.includes('p0-qa.json'))).toBe(true);
    });

    it('P1-2: local audio store enforces low-memory queue byte cap and mobile dashboard renders 20 rows per page', async () => {
        document.body.classList.add('lite-mode');
        try {
            const hugeFakeBlob = new Blob([new Uint8Array(1024)], { type: 'audio/webm' });
            Object.defineProperty(hugeFakeBlob, 'size', {
                value: MAX_LOCAL_AUDIO_QUEUE_BYTES_LOW_MEM + 1024,
                configurable: true
            });
            await expect(saveLocalEntryAudio('oversized_1', hugeFakeBlob)).rejects.toThrow(/giới hạn 20MB/i);

            const smallBlob = new Blob([new Uint8Array(2048)], { type: 'audio/webm' });
            await saveLocalEntryAudio('ok_1', smallBlob);
            const stats = await getLocalAudioQueueStats();
            expect(stats.count).toBeGreaterThanOrEqual(1);
            expect(stats.maxBytes).toBe(MAX_LOCAL_AUDIO_QUEUE_BYTES_LOW_MEM);
        } finally {
            document.body.classList.remove('lite-mode');
        }

        // Verify mobile viewport uses PAGE_SIZE = 20
        const origInnerWidth = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
        try {
            const manyRows = Array.from({ length: 35 }, (_, idx) => ({
                i: idx + 1,
                v: `Từ ${idx + 1}`,
                x: `Xd ${idx + 1}`,
                kind: 'word' as const,
                p: '',
                a: '',
                ev: '',
                ex: '',
                t: 'Cơ bản',
                d: '',
                b: '',
                s: ['TUDIEN_APP'],
                f: 0,
                st: 'DA_XAC_THUC_DA_NGUON'
            }));
            const fixtures = makeDashboardFixtures();
            vi.stubGlobal(
                'fetch',
                vi.fn(async (input: RequestInfo | URL) => {
                    const url = String(input);
                    if (url.includes('/dashboard/overview.json')) {
                        return { ok: true, json: async () => fixtures.overview } as Response;
                    }
                    if (url.includes('/dashboard/tudien.json')) {
                        return { ok: true, json: async () => manyRows } as Response;
                    }
                    return { ok: false, status: 404, json: async () => ({}) } as Response;
                })
            );

            await initDashboard();
            const dashboardEl = document.getElementById('dashboard')!;
            dashboardEl.querySelectorAll<HTMLButtonElement>('.dash-rail-item')[2].click();
            await vi.waitFor(() => {
                expect(dashboardEl.querySelectorAll('.dash-table-dict tbody tr')).toHaveLength(20);
            });
        } finally {
            Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
        }
    });

    it('P0-1 & P0-4: CSS removes heavy GPU blur/scroll-shadows and defines body.lite-mode + content-visibility', () => {
        const readCss = (rel: string) =>
            (nodeFs as unknown as { readFileSync: (p: string, enc: string) => string }).readFileSync(
                nodePath.resolve(__dirname, '..', rel),
                'utf8'
            );

        const baseCss = readCss('src/styles/base.css');
        const layoutCss = readCss('src/styles/layout.css');
        const dashCss = readCss('src/styles/features/dashboard.css');
        const chatCss = readCss('src/styles/features/chat.css');

        expect(baseCss).not.toContain('text-rendering: optimizeLegibility');
        expect(baseCss).toContain('body.lite-mode');
        expect(baseCss).toContain('content-visibility: auto');
        expect(layoutCss).not.toMatch(/backdrop-filter\s*:\s*blur/i);
        expect(dashCss).not.toContain('background-attachment: local');
        expect(dashCss).not.toMatch(/\.dash-topbar[\s\S]{0,400}backdrop-filter\s*:\s*blur/i);
        expect(chatCss).toMatch(/\.chat-backdrop\s*\{[\s\S]*?display:\s*none;/i);
    });
});
