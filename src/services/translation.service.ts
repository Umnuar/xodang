import {
    normalizeUnicodeNFC,
    type DictionaryEntry,
    type SearchDirection
} from './dictionary.service';
import { getCorpusIndex } from './translation/corpus-index';
import {
    applyTrailingPunctuation,
    cleanPhraseKey,
    extractCleanTargetGlosses,
    extractCrossRefTarget,
    hasTitleCaseWords,
    isProtectedLiteralToken,
    isTitleCaseWord,
    normalizeOrthography,
    normalizeTmKey,
    preserveInitialCase,
    tokenizeInput,
    tokenizeNormalizedWords
} from './translation/normalizer';
import {
    lookupExactTm,
    searchSimilarTm,
    tryTemplateSlotSubstitution
} from './translation/tm-engine';
import {
    buildAlternativesForCandidate,
    decodeTextWithViterbi,
    lookupPhraseCandidates
} from './translation/viterbi-decoder';
import type {
    CorpusIndex,
    MatchTier,
    RagRetrievalBundle,
    TranslationMode,
    TranslationProvider,
    TranslationResult,
    TranslationSegment
} from './translation/types';

const FOLDED_MATCH_CONFIDENCE = 0.85;

export type {
    MatchTier,
    RagRetrievalBundle,
    TranslationMode,
    TranslationProvider,
    TranslationResult,
    TranslationSegment
};

export { getCorpusIndex };

/**
 * Returns ordered distinct clean glosses (primary first, statistically ranked from corpus)
 * for a single word or phrase.
 */
export function getAlternativeMeanings(
    term: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[],
    maxCount = 5
): string[] {
    if (!corpus || corpus.length === 0 || maxCount <= 0) return [];
    const cleanTerm = normalizeOrthography(term || '').trim();
    if (!cleanTerm) return [];

    const exactKey = cleanPhraseKey(cleanTerm);
    if (!exactKey) return [];

    const index = getCorpusIndex(corpus);
    const tables = direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;
    const lookup = lookupPhraseCandidates(cleanTerm, direction, index);

    const results: string[] = [];
    const seen = new Set<string>();
    const isE2V = direction === 'ethnic_to_viet';

    const pushGloss = (rawGloss: string) => {
        if (results.length >= maxCount) return;
        const clean = normalizeOrthography(rawGloss)
            .replace(/\([^)]*\)/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!clean || !/[\p{L}\p{N}]/u.test(clean)) return;
        if (isE2V && extractCrossRefTarget(clean, index.ethnicHeadwords, index.vietHeadwords)) return;
        const key = cleanPhraseKey(clean);
        if (!key || seen.has(key)) return;
        seen.add(key);
        results.push(clean);
    };

    if (lookup) {
        for (let i = 0; i < lookup.candidates.length; i += 1) {
            pushGloss(lookup.candidates[i].targetText);
        }
    }

    const directSenses = tables.senses.get(exactKey);
    if (directSenses) {
        for (let i = 0; i < directSenses.length; i += 1) {
            pushGloss(directSenses[i]);
        }
    }

    if (lookup && lookup.candidates.length > 0) {
        const primaryEntry = lookup.candidates[0].entry;
        const rawTarget = direction === 'viet_to_ethnic' ? primaryEntry.ethnic : primaryEntry.viet;
        const extraGlosses = extractCleanTargetGlosses(
            rawTarget,
            isE2V,
            index.ethnicHeadwords,
            index.vietHeadwords
        );
        for (let i = 0; i < extraGlosses.length; i += 1) {
            pushGloss(extraGlosses[i]);
        }
    }

    if (results.length === 0) {
        const induced = index.alignment.getTopTargets(direction, exactKey, maxCount);
        for (let i = 0; i < induced.length; i += 1) {
            if (induced[i].score.coocCount >= 2 && induced[i].score.bidirectional >= 0.12) {
                pushGloss(induced[i].targetToken);
            }
        }
    }

    return results;
}

/**
 * Finds the closest bilingual Translation Memory examples using fast inverted-index
 * IDF-weighted Jaccard + token Levenshtein similarity.
 */
