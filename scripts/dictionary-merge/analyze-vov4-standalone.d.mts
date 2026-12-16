import type {
    SerialVerbPatternStat,
    VovCuratedSentence,
    VovGenreStatRow,
    VovPhraseEntry
} from './vov4-phrase-miner.mjs';

export interface StandaloneCategoryStat {
    category: string;
    genreGroup: string;
    articles: number;
    articlesWithAudio: number;
    sentences: number;
    words: number;
}

export interface StandaloneNewWordStat {
    token: string;
    totalFreq: number;
    articleCount: number;
    sampleSentence: string;
    sampleTitle: string;
    sampleUrl: string;
}

export interface StandaloneAnalysisSummary {
    analyzedAt: string;
    corpusPath: string;
    outDir: string;
    wordsDictionaryPath: string;
    totals: {
        allArticles: number;
        includedArticles: number;
        excludedMultimediaArticles: number;
        articlesWithAudio: number;
        audioArticleRatePct: number;
        sentences: number;
        wordTokens: number;
    };
    byCategory: StandaloneCategoryStat[];
    coverage: {
        dictionaryEntriesCount: number;
        dictionaryUniqueTokens: number;
        corpusUniqueTokens: number;
        matchedUniqueTokens: number;
        uniqueCoveragePct: number;
        totalWordTokens: number;
        matchedTokenOccurrences: number;
        tokenOccurrenceCoveragePct: number;
    };
    topNewWords: StandaloneNewWordStat[];
    genreComparison: VovGenreStatRow[];
    serialVerbPatterns: SerialVerbPatternStat[];
    performance: {
        elapsedMs: number;
        articlesPerSec: number;
        rssMb: number;
        heapUsedMb: number;
        externalMb: number;
    };
}

export interface StandaloneAnalysisResult {
    summary: StandaloneAnalysisSummary;
    phrasesPayload: {
        generatedAt: string;
        corpusPath: string;
        totalPhrases: number;
        byPrimaryCategory: Record<string, number>;
        phrases: VovPhraseEntry[];
    };
    sentencesPayload: {
        generatedAt: string;
        corpusPath: string;
        totalSentences: number;
        byCategory: Record<string, number>;
        sentences: VovCuratedSentence[];
    };
    outputFiles: {
        summaryPath: string;
        phrasesPath: string;
        sentencesPath: string;
        reportPath: string;
    };
}

export function assertSafeOutputDir(
    outDir: string,
    options?: { projectRoot?: string; allowProjectDir?: boolean }
): string;

export function analyzeVov4Standalone(options?: {
    corpusPath?: string;
    outDir?: string;
    wordsJsonPath?: string;
    projectRoot?: string;
    maxPhrases?: number;
    maxCuratedSentences?: number;
    topNewWordsLimit?: number;
    allowProjectDir?: boolean;
}): StandaloneAnalysisResult;
