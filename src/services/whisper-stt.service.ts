import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { removeStorageItem, setRawStorageItem } from './storage.service';

export class WasmModelLoadError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'WasmModelLoadError';
    }
}

export interface WasmVoiceCallbacks {
    onStart?: () => void;
    onProcessing?: () => void;
    onResult?: (transcript: string) => void;
    onEnd?: () => void;
    onError?: (error: string) => void;
    onModelLoadError?: (error: string) => void;
    signal?: AbortSignal;
}

export interface WasmCaptureSession {
    stop: () => void;
    cancel: () => void;
}

type WorkerResponse =
    | { type: 'progress'; percent: number; file: string }
    | { type: 'ready'; requestId: number }
    | { type: 'result'; requestId: number; text: string }
    | { type: 'error'; requestId: number; message: string; code?: 'model_load_failed' | 'transcribe_failed' };

interface PendingWhisperRequest {
    kind: 'preload' | 'transcribe';
    resolve: (value: string) => void;
    reject: (error: Error) => void;
    onProgress?: (percent: number, file: string) => void;
    cleanupSignal: () => void;
}

const TARGET_SAMPLE_RATE = 16000;
const MAX_CAPTURE_MS = 6000;
export const WHISPER_IDLE_DISPOSE_MS = 150_000;
export const WHISPER_HIDDEN_DISPOSE_MS = 30_000;

let sharedWorker: Worker | null = null;
let nextRequestId = 1;
const pendingRequests = new Map<number, PendingWhisperRequest>();
let idleDisposeTimer: ReturnType<typeof setTimeout> | null = null;
let hiddenDisposeTimer: ReturnType<typeof setTimeout> | null = null;
let visibilityListenerAttached = false;

function clearIdleDisposeTimer(): void {
    if (idleDisposeTimer !== null) {
        clearTimeout(idleDisposeTimer);
        idleDisposeTimer = null;
    }
}

function clearHiddenDisposeTimer(): void {
    if (hiddenDisposeTimer !== null) {
        clearTimeout(hiddenDisposeTimer);
        hiddenDisposeTimer = null;
    }
}

function scheduleIdleDispose(): void {
    clearIdleDisposeTimer();
    if (!sharedWorker || pendingRequests.size > 0) {
        return;
    }
    idleDisposeTimer = setTimeout(() => {
        idleDisposeTimer = null;
        if (pendingRequests.size === 0) {
            disposeWhisperWorker();
        }
    }, WHISPER_IDLE_DISPOSE_MS);
}

function scheduleHiddenDispose(): void {
    clearHiddenDisposeTimer();
    if (!sharedWorker || typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        return;
    }
    hiddenDisposeTimer = setTimeout(() => {
        hiddenDisposeTimer = null;
        if (pendingRequests.size === 0) {
            disposeWhisperWorker();
        }
    }, WHISPER_HIDDEN_DISPOSE_MS);
}

function schedulePostRequestDisposal(): void {
    if (!sharedWorker || pendingRequests.size > 0) {
        return;
    }
    scheduleIdleDispose();
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        scheduleHiddenDispose();
    }
}

function handleVisibilityChange(): void {
    if (typeof document === 'undefined' || !sharedWorker) {
        clearHiddenDisposeTimer();
        return;
    }
    if (document.visibilityState === 'hidden') {
        scheduleHiddenDispose();
    } else {
        clearHiddenDisposeTimer();
        if (pendingRequests.size === 0) {
            scheduleIdleDispose();
        }
    }
}

