#!/usr/bin/env node
/**
 * Standalone VOV4 Xơ Đăng Corpus Analyzer (Read-Only on Project Data)
 *
 * Streams `vov4_corpus.jsonl` (or legacy `.json`) and runs independent vocabulary,
 * phrase, sentence, and category analytics without EVER modifying `public/data/`,
 * `docs/*.xlsx`, or Supabase.
 *
 * Usage:
 *   node scripts/dictionary-merge/analyze-vov4-standalone.mjs \
 *     --corpus data-cache/vov4/vov4_corpus.jsonl \
 *     --out-dir data-cache/vov4-analysis
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    DEFAULT_CORPUS_CACHE_DIR,
    forEachVov4ArticleSync,
    resolveVov4CorpusFile
} from '../dictionary-audit/corpus-reader.mjs';
import {
    normalizeNfc,
    normalizeXoDangVariants,
    stripParentheticalNotes,
    tokenizeXoDang
} from '../dictionary-audit/normalizer.mjs';
import { mineVov4PhrasesAndGrammar } from './vov4-phrase-miner.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const EXCLUDED_MULTIMEDIA_CATS = new Set([
    'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
    'video-clip-hodrue-xuang-video-clip-ca-nhac',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
]);

const FOLK_CULTURE_CATS = new Set([
    'cheh-xo-ing-pole-pola-van-nghe-dan-gian',
    'mohno-tua-lem-tro-van-hoa',
    'pro-poro-san-khau-truyen-thanh'
]);

const BOILERPLATE_TOKENS = new Set([
    'vov', 'vov4', 'xodang', 'http', 'https', 'www', 'html', 'com', 'vn',
    'video', 'clip', 'audio', 'radio', 'youtube', 'facebook', 'zalo', 'email',
    'covid', 'ocop', 'kpi', 'tivi', 'internet', 'km', 'kg', 'ha', 'usd'
]);

const PROTECTED_PROJECT_SUBDIRS = ['public', 'docs'];
const LEGACY_SHIM_MAX_BYTES = 32 * 1024 * 1024;

function isSubPath(targetPath, parentPath) {
    const normTarget = process.platform === 'win32'
        ? path.resolve(targetPath).toLowerCase()
        : path.resolve(targetPath);
    const normParent = process.platform === 'win32'
        ? path.resolve(parentPath).toLowerCase()
        : path.resolve(parentPath);
    const rel = path.relative(normParent, normTarget);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Hard safety gate preventing standalone analysis output from writing into
 * `public/` or `docs/` unless `--allow-project-dir` is explicitly enabled.
 */
export function assertSafeOutputDir(outDir, options = {}) {
    if (!outDir || typeof outDir !== 'string') {
        throw new Error('Thiếu đường dẫn --out-dir hợp lệ.');
    }
    const resolvedOut = path.resolve(outDir);
    if (options.allowProjectDir) {
        return resolvedOut;
    }

    const rootsToCheck = new Set([
        path.resolve(options.projectRoot || REPO_ROOT),
        path.resolve(process.cwd())
    ]);

    for (const root of rootsToCheck) {
        for (const sub of PROTECTED_PROJECT_SUBDIRS) {
            const protectedDir = path.join(root, sub);
            if (isSubPath(resolvedOut, protectedDir)) {
                throw new Error(
                    `Từ chối ghi kết quả vào thư mục dự án được bảo vệ (${sub}/): "${resolvedOut}". `
                    + 'Hãy chọn thư mục trong data-cache/ hoặc thư mục tạm, hoặc truyền --allow-project-dir nếu thực sự muốn ghi đè.'
                );
            }
        }
    }

    return resolvedOut;
}

