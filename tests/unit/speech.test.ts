import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    resolvePreferredSpeechTier,
    startSmartVietnameseSpeech,
    setWasmSpeechCached,
    isWasmSpeechCached
} from '@/services/speech.service';
import * as whisperSttService from '@/services/whisper-stt.service';

describe('3-Tier Vietnamese Speech Recognition Waterfall', () => {
    let storageMap: Map<string, string>;

    beforeEach(() => {
        storageMap = new Map<string, string>();
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            writable: true,
            value: {
                getItem: (k: string) => storageMap.get(k) ?? null,
                setItem: (k: string, v: string) => storageMap.set(k, String(v)),
                removeItem: (k: string) => storageMap.delete(k),
                clear: () => storageMap.clear(),
                get length() {
                    return storageMap.size;
                },
                key: (i: number) => Array.from(storageMap.keys())[i] ?? null
            }
        });
        Object.defineProperty(window.navigator, 'onLine', {
            configurable: true,
            value: true
        });
    });

    afterEach(() => {
        whisperSttService.disposeWhisperWorker();
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
        delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    });

    it('resolves speech tiers in strict lightest-first priority order', () => {
        expect(resolvePreferredSpeechTier({
            hasWebSpeech: true,
            onDeviceStatus: 'available',
            isOnline: false,
            hasWasmCached: true,
            canUseWasm: true
        })).toBe('on-device');

        expect(resolvePreferredSpeechTier({
            hasWebSpeech: true,
            onDeviceStatus: 'downloadable',
            isOnline: true,
            hasWasmCached: false,
            canUseWasm: true
        })).toBe('on-device');

        expect(resolvePreferredSpeechTier({
            hasWebSpeech: true,
            onDeviceStatus: 'unavailable',
            isOnline: true,
            hasWasmCached: true,
            canUseWasm: true
        })).toBe('cloud');

        expect(resolvePreferredSpeechTier({
            hasWebSpeech: false,
            onDeviceStatus: 'unavailable',
            isOnline: false,
            hasWasmCached: false,
            canUseWasm: true
        })).toBe('keyboard');

        expect(resolvePreferredSpeechTier({
            hasWebSpeech: false,
            onDeviceStatus: 'unavailable',
            isOnline: false,
            hasWasmCached: true,
            canUseWasm: true
        })).toBe('wasm');
    });

    it('uses Tier 1A on-device Web Speech and installs vi-VN pack when downloadable', async () => {
        const instances: Array<{ processLocally: boolean; lang: string }> = [];
        const availableMock = vi.fn().mockResolvedValue('downloadable');
        const installMock = vi.fn().mockResolvedValue(true);

        class MockSpeechRecognition {
            lang = '';
            continuous = false;
            interimResults = false;
            processLocally = false;
            onstart?: () => void;
            onresult?: (e: any) => void;
            onend?: () => void;
            onerror?: (e: any) => void;
            start = vi.fn(() => {
                this.onstart?.();
                this.onresult?.({ results: [[{ transcript: 'rừng già.' }]] });
                this.onend?.();
            });
            stop = vi.fn();
            constructor() {
                instances.push(this);
            }
        }
        (MockSpeechRecognition as unknown as { available: typeof availableMock }).available = availableMock;
        (MockSpeechRecognition as unknown as { install: typeof installMock }).install = installMock;
        (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = MockSpeechRecognition;

        const wasmSpy = vi.spyOn(whisperSttService, 'startWasmVoiceCapture');
        const onStatus = vi.fn();
        const onResult = vi.fn();
        const onFallbackKeyboard = vi.fn();

        const handle = await startSmartVietnameseSpeech({
            onStatus,
            onResult,
            onFallbackKeyboard
        });

        expect(handle.tier).toBe('on-device');
        expect(availableMock).toHaveBeenCalledWith({ langs: ['vi-VN'], processLocally: true });
        expect(installMock).toHaveBeenCalledWith({ langs: ['vi-VN'] });
        expect(onStatus).toHaveBeenCalledTimes(1);
        expect(instances[0]?.processLocally).toBe(true);
        expect(instances[0]?.lang).toBe('vi-VN');
        expect(onResult).toHaveBeenCalledWith('rừng già', 'on-device');
        expect(onFallbackKeyboard).not.toHaveBeenCalled();
        expect(wasmSpy).not.toHaveBeenCalled();
    });

    it('cascades from failed Tier 1B network error to Tier 2 keyboard assist without spawning WASM when uncached', async () => {
        class FailingCloudSpeechRecognition {
            lang = '';
            onend?: () => void;
            onerror?: (e: any) => void;
            start = vi.fn(() => {
                this.onerror?.({ error: 'network' });
                this.onend?.();
            });
            stop = vi.fn();
        }
        (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = FailingCloudSpeechRecognition;

        const wasmSpy = vi.spyOn(whisperSttService, 'startWasmVoiceCapture');
        const onFallbackKeyboard = vi.fn();
        const onError = vi.fn();

        await startSmartVietnameseSpeech({
            onFallbackKeyboard,
            onError
        });

        expect(onFallbackKeyboard).toHaveBeenCalledTimes(1);
        expect(onFallbackKeyboard.mock.calls[0][0].reason).toBe('network');
        expect(onFallbackKeyboard.mock.calls[0][0].isWasmCached).toBe(false);
        expect(onError).not.toHaveBeenCalled();
        expect(wasmSpy).not.toHaveBeenCalled();
    });

    it('invokes Tier 3 Whisper WASM only when cached or explicitly forced after Tier 1 failure', async () => {
        setWasmSpeechCached(true);
        Object.defineProperty(window.navigator, 'onLine', {
            configurable: true,
            value: false
        });
        Object.defineProperty(window.navigator, 'mediaDevices', {
            configurable: true,
            value: { getUserMedia: vi.fn() }
        });
        if (typeof globalThis.Worker === 'undefined') {
            vi.stubGlobal('Worker', class {});
        }

        const wasmSpy = vi.spyOn(whisperSttService, 'startWasmVoiceCapture').mockImplementation(async (cbs) => {
            cbs.onStart?.();
            cbs.onProcessing?.();
            cbs.onResult?.('xin chào');
            cbs.onEnd?.();
            return { stop: vi.fn(), cancel: vi.fn() };
        });

        const onResult = vi.fn();
        const onProcessing = vi.fn();
        const handle = await startSmartVietnameseSpeech({
            onResult,
            onProcessing
        });

        expect(handle.tier).toBe('wasm');
        expect(wasmSpy).toHaveBeenCalledTimes(1);
        expect(onProcessing).toHaveBeenCalledWith('wasm');
        expect(onResult).toHaveBeenCalledWith('xin chào', 'wasm');
    });

    it('UX-07: clears STT_WASM_READY flag and falls back to keyboard when offline WASM model load fails', async () => {
        setWasmSpeechCached(true);
        expect(isWasmSpeechCached()).toBe(true);

        Object.defineProperty(window.navigator, 'onLine', {
            configurable: true,
            value: false
        });
        Object.defineProperty(window.navigator, 'mediaDevices', {
            configurable: true,
            value: { getUserMedia: vi.fn() }
        });
        if (typeof globalThis.Worker === 'undefined') {
            vi.stubGlobal('Worker', class {});
        }

        vi.spyOn(whisperSttService, 'startWasmVoiceCapture').mockImplementation(async (cbs) => {
            cbs.onModelLoadError?.('Offline cache evicted');
            return { stop: vi.fn(), cancel: vi.fn() };
        });

        const onFallbackKeyboard = vi.fn();
        const onError = vi.fn();
        await startSmartVietnameseSpeech({
            onFallbackKeyboard,
            onError
        });

        expect(isWasmSpeechCached()).toBe(false);
        expect(onError).not.toHaveBeenCalled();
        expect(onFallbackKeyboard).toHaveBeenCalledTimes(1);
        expect(onFallbackKeyboard.mock.calls[0][0].reason).toBe('wasm-load-failed');
        expect(onFallbackKeyboard.mock.calls[0][0].isWasmCached).toBe(false);
    });

    it('UX-07: aborts and cancels active speech session without emitting results when AbortSignal fires', async () => {
        setWasmSpeechCached(true);
        Object.defineProperty(window.navigator, 'onLine', {
            configurable: true,
            value: false
        });
        Object.defineProperty(window.navigator, 'mediaDevices', {
            configurable: true,
            value: { getUserMedia: vi.fn() }
        });
        if (typeof globalThis.Worker === 'undefined') {
            vi.stubGlobal('Worker', class {});
        }

        const cancelSessionSpy = vi.fn();
        let capturedCbs: whisperSttService.WasmVoiceCallbacks | null = null;
        vi.spyOn(whisperSttService, 'startWasmVoiceCapture').mockImplementation(async (cbs) => {
            capturedCbs = cbs;
            cbs.onStart?.();
            return { stop: vi.fn(), cancel: cancelSessionSpy };
        });

        const controller = new AbortController();
        const onResult = vi.fn();
        const onStateChange = vi.fn();

        const handle = await startSmartVietnameseSpeech({
            signal: controller.signal,
            onResult,
            onStateChange
        });

        expect(handle.state).toBe('listening');
        controller.abort();

        expect(cancelSessionSpy).toHaveBeenCalledTimes(1);
        expect(handle.state).toBe('idle');

        capturedCbs!.onResult?.('should be ignored');
        expect(onResult).not.toHaveBeenCalled();
    });

    it('A2-7: handle.cancel aborts the signal passed to startWasmVoiceCapture even without external AbortSignal', async () => {
        setWasmSpeechCached(true);
        Object.defineProperty(window.navigator, 'onLine', {
            configurable: true,
            value: false
        });
        Object.defineProperty(window.navigator, 'mediaDevices', {
            configurable: true,
            value: { getUserMedia: vi.fn() }
        });
        if (typeof globalThis.Worker === 'undefined') {
            vi.stubGlobal('Worker', class {});
        }

        const cancelSessionSpy = vi.fn();
        let capturedSignal: AbortSignal | undefined;
        vi.spyOn(whisperSttService, 'startWasmVoiceCapture').mockImplementation(async (cbs) => {
            capturedSignal = cbs.signal;
            cbs.onStart?.();
            return { stop: vi.fn(), cancel: cancelSessionSpy };
        });

        const handle = await startSmartVietnameseSpeech({});
        expect(handle.state).toBe('listening');
        expect(capturedSignal).toBeDefined();
        expect(capturedSignal!.aborted).toBe(false);

        handle.cancel();
        expect(capturedSignal!.aborted).toBe(true);
        expect(cancelSessionSpy).toHaveBeenCalledTimes(1);
        expect(handle.state).toBe('idle');
    });
});

