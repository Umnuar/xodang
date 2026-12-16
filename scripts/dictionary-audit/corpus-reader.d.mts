export interface Vov4ArticleRecord {
    articleId?: string;
    category?: string;
    title?: string;
    url?: string;
    date?: string;
    audioUrl?: string;
    audio?: string;
    audioSrc?: string;
    mp3Url?: string;
    mediaAudio?: string;
    audioUrls?: string[];
    hasAudio?: boolean;
    wordCount?: number;
    sentences?: string[];
    [key: string]: unknown;
}

export const DEFAULT_CORPUS_CACHE_DIR: string;

export function getDefaultCorpusCacheDir(): string;

export function resolveVov4CorpusFile(cacheDirOrPath?: string): string;

export function forEachVov4ArticleSync(
    filePath: string,
    callback: (article: Vov4ArticleRecord, index: number) => boolean | void,
    options?: { chunkSize?: number }
): number;
