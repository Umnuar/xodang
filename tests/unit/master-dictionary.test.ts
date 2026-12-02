import fs from 'fs';
import { describe, expect, it } from 'vitest';
import { readXlsxWorkbook } from '../../scripts/dictionary-audit/xlsx-reader.mjs';
import { verifyXlsxWorkbook } from '../../scripts/pdf-to-excel/verify-xlsx.mjs';
import { parseQuizRows } from '@/services/quiz.service';
import { buildStaticDataPack } from '../../scripts/generate-snapshot';

describe('master all-in-one dictionary workbook (docs/tu-dien-xo-dang-tong.xlsx)', () => {
    it('verifies all 13 NFC sheets, full app compatibility, audio ID preservation, and P0 fixes', () => {
        const outPath = 'docs/tu-dien-xo-dang-tong.xlsx';
        expect(fs.existsSync(outPath)).toBe(true);
        const wb = readXlsxWorkbook(outPath);

        expect(wb.sheetOrder).toEqual([
            'Tu_Dien',
            'Data_Tracnghiem',
            'Data_Chat',
            'Game',
            'Tu_Vung_Hoc_Thuat_IPA',
            'Tu_Vung_Dia_Phuong_Xo_Dang',
            'Cum_Tu_Thuat_Ngu_VOV4',
            'Kho_Cau_Mau_Song_Ngu',
            'Kho_Cau_VOV4_Day_Du',
            'Tu_Don_VOV4_KWIC_Cho_Duyet',
            'Loi_P0_Can_Sua',
            'Tong_Quan_Tu_Dien_Tong',
            'Nguon_Va_Quy_Trinh'
        ]);

        const tuDienRaw = wb.sheets.get('Tu_Dien') || [];
        expect(tuDienRaw[0].slice(0, 7)).toEqual([
            'Tiếng Việt',
            'Tiếng Xơ Đăng',
            'Cách đọc (Phiên âm)',
            'ID Giọng đọc thu âm',
            'Ví dụ Tiếng Việt',
            'Ví dụ Tiếng Xơ Đăng',
            'Chủ đề'
        ]);
        const tuDienData = tuDienRaw.slice(1);
        expect(tuDienData.length).toBe(9203);
        expect(tuDienData.filter((r) => (r[3] || '').trim().length > 0).length).toBeGreaterThanOrEqual(1240);
        for (const r of tuDienData) {
            expect(r[0].trim().length).toBeGreaterThan(0);
            expect(r[1].trim().length).toBeGreaterThan(0);
            expect(/[ěǒǎǐǔĚǑǍǏǓ]/.test(`${r[1]} ${r[5]}`)).toBe(false);
            expect(/(?:lỗi sách|in đè lên)/i.test(`${r[1]} ${r[5]}`)).toBe(false);
        }

        const quizData = (wb.sheets.get('Data_Tracnghiem') || []).slice(1);
        expect(quizData.length).toBe(221);
        const parsedQuiz = parseQuizRows(quizData);
        expect(parsedQuiz.length).toBe(221);
        const q8 = parsedQuiz.find((q) => q.id === '8');
        expect(q8).toBeDefined();
        expect(q8?.correctAnswer).toBe(2);
        expect(q8?.options[1]).toBe('Hai kố');

        const chatData = (wb.sheets.get('Data_Chat') || []).slice(1);
        expect(chatData.length).toBe(39);

        const pack = buildStaticDataPack(tuDienData, quizData, chatData, '2026-11-26T00:00:00.000Z');
        expect(pack.manifest.totalEntries).toBe(9203);
        expect(pack.manifest.chunks.quiz.count).toBe(221);
        expect(pack.manifest.chunks.chat.count).toBe(39);

        const gameData = (wb.sheets.get('Game') || []).slice(1);
        expect(gameData.length).toBe(153);
        expect(gameData.filter((r) => r[2] === '[CAN_GIAO_VIEN_BO_SUNG_CAU_HOI]').length).toBe(14);

        const fullVov4Data = (wb.sheets.get('Kho_Cau_VOV4_Day_Du') || []).slice(1);
        expect(fullVov4Data.length).toBe(11086);

        const loiP0Data = (wb.sheets.get('Loi_P0_Can_Sua') || []).slice(1);
        expect(loiP0Data.length).toBe(29);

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
        expect(verified.sheetCount).toBe(13);
        expect(verified.totalRows).toBe(35492);
    }, 45000);
});
