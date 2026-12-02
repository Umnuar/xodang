export type WordOriginType =
    | 'VOV4_MOI_HOAN_TOAN'
    | 'VOV4_BIEN_THE_CHINH_TA'
    | 'CAU_SONG_NGU_MOI';

export type ReviewPriority =
    | 'P1_RAT_PHO_BIEN'
    | 'P2_PHO_BIEN'
    | 'P3_BO_SUNG';

export type MorphPrefix =
    | 'tơ-'
    | 'kơ-'
    | 'pơ-'
    | 'mơ-'
    | 'rơ-'
    | 'hơ-'
    | 'lơ-'
    | 'Gốc đơn tiết';

export type InferredPos =
    | 'Danh từ'
    | 'Động từ / Tính từ'
    | 'Liên từ / Trạng từ'
    | 'Tổng hợp (cần xem ngữ cảnh)';

export interface KwicCollocation {
    phrase: string;
    freq: number;
    source: 'Cum_Tu_VOV4' | 'VOV4_Bigram';
}

export interface VovKwicContext {
    sentence: string;
    title: string;
    url: string;
}

export interface BilingualKwicContext {
    sentence: string;
    translationVi: string;
    source: string;
}

export interface KwicWordCandidate {
    xdWord: string;
    wordOriginType: WordOriginType;
    reviewPriority: ReviewPriority;
    hasStandaloneHeadword: boolean;
    appearsInDictionaryTokens: boolean;
    vovFreq: number;
    articleCount: number;
    bilingualSentFreq: number;
    morphPrefix: MorphPrefix;
    inferredPos: InferredPos;
    topCollocations: KwicCollocation[];
    kwicContexts: {
        vov4: VovKwicContext[];
        bilingual: BilingualKwicContext[];
    };
    phoneticHints: string[];
}

export interface KwicExtractionStats {
    vovTotalArticlesInCorpus: number;
    vovExcludedMultimediaArticles: number;
    vovPureXodangArticles: number;
    vovPureXodangSentences: number;
    vovPureXodangTokens: number;
    dictionaryStandaloneHeadwords: number;
    dictionaryAllTokenForms: number;
    bilingualSentencesScanned: number;
    sealangEntriesIndexed: number;
    vxd2008EntriesIndexed: number;
    totalCandidates: number;
    candidatesInDictionaryCompoundsOnly: number;
    byOriginType: Record<WordOriginType, number>;
    byReviewPriority: Record<ReviewPriority, number>;
}

export interface KwicExtractionResult {
    generatedAt: string;
    stats: KwicExtractionStats;
    candidates: KwicWordCandidate[];
}

export interface ExtractKwicOptions {
    cacheDir?: string;
    mergedXlsxPath?: string;
    vxd2008Path?: string;
    vov4CorpusPath?: string;
    sealangPath?: string;
    outputPath?: string;
    writeOutput?: boolean;
}

export function extractKwicWordCandidates(options?: ExtractKwicOptions): KwicExtractionResult;
