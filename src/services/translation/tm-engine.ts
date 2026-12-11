import type { SearchDirection } from '../dictionary.service';
import {
    applyTrailingPunctuation,
    hasDiacritics,
    isTitleCaseWord,
    normalizeOrthography,
    normalizeTmFoldedKey,
    normalizeTmKey,
    preserveInitialCase,
    tokenizeAlreadyFoldedLower,
    tokenizeAlreadyNormalizedLower,
    tokenizeFoldedWords,
    tokenizeNormalizedWords
} from './normalizer';
import type { CorpusIndex, TmRecord } from './types';

export interface SimilarMemoryMatch {
    source: string;
    target: string;
    score: number;
    record: TmRecord;
}

export interface TemplateSubstitutionResult {
    translatedText: string;
    confidence: number;
    matchedRecord: TmRecord;
    substitutedSlots: Array<{ sourceSlot: string; targetSlot: string }>;
}

/**
 * Exact Translation Memory lookup (normalized exact match + accent-free folded match
 * strictly when the query carries no diacritics).
 */
export function lookupExactTm(
    sourceText: string,
    direction: SearchDirection,
    index: CorpusIndex
): TmRecord | null {
    const tm = direction === 'viet_to_ethnic' ? index.vietTm : index.ethnicTm;
    const key = normalizeTmKey(sourceText);
    if (!key) return null;

    const exactHit = tm.exact.get(key);
    if (exactHit) return exactHit;

    const sourceWithoutEnding = sourceText.trim().replace(/[.?!…]+$/u, '').trimEnd();
    if (!isTitleCaseWord(sourceWithoutEnding) && !hasDiacritics(key)) {
        const foldedKey = normalizeTmFoldedKey(key);
        if (foldedKey) {
            return tm.folded.get(foldedKey) || null;
        }
    }

    return null;
}

function tokenLevenshtein(a: string[], b: string[]): number {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;

    const prev = new Int32Array(n + 1);
    const curr = new Int32Array(n + 1);
    for (let j = 0; j <= n; j += 1) prev[j] = j;

    for (let i = 1; i <= m; i += 1) {
        curr[0] = i;
        for (let j = 1; j <= n; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            const del = prev[j] + 1;
            const ins = curr[j - 1] + 1;
            const sub = prev[j - 1] + cost;
            curr[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
        }
        prev.set(curr);
    }
    return prev[n];
}

/**
 * Fast inverted-index Fuzzy TM search combining token Jaccard, IDF overlap,
 * and normalized token Levenshtein similarity.
 */
export function searchSimilarTm(
    text: string,
    direction: SearchDirection,
    index: CorpusIndex,
    limit = 3,
    minScore = 0.35
): SimilarMemoryMatch[] {
    if (limit <= 0) return [];
    const cleanText = normalizeOrthography(text || '').trim();
    if (!cleanText) return [];

    const queryTokens = tokenizeFoldedWords(cleanText);
    if (queryTokens.length === 0) return [];
    const querySet = new Set(queryTokens);

    const tm = direction === 'viet_to_ethnic' ? index.vietTm : index.ethnicTm;
    if (tm.records.length === 0) return [];

    // Retrieve only candidate records sharing at least 1 folded token via inverted index
    const candidateCounts = new Map<number, number>();
    for (const tok of querySet) {
        const postings = tm.invertedIndex.get(tok);
        if (!postings) continue;
        for (let i = 0; i < postings.length; i += 1) {
            const id = postings[i];
            candidateCounts.set(id, (candidateCounts.get(id) || 0) + 1);
        }
    }

    if (candidateCounts.size === 0) return [];

    let totalQueryIdf = 0;
    for (const tok of querySet) {
        totalQueryIdf += tm.tokenIdf.get(tok) || 1;
    }

    const scored: Array<SimilarMemoryMatch & { overlap: number }> = [];
    for (const [recId, intersection] of candidateCounts) {
        const rec = tm.records[recId];
        if (!rec || rec.sourceFoldedUniqueTokens.length === 0) continue;

        const union = querySet.size + rec.sourceFoldedUniqueTokens.length - intersection;
        const jaccard = union > 0 ? intersection / union : 0;
        if (jaccard < minScore * 0.72) continue;

        // IDF-weighted overlap ratio without retaining per-record Set<string> objects
        let idfInter = 0;
        let idfUnion = totalQueryIdf;
        const recUnique = rec.sourceFoldedUniqueTokens;
        for (let u = 0; u < recUnique.length; u += 1) {
            const tok = recUnique[u];
            const w = tm.tokenIdf.get(tok) || 1;
            if (querySet.has(tok)) {
                idfInter += w;
            } else {
                idfUnion += w;
            }
        }
        const idfJaccard = idfUnion > 0 ? idfInter / idfUnion : jaccard;

        // Normalized token Levenshtein similarity (computed lazily only for high-Jaccard candidates)
        const recFoldedTokens = tokenizeAlreadyFoldedLower(rec.sourceFoldedKey);
        const maxLen = Math.max(queryTokens.length, recFoldedTokens.length);
        const editSim =
            maxLen > 0 ? 1 - tokenLevenshtein(queryTokens, recFoldedTokens) / maxLen : 0;

        // Exact token-set match keeps score = 1.0 (preserving contract with existing tests)
        const combined =
            jaccard === 1 && editSim === 1
                ? 1
                : Math.min(1, jaccard * 0.45 + idfJaccard * 0.3 + editSim * 0.25);

        if (combined < minScore) continue;

        scored.push({
            source: rec.source,
            target: rec.target,
            score: Math.round(combined * 1000) / 1000,
            record: rec,
            overlap: intersection
        });
    }

    scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.overlap !== a.overlap) return b.overlap - a.overlap;
        return a.source.length - b.source.length;
    });

    return scored.slice(0, limit).map(({ source, target, score, record }) => ({
        source,
        target,
        score,
        record
    }));
}

