import type { SheetDefinition } from './xlsx-writer.mjs';

export interface QaIssue {
    pdf_page: number;
    severity: 'ERROR' | 'WARN';
    code: string;
    detail: string;
}

export interface BookProcessResult {
    sheets: SheetDefinition[];
    qaReport: {
        book: string;
        totalPagesLoaded: number;
        errorCount: number;
        warnCount: number;
        flaggedPages: number[];
        issues: QaIssue[];
        [key: string]: unknown;
    };
}

export function normalizeText(value: unknown): string;
export function normalizeXoDang(value: unknown, preserveSmithOrthography?: boolean): string;
export function compareVietnameseHeadwords(a: string, b: string): number;
export function findDisallowedChars(text: string): string[];
export function loadExistingCsvHeadwords(csvPath: string): Set<string>;
export function loadBatchPages(batchDir: string, overridesPath?: string): Array<Record<string, unknown>>;
export function stitchSedangPages(pages: Array<Record<string, unknown>>, options?: Record<string, unknown>): BookProcessResult;
export function processSedangBook(batchDir: string, overridesPath?: string, existingCsvPath?: string, options?: Record<string, unknown>): BookProcessResult;
export function stitchVietXoDangPages(pages: Array<Record<string, unknown>>, options?: Record<string, unknown>): BookProcessResult;
export function processVietXoDangBook(batchDir: string, overridesPath?: string, existingCsvPath?: string, options?: Record<string, unknown>): BookProcessResult;
