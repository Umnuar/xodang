export type PhoneticMatchType = 'EXACT_SKELETON' | 'PHONETIC_NEAR_1' | 'SEALANG_IPA';

export type AlignmentConfidence = 'HIGH' | 'MEDIUM';

export interface PhoneticLinkEntry {
    vovForm: string;
    vovFreq: number;
    matchedVxdVi: string;
    matchedVxdXd: string;
    matchedVxdPage: string;
    matchedSealangIpa: string;
    matchedSealangEn: string;
    matchType: PhoneticMatchType;
    confidence: AlignmentConfidence;
}

export interface SentenceCitationSample {
    xd: string;
    vi: string;
    citation: string;
}

export interface SentenceInducedWordEntry {
    xdWord: string;
    inducedVi: string;
    coOccurrence: number;
    sentFreq: number;
    diceScore: number;
    pmiScore: number;
    confidence: AlignmentConfidence;
    citations: SentenceCitationSample[];
}

export interface CompoundSampleEntry {
    xd: string;
    vi: string;
}

export interface CompoundMorphemeHintEntry {
    xdWord: string;
    compoundCount: number;
    dominantViMorpheme: string;
    shareRatio: number;
    sampleCompounds: CompoundSampleEntry[];
}

export interface InternalWordAlignmentStats {
    vovArticlesIncluded: number;
    vovArticlesExcluded: number;
    vovCandidateTokensCount: number;
    phoneticLinksCount: number;
    phoneticLinksByType: Record<PhoneticMatchType, number>;
    phoneticLinksByConfidence: Record<AlignmentConfidence, number>;
    khoCauPairsProcessed: number;
    sentenceInducedWordsCount: number;
    sentenceInducedByConfidence: Record<AlignmentConfidence, number>;
    compoundRowsScanned: number;
    compoundMorphemeHintsCount: number;
}

export interface InternalWordAlignmentOptions {
    mergedXlsxPath?: string;
    vxd2008Path?: string;
    cacheDir?: string;
    vov4CorpusPath?: string;
    sealangPath?: string;
    outputPath?: string;
}

export interface InternalWordAlignmentResult {
    outputPath: string;
    generatedAt: string;
    stats: InternalWordAlignmentStats;
    phoneticLinks: PhoneticLinkEntry[];
    sentenceInducedWords: SentenceInducedWordEntry[];
    compoundMorphemeHints: CompoundMorphemeHintEntry[];
}

export function runInternalWordAlignment(options?: InternalWordAlignmentOptions): InternalWordAlignmentResult;
