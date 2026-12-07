import { APP_CONFIG, isAllowedHttpsOrigin } from '@/shared/constants/config';
import { normalizeUnicodeNFC, stripDiacritics, type DictionaryEntry, type SearchDirection } from './dictionary.service';
import { translateText, type TranslationResult } from './translation.service';

export interface AiTranslationResponse {
    translatedText: string;
    provider: string;
    fromCache: boolean;
}

const sessionCache = new Map<string, { translatedText: string; provider: string }>();
const sentenceCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 240;
const MAX_SENTENCE_CACHE_ENTRIES = 400;
const AI_REQUEST_TIMEOUT_MS = 30_000;

export function isAiTranslationConfigured(): boolean {
    const url = (APP_CONFIG.AI_TRANSLATE_URL || '').trim();
    return Boolean(url && isAllowedHttpsOrigin(url));
}

export function clearAiTranslationCache(): void {
    sessionCache.clear();
    sentenceCache.clear();
}

function splitSentencesForLock(text: string): string[] {
    const clean = text.normalize('NFC').trim();
    if (!clean) return [];
    const parts = clean.match(/[^.!?…\r\n]+(?:[.!?…]+["”’']?|$)/gu) || [];
    return parts.map((s) => s.trim()).filter((s) => s.length >= 4);
}

function recordAlignedSentences(direction: SearchDirection, source: string, translated: string): void {
    const srcSentences = splitSentencesForLock(source);
    const tgtSentences = splitSentencesForLock(translated);
    if (srcSentences.length < 2 || srcSentences.length !== tgtSentences.length) return;
    for (let i = 0; i < srcSentences.length; i += 1) {
        const sKey = `${direction}::${srcSentences[i]}`;
        if (sentenceCache.size >= MAX_SENTENCE_CACHE_ENTRIES) {
            const oldest = sentenceCache.keys().next().value;
            if (oldest) sentenceCache.delete(oldest);
        }
        sentenceCache.set(sKey, tgtSentences[i]);
    }
}

function collectLockedSentences(direction: SearchDirection, source: string): ParallelExample[] {
    const sentences = splitSentencesForLock(source);
    if (sentences.length < 2) return [];
    const locked: ParallelExample[] = [];
    const seen = new Set<string>();
    for (const s of sentences) {
        const hit = sentenceCache.get(`${direction}::${s}`);
        if (hit && !seen.has(s)) {
            seen.add(s);
            locked.push({ source: s, target: hit });
        }
    }
    return locked.slice(0, 12);
}

function storeInSessionCache(cacheKey: string, value: { translatedText: string; provider: string }): void {
    if (sessionCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = sessionCache.keys().next().value;
        if (oldestKey) sessionCache.delete(oldestKey);
    }
    sessionCache.set(cacheKey, value);
}

export interface ParallelExample {
    source: string;
    target: string;
}

export interface GlossaryEntry {
    source: string;
    target: string;
    alternatives?: string[];
}

const META_CROSS_REF_REGEX =
    /^(?:dạng viết khác của|biến thể của|cách viết khác của|xem(?:\s+thêm)?(?:\s|:))/iu;
const GLOSSARY_TOKEN_REGEX =
    /(['‘’ʼ]?[\p{L}\p{N}\p{M}]+(?:[-'’‘ʼ][\p{L}\p{N}\p{M}]+)*)/gu;
const MAX_GLOSSARY_ALTERNATIVES = 4;

function tokenizeForSimilarity(text: string): Set<string> {
    const folded = stripDiacritics(normalizeUnicodeNFC(text).toLowerCase());
    const tokens = folded.match(/[a-z0-9]{2,}/g) || [];
    return new Set(tokens);
}

function isMetaCrossRef(raw: string): boolean {
    return META_CROSS_REF_REGEX.test(normalizeUnicodeNFC(raw).trim());
}

function normalizeGlossaryKey(raw: string): string {
    return normalizeUnicodeNFC(raw)
        .replace(/[’‘ʼ`]/g, "'")
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function hasDiacritics(raw: string): boolean {
    const clean = normalizeUnicodeNFC(raw).toLowerCase();
    return stripDiacritics(clean).toLowerCase() !== clean;
}

function extractCleanMeanings(raw: string): string[] {
    const clean = normalizeUnicodeNFC(raw)
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!clean || isMetaCrossRef(clean)) return [];

    const results: string[] = [];
    for (const part of clean.split(/[;/]/)) {
        const trimmed = part.trim();
        if (!trimmed || isMetaCrossRef(trimmed)) continue;

        const commaParts = trimmed
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean);
        const looksLikeGlossList =
            commaParts.length > 1 &&
            !/[.?!]$/.test(trimmed) &&
            commaParts.every((p) => p.split(/\s+/).length <= 4);

        if (looksLikeGlossList) {
            for (const cp of commaParts) {
                if (!isMetaCrossRef(cp)) results.push(cp);
            }
        } else {
            results.push(trimmed);
        }
    }
    return results;
}

function addSensesToMap(map: Map<string, string[]>, key: string, meanings: string[]): void {
    if (!key) return;
    let bucket = map.get(key);
    if (!bucket) {
        bucket = [];
        map.set(key, bucket);
    }
    const existingKeys = new Set(bucket.map((m) => normalizeGlossaryKey(m)));
    for (const meaning of meanings) {
        const mKey = normalizeGlossaryKey(meaning);
        if (!mKey || existingKeys.has(mKey)) continue;
        existingKeys.add(mKey);
        bucket.push(meaning);
    }
}

function splitExamplePairs(exampleViet: string, exampleEthnic: string): Array<[string, string]> {
    const trimmedV = exampleViet.trim();
    const trimmedE = exampleEthnic.trim();
    if (!trimmedV || !trimmedE) return [];

    if (trimmedV.includes('|') || trimmedE.includes('|')) {
        const vietParts = trimmedV
            .split('|')
            .map((part) => part.trim())
            .filter(Boolean);
        const ethnicParts = trimmedE
            .split('|')
            .map((part) => part.trim())
            .filter(Boolean);

        if (vietParts.length > 0 && vietParts.length === ethnicParts.length) {
            return vietParts.map((v, idx) => [v, ethnicParts[idx]]);
        }
    }

    return [[trimmedV, trimmedE]];
}

export function selectRelevantExamples(
    text: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[] | undefined,
    maxExamples = 5
): ParallelExample[] {
    if (!corpus || corpus.length === 0 || !text.trim()) return [];
    const queryTokens = tokenizeForSimilarity(text);
    if (queryTokens.size === 0) return [];

    const scored: Array<{ score: number; source: string; target: string }> = [];
    const seen = new Set<string>();

    for (const entry of corpus) {
        const pairs = splitExamplePairs(entry.exampleViet || '', entry.exampleEthnic || '');
        for (const [exV, exE] of pairs) {
            if (exV.startsWith('(') || exE.startsWith('(')) continue;
            if (exV.length < 8 || exE.length < 8) continue;

            const source = direction === 'ethnic_to_viet' ? exE : exV;
            const target = direction === 'ethnic_to_viet' ? exV : exE;
            const dedupeKey = `${source.toLowerCase()}||${target.toLowerCase()}`;
            if (seen.has(dedupeKey)) continue;

            const exTokens = tokenizeForSimilarity(source);
            if (exTokens.size === 0) continue;

            let overlap = 0;
            for (const tok of exTokens) {
                if (queryTokens.has(tok)) overlap += 1;
            }
            if (overlap === 0) continue;

            const score = overlap / Math.sqrt(exTokens.size);
            seen.add(dedupeKey);
            scored.push({ score, source, target });
        }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxExamples).map(({ source, target }) => ({ source, target }));
}

export function buildMultiSenseGlossary(
    text: string,
    direction: SearchDirection,
    offlineDraft?: TranslationResult | null,
    corpus?: DictionaryEntry[],
    maxEntries = 100
): GlossaryEntry[] {
    if (maxEntries <= 0) return [];

    const exactSenseMap = new Map<string, string[]>();
    const foldedSenseMap = new Map<string, string[]>();

    if (corpus && corpus.length > 0) {
        for (const entry of corpus) {
            if (!entry || !entry.viet || !entry.ethnic) continue;
            if (isMetaCrossRef(entry.viet)) continue;

            const rawSources =
                direction === 'ethnic_to_viet'
                    ? [entry.ethnic, entry.vov4Variant || '']
                    : [entry.viet];
            const rawTarget = direction === 'ethnic_to_viet' ? entry.viet : entry.ethnic;
            const meanings = extractCleanMeanings(rawTarget);
            if (meanings.length === 0) continue;

            const sourceKeys = new Set<string>();
            for (const rawSource of rawSources) {
                const normalizedSource = normalizeUnicodeNFC(rawSource).trim();
                if (!normalizedSource || isMetaCrossRef(normalizedSource)) continue;

                const fullKey = normalizeGlossaryKey(normalizedSource);
                if (fullKey && !isMetaCrossRef(fullKey)) sourceKeys.add(fullKey);

                for (const part of normalizedSource.split(/[;,/]/)) {
                    const partTrimmed = part.trim();
                    if (!partTrimmed || isMetaCrossRef(partTrimmed)) continue;
                    const partKey = normalizeGlossaryKey(partTrimmed);
                    if (partKey && !isMetaCrossRef(partKey)) sourceKeys.add(partKey);
                }
            }

            for (const key of sourceKeys) {
                addSensesToMap(exactSenseMap, key, meanings);
                const foldedKey = stripDiacritics(key).toLowerCase();
                if (foldedKey) {
                    addSensesToMap(foldedSenseMap, foldedKey, meanings);
                }
            }
        }
    }

    const lookupSenses = (term: string, entryFallback?: DictionaryEntry): string[] => {
        const key = normalizeGlossaryKey(term);
        if (!key) return [];

        const exact = exactSenseMap.get(key);
        if (exact && exact.length > 0) return exact;

        if (entryFallback) {
            const fallbackRaw =
                direction === 'ethnic_to_viet'
                    ? [entryFallback.ethnic, entryFallback.vov4Variant || '']
                    : [entryFallback.viet];
            for (const raw of fallbackRaw) {
                const fbKey = normalizeGlossaryKey(raw);
                const fbExact = fbKey ? exactSenseMap.get(fbKey) : undefined;
                if (fbExact && fbExact.length > 0) return fbExact;
            }
        }

        if (!hasDiacritics(key) && key.length >= 3) {
            const folded = stripDiacritics(key).toLowerCase();
            return foldedSenseMap.get(folded) || [];
        }

        return [];
    };

    const collectAlternatives = (allMeanings: string[], primaryTarget: string): string[] => {
        const primaryKey = normalizeGlossaryKey(primaryTarget);
        const seen = new Set<string>(primaryKey ? [primaryKey] : []);
        const alts: string[] = [];

        for (const meaning of allMeanings) {
            const mKey = normalizeGlossaryKey(meaning);
            if (!mKey || seen.has(mKey)) continue;
            seen.add(mKey);
            alts.push(meaning);
            if (alts.length >= MAX_GLOSSARY_ALTERNATIVES) break;
        }
        return alts;
    };

    const glossary: GlossaryEntry[] = [];
    const emittedKeys = new Set<string>();

    if (offlineDraft?.segments && offlineDraft.segments.length > 0) {
        for (const seg of offlineDraft.segments) {
            if (glossary.length >= maxEntries) break;
            if (seg.isPunctuation) continue;

            const src = normalizeUnicodeNFC(seg.source).trim();
            const srcKey = normalizeGlossaryKey(src);
            if (!src || !srcKey || emittedKeys.has(srcKey)) continue;

            if (seg.matched) {
                const tgt = normalizeUnicodeNFC(seg.target).trim();
                if (!tgt) continue;

                const allMeanings = lookupSenses(src, seg.entry);
                const alternatives = collectAlternatives(allMeanings, tgt);
                emittedKeys.add(srcKey);
                glossary.push(
                    alternatives.length > 0
                        ? { source: src, target: tgt, alternatives }
                        : { source: src, target: tgt }
                );
            } else {
                const allMeanings = lookupSenses(src);
                if (allMeanings.length === 0) continue;

                const primaryTarget = allMeanings[0];
                const alternatives = collectAlternatives(allMeanings, primaryTarget);
                emittedKeys.add(srcKey);
                glossary.push(
                    alternatives.length > 0
                        ? { source: src, target: primaryTarget, alternatives }
                        : { source: src, target: primaryTarget }
                );
            }
        }
    } else if (text.trim() && exactSenseMap.size > 0) {
        const tokens = normalizeUnicodeNFC(text).match(GLOSSARY_TOKEN_REGEX) || [];
        for (const token of tokens) {
            if (glossary.length >= maxEntries) break;

            const src = token.trim();
            const srcKey = normalizeGlossaryKey(src);
            if (!src || !srcKey || emittedKeys.has(srcKey)) continue;

            const allMeanings = lookupSenses(src);
            if (allMeanings.length === 0) continue;

            const primaryTarget = allMeanings[0];
            const alternatives = collectAlternatives(allMeanings, primaryTarget);
            emittedKeys.add(srcKey);
            glossary.push(
                alternatives.length > 0
                    ? { source: src, target: primaryTarget, alternatives }
                    : { source: src, target: primaryTarget }
            );
        }
    }

    return glossary;
}

export function shouldAutoUpgradeToAi(
    text: string,
    offlineResult: TranslationResult | null | undefined
): boolean {
    if (!isAiTranslationConfigured() || !offlineResult) return false;
    const trimmed = text.trim();
    if (!trimmed) return false;

    const mode = offlineResult.mode as string;
    if (mode === 'exact' || mode === 'memory' || mode === 'empty') {
        return false;
    }

    const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
    if (wordCount >= 3) {
        return true;
    }
    if ((mode === 'partial' || mode === 'unmatched') && wordCount >= 2) {
        return true;
    }
    return false;
}

async function requestSingleAiBlock(
    endpoint: string,
    cleanText: string,
    direction: SearchDirection,
    offlineDraft?: TranslationResult | null,
    corpus?: DictionaryEntry[]
): Promise<AiTranslationResponse> {
    const cacheKey = `${direction}::${cleanText}`;
    const cached = sessionCache.get(cacheKey);
    if (cached) {
        return {
            translatedText: cached.translatedText,
            provider: cached.provider,
            fromCache: true
        };
    }

    const glossary = buildMultiSenseGlossary(cleanText, direction, offlineDraft, corpus, 100);
    const examples = selectRelevantExamples(cleanText, direction, corpus, 5);
    const lockedSentences = collectLockedSentences(direction, cleanText);

    const requestBody: Record<string, unknown> = {
        text: cleanText,
        direction,
        glossary,
        examples,
        draft: offlineDraft && offlineDraft.mode !== 'unmatched' ? offlineDraft.translatedText : ''
    };
    if (lockedSentences.length > 0) {
        requestBody.lockedSentences = lockedSentences;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS);

    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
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
        storeInSessionCache(cacheKey, { translatedText, provider });
        recordAlignedSentences(direction, cleanText, translatedText);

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

export async function requestAiTranslation(
    text: string,
    direction: SearchDirection,
    offlineDraft?: TranslationResult | null,
    corpus?: DictionaryEntry[]
): Promise<AiTranslationResponse> {
    const endpoint = (APP_CONFIG.AI_TRANSLATE_URL || '').trim();
    if (!endpoint || !isAllowedHttpsOrigin(endpoint)) {
        throw new Error('Chưa cấu hình máy chủ dịch AI.');
    }

    const cleanText = text.normalize('NFC').trim();
    if (!cleanText) {
        throw new Error('Vui lòng nhập nội dung cần dịch.');
    }

    const fullCacheKey = `${direction}::${cleanText}`;
    const fullCached = sessionCache.get(fullCacheKey);
    if (fullCached) {
        return {
            translatedText: fullCached.translatedText,
            provider: fullCached.provider,
            fromCache: true
        };
    }

    // For multi-paragraph text, translate & cache each paragraph independently so editing
    // one paragraph never re-translates or drifts already-correct untouched paragraphs.
    const rawTokens = cleanText.split(/(\r?\n+)/);
    const nonEmptyParagraphs = rawTokens.filter((part, idx) => idx % 2 === 0 && part.trim().length > 0);
    if (nonEmptyParagraphs.length >= 2) {
        let allFromCache = true;
        let lastProvider = 'ai';
        const outputParts: string[] = [];

        for (let i = 0; i < rawTokens.length; i += 1) {
            const part = rawTokens[i];
            if (i % 2 === 1) {
                outputParts.push(part);
                continue;
            }
            const trimmedPart = part.trim();
            if (!trimmedPart) continue;

            const paraDraft = corpus && corpus.length > 0 ? translateText(trimmedPart, direction, corpus) : null;
            const paraRes = await requestSingleAiBlock(endpoint, trimmedPart, direction, paraDraft, corpus);
            if (!paraRes.fromCache) allFromCache = false;
            lastProvider = paraRes.provider;
            outputParts.push(paraRes.translatedText);
        }

        const joined = outputParts.join('').normalize('NFC').trim();
        storeInSessionCache(fullCacheKey, { translatedText: joined, provider: lastProvider });
        return {
            translatedText: joined,
            provider: lastProvider,
            fromCache: allFromCache
        };
    }

    return requestSingleAiBlock(endpoint, cleanText, direction, offlineDraft, corpus);
}