function loadReadOnlyWordsIndex(wordsJsonPath) {
    const exactKeys = new Set();
    const unifiedKeys = new Set();
    let entriesCount = 0;

    if (!wordsJsonPath || !fs.existsSync(wordsJsonPath)) {
        return { entriesCount, exactKeys, unifiedKeys, sourcePath: wordsJsonPath || '' };
    }

    const raw = JSON.parse(fs.readFileSync(wordsJsonPath, 'utf8'));
    const rows = Array.isArray(raw) ? raw : [];
    entriesCount = rows.length;

    for (const row of rows) {
        const xdRaw = Array.isArray(row) ? row[1] : (row?.ethnic || row?.x || '');
        if (!xdRaw) continue;
        const cleaned = stripParentheticalNotes(String(xdRaw));
        for (const part of cleaned.split(/[;,/]/)) {
            for (const tok of tokenizeXoDang(part)) {
                if (!tok || /^\d+$/.test(tok)) continue;
                const vars = normalizeXoDangVariants(tok);
                if (vars.exact) exactKeys.add(vars.exact);
                if (vars.orthographyUnified) unifiedKeys.add(vars.orthographyUnified);
                if (vars.dialectUnified) unifiedKeys.add(vars.dialectUnified);
            }
        }
    }

    return { entriesCount, exactKeys, unifiedKeys, sourcePath: wordsJsonPath };
}

function articleHasAudio(art) {
    if (!art || typeof art !== 'object') return false;
    if (art.hasAudio === true) return true;
    const strFields = [art.audioUrl, art.audio, art.audioSrc, art.mp3Url, art.mediaAudio];
    if (strFields.some((v) => typeof v === 'string' && v.trim().length > 0)) {
        return true;
    }
    if (Array.isArray(art.audioUrls) && art.audioUrls.some((v) => typeof v === 'string' && v.trim().length > 0)) {
        return true;
    }
    return false;
}

function balancePhrasesAcrossCategories(phrases, maxPhrases) {
    if (!Array.isArray(phrases) || phrases.length === 0) return [];
    const buckets = new Map();
    for (const p of phrases) {
        const primaryCat = Array.isArray(p.categories) && p.categories.length > 0
            ? p.categories[0]
            : 'khac';
        let list = buckets.get(primaryCat);
        if (!list) {
            list = [];
            buckets.set(primaryCat, list);
        }
        list.push(p);
    }

    const ptrs = new Map([...buckets.keys()].map((k) => [k, 0]));
    const balanced = [];
    const seen = new Set();
    let progress = true;
    while (balanced.length < maxPhrases && progress) {
        progress = false;
        for (const [cat, list] of buckets.entries()) {
            const idx = ptrs.get(cat) || 0;
            if (idx < list.length) {
                ptrs.set(cat, idx + 1);
                progress = true;
                const item = list[idx];
                if (!seen.has(item.phrase)) {
                    seen.add(item.phrase);
                    balanced.push(item);
                    if (balanced.length >= maxPhrases) break;
                }
            }
        }
    }
    return balanced;
}

