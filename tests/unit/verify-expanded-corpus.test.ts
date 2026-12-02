import fs from 'fs';
import { describe, expect, it } from 'vitest';
import { verifyExpandedCorpus } from '../../scripts/dictionary-audit/verify-expanded-corpus.mjs';

describe('expanded corpus verification pipeline and report', () => {
    it('audits all 25,801 expanded rows cleanly into mutually exclusive verified/review/flagged buckets', () => {
        const res = verifyExpandedCorpus({
            masterXlsxPath: 'docs/tu-dien-xo-dang-tong.xlsx',
            outputJsonPath: ''
        });

        expect(res.totalRows).toBe(25801);
        expect(res.sheetSummaries).toHaveLength(6);
        expect(res.integrity.allCellsNfc).toBe(true);
        expect(res.integrity.boilerplateCount).toBe(0);
        expect(res.integrity.externalLangLeakCount).toBe(0);

        for (const summary of res.sheetSummaries) {
            expect(summary.verifiedCount + summary.reviewCount + summary.flaggedCount).toBe(summary.total);
        }

        const ipa = res.sheetSummaries.find((s) => s.sheetName === 'Tu_Vung_Hoc_Thuat_IPA');
        expect(ipa?.verifiedCount).toBe(3804);
        expect(ipa?.flaggedCount).toBe(219);

        const sg = res.sheetSummaries.find((s) => s.sheetName === 'Tu_Vung_Dia_Phuong_Xo_Dang');
        expect(sg?.flaggedCount).toBeGreaterThanOrEqual(162);
        expect(sg?.verifiedCount).toBe(720);

        const vov = res.sheetSummaries.find((s) => s.sheetName === 'Kho_Cau_VOV4_Day_Du');
        expect(vov?.verifiedCount).toBe(11016);

        const kwic = res.sheetSummaries.find((s) => s.sheetName === 'Tu_Don_VOV4_KWIC_Cho_Duyet');
        expect(kwic?.verifiedCount).toBeGreaterThanOrEqual(240);
        expect(res.kwicBreakdown.flaggedExamples.some((f) => f.term === 'tŏng' || f.term === 'đồng')).toBe(true);
    }, 45000);

    it('stores NFC/LF teacher verification report without HTML comments', () => {
        const reportPath = 'docs/bao-cao-kiem-chung-kho-mo-rong.md';
        expect(fs.existsSync(reportPath)).toBe(true);
        const content = fs.readFileSync(reportPath, 'utf8');
        expect(content.includes('\r\n')).toBe(false);
        expect(content).toBe(content.normalize('NFC'));
        expect(content.includes('<!--')).toBe(false);
    });
});