export function findSimilarMemoryMatches(
    text: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[],
    limit = 3
): Array<{ source: string; target: string; score: number }> {
    if (!corpus || corpus.length === 0 || limit <= 0) return [];
    const index = getCorpusIndex(corpus);
    return searchSimilarTm(text, direction, index, limit, 0.35).map(({ source, target, score }) => ({
        source,
        target,
        score
    }));
}

function buildDirectTranslationResult(
    sourceText: string,
    direction: SearchDirection,
    index: CorpusIndex
): TranslationResult | null {
    const lookup = lookupPhraseCandidates(sourceText, direction, index);
    if (!lookup || lookup.candidates.length === 0) {
        // Single-word corpus-induced alignment fallback when standalone headword is absent
        const normTokens = tokenizeNormalizedWords(sourceText);
        if (normTokens.length === 1 && !isTitleCaseWord(sourceText) && !isProtectedLiteralToken(sourceText)) {
            const singleKey = cleanPhraseKey(sourceText);
            const induced = singleKey ? index.alignment.getInducedBestTarget(direction, singleKey) : null;
            if (induced && induced.targetToken !== singleKey) {
                const cased = preserveInitialCase(sourceText, induced.targetToken);
                const alts = index.alignment
                    .getTopTargets(direction, singleKey, 5)
                    .filter((t) => t.targetToken !== induced.targetToken && t.score.coocCount >= 2)
                    .map((t) => t.targetToken);
                return {
                    sourceText,
                    translatedText: cased,
                    direction,
                    mode: 'exact',
                    confidence: Math.round(Math.min(0.95, Math.max(0.7, induced.score.bidirectional + 0.35)) * 100) / 100,
                    matchedCount: 1,
                    totalCount: 1,
                    ...(alts.length > 0 ? { alternatives: alts } : {}),
                    segments: [
                        {
                            source: sourceText,
                            target: cased,
                            matched: true,
                            matchTier: 'induced',
                            ...(alts.length > 0 ? { alternatives: alts } : {})
                        }
                    ]
                };
            }
        }
        return null;
    }

    const best = lookup.candidates[0];
    // Preserve full target text on direct single-entry exact lookup when source is a single clean term
    // (unless it came from a resolved cross-reference, where targetText is already the clean primary gloss)
    const rawResolved = best.targetText;
    if (!rawResolved) return null;
    const translatedText = hasTitleCaseWords(rawResolved)
        ? preserveInitialCase(sourceText, rawResolved)
        : rawResolved;

    const alternatives = buildAlternativesForCandidate(
        sourceText,
        rawResolved,
        lookup.candidates,
        direction,
        index
    );

    return {
        sourceText,
        translatedText,
        direction,
        mode: 'exact',
        confidence: lookup.tier === 'folded' ? FOLDED_MATCH_CONFIDENCE : 1,
        matchedCount: 1,
        totalCount: 1,
        primaryEntry: best.entry,
        ...(alternatives ? { alternatives } : {}),
        segments: [
            {
                source: sourceText,
                target: translatedText,
                matched: true,
                entry: best.entry,
                pronunciation: best.entry.pronunciation,
                driveId: best.entry.driveId,
                matchTier: lookup.tier,
                ...(alternatives ? { alternatives } : {})
            }
        ]
    };
}

/**
 * Translates Vietnamese <-> Xơ Đăng text completely offline using a zero-hardcoded,
 * corpus-driven multi-tier architecture:
 *   1. Exact / Orthographic-normalized Lexical Match (statistically sense-ranked)
 *   2. Exact Translation Memory Match (from bilingual examples)
 *   3. Safe Template Slot Induction (1-2 contiguous slots aligned via IBM1)
 *   4. Global Viterbi Lattice Decoder (log-linear match + IBM1 prior + WSD context + target bigram LM)
 */
