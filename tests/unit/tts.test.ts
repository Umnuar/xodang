import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    isVietnameseTtsSupported,
    pickVietnameseVoice,
    speakVietnamese,
    stopVietnameseSpeech
} from '@/services/tts.service';

describe('Vietnamese TTS Service (vi-VN)', () => {
    const origSpeechSynthesis = window.speechSynthesis;
    const origUtterance = (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;

    beforeEach(() => {
        stopVietnameseSpeech();
    });

    afterEach(() => {
        Object.defineProperty(window, 'speechSynthesis', {
            value: origSpeechSynthesis,
            configurable: true,
            writable: true
        });
        if (origUtterance === undefined) {
            delete (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
        } else {
            (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = origUtterance;
        }
        vi.restoreAllMocks();
    });

    it('returns false gracefully when SpeechSynthesis API is unavailable', () => {
        Object.defineProperty(window, 'speechSynthesis', {
            value: undefined,
            configurable: true,
            writable: true
        });
        expect(isVietnameseTtsSupported()).toBe(false);
        expect(speakVietnamese('Xin chào')).toBe(false);
        expect(() => stopVietnameseSpeech()).not.toThrow();
    });

    it('prefers local vi-VN voice over generic vi or non-Vietnamese voices', () => {
        const voices = [
            { name: 'English US', lang: 'en-US', localService: true, default: true },
            { name: 'Viet Remote', lang: 'vi', localService: false, default: false },
            { name: 'An Local', lang: 'vi-VN', localService: true, default: false }
        ] as unknown as SpeechSynthesisVoice[];

        const chosen = pickVietnameseVoice(voices);
        expect(chosen?.name).toBe('An Local');
    });

    it('speaks Vietnamese text with vi-VN voice, clamped playback rate, and cancels previous speech', () => {
        const spoken: Array<Record<string, unknown>> = [];
        const cancelMock = vi.fn();
        const speakMock = vi.fn((u: Record<string, unknown>) => {
            spoken.push(u);
        });
        const viVoice = { name: 'Linh', lang: 'vi-VN', localService: true, default: true } as SpeechSynthesisVoice;

        Object.defineProperty(window, 'speechSynthesis', {
            value: {
                speak: speakMock,
                cancel: cancelMock,
                getVoices: () => [viVoice]
            },
            configurable: true,
            writable: true
        });

        class MockUtterance {
            text: string;
            lang = '';
            rate = 1;
            voice: SpeechSynthesisVoice | null = null;
            onstart: (() => void) | null = null;
            onend: (() => void) | null = null;
            onerror: ((e: unknown) => void) | null = null;
            constructor(text: string) {
                this.text = text;
            }
        }
        (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = MockUtterance;

        const onStart = vi.fn();
        const onEnd = vi.fn();
        const ok = speakVietnamese('Nhà ở trên núi', { rate: 0.75, onStart, onEnd });
        expect(ok).toBe(true);
        expect(isVietnameseTtsSupported()).toBe(true);
        expect(cancelMock).toHaveBeenCalledTimes(1);
        expect(speakMock).toHaveBeenCalledTimes(1);
        expect(spoken[0].text).toBe('Nhà ở trên núi');
        expect(spoken[0].lang).toBe('vi-VN');
        expect(spoken[0].rate).toBe(0.75);
        expect(spoken[0].voice).toBe(viVoice);

        (spoken[0].onstart as () => void)();
        (spoken[0].onend as () => void)();
        (spoken[0].onend as () => void)(); // double-end guarded
        expect(onStart).toHaveBeenCalledTimes(1);
        expect(onEnd).toHaveBeenCalledTimes(1);

        expect(speakVietnamese('   ')).toBe(false);
        stopVietnameseSpeech();
        expect(cancelMock).toHaveBeenCalledTimes(2);

        // Starting utterance B inside A's onError must NOT fire A's stale onEnd after B starts
        const onEndA = vi.fn();
        const onEndB = vi.fn();
        speakVietnamese('Câu A', {
            onError: () => {
                speakVietnamese('Câu B', { onEnd: onEndB });
            },
            onEnd: onEndA
        });
        const uttA = spoken[spoken.length - 1];
        (uttA.onerror as (e: { error: string }) => void)({ error: 'audio-busy' });
        expect(onEndA).not.toHaveBeenCalled();
        const uttB = spoken[spoken.length - 1];
        expect(uttB.text).toBe('Câu B');
        (uttB.onend as () => void)();
        expect(onEndB).toHaveBeenCalledTimes(1);
    });
});
