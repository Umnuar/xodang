import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { readXlsxWorkbook } from '../../scripts/dictionary-audit/xlsx-reader.mjs';
import { verifyXlsxWorkbook } from '../../scripts/pdf-to-excel/verify-xlsx.mjs';
import { parseAllStructuredSources } from '../../scripts/dictionary-merge/source-parsers.mjs';
import { mineVov4PhrasesAndGrammar } from '../../scripts/dictionary-merge/vov4-phrase-miner.mjs';
import { mergeAllXoDangCorpora } from '../../scripts/dictionary-merge/merge-lexicon.mjs';

const MERGE_CACHE_DIR = path.resolve(
    'C:\\Users\\umnuar\\.gemini\\antigravity-cli\\brain\\9f2735a4-e6c4-4737-b370-8a5b0d9f7750\\scratch\\audit_corpus'
);
const HAS_VOV4_CORPUS = fs.existsSync(path.join(MERGE_CACHE_DIR, 'vov4_corpus.json'));

describe('dictionary-merge parsers, miners, and anti-pollution gates', () => {
    it('quarantines corrupted P0 entries and restores truncated VXD2008 rows cleanly', () => {
        const bundle = parseAllStructuredSources({
            targetPath: 'docs/Từ Điển.xlsx',
            vxd2008Path: 'docs/tu-dien-viet-xo-dang-2008.xlsx',
            sed1976Path: 'docs/bai-hoc-tieng-se-dang-1976.xlsx',
            cacheDir: MERGE_CACHE_DIR
        });

        expect(bundle.quarantinedAppRecords.length).toBeGreaterThanOrEqual(25);
        expect(bundle.quarantinedAppRecords.some((q) => q.sheetName === 'Tu_Dien' && q.excelRow === 2)).toBe(true);
        expect(bundle.quarantinedAppRecords.some((q) => q.sheetName === 'Tu_Dien' && q.excelRow === 1002)).toBe(true);
        expect(bundle.quarantinedAppRecords.some((q) => q.sheetName === 'Tu_Dien' && q.excelRow === 1070)).toBe(true);

        const hasMetaLeak = bundle.bilingualEntries.some((e) => /(?:lỗi sách|in đè lên)/i.test(`${e.xdRaw} ${e.exXd}`));
        expect(hasMetaLeak).toBe(false);

        const hasCaron = bundle.bilingualEntries.some((e) => /[ěǒǎǐǔĚǑǍǏǓ]/.test(`${e.xdRaw} ${e.exXd}`));
        expect(hasCaron).toBe(false);

        const restored = bundle.bilingualEntries.filter((e) => e.wasRestoredFromVxd);
        expect(restored.length).toBeGreaterThan(50);

        const cleanIpaHasHadang = bundle.academicIpaEntries.some((a) => /hadang/i.test(a.sourceDetail));
        expect(cleanIpaHasHadang).toBe(false);
    }, 20000);

    it.skipIf(!HAS_VOV4_CORPUS)('mines VOV4 phrases, serial verbs, and genre comparison without boilerplate contamination', () => {
        const vovMining = mineVov4PhrasesAndGrammar({
            vov4CorpusPath: path.join(MERGE_CACHE_DIR, 'vov4_corpus.json'),
            maxPhrases: 400,
            maxCuratedSentences: 500
        });

        expect(vovMining.totals.articles).toBe(1920);
        expect(vovMining.totals.articles).toBe(vovMining.totals.byCategory.reduce((a, b) => a + b.articles, 0));
        expect(vovMining.phrases.length).toBeGreaterThan(100);
        expect(vovMining.serialVerbPatterns.length).toBeGreaterThan(5);
        expect(vovMining.genreComparison.length).toBeGreaterThan(10);

        const hasBoilerplate = vovMining.curatedSentences.some((s) => /19a lê duẩn|ngế chêh hlá/i.test(s.xd));
        expect(hasBoilerplate).toBe(false);
    }, 15000);

    it.skipIf(!HAS_VOV4_CORPUS)('prevents hidden duplicate inflation between VXD2008 and Copy of Sheet1 during merge', () => {
        const bundle = parseAllStructuredSources({
            targetPath: 'docs/Từ Điển.xlsx',
            vxd2008Path: 'docs/tu-dien-viet-xo-dang-2008.xlsx',
            sed1976Path: 'docs/bai-hoc-tieng-se-dang-1976.xlsx',
            cacheDir: MERGE_CACHE_DIR
        });
        const vov4Mining = mineVov4PhrasesAndGrammar({
            vov4CorpusPath: path.join(MERGE_CACHE_DIR, 'vov4_corpus.json'),
            maxPhrases: 100,
            maxCuratedSentences: 100
        });
        const merged = mergeAllXoDangCorpora({
            bundle,
            vov4Mining,
            vov4CorpusPath: path.join(MERGE_CACHE_DIR, 'vov4_corpus.json')
        });

        const copyOnlyAndVxd = merged.vocabRows.find(
            (r) => r.sources.length === 2 && r.sources.includes('VXD2008') && r.sources.includes('TUDIEN_COPYSHEET1') && r.vovFrequency < 2
        );
        if (copyOnlyAndVxd) {
            expect(copyOnlyAndVxd.independentClusters).toBe(1);
        }
        expect(merged.stats.mergedUniqueVocabCount).toBeGreaterThan(5900);
        expect(merged.stats.mergedBilingualSentenceCount).toBeGreaterThan(4500);
    }, 45000);

    it('verifies generated docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx across all 9 NFC sheets', () => {
        const outPath = 'docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx';
        expect(fs.existsSync(outPath)).toBe(true);
        const wb = readXlsxWorkbook(outPath);
        expect(wb.sheetOrder).toEqual([
            'Tong_Quan_Kho_Hop_Nhat',
            'Tu_Vung_Viet_Xo_Dang',
            'Tu_Vung_Hoc_Thuat_IPA_DongVat',
            'Tu_Vung_Nhom_Dia_Phuong_Xo_Dang',
            'Cum_Tu_Va_Thuat_Ngu_VOV4',
            'Kho_Cau_Mau_Song_Ngu',
            'Kho_Cau_Bao_Chi_Dan_Gian_VOV4',
            'Tu_Don_Moi_Giong_Tu_VOV4_KWIC',
            'Nguon_Va_Kiem_Tra_Quy_Trinh'
        ]);

        const vocabRows = wb.sheets.get('Tu_Vung_Viet_Xo_Dang') || [];
        expect(vocabRows.length - 1).toBeGreaterThan(9190);
        const noisyPromoted = new Set(['ti', 'viên', 'ràng', 'cẩn', 'khe']);
        for (const r of vocabRows.slice(1)) {
            expect(r[1].trim().length).toBeGreaterThan(0);
            expect(r[2].trim().length).toBeGreaterThan(0);
            expect(/[ěǒǎǐǔĚǑǍǏǓ]/.test(`${r[2]} ${r[7]}`)).toBe(false);
            expect(/(?:lỗi sách|in đè lên)/i.test(`${r[2]} ${r[7]}`)).toBe(false);
            if (r[12] === 'DA_GIONG_BAO_SONG_NGU_VOV4' || r[12] === 'DA_GIONG_CAU_SONG_NGU') {
                expect(noisyPromoted.has(r[1].trim().toLowerCase())).toBe(false);
            }
        }
        expect(vocabRows.slice(1).filter((r) => (r[13] || '').includes('Liên kết biến thể VOV4')).length).toBeGreaterThanOrEqual(400);

        const phraseRows = wb.sheets.get('Cum_Tu_Va_Thuat_Ngu_VOV4') || [];
        expect(phraseRows[0].length).toBe(11);
        expect(phraseRows[0][10]).toBe('Goi_Y_Nghia_Viet_Giong_VOV');
        expect(phraseRows.slice(1).filter((r) => (r[10] || '').trim().length > 0).length).toBeGreaterThanOrEqual(500);

        const sentenceRows = wb.sheets.get('Kho_Cau_Mau_Song_Ngu') || [];
        expect(sentenceRows.length - 1).toBeGreaterThanOrEqual(6200);
        for (const r of sentenceRows.slice(1)) {
            expect(/(?:\.\.\.|…)/.test(`${r[1]} ${r[2]}`)).toBe(false);
            expect(/(?:lỗi sách|in đè lên)/i.test(`${r[1]} ${r[2]}`)).toBe(false);
        }

        const kwicRows = wb.sheets.get('Tu_Don_Moi_Giong_Tu_VOV4_KWIC') || [];
        expect(kwicRows.length - 1).toBeGreaterThanOrEqual(1000);
        expect(kwicRows[0].length).toBe(17);
        expect(kwicRows[0][16]).toBe('O_Giao_Vien_Chot_Nghia');
        for (const r of kwicRows.slice(1)) {
            expect(r[1].trim().length).toBeGreaterThan(0);
            expect(r[2].trim().length).toBeGreaterThan(0);
            expect(r[3].trim().length).toBeGreaterThan(0);
            expect(/[ěǒǎǐǔĚǑǍǏǓ]/.test(r[1])).toBe(false);
        }
        expect(kwicRows.slice(1).filter((r) => r[12].trim().length > 0).length).toBeGreaterThanOrEqual(1700);

        const ipaRows = wb.sheets.get('Tu_Vung_Hoc_Thuat_IPA_DongVat') || [];
        expect(ipaRows.slice(1).some((r) => /hadang/i.test(`${r[4]} ${r[7]}`))).toBe(false);

        const subgroupRows = wb.sheets.get('Tu_Vung_Nhom_Dia_Phuong_Xo_Dang') || [];
        for (const r of subgroupRows.slice(1)) {
            expect(/^(?:Tơ Đrá|Ca Dong|Mơ Nâm|Kơtua)/i.test(r[1])).toBe(true);
        }

        const expectedSheets = wb.sheetOrder.map((name) => {
            const rawRows = wb.sheets.get(name) || [];
            for (const row of rawRows) {
                for (const cell of row) {
                    expect(cell).toBe(cell.normalize('NFC'));
                }
            }
            return {
                name,
                headers: rawRows[0] || [],
                rows: rawRows.slice(1)
            };
        });
        const verified = verifyXlsxWorkbook(outPath, expectedSheets);
        expect(verified.ok).toBe(true);
        expect(verified.sheetCount).toBe(9);
    }, 45000);
});