interface SlotDiff {
    templateStart: number;
    templateEnd: number;
    queryStart: number;
    queryEnd: number;
}

/**
 * Extracts 1-2 differing contiguous slots between two token sequences that share
 * the same structural frame (anchor tokens match in exact order).
 * Returns null if the sequences differ in more than 2 slots or lack sufficient anchors.
 */
function extractContiguousSlotDiffs(templateToks: string[], queryToks: string[]): SlotDiff[] | null {
    const m = templateToks.length;
    const n = queryToks.length;
    if (m < 3 || n < 3 || Math.abs(m - n) > 2) return null;

    // LCS DP table to find monotonic exact anchor alignment
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i -= 1) {
        for (let j = n - 1; j >= 0; j -= 1) {
            if (templateToks[i] === queryToks[j]) {
                dp[i][j] = dp[i + 1][j + 1] + 1;
            } else {
                dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
            }
        }
    }

    const lcsLen = dp[0][0];
    const minLen = Math.min(m, n);
    // Require strong frame overlap (>= 2/3 of sentence tokens are identical anchors)
    if (lcsLen < 2 || lcsLen / Math.max(m, n) < 0.6) return null;
    if (minLen - lcsLen > 2) return null;

    // Reconstruct anchor pairs
    const anchors: Array<[number, number]> = [];
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
        if (templateToks[i] === queryToks[j]) {
            anchors.push([i, j]);
            i += 1;
            j += 1;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
            i += 1;
        } else {
            j += 1;
        }
    }

    // Collect non-empty differing spans between consecutive anchors
    const slots: SlotDiff[] = [];
    let prevT = -1;
    let prevQ = -1;
    for (let k = 0; k <= anchors.length; k += 1) {
        const curT = k < anchors.length ? anchors[k][0] : m;
        const curQ = k < anchors.length ? anchors[k][1] : n;
        const tStart = prevT + 1;
        const qStart = prevQ + 1;
        if (tStart < curT || qStart < curQ) {
            // Require true substitution (non-empty on both sides, <= 2 tokens per slot)
            if (tStart === curT || qStart === curQ) return null;
            if (curT - tStart > 2 || curQ - qStart > 2) return null;
            slots.push({
                templateStart: tStart,
                templateEnd: curT,
                queryStart: qStart,
                queryEnd: curQ
            });
        }
        prevT = curT;
        prevQ = curQ;
    }

    if (slots.length === 0 || slots.length > 2) return null;
    return slots;
}

