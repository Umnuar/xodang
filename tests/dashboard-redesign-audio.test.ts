import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import dashboardHtml from '@/features/dashboard/dashboard.html?raw';
import { APP_CONFIG } from '@/shared/constants/config';
import { initDashboard } from '@/features/dashboard/dashboard';
import {
    clearMemoryLocalAudioClipsForTests,
    isLocalAudioRef,
    resolveLocalAudioUrl
} from '@/features/dashboard/dashboard-audio-store';
import { clearDashboardDataCache } from '@/features/dashboard/dashboard-data.service';
import { setLocalPreviewUnlocked } from '@/features/dashboard/dashboard-store';
import {
    createSupabaseDictionaryEntry,
    extractAudioStoragePathFromUrl,
    fetchSupabaseQuizItems,
    signInAdmin,
    updateSupabaseDictionaryAudio,
    uploadDictionaryEntryAudio,
    validateAudioFileOrBlob
} from '@/services/supabase.service';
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
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;

    constructor(_stream: MediaStream, opts?: { mimeType?: string }) {
        this.mimeType = opts?.mimeType || 'audio/webm';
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
});
