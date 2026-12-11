/**
 * Lightweight zero-dependency Vietnamese Text-to-Speech (TTS) service wrapping Web Speech API.
 * Selects a vi-VN / vi voice when available, supports 0.75x / 1x playback rate,
 * and fails gracefully when the browser lacks speechSynthesis support.
 */

export interface VietnameseTtsOptions {
    rate?: number;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
}

let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeSpeakSeq = 0;

export function isVietnameseTtsSupported(): boolean {
    return (
        typeof window !== 'undefined' &&
        typeof window.speechSynthesis !== 'undefined' &&
        typeof window.speechSynthesis.speak === 'function' &&
        typeof SpeechSynthesisUtterance !== 'undefined'
    );
}

export function pickVietnameseVoice(voices?: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
    const list =
        voices ??
        (isVietnameseTtsSupported() && typeof window.speechSynthesis.getVoices === 'function'
            ? window.speechSynthesis.getVoices()
            : []);
    if (!Array.isArray(list) || list.length === 0) return null;

    let bestVoice: SpeechSynthesisVoice | null = null;
    let bestScore = -1;

    for (let i = 0; i < list.length; i += 1) {
        const v = list[i];
        const lang = (v.lang || '').toLowerCase().replace('_', '-');
        let score = -1;
        if (lang === 'vi-vn') score = 10;
        else if (lang === 'vi' || lang.startsWith('vi-')) score = 6;
        else continue;

        if (v.localService) score += 2;
        if (v.default) score += 1;

        if (score > bestScore) {
            bestScore = score;
            bestVoice = v;
        }
    }

    return bestVoice;
}

export function stopVietnameseSpeech(): void {
    activeSpeakSeq += 1;
    activeUtterance = null;
    if (!isVietnameseTtsSupported()) return;
    try {
        if (typeof window.speechSynthesis.cancel === 'function') {
            window.speechSynthesis.cancel();
        }
    } catch {
        void 0;
    }
}

export function speakVietnamese(text: string, options: VietnameseTtsOptions = {}): boolean {
    const clean = (text || '').trim();
    if (!clean || !isVietnameseTtsSupported()) {
        return false;
    }

    stopVietnameseSpeech();
    const mySeq = activeSpeakSeq;

    try {
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.lang = 'vi-VN';

        const requestedRate = typeof options.rate === 'number' && Number.isFinite(options.rate)
            ? options.rate
            : 1;
        utterance.rate = Math.max(0.5, Math.min(2, requestedRate));

        const viVoice = pickVietnameseVoice();
        if (viVoice) {
            utterance.voice = viVoice;
        }

        let settled = false;
        const finishEnd = () => {
            if (settled) return;
            settled = true;
            if (activeUtterance === utterance) {
                activeUtterance = null;
            }
            if (mySeq === activeSpeakSeq) {
                options.onEnd?.();
            }
        };

        utterance.onstart = () => {
            if (mySeq === activeSpeakSeq) {
                options.onStart?.();
            }
        };
        utterance.onend = finishEnd;
        utterance.onerror = (ev: SpeechSynthesisErrorEvent) => {
            if (settled) return;
            settled = true;
            if (activeUtterance === utterance) {
                activeUtterance = null;
            }
            const errCode = ev?.error || 'tts_error';
            // 'canceled' / 'interrupted' are normal when stopping or starting a new utterance
            if (errCode === 'canceled' || errCode === 'interrupted') {
                if (mySeq === activeSpeakSeq) {
                    options.onEnd?.();
                }
                return;
            }
            if (mySeq === activeSpeakSeq) {
                options.onError?.(errCode);
                if (mySeq === activeSpeakSeq) {
                    options.onEnd?.();
                }
            }
        };

        activeUtterance = utterance;
        window.speechSynthesis.speak(utterance);
        return true;
    } catch {
        activeUtterance = null;
        return false;
    }
}
