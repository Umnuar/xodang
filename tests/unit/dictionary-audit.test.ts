import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { readXlsxWorkbook } from '../../scripts/dictionary-audit/xlsx-reader.mjs';
import {
    detectFormattingIssues,
    normalizeNfc,
    normalizeXoDangVariants,
    tokenizeXoDang
} from '../../scripts/dictionary-audit/normalizer.mjs';
import { runFullWorkbookAudit } from '../../scripts/dictionary-audit/audit-engine.mjs';
import { analyzeGrammarCorpora } from '../../scripts/dictionary-audit/grammar-analyzer.mjs';
import { verifyXlsxWorkbook } from '../../scripts/pdf-to-excel/verify-xlsx.mjs';

const AUDIT_CACHE_DIR = path.resolve(
    'C:\\Users\\umnuar\\.gemini\\antigravity-cli\\brain\\9f2735a4-e6c4-4737-b370-8a5b0d9f7750\\scratch\\audit_corpus'
);
const HAS_VOV4_CORPUS = fs.existsSync(path.join(AUDIT_CACHE_DIR, 'vov4_corpus.json'));

describe('dictionary-audit normalizer and formatting gates', () => {
    it('normalizes Tou-mo-rong and DakTo orthography variants to aligned canonical forms', () => {
        const tmr = normalizeXoDangVariants('tơdroă kŏ mă hiă');
        const dakTo = normalizeXoDangVariants('tơdróang kóng máng hiáng');
        expect(tmr.dialectUnified).toBe(dakTo.dialectUnified);
        expect(tmr.skeleton).toBe(dakTo.skeleton);
    });

    it('detects structural and textual corruptions while permitting valid paired ellipsis patterns', () => {
        expect(detectFormattingIssues(['ư', 'Tiếng Xơ Đăng'], 'Tu_Dien', true)).toContain('HEADER_TYPO_A1');

        const metaIssues = detectFormattingIssues(
            ['Củi', 'Hdrea', 'Hơ-đơ-rea', '1', '', '(Lỗi sách: Ví dụ cho từ "Bằng")', 'Đồ vật'],
            'Tu_Dien',
            false
        );
        expect(metaIssues).toContain('META_COMMENT_LEAK');

        const caronIssues = detectFormattingIssues(
            ['Học', 'Hne pơlě tieu hoc', '', '', '', '', 'Giáo dục'],
            'Tu_Dien',
            false
        );
        expect(caronIssues).toContain('CARON_INSTEAD_OF_BREVE');
        expect(caronIssues).toContain('UNACCENTED_VIETNAMESE_LEAK');

        const validPaired = detectFormattingIssues(
            ['Càng... càng...', 'rế... rế', 'rế... rế', '1', 'Càng học càng giỏi', 'Rế hok rế rơkê', 'Liên từ'],
            'Tu_Dien',
            false
        );
        expect(validPaired).not.toContain('TRUNCATED_HEADWORD_ELLIPSIS');
        expect(tokenizeXoDang("Rế hok ƀă 'báng").length).toBe(4);
    });
});

