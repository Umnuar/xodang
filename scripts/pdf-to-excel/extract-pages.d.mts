export function resolveUnicodeFilePath(targetPath: string): string;

export interface ExtractedPageMeta {
    page: number;
    width: number;
    height: number;
    bytes: number;
    file: string;
}

export interface ExtractManifest {
    sourceFile: string;
    sourcePath: string;
    totalPages: number;
    extractedCount: number;
    pages: ExtractedPageMeta[];
}

export function extractPdfPages(pdfPathOrDirAndName: string, outputDir: string): ExtractManifest;
