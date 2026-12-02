import type { MergePipelineStats } from './merge-lexicon.mjs';

export interface BuildMasterDictionaryOptions {
    targetPath?: string;
    vxd2008Path?: string;
    sed1976Path?: string;
    cacheDir?: string;
    outputXlsxPath?: string;
}

export interface BuildMasterDictionaryResult {
    ok: boolean;
    outputXlsxPath: string;
    sheetNames: string[];
    totalRowsWritten: number;
    sheetRowCounts: Record<string, number>;
    driveIdStats: {
        sourceTuDienWithDriveId: number;
        tuDienPrimaryAssigned: number;
        tuDienSecondaryAssigned: number;
        quarantinedWithDriveId: number;
        unmatchedAppCleanWithDriveId: number;
    };
    quizStats: {
        totalQuestions: number;
        autoFixedP0Question8: boolean;
    };
    gameStats: {
        totalRows: number;
        missingQuestionRows: number;
    };
    stats: MergePipelineStats;
}

export function buildMasterDictionaryWorkbook(
    options?: BuildMasterDictionaryOptions
): BuildMasterDictionaryResult;
