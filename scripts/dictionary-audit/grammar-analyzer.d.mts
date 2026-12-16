export const GRAMMAR_ANALYZER_VERSION: string;

export interface GrammarCitation {
    corpus: string;
    citation: string;
    xd: string;
    vi: string;
}

export interface GrammarFeatureStat {
    id: string;
    category: string;
    label: string;
    countsByCorpus: {
        VOV4: number;
        TuDien_Xlsx: number;
        VXD2008: number;
        SED1976: number;
        total: number;
    };
    examples: GrammarCitation[];
}

export interface AffixStat {
    prefixOrInfix: string;
    uniqueTypesVov4: number;
    totalTokensVov4: number;
    uniqueTypesAll: number;
    topExamples: Array<{ form: string; count: number }>;
}

export interface OrthographyStatsByCorpus {
    corpus: string;
    sentenceOrRowCount: number;
    dakToNasalCount: number;
    tmrVovBreveGlottalCount: number;
    implosiveBBarCount: number;
    apostropheBCount: number;
    caronTypoCount: number;
}

export interface GenreComparisonMetric {
    id: string;
    label: string;
    danGianCount: number;
    danGianPer1k: number;
    thoiSuCount: number;
    thoiSuPer1k: number;
    rateRatio: number | null;
}

export interface GenreComparisonResult {
    danGianCategories: string[];
    danGianArticles: number;
    danGianSentences: number;
    danGianWords: number;
    thoiSuArticles: number;
    thoiSuSentences: number;
    thoiSuWords: number;
    metrics: GenreComparisonMetric[];
}

export interface SerialVerbEntry {
    pattern: string;
    verb?: string;
    count: number;
    sampleSentence: string;
    sampleTitle: string;
    sampleUrl: string;
}

export interface SerialVerbMatrixResult {
    actionResult: SerialVerbEntry[];
    motionGoal: SerialVerbEntry[];
    passiveBenefactiveCha: SerialVerbEntry[];
    passiveAdversativeTro: SerialVerbEntry[];
    tripleSerialVerbs: SerialVerbEntry[];
}

export interface DiachronicYearRow {
    year: number;
    articles: number;
    sentences: number;
    words: number;
    avgSentenceLength: number;
    counts: Record<string, number>;
    ratesPer1k: Record<string, number>;
}

export interface RawEncodingYearRow {
    year: number;
    articles: number;
    htmlNamedEntityArticles: number;
    htmlAnyEntityArticles: number;
    legacyBackslashArticles: number;
    legacyBracketArticles: number;
    legacyImeArticles: number;
    bothHtmlAndImeArticles: number;
    pureUnicodeArticles: number;
    htmlNamedEntityPct: number;
    htmlAnyEntityPct: number;
    legacyBackslashPct: number;
    legacyBracketPct: number;
    legacyImePct: number;
    pureUnicodePct: number;
}

export interface RawEncodingCurveResult {
    rawShardsDir: string;
    shardFilesScanned: string[];
    totalUniqueArticles: number;
    unknownYearArticles: number;
    totals: {
        htmlNamedEntityArticles: number;
        htmlNamedEntityPct: number;
        htmlAnyEntityArticles: number;
        htmlAnyEntityPct: number;
        legacyBackslashArticles: number;
        legacyBracketArticles: number;
        legacyImeArticles: number;
        legacyImePct: number;
        pureUnicodeArticles: number;
        pureUnicodePct: number;
    };
    byYear: RawEncodingYearRow[];
}

export interface DiachronicByYearResult {
    yearRange: [number, number];
    unknownYearArticles: number;
    markers: Array<{ id: string; label: string; group: string }>;
    years: DiachronicYearRow[];
    rawEncodingCurve: RawEncodingCurveResult | null;
}

export interface SentenceLengthSummary {
    label: string;
    sentenceCount: number;
    totalWords: number;
    avgWords: number;
    p50: number;
    p90: number;
    minWords: number;
    maxWords: number;
}

export interface SentenceLengthStatsResult {
    VOV4: SentenceLengthSummary;
    vov4ByCategory: SentenceLengthSummary[];
    VXD2008: SentenceLengthSummary;
    SED1976: SentenceLengthSummary;
    TuDien_Xlsx: SentenceLengthSummary;
}

export interface CompoundTerminologyStat {
    group: string;
    pattern: string;
    totalFreq: number;
    articleCount: number;
    ratePer1kWords: number;
}

export interface GrammarAnalysisResult {
    version: string;
    analyzedAt: string;
    corpusTotals: {
        VOV4: {
            articles: number;
            sentences: number;
            words: number;
            tokenizedWords: number;
            byCategory: Array<{ category: string; articles: number; sentences: number; words: number }>;
        };
        Tu_Dien: { sentences: number; words: number };
        CopySheet1: { sentences: number; words: number };
        DataCu: { sentences: number; words: number };
        TuDien_Xlsx: { sentences: number; words: number };
        VXD2008: { sentences: number; words: number };
        SED1976: { sentences: number; words: number };
        grandTotalSentences: number;
        grandTotalWords: number;
    };
    features: GrammarFeatureStat[];
    affixes: AffixStat[];
    infixNominalizations: Array<{ form: string; countAll: number; corpora: string[] }>;
    orthographyByCorpus: OrthographyStatsByCorpus[];
    genreComparison: GenreComparisonResult;
    serialVerbMatrix: SerialVerbMatrixResult;
    diachronicByYear: DiachronicByYearResult;
    sentenceLengthStats: SentenceLengthStatsResult;
    compoundTerminologyPatterns: CompoundTerminologyStat[];
}

export interface AnalyzeGrammarOptions {
    targetPath?: string;
    vxd2008Path?: string;
    sed1976Path?: string;
    cacheDir?: string;
    vov4CorpusPath?: string;
    rawShardsDir?: string;
    chunkSize?: number;
}

export function assertSafeGrammarOutputPath(outputPath: string): string;

export function analyzeGrammarCorpora(options?: AnalyzeGrammarOptions): GrammarAnalysisResult;
