import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeXlsxWorkbook } from '../pdf-to-excel/xlsx-writer.mjs';
import { verifyXlsxWorkbook } from '../pdf-to-excel/verify-xlsx.mjs';
import { runFullWorkbookAudit } from './audit-engine.mjs';
import { analyzeGrammarCorpora } from './grammar-analyzer.mjs';

const DEFAULT_CACHE_DIR = 'C:\\Users\\umnuar\\.gemini\\antigravity-cli\\brain\\9f2735a4-e6c4-4737-b370-8a5b0d9f7750\\scratch\\audit_corpus';

function pct(count, total) {
    if (!total) return '0.0%';
    return `${((count / total) * 100).toFixed(1)}%`;
}

function buildDictionaryAuditSheet(sheetName, items, integerCols) {
    const headers = [
        'STT',
        'Dong_Excel',
        'Tieng_Viet',
        'Tieng_Xo_Dang',
        'Phien_Am',
        'ID_Giong_Doc',
        'Vi_Du_Viet',
        'Vi_Du_Xo_Dang',
        'Chu_De',
        'Muc_Do_Xac_Thuc',
        'Uu_Tien_Giao_Vien_Duyet',
        'Cum_Nguon_Khop',
        'Chi_Tiet_Nguon',
        'Tan_Suat_VOV4',
        'Ty_Le_Tu_Vung_Vi_Du',
        'Ma_Van_De',
        'Goi_Y_Sua_Hoac_Khoi_Phuc'
    ];
    const highlightRows = new Set();
    const rows = items.map((item, idx) => {
        if (item.priority === 'P0') highlightRows.add(idx);
        return [
            idx + 1,
            item.excelRow,
            item.vi,
            item.xd,
            item.phonetic,
            item.audioOrPronounce,
            item.exVi,
            item.exXd,
            item.topic,
            item.verdict,
            item.priority,
            item.matchedClusters.join(', ') || 'KHONG_KHOP',
            item.sourceDetails,
            item.vovFrequency,
            item.exampleCoverage,
            item.issueCodes.join(', ') || 'KHONG_CO',
            item.suggestion
        ];
    });
    return { name: sheetName, headers, rows, highlightRows, integerCols };
}