describe('dictionary-audit full workbook and generated deliverable verification', () => {
    it('reads docs/Từ Điển.xlsx and flags real P0 anomalies cleanly', () => {
        const audit = runFullWorkbookAudit({
            targetPath: 'docs/Từ Điển.xlsx',
            vxd2008Path: 'docs/tu-dien-viet-xo-dang-2008.xlsx',
            sed1976Path: 'docs/bai-hoc-tieng-se-dang-1976.xlsx',
            cacheDir: AUDIT_CACHE_DIR
        });

        const tuDienSummary = audit.sheetSummaries.find((s) => s.sheetName === 'Tu_Dien');
        expect(tuDienSummary?.totalDataRows).toBe(1261);
        expect(tuDienSummary?.headerIssues).toContain('HEADER_TYPO_A1');

        const row2 = audit.tuDienRows.find((r) => r.excelRow === 2);
        expect(row2?.issueCodes).toContain('EMPTY_TARGET_XD');
        expect(row2?.priority).toBe('P0');

        const row1002 = audit.tuDienRows.find((r) => r.excelRow === 1002);
        const row1070 = audit.tuDienRows.find((r) => r.excelRow === 1070);
        expect(row1002?.issueCodes).toContain('META_COMMENT_LEAK');
        expect(row1070?.issueCodes).toContain('META_COMMENT_LEAK');

        expect(audit.quizRows).toHaveLength(221);
        expect(audit.quizRows.every((q) => q.answerKey === 'A')).toBe(true);
        const q8Today = audit.quizRows.find((q) => q.excelRow === 9);
        expect(q8Today?.extractedVi).toBe('Hôm nay');
        expect(q8Today?.issueCodes).toContain('QUIZ_WRONG_ANSWER_KEY');
        expect(q8Today?.priority).toBe('P0');

        const gameSummary = audit.sheetSummaries.find((s) => s.sheetName === 'Game');
        expect(gameSummary?.headerIssues).toContain('GAME_BLOCK4_SHIFTED_HEADER');
        expect(audit.gameRows.filter((g) => g.issueCodes.includes('GAME_MISSING_QUESTION')).length).toBe(14);
        expect(audit.chatRows).toHaveLength(39);
    }, 30000);

    it.skipIf(!HAS_VOV4_CORPUS)('aggregates VOV4 and academic corpora in grammar analyzer', () => {
        const grammar = analyzeGrammarCorpora({
            targetPath: 'docs/Từ Điển.xlsx',
            vxd2008Path: 'docs/tu-dien-viet-xo-dang-2008.xlsx',
            sed1976Path: 'docs/bai-hoc-tieng-se-dang-1976.xlsx',
            cacheDir: AUDIT_CACHE_DIR
        });

        expect(grammar.corpusTotals.VOV4.articles).toBeGreaterThanOrEqual(800);
        expect(grammar.corpusTotals.VOV4.sentences).toBeGreaterThanOrEqual(6000);
        expect(grammar.features.find((f) => f.id === 'corr_not_only')?.countsByCorpus.VOV4).toBeGreaterThan(0);
        expect(grammar.features.find((f) => f.id === 'conj_laga')?.countsByCorpus.VOV4).toBeGreaterThan(0);
        expect(grammar.features.find((f) => f.id === 'corr_re_re')?.countsByCorpus.VOV4).toBeGreaterThan(0);
    }, 20000);

    it('reads generated docs/kiem-duyet-tu-dien.xlsx cleanly with 7 NFC-normalized sheets', () => {
        const outPath = 'docs/kiem-duyet-tu-dien.xlsx';
        expect(fs.existsSync(outPath)).toBe(true);
        const wb = readXlsxWorkbook(outPath);
        expect(wb.sheetOrder).toEqual([
            'Tong_Quan_Kiem_Duyet',
            'Kiem_Duyet_Tu_Dien',
            'Kiem_Duyet_CopySheet1',
            'Kiem_Duyet_DataCu',
            'Kiem_Duyet_TracNghiem',
            'Kiem_Duyet_Game_Chat',
            'Danh_Muc_Nguon_Va_Quy_Trinh'
        ]);

        const expectedSheets = wb.sheetOrder.map((name) => {
            const rawRows = wb.sheets.get(name) || [];
            const headers = rawRows[0] || [];
            const rows = rawRows.slice(1);
            for (const row of rawRows) {
                for (const cell of row) {
                    expect(cell).toBe(normalizeNfc(cell === '' ? '' : cell).trim() === '' ? '' : cell.normalize('NFC'));
                }
            }
            return { name, headers, rows };
        });

        const verified = verifyXlsxWorkbook(outPath, expectedSheets);
        expect(verified.ok).toBe(true);
        expect(verified.sheetCount).toBe(7);
        expect(verified.totalRows).toBe(7807);
    }, 20000);
});
