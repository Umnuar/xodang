import { APP_CONFIG, isAllowedHttpsOrigin } from '@/shared/constants/config';
import type { SearchDirection } from './dictionary.service';
import type { TranslationResult } from './translation.service';

export interface AiTranslationResponse {
    translatedText: string;
    provider: string;
    fromCache: boolean;
}

const sessionCache = new Map<string, { translatedText: string; provider: string }>();
const MAX_CACHE_ENTRIES = 80;
const AI_REQUEST_TIMEOUT_MS = 30_000;

export function isAiTranslationConfigured(): boolean {
    const url = (APP_CONFIG.AI_TRANSLATE_URL || '').trim();
    return Boolean(url && isAllowedHttpsOrigin(url));
}

export function clearAiTranslationCache(): void {
    sessionCache.clear();
}

export async function requestAiTranslation(
    text: string,
    direction: SearchDirection,
    offlineDraft?: TranslationResult | null
): Promise<AiTranslationResponse> {
    const endpoint = (APP_CONFIG.AI_TRANSLATE_URL || '').trim();
    if (!endpoint || !isAllowedHttpsOrigin(endpoint)) {
        throw new Error('Chưa cấu hình máy chủ dịch AI.');
    }

    const cleanText = text.normalize('NFC').trim();
    if (!cleanText) {
        throw new Error('Vui lòng nhập nội dung cần dịch.');
    }

    const cacheKey = `${direction}::${cleanText}`;
    const cached = sessionCache.get(cacheKey);
    if (cached) {
        return {
            translatedText: cached.translatedText,
            provider: cached.provider,
            fromCache: true
        };
    }

    const glossaryMap = new Map<string, string>();
    if (offlineDraft?.segments) {
        for (const seg of offlineDraft.segments) {
            if (!seg.matched || seg.isPunctuation) continue;
            const src = seg.source.trim();
            const tgt = seg.target.trim();
            if (src && tgt && !glossaryMap.has(src.toLowerCase())) {
                glossaryMap.set(src.toLowerCase(), tgt);
            }
        }
    }

    const glossary = Array.from(glossaryMap.entries())
        .slice(0, 100)
        .map(([source, target]) => ({ source, target }));

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS);

    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                text: cleanText,
                direction,
                glossary,
                draft: offlineDraft && offlineDraft.mode !== 'unmatched' ? offlineDraft.translatedText : ''
            }),
            signal: controller.signal
        });

        const payload = (await res.json().catch(() => null)) as
            | { translatedText?: string; provider?: string; error?: string }
            | null;

        if (!res.ok) {
            throw new Error(payload?.error || `Máy chủ dịch AI tạm thời bận (${res.status}).`);
        }

        const translatedText = (payload?.translatedText || '').normalize('NFC').trim();
        if (!translatedText) {
            throw new Error('Không nhận được bản dịch từ AI.');
        }

        const provider = (payload?.provider || 'ai').trim();
        if (sessionCache.size >= MAX_CACHE_ENTRIES) {
            const oldestKey = sessionCache.keys().next().value;
            if (oldestKey) sessionCache.delete(oldestKey);
        }
        sessionCache.set(cacheKey, { translatedText, provider });

        return {
            translatedText,
            provider,
            fromCache: false
        };
    } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
            throw new Error('Hết thời gian chờ máy chủ dịch AI. Vui lòng thử lại.');
        }
        throw err instanceof Error ? err : new Error('Không thể kết nối máy chủ dịch AI.');
    } finally {
        clearTimeout(timeoutId);
    }
}
