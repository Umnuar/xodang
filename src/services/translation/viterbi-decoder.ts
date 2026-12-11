import type { DictionaryEntry, SearchDirection } from '../dictionary.service';
import {
    cleanFoldedKey,
    cleanPhraseKey,
    foldInternalHyphens,
    hasDiacritics,
    isAllCapsAcronym,
    isProtectedLiteralToken,
    isTitleCaseWord,
    normalizeDenasalKey,
    normalizeDialectKey,
    normalizePreglottalKey,
    preserveInitialCase,
    tokenizeInput,
    tokenizeNormalizedWords
} from './normalizer';
import type {
    CorpusIndex,
    DirectionalPhraseTables,
    MatchTier,
    RawToken,
    SenseCandidate,
    TranslationSegment
} from './types';

const TOP_K_SENSES_PER_EDGE = 5;

const TIER_PER_TOKEN_SCORE: Record<MatchTier, number> = {
    exact: 6.2,
    hyphen: 5.5,
    preglottal: 5.1,
    dialect: 4.6,
    denasal: 4.1,
    folded: 3.4,
    induced: 2.8,
    template: 5.0,
    preserved: 0.0,
    oov: 0.0
};

export interface LatticeCandidateEdge {
    startWord: number;
    endWord: number; // exclusive
    sourcePhrase: string;
    targetText: string;
    targetTokens: string[];
    matched: boolean;
    tier: MatchTier;
    entry?: DictionaryEntry;
    localScore: number;
    alternatives?: string[];
}

export interface LookupTierResult {
    tier: MatchTier;
    candidates: SenseCandidate[];
}

function rankBySurfaceEvidence(
    exactKey: string,
    candidates: SenseCandidate[],
    direction: SearchDirection,
    index: CorpusIndex
): SenseCandidate[] {
    if (candidates.length <= 1 || exactKey.includes(' ')) return candidates;
    // If the surface form itself appears in corpus bilingual examples (e.g. a VOV4 spelling
    // matched via dialect/denasal tier), refine candidate ordering using its own IBM1 + Dice/PMI evidence.
    let anyDirectHit = false;
    const scored = candidates.map((cand) => {
        let surfaceBoost = 0;
        if (cand.targetTokens.length === 1) {
            const sc = index.alignment.getScore(direction, exactKey, cand.targetTokens[0]);
            if (sc && sc.coocCount >= 2) {
                anyDirectHit = true;
                surfaceBoost =
                    6.0 * sc.bidirectional +
                    3.0 * sc.forwardProb +
                    3.0 * sc.dice +
                    0.35 * sc.pmi +
                    0.6 * Math.log1p(sc.coocCount);
            }
        }
        return { cand, score: cand.basePrior * 0.15 + surfaceBoost };
    });
    if (!anyDirectHit) return candidates;
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.cand);
}

/**
 * Tiered candidate lookup enforcing strict priority:
 * exact > hyphen > preglottal > dialect > denasal > folded (ASCII-only).
 * Never lets a lower tier override an exact match over the same span.
 */
