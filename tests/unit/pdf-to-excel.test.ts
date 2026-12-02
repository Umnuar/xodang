import fs from 'fs';
import path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import {
    compareVietnameseHeadwords,
    findDisallowedChars,
    normalizeText,
    normalizeXoDang,
    stitchSedangPages,
    stitchVietXoDangPages
} from '../../scripts/pdf-to-excel/stitch-and-validate.mjs';
import { columnIndexToLetters, writeXlsxWorkbook } from '../../scripts/pdf-to-excel/xlsx-writer.mjs';
import { verifyXlsxWorkbook } from '../../scripts/pdf-to-excel/verify-xlsx.mjs';
import { extractPdfPages } from '../../scripts/pdf-to-excel/extract-pages.mjs';

const TEST_SCRATCH_DIR = 'C:/Users/umnuar/.gemini/antigravity-cli/brain/9f2735a4-e6c4-4737-b370-8a5b0d9f7750/scratch/pdf_pipeline/unit_test_tmp';

const fsExtended = fs as unknown as {
    writeFileSync: (p: string, d: Uint8Array | string) => void;
    rmSync?: (p: string, o: { recursive?: boolean; force?: boolean }) => void;
};

afterAll(() => {
    if (fs.existsSync(TEST_SCRATCH_DIR) && fsExtended.rmSync) {
        fsExtended.rmSync(TEST_SCRATCH_DIR, { recursive: true, force: true });
    }
});

