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

export interface GrammarAnalysisResult {
    analyzedAt: string;
    corpusTotals: {
        VOV4: {
            articles: number;
            sentences: number;
            words: number;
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
}

export function analyzeGrammarCorpora(options: {
    targetPath: string;
    vxd2008Path: string;
    sed1976Path: string;
    cacheDir: string;
}): GrammarAnalysisResult;