function buildOverviewSheet(audit, grammar, integerCols) {
    const headers = [
        'STT',
        'Hang_Muc',
        'Sheet_Hoac_Nguon',
        'Tong_So_Dong',
        'So_Luong',
        'Ty_Le_Phan_Tram',
        'Chi_Tiet'
    ];
    const rows = [];
    const highlightRows = new Set();
    let stt = 1;

    for (const s of audit.sheetSummaries) {
        const p0 = s.priorityCounts.P0 || 0;
        const p1 = s.priorityCounts.P1 || 0;
        const p2 = s.priorityCounts.P2 || 0;
        const p3 = s.priorityCounts.P3 || 0;
        if (p0 > 0) highlightRows.add(rows.length);
        rows.push([
            stt++,
            'Tổng kết theo Sheet',
            s.sheetName,
            s.totalDataRows,
            p0,
            pct(p0, s.totalDataRows),
            `P0=${p0}, P1=${p1}, P2=${p2}, P3=${p3}; XAC_THUC_DA_NGUON=${s.verdictCounts.XAC_THUC_DA_NGUON || 0}, XAC_THUC_1_NGUON_A=${s.verdictCounts.XAC_THUC_1_NGUON_A || 0}, BIEN_THE=${s.verdictCounts.BIEN_THE_THO_NGU_HOAC_CHINH_TA || 0}, CAN_THAM_DINH=${s.verdictCounts.CAN_THAM_DINH_BAN_NGU || 0}, LOI_NGHIEM_TRONG=${s.verdictCounts.LOI_NGHIEM_TRONG || 0}${s.headerIssues.length ? `; Lỗi tiêu đề: ${s.headerIssues.join(', ')}` : ''}`
        ]);
    }

    for (const s of audit.sheetSummaries) {
        for (const [code, count] of Object.entries(s.issueCounts).sort((a, b) => b[1] - a[1])) {
            rows.push([
                stt++,
                'Thống kê mã lỗi / cảnh báo',
                s.sheetName,
                s.totalDataRows,
                count,
                pct(count, s.totalDataRows),
                code
            ]);
        }
    }

    const dup = audit.crossSheetDuplicates;
    const dupEntries = [
        ['Tu_Dien khớp khóa Việt với VXD 2008', 'Tu_Dien vs VXD2008', audit.tuDienRows.length, dup.tuDienInVxdByVi, 'Trùng khớp chỉ mục nghĩa Việt với VXD 2008'],
        ['Copy of Sheet1 khớp khóa Việt với VXD 2008', 'Copy of Sheet1 vs VXD2008', audit.copySheet1Rows.length, dup.copySheet1InVxdByVi, 'Tỷ lệ trùng rất cao chứng tỏ phần lớn chuyển thể từ VXD 2008'],
        ['Data.Củ khớp khóa Việt với VXD 2008', 'Data.Củ vs VXD2008', audit.dataCuRows.length, dup.dataCuInVxdByVi, 'Bảng từ nền cũ đối chiếu VXD 2008'],
        ['Trùng khóa Việt nội bộ Tu_Dien', 'Tu_Dien', audit.tuDienRows.length, dup.tuDienInternalDuplicateViCount, 'Số dòng có từ khóa tiếng Việt lặp lại'],
        ['Trùng khóa Việt nội bộ Copy of Sheet1', 'Copy of Sheet1', audit.copySheet1Rows.length, dup.copySheet1InternalDuplicateViCount, 'Số dòng có từ khóa tiếng Việt lặp lại'],
        ['Trùng khóa Việt nội bộ Data.Củ', 'Data.Củ', audit.dataCuRows.length, dup.dataCuInternalDuplicateViCount, 'Số dòng có từ khóa tiếng Việt lặp lại'],
        ['Giao thoa Tu_Dien ∩ Copy of Sheet1', 'Tu_Dien vs Copy of Sheet1', audit.tuDienRows.length, dup.tuDienOverlapCopySheet1, 'Số mục từ Việt duy nhất xuất hiện ở cả hai sheet'],
        ['Giao thoa Tu_Dien ∩ Data.Củ', 'Tu_Dien vs Data.Củ', audit.tuDienRows.length, dup.tuDienOverlapDataCu, 'Số mục từ Việt duy nhất xuất hiện ở cả hai sheet'],
        ['Giao thoa Copy of Sheet1 ∩ Data.Củ', 'Copy of Sheet1 vs Data.Củ', audit.copySheet1Rows.length, dup.copySheet1OverlapDataCu, 'Số mục từ Việt duy nhất xuất hiện ở cả hai sheet']
    ];
    for (const [label, scope, total, val, note] of dupEntries) {
        rows.push([stt++, label, scope, total, val, pct(val, total), note]);
    }

    const refs = [
        ['Nguồn VXD 2008', 'Tu_Dien_Chi_Tiet', audit.referenceStats.vxdRowsCount, audit.referenceStats.vxdRowsCount, '100.0%', 'Bản số hóa Lê Đông & Tạ Văn Thông 2008'],
        ['Nguồn SED 1976', 'Bai_Hoc_Hoi_Thoai', audit.referenceStats.sedRowsCount, audit.referenceStats.sedRowsCount, '100.0%', 'Kenneth D. Smith 1967/1976 (đã tách trang Jeh bị đóng nhầm)'],
        ['Nguồn VOV4 Tiếng Xơ Đăng', 'vov4.vov.vn/xodang', grammar.corpusTotals.VOV4.sentences, grammar.corpusTotals.VOV4.articles, '100.0%', `${grammar.corpusTotals.VOV4.articles} bài viết, ${grammar.corpusTotals.VOV4.sentences} câu, ${grammar.corpusTotals.VOV4.words} từ`],
        ['Nguồn SEALANG Mon-Khmer', 'Smi2000 / Sho2006', audit.referenceStats.sealangCount, audit.referenceStats.sealangCount, '100.0%', 'Từ vựng kèm phiên âm IPA (Kenneth Smith)'],
        ['Nguồn Wiktionary sed', 'Kaikki JSONL', audit.referenceStats.kaikkiCount, audit.referenceStats.kaikkiCount, '100.0%', 'Tier B: tham khảo cộng đồng'],
        ['Nguồn Lexibank Sidwell', 'sidwellbahnaric (sedang)', audit.referenceStats.sidwellSedangCount, audit.referenceStats.sidwellSedangCount, '100.0%', '209 mục từ cơ bản kèm IPA'],
        ['Nguồn Lexibank Peiros', 'peirosaustroasiatic', audit.referenceStats.peirosSedangCount + audit.referenceStats.peirosHadangCount, audit.referenceStats.peirosSedangCount, pct(audit.referenceStats.peirosSedangCount, audit.referenceStats.peirosSedangCount + audit.referenceStats.peirosHadangCount), `Sedang=${audit.referenceStats.peirosSedangCount}, Hadang=${audit.referenceStats.peirosHadangCount} (chỉ tham khảo cận thân)`]
    ];
    for (const r of refs) {
        rows.push([stt++, ...r]);
    }

    return { name: 'Tong_Quan_Kiem_Duyet', headers, rows, highlightRows, integerCols };
}

