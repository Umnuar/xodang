export interface VovPhraseEntry {
    phrase: string;
    tokenCount: number;
    totalFreq: number;
    articleCount: number;
    categories: string[];
    semanticGroup: string;
    sampleSentence: string;
    sampleTitle: string;
    sampleUrl: string;
}

export interface VovCuratedSentence {
    category: string;
    genreGroup: string;
    grammarTags: string[];
    xd: string;
    title: string;
    url: string;
    wordCount: number;
}

export interface VovGenreStatRow {
    metric: string;
    label: string;
    danGianVanHoaCount: number;
    danGianPer1kWords: number;
    thoiSuKinhTeCount: number;
    thoiSuPer1kWords: number;
}

export interface SerialVerbPatternStat {
    pattern: string;
    count: number;
    sampleSentence: string;
    sampleUrl: string;
}

export interface Vov4MiningResult {
    minedAt: string;
    totals: {
        articles: number;
        sentences: number;
        words: number;
        byCategory: Array<{ category: string; genreGroup: string; articles: number; sentences: number; words: number }>;
    };
    genreComparison: VovGenreStatRow[];
    serialVerbPatterns: SerialVerbPatternStat[];
    phrases: VovPhraseEntry[];
    curatedSentences: VovCuratedSentence[];
}

export function mineVov4PhrasesAndGrammar(options: {
    vov4CorpusPath: string;
    maxPhrases?: number;
    maxCuratedSentences?: number;
}): Vov4MiningResult;
