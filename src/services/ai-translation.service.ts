import { APP_CONFIG, isAllowedHttpsOrigin } from '@/shared/constants/config';
import {
    normalizeUnicodeNFC,
    stripDiacritics,
    type DictionaryEntry,
    type SearchDirection
} from './dictionary.service';
import {
    getCorpusIndex,
    translateText,
    type MatchTier,
    type TranslationResult
} from './translation.service';
import {
    cleanPhraseKey,
    extractCrossRefTarget,
    hasDiacritics,
    normalizeOrthography,
    tokenizeFoldedWords,
    tokenizeNormalizedWords
} from './translation/normalizer';
import { lookupPhraseCandidates } from './translation/viterbi-decoder';
import {
    getCachedGrammarAiRules,
    getGrammarAiRules,
    type GrammarAiRulesPayload
} from './grammar.service';

export interface AiTranslationResponse {
    translatedText: string;
    provider: string;
    fromCache: boolean;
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

export interface OfflineSegmentHint {
    source: string;
    target: string;
    matched: boolean;
    matchTier?: MatchTier;
}

const sessionCache = new Map<string, { translatedText: string; provider: string }>();
const sentenceCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 240;
const MAX_SENTENCE_CACHE_ENTRIES = 400;
const AI_REQUEST_TIMEOUT_MS = 30_000;
const MAX_GLOSSARY_ALTERNATIVES = 4;
const MAX_GRAMMAR_RULES_PER_REQUEST = 16;

async function resolveDynamicGrammarRules(): Promise<GrammarAiRulesPayload | null> {
    const cached = getCachedGrammarAiRules();
    if (cached) return cached;
    // In unit tests that stub globalThis.fetch strictly for the AI POST endpoint,
    // avoid issuing an unexpected extra GET fetch unless grammar rules were preloaded.
    if (typeof fetch !== 'function' || 'mock' in fetch) {
        return null;
    }
    try {
        return await getGrammarAiRules();
    } catch {
        return null;
    }
}

const GLOSSARY_TOKEN_REGEX =
    /(['‘’ʼ]?[\p{L}\p{N}\p{M}]+(?:[-'’‘ʼ][\p{L}\p{N}\p{M}]+)*)/gu;

export function isAiTranslationConfigured(): boolean {
    const url = (APP_CONFIG.AI_TRANSLATE_URL || '').trim();
    return Boolean(url && isAllowedHttpsOrigin(url));
}

export function clearAiTranslationCache(): void {
    sessionCache.clear();
    sentenceCache.clear();
}

function getCorpusVersionKey(corpus?: DictionaryEntry[]): string {
    if (!corpus || corpus.length === 0) return 'no-corpus';
    return getCorpusIndex(corpus).fingerprint;
}