function runStreamingFallbackMiner(corpusPath, maxPhrases, maxCuratedSentences) {
    const ngramMap = new Map();
    const catStatsMap = new Map();
    const curatedCandidates = [];
    const seenSentences = new Set();
    let totalArticles = 0;
    let totalSentences = 0;
    let totalWords = 0;

    forEachVov4ArticleSync(corpusPath, (art) => {
        const cat = normalizeNfc(art?.category || 'khac');
        if (EXCLUDED_MULTIMEDIA_CATS.has(cat)) return;
        const genreGroup = FOLK_CULTURE_CATS.has(cat) ? 'DanGian_VanHoa' : 'ThoiSu_ChinhSach_KinhTe';
        const title = normalizeNfc(art?.title || '');
        const url = normalizeNfc(art?.url || '');
        const sents = Array.isArray(art?.sentences) ? art.sentences : [];

        totalArticles += 1;
        let catEntry = catStatsMap.get(cat);
        if (!catEntry) {
            catEntry = { category: cat, genreGroup, articles: 0, sentences: 0, words: 0 };
            catStatsMap.set(cat, catEntry);
        }
        catEntry.articles += 1;

        for (const rawSent of sents) {
            const sent = normalizeNfc(rawSent).replace(/^VOV4?\.\s*Xơ\s*Đăng\s*[-–—:]\s*/i, '').trim();
            if (!sent) continue;
            const toks = tokenizeXoDang(sent.toLowerCase()).filter((t) => t && !/^\d+$/.test(t));
            if (toks.length < 2) continue;

            totalSentences += 1;
            totalWords += toks.length;
            catEntry.sentences += 1;
            catEntry.words += toks.length;

            for (let n = 2; n <= 3; n += 1) {
                for (let i = 0; i <= toks.length - n; i += 1) {
                    const phrase = toks.slice(i, i + n).join(' ');
                    if (phrase.length < 5) continue;
                    let item = ngramMap.get(phrase);
                    if (!item) {
                        if (ngramMap.size > 150000) continue;
                        item = {
                            phrase,
                            tokenCount: n,
                            totalFreq: 0,
                            articleUrls: new Set(),
                            categories: new Set(),
                            sampleSentence: sent,
                            sampleTitle: title,
                            sampleUrl: url
                        };
                        ngramMap.set(phrase, item);
                    }
                    item.totalFreq += 1;
                    if (item.articleUrls.size < 1000) item.articleUrls.add(url);
                    item.categories.add(cat);
                }
            }

            const key = sent.toLowerCase();
            if (!seenSentences.has(key) && sent.length >= 20 && sent.length <= 240 && curatedCandidates.length < maxCuratedSentences * 3) {
                seenSentences.add(key);
                curatedCandidates.push({
                    category: cat,
                    genreGroup,
                    grammarTags: [],
                    xd: sent,
                    title,
                    url,
                    wordCount: toks.length
                });
            }
        }
    });

    const phrases = [...ngramMap.values()]
        .filter((p) => p.articleUrls.size >= 2 && p.totalFreq >= 2)
        .sort((a, b) => (b.articleUrls.size * 10 + b.totalFreq) - (a.articleUrls.size * 10 + a.totalFreq))
        .slice(0, maxPhrases)
        .map((p) => ({
            phrase: p.phrase,
            tokenCount: p.tokenCount,
            totalFreq: p.totalFreq,
            articleCount: p.articleUrls.size,
            categories: [...p.categories].sort(),
            semanticGroup: 'Tổng hợp VOV4',
            sampleSentence: p.sampleSentence,
            sampleTitle: p.sampleTitle,
            sampleUrl: p.sampleUrl
        }));

    return {
        minedAt: new Date().toISOString(),
        totals: {
            articles: totalArticles,
            sentences: totalSentences,
            words: totalWords,
            byCategory: [...catStatsMap.values()].sort((a, b) => b.sentences - a.sentences)
        },
        genreComparison: [],
        serialVerbPatterns: [],
        phrases,
        curatedSentences: curatedCandidates.slice(0, maxCuratedSentences)
    };
}

function invokePhraseMinerSafe(corpusPath, maxPhrases, maxCuratedSentences) {
    try {
        return mineVov4PhrasesAndGrammar({
            vov4CorpusPath: corpusPath,
            maxPhrases,
            maxCuratedSentences
        });
    } catch (err) {
        const isJsonl = corpusPath.toLowerCase().endsWith('.jsonl');
        if (!isJsonl || !(err instanceof SyntaxError)) {
            throw err;
        }
        // Compatibility shim while `vov4-phrase-miner.mjs` on another wave transitions to native JSONL.
        const stat = fs.statSync(corpusPath);
        if (stat.size <= LEGACY_SHIM_MAX_BYTES) {
            const articles = [];
            forEachVov4ArticleSync(corpusPath, (art) => {
                articles.push(art);
            });
            const tmpPath = path.join(
                os.tmpdir(),
                `vov4-miner-shim-${process.pid}-${Date.now()}.json`
            );
            try {
                fs.writeFileSync(tmpPath, JSON.stringify({ articles }), 'utf8');
                return mineVov4PhrasesAndGrammar({
                    vov4CorpusPath: tmpPath,
                    maxPhrases,
                    maxCuratedSentences
                });
            } finally {
                if (fs.existsSync(tmpPath)) {
                    fs.unlinkSync(tmpPath);
                }
            }
        }
        return runStreamingFallbackMiner(corpusPath, maxPhrases, maxCuratedSentences);
    }
}

function roundPct(num, denom) {
    if (!denom) return 0;
    return Number(((num / denom) * 100).toFixed(2));
}