function attachVisibilityListener(): void {
    if (visibilityListenerAttached || typeof document === 'undefined') {
        return;
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    visibilityListenerAttached = true;
}

function detachVisibilityListener(): void {
    if (!visibilityListenerAttached || typeof document === 'undefined') {
        return;
    }
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityListenerAttached = false;
}

function handleWorkerMessage(event: MessageEvent<WorkerResponse>): void {
    const data = event.data;
    if (!data) return;

    if (data.type === 'progress') {
        pendingRequests.forEach((req) => {
            if (req.kind === 'preload') {
                req.onProgress?.(data.percent, data.file);
            }
        });
        return;
    }

    const pending = pendingRequests.get(data.requestId);
    if (!pending) return;

    pendingRequests.delete(data.requestId);
    pending.cleanupSignal();

    if (data.type === 'ready') {
        setRawStorageItem(STORAGE_KEYS.STT_WASM_READY, 'true');
        pending.resolve('');
    } else if (data.type === 'result') {
        pending.resolve(data.text);
    } else if (data.type === 'error') {
        if (pending.kind === 'preload' || data.code === 'model_load_failed') {
            removeStorageItem(STORAGE_KEYS.STT_WASM_READY);
            pending.reject(new WasmModelLoadError(data.message));
        } else {
            pending.reject(new Error(data.message));
        }
    }

    schedulePostRequestDisposal();
}

function handleWorkerError(err: ErrorEvent): void {
    disposeWhisperWorker(err?.message || 'Lỗi tải AI Whisper WASM Worker.');
}

function handleWorkerMessageError(): void {
    disposeWhisperWorker('Lỗi truyền thông điệp với AI Whisper WASM Worker.');
}

function getOrCreateWorker(): Worker {
    if (!sharedWorker) {
        const worker = new Worker(new URL('./whisper-stt.worker.ts', import.meta.url), {
            type: 'module'
        });
        worker.addEventListener('message', handleWorkerMessage);
        worker.addEventListener('error', handleWorkerError);
        worker.addEventListener('messageerror', handleWorkerMessageError);
        sharedWorker = worker;
        attachVisibilityListener();
    }
    return sharedWorker;
}

export function disposeWhisperWorker(errorReason?: string): void {
    clearIdleDisposeTimer();
    clearHiddenDisposeTimer();
    detachVisibilityListener();

    if (sharedWorker) {
        const worker = sharedWorker;
        sharedWorker = null;
        worker.removeEventListener('message', handleWorkerMessage);
        worker.removeEventListener('error', handleWorkerError);
        worker.removeEventListener('messageerror', handleWorkerMessageError);
        worker.terminate();
    }

    if (pendingRequests.size > 0) {
        const pendingList = Array.from(pendingRequests.values());
        pendingRequests.clear();
        for (const req of pendingList) {
            req.cleanupSignal();
            if (req.kind === 'preload') {
                removeStorageItem(STORAGE_KEYS.STT_WASM_READY);
                req.reject(new WasmModelLoadError(errorReason || 'AI Whisper WASM Worker đã bị hủy.'));
            } else {
                req.reject(new Error(errorReason || 'AI Whisper WASM Worker đã bị hủy.'));
            }
        }
    }
}

export async function resampleAudioBlobTo16kMono(blob: Blob): Promise<Float32Array> {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const OfflineCtx = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;

    if (!AudioCtx || !OfflineCtx) {
        throw new Error('Trình duyệt không hỗ trợ Web Audio API để xử lý âm thanh.');
    }

    const arrayBuffer = await blob.arrayBuffer();
    const audioContext = new AudioCtx();
    let decoded: AudioBuffer;
    try {
        decoded = await audioContext.decodeAudioData(arrayBuffer);
    } finally {
        void audioContext.close().catch(() => undefined);
    }

    const targetLength = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
    const offlineContext = new OfflineCtx(1, targetLength, TARGET_SAMPLE_RATE);
    const source = offlineContext.createBufferSource();
    source.buffer = decoded;
    source.connect(offlineContext.destination);
    source.start(0);

    const rendered = await offlineContext.startRendering();
    return new Float32Array(rendered.getChannelData(0));
}

export async function preloadWhisperModel(
    onProgress?: (percent: number, file: string) => void,
    signal?: AbortSignal
): Promise<void> {
    if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        void navigator.storage.persist().catch(() => false);
    }

    clearIdleDisposeTimer();
    clearHiddenDisposeTimer();

    const worker = getOrCreateWorker();
    const requestId = nextRequestId++;

    return new Promise<void>((resolve, reject) => {
        const handleAbort = () => {
            if (!pendingRequests.has(requestId)) return;
            pendingRequests.delete(requestId);
            cleanupSignal();
            reject(new DOMException('Aborted', 'AbortError'));
            if (pendingRequests.size === 0) {
                disposeWhisperWorker();
            }
        };

        const cleanupSignal = () => {
            signal?.removeEventListener('abort', handleAbort);
        };

        pendingRequests.set(requestId, {
            kind: 'preload',
            resolve: () => resolve(),
            reject,
            onProgress,
            cleanupSignal
        });

        signal?.addEventListener('abort', handleAbort, { once: true });

        try {
            worker.postMessage({ type: 'preload', requestId });
        } catch (err: unknown) {
            pendingRequests.delete(requestId);
            cleanupSignal();
            const message = err instanceof Error ? err.message : 'Lỗi tải AI Whisper WASM Worker.';
            disposeWhisperWorker(message);
            removeStorageItem(STORAGE_KEYS.STT_WASM_READY);
            reject(new WasmModelLoadError(message));
        }
    });
}

export function transcribePcmInWorker(audio: Float32Array, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) {
        return Promise.reject(new DOMException('Aborted', 'AbortError'));
    }

    clearIdleDisposeTimer();
    clearHiddenDisposeTimer();

    const worker = getOrCreateWorker();
    const requestId = nextRequestId++;

    return new Promise<string>((resolve, reject) => {
        const handleAbort = () => {
            if (!pendingRequests.has(requestId)) return;
            pendingRequests.delete(requestId);
            cleanupSignal();
            reject(new DOMException('Aborted', 'AbortError'));
            if (pendingRequests.size === 0) {
                disposeWhisperWorker();
            }
        };

        const cleanupSignal = () => {
            signal?.removeEventListener('abort', handleAbort);
        };

        pendingRequests.set(requestId, {
            kind: 'transcribe',
            resolve,
            reject,
            cleanupSignal
        });

        signal?.addEventListener('abort', handleAbort, { once: true });

        try {
            worker.postMessage({ type: 'transcribe', requestId, audio }, [audio.buffer]);
        } catch (err: unknown) {
            pendingRequests.delete(requestId);
            cleanupSignal();
            const message = err instanceof Error ? err.message : 'Lỗi xử lý AI Whisper WASM.';
            disposeWhisperWorker(message);
            reject(new Error(message));
        }
    });
}

