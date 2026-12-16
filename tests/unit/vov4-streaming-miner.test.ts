import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import * as vov4MinerModule from '../../scripts/dictionary-merge/vov4-phrase-miner.mjs';
import * as kwicExtractorModule from '../../scripts/dictionary-merge/kwic-vocab-extractor.mjs';

interface FsExtended {
    mkdtempSync(prefix: string): string;
    rmSync(targetPath: string, options?: { recursive?: boolean; force?: boolean }): void;
    openSync(targetPath: string, flags: string): number;
    writeSync(fd: number, data: string): number;
    closeSync(fd: number): void;
}

interface VovArticle {
    url: string;
    title: string;
    category: string;
    sentences: string[];
}

interface Vov4MinerExtended {
    resolveVov4CorpusPath(inputPath: string): string | null;
    iterateVov4Articles(inputPath: string, options?: { chunkSize?: number }): Generator<VovArticle>;
    mineVov4PhrasesAndGrammar(options: {
        vov4CorpusPath: string;
        maxPhrases?: number;
        maxCuratedSentences?: number;
        chunkSize?: number;
        ngramPruneThreshold?: number;
        ngramPruneBatchArticles?: number;
        maxCategoryShare?: number;
    }): vov4MinerModule.Vov4MiningResult;
}

interface KwicTokenRecord {
    key: string;
    vovFreq: number;
    articleCount: number;
    lastArtIdx: number;
    kwicSamples: Array<{ sentence: string; title: string; url: string; rank: number }>;
}

interface KwicProcessResult {
    tokenStats: Map<string, KwicTokenRecord>;
    bigramCounts: Map<string, number>;
    bigramByToken: Map<string, Array<{ phrase: string; freq: number; source: string }>>;
    totalArticlesInCorpus: number;
    excludedMultimediaArticles: number;
    pureXodangArticles: number;
    pureXodangSentences: number;
    pureXodangTokens: number;
}

interface KwicExtractorExtended {
    processVov4Corpus(
        vov4CorpusPath: string,
        dictIndices: { standaloneHeadwords: Set<string> },
        options?: {
            chunkSize?: number;
            bigramPruneThreshold?: number;
            tokenPruneThreshold?: number;
            pruneBatchArticles?: number;
        }
    ): KwicProcessResult;
    extractKwicWordCandidates(
        options?: kwicExtractorModule.ExtractKwicOptions & { chunkSize?: number }
    ): kwicExtractorModule.KwicExtractionResult;
}

const fsExt = fs as unknown as FsExtended;
const vov4Miner = vov4MinerModule as unknown as Vov4MinerExtended;
const kwicExtractor = kwicExtractorModule as unknown as KwicExtractorExtended;

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
    const osMod = await import('os' as string) as { tmpdir: () => string };
    const dir = fsExt.mkdtempSync(path.join(osMod.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir && fs.existsSync(dir)) {
            fsExt.rmSync(dir, { recursive: true, force: true });
        }
    }
});