function buildMarkdownReport(summary, phrasesPayload, sentencesPayload) {
    const lines = [];
    lines.push('# Báo cáo Phân tích Độc lập Kho ngữ liệu VOV4 Tiếng Xơ Đăng');
    lines.push('');
    lines.push(`- **Thời điểm tạo**: ${summary.analyzedAt}`);
    lines.push(`- **Tệp ngữ liệu nguồn**: \`${summary.corpusPath}\``);
    lines.push(`- **Thư mục xuất độc lập**: \`${summary.outDir}\``);
    lines.push(`- **Hiệu năng chạy**: ${summary.performance.elapsedMs} ms · RAM RSS ${summary.performance.rssMb} MB (Heap ${summary.performance.heapUsedMb} MB)`);
    lines.push('');
    lines.push('## 1. Tổng quan quy mô kho ngữ liệu');
    lines.push('');
    lines.push('| Chỉ số | Giá trị |');
    lines.push('| :--- | ---: |');
    lines.push(`| Tổng số bài viết đọc được | ${summary.totals.allArticles.toLocaleString('en-US')} |`);
    lines.push(`| Số bài thuần ngữ liệu (loại multimedia) | ${summary.totals.includedArticles.toLocaleString('en-US')} |`);
    lines.push(`| Số bài bị loại (âm nhạc / video clip) | ${summary.totals.excludedMultimediaArticles.toLocaleString('en-US')} |`);
    lines.push(`| Số bài có tệp âm thanh (audio) | ${summary.totals.articlesWithAudio.toLocaleString('en-US')} (${summary.totals.audioArticleRatePct}%) |`);
    lines.push(`| Tổng số câu thuần Xơ Đăng | ${summary.totals.sentences.toLocaleString('en-US')} |`);
    lines.push(`| Tổng lượt từ (word tokens) | ${summary.totals.wordTokens.toLocaleString('en-US')} |`);
    lines.push(`| Số từ đơn duy nhất (unique types) | ${summary.coverage.corpusUniqueTokens.toLocaleString('en-US')} |`);
    lines.push('');
    lines.push('## 2. Thống kê theo chuyên mục VOV4');
    lines.push('');
    lines.push('| Chuyên mục | Nhóm thể loại | Số bài | Có audio | Số câu | Lượt từ |');
    lines.push('| :--- | :--- | ---: | ---: | ---: | ---: |');
    for (const c of summary.byCategory) {
        lines.push(`| \`${c.category}\` | ${c.genreGroup} | ${c.articles} | ${c.articlesWithAudio} | ${c.sentences} | ${c.words} |`);
    }
    lines.push('');
    lines.push('## 3. Độ phủ đối chiếu từ điển hiện tại (`public/data/words.json`, chỉ đọc)');
    lines.push('');
    lines.push(`- Số mục từ trong \`words.json\`: **${summary.coverage.dictionaryEntriesCount.toLocaleString('en-US')}** (${summary.coverage.dictionaryUniqueTokens.toLocaleString('en-US')} token chuẩn hóa)`);
    lines.push(`- Độ phủ theo **từ duy nhất (type coverage)**: **${summary.coverage.matchedUniqueTokens.toLocaleString('en-US')} / ${summary.coverage.corpusUniqueTokens.toLocaleString('en-US')} (${summary.coverage.uniqueCoveragePct}%)**`);
    lines.push(`- Độ phủ theo **lượt từ (token coverage)**: **${summary.coverage.matchedTokenOccurrences.toLocaleString('en-US')} / ${summary.coverage.totalWordTokens.toLocaleString('en-US')} (${summary.coverage.tokenOccurrenceCoveragePct}%)**`);
    lines.push('');
    lines.push('### Top 20 từ đơn mới tần suất cao chưa có trong `words.json`');
    lines.push('');
    lines.push('| # | Từ Xơ Đăng | Tổng tần suất | Số bài | Câu ví dụ mẫu |');
    lines.push('| ---: | :--- | ---: | ---: | :--- |');
    summary.topNewWords.slice(0, 20).forEach((w, idx) => {
        const sample = String(w.sampleSentence || '').replace(/\|/g, '\\|').slice(0, 110);
        lines.push(`| ${idx + 1} | \`${w.token}\` | ${w.totalFreq} | ${w.articleCount} | ${sample} |`);
    });
    lines.push('');
    lines.push(`## 4. Cụm từ & Thuật ngữ tinh tuyển (${phrasesPayload.totalPhrases} cụm)`);
    lines.push('');
    lines.push('| # | Cụm từ | Nhóm ngữ nghĩa | Tần suất | Số bài |');
    lines.push('| ---: | :--- | :--- | ---: | ---: |');
    phrasesPayload.phrases.slice(0, 20).forEach((p, idx) => {
        lines.push(`| ${idx + 1} | \`${p.phrase}\` | ${p.semanticGroup || '—'} | ${p.totalFreq} | ${p.articleCount} |`);
    });
    lines.push('');
    lines.push(`## 5. Kho câu báo chí & dân gian tinh tuyển (${sentencesPayload.totalSentences} câu)`);
    lines.push('');
    sentencesPayload.sentences.slice(0, 10).forEach((s, idx) => {
        lines.push(`${idx + 1}. **[${s.category}]** ${s.xd}`);
    });
    lines.push('');
    return lines.join('\n');
}

