import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    analyzeGrammarCorpora,
    assertSafeGrammarOutputPath,
    GRAMMAR_ANALYZER_VERSION
} from '../../scripts/dictionary-audit/grammar-analyzer.mjs';

interface FsExtended {
    mkdtempSync(prefix: string): string;
    rmSync(target: string, options?: { recursive?: boolean; force?: boolean }): void;
}

const fsExt = fs as unknown as FsExtended;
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

const SIXTEEN_NEW_V4_FEATURE_IDS = [
    'cop_cho',
    'neg_bu',
    'disc_klei_ko_nai',
    'disc_dreng',
    'disc_sap_ing_troh',
    'disc_paking',
    'disc_maloi',
    'disc_tio',
    'disc_moi_tiah',
    'disc_xua_me',
    'disc_la_ngia',
    'disc_hdr_nah',
    'comp_ta',
    'comp_pochong',
    'mod_potoi',
    'corr_re_hia_re'
];

describe('Grammar Analyzer v4.0 (streaming 42k-ready + 5 quantitative blocks)', () => {
    it('enforces streaming OOM-free design and protects public/ & docs/*.xlsx outputs', () => {
        expect(GRAMMAR_ANALYZER_VERSION).toBe('4.0');

        const src = fs.readFileSync(path.resolve('scripts/dictionary-audit/grammar-analyzer.mjs'), 'utf8');
        expect(src).not.toContain('vovSentences.push');
        expect(src).not.toMatch(/JSON\.parse\(\s*fs\.readFileSync\(\s*(?:vovPath|vov4CorpusPath)\b/);

        expect(() => assertSafeGrammarOutputPath(path.resolve('public/data/grammar.json'))).toThrow(/public\//i);
        expect(() => assertSafeGrammarOutputPath(path.resolve('docs/Từ Điển.xlsx'))).toThrow(/docs\/\*\.xlsx/i);
        expect(() => assertSafeGrammarOutputPath(path.resolve('data-cache/vov4-full/analysis/grammar_v4_stats.json'))).not.toThrow();
    });

    it('computes all 72 features, genreComparison, serialVerbMatrix, diachronicByYear (+ raw encoding curve), sentenceLengthStats, and compoundTerminologyPatterns', async () => {
        const dir = await makeTempDir('grammar-v4-unit-');
        const corpusPath = path.join(dir, 'vov4_corpus.jsonl');
        const shardsDir = path.join(dir, 'shards');
        fs.mkdirSync(shardsDir, { recursive: true });

        const cleanArticles = [
            {
                url: 'https://vov4.vov.vn/xodang/thoi-su/art-2015-1001.vov4',
                articleId: '1001',
                category: 'todroang-neo-ai-pole-pola-thoi-su-xa-hoi',
                title: 'Kăn xiâm hnê ngăn kong pơlê 2015',
                date: '12/03/2015',
                sentences: [
                    "VOV.Xơ Đăng - Kong pơlê ƀă tơnêi têa cho túa lĕm tro, klêi kơ 'nâi vâi pơtối pêi pro kong pơlê.",
                    'Drêng sap ing hơnăm 2015 troh nôkố, kăn xiâm hnê ngăn pơkuâ hnê ngăn hiăng tơplôu ƀă tơbleăng.',
                    'Pakĭng mê, malối tiô khôi hmâ, bu ai ngế tro kơxô laga kơnôm mâu ngế châ gum rế hía rế xiâm.',
                    'Môi tiah mê, xua mê la ngiâ hdrối nah gá lăm pêi pro xiâm tâ pơchông ƀă chiâk deăng.'
                ]
            },
            {
                url: 'https://vov4.vov.vn/xodang/thoi-su/art-2020-2002.vov4',
                articleId: '2002',
                category: 'todroang-neo-ai-pole-pola-thoi-su-xa-hoi',
                title: 'Tơdroăng cheăng 2020',
                date: '20/06/2020',
                sentences: [
                    'Vâi lăm troh cheăm lăm ngăn kuăn pơlê pêi cheăng ƀă tơkŭm po mâu tơdroăng.',
                    'Ôh tá xê to mê ối xuân chiâng châ hnê ngăn, tro pơxêh ôh ti bu chiang xun mau hiáng.'
                ]
            },
            {
                url: 'https://vov4.vov.vn/xodang/van-hoa/art-2026-3003.vov4',
                articleId: '3003',
                category: 'mohno-tua-lem-tro-van-hoa',
                title: 'Túa lĕm tro dêi pơlê pơla 2026',
                date: '28/11/2026',
                sentences: [
                    'Á ƀă má tối eh ngăn túa lĕm tro dêi pơlê pơla ƀă tơdroăng rêh ối.',
                    'Vâi krâ pơtối pêi pro châ mơhno, lăm pêi pro tơdroăng nếo ai ƀă hnoăng cheăng.'
                ]
            },
            // Excluded multimedia article — must be ignored
            {
                url: 'https://vov4.vov.vn/xodang/music/art-9999.vov4',
                articleId: '9999',
                category: 'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
                title: 'Hơdruê',
                date: '01/01/2026',
                sentences: ['Hơdruê pơlê rơngêi ting ting tây nguyên.']
            }
        ];

        fs.writeFileSync(
            corpusPath,
            `${cleanArticles.map((a) => JSON.stringify(a)).join('\n')}\n`,
            'utf8'
        );

        // Raw shards with 2015 legacy IME + HTML entities, 2020 HTML entity + genuine bracket, 2026 pure Unicode + duplicate ID
        const shardA = [
            {
                url: 'https://vov4.vov.vn/xodang/thoi-su/art-2015-1001.vov4',
                articleId: '1001',
                category: 'todroang-neo-ai-pole-pola-thoi-su-xa-hoi',
                date: '12/03/2015',
                title: 'T&ocirc;dro&atilde;ng 2015',
                lead: 'Ô vâi krâ nho\\ng o [ă pú hmâ!'
            },
            {
                url: 'https://vov4.vov.vn/xodang/thoi-su/art-2020-2002.vov4',
                articleId: '2002',
                category: 'todroang-neo-ai-pole-pola-thoi-su-xa-hoi',
                date: '20/06/2020',
                title: 'Tơdroăng 2020 [Ảnh minh họa]',
                lead: 'Vâi pêi chiâk &ndash; kơphế.'
            }
        ];
        const shardB = [
            // Duplicate 2020 article across overlapping shard (must deduplicate!)
            shardA[1],
            {
                url: 'https://vov4.vov.vn/xodang/van-hoa/art-2026-3003.vov4',
                articleId: '3003',
                category: 'mohno-tua-lem-tro-van-hoa',
                date: '28/11/2026',
                title: 'Túa lĕm tro dêi pơlê pơla [Ảnh đẹp]',
                lead: 'Vâi krâ pơtối pêi pro châ mơhno.'
            }
        ];
        fs.writeFileSync(path.join(shardsDir, 'shard-a.jsonl'), `${shardA.map((a) => JSON.stringify(a)).join('\n')}\n`, 'utf8');
        fs.writeFileSync(path.join(shardsDir, 'shard-b.jsonl'), `${shardB.map((a) => JSON.stringify(a)).join('\n')}\n`, 'utf8');
        // Failed shard should be ignored
        fs.writeFileSync(path.join(shardsDir, 'shard-b.failed.jsonl'), `${JSON.stringify({ articleId: 'bad', date: '01/01/2015', lead: 'a\\' })}\n`, 'utf8');

        const result = analyzeGrammarCorpora({
            vov4CorpusPath: corpusPath,
            rawShardsDir: shardsDir,
            targetPath: path.join(dir, 'missing-target.xlsx'),
            vxd2008Path: path.join(dir, 'missing-vxd.xlsx'),
            sed1976Path: path.join(dir, 'missing-sed.xlsx'),
            chunkSize: 64
        });

        // 1. Version & backward-compatible corpusTotals
        expect(result.version).toBe('4.0');
        expect(result.corpusTotals.VOV4.articles).toBe(3);
        expect(result.corpusTotals.VOV4.sentences).toBe(8);
        expect(result.features.length).toBe(72);

        // Verify ALL 16 new v4.0 feature IDs exist and matched > 0
        for (const id of SIXTEEN_NEW_V4_FEATURE_IDS) {
            const feat = result.features.find((f) => f.id === id);
            expect(feat, `Missing new v4 feature ${id}`).toBeDefined();
            expect(feat!.countsByCorpus.VOV4, `Expected VOV4 hits > 0 for ${id}`).toBeGreaterThan(0);
        }

        // 2. Genre comparison
        expect(result.genreComparison.danGianArticles).toBe(1);
        expect(result.genreComparison.thoiSuArticles).toBe(2);
        expect(result.genreComparison.metrics.length).toBe(18);
        const pron1sg = result.genreComparison.metrics.find((m) => m.id === 'pron_1sg_a');
        expect(pron1sg?.danGianCount).toBeGreaterThanOrEqual(1);
        expect(pron1sg?.thoiSuCount).toBe(0);

        // 3. Serial verb matrix
        const peiPro = result.serialVerbMatrix.actionResult.find((x) => x.pattern === 'pêi pro');
        expect(peiPro?.count).toBe(4);
        expect(peiPro?.sampleUrl).toContain('vov4.vov.vn');

        const lamTroh = result.serialVerbMatrix.motionGoal.find((x) => x.pattern === 'lăm troh');
        expect(lamTroh?.count).toBe(1);

        expect(result.serialVerbMatrix.passiveBenefactiveCha.some((x) => x.pattern === 'châ gum')).toBe(true);
        expect(result.serialVerbMatrix.passiveAdversativeTro.some((x) => x.pattern === 'tro kơxô')).toBe(true);
        expect(result.serialVerbMatrix.tripleSerialVerbs.some((x) => x.pattern === 'lăm pêi pro')).toBe(true);
        expect(result.serialVerbMatrix.tripleSerialVerbs.some((x) => x.pattern === 'pơtối pêi pro')).toBe(true);

        // 4. Diachronic 2015-2026 + raw encoding curve
        expect(result.diachronicByYear.yearRange).toEqual([2015, 2026]);
        expect(result.diachronicByYear.years).toHaveLength(12);
        const y2015 = result.diachronicByYear.years.find((y) => y.year === 2015)!;
        const y2020 = result.diachronicByYear.years.find((y) => y.year === 2020)!;
        const y2026 = result.diachronicByYear.years.find((y) => y.year === 2026)!;
        expect(y2015.articles).toBe(1);
        expect(y2020.articles).toBe(1);
        expect(y2026.articles).toBe(1);
        expect(y2015.counts.bBar_ba).toBeGreaterThan(0);
        expect(y2020.counts.oh_ta).toBe(1);
        expect(y2020.counts.oh_ti).toBe(1);

        const curve = result.diachronicByYear.rawEncodingCurve!;
        expect(curve).not.toBeNull();
        expect(curve.totalUniqueArticles).toBe(3); // deduplicated across shard-a and shard-b!
        const raw2015 = curve.byYear.find((y) => y.year === 2015)!;
        const raw2020 = curve.byYear.find((y) => y.year === 2020)!;
        const raw2026 = curve.byYear.find((y) => y.year === 2026)!;
        expect(raw2015.htmlNamedEntityPct).toBe(100);
        expect(raw2015.legacyImePct).toBe(100);
        expect(raw2015.pureUnicodePct).toBe(0);
        // 2020 had `&ndash;` + matched `[Ảnh minh họa]` -> HTML entity yes, legacy IME NO!
        expect(raw2020.htmlNamedEntityPct).toBe(100);
        expect(raw2020.legacyImePct).toBe(0);
        // 2026 had matched `[Ảnh đẹp]` -> 100% pure Unicode!
        expect(raw2026.legacyImePct).toBe(0);
        expect(raw2026.htmlNamedEntityPct).toBe(0);
        expect(raw2026.pureUnicodePct).toBe(100);

        // 5. Sentence length stats (exact O(1)-RAM histogram)
        expect(result.sentenceLengthStats.VOV4.sentenceCount).toBe(8);
        expect(result.sentenceLengthStats.VOV4.p50).toBeGreaterThan(0);
        expect(result.sentenceLengthStats.VOV4.p90).toBeGreaterThanOrEqual(result.sentenceLengthStats.VOV4.p50);
        expect(result.sentenceLengthStats.vov4ByCategory).toHaveLength(2);

        // 6. Compound terminology patterns (exact totalFreq & articleCount)
        expect(result.compoundTerminologyPatterns).toHaveLength(24);
        const kongPole = result.compoundTerminologyPatterns.find((c) => c.pattern === 'kong pơlê');
        expect(kongPole?.totalFreq).toBe(2); // appears twice in article 1001
        expect(kongPole?.articleCount).toBe(1); // only 1 distinct article!
        const tuaLemTro = result.compoundTerminologyPatterns.find((c) => c.pattern === 'túa lĕm tro');
        expect(tuaLemTro?.totalFreq).toBe(2);
        expect(tuaLemTro?.articleCount).toBe(2);
    });

    it('runs standalone CLI with --corpus, --raw-shards-dir, and --out cleanly', async () => {
        const dir = await makeTempDir('grammar-v4-cli-');
        const corpusPath = path.join(dir, 'mini.jsonl');
        const outPath = path.join(dir, 'analysis', 'grammar_v4_stats.json');

        fs.writeFileSync(
            corpusPath,
            `${JSON.stringify({
                url: 'https://vov4.vov.vn/xodang/thoi-su/cli-500.vov4',
                articleId: '500',
                category: 'todroang-neo-ai-pole-pola-thoi-su-xa-hoi',
                title: 'Tơdroăng pơkâ',
                date: '15/08/2025',
                sentences: ['Kong pơlê cho túa lĕm tro, vâi pơtối pêi pro rế hía rế xiâm.']
            })}\n`,
            'utf8'
        );

        const cp = await import('child_process' as string) as {
            execFileSync: (file: string, args: string[], opts: { encoding: string }) => string;
        };
        const nodeExecPath = (process as unknown as { execPath: string }).execPath;
        const stdout = cp.execFileSync(
            nodeExecPath,
            [
                path.resolve('scripts/dictionary-audit/grammar-analyzer.mjs'),
                '--corpus',
                corpusPath,
                '--raw-shards-dir',
                corpusPath,
                '--out',
                outPath,
                '--target-xlsx',
                path.join(dir, 'none1.xlsx'),
                '--vxd-xlsx',
                path.join(dir, 'none2.xlsx'),
                '--sed-xlsx',
                path.join(dir, 'none3.xlsx')
            ],
            { encoding: 'utf8' }
        );

        const summary = JSON.parse(stdout);
        expect(summary.ok).toBe(true);
        expect(summary.version).toBe('4.0');
        expect(summary.vov4Articles).toBe(1);
        expect(summary.featureCount).toBe(72);
        expect(fs.existsSync(outPath)).toBe(true);

        const written = JSON.parse(fs.readFileSync(outPath, 'utf8'));
        expect(written.version).toBe('4.0');
        expect(written.corpusTotals.VOV4.articles).toBe(1);
    }, 20000);
});
