import type { DictionaryEntry, SearchDirection } from '../dictionary.service';
import {
    buildAlignmentModel,
    buildLanguageModel,
    type BilingualSentenceTokens
} from './alignment-model';
import {
    cleanPhraseKey,
    countCleanWords,
    extractCleanTargetGlosses,
    extractCrossRefTarget,
    foldCleanKeyToAscii,
    foldInternalHyphens,
    isSingleCleanTerm,
    isSkippableExample,
    normalizeDenasalKey,
    normalizeDialectKey,
    normalizeOrthography,
    normalizePreglottalKey,
    normalizeTmFoldedKey,
    normalizeTmKey,
    tokenizeFoldedWords,
    tokenizeNormalizedWords
} from './normalizer';
import type {
    CorpusIndex,
    DirectionalPhraseTables,
    DirectionalTmIndex,
    SenseCandidate,
    TmRecord
} from './types';

const corpusIndexCache = new WeakMap<DictionaryEntry[], CorpusIndex>();
const MAX_NGRAM_WORDS = 6;

export function extractExamplePairs(entry: DictionaryEntry): Array<{ viet: string; ethnic: string }> {
    const rawViet = normalizeOrthography(entry.exampleViet || '').trim();
    const rawEthnic = normalizeOrthography(entry.exampleEthnic || '').trim();
    if (!rawViet || !rawEthnic) {
        return [];
    }

    if (rawViet.includes('|') || rawEthnic.includes('|')) {
        // Keep positional alignment intact: do NOT filter empty segments before verifying counts
        const vietParts = rawViet.split('|').map((part) => part.trim());
        const ethnicParts = rawEthnic.split('|').map((part) => part.trim());
        if (vietParts.length === 0 || vietParts.length !== ethnicParts.length) {
            return [];
        }

        const pairs: Array<{ viet: string; ethnic: string }> = [];
        for (let i = 0; i < vietParts.length; i += 1) {
            const viet = vietParts[i];
            const ethnic = ethnicParts[i];
            if (!viet || !ethnic || isSkippableExample(viet) || isSkippableExample(ethnic)) continue;
            pairs.push({ viet, ethnic });
        }
        return pairs;
    }

    if (isSkippableExample(rawViet) || isSkippableExample(rawEthnic)) {
        return [];
    }

    return [{ viet: rawViet, ethnic: rawEthnic }];
}

/**
 * Computes a fast deterministic fingerprint over ALL corpus entries (including headwords,
 * variants, examples, and audio IDs) so in-place mutations and example-only updates
 * immediately invalidate offline index caches and AI client/edge caches.
 */
export function computeCorpusFingerprint(corpus: DictionaryEntry[]): string {
    const len = corpus.length;
    if (len === 0) return '0:empty';

    let hash = 2166136261 >>> 0;
    const mix = (str: string) => {
        for (let i = 0; i < str.length; i += 1) {
            hash ^= str.charCodeAt(i);
            hash = Math.imul(hash, 16777619) >>> 0;
        }
    };

    mix(String(len));
    for (let i = 0; i < len; i += 1) {
        const e = corpus[i];
        if (!e) continue;
        mix('|');
        mix(e.viet || '');
        mix('=');
        mix(e.ethnic || '');
        if (e.vov4Variant) {
            mix('~');
            mix(e.vov4Variant);
        }
        if (e.exampleViet) {
            mix(':');
            mix(e.exampleViet);
        }
        if (e.exampleEthnic) {
            mix(';');
            mix(e.exampleEthnic);
        }
        if (e.driveId) {
            mix('@');
            mix(e.driveId);
        }
    }

    return `${len}:${hash.toString(36)}`;
}

const EMPTY_CONTEXT_SIG = new Map<string, number>();

