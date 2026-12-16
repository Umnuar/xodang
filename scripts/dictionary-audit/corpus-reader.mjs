import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

const DEFAULT_CHUNK_BYTES = 64 * 1024;

export const DEFAULT_CORPUS_CACHE_DIR = path.resolve(process.env.VOV4_CACHE_DIR || 'data-cache/vov4');

export function getDefaultCorpusCacheDir() {
    return path.resolve(process.env.VOV4_CACHE_DIR || 'data-cache/vov4');
}

/**
 * Resolves the VOV4 corpus file path from either a cache directory or an explicit file path.
 * Prefers `vov4_corpus.jsonl` over legacy `vov4_corpus.json`.
 */
export function resolveVov4CorpusFile(cacheDirOrPath) {
    const base = cacheDirOrPath ? path.resolve(cacheDirOrPath) : getDefaultCorpusCacheDir();
    const lower = base.toLowerCase();

    if (lower.endsWith('.jsonl')) {
        if (fs.existsSync(base)) return base;
        const jsonSibling = `${base.slice(0, -1)}`;
        if (fs.existsSync(jsonSibling)) return jsonSibling;
        return base;
    }

    if (lower.endsWith('.json')) {
        if (fs.existsSync(base)) return base;
        const jsonlSibling = `${base}l`;
        if (fs.existsSync(jsonlSibling)) return jsonlSibling;
        return base;
    }

    const jsonlPath = path.join(base, 'vov4_corpus.jsonl');
    if (fs.existsSync(jsonlPath)) return jsonlPath;

    const jsonPath = path.join(base, 'vov4_corpus.json');
    if (fs.existsSync(jsonPath)) return jsonPath;

    return jsonlPath;
}

/**
 * Synchronously streams VOV4 articles from a `.jsonl` file in fixed 64KB UTF-8 chunks
 * (using StringDecoder so multi-byte Xơ Đăng characters straddling chunk boundaries
 * are never corrupted), or falls back to reading legacy `.json` corpus files.
 *
 * Returning `false` from `callback` stops iteration early.
 * Returns the total number of articles visited.
 */
export function forEachVov4ArticleSync(filePath, callback, options = {}) {
    if (!filePath || !fs.existsSync(filePath)) {
        return 0;
    }

    const resolvedPath = path.resolve(filePath);
    const isJsonl = resolvedPath.toLowerCase().endsWith('.jsonl');

    if (!isJsonl) {
        const raw = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
        const articles = Array.isArray(raw)
            ? raw
            : Array.isArray(raw?.articles)
                ? raw.articles
                : [];
        let count = 0;
        for (let i = 0; i < articles.length; i += 1) {
            const art = articles[i];
            if (!art || typeof art !== 'object') continue;
            const res = callback(art, count);
            count += 1;
            if (res === false) break;
        }
        return count;
    }

    const chunkBytes = Math.max(64, Number(options.chunkSize) || DEFAULT_CHUNK_BYTES);
    const buffer = Buffer.allocUnsafe(chunkBytes);
    const decoder = new StringDecoder('utf8');
    const fd = fs.openSync(resolvedPath, 'r');

    let remainder = '';
    let isFirstLine = true;
    let count = 0;
    let stopped = false;

    const processLine = (rawLine) => {
        let line = rawLine;
        if (isFirstLine) {
            isFirstLine = false;
            if (line.charCodeAt(0) === 0xfeff) {
                line = line.slice(1);
            }
        }
        if (line.endsWith('\r')) {
            line = line.slice(0, -1);
        }
        const trimmed = line.trim();
        if (!trimmed) return true;
        const parsed = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== 'object') return true;
        if (parsed.__meta === true && !parsed.sentences && !parsed.title && !parsed.url) {
            return true;
        }
        const res = callback(parsed, count);
        count += 1;
        return res !== false;
    };

    try {
        while (!stopped) {
            const bytesRead = fs.readSync(fd, buffer, 0, chunkBytes, null);
            if (bytesRead === 0) break;

            const chunkText = decoder.write(buffer.subarray(0, bytesRead));
            const combined = remainder + chunkText;
            let start = 0;
            let nlIdx = combined.indexOf('\n', start);

            while (nlIdx !== -1) {
                const line = combined.slice(start, nlIdx);
                if (!processLine(line)) {
                    stopped = true;
                    break;
                }
                start = nlIdx + 1;
                nlIdx = combined.indexOf('\n', start);
            }

            remainder = stopped ? '' : combined.slice(start);
        }

        if (!stopped) {
            const tail = remainder + decoder.end();
            if (tail) {
                processLine(tail);
            }
        }
    } finally {
        fs.closeSync(fd);
    }

    return count;
}