export function analyzeVov4Standalone(options = {}) {
    const startedAt = performance.now();
    const corpusPath = resolveVov4CorpusFile(options.corpusPath || DEFAULT_CORPUS_CACHE_DIR);
    if (!fs.existsSync(corpusPath)) {
        throw new Error(`Không tìm thấy tệp ngữ liệu VOV4: "${corpusPath}"`);
    }

    const outDir = assertSafeOutputDir(
        options.outDir || path.join(DEFAULT_CORPUS_CACHE_DIR, 'standalone-analysis'),
        {
            projectRoot: options.projectRoot || REPO_ROOT,
            allowProjectDir: Boolean(options.allowProjectDir)
        }
    );

    const wordsJsonPath = options.wordsJsonPath || path.join(REPO_ROOT, 'public', 'data', 'words.json');
    const maxPhrases = Math.max(10, Number(options.maxPhrases) || 1800);
    const maxCuratedSentences = Math.max(10, Number(options.maxCuratedSentences) || 4000);
    const topNewWordsLimit = Math.max(10, Number(options.topNewWordsLimit) || 500);

    const dictIndex = loadReadOnlyWordsIndex(wordsJsonPath);

    let allArticles = 0;
    let includedArticles = 0;
    let excludedMultimediaArticles = 0;
    let articlesWithAudio = 0;
    let totalSentences = 0;
    let totalWordTokens = 0;
    let matchedTokenOccurrences = 0;

    const categoryMap = new Map();
    const tokenStats = new Map();

    forEachVov4ArticleSync(corpusPath, (art) => {
        allArticles += 1;
        const cat = normalizeNfc(art?.category || 'khac');
        const hasAudio = articleHasAudio(art);
        if (hasAudio) articlesWithAudio += 1;

        if (EXCLUDED_MULTIMEDIA_CATS.has(cat)) {
            excludedMultimediaArticles += 1;
            return;
        }

        includedArticles += 1;
        const genreGroup = FOLK_CULTURE_CATS.has(cat) ? 'DanGian_VanHoa' : 'ThoiSu_ChinhSach_KinhTe';
        let catRec = categoryMap.get(cat);
        if (!catRec) {
            catRec = {
                category: cat,
                genreGroup,
                articles: 0,
                articlesWithAudio: 0,
                sentences: 0,
                words: 0
            };
            categoryMap.set(cat, catRec);
        }
        catRec.articles += 1;
        if (hasAudio) catRec.articlesWithAudio += 1;

        const title = normalizeNfc(art?.title || '');
        const url = normalizeNfc(art?.url || '');
        const sents = Array.isArray(art?.sentences) ? art.sentences : [];
        const seenInArticle = new Set();

        for (const rawSent of sents) {
            const sent = normalizeNfc(rawSent)
                .replace(/^VOV4?\.\s*Xơ\s*Đăng\s*[-–—:]\s*/i, '')
                .trim();
            if (!sent) continue;
            const tokens = tokenizeXoDang(sent).filter((t) => t && !/^\d+$/.test(t));
            if (tokens.length === 0) continue;

            totalSentences += 1;
            totalWordTokens += tokens.length;
            catRec.sentences += 1;
            catRec.words += tokens.length;

            for (const rawTok of tokens) {
                const vars = normalizeXoDangVariants(rawTok);
                const key = vars.exact;
                if (!key) continue;

                const isKnown = dictIndex.exactKeys.has(key)
                    || (vars.orthographyUnified && dictIndex.unifiedKeys.has(vars.orthographyUnified))
                    || (vars.dialectUnified && dictIndex.unifiedKeys.has(vars.dialectUnified));
                if (isKnown) {
                    matchedTokenOccurrences += 1;
                }

                let entry = tokenStats.get(key);
                if (!entry) {
                    entry = {
                        token: key,
                        totalFreq: 0,
                        articleCount: 0,
                        knownInWordsJson: Boolean(isKnown),
                        sampleSentence: sent,
                        sampleTitle: title,
                        sampleUrl: url
                    };
                    tokenStats.set(key, entry);
                }
                entry.totalFreq += 1;
                if (!seenInArticle.has(key)) {
                    seenInArticle.add(key);
                    entry.articleCount += 1;
                }
            }
        }
    });

    let matchedUniqueTokens = 0;
    const newWordCandidates = [];
    for (const entry of tokenStats.values()) {
        if (entry.knownInWordsJson) {
            matchedUniqueTokens += 1;
        } else if (
            entry.token.length >= 2
            && !BOILERPLATE_TOKENS.has(entry.token)
            && !/^\d+$/.test(entry.token)
        ) {
            newWordCandidates.push(entry);
        }
    }

    newWordCandidates.sort((a, b) => (
        b.totalFreq - a.totalFreq
        || b.articleCount - a.articleCount
        || a.token.localeCompare(b.token, 'vi')
    ));
    const topNewWords = newWordCandidates.slice(0, topNewWordsLimit).map((item) => ({
        token: item.token,
        totalFreq: item.totalFreq,
        articleCount: item.articleCount,
        sampleSentence: item.sampleSentence,
        sampleTitle: item.sampleTitle,
        sampleUrl: item.sampleUrl
    }));

    const mined = invokePhraseMinerSafe(corpusPath, maxPhrases, maxCuratedSentences);
    const balancedPhrases = balancePhrasesAcrossCategories(mined.phrases || [], maxPhrases);
    const curatedSentences = Array.isArray(mined.curatedSentences) ? mined.curatedSentences : [];

    const byCategory = [...categoryMap.values()].sort(
        (a, b) => b.articles - a.articles || b.sentences - a.sentences || a.category.localeCompare(b.category)
    );

    const elapsedMs = Number((performance.now() - startedAt).toFixed(2));
    const mem = process.memoryUsage();
    const toMb = (bytes) => Number((bytes / (1024 * 1024)).toFixed(2));

    const summary = {
        analyzedAt: new Date().toISOString(),
        corpusPath,
        outDir,
        wordsDictionaryPath: dictIndex.sourcePath,
        totals: {
            allArticles,
            includedArticles,
            excludedMultimediaArticles,
            articlesWithAudio,
            audioArticleRatePct: roundPct(articlesWithAudio, allArticles),
            sentences: totalSentences,
            wordTokens: totalWordTokens
        },
        byCategory,
        coverage: {
            dictionaryEntriesCount: dictIndex.entriesCount,
            dictionaryUniqueTokens: dictIndex.exactKeys.size,
            corpusUniqueTokens: tokenStats.size,
            matchedUniqueTokens,
            uniqueCoveragePct: roundPct(matchedUniqueTokens, tokenStats.size),
            totalWordTokens,
            matchedTokenOccurrences,
            tokenOccurrenceCoveragePct: roundPct(matchedTokenOccurrences, totalWordTokens)
        },
        topNewWords,
        genreComparison: mined.genreComparison || [],
        serialVerbPatterns: mined.serialVerbPatterns || [],
        performance: {
            elapsedMs,
            articlesPerSec: elapsedMs > 0 ? Number(((allArticles / elapsedMs) * 1000).toFixed(1)) : 0,
            rssMb: toMb(mem.rss),
            heapUsedMb: toMb(mem.heapUsed),
            externalMb: toMb(mem.external)
        }
    };

    const phrasesByCategory = {};
    for (const p of balancedPhrases) {
        const primaryCat = Array.isArray(p.categories) && p.categories.length > 0 ? p.categories[0] : 'khac';
        phrasesByCategory[primaryCat] = (phrasesByCategory[primaryCat] || 0) + 1;
    }

    const phrasesPayload = {
        generatedAt: summary.analyzedAt,
        corpusPath,
        totalPhrases: balancedPhrases.length,
        byPrimaryCategory: phrasesByCategory,
        phrases: balancedPhrases
    };

    const sentencesByCategory = {};
    for (const s of curatedSentences) {
        const cat = s.category || 'khac';
        sentencesByCategory[cat] = (sentencesByCategory[cat] || 0) + 1;
    }

    const sentencesPayload = {
        generatedAt: summary.analyzedAt,
        corpusPath,
        totalSentences: curatedSentences.length,
        byCategory: sentencesByCategory,
        sentences: curatedSentences
    };

    const reportMd = buildMarkdownReport(summary, phrasesPayload, sentencesPayload);

    fs.mkdirSync(outDir, { recursive: true });
    const outputFiles = {
        summaryPath: path.join(outDir, 'vov4-full-summary.json'),
        phrasesPath: path.join(outDir, 'vov4-phrases-top.json'),
        sentencesPath: path.join(outDir, 'vov4-curated-sentences.json'),
        reportPath: path.join(outDir, 'vov4-report.md')
    };

    fs.writeFileSync(outputFiles.summaryPath, JSON.stringify(summary, null, 2).normalize('NFC'), 'utf8');
    fs.writeFileSync(outputFiles.phrasesPath, JSON.stringify(phrasesPayload, null, 2).normalize('NFC'), 'utf8');
    fs.writeFileSync(outputFiles.sentencesPath, JSON.stringify(sentencesPayload, null, 2).normalize('NFC'), 'utf8');
    fs.writeFileSync(outputFiles.reportPath, reportMd.normalize('NFC'), 'utf8');

    return {
        summary,
        phrasesPayload,
        sentencesPayload,
        outputFiles
    };
}