function addCandidateToMap(
    map: Map<string, SenseCandidate[]>,
    key: string,
    candidate: SenseCandidate
): void {
    if (!key) return;
    let bucket = map.get(key);
    if (!bucket) {
        bucket = [candidate];
        map.set(key, bucket);
        return;
    }

    const existingIdx = bucket.findIndex((c) => c.targetKey === candidate.targetKey);
    if (existingIdx >= 0) {
        const existing = bucket[existingIdx];
        if (existing === candidate) return;

        // Merge context signatures safely without mutating shared EMPTY_CONTEXT_SIG or self-merging
        let mergedContext = existing.contextSignature;
        if (
            candidate.contextSignature.size > 0 &&
            existing.contextSignature !== candidate.contextSignature &&
            existing.contextSignature.size < 64
        ) {
            if (mergedContext === EMPTY_CONTEXT_SIG) {
                mergedContext = new Map(candidate.contextSignature);
            } else {
                mergedContext = new Map(existing.contextSignature);
                for (const [tok, w] of candidate.contextSignature) {
                    mergedContext.set(tok, (mergedContext.get(tok) || 0) + w);
                    if (mergedContext.size >= 64) break;
                }
            }
        }

        const preferIncoming =
            (!existing.hasAudio && candidate.hasAudio) ||
            (existing.hasAudio === candidate.hasAudio &&
                !existing.sourceIsClean &&
                candidate.sourceIsClean) ||
            (existing.hasAudio === candidate.hasAudio &&
                existing.sourceIsClean === candidate.sourceIsClean &&
                candidate.basePrior > existing.basePrior);

        if (preferIncoming) {
            bucket[existingIdx] = {
                ...candidate,
                corpusOrder: Math.min(existing.corpusOrder, candidate.corpusOrder),
                basePrior: Math.max(existing.basePrior, candidate.basePrior) + 0.12,
                contextSignature: mergedContext
            };
        } else {
            existing.basePrior = Math.max(existing.basePrior, candidate.basePrior) + 0.12;
            existing.contextSignature = mergedContext;
        }
        return;
    }

    bucket.push(candidate);
}

function appendUniqueGlosses(sensesMap: Map<string, string[]>, key: string, glosses: string[]): void {
    if (!key || glosses.length === 0) return;
    let bucket = sensesMap.get(key);
    if (!bucket) {
        sensesMap.set(key, glosses.slice());
        return;
    }

    for (let i = 0; i < glosses.length; i += 1) {
        const gloss = glosses[i];
        const glossKey = cleanPhraseKey(gloss);
        if (!glossKey) continue;
        let dup = false;
        for (let j = 0; j < bucket.length; j += 1) {
            if (cleanPhraseKey(bucket[j]) === glossKey) {
                dup = true;
                break;
            }
        }
        if (!dup) bucket.push(gloss);
    }
}

function buildTmIndex(records: TmRecord[]): DirectionalTmIndex {
    const exact = new Map<string, TmRecord>();
    const folded = new Map<string, TmRecord>();
    const invertedIndex = new Map<string, number[]>();
    const docFreq = new Map<string, number>();
    const dedupedRecords: TmRecord[] = [];

    for (let i = 0; i < records.length; i += 1) {
        const rec = records[i];
        const existingExact = exact.get(rec.sourceKey);
        if (!existingExact) {
            const assigned: TmRecord = { ...rec, id: dedupedRecords.length };
            dedupedRecords.push(assigned);
            exact.set(rec.sourceKey, assigned);
        } else if (!existingExact.hasAudio && rec.hasAudio) {
            const assigned: TmRecord = { ...rec, id: existingExact.id };
            dedupedRecords[existingExact.id] = assigned;
            exact.set(rec.sourceKey, assigned);
        }
    }

    for (let i = 0; i < dedupedRecords.length; i += 1) {
        const rec = dedupedRecords[i];
        if (rec.sourceFoldedKey) {
            const existingFolded = folded.get(rec.sourceFoldedKey);
            if (!existingFolded || (!existingFolded.hasAudio && rec.hasAudio)) {
                folded.set(rec.sourceFoldedKey, rec);
            }
        }

        for (const tok of rec.sourceFoldedTokenSet) {
            let list = invertedIndex.get(tok);
            if (!list) {
                list = [];
                invertedIndex.set(tok, list);
            }
            list.push(rec.id);
            docFreq.set(tok, (docFreq.get(tok) || 0) + 1);
        }
    }

    const totalDocs = Math.max(1, dedupedRecords.length);
    const tokenIdf = new Map<string, number>();
    for (const [tok, df] of docFreq) {
        tokenIdf.set(tok, Math.log((totalDocs + 1) / (df + 0.5)) + 1);
    }

    return {
        exact,
        folded,
        records: dedupedRecords,
        invertedIndex,
        tokenIdf
    };
}