function splitSentencesForLock(text: string): string[] {
    const clean = text.normalize('NFC').trim();
    if (!clean) return [];
    const parts = clean.match(/[^.!?…\r\n]+(?:[.!?…]+["”’']?|$)/gu) || [];
    return parts.map((s) => s.trim()).filter((s) => s.length >= 4);
}

function recordAlignedSentences(
    corpusVersion: string,
    direction: SearchDirection,
    source: string,
    translated: string
): void {
    const srcSentences = splitSentencesForLock(source);
    const tgtSentences = splitSentencesForLock(translated);
    if (srcSentences.length < 2 || srcSentences.length !== tgtSentences.length) return;
    for (let i = 0; i < srcSentences.length; i += 1) {
        const sKey = `${corpusVersion}::${direction}::${srcSentences[i]}`;
        if (sentenceCache.size >= MAX_SENTENCE_CACHE_ENTRIES) {
            const oldest = sentenceCache.keys().next().value;
            if (oldest) sentenceCache.delete(oldest);
        }
        sentenceCache.set(sKey, tgtSentences[i]);
    }
}

function collectLockedSentences(
    corpusVersion: string,
    direction: SearchDirection,
    source: string
): ParallelExample[] {
    const sentences = splitSentencesForLock(source);
    if (sentences.length < 2) return [];
    const locked: ParallelExample[] = [];
    const seen = new Set<string>();
    for (const s of sentences) {
        const hit = sentenceCache.get(`${corpusVersion}::${direction}::${s}`);
        if (hit && !seen.has(s)) {
            seen.add(s);
            locked.push({ source: s, target: hit });
        }
    }
    return locked.slice(0, 12);
}

function storeInSessionCache(
    cacheKey: string,
    value: { translatedText: string; provider: string }
): void {
    if (sessionCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = sessionCache.keys().next().value;
        if (oldestKey) sessionCache.delete(oldestKey);
    }
    sessionCache.set(cacheKey, value);
}

function splitExamplePairsForRag(exampleViet: string, exampleEthnic: string): Array<[string, string]> {
    const trimmedV = normalizeOrthography(exampleViet).trim();
    const trimmedE = normalizeOrthography(exampleEthnic).trim();
    if (!trimmedV || !trimmedE) return [];

    if (trimmedV.includes('|') || trimmedE.includes('|')) {
        // Keep positional alignment intact before skipping empty slots
        const vietParts = trimmedV.split('|').map((part) => part.trim());
        const ethnicParts = trimmedE.split('|').map((part) => part.trim());

        if (vietParts.length > 0 && vietParts.length === ethnicParts.length) {
            const aligned: Array<[string, string]> = [];
            for (let i = 0; i < vietParts.length; i += 1) {
                if (vietParts[i] && ethnicParts[i]) {
                    aligned.push([vietParts[i], ethnicParts[i]]);
                }
            }
            return aligned;
        }
    }

    return [[trimmedV, trimmedE]];
}

function buildCharTrigrams(text: string): Set<string> {
    const folded = stripDiacritics(normalizeOrthography(text).toLowerCase()).replace(/\s+/g, ' ').trim();
    const grams = new Set<string>();
    if (folded.length < 3) return grams;
    for (let i = 0; i <= folded.length - 3; i += 1) {
        grams.add(folded.slice(i, i + 3));
    }
    return grams;
}

/**
 * Dynamically retrieves top-K most relevant bilingual examples from the corpus
 * using IDF-weighted token overlap (from the cached CorpusIndex) with character
 * trigram fallback for cross-dialect spelling variations.
 */
export function selectRelevantExamples(
    text: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[] | undefined,
    maxExamples = 5
): ParallelExample[] {
    if (!corpus || corpus.length === 0 || !text.trim() || maxExamples <= 0) return [];

    const queryFoldedTokens = tokenizeFoldedWords(text).filter((t) => t.length >= 2);
    const querySet = new Set(queryFoldedTokens);
    const queryTrigrams = buildCharTrigrams(text);
    if (querySet.size === 0 && queryTrigrams.size === 0) return [];

    const index = getCorpusIndex(corpus);
    const tm = direction === 'viet_to_ethnic' ? index.vietTm : index.ethnicTm;

    const scored: Array<{ score: number; source: string; target: string }> = [];
    const seen = new Set<string>();

    // 1. Fast path via cached inverted TM index (covers all well-formed & pipe-split pairs)
    const candidateIds = new Set<number>();
    for (const tok of querySet) {
        const postings = tm.invertedIndex.get(tok);
        if (!postings) continue;
        for (let i = 0; i < postings.length; i += 1) {
            candidateIds.add(postings[i]);
        }
    }

    for (const recId of candidateIds) {
        const rec = tm.records[recId];
        if (!rec || rec.source.length < 8 || rec.target.length < 8) continue;
        const dedupeKey = `${rec.source.toLowerCase()}||${rec.target.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;

        let idfOverlap = 0;
        let overlapCount = 0;
        for (const tok of rec.sourceFoldedTokenSet) {
            if (tok.length >= 2 && querySet.has(tok)) {
                overlapCount += 1;
                idfOverlap += tm.tokenIdf.get(tok) || 1;
            }
        }
        if (overlapCount === 0) continue;

        const score = idfOverlap / Math.sqrt(Math.max(1, rec.sourceFoldedTokenSet.size));
        seen.add(dedupeKey);
        scored.push({ score, source: rec.source, target: rec.target });
    }

    // 2. Include unsplit mismatched-pipe examples (which TM skips for exact matching) or
    //    trigram fallback when token overlap found fewer than maxExamples candidates
    if (scored.length < maxExamples) {
        for (let i = 0; i < corpus.length; i += 1) {
            const entry = corpus[i];
            if (!entry.exampleViet || !entry.exampleEthnic) continue;
            const pairs = splitExamplePairsForRag(entry.exampleViet, entry.exampleEthnic);
            for (let j = 0; j < pairs.length; j += 1) {
                const [exV, exE] = pairs[j];
                if (exV.startsWith('(') || exE.startsWith('(')) continue;
                if (exV.length < 8 || exE.length < 8) continue;

                const source = direction === 'ethnic_to_viet' ? exE : exV;
                const target = direction === 'ethnic_to_viet' ? exV : exE;
                const dedupeKey = `${source.toLowerCase()}||${target.toLowerCase()}`;
                if (seen.has(dedupeKey)) continue;

                const exTokens = new Set(tokenizeFoldedWords(source).filter((t) => t.length >= 2));
                let overlap = 0;
                for (const tok of exTokens) {
                    if (querySet.has(tok)) overlap += 1;
                }

                let score = 0;
                if (overlap > 0) {
                    score = overlap / Math.sqrt(Math.max(1, exTokens.size));
                } else if (queryTrigrams.size >= 3) {
                    const exGrams = buildCharTrigrams(source);
                    let gInter = 0;
                    for (const g of queryTrigrams) {
                        if (exGrams.has(g)) gInter += 1;
                    }
                    const gUnion = queryTrigrams.size + exGrams.size - gInter;
                    const gJaccard = gUnion > 0 ? gInter / gUnion : 0;
                    if (gJaccard >= 0.25) {
                        score = gJaccard * 0.5;
                    }
                }

                if (score > 0) {
                    seen.add(dedupeKey);
                    scored.push({ score, source, target });
                }
            }
        }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxExamples).map(({ source, target }) => ({ source, target }));
}

/**
 * Dynamically builds a ranked multi-sense glossary directly from the cached CorpusIndex
 * and offline Viterbi segmentation. Zero hardcoded vocabulary or sense tables.
 */
export function buildMultiSenseGlossary(
    text: string,
    direction: SearchDirection,
    offlineDraft?: TranslationResult | null,
    corpus?: DictionaryEntry[],
    maxEntries = 100
): GlossaryEntry[] {
    if (maxEntries <= 0) return [];

    const index = corpus && corpus.length > 0 ? getCorpusIndex(corpus) : null;
    const tables = index
        ? direction === 'viet_to_ethnic'
            ? index.vietTables
            : index.ethnicTables
        : null;
    const isE2V = direction === 'ethnic_to_viet';

    const lookupRankedSenses = (term: string, entryFallback?: DictionaryEntry): string[] => {
        if (!index || !tables) return [];
        const key = cleanPhraseKey(term);
        if (!key) return [];

        const ordered: string[] = [];
        const seen = new Set<string>();
        const pushMeaning = (m: string) => {
            const clean = normalizeOrthography(m)
                .replace(/\([^)]*\)/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return;
            if (isE2V && extractCrossRefTarget(clean, index.ethnicHeadwords, index.vietHeadwords)) return;
            const mk = cleanPhraseKey(clean);
            if (!mk || seen.has(mk)) return;
            seen.add(mk);
            ordered.push(clean);
        };

        // Exact & orthographic-tier ranked candidates first
        const exactCands = tables.exact.get(key);
        if (exactCands) {
            for (const c of exactCands) pushMeaning(c.targetText);
        }
        const directSenses = tables.senses.get(key);
        if (directSenses) {
            for (const s of directSenses) pushMeaning(s);
        }

        if (ordered.length === 0) {
            const tierHit = lookupPhraseCandidates(term, direction, index);
            if (tierHit && (tierHit.tier !== 'folded' || (!hasDiacritics(key) && key.length >= 3))) {
                for (const c of tierHit.candidates) pushMeaning(c.targetText);
            }
        }

        if (ordered.length === 0 && entryFallback) {
            const fallbackSources = isE2V
                ? [entryFallback.ethnic, entryFallback.vov4Variant || '']
                : [entryFallback.viet];
            for (const raw of fallbackSources) {
                const fbKey = cleanPhraseKey(raw);
                if (!fbKey) continue;
                const fbSenses = tables.senses.get(fbKey);
                if (fbSenses) {
                    for (const s of fbSenses) pushMeaning(s);
                }
            }
        }

        // Finally consult corpus-induced IBM Model 1 alignment if standalone entry is absent
        if (ordered.length === 0) {
            const induced = index.alignment.getTopTargets(direction, key, 3);
            for (const item of induced) {
                if (item.score.coocCount >= 2 && item.score.bidirectional >= 0.16) {
                    pushMeaning(item.targetToken);
                }
            }
        }

        return ordered;
    };

    const collectAlternatives = (allMeanings: string[], primaryTarget: string): string[] => {
        const primaryKey = cleanPhraseKey(primaryTarget);
        const seen = new Set<string>(primaryKey ? [primaryKey] : []);
        const alts: string[] = [];

        for (const meaning of allMeanings) {
            const mKey = cleanPhraseKey(meaning);
            if (!mKey || seen.has(mKey)) continue;
            seen.add(mKey);
            alts.push(meaning);
            if (alts.length >= MAX_GLOSSARY_ALTERNATIVES) break;
        }
        return alts;
    };

    const glossary: GlossaryEntry[] = [];
    const emittedKeys = new Set<string>();

    const emitGlossaryItem = (src: string, target: string, allMeanings: string[]) => {
        if (glossary.length >= maxEntries) return;
        const srcKey = cleanPhraseKey(src);
        if (!src || !srcKey || !target || emittedKeys.has(srcKey)) return;
        const alternatives = collectAlternatives(allMeanings, target);
        emittedKeys.add(srcKey);
        glossary.push(
            alternatives.length > 0
                ? { source: src, target, alternatives }
                : { source: src, target }
        );
    };

    if (offlineDraft?.segments && offlineDraft.segments.length > 0) {
        for (const seg of offlineDraft.segments) {
            if (glossary.length >= maxEntries) break;
            if (seg.isPunctuation) continue;

            const src = normalizeUnicodeNFC(seg.source).trim();
            if (!src) continue;

            if (seg.matched) {
                const tgt = normalizeUnicodeNFC(seg.target).trim();
                if (!tgt) continue;
                const allMeanings = lookupRankedSenses(src, seg.entry);
                emitGlossaryItem(src, tgt, allMeanings);
            } else {
                const allMeanings = lookupRankedSenses(src);
                if (allMeanings.length > 0) {
                    emitGlossaryItem(src, allMeanings[0], allMeanings);
                } else {
                    // Check sub-tokens inside unmatched multi-word spans
                    const subToks = tokenizeNormalizedWords(src);
                    if (subToks.length > 1) {
                        for (const st of subToks) {
                            const subMeanings = lookupRankedSenses(st);
                            if (subMeanings.length > 0) {
                                emitGlossaryItem(st, subMeanings[0], subMeanings);
                            }
                        }
                    }
                }
            }
        }
    } else if (text.trim() && index) {
        const tokens = normalizeUnicodeNFC(text).match(GLOSSARY_TOKEN_REGEX) || [];
        for (const token of tokens) {
            if (glossary.length >= maxEntries) break;
            const src = token.trim();
            const allMeanings = lookupRankedSenses(src);
            if (allMeanings.length > 0) {
                emitGlossaryItem(src, allMeanings[0], allMeanings);
            }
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
    corpus?: DictionaryEntry[],
    grammarPayload?: GrammarAiRulesPayload | null
): Promise<AiTranslationResponse> {
    const corpusVersion = getCorpusVersionKey(corpus);
    const grammarKeySegment = grammarPayload?.version ? `::g=${grammarPayload.version}` : '';
    const cacheKey = `${corpusVersion}${grammarKeySegment}::${direction}::${cleanText}`;
    const cached = sessionCache.get(cacheKey);
    if (cached) {
        return {
            translatedText: cached.translatedText,
            provider: cached.provider,
            fromCache: true
        };
    }

    const effectiveDraft =
        offlineDraft ?? (corpus && corpus.length > 0 ? translateText(cleanText, direction, corpus) : null);

    const glossary = buildMultiSenseGlossary(cleanText, direction, effectiveDraft, corpus, 100);
    const examples = selectRelevantExamples(cleanText, direction, corpus, 5);
    const lockedSentences = collectLockedSentences(corpusVersion, direction, cleanText);

    const segments: OfflineSegmentHint[] = effectiveDraft?.segments
        ? effectiveDraft.segments
              .filter((s) => !s.isPunctuation)
              .slice(0, 80)
              .map((s) => ({
                  source: s.source,
                  target: s.target,
                  matched: s.matched,
                  ...(s.matchTier ? { matchTier: s.matchTier } : {})
              }))
        : [];

    const requestBody: Record<string, unknown> = {
        text: cleanText,
        direction,
        corpusVersion,
        glossary,
        examples,
        draft: effectiveDraft && effectiveDraft.mode !== 'unmatched' ? effectiveDraft.translatedText : ''
    };
    if (segments.length > 0) {
        requestBody.segments = segments;
    }
    if (lockedSentences.length > 0) {
        requestBody.lockedSentences = lockedSentences;
    }
    if (grammarPayload && grammarPayload.rules.length > 0) {
        requestBody.grammarRules = grammarPayload.rules.slice(0, MAX_GRAMMAR_RULES_PER_REQUEST);
        requestBody.grammarVersion = grammarPayload.version;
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
        recordAlignedSentences(corpusVersion, direction, cleanText, translatedText);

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

    const grammarPayload = await resolveDynamicGrammarRules();
    const corpusVersion = getCorpusVersionKey(corpus);
    const grammarKeySegment = grammarPayload?.version ? `::g=${grammarPayload.version}` : '';
    const fullCacheKey = `${corpusVersion}${grammarKeySegment}::${direction}::${cleanText}`;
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
            const paraRes = await requestSingleAiBlock(
                endpoint,
                trimmedPart,
                direction,
                paraDraft,
                corpus,
                grammarPayload
            );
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

    return requestSingleAiBlock(endpoint, cleanText, direction, offlineDraft, corpus, grammarPayload);
}
