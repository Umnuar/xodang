import fs from 'fs';
import path from 'path';

const VIETNAMESE_BASE_LETTERS = [
    'a', 'ă', 'â', 'b', 'c', 'd', 'đ', 'e', 'ê', 'f', 'g', 'h', 'i', 'j',
    'k', 'l', 'm', 'n', 'o', 'ô', 'ơ', 'p', 'q', 'r', 's', 't', 'u', 'ư',
    'v', 'w', 'x', 'y', 'z'
];

const BASE_LETTER_RANK = new Map(VIETNAMESE_BASE_LETTERS.map((ch, idx) => [ch, idx + 1]));

const TONE_MARKS = new Map([
    ['\u0300', 1],
    ['\u0309', 2],
    ['\u0303', 3],
    ['\u0301', 4],
    ['\u0323', 5]
]);

export function normalizeText(value) {
    return String(value ?? '')
        .normalize('NFC')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

export function normalizeXoDang(value, preserveSmithOrthography = false) {
    let text = normalizeText(value)
        .replace(/[\u2018\u2019\u02BC]/g, "'");
    if (!preserveSmithOrthography) {
        text = text.replace(/([A-Za-zÀ-ỹ])\s+-\s+([A-Za-zÀ-ỹ])/g, '$1-$2');
    }
    return text.normalize('NFC');
}

function parseSyllableSortKey(syllable) {
    const nfd = syllable.normalize('NFD').toLowerCase();
    let baseSeq = '';
    let tone = 0;

    for (let i = 0; i < nfd.length; i += 1) {
        const ch = nfd[i];
        if (TONE_MARKS.has(ch)) {
            tone = TONE_MARKS.get(ch);
            continue;
        }
        baseSeq += ch;
    }

    const baseNfc = baseSeq.normalize('NFC');
    const baseRanks = [];
    for (const ch of baseNfc) {
        const rank = BASE_LETTER_RANK.get(ch);
        if (rank !== undefined) {
            baseRanks.push(rank);
        } else {
            const code = ch.codePointAt(0) ?? 0;
            if (code >= 48 && code <= 57) {
                baseRanks.push(100 + code);
            }
        }
    }
    return { baseRanks, tone };
}

function tokenizeVietnameseForSort(headword) {
    const clean = normalizeText(headword)
        .replace(/\([^)]*\)/g, ' ')
        .replace(/[.,;:!?/\\"'“”‘’–—-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!clean) {
        return [];
    }
    return clean.split(' ').map(parseSyllableSortKey);
}

function compareRankArrays(a, b) {
    const minLen = Math.min(a.length, b.length);
    for (let i = 0; i < minLen; i += 1) {
        if (a[i] !== b[i]) {
            return a[i] - b[i];
        }
    }
    return a.length - b.length;
}

export function compareVietnameseHeadwords(a, b) {
    const tokensA = tokenizeVietnameseForSort(a);
    const tokensB = tokenizeVietnameseForSort(b);
    const minLen = Math.min(tokensA.length, tokensB.length);

    for (let i = 0; i < minLen; i += 1) {
        const baseCmp = compareRankArrays(tokensA[i].baseRanks, tokensB[i].baseRanks);
        if (baseCmp !== 0) {
            return baseCmp;
        }
        if (tokensA[i].tone !== tokensB[i].tone) {
            return tokensA[i].tone - tokensB[i].tone;
        }
    }
    return tokensA.length - tokensB.length;
}

function hasBalancedBrackets(text) {
    let round = 0;
    let square = 0;
    for (const ch of text) {
        if (ch === '(') round += 1;
        else if (ch === ')') round -= 1;
        else if (ch === '[') square += 1;
        else if (ch === ']') square -= 1;
        if (round < 0 || square < 0) return false;
    }
    return round === 0 && square === 0;
}

const ALLOWED_TEXT_CHAR_RE = /^[\p{L}\p{N}\p{M}\s.,;:!?'"()\-\/\u2013\u2014…&+%°=~]*$/u;

export function findDisallowedChars(text) {
    if (ALLOWED_TEXT_CHAR_RE.test(text)) {
        return [];
    }
    const bad = new Set();
    for (const ch of text) {
        if (!ALLOWED_TEXT_CHAR_RE.test(ch)) {
            bad.add(`${ch}(U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`);
        }
    }
    return Array.from(bad);
}

export function loadExistingCsvHeadwords(csvPath) {
    const headwords = new Set();
    if (!csvPath || !fs.existsSync(csvPath)) {
        return headwords;
    }
    const content = fs.readFileSync(csvPath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 1; i < lines.length; i += 1) {
        const line = lines[i];
        if (!line) continue;
        let firstCol = '';
        if (line.startsWith('"')) {
            let j = 1;
            while (j < line.length) {
                if (line[j] === '"' && line[j + 1] === '"') {
                    firstCol += '"';
                    j += 2;
                } else if (line[j] === '"') {
                    break;
                } else {
                    firstCol += line[j];
                    j += 1;
                }
            }
        } else {
            const commaIdx = line.indexOf(',');
            firstCol = commaIdx === -1 ? line : line.slice(0, commaIdx);
        }
        const cleaned = normalizeText(firstCol).replace(/\([^)]*\)/g, '').trim().toLowerCase();
        if (cleaned) {
            headwords.add(cleaned);
        }
    }
    return headwords;
}

export function loadBatchPages(batchDir, overridesPath) {
    const pageMap = new Map();
    if (fs.existsSync(batchDir)) {
        const files = fs.readdirSync(batchDir)
            .filter((name) => name.endsWith('.json'))
            .sort();
        for (const file of files) {
            const parsed = JSON.parse(fs.readFileSync(path.join(batchDir, file), 'utf8'));
            const pages = Array.isArray(parsed) ? parsed : Array.isArray(parsed.pages) ? parsed.pages : [];
            for (const page of pages) {
                if (page && typeof page.pdf_page === 'number') {
                    pageMap.set(page.pdf_page, page);
                }
            }
        }
    }

    if (overridesPath && fs.existsSync(overridesPath)) {
        const parsed = JSON.parse(fs.readFileSync(overridesPath, 'utf8'));
        const overrides = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed.pages)
                ? parsed.pages
                : Object.values(parsed || {});
        for (const page of overrides) {
            if (page && typeof page.pdf_page === 'number') {
                pageMap.set(page.pdf_page, page);
            }
        }
    }

    return Array.from(pageMap.values()).sort((a, b) => a.pdf_page - b.pdf_page);
}

