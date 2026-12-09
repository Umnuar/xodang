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

    // Tier 2: Token-local internal hyphen folding (e.g. pơ-tă <-> pơtă, bidirectional!)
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
                (dialectKey !== exactKey ? tables.exact.get(dialectKey) : undefined) ||
                tables.dialect?.get(dialectKey);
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

    // 1. Entry-level example context signature overlap
    if (candidate.contextSignature.size > 0) {
        let sigHits = 0;
        for (let i = 0; i < contextTokens.length; i += 1) {
            const w = candidate.contextSignature.get(contextTokens[i]);
            if (w) sigHits += Math.min(2, w);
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
 * and multi-word TitleCase proper noun runs that are not exact dictionary entries).
 */
function findProtectedRanges(
    words: RawToken[],
    direction: SearchDirection,
    index: CorpusIndex
): ProtectedRange[] {
    const tables = direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;
    const ranges: ProtectedRange[] = [];

    let w = 0;
    while (w < words.length) {
        const text = words[w].text;
        const exactKey = cleanPhraseKey(text);

        // Numbers & alphanumeric codes unless exact dictionary entry
        if (isProtectedLiteralToken(text) && !tables.exact.has(exactKey)) {
            ranges.push({ startWord: w, endWord: w + 1 });
            w += 1;
            continue;
        }

        // Single ALL-CAPS acronym (not an exact entry)
        if (isAllCapsAcronym(text) && !tables.exact.has(exactKey)) {
            ranges.push({ startWord: w, endWord: w + 1 });
            w += 1;
            continue;
        }

        // Multi-word TitleCase proper noun runs that are not exact dictionary entries
        if (isTitleCaseWord(text)) {
            let end = w + 1;
            while (end < words.length && isTitleCaseWord(words[end].text)) {
                end += 1;
            }
            if (end - w >= 2) {
                const phrase = words
                    .slice(w, end)
                    .map((t) => t.text)
                    .join(' ');
                const phraseKey = cleanPhraseKey(phrase);
                const exactPhraseExists = Boolean(lookupPhraseCandidates(phrase, direction, index));
                const allExactEthnicWords =
                    direction === 'ethnic_to_viet' &&
                    words.slice(w, end).every((t) => {
                        const wk = cleanPhraseKey(t.text);
                        return Boolean(wk && tables.exact.has(wk));
                    });

                if (!exactPhraseExists && !allExactEthnicWords && !tables.exact.has(phraseKey)) {
                    ranges.push({ startWord: w, endWord: end });
                    w = end;
                    continue;
                }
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
    const maxN = Math.min(L, Math.max(tables.maxWords, 2));

    const clauseNormTokens = words.map((w) => cleanPhraseKey(w.text));
    const protectedRanges = findProtectedRanges(words, direction, index);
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

    for (let i = 0; i < L; i += 1) {
        // If i starts a protected span, emit ONLY the protected passthrough edge for that span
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
                tier: 'oov',
                localScore: -0.05 * spanLen
            });
            continue;
        }

        if (protectedCovered[i]) continue;

        let anySpanMatchedAtI = false;

        for (let span = 1; span <= maxN && i + span <= L; span += 1) {
            // Do not allow an edge to cross into a protected span
            if (protectedCovered[i + span - 1]) break;

            const phrase = words
                .slice(i, i + span)
                .map((t) => t.text)
                .join(' ');

            const lookup = lookupPhraseCandidates(phrase, direction, index);
            if (lookup && lookup.candidates.length > 0) {
                anySpanMatchedAtI = true;
                const isAmbiguous = lookup.candidates.length > 1;
                // Compute context-aware scores BEFORE top-K pruning for ambiguous spans so
                // contextual homonym senses can overtake the unconditioned default prior!
                const scoredCands = lookup.candidates.map((cand) => {
                    const ctxScore = isAmbiguous
                        ? computeClauseContextScore(phrase, cand, clauseNormTokens, direction, index)
                        : 0;
                    const totalSenseScore = cand.basePrior + ctxScore;
                    return { cand, totalSenseScore };
                });

                scoredCands.sort((a, b) => {
                    const diff = b.totalSenseScore - a.totalSenseScore;
                    if (Math.abs(diff) > 0.25) return diff;
                    if (a.cand.isIdentity !== b.cand.isIdentity) return a.cand.isIdentity ? 1 : -1;
                    if (a.cand.hasAudio !== b.cand.hasAudio) return a.cand.hasAudio ? -1 : 1;
                    if (Math.abs(diff) > 1e-6) return diff;
                    return a.cand.corpusOrder - b.cand.corpusOrder;
                });

                const rankedAll = scoredCands.map((s) => s.cand);
                const topK = scoredCands.slice(0, TOP_K_SENSES_PER_EDGE);
                const tierScore = TIER_PER_TOKEN_SCORE[lookup.tier];

                // Multi-word cohesion bonus rewards genuine dictionary phrases proportionally
                // to span length without letting weak folded matches swallow strong exact tokens.
                const cohesionBonus =
                    span > 1 ? (span - 1) * (lookup.tier === 'exact' ? 1.55 : 0.95) : 0;

                for (let k = 0; k < topK.length; k += 1) {
                    const { cand, totalSenseScore } = topK[k];
                    // Normalize sense prior softly onto per-source-token scale
                    const normalizedSense = Math.max(-2.5, Math.min(8.0, totalSenseScore)) * 0.42;
                    // Internal target fluency (length-normalized log unigram + internal bigrams)
                    let internalLm = 0;
                    if (cand.targetTokens.length > 1) {
                        for (let t = 1; t < cand.targetTokens.length; t += 1) {
                            internalLm += targetLm.logBigram(cand.targetTokens[t - 1], cand.targetTokens[t]);
                        }
                        internalLm = (internalLm / (cand.targetTokens.length - 1)) * 0.12;
                    }

                    const localScore =
                        span * (tierScore + normalizedSense) + cohesionBonus + internalLm;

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
                        tier: lookup.tier,
                        entry: cand.entry,
                        localScore,
                        alternatives: alts
                    });
                }
            } else if (span === 1) {
                // Tier 7: Corpus-induced single-word alignment for words appearing in bilingual
                // examples without a standalone headword entry (e.g. VOV4 function words in examples)
                const singleKey = cleanPhraseKey(phrase);
                const induced = singleKey ? index.alignment.getInducedBestTarget(direction, singleKey) : null;
                if (induced && induced.targetToken !== singleKey) {
                    const casedTarget = preserveInitialCase(phrase, induced.targetToken);
                    const alts = index.alignment
                        .getTopTargets(direction, singleKey, 4)
                        .filter((t) => t.targetToken !== induced.targetToken && t.score.coocCount >= 2)
                        .map((t) => t.targetToken);

                    const inducedSenseBonus =
                        (induced.score.bidirectional * 3.0 + induced.score.forwardProb * 1.5) * 0.42;

                    edgesEndingAt[i + 1].push({
                        startWord: i,
                        endWord: i + 1,
                        sourcePhrase: phrase,
                        targetText: casedTarget,
                        targetTokens: [induced.targetToken],
                        matched: true,
                        tier: 'induced',
                        localScore: TIER_PER_TOKEN_SCORE.induced + inducedSenseBonus,
                        alternatives: alts.length > 0 ? alts : undefined
                    });
                    anySpanMatchedAtI = true;
                }
            }
        }

        // Always keep an OOV fallback edge for single token so the lattice is always connected
        if (!anySpanMatchedAtI || edgesEndingAt[i + 1].every((e) => e.startWord !== i)) {
            const singleWord = words[i].text;
            edgesEndingAt[i + 1].push({
                startWord: i,
                endWord: i + 1,
                sourcePhrase: singleWord,
                targetText: singleWord,
                targetTokens: tokenizeNormalizedWords(singleWord),
                matched: false,
                tier: 'oov',
                localScore: -0.2
            });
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
            }
        }

        i = scan + 1;
    }

    const translatedText = outputParts.join('').replace(/[ \t]{2,}/g, ' ').trim();
    return {
        translatedText,
        segments,
        matchedCount,
        totalCount
    };
}
