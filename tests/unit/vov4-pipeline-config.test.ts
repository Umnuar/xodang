import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    DEFAULT_CORPUS_CACHE_DIR,
    forEachVov4ArticleSync,
    resolveVov4CorpusFile,
    type Vov4ArticleRecord
} from '../../scripts/dictionary-audit/corpus-reader.mjs';
import {
    analyzeVov4Standalone,
    assertSafeOutputDir
} from '../../scripts/dictionary-merge/analyze-vov4-standalone.mjs';

const REPO_ROOT = path.resolve(__dirname, '../..');

const fsExtended = fs as typeof fs & {
    mkdtempSync: (prefix: string) => string;
    rmSync: (target: string, options?: { recursive?: boolean; force?: boolean }) => void;
};

const EIGHT_PIPELINE_FILES = [
    'scripts/dictionary-merge/run-merge.mjs',
    'scripts/dictionary-merge/merge-lexicon.mjs',
    'scripts/dictionary-merge/build-master-dictionary.mjs',
    'scripts/dictionary-merge/fetch-vov-parallel.mjs',
    'scripts/dictionary-merge/internal-word-aligner.mjs',
    'scripts/dictionary-audit/grammar-analyzer.mjs',
    'scripts/dictionary-audit/audit-engine.mjs',
    'scripts/dictionary-audit/run-audit.mjs'
];

const NINE_VOV4_CATEGORIES = [
    'tơdroăng-mơnhông-thoi-su',
    'pơkâ-chinh-sach',
    'kinh-te-nong-nghiep',
    'giao-duc-y-te',
    'xa-hoi-doi-song',
    'an-ninh-quoc-phong',
    'cheh-xo-ing-pole-pola-van-nghe-dan-gian',
    'mohno-tua-lem-tro-van-hoa',
    'pro-poro-san-khau-truyen-thanh'
];

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
    const osModId = 'node:os';
    const osMod = (await import(osModId)) as { tmpdir: () => string };
    const dir = fsExtended.mkdtempSync(path.join(osMod.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir && fs.existsSync(dir)) {
            fsExtended.rmSync(dir, { recursive: true, force: true });
        }
    }
});

