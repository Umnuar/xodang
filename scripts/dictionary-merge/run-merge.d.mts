import type { MergedMasterCorpus } from './merge-lexicon.mjs';
import type { Vov4MiningResult } from './vov4-phrase-miner.mjs';

export interface MergePipelineResult {
    outputXlsxPath: string;
    mergeSummaryPath: string;
    grammarStatsPath: string;
    sheetNames: string[];
    totalRowsWritten: number;
    merged: MergedMasterCorpus;
    vov4Mining: Vov4MiningResult;
}

export function executeMergePipeline(options?: {
    targetPath?: string;
    vxd2008Path?: string;
    sed1976Path?: string;
    cacheDir?: string;
    outputXlsxPath?: string;
    mergeSummaryPath?: string;
    grammarStatsPath?: string;
}): MergePipelineResult;