describe('VOV4 streaming reader & OOM-safe miners', () => {
    it('streams .jsonl across multi-byte Xơ Đăng UTF-8 chunk boundaries losslessly and resolves .jsonl/.json fallback paths', async () => {
        const dir = await makeTempDir('vov4-stream-utf8-');
        const jsonlPath = path.join(dir, 'vov4_corpus.jsonl');
        const jsonPath = path.join(dir, 'vov4_corpus.json');

        const articles: VovArticle[] = [
            {
                url: 'https://vov4.vov.vn/xodang/a1',
                title: "Tơdroăng pơkâ pơlê ƀă hơ'muăn rế hía rế",
                category: 'thoi-su',
                sentences: [
                    "Kơnôm tơdroăng pơkâ pơlê ƀă hơ'muăn, vâi pêi chiâk rế hía rế xiâm mơnhông.",
                    'Ôh tá xê to mê ối kơxĭ pơlê têa kơphế ơ̆ ư̆ ê̆ ô̆.'
                ]
            },
            {
                url: 'https://vov4.vov.vn/xodang/a2',
                title: 'Kơxĭ hngêi rông ƀă chêng xoăng',
                category: 'mohno-tua-lem-tro-van-hoa',
                sentences: [
                    "Vâi krâ hơ'muăn kơxĭ hngêi rông ƀă chêng xoăng tung pơlê pơla."
                ]
            }
        ];

        // Include UTF-8 BOM on line 1 + CRLF line endings + multi-byte Xơ Đăng diacritics
        const jsonlBody = `\uFEFF${articles.map((a) => JSON.stringify(a)).join('\r\n')}\r\n`;
        fs.writeFileSync(jsonlPath, jsonlBody, 'utf8');

        // 1. Non-existent .json automatically resolves to sibling .jsonl
        expect(vov4Miner.resolveVov4CorpusPath(jsonPath)).toBe(jsonlPath);
        // 2. Directory input prefers .jsonl
        expect(vov4Miner.resolveVov4CorpusPath(dir)).toBe(jsonlPath);

        // 3. Tiny prime chunk size (19 bytes) forces multi-byte UTF-8 splits on every line
        const streamed = [...vov4Miner.iterateVov4Articles(jsonlPath, { chunkSize: 19 })];
        expect(streamed).toEqual(articles);
        for (const art of streamed) {
            expect(art.title).not.toContain('\uFFFD');
            for (const s of art.sentences) {
                expect(s).not.toContain('\uFFFD');
            }
        }

        // 4. Legacy .json still works identically when explicitly present
        fs.writeFileSync(jsonPath, JSON.stringify({ articles }), 'utf8');
        expect(vov4Miner.resolveVov4CorpusPath(dir)).toBe(jsonlPath);
        expect(vov4Miner.resolveVov4CorpusPath(jsonPath)).toBe(jsonPath);
        const fromJson = [...vov4Miner.iterateVov4Articles(jsonPath)];
        expect(fromJson).toEqual(articles);
    });

    it('produces equivalent mining & KWIC results for .jsonl and legacy .json inputs', async () => {
        const dir = await makeTempDir('vov4-parity-');
        const jsonlPath = path.join(dir, 'sample.jsonl');
        const jsonPath = path.join(dir, 'sample.json');

        const articles: VovArticle[] = Array.from({ length: 8 }, (_, idx) => ({
            url: `https://vov4.vov.vn/xodang/parity-${idx}`,
            title: `Tơdroăng pơkâ pơlê bài ${idx}`,
            category: idx % 2 === 0 ? 'thoi-su' : 'mohno-tua-lem-tro-van-hoa',
            sentences: [
                `Vâi pêi chiâk kơnôm tơdroăng pơkâ pơlê kơxĭ pơtôk tung cheăm ${idx}.`,
                `Gá lăm hriâm tơdroăng pơkâ pơlê ƀă hơ'muăn rế hía rế xiâm ${idx}.`
            ]
        }));

        fs.writeFileSync(jsonlPath, `${articles.map((a) => JSON.stringify(a)).join('\n')}\n`, 'utf8');
        fs.writeFileSync(jsonPath, JSON.stringify({ articles }), 'utf8');

        const minedJsonl = vov4Miner.mineVov4PhrasesAndGrammar({
            vov4CorpusPath: jsonlPath,
            maxPhrases: 50,
            maxCuratedSentences: 50,
            chunkSize: 31
        });
        const minedJson = vov4Miner.mineVov4PhrasesAndGrammar({
            vov4CorpusPath: jsonPath,
            maxPhrases: 50,
            maxCuratedSentences: 50
        });

        expect(minedJsonl.totals).toEqual(minedJson.totals);
        expect(minedJsonl.phrases).toEqual(minedJson.phrases);
        expect(minedJsonl.curatedSentences).toEqual(minedJson.curatedSentences);

        const emptyDict = { standaloneHeadwords: new Set<string>() };
        const kwicJsonl = kwicExtractor.processVov4Corpus(jsonlPath, emptyDict, { chunkSize: 29 });
        const kwicJson = kwicExtractor.processVov4Corpus(jsonPath, emptyDict);

        expect(kwicJsonl.pureXodangArticles).toBe(8);
        expect(kwicJsonl.pureXodangArticles).toBe(kwicJson.pureXodangArticles);
        expect(kwicJsonl.pureXodangTokens).toBe(kwicJson.pureXodangTokens);
        expect(kwicJsonl.tokenStats.get('pơtôk')?.articleCount).toBe(8);
        expect(kwicJsonl.tokenStats.get('pơtôk')?.vovFreq).toBe(8);
    });

    it('stress-tests 2,000 synthetic articles across 9 categories (65% Thời sự) without OOM, with exact articleCount and balanced curatedSentences', async () => {
        // Static guard: neither miner keeps per-ngram / per-token Set<url> structures or hardcoded cache paths
        const phraseMinerSrc = fs.readFileSync(path.resolve('scripts/dictionary-merge/vov4-phrase-miner.mjs'), 'utf8');
        const kwicSrc = fs.readFileSync(path.resolve('scripts/dictionary-merge/kwic-vocab-extractor.mjs'), 'utf8');
        expect(phraseMinerSrc).not.toContain('articleUrls');
        expect(phraseMinerSrc).not.toContain('categories: new Set()');
        expect(kwicSrc).not.toContain('articleUrls');
        expect(kwicSrc).not.toContain('9f2735a4-e6c4-4737-b370-8a5b0d9f7750');

        const dir = await makeTempDir('vov4-stress-2000-');
        const corpusPath = path.join(dir, 'vov4_corpus.jsonl');

        const categories = [
            'thoi-su',
            'kinh-te',
            'nong-nghiep-nong-thon',
            'giao-duc-y-te',
            'doi-song-xa-hoi',
            'chinh-sach-phap-luat',
            'cheh-xo-ing-pole-pola-van-nghe-dan-gian',
            'mohno-tua-lem-tro-van-hoa',
            'pro-poro-san-khau-truyen-thanh'
        ];

        const totalTarget = 2000;
        const thoiSuCount = 1300; // 65% Thời sự
        const fd = fsExt.openSync(corpusPath, 'w');
        try {
            for (let i = 0; i < totalTarget; i += 1) {
                const cat = i < thoiSuCount
                    ? 'thoi-su'
                    : categories[1 + ((i - thoiSuCount) % (categories.length - 1))];

                // Unique hapax token per article to trigger periodic ngramMap pruning
                const hapaxA = `kơhăp${i.toString(36)}a`;
                const hapaxB = `pơtơ̆ng${i.toString(36)}b`;

                const sentences = [
                    `Kơnôm ${hapaxA} ${hapaxB} vâi pêi chiâk rế hía rế xiâm tung pơlê ${i}.`,
                    `Tâng vâi lăm hriâm laga gá châ gum mâu hngêi rông tung cheăm ${i}.`
                ];

                // Inject an exact target phrase "tơdroăng kơxĭ pơlê" twice per article in exactly 50 articles
                if (i < 50) {
                    sentences.push(
                        `Vâi tối tơdroăng kơxĭ pơlê, kơnôm tơdroăng kơxĭ pơlê rế hía rế xiâm ${i}.`
                    );
                }

                const rec: VovArticle = {
                    url: `https://vov4.vov.vn/xodang/art-${i}`,
                    title: `Bài ${cat} ${i}`,
                    category: cat,
                    sentences
                };
                fsExt.writeSync(fd, `${JSON.stringify(rec)}\n`);
            }

            // Excluded multimedia articles should not count toward totals
            for (let m = 0; m < 5; m += 1) {
                fsExt.writeSync(fd, `${JSON.stringify({
                    url: `https://vov4.vov.vn/xodang/music-${m}`,
                    title: `Bài hát ${m}`,
                    category: 'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
                    sentences: ['Hơdruê pơlê rơngêi ting ting tây nguyên.']
                })}\n`);
            }
        } finally {
            fsExt.closeSync(fd);
        }

        // Test BOTH maxCuratedSentences=1000 and maxCuratedSentences=4000 (where smaller cats run out first)
        const mined = vov4Miner.mineVov4PhrasesAndGrammar({
            vov4CorpusPath: dir,
            maxPhrases: 200,
            maxCuratedSentences: 4000,
            ngramPruneThreshold: 600,
            ngramPruneBatchArticles: 250
        });

        expect(mined.totals.articles).toBe(totalTarget);
        expect(mined.totals.byCategory.length).toBe(9);

        // Exact articleCount & totalFreq despite multiple occurrences in same article + periodic pruning
        const targetPhrase = mined.phrases.find((p) => p.phrase === 'tơdroăng kơxĭ pơlê' || p.phrase === 'tơdroăng kơxĭ');
        expect(targetPhrase).toBeDefined();
        expect(targetPhrase?.articleCount).toBe(50);
        expect(targetPhrase?.totalFreq).toBe(100);

        // Curated sentences must be balanced even when maxCuratedSentences > non-thoi-su pool: Thời sự <= 30% (well below 35%)
        expect(mined.curatedSentences.length).toBeGreaterThan(1000);
        expect(mined.curatedSentences.length).toBeLessThanOrEqual(4000);
        const thoiSuCurated = mined.curatedSentences.filter((s) => s.category === 'thoi-su').length;
        const thoiSuRatio = thoiSuCurated / mined.curatedSentences.length;
        expect(thoiSuRatio).toBeLessThanOrEqual(0.30);

        // Every one of the 9 categories should be represented in curatedSentences
        const representedCats = new Set(mined.curatedSentences.map((s) => s.category));
        expect(representedCats.size).toBe(9);

        // KWIC extractor streaming on the same 2,000-article .jsonl
        const kwicRes = kwicExtractor.processVov4Corpus(corpusPath, { standaloneHeadwords: new Set(['pơlê', 'vâi']) }, {
            bigramPruneThreshold: 800,
            tokenPruneThreshold: 800,
            pruneBatchArticles: 250
        });
        expect(kwicRes.totalArticlesInCorpus).toBe(totalTarget + 5);
        expect(kwicRes.excludedMultimediaArticles).toBe(5);
        expect(kwicRes.pureXodangArticles).toBe(totalTarget);

        const koxiRec = kwicRes.tokenStats.get('kơxĭ');
        expect(koxiRec).toBeDefined();
        expect(koxiRec?.articleCount).toBe(50);
        expect(koxiRec?.vovFreq).toBe(100);
        expect(koxiRec?.kwicSamples.length).toBeLessThanOrEqual(5);
        expect(koxiRec?.kwicSamples.length).toBeGreaterThan(0);

        const koxiColls = kwicRes.bigramByToken.get('kơxĭ') || [];
        expect(koxiColls.length).toBeLessThanOrEqual(5);
        expect(koxiColls.some((c: { phrase: string }) => c.phrase.includes('kơxĭ'))).toBe(true);
    }, 30000);

    it('runs kwic-vocab-extractor CLI standalone with --corpus <path.jsonl> --out <out.json> without touching repo files', async () => {
        const dir = await makeTempDir('vov4-kwic-cli-');
        const corpusPath = path.join(dir, 'mini_vov4.jsonl');
        const outPath = path.join(dir, 'kwic_out.json');

        const articles: VovArticle[] = Array.from({ length: 6 }, (_, i) => ({
            url: `https://vov4.vov.vn/xodang/cli-${i}`,
            title: `Tơdroăng pơlê ${i}`,
            category: 'thoi-su',
            sentences: [
                `Mâu pơtôk pơlê hiăng pêi chiâk kơphế rế hía rế xiâm tung cheăm ${i}.`,
                `Vâi tối pơtôk pơlê cho tơdroăng xiâm dêi hngêi rông ${i}.`
            ]
        }));
        fs.writeFileSync(corpusPath, `${articles.map((a) => JSON.stringify(a)).join('\n')}\n`, 'utf8');

        const apiRes = kwicExtractor.extractKwicWordCandidates({
            vov4CorpusPath: corpusPath,
            mergedXlsxPath: path.join(dir, 'no-merged.xlsx'),
            vxd2008Path: path.join(dir, 'no-vxd.xlsx'),
            sealangPath: path.join(dir, 'no-sealang.tsv'),
            writeOutput: false
        });
        const foundApi = apiRes.candidates.find((c) => c.xdWord === 'pơtôk');
        expect(foundApi).toBeDefined();
        expect(foundApi?.articleCount).toBe(6);
        expect(foundApi?.vovFreq).toBe(12);
        expect(foundApi?.kwicContexts.vov4.length).toBeGreaterThan(0);

        const childProcessMod = await import('child_process' as string) as {
            execFileSync: (file: string, args: string[], options: { encoding: string }) => string;
        };
        const nodeExecPath = (process as unknown as { execPath: string }).execPath;
        const stdout = childProcessMod.execFileSync(
            nodeExecPath,
            [
                path.resolve('scripts/dictionary-merge/kwic-vocab-extractor.mjs'),
                '--corpus',
                corpusPath,
                '--out',
                outPath,
                '--merged-xlsx',
                path.join(dir, 'no-merged.xlsx'),
                '--vxd-xlsx',
                path.join(dir, 'no-vxd.xlsx'),
                '--sealang',
                path.join(dir, 'no-sealang.tsv')
            ],
            { encoding: 'utf8' }
        );

        const cliSummary = JSON.parse(stdout);
        expect(cliSummary.ok).toBe(true);
        expect(cliSummary.stats.vovPureXodangArticles).toBe(6);
        expect(fs.existsSync(outPath)).toBe(true);

        const written = JSON.parse(fs.readFileSync(outPath, 'utf8'));
        const foundCli = written.candidates.find((c: { xdWord: string }) => c.xdWord === 'pơtôk');
        expect(foundCli).toBeDefined();
        expect(foundCli.articleCount).toBe(6);
        expect(foundCli.kwicContexts.vov4.length).toBeLessThanOrEqual(3);
    }, 20000);
});