export function lookupPhraseCandidates(
    phrase: string,
    direction: SearchDirection,
    index: CorpusIndex
): LookupTierResult | null {
    const exactKey = cleanPhraseKey(phrase);
    if (!exactKey) return null;

    const tables: DirectionalPhraseTables =
        direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;

    // Tier 1: Exact normalized match (NFC + caron->breve + normalized apostrophe)
    const exactHit = tables.exact.get(exactKey);
    if (exactHit && exactHit.length > 0) {
        return { tier: 'exact', candidates: exactHit };
    }

    // Tier 2: Token-local internal hyphen folding (hyphenated <-> unhyphenated, bidirectional!)
    const hyphenKey = foldInternalHyphens(exactKey);
    if (hyphenKey) {
        const hyphenHit =
            (hyphenKey !== exactKey ? tables.exact.get(hyphenKey) : undefined) ||
            tables.hyphen.get(hyphenKey);
        if (hyphenHit && hyphenHit.length > 0) {
            return {
                tier: 'hyphen',
                candidates: rankBySurfaceEvidence(exactKey, hyphenHit, direction, index)
            };
        }
    }

    if (direction === 'ethnic_to_viet') {
        // Tier 3: Narrow preglottal equivalence (ƀ <-> 'b, leading glottal apostrophe, bidirectional!)
        const preglottalKey = normalizePreglottalKey(exactKey);
        if (preglottalKey) {
            const preHit =
                (preglottalKey !== exactKey ? tables.exact.get(preglottalKey) : undefined) ||
                tables.preglottal?.get(preglottalKey);
            if (preHit && preHit.length > 0) {
                return {
                    tier: 'preglottal',
                    candidates: rankBySurfaceEvidence(exactKey, preHit, direction, index)
                };
            }
        }

        const endsWithBreve = /[ăŏ](?:\s|$)/u.test(exactKey);
        const tryDenasal = (): LookupTierResult | null => {
            const denasalKey = normalizeDenasalKey(exactKey);
            if (!denasalKey) return null;
            const denHit =
                (denasalKey !== exactKey ? tables.exact.get(denasalKey) : undefined) ||
                tables.denasal?.get(denasalKey);
            if (denHit && denHit.length > 0) {
                return {
                    tier: 'denasal',
                    candidates: rankBySurfaceEvidence(exactKey, denHit, direction, index)
                };
            }
            return null;
        };
        const tryDialect = (): LookupTierResult | null => {
            const dialectKey = normalizeDialectKey(exactKey);
            if (!dialectKey) return null;
            const diaHit =
                tables.dialect?.get(dialectKey) ||
                (dialectKey !== exactKey ? tables.exact.get(dialectKey) : undefined);
            if (diaHit && diaHit.length > 0) {
                return {
                    tier: 'dialect',
                    candidates: rankBySurfaceEvidence(exactKey, diaHit, direction, index)
                };
            }
            return null;
        };

        // For breve-final tokens (-ă/-ŏ), check denasolaryngealisation (-ă <-> -ăng/-áng) before
        // broad tone-stripping dialect match so breve words do not collide with acute open vowels.
        if (endsWithBreve) {
            const den = tryDenasal();
            if (den) return den;
            const dia = tryDialect();
            if (dia) return dia;
        } else {
            const dia = tryDialect();
            if (dia) return dia;
            const den = tryDenasal();
            if (den) return den;
        }
    }

    // Tier 6: Accent-free ASCII fallback ONLY when the input carries zero diacritics
    if (!hasDiacritics(exactKey)) {
        if (isTitleCaseWord(phrase)) return null;
        const foldedKey = cleanFoldedKey(exactKey);
        if (foldedKey) {
            const foldHit = tables.folded.get(foldedKey);
            if (foldHit && foldHit.length > 0) {
                return { tier: 'folded', candidates: foldHit };
            }
        }
    }

    return null;
}

/**
 * Computes contextual WSD score for a candidate sense against surrounding tokens
 * in the same clause, combining the entry's own example context and corpus-wide
 * bilingual sentence co-occurrence. Applied BEFORE top-K pruning.
 */
function computeClauseContextScore(
    sourcePhrase: string,
    candidate: SenseCandidate,
    clauseNormTokens: string[],
    direction: SearchDirection,
    index: CorpusIndex
): number {
    if (clauseNormTokens.length <= 1) return 0;

    const srcTokens = tokenizeNormalizedWords(sourcePhrase);
    const srcSet = new Set(srcTokens);
    const contextTokens: string[] = [];
    for (let i = 0; i < clauseNormTokens.length; i += 1) {
        const t = clauseNormTokens[i];
        if (!srcSet.has(t)) contextTokens.push(t);
    }
    if (contextTokens.length === 0) return 0;

    let score = 0;

    // 1. Entry-level example context signature overlap (compact interleaved [tok, weight, ...])
    const sig = candidate.contextSignature;
    if (sig.length > 0) {
        let sigHits = 0;
        for (let i = 0; i < contextTokens.length; i += 1) {
            const ct = contextTokens[i];
            for (let j = 0; j < sig.length; j += 2) {
                if (sig[j] === ct) {
                    const w = sig[j + 1] as number;
                    if (w > 0) sigHits += Math.min(2, w);
                    break;
                }
            }
        }
        if (sigHits > 0) {
            score += 2.2 * Math.log1p(sigHits);
        }
    }

    // 2. Corpus-wide bilingual sentence context co-occurrence affinity
    if (srcTokens.length === 1 && candidate.targetTokens.length > 0) {
        let bestAff = 0;
        for (let j = 0; j < candidate.targetTokens.length; j += 1) {
            const aff = index.alignment.getTokenContextAffinity(
                direction,
                srcTokens[0],
                candidate.targetTokens[j],
                contextTokens
            );
            if (aff > bestAff) bestAff = aff;
        }
        if (bestAff > 0) {
            score += 2.6 * Math.min(3.0, bestAff);
        }
    }

    return score;
}