/**
 * Computes alignment strength between a source token/phrase and a target token using both
 * the phrase table and IBM Model 1 bidirectional alignment.
 */
function tokenPairAlignmentStrength(
    srcTok: string,
    tgtTok: string,
    direction: SearchDirection,
    index: CorpusIndex
): number {
    let score = 0;
    const align = index.alignment.getScore(direction, srcTok, tgtTok);
    if (align) {
        score = Math.max(score, align.bidirectional * 0.8 + align.forwardProb * 0.2);
    }

    const tables = direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;
    const cands = tables.exact.get(srcTok);
    if (cands) {
        for (let i = 0; i < Math.min(cands.length, 6); i += 1) {
            if (cands[i].targetTokens.includes(tgtTok)) {
                const rankBonus = i === 0 ? 0.92 : Math.max(0.55, 0.85 - i * 0.08);
                score = Math.max(score, rankBonus);
                break;
            }
        }
    }
    return score;
}

function phraseToSpanStrength(
    srcTokens: string[],
    tgtSpanTokens: string[],
    direction: SearchDirection,
    index: CorpusIndex
): number {
    const tables = direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;
    const srcPhrase = srcTokens.join(' ');
    const tgtPhrase = tgtSpanTokens.join(' ');

    const exactCands = tables.exact.get(srcPhrase);
    if (exactCands) {
        for (let i = 0; i < Math.min(exactCands.length, 6); i += 1) {
            if (exactCands[i].targetKey === tgtPhrase) {
                return i === 0 ? 1.0 : Math.max(0.75, 0.94 - i * 0.05);
            }
        }
    }

    // Fall back to bidirectional token-level coverage across the span
    let srcCovered = 0;
    for (let i = 0; i < srcTokens.length; i += 1) {
        let best = 0;
        for (let j = 0; j < tgtSpanTokens.length; j += 1) {
            const s = tokenPairAlignmentStrength(srcTokens[i], tgtSpanTokens[j], direction, index);
            if (s > best) best = s;
        }
        srcCovered += best;
    }
    let tgtCovered = 0;
    for (let j = 0; j < tgtSpanTokens.length; j += 1) {
        let best = 0;
        for (let i = 0; i < srcTokens.length; i += 1) {
            const s = tokenPairAlignmentStrength(srcTokens[i], tgtSpanTokens[j], direction, index);
            if (s > best) best = s;
        }
        tgtCovered += best;
    }

    const avgSrc = srcCovered / srcTokens.length;
    const avgTgt = tgtCovered / tgtSpanTokens.length;
    return Math.sqrt(Math.max(0, avgSrc * avgTgt));
}

/**
 * Finds a unique, contiguous target span aligned to the removed source slot,
 * rejecting ties, repeated-slot ambiguity, and boundary-crossing alignments.
 */
