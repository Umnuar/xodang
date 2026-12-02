export interface ReferenceEntry {
    source: string;
    vi: string;
    xd: string;
    page: string;
    exVi: string;
    exXd: string;
    ipa?: string;
    glossEn?: string;
}

export interface VovTokenInfo {
    token: string;
    count: number;
    sampleSentence: string;
    sampleUrl: string;
    sampleTitle: string;
}

export interface ReferenceIndices {
    vxdRowsCount: number;
    sedRowsCount: number;
    sealangCount: number;
    kaikkiCount: number;
    sidwellSedangCount: number;
    peirosSedangCount: number;
    peirosHadangCount: number;
    vovArticlesCount: number;
    vovSentencesCount: number;
    vovWordsCount: number;
    vxdByVi: Map<string, ReferenceEntry[]>;
    vxdByXd: Map<string, ReferenceEntry[]>;
    sedSentences: ReferenceEntry[];
    sedByToken: Map<string, ReferenceEntry[]>;
    sealangBySkeleton: Map<string, ReferenceEntry[]>;
    kaikkiByXd: Map<string, ReferenceEntry[]>;
    kaikkiByVi: Map<string, ReferenceEntry[]>;
    lexibankBySkeleton: Map<string, ReferenceEntry[]>;
    hadangBySkeleton: Map<string, ReferenceEntry[]>;
    vovByExact: Map<string, VovTokenInfo>;
    vovByUnified: Map<string, VovTokenInfo>;
    vovBySkeleton: Map<string, VovTokenInfo>;
    knownXdExact: Set<string>;
    knownXdUnified: Set<string>;
    knownXdSkeleton: Set<string>;
}

export interface DictionaryRowAudit {
    sheetName: string;
    excelRow: number;
    vi: string;
    xd: string;
    phonetic: string;
    audioOrPronounce: string;
    exVi: string;
    exXd: string;
    topic: string;
    verdict: string;
    priority: string;
    matchedClusters: string[];
    sourceDetails: string;
    vovFrequency: number;
    exampleCoverage: string;
    issueCodes: string[];
    suggestion: string;
}

export interface QuizQuestionAudit {
    excelRow: number;
    tt: string;
    question: string;
    extractedVi: string;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    answerKey: string;
    topic: string;
    verdict: string;
    priority: string;
    matchedSources: string;
    issueCodes: string[];
    suggestion: string;
}

export interface GameItemAudit {
    subGame: string;
    excelRow: number;
    stt: string;
    question: string;
    correctAnswer: string;
    distractors: string;
    level: string;
    topic: string;
    verdict: string;
    priority: string;
    matchedSources: string;
    issueCodes: string[];
    suggestion: string;
}

export interface ChatRowAudit {
    excelRow: number;
    question: string;
    answer: string;
    verdict: string;
    priority: string;
    issueCodes: string[];
    note: string;
}

export interface SheetSummaryStats {
    sheetName: string;
    totalDataRows: number;
    headerIssues: string[];
    verdictCounts: Record<string, number>;
    priorityCounts: Record<string, number>;
    issueCounts: Record<string, number>;
}

export interface WorkbookAuditResult {
    workbookPath: string;
    auditedAt: string;
    referenceStats: {
        vxdRowsCount: number;
        sedRowsCount: number;
        sealangCount: number;
        kaikkiCount: number;
        sidwellSedangCount: number;
        peirosSedangCount: number;
        peirosHadangCount: number;
        vovArticlesCount: number;
        vovSentencesCount: number;
        vovWordsCount: number;
    };
    sheetSummaries: SheetSummaryStats[];
    tuDienRows: DictionaryRowAudit[];
    copySheet1Rows: DictionaryRowAudit[];
    dataCuRows: DictionaryRowAudit[];
    quizRows: QuizQuestionAudit[];
    gameRows: GameItemAudit[];
    chatRows: ChatRowAudit[];
    crossSheetDuplicates: {
        tuDienInVxdByVi: number;
        copySheet1InVxdByVi: number;
        dataCuInVxdByVi: number;
        tuDienOverlapCopySheet1: number;
        tuDienOverlapDataCu: number;
        copySheet1OverlapDataCu: number;
        dataCuInternalDuplicateViCount: number;
        tuDienInternalDuplicateViCount: number;
        copySheet1InternalDuplicateViCount: number;
    };
}

export function loadReferenceSources(options: {
    vxd2008Path: string;
    sed1976Path: string;
    cacheDir: string;
}): ReferenceIndices;

export function runFullWorkbookAudit(options: {
    targetPath: string;
    vxd2008Path: string;
    sed1976Path: string;
    cacheDir: string;
}): WorkbookAuditResult;