export function buildAlternativesForCandidate(
    sourcePhrase: string,
    chosenTarget: string,
    rankedCandidates: SenseCandidate[],
    direction: SearchDirection,
    index: CorpusIndex,
    maxCount = 5
): string[] | undefined {
    const excluded = new Set<string>();
    const chosenKey = cleanPhraseKey(chosenTarget);
    if (chosenKey) excluded.add(chosenKey);

    const alts: string[] = [];
    const seen = new Set<string>();

    const pushAlt = (gloss: string) => {
        if (alts.length >= maxCount) return;
        const gk = cleanPhraseKey(gloss);
        if (!gk || excluded.has(gk) || seen.has(gk)) return;
        seen.add(gk);
        alts.push(gloss);
    };

    for (let i = 0; i < rankedCandidates.length; i += 1) {
        pushAlt(rankedCandidates[i].targetText);
    }

    const tables = direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;
    const exactKey = cleanPhraseKey(sourcePhrase);
    const allSenses = tables.senses.get(exactKey);
    if (allSenses) {
        for (let i = 0; i < allSenses.length; i += 1) {
            pushAlt(allSenses[i]);
        }
    }

    return alts.length > 0 ? alts : undefined;
}

interface ProtectedRange {
    startWord: number;
    endWord: number; // exclusive
}

/**
 * Identifies protected passthrough spans (numbers, alphanumeric identifiers, ALL-CAPS acronyms,
 * and likely proper nouns inferred from title casing and dictionary coverage).
 */
function findProtectedRanges(
    words: RawToken[],
    keys: string[],
    direction: SearchDirection,
    index: CorpusIndex
): ProtectedRange[] {
    const tables = direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;
    const ranges: ProtectedRange[] = [];
    const casedWords = words.filter(({ text }) => /\p{L}/u.test(text) && !isProtectedLiteralToken(text));
    const uppercaseClause = casedWords.length > 0 &&
        casedWords.every(({ text }) => isAllCapsAcronym(text) || /^\p{Lu}$/u.test(text));
    const exactPhrases = new Set<number>();
    if (casedWords.some(({ text }) => isTitleCaseWord(text) || (!uppercaseClause && isAllCapsAcronym(text)))) {
        for (let i = 0; i < words.length; i += 1) {
            let key = keys[i];
            for (let j = i + 1; j < words.length && j - i < tables.maxWords; j += 1) {
                key += ' ' + keys[j];
                if (tables.exact.has(key)) {
                    for (let k = i; k <= j; k += 1) exactPhrases.add(k);
                }
            }
        }
    }

    let w = 0;
    while (w < words.length) {
        const text = words[w].text;
        const exactKey = keys[w];

        // Numbers & alphanumeric codes unless exact dictionary entry
        if (isProtectedLiteralToken(text) && !tables.exact.has(exactKey)) {
            ranges.push({ startWord: w, endWord: w + 1 });
            w += 1;
            continue;
        }

        // Single ALL-CAPS acronym (not an exact entry)
        if (!uppercaseClause && isAllCapsAcronym(text) && !tables.exact.has(exactKey) && !exactPhrases.has(w)) {
            ranges.push({ startWord: w, endWord: w + 1 });
            w += 1;
            continue;
        }

        if (isTitleCaseWord(text) && !exactPhrases.has(w)) {
            let end = w + 1;
            while (end < words.length && isTitleCaseWord(words[end].text) && !exactPhrases.has(end)) {
                end += 1;
            }
            const runKeys = keys.slice(w, end);
            const knownCount = runKeys.filter((key) => tables.exact.has(key)).length;
            // A known opening word can be an ordinary sentence-initial word followed by a name.
            const preserveRun = knownCount === 0 ||
                (knownCount < end - w && (w > 0 || (knownCount === 1 && !tables.exact.has(exactKey))));
            const knownSurface = tables.exact.has(exactKey) ||
                lookupPhraseCandidates(text, direction, index) ||
                index.alignment.getInducedBestTarget(direction, exactKey);
            if ((preserveRun && end - w > 1) || !knownSurface) {
                const endWord = preserveRun ? end : w + 1;
                ranges.push({ startWord: w, endWord });
                w = endWord;
                continue;
            }
        }

        w += 1;
    }

    return ranges;
}

/**
 * Decodes a single clause (contiguous sequence of words separated by spaces) using
 * an exact Viterbi Dynamic Programming lattice over all valid n-gram edges and top-K senses.
 */