describe('PDF to Excel Pipeline Unit Tests', () => {
    it('sorts Vietnamese headwords strictly by base alphabet then tone order', () => {
        const input = ['cùng', 'à', 'bả', 'a lô', 'bà nhạc', 'ă', 'a', 'á', 'đất', 'dân', 'bã', 'cung', 'â'];
        const sorted = [...input].sort(compareVietnameseHeadwords);
        expect(sorted).toEqual([
            'a',
            'a lô',
            'à',
            'á',
            'ă',
            'â',
            'bà nhạc',
            'bả',
            'bã',
            'cung',
            'cùng',
            'dân',
            'đất'
        ]);
    });

    it('normalizes Sedang & Xơ Đăng text to NFC without stripping breve, tilde, underdot, or glottal stops', () => {
        const decomposedBreve = 't' + 'o\u031B' + 'dro' + 'a\u0306';
        expect(normalizeXoDang(decomposedBreve)).toBe('tơdroă');

        const curlyGlottal = '\u2018b\u00e1ng p\u01a1\u2019lok r\u01a1 - \u1ea5u';
        expect(normalizeXoDang(curlyGlottal, false)).toBe("'báng pơ'lok rơ-ấu");

        const smithStyle = 'r\u01a1 - \u00fa ko\u0306 le\u0306m \u1ebd r\u01a1d\u1eb9i';
        expect(normalizeXoDang(smithStyle, true)).toBe('rơ - ú kŏ lĕm ẽ rơdẹi');

        expect(normalizeText('  a   b\n  c ')).toBe('a b c');
        expect(findDisallowedChars("kơ'nía (tơdroă) 100% - OK")).toEqual([]);
        expect(findDisallowedChars('bad \u2603 glyph').length).toBe(1);
    });

    it('stitches cross-page continuations and flags QA anomalies in Tiếng Sê Đăng lessons', () => {
        const pages = [
            {
                pdf_page: 1,
                printed_page: 'i',
                front_sections: [{ section: 'Bìa', title: "'Bái Hòk", content: 'Sedang Language Lessons' }],
                dialect_rows: [
                    { dakto: 'máng', toumorong: 'mă', vi: 'tối', en: '' },
                    { dakto: 'máng', toumorong: 'mă', vi: '', en: 'night' }
                ],
                uncertain_spans: []
            },
            {
                pdf_page: 2,
                printed_page: '1',
                lessons: [
                    {
                        lesson_no: 45,
                        lesson_xd: "'Bái ki pún chat pơtám",
                        lesson_vi: 'Bài thứ bốn mươi lăm',
                        lesson_en: 'Lesson Forty-five (45)',
                        items: [
                            {
                                item_no: '5',
                                is_continuation_of_prev: false,
                                sedang: 'Hơnun pơklôh.',
                                viet: 'Ngã xuống đất.',
                                english: 'If careless,'
                            }
                        ]
                    }
                ],
                uncertain_spans: []
            },
            {
                pdf_page: 3,
                printed_page: '2',
                lessons: [
                    {
                        lesson_no: null,
                        lesson_xd: '',
                        lesson_vi: '',
                        lesson_en: '',
                        items: [
                            {
                                item_no: '',
                                is_continuation_of_prev: true,
                                sedang: '',
                                viet: '',
                                english: 'one might fall and be killed.'
                            }
                        ]
                    },
                    {
                        lesson_no: 47,
                        lesson_xd: "'Bái ki pún chat tơpah",
                        lesson_vi: 'Bài thứ bốn mươi bẩy',
                        lesson_en: 'Lesson Forty-seven (47)',
                        items: [
                            {
                                item_no: '1',
                                is_continuation_of_prev: false,
                                sedang: 'Á kơtau réng.',
                                viet: 'Tao chạy mau.',
                                english: ''
                            }
                        ]
                    }
                ],
                uncertain_spans: []
            }
        ];

        const result = stitchSedangPages(pages, {
            expectedTotalPages: 3,
            lessonStartPage: 2,
            lessonEndPage: 3
        });

        const lessonsSheet = result.sheets.find((s) => s.name === 'Bai_Hoc_Hoi_Thoai');
        expect(lessonsSheet?.rows.length).toBe(2);
        const firstRow = lessonsSheet?.rows[0] as Record<string, unknown>;
        expect(firstRow['Tiếng Anh']).toBe('If careless, one might fall and be killed.');
        expect(firstRow['Ghi chú kiểm định']).toContain('Nối dòng từ trang PDF 3');

        const dialectSheet = result.sheets.find((s) => s.name === 'Doi_Chieu_Tho_Ngu');
        expect(dialectSheet?.rows.length).toBe(1);
        const mergedDialect = dialectSheet?.rows[0] as Record<string, unknown>;
        expect(mergedDialect['Tiếng Việt']).toBe('tối');
        expect(mergedDialect['Tiếng Anh']).toBe('night');

        const codes = result.qaReport.issues.map((i) => i.code);
        expect(codes).toContain('LESSON_SEQUENCE_GAP');
        expect(codes).toContain('MISSING_TRILINGUAL_COLUMN');
    });

    it('separates misbound non-Sedang pages into Trang_Dong_Nham_Tieng_Jeh with WARN instead of ERROR', () => {
        const pages = [
            {
                pdf_page: 1,
                printed_page: '17',
                lessons: [
                    {
                        lesson_no: 37,
                        lesson_xd: "'Bái ki pái chat tơpah",
                        lesson_vi: 'Bài thứ ba mươi bảy',
                        lesson_en: 'Lesson Thirty-seven (37)',
                        items: [
                            { item_no: '1', is_continuation_of_prev: false, sedang: 'Eh tơpui?', viet: 'Anh nói?', english: 'Do you speak?' }
                        ]
                    }
                ],
                uncertain_spans: []
            },
            {
                pdf_page: 2,
                printed_page: '18',
                misbound_language: 'Jeh',
                lessons: [
                    {
                        lesson_no: 38,
                        lesson_xd: "'Bai hŏk pei jăt tơham",
                        lesson_vi: 'Bài thứ ba mươi tám',
                        lesson_en: 'Lesson Thirty-eight (38)',
                        items: [
                            { item_no: '1', is_continuation_of_prev: false, sedang: 'Tơtayh Jeh?', viet: 'Tiếng Jeh?', english: 'In Jeh?' }
                        ]
                    }
                ],
                uncertain_spans: []
            },
            {
                pdf_page: 3,
                printed_page: '19',
                lessons: [
                    {
                        lesson_no: 40,
                        lesson_xd: "'Bái ki pún chat",
                        lesson_vi: 'Bài thứ bốn mươi',
                        lesson_en: 'Lesson Forty (40)',
                        items: [
                            { item_no: '1', is_continuation_of_prev: false, sedang: 'Pin lám.', viet: 'Chúng ta đi.', english: 'Let us go.' }
                        ]
                    }
                ],
                uncertain_spans: []
            }
        ];

        const result = stitchSedangPages(pages, {
            expectedTotalPages: 3,
            lessonStartPage: 1,
            lessonEndPage: 3
        });

        expect(result.qaReport.errorCount).toBe(0);
        const codes = result.qaReport.issues.map((i) => i.code);
        expect(codes).toContain('SOURCE_MISBOUND_PAGE');
        expect(codes).toContain('SOURCE_LESSON_GAP');

        const mainSheet = result.sheets.find((s) => s.name === 'Bai_Hoc_Hoi_Thoai');
        expect(mainSheet?.rows.length).toBe(2);

        const misboundSheet = result.sheets.find((s) => s.name === 'Trang_Dong_Nham_Tieng_Jeh');
        expect(misboundSheet?.rows.length).toBe(1);
        const misboundRow = misboundSheet?.rows[0] as Record<string, unknown>;
        expect(misboundRow['Ngôn ngữ gốc']).toBe('Jeh');
    });

    it('stitches cross-page dictionary entries and catches sort/example QA anomalies', () => {
        const pages = [
            {
                pdf_page: 1,
                sections: [{ part: 'Lời mở đầu', title: 'Giới thiệu', content: 'Từ điển Việt - Xơ Đăng' }],
                uncertain_spans: []
            },
            {
                pdf_page: 14,
                printed_page: '14',
                section_letter: 'A',
                has_illustration: false,
                top_continuation: null,
                entries: [
                    {
                        headword: 'a',
                        homonym: '',
                        senses: [{ sense_no: '', xodang: 'a', examples: [{ vi: 'A, mẹ về', xd: 'a, nôu' }] }]
                    },
                    {
                        headword: 'bác',
                        homonym: '1',
                        senses: [{ sense_no: '', xodang: 'meh', examples: [] }]
                    },
                    {
                        headword: 'ăn',
                        homonym: '',
                        senses: [{ sense_no: '', xodang: 'ka', examples: [{ vi: 'Ăn cơm', xd: 'ka hme' }] }]
                    },
                    {
                        headword: 'bà nhạc',
                        homonym: '',
                        senses: [{ sense_no: '', xodang: 'nôu kơdrai', examples: [{ vi: 'Bà nhạc quí', xd: 'nôu kơdrai kơnía' }] }]
                    }
                ],
                uncertain_spans: []
            },
            {
                pdf_page: 15,
                printed_page: '15',
                section_letter: '',
                has_illustration: true,
                top_continuation: {
                    append_to_last_example_xd: "'nang",
                    append_to_last_example_vi: '',
                    append_to_last_xodang: '',
                    extra_examples: [],
                    extra_senses: []
                },
                entries: [
                    {
                        headword: 'bả',
                        homonym: '',
                        senses: [{ sense_no: '', xodang: 'mơdrán', examples: [{ vi: 'Bả chuột', xd: '' }] }]
                    }
                ],
                uncertain_spans: []
            }
        ];

        const result = stitchVietXoDangPages(pages, {
            maxPage: 15,
            dictStartPage: 14,
            dictEndPage: 15,
            existingCsvHeadwords: new Set(['ăn'])
        });

        const detailSheet = result.sheets.find((s) => s.name === 'Tu_Dien_Chi_Tiet');
        expect(detailSheet?.rows.length).toBe(5);
        const stitchedRow = detailSheet?.rows[3] as Record<string, unknown>;
        expect(stitchedRow['Ví dụ Tiếng Xơ Đăng']).toBe("nôu kơdrai kơnía 'nang");
        expect(stitchedRow['Ghi chú kiểm định']).toContain('Nối tiếp từ trang 14 -> 15');

        const summarySheet = result.sheets.find((s) => s.name === 'Muc_Tu_Tong_Hop');
        const anEntry = summarySheet?.rows.find((r) => (r as Record<string, unknown>)['Tiếng Việt'] === 'ăn') as Record<string, unknown>;
        expect(anEntry['Khớp CSV hiện có']).toBe('Có');

        const codes = result.qaReport.issues.map((i) => i.code);
        expect(codes).toContain('SORT_ANOMALY');
        expect(codes).toContain('EXAMPLE_IMBALANCE');
    });

    it('writes and round-trip verifies multi-sheet XLSX files with complex diacritics and formula-like strings', () => {
        fs.mkdirSync(TEST_SCRATCH_DIR, { recursive: true });
        const xlsxPath = path.join(TEST_SCRATCH_DIR, 'roundtrip.xlsx');

        const sheets = [
            {
                name: 'Tu_Dien_Chi_Tiet',
                headers: ['STT', 'Trang', 'Tiếng Việt', 'Tiếng Xơ Đăng', 'Ghi chú'],
                rows: [
                    {
                        STT: 1,
                        Trang: 14,
                        'Tiếng Việt': 'ăn <cơm> & uống',
                        'Tiếng Xơ Đăng': "'báng pơ'lok tơdroă ơ̆ ŏ ẽ",
                        'Ghi chú': '=SUM(A1:A2) - formula-safe'
                    },
                    {
                        STT: 2,
                        Trang: 30,
                        'Tiếng Việt': 'bác',
                        'Tiếng Xơ Đăng': '  rơ-ấu ',
                        'Ghi chú': 'Line1\nLine2'
                    }
                ],
                highlightRows: new Set([1]),
                integerCols: new Set(['STT', 'Trang'])
            },
            {
                name: 'Bao_Cao',
                headers: ['Mục', 'Giá trị'],
                rows: [{ 'Mục': 'Tổng số', 'Giá trị': '2' }],
                integerCols: new Set<string>()
            }
        ];

        const writeRes = writeXlsxWorkbook(xlsxPath, sheets);
        expect(writeRes.bytes).toBeGreaterThan(500);
        expect(columnIndexToLetters(0)).toBe('A');
        expect(columnIndexToLetters(27)).toBe('AB');

        const verifyRes = verifyXlsxWorkbook(xlsxPath, sheets);
        expect(verifyRes.ok).toBe(true);
        expect(verifyRes.sheetCount).toBe(2);
        expect(verifyRes.totalRows).toBe(5);
    });

    it('extracts ordered JPEG pages from a minimal synthetic PDF page tree', () => {
        fs.mkdirSync(TEST_SCRATCH_DIR, { recursive: true });
        const pdfPath = path.join(TEST_SCRATCH_DIR, 'mini.pdf');
        const outDir = path.join(TEST_SCRATCH_DIR, 'mini_pages');

        const encoder = new TextEncoder();
        const fakeJpegPayload = new Uint8Array(5 + 1200 + 3);
        fakeJpegPayload.set([0x00, 0xFF, 0xD8, 0xFF, 0xE0], 0);
        fakeJpegPayload.fill(0x42, 5, 1205);
        fakeJpegPayload.set([0xFF, 0xD9, 0x0A], 1205);

        const chunks = [
            encoder.encode('%PDF-1.4\n'),
            encoder.encode('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
            encoder.encode('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'),
            encoder.encode('3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> >>\nendobj\n'),
            encoder.encode(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width 100 /Height 200 /Filter /DCTDecode /Length ${fakeJpegPayload.length} >>\nstream\n`),
            fakeJpegPayload,
            encoder.encode('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n')
        ];

        const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
        const combined = new Uint8Array(totalLen);
        let offset = 0;
        for (const c of chunks) {
            combined.set(c, offset);
            offset += c.length;
        }

        fsExtended.writeFileSync(pdfPath, combined);
        const manifest = extractPdfPages(pdfPath, outDir);
        expect(manifest.totalPages).toBe(1);
        expect(manifest.extractedCount).toBe(1);
        expect(manifest.pages[0].width).toBe(100);
        expect(manifest.pages[0].height).toBe(200);
        expect(fs.existsSync(path.join(outDir, 'page_001.jpg'))).toBe(true);
    });
});