function findUniqueAlignedTargetSpan(
    templateSrcToks: string[],
    templateTgtToks: string[],
    slot: SlotDiff,
    direction: SearchDirection,
    index: CorpusIndex
): { start: number; end: number; confidence: number } | null {
    const slotSrcToks = templateSrcToks.slice(slot.templateStart, slot.templateEnd);
    const slotPhrase = slotSrcToks.join(' ');

    // Reject if the exact same slot token(s) appear elsewhere in the template source (ambiguous repeat!)
    for (let i = 0; i < templateSrcToks.length; i += 1) {
        if (i >= slot.templateStart && i < slot.templateEnd) continue;
        if (slotSrcToks.includes(templateSrcToks[i])) {
            return null;
        }
    }

    // Score every contiguous target span of length 1..2 (supports 1-to-1, 1-to-2, 2-to-1, 2-to-2)
    const spanScores: Array<{ start: number; end: number; score: number }> = [];
    for (let start = 0; start < templateTgtToks.length; start += 1) {
        for (let len = 1; len <= 2 && start + len <= templateTgtToks.length; len += 1) {
            const tgtSlice = templateTgtToks.slice(start, start + len);
            const rawScore = phraseToSpanStrength(slotSrcToks, tgtSlice, direction, index);
            if (rawScore < 0.45) continue;

            // Boundary integrity check: verify that NO outside anchor source token aligns
            // more strongly to any token inside [start, start + len) than the slot itself does!
            let boundaryViolated = false;
            for (let tPos = start; tPos < start + len; tPos += 1) {
                const tTok = templateTgtToks[tPos];
                let slotToTok = 0;
                for (let s = 0; s < slotSrcToks.length; s += 1) {
                    const v = tokenPairAlignmentStrength(slotSrcToks[s], tTok, direction, index);
                    if (v > slotToTok) slotToTok = v;
                }
                // Check exact phrase match override for multi-word target span
                const tables = direction === 'viet_to_ethnic' ? index.vietTables : index.ethnicTables;
                const exactHit = tables.exact.get(slotPhrase)?.some((c) => c.targetKey === tgtSlice.join(' '));
                if (!exactHit && slotToTok < 0.35) {
                    boundaryViolated = true;
                    break;
                }

                for (let aIdx = 0; aIdx < templateSrcToks.length; aIdx += 1) {
                    if (aIdx >= slot.templateStart && aIdx < slot.templateEnd) continue;
                    const anchorAlign = tokenPairAlignmentStrength(
                        templateSrcToks[aIdx],
                        tTok,
                        direction,
                        index
                    );
                    if (anchorAlign >= Math.max(0.55, slotToTok + 0.05)) {
                        boundaryViolated = true;
                        break;
                    }
                }
                if (boundaryViolated) break;
            }

            if (!boundaryViolated) {
                // Slightly prefer exact length match on ties, but allow 1-to-2 when clearly stronger
                const adjusted = rawScore + (len === 2 && rawScore >= 0.85 ? 0.04 : 0);
                spanScores.push({ start, end: start + len, score: adjusted });
            }
        }
    }

    if (spanScores.length === 0) return null;
    spanScores.sort((a, b) => b.score - a.score);
    const best = spanScores[0];
    if (best.score < 0.55) return null;

    // Reject if a disjoint span has nearly equal score (ambiguous target mapping!)
    for (let i = 1; i < spanScores.length; i += 1) {
        const other = spanScores[i];
        const disjoint = other.end <= best.start || other.start >= best.end;
        if (disjoint && other.score >= best.score * 0.85) {
            return null;
        }
    }

    return { start: best.start, end: best.end, confidence: Math.min(1, best.score) };
}

/**
 * Attempts safe 1-2 slot Template Induction from high-overlap Translation Memory records.
 * Abstains cleanly (returns null) whenever slot alignment, anchor uniqueness, or replacement
 * translation confidence is insufficient.
 */
