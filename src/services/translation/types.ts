import type { DictionaryEntry, SearchDirection } from '../dictionary.service';

export type TranslationMode = 'exact' | 'memory' | 'phrase' | 'partial' | 'unmatched' | 'empty';

export type MatchTier =
    | 'exact'
    | 'hyphen'
    | 'preglottal'
    | 'dialect'
    | 'denasal'
    | 'folded'
    | 'induced'
    | 'template'
    | 'preserved'
    | 'oov';

export interface TranslationSegment {
    source: string;
    target: string;
    matched: boolean;
    entry?: DictionaryEntry;
    pronunciation?: string;
    driveId?: string;
    isPunctuation?: boolean;
    alternatives?: string[];
    matchTier?: MatchTier;
}

export interface TranslationResult {
    sourceText: string;
    translatedText: string;
    direction: SearchDirection;
    mode: TranslationMode;
    confidence: number;
    matchedCount: number;
    totalCount: number;
    segments: TranslationSegment[];
    primaryEntry?: DictionaryEntry;
    alternatives?: string[];
}

export interface TranslationProvider {
    name: string;
    translate: (
        text: string,
        direction: SearchDirection,
        corpus: DictionaryEntry[]
    ) => Promise<TranslationResult> | TranslationResult;
}

export interface RawToken {
    kind: 'word' | 'space' | 'punct';
    text: string;
    start: number;
    end: number;
}

export interface SenseCandidate {
    sourceKey: string;
    targetText: string;
    targetKey: string;
    targetTokens: string[];
    entry: DictionaryEntry;
    sourceIsClean: boolean;
    targetIsClean: boolean;
    sourceLength: number;
    targetWordCount: number;
    hasAudio: boolean;
    isIdentity: boolean;
    corpusOrder: number;
    basePrior: number;
    /** Compact interleaved [token, count, ...] pairs for ambiguous candidates (empty when unambiguous). */
    contextSignature: ReadonlyArray<string | number>;
}

export interface TmRecord {
    id: number;
    source: string;
    target: string;
    sourceKey: string;
    sourceFoldedKey: string;
    sourceFoldedUniqueTokens: string[];
    /** Lazy compatibility getter (zero retained Set allocations per record). */
    readonly sourceFoldedTokenSet: ReadonlySet<string>;
    entry: DictionaryEntry;
    hasAudio: boolean;
}

export interface LanguageModel {
    unigramCounts: Map<string, number>;
    totalTokens: number;
    vocabSize: number;
    getBigramCount(prevToken: string, token: string): number;
    logUnigram(token: string): number;
    logBigram(prevToken: string | null, token: string): number;
}

export interface AlignmentScore {
    forwardProb: number;
    reverseProb: number;
    bidirectional: number;
    dice: number;
    pmi: number;
    coocCount: number;
}

export interface InducedLexiconEntry {
    sourceToken: string;
    targetToken: string;
    score: AlignmentScore;
}

export interface InducedPhraseEntry {
    sourcePhrase: string;
    targetPhrase: string;
    sourceTokens: string[];
    targetTokens: string[];
    count: number;
    sourceDocFreq: number;
    extractionRate: number;
    coreLexScore: number;
    hasNullBoundary: boolean;
    minOmittedNullProb: number;
}

export interface AlignmentModel {
    pairCount: number;
    phraseInductionMs?: number;
    getScore(direction: SearchDirection, sourceToken: string, targetToken: string): AlignmentScore | null;
    getPriorSignal(
        direction: SearchDirection,
        sourceToken: string,
        targetToken: string,
        isSinglePair: boolean
    ): number;
    getPhrasePriorSignal(
        direction: SearchDirection,
        sourceKey: string,
        targetTokens: string[]
    ): number;
    getNullProb(direction: SearchDirection, sourceToken: string): number;
    getTopTargets(direction: SearchDirection, sourceToken: string, limit?: number): InducedLexiconEntry[];
    getInducedBestTarget(direction: SearchDirection, sourceToken: string): InducedLexiconEntry | null;
    getInducedPhrases(direction: SearchDirection): InducedPhraseEntry[];
    getTokenContextAffinity(
        direction: SearchDirection,
        sourceToken: string,
        targetToken: string,
        contextSourceTokens: string[]
    ): number;
}

export interface DirectionalPhraseTables {
    exact: Map<string, SenseCandidate[]>;
    hyphen: Map<string, SenseCandidate[]>;
    preglottal?: Map<string, SenseCandidate[]>;
    dialect?: Map<string, SenseCandidate[]>;
    denasal?: Map<string, SenseCandidate[]>;
    inducedPhrases: Map<string, InducedPhraseEntry[]>;
    folded: Map<string, SenseCandidate[]>;
    senses: Map<string, string[]>;
    maxWords: number;
}

export interface DirectionalTmIndex {
    exact: Map<string, TmRecord>;
    folded: Map<string, TmRecord>;
    records: TmRecord[];
    invertedIndex: Map<string, number[]>;
    tokenIdf: Map<string, number>;
}

export interface CorpusIndex {
    sourceLength: number;
    fingerprint: string;
    vietTables: DirectionalPhraseTables;
    ethnicTables: DirectionalPhraseTables;
    vietTm: DirectionalTmIndex;
    ethnicTm: DirectionalTmIndex;
    vietLm: LanguageModel;
    ethnicLm: LanguageModel;
    alignment: AlignmentModel;
    ethnicHeadwords: ReadonlySet<string>;
    vietHeadwords: ReadonlySet<string>;
}

export interface RagRetrievalBundle {
    corpusVersion: string;
    glossary: Array<{
        source: string;
        target: string;
        alternatives?: string[];
        confidence?: number;
        matchTier?: MatchTier;
    }>;
    examples: Array<{ source: string; target: string; score: number }>;
    segments: Array<{
        source: string;
        target: string;
        matched: boolean;
        matchTier?: MatchTier;
    }>;
}