function selectSupportedMimeType(): string {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
        return '';
    }
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) || '';
}

export async function startWasmVoiceCapture(callbacks: WasmVoiceCallbacks): Promise<WasmCaptureSession> {
    if (callbacks.signal?.aborted) {
        callbacks.onEnd?.();
        return { stop: () => {}, cancel: () => {} };
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        const msg = 'Trình duyệt không hỗ trợ ghi âm micro cho AI WASM.';
        callbacks.onError?.(msg);
        callbacks.onEnd?.();
        return { stop: () => {}, cancel: () => {} };
    }

    let stream: MediaStream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                channelCount: 1,
                noiseSuppression: true,
                echoCancellation: true
            }
        });
    } catch (err: unknown) {
        if (!callbacks.signal?.aborted) {
            const msg = err instanceof Error ? err.message : 'Không có quyền truy cập microphone.';
            callbacks.onError?.(msg);
        }
        callbacks.onEnd?.();
        return { stop: () => {}, cancel: () => {} };
    }

    const stopTracks = () => {
        stream.getTracks().forEach((track) => track.stop());
    };

    if (callbacks.signal?.aborted) {
        stopTracks();
        callbacks.onEnd?.();
        return { stop: () => {}, cancel: () => {} };
    }

    const mimeType = selectSupportedMimeType();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const sessionAbortController = new AbortController();
    let cancelled = false;
    let ended = false;
    let stopTimer: ReturnType<typeof setTimeout> | null = null;

    const clearStopTimer = () => {
        if (stopTimer !== null) {
            clearTimeout(stopTimer);
            stopTimer = null;
        }
    };

    const emitEndOnce = () => {
        if (!ended) {
            ended = true;
            callbacks.onEnd?.();
        }
    };

    const cancelSession = () => {
        if (cancelled) return;
        cancelled = true;
        clearStopTimer();
        if (!sessionAbortController.signal.aborted) {
            sessionAbortController.abort();
        }
        if (recorder.state !== 'inactive') {
            recorder.stop();
        } else {
            stopTracks();
        }
    };

    const onAbort = () => {
        cancelSession();
    };
    callbacks.signal?.addEventListener('abort', onAbort, { once: true });

    const cleanupAbort = () => {
        callbacks.signal?.removeEventListener('abort', onAbort);
    };

    recorder.addEventListener('dataavailable', (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
            chunks.push(event.data);
        }
    });

    recorder.addEventListener('error', () => {
        clearStopTimer();
        stopTracks();
        cleanupAbort();
        if (!cancelled && !callbacks.signal?.aborted) {
            callbacks.onError?.('Lỗi khi ghi âm thanh.');
        }
        emitEndOnce();
    });

    recorder.addEventListener('stop', () => {
        clearStopTimer();
        stopTracks();

        if (cancelled || callbacks.signal?.aborted || chunks.length === 0) {
            cleanupAbort();
            emitEndOnce();
            return;
        }

        const recordedBlob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
        if (recordedBlob.size === 0) {
            cleanupAbort();
            emitEndOnce();
            return;
        }

        callbacks.onProcessing?.();
        void resampleAudioBlobTo16kMono(recordedBlob)
            .then((pcm) => {
                if (cancelled || sessionAbortController.signal.aborted) return '';
                return transcribePcmInWorker(pcm, sessionAbortController.signal);
            })
            .then((text) => {
                if (cancelled || sessionAbortController.signal.aborted) return;
                if (text) {
                    callbacks.onResult?.(text);
                } else {
                    callbacks.onError?.('Không nhận diện được lời nói tiếng Việt.');
                }
            })
            .catch((err: unknown) => {
                if (cancelled || sessionAbortController.signal.aborted) return;
                if (err instanceof WasmModelLoadError && callbacks.onModelLoadError) {
                    callbacks.onModelLoadError(err.message);
                    return;
                }
                const msg = err instanceof Error ? err.message : 'Lỗi nhận diện bằng AI Whisper WASM.';
                callbacks.onError?.(msg);
            })
            .finally(() => {
                cleanupAbort();
                emitEndOnce();
            });
    });

    stopTimer = setTimeout(() => {
        if (recorder.state !== 'inactive') {
            recorder.stop();
        }
    }, MAX_CAPTURE_MS);

    recorder.start();
    callbacks.onStart?.();

    return {
        stop: () => {
            cancelled = false;
            clearStopTimer();
            if (recorder.state !== 'inactive') {
                recorder.stop();
            } else {
                stopTracks();
            }
        },
        cancel: cancelSession
    };
}
