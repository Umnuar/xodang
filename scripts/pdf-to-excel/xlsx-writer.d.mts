export interface SheetDefinition {
    name: string;
    headers: string[];
    rows: Array<Record<string, unknown> | unknown[]>;
    colWidths?: number[];
    highlightRows?: Set<number> | number[];
    integerCols?: Set<string> | string[];
}

export interface WriteXlsxResult {
    filePath: string;
    bytes: number;
    sheetNames: string[];
    uniqueStrings: number;
    totalStringRefs: number;
}

export function computeCrc32(buffer: Uint8Array): number;
export function columnIndexToLetters(zeroBasedIndex: number): string;
export function writeXlsxWorkbook(filePath: string, sheets: SheetDefinition[]): WriteXlsxResult;
