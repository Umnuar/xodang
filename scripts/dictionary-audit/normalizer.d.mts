export interface XoDangVariants {
    exact: string;
    orthographyUnified: string;
    dialectUnified: string;
    skeleton: string;
}

export function normalizeNfc(text: unknown): string;
export function stripParentheticalNotes(text: unknown): string;
export function normalizeLookupKey(text: unknown): string;
export function stripToSkeleton(text: unknown): string;
export function normalizeXoDangVariants(text: unknown): XoDangVariants;
export function tokenizeXoDang(text: unknown): string[];
export function detectFormattingIssues(row: string[], sheetName: string, isHeaderRow?: boolean): string[];