function resolveCrossReferenceEntry(
    entry: DictionaryEntry,
    ethnicExactConcrete: Map<string, DictionaryEntry>,
    ethnicExactAny: Map<string, DictionaryEntry>,
    ethnicHeadwords: Set<string>,
    vietHeadwords: Set<string>
): DictionaryEntry | null {
    const visited = new Set<DictionaryEntry>();
    let current: DictionaryEntry = entry;
    const MAX_HOPS = 12;

    for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
        if (visited.has(current)) return null;
        visited.add(current);

        const refTarget = extractCrossRefTarget(current.viet, ethnicHeadwords, vietHeadwords);
        if (!refTarget) return current;
        if (hop === MAX_HOPS) return null;

        const refKey = cleanPhraseKey(refTarget);
        // Prefer a concrete (non-cross-ref) entry for the target headword to avoid false cycles
        const next = ethnicExactConcrete.get(refKey) || ethnicExactAny.get(refKey);
        if (!next || next === current) return null;
        current = next;
    }

    return null;
}

function scoreSensePrior(
    sourceKey: string,
    candidate: SenseCandidate,
    direction: SearchDirection,
    alignment: CorpusIndex['alignment'],
    targetLm: CorpusIndex['vietLm']
): number {
    const srcTokens = sourceKey.indexOf(' ') >= 0 ? sourceKey.split(' ') : [sourceKey];
    const tgtTokens = candidate.targetTokens;

    let alignSignal = 0;
    if (srcTokens.length > 0 && tgtTokens.length > 0) {
        if (srcTokens.length === 1 && tgtTokens.length === 1) {
            const sc = alignment.getScore(direction, srcTokens[0], tgtTokens[0]);
            if (sc) {
                alignSignal =
                    4.6 * sc.bidirectional +
                    2.6 * sc.forwardProb +
                    1.4 * sc.dice +
                    0.55 * Math.log1p(sc.coocCount);
            }
        } else {
            let sumBest = 0;
            let matchedPairs = 0;
            for (let i = 0; i < srcTokens.length; i += 1) {
                let bestForSrc = 0;
                for (let j = 0; j < tgtTokens.length; j += 1) {
                    const sc = alignment.getScore(direction, srcTokens[i], tgtTokens[j]);
                    if (!sc) continue;
                    const val =
                        4.0 * sc.bidirectional +
                        2.0 * sc.forwardProb +
                        1.0 * sc.dice +
                        0.45 * Math.log1p(sc.coocCount);
                    if (val > bestForSrc) bestForSrc = val;
                }
                if (bestForSrc > 0) {
                    sumBest += bestForSrc;
                    matchedPairs += 1;
                }
            }
            if (matchedPairs > 0) {
                alignSignal = sumBest / srcTokens.length;
            }
        }
    }

    // Small target frequency prior from corpus text (only secondary to alignment)
    let tgtFreqSum = 0;
    for (let i = 0; i < tgtTokens.length; i += 1) {
        tgtFreqSum += Math.log1p(targetLm.unigramCounts.get(tgtTokens[i]) || 0);
    }
    const tgtFreqPrior = tgtTokens.length > 0 ? (tgtFreqSum / tgtTokens.length) * 0.16 : 0;

    // Structural cleanliness bonuses (non-semantic, vocabulary-free)
    let structural = 0;
    if (candidate.isIdentity) structural -= 2.4;
    if (candidate.sourceIsClean) structural += 0.42;
    if (candidate.targetIsClean) structural += 0.22;
    if (candidate.entry.vov4Variant && candidate.entry.vov4Variant.trim()) structural += 0.14;
    if (candidate.entry.exampleViet && candidate.entry.exampleEthnic) structural += 0.1;
    // Slight preference for concise headwords over sprawling multi-clause definitions
    if (candidate.targetWordCount > 3) {
        structural -= 0.12 * (candidate.targetWordCount - 3);
    }

    return alignSignal + tgtFreqPrior + structural;
}

