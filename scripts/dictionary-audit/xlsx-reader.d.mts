export interface ParsedXlsxWorkbook {
    filePath: string;
    sheetOrder: string[];
    sheets: Map<string, string[][]>;
}

export function readXlsxWorkbook(filePath: string): ParsedXlsxWorkbook;
