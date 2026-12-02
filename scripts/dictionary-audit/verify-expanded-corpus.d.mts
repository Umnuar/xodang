export interface VerifyExpandedCorpusOptions {
    masterXlsxPath?: string;
    outputJsonPath?: string;
}

export interface SheetAuditBucketSummary {
    sheetName: string;
    total: number;
    verifiedCount: number;
    reviewCount: number;
    flaggedCount: number;
}

export interface VerifiedIpaExample {
    xdOrIpa: string;
    english: string;
    vxdCrossMatch: string;
    sources: string;
    category: string;
}

export interface VerifiedSubgroupExample {
    subgroup: string;
    iso: string;
    xdForm: string;
    glossEn: string;
    glossVi: string;
    sourceId: string;
}

export interface VerifiedPhraseExample {
    phrase: string;
    viHint: string;
    articles: number;
    totalFreq: number;
    semanticGroup: string;
}

export interface VerifiedKwicExample {
    xdWord: string;
    priority: string;
    vovFreq: number;
    inducedVi: string;
    confidenceNote: string;
    phoneticHints: string;
    sampleKwic: string;
}

export interface FlaggedTrapExample {
    sheetName: string;
    term: string;
    reason: string;
    detail: string;
}

export interface ExpandedVerificationReport {
    verifiedAt: string;
    masterXlsxPath: string;
    totalRows: number;
    integrity: {
        allCellsNfc: boolean;
        caronCount: number;
        boilerplateCount: number;
        externalLangLeakCount: number;
    };
    sheetSummaries: SheetAuditBucketSummary[];
    ipaBreakdown: {
        crossMatchedVxdCount: number;
        brandNewAcademicCount: number;
        sampleVerified: VerifiedIpaExample[];
        sampleFlagged: FlaggedTrapExample[];
    };
    subgroupBreakdown: {
        verifiedAcademicEnCount: number;
        verifiedCleanViCount: number;
        flaggedWiktionaryPlaceholderCount: number;
        flaggedTruncatedCaDongCount: number;
        sampleVerified: VerifiedSubgroupExample[];
        sampleFlagged: FlaggedTrapExample[];
    };
    vovPhrasesBreakdown: {
        verifiedParallelPhraseCount: number;
        compositionalHintCount: number;
        noHintFormVerifiedCount: number;
        flaggedSuspectHintCount: number;
        verifiedPhrases: VerifiedPhraseExample[];
        sampleFlagged: FlaggedTrapExample[];
    };
    bilingualSentencesBreakdown: {
        verifiedTierACount: number;
        verifiedVovParallelCount: number;
        reviewTierBCount: number;
    };
    fullVov4Breakdown: {
        withGrammarTagCount: number;
        uniqueArticleUrlCount: number;
        flaggedMissingMarkerCount: number;
    };
    kwicBreakdown: {
        verifiedExactVxdVariantCount: number;
        verifiedVovOrSentWordCount: number;
        p1AwaitingCount: number;
        withSealangCrossRefCount: number;
        verifiedCandidates: VerifiedKwicExample[];
        flaggedExamples: FlaggedTrapExample[];
    };
}

export function verifyExpandedCorpus(
    options?: VerifyExpandedCorpusOptions
): ExpandedVerificationReport;
