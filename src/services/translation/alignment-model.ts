import type { SearchDirection } from '../dictionary.service';
import type {
    AlignmentModel,
    AlignmentScore,
    InducedLexiconEntry,
    InducedPhraseEntry,
    LanguageModel
} from './types';

export interface BilingualSentenceTokens {
    viet: string[];
    ethnic: string[];
    weight: number;
}

const MAX_EM_SENTENCE_LEN = 32;
const MAX_PHRASE_SENTENCE_LEN = 20;
const NULL_TOKEN_ID = 0;
const PI_NULL = 0.15; // Calibrated IBM Model 1 NULL alignment prior used consistently in EM and Viterbi

/**
 * Fast open-addressed integer hash table for (a, b) -> edgeId.
 * Zero object allocation in inner EM loops.
 */
const KEY_STRIDE = 1048576; // 2^20: safe exact integer key in Float64 up to 1,048,576 tokens per language

class PairEdgeTable {
    private keys: Float64Array;
    private values: Int32Array;
    private mask: number;
    public size = 0;
    public edgeA: Int32Array;
    public edgeB: Int32Array;
    public edgeCooc: Float32Array;
    public edgeLastStamp: Int32Array;

    constructor(initialCapacityPow2: number) {
        const cap = Math.max(256, initialCapacityPow2);
        this.keys = new Float64Array(cap).fill(-1);
        this.values = new Int32Array(cap).fill(-1);
        this.mask = cap - 1;
        const maxEdges = Math.max(128, cap >> 1);
        this.edgeA = new Int32Array(maxEdges);
        this.edgeB = new Int32Array(maxEdges);
        this.edgeCooc = new Float32Array(maxEdges);
        this.edgeLastStamp = new Int32Array(maxEdges);
    }

    private grow(): void {
        const newCap = this.keys.length * 2;
        const newMask = newCap - 1;
        const newKeys = new Float64Array(newCap).fill(-1);
        const newVals = new Int32Array(newCap).fill(-1);

        for (let i = 0; i < this.keys.length; i += 1) {
            const k = this.keys[i];
            if (k < 0) continue;
            const id = this.values[i];
            let slot = hashPair(this.edgeA[id], this.edgeB[id]) & newMask;
            while (newKeys[slot] >= 0) {
                slot = (slot + 1) & newMask;
            }
            newKeys[slot] = k;
            newVals[slot] = id;
        }

        this.keys = newKeys;
        this.values = newVals;
        this.mask = newMask;
    }

    private ensureEdgeCapacity(): void {
        if (this.size < this.edgeA.length) return;
        const nextLen = this.edgeA.length * 2;
        const nextA = new Int32Array(nextLen);
        const nextB = new Int32Array(nextLen);
        const nextC = new Float32Array(nextLen);
        const nextS = new Int32Array(nextLen);
        nextA.set(this.edgeA);
        nextB.set(this.edgeB);
        nextC.set(this.edgeCooc);
        nextS.set(this.edgeLastStamp);
        this.edgeA = nextA;
        this.edgeB = nextB;
        this.edgeCooc = nextC;
        this.edgeLastStamp = nextS;
    }

    public getOrAdd(a: number, b: number, weight: number, sentenceStamp: number): number {
        if (this.size * 10 >= this.keys.length * 7) {
            this.grow();
        }
        const key = a * KEY_STRIDE + b;
        let slot = hashPair(a, b) & this.mask;
        while (true) {
            const existing = this.keys[slot];
            if (existing === key) {
                const id = this.values[slot];
                // Count each (a, b) pair at most once per bilingual sentence so repeated tokens
                // within a single sentence never inflate independent sentence co-occurrence count.
                if (weight > 0 && this.edgeLastStamp[id] !== sentenceStamp) {
                    this.edgeLastStamp[id] = sentenceStamp;
                    this.edgeCooc[id] += weight;
                }
                return id;
            }
            if (existing < 0) {
                this.ensureEdgeCapacity();
                const id = this.size;
                this.size += 1;
                this.keys[slot] = key;
                this.values[slot] = id;
                this.edgeA[id] = a;
                this.edgeB[id] = b;
                this.edgeCooc[id] = weight;
                this.edgeLastStamp[id] = weight > 0 ? sentenceStamp : 0;
                return id;
            }
            slot = (slot + 1) & this.mask;
        }
    }

    public get(a: number, b: number): number {
        const key = a * KEY_STRIDE + b;
        let slot = hashPair(a, b) & this.mask;
        while (true) {
            const existing = this.keys[slot];
            if (existing === key) return this.values[slot];
            if (existing < 0) return -1;
            slot = (slot + 1) & this.mask;
        }
    }
}

function hashPair(a: number, b: number): number {
    let h = Math.imul(a ^ 0x9e3779b9, 0x45d9f3b) ^ Math.imul(b ^ 0x85ebca6b, 0x27d4eb2d);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    return (h ^ (h >>> 16)) >>> 0;
}

function nextPowerOf2(n: number): number {
    let p = 256;
    while (p < n) p <<= 1;
    return p;
}

/**
 * Builds an add-k smoothed unigram + bigram target language model purely from corpus text.
 */
export function buildLanguageModel(sequences: string[][]): LanguageModel {
    const unigramCounts = new Map<string, number>();
    const bigramCounts = new Map<string, number>();
    let totalTokens = 0;

    for (let i = 0; i < sequences.length; i += 1) {
        const seq = sequences[i];
        let prev = '^';
        for (let j = 0; j < seq.length; j += 1) {
            const tok = seq[j];
            if (!tok) continue;
            totalTokens += 1;
            unigramCounts.set(tok, (unigramCounts.get(tok) || 0) + 1);
            const bgKey = `${prev}\t${tok}`;
            bigramCounts.set(bgKey, (bigramCounts.get(bgKey) || 0) + 1);
            prev = tok;
        }
    }

    const vocabSize = Math.max(1, unigramCounts.size);
    const alphaUni = 0.5;
    const alphaBi = 0.15;
    const denomUni = totalTokens + alphaUni * (vocabSize + 1);

    const logUnigram = (token: string): number => {
        const count = unigramCounts.get(token) || 0;
        return Math.log((count + alphaUni) / denomUni);
    };

    const logBigram = (prevToken: string | null, token: string): number => {
        const prev = prevToken || '^';
        const prevCount = prev === '^' ? Math.max(1, sequences.length) : unigramCounts.get(prev) || 0;
        const uniProb = ((unigramCounts.get(token) || 0) + alphaUni) / denomUni;
        if (prevCount === 0) {
            return Math.log(uniProb);
        }
        const biCount = bigramCounts.get(`${prev}\t${token}`) || 0;
        // Backoff-interpolated bigram probability
        const lambda = prevCount / (prevCount + 4);
        const biProb = (biCount + alphaBi * uniProb * 10) / (prevCount + alphaBi * 10);
        return Math.log(Math.max(1e-9, lambda * biProb + (1 - lambda) * uniProb));
    };

    return {
        unigramCounts,
        bigramCounts,
        totalTokens,
        vocabSize,
        logUnigram,
        logBigram
    };
}

/**
 * Trains a fast, zero-hardcoded bidirectional IBM Model 1 + Dice/PMI alignment model
 * and sentence-level contextual co-occurrence index purely from corpus bilingual data.
 */