function pushQaIssue(issues, pdfPage, severity, code, detail) {
    issues.push({ pdf_page: pdfPage, severity, code, detail });
}

function appendPhrase(base, addition) {
    const a = String(base ?? '').trim();
    const b = String(addition ?? '').trim();
    if (!a) return b;
    if (!b) return a;
    return `${a} ${b}`;
}

export function stitchSedangPages(pages, options = {}) {
    const expectedTotalPages = options.expectedTotalPages ?? 39;
    const lessonStartPage = options.lessonStartPage ?? 9;
    const lessonEndPage = options.lessonEndPage ?? 38;
    const issues = [];
    const pageByNum = new Map(pages.map((p) => [p.pdf_page, p]));

    for (let p = 1; p <= expectedTotalPages; p += 1) {
        if (!pageByNum.has(p)) {
            pushQaIssue(issues, p, 'ERROR', 'MISSING_PAGE', `Missing page ${p}`);
        }
    }

    const frontMatterRows = [];
    const dialectRows = [];
    const lessonRows = [];
    const misboundRows = [];
    const highlightLessonRowIndices = new Set();

    let currentLessonNo = null;
    let currentLessonXd = '';
    let currentLessonVi = '';
    let currentLessonEn = '';
    let prevPrintedPage = 0;
    let hadMisboundSinceLastLesson = false;

    for (const page of pages) {
        const pdfPage = page.pdf_page;

        if (Array.isArray(page.uncertain_spans) && page.uncertain_spans.length > 0) {
            pushQaIssue(
                issues,
                pdfPage,
                'WARN',
                'UNCERTAIN_SPAN',
                page.uncertain_spans.map((s) => (typeof s === 'string' ? s : JSON.stringify(s))).join('; ')
            );
        }

        if (Array.isArray(page.front_sections)) {
            for (const sec of page.front_sections) {
                frontMatterRows.push({
                    Trang_PDF: pdfPage,
                    Phan: normalizeText(sec.section || (pdfPage >= 39 ? 'Thư mục tham khảo' : 'Lời mở đầu')),
                    Tieu_de: normalizeText(sec.title || ''),
                    Noi_dung: normalizeXoDang(sec.content || '', true)
                });
            }
        }

        if (Array.isArray(page.dialect_rows)) {
            for (const row of page.dialect_rows) {
                dialectRows.push({
                    Trang_PDF: pdfPage,
                    Tho_ngu_DakTo: normalizeXoDang(row.dakto || '', true),
                    Tho_ngu_Tou_mo_rong: normalizeXoDang(row.toumorong || '', true),
                    Tieng_Viet: normalizeText(row.vi || ''),
                    Tieng_Anh: normalizeText(row.en || ''),
                    Quy_luat_bien_am: normalizeText(row.rule || '-ng/-m/-n (DakTo) <-> dấu trăng ˘ (Tou-mo-rong)')
                });
            }
        }

        if (pdfPage < lessonStartPage || pdfPage > lessonEndPage) {
            continue;
        }

        const printedPageNum = Number(String(page.printed_page || '').trim());
        if (!Number.isFinite(printedPageNum) || printedPageNum <= 0) {
            pushQaIssue(issues, pdfPage, 'WARN', 'PRINTED_PAGE_MISMATCH', `Invalid printed page "${page.printed_page ?? ''}"`);
        } else {
            if (prevPrintedPage > 0 && printedPageNum !== prevPrintedPage + 1) {
                pushQaIssue(
                    issues,
                    pdfPage,
                    'WARN',
                    'PRINTED_PAGE_MISMATCH',
                    `Printed page jump ${prevPrintedPage} -> ${printedPageNum}`
                );
            }
            prevPrintedPage = printedPageNum;
        }

        const lessons = Array.isArray(page.lessons) ? page.lessons : [];
        const flatItems = Array.isArray(page.items) ? page.items : [];

        const normalizedGroups = lessons.length > 0
            ? lessons
            : flatItems.length > 0
                ? [{ lesson_no: null, lesson_xd: '', lesson_vi: '', lesson_en: '', items: flatItems }]
                : [];

        const misboundLang = normalizeText(page.misbound_language || '');
        if (misboundLang) {
            let misboundLessonNo = null;
            let misboundTitleOrig = '';
            let misboundTitleVi = '';
            let misboundTitleEn = '';
            for (const group of normalizedGroups) {
                if (group.lesson_no !== null && group.lesson_no !== undefined && String(group.lesson_no).trim() !== '') {
                    const parsedNum = Number(group.lesson_no);
                    misboundLessonNo = Number.isFinite(parsedNum) ? parsedNum : misboundLessonNo;
                    misboundTitleOrig = normalizeXoDang(group.lesson_xd || '', true);
                    misboundTitleVi = normalizeText(group.lesson_vi || '');
                    misboundTitleEn = normalizeText(group.lesson_en || '');
                }
                const items = Array.isArray(group.items) ? group.items : [];
                for (const item of items) {
                    const srcText = normalizeXoDang(item.sedang || '', true);
                    const vi = normalizeText(item.viet || '');
                    const en = normalizeText(item.english || '');
                    misboundRows.push({
                        STT: misboundRows.length + 1,
                        Trang_PDF: pdfPage,
                        Trang_Sach: Number.isFinite(printedPageNum) ? printedPageNum : String(page.printed_page || ''),
                        'Ngôn ngữ gốc': misboundLang,
                        So_Bai_Goc: misboundLessonNo ?? '',
                        'Tiêu đề gốc': misboundTitleOrig,
                        'Tiêu đề Việt': misboundTitleVi,
                        'Tiêu đề Anh': misboundTitleEn,
                        Muc_so: normalizeText(item.item_no || ''),
                        'Câu gốc (Bị đóng nhầm)': srcText,
                        'Tiếng Việt': vi,
                        'Tiếng Anh': en,
                        'Ghi chú': `Trang PDF ${pdfPage} (in ${Number.isFinite(printedPageNum) ? printedPageNum : (page.printed_page || '')}) trong bản gốc bị đóng nhầm từ sách Tiếng ${misboundLang}`
                    });
                }
            }
            pushQaIssue(
                issues,
                pdfPage,
                'WARN',
                'SOURCE_MISBOUND_PAGE',
                `PDF page ${pdfPage} (printed ${Number.isFinite(printedPageNum) ? printedPageNum : (page.printed_page || '')}) is misbound from ${misboundLang} booklet; separated cleanly`
            );
            hadMisboundSinceLastLesson = true;
            continue;
        }

        for (const group of normalizedGroups) {
            if (group.lesson_no !== null && group.lesson_no !== undefined && String(group.lesson_no).trim() !== '') {
                const nextLessonNum = Number(group.lesson_no);
                if (currentLessonNo !== null && Number.isFinite(nextLessonNum) && nextLessonNum !== currentLessonNo + 1) {
                    if (hadMisboundSinceLastLesson && nextLessonNum > currentLessonNo + 1) {
                        pushQaIssue(
                            issues,
                            pdfPage,
                            'WARN',
                            'SOURCE_LESSON_GAP',
                            `Khuyết bài ${currentLessonNo + 1}–${nextLessonNum - 1} tiếng Xơ Đăng do trang PDF trước đó bị đóng nhầm sách ngoại lai (nhảy bài ${currentLessonNo} -> ${nextLessonNum})`
                        );
                    } else {
                        pushQaIssue(
                            issues,
                            pdfPage,
                            'ERROR',
                            'LESSON_SEQUENCE_GAP',
                            `Lesson jump ${currentLessonNo} -> ${nextLessonNum}`
                        );
                    }
                }
                hadMisboundSinceLastLesson = false;
                currentLessonNo = Number.isFinite(nextLessonNum) ? nextLessonNum : currentLessonNo;
                currentLessonXd = normalizeXoDang(group.lesson_xd || '', true);
                currentLessonVi = normalizeText(group.lesson_vi || '');
                currentLessonEn = normalizeText(group.lesson_en || '');
            }

            const items = Array.isArray(group.items) ? group.items : [];
            for (const item of items) {
                const xd = normalizeXoDang(item.sedang || '', true);
                const vi = normalizeText(item.viet || '');
                const en = normalizeText(item.english || '');

                for (const [label, val] of [['sedang', xd], ['viet', vi], ['english', en]]) {
                    const bad = findDisallowedChars(val);
                    if (bad.length > 0) {
                        pushQaIssue(issues, pdfPage, 'WARN', 'ILLEGAL_CHAR', `${label}: ${bad.join(', ')}`);
                    }
                    if (!hasBalancedBrackets(val)) {
                        pushQaIssue(issues, pdfPage, 'WARN', 'UNBALANCED_BRACKETS', `${label}: ${val}`);
                    }
                }

                if (item.is_continuation_of_prev && lessonRows.length > 0) {
                    const prev = lessonRows[lessonRows.length - 1];
                    prev['Tiếng Xơ Đăng (Sedang)'] = appendPhrase(prev['Tiếng Xơ Đăng (Sedang)'], xd);
                    prev['Tiếng Việt'] = appendPhrase(prev['Tiếng Việt'], vi);
                    prev['Tiếng Anh'] = appendPhrase(prev['Tiếng Anh'], en);
                    prev['Ghi chú kiểm định'] = appendPhrase(
                        prev['Ghi chú kiểm định'],
                        `Nối dòng từ trang PDF ${pdfPage}`
                    );
                    continue;
                }

                const noteParts = [];
                if (!xd || !vi || !en) {
                    pushQaIssue(
                        issues,
                        pdfPage,
                        'ERROR',
                        'MISSING_TRILINGUAL_COLUMN',
                        `Lesson ${currentLessonNo ?? '?'} item ${item.item_no ?? '?'}: empty column`
                    );
                    noteParts.push('Thiếu cột ngôn ngữ');
                    highlightLessonRowIndices.add(lessonRows.length);
                }

                lessonRows.push({
                    STT: lessonRows.length + 1,
                    Trang_PDF: pdfPage,
                    Trang_Sach: Number.isFinite(printedPageNum) ? printedPageNum : String(page.printed_page || ''),
                    So_Bai: currentLessonNo ?? '',
                    Tieu_de_Xo_Dang: currentLessonXd,
                    Tieu_de_Viet: currentLessonVi,
                    Tieu_de_Anh: currentLessonEn,
                    Muc_so: normalizeText(item.item_no || ''),
                    'Tiếng Xơ Đăng (Sedang)': xd,
                    'Tiếng Việt': vi,
                    'Tiếng Anh': en,
                    'Ghi chú kiểm định': noteParts.join('; ')
                });
            }
        }
    }

    const daktoMap = new Map();
    const mergedDialectRows = [];
    for (const row of dialectRows) {
        const key = `${row.Tho_ngu_DakTo.toLowerCase()}|${row.Tho_ngu_Tou_mo_rong.toLowerCase()}`;
        const existing = daktoMap.get(key);
        if (!existing) {
            const merged = {
                STT: mergedDialectRows.length + 1,
                'Thổ ngữ DakTo': row.Tho_ngu_DakTo,
                'Thổ ngữ Tou-mo-rong': row.Tho_ngu_Tou_mo_rong,
                'Tiếng Việt': row.Tieng_Viet,
                'Tiếng Anh': row.Tieng_Anh,
                'Quy luật biến âm': row.Quy_luat_bien_am
            };
            daktoMap.set(key, merged);
            mergedDialectRows.push(merged);
        } else {
            if (!existing['Tiếng Việt'] && row.Tieng_Viet) existing['Tiếng Việt'] = row.Tieng_Viet;
            if (!existing['Tiếng Anh'] && row.Tieng_Anh) existing['Tiếng Anh'] = row.Tieng_Anh;
        }
    }

    const formattedFrontRows = frontMatterRows.map((row, idx) => ({
        STT: idx + 1,
        Trang_PDF: row.Trang_PDF,
        'Phần': row.Phan,
        'Tiêu đề': row.Tieu_de,
        'Nội dung': row.Noi_dung
    }));

    const errorCount = issues.filter((i) => i.severity === 'ERROR').length;
    const warnCount = issues.filter((i) => i.severity === 'WARN').length;

    const qaSummaryRows = [
        { Hạng_mục: 'Tổng số trang PDF đã xử lý', Giá_trị: String(pages.length), Ghi_chú: `Kỳ vọng ${expectedTotalPages} trang` },
        { Hạng_mục: 'Tổng số bài học (Lessons)', Giá_trị: String(currentLessonNo ?? 0), Ghi_chú: 'Các bài học từ phần nội dung chính' },
        { Hạng_mục: 'Tổng số câu/mục hội thoại', Giá_trị: String(lessonRows.length), Ghi_chú: 'Sau khi ghép nối câu vắt trang (thuần Xơ Đăng)' },
        { Hạng_mục: 'Bảng đối chiếu thổ ngữ (DakTo / Tou-mo-rong)', Giá_trị: String(mergedDialectRows.length), Ghi_chú: 'Hợp nhất phần tiếng Việt và tiếng Anh' },
        ...(misboundRows.length > 0 ? [{ Hạng_mục: 'Số câu tách từ trang đóng nhầm', Giá_trị: String(misboundRows.length), Ghi_chú: 'Tách riêng sang sheet Trang_Dong_Nham_Tieng_Jeh để bảo toàn dữ liệu Xơ Đăng thuần' }] : []),
        { Hạng_mục: 'Số lỗi mức ERROR', Giá_trị: String(errorCount), Ghi_chú: errorCount === 0 ? 'Đạt chuẩn 0 ERROR' : 'Cần rà soát lại' },
        { Hạng_mục: 'Số cảnh báo mức WARN', Giá_trị: String(warnCount), Ghi_chú: 'Các mục cần lưu ý kiểm tra' }
    ];

    const qaIssueRows = issues.map((issue, idx) => ({
        STT: idx + 1,
        Trang_PDF: issue.pdf_page,
        Muc_do: issue.severity,
        Ma_loi: issue.code,
        Chi_tiet: issue.detail
    }));

    const sheets = [
        {
            name: 'Bai_Hoc_Hoi_Thoai',
            headers: [
                'STT', 'Trang_PDF', 'Trang_Sach', 'So_Bai', 'Tieu_de_Xo_Dang',
                'Tieu_de_Viet', 'Tieu_de_Anh', 'Muc_so',
                'Tiếng Xơ Đăng (Sedang)', 'Tiếng Việt', 'Tiếng Anh', 'Ghi chú kiểm định'
            ],
            rows: lessonRows,
            highlightRows: highlightLessonRowIndices,
            integerCols: new Set(['STT', 'Trang_PDF', 'Trang_Sach', 'So_Bai'])
        },
        {
            name: 'Doi_Chieu_Tho_Ngu',
            headers: ['STT', 'Thổ ngữ DakTo', 'Thổ ngữ Tou-mo-rong', 'Tiếng Việt', 'Tiếng Anh', 'Quy luật biến âm'],
            rows: mergedDialectRows,
            integerCols: new Set(['STT'])
        },
        {
            name: 'Mo_Dau_Va_Tham_Khao',
            headers: ['STT', 'Trang_PDF', 'Phần', 'Tiêu đề', 'Nội dung'],
            rows: formattedFrontRows,
            integerCols: new Set(['STT', 'Trang_PDF'])
        },
        ...(misboundRows.length > 0 ? [{
            name: 'Trang_Dong_Nham_Tieng_Jeh',
            headers: [
                'STT', 'Trang_PDF', 'Trang_Sach', 'Ngôn ngữ gốc', 'So_Bai_Goc',
                'Tiêu đề gốc', 'Tiêu đề Việt', 'Tiêu đề Anh', 'Muc_so',
                'Câu gốc (Bị đóng nhầm)', 'Tiếng Việt', 'Tiếng Anh', 'Ghi chú'
            ],
            rows: misboundRows,
            integerCols: new Set(['STT', 'Trang_PDF', 'Trang_Sach', 'So_Bai_Goc'])
        }] : []),
        {
            name: 'Bao_Cao_Kiem_Dinh',
            headers: ['Hạng_mục', 'Giá_trị', 'Ghi_chú'],
            rows: qaSummaryRows,
            integerCols: new Set()
        }
    ];

    if (qaIssueRows.length > 0) {
        sheets.push({
            name: 'Chi_Tiet_Canh_Bao',
            headers: ['STT', 'Trang_PDF', 'Muc_do', 'Ma_loi', 'Chi_tiet'],
            rows: qaIssueRows,
            integerCols: new Set(['STT', 'Trang_PDF'])
        });
    }

    return {
        sheets,
        qaReport: {
            book: 'bai-hoc-tieng-se-dang-1976',
            totalPagesLoaded: pages.length,
            expectedTotalPages,
            lessonCount: currentLessonNo ?? 0,
            lessonRowCount: lessonRows.length,
            dialectRowCount: mergedDialectRows.length,
            frontMatterCount: formattedFrontRows.length,
            errorCount,
            warnCount,
            flaggedPages: Array.from(new Set(issues.map((i) => i.pdf_page))).sort((a, b) => a - b),
            issues
        }
    };
}