describe('VOV4 pipeline cache config & streaming JSONL support', () => {
    it('removes hardcoded personal cache path from all 8 pipeline scripts and avoids JSON.parse on vov4 corpus paths', () => {
        expect(DEFAULT_CORPUS_CACHE_DIR).not.toContain('9f2735a4-e6c4-4737-b370-8a5b0d9f7750');

        for (const relPath of EIGHT_PIPELINE_FILES) {
            const absPath = path.join(REPO_ROOT, relPath);
            const source = fs.readFileSync(absPath, 'utf8');
            expect(source, `${relPath} still contains hardcoded UUID cache path`).not.toContain(
                '9f2735a4-e6c4-4737-b370-8a5b0d9f7750'
            );
            expect(source, `${relPath} still contains hardcoded antigravity-cli brain path`).not.toContain(
                'antigravity-cli\\brain'
            );
            expect(source, `${relPath} still directly JSON.parse-reads vov4 corpus`).not.toMatch(
                /JSON\.parse\(\s*fs\.readFileSync\(\s*(?:vov4CorpusPath|vovPath)\b/
            );
        }
    });

    it('resolveVov4CorpusFile prioritizes vov4_corpus.jsonl and falls back to vov4_corpus.json', async () => {
        const dir = await makeTempDir('vov4-resolve-');
        const jsonPath = path.join(dir, 'vov4_corpus.json');
        const jsonlPath = path.join(dir, 'vov4_corpus.jsonl');

        fs.writeFileSync(jsonPath, JSON.stringify({ articles: [] }), 'utf8');
        expect(resolveVov4CorpusFile(dir)).toBe(jsonPath);

        fs.writeFileSync(jsonlPath, '{"title":"a"}\n', 'utf8');
        expect(resolveVov4CorpusFile(dir)).toBe(jsonlPath);
        expect(resolveVov4CorpusFile(jsonlPath)).toBe(jsonlPath);
    });

    it('forEachVov4ArticleSync streams .jsonl cleanly across UTF-8 multi-byte Xơ Đăng chunk boundaries and supports legacy .json', async () => {
        const dir = await makeTempDir('vov4-stream-');
        const jsonlPath = path.join(dir, 'vov4_corpus.jsonl');
        const jsonPath = path.join(dir, 'vov4_corpus.json');

        // Multi-byte UTF-8 Xơ Đăng text with combining breve (ơ̆, ê̆, ư̆, ô̆), ƀ, acute/circumflex
        const sampleText =
            "Mâu hok trò lăm hok tung hngêi hok nếo, tơdroăng mơnhông pơlê ƀă hơ'muăn kơxĭ ê̆ ơ̆ ư̆ ô̆.";
        const records = Array.from({ length: 120 }, (_, i) => ({
            articleId: `art-${i + 1}`,
            category: NINE_VOV4_CATEGORIES[i % NINE_VOV4_CATEGORIES.length],
            title: `Bài ${i + 1}: Tơdroăng pơlê ơ̆ ƀă ${i}`,
            url: `https://vov4.vov.vn/xodang/bai-${i + 1}.aspx`,
            sentences: [
                `${sampleText} (${i + 1})`,
                `Kơxĭ hngêi rông ƀă vâi krâ tối tơdroăng pơkâ kơ ${i + 1}.`
            ],
            wordCount: 30
        }));

        // Prepend UTF-8 BOM, mix CRLF and blank lines, and omit trailing newline
        const payload = `\uFEFF${records.map((r) => JSON.stringify(r)).join('\r\n\r\n')}`;
        expect(new TextEncoder().encode(payload).byteLength).toBeGreaterThan(20 * 1024);
        fs.writeFileSync(jsonlPath, payload, 'utf8');

        // Use 67-byte chunks so multi-byte UTF-8 Xơ Đăng sequences straddle chunk boundaries
        const readSmallChunk: Vov4ArticleRecord[] = [];
        const smallCount = forEachVov4ArticleSync(
            jsonlPath,
            (art) => {
                readSmallChunk.push(art);
            },
            { chunkSize: 67 }
        );
        expect(smallCount).toBe(records.length);
        expect(readSmallChunk).toHaveLength(records.length);
        expect(readSmallChunk[0].title).toBe(records[0].title);
        expect(readSmallChunk[records.length - 1].sentences?.[0]).toBe(records[records.length - 1].sentences[0]);
        expect(readSmallChunk.some((r) => String(r.sentences?.[0] ?? '').includes('\uFFFD'))).toBe(false);

        // Early stop when callback returns false
        const stoppedEarly: Vov4ArticleRecord[] = [];
        const earlyCount = forEachVov4ArticleSync(jsonlPath, (art) => {
            stoppedEarly.push(art);
            if (stoppedEarly.length >= 3) return false;
            return undefined;
        });
        expect(earlyCount).toBe(3);
        expect(stoppedEarly).toHaveLength(3);

        // Legacy .json fallback ({ articles: [...] })
        fs.writeFileSync(jsonPath, JSON.stringify({ articles: records.slice(0, 5) }), 'utf8');
        const readJson: Vov4ArticleRecord[] = [];
        const jsonCount = forEachVov4ArticleSync(jsonPath, (art) => {
            readJson.push(art);
        });
        expect(jsonCount).toBe(5);
        expect(readJson.map((a) => a.articleId)).toEqual(['art-1', 'art-2', 'art-3', 'art-4', 'art-5']);
    });

    it('analyze-vov4-standalone refuses writing to public/ or docs/ without --allow-project-dir', async () => {
        expect(() => assertSafeOutputDir(path.join(REPO_ROOT, 'public'))).toThrow(/public\//i);
        expect(() => assertSafeOutputDir(path.join(REPO_ROOT, 'public', 'data', 'nested'))).toThrow(/public\//i);
        expect(() => assertSafeOutputDir(path.join(REPO_ROOT, 'docs'))).toThrow(/docs\//i);
        expect(() => assertSafeOutputDir(path.join(REPO_ROOT, 'docs', 'khkt'))).toThrow(/docs\//i);

        // CLI invocation must exit non-zero and create nothing inside public/
        const dir = await makeTempDir('vov4-guard-');
        const corpusPath = path.join(dir, 'vov4_corpus.jsonl');
        fs.writeFileSync(
            corpusPath,
            `${JSON.stringify({ category: 'thoi-su', title: 'Test', url: 'https://vov4.vov.vn/1', sentences: ['Hngêi hok nếo.'] })}\n`,
            'utf8'
        );
        const forbiddenOut = path.join(REPO_ROOT, 'public', '__qa_forbidden_out__');
        const cpModId = 'node:child_process';
        const cpMod = (await import(cpModId)) as {
            execFileSync: (file: string, args: string[], opts?: { stdio?: string }) => unknown;
        };
        const procExecPath = (process as unknown as { execPath: string }).execPath;

        expect(() =>
            cpMod.execFileSync(
                procExecPath,
                [
                    path.join(REPO_ROOT, 'scripts/dictionary-merge/analyze-vov4-standalone.mjs'),
                    '--corpus',
                    corpusPath,
                    '--out-dir',
                    forbiddenOut
                ],
                { stdio: 'pipe' }
            )
        ).toThrow();
        expect(fs.existsSync(forbiddenOut)).toBe(false);
    });

    it('analyze-vov4-standalone streams .jsonl and exports all 4 standalone files into a temp directory', async () => {
        const dir = await makeTempDir('vov4-standalone-');
        const corpusPath = path.join(dir, 'vov4_corpus.jsonl');
        const outDir = path.join(dir, 'out');

        const lines: string[] = [];
        // 36 articles across 9 categories (4 per category) + 1 excluded multimedia article
        for (let i = 0; i < 36; i += 1) {
            const cat = NINE_VOV4_CATEGORIES[i % NINE_VOV4_CATEGORIES.length];
            const art = {
                articleId: `vov-${i + 1}`,
                category: cat,
                title: `Tơdroăng pơkâ mơnhông pơlê ${i + 1}`,
                url: `https://vov4.vov.vn/xodang/${cat}/bai-${i + 1}.aspx`,
                audioUrl: i % 2 === 0 ? `https://vov4.vov.vn/media/bai-${i + 1}.mp3` : '',
                sentences: [
                    'Mâu hok trò lăm hok tung hngêi hok nếo ƀă tơdroăng pơkâ kăn xiâm.',
                    'Kơnôm tơdroăng pơkâ dêi pơlê, hngêi rông rế hía rế lĕm tro.'
                ]
            };
            lines.push(JSON.stringify(art));
        }
        lines.push(
            JSON.stringify({
                articleId: 'vov-mm-1',
                category: 'video-clip-hodrue-xuang-video-clip-ca-nhac',
                title: 'Video clip ca nhac',
                url: 'https://vov4.vov.vn/xodang/video-1.aspx',
                audioUrl: 'https://vov4.vov.vn/media/video-1.mp3',
                sentences: ['Video clip ca nhạc Tây Nguyên.']
            })
        );
        fs.writeFileSync(corpusPath, `${lines.join('\n')}\n`, 'utf8');

        const result = analyzeVov4Standalone({
            corpusPath,
            outDir,
            wordsJsonPath: path.join(REPO_ROOT, 'public', 'data', 'words.json'),
            maxPhrases: 50,
            maxCuratedSentences: 30,
            topNewWordsLimit: 25
        });

        expect(fs.existsSync(result.outputFiles.summaryPath)).toBe(true);
        expect(fs.existsSync(result.outputFiles.phrasesPath)).toBe(true);
        expect(fs.existsSync(result.outputFiles.sentencesPath)).toBe(true);
        expect(fs.existsSync(result.outputFiles.reportPath)).toBe(true);

        const summary = JSON.parse(fs.readFileSync(result.outputFiles.summaryPath, 'utf8'));
        const phrases = JSON.parse(fs.readFileSync(result.outputFiles.phrasesPath, 'utf8'));
        const sentences = JSON.parse(fs.readFileSync(result.outputFiles.sentencesPath, 'utf8'));
        const reportMd = fs.readFileSync(result.outputFiles.reportPath, 'utf8');

        expect(summary.totals.allArticles).toBe(37);
        expect(summary.totals.includedArticles).toBe(36);
        expect(summary.totals.excludedMultimediaArticles).toBe(1);
        expect(summary.totals.articlesWithAudio).toBe(19);
        expect(summary.totals.sentences).toBe(72);
        expect(summary.byCategory).toHaveLength(9);
        expect(summary.coverage.dictionaryEntriesCount).toBeGreaterThan(0);
        expect(summary.coverage.corpusUniqueTokens).toBeGreaterThan(0);
        expect(summary.topNewWords.length).toBeGreaterThan(0);
        expect(summary.performance.elapsedMs).toBeGreaterThanOrEqual(0);
        expect(summary.performance.rssMb).toBeGreaterThan(0);

        expect(phrases.totalPhrases).toBeGreaterThan(0);
        expect(Array.isArray(phrases.phrases)).toBe(true);
        expect(sentences.totalSentences).toBeGreaterThan(0);
        expect(Array.isArray(sentences.sentences)).toBe(true);

        expect(reportMd).toContain('# Báo cáo Phân tích Độc lập Kho ngữ liệu VOV4 Tiếng Xơ Đăng');
        expect(reportMd).toContain('## 2. Thống kê theo chuyên mục VOV4');
        expect(reportMd).toBe(reportMd.normalize('NFC'));
    });
});