export function buildAlignmentModel(pairs: BilingualSentenceTokens[]): AlignmentModel {
    const emptyModel: AlignmentModel = {
        pairCount: 0,
        phraseInductionMs: 0,
        getScore: () => null,
        getPriorSignal: () => 0,
        getPhrasePriorSignal: () => 0,
        getNullProb: () => 0,
        getTopTargets: () => [],
        getInducedBestTarget: () => null,
        getInducedPhrases: () => [],
        getTokenContextAffinity: () => 0
    };

    if (pairs.length === 0) {
        return emptyModel;
    }

    const vVocab = new Map<string, number>([['__NULL__', NULL_TOKEN_ID]]);
    const xVocab = new Map<string, number>([['__NULL__', NULL_TOKEN_ID]]);
    const vWords: string[] = ['__NULL__'];
    const xWords: string[] = ['__NULL__'];

    const getVId = (w: string): number => {
        let id = vVocab.get(w);
        if (id === undefined) {
            id = vWords.length;
            vVocab.set(w, id);
            vWords.push(w);
        }
        return id;
    };

    const getXId = (w: string): number => {
        let id = xVocab.get(w);
        if (id === undefined) {
            id = xWords.length;
            xVocab.set(w, id);
            xWords.push(w);
        }
        return id;
    };

    // Deduplicate and encode pairs into integer ID arrays
    const encodedV: Int32Array[] = [];
    const encodedX: Int32Array[] = [];
    const pairWeights: number[] = [];
    let totalWeight = 0;

    for (let i = 0; i < pairs.length; i += 1) {
        const p = pairs[i];
        if (p.viet.length === 0 || p.ethnic.length === 0) continue;
        const vLen = Math.min(p.viet.length, MAX_EM_SENTENCE_LEN);
        const xLen = Math.min(p.ethnic.length, MAX_EM_SENTENCE_LEN);

        const vArr = new Int32Array(vLen);
        for (let j = 0; j < vLen; j += 1) vArr[j] = getVId(p.viet[j]);
        const xArr = new Int32Array(xLen);
        for (let j = 0; j < xLen; j += 1) xArr[j] = getXId(p.ethnic[j]);

        encodedV.push(vArr);
        encodedX.push(xArr);
        pairWeights.push(p.weight);
        totalWeight += p.weight;
    }

    const numPairs = encodedV.length;
    if (numPairs === 0) {
        return emptyModel;
    }

    const vSize = vWords.length;
    const xSize = xWords.length;
    const vDocFreq = new Float32Array(vSize);
    const xDocFreq = new Float32Array(xSize);

    // Estimate table capacity for unique (xId, vId) edges to avoid resize/rehash
    const estEdges = Math.min(524288, nextPowerOf2(Math.max(512, numPairs * 32)));
    const sharedEdges = new PairEdgeTable(estEdges);

    // Pre-allocate flat edge-ID buffers for both IBM1 directions so EM has ZERO hash lookups
    let totalSlotsX2V = 0;
    let totalSlotsV2X = 0;
    for (let p = 0; p < numPairs; p += 1) {
        const vLen = encodedV[p].length;
        const xLen = encodedX[p].length;
        totalSlotsX2V += vLen * (xLen + 1);
        totalSlotsV2X += xLen * (vLen + 1);
    }

    const flatX2V = new Int32Array(totalSlotsX2V);
    const flatV2X = new Int32Array(totalSlotsV2X);
    const xOutDeg = new Int32Array(xSize);
    const vOutDeg = new Int32Array(vSize);

    // Track unique-per-sentence co-occurrence for accurate Dice/PMI
    const seenV = new Int32Array(vSize);
    const seenX = new Int32Array(xSize);

    // Reusable scratch matrix to avoid a second hash lookup when filling flatV2X
    const pairEdgeMatrix = new Int32Array(MAX_EM_SENTENCE_LEN * MAX_EM_SENTENCE_LEN);

    let cursorX2V = 0;
    let cursorV2X = 0;

    for (let p = 0; p < numPairs; p += 1) {
        const vArr = encodedV[p];
        const xArr = encodedX[p];
        const vLen = vArr.length;
        const xLen = xArr.length;
        const w = pairWeights[p];
        const stamp = p + 1;

        for (let vi = 0; vi < vLen; vi += 1) {
            const vid = vArr[vi];
            if (seenV[vid] !== stamp) {
                seenV[vid] = stamp;
                vDocFreq[vid] += w;
            }
        }
        for (let xi = 0; xi < xLen; xi += 1) {
            const xid = xArr[xi];
            if (seenX[xid] !== stamp) {
                seenX[xid] = stamp;
                xDocFreq[xid] += w;
            }
        }

        // X -> V slots: for each target v, aligned to NULL (x=0) + each x in sentence
        for (let vi = 0; vi < vLen; vi += 1) {
            const vid = vArr[vi];
            const prevSize0 = sharedEdges.size;
            const nullEdge = sharedEdges.getOrAdd(NULL_TOKEN_ID, vid, 0, stamp);
            if (sharedEdges.size > prevSize0) xOutDeg[NULL_TOKEN_ID] += 1;
            flatX2V[cursorX2V++] = nullEdge;

            const rowOffset = vi * xLen;
            for (let xi = 0; xi < xLen; xi += 1) {
                const xid = xArr[xi];
                const prevSize = sharedEdges.size;
                const eid = sharedEdges.getOrAdd(xid, vid, w, stamp);
                if (sharedEdges.size > prevSize) {
                    xOutDeg[xid] += 1;
                    vOutDeg[vid] += 1;
                }
                flatX2V[cursorX2V++] = eid;
                pairEdgeMatrix[rowOffset + xi] = eid;
            }
        }

        // V -> X slots: reuse pre-resolved edge IDs from pairEdgeMatrix (zero hash lookups!)
        for (let xi = 0; xi < xLen; xi += 1) {
            const xid = xArr[xi];
            const prevSize0 = sharedEdges.size;
            const nullEdge = sharedEdges.getOrAdd(xid, NULL_TOKEN_ID, 0, stamp);
            if (sharedEdges.size > prevSize0) vOutDeg[NULL_TOKEN_ID] += 1;
            flatV2X[cursorV2X++] = nullEdge;

            for (let vi = 0; vi < vLen; vi += 1) {
                flatV2X[cursorV2X++] = pairEdgeMatrix[vi * xLen + xi];
            }
        }
    }

    const numEdges = sharedEdges.size;
    const edgeX = sharedEdges.edgeA;
    const edgeV = sharedEdges.edgeB;
    const edgeCooc = sharedEdges.edgeCooc;

    // Initialize probabilities uniformly over observed co-occurring targets
    const probX2V = new Float32Array(numEdges);
    const probV2X = new Float32Array(numEdges);
    for (let e = 0; e < numEdges; e += 1) {
        const xid = edgeX[e];
        const vid = edgeV[e];
        if (vid !== NULL_TOKEN_ID) {
            probX2V[e] = 1 / Math.max(1, xOutDeg[xid]);
        }
        if (xid !== NULL_TOKEN_ID) {
            probV2X[e] = 1 / Math.max(1, vOutDeg[vid]);
        }
    }

    const counts = new Float32Array(numEdges);
    const totalsX = new Float32Array(xSize);
    const totalsV = new Float32Array(vSize);
    const iterations = numPairs <= 4000 ? 3 : 2;

    // EM iterations for X -> V (ethnic -> viet) with calibrated NULL alignment prior PI_NULL
    for (let iter = 0; iter < iterations; iter += 1) {
        counts.fill(0);
        totalsX.fill(0);
        let c = 0;
        for (let p = 0; p < numPairs; p += 1) {
            const vLen = encodedV[p].length;
            const xLen = encodedX[p].length;
            const xLen1 = xLen + 1;
            const w = pairWeights[p];
            const realPrior = (1 - PI_NULL) / xLen;
            for (let vi = 0; vi < vLen; vi += 1) {
                const nullEid = flatX2V[c];
                let sum = PI_NULL * probX2V[nullEid];
                for (let xi = 1; xi < xLen1; xi += 1) {
                    sum += realPrior * probX2V[flatX2V[c + xi]];
                }
                if (sum > 0) {
                    const invSum = w / sum;
                    const nullDelta = PI_NULL * probX2V[nullEid] * invSum;
                    counts[nullEid] += nullDelta;
                    totalsX[NULL_TOKEN_ID] += nullDelta;
                    for (let xi = 1; xi < xLen1; xi += 1) {
                        const eid = flatX2V[c + xi];
                        const delta = realPrior * probX2V[eid] * invSum;
                        counts[eid] += delta;
                        totalsX[edgeX[eid]] += delta;
                    }
                }
                c += xLen1;
            }
        }
        for (let e = 0; e < numEdges; e += 1) {
            if (edgeV[e] === NULL_TOKEN_ID) continue;
            const tot = totalsX[edgeX[e]];
            probX2V[e] = tot > 0 ? counts[e] / tot : 0;
        }
    }

    // EM iterations for V -> X (viet -> ethnic) with calibrated NULL alignment prior PI_NULL
    for (let iter = 0; iter < iterations; iter += 1) {
        counts.fill(0);
        totalsV.fill(0);
        let c = 0;
        for (let p = 0; p < numPairs; p += 1) {
            const xLen = encodedX[p].length;
            const vLen = encodedV[p].length;
            const vLen1 = vLen + 1;
            const w = pairWeights[p];
            const realPrior = (1 - PI_NULL) / vLen;
            for (let xi = 0; xi < xLen; xi += 1) {
                const nullEid = flatV2X[c];
                let sum = PI_NULL * probV2X[nullEid];
                for (let vi = 1; vi < vLen1; vi += 1) {
                    sum += realPrior * probV2X[flatV2X[c + vi]];
                }
                if (sum > 0) {
                    const invSum = w / sum;
                    const nullDelta = PI_NULL * probV2X[nullEid] * invSum;
                    counts[nullEid] += nullDelta;
                    totalsV[NULL_TOKEN_ID] += nullDelta;
                    for (let vi = 1; vi < vLen1; vi += 1) {
                        const eid = flatV2X[c + vi];
                        const delta = realPrior * probV2X[eid] * invSum;
                        counts[eid] += delta;
                        totalsV[edgeV[eid]] += delta;
                    }
                }
                c += vLen1;
            }
        }
        for (let e = 0; e < numEdges; e += 1) {
            if (edgeX[e] === NULL_TOKEN_ID) continue;
            const tot = totalsV[edgeV[e]];
            probV2X[e] = tot > 0 ? counts[e] / tot : 0;
        }
    }

    // -------------------------------------------------------------------------
    // Symmetrized IBM1 Viterbi Alignment, P(NULL | token) & Statistical Phrase Induction
    // Walks flatX2V & flatV2X in lockstep in O(sum(m*n)) with zero hash lookups in alignment.
    // -------------------------------------------------------------------------
    const phraseStartMs = performance.now();

    const vUnalignedCount = new Float32Array(vSize);
    const xUnalignedCount = new Float32Array(xSize);
    const vNullPostSum = new Float32Array(vSize);
    const xNullPostSum = new Float32Array(xSize);
    const vEligibleOcc = new Float32Array(vSize);
    const xEligibleOcc = new Float32Array(xSize);

    // Pre-pass: compute eligible unigram, bigram & 2..3-gram document frequencies over the exact
    // eligible sentence population (1 <= len <= MAX_PHRASE_SENTENCE_LEN).
    // Any 2-gram with docFreq < 2 (or 3-gram whose component bigrams have docFreq < 2) can
    // mathematically never reach count >= 2, allowing us to skip >90% of windows with zero loss!
    // Dynamic collision-free strides for integer-packed 2-gram keys (safe up to ~94M vocab size)
    const vStride = Math.max(1, vSize);
    const xStride = Math.max(1, xSize);

    const vUniEligible = new Int32Array(vSize);
    const xUniEligible = new Int32Array(xSize);
    const vBigramEligible = new Map<number, number>();
    const xBigramEligible = new Map<number, number>();
    const vBigramDocFreq = new Map<number, number>();
    const xBigramDocFreq = new Map<number, number>();
    const vTrigramDocFreq = new Map<string, number>();
    const xTrigramDocFreq = new Map<string, number>();

    const seenBigramInSent = new Set<number>();
    const seenTrigramInSent = new Set<string>();

    for (let p = 0; p < numPairs; p += 1) {
        const vArr = encodedV[p];
        const xArr = encodedX[p];
        const vLen = vArr.length;
        const xLen = xArr.length;
        if (
            vLen === 0 ||
            xLen === 0 ||
            vLen > MAX_PHRASE_SENTENCE_LEN ||
            xLen > MAX_PHRASE_SENTENCE_LEN
        ) {
            continue;
        }
        for (let vi = 0; vi < vLen; vi += 1) {
            vUniEligible[vArr[vi]] += 1;
        }
        if (vLen >= 2) {
            seenBigramInSent.clear();
            for (let i = 0; i + 1 < vLen; i += 1) {
                const bg = vArr[i] * vStride + vArr[i + 1];
                vBigramEligible.set(bg, (vBigramEligible.get(bg) || 0) + 1);
                if (!seenBigramInSent.has(bg)) {
                    seenBigramInSent.add(bg);
                    vBigramDocFreq.set(bg, (vBigramDocFreq.get(bg) || 0) + 1);
                }
            }
        }
        for (let xi = 0; xi < xLen; xi += 1) {
            xUniEligible[xArr[xi]] += 1;
        }
        if (xLen >= 2) {
            seenBigramInSent.clear();
            for (let i = 0; i + 1 < xLen; i += 1) {
                const bg = xArr[i] * xStride + xArr[i + 1];
                xBigramEligible.set(bg, (xBigramEligible.get(bg) || 0) + 1);
                if (!seenBigramInSent.has(bg)) {
                    seenBigramInSent.add(bg);
                    xBigramDocFreq.set(bg, (xBigramDocFreq.get(bg) || 0) + 1);
                }
            }
        }
    }

    // Second tiny pass ONLY for trigrams whose both constituent bigrams have docFreq >= 2
    for (let p = 0; p < numPairs; p += 1) {
        const vArr = encodedV[p];
        const xArr = encodedX[p];
        const vLen = vArr.length;
        const xLen = xArr.length;
        if (
            vLen === 0 ||
            xLen === 0 ||
            vLen > MAX_PHRASE_SENTENCE_LEN ||
            xLen > MAX_PHRASE_SENTENCE_LEN
        ) {
            continue;
        }
        if (vLen >= 3) {
            seenTrigramInSent.clear();
            for (let i = 0; i + 2 < vLen; i += 1) {
                if (
                    (vBigramDocFreq.get(vArr[i] * vStride + vArr[i + 1]) || 0) < 2 ||
                    (vBigramDocFreq.get(vArr[i + 1] * vStride + vArr[i + 2]) || 0) < 2
                ) {
                    continue;
                }
                const tg = `${vArr[i]},${vArr[i + 1]},${vArr[i + 2]}`;
                if (!seenTrigramInSent.has(tg)) {
                    seenTrigramInSent.add(tg);
                    vTrigramDocFreq.set(tg, (vTrigramDocFreq.get(tg) || 0) + 1);
                }
            }
        }
        if (xLen >= 3) {
            seenTrigramInSent.clear();
            for (let i = 0; i + 2 < xLen; i += 1) {
                if (
                    (xBigramDocFreq.get(xArr[i] * xStride + xArr[i + 1]) || 0) < 2 ||
                    (xBigramDocFreq.get(xArr[i + 1] * xStride + xArr[i + 2]) || 0) < 2
                ) {
                    continue;
                }
                const tg = `${xArr[i]},${xArr[i + 1]},${xArr[i + 2]}`;
                if (!seenTrigramInSent.has(tg)) {
                    seenTrigramInSent.add(tg);
                    xTrigramDocFreq.set(tg, (xTrigramDocFreq.get(tg) || 0) + 1);
                }
            }
        }
    }

    interface RawPhraseAcc {
        srcIds: number[];
        tgtIds: number[];
        count: number;
        nullBoundaryCount: number;
        coreLexSum: number;
        omittedPosMask: number;
    }
    const v2xPhraseAcc = new Map<string, RawPhraseAcc>();
    const x2vPhraseAcc = new Map<string, RawPhraseAcc>();

    // Reusable per-sentence scratch buffers (zero inner allocations)
    const bestXForV = new Int32Array(MAX_PHRASE_SENTENCE_LEN);
    const bestVForX = new Int32Array(MAX_PHRASE_SENTENCE_LEN);
    const bestXPost = new Float32Array(MAX_PHRASE_SENTENCE_LEN);
    const secondXPost = new Float32Array(MAX_PHRASE_SENTENCE_LEN);
    const bestVPost = new Float32Array(MAX_PHRASE_SENTENCE_LEN);
    const secondVPost = new Float32Array(MAX_PHRASE_SENTENCE_LEN);
    const vToXNullPost = new Float32Array(MAX_PHRASE_SENTENCE_LEN);
    const xToVNullPost = new Float32Array(MAX_PHRASE_SENTENCE_LEN);

    // Bitmask alignment matrices (MAX_PHRASE_SENTENCE_LEN <= 20 fits safely in 32-bit int!)
    const vLinksMask = new Int32Array(MAX_PHRASE_SENTENCE_LEN);
    const xLinksMask = new Int32Array(MAX_PHRASE_SENTENCE_LEN);
    const vMutualMask = new Int32Array(MAX_PHRASE_SENTENCE_LEN);
    const xMutualMask = new Int32Array(MAX_PHRASE_SENTENCE_LEN);
    const pairBiScore = new Float32Array(MAX_PHRASE_SENTENCE_LEN * MAX_PHRASE_SENTENCE_LEN);
    const pairFwdX2V = new Float32Array(MAX_PHRASE_SENTENCE_LEN * MAX_PHRASE_SENTENCE_LEN);
    const pairFwdV2X = new Float32Array(MAX_PHRASE_SENTENCE_LEN * MAX_PHRASE_SENTENCE_LEN);

    const seenPairKeySet = new Set<string>();

    const GROW_POST_MIN = 0.45;
    const GROW_MARGIN_MIN = 1.35;

    let cX2V = 0;
    let cV2X = 0;

    for (let p = 0; p < numPairs; p += 1) {
        const vArr = encodedV[p];
        const xArr = encodedX[p];
        const vLen = vArr.length;
        const xLen = xArr.length;
        const stepX2V = vLen * (xLen + 1);
        const stepV2X = xLen * (vLen + 1);

        if (
            vLen === 0 ||
            xLen === 0 ||
            vLen > MAX_PHRASE_SENTENCE_LEN ||
            xLen > MAX_PHRASE_SENTENCE_LEN
        ) {
            cX2V += stepX2V;
            cV2X += stepV2X;
            continue;
        }

        const w = pairWeights[p];
        const realPriorX = (1 - PI_NULL) / xLen;
        const realPriorV = (1 - PI_NULL) / vLen;

        // 1. Walk X -> V directional row: best X for each V (including calibrated NULL)
        for (let vi = 0; vi < vLen; vi += 1) {
            const rowBase = cX2V + vi * (xLen + 1);
            const nullW = PI_NULL * probX2V[flatX2V[rowBase]];
            let sum = nullW;
            let top1W = nullW;
            let top2W = 0;
            let bestXi = -1;

            const matRow = vi * xLen;
            for (let xi = 0; xi < xLen; xi += 1) {
                const eid = flatX2V[rowBase + 1 + xi];
                const pX2V = probX2V[eid];
                const pV2X = probV2X[eid];
                pairFwdX2V[matRow + xi] = pX2V;
                pairFwdV2X[matRow + xi] = pV2X;
                const prod = pX2V * pV2X;
                pairBiScore[matRow + xi] = prod > 0 ? Math.sqrt(prod) : 0;

                const scoreW = realPriorX * pX2V;
                sum += scoreW;
                if (scoreW > top1W) {
                    top2W = top1W;
                    top1W = scoreW;
                    bestXi = xi;
                } else if (scoreW > top2W) {
                    top2W = scoreW;
                }
            }

            const invSum = sum > 0 ? 1 / sum : 0;
            bestXForV[vi] = bestXi;
            bestXPost[vi] = top1W * invSum;
            secondXPost[vi] = top2W * invSum;
            vToXNullPost[vi] = nullW * invSum;
        }

        // 2. Walk V -> X directional row: best V for each X (including calibrated NULL)
        for (let xi = 0; xi < xLen; xi += 1) {
            const rowBase = cV2X + xi * (vLen + 1);
            const nullW = PI_NULL * probV2X[flatV2X[rowBase]];
            let sum = nullW;
            let top1W = nullW;
            let top2W = 0;
            let bestVi = -1;

            for (let vi = 0; vi < vLen; vi += 1) {
                const eid = flatV2X[rowBase + 1 + vi];
                const scoreW = realPriorV * probV2X[eid];
                sum += scoreW;
                if (scoreW > top1W) {
                    top2W = top1W;
                    top1W = scoreW;
                    bestVi = vi;
                } else if (scoreW > top2W) {
                    top2W = scoreW;
                }
            }

            const invSum = sum > 0 ? 1 / sum : 0;
            bestVForX[xi] = bestVi;
            bestVPost[xi] = top1W * invSum;
            secondVPost[xi] = top2W * invSum;
            xToVNullPost[xi] = nullW * invSum;
        }

        cX2V += stepX2V;
        cV2X += stepV2X;

        // 3. Symmetrized alignment: Intersection + controlled adjacent 1-endpoint grow from union
        for (let vi = 0; vi < vLen; vi += 1) {
            vLinksMask[vi] = 0;
            vMutualMask[vi] = 0;
        }
        for (let xi = 0; xi < xLen; xi += 1) {
            xLinksMask[xi] = 0;
            xMutualMask[xi] = 0;
        }

        const addSymLink = (vi: number, xi: number) => {
            vLinksMask[vi] |= 1 << xi;
            xLinksMask[xi] |= 1 << vi;
        };

        // Intersection (mutual best links)
        for (let vi = 0; vi < vLen; vi += 1) {
            const xi = bestXForV[vi];
            if (xi >= 0 && bestVForX[xi] === vi) {
                addSymLink(vi, xi);
                vMutualMask[vi] |= 1 << xi;
                xMutualMask[xi] |= 1 << vi;
            }
        }

        // Controlled grow from union:
        // (a) Both endpoints free with strong directional posterior + margin
        for (let vi = 0; vi < vLen; vi += 1) {
            const xi = bestXForV[vi];
            if (
                xi >= 0 &&
                vLinksMask[vi] === 0 &&
                xLinksMask[xi] === 0 &&
                bestXPost[vi] >= GROW_POST_MIN &&
                bestXPost[vi] >= secondXPost[vi] * GROW_MARGIN_MIN &&
                pairBiScore[vi * xLen + xi] >= 0.16
            ) {
                addSymLink(vi, xi);
            }
        }
        for (let xi = 0; xi < xLen; xi += 1) {
            const vi = bestVForX[xi];
            if (
                vi >= 0 &&
                xLinksMask[xi] === 0 &&
                vLinksMask[vi] === 0 &&
                bestVPost[xi] >= GROW_POST_MIN &&
                bestVPost[xi] >= secondVPost[xi] * GROW_MARGIN_MIN &&
                pairBiScore[vi * xLen + xi] >= 0.16
            ) {
                addSymLink(vi, xi);
            }
        }

        // (b) Adjacent 1-endpoint grow from union to recover genuine 2-to-1 / 1-to-2 phrases
        //     ONLY when the newly covered endpoint has strong posterior + margin AND strong lexical
        //     support AND no unaligned target token sits immediately on the corresponding boundary side.
        for (let vi = 0; vi < vLen; vi += 1) {
            const xi = bestXForV[vi];
            if (xi < 0 || vLinksMask[vi] !== 0) continue;
            const adjLeft = vi + 1 < vLen && (vLinksMask[vi + 1] & (1 << xi)) !== 0;
            const adjRight = vi > 0 && (vLinksMask[vi - 1] & (1 << xi)) !== 0;
            if (!adjLeft && !adjRight) continue;
            if (adjLeft && xi > 0 && xLinksMask[xi - 1] === 0) continue;
            if (adjRight && xi + 1 < xLen && xLinksMask[xi + 1] === 0) continue;
            if (
                bestXPost[vi] >= 0.52 &&
                bestXPost[vi] >= secondXPost[vi] * 1.5 &&
                pairFwdX2V[vi * xLen + xi] >= 0.2 &&
                pairBiScore[vi * xLen + xi] >= 0.22
            ) {
                addSymLink(vi, xi);
            }
        }
        for (let xi = 0; xi < xLen; xi += 1) {
            const vi = bestVForX[xi];
            if (vi < 0 || xLinksMask[xi] !== 0) continue;
            const adjLeft = xi + 1 < xLen && (xLinksMask[xi + 1] & (1 << vi)) !== 0;
            const adjRight = xi > 0 && (xLinksMask[xi - 1] & (1 << vi)) !== 0;
            if (!adjLeft && !adjRight) continue;
            if (adjLeft && vi > 0 && vLinksMask[vi - 1] === 0) continue;
            if (adjRight && vi + 1 < vLen && vLinksMask[vi + 1] === 0) continue;
            if (
                bestVPost[xi] >= 0.52 &&
                bestVPost[xi] >= secondVPost[xi] * 1.5 &&
                pairFwdV2X[vi * xLen + xi] >= 0.2 &&
                pairBiScore[vi * xLen + xi] >= 0.22
            ) {
                addSymLink(vi, xi);
            }
        }

        // 4. Accumulate token-level NULL stats on eligible population
        const stampUnal = p + 1 + numPairs * 3;
        for (let vi = 0; vi < vLen; vi += 1) {
            const vid = vArr[vi];
            if (seenV[vid] !== stampUnal) {
                seenV[vid] = stampUnal;
                vEligibleOcc[vid] += w;
                vNullPostSum[vid] += vToXNullPost[vi] * w;
                if (vLinksMask[vi] === 0) {
                    vUnalignedCount[vid] += w;
                }
            }
        }
        for (let xi = 0; xi < xLen; xi += 1) {
            const xid = xArr[xi];
            if (seenX[xid] !== stampUnal) {
                seenX[xid] = stampUnal;
                xEligibleOcc[xid] += w;
                xNullPostSum[xid] += xToVNullPost[xi] * w;
                if (xLinksMask[xi] === 0) {
                    xUnalignedCount[xid] += w;
                }
            }
        }

        // Helper to extract consistent 2..3-word contiguous phrases in one direction
        const extractDirectionPhrases = (
            srcArr: Int32Array,
            tgtArr: Int32Array,
            srcLen: number,
            tgtLen: number,
            srcMask: Int32Array,
            tgtMask: Int32Array,
            srcMutual: Int32Array,
            srcStride: number,
            srcBigramDF: Map<number, number>,
            srcTrigramDF: Map<string, number>,
            accMap: Map<string, RawPhraseAcc>,
            isVietSrc: boolean
        ) => {
            if (srcLen < 2 || tgtLen < 1) return;
            seenPairKeySet.clear();

            let alignedTgtTotal = 0;
            for (let j = 0; j < tgtLen; j += 1) {
                if (tgtMask[j] !== 0) alignedTgtTotal += 1;
            }

            for (let i1 = 0; i1 + 1 < srcLen; i1 += 1) {
                const bg01 = srcArr[i1] * srcStride + srcArr[i1 + 1];
                if ((srcBigramDF.get(bg01) || 0) < 2) continue;

                for (let len = 2; len <= 3 && i1 + len <= srcLen; len += 1) {
                    const i2 = i1 + len - 1;
                    // Fast exit: if no source token in [i1..i2] is aligned, skip before any DF/string work
                    if (
                        srcMask[i1] === 0 &&
                        srcMask[i1 + 1] === 0 &&
                        (len === 2 || srcMask[i2] === 0)
                    ) {
                        continue;
                    }
                    if (len === 3) {
                        const bg12 = srcArr[i1 + 1] * srcStride + srcArr[i1 + 2];
                        if ((srcBigramDF.get(bg12) || 0) < 2) continue;
                    }

                    let minJ = tgtLen;
                    let maxJ = -1;
                    let alignedSrcCount = 0;
                    let coreMinI = srcLen;
                    let coreMaxI = -1;
                    let coreLexSum = 0;
                    let coreLinkCount = 0;

                    for (let i = i1; i <= i2; i += 1) {
                        const mask = srcMask[i];
                        if (mask === 0) continue;
                        alignedSrcCount += 1;
                        if (i < coreMinI) coreMinI = i;
                        if (i > coreMaxI) coreMaxI = i;
                        for (let j = 0; j < tgtLen; j += 1) {
                            if ((mask & (1 << j)) !== 0) {
                                if (j < minJ) minJ = j;
                                if (j > maxJ) maxJ = j;
                                const bi = isVietSrc
                                    ? pairBiScore[i * xLen + j]
                                    : pairBiScore[j * xLen + i];
                                coreLexSum += bi;
                                coreLinkCount += 1;
                            }
                        }
                    }

                    if (alignedSrcCount === 0 || maxJ < minJ || coreLinkCount === 0) continue;
                    const outLen = maxJ - minJ + 1;
                    if (outLen < 1 || outLen > 3) continue;

                    // Consistency: NO target token in [minJ..maxJ] may link outside [i1..i2]
                    const spanSrcBitMask = ((1 << len) - 1) << i1;
                    const spanTgtBitMask = ((1 << outLen) - 1) << minJ;
                    let consistent = true;
                    let unalignedInsideTgt = false;
                    for (let j = minJ; j <= maxJ; j += 1) {
                        const tm = tgtMask[j];
                        if (tm === 0) {
                            unalignedInsideTgt = true;
                        } else if ((tm & ~spanSrcBitMask) !== 0) {
                            consistent = false;
                            break;
                        }
                    }
                    if (!consistent) continue;

                    const hasNullBoundary = alignedSrcCount < len;
                    const isCompressing = hasNullBoundary || outLen < len;
                    if (isCompressing) {
                        // Do not allow dropping/compressing source words when target span has holes
                        if (unalignedInsideTgt) continue;
                        // Require reasonably aligned target sentence so noisy/unaligned sentences don't leak
                        if (alignedTgtTotal < Math.max(1, Math.ceil(tgtLen * 0.6))) continue;

                        // Directional Lost-Translation Guard (applies to ALL compressing spans,
                        // covering both unaligned boundary tokens and 2-to-1 grown tokens!):
                        // Check ALL target tokens OUTSIDE [minJ..maxJ] — both unaligned AND aligned
                        // to another source word — so a content word whose translation appears elsewhere
                        // in the target sentence can never be silently dropped.
                        const srcWordList = isVietSrc ? vWords : xWords;
                        const tgtWordList = isVietSrc ? xWords : vWords;
                        let lostTranslation = false;
                        for (let i = i1; i <= i2; i += 1) {
                            const isUnaligned = srcMask[i] === 0;
                            const isNonMutual = (srcMutual[i] & spanTgtBitMask) === 0;
                            if (!isUnaligned && !isNonMutual) continue;

                            const omittedWord = srcWordList[srcArr[i]];
                            for (let j = 0; j < tgtLen; j += 1) {
                                if (j >= minJ && j <= maxJ) continue;

                                // Copied content literal present outside [minJ..maxJ] is never a drop
                                if (omittedWord === tgtWordList[tgtArr[j]]) {
                                    lostTranslation = true;
                                    break;
                                }

                                const fwd = isVietSrc
                                    ? pairFwdV2X[i * xLen + j]
                                    : pairFwdX2V[j * xLen + i];
                                const rev = isVietSrc
                                    ? pairFwdX2V[i * xLen + j]
                                    : pairFwdV2X[j * xLen + i];
                                const bi = isVietSrc
                                    ? pairBiScore[i * xLen + j]
                                    : pairBiScore[j * xLen + i];

                                if (tgtMask[j] === 0) {
                                    // Unaligned target token: veto on bidirectional affinity or same-side neighbor
                                    if (
                                        bi >= 0.14 ||
                                        (fwd >= 0.25 && rev >= 0.06) ||
                                        (rev >= 0.25 && fwd >= 0.06)
                                    ) {
                                        lostTranslation = true;
                                        break;
                                    }
                                    const onLeftSide =
                                        (isUnaligned ? i < coreMinI : i === i1) && j === minJ - 1;
                                    const onRightSide =
                                        (isUnaligned ? i > coreMaxI : i === i2) && j === maxJ + 1;
                                    if (onLeftSide || onRightSide) {
                                        lostTranslation = true;
                                        break;
                                    }
                                } else {
                                    // Target token aligned to a different source token outside [i1..i2]:
                                    // veto if it is a strong lexical translation of our dropped/compressed token!
                                    if (bi >= 0.16 || (fwd >= 0.28 && rev >= 0.08)) {
                                        lostTranslation = true;
                                        break;
                                    }
                                }
                            }
                            if (lostTranslation) break;
                        }
                        if (lostTranslation) continue;
                    }

                    // Only allocate string keys AFTER all alignment, consistency & guard filters pass!
                    const srcKey =
                        len === 2
                            ? `${srcArr[i1]},${srcArr[i1 + 1]}`
                            : `${srcArr[i1]},${srcArr[i1 + 1]},${srcArr[i1 + 2]}`;
                    if (len === 3 && (srcTrigramDF.get(srcKey) || 0) < 2) continue;

                    const tgtKey =
                        outLen === 1
                            ? `${tgtArr[minJ]}`
                            : outLen === 2
                              ? `${tgtArr[minJ]},${tgtArr[minJ + 1]}`
                              : `${tgtArr[minJ]},${tgtArr[minJ + 1]},${tgtArr[minJ + 2]}`;
                    const fullPairKey = `${srcKey}|${tgtKey}`;
                    if (seenPairKeySet.has(fullPairKey)) continue;
                    seenPairKeySet.add(fullPairKey);

                    let acc = accMap.get(fullPairKey);
                    if (!acc) {
                        const sIds =
                            len === 2
                                ? [srcArr[i1], srcArr[i1 + 1]]
                                : [srcArr[i1], srcArr[i1 + 1], srcArr[i1 + 2]];
                        const tIds =
                            outLen === 1
                                ? [tgtArr[minJ]]
                                : outLen === 2
                                  ? [tgtArr[minJ], tgtArr[minJ + 1]]
                                  : [tgtArr[minJ], tgtArr[minJ + 1], tgtArr[minJ + 2]];
                        acc = {
                            srcIds: sIds,
                            tgtIds: tIds,
                            count: 0,
                            nullBoundaryCount: 0,
                            coreLexSum: 0,
                            omittedPosMask: 0
                        };
                        accMap.set(fullPairKey, acc);
                    }
                    acc.count += 1;
                    acc.coreLexSum += coreLexSum / coreLinkCount;
                    if (hasNullBoundary) {
                        acc.nullBoundaryCount += 1;
                        for (let i = i1; i <= i2; i += 1) {
                            if (srcMask[i] === 0) acc.omittedPosMask |= 1 << (i - i1);
                        }
                    }
                }
            }
        };

        extractDirectionPhrases(
            vArr,
            xArr,
            vLen,
            xLen,
            vLinksMask,
            xLinksMask,
            vMutualMask,
            vStride,
            vBigramDocFreq,
            vTrigramDocFreq,
            v2xPhraseAcc,
            true
        );
        extractDirectionPhrases(
            xArr,
            vArr,
            xLen,
            vLen,
            xLinksMask,
            vLinksMask,
            xMutualMask,
            xStride,
            xBigramDocFreq,
            xTrigramDocFreq,
            x2vPhraseAcc,
            false
        );
    }

    // Compute Beta-smoothed P(NULL | token) combining empirical unaligned rate & soft IBM1 NULL posterior
    const computeTokenNullProb = (
        id: number,
        unalignedArr: Float32Array,
        nullPostArr: Float32Array,
        occArr: Float32Array
    ): number => {
        const occ = occArr[id];
        if (occ <= 0) return 0;
        const empNull = (unalignedArr[id] + 0.5) / (occ + 2.5);
        const softNull = nullPostArr[id] / occ;
        return Math.min(1, empNull * 0.7 + softNull * 0.3);
    };

    // Precompute O(1) max-outgoing and max-incoming bigram tables per token in a single linear pass
    const buildMaxBigramTables = (size: number, stride: number, bigramMap: Map<number, number>) => {
        const maxOutCnt = new Int32Array(size);
        const maxOutOther = new Int32Array(size);
        const maxInCnt = new Int32Array(size);
        const maxInOther = new Int32Array(size);
        for (const [bgKey, cnt] of bigramMap) {
            if (cnt < 2) continue;
            const first = Math.floor(bgKey / stride);
            const second = bgKey - first * stride;
            if (cnt > maxOutCnt[first]) {
                maxOutCnt[first] = cnt;
                maxOutOther[first] = second;
            }
            if (cnt > maxInCnt[second]) {
                maxInCnt[second] = cnt;
                maxInOther[second] = first;
            }
        }
        return { maxOutCnt, maxOutOther, maxInCnt, maxInOther };
    };

    const vMaxBigrams = buildMaxBigramTables(vSize, vStride, vBigramEligible);
    const xMaxBigrams = buildMaxBigramTables(xSize, xStride, xBigramEligible);

    // O(1) Smoothed No-Split-Compound boundary check across eligible corpus bigrams.
    // Rejects absorbing an unaligned boundary token u that has strong cohesion (>= 0.48 with >= 2
    // bigram hits) to a DIFFERENT outside token rather than to its inside neighbor.
    const isBrokenCompoundBoundary = (
        srcIds: number[],
        omittedPosMask: number,
        stride: number,
        uniArr: Int32Array,
        bigramMap: Map<number, number>,
        maxTables: {
            maxOutCnt: Int32Array;
            maxOutOther: Int32Array;
            maxInCnt: Int32Array;
            maxInOther: Int32Array;
        }
    ): boolean => {
        if (omittedPosMask === 0) return false;
        // Check left boundary token (pos 0) if omitted
        if ((omittedPosMask & 1) !== 0) {
            const leftId = srcIds[0];
            const insideBi = bigramMap.get(leftId * stride + srcIds[1]) || 0;
            const totalUni = uniArr[leftId];
            if (totalUni >= 2) {
                if (insideBi === 0) return true;
                const maxIn = maxTables.maxInCnt[leftId];
                if (maxIn >= 2 && maxIn / (totalUni + 1) >= 0.48 && maxIn >= insideBi) {
                    return true;
                }
            }
        }
        // Check right boundary token (pos srcIds.length - 1) if omitted
        const lastPos = srcIds.length - 1;
        if ((omittedPosMask & (1 << lastPos)) !== 0) {
            const rightId = srcIds[lastPos];
            const totalUni = uniArr[rightId];
            if (totalUni >= 2) {
                const insideBi = bigramMap.get(srcIds[lastPos - 1] * stride + rightId) || 0;
                const maxOut = maxTables.maxOutCnt[rightId];
                if (maxOut >= 2 && maxOut / (totalUni + 1) >= 0.48 && maxOut >= insideBi) {
                    return true;
                }
            }
        }
        return false;
    };

    const containsTokenSubsequence = (parent: string[], sub: string[]): boolean => {
        if (sub.length === 0 || sub.length >= parent.length) return false;
        outer: for (let i = 0; i + sub.length <= parent.length; i += 1) {
            for (let j = 0; j < sub.length; j += 1) {
                if (parent[i + j] !== sub[j]) continue outer;
            }
            return true;
        }
        return false;
    };

    const finalizeInducedPhrases = (
        accMap: Map<string, RawPhraseAcc>,
        stride: number,
        bigramDocFreq: Map<number, number>,
        trigramDocFreq: Map<string, number>,
        srcWords: string[],
        tgtWords: string[],
        unalignedArr: Float32Array,
        nullPostArr: Float32Array,
        occArr: Float32Array,
        uniArr: Int32Array,
        bigramMap: Map<number, number>,
        maxTables: {
            maxOutCnt: Int32Array;
            maxOutOther: Int32Array;
            maxInCnt: Int32Array;
            maxInOther: Int32Array;
        }
    ): InducedPhraseEntry[] => {
        const admitted: InducedPhraseEntry[] = [];

        for (const acc of accMap.values()) {
            const fullyAlignedCount = acc.count - acc.nullBoundaryCount;
            // A phrase that already has >= 2 fully-aligned occurrences (every source token linked
            // to the target span, including 2-to-1 grown links) does NOT rely on NULL omission.
            // Only phrases that rely on NULL-boundary omission require >= 3 independent examples
            // and positive P(NULL | token) evidence for every omitted token.
            const reliesOnNullBoundary = fullyAlignedCount < 2;
            const minCount = reliesOnNullBoundary ? 3 : 2;
            if (acc.count < minCount) continue;

            const srcDocFreq =
                acc.srcIds.length === 2
                    ? bigramDocFreq.get(acc.srcIds[0] * stride + acc.srcIds[1]) || acc.count
                    : trigramDocFreq.get(
                          `${acc.srcIds[0]},${acc.srcIds[1]},${acc.srcIds[2]}`
                      ) || acc.count;
            const extractionRate = acc.count / srcDocFreq;
            if (extractionRate < 0.65) continue;

            const avgCoreLex = acc.coreLexSum / acc.count;
            if (avgCoreLex < 0.24) continue;

            let minOmittedNullProb = 1;

            if (reliesOnNullBoundary) {
                // Require positive omission evidence for EVERY omitted token in the phrase
                // (never max(pNull), and never bypassed by raw count!)
                if (acc.omittedPosMask === 0) continue;
                for (let pos = 0; pos < acc.srcIds.length; pos += 1) {
                    if ((acc.omittedPosMask & (1 << pos)) === 0) continue;
                    const pNull = computeTokenNullProb(
                        acc.srcIds[pos],
                        unalignedArr,
                        nullPostArr,
                        occArr
                    );
                    if (pNull < minOmittedNullProb) minOmittedNullProb = pNull;
                }
                if (minOmittedNullProb < 0.36) continue;

                // O(1) Smoothed No-Split-Compound boundary guard
                if (
                    isBrokenCompoundBoundary(
                        acc.srcIds,
                        acc.omittedPosMask,
                        stride,
                        uniArr,
                        bigramMap,
                        maxTables
                    )
                ) {
                    continue;
                }
            } else {
                minOmittedNullProb = 0;
            }

            const srcTokens = acc.srcIds.map((id) => srcWords[id]);
            const tgtTokens = acc.tgtIds.map((id) => tgtWords[id]);
            const sourcePhrase = srcTokens.join(' ');
            const targetPhrase = tgtTokens.join(' ');
            if (!sourcePhrase || !targetPhrase || sourcePhrase === targetPhrase) continue;

            // Reject pure identity-copied compressed phrases (e.g. "x y" -> "y")
            // unless at least one aligned token actually translated to a distinct target word
            const hasDistinctTranslation = tgtTokens.some((tt) => !srcTokens.includes(tt));
            if (!hasDistinctTranslation) continue;

            admitted.push({
                sourcePhrase,
                targetPhrase,
                sourceTokens: srcTokens,
                targetTokens: tgtTokens,
                count: acc.count,
                sourceDocFreq: srcDocFreq,
                extractionRate,
                coreLexScore: avgCoreLex,
                hasNullBoundary: reliesOnNullBoundary,
                minOmittedNullProb
            });
        }

        // Language-agnostic 3-gram subsumption filter:
        // If a 2-word NULL-boundary phrase (a b => T2) almost exclusively occurs as a prefix or
        // suffix of an admitted 3-word phrase (a b c => T3 or c a b => T3) whose target token
        // sequence strictly contains T2, prune the truncated 2-word fragment.
        const trigramsByEdge = new Map<string, InducedPhraseEntry[]>();
        for (let i = 0; i < admitted.length; i += 1) {
            const p = admitted[i];
            if (p.sourceTokens.length !== 3 || p.count < 3) continue;
            const prefixKey = `${p.sourceTokens[0]} ${p.sourceTokens[1]}`;
            const suffixKey = `${p.sourceTokens[1]} ${p.sourceTokens[2]}`;
            let pList = trigramsByEdge.get(prefixKey);
            if (!pList) {
                pList = [];
                trigramsByEdge.set(prefixKey, pList);
            }
            pList.push(p);
            let sList = trigramsByEdge.get(suffixKey);
            if (!sList) {
                sList = [];
                trigramsByEdge.set(suffixKey, sList);
            }
            sList.push(p);
        }

        const filtered = admitted.filter((p) => {
            if (!p.hasNullBoundary || p.sourceTokens.length !== 2) return true;
            const parents = trigramsByEdge.get(p.sourcePhrase);
            if (!parents) return true;
            for (let i = 0; i < parents.length; i += 1) {
                const parent = parents[i];
                if (
                    parent.count >= p.count * 0.75 &&
                    containsTokenSubsequence(parent.targetTokens, p.targetTokens)
                ) {
                    return false;
                }
            }
            return true;
        });

        filtered.sort((a, b) => {
            if (b.count !== a.count) return b.count - a.count;
            if (b.extractionRate !== a.extractionRate) return b.extractionRate - a.extractionRate;
            return b.coreLexScore - a.coreLexScore;
        });

        return filtered;
    };

    const inducedPhrasesV2X = finalizeInducedPhrases(
        v2xPhraseAcc,
        vStride,
        vBigramDocFreq,
        vTrigramDocFreq,
        vWords,
        xWords,
        vUnalignedCount,
        vNullPostSum,
        vEligibleOcc,
        vUniEligible,
        vBigramEligible,
        vMaxBigrams
    );
    const inducedPhrasesX2V = finalizeInducedPhrases(
        x2vPhraseAcc,
        xStride,
        xBigramDocFreq,
        xTrigramDocFreq,
        xWords,
        vWords,
        xUnalignedCount,
        xNullPostSum,
        xEligibleOcc,
        xUniEligible,
        xBigramEligible,
        xMaxBigrams
    );

    const phraseInductionMs = Math.round((performance.now() - phraseStartMs) * 100) / 100;

    // Build adjacency lists for top-K lookup and induced lexicon per token
    const xToVTop = new Map<number, number[]>();
    const vToXTop = new Map<number, number[]>();

    for (let e = 0; e < numEdges; e += 1) {
        const xid = edgeX[e];
        const vid = edgeV[e];
        if (xid === NULL_TOKEN_ID || vid === NULL_TOKEN_ID) continue;
        if (edgeCooc[e] <= 0) continue;
        const bi = Math.sqrt(probX2V[e] * probV2X[e]);
        if (bi < 0.02 && probX2V[e] < 0.08 && probV2X[e] < 0.08) continue;

        let xList = xToVTop.get(xid);
        if (!xList) {
            xList = [];
            xToVTop.set(xid, xList);
        }
        xList.push(e);

        let vList = vToXTop.get(vid);
        if (!vList) {
            vList = [];
            vToXTop.set(vid, vList);
        }
        vList.push(e);
    }

    const computeEdgeScore = (eid: number, direction: SearchDirection): AlignmentScore => {
        const xid = edgeX[eid];
        const vid = edgeV[eid];
        const pX2V = probX2V[eid];
        const pV2X = probV2X[eid];
        const forwardProb = direction === 'ethnic_to_viet' ? pX2V : pV2X;
        const reverseProb = direction === 'ethnic_to_viet' ? pV2X : pX2V;
        const bidirectional = Math.sqrt(Math.max(0, forwardProb * reverseProb));
        const cooc = edgeCooc[eid];
        const denom = xDocFreq[xid] + vDocFreq[vid];
        const dice = denom > 0 ? Math.min(1, (2 * cooc) / denom) : 0;
        const pmiRaw =
            totalWeight > 0 && xDocFreq[xid] > 0 && vDocFreq[vid] > 0
                ? Math.log2((cooc * totalWeight) / (xDocFreq[xid] * vDocFreq[vid]))
                : 0;
        const pmi = Math.max(0, pmiRaw);

        return {
            forwardProb,
            reverseProb,
            bidirectional,
            dice,
            pmi,
            coocCount: cooc
        };
    };

    // Build compact context index: for each (direction, srcId, tgtId) pair that co-occurs in
    // bilingual sentences, record the neighboring source tokens that appear in those sentences.
    // To keep memory tiny and build time <5ms, only index multi-word bilingual sentences (weight >= 0.9)
    // and query lazily via inverted sentence posting lists!
    const xSentPostings = new Map<number, number[]>();
    const vSentPostings = new Map<number, number[]>();
    for (let p = 0; p < numPairs; p += 1) {
        if (pairWeights[p] < 0.8 || encodedV[p].length < 2 || encodedX[p].length < 2) continue;
        const stamp = p + 1 + numPairs;
        const xArr = encodedX[p];
        for (let xi = 0; xi < xArr.length; xi += 1) {
            const xid = xArr[xi];
            if (seenX[xid] === stamp) continue;
            seenX[xid] = stamp;
            let list = xSentPostings.get(xid);
            if (!list) {
                list = [];
                xSentPostings.set(xid, list);
            }
            if (list.length < 160) list.push(p);
        }
        const vArr = encodedV[p];
        for (let vi = 0; vi < vArr.length; vi += 1) {
            const vid = vArr[vi];
            if (seenV[vid] === stamp) continue;
            seenV[vid] = stamp;
            let list = vSentPostings.get(vid);
            if (!list) {
                list = [];
                vSentPostings.set(vid, list);
            }
            if (list.length < 160) list.push(p);
        }
    }

    const getScore = (
        direction: SearchDirection,
        sourceToken: string,
        targetToken: string
    ): AlignmentScore | null => {
        const xid = direction === 'ethnic_to_viet' ? xVocab.get(sourceToken) : xVocab.get(targetToken);
        const vid = direction === 'ethnic_to_viet' ? vVocab.get(targetToken) : vVocab.get(sourceToken);
        if (xid === undefined || vid === undefined) return null;
        const eid = sharedEdges.get(xid, vid);
        if (eid < 0) return null;
        return computeEdgeScore(eid, direction);
    };

    const getTopTargets = (
        direction: SearchDirection,
        sourceToken: string,
        limit = 5
    ): InducedLexiconEntry[] => {
        const srcId = direction === 'ethnic_to_viet' ? xVocab.get(sourceToken) : vVocab.get(sourceToken);
        if (srcId === undefined) return [];
        const edgeIds = direction === 'ethnic_to_viet' ? xToVTop.get(srcId) : vToXTop.get(srcId);
        if (!edgeIds || edgeIds.length === 0) return [];

        const scored: InducedLexiconEntry[] = [];
        for (let i = 0; i < edgeIds.length; i += 1) {
            const eid = edgeIds[i];
            const tgtToken = direction === 'ethnic_to_viet' ? vWords[edgeV[eid]] : xWords[edgeX[eid]];
            if (!tgtToken || tgtToken === '__NULL__') continue;
            scored.push({
                sourceToken,
                targetToken: tgtToken,
                score: computeEdgeScore(eid, direction)
            });
        }

        scored.sort((a, b) => {
            const sa = a.score.bidirectional * 0.7 + a.score.forwardProb * 0.3;
            const sb = b.score.bidirectional * 0.7 + b.score.forwardProb * 0.3;
            if (sb !== sa) return sb - sa;
            return b.score.coocCount - a.score.coocCount;
        });

        return scored.slice(0, limit);
    };

    const getInducedBestTarget = (
        direction: SearchDirection,
        sourceToken: string
    ): InducedLexiconEntry | null => {
        const top = getTopTargets(direction, sourceToken, 2);
        if (top.length === 0) return null;
        const best = top[0];
        // Strict admission gate so noisy low-count tokens from long sentences are never promoted
        const strongBi = best.score.bidirectional >= 0.24 && best.score.coocCount >= 3;
        const strongFreqForward =
            best.score.forwardProb >= 0.22 && best.score.coocCount >= 5 && best.score.bidirectional >= 0.1;
        if (!strongBi && !strongFreqForward) {
            return null;
        }
        // Guard against tied/ambiguous induced guesses
        if (top.length > 1) {
            const second = top[1];
            const bestRank = best.score.bidirectional * 0.7 + best.score.forwardProb * 0.3;
            const secondRank = second.score.bidirectional * 0.7 + second.score.forwardProb * 0.3;
            if (bestRank < secondRank * 1.15 && best.score.coocCount < second.score.coocCount * 1.3) {
                return null;
            }
        }
        return best;
    };

    const getTokenContextAffinity = (
        direction: SearchDirection,
        sourceToken: string,
        targetToken: string,
        contextSourceTokens: string[]
    ): number => {
        if (contextSourceTokens.length === 0) return 0;
        const srcId = direction === 'ethnic_to_viet' ? xVocab.get(sourceToken) : vVocab.get(sourceToken);
        const tgtId = direction === 'ethnic_to_viet' ? vVocab.get(targetToken) : xVocab.get(targetToken);
        if (srcId === undefined || tgtId === undefined) return 0;

        const srcPosts = direction === 'ethnic_to_viet' ? xSentPostings.get(srcId) : vSentPostings.get(srcId);
        if (!srcPosts || srcPosts.length === 0) return 0;

        // Collect integer IDs of neighboring source tokens in the query clause
        const ctxIds = new Set<number>();
        for (let i = 0; i < contextSourceTokens.length; i += 1) {
            const tok = contextSourceTokens[i];
            if (tok === sourceToken) continue;
            const cid = direction === 'ethnic_to_viet' ? xVocab.get(tok) : vVocab.get(tok);
            if (cid !== undefined) ctxIds.add(cid);
        }
        if (ctxIds.size === 0) return 0;

        let senseSentences = 0;
        let matchedContextWeight = 0;

        for (let i = 0; i < srcPosts.length; i += 1) {
            const p = srcPosts[i];
            const tgtArr = direction === 'ethnic_to_viet' ? encodedV[p] : encodedX[p];
            let hasTgt = false;
            for (let j = 0; j < tgtArr.length; j += 1) {
                if (tgtArr[j] === tgtId) {
                    hasTgt = true;
                    break;
                }
            }
            if (!hasTgt) continue;
            senseSentences += 1;

            const srcArr = direction === 'ethnic_to_viet' ? encodedX[p] : encodedV[p];
            const srcDocFreqArr = direction === 'ethnic_to_viet' ? xDocFreq : vDocFreq;
            let sentOverlap = 0;
            for (let j = 0; j < srcArr.length; j += 1) {
                const sid = srcArr[j];
                if (ctxIds.has(sid)) {
                    // Weight rarer context words higher via IDF
                    const df = Math.max(1, srcDocFreqArr[sid]);
                    sentOverlap += Math.log(1 + totalWeight / df);
                }
            }
            if (sentOverlap > 0) {
                matchedContextWeight += sentOverlap;
            }
        }

        if (senseSentences === 0 || matchedContextWeight <= 0) return 0;
        // Smoothed average context affinity per sense sentence
        return matchedContextWeight / (senseSentences + 2);
    };

    const getNullProb = (direction: SearchDirection, sourceToken: string): number => {
        if (direction === 'viet_to_ethnic') {
            const vid = vVocab.get(sourceToken);
            if (vid === undefined) return 0;
            return computeTokenNullProb(vid, vUnalignedCount, vNullPostSum, vEligibleOcc);
        }
        const xid = xVocab.get(sourceToken);
        if (xid === undefined) return 0;
        return computeTokenNullProb(xid, xUnalignedCount, xNullPostSum, xEligibleOcc);
    };

    // Zero-allocation fast path for corpus-index sense prior scoring (avoids AlignmentScore object + PMI log2)
    const getPriorSignal = (
        direction: SearchDirection,
        sourceToken: string,
        targetToken: string,
        isSinglePair: boolean
    ): number => {
        const xid = direction === 'ethnic_to_viet' ? xVocab.get(sourceToken) : xVocab.get(targetToken);
        if (xid === undefined) return 0;
        const vid = direction === 'ethnic_to_viet' ? vVocab.get(targetToken) : vVocab.get(sourceToken);
        if (vid === undefined) return 0;
        const eid = sharedEdges.get(xid, vid);
        if (eid < 0) return 0;

        const pX2V = probX2V[eid];
        const pV2X = probV2X[eid];
        const forwardProb = direction === 'ethnic_to_viet' ? pX2V : pV2X;
        const prod = pX2V * pV2X;
        const bidirectional = prod > 0 ? Math.sqrt(prod) : 0;
        const cooc = edgeCooc[eid];
        const denom = xDocFreq[xid] + vDocFreq[vid];
        const dice = denom > 0 ? Math.min(1, (2 * cooc) / denom) : 0;

        if (isSinglePair) {
            return (
                4.6 * bidirectional +
                2.6 * forwardProb +
                1.4 * dice +
                0.55 * Math.log1p(cooc)
            );
        }
        return (
            4.0 * bidirectional +
            2.0 * forwardProb +
            1.0 * dice +
            0.45 * Math.log1p(cooc)
        );
    };

    const getPhrasePriorSignal = (
        direction: SearchDirection,
        sourceKey: string,
        targetTokens: string[]
    ): number => {
        const tLen = targetTokens.length;
        if (tLen === 0) return 0;
        const isE2V = direction === 'ethnic_to_viet';
        if (sourceKey.indexOf(' ') < 0 && tLen === 1) {
            return getPriorSignal(direction, sourceKey, targetTokens[0], true);
        }

        const srcVocab = isE2V ? xVocab : vVocab;
        const tgtVocab = isE2V ? vVocab : xVocab;
        const tgtIds: number[] = [];
        for (let j = 0; j < tLen; j += 1) {
            const tid = tgtVocab.get(targetTokens[j]);
            if (tid !== undefined) tgtIds.push(tid);
        }
        if (tgtIds.length === 0) return 0;

        const srcTokens = sourceKey.indexOf(' ') >= 0 ? sourceKey.split(' ') : [sourceKey];
        const sLen = srcTokens.length;
        let sumBest = 0;
        let matchedPairs = 0;
        for (let i = 0; i < sLen; i += 1) {
            const sid = srcVocab.get(srcTokens[i]);
            if (sid === undefined) continue;
            let bestForSrc = 0;
            for (let j = 0; j < tgtIds.length; j += 1) {
                const tid = tgtIds[j];
                const xid = isE2V ? sid : tid;
                const vid = isE2V ? tid : sid;
                const eid = sharedEdges.get(xid, vid);
                if (eid < 0) continue;
                const pX2V = probX2V[eid];
                const pV2X = probV2X[eid];
                const forwardProb = isE2V ? pX2V : pV2X;
                const prod = pX2V * pV2X;
                const bidirectional = prod > 0 ? Math.sqrt(prod) : 0;
                const cooc = edgeCooc[eid];
                const denom = xDocFreq[xid] + vDocFreq[vid];
                const dice = denom > 0 ? Math.min(1, (2 * cooc) / denom) : 0;
                const val =
                    4.0 * bidirectional +
                    2.0 * forwardProb +
                    1.0 * dice +
                    0.45 * Math.log1p(cooc);
                if (val > bestForSrc) bestForSrc = val;
            }
            if (bestForSrc > 0) {
                sumBest += bestForSrc;
                matchedPairs += 1;
            }
        }
        return matchedPairs > 0 ? sumBest / sLen : 0;
    };

    const getInducedPhrases = (direction: SearchDirection): InducedPhraseEntry[] =>
        direction === 'viet_to_ethnic' ? inducedPhrasesV2X : inducedPhrasesX2V;

    return {
        pairCount: numPairs,
        phraseInductionMs,
        getScore,
        getPriorSignal,
        getPhrasePriorSignal,
        getNullProb,
        getTopTargets,
        getInducedBestTarget,
        getInducedPhrases,
        getTokenContextAffinity
    };
}