function buildQuizAuditSheet(quizRows, integerCols) {
    const headers = [
        'STT',
        'Dong_Excel',
        'TT_Goc',
        'Cau_Hoi',
        'Tu_Khoa_Trich_Xuat',
        'Dap_An_A',
        'Dap_An_B',
        'Dap_An_C',
        'Dap_An_D',
        'Khoa_Dap_An',
        'Chu_De',
        'Muc_Do_Xac_Thuc',
        'Uu_Tien_Giao_Vien_Duyet',
        'Nguon_Doi_Chieu',
        'Ma_Van_De',
        'Goi_Y_Sua_Hoac_Khoi_Phuc'
    ];
    const highlightRows = new Set();
    const rows = quizRows.map((item, idx) => {
        if (item.priority === 'P0') highlightRows.add(idx);
        return [
            idx + 1,
            item.excelRow,
            item.tt,
            item.question,
            item.extractedVi,
            item.optionA,
            item.optionB,
            item.optionC,
            item.optionD,
            item.answerKey,
            item.topic,
            item.verdict,
            item.priority,
            item.matchedSources,
            item.issueCodes.join(', ') || 'KHONG_CO',
            item.suggestion
        ];
    });
    return { name: 'Kiem_Duyet_TracNghiem', headers, rows, highlightRows, integerCols };
}

function buildGameAndChatSheet(gameRows, chatRows, integerCols) {
    const headers = [
        'STT',
        'Loai_Muc',
        'Dong_Excel',
        'STT_Hoac_Ma_Goc',
        'Cau_Hoi',
        'Dap_An_Hoac_Tra_Loi',
        'Phuong_An_Nhieu',
        'Level_Hoac_Ghi_Chu',
        'Chu_De',
        'Muc_Do_Xac_Thuc',
        'Uu_Tien_Giao_Vien_Duyet',
        'Nguon_Doi_Chieu',
        'Ma_Van_De',
        'Goi_Y_Sua'
    ];
    const highlightRows = new Set();
    const rows = [];
    let stt = 1;

    for (const g of gameRows) {
        if (g.priority === 'P0') highlightRows.add(rows.length);
        rows.push([
            stt++,
            g.subGame,
            g.excelRow,
            g.stt,
            g.question,
            g.correctAnswer,
            g.distractors,
            g.level,
            g.topic,
            g.verdict,
            g.priority,
            g.matchedSources,
            g.issueCodes.join(', ') || 'KHONG_CO',
            g.suggestion
        ]);
    }

    for (const c of chatRows) {
        if (c.priority === 'P0') highlightRows.add(rows.length);
        rows.push([
            stt++,
            'Data_Chat',
            c.excelRow,
            '',
            c.question,
            c.answer,
            '',
            c.note,
            'Chatbot FAQ',
            c.verdict,
            c.priority,
            'Kiểm tra nội tại app',
            c.issueCodes.join(', ') || 'KHONG_CO',
            c.note
        ]);
    }

    return { name: 'Kiem_Duyet_Game_Chat', headers, rows, highlightRows, integerCols };
}