export function translateText(
    rawInput: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[]
): TranslationResult {
    const sourceText = normalizeUnicodeNFC(rawInput || '').trim();
    if (!sourceText) {
        return {
            sourceText: '',
            translatedText: '',
            direction,
            mode: 'empty',
            confidence: 0,
            matchedCount: 0,
            totalCount: 0,
            segments: []
        };
    }

    if (!corpus || corpus.length === 0) {
        const rawTokens = tokenizeInput(sourceText);
        const segments: TranslationSegment[] = [];
        let total = 0;
        for (const tok of rawTokens) {
            if (tok.kind === 'word') {
                total += 1;
                segments.push({
                    source: tok.text,
                    target: tok.text,
                    matched: false,
                    matchTier: isProtectedLiteralToken(tok.text) ? 'preserved' : 'oov'
                });
            } else if (tok.kind === 'punct') {
                segments.push({
                    source: tok.text,
                    target: tok.text,
                    matched: true,
                    isPunctuation: true
                });
            }
        }
        return {
            sourceText,
            translatedText: sourceText,
            direction,
            mode: 'unmatched',
            confidence: 0,
            matchedCount: 0,
            totalCount: total,
            segments
        };
    }

    const index = getCorpusIndex(corpus);

    // 1. Direct full-input lexical match (exact / hyphen / preglottal / dialect / denasal / folded / induced)
    const directResult = buildDirectTranslationResult(sourceText, direction, index);
    if (directResult) {
        return directResult;
    }

    // 2. Exact Translation Memory match from bilingual example pairs
    const tmHit = lookupExactTm(sourceText, direction, index);
    if (tmHit) {
        const translatedText = applyTrailingPunctuation(sourceText, tmHit.target, true);
        const folded = tmHit.sourceKey !== normalizeTmKey(sourceText);
        return {
            sourceText,
            translatedText,
            direction,
            mode: 'memory',
            confidence: folded ? FOLDED_MATCH_CONFIDENCE : 1,
            matchedCount: 1,
            totalCount: 1,
            primaryEntry: tmHit.entry,
            segments: [
                {
                    source: sourceText,
                    target: translatedText,
                    matched: true,
                    entry: tmHit.entry,
                    pronunciation: tmHit.entry.pronunciation,
                    driveId: tmHit.entry.driveId,
                    matchTier: folded ? 'folded' : 'exact'
                }
            ]
        };
    }

    // 3. Safe 1-2 Slot Template Induction over high-overlap Translation Memory sentences
    const templateHit = tryTemplateSlotSubstitution(sourceText, direction, index, (slotText) => {
        const slotLookup = lookupPhraseCandidates(slotText, direction, index);
        if (slotLookup && slotLookup.candidates.length > 0 && slotLookup.tier !== 'folded') {
            return {
                target: slotLookup.candidates[0].targetText,
                confidence: slotLookup.tier === 'exact' ? 1.0 : 0.9
            };
        }
        return null;
    });

    if (templateHit) {
        return {
            sourceText,
            translatedText: templateHit.translatedText,
            direction,
            mode: 'memory',
            confidence: templateHit.confidence,
            matchedCount: 1,
            totalCount: 1,
            primaryEntry: templateHit.matchedRecord.entry,
            segments: [
                {
                    source: sourceText,
                    target: templateHit.translatedText,
                    matched: true,
                    entry: templateHit.matchedRecord.entry,
                    pronunciation: templateHit.matchedRecord.entry.pronunciation,
                    driveId: templateHit.matchedRecord.entry.driveId,
                    matchTier: 'template'
                }
            ]
        };
    }

    // 4. Global Viterbi Lattice Decoder
    const decoded = decodeTextWithViterbi(sourceText, direction, index);
    const translatableCount = decoded.totalCount - decoded.preservedCount;
    const confidence =
        translatableCount > 0
            ? Math.round((decoded.matchedCount / translatableCount) * 100) / 100
            : 0;
    const mode: TranslationMode =
        decoded.matchedCount === 0
            ? 'unmatched'
            : decoded.matchedCount === translatableCount
              ? 'phrase'
              : 'partial';

    return {
        sourceText,
        translatedText: decoded.translatedText,
        direction,
        mode,
        confidence,
        matchedCount: decoded.matchedCount,
        totalCount: decoded.totalCount,
        segments: decoded.segments
    };
}