function sortCandidateBucket(bucket: SenseCandidate[]): void {
    bucket.sort((a, b) => {
        const diff = b.basePrior - a.basePrior;
        if (Math.abs(diff) > 1e-6) {
            return diff;
        }
        if (a.isIdentity !== b.isIdentity) return a.isIdentity ? 1 : -1;
        if (a.sourceIsClean !== b.sourceIsClean) return a.sourceIsClean ? -1 : 1;
        if (a.hasAudio !== b.hasAudio) return a.hasAudio ? -1 : 1;
        if (a.targetWordCount !== b.targetWordCount) return a.targetWordCount - b.targetWordCount;
        return a.corpusOrder - b.corpusOrder;
    });
}

function finalizeTables(
    tables: DirectionalPhraseTables,
    direction: SearchDirection,
    alignment: CorpusIndex['alignment'],
    targetLm: CorpusIndex['vietLm']
): void {
    const scoredSet = new Set<SenseCandidate>();
    const scoreAndSortMap = (map?: Map<string, SenseCandidate[]>) => {
        if (!map) return;
        for (const [key, bucket] of map) {
            for (let i = 0; i < bucket.length; i += 1) {
                const cand = bucket[i];
                if (!scoredSet.has(cand)) {
                    scoredSet.add(cand);
                    const computed = scoreSensePrior(key, cand, direction, alignment, targetLm);
                    cand.basePrior = computed + cand.basePrior;
                }
            }
            if (bucket.length > 1) {
                sortCandidateBucket(bucket);
            }
        }
    };

    scoreAndSortMap(tables.exact);
    scoreAndSortMap(tables.hyphen);
    scoreAndSortMap(tables.preglottal);
    scoreAndSortMap(tables.dialect);
    scoreAndSortMap(tables.denasal);
    scoreAndSortMap(tables.folded);

    // Rebuild ordered senses list from statistically ranked exact candidates
    for (const [key, bucket] of tables.exact) {
        const ordered: string[] = [];
        const seen = new Set<string>();
        for (let i = 0; i < bucket.length; i += 1) {
            const c = bucket[i];
            if (!seen.has(c.targetKey)) {
                seen.add(c.targetKey);
                ordered.push(c.targetText);
            }
        }
        const existing = tables.senses.get(key);
        if (existing) {
            for (let i = 0; i < existing.length; i += 1) {
                const gk = cleanPhraseKey(existing[i]);
                if (gk && !seen.has(gk)) {
                    seen.add(gk);
                    ordered.push(existing[i]);
                }
            }
        }
        if (ordered.length > 0) {
            tables.senses.set(key, ordered);
        }
    }
}

/**
 * Fast O(1) mutation check for hot-path WeakMap cache validation.
 * For small corpora (<= 256 entries), checks every entry; for large corpora, checks
 * 32 evenly strided slots (including head, tail, and example fields) in < 0.01ms.
 * Fresh arrays always miss the WeakMap and compute the full corpus fingerprint.
 */
function computeFastMutationTag(corpus: DictionaryEntry[]): string {
    const len = corpus.length;
    if (len === 0) return '0';
    let hash = 2166136261 >>> 0;
    const mix = (str: string) => {
        for (let i = 0; i < str.length; i += 1) {
            hash ^= str.charCodeAt(i);
            hash = Math.imul(hash, 16777619) >>> 0;
        }
    };
    const step = len <= 256 ? 1 : Math.max(1, Math.floor(len / 32));
    for (let i = 0; i < len; i += step) {
        const e = corpus[i];
        if (!e) continue;
        mix('|');
        mix(e.viet || '');
        mix('=');
        mix(e.ethnic || '');
        if (e.vov4Variant) mix(e.vov4Variant);
        if (e.exampleViet) mix(e.exampleViet);
        if (e.exampleEthnic) mix(e.exampleEthnic);
        if (e.driveId) mix(e.driveId);
    }
    const last = corpus[len - 1];
    if (last && (len - 1) % step !== 0) {
        mix('#');
        mix(last.viet || '');
        mix('=');
        mix(last.ethnic || '');
        if (last.exampleViet) mix(last.exampleViet);
        if (last.exampleEthnic) mix(last.exampleEthnic);
    }
    return `${len}:${hash.toString(36)}`;
}