describe('Whisper STT Worker Lifecycle (A2-7, A2-8, A2-13)', () => {
    class MockWhisperWorker {
        static instances: MockWhisperWorker[] = [];
        listeners = new Map<string, Set<(event: any) => void>>();
        postedMessages: any[] = [];
        terminate = vi.fn();

        constructor() {
            MockWhisperWorker.instances.push(this);
        }

        addEventListener(type: string, listener: (event: any) => void): void {
            let set = this.listeners.get(type);
            if (!set) {
                set = new Set();
                this.listeners.set(type, set);
            }
            set.add(listener);
        }

        removeEventListener(type: string, listener: (event: any) => void): void {
            this.listeners.get(type)?.delete(listener);
        }

        postMessage(message: any): void {
            this.postedMessages.push(message);
        }

        emit(type: string, event: any): void {
            const handlers = Array.from(this.listeners.get(type) || []);
            for (const handler of handlers) {
                handler(event);
            }
        }
    }

    let storageMap: Map<string, string>;

    beforeEach(() => {
        MockWhisperWorker.instances = [];
        storageMap = new Map<string, string>();
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            writable: true,
            value: {
                getItem: (k: string) => storageMap.get(k) ?? null,
                setItem: (k: string, v: string) => storageMap.set(k, String(v)),
                removeItem: (k: string) => storageMap.delete(k),
                clear: () => storageMap.clear(),
                get length() {
                    return storageMap.size;
                },
                key: (i: number) => Array.from(storageMap.keys())[i] ?? null
            }
        });
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'visible'
        });
        vi.stubGlobal('Worker', MockWhisperWorker);
    });

    afterEach(() => {
        whisperSttService.disposeWhisperWorker();
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'visible'
        });
    });

    it('A2-7: terminates and resets broken worker on error and recreates a clean worker on next call', async () => {
        const firstAttempt = whisperSttService.preloadWhisperModel();
        expect(MockWhisperWorker.instances).toHaveLength(1);
        const firstWorker = MockWhisperWorker.instances[0];

        firstWorker.emit('error', { message: 'Worker crashed' });

        await expect(firstAttempt).rejects.toBeInstanceOf(whisperSttService.WasmModelLoadError);
        expect(firstWorker.terminate).toHaveBeenCalledTimes(1);

        const secondAttempt = whisperSttService.preloadWhisperModel();
        expect(MockWhisperWorker.instances).toHaveLength(2);
        const secondWorker = MockWhisperWorker.instances[1];
        const requestId = secondWorker.postedMessages[0].requestId;

        secondWorker.emit('message', { data: { type: 'ready', requestId } });
        await expect(secondAttempt).resolves.toBeUndefined();
        expect(isWasmSpeechCached()).toBe(true);
    });

    it('A2-7: aborts preload and terminates worker only when no other active requests remain', async () => {
        const controllerA = new AbortController();
        const controllerB = new AbortController();

        const reqA = whisperSttService.preloadWhisperModel(undefined, controllerA.signal);
        const reqB = whisperSttService.transcribePcmInWorker(new Float32Array(4), controllerB.signal);

        expect(MockWhisperWorker.instances).toHaveLength(1);
        const worker = MockWhisperWorker.instances[0];

        controllerA.abort();
        await expect(reqA).rejects.toMatchObject({ name: 'AbortError' });
        expect(worker.terminate).not.toHaveBeenCalled();

        controllerB.abort();
        await expect(reqB).rejects.toMatchObject({ name: 'AbortError' });
        expect(worker.terminate).toHaveBeenCalledTimes(1);

        const nextReq = whisperSttService.preloadWhisperModel();
        expect(MockWhisperWorker.instances).toHaveLength(2);
        const nextWorker = MockWhisperWorker.instances[1];
        nextWorker.emit('message', {
            data: { type: 'ready', requestId: nextWorker.postedMessages[0].requestId }
        });
        await expect(nextReq).resolves.toBeUndefined();
    });

    it('A2-7: disposes idle worker automatically after WHISPER_IDLE_DISPOSE_MS and on prolonged tab hidden', async () => {
        vi.useFakeTimers();

        const loadPromise = whisperSttService.preloadWhisperModel();
        const worker1 = MockWhisperWorker.instances[0];
        worker1.emit('message', {
            data: { type: 'ready', requestId: worker1.postedMessages[0].requestId }
        });
        await loadPromise;

        vi.advanceTimersByTime(whisperSttService.WHISPER_IDLE_DISPOSE_MS - 1);
        expect(worker1.terminate).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1);
        expect(worker1.terminate).toHaveBeenCalledTimes(1);

        const loadPromise2 = whisperSttService.preloadWhisperModel();
        const worker2 = MockWhisperWorker.instances[1];
        worker2.emit('message', {
            data: { type: 'ready', requestId: worker2.postedMessages[0].requestId }
        });
        await loadPromise2;

        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'hidden'
        });
        document.dispatchEvent(new Event('visibilitychange'));

        vi.advanceTimersByTime(whisperSttService.WHISPER_HIDDEN_DISPOSE_MS - 5_000);
        expect(worker2.terminate).not.toHaveBeenCalled();

        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'visible'
        });
        document.dispatchEvent(new Event('visibilitychange'));

        vi.advanceTimersByTime(10_000);
        expect(worker2.terminate).not.toHaveBeenCalled();

        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'hidden'
        });
        document.dispatchEvent(new Event('visibilitychange'));

        vi.advanceTimersByTime(whisperSttService.WHISPER_HIDDEN_DISPOSE_MS);
        expect(worker2.terminate).toHaveBeenCalledTimes(1);
    });
});
