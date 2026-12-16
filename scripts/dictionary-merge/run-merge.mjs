import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeXlsxWorkbook } from '../pdf-to-excel/xlsx-writer.mjs';
import { verifyXlsxWorkbook } from '../pdf-to-excel/verify-xlsx.mjs';
import { analyzeGrammarCorpora } from '../dictionary-audit/grammar-analyzer.mjs';
import { parseAllStructuredSources } from './source-parsers.mjs';
import { mineVov4PhrasesAndGrammar } from './vov4-phrase-miner.mjs';
import { mergeAllXoDangCorpora } from './merge-lexicon.mjs';
import { DEFAULT_CORPUS_CACHE_DIR, resolveVov4CorpusFile } from '../dictionary-audit/corpus-reader.mjs';

const DEFAULT_CACHE_DIR = DEFAULT_CORPUS_CACHE_DIR;

function readJsonIfExists(filePath) {
    if (!fs.existsSync(filePath)) return {};
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function buildOverviewSheet(merged, vov4Mining, grammar, integerCols) {
    const headers = ['STT', 'Hang_Muc', 'Chi_Tiet_Nguon_Hoac_Sheet', 'So_Luong', 'Ghi_Chu_Kiem_Chinh'];
    const st = merged.stats;
    const rows = [
        [1, 'Kho từ vựng Việt – Xơ Đăng hợp nhất (đã lọc trùng)', 'Tu_Vung_Viet_Xo_Dang', st.mergedUniqueVocabCount, `Từ ${st.rawBilingualCandidateCount} mục thô + ${st.promotedInducedVocabCount} từ đơn gióng chính xác; ${st.multiClusterVerifiedVocabCount} đa cụm nguồn; ${st.tierAVocabCount} Tier A; ${st.restoredFromVxdVocabCount} khôi phục VXD2008`],
        [2, 'Từ vựng xác thực qua báo chí VOV4 (>= 2 lượt)', 'Tu_Vung_Viet_Xo_Dang', st.vovAttestedVocabCount, `Đã gắn tự động ${st.vovVariantsLinkedCount} biến thể chính tả VOV4 chính xác từ VXD2008`],
        [3, 'Mục từ lỗi P0 trong Từ Điển.xlsx bị cách ly (không trộn)', 'Quarantined Records', st.quarantinedAppCount, 'Gồm dòng 2 ("26"/trống), dòng 1002 & 1070 lỗi sách, các mục VI=XD khả nghi & từ mất dấu'],
        [4, 'Kho từ vựng học thuật IPA & Động vật dân gian', 'Tu_Vung_Hoc_Thuat_IPA_DongVat', st.mergedAcademicIpaCount, `Gộp từ ${merged.academicIpaCandidatesRawCount} mục gốc (SEALANG Smi2000, Sidwell, Peiros Sedang, Smith 1969/1976 PDF)`],
        [5, 'Nhóm địa phương Xơ Đăng (Tơ Đrá, Ca Dong, Mơ Nâm)', 'Tu_Vung_Nhom_Dia_Phuong_Xo_Dang', st.mergedSubgroupCount, 'Tách bảng riêng cho tdr/kxy/moo; tuyệt đối 0 lẫn Hrê/Halang/Rơ Ngao/Jeh/Hadang'],
        [6, 'Cụm từ & Thuật ngữ VOV4 rút trích thống kê', 'Cum_Tu_Va_Thuat_Ngu_VOV4', st.mergedVovPhrasesCount, `${st.enrichedVovPhrasesCount} cụm có gợi ý nghĩa Việt từ gióng song ngữ VOV4↔VOV hoặc ghép hình vị`],
        [7, 'Kho câu mẫu song ngữ (Việt/Anh – Xơ Đăng)', 'Kho_Cau_Mau_Song_Ngu', st.mergedBilingualSentenceCount, `Gộp từ ${st.rawBilingualSentenceCount} cặp câu, gồm ${st.vovParallelSentencesAdded} câu gióng chặt từ ${st.vovParallelMatchedArticles} cặp bài VOV4↔VOV`],
        [8, 'Kho câu báo chí & truyện cổ Hơ\'muăn VOV4 tinh tuyển', 'Kho_Cau_Bao_Chi_Dan_Gian_VOV4', st.curatedVovSentenceCount, `Chọn lọc cân bằng từ tổng ${st.vovCorpusArticles} bài / ${st.vovCorpusSentences} câu / ${st.vovCorpusWords} từ VOV4`],
        [9, 'Bảng KWIC từ đơn mới & biến thể VOV4 chờ giáo viên chốt', 'Tu_Don_Moi_Giong_Tu_VOV4_KWIC', st.kwicTeacherReviewCount, 'Kèm tiền tố, từ loại dự đoán, 3 ngữ cảnh báo VOV4 & gợi ý gióng tự động từ 3 phương pháp'],
        [10, 'Tổng quy mô kho ngữ pháp hợp nhất đa ngữ liệu', 'grammar_v3_stats.json', grammar.corpusTotals.grandTotalSentences, `Tổng cộng ${grammar.corpusTotals.grandTotalSentences} câu/mục · ${grammar.corpusTotals.grandTotalWords} lượt từ`]
    ];
    let stt = rows.length + 1;
    for (const c of vov4Mining.totals.byCategory) {
        rows.push([stt++, `Chuyên mục VOV4 (${c.genreGroup})`, c.category, c.sentences, `${c.articles} bài viết · ${c.words} từ`]);
    }
    return { name: 'Tong_Quan_Kho_Hop_Nhat', headers, rows, integerCols };
}

function buildVocabSheet(vocabRows, integerCols) {
    const headers = [
        'STT',
        'Tieng_Viet',
        'Tieng_Xo_Dang_Hop_Nhat',
        'Chuan_DakTo_VXD2008',
        'Bien_The_TMR_VOV',
        'Phien_Am_Tu_App',
        'Vi_Du_Viet',
        'Vi_Du_Xo_Dang',
        'Chu_De_Tu_Loai',
        'Cac_Nguon_Dong_Gop',
        'So_Cum_Nguon_Doc_Lap',
        'Tan_Suat_VOV4',
        'Trang_Thai_Kiem_Dinh',
        'Trich_Dan_Nguon_Va_Ghi_Chu'
    ];
    const rows = vocabRows.map((item, idx) => [
        idx + 1,
        item.vi,
        item.xdPrimary,
        item.xdDakToVxd,
        item.xdTmrVov,
        item.phonetic,
        item.exVi,
        item.exXd,
        item.topic,
        item.sources.join(', '),
        item.independentClusters,
        item.vovFrequency,
        item.verificationStatus,
        item.dialectNotes
    ]);
    return { name: 'Tu_Vung_Viet_Xo_Dang', headers, rows, integerCols };
}

function buildAcademicSheet(academicRows, integerCols) {
    const headers = [
        'STT',
        'Tieng_Xo_Dang_Hoac_IPA',
        'Nghia_Tieng_Anh',
        'Goi_Y_Khop_VXD2008',
        'Pham_Tru_Hoac_Tu_Loai',
        'Hinh_Vi_Goc',
        'Nguon_Hoc_Thuat',
        'Ma_Tra_Cuu_Hoac_Trang',
        'Cap_Tin_Cay'
    ];
    const rows = academicRows.map((item, idx) => [
        idx + 1,
        item.xdOrIpa,
        item.english,
        item.viCrossMatchVxd,
        item.category,
        item.baseForm,
        item.sources.join(', '),
        item.pageOrId,
        item.trustTier
    ]);
    return { name: 'Tu_Vung_Hoc_Thuat_IPA_DongVat', headers, rows, integerCols };
}

function buildSubgroupSheet(subgroupRows, integerCols) {
    const headers = [
        'STT',
        'Nhom_Dia_Phuong',
        'Ma_ISO_Nhom',
        'Tu_Ngu_Ban_Dia',
        'Nghia_Tieng_Anh',
        'Nghia_Tieng_Viet',
        'Dang_Phuc_Nguyen_Neu_Co',
        'Nguon_ID',
        'Chi_Tiet_Nguon',
        'Cap_Tin_Cay'
    ];
    const rows = subgroupRows.map((s, idx) => [
        idx + 1,
        s.subgroup,
        s.isoOrCode,
        s.xdForm,
        s.glossEn,
        s.glossVi,
        s.protoForm,
        s.sourceId,
        s.sourceDetail,
        s.trustTier
    ]);
    return { name: 'Tu_Vung_Nhom_Dia_Phuong_Xo_Dang', headers, rows, integerCols };
}

function buildVovPhrasesSheet(phrases, integerCols) {
    const headers = [
        'STT',
        'Cum_Tu_Xo_Dang',
        'So_Am_Tiet_Tach',
        'Tong_Tan_Suat',
        'So_Bai_Xuat_Hien',
        'Nhom_Chu_De',
        'Chuyen_Muc_VOV4',
        'Cau_Mau_Chua_Cum_Tu',
        'Tieu_De_Bai_Bao',
        'Lien_Ket_VOV4',
        'Goi_Y_Nghia_Viet_Giong_VOV'
    ];
    const rows = phrases.map((p, idx) => [
        idx + 1,
        p.phrase,
        p.tokenCount,
        p.totalFreq,
        p.articleCount,
        p.semanticGroup,
        p.categories.join(', '),
        p.sampleSentence,
        p.sampleTitle,
        p.sampleUrl,
        p.inducedViHint || ''
    ]);
    return { name: 'Cum_Tu_Va_Thuat_Ngu_VOV4', headers, rows, integerCols };
}

function buildBilingualSentencesSheet(sentences, integerCols) {
    const headers = [
        'STT',
        'Cau_Tieng_Xo_Dang',
        'Cau_Tieng_Viet',
        'Cau_Tieng_Anh',
        'Nhan_Ngu_Phap',
        'Chu_De_Hoac_Bai',
        'Nguon_Trich_Dan',
        'Cap_Tin_Cay',
        'Phuong_Ngu',
        'Trang_Thai_Khoi_Phuc'
    ];
    const rows = sentences.map((s, idx) => [
        idx + 1,
        s.xd,
        s.vi,
        s.en,
        s.grammarTags.join('; '),
        s.topicOrUnit,
        s.sources.join(' | '),
        s.trustTier,
        s.dialectTag,
        s.restoredFlag
    ]);
    return { name: 'Kho_Cau_Mau_Song_Ngu', headers, rows, integerCols };
}

function buildVovCuratedSentencesSheet(sentences, integerCols) {
    const headers = [
        'STT',
        'Chuyen_Muc_VOV4',
        'Van_Phong_The_Loai',
        'Nhan_Cau_Truc_Ngu_Phap',
        'So_Tu',
        'Cau_Nguyen_Van_Xo_Dang',
        'Tieu_De_Bai_Bao',
        'Lien_Ket_VOV4'
    ];
    const rows = sentences.map((s, idx) => [
        idx + 1,
        s.category,
        s.genreGroup,
        s.grammarTags.join('; '),
        s.wordCount,
        s.xd,
        s.title,
        s.url
    ]);
    return { name: 'Kho_Cau_Bao_Chi_Dan_Gian_VOV4', headers, rows, integerCols };
}

function buildKwicTeacherSheet(kwicRows, integerCols) {
    const headers = [
        'STT',
        'Tu_Don_Xo_Dang',
        'Phan_Loai_Phat_Hien',
        'Uu_Tien_Duyet',
        'Tan_Suat_VOV4',
        'So_Bai_VOV4',
        'Tien_To_Hinh_Thai',
        'Tu_Loai_Du_Doan',
        'Cum_Tu_Thuong_Di_Kem',
        'Goi_Y_Khop_VXD_SEALANG',
        'Nghia_Viet_Giong_Tu_Dong',
        'Nguon_Va_Do_Tin_Cay_Giong',
        'Ngu_Canh_KWIC_1',
        'Ngu_Canh_KWIC_2',
        'Ngu_Canh_KWIC_3',
        'Lien_Ket_VOV4_Mau',
        'O_Giao_Vien_Chot_Nghia'
    ];
    const rows = kwicRows.map((k, idx) => [
        idx + 1,
        k.xdWord,
        k.wordOriginType,
        k.reviewPriority,
        k.vovFreq,
        k.articleCount,
        k.morphPrefix,
        k.inferredPos,
        k.topCollocations,
        k.phoneticHints,
        k.inducedVi,
        k.inducedConfidence,
        k.kwic1,
        k.kwic2,
        k.kwic3,
        k.sampleUrl,
        k.teacherDecision
    ]);
    return { name: 'Tu_Don_Moi_Giong_Tu_VOV4_KWIC', headers, rows, integerCols };
}

function buildSourcesAndVerificationSheet(merged, integerCols) {
    const headers = [
        'STT',
        'Phan_Loai',
        'Ten_Nguon_Hoac_Buoc',
        'Cap_Tin_Cay',
        'So_Muc_Tho',
        'Dong_Gop_Sau_Loc_Trung',
        'Lien_Ket_Hoac_Tep',
        'Quy_Tac_Kiem_Tra_Va_Luu_Y'
    ];
    const rc = merged.rawCountsBySource;
    const st = merged.stats;
    const rows = [
        [1, 'Nguồn chuẩn chính', 'Từ điển Việt - Xơ Đăng (Lê Đông & Tạ Văn Thông 2008)', 'Tier A', rc.VXD2008_vocab || 0, st.tierAVocabCount, 'docs/tu-dien-viet-xo-dang-2008.xlsx', 'Nền chuẩn Kon Tum / DakTo + khôi phục câu bị cắt + liên kết biến thể VOV4'],
        [2, 'Nguồn chuẩn chính', 'Sedang Language Lessons (Kenneth Smith 1967/1976)', 'Tier A', rc.SED1976_sentences || 0, rc.SED1976_sentences || 0, 'docs/bai-hoc-tieng-se-dang-1976.xlsx', 'Đã tách trang PDF 26 (tiếng Jeh); đóng góp 302 câu tam ngữ + 16 đối âm'],
        [3, 'Nguồn báo chí', 'VOV4 Tiếng Xơ Đăng (9 chuyên mục văn bản: Thời sự, Chính sách, Nhà nông, Sức khỏe, Nông thôn mới, Văn hóa, Hơ\'muăn, Sân khấu truyền thanh, Phát thanh)', 'Tier A', st.vovCorpusSentences, `${st.mergedVovPhrasesCount} cụm + ${st.curatedVovSentenceCount} câu + ${st.vovVariantsLinkedCount} biến thể`, 'https://vov4.vov.vn/xodang', 'Đã lọc boilerplate, thống kê collocation, động từ chuỗi & 2 văn phong'],
        [4, 'Gióng song ngữ VOV4 ↔ VOV', 'Bài báo tiếng Việt trên VOV4 & VOV.VN đối chiếu đa điểm neo với 1.920 bài VOV4 Xơ Đăng', 'Tier B (Gióng thống kê)', st.vovParallelViArticles, `${st.vovParallelMatchedArticles} cặp bài -> ${st.vovParallelSentencesAdded} câu + từ mới`, 'https://vov.vn/', 'Khớp bằng số liệu + thực thể + ngày; lọc độ dài & điểm tương đồng chặt trước khi nạp'],
        [5, 'Nguồn nội bộ đã làm sạch', 'docs/Từ Điển.xlsx (Tu_Dien + Copy of Sheet1 + Data.Củ)', 'Tier B (Đã lọc P0)', (rc.TUDIEN_APP_vocab || 0) + (rc.TUDIEN_COPYSHEET1_vocab || 0) + (rc.TUDIEN_DATACU_vocab || 0), `Cách ly ${st.quarantinedAppCount} dòng P0`, 'docs/Từ Điển.xlsx', 'Đã sửa caron->breve, xóa dấu phẩy thừa, khôi phục câu bị cắt; giữ nguyên tệp gốc'],
        [6, 'Nguồn học thuật IPA', 'SEALANG Smi2000 + Lexibank Sidwell & Peiros (sedang) + PDF MKS 3/4/5 & PL-B50', 'Tier A', merged.academicIpaCandidatesRawCount, st.mergedAcademicIpaCount, 'http://www.sealang.net/monkhmer/database/', 'Gom cụm SMITH_CORPUS để tránh đếm lặp; 0 lẫn Hadang/Hrê/Halang/Jeh/Rơ Ngao'],
        [7, 'Nguồn địa phương', 'Tơ Đrá (MKS 4 + Rosetta Swadesh + Wiktionary tdr) + Ca Dong (Sở DT&TG QNg) + Mơ Nâm', 'Tier A/B (Nhóm Xơ Đăng)', st.mergedSubgroupCount, st.mergedSubgroupCount, 'https://archive.org/download/rosettaproject_tdr_swadesh-1/tdr.txt', 'Xếp bảng riêng theo nhóm địa phương Xơ Đăng, không trộn bừa vào chuẩn chính'],
        [8, 'Nguồn pháp quy & bài báo', 'UBND Kon Tum QĐ 748/QĐ-UBND (2023) + Nguyễn Văn Chinh & Y Dịu (2017)', 'Tier A', (rc.QD748_KONTUM_2023 || 0), (rc.QD748_KONTUM_2023 || 0), 'https://jst-ud.vn/jst-ud/article/download/3195/3195/6674', 'Chỉ trích xuất Phụ lục 3 (tiếng Xê Đăng), bỏ qua Phụ lục Bahnar/Jẻ-Triêng/Jrai'],
        [9, 'Cộng đồng mở', 'Wiktionary tiếng Xơ Đăng (Kaikki JSONL 598 mục + API sống 663 đầu mục)', 'Tier B', rc.WIKTIONARY_SED_vocab || 0, rc.WIKTIONARY_SED_vocab || 0, 'https://kaikki.org/viwiktionary/Ti%E1%BA%BFng%20X%C6%A1%20%C4%90%C4%83ng/', 'Hỗ trợ kiểm tra Unicode và nghĩa; không tính ngang Tier A khi trùng VXD 2008'],
        [10, 'Nguồn có rào cản (chưa trích)', 'tudien.vov.gov.vn (cần đăng nhập) & SIL LCDD_17 / StarLing nobet HTML block', 'Chưa truy cập', 0, 0, 'https://tudien.vov.gov.vn/', 'Không vượt rào xác thực; ghi nhận minh bạch để giáo viên/tác giả tra cứu bổ sung thủ công'],
        [11, 'Kiểm tra quy trình 4 tầng', 'Tầng 1 XML/NFC -> Tầng 2 Vitest & chống nhiễm -> Tầng 3 Rút mẫu & KWIC -> Tầng 4 Hội đồng giáo viên bản ngữ', 'Quy trình chuẩn', st.kwicTeacherReviewCount, 9, 'scripts/dictionary-merge/run-merge.mjs', 'Xuất đủ 9 sheet chuẩn OOXML (tên <= 31 ký tự), 100% Unicode NFC']
    ];
    return { name: 'Nguon_Va_Kiem_Tra_Quy_Trinh', headers, rows, integerCols };
}

export function executeMergePipeline(customOptions = {}) {
    const targetPath = customOptions.targetPath || 'docs/Từ Điển.xlsx';
    const vxd2008Path = customOptions.vxd2008Path || 'docs/tu-dien-viet-xo-dang-2008.xlsx';
    const sed1976Path = customOptions.sed1976Path || 'docs/bai-hoc-tieng-se-dang-1976.xlsx';
    const cacheDir = customOptions.cacheDir || DEFAULT_CACHE_DIR;
    const outputXlsxPath = customOptions.outputXlsxPath || 'docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx';
    const mergeSummaryPath = customOptions.mergeSummaryPath || path.join(cacheDir, 'merge_summary.json');
    const grammarStatsPath = customOptions.grammarStatsPath || path.join(cacheDir, 'grammar_v3_stats.json');

    const vov4CorpusPath = customOptions.vov4CorpusPath
        ? resolveVov4CorpusFile(customOptions.vov4CorpusPath)
        : resolveVov4CorpusFile(cacheDir);
    const academicPdfData = readJsonIfExists(path.join(cacheDir, 'extracted', 'academic_pdf_entries.json'));
    const internalAligned = readJsonIfExists(path.join(cacheDir, 'extracted', 'internal_aligned_words.json'));
    const vovParallelAligned = readJsonIfExists(path.join(cacheDir, 'extracted', 'vov_parallel_aligned.json'));
    const vov4Kwic = readJsonIfExists(path.join(cacheDir, 'extracted', 'vov4_kwic_candidates.json'));

    const bundle = parseAllStructuredSources({ targetPath, vxd2008Path, sed1976Path, cacheDir });
    const vov4Mining = mineVov4PhrasesAndGrammar({ vov4CorpusPath, maxPhrases: 1800, maxCuratedSentences: 4000 });
    const merged = mergeAllXoDangCorpora({
        bundle,
        vov4Mining,
        academicPdfData,
        internalAligned,
        vovParallelAligned,
        vov4Kwic,
        vov4CorpusPath
    });
    const grammar = analyzeGrammarCorpora({ targetPath, vxd2008Path, sed1976Path, cacheDir });

    const integerCols = new Set([
        'STT', 'So_Luong', 'So_Cum_Nguon_Doc_Lap', 'Tan_Suat_VOV4',
        'So_Am_Tiet_Tach', 'Tong_Tan_Suat', 'So_Bai_Xuat_Hien',
        'So_Tu', 'So_Muc_Tho', 'So_Bai_VOV4'
    ]);

    const sheets = [
        buildOverviewSheet(merged, vov4Mining, grammar, integerCols),
        buildVocabSheet(merged.vocabRows, integerCols),
        buildAcademicSheet(merged.academicRows, integerCols),
        buildSubgroupSheet(merged.subgroupRows, integerCols),
        buildVovPhrasesSheet(merged.vovPhrases, integerCols),
        buildBilingualSentencesSheet(merged.bilingualSentences, integerCols),
        buildVovCuratedSentencesSheet(merged.vovCuratedSentences, integerCols),
        buildKwicTeacherSheet(merged.kwicTeacherRows, integerCols),
        buildSourcesAndVerificationSheet(merged, integerCols)
    ];

    fs.mkdirSync(path.dirname(outputXlsxPath), { recursive: true });
    writeXlsxWorkbook(outputXlsxPath, sheets);
    const verified = verifyXlsxWorkbook(outputXlsxPath, sheets);
    if (!verified.ok) {
        throw new Error(`XLSX verification failed for ${outputXlsxPath}`);
    }

    const qaSample = [];
    const step = Math.max(1, Math.floor(merged.vocabRows.length / 25));
    for (let i = 0; i < merged.vocabRows.length && qaSample.length < 25; i += step) {
        qaSample.push(merged.vocabRows[i]);
    }

    const mergeSummaryPayload = {
        mergedAt: merged.mergedAt,
        stats: merged.stats,
        rawCountsBySource: merged.rawCountsBySource,
        vovTotals: vov4Mining.totals,
        genreComparison: vov4Mining.genreComparison,
        serialVerbPatterns: vov4Mining.serialVerbPatterns.slice(0, 30),
        topVovPhrases: merged.vovPhrases.slice(0, 40),
        topKwicTeacherRows: merged.kwicTeacherRows.slice(0, 40),
        quarantinedSamples: merged.quarantinedAppRecords.slice(0, 30),
        qaSampleVocab: qaSample
    };

    fs.mkdirSync(path.dirname(mergeSummaryPath), { recursive: true });
    fs.writeFileSync(mergeSummaryPath, JSON.stringify(mergeSummaryPayload, null, 2), 'utf8');
    fs.mkdirSync(path.dirname(grammarStatsPath), { recursive: true });
    fs.writeFileSync(grammarStatsPath, JSON.stringify(grammar, null, 2), 'utf8');

    return {
        outputXlsxPath,
        mergeSummaryPath,
        grammarStatsPath,
        sheetNames: verified.sheetNames,
        totalRowsWritten: verified.totalRows,
        merged,
        vov4Mining
    };
}

const isDirectCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectCli) {
    const res = executeMergePipeline();
    console.log(JSON.stringify({
        ok: true,
        outputXlsxPath: res.outputXlsxPath,
        sheetNames: res.sheetNames,
        totalRowsWritten: res.totalRowsWritten,
        stats: res.merged.stats
    }, null, 2));
}