const fastMutationTagCache = new WeakMap<DictionaryEntry[], string>();

export function getCorpusIndex(corpus: DictionaryEntry[]): CorpusIndex {
    const fastTag = computeFastMutationTag(corpus);
    const cached = corpusIndexCache.get(corpus);
    if (
        cached &&
        cached.sourceLength === corpus.length &&
        fastMutationTagCache.get(corpus) === fastTag
    ) {
        return cached;
    }
    const fingerprint = computeCorpusFingerprint(corpus);

    // Pass 1: Collect headword sets (needed for safe cross-reference resolution) and bilingual pairs
    const ethnicHeadwords = new Set<string>();
    const vietHeadwords = new Set<string>();
    const ethnicExactAny = new Map<string, DictionaryEntry>();
    const ethnicExactConcrete = new Map<string, DictionaryEntry>();

    const bilingualPairs: BilingualSentenceTokens[] = [];
    const seenExamplePairKeys = new Set<string>();
    const vietSequences: string[][] = [];
    const ethnicSequences: string[][] = [];
    const vietTmRecords: TmRecord[] = [];
    const ethnicTmRecords: TmRecord[] = [];

    for (let idx = 0; idx < corpus.length; idx += 1) {
        const entry = corpus[idx];
        if (!entry || !entry.viet || !entry.ethnic) continue;

        const vietFullKey = cleanPhraseKey(entry.viet);
        if (vietFullKey) vietHeadwords.add(vietFullKey);
        for (const part of normalizeOrthography(entry.viet).split(/[;,/]/)) {
            const pk = cleanPhraseKey(part);
            if (pk) vietHeadwords.add(pk);
        }

        const ethnicSources = entry.vov4Variant ? [entry.ethnic, entry.vov4Variant] : [entry.ethnic];
        for (const rawEth of ethnicSources) {
            const fullKey = cleanPhraseKey(rawEth);
            if (fullKey) {
                ethnicHeadwords.add(fullKey);
                if (!ethnicExactAny.has(fullKey)) ethnicExactAny.set(fullKey, entry);
            }
            for (const part of normalizeOrthography(rawEth).split(/[;,/]/)) {
                const pk = cleanPhraseKey(part);
                if (pk) {
                    ethnicHeadwords.add(pk);
                    if (!ethnicExactAny.has(pk)) ethnicExactAny.set(pk, entry);
                }
            }
        }
    }

    // Populate concrete (non-cross-ref) ethnic headword map for cycle-resistant alias resolution
    for (let idx = 0; idx < corpus.length; idx += 1) {
        const entry = corpus[idx];
        if (!entry || !entry.viet || !entry.ethnic) continue;
        if (extractCrossRefTarget(entry.viet, ethnicHeadwords, vietHeadwords)) continue;
        const ethnicSources = entry.vov4Variant ? [entry.ethnic, entry.vov4Variant] : [entry.ethnic];
        for (const rawEth of ethnicSources) {
            const fullKey = cleanPhraseKey(rawEth);
            if (fullKey && !ethnicExactConcrete.has(fullKey)) ethnicExactConcrete.set(fullKey, entry);
            for (const part of normalizeOrthography(rawEth).split(/[;,/]/)) {
                const pk = cleanPhraseKey(part);
                if (pk && !ethnicExactConcrete.has(pk)) ethnicExactConcrete.set(pk, entry);
            }
        }
    }

    // Pass 2: Extract clean bilingual examples for IBM1 alignment, Target LMs, and TM
    const entryExVietTokens: string[][] = new Array(corpus.length);
    const entryExEthnicTokens: string[][] = new Array(corpus.length);

    for (let idx = 0; idx < corpus.length; idx += 1) {
        const entry = corpus[idx];
        if (!entry || !entry.viet || !entry.ethnic) continue;

        const hasAudio = Boolean(entry.driveId && entry.driveId.trim());
        const exPairs = extractExamplePairs(entry);
        if (exPairs.length === 0) continue;

        const vCollected: string[] = [];
        const xCollected: string[] = [];

        for (let j = 0; j < exPairs.length; j += 1) {
            const pair = exPairs[j];
            const vTmKey = normalizeTmKey(pair.viet);
            const xTmKey = normalizeTmKey(pair.ethnic);
            if (!vTmKey || !xTmKey) continue;

            const vNormToks = tokenizeNormalizedWords(pair.viet);
            const xNormToks = tokenizeNormalizedWords(pair.ethnic);
            const vFoldToks = tokenizeFoldedWords(pair.viet);
            const xFoldToks = tokenizeFoldedWords(pair.ethnic);

            if (vNormToks.length > 0) {
                vietSequences.push(vNormToks);
                for (let k = 0; k < vNormToks.length; k += 1) vCollected.push(vNormToks[k]);
            }
            if (xNormToks.length > 0) {
                ethnicSequences.push(xNormToks);
                for (let k = 0; k < xNormToks.length; k += 1) xCollected.push(xNormToks[k]);
            }

            const dedupKey = `${vTmKey}|||${xTmKey}`;
            if (!seenExamplePairKeys.has(dedupKey) && vNormToks.length > 0 && xNormToks.length > 0) {
                seenExamplePairKeys.add(dedupKey);
                bilingualPairs.push({ viet: vNormToks, ethnic: xNormToks, weight: 1.0 });
            }

            vietTmRecords.push({
                id: 0,
                source: pair.viet,
                target: pair.ethnic,
                sourceKey: vTmKey,
                sourceFoldedKey: normalizeTmFoldedKey(vTmKey),
                sourceTokens: vNormToks,
                sourceTokenSet: new Set(vNormToks),
                sourceFoldedTokens: vFoldToks,
                sourceFoldedTokenSet: new Set(vFoldToks),
                targetTokens: xNormToks,
                entry,
                hasAudio
            });

            ethnicTmRecords.push({
                id: 0,
                source: pair.ethnic,
                target: pair.viet,
                sourceKey: xTmKey,
                sourceFoldedKey: normalizeTmFoldedKey(xTmKey),
                sourceTokens: xNormToks,
                sourceTokenSet: new Set(xNormToks),
                sourceFoldedTokens: xFoldToks,
                sourceFoldedTokenSet: new Set(xFoldToks),
                targetTokens: vNormToks,
                entry,
                hasAudio
            });
        }

        if (vCollected.length > 0) entryExVietTokens[idx] = vCollected;
        if (xCollected.length > 0) entryExEthnicTokens[idx] = xCollected;
    }

    // Train statistical Alignment Model (IBM Model 1 + Dice/PMI) and Target LMs
    // purely from bilingual example sentences (zero headword-substring distortion).
    const alignment = buildAlignmentModel(bilingualPairs);
    const vietLm = buildLanguageModel(vietSequences);
    const ethnicLm = buildLanguageModel(ethnicSequences);

    // Pass 3: Populate multi-tier directional phrase tables
    const vietTables: DirectionalPhraseTables = {
        exact: new Map(),
        hyphen: new Map(),
        inducedPhrases: new Map(),
        folded: new Map(),
        senses: new Map(),
        maxWords: 1
    };

    const ethnicTables: DirectionalPhraseTables = {
        exact: new Map(),
        hyphen: new Map(),
        preglottal: new Map(),
        dialect: new Map(),
        denasal: new Map(),
        inducedPhrases: new Map(),
        folded: new Map(),
        senses: new Map(),
        maxWords: 1
    };

    const registerEntryVariants = (
        rawSource: string,
        rawTarget: string,
        entry: DictionaryEntry,
        tables: DirectionalPhraseTables,
        direction: SearchDirection,
        corpusOrder: number,
        exampleSourceTokens: string[]
    ) => {
        const normalizedSource = normalizeOrthography(rawSource).trim();
        const normalizedTarget = normalizeOrthography(rawTarget).trim();
        if (!normalizedSource || !normalizedTarget) return;

        const isE2V = direction === 'ethnic_to_viet';
        const targetGlosses = extractCleanTargetGlosses(
            normalizedTarget,
            isE2V,
            ethnicHeadwords,
            vietHeadwords
        );
        if (targetGlosses.length === 0) return;

        const primaryTarget = targetGlosses[0];
        const primaryTargetKey = cleanPhraseKey(primaryTarget);
        if (!primaryTargetKey) return;

        const sourceKeys = new Set<string>();
        const fullKey = cleanPhraseKey(normalizedSource);
        if (fullKey) sourceKeys.add(fullKey);
        for (const part of normalizedSource.split(/[;,/]/)) {
            const pk = cleanPhraseKey(part);
            if (pk) sourceKeys.add(pk);
        }
        if (isE2V && fullKey && normalizedSource.includes('(') && exampleSourceTokens.length > 0) {
            const headword = fullKey.split(' ');
            const example = ` ${exampleSourceTokens.join(' ')} `;
            for (const [, spelling] of normalizedSource.matchAll(/\(([^()]*)\)/g)) {
                const alias = cleanPhraseKey(spelling);
                if (!alias || !example.includes(` ${alias} `)) continue;
                const words = alias.split(' ');
                const sameShape = words.length === headword.length && words.every((word, i) => {
                    const left = normalizeDialectKey(word);
                    const right = normalizeDialectKey(headword[i]);
                    return left === right ||
                        (/[ăĕĭŏŭ]$/u.test(word) && left === right.replace(/(?:ng|[mn])$/, ''));
                });
                if (sameShape) sourceKeys.add(alias);
            }
        }

        const hasAudio = Boolean(entry.driveId && entry.driveId.trim());
        const sourceIsClean = isSingleCleanTerm(normalizedSource);
        const targetIsClean = isSingleCleanTerm(normalizedTarget);
        const targetTokens = tokenizeNormalizedWords(primaryTarget);
        const targetWordCount = countCleanWords(primaryTarget);

        let baseContextSig = EMPTY_CONTEXT_SIG;
        if (exampleSourceTokens.length > 0) {
            baseContextSig = new Map<string, number>();
            for (let i = 0; i < exampleSourceTokens.length; i += 1) {
                const tok = exampleSourceTokens[i];
                baseContextSig.set(tok, (baseContextSig.get(tok) || 0) + 1);
            }
        }

        for (const key of sourceKeys) {
            const wc = key.indexOf(' ') >= 0 ? key.split(' ').filter(Boolean).length : 1;
            if (wc > tables.maxWords) {
                tables.maxWords = Math.min(wc, MAX_NGRAM_WORDS);
            }

            const candidate: SenseCandidate = {
                sourceKey: key,
                targetText: primaryTarget,
                targetKey: primaryTargetKey,
                targetTokens,
                entry,
                sourceIsClean: sourceIsClean && key === fullKey,
                targetIsClean,
                sourceLength: normalizedSource.length,
                targetWordCount,
                hasAudio,
                isIdentity: key === primaryTargetKey,
                corpusOrder,
                basePrior: 0,
                contextSignature: baseContextSig
            };

            addCandidateToMap(tables.exact, key, candidate);
            appendUniqueGlosses(tables.senses, key, targetGlosses);

            const hyphenKey = foldInternalHyphens(key);
            if (hyphenKey && hyphenKey !== key) {
                addCandidateToMap(tables.hyphen, hyphenKey, candidate);
            }

            if (isE2V) {
                const preglottalKey = normalizePreglottalKey(key);
                if (preglottalKey && preglottalKey !== key && tables.preglottal) {
                    addCandidateToMap(tables.preglottal, preglottalKey, candidate);
                }

                const dialectKey = normalizeDialectKey(key);
                if (dialectKey && dialectKey !== key && tables.dialect) {
                    addCandidateToMap(tables.dialect, dialectKey, candidate);
                }

                const denasalKey = normalizeDenasalKey(key);
                if (denasalKey && denasalKey !== key && tables.denasal) {
                    addCandidateToMap(tables.denasal, denasalKey, candidate);
                }
            }

            const folded = foldCleanKeyToAscii(key);
            if (folded) {
                addCandidateToMap(tables.folded, folded, candidate);
            }
        }
    };

    const EMPTY_TOKENS: string[] = [];
    for (let idx = 0; idx < corpus.length; idx += 1) {
        const entry = corpus[idx];
        if (!entry || !entry.viet || !entry.ethnic) continue;

        const exVietTokens = entryExVietTokens[idx] || EMPTY_TOKENS;
        const exEthnicTokens = entryExEthnicTokens[idx] || EMPTY_TOKENS;

        const resolvedForE2V = resolveCrossReferenceEntry(
            entry,
            ethnicExactConcrete,
            ethnicExactAny,
            ethnicHeadwords,
            vietHeadwords
        );

        // Register viet -> ethnic only for non-cross-ref entries
        if (!extractCrossRefTarget(entry.viet, ethnicHeadwords, vietHeadwords)) {
            registerEntryVariants(
                entry.viet,
                entry.ethnic,
                entry,
                vietTables,
                'viet_to_ethnic',
                idx,
                exVietTokens
            );
        }

        // Register ethnic -> viet (resolving structural cross-refs cleanly!)
        if (resolvedForE2V) {
            const targetViet = resolvedForE2V.viet;
            const targetEntry = resolvedForE2V === entry ? entry : resolvedForE2V;
            registerEntryVariants(
                entry.ethnic,
                targetViet,
                targetEntry,
                ethnicTables,
                'ethnic_to_viet',
                idx,
                exEthnicTokens
            );
            if (entry.vov4Variant) {
                registerEntryVariants(
                    entry.vov4Variant,
                    targetViet,
                    targetEntry,
                    ethnicTables,
                    'ethnic_to_viet',
                    idx,
                    exEthnicTokens
                );
            }
        }
    }

    // Score & rank all candidate senses purely from corpus statistics
    finalizeTables(vietTables, 'viet_to_ethnic', alignment, ethnicLm);
    finalizeTables(ethnicTables, 'ethnic_to_viet', alignment, vietLm);

    // Populate statistically induced 2..3-word bilingual phrases (scoped below explicit dictionary
    // entries; never overrides tables.exact, and kept decoder-only inside Viterbi lattice).
    const populateInducedPhrases = (
        tables: DirectionalPhraseTables,
        direction: SearchDirection
    ): void => {
        const entries = alignment.getInducedPhrases(direction);
        for (let i = 0; i < entries.length; i += 1) {
            const item = entries[i];
            if (tables.exact.has(item.sourcePhrase)) continue;
            const wc = item.sourceTokens.length;
            if (wc < 2 || wc > 3) continue;
            if (wc > tables.maxWords) tables.maxWords = wc;

            let bucket = tables.inducedPhrases.get(item.sourcePhrase);
            if (!bucket) {
                bucket = [item];
                tables.inducedPhrases.set(item.sourcePhrase, bucket);
            } else if (
                bucket.length < 3 &&
                !bucket.some((existing) => existing.targetPhrase === item.targetPhrase)
            ) {
                bucket.push(item);
            }
        }
    };

    populateInducedPhrases(vietTables, 'viet_to_ethnic');
    populateInducedPhrases(ethnicTables, 'ethnic_to_viet');

    const built: CorpusIndex = {
        sourceLength: corpus.length,
        fingerprint,
        vietTables,
        ethnicTables,
        vietTm: buildTmIndex(vietTmRecords),
        ethnicTm: buildTmIndex(ethnicTmRecords),
        vietLm,
        ethnicLm,
        alignment,
        ethnicHeadwords,
        vietHeadwords
    };

    corpusIndexCache.set(corpus, built);
    fastMutationTagCache.set(corpus, fastTag);
    return built;
}
