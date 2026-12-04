import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import homeHtml from '@/features/home/home.html?raw';
import { initHome } from '@/features/home/home';
import { createWordCard } from '@/features/home/word-card';
import * as sheetsService from '@/services/sheets.service';
import * as speechService from '@/services/speech.service';
import { eventBus } from '@/utils/event-bus';

describe('Home Search, Audio & STT Regression Tests (UX-04, UX-06, UX-07, UX-20, UX-21)', () => {
    beforeEach(() => {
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
        eventBus.clear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('UX-06 & UX-07: auto-switches direction to viet_to_ethnic on STT start and cancels speech on tab:change', async () => {
        await initHome();

        const directionSelect = document.getElementById('direction') as HTMLSelectElement;
        const speechButton = document.getElementById('speechButton') as HTMLButtonElement;
        directionSelect.value = 'ethnic_to_viet';
        directionSelect.dispatchEvent(new Event('change'));

        const firstChipText = document.querySelector('#quickChipsList .suggest-chip')?.textContent;
        expect(firstChipText).toBe('Bơ rơ ha');

        const cancelSpy = vi.fn();
        vi.spyOn(speechService, 'startSmartVietnameseSpeech').mockImplementation(async (cbs) => {
            cbs.onTierSelected?.('cloud');
            cbs.onStart?.('cloud');
            return {
                tier: 'cloud',
                state: 'listening',
                stop: vi.fn(),
                cancel: cancelSpy
            };
        });

        speechButton.click();

        await vi.waitFor(() => {
            expect(directionSelect.value).toBe('viet_to_ethnic');
            expect(speechButton.classList.contains('recording')).toBe(true);
            expect(speechButton.getAttribute('aria-pressed')).toBe('true');
        });

        const updatedFirstChip = document.querySelector('#quickChipsList .suggest-chip')?.textContent;
        expect(updatedFirstChip).toBe('Xin chào');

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

    it('PUB-02, PUB-18, PUB-19, PUB-22: includes lowercase ê̆/ẽ/ĩ keys, removes dead #loading, clarifies voice A11y, and builds compatible audio sources', () => {
        const chars = Array.from(document.querySelectorAll('.diacritic-btn')).map(
            (btn) => (btn as HTMLElement).dataset.char
        );
        expect(chars).toContain('ê̆');
        expect(chars).toContain('ẽ');
        expect(chars).toContain('ĩ');
        expect(document.getElementById('loading')).toBeNull();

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

        const mp3 = createWordCard(
            { viet: 'Rừng', ethnic: 'Bri', driveId: 'https://audio.example.test/forest.mp3?version=1' },
            'viet_to_ethnic'
        ).querySelector('audio source');
        expect(mp3?.getAttribute('type')).toBe('audio/mpeg');
        expect(mp3?.getAttribute('src')).toBe('https://audio.example.test/forest.mp3?version=1');
    });
});
