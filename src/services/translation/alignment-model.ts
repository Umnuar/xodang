import type { SearchDirection } from '../dictionary.service';
import type { AlignmentModel, AlignmentScore, InducedLexiconEntry, LanguageModel } from './types';

export interface BilingualSentenceTokens {
    viet: string[];
    ethnic: string[];
    weight: number;
}

const MAX_EM_SENTENCE_LEN = 32;
const NULL_TOKEN_ID = 0;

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
        getScore: () => null,
        getTopTargets: () => [],
        getInducedBestTarget: () => null,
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

    // EM iterations for X -> V (ethnic -> viet)
    for (let iter = 0; iter < iterations; iter += 1) {
        counts.fill(0);
        totalsX.fill(0);
        let c = 0;
        for (let p = 0; p < numPairs; p += 1) {
            const vLen = encodedV[p].length;
            const xLen1 = encodedX[p].length + 1;
            const w = pairWeights[p];
            for (let vi = 0; vi < vLen; vi += 1) {
                let sum = 0;
                for (let xi = 0; xi < xLen1; xi += 1) {
                    sum += probX2V[flatX2V[c + xi]];
                }
                if (sum > 0) {
                    const scale = w / sum;
                    for (let xi = 0; xi < xLen1; xi += 1) {
                        const eid = flatX2V[c + xi];
                        const delta = probX2V[eid] * scale;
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

    // EM iterations for V -> X (viet -> ethnic)
    for (let iter = 0; iter < iterations; iter += 1) {
        counts.fill(0);
        totalsV.fill(0);
        let c = 0;
        for (let p = 0; p < numPairs; p += 1) {
            const xLen = encodedX[p].length;
            const vLen1 = encodedV[p].length + 1;
            const w = pairWeights[p];
            for (let xi = 0; xi < xLen; xi += 1) {
                let sum = 0;
                for (let vi = 0; vi < vLen1; vi += 1) {
                    sum += probV2X[flatV2X[c + vi]];
                }
                if (sum > 0) {
                    const scale = w / sum;
                    for (let vi = 0; vi < vLen1; vi += 1) {
                        const eid = flatV2X[c + vi];
                        const delta = probV2X[eid] * scale;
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

    return {
        pairCount: numPairs,
        getScore,
        getTopTargets,
        getInducedBestTarget,
        getTokenContextAffinity
    };
}