export function tryTemplateSlotSubstitution(
    sourceText: string,
    direction: SearchDirection,
    index: CorpusIndex,
    translateSlotFn: (slotText: string) => { target: string; confidence: number } | null
): TemplateSubstitutionResult | null {
    const queryNormToks = tokenizeNormalizedWords(sourceText);
    if (queryNormToks.length < 3) return null;

    // Preserve clause punctuation strictly: extract internal clause punctuation signature
    const extractInternalPunct = (raw: string): string =>
        raw
            .trim()
            .replace(/[.?!…]+$/u, '')
            .replace(/[^,;:—–()]+/gu, '');
    const queryInternalPunct = extractInternalPunct(sourceText);

    const topMemories = searchSimilarTm(sourceText, direction, index, 5, 0.55);
    if (topMemories.length === 0) return null;

    for (let mIdx = 0; mIdx < topMemories.length; mIdx += 1) {
        const mem = topMemories[mIdx];
        const rec = mem.record;
        const recSourceTokens = tokenizeAlreadyNormalizedLower(rec.sourceKey);
        const recTargetTokens = tokenizeNormalizedWords(rec.target);
        if (recSourceTokens.length < 3 || recTargetTokens.length < 2) continue;
        if (extractInternalPunct(rec.source) !== queryInternalPunct) continue;

        const slots = extractContiguousSlotDiffs(recSourceTokens, queryNormToks);
        if (!slots) continue;

        // Resolve unique target span & replacement translation for each slot
        const replacements: Array<{
            targetStart: number;
            targetEnd: number;
            sourceSlot: string;
            targetSlot: string;
            confidence: number;
        }> = [];
        let allResolved = true;

        for (let sIdx = 0; sIdx < slots.length; sIdx += 1) {
            const slot = slots[sIdx];
            const alignedSpan = findUniqueAlignedTargetSpan(
                recSourceTokens,
                recTargetTokens,
                slot,
                direction,
                index
            );
            if (!alignedSpan) {
                allResolved = false;
                break;
            }

            const querySlotText = queryNormToks.slice(slot.queryStart, slot.queryEnd).join(' ');
            const translatedSlot = translateSlotFn(querySlotText);
            if (!translatedSlot || translatedSlot.confidence < 0.85 || !translatedSlot.target.trim()) {
                allResolved = false;
                break;
            }

            replacements.push({
                targetStart: alignedSpan.start,
                targetEnd: alignedSpan.end,
                sourceSlot: querySlotText,
                targetSlot: translatedSlot.target.trim(),
                confidence: Math.min(alignedSpan.confidence, translatedSlot.confidence)
            });
        }

        if (!allResolved || replacements.length !== slots.length) continue;

        // For 2 slots, verify target spans are strictly disjoint
        replacements.sort((a, b) => a.targetStart - b.targetStart);
        let overlapFound = false;
        for (let r = 1; r < replacements.length; r += 1) {
            if (replacements[r].targetStart < replacements[r - 1].targetEnd) {
                overlapFound = true;
                break;
            }
        }
        if (overlapFound) continue;

        // Reconstruct target sentence preserving original template surface casing & punctuation
        const targetWordsRaw = rec.target.match(
            /(['‘’ʼ]?[\p{L}\p{N}\p{M}]+(?:[-'’‘ʼ][\p{L}\p{N}\p{M}]+)*)/gu
        );
        if (!targetWordsRaw || targetWordsRaw.length !== recTargetTokens.length) continue;

        // Splice replacements in reverse order over original string offsets to preserve punctuation
        const wordSpans: Array<{ start: number; end: number; raw: string }> = [];
        const wordRegex = /(['‘’ʼ]?[\p{L}\p{N}\p{M}]+(?:[-'’‘ʼ][\p{L}\p{N}\p{M}]+)*)/gu;
        let match: RegExpExecArray | null;
        while ((match = wordRegex.exec(rec.target)) !== null) {
            wordSpans.push({ start: match.index, end: match.index + match[0].length, raw: match[0] });
        }
        if (wordSpans.length !== recTargetTokens.length) continue;

        // Guard against erasing internal clause punctuation inside a multi-word target span
        let spanCrossesPunct = false;
        for (let r = 0; r < replacements.length; r += 1) {
            const rep = replacements[r];
            if (rep.targetEnd - rep.targetStart > 1) {
                for (let w = rep.targetStart; w < rep.targetEnd - 1; w += 1) {
                    const between = rec.target.slice(wordSpans[w].end, wordSpans[w + 1].start);
                    if (/[^\s]/.test(between)) {
                        spanCrossesPunct = true;
                        break;
                    }
                }
            }
            if (spanCrossesPunct) break;
        }
        if (spanCrossesPunct) continue;

        let outText = rec.target;
        for (let r = replacements.length - 1; r >= 0; r -= 1) {
            const rep = replacements[r];
            const startChar = wordSpans[rep.targetStart].start;
            const endChar = wordSpans[rep.targetEnd - 1].end;
            const originalSurface = outText.slice(startChar, endChar);
            const casedReplacement = preserveInitialCase(originalSurface, rep.targetSlot);
            outText = outText.slice(0, startChar) + casedReplacement + outText.slice(endChar);
        }

        outText = applyTrailingPunctuation(sourceText, outText);

        const minSlotConf = replacements.reduce((acc, r) => Math.min(acc, r.confidence), 1);
        const overallConf = Math.round(Math.min(0.96, mem.score * 0.5 + minSlotConf * 0.5) * 100) / 100;

        return {
            translatedText: preserveInitialCase(sourceText.trim(), outText.trim()),
            confidence: overallConf,
            matchedRecord: rec,
            substitutedSlots: replacements.map((r) => ({
                sourceSlot: r.sourceSlot,
                targetSlot: r.targetSlot
            }))
        };
    }

    return null;
}