function buildSourcesAndMethodSheet(audit, grammar, integerCols) {
    const headers = [
        'STT',
        'Phan_Loai',
        'Ten_Nguon_Hoac_Tang',
        'Cap_Tin_Cay',
        'Phuong_Ngu_Chinh_Ta',
        'Quy_Mo_Da_Thu_Thap',
        'Lien_Ket_Hoac_Tep',
        'Luu_Y_Kiem_Chinh_Va_Trung_Lap_An'
    ];
    const rows = [
        [1, 'Nguồn chuẩn', 'Từ điển Việt - Xơ Đăng (Lê Đông & Tạ Văn Thông, NXB VHTT 2008)', 'Tier A', 'Kon Tum / DakTo (-ng/-m/-n)', `${audit.referenceStats.vxdRowsCount} nghĩa / 4.478 ví dụ`, 'docs/tu-dien-viet-xo-dang-2008.xlsx', 'Copy of Sheet1 trùng ~97% khóa Việt; tính là 1 cụm VXD2008'],
        [2, 'Nguồn chuẩn', 'Sedang Language Lessons (Kenneth D. Smith, SIL 1967/1976)', 'Tier A', 'Tou-mo-rong + đối âm DakTo', `${audit.referenceStats.sedRowsCount} câu hội thoại + 16 đối âm`, 'docs/bai-hoc-tieng-se-dang-1976.xlsx', 'Đã lọc riêng trang PDF 26 (18) tiếng Jeh bị đóng nhầm'],
        [3, 'Nguồn chuẩn', 'VOV4 Tiếng Xơ Đăng (Ban Dân tộc - Đài Tiếng nói Việt Nam)', 'Tier A (Bản ngữ hiện đại)', 'Tu Mơ Rông / VOV (-ă/-ŏ/mâu/châ/laga/ƀ)', `${grammar.corpusTotals.VOV4.articles} bài / ${grammar.corpusTotals.VOV4.sentences} câu / ${grammar.corpusTotals.VOV4.words} từ`, 'https://vov4.vov.vn/xodang', 'Ngữ liệu báo chí và truyện dân gian Hơ\'muăn hiện đại sống động'],
        [4, 'Nguồn chuẩn', 'SEALANG Mon-Khmer Database (Sedang - Smi2000)', 'Tier A (Học thuật IPA)', 'Phiên âm IPA (Kenneth Smith)', `${audit.referenceStats.sealangCount} mục từ IPA`, 'http://www.sealang.net/monkhmer/database/retrieve.pl?format=tab&language=Sedang&sort=gloss', 'Cùng dòng học thuật Smith với SED 1976 và Lexibank; gom cụm SMITH_CORPUS'],
        [5, 'Nguồn chuẩn', 'Kenneth D. Smith (1979) Sedang Grammar (PL-B50) & (1969, 1976)', 'Tier A (Ngữ pháp học thuật)', 'Tou-mo-rong + 17 thổ ngữ', 'PL-B50 (212 tr.) + MKS 3 (1969) + MKS 5 (1976)', 'http://sealang.net/archives/pl/pdf/PL-B50.pdf', 'Cơ sở đối chiếu ngữ pháp: thanh chất 4 phẩm chất, 17 phương ngữ, phụ tố pơ-/tơ-/lơ-/-ơn-'],
        [6, 'Nguồn chuẩn', 'UBND tỉnh Kon Tum QĐ 748/QĐ-UBND (2023) & QĐ 03/QĐ-UB (1981)', 'Tier A (Pháp lý giáo dục)', 'Bảng chữ cái 25 chữ chuẩn Kon Tum', '12 chủ đề / 450 tiết dạy học', 'https://vanban.phaplyvn.com/vb/quyet-dinh-748-qd-ubnd-nam-2023-chon-tieng-dan-toc-thieu-so-de-trien-khai-boi-duong-va-ban-hanh-chuong-trinh-chi-tiet-boi-duong-tieng-dan-toc-thieu-so-tren-dia-ban-tinh-kon-tum', 'Khung chương trình giảng dạy tiếng Xơ Đăng chính thức cho cán bộ/giáo viên'],
        [7, 'Nguồn chuẩn', 'Nguyễn Văn Chinh & Y Dịu (2017) - Câu nghi vấn Việt - Xơ Đăng', 'Tier A (Tạp chí KH ĐH Đà Nẵng)', 'Kon Tum', '7 trang phân tích định lượng từ hỏi', 'https://jst-ud.vn/jst-ud/article/download/3195/3195/6674', 'Phân biệt klai vs kilai, vị trí ti lai, tiểu từ đảo há'],
        [8, 'Nguồn tham khảo', 'Wiktionary Tiếng Xơ Đăng (Kaikki sed JSONL)', 'Tier B', 'Hỗn hợp VXD / cộng đồng', `${audit.referenceStats.kaikkiCount} mục từ (sed)`, 'https://kaikki.org/viwiktionary/Ti%E1%BA%BFng%20X%C6%A1%20%C4%90%C4%83ng/kaikki.org-dictionary-Ti%E1%BA%BFngX%C6%A1%C4%90%C4%83ng.jsonl', 'Có nguồn gốc giao thoa VXD 2008; chỉ tính bổ trợ Tier B'],
        [9, 'Nguồn tham khảo', 'Lexibank Sidwell (2015) & Peiros (2004)', 'Tier A/C (So sánh)', 'IPA chuẩn hóa CLDF', `Sidwell=${audit.referenceStats.sidwellSedangCount}, Peiros Sedang=${audit.referenceStats.peirosSedangCount}, Hadang=${audit.referenceStats.peirosHadangCount}`, 'https://github.com/lexibank/sidwellbahnaric', 'Hadang chỉ gắn nhãn tham khảo cận thân, không tính xác thực trực tiếp'],
        [10, 'Bị chặn / ngoài phạm vi', 'tudien.vov.gov.vn & SIL LCDD_17.pdf', 'Chưa truy cập', 'Cần đăng nhập / HTTP 403 WAF', '0 mục trích xuất trực tiếp', 'https://tudien.vov.gov.vn/', 'Không vượt rào xác thực; tôn trọng ranh giới kỹ thuật và bản quyền'],
        [11, 'Cảnh báo nội bộ', 'doc/Từ Điển - Tu_Dien.csv vs docs/Từ Điển.xlsx (sheet Tu_Dien)', 'Trùng 100%', 'Giống nhau từng dòng 1261/1261', '1.261 hàng dữ liệu', 'doc/Từ Điển - Tu_Dien.csv', 'Không được coi 2 tệp này là 2 nguồn độc lập kiểm chứng chéo lẫn nhau'],
        [12, 'Quy trình 6 tầng', 'Tầng 1 Toàn vẹn cấu trúc -> Tầng 2 Unicode NFC & dấu phụ -> Tầng 3 Quy đổi thổ ngữ -> Tầng 4 Đối chiếu đa cụm nguồn -> Tầng 5 Ngữ nghĩa trắc nghiệm/ví dụ -> Tầng 6 Phân loại P0-P3', 'Chuẩn kiểm định giáo viên', 'Đa thổ ngữ', '100% hàng trên 6 sheet', 'scripts/dictionary-audit/run-audit.mjs', 'P0=Sửa ngay, P1=Chính tả/cắt cụt cần khôi phục, P2=Cần người bản ngữ duyệt, P3=Đạt chuẩn']
    ];
    return { name: 'Danh_Muc_Nguon_Va_Quy_Trinh', headers, rows, integerCols };
}

