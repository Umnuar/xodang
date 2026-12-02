import type {
    AcademicIpaCandidate,
    DialectSubgroupCandidate,
    QuarantinedRecord,
    StructuredSourcesBundle
} from './source-parsers.mjs';
import type { Vov4MiningResult, VovCuratedSentence, VovPhraseEntry } from './vov4-phrase-miner.mjs';
import type { InternalWordAlignmentResult } from './internal-word-aligner.mjs';
import type { VovParallelAlignmentResult } from './fetch-vov-parallel.mjs';
import type { KwicExtractionResult } from './kwic-vocab-extractor.mjs';

export interface AcademicPdfPayload {
    extractedAt?: string;
    academicVocabulary?: Array<{
        xd: string;
        english: string;
        category?: string;
        baseForm?: string;
        page?: string;
        sourceId?: string;
    }>;
    bilingualSentences?: Array<{
        vi?: string;
        xd: string;
        en?: string;
        grammarTag?: string;
        page?: string;
        sourceId?: string;
    }>;
    subgroupTodrahEntries?: Array<{
        subgroup: string;
        iso?: string;
        xdForm: string;
        glossEn?: string;
        glossVi?: string;
        page?: string;
        sourceId?: string;
    }>;
}

export interface MergedBilingualVocabRow {
    vi: string;
    xdPrimary: string;
    xdDakToVxd: string;
    xdTmrVov: string;
    phonetic: string;
    exVi: string;
    exXd: string;
    topic: string;
    sources: string[];
    independentClusters: number;
    vovFrequency: number;
    verificationStatus: string;
    dialectNotes: string;
}

export interface MergedAcademicIpaRow {
    xdOrIpa: string;
    english: string;
    viCrossMatchVxd: string;
    category: string;
    baseForm: string;
    sources: string[];
    pageOrId: string;
    trustTier: string;
}

export interface MergedBilingualSentenceRow {
    xd: string;
    vi: string;
    en: string;
    grammarTags: string[];
    topicOrUnit: string;
    sources: string[];
    trustTier: string;
    dialectTag: string;
    restoredFlag: string;
}

export interface EnrichedVovPhraseEntry extends VovPhraseEntry {
    inducedViHint: string;
}

export interface KwicTeacherReviewRow {
    xdWord: string;
    wordOriginType: string;
    reviewPriority: string;
    vovFreq: number;
    articleCount: number;
    morphPrefix: string;
    inferredPos: string;
    topCollocations: string;
    phoneticHints: string;
    inducedVi: string;
    inducedConfidence: string;
    kwic1: string;
    kwic2: string;
    kwic3: string;
    sampleUrl: string;
    teacherDecision: string;
}

export interface MergeSummaryStats {
    rawBilingualCandidateCount: number;
    mergedUniqueVocabCount: number;
    multiClusterVerifiedVocabCount: number;
    tierAVocabCount: number;
    restoredFromVxdVocabCount: number;
    vovAttestedVocabCount: number;
    quarantinedAppCount: number;
    vovVariantsLinkedCount: number;
    promotedInducedVocabCount: number;
    mergedAcademicIpaCount: number;
    mergedSubgroupCount: number;
    mergedVovPhrasesCount: number;
    enrichedVovPhrasesCount: number;
    rawBilingualSentenceCount: number;
    mergedBilingualSentenceCount: number;
    vovParallelViArticles: number;
    vovParallelMatchedArticles: number;
    vovParallelSentencesAdded: number;
    kwicTeacherReviewCount: number;
    curatedVovSentenceCount: number;
    vovCorpusArticles: number;
    vovCorpusSentences: number;
    vovCorpusWords: number;
}

export interface MergedMasterCorpus {
    mergedAt: string;
    stats: MergeSummaryStats;
    vocabRows: MergedBilingualVocabRow[];
    academicRows: MergedAcademicIpaRow[];
    subgroupRows: DialectSubgroupCandidate[];
    vovPhrases: EnrichedVovPhraseEntry[];
    bilingualSentences: MergedBilingualSentenceRow[];
    vovCuratedSentences: VovCuratedSentence[];
    kwicTeacherRows: KwicTeacherReviewRow[];
    quarantinedAppRecords: QuarantinedRecord[];
    rawCountsBySource: Record<string, number>;
    academicIpaCandidatesRawCount: number;
}

export function mergeAllXoDangCorpora(options: {
    bundle: StructuredSourcesBundle;
    vov4Mining: Vov4MiningResult;
    academicPdfData?: AcademicPdfPayload;
    internalAligned?: Partial<InternalWordAlignmentResult>;
    vovParallelAligned?: Partial<VovParallelAlignmentResult>;
    vov4Kwic?: Partial<KwicExtractionResult>;
    vov4CorpusPath: string;
}): MergedMasterCorpus;

export type { AcademicIpaCandidate };