function parseCliArgs(argv) {
    const opts = {
        corpusPath: '',
        outDir: '',
        wordsJsonPath: '',
        maxPhrases: 1800,
        maxCuratedSentences: 4000,
        topNewWordsLimit: 500,
        allowProjectDir: false
    };

    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--corpus' && argv[i + 1]) opts.corpusPath = argv[++i];
        else if (arg === '--out-dir' && argv[i + 1]) opts.outDir = argv[++i];
        else if (arg === '--words' && argv[i + 1]) opts.wordsJsonPath = argv[++i];
        else if (arg === '--max-phrases' && argv[i + 1]) opts.maxPhrases = Number(argv[++i]) || 1800;
        else if (arg === '--max-sentences' && argv[i + 1]) opts.maxCuratedSentences = Number(argv[++i]) || 4000;
        else if (arg === '--top-words' && argv[i + 1]) opts.topNewWordsLimit = Number(argv[++i]) || 500;
        else if (arg === '--allow-project-dir') opts.allowProjectDir = true;
    }

    return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    try {
        const cli = parseCliArgs(process.argv.slice(2));
        const res = analyzeVov4Standalone(cli);
        console.log(JSON.stringify({
            ok: true,
            totals: res.summary.totals,
            coverage: res.summary.coverage,
            phrases: res.phrasesPayload.totalPhrases,
            curatedSentences: res.sentencesPayload.totalSentences,
            performance: res.summary.performance,
            outputFiles: res.outputFiles
        }, null, 2));
    } catch (err) {
        console.error(`[analyze-vov4-standalone] ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
    }
}