/**
 * Dynamic RAG retrieval bundle reusing the cached CorpusIndex for AI translation.
 * Produces corpus fingerprint, statistically ranked multi-sense glossary, top-K
 * relevant bilingual examples, and offline Viterbi segmentation — zero hardcoded terms.
 */
export function retrieveRagContext(
    text: string,
    direction: SearchDirection,
    corpus: DictionaryEntry[],
    offlineDraft?: TranslationResult | null,
    options?: { maxGlossary?: number; maxExamples?: number; maxAlternatives?: number }
): RagRetrievalBundle {
    const maxGlossary = options?.maxGlossary ?? 100;
    const maxExamples = options?.maxExamples ?? 6;
    const maxAlternatives = options?.maxAlternatives ?? 4;

    if (!corpus || corpus.length === 0) {
        return {
            corpusVersion: '0:empty',
            glossary: [],
            examples: [],
            segments: []
        };
    }

    const index = getCorpusIndex(corpus);
    const draft = offlineDraft ?? translateText(text, direction, corpus);

    const glossary: RagRetrievalBundle['glossary'] = [];
    const emittedKeys = new Set<string>();

    const emitTerm = (
        src: string,
        preferredTarget?: string,
        matchTier?: MatchTier,
        extraAlts?: string[]
    ) => {
        if (glossary.length >= maxGlossary) return;
        const cleanSrc = normalizeOrthography(src).trim();
        const srcKey = cleanPhraseKey(cleanSrc);
        if (!cleanSrc || !srcKey || emittedKeys.has(srcKey)) return;

        const lookup = lookupPhraseCandidates(cleanSrc, direction, index);
        const allRanked: string[] = [];
        const seenGloss = new Set<string>();

        const addGloss = (g: string) => {
            const cleaned = normalizeOrthography(g).trim();
            const gk = cleanPhraseKey(cleaned);
            if (!gk || seenGloss.has(gk)) return;
            seenGloss.add(gk);
            allRanked.push(cleaned);
        };

        if (preferredTarget) addGloss(preferredTarget);
        if (extraAlts) {
            for (const a of extraAlts) addGloss(a);
        }
        if (lookup) {
            for (const cand of lookup.candidates) addGloss(cand.targetText);
        }
        const rawSenses = (direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables).senses.get(
            srcKey
        );
        if (rawSenses) {
            for (const s of rawSenses) addGloss(s);
        }
        if (allRanked.length === 0) {
            const induced = index.alignment.getTopTargets(direction, srcKey, 3);
            for (const item of induced) {
                if (item.score.coocCount >= 2 && item.score.bidirectional >= 0.15) {
                    addGloss(item.targetToken);
                }
            }
        }

        if (allRanked.length === 0) return;

        const primary = allRanked[0];
        const alternatives = allRanked.slice(1, 1 + maxAlternatives);
        emittedKeys.add(srcKey);
        glossary.push({
            source: cleanSrc,
            target: primary,
            ...(alternatives.length > 0 ? { alternatives } : {}),
            ...(matchTier ? { matchTier } : {})
        });
    };

    const segmentsSummary: RagRetrievalBundle['segments'] = [];
    for (const seg of draft.segments) {
        if (seg.isPunctuation) continue;
        segmentsSummary.push({
            source: seg.source,
            target: seg.target,
            matched: seg.matched,
            ...(seg.matchTier ? { matchTier: seg.matchTier } : {})
        });

        if (seg.matched) {
            emitTerm(seg.source, seg.target, seg.matchTier, seg.alternatives);
        } else {
            emitTerm(seg.source, undefined, seg.matchTier);
            // Also check individual sub-tokens of an unmatched multi-word span
            const subTokens = tokenizeNormalizedWords(seg.source);
            if (subTokens.length > 1) {
                for (const st of subTokens) {
                    emitTerm(st);
                }
            }
        }
    }

    const examples = searchSimilarTm(text, direction, index, maxExamples, 0.12).map(
        ({ source, target, score }) => ({
            source,
            target,
            score
        })
    );

    return {
        corpusVersion: index.fingerprint,
        glossary,
        examples,
        segments: segmentsSummary
    };
}
