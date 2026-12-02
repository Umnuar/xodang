import type { SheetDefinition } from './xlsx-writer.mjs';

export interface VerifyXlsxResult {
    ok: boolean;
    filePath: string;
    sheetCount: number;
    sheetNames: string[];
    totalRows: number;
    zipEntries: number;
}

export function verifyXlsxWorkbook(filePath: string, expectedSheets: SheetDefinition[]): VerifyXlsxResult;