export function processSedangBook(batchDir, overridesPath, existingCsvPath, options = {}) {
    const pages = loadBatchPages(batchDir, overridesPath);
    loadExistingCsvHeadwords(existingCsvPath);
    return stitchSedangPages(pages, options);
}

function joinExamplePair(vi, xd) {
    if (vi && xd) return `${vi}: ${xd}`;
    return vi || xd;
}

export function stitchVietXoDangPages(pages, options = {}) {
    const maxPage = options.maxPage ?? 602;
    const dictStartPage = options.dictStartPage ?? 14;
    const dictEndPage = Math.min(options.dictEndPage ?? 600, maxPage);
    const existingCsvHeadwords = options.existingCsvHeadwords ?? new Set();
    const issues = [];
    const pageByNum = new Map(pages.map((p) => [p.pdf_page, p]));

    for (let p = 1; p <= maxPage; p += 1) {
        if (p === 2) continue;
        if (!pageByNum.has(p)) {
            pushQaIssue(issues, p, 'ERROR', 'MISSING_PAGE', `Missing page ${p}`);
        }
    }

    const frontBackRows = [];
    const rawEntries = [];
    let currentSectionLetter = '';

    for (const page of pages) {
        const pdfPage = page.pdf_page;
        if (pdfPage > maxPage) continue;

        if (Array.isArray(page.uncertain_spans) && page.uncertain_spans.length > 0) {
            pushQaIssue(
                issues,
                pdfPage,
                'WARN',
                'UNCERTAIN_SPAN',
                page.uncertain_spans.map((s) => (typeof s === 'string' ? s : JSON.stringify(s))).join('; ')
            );
        }

        if (pdfPage < dictStartPage || pdfPage > dictEndPage) {
            const sections = Array.isArray(page.sections) ? page.sections : [];
            for (const sec of sections) {
                frontBackRows.push({
                    STT: frontBackRows.length + 1,
                    Trang: pdfPage,
                    'Phần': normalizeText(sec.part || (pdfPage > dictEndPage ? 'Phụ lục xuất bản' : 'Lời mở đầu')),
                    'Tiêu đề': normalizeText(sec.title || ''),
                    'Nội dung': normalizeXoDang(sec.content || '', false)
                });
            }
            continue;
        }

        const printedStr = String(page.printed_page || '').trim();
        if (printedStr && printedStr !== String(pdfPage)) {
            pushQaIssue(
                issues,
                pdfPage,
                'WARN',
                'PRINTED_PAGE_MISMATCH',
                `PDF page ${pdfPage} has printed page "${printedStr}"`
            );
        }

        const pageSecLetter = normalizeText(page.section_letter || '');
        if (pageSecLetter) {
            currentSectionLetter = pageSecLetter.toUpperCase();
        }

        const topCont = page.top_continuation;
        if (topCont && rawEntries.length > 0) {
            const prevEntry = rawEntries[rawEntries.length - 1];
            const prevSense = prevEntry.senses[prevEntry.senses.length - 1];
            const stitchNotes = [];

            if (topCont.append_to_last_example_xd && prevSense) {
                if (prevSense.examples.length === 0) {
                    prevSense.examples.push({ vi: '', xd: normalizeXoDang(topCont.append_to_last_example_xd) });
                } else {
                    const lastEx = prevSense.examples[prevSense.examples.length - 1];
                    lastEx.xd = appendPhrase(lastEx.xd, normalizeXoDang(topCont.append_to_last_example_xd));
                }
                stitchNotes.push(`Nối tiếp từ trang ${prevEntry.pdfPage} -> ${pdfPage}`);
            }

            if (topCont.append_to_last_example_vi && prevSense) {
                if (prevSense.examples.length === 0) {
                    prevSense.examples.push({ vi: normalizeText(topCont.append_to_last_example_vi), xd: '' });
                } else {
                    const lastEx = prevSense.examples[prevSense.examples.length - 1];
                    lastEx.vi = appendPhrase(lastEx.vi, normalizeText(topCont.append_to_last_example_vi));
                }
                stitchNotes.push(`Nối tiếp ví dụ Việt từ trang ${prevEntry.pdfPage} -> ${pdfPage}`);
            }

            if (topCont.append_to_last_xodang && prevSense) {
                prevSense.xodang = appendPhrase(prevSense.xodang, normalizeXoDang(topCont.append_to_last_xodang));
                stitchNotes.push(`Nối tiếp nghĩa Xơ Đăng từ trang ${prevEntry.pdfPage} -> ${pdfPage}`);
            }

            if (Array.isArray(topCont.extra_examples) && prevSense) {
                for (const ex of topCont.extra_examples) {
                    prevSense.examples.push({
                        vi: normalizeText(ex.vi || ''),
                        xd: normalizeXoDang(ex.xd || '')
                    });
                }
                if (topCont.extra_examples.length > 0) {
                    stitchNotes.push(`Thêm ví dụ vắt trang ${prevEntry.pdfPage} -> ${pdfPage}`);
                }
            }

            if (Array.isArray(topCont.extra_senses)) {
                for (const s of topCont.extra_senses) {
                    prevEntry.senses.push({
                        senseNo: normalizeText(s.sense_no || ''),
                        xodang: normalizeXoDang(s.xodang || ''),
                        examples: Array.isArray(s.examples)
                            ? s.examples.map((ex) => ({
                                vi: normalizeText(ex.vi || ''),
                                xd: normalizeXoDang(ex.xd || '')
                            }))
                            : [],
                        qaNotes: [`Nghĩa vắt trang ${prevEntry.pdfPage} -> ${pdfPage}`]
                    });
                }
            }

            if (prevSense && stitchNotes.length > 0) {
                prevSense.qaNotes.push(...stitchNotes);
            }
        }

        const pageEntries = Array.isArray(page.entries) ? page.entries : [];
        if (pageEntries.length < 4 && !page.has_illustration && !pageSecLetter) {
            pushQaIssue(
                issues,
                pdfPage,
                'WARN',
                'LOW_ENTRY_DENSITY',
                `Only ${pageEntries.length} entries extracted without illustration or section header`
            );
        }

        for (const entry of pageEntries) {
            if (!entry || typeof entry !== 'object') continue;
            const headword = normalizeText(entry.headword || '');
            const homonym = normalizeText(entry.homonym || '');
            const rawSenses = Array.isArray(entry.senses)
                ? entry.senses.filter((s) => s && typeof s === 'object')
                : [];
            const senses = rawSenses.length > 0
                ? rawSenses.map((s) => ({
                    senseNo: normalizeText(s.sense_no || ''),
                    xodang: normalizeXoDang(s.xodang || ''),
                    examples: Array.isArray(s.examples)
                        ? s.examples
                            .filter((ex) => ex && typeof ex === 'object')
                            .map((ex) => ({
                                vi: normalizeText(ex.vi || ''),
                                xd: normalizeXoDang(ex.xd || '')
                            }))
                        : [],
                    qaNotes: []
                }))
                : [{ senseNo: '', xodang: '', examples: [], qaNotes: [] }];

            rawEntries.push({
                pdfPage,
                sectionLetter: currentSectionLetter || (headword ? headword[0].toUpperCase() : ''),
                headword,
                homonym,
                senses
            });
        }
    }

    for (let i = 0; i < rawEntries.length; i += 1) {
        const curr = rawEntries[i];
        if (!curr.headword) {
            pushQaIssue(issues, curr.pdfPage, 'ERROR', 'EMPTY_HEADWORD', 'Empty headword');
            continue;
        }
        if (i > 0 && i + 1 < rawEntries.length) {
            const prev = rawEntries[i - 1];
            const next = rawEntries[i + 1];
            if (prev.headword && next.headword) {
                const prevToNext = compareVietnameseHeadwords(prev.headword, next.headword);
                const prevToCurr = compareVietnameseHeadwords(prev.headword, curr.headword);
                const currToNext = compareVietnameseHeadwords(curr.headword, next.headword);
                if (prevToNext <= 0 && (prevToCurr > 0 || currToNext > 0)) {
                    pushQaIssue(
                        issues,
                        curr.pdfPage,
                        'WARN',
                        'SORT_ANOMALY',
                        `"${curr.headword}" breaks Vietnamese order between "${prev.headword}" and "${next.headword}"`
                    );
                }
            }
        }
    }

    const seenKeys = new Set();
    const senseRows = [];
    const highlightSenseRowIndices = new Set();
    const headwordRows = [];
    const uniqueHeadwords = new Set();
    let matchedCsvHeadwords = 0;

    for (const entry of rawEntries) {
        if (entry.headword) {
            uniqueHeadwords.add(entry.headword.toLowerCase());
        }

        const combinedSenses = [];
        for (const sense of entry.senses) {
            const notes = [...sense.qaNotes];
            let hasRowIssue = false;

            if (!sense.xodang) {
                pushQaIssue(
                    issues,
                    entry.pdfPage,
                    'ERROR',
                    'EMPTY_XODANG',
                    `Headword "${entry.headword}" sense "${sense.senseNo}" missing Xơ Đăng translation`
                );
                notes.push('Thiếu nghĩa tiếng Xơ Đăng');
                hasRowIssue = true;
            }

            const viExamples = [];
            const xdExamples = [];
            for (const ex of sense.examples) {
                if ((ex.vi && !ex.xd) || (!ex.vi && ex.xd)) {
                    pushQaIssue(
                        issues,
                        entry.pdfPage,
                        'WARN',
                        'EXAMPLE_IMBALANCE',
                        `Headword "${entry.headword}": unbalanced example vi="${ex.vi}" xd="${ex.xd}"`
                    );
                    notes.push('Ví dụ Việt/Xơ Đăng không cân đối');
                    hasRowIssue = true;
                }
                if (ex.vi) viExamples.push(ex.vi);
                if (ex.xd) xdExamples.push(ex.xd);
            }

            for (const [label, val] of [
                ['headword', entry.headword],
                ['xodang', sense.xodang],
                ...viExamples.map((v) => ['example_vi', v]),
                ...xdExamples.map((x) => ['example_xd', x])
            ]) {
                const bad = findDisallowedChars(val);
                if (bad.length > 0) {
                    pushQaIssue(
                        issues,
                        entry.pdfPage,
                        'WARN',
                        'ILLEGAL_CHAR',
                        `Headword "${entry.headword}" ${label}: ${bad.join(', ')}`
                    );
                    notes.push(`Ký tự lạ (${label})`);
                    hasRowIssue = true;
                }
                if (!hasBalancedBrackets(val)) {
                    pushQaIssue(
                        issues,
                        entry.pdfPage,
                        'WARN',
                        'UNBALANCED_BRACKETS',
                        `Headword "${entry.headword}" ${label}: ${val}`
                    );
                    notes.push(`Ngoặc không khớp (${label})`);
                    hasRowIssue = true;
                }
            }

            const dupKey = `${entry.headword.toLowerCase()}|${entry.homonym}|${sense.senseNo}|${sense.xodang.toLowerCase()}`;
            if (seenKeys.has(dupKey)) {
                pushQaIssue(
                    issues,
                    entry.pdfPage,
                    'WARN',
                    'DUPLICATE_ENTRY',
                    `Duplicate entry "${entry.headword}" (${sense.senseNo || '-'}) -> "${sense.xodang}"`
                );
                notes.push('Mục từ trùng lặp');
            }
            seenKeys.add(dupKey);

            if (hasRowIssue) {
                highlightSenseRowIndices.add(senseRows.length);
            }

            const viExJoined = viExamples.join(' | ');
            const xdExJoined = xdExamples.join(' | ');
            const dedupedNotes = Array.from(new Set(notes)).join('; ');

            senseRows.push({
                STT: senseRows.length + 1,
                Trang: entry.pdfPage,
                'Vần': entry.sectionLetter,
                'Tiếng Việt': entry.headword,
                'Từ đồng âm': entry.homonym,
                'Nghĩa số': sense.senseNo,
                'Tiếng Xơ Đăng': sense.xodang,
                'Ví dụ Tiếng Việt': viExJoined,
                'Ví dụ Tiếng Xơ Đăng': xdExJoined,
                'Ghi chú kiểm định': dedupedNotes
            });

            const prefix = sense.senseNo ? `${sense.senseNo}) ` : '';
            const exSummary = sense.examples.map((ex) => joinExamplePair(ex.vi, ex.xd)).filter(Boolean).join(' ; ');
            combinedSenses.push(exSummary ? `${prefix}${sense.xodang} (${exSummary})` : `${prefix}${sense.xodang}`);
        }

        const matchedCsv = existingCsvHeadwords.has(entry.headword.toLowerCase());
        if (matchedCsv) {
            matchedCsvHeadwords += 1;
        }

        headwordRows.push({
            STT: headwordRows.length + 1,
            Trang: entry.pdfPage,
            'Vần': entry.sectionLetter,
            'Tiếng Việt': entry.headword,
            'Từ đồng âm': entry.homonym,
            'Số nghĩa': entry.senses.length,
            'Tổng hợp nghĩa & ví dụ': combinedSenses.join(' | '),
            'Khớp CSV hiện có': matchedCsv ? 'Có' : ''
        });
    }

    const errorCount = issues.filter((i) => i.severity === 'ERROR').length;
    const warnCount = issues.filter((i) => i.severity === 'WARN').length;

    const qaSummaryRows = [
        { Hạng_mục: 'Tổng số trang PDF đã xử lý', Giá_trị: String(pages.length), Ghi_chú: `Kỳ vọng ${maxPage - 1} trang có nội dung (trừ trang 2 trắng)` },
        { Hạng_mục: 'Tổng số mục từ (Headwords)', Giá_trị: String(headwordRows.length), Ghi_chú: `${uniqueHeadwords.size} mục từ duy nhất` },
        { Hạng_mục: 'Tổng số dòng nghĩa (Senses)', Giá_trị: String(senseRows.length), Ghi_chú: 'Mỗi nghĩa tương ứng một dòng chi tiết' },
        { Hạng_mục: 'Đối chiếu với CSV hiện có', Giá_trị: String(matchedCsvHeadwords), Ghi_chú: `Trên tổng ${existingCsvHeadwords.size} mục từ CSV` },
        { Hạng_mục: 'Số lỗi mức ERROR', Giá_trị: String(errorCount), Ghi_chú: errorCount === 0 ? 'Đạt chuẩn 0 ERROR' : 'Cần rà soát lại' },
        { Hạng_mục: 'Số cảnh báo mức WARN', Giá_trị: String(warnCount), Ghi_chú: 'Các mục cần lưu ý kiểm tra' }
    ];

    const qaIssueRows = issues.map((issue, idx) => ({
        STT: idx + 1,
        Trang: issue.pdf_page,
        Muc_do: issue.severity,
        Ma_loi: issue.code,
        Chi_tiet: issue.detail
    }));

    const sheets = [
        {
            name: 'Tu_Dien_Chi_Tiet',
            headers: [
                'STT', 'Trang', 'Vần', 'Tiếng Việt', 'Từ đồng âm',
                'Nghĩa số', 'Tiếng Xơ Đăng', 'Ví dụ Tiếng Việt',
                'Ví dụ Tiếng Xơ Đăng', 'Ghi chú kiểm định'
            ],
            rows: senseRows,
            highlightRows: highlightSenseRowIndices,
            integerCols: new Set(['STT', 'Trang'])
        },
        {
            name: 'Muc_Tu_Tong_Hop',
            headers: [
                'STT', 'Trang', 'Vần', 'Tiếng Việt', 'Từ đồng âm',
                'Số nghĩa', 'Tổng hợp nghĩa & ví dụ', 'Khớp CSV hiện có'
            ],
            rows: headwordRows,
            integerCols: new Set(['STT', 'Trang', 'Số nghĩa'])
        },
        {
            name: 'Mo_Dau_Va_Phu_Luc',
            headers: ['STT', 'Trang', 'Phần', 'Tiêu đề', 'Nội dung'],
            rows: frontBackRows,
            integerCols: new Set(['STT', 'Trang'])
        },
        {
            name: 'Bao_Cao_Kiem_Dinh',
            headers: ['Hạng_mục', 'Giá_trị', 'Ghi_chú'],
            rows: qaSummaryRows,
            integerCols: new Set()
        }
    ];

    if (qaIssueRows.length > 0) {
        sheets.push({
            name: 'Chi_Tiet_Canh_Bao',
            headers: ['STT', 'Trang', 'Muc_do', 'Ma_loi', 'Chi_tiet'],
            rows: qaIssueRows,
            integerCols: new Set(['STT', 'Trang'])
        });
    }

    return {
        sheets,
        qaReport: {
            book: 'tu-dien-viet-xo-dang-2008',
            totalPagesLoaded: pages.length,
            maxPage,
            headwordCount: headwordRows.length,
            uniqueHeadwordCount: uniqueHeadwords.size,
            senseRowCount: senseRows.length,
            frontBackCount: frontBackRows.length,
            matchedCsvHeadwords,
            errorCount,
            warnCount,
            flaggedPages: Array.from(new Set(issues.map((i) => i.pdf_page))).sort((a, b) => a - b),
            issues
        }
    };
}

export function processVietXoDangBook(batchDir, overridesPath, existingCsvPath, options = {}) {
    const pages = loadBatchPages(batchDir, overridesPath);
    const existingCsvHeadwords = loadExistingCsvHeadwords(existingCsvPath);
    return stitchVietXoDangPages(pages, { ...options, existingCsvHeadwords });
}
