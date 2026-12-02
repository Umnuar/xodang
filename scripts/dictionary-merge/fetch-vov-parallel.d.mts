export interface VovVietnameseArticle {
    url: string;
    articleId: string;
    source: 'vov4.vov.vn' | 'vov.vn';
    category: string;
    title: string;
    date: string;
    lead: string;
    paragraphs: string[];
    sentences: string[];
    wordCount: number;
}

export interface BlockedEndpointRecord {
    url: string;
    status: number;
    reason: string;
}

export interface VovVietnameseCorpusPayload {
    fetchedAt: string;
    dateWindow: {
        minYm: number;
        maxYm: number;
    };
    discoveredVov4Categories: string[];
    blockedEndpoints: BlockedEndpointRecord[];
    crawlStats: {
        listingPagesFetched: number;
        candidateUrlsDiscovered: number;
        articlesAttempted: number;
        fetchFailures: number;
        filteredOutsideWindow: number;
        vov4ViCount: number;
        vovVnCount: number;
        elapsedMs: number;
    };
    totalArticles: number;
    articles: VovVietnameseArticle[];
}

export interface MatchedArticlePair {
    xdArticleId: string;
    xdUrl: string;
    xdCategory: string;
    xdTitle: string;
    xdDate: string;
    viArticleId: string;
    viUrl: string;
    viSource: string;
    viCategory: string;
    viTitle: string;
    viDate: string;
    score: number;
    dateDiffDays: number | null;
    anchorCount: number;
    specificAnchorCount: number;
    matchedAnchors: string[];
    seedLexicalScore: number;
    alignedSentenceCount: number;
}

export interface AlignedSentencePair {
    type: 'title' | 'body';
    xdArticleId: string;
    viArticleId: string;
    xdUrl: string;
    viUrl: string;
    xd: string;
    vi: string;
    score: number;
    lengthRatio: number;
    sharedAnchors: string[];
}

export interface ParallelSampleSentence {
    xd: string;
    vi: string;
    xdUrl: string;
    viUrl: string;
}

export interface InducedWordEntry {
    xdWord: string;
    normalizedKey: string;
    inducedVi: string;
    alternativeVi: string[];
    matchedArticles: number;
    coocCount: number;
    xdDocFreq: number;
    score: number;
    dice: number;
    pmi: number;
    confidence: 'high' | 'medium';
    sampleSentences: ParallelSampleSentence[];
}

export interface InducedPhraseEntry {
    phrase: string;
    inducedVi: string;
    alternativeVi: string[];
    semanticGroup: string;
    corpusTotalFreq: number;
    matchedArticles: number;
    coocCount: number;
    score: number;
    dice: number;
    pmi: number;
    confidence: 'high' | 'medium';
    sampleSentences: ParallelSampleSentence[];
}

export interface VovParallelAlignmentResult {
    alignedAt: string;
    stats: {
        xdTotalArticles: number;
        xdPureArticles: number;
        xdExcludedMultimedia: number;
        viTotalArticles: number;
        matchedArticlePairsCount: number;
        alignedTitlePairsCount: number;
        alignedBodySentencePairsCount: number;
        alignedTotalUnitsCount: number;
        inducedWordsCount: number;
        inducedHighConfWordsCount: number;
        inducedPhrasesCount: number;
        blockedEndpointsCount: number;
    };
    blockedEndpoints: BlockedEndpointRecord[];
    matchedArticlePairs: MatchedArticlePair[];
    alignedSentences: AlignedSentencePair[];
    inducedWords: InducedWordEntry[];
    inducedPhrases: InducedPhraseEntry[];
}

export function fetchVovVietnameseCorpus(options?: {
    cacheDir?: string;
    outPath?: string;
    maxArticles?: number;
    delayMs?: number;
    concurrency?: number;
    timeoutMs?: number;
    minYm?: number;
    maxYm?: number;
    timeBudgetMs?: number;
    force?: boolean;
}): Promise<VovVietnameseCorpusPayload>;

export function alignVovParallelCorpora(options?: {
    cacheDir?: string;
    vov4CorpusPath?: string;
    viArticlesPath?: string;
    xlsxPath?: string;
    outPath?: string;
}): VovParallelAlignmentResult;