function decodeClauseViterbi(
    words: RawToken[],
    direction: SearchDirection,
    index: CorpusIndex
): LatticeCandidateEdge[] {
    const L = words.length;
    if (L === 0) return [];

    const tables = direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;
    const targetLm = direction === 'viet_to_ethnic' ? index.ethnicLm : index.vietLm;
    const sourceLm = direction === 'viet_to_ethnic' ? index.vietLm : index.ethnicLm;
    const maxN = Math.min(L, Math.max(tables.maxWords, 2));

    const clauseNormTokens = words.map((w) => cleanPhraseKey(w.text));
    const asciiVietClause = direction === 'viet_to_ethnic' && !clauseNormTokens.some(hasDiacritics);
    const protectedRanges = findProtectedRanges(words, clauseNormTokens, direction, index);
    const protectedStartMap = new Map<number, ProtectedRange>();
    const protectedCovered = new Uint8Array(L);
    for (const r of protectedRanges) {
        protectedStartMap.set(r.startWord, r);
        for (let k = r.startWord; k < r.endWord; k += 1) {
            protectedCovered[k] = 1;
        }
    }

    // Build incoming lattice edges grouped by endWord (1..L)
    const edgesEndingAt: LatticeCandidateEdge[][] = Array.from({ length: L + 1 }, () => []);

    // Track best single-word edge score at each position so multi-word induced phrases can be
    // scored directly against the competing single-word composition (preventing both under-scoring
    // against high-prior singles and over-swallowing against explicit dictionary phrases).
    const bestSingleScore = new Float64Array(L).fill(-0.2);

    // Pass A: Protected spans & single-word edges (span === 1)
    for (let i = 0; i < L; i += 1) {
        const prot = protectedStartMap.get(i);
        if (prot) {
            const phrase = words
                .slice(prot.startWord, prot.endWord)
                .map((t) => t.text)
                .join(' ');
            const spanLen = prot.endWord - prot.startWord;
            edgesEndingAt[prot.endWord].push({
                startWord: prot.startWord,
                endWord: prot.endWord,
                sourcePhrase: phrase,
                targetText: phrase,
                targetTokens: tokenizeNormalizedWords(phrase),
                matched: false,
                tier: 'preserved',
                localScore: -0.05 * spanLen
            });
            continue;
        }

        if (protectedCovered[i]) continue;

        const phrase = words[i].text;
        const lookup = lookupPhraseCandidates(phrase, direction, index);
        let matchedSingle = false;

        if (lookup && lookup.candidates.length > 0) {
            matchedSingle = true;
            const folded =
                asciiVietClause && lookup.tier === 'exact' && !isTitleCaseWord(phrase)
                    ? tables.folded.get(clauseNormTokens[i])
                    : undefined;
            const exactTargets = folded && new Set(lookup.candidates.map((cand) => cand.targetKey));
            const candidates = lookup.candidates.map((cand) => ({ cand, tier: lookup.tier }));
            for (const cand of folded ?? []) {
                if (!exactTargets?.has(cand.targetKey)) candidates.push({ cand, tier: 'folded' });
            }
            const isAmbiguous = candidates.length > 1;
            const compareSpellings =
                asciiVietClause && candidates.some(({ tier }) => tier === 'folded');
            const spellingFrequency = compareSpellings
                ? Math.max(
                      ...candidates.map(({ cand }) => sourceLm.unigramCounts.get(cand.sourceKey) ?? 0)
                  )
                : 0;
            const excessScale = L - 1 <= 1 ? 0.04 : 3;
            const scoredCands = candidates.map(({ cand, tier }) => {
                const ctxScore = isAmbiguous
                    ? computeClauseContextScore(phrase, cand, clauseNormTokens, direction, index)
                    : 0;
                const totalSenseScore = cand.basePrior + ctxScore;
                const compressedSense =
                    totalSenseScore <= 8
                        ? totalSenseScore
                        : 8 + excessScale * Math.log1p((totalSenseScore - 8) / excessScale);
                const asciiSourcePrior =
                    spellingFrequency > 0
                        ? 3 *
                          Math.log(
                              ((sourceLm.unigramCounts.get(cand.sourceKey) ?? 0) + 1) /
                                  (spellingFrequency + 1)
                          )
                        : 0;
                const tierScore =
                    asciiVietClause && tier === 'folded' ? 5.85 : TIER_PER_TOKEN_SCORE[tier];
                const wordScore =
                    tierScore + Math.max(-2.5, compressedSense) * 0.42 + asciiSourcePrior;
                return { cand, tier, wordScore };
            });

            scoredCands.sort((a, b) => {
                const diff = b.wordScore - a.wordScore;
                if (Math.abs(diff) > 0.1) return diff;
                if (a.cand.isIdentity !== b.cand.isIdentity) return a.cand.isIdentity ? 1 : -1;
                if (a.cand.hasAudio !== b.cand.hasAudio) return a.cand.hasAudio ? -1 : 1;
                if (Math.abs(diff) > 1e-6) return diff;
                return a.cand.corpusOrder - b.cand.corpusOrder;
            });

            const rankedAll = scoredCands.map((s) => s.cand);
            const topK = scoredCands.slice(0, TOP_K_SENSES_PER_EDGE);
            for (let k = 0; k < topK.length; k += 1) {
                const { cand, tier, wordScore } = topK[k];
                let internalLm = 0;
                if (cand.targetTokens.length > 1) {
                    for (let t = 1; t < cand.targetTokens.length; t += 1) {
                        internalLm += targetLm.logBigram(
                            cand.targetTokens[t - 1],
                            cand.targetTokens[t]
                        );
                    }
                    internalLm = (internalLm / (cand.targetTokens.length - 1)) * 0.12;
                }

                const localScore = wordScore + internalLm;
                if (localScore > bestSingleScore[i]) bestSingleScore[i] = localScore;

                const casedTarget = preserveInitialCase(phrase, cand.targetText);
                const alts = buildAlternativesForCandidate(
                    phrase,
                    casedTarget,
                    rankedAll,
                    direction,
                    index
                );

                edgesEndingAt[i + 1].push({
                    startWord: i,
                    endWord: i + 1,
                    sourcePhrase: phrase,
                    targetText: casedTarget,
                    targetTokens: cand.targetTokens,
                    matched: true,
                    tier,
                    entry: cand.entry,
                    localScore,
                    alternatives: alts
                });
            }
        } else {
            // Tier 7: Corpus-induced single-word alignment for words appearing in bilingual
            // examples without a standalone headword entry
            const singleKey = clauseNormTokens[i];
            const induced = singleKey
                ? index.alignment.getInducedBestTarget(direction, singleKey)
                : null;
            if (induced && induced.targetToken !== singleKey) {
                const casedTarget = preserveInitialCase(phrase, induced.targetToken);
                const alts = index.alignment
                    .getTopTargets(direction, singleKey, 4)
                    .filter((t) => t.targetToken !== induced.targetToken && t.score.coocCount >= 2)
                    .map((t) => t.targetToken);

                const inducedSenseBonus =
                    (induced.score.bidirectional * 3.0 + induced.score.forwardProb * 1.5) * 0.42;
                const localScore = TIER_PER_TOKEN_SCORE.induced + inducedSenseBonus;
                if (localScore > bestSingleScore[i]) bestSingleScore[i] = localScore;

                edgesEndingAt[i + 1].push({
                    startWord: i,
                    endWord: i + 1,
                    sourcePhrase: phrase,
                    targetText: casedTarget,
                    targetTokens: [induced.targetToken],
                    matched: true,
                    tier: 'induced',
                    localScore,
                    alternatives: alts.length > 0 ? alts : undefined
                });
                matchedSingle = true;
            }
        }

        if (!matchedSingle) {
            edgesEndingAt[i + 1].push({
                startWord: i,
                endWord: i + 1,
                sourcePhrase: phrase,
                targetText: phrase,
                targetTokens: tokenizeNormalizedWords(phrase),
                matched: false,
                tier: 'oov',
                localScore: -0.2
            });
        }
    }

    // Pass B1: Explicit multi-word dictionary edges (span = 2..maxN).
    // Track best explicit 2-word local score per start position and all explicit multi-word spans
    // so Pass B2 benchmarks 3-word induced phrases cleanly and NEVER tears apart an overlapping
    // explicit multi-word dictionary phrase.
    const bestExplicit2Score = new Float64Array(L);
    bestExplicit2Score.fill(-Infinity);
    const spanStride = maxN + 1;
    const hasExplicitSpan = new Set<number>();
    const explicitMultiSpans: Array<{ start: number; end: number }> = [];

    for (let i = 0; i < L; i += 1) {
        if (protectedCovered[i]) continue;

        for (let span = 2; span <= maxN && i + span <= L; span += 1) {
            if (protectedCovered[i + span - 1]) break;

            const phrase = words
                .slice(i, i + span)
                .map((t) => t.text)
                .join(' ');

            const lookup = lookupPhraseCandidates(phrase, direction, index);
            if (!lookup || lookup.candidates.length === 0) continue;

            hasExplicitSpan.add(i * spanStride + span);
            explicitMultiSpans.push({ start: i, end: i + span });

            const folded =
                asciiVietClause && lookup.tier === 'exact' && !isTitleCaseWord(phrase)
                    ? tables.folded.get(clauseNormTokens.slice(i, i + span).join(' '))
                    : undefined;
            const exactTargets =
                folded && new Set(lookup.candidates.map((cand) => cand.targetKey));
            const candidates = lookup.candidates.map((cand) => ({ cand, tier: lookup.tier }));
            for (const cand of folded ?? []) {
                if (!exactTargets?.has(cand.targetKey)) {
                    candidates.push({ cand, tier: 'folded' });
                }
            }
            const isAmbiguous = candidates.length > 1;
            const excessScale = L - span <= 1 ? 0.04 : 3;
            const scoredCands = candidates.map(({ cand, tier }) => {
                const ctxScore = isAmbiguous
                    ? computeClauseContextScore(phrase, cand, clauseNormTokens, direction, index)
                    : 0;
                const totalSenseScore = cand.basePrior + ctxScore;
                const compressedSense =
                    totalSenseScore <= 8
                        ? totalSenseScore
                        : 8 + excessScale * Math.log1p((totalSenseScore - 8) / excessScale);
                const tierScore =
                    asciiVietClause && tier === 'folded' ? 5.85 : TIER_PER_TOKEN_SCORE[tier];
                const wordScore = tierScore + Math.max(-2.5, compressedSense) * 0.42;
                return { cand, tier, wordScore };
            });

            scoredCands.sort((a, b) => {
                const diff = b.wordScore - a.wordScore;
                if (Math.abs(diff) > 0.1) return diff;
                if (a.cand.isIdentity !== b.cand.isIdentity) return a.cand.isIdentity ? 1 : -1;
                if (a.cand.hasAudio !== b.cand.hasAudio) return a.cand.hasAudio ? -1 : 1;
                if (Math.abs(diff) > 1e-6) return diff;
                return a.cand.corpusOrder - b.cand.corpusOrder;
            });

            const rankedAll = scoredCands.map((s) => s.cand);
            const topK = scoredCands.slice(0, TOP_K_SENSES_PER_EDGE);
            for (let k = 0; k < topK.length; k += 1) {
                const { cand, tier, wordScore } = topK[k];
                let cohesionBonus = 0;
                const sourceTokens = cand.sourceKey.split(' ');
                const copiesSourceWord = sourceTokens.includes(cand.targetKey);
                const strongMatch = tier === 'exact' || asciiVietClause;
                const bonusPerJoin = strongMatch ? (copiesSourceWord ? 1.55 : 3.1) : 0.95;
                cohesionBonus = (span - 1) * bonusPerJoin;
                for (
                    let t = 1;
                    strongMatch && !copiesSourceWord && t < sourceTokens.length;
                    t += 1
                ) {
                    const count = sourceLm.getBigramCount(sourceTokens[t - 1], sourceTokens[t]);
                    cohesionBonus += 1.2 * Math.log1p(count);
                }
                let internalLm = 0;
                if (cand.targetTokens.length > 1) {
                    for (let t = 1; t < cand.targetTokens.length; t += 1) {
                        internalLm += targetLm.logBigram(
                            cand.targetTokens[t - 1],
                            cand.targetTokens[t]
                        );
                    }
                    internalLm = (internalLm / (cand.targetTokens.length - 1)) * 0.12;
                }

                const localScore = span * wordScore + cohesionBonus + internalLm;
                if (span === 2 && localScore > bestExplicit2Score[i]) {
                    bestExplicit2Score[i] = localScore;
                }

                const casedTarget = preserveInitialCase(phrase, cand.targetText);
                const alts = buildAlternativesForCandidate(
                    phrase,
                    casedTarget,
                    rankedAll,
                    direction,
                    index
                );

                edgesEndingAt[i + span].push({
                    startWord: i,
                    endWord: i + span,
                    sourcePhrase: phrase,
                    targetText: casedTarget,
                    targetTokens: cand.targetTokens,
                    matched: true,
                    tier,
                    entry: cand.entry,
                    localScore,
                    alternatives: alts
                });
            }
        }
    }

    // Pass B2: Decoder-only statistically induced 2..3-word bilingual phrases (symmetrized IBM1).
    // Only admitted for spans without an explicit dictionary phrase AND not partially crossing or
    // nested inside any explicit multi-word dictionary entry (strict containment such as a 3-word
    // induced phrase wrapping a 2-word explicit phrase remains permitted and is benchmarked via
    // compBase against the wrapped explicit composition).
    if (tables.inducedPhrases.size > 0) {
        const maxInducedSpan = Math.min(3, maxN);
        for (let i = 0; i < L; i += 1) {
            if (protectedCovered[i]) continue;
            for (let span = 2; span <= maxInducedSpan && i + span <= L; span += 1) {
                if (protectedCovered[i + span - 1]) break;
                if (hasExplicitSpan.has(i * spanStride + span)) continue;

                const end = i + span;
                let crossesExplicit = false;
                for (let eIdx = 0; eIdx < explicitMultiSpans.length; eIdx += 1) {
                    const ex = explicitMultiSpans[eIdx];
                    if (i < ex.end && ex.start < end && !(i <= ex.start && ex.end <= end)) {
                        crossesExplicit = true;
                        break;
                    }
                }
                if (crossesExplicit) continue;

                const phraseKey = clauseNormTokens.slice(i, i + span).join(' ');
                const inducedList = tables.inducedPhrases.get(phraseKey);
                if (!inducedList || inducedList.length === 0) continue;

                let compBase = 0;
                for (let k = i; k < i + span; k += 1) {
                    compBase += bestSingleScore[k];
                }
                if (span === 3) {
                    const leftSub = bestExplicit2Score[i] + bestSingleScore[i + 2];
                    const rightSub = bestSingleScore[i] + bestExplicit2Score[i + 1];
                    if (leftSub > compBase) compBase = leftSub;
                    if (rightSub > compBase) compBase = rightSub;
                }

                const phrase = words
                    .slice(i, i + span)
                    .map((t) => t.text)
                    .join(' ');

                for (let idxInd = 0; idxInd < inducedList.length; idxInd += 1) {
                    const ind = inducedList[idxInd];
                    let internalLm = 0;
                    if (ind.targetTokens.length > 1) {
                        for (let t = 1; t < ind.targetTokens.length; t += 1) {
                            internalLm += targetLm.logBigram(
                                ind.targetTokens[t - 1],
                                ind.targetTokens[t]
                            );
                        }
                        internalLm = (internalLm / (ind.targetTokens.length - 1)) * 0.12;
                    }

                    // Bounded corpus-evidence margin (strictly independent of NULL count so
                    // Viterbi is never incentivized to drop extra words!)
                    const evidenceMargin = Math.min(
                        2.6,
                        0.6 +
                            1.1 * Math.max(0, ind.extractionRate - 0.5) +
                            0.4 * Math.min(3, Math.log1p(ind.count)) +
                            0.65 * ind.coreLexScore
                    );
                    const localScore = compBase + evidenceMargin + internalLm;
                    const casedTarget = preserveInitialCase(phrase, ind.targetPhrase);
                    const alts = inducedList
                        .filter((other) => other.targetPhrase !== ind.targetPhrase)
                        .map((other) => preserveInitialCase(phrase, other.targetPhrase));

                    edgesEndingAt[i + span].push({
                        startWord: i,
                        endWord: i + span,
                        sourcePhrase: phrase,
                        targetText: casedTarget,
                        targetTokens: ind.targetTokens,
                        matched: true,
                        tier: 'induced',
                        localScore,
                        alternatives: alts.length > 0 ? alts : undefined
                    });
                }
            }
        }
    }

    // Viterbi DP tracking (wordPosition, lastTargetToken) -> { score, backPtr }
    interface DpState {
        score: number;
        edge: LatticeCandidateEdge | null;
        prevState: DpState | null;
        lastTargetToken: string | null;
    }

    const dpLayers: Array<Map<string, DpState>> = Array.from({ length: L + 1 }, () => new Map());
    dpLayers[0].set('^', {
        score: 0,
        edge: null,
        prevState: null,
        lastTargetToken: null
    });

    const LM_TRANSITION_WEIGHT = 0.24;
    const BEAM_WIDTH = 16;

    for (let pos = 1; pos <= L; pos += 1) {
        const incoming = edgesEndingAt[pos];
        const nextLayer = dpLayers[pos];

        for (let eIdx = 0; eIdx < incoming.length; eIdx += 1) {
            const edge = incoming[eIdx];
            const prevLayer = dpLayers[edge.startWord];
            if (prevLayer.size === 0) continue;

            const firstTgt = edge.targetTokens.length > 0 ? edge.targetTokens[0] : null;
            const lastTgt =
                edge.targetTokens.length > 0
                    ? edge.targetTokens[edge.targetTokens.length - 1]
                    : null;

            for (const prevState of prevLayer.values()) {
                let lmDelta = 0;
                if (firstTgt && edge.matched) {
                    lmDelta = targetLm.logBigram(prevState.lastTargetToken, firstTgt) * LM_TRANSITION_WEIGHT;
                }

                const nextLast = lastTgt ?? prevState.lastTargetToken;
                const stateKey = nextLast ?? '^';
                const candidateScore = prevState.score + edge.localScore + lmDelta;

                const existing = nextLayer.get(stateKey);
                if (!existing || candidateScore > existing.score) {
                    nextLayer.set(stateKey, {
                        score: candidateScore,
                        edge,
                        prevState,
                        lastTargetToken: nextLast
                    });
                }
            }
        }

        // Beam prune if layer exceeds BEAM_WIDTH to guarantee O(L) worst-case runtime
        if (nextLayer.size > BEAM_WIDTH) {
            const sorted = [...nextLayer.entries()].sort((a, b) => b[1].score - a[1].score);
            nextLayer.clear();
            for (let b = 0; b < BEAM_WIDTH; b += 1) {
                nextLayer.set(sorted[b][0], sorted[b][1]);
            }
        }
    }

    // Backtrack best terminal state
    let bestFinal: DpState | null = null;
    for (const st of dpLayers[L].values()) {
        if (!bestFinal || st.score > bestFinal.score) {
            bestFinal = st;
        }
    }

    const chosen: LatticeCandidateEdge[] = [];
    let cur = bestFinal;
    while (cur && cur.edge) {
        chosen.push(cur.edge);
        cur = cur.prevState;
    }
    chosen.reverse();
    return chosen;
}

