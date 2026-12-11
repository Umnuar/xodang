export interface RecordedAudio {
    blob: Blob;
    mimeType: string;
}

export interface RecorderStartOptions {
    maxDurationSeconds?: number;
    onTick?: (elapsedSeconds: number) => void;
    onMaxDurationReached?: () => void;
}

export const MAX_RECORDING_SECONDS = 60;
export const SPEECH_AUDIO_BITS_PER_SECOND = 32000;

const SPEECH_MIC_CONSTRAINTS: MediaStreamConstraints = {
    audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
    }
};

function isPermissionOrDeviceError(err: unknown): boolean {
    const name =
        err instanceof Error
            ? err.name
            : typeof err === 'object' && err && 'name' in err
              ? String((err as { name: unknown }).name)
              : '';
    return (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'NotFoundError' ||
        name === 'DevicesNotFoundError' ||
        name === 'SecurityError'
    );
}

async function acquireSpeechMicStream(shouldAbort: () => boolean): Promise<MediaStream> {
    try {
        return await navigator.mediaDevices.getUserMedia(SPEECH_MIC_CONSTRAINTS);
    } catch (err: unknown) {
        if (shouldAbort()) {
            throw new Error('Phiên ghi âm đã bị hủy.');
        }
        if (isPermissionOrDeviceError(err)) {
            throw err;
        }
        return navigator.mediaDevices.getUserMedia({ audio: true });
    }
}

function createSpeechMediaRecorder(stream: MediaStream, preferredMime: string): MediaRecorder {
    const preferredOptions: MediaRecorderOptions = preferredMime
        ? { mimeType: preferredMime, audioBitsPerSecond: SPEECH_AUDIO_BITS_PER_SECOND }
        : { audioBitsPerSecond: SPEECH_AUDIO_BITS_PER_SECOND };
    try {
        return new MediaRecorder(stream, preferredOptions);
    } catch {
        if (preferredMime) {
            try {
                return new MediaRecorder(stream, { mimeType: preferredMime });
            } catch {
                return new MediaRecorder(stream);
            }
        }
        return new MediaRecorder(stream);
    }
}

export function pickSupportedAudioMimeType(): string {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
        return '';
    }
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

export class AudioRecorder {
    private mediaRecorder: MediaRecorder | null = null;
    private stream: MediaStream | null = null;
    private recording = false;
    private cancelled = false;
    private timerId: ReturnType<typeof setInterval> | null = null;
    private startedAt = 0;
    private startToken = 0;

    isRecording(): boolean {
        return this.recording;
    }

    getStream(): MediaStream | null {
        return this.stream;
    }

    async start(onStop: (result: RecordedAudio) => void, options?: RecorderStartOptions): Promise<MediaStream> {
        this.cancel();
        if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
            throw new Error('Trình duyệt không hỗ trợ ghi âm.');
        }

        const token = ++this.startToken;
        const stream = await acquireSpeechMicStream(() => token !== this.startToken);
        if (token !== this.startToken) {
            stream.getTracks().forEach((track) => track.stop());
            throw new Error('Phiên ghi âm đã bị hủy.');
        }

        const sessionStream = stream;
        const sessionChunks: Blob[] = [];
        this.stream = sessionStream;
        this.cancelled = false;
        const preferredMime = pickSupportedAudioMimeType();
        let recorder: MediaRecorder;
        let resolvedMime: string;
        try {
            recorder = createSpeechMediaRecorder(sessionStream, preferredMime);
            resolvedMime = recorder.mimeType || preferredMime || 'audio/webm';

            recorder.ondataavailable = (e: BlobEvent) => {
                if (token === this.startToken && !this.cancelled && e.data.size > 0) {
                    sessionChunks.push(e.data);
                }
            };

            recorder.onstop = () => {
                sessionStream.getTracks().forEach((track) => track.stop());
                const isCurrentSession = this.mediaRecorder === recorder && token === this.startToken;
                const wasCancelled = !isCurrentSession || this.cancelled;
                const recordedChunks = sessionChunks.slice();
                sessionChunks.length = 0;
                if (isCurrentSession) {
                    this.clearTimer();
                    if (this.stream === sessionStream) {
                        this.stream = null;
                    }
                    this.recording = false;
                    this.mediaRecorder = null;
                }
                if (wasCancelled) {
                    return;
                }
                const blob = new Blob(recordedChunks, { type: resolvedMime });
                onStop({ blob, mimeType: resolvedMime });
            };

            this.mediaRecorder = recorder;
            this.recording = true;
            recorder.start();
        } catch (err: unknown) {
            sessionStream.getTracks().forEach((track) => track.stop());
            if (this.stream === sessionStream) {
                this.stream = null;
            }
            this.mediaRecorder = null;
            this.recording = false;
            this.clearTimer();
            throw err;
        }

        const maxSeconds = options?.maxDurationSeconds ?? MAX_RECORDING_SECONDS;
        this.startedAt = Date.now();
        options?.onTick?.(0);
        this.timerId = setInterval(() => {
            if (!this.recording || this.cancelled) {
                this.clearTimer();
                return;
            }
            const elapsed = Math.floor((Date.now() - this.startedAt) / 1000);
            options?.onTick?.(Math.min(elapsed, maxSeconds));
            if (elapsed >= maxSeconds) {
                this.clearTimer();
                options?.onMaxDurationReached?.();
                this.stop();
            }
        }, 250);

        return stream;
    }

    stop(): void {
        this.clearTimer();
        if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
            this.mediaRecorder.stop();
        } else {
            this.releaseStream();
        }
        this.recording = false;
    }

    cancel(): void {
        this.startToken++;
        this.cancelled = true;
        this.clearTimer();
        if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
            this.mediaRecorder.stop();
        } else {
            this.releaseStream();
        }
        this.recording = false;
    }

    private clearTimer(): void {
        if (this.timerId !== null) {
            clearInterval(this.timerId);
            this.timerId = null;
        }
    }

    private releaseStream(): void {
        if (this.stream) {
            this.stream.getTracks().forEach((track) => track.stop());
            this.stream = null;
        }
    }
}
