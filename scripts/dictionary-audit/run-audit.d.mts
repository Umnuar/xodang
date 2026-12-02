import type { WorkbookAuditResult } from './audit-engine.mjs';
import type { GrammarAnalysisResult } from './grammar-analyzer.mjs';

export interface AuditPipelineResult {
    outputXlsxPath: string;
    summaryJsonPath: string;
    grammarJsonPath: string;
    sheetNames: string[];
    totalRowsWritten: number;
    audit: WorkbookAuditResult;
    grammar: GrammarAnalysisResult;
}

export function executeAuditPipeline(options?: {
    targetPath?: string;
    vxd2008Path?: string;
    sed1976Path?: string;
    cacheDir?: string;
    outputXlsxPath?: string;
    summaryJsonPath?: string;
    grammarJsonPath?: string;
}): AuditPipelineResult;
