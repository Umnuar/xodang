import type { DictionaryEntry, SearchDirection } from '../dictionary.service';
import {
    buildAlignmentModel,
    buildLanguageModel,
    type BilingualSentenceTokens
} from './alignment-model';
import {
    cleanNormalizedPhraseKey,
    countCleanKeyWords,
    extractCleanTargetGlossesNormalized,
    extractCrossRefTargetNormalized,
    foldAlreadyNormalizedTmKey,
    foldCleanKeyToAscii,
    foldInternalHyphens,
    isAlreadyNormalizedSingleCleanTerm,
    isSkippableExample,
    normalizeAlreadyNormalizedTmKey,
    normalizeDenasalKey,
    normalizeDialectKey,
    normalizeOrthography,
    normalizePreglottalKey,
    tokenizeAlreadyFoldedLower,
    tokenizeAlreadyNormalizedLower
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

    let existingIdx = -1;
    for (let i = 0; i < bucket.length; i += 1) {
        if (bucket[i].targetKey === candidate.targetKey) {
            existingIdx = i;
            break;
        }
    }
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

function appendUniqueGlosses(
    sensesMap: Map<string, string[]>,
    sensesSeenMap: Map<string, Set<string>>,
    key: string,
    glosses: string[]
): void {
    if (!key || glosses.length === 0) return;
    let bucket = sensesMap.get(key);
    if (!bucket) {
        sensesMap.set(key, glosses.slice());
        return;
    }

    let seen = sensesSeenMap.get(key);
    if (!seen) {
        seen = new Set<string>();
        for (let j = 0; j < bucket.length; j += 1) {
            const gk = cleanNormalizedPhraseKey(bucket[j]);
            if (gk) seen.add(gk);
        }
        sensesSeenMap.set(key, seen);
    }

    for (let i = 0; i < glosses.length; i += 1) {
        const gloss = glosses[i];
        const glossKey = cleanNormalizedPhraseKey(gloss);
        if (!glossKey || seen.has(glossKey)) continue;
        seen.add(glossKey);
        bucket.push(gloss);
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
    normViet: string,
    ethnicExactConcrete: Map<string, DictionaryEntry>,
    ethnicExactAny: Map<string, DictionaryEntry>,
    ethnicHeadwords: Set<string>,
    vietHeadwords: Set<string>
): DictionaryEntry | null {
    const firstRef = extractCrossRefTargetNormalized(normViet, ethnicHeadwords, vietHeadwords);
    if (!firstRef) return entry;

    const visited = new Set<DictionaryEntry>();
    visited.add(entry);
    let current: DictionaryEntry | undefined =
        ethnicExactConcrete.get(cleanNormalizedPhraseKey(firstRef)) ||
        ethnicExactAny.get(cleanNormalizedPhraseKey(firstRef));
    if (!current || current === entry) return null;

    const MAX_HOPS = 12;
    for (let hop = 1; hop <= MAX_HOPS; hop += 1) {
        if (visited.has(current)) return null;
        visited.add(current);

        const refTarget = extractCrossRefTargetNormalized(
            normalizeOrthography(current.viet).trim(),
            ethnicHeadwords,
            vietHeadwords
        );
        if (!refTarget) return current;
        if (hop === MAX_HOPS) return null;

        const refKey = cleanNormalizedPhraseKey(refTarget);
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
    const tgtTokens = candidate.targetTokens;
    const alignSignal =
        tgtTokens.length > 0
            ? alignment.getPhrasePriorSignal(direction, sourceKey, tgtTokens)
            : 0;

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
                const gk = cleanNormalizedPhraseKey(existing[i]);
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

    // Pass 1: Normalize headwords ONCE per entry and collect headword sets + cached cleaned keys
    const nEntries = corpus.length;
    const normViets: string[] = new Array(nEntries);
    const normEthnics: string[] = new Array(nEntries);
    const normVov4s: string[] = new Array(nEntries);
    const vietPartKeys: Array<string[] | undefined> = new Array(nEntries);
    const ethPartKeys: Array<string[] | undefined> = new Array(nEntries);
    const vov4PartKeys: Array<string[] | undefined> = new Array(nEntries);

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

    const MULTI_PART_SEP = /[;,/]/;
    const extractSourceKeysOnce = (normRaw: string): string[] => {
        const fullKey = cleanNormalizedPhraseKey(normRaw);
        const list: string[] = [];
        if (fullKey) list.push(fullKey);
        if (MULTI_PART_SEP.test(normRaw)) {
            const parts = normRaw.split(MULTI_PART_SEP);
            for (let p = 0; p < parts.length; p += 1) {
                const pk = cleanNormalizedPhraseKey(parts[p]);
                if (pk && list.indexOf(pk) < 0) list.push(pk);
            }
        }
        return list;
    };

    for (let idx = 0; idx < nEntries; idx += 1) {
        const entry = corpus[idx];
        if (!entry || !entry.viet || !entry.ethnic) continue;

        const normViet = normalizeOrthography(entry.viet).trim();
        const normEth = normalizeOrthography(entry.ethnic).trim();
        if (!normViet || !normEth) continue;
        normViets[idx] = normViet;
        normEthnics[idx] = normEth;

        const vKeys = extractSourceKeysOnce(normViet);
        vietPartKeys[idx] = vKeys;
        for (let i = 0; i < vKeys.length; i += 1) vietHeadwords.add(vKeys[i]);

        const eKeys = extractSourceKeysOnce(normEth);
        ethPartKeys[idx] = eKeys;
        for (let i = 0; i < eKeys.length; i += 1) {
            const k = eKeys[i];
            ethnicHeadwords.add(k);
            if (!ethnicExactAny.has(k)) ethnicExactAny.set(k, entry);
        }

        if (entry.vov4Variant) {
            const normVov4 = normalizeOrthography(entry.vov4Variant).trim();
            if (normVov4) {
                normVov4s[idx] = normVov4;
                const bKeys = extractSourceKeysOnce(normVov4);
                vov4PartKeys[idx] = bKeys;
                for (let i = 0; i < bKeys.length; i += 1) {
                    const k = bKeys[i];
                    ethnicHeadwords.add(k);
                    if (!ethnicExactAny.has(k)) ethnicExactAny.set(k, entry);
                }
            }
        }
    }

    // Populate concrete (non-cross-ref) ethnic headword map and cache cross-ref flag per entry
    const isCrossRefEntry = new Uint8Array(nEntries);
    for (let idx = 0; idx < nEntries; idx += 1) {
        const normViet = normViets[idx];
        if (!normViet) continue;
        if (extractCrossRefTargetNormalized(normViet, ethnicHeadwords, vietHeadwords)) {
            isCrossRefEntry[idx] = 1;
            continue;
        }
        const entry = corpus[idx];
        const eKeys = ethPartKeys[idx];
        if (eKeys) {
            for (let i = 0; i < eKeys.length; i += 1) {
                const k = eKeys[i];
                if (!ethnicExactConcrete.has(k)) ethnicExactConcrete.set(k, entry);
            }
        }
        const bKeys = vov4PartKeys[idx];
        if (bKeys) {
            for (let i = 0; i < bKeys.length; i += 1) {
                const k = bKeys[i];
                if (!ethnicExactConcrete.has(k)) ethnicExactConcrete.set(k, entry);
            }
        }
    }

    // Pass 2: Extract clean bilingual examples for IBM1 alignment, Target LMs, and TM
    // Single normalization + single diacritic-folding pass per example sentence (zero redundant NFC/NFD!)
    const entryExVietTokens: string[][] = new Array(nEntries);
    const entryExEthnicTokens: string[][] = new Array(nEntries);

    for (let idx = 0; idx < nEntries; idx += 1) {
        if (!normViets[idx]) continue;
        const entry = corpus[idx];

        const hasAudio = Boolean(entry.driveId && entry.driveId.trim());
        const exPairs = extractExamplePairs(entry);
        if (exPairs.length === 0) continue;

        const vCollected: string[] = [];
        const xCollected: string[] = [];

        for (let j = 0; j < exPairs.length; j += 1) {
            const pair = exPairs[j];
            const vTmKey = normalizeAlreadyNormalizedTmKey(pair.viet);
            const xTmKey = normalizeAlreadyNormalizedTmKey(pair.ethnic);
            if (!vTmKey || !xTmKey) continue;

            const vFoldKey = foldAlreadyNormalizedTmKey(vTmKey);
            const xFoldKey = foldAlreadyNormalizedTmKey(xTmKey);
            const vNormToks = tokenizeAlreadyNormalizedLower(vTmKey);
            const xNormToks = tokenizeAlreadyNormalizedLower(xTmKey);
            const vFoldToks = tokenizeAlreadyFoldedLower(vFoldKey);
            const xFoldToks = tokenizeAlreadyFoldedLower(xFoldKey);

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
                sourceFoldedKey: vFoldKey,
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
                sourceFoldedKey: xFoldKey,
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
    const vietSensesSeen = new Map<string, Set<string>>();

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
    const ethnicSensesSeen = new Map<string, Set<string>>();

    const buildContextSig = (tokens: string[]): Map<string, number> => {
        if (tokens.length === 0) return EMPTY_CONTEXT_SIG;
        const sig = new Map<string, number>();
        for (let i = 0; i < tokens.length; i += 1) {
            const tok = tokens[i];
            sig.set(tok, (sig.get(tok) || 0) + 1);
        }
        return sig;
    };

    const registerEntryVariants = (
        normalizedSource: string,
        normalizedTarget: string,
        entry: DictionaryEntry,
        tables: DirectionalPhraseTables,
        sensesSeen: Map<string, Set<string>>,
        direction: SearchDirection,
        corpusOrder: number,
        exampleSourceTokens: string[],
        baseContextSig: Map<string, number>,
        cachedSourceKeys?: string[]
    ) => {
        if (!normalizedSource || !normalizedTarget) return;

        const isE2V = direction === 'ethnic_to_viet';
        const targetGlosses = extractCleanTargetGlossesNormalized(
            normalizedTarget,
            isE2V,
            ethnicHeadwords,
            vietHeadwords
        );
        if (targetGlosses.length === 0) return;

        const primaryTarget = targetGlosses[0];
        const primaryTargetKey = cleanNormalizedPhraseKey(primaryTarget);
        if (!primaryTargetKey) return;

        let sourceKeysList: string[];
        let fullKey: string;
        if (cachedSourceKeys && cachedSourceKeys.length > 0) {
            sourceKeysList = cachedSourceKeys;
            fullKey = cachedSourceKeys[0];
        } else {
            sourceKeysList = extractSourceKeysOnce(normalizedSource);
            fullKey = sourceKeysList[0] || '';
        }

        if (isE2V && fullKey && normalizedSource.includes('(') && exampleSourceTokens.length > 0) {
            const headword = fullKey.split(' ');
            const example = ` ${exampleSourceTokens.join(' ')} `;
            let copied = false;
            for (const [, spelling] of normalizedSource.matchAll(/\(([^()]*)\)/g)) {
                const alias = cleanNormalizedPhraseKey(spelling);
                if (!alias || !example.includes(` ${alias} `)) continue;
                const words = alias.split(' ');
                const sameShape = words.length === headword.length && words.every((word, i) => {
                    const left = normalizeDialectKey(word);
                    const right = normalizeDialectKey(headword[i]);
                    return left === right ||
                        (/[ăĕĭŏŭ]$/u.test(word) && left === right.replace(/(?:ng|[mn])$/, ''));
                });
                if (sameShape && sourceKeysList.indexOf(alias) < 0) {
                    if (!copied) {
                        sourceKeysList = sourceKeysList.slice();
                        copied = true;
                    }
                    sourceKeysList.push(alias);
                }
            }
        }

        const hasAudio = Boolean(entry.driveId && entry.driveId.trim());
        const sourceIsClean = isAlreadyNormalizedSingleCleanTerm(normalizedSource);
        const targetIsClean = isAlreadyNormalizedSingleCleanTerm(normalizedTarget);
        const targetTokens = tokenizeAlreadyNormalizedLower(primaryTargetKey);
        const targetWordCount = countCleanKeyWords(primaryTargetKey);

        for (let sIdx = 0; sIdx < sourceKeysList.length; sIdx += 1) {
            const key = sourceKeysList[sIdx];
            const wc = countCleanKeyWords(key);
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
            appendUniqueGlosses(tables.senses, sensesSeen, key, targetGlosses);

            if (key.indexOf('-') >= 0) {
                const hyphenKey = foldInternalHyphens(key);
                if (hyphenKey && hyphenKey !== key) {
                    addCandidateToMap(tables.hyphen, hyphenKey, candidate);
                }
            }

            if (isE2V) {
                if (tables.preglottal && (key.indexOf('ƀ') >= 0 || key.indexOf("'") >= 0)) {
                    const preglottalKey = normalizePreglottalKey(key);
                    if (preglottalKey && preglottalKey !== key) {
                        addCandidateToMap(tables.preglottal, preglottalKey, candidate);
                    }
                }

                if (tables.dialect) {
                    const dialectKey = normalizeDialectKey(key);
                    if (dialectKey && dialectKey !== key) {
                        addCandidateToMap(tables.dialect, dialectKey, candidate);
                    }
                }

                if (tables.denasal) {
                    const denasalKey = normalizeDenasalKey(key);
                    if (denasalKey && denasalKey !== key) {
                        addCandidateToMap(tables.denasal, denasalKey, candidate);
                    }
                }
            }

            const folded = foldCleanKeyToAscii(key);
            if (folded) {
                addCandidateToMap(tables.folded, folded, candidate);
            }
        }
    };

    const EMPTY_TOKENS: string[] = [];
    for (let idx = 0; idx < nEntries; idx += 1) {
        const normViet = normViets[idx];
        if (!normViet) continue;
        const entry = corpus[idx];
        const normEth = normEthnics[idx];
        const normVov4 = normVov4s[idx];

        const exVietTokens = entryExVietTokens[idx] || EMPTY_TOKENS;
        const exEthnicTokens = entryExEthnicTokens[idx] || EMPTY_TOKENS;

        if (isCrossRefEntry[idx] === 0) {
            // Fast path: non-cross-ref entry (99%+ of corpus) — skip resolveCrossReferenceEntry completely!
            registerEntryVariants(
                normViet,
                normEth,
                entry,
                vietTables,
                vietSensesSeen,
                'viet_to_ethnic',
                idx,
                exVietTokens,
                buildContextSig(exVietTokens),
                vietPartKeys[idx]
            );
            registerEntryVariants(
                normEth,
                normViet,
                entry,
                ethnicTables,
                ethnicSensesSeen,
                'ethnic_to_viet',
                idx,
                exEthnicTokens,
                buildContextSig(exEthnicTokens),
                ethPartKeys[idx]
            );
            if (normVov4) {
                registerEntryVariants(
                    normVov4,
                    normViet,
                    entry,
                    ethnicTables,
                    ethnicSensesSeen,
                    'ethnic_to_viet',
                    idx,
                    exEthnicTokens,
                    buildContextSig(exEthnicTokens),
                    vov4PartKeys[idx]
                );
            }
        } else {
            // Structural cross-ref entry: resolve alias target for ethnic -> viet only
            const resolvedForE2V = resolveCrossReferenceEntry(
                entry,
                normViet,
                ethnicExactConcrete,
                ethnicExactAny,
                ethnicHeadwords,
                vietHeadwords
            );
            if (resolvedForE2V) {
                const targetViet = normalizeOrthography(resolvedForE2V.viet).trim();
                const targetEntry = resolvedForE2V === entry ? entry : resolvedForE2V;
                registerEntryVariants(
                    normEth,
                    targetViet,
                    targetEntry,
                    ethnicTables,
                    ethnicSensesSeen,
                    'ethnic_to_viet',
                    idx,
                    exEthnicTokens,
                    buildContextSig(exEthnicTokens),
                    ethPartKeys[idx]
                );
                if (normVov4) {
                    registerEntryVariants(
                        normVov4,
                        targetViet,
                        targetEntry,
                        ethnicTables,
                        ethnicSensesSeen,
                        'ethnic_to_viet',
                        idx,
                        exEthnicTokens,
                        buildContextSig(exEthnicTokens),
                        vov4PartKeys[idx]
                    );
                }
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
