import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    DEFAULT_CORPUS_CACHE_DIR,
    EXCLUDED_MULTIMEDIA_CATS,
    PURE_XODANG_VOV4_CATEGORIES,
    appendVov4ArticlesJsonl,
    canonicalizeVov4Category,
    decodeVov4HtmlEntities,
    extractArticleIdFromUrl,
    forEachVov4Article,
    loadExistingVov4Keys,
    normalizeVov4LegacyEncoding,
    resolveVov4CorpusPath,
    writeCorpusManifest
    // @ts-expect-error -- untyped .mjs script module
} from '../../scripts/dictionary-merge/vov4-corpus-io.mjs';
// @ts-expect-error -- untyped .mjs script module
import { mergeVov4Shards } from '../../scripts/dictionary-merge/merge-vov4-shards.mjs';
import {
    detectMaxPageFromHtml,
    extractArticleLinksFromHtml,
    parseCliArgs,
    parseVov4Article
    // @ts-expect-error -- untyped .mjs script module
} from '../../scripts/dictionary-merge/fetch-all-sources.mjs';

interface Vov4ArticleRecord {
    url: string;
    articleId?: string;
    category: string;
    title: string;
    date: string;
    hasAudio?: boolean;
    lead?: string;
    paragraphs: string[];
    sentences: string[];
    wordCount: number;
}

const fsExt = fs as unknown as {
    rmSync: (targetPath: string, options?: { recursive?: boolean; force?: boolean }) => void;
};

const createdDirs: string[] = [];