export interface DecodedTextOutput {
    translatedText: string;
    segments: TranslationSegment[];
    matchedCount: number;
    preservedCount: number;
    totalCount: number;
}

/**
 * Decodes full text across punctuation, newlines, and clauses using the Viterbi Lattice Decoder.
 */
export function decodeTextWithViterbi(
    sourceText: string,
    direction: SearchDirection,
    index: CorpusIndex
): DecodedTextOutput {
    const tokens = tokenizeInput(sourceText);
    const segments: TranslationSegment[] = [];
    const outputParts: string[] = [];
    let matchedCount = 0;
    let preservedCount = 0;
    let totalCount = 0;

    let i = 0;
    while (i < tokens.length) {
        const tok = tokens[i];
        if (tok.kind !== 'word') {
            outputParts.push(tok.text);
            if (tok.kind === 'punct') {
                segments.push({
                    source: tok.text,
                    target: tok.text,
                    matched: true,
                    isPunctuation: true
                });
            }
            i += 1;
            continue;
        }

        // Gather full clause of contiguous words separated by single inline spaces
        const clauseWords: RawToken[] = [tok];
        const clauseSpaces: string[] = [];
        let scan = i;
        while (
            scan + 2 < tokens.length &&
            tokens[scan + 1].kind === 'space' &&
            !/[\r\n]/.test(tokens[scan + 1].text) &&
            tokens[scan + 2].kind === 'word'
        ) {
            clauseSpaces.push(tokens[scan + 1].text);
            clauseWords.push(tokens[scan + 2]);
            scan += 2;
        }

        const edges = decodeClauseViterbi(clauseWords, direction, index);
        for (let eIdx = 0; eIdx < edges.length; eIdx += 1) {
            const edge = edges[eIdx];
            const spanWords = edge.endWord - edge.startWord;
            outputParts.push(edge.targetText);

            if (eIdx < edges.length - 1) {
                const spaceAfter = clauseSpaces[edge.endWord - 1] || ' ';
                outputParts.push(spaceAfter);
            }

            segments.push({
                source: edge.sourcePhrase,
                target: edge.targetText,
                matched: edge.matched,
                entry: edge.entry,
                pronunciation: edge.entry?.pronunciation,
                driveId: edge.entry?.driveId,
                matchTier: edge.tier,
                ...(edge.alternatives ? { alternatives: edge.alternatives } : {})
            });

            totalCount += spanWords;
            if (edge.matched) {
                matchedCount += spanWords;
            } else if (edge.tier === 'preserved') {
                preservedCount += spanWords;
            }
        }

        i = scan + 1;
    }

    const translatedText = outputParts.join('').replace(/[ \t]{2,}/g, ' ').trim();
    return {
        translatedText,
        segments,
        matchedCount,
        preservedCount,
        totalCount
    };
}
