export interface BilingualLexiconCandidate {
    vi: string;
    xdRaw: string;
    xdNormalized: string;
    phonetic: string;
    exVi: string;
    exXd: string;
    topic: string;
    sourceId: string;
    sourceDetail: string;
    trustTier: string;
    dialectTag: string;
    clusterId: string;
    wasRestoredFromVxd: boolean;
}

export interface AcademicIpaCandidate {
    xd: string;
    ipa: string;
    english: string;
    skeleton: string;
    topicOrPos: string;
    sourceId: string;
    sourceDetail: string;
    trustTier: string;
    clusterId: string;
}

export interface DialectSubgroupCandidate {
    subgroup: string;
    isoOrCode: string;
    xdForm: string;
    glossEn: string;
    glossVi: string;
    protoForm: string;
    sourceId: string;
    sourceDetail: string;
    trustTier: string;
}

export interface SentenceCandidate {
    xd: string;
    vi: string;
    en: string;
    sourceId: string;
    citation: string;
    trustTier: string;
    dialectTag: string;
    topicOrUnit: string;
    wasRestoredFromVxd: boolean;
}

export interface QuarantinedRecord {
    sheetName: string;
    excelRow: number;
    vi: string;
    xd: string;
    reasonCodes: string[];
    detail: string;
}

export interface StructuredSourcesBundle {
    parsedAt: string;
    countsBySource: Record<string, number>;
    bilingualEntries: BilingualLexiconCandidate[];
    academicIpaEntries: AcademicIpaCandidate[];
    subgroupEntries: DialectSubgroupCandidate[];
    bilingualSentences: SentenceCandidate[];
    quarantinedAppRecords: QuarantinedRecord[];
    diagnostics: string[];
}

export function parseAllStructuredSources(options: {
    targetPath: string;
    vxd2008Path: string;
    sed1976Path: string;
    cacheDir: string;
}): StructuredSourcesBundle;
