import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    DEFAULT_CORPUS_CACHE_DIR,
    EXCLUDED_MULTIMEDIA_CATS,
    appendVov4ArticlesJsonl,
    canonicalizeVov4Category,
    extractArticleIdFromUrl,
    forEachVov4Article,
    normalizeVov4LegacyEncoding,
    writeCorpusManifest
} from './vov4-corpus-io.mjs';

const WRITE_BATCH_SIZE = 200;

function parseSortableDate(rawDate) {
    const str = String(rawDate || '').trim();
    if (!str) return null;
    const dmy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmy) {
        const day = dmy[1].padStart(2, '0');
        const month = dmy[2].padStart(2, '0');
        return `${dmy[3]}-${month}-${day}`;
    }
    const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) {
        return `${iso[1]}-${iso[2]}-${iso[3]}`;
    }
    return null;
}

function formatDateFromIso(isoDate) {
    if (!isoDate) return '';
    const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

function cleanArticleText(text) {
    return normalizeVov4LegacyEncoding(text || '')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeMergedArticle(article) {
    const category = canonicalizeVov4Category(article.category || 'khac') || 'khac';
    const title = cleanArticleText(article.title);
    const lead = cleanArticleText(article.lead);
    const paragraphs = Array.isArray(article.paragraphs)
        ? article.paragraphs.map((p) => cleanArticleText(p)).filter(Boolean)
        : [];
    const sentences = Array.isArray(article.sentences)
        ? article.sentences.map((s) => cleanArticleText(s)).filter(Boolean)
        : [];
    const wordCount = paragraphs.join(' ').split(/\s+/).filter(Boolean).length;

    return {
        ...article,
        category,
        title,
        lead,
        paragraphs,
        sentences,
        wordCount
    };
}

function getArticleQualityScore(article) {
    const sentences = Array.isArray(article.sentences) ? article.sentences.length : 0;
    const words = Number.isFinite(Number(article.wordCount)) ? Number(article.wordCount) : 0;
    const paragraphs = Array.isArray(article.paragraphs) ? article.paragraphs.length : 0;
    return { sentences, words, paragraphs };
}

function isRicherRecord(candidate, current) {
    if (candidate.sentences !== current.sentences) {
        return candidate.sentences > current.sentences;
    }
    if (candidate.words !== current.words) {
        return candidate.words > current.words;
    }
    return candidate.paragraphs > current.paragraphs;
}

function collectShardFiles(inDir, outCorpusPath) {
    const resolvedIn = path.resolve(inDir || DEFAULT_CORPUS_CACHE_DIR);
    const shardsSubDir = path.join(resolvedIn, 'shards');
    const scanDir = fs.existsSync(shardsSubDir) && fs.statSync(shardsSubDir).isDirectory()
        ? shardsSubDir
        : resolvedIn;

    if (!fs.existsSync(scanDir)) {
        return [];
    }

    const outResolved = path.resolve(outCorpusPath);
    return fs
        .readdirSync(scanDir)
        .filter((name) => name.endsWith('.jsonl') && !name.endsWith('.failed.jsonl'))
        .sort()
        .map((name) => path.join(scanDir, name))
        .filter((filePath) => path.resolve(filePath) !== outResolved);
}

/**
 * Two-pass streaming shard merger (keeps RAM bounded even for 42,000+ articles):
 *  - Pass 1: Scans every shard `.jsonl` line-by-line, drops empty & excluded multimedia rows,
 *            and records the winning `(shardIdx, recordIdx)` per canonical `articleId` (keeping
 *            whichever copy has more sentences/words).
 *  - Pass 2: Streams winners in shard order to `<outDir>/vov4_corpus.jsonl` via atomic rename
 *            and writes `<outDir>/vov4_manifest.json` with detailed per-category statistics.
 */
export function mergeVov4Shards(options = {}) {
    const inDir = path.resolve(options.inDir || DEFAULT_CORPUS_CACHE_DIR);
    const outDir = path.resolve(options.outDir || inDir);
    const outCorpusPath = path.join(outDir, 'vov4_corpus.jsonl');
    const outManifestPath = path.join(outDir, 'vov4_manifest.json');
    const shardFiles = collectShardFiles(inDir, outCorpusPath);

    let totalInputRecords = 0;
    let emptySkipped = 0;
    let excludedMultimediaSkipped = 0;
    let duplicatesRemoved = 0;

    // articleId -> { shardIdx, recordIdx, sentences, words, paragraphs }
    const winnersById = new Map();

    for (let shardIdx = 0; shardIdx < shardFiles.length; shardIdx += 1) {
        const shardPath = shardFiles[shardIdx];
        forEachVov4Article(shardPath, (article, recordIdx) => {
            totalInputRecords += 1;

            const category = canonicalizeVov4Category(article.category);
            if (EXCLUDED_MULTIMEDIA_CATS.has(category)) {
                excludedMultimediaSkipped += 1;
                return;
            }
            if (!Array.isArray(article.paragraphs) || article.paragraphs.length === 0) {
                emptySkipped += 1;
                return;
            }

            const rawId = article.articleId != null ? String(article.articleId).trim() : '';
            const canonicalId = rawId || extractArticleIdFromUrl(article.url);
            if (!canonicalId) {
                emptySkipped += 1;
                return;
            }

            const score = getArticleQualityScore(article);
            const prev = winnersById.get(canonicalId);
            if (!prev) {
                winnersById.set(canonicalId, { shardIdx, recordIdx, ...score });
            } else {
                duplicatesRemoved += 1;
                if (isRicherRecord(score, prev)) {
                    winnersById.set(canonicalId, { shardIdx, recordIdx, ...score });
                }
            }
        });
    }

    // Group winning record indices per shard for streaming Pass 2 write
    const winnersPerShard = Array.from({ length: shardFiles.length }, () => new Set());
    for (const winner of winnersById.values()) {
        winnersPerShard[winner.shardIdx].add(winner.recordIdx);
    }

    fs.mkdirSync(outDir, { recursive: true });
    const tmpPath = `${outCorpusPath}.tmp`;
    if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
    }

    let totalArticles = 0;
    let totalSentences = 0;
    let totalWords = 0;
    let totalWithAudio = 0;
    let globalMinIso = null;
    let globalMaxIso = null;
    const byCategory = {};
    const writeBuffer = [];

    const flushWriteBuffer = () => {
        if (writeBuffer.length > 0) {
            appendVov4ArticlesJsonl(tmpPath, writeBuffer);
            writeBuffer.length = 0;
        }
    };

    try {
        for (let shardIdx = 0; shardIdx < shardFiles.length; shardIdx += 1) {
            const wantedIndices = winnersPerShard[shardIdx];
            if (wantedIndices.size === 0) continue;

            forEachVov4Article(shardFiles[shardIdx], (rawArticle, recordIdx) => {
                if (!wantedIndices.has(recordIdx)) return;

                const article = normalizeMergedArticle(rawArticle);
                const cat = article.category;
                const sentences = article.sentences.length;
                const words = article.wordCount;
                const hasAudio = Boolean(article.hasAudio);
                const isoDate = parseSortableDate(article.date);

                totalArticles += 1;
                totalSentences += sentences;
                totalWords += words;
                if (hasAudio) totalWithAudio += 1;

                if (isoDate) {
                    if (!globalMinIso || isoDate < globalMinIso) globalMinIso = isoDate;
                    if (!globalMaxIso || isoDate > globalMaxIso) globalMaxIso = isoDate;
                }

                if (!byCategory[cat]) {
                    byCategory[cat] = {
                        articles: 0,
                        sentences: 0,
                        words: 0,
                        withAudio: 0,
                        _minIso: null,
                        _maxIso: null
                    };
                }
                const catStat = byCategory[cat];
                catStat.articles += 1;
                catStat.sentences += sentences;
                catStat.words += words;
                if (hasAudio) catStat.withAudio += 1;
                if (isoDate) {
                    if (!catStat._minIso || isoDate < catStat._minIso) catStat._minIso = isoDate;
                    if (!catStat._maxIso || isoDate > catStat._maxIso) catStat._maxIso = isoDate;
                }

                writeBuffer.push(article);
                if (writeBuffer.length >= WRITE_BATCH_SIZE) {
                    flushWriteBuffer();
                }
            });
        }
        flushWriteBuffer();

        if (!fs.existsSync(tmpPath)) {
            fs.writeFileSync(tmpPath, '', 'utf8');
        }
        fs.renameSync(tmpPath, outCorpusPath);
    } catch (err) {
        if (fs.existsSync(tmpPath)) {
            try {
                fs.unlinkSync(tmpPath);
            } catch {
                // Ignore temp cleanup error
            }
        }
        throw err;
    }

    const formattedCategories = {};
    for (const [cat, stat] of Object.entries(byCategory).sort((a, b) => b[1].articles - a[1].articles)) {
        formattedCategories[cat] = {
            articles: stat.articles,
            sentences: stat.sentences,
            words: stat.words,
            withAudio: stat.withAudio,
            earliestDate: formatDateFromIso(stat._minIso),
            latestDate: formatDateFromIso(stat._maxIso)
        };
    }

    const manifest = {
        generatedAt: new Date().toISOString(),
        corpusPath: outCorpusPath,
        sourceShards: shardFiles.map((f) => path.basename(f)),
        totalInputRecords,
        totalArticles,
        duplicatesRemoved,
        emptySkipped,
        excludedMultimediaSkipped,
        totalSentences,
        totalWords,
        totalWithAudio,
        earliestDate: formatDateFromIso(globalMinIso),
        latestDate: formatDateFromIso(globalMaxIso),
        byCategory: formattedCategories
    };

    writeCorpusManifest(outManifestPath, manifest);
    return manifest;
}

function parseMergeCliArgs(argv) {
    let inDir = DEFAULT_CORPUS_CACHE_DIR;
    let outDir = '';
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--in-dir' && argv[i + 1]) {
            inDir = path.resolve(argv[++i]);
        } else if (argv[i] === '--out-dir' && argv[i + 1]) {
            outDir = path.resolve(argv[++i]);
        }
    }
    return { inDir, outDir: outDir || inDir };
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
    const opts = parseMergeCliArgs(process.argv.slice(2));
    const manifest = mergeVov4Shards(opts);
    console.log(JSON.stringify(manifest, null, 2));
}