export function executeAuditPipeline(customOptions = {}) {
    const targetPath = customOptions.targetPath || 'docs/Từ Điển.xlsx';
    const vxd2008Path = customOptions.vxd2008Path || 'docs/tu-dien-viet-xo-dang-2008.xlsx';
    const sed1976Path = customOptions.sed1976Path || 'docs/bai-hoc-tieng-se-dang-1976.xlsx';
    const cacheDir = customOptions.cacheDir || DEFAULT_CACHE_DIR;
    const outputXlsxPath = customOptions.outputXlsxPath || 'docs/kiem-duyet-tu-dien.xlsx';
    const summaryJsonPath = customOptions.summaryJsonPath || path.join(cacheDir, 'audit_summary.json');
    const grammarJsonPath = customOptions.grammarJsonPath || path.join(cacheDir, 'grammar_stats.json');

    const audit = runFullWorkbookAudit({ targetPath, vxd2008Path, sed1976Path, cacheDir });
    const grammar = analyzeGrammarCorpora({ targetPath, vxd2008Path, sed1976Path, cacheDir });

    const integerCols = new Set(['STT', 'Dong_Excel', 'Tan_Suat_VOV4', 'Tong_So_Dong', 'So_Luong']);

    const sheets = [
        buildOverviewSheet(audit, grammar, integerCols),
        buildDictionaryAuditSheet('Kiem_Duyet_Tu_Dien', audit.tuDienRows, integerCols),
        buildDictionaryAuditSheet('Kiem_Duyet_CopySheet1', audit.copySheet1Rows, integerCols),
        buildDictionaryAuditSheet('Kiem_Duyet_DataCu', audit.dataCuRows, integerCols),
        buildQuizAuditSheet(audit.quizRows, integerCols),
        buildGameAndChatSheet(audit.gameRows, audit.chatRows, integerCols),
        buildSourcesAndMethodSheet(audit, grammar, integerCols)
    ];

    fs.mkdirSync(path.dirname(outputXlsxPath), { recursive: true });
    writeXlsxWorkbook(outputXlsxPath, sheets);
    const verified = verifyXlsxWorkbook(outputXlsxPath, sheets);
    if (!verified.ok) {
        throw new Error(`XLSX verification failed for ${outputXlsxPath}`);
    }

    const summaryPayload = {
        workbookPath: audit.workbookPath,
        auditedAt: audit.auditedAt,
        referenceStats: audit.referenceStats,
        sheetSummaries: audit.sheetSummaries,
        crossSheetDuplicates: audit.crossSheetDuplicates,
        criticalSamples: {
            tuDienP0: audit.tuDienRows.filter((r) => r.priority === 'P0'),
            tuDienP1Top20: audit.tuDienRows.filter((r) => r.priority === 'P1').slice(0, 20),
            copySheet1P0: audit.copySheet1Rows.filter((r) => r.priority === 'P0').slice(0, 30),
            copySheet1TruncatedTop15: audit.copySheet1Rows.filter((r) => r.issueCodes.includes('TRUNCATED_EXAMPLE_ELLIPSIS') || r.issueCodes.includes('TRUNCATED_HEADWORD_ELLIPSIS')).slice(0, 15),
            dataCuP0: audit.dataCuRows.filter((r) => r.priority === 'P0').slice(0, 30),
            quizP0: audit.quizRows.filter((r) => r.priority === 'P0'),
            quizKuePrefixTop15: audit.quizRows.filter((r) => r.issueCodes.includes('UNVERIFIED_ANIMAL_PREFIX_KUE')).slice(0, 15),
            gameP0: audit.gameRows.filter((r) => r.priority === 'P0')
        }
    };

    fs.mkdirSync(path.dirname(summaryJsonPath), { recursive: true });
    fs.writeFileSync(summaryJsonPath, JSON.stringify(summaryPayload, null, 2), 'utf8');
    fs.mkdirSync(path.dirname(grammarJsonPath), { recursive: true });
    fs.writeFileSync(grammarJsonPath, JSON.stringify(grammar, null, 2), 'utf8');

    return {
        outputXlsxPath,
        summaryJsonPath,
        grammarJsonPath,
        sheetNames: verified.sheetNames,
        totalRowsWritten: verified.totalRows,
        audit,
        grammar
    };
}

const isDirectCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectCli) {
    const res = executeAuditPipeline();
    console.log(JSON.stringify({
        ok: true,
        outputXlsxPath: res.outputXlsxPath,
        sheetNames: res.sheetNames,
        totalRowsWritten: res.totalRowsWritten,
        summaryJsonPath: res.summaryJsonPath,
        grammarJsonPath: res.grammarJsonPath
    }, null, 2));
}
