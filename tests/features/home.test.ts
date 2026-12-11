import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import homeHtml from '@/features/home/home.html?raw';
import { initHome } from '@/features/home/home';
import { createWordCard } from '@/features/home/word-card';
import { APP_CONFIG } from '@/shared/constants/config';
import * as sheetsService from '@/services/sheets.service';
import * as speechService from '@/services/speech.service';
import * as offlineSyncService from '@/services/offline-sync.service';
import * as aiTranslationService from '@/services/ai-translation.service';
import { eventBus } from '@/utils/event-bus';

describe('Home Search, Audio & STT Regression Tests (UX-04, UX-06, UX-07, UX-20, UX-21)', () => {
    beforeEach(() => {
        sheetsService.clearSheetsCache();
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: false,
            json: async () => null
        })));
        document.body.innerHTML = `
            <div id="toastContainer" role="status" aria-live="polite"></div>
            <main>
                ${homeHtml}
            </main>
        `;
        vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([
            {
                viet: 'Rừng',
                ethnic: 'Bri',
                pronunciation: 'Bri',
                driveId: '1raUfN0CewaGXr0GTORjCblECdbcSc6M-',
                exampleViet: 'Đi vào rừng.',
                exampleEthnic: 'Lám tung bri.'
            },
            {
                viet: 'Nước',
                ethnic: 'Đak',
                pronunciation: 'Đak',
                driveId: '1XbDDuKnswKTFCRKenrjtWX0c0iDGFww0'
            }
        ]);
    });

    afterEach(() => {
        sheetsService.clearSheetsCache();
        eventBus.clear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('Mục 5 & UX-07: blocks Vietnamese-only STT in ethnic_to_viet with clear indicator/toast and cancels STT on tab:change in viet_to_ethnic', async () => {
        await initHome();

        const directionSelect = document.getElementById('direction') as HTMLSelectElement;
        const speechButton = document.getElementById('speechButton') as HTMLButtonElement;
        directionSelect.value = 'ethnic_to_viet';
        directionSelect.dispatchEvent(new Event('change'));

        const firstChipText = document.querySelector('#quickChipsList .suggest-chip')?.textContent;
        expect(firstChipText).toBe('Bri');
        expect(speechButton.classList.contains('is-lang-unsupported')).toBe(true);
        expect(speechButton.getAttribute('aria-label')).toContain('chỉ hỗ trợ Tiếng Việt');

        const cancelSpy = vi.fn();
        const sttSpy = vi.spyOn(speechService, 'startSmartVietnameseSpeech').mockImplementation(async (cbs) => {
            cbs.onTierSelected?.('cloud');
            cbs.onStart?.('cloud');
            return {
                tier: 'cloud',
                state: 'listening',
                stop: vi.fn(),
                cancel: cancelSpy
            };
        });

        // Clicking mic in ethnic_to_viet does NOT launch vi-VN STT; stays in ethnic_to_viet and shows toast
        speechButton.click();
        expect(sttSpy).not.toHaveBeenCalled();
        expect(directionSelect.value).toBe('ethnic_to_viet');
        expect(document.getElementById('toastContainer')?.textContent).toContain('chỉ hỗ trợ Tiếng Việt');

        // Switching to viet_to_ethnic clears unsupported indicator and enables STT normally
        directionSelect.value = 'viet_to_ethnic';
        directionSelect.dispatchEvent(new Event('change'));
        expect(speechButton.classList.contains('is-lang-unsupported')).toBe(false);

        speechButton.click();

        await vi.waitFor(() => {
            expect(speechButton.classList.contains('recording')).toBe(true);
            expect(speechButton.getAttribute('aria-pressed')).toBe('true');
        });

        const updatedFirstChip = document.querySelector('#quickChipsList .suggest-chip')?.textContent;
        expect(updatedFirstChip).toBe('Rừng');

        eventBus.emit('tab:change', 'quiz');

        expect(cancelSpy).toHaveBeenCalledTimes(1);
        expect(speechButton.classList.contains('recording')).toBe(false);
        expect(speechButton.getAttribute('aria-pressed')).toBe('false');
    });

    it('UX-04: pauses previous word audio when playing another and pauses all audio on tab:change', async () => {
        await initHome();

        const wordInput = document.getElementById('word') as HTMLInputElement;
        const searchForm = document.getElementById('searchForm') as HTMLFormElement;
        wordInput.value = 'r';
        searchForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        const resultDiv = document.getElementById('result')!;
        const audioA = document.createElement('audio');
        const audioB = document.createElement('audio');
        let pausedA = false;
        let pausedB = false;
        Object.defineProperty(audioA, 'paused', { get: () => pausedA, configurable: true });
        Object.defineProperty(audioB, 'paused', { get: () => pausedB, configurable: true });
        audioA.pause = vi.fn(() => { pausedA = true; });
        audioB.pause = vi.fn(() => { pausedB = true; });

        resultDiv.appendChild(audioA);
        resultDiv.appendChild(audioB);

        audioB.dispatchEvent(new Event('play', { bubbles: false }));
        expect(audioA.pause).toHaveBeenCalledTimes(1);

        pausedB = false;
        eventBus.emit('tab:change', 'contribute');
        expect(audioB.pause).toHaveBeenCalledTimes(1);
    });

    it('attaches listeners before data loads, uses inline loading, skips idle audio auto-download, and refreshes active search on dictionary update', async () => {
        let resolveDict!: (entries: Array<{ viet: string; ethnic: string; driveId?: string }>) => void;
        vi.spyOn(sheetsService, 'fetchDictionaryData').mockReturnValue(
            new Promise((resolve) => {
                resolveDict = resolve;
            })
        );
        vi.stubGlobal('caches', {});
        const packIndexSpy = vi.spyOn(offlineSyncService, 'fetchAudioPackIndex').mockResolvedValue(null);
        const statusSpy = vi.spyOn(offlineSyncService, 'hasOfflineAudioUpdates').mockResolvedValue({
            needsSync: true,
            cached: 0,
            total: 1
        });
        const downloadSpy = vi.spyOn(offlineSyncService, 'downloadOfflineAudio').mockResolvedValue({
            cached: 1,
            total: 1
        });

        const initPromise = initHome();
        const loadingEl = document.getElementById('loading') as HTMLElement;
        expect(loadingEl.style.display).toBe('flex');

        const wordInput = document.getElementById('word') as HTMLInputElement;
        wordInput.value = 'Rừng';
        wordInput.dispatchEvent(new Event('input'));
        expect((document.getElementById('clearSearchBtn') as HTMLButtonElement).hidden).toBe(false);

        resolveDict([{ viet: 'Rừng', ethnic: 'Bri', driveId: 'drv-bri' }]);
        await initPromise;
        // audio-pack.index.json is deferred off initial Home boot until user opens offline popover
        expect(packIndexSpy).not.toHaveBeenCalled();
        expect(statusSpy).not.toHaveBeenCalled();
        expect(loadingEl.style.display).toBe('none');
        expect(document.getElementById('result')!.textContent).toContain('Bri');
        expect(downloadSpy).not.toHaveBeenCalled();

        // Opening offline popover triggers lazy audio-pack status check
        (document.getElementById('btn-offline-popover-toggle') as HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(packIndexSpy).toHaveBeenCalledTimes(1);
            expect(statusSpy).toHaveBeenCalledTimes(1);
        });

        eventBus.emit('dictionary:updated', [
            { viet: 'Rừng', ethnic: 'Bri Mới', driveId: 'drv-bri' },
            { viet: 'Nước', ethnic: 'Đak', driveId: 'drv-dak' }
        ]);
        expect(document.getElementById('stat-words')!.textContent).toBe('2+');
        expect(document.getElementById('result')!.textContent).toContain('Bri Mới');
    });

    it('QA-001 / QA-003: offers translatable chips and reads the quiz count from the data manifest', async () => {
        const manifest = {
            chunks: { words: {}, phrases: {}, chat: {}, quiz: { count: 2415 } }
        };
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true,
            json: async () => manifest
        })));
        vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([
            { viet: 'Chào hỏi', ethnic: 'Koh eng' },
            { viet: 'Nhà', ethnic: 'Hngêi' }
        ]);

        await initHome();
        const chips = () => Array.from(document.querySelectorAll<HTMLButtonElement>('#quickChipsList button'));
        expect(chips().map((chip) => chip.textContent)).toEqual(['Chào hỏi', 'Nhà']);
        for (const [index, chip] of chips().entries()) {
            chip.click();
            expect(document.getElementById('translationOutput')?.textContent?.toLowerCase()).toBe(['koh eng', 'hngêi'][index]);
            expect(document.querySelector('#result .word-card')).not.toBeNull();
        }
        await vi.waitFor(() => {
            expect(document.getElementById('stat-questions')?.textContent).toBe('2.415+');
        });

        eventBus.emit('dictionary:updated', [{ viet: 'Nước', ethnic: 'Đak' }]);
        expect(chips().map((chip) => chip.textContent)).toEqual(['Nước']);

        const largeCorpus = Array.from({ length: 1200 }, (_, i) => ({
            viet: `Từ ${i}`,
            ethnic: `Hngêi ${i}`,
            driveId: `drv-${i}`,
            exampleViet: `Ví dụ ${i}`
        }));
        eventBus.emit('dictionary:updated', largeCorpus);
        expect(document.getElementById('stat-words')?.textContent).toBe('1.200+');
        expect(document.getElementById('stat-audio')?.textContent).toBe('1.200+');
        expect(document.getElementById('stat-examples')?.textContent).toBe('1.200+');
    });

    it('debounces suggestions on input, skips IME composition, and activates first option after ArrowDown opens hidden listbox', async () => {
        vi.useFakeTimers();
        try {
            await initHome();
            const wordInput = document.getElementById('word') as HTMLInputElement;
            const suggestionsList = document.getElementById('suggestions') as HTMLUListElement;

            wordInput.dispatchEvent(new Event('compositionstart'));
            wordInput.value = 'r';
            wordInput.dispatchEvent(new Event('input'));
            await vi.advanceTimersByTimeAsync(100);
            expect(suggestionsList.hidden).toBe(true);

            wordInput.dispatchEvent(new Event('compositionend'));
            expect(suggestionsList.hidden).toBe(true);
            wordInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            await vi.advanceTimersByTimeAsync(75);
            expect(suggestionsList.hidden).toBe(true);

            wordInput.dispatchEvent(new Event('input'));
            await vi.advanceTimersByTimeAsync(75);
            expect(suggestionsList.hidden).toBe(false);

            wordInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            expect(suggestionsList.hidden).toBe(true);

            wordInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            await Promise.resolve();
            await Promise.resolve();
            expect(suggestionsList.hidden).toBe(false);
            expect(wordInput.getAttribute('aria-activedescendant')).toBe('suggestion-opt-0');
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps the newest corpus if it arrives before the initial load resolves', async () => {
        let resolveDictionary!: (entries: Array<{ viet: string; ethnic: string }>) => void;
        const fetchDictionary = vi.spyOn(sheetsService, 'fetchDictionaryData').mockReturnValue(
            new Promise((resolve) => { resolveDictionary = resolve; })
        );
        const initialLoad = initHome();
        const secondInit = initHome();
        const input = document.getElementById('word') as HTMLInputElement;
        input.value = 'Rừng';
        eventBus.emit('dictionary:updated', [{ viet: 'Rừng', ethnic: 'Bri Mới' }]);
        resolveDictionary([{ viet: 'Rừng', ethnic: 'Bri Cũ' }]);
        await Promise.all([initialLoad, secondInit]);
        expect(document.getElementById('result')!.textContent).toContain('Bri Mới');
        expect(fetchDictionary).toHaveBeenCalledTimes(1);
    });

    it('PUB-02, PUB-18, PUB-19, PUB-22: includes lowercase ê̆/ẽ/ĩ keys, keeps inline #loading, clarifies voice A11y, and builds compatible audio sources', () => {
        const chars = Array.from(document.querySelectorAll('.diacritic-btn')).map(
            (btn) => (btn as HTMLElement).dataset.char
        );
        expect(chars).toContain('ê̆');
        expect(chars).toContain('ẽ');
        expect(chars).toContain('ĩ');
        expect(document.getElementById('loading')).not.toBeNull();

        const speechBtn = document.getElementById('speechButton')!;
        expect(speechBtn.getAttribute('aria-label')).toContain('tiếng Việt');

        const wasmProgress = document.getElementById('voiceWasmProgress')!;
        expect(wasmProgress.querySelector('[role="progressbar"]')).not.toBeNull();
        expect(wasmProgress.querySelector('[role="status"]')).not.toBeNull();
        expect(wasmProgress.querySelector('[role="progressbar"]')?.hasAttribute('aria-valuenow')).toBe(false);

        const card = createWordCard(
            { viet: 'Rừng', ethnic: 'Bri', driveId: 'sample_id' },
            'viet_to_ethnic'
        );
        const sources = Array.from(card.querySelectorAll('audio source')).map((s) => ({
            src: s.getAttribute('src'),
            type: s.getAttribute('type')
        }));
        expect(sources).toEqual([{ src: './audio/sample_id.webm', type: 'audio/webm' }]);

        const originalAudioBase = APP_CONFIG.AUDIO_BASE_URL;
        (APP_CONFIG as unknown as Record<string, string>).AUDIO_BASE_URL = 'https://audio.example.test';
        try {
            const mp3 = createWordCard(
                { viet: 'Rừng', ethnic: 'Bri', driveId: 'https://audio.example.test/forest.mp3?version=1' },
                'viet_to_ethnic'
            ).querySelector('audio source');
            expect(mp3?.getAttribute('type')).toBe('audio/mpeg');
            expect(mp3?.getAttribute('src')).toBe('https://audio.example.test/forest.mp3?version=1');
        } finally {
            (APP_CONFIG as unknown as Record<string, string>).AUDIO_BASE_URL = originalAudioBase;
        }
    });

    it('renders Translation Memory badge, multi-sense homonym alternatives, and auto-upgrades free-form sentences via AI RAG', async () => {
        vi.useFakeTimers();
        const originalAiUrl = APP_CONFIG.AI_TRANSLATE_URL;
        (APP_CONFIG as unknown as Record<string, string>).AI_TRANSLATE_URL = 'https://ai.example.test';
        try {
            vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([
                {
                    viet: 'chào',
                    ethnic: 'kôh',
                    exampleViet: 'Em đi vào rừng',
                    exampleEthnic: 'O lăm tung bri'
                },
                { viet: 'thờ', ethnic: 'kôh' },
                { viet: 'vái', ethnic: 'kôh' },
                { viet: 'rừng', ethnic: 'bri' },
                { viet: 'tôi', ethnic: 'á' }
            ]);
            const aiSpy = vi.spyOn(aiTranslationService, 'requestAiTranslation').mockResolvedValue({
                translatedText: 'Á vâ lăm tung bri kố',
                provider: 'gemini:test',
                fromCache: false
            });

            await initHome();
            const wordInput = document.getElementById('word') as HTMLTextAreaElement;
            const directionSelect = document.getElementById('direction') as HTMLSelectElement;
            const translationOutput = document.getElementById('translationOutput')!;
            const translationBadge = document.getElementById('translationBadge')!;
            const translationSegments = document.getElementById('translationSegments')!;

            // 1. Translation Memory exact match -> 0 ms, no AI call
            wordInput.value = 'Em đi vào rừng.';
            wordInput.dispatchEvent(new Event('input'));
            await vi.advanceTimersByTimeAsync(900);
            expect(translationOutput.textContent).toBe('O lăm tung bri.');
            expect(translationBadge.textContent).toBe('Khớp câu mẫu từ điển');
            expect(aiSpy).not.toHaveBeenCalled();

            // 2. Reverse lookup of homonym "kôh" -> primary "chào" + alternatives note
            directionSelect.value = 'ethnic_to_viet';
            wordInput.value = 'kôh';
            directionSelect.dispatchEvent(new Event('change'));
            expect(translationOutput.textContent).toBe('chào');
            expect(translationSegments.textContent).toContain('Nghĩa đồng âm khác');
            expect(translationSegments.textContent).toContain('thờ');

            // 3. Free-form multi-word sentence -> debounced auto-upgrade via AI RAG (1400ms debounce)
            directionSelect.value = 'viet_to_ethnic';
            wordInput.value = 'tôi muốn đi vào rừng hôm nay';
            directionSelect.dispatchEvent(new Event('change'));
            await vi.advanceTimersByTimeAsync(1500);
            await Promise.resolve();
            await Promise.resolve();
            expect(aiSpy).toHaveBeenCalledTimes(1);
            expect(translationOutput.textContent).toBe('Á vâ lăm tung bri kố');
            expect(translationBadge.textContent).toBe('Dịch ngữ cảnh AI');
        } finally {
            (APP_CONFIG as unknown as Record<string, string>).AI_TRANSLATE_URL = originalAiUrl;
            vi.useRealTimers();
        }
    });

    it('collapses deduplicated segment chips on long paragraphs, prioritizes featured study cards, and uses authentic Xơ Đăng quick chips', async () => {
        vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([
            { viet: 'Chào hỏi', ethnic: 'Koh eng', driveId: 'aud-koh-eng' },
            { viet: 'cảm ơn', ethnic: 'Mơnê', driveId: 'aud-mone' },
            { viet: 'nhà', ethnic: 'Hngêi', driveId: 'aud-hngei' },
            { viet: 'Ăn cơm', ethnic: 'Ka hme', driveId: 'aud-kahme' },
            { viet: 'trong', ethnic: 'tung' },
            { viet: 'của', ethnic: 'dêi' },
            { viet: 'mà', ethnic: 'ki' },
            { viet: 'trường học', ethnic: 'hngêi trung', driveId: 'aud-school' },
            { viet: 'tự hào', ethnic: 'hâk tơngăm' },
            { viet: 'vui mừng', ethnic: 'hâk vâ' },
            { viet: 'gìn giữ', ethnic: 'rak vế' },
            { viet: 'học tập', ethnic: 'mơhriâm' },
            { viet: 'đồng bào', ethnic: 'hdrông' },
            { viet: 'công việc', ethnic: 'hnoăng cheăng' }
        ]);

        await initHome();
        const wordInput = document.getElementById('word') as HTMLTextAreaElement;
        const directionSelect = document.getElementById('direction') as HTMLSelectElement;
        const searchForm = document.getElementById('searchForm') as HTMLFormElement;

        expect(wordInput.getAttribute('spellcheck')).toBe('false');

        // Authentic Xơ Đăng quick chips replace legacy placeholders
        directionSelect.value = 'ethnic_to_viet';
        directionSelect.dispatchEvent(new Event('change'));
        const ethnicChips = Array.from(document.querySelectorAll('#quickChipsList .suggest-chip')).map(
            (el) => el.textContent
        );
        expect(ethnicChips).toEqual(['Koh eng', 'Mơnê', 'Hngêi', 'Ka hme']);

        // Long paragraph with repeated function words (>8 segments) -> collapsed details + deduped chips + 6 featured cards + load-more
        wordInput.value =
            'tung hngêi trung dêi ki hâk tơngăm tung hâk vâ dêi rak vế ki mơhriâm hdrông hnoăng cheăng hngêi mơnê ka hme';
        searchForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        const collapse = document.querySelector('#translationSegments details.translator-segments-collapse');
        expect(collapse).not.toBeNull();
        expect(collapse?.hasAttribute('open')).toBe(false);
        const dedupedChips = collapse?.querySelectorAll('.translator-seg-chip') ?? [];
        // Should deduplicate repeated "tung", "dêi", "ki"
        expect(dedupedChips.length).toBeLessThan(15);

        const featuredCards = document.querySelectorAll('#result .word-card');
        expect(featuredCards.length).toBe(6);
        expect(document.getElementById('searchStatus')?.textContent).toContain('Từ vựng nổi bật trong đoạn');
        const expandBtn = document.querySelector('#result .load-more-results-btn') as HTMLButtonElement | null;
        expect(expandBtn).not.toBeNull();
        expect(expandBtn?.textContent).toContain('Xem thêm');
        expandBtn?.click();
        expect(document.querySelectorAll('#result .word-card').length).toBeGreaterThan(6);
    });

    it('releases Audio elements across sequential translation clips without double-advancing on error and pauses sequence when word-card audio plays', async () => {
        const originalSupabaseUrl = APP_CONFIG.SUPABASE_URL;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://example.supabase.co';

        interface FakeAudioInstance {
            src: string;
            paused: boolean;
            pause: ReturnType<typeof vi.fn>;
            load: ReturnType<typeof vi.fn>;
            removeAttribute: ReturnType<typeof vi.fn>;
            play: ReturnType<typeof vi.fn>;
            emit: (type: string) => void;
        }
        const createdAudios: FakeAudioInstance[] = [];

        class MockAudio {
            src: string;
            paused = false;
            private listeners = new Map<string, Array<() => void>>();
            pause = vi.fn(() => {
                this.paused = true;
            });
            load = vi.fn();
            removeAttribute = vi.fn((attr: string) => {
                if (attr === 'src') this.src = '';
            });
            play = vi.fn(() => {
                this.paused = false;
                // First clip rejects AND dispatches error -> must advance ONCE (to clip 2), never skip!
                if (createdAudios.length === 1) {
                    queueMicrotask(() => this.emit('error'));
                    return Promise.reject(new Error('decode error'));
                }
                return Promise.resolve();
            });
            constructor(url: string) {
                this.src = url;
                createdAudios.push(this as unknown as FakeAudioInstance);
            }
            addEventListener(type: string, cb: () => void): void {
                const list = this.listeners.get(type) || [];
                list.push(cb);
                this.listeners.set(type, list);
            }
            emit(type: string): void {
                const list = (this.listeners.get(type) || []).slice();
                this.listeners.delete(type);
                for (const cb of list) cb();
            }
        }

        const idleCallbacks: Array<() => void> = [];
        const cancelIdleSpy = vi.fn();
        vi.stubGlobal('Audio', MockAudio as unknown as typeof Audio);
        (window as unknown as Record<string, unknown>).requestIdleCallback = vi.fn((cb: () => void) => {
            idleCallbacks.push(cb);
            return 42;
        });
        (window as unknown as Record<string, unknown>).cancelIdleCallback = cancelIdleSpy;

        const supaAudio1 = 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/rung.webm';
        const supaAudio2 = 'https://example.supabase.co/storage/v1/object/public/contributions-audio/uploads/nuoc.m4a';
        vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([
            { viet: 'Rừng', ethnic: 'Bri', driveId: supaAudio1 },
            { viet: 'Nước', ethnic: 'Đak', driveId: supaAudio2 }
        ]);

        try {
            await initHome();
            expect(idleCallbacks.length).toBe(1);

            const wordInput = document.getElementById('word') as HTMLTextAreaElement;
            const searchForm = document.getElementById('searchForm') as HTMLFormElement;
            wordInput.value = 'rừng nước';
            searchForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            // Explicit search cancels pending idle warm-up cleanly
            expect(cancelIdleSpy).toHaveBeenCalledWith(42);

            const btnPlay = document.getElementById('btnPlayTranslation') as HTMLButtonElement;
            expect(btnPlay.disabled).toBe(false);
            btnPlay.click();

            await vi.waitFor(() => {
                expect(createdAudios.length).toBe(2);
            });
            // Clip 1 rejected + errored, yet advanced strictly ONCE to Clip 2 and released Clip 1's src!
            expect(createdAudios[0].removeAttribute).toHaveBeenCalledWith('src');
            expect(createdAudios[0].load).toHaveBeenCalled();
            expect(createdAudios[1].src).toBe(supaAudio2);

            // Playing a word-card <audio> pauses & releases the active translation sequence audio
            const resultDiv = document.getElementById('result')!;
            const cardAudio = document.createElement('audio');
            resultDiv.appendChild(cardAudio);
            cardAudio.dispatchEvent(new Event('play', { bubbles: false }));

            expect(createdAudios[1].pause).toHaveBeenCalled();
            expect(createdAudios[1].removeAttribute).toHaveBeenCalledWith('src');
            expect(btnPlay.classList.contains('is-playing')).toBe(false);
        } finally {
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalSupabaseUrl;
            delete (window as unknown as Record<string, unknown>).requestIdleCallback;
            delete (window as unknown as Record<string, unknown>).cancelIdleCallback;
        }
    });

    it('Gói A (Mục 1,2,3,7): supports Vietnamese TTS, visible pronunciation line, 0.75x/1x speed toggle, and interactive alternative sense pills', async () => {
        const spokenList: Array<{ text: string; rate: number; lang: string }> = [];
        const origSynth = window.speechSynthesis;
        const origUtt = (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
        const origAudio = globalThis.Audio;
        const playedRates: number[] = [];
        const playedUrls: string[] = [];

        class RateTrackAudio {
            src: string;
            playbackRate = 1;
            pause = vi.fn();
            load = vi.fn();
            removeAttribute = vi.fn();
            addEventListener = vi.fn();
            play = vi.fn(() => {
                playedRates.push(this.playbackRate);
                playedUrls.push(this.src);
                return Promise.resolve();
            });
            constructor(url: string) {
                this.src = url;
            }
        }
        class MockUtterance {
            text: string;
            lang = '';
            rate = 1;
            voice: unknown = null;
            onstart: (() => void) | null = null;
            onend: (() => void) | null = null;
            onerror: (() => void) | null = null;
            constructor(text: string) {
                this.text = text;
            }
        }

        Object.defineProperty(window, 'speechSynthesis', {
            value: {
                cancel: vi.fn(),
                getVoices: () => [{ name: 'VN', lang: 'vi-VN', localService: true, default: true }],
                speak: vi.fn((u: MockUtterance) => {
                    spokenList.push({ text: u.text, rate: u.rate, lang: u.lang });
                })
            },
            configurable: true,
            writable: true
        });
        (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = MockUtterance;
        vi.stubGlobal('Audio', RateTrackAudio as unknown as typeof Audio);
        window.localStorage?.removeItem?.('tudien_playback_rate');

        vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([
            { viet: 'Chào', ethnic: 'Kôh', pronunciation: 'kô-hờ', driveId: 'aud-koh-1' },
            { viet: 'Thờ cúng', ethnic: 'Kôh', pronunciation: 'kô-hờ' },
            { viet: 'Bố', ethnic: 'Pa', pronunciation: 'pa-1', driveId: 'aud-pa-1' },
            { viet: 'Bố', ethnic: 'Bă', pronunciation: 'bă-2', driveId: 'aud-ba-2' }
        ]);

        try {
            await initHome();

            const directionSelect = document.getElementById('direction') as HTMLSelectElement;
            const wordInput = document.getElementById('word') as HTMLTextAreaElement;
            const searchForm = document.getElementById('searchForm') as HTMLFormElement;
            const translationOutput = document.getElementById('translationOutput') as HTMLElement;
            const translationPron = document.getElementById('translationPronunciation') as HTMLElement;
            const btnPlay = document.getElementById('btnPlayTranslation') as HTMLButtonElement;
            const btnPlaySource = document.getElementById('btnPlaySource') as HTMLButtonElement;
            const btnRate = document.getElementById('btnPlaybackRate') as HTMLButtonElement;

            // Toggle speed 1x -> 0.75x
            expect(btnRate.textContent?.trim()).toBe('1×');
            btnRate.click();
            expect(btnRate.textContent?.trim()).toBe('0.75×');
            expect(btnRate.getAttribute('aria-pressed')).toBe('true');

            // Switch to Xơ Đăng -> Việt and translate homonym "Kôh"
            directionSelect.value = 'ethnic_to_viet';
            directionSelect.dispatchEvent(new Event('change'));
            wordInput.value = 'Kôh';
            searchForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

            // Mục 2: visible pronunciation line rendered directly below translation output
            expect(translationPron.hidden).toBe(false);
            expect(translationPron.textContent).toContain('kô-hờ');

            // Mục 7: interactive alternative pills (primary + homonym alternative)
            const altPills = Array.from(document.querySelectorAll<HTMLButtonElement>('.translator-alt-pill'));
            expect(altPills.length).toBeGreaterThanOrEqual(2);
            expect(altPills[0].classList.contains('is-selected')).toBe(true);
            const secondMeaning = altPills[1].textContent || '';
            altPills[1].click();
            expect(translationOutput.textContent).toBe(secondMeaning);
            expect(altPills[1].classList.contains('is-selected')).toBe(true);
            expect(altPills[1].getAttribute('aria-pressed')).toBe('true');
            expect(altPills[0].getAttribute('aria-pressed')).toBe('false');

            // Mục 1 + 3: target Play button speaks the selected Vietnamese meaning via vi-VN TTS at 0.75x
            expect(btnPlay.disabled).toBe(false);
            btnPlay.click();
            expect(spokenList.length).toBe(1);
            expect(spokenList[0]).toEqual({ text: secondMeaning, rate: 0.75, lang: 'vi-VN' });

            // Mục 1 + 3: source Play button plays native Xơ Đăng source audio at 0.75x
            expect(btnPlaySource.hidden).toBe(false);
            expect(btnPlaySource.disabled).toBe(false);
            btnPlaySource.click();
            expect(playedRates).toContain(0.75);

            // Mục 7 (viet_to_ethnic): clicking an alternative Xơ Đăng pill updates BOTH pronunciation AND played audio driveId
            directionSelect.value = 'viet_to_ethnic';
            directionSelect.dispatchEvent(new Event('change'));
            wordInput.value = 'Bố';
            searchForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

            const v2ePills = Array.from(document.querySelectorAll<HTMLButtonElement>('.translator-alt-pill'));
            expect(v2ePills.length).toBeGreaterThanOrEqual(2);
            const firstPron = translationPron.textContent;
            v2ePills[1].click();
            expect(translationOutput.textContent).toBe(v2ePills[1].textContent);
            expect(translationPron.textContent).not.toBe(firstPron);
            const beforeLen = playedUrls.length;
            btnPlay.click();
            expect(playedUrls.length).toBe(beforeLen + 1);
            const expectedDrive = v2ePills[1].textContent === 'Bă' ? 'aud-ba-2' : 'aud-pa-1';
            expect(playedUrls[playedUrls.length - 1]).toContain(expectedDrive);
        } finally {
            Object.defineProperty(window, 'speechSynthesis', {
                value: origSynth,
                configurable: true,
                writable: true
            });
            if (origUtt === undefined) {
                delete (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
            } else {
                (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = origUtt;
            }
            vi.stubGlobal('Audio', origAudio);
            window.localStorage?.removeItem?.('tudien_playback_rate');
        }
    });
});