function makeTempDir(label: string): string {
    const dir = path.resolve(
        'data-cache',
        `.vitest-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
    fs.mkdirSync(dir, { recursive: true });
    createdDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (createdDirs.length > 0) {
        const dir = createdDirs.pop();
        if (dir && fs.existsSync(dir)) {
            fsExt.rmSync(dir, { recursive: true, force: true });
        }
    }
});

describe('vov4-corpus-io', () => {
    it('exports 9 verified pure Xơ Đăng categories with fixed chinh-sach slug and 3 excluded multimedia cats', () => {
        expect(PURE_XODANG_VOV4_CATEGORIES).toHaveLength(9);
        expect(PURE_XODANG_VOV4_CATEGORIES).toContain(
            'troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song'
        );
        expect(PURE_XODANG_VOV4_CATEGORIES).not.toContain(
            'troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song'
        );
        expect(EXCLUDED_MULTIMEDIA_CATS.size).toBe(3);
        for (const cat of PURE_XODANG_VOV4_CATEGORIES) {
            expect(EXCLUDED_MULTIMEDIA_CATS.has(cat)).toBe(false);
        }
        expect(typeof DEFAULT_CORPUS_CACHE_DIR).toBe('string');
        expect(DEFAULT_CORPUS_CACHE_DIR.length).toBeGreaterThan(0);
    });

    it('streams multi-byte Xơ Đăng UTF-8 JSONL cleanly across tiny buffer chunk boundaries and skips corrupt lines', () => {
        const dir = makeTempDir('utf8-jsonl');
        const jsonlPath = path.join(dir, 'nested', 'vov4_corpus.jsonl');

        const samples: Vov4ArticleRecord[] = [
            {
                url: 'https://vov4.vov.vn/xodang/todroang-neo-ai-pole-pola-thoi-su-xa-hoi/bai-1-100001.vov4',
                articleId: '100001',
                category: 'todroang-neo-ai-pole-pola-thoi-su-xa-hoi',
                title: 'Tơdroăng nếo ƀă kŏ pŭn lĕm mơ’no rơkong Rơtéang',
                date: '14/04/2026',
                hasAudio: true,
                paragraphs: [
                    'Ngế Xơ Đăng ƀă pôlế pôlá chêh xơ’íng kŏ pŭn lĕm.',
                    'Mơ’no tơdroăng pro xiam ƀa rếh ói kon pơlê.'
                ],
                sentences: [
                    'Ngế Xơ Đăng ƀă pôlế pôlá chêh xơ’íng kŏ pŭn lĕm.',
                    'Mơ’no tơdroăng pro xiam ƀa rếh ói kon pơlê.'
                ],
                wordCount: 22
            },
            {
                url: 'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/bai-2-100002.vov4',
                articleId: '100002',
                category: 'pei-chiak-nha-nong',
                title: 'Pêi chiăk tơdrăng hngêi krông ƀă kơdrĕ',
                date: '15/04/2026',
                hasAudio: false,
                paragraphs: ['Kon pơlê pêi chiăk kơdrĕ tơpŭi lĕm rơngŏi.'],
                sentences: ['Kon pơlê pêi chiăk kơdrĕ tơpŭi lĕm rơngŏi.'],
                wordCount: 9
            }
        ];

        const written = appendVov4ArticlesJsonl(jsonlPath, samples);
        expect(written).toBe(2);

        // Inject blank lines, CRLF, malformed JSON, primitive JSON, and a valid trailing line without trailing newline
        const existing = fs.readFileSync(jsonlPath, 'utf8');
        const third: Vov4ArticleRecord = {
            url: 'https://vov4.vov.vn/xodang/iva-suc-khoe/bai-3-100003.vov4',
            articleId: '100003',
            category: 'iva-suc-khoe',
            title: 'Iva kơdrĕ rơ’năk ƀă tơpŭi',
            date: '16/04/2026',
            hasAudio: false,
            paragraphs: ['Tơdroăng iva kon pơlê ƀă hngêi tơrŏng.'],
            sentences: ['Tơdroăng iva kon pơlê ƀă hngêi tơrŏng.'],
            wordCount: 8
        };
        fs.writeFileSync(
            jsonlPath,
            `${existing}\r\n   \r\n{corrupt-json-line\n"not-an-object"\n${JSON.stringify(third)}`,
            'utf8'
        );

        for (const chunkSize of [7, 13, 17, 31]) {
            const collected: Vov4ArticleRecord[] = [];
            const indices: number[] = [];
            const summary = forEachVov4Article(
                jsonlPath,
                (article: Vov4ArticleRecord, idx: number) => {
                    collected.push(article);
                    indices.push(idx);
                },
                { chunkSize }
            );

            expect(summary).toEqual({ count: 3, skippedInvalid: 2 });
            expect(indices).toEqual([0, 1, 2]);
            expect(collected.map((a) => a.articleId)).toEqual(['100001', '100002', '100003']);
            expect(collected[0].title).toBe(samples[0].title);
            expect(collected[0].title.includes('\uFFFD')).toBe(false);
            expect(collected[2].title).toBe(third.title);
        }
    });

    it('resolves corpus paths preferring .jsonl over legacy .json and reads legacy .json fallback', () => {
        const dir = makeTempDir('resolve-path');
        const legacyJsonPath = path.join(dir, 'vov4_corpus.json');
        const jsonlPath = path.join(dir, 'vov4_corpus.jsonl');

        // Empty dir -> defaults to vov4_corpus.jsonl
        expect(resolveVov4CorpusPath(dir)).toBe(jsonlPath);

        // Legacy .json only -> resolves to .json and reads articles array
        fs.writeFileSync(
            legacyJsonPath,
            JSON.stringify({
                articles: [
                    {
                        url: 'https://vov4.vov.vn/xodang/iva-suc-khoe/old-555.vov4',
                        category: 'iva-suc-khoe',
                        title: 'Bài cũ ƀă kŏ',
                        date: '01/01/2024',
                        paragraphs: ['Đoạn 1'],
                        sentences: ['Đoạn 1'],
                        wordCount: 2
                    }
                ]
            }),
            'utf8'
        );
        expect(resolveVov4CorpusPath(dir)).toBe(legacyJsonPath);

        const legacyItems: Vov4ArticleRecord[] = [];
        const res = forEachVov4Article(legacyJsonPath, (item: Vov4ArticleRecord) => {
            legacyItems.push(item);
        });
        expect(res).toEqual({ count: 1, skippedInvalid: 0 });
        expect(legacyItems[0].title).toBe('Bài cũ ƀă kŏ');

        // Once .jsonl exists alongside .json -> prefers .jsonl
        appendVov4ArticlesJsonl(jsonlPath, [
            {
                url: 'https://vov4.vov.vn/xodang/iva-suc-khoe/new-777.vov4',
                category: 'iva-suc-khoe',
                title: 'Bài mới',
                date: '02/01/2025',
                paragraphs: ['Đoạn mới'],
                sentences: ['Đoạn mới'],
                wordCount: 2
            }
        ]);
        expect(resolveVov4CorpusPath(dir)).toBe(jsonlPath);
        // Direct file passthrough stays unchanged
        expect(resolveVov4CorpusPath(legacyJsonPath)).toBe(legacyJsonPath);
    });

    it('loads existing URLs and articleIds (including extracting ID from URL) for fast resume', () => {
        const dir = makeTempDir('resume-keys');
        const jsonlPath = path.join(dir, 'shard.jsonl');

        appendVov4ArticlesJsonl(jsonlPath, [
            {
                url: 'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/a-2001.vov4',
                articleId: '2001',
                category: 'pei-chiak-nha-nong',
                title: 'A',
                date: '10/01/2025',
                paragraphs: ['P1'],
                sentences: ['P1'],
                wordCount: 1
            },
            {
                url: 'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/b-2002.vov4',
                category: 'pei-chiak-nha-nong',
                title: 'B',
                date: '11/01/2025',
                paragraphs: ['P2'],
                sentences: ['P2'],
                wordCount: 1
            }
        ]);

        const keys = loadExistingVov4Keys(jsonlPath);
        expect(keys.count).toBe(2);
        expect(keys.urls.has('https://vov4.vov.vn/xodang/pei-chiak-nha-nong/a-2001.vov4')).toBe(true);
        expect(keys.articleIds.has('2001')).toBe(true);
        expect(keys.articleIds.has('2002')).toBe(true);
        expect(extractArticleIdFromUrl('https://vov4.vov.vn/xodang/cat/slug-98765.vov4?x=1')).toBe('98765');

        const manifestPath = path.join(dir, 'meta', 'manifest.json');
        writeCorpusManifest(manifestPath, { ok: true, count: 2 });
        expect(JSON.parse(fs.readFileSync(manifestPath, 'utf8'))).toEqual({ ok: true, count: 2 });
    });

    it('decodes all 44 observed VOV4 HTML4/Latin-1 named entities and numeric entities cleanly', () => {
        expect(decodeVov4HtmlEntities('Kong pơl&ecirc; L&acirc;m Đồng&hellip;')).toBe(
            'Kong pơlê Lâm Đồng…'
        );
        expect(
            decodeVov4HtmlEntities(
                '&Aacute;&aacute;&agrave;&acirc;&atilde;&auml;&Acirc;&Eacute;&eacute;&egrave;&Ecirc;&ecirc;&euml;&Iacute;&iacute;&Igrave;&igrave;&Oacute;&oacute;&ograve;&Ocirc;&ocirc;&otilde;&ouml;&oslash;&Uacute;&uacute;&Ugrave;&ugrave;&uuml;&Yacute;&yacute;&Ntilde;&ntilde;&ccedil;&ETH;&Scaron;&scaron;&frac14;&frac34;&permil;&deg;&ordm;&hellip;'
            )
        ).toBe('ÁáàâãäÂÉéèÊêëÍíÌìÓóòÔôõöøÚúÙùüÝýÑñçÐŠš¼¾‰°º…');
        expect(decodeVov4HtmlEntities('&#x180;&#259;&nbsp;&ndash;&mdash;&ldquo;Xơ Đăng&rdquo;')).toBe(
            'ƀă –—“Xơ Đăng”'
        );
    });

    it('normalizes legacy VOV4 IME encoding while preserving real bracketed expressions', () => {
        expect(normalizeVov4LegacyEncoding('[a\\ng deăng')).toBe('ƀăng deăng');
        expect(normalizeVov4LegacyEncoding('tơru\\m')).toBe('tơrŭm');
        expect(normalizeVov4LegacyEncoding('kơdre\\ng')).toBe('kơdrĕng');
        expect(normalizeVov4LegacyEncoding('{u&ocirc;n')).toBe('Ƀuôn');
        expect(normalizeVov4LegacyEncoding('[ă [lêi kơ-[ăn [ĕng K[uôr')).toBe(
            'ƀă ƀlêi kơ-ƀăn ƀĕng Kƀuôr'
        );
        expect(normalizeVov4LegacyEncoding('{ă {ơrô H’{inh')).toBe('Ƀă Ƀơrô H’Ƀinh');
        expect(normalizeVov4LegacyEncoding('ơ\\ Ơ\\ ư\\ Ư\\ ê\\ Ê\\ ô\\ Ô\\ â\\ Â\\ i\\ o\\')).toBe(
            'ơ\u0306 Ơ\u0306 ư\u0306 Ư\u0306 ê\u0306 Ê\u0306 ô\u0306 Ô\u0306 â\u0306 Â\u0306 ĭ ŏ'.normalize(
                'NFC'
            )
        );
        // Must NOT corrupt genuine bracketed captions/notes
        expect(normalizeVov4LegacyEncoding('[Ảnh minh họa] và {ghi chú}')).toBe(
            '[Ảnh minh họa] và {ghi chú}'
        );
        expect(
            normalizeVov4LegacyEncoding(
                'Kon pơl&ecirc; [ă [lêi tơru\\m kơ-[ăn K[uôr [Ảnh minh họa].'
            )
        ).toBe('Kon pơlê ƀă ƀlêi tơrŭm kơ-ƀăn Kƀuôr [Ảnh minh họa].');
    });

    it('canonicalizes legacy chinh-sach category slug -a-reh-oi- to -ba-reh-oi-', () => {
        expect(
            canonicalizeVov4Category('troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song')
        ).toBe('troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song');
        expect(canonicalizeVov4Category('pei-chiak-nha-nong')).toBe('pei-chiak-nha-nong');
    });
});

describe('merge-vov4-shards', () => {
    it('merges shards, deduplicates keeping richer record, drops empty & excluded multimedia, ignores failed shards, and writes manifest', () => {
        const dir = makeTempDir('merge-shards');
        const shardsDir = path.join(dir, 'shards');
        const outDir = path.join(dir, 'out');

        appendVov4ArticlesJsonl(path.join(shardsDir, 'catA.jsonl'), [
            {
                url: 'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/dup-3001.vov4',
                articleId: '3001',
                category: 'pei-chiak-nha-nong',
                title: 'Bản ngắn',
                date: '10/02/2025',
                hasAudio: false,
                paragraphs: ['Một câu.'],
                sentences: ['Một câu.'],
                wordCount: 2
            },
            {
                url: 'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/empty-3002.vov4',
                articleId: '3002',
                category: 'pei-chiak-nha-nong',
                title: 'Bài rỗng',
                date: '11/02/2025',
                hasAudio: false,
                paragraphs: [],
                sentences: [],
                wordCount: 0
            },
            {
                url: 'https://vov4.vov.vn/xodang/hodrue-tay-nguyen-bai-hat-hay-tay-nguyen/song-3003.vov4',
                articleId: '3003',
                category: 'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
                title: 'Bài hát loại trừ',
                date: '12/02/2025',
                hasAudio: true,
                paragraphs: ['Lời bài hát'],
                sentences: ['Lời bài hát'],
                wordCount: 3
            }
        ]);

        appendVov4ArticlesJsonl(path.join(shardsDir, 'catB.jsonl'), [
            {
                url: 'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/dup-3001.vov4',
                articleId: '3001',
                category: 'pei-chiak-nha-nong',
                title: 'Bản đầy đủ hơn',
                date: '10/02/2025',
                hasAudio: true,
                paragraphs: ['Câu một ƀă kŏ.', 'Câu hai tơdroăng nếo.'],
                sentences: ['Câu một ƀă kŏ.', 'Câu hai tơdroăng nếo.'],
                wordCount: 8
            },
            {
                url: 'https://vov4.vov.vn/xodang/iva-suc-khoe/health-3004.vov4',
                articleId: '3004',
                category: 'iva-suc-khoe',
                title: 'Sức khỏe ƀă kon pơlê',
                date: '25/12/2024',
                hasAudio: false,
                paragraphs: ['Đoạn sức khỏe.'],
                sentences: ['Đoạn sức khỏe.'],
                wordCount: 3
            }
        ]);

        // Must be ignored by merger
        appendVov4ArticlesJsonl(path.join(shardsDir, 'catA.failed.jsonl'), [
            {
                url: 'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/failed-9999.vov4',
                articleId: '9999',
                category: 'pei-chiak-nha-nong',
                title: 'Failed log',
                date: '01/01/2025',
                paragraphs: ['Should not be merged'],
                sentences: ['Should not be merged'],
                wordCount: 4
            }
        ]);

        const manifest = mergeVov4Shards({ inDir: dir, outDir });

        expect(manifest.sourceShards).toEqual(['catA.jsonl', 'catB.jsonl']);
        expect(manifest.totalInputRecords).toBe(5);
        expect(manifest.totalArticles).toBe(2);
        expect(manifest.duplicatesRemoved).toBe(1);
        expect(manifest.emptySkipped).toBe(1);
        expect(manifest.excludedMultimediaSkipped).toBe(1);
        expect(manifest.totalSentences).toBe(3);
        expect(manifest.totalWords).toBe(11);
        expect(manifest.totalWithAudio).toBe(1);
        expect(manifest.earliestDate).toBe('25/12/2024');
        expect(manifest.latestDate).toBe('10/02/2025');
        expect(manifest.byCategory['pei-chiak-nha-nong']).toEqual({
            articles: 1,
            sentences: 2,
            words: 8,
            withAudio: 1,
            earliestDate: '10/02/2025',
            latestDate: '10/02/2025'
        });

        const mergedArticles: Vov4ArticleRecord[] = [];
        forEachVov4Article(path.join(outDir, 'vov4_corpus.jsonl'), (art: Vov4ArticleRecord) => {
            mergedArticles.push(art);
        });
        expect(mergedArticles).toHaveLength(2);
        const kept3001 = mergedArticles.find((a) => a.articleId === '3001');
        expect(kept3001?.title).toBe('Bản đầy đủ hơn');
        expect(kept3001?.hasAudio).toBe(true);
        expect(fs.existsSync(path.join(outDir, 'vov4_manifest.json'))).toBe(true);
    });

    it('normalizes legacy HTML entities, IME text, wordCount, and -a-reh-oi- slug during shard merge', () => {
        const dir = makeTempDir('merge-normalize');
        const shardsDir = path.join(dir, 'shards');
        const outDir = path.join(dir, 'out');

        appendVov4ArticlesJsonl(path.join(shardsDir, 'legacy.jsonl'), [
            {
                url: 'https://vov4.vov.vn/xodang/troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song/legacy-8801.vov4',
                articleId: '8801',
                category: 'troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song',
                title: 'Kong pơl&ecirc; {u&ocirc;n [a\\ng deăng',
                date: '10/05/2017',
                hasAudio: false,
                lead: 'Kơdre\\ng tơru\\m [ă [Ảnh minh họa]&hellip;',
                paragraphs: ['Kong pơl&ecirc;&nbsp;L&acirc;m Đồng tơru\\m kơ-[ăn [Ảnh minh họa].'],
                sentences: ['Kong pơl&ecirc;&nbsp;L&acirc;m Đồng tơru\\m kơ-[ăn [Ảnh minh họa].'],
                wordCount: 999
            }
        ]);

        const manifest = mergeVov4Shards({ inDir: dir, outDir });
        expect(manifest.totalArticles).toBe(1);
        expect(
            manifest.byCategory['troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song']?.articles
        ).toBe(1);
        expect(
            manifest.byCategory['troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song']
        ).toBeUndefined();

        const cleaned: Vov4ArticleRecord[] = [];
        forEachVov4Article(path.join(outDir, 'vov4_corpus.jsonl'), (art: Vov4ArticleRecord) => {
            cleaned.push(art);
        });
        expect(cleaned).toHaveLength(1);
        expect(cleaned[0].category).toBe('troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song');
        expect(cleaned[0].title).toBe('Kong pơlê Ƀuôn ƀăng deăng');
        expect(cleaned[0].lead).toBe('Kơdrĕng tơrŭm ƀă [Ảnh minh họa]…');
        expect(cleaned[0].paragraphs).toEqual(['Kong pơlê Lâm Đồng tơrŭm kơ-ƀăn [Ảnh minh họa].']);
        expect(cleaned[0].sentences).toEqual(['Kong pơlê Lâm Đồng tơrŭm kơ-ƀăn [Ảnh minh họa].']);
        expect(cleaned[0].wordCount).toBe(9);
        expect(manifest.totalWords).toBe(9);
    });
});

describe('fetch-all-sources helpers', () => {
    it('parses CLI flags for sharded resumable VOV4 crawling', () => {
        const parsed = parseCliArgs([
            '--vov4-only',
            '--pure-only',
            '--shard',
            'pei-chiak',
            '--categories',
            'pei-chiak-nha-nong,iva-suc-khoe',
            '--page-start',
            '10',
            '--page-end',
            '250',
            '--concurrency',
            '8',
            '--delay-ms',
            '80',
            '--checkpoint-every',
            '50',
            '--max-articles',
            '0'
        ]);

        expect(parsed.vov4Only).toBe(true);
        expect(parsed.pureOnly).toBe(true);
        expect(parsed.shard).toBe('pei-chiak');
        expect(parsed.categories).toEqual(['pei-chiak-nha-nong', 'iva-suc-khoe']);
        expect(parsed.pageStart).toBe(10);
        expect(parsed.pageEnd).toBe(250);
        expect(parsed.concurrency).toBe(8);
        expect(parsed.delayMs).toBe(80);
        expect(parsed.checkpointEvery).toBe(50);
        expect(parsed.maxArticles).toBe(Number.POSITIVE_INFINITY);
        expect(parsed.maxPages).toBe(3000);
    });

    it('detects audio metadata, filters boilerplate, extracts links, and detects max page from pagination HTML', () => {
        const articleHtml = `
            <html>
                <head><title>Tơdroăng nếo ƀă kon pơlê | VOV4</title></head>
                <body>
                    <article>
                        <h1>Tơdroăng nếo ƀă kon pơlê</h1>
                        <time>18/03/2026</time>
                        <audio controls src="https://media.vov.vn/xodang/demo.mp3"></audio>
                        <p>Kon pơlê pêi chiăk lĕm rơngŏi ƀă kŏ pŭn.</p>
                        <p>Địa chỉ: 19A Lê Duẩn, Buôn Ma Thuột</p>
                    </article>
                </body>
            </html>
        `;
        const parsed = parseVov4Article(
            articleHtml,
            'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/demo-42052.vov4',
            'pei-chiak-nha-nong'
        );
        expect(parsed.articleId).toBe('42052');
        expect(parsed.hasAudio).toBe(true);
        expect(parsed.date).toBe('18/03/2026');
        expect(parsed.paragraphs).toEqual(['Kon pơlê pêi chiăk lĕm rơngŏi ƀă kŏ pŭn.']);

        const noAudio = parseVov4Article(
            '<article><h1>Kong pơl&ecirc; {u&ocirc;n</h1><p>Kon pơl&ecirc; [a\\ng deăng tơru\\m kơdre\\ng [Ảnh minh họa].</p></article>',
            'https://vov4.vov.vn/xodang/troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song/text-42053.vov4',
            'troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song'
        );
        expect(noAudio.hasAudio).toBe(false);
        expect(noAudio.category).toBe('troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song');
        expect(noAudio.title).toBe('Kong pơlê Ƀuôn');
        expect(noAudio.paragraphs).toEqual(['Kon pơlê ƀăng deăng tơrŭm kơdrĕng [Ảnh minh họa].']);

        const listHtml = `
            <a href="/xodang/pei-chiak-nha-nong/a-101.vov4">A</a>
            <a href="https://vov4.vov.vn/xodang/pei-chiak-nha-nong/b-102.vov4?utm=1">B</a>
            <a href="?page=0">1</a><a href="?page=145">146</a><a href="?page=9999">probe</a>
        `;
        expect(extractArticleLinksFromHtml(listHtml)).toEqual([
            'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/a-101.vov4',
            'https://vov4.vov.vn/xodang/pei-chiak-nha-nong/b-102.vov4'
        ]);
        expect(detectMaxPageFromHtml(listHtml)).toBe(145);
    });
});
