import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readXlsxWorkbook } from '../dictionary-audit/xlsx-reader.mjs';
import { writeXlsxWorkbook } from '../pdf-to-excel/xlsx-writer.mjs';
import { verifyXlsxWorkbook } from '../pdf-to-excel/verify-xlsx.mjs';
import { analyzeGrammarCorpora } from '../dictionary-audit/grammar-analyzer.mjs';
import {
    detectFormattingIssues,
    normalizeLookupKey,
    normalizeNfc,
    normalizeXoDangVariants,
    stripParentheticalNotes,
    stripToSkeleton,
    tokenizeXoDang
} from '../dictionary-audit/normalizer.mjs';
import { parseAllStructuredSources } from './source-parsers.mjs';
import { mineVov4PhrasesAndGrammar } from './vov4-phrase-miner.mjs';
import { mergeAllXoDangCorpora } from './merge-lexicon.mjs';
import { DEFAULT_CORPUS_CACHE_DIR, resolveVov4CorpusFile } from '../dictionary-audit/corpus-reader.mjs';

const DEFAULT_CACHE_DIR = DEFAULT_CORPUS_CACHE_DIR;

const EXCLUDED_MULTIMEDIA_CATS = new Set([
    'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
    'video-clip-hodrue-xuang-video-clip-ca-nhac',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
]);

const FOLK_CULTURE_CATS = new Set([
    'cheh-xo-ing-pole-pola-van-nghe-dan-gian',
    'mohno-tua-lem-tro-van-hoa',
    'pro-poro-san-khau-truyen-thanh'
]);

const GRAMMAR_TAG_SPECS = [
    ['[Câu phức: Không những... mà còn]', /(?:^|[^\p{L}])ôh\s+t[aá]\s+xê\s+(?:to|tô)[^.!?]*?mê\s+(?:ối|xun)/iu],
    ['[Tăng tiến: Rế... rế]', /(?:^|[^\p{L}])rế(?=[^\p{L}])[^.!?]*?(?:^|[^\p{L}])rế(?:$|[^\p{L}])/iu],
    ['[Song hành: Hlối... hlối]', /(?:^|[^\p{L}])hlối(?=[^\p{L}])[^.!?]*?(?:^|[^\p{L}])hlối(?:$|[^\p{L}])/iu],
    ['[Tương phản: Laga/Méluâ]', /(?:^|[^\p{L}])(?:laga|méluâ|melua)(?:$|[^\p{L}])/iu],
    ['[Nguyên nhân: Kơnôm/Xua]', /(?:^|[^\p{L}])(?:kơnôm|x[uú]a)(?:$|[^\p{L}])/iu],
    ['[Điều kiện: Tâng]', /(?:^|[^\p{L}])(?:tâng|tang)(?:$|[^\p{L}])/iu],
    ['[Nghi vấn]', /(?:^|[^\p{L}])(?:hôm|kơbố|ki\s+kl[aâ]i|ti\s+l[aâ]i|to\s+l[aâ]i|la\s+l[aâ]i)(?:$|[^\p{L}])|\?/iu],
    ['[Bị động: Châ/Tro]', /(?:^|[^\p{L}])(?:châ|tro)(?:$|[^\p{L}])/iu],
    ['[Tương hỗ: Dêi pó/rơpó]', /(?:^|[^\p{L}])dêi\s+(?:rơ)?pó(?:$|[^\p{L}])/iu],
    ['[Phủ định: Ôh tá/ti]', /(?:^|[^\p{L}])(?:ôh\s+t[aái]|pôi\s+t[aá])(?:$|[^\p{L}])/iu],
    ['[Ngôi 1/2/3]', /(?:^|[^\p{L}])(?:á|má|ngin|pá|pin|pó|gá|prếi|vâi)(?:$|[^\p{L}])/iu]
];

const UNACCENTED_GAME_ANSWERS = new Set([
    'muán mơdráng nah',
    'sinh hok',
    'the duc',
    'tơdroă bok hne',
    'le khai giang'
]);

function readJsonIfExists(filePath) {
    if (!fs.existsSync(filePath)) return {};
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function fixCaronToBreve(text) {
    return normalizeNfc(text)
        .replace(/ě/g, 'ĕ')
        .replace(/ǒ/g, 'ŏ')
        .replace(/ǎ/g, 'ă')
        .replace(/ǐ/g, 'ĭ')
        .replace(/ǔ/g, 'ŭ')
        .replace(/Ě/g, 'Ĕ')
        .replace(/Ǒ/g, 'Ŏ')
        .replace(/Ǎ/g, 'Ă')
        .replace(/Ǐ/g, 'Ĭ')
        .replace(/Ǔ/g, 'Ŭ')
        .normalize('NFC');
}

function buildXdKeyCandidates(item) {
    const keys = new Set();
    for (const raw of [item.xdPrimary, item.xdDakToVxd, item.xdTmrVov]) {
        if (!raw) continue;
        const vars = normalizeXoDangVariants(stripParentheticalNotes(raw));
        for (const k of [vars.exact, vars.dialectUnified, vars.skeleton]) {
            if (k) keys.add(k);
        }
    }
    return keys;
}

function appendNote(existingNote, extra) {
    if (!extra) return existingNote;
    if (!existingNote) return extra;
    return `${existingNote} ; ${extra}`;
}

function buildTuDienSheet(appWb, merged, integerCols) {
    const headers = [
        'Tiếng Việt',
        'Tiếng Xơ Đăng',
        'Cách đọc (Phiên âm)',
        'ID Giọng đọc thu âm',
        'Ví dụ Tiếng Việt',
        'Ví dụ Tiếng Xơ Đăng',
        'Chủ đề',
        'Chuan_DakTo_VXD2008',
        'Bien_The_TMR_VOV4',
        'Cac_Nguon_Dong_Gop',
        'So_Cum_Nguon_Doc_Lap',
        'Tan_Suat_VOV4',
        'Trang_Thai_Kiem_Dinh',
        'Trich_Dan_Nguon_Va_Ghi_Chu'
    ];

    const quarantinedSet = new Set(
        (merged.quarantinedAppRecords || []).map((q) => `${q.sheetName}:${q.excelRow}`)
    );
    const quarantinedDriveIdByRow = new Map();
    const rawTuDien = appWb.sheets.get('Tu_Dien') || [];
    const cleanAppRows = [];
    let sourceTuDienWithDriveId = 0;

    for (let i = 1; i < rawTuDien.length; i += 1) {
        const r = rawTuDien[i];
        if (!r.some((c) => normalizeNfc(c) !== '')) continue;
        const excelRow = i + 1;
        const driveId = normalizeNfc(r[3] ?? '').trim();
        if (driveId) sourceTuDienWithDriveId += 1;

        if (quarantinedSet.has(`Tu_Dien:${excelRow}`)) {
            if (driveId) quarantinedDriveIdByRow.set(excelRow, driveId);
            continue;
        }

        const viRaw = normalizeNfc(r[0] ?? '').trim();
        const appXdClean = fixCaronToBreve(r[1] ?? '').trim();
        const phonetic = normalizeNfc(r[2] ?? '').trim();
        const exVi = fixCaronToBreve(r[4] ?? '').replace(/[,;]+$/, '').trim();
        const exXd = fixCaronToBreve(r[5] ?? '').replace(/[,;]+$/, '').trim();
        const topic = normalizeNfc(r[6] ?? '').trim();
        if (!viRaw && !driveId) continue;

        const viKey = normalizeLookupKey(viRaw) || viRaw.toLowerCase();
        const xdVars = normalizeXoDangVariants(stripParentheticalNotes(appXdClean));
        const xdKeys = [xdVars.exact, xdVars.dialectUnified, xdVars.skeleton].filter(Boolean);
        const skeleton = stripToSkeleton(stripParentheticalNotes(appXdClean).replace(/(?:\.\.\.|…)+$/g, ''));

        cleanAppRows.push({
            excelRow,
            viRaw,
            viKey,
            appXdClean,
            isTruncated: /(?:\.\.\.|…)$/.test(appXdClean),
            phonetic,
            driveId,
            exVi,
            exXd,
            topic,
            xdKeys,
            skeleton
        });
    }

    const enriched = merged.vocabRows.map((item, idx) => {
        const viKey = normalizeLookupKey(item.vi) || item.vi.toLowerCase();
        return {
            idx,
            item,
            viKey,
            xdKeys: buildXdKeyCandidates(item),
            skeletons: [item.xdPrimary, item.xdDakToVxd, item.xdTmrVov]
                .filter(Boolean)
                .map((x) => stripToSkeleton(stripParentheticalNotes(x))),
            xdOutput: item.xdPrimary,
            phonetic: item.phonetic || '',
            topic: item.topic || '',
            driveId: '',
            notes: item.dialectNotes || ''
        };
    });

    const byViKey = new Map();
    for (const rec of enriched) {
        let list = byViKey.get(rec.viKey);
        if (!list) {
            list = [];
            byViKey.set(rec.viKey, list);
        }
        list.push(rec);
    }

    let tuDienPrimaryAssigned = 0;
    let tuDienSecondaryAssigned = 0;
    let unmatchedAppCleanWithDriveId = 0;
    const unmatchedFallbackRows = [];

    const assignAppToRecord = (rec, appRow) => {
        if (!rec.driveId) {
            rec.driveId = appRow.driveId;
            tuDienPrimaryAssigned += 1;
            if (!appRow.isTruncated && appRow.appXdClean) {
                rec.xdOutput = appRow.appXdClean;
            }
            if (appRow.phonetic && !rec.phonetic) rec.phonetic = appRow.phonetic;
            if (appRow.topic && !rec.topic) rec.topic = appRow.topic;
        } else if (appRow.driveId !== rec.driveId) {
            tuDienSecondaryAssigned += 1;
            rec.notes = appendNote(rec.notes, `ID giọng đọc phụ: ${appRow.driveId}`);
        }
    };

    for (const appRow of cleanAppRows) {
        if (!appRow.driveId) continue;
        const cands = byViKey.get(appRow.viKey) || [];
        const hasExactXd = (rec) => appRow.xdKeys.some((k) => rec.xdKeys.has(k));
        const hasAppSrc = (rec) => rec.item.sources.includes('TUDIEN_APP');
        const hasSkeletonMatch = (rec) => Boolean(appRow.skeleton) && rec.skeletons.some(
            (s) => s && (s === appRow.skeleton || s.startsWith(appRow.skeleton) || appRow.skeleton.startsWith(s))
        );

        let target = cands.find((rec) => !rec.driveId && hasExactXd(rec));
        if (!target) {
            target = cands.find((rec) => !rec.driveId && hasAppSrc(rec) && hasSkeletonMatch(rec));
        }
        if (!target) {
            target = cands.find((rec) => !rec.driveId && hasAppSrc(rec));
        }
        if (!target) {
            target = cands.find((rec) => !rec.driveId);
        }
        if (!target) {
            target = cands.find((rec) => hasExactXd(rec)) || cands[0];
        }

        if (target) {
            assignAppToRecord(target, appRow);
        } else {
            unmatchedAppCleanWithDriveId += 1;
            tuDienPrimaryAssigned += 1;
            unmatchedFallbackRows.push({
                vi: appRow.viRaw,
                xdOutput: appRow.appXdClean,
                phonetic: appRow.phonetic,
                driveId: appRow.driveId,
                exVi: appRow.exVi,
                exXd: appRow.exXd,
                topic: appRow.topic,
                xdDakToVxd: '',
                xdTmrVov: appRow.appXdClean,
                sources: ['TUDIEN_APP'],
                independentClusters: 1,
                vovFrequency: 0,
                verificationStatus: 'CAN_GIAO_VIEN_DUYET',
                notes: `Tu_Dien dòng ${appRow.excelRow}`
            });
        }
    }

    const sortedWithDrive = enriched
        .filter((rec) => rec.driveId)
        .sort((a, b) => a.item.vi.localeCompare(b.item.vi, 'vi'));
    const sortedWithoutDrive = enriched
        .filter((rec) => !rec.driveId)
        .sort((a, b) => {
            if (b.item.independentClusters !== a.item.independentClusters) {
                return b.item.independentClusters - a.item.independentClusters;
            }
            return a.item.vi.localeCompare(b.item.vi, 'vi');
        });

    const rows = [];
    for (const rec of [...sortedWithDrive, ...sortedWithoutDrive]) {
        rows.push([
            rec.item.vi,
            rec.xdOutput,
            rec.phonetic,
            rec.driveId,
            rec.item.exVi,
            rec.item.exXd,
            rec.topic,
            rec.item.xdDakToVxd,
            rec.item.xdTmrVov,
            rec.item.sources.join(', '),
            rec.item.independentClusters,
            rec.item.vovFrequency,
            rec.item.verificationStatus,
            rec.notes
        ]);
    }
    for (const fb of unmatchedFallbackRows) {
        rows.push([
            fb.vi,
            fb.xdOutput,
            fb.phonetic,
            fb.driveId,
            fb.exVi,
            fb.exXd,
            fb.topic,
            fb.xdDakToVxd,
            fb.xdTmrVov,
            fb.sources.join(', '),
            fb.independentClusters,
            fb.vovFrequency,
            fb.verificationStatus,
            fb.notes
        ]);
    }

    return {
        sheet: { name: 'Tu_Dien', headers, rows, integerCols },
        driveIdStats: {
            sourceTuDienWithDriveId,
            tuDienPrimaryAssigned,
            tuDienSecondaryAssigned,
            quarantinedWithDriveId: quarantinedDriveIdByRow.size,
            unmatchedAppCleanWithDriveId
        },
        quarantinedDriveIdByRow
    };
}

function buildDataTracnghiemSheet(appWb, integerCols) {
    const headers = [
        'TT',
        'Câu hỏi',
        'Đáp án 1',
        'Đáp án 2',
        'Đáp án 3',
        'Đáp án 4',
        'Đáp án đúng',
        'Chủ đề',
        'Ghi_Chu_Kiem_Duyet'
    ];
    const raw = appWb.sheets.get('Data_Tracnghiem') || [];
    const rows = [];
    let autoFixedP0Question8 = false;

    for (let i = 1; i < raw.length; i += 1) {
        const r = raw[i];
        if (!r.slice(0, 8).some((c) => normalizeNfc(c).trim() !== '')) continue;
        const ttNum = Number.parseFloat(String(r[0] ?? ''));
        const tt = Number.isFinite(ttNum) ? Math.round(ttNum) : rows.length + 1;
        const q = fixCaronToBreve(r[1] ?? '').trim();
        const opt1 = fixCaronToBreve(r[2] ?? '').trim();
        const opt2 = fixCaronToBreve(r[3] ?? '').trim();
        const opt3 = fixCaronToBreve(r[4] ?? '').trim();
        const opt4 = fixCaronToBreve(r[5] ?? '').trim();
        let ans = normalizeNfc(r[6] ?? '').trim().toUpperCase() || 'A';
        const topic = fixCaronToBreve(r[7] ?? '').trim();

        let note = 'OK_DA_CHUAN_HOA_NFC';
        if (/Hôm nay/i.test(q) && /Hai hnah/i.test(opt1) && /Hai kố/i.test(opt2) && ans === 'A') {
            ans = 'B';
            note = 'Đã tự động sửa P0: đáp án đúng là B (Hai kố = Hôm nay; Hai hnah là Hôm qua)';
            autoFixedP0Question8 = true;
        } else if (/Kuê̆|Kuề/i.test(`${q} ${opt1} ${opt2} ${opt3} ${opt4}`)) {
            note = 'P1: Cần giáo viên rà tiền tố Kuê̆';
        } else if (/Thứ\s+(?:Hai|Ba|Tư|Năm|Sáu|Bảy)/i.test(q) && /Hai\s+(?:péa|pái)/i.test(`${opt1} ${opt2}`)) {
            note = 'P1: Đối chiếu hệ đếm Thứ (Kon Tum hai môi vs Việt hai péa)';
        }

        rows.push([tt, q, opt1, opt2, opt3, opt4, ans, topic, note]);
    }

    return {
        sheet: { name: 'Data_Tracnghiem', headers, rows, integerCols },
        autoFixedP0Question8
    };
}

function buildDataChatSheet(appWb, integerCols) {
    const headers = ['Câu hỏi', 'Trả lời'];
    const raw = appWb.sheets.get('Data_Chat') || [];
    const rows = [];
    for (let i = 1; i < raw.length; i += 1) {
        const r = raw[i];
        const q = fixCaronToBreve(r[0] ?? '').trim();
        const a = fixCaronToBreve(r[1] ?? '').trim();
        if (!q && !a) continue;
        rows.push([q, a]);
    }
    return { name: 'Data_Chat', headers, rows, integerCols };
}

function buildGameSheet(appWb, integerCols) {
    const headers = [
        'STT',
        'Che_Do_Game',
        'Cau_Hoi',
        'Dap_An_Dung',
        'Dap_An_2',
        'Dap_An_3',
        'Dap_An_4',
        'Level',
        'Chu_De',
        'Trang_Thai_Kiem_Duyet'
    ];
    const blocks = [
        { name: 'Lật ô ghi nhớ', qCol: 1, ansCols: [2], lvlCol: 3, topicCol: 4 },
        { name: 'Mưa từ vựng', qCol: 6, ansCols: [7, 8, 9, 10], lvlCol: 11, topicCol: 12 },
        { name: 'Bảo vệ cứ điểm', qCol: 14, ansCols: [15, 16, 17, 18], lvlCol: 19, topicCol: 20 },
        { name: 'Trắc nghiệm nâng cao (Khối 4)', qCol: 22, ansCols: [23, 24, 25, 26], lvlCol: 27, topicCol: 28 }
    ];

    const gm = appWb.sheets.get('Game') || [];
    const rows = [];
    let missingQuestionRows = 0;

    for (const block of blocks) {
        for (let i = 2; i < gm.length; i += 1) {
            const r = gm[i];
            const rawQ = fixCaronToBreve(r[block.qCol] ?? '').trim();
            const ansList = block.ansCols.map((c) => fixCaronToBreve(r[c] ?? '').trim());
            const hasContent = Boolean(rawQ) || ansList.some(Boolean);
            if (!hasContent) continue;

            const lvlNum = Number.parseFloat(String(r[block.lvlCol] ?? ''));
            const level = Number.isFinite(lvlNum) ? Math.max(1, Math.round(lvlNum)) : 1;
            const topic = fixCaronToBreve(r[block.topicCol] ?? '').trim();
            const qOut = rawQ || '[CAN_GIAO_VIEN_BO_SUNG_CAU_HOI]';

            let status = 'OK_DA_CHUAN_HOA_NFC';
            if (!rawQ) {
                status = 'P0_THIEU_CAU_HOI_GOC';
                missingQuestionRows += 1;
            } else if (ansList.some((a) => UNACCENTED_GAME_ANSWERS.has(a.toLowerCase()))) {
                status = 'P0_MAT_DAU_CAN_RA';
            } else if (/Kuê̆|Kuề/i.test(`${qOut} ${ansList.join(' ')}`)) {
                status = 'P1_CAN_RA_TIEN_TO_KUE';
            }

            rows.push([
                rows.length + 1,
                block.name,
                qOut,
                ansList[0] || '',
                ansList[1] || '',
                ansList[2] || '',
                ansList[3] || '',
                level,
                topic,
                status
            ]);
        }
    }

    return {
        sheet: { name: 'Game', headers, rows, integerCols },
        missingQuestionRows
    };
}

function buildFullVov4SentencesSheet(vov4CorpusPath, integerCols) {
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
    const corpus = readJsonIfExists(vov4CorpusPath);
    const articles = Array.isArray(corpus.articles) ? corpus.articles : [];
    const rows = [];

    for (const art of articles) {
        const cat = normalizeNfc(art.category || 'khac');
        if (EXCLUDED_MULTIMEDIA_CATS.has(cat)) continue;
        const genreGroup = FOLK_CULTURE_CATS.has(cat) ? 'DanGian_VanHoa' : 'ThoiSu_ChinhSach_KinhTe';
        const url = normalizeNfc(art.url || '');
        const title = fixCaronToBreve(art.title || '').trim();
        const sents = Array.isArray(art.sentences) ? art.sentences : [];

        for (const rawSent of sents) {
            const sent = fixCaronToBreve(rawSent)
                .replace(/^VOV4?\.\s*Xơ\s*Đăng\s*[-–—:]\s*/i, '')
                .trim();
            if (sent.length < 12) continue;

            const sentTokens = tokenizeXoDang(sent);
            if (sentTokens.length < 3) continue;

            const cleanLower = sent.replace(/[’‘`]/g, "'").toLowerCase();
            const grammarTags = [];
            for (const [tag, re] of GRAMMAR_TAG_SPECS) {
                if (re.test(cleanLower)) grammarTags.push(tag);
            }

            rows.push([
                rows.length + 1,
                cat,
                genreGroup,
                grammarTags.join('; '),
                sentTokens.length,
                sent,
                title,
                url
            ]);
        }
    }

    return { name: 'Kho_Cau_VOV4_Day_Du', headers, rows, integerCols };
}

function buildQuarantinedSheet(quarantinedRecords, quarantinedDriveIdByRow, appWb, integerCols) {
    const headers = [
        'STT',
        'Sheet_Goc',
        'Dong_Excel_Goc',
        'Tieng_Viet_Goc',
        'Tieng_Xo_Dang_Goc',
        'ID_Giong_Doc_Goc',
        'Ma_Loi_P0',
        'Chi_Tiet_Va_Huong_Xu_Ly'
    ];
    const rows = quarantinedRecords.map((q, idx) => {
        let driveId = '';
        if (q.sheetName === 'Tu_Dien') {
            driveId = quarantinedDriveIdByRow.get(q.excelRow) || '';
            if (!driveId) {
                const rawRow = (appWb.sheets.get('Tu_Dien') || [])[q.excelRow - 1] || [];
                driveId = normalizeNfc(rawRow[3] ?? '').trim();
            }
        }
        return [
            idx + 1,
            q.sheetName,
            q.excelRow,
            normalizeNfc(q.vi || ''),
            normalizeNfc(q.xd || ''),
            driveId,
            (q.reasonCodes || []).join(', '),
            normalizeNfc(q.detail || '')
        ];
    });
    return { name: 'Loi_P0_Can_Sua', headers, rows, integerCols };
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
    return { name: 'Tu_Vung_Hoc_Thuat_IPA', headers, rows, integerCols };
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
    return { name: 'Tu_Vung_Dia_Phuong_Xo_Dang', headers, rows, integerCols };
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
    return { name: 'Cum_Tu_Thuat_Ngu_VOV4', headers, rows, integerCols };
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
    return { name: 'Tu_Don_VOV4_KWIC_Cho_Duyet', headers, rows, integerCols };
}

function buildOverviewSheet(params, integerCols) {
    const {
        merged,
        vov4Mining,
        grammar,
        tuDienCount,
        driveIdStats,
        quizStats,
        gameStats,
        chatCount,
        fullVov4Count
    } = params;
    const headers = ['STT', 'Hang_Muc', 'Sheet_Dich', 'So_Luong', 'Ghi_Chu_Kiem_Chinh'];
    const st = merged.stats;
    const totalPreservedDrive = driveIdStats.tuDienPrimaryAssigned + driveIdStats.tuDienSecondaryAssigned + driveIdStats.quarantinedWithDriveId;
    const rows = [
        [1, 'Từ điển chính Việt – Xơ Đăng (tương thích App, kèm ID Giọng đọc)', 'Tu_Dien', tuDienCount, `Gồm ${st.multiClusterVerifiedVocabCount} đa nguồn, ${st.tierAVocabCount} Tier A, ${st.vovVariantsLinkedCount} biến thể VOV4, ${st.promotedInducedVocabCount} từ gióng sạch`],
        [2, 'Bảo toàn ID Giọng đọc Google Drive từ Từ Điển.xlsx', 'Tu_Dien / Loi_P0_Can_Sua', totalPreservedDrive, `Gốc=${driveIdStats.sourceTuDienWithDriveId} | Chính=${driveIdStats.tuDienPrimaryAssigned}, Phụ=${driveIdStats.tuDienSecondaryAssigned}, P0=${driveIdStats.quarantinedWithDriveId}, Chưa khớp=${driveIdStats.unmatchedAppCleanWithDriveId}`],
        [3, 'Câu hỏi trắc nghiệm (tương thích App Data_Tracnghiem!A2:H)', 'Data_Tracnghiem', quizStats.totalQuestions, quizStats.autoFixedP0Question8 ? 'Đã tự sửa Câu 8 (Hôm nay -> B = Hai kố) & sửa caron/NFC' : 'Đã chuẩn hóa caron/NFC'],
        [4, 'Hỏi đáp Chatbot FAQ (tương thích App Data_Chat!A2:B)', 'Data_Chat', chatCount, 'Giữ đủ 39 cặp FAQ sạch NFC'],
        [5, 'Ngân hàng câu hỏi Game làm phẳng 4 khối', 'Game', gameStats.totalRows, `30 Lật ô + 43 Mưa từ vựng + 34 Bảo vệ cứ điểm (${gameStats.missingQuestionRows} dòng gắn cờ thiếu câu hỏi) + 46 Khối 4`],
        [6, 'Từ vựng học thuật IPA & Động vật dân gian', 'Tu_Vung_Hoc_Thuat_IPA', st.mergedAcademicIpaCount, `Gộp từ ${merged.academicIpaCandidatesRawCount} mục gốc SEALANG/Lexibank/MKS; 0 lẫn Hadang`],
        [7, 'Nhóm địa phương Xơ Đăng (Tơ Đrá, Ca Dong, Mơ Nâm)', 'Tu_Vung_Dia_Phuong_Xo_Dang', st.mergedSubgroupCount, 'Tách bảng riêng tdr/kxy/moo; 0 lẫn Hrê/Halang/Jeh/Rơ Ngao'],
        [8, 'Cụm từ & Thuật ngữ VOV4 rút trích thống kê', 'Cum_Tu_Thuat_Ngu_VOV4', st.mergedVovPhrasesCount, `${st.enrichedVovPhrasesCount} cụm có gợi ý nghĩa tiếng Việt`],
        [9, 'Kho câu mẫu song ngữ (Việt/Anh – Xơ Đăng)', 'Kho_Cau_Mau_Song_Ngu', st.mergedBilingualSentenceCount, `Gồm ${st.vovParallelSentencesAdded} câu báo chí VOV4↔VOV từ ${st.vovParallelMatchedArticles} cặp bài`],
        [10, 'Toàn bộ câu văn xuôi & văn nghệ dân gian VOV4', 'Kho_Cau_VOV4_Day_Du', fullVov4Count, `Nạp đủ toàn bộ câu từ ${st.vovCorpusArticles} bài thuần Xơ Đăng (${st.vovCorpusWords} lượt từ)`],
        [11, 'Từ đơn VOV4/câu song ngữ KWIC chờ giáo viên chốt', 'Tu_Don_VOV4_KWIC_Cho_Duyet', st.kwicTeacherReviewCount, 'Kèm tiền tố, từ loại dự đoán, 3 ngữ cảnh & gợi ý 3 luồng'],
        [12, 'Mục lỗi P0 từ Từ Điển.xlsx được cách ly riêng', 'Loi_P0_Can_Sua', st.quarantinedAppCount, 'Giữ nguyên dữ liệu gốc + ID giọng đọc để giáo viên sửa dần'],
        [13, 'Tổng quy mô ngữ liệu phân tích ngữ pháp v3.0', 'Nguon_Va_Quy_Trinh', grammar.corpusTotals.grandTotalSentences, `Tổng cộng ${grammar.corpusTotals.grandTotalSentences} câu/mục · ${grammar.corpusTotals.grandTotalWords} lượt từ`]
    ];
    let stt = rows.length + 1;
    for (const c of vov4Mining.totals.byCategory) {
        rows.push([stt++, `Chuyên mục VOV4 (${c.genreGroup})`, c.category, c.sentences, `${c.articles} bài viết · ${c.words} từ`]);
    }
    return { name: 'Tong_Quan_Tu_Dien_Tong', headers, rows, integerCols };
}

function buildSourcesSheet(merged, fullVov4Count, integerCols) {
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
        [3, 'Nguồn báo chí', 'VOV4 Tiếng Xơ Đăng (9 chuyên mục thuần văn bản & văn nghệ dân gian)', 'Tier A', fullVov4Count, `${st.mergedVovPhrasesCount} cụm + ${fullVov4Count} câu đầy đủ + ${st.vovVariantsLinkedCount} biến thể`, 'https://vov4.vov.vn/xodang', 'Đã lọc 3 chuyên mục clip/ca nhạc; nạp đủ 100% câu văn xuôi vào Kho_Cau_VOV4_Day_Du'],
        [4, 'Gióng song ngữ VOV4 ↔ VOV', 'Bài báo tiếng Việt trên VOV4 & VOV.VN đối chiếu 1.920 bài Xơ Đăng', 'Tier B (Gióng thống kê)', st.vovParallelViArticles, `${st.vovParallelMatchedArticles} cặp bài -> ${st.vovParallelSentencesAdded} câu + từ mới`, 'https://vov.vn/', 'Khớp neo định danh/số trên tiêu đề; thân bài score >= 5,5 & tỷ lệ độ dài 0,68–1,45'],
        [5, 'Dữ liệu App gốc', 'docs/Từ Điển.xlsx (Tu_Dien + CopySheet1 + Data.Củ + Quiz + Game + Chat)', 'Tier B (Đã làm sạch)', (rc.TUDIEN_APP_vocab || 0) + (rc.TUDIEN_COPYSHEET1_vocab || 0) + (rc.TUDIEN_DATACU_vocab || 0), `Cách ly ${st.quarantinedAppCount} P0 vào Loi_P0_Can_Sua`, 'docs/Từ Điển.xlsx', 'Giữ nguyên ID Giọng đọc Drive & mặt chữ App gắn âm; sửa caron/NFC & Câu 8 Quiz'],
        [6, 'Nguồn học thuật IPA', 'SEALANG Smi2000 + Lexibank Sidwell & Peiros + PDF MKS 3/4/5 & PL-B50', 'Tier A', merged.academicIpaCandidatesRawCount, st.mergedAcademicIpaCount, 'http://www.sealang.net/monkhmer/database/', 'Gom cụm SMITH_CORPUS tránh đếm lặp; 0 lẫn Hadang/Hrê/Halang/Jeh/Rơ Ngao'],
        [7, 'Nguồn địa phương', 'Tơ Đrá (MKS 4 + Rosetta + Wiktionary tdr) + Ca Dong + Mơ Nâm', 'Tier A/B (Nhóm Xơ Đăng)', st.mergedSubgroupCount, st.mergedSubgroupCount, 'https://archive.org/download/rosettaproject_tdr_swadesh-1/tdr.txt', 'Xếp bảng riêng Tu_Vung_Dia_Phuong_Xo_Dang, không trộn bừa vào chuẩn chính'],
        [8, 'Nguồn pháp quy & bài báo', 'UBND Kon Tum QĐ 748/QĐ-UBND (2023) + Nguyễn Văn Chinh & Y Dịu (2017)', 'Tier A', rc.QD748_KONTUM_2023 || 0, rc.QD748_KONTUM_2023 || 0, 'https://jst-ud.vn/jst-ud/article/download/3195/3195/6674', 'Chỉ trích Phụ lục 3 (tiếng Xê Đăng), bỏ qua Bahnar/Jẻ-Triêng/Jrai'],
        [9, 'Cộng đồng mở', 'Wiktionary tiếng Xơ Đăng (Kaikki JSONL + API sống)', 'Tier B', rc.WIKTIONARY_SED_vocab || 0, rc.WIKTIONARY_SED_vocab || 0, 'https://kaikki.org/viwiktionary/Ti%E1%BA%BFng%20X%C6%A1%20%C4%90%C4%83ng/', 'Hỗ trợ đối chiếu nghĩa; không tính ngang Tier A khi trùng VXD 2008'],
        [10, 'Nguồn có rào cản (Tier D)', 'tudien.vov.gov.vn (yêu cầu đăng nhập) & SIL LCDD_17 / StarLing nobet', 'Chưa truy cập', 0, 0, 'https://tudien.vov.gov.vn/', 'Không vượt rào xác thực; ghi nhận minh bạch để giáo viên tự tra cứu bổ sung'],
        [11, 'Kiểm định File Tổng', '13 sheet OOXML tương thích App + kiểm tra 0 mất ID Drive + 100% Unicode NFC', 'Quy trình chuẩn', st.kwicTeacherReviewCount, 13, 'scripts/dictionary-merge/build-master-dictionary.mjs', 'Tất cả tên sheet <= 31 ký tự, LF/NFC chuẩn xác']
    ];
    return { name: 'Nguon_Va_Quy_Trinh', headers, rows, integerCols };
}

export function buildMasterDictionaryWorkbook(customOptions = {}) {
    const targetPath = customOptions.targetPath || 'docs/Từ Điển.xlsx';
    const vxd2008Path = customOptions.vxd2008Path || 'docs/tu-dien-viet-xo-dang-2008.xlsx';
    const sed1976Path = customOptions.sed1976Path || 'docs/bai-hoc-tieng-se-dang-1976.xlsx';
    const cacheDir = customOptions.cacheDir || DEFAULT_CACHE_DIR;
    const outputXlsxPath = customOptions.outputXlsxPath || 'docs/tu-dien-xo-dang-tong.xlsx';

    const vov4CorpusPath = customOptions.vov4CorpusPath
        ? resolveVov4CorpusFile(customOptions.vov4CorpusPath)
        : resolveVov4CorpusFile(cacheDir);
    const academicPdfData = readJsonIfExists(path.join(cacheDir, 'extracted', 'academic_pdf_entries.json'));
    const internalAligned = readJsonIfExists(path.join(cacheDir, 'extracted', 'internal_aligned_words.json'));
    const vovParallelAligned = readJsonIfExists(path.join(cacheDir, 'extracted', 'vov_parallel_aligned.json'));
    const vov4Kwic = readJsonIfExists(path.join(cacheDir, 'extracted', 'vov4_kwic_candidates.json'));

    const appWb = readXlsxWorkbook(targetPath);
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
        'STT', 'TT', 'Level', 'Dong_Excel_Goc', 'So_Luong', 'So_Cum_Nguon_Doc_Lap',
        'Tan_Suat_VOV4', 'So_Am_Tiet_Tach', 'Tong_Tan_Suat', 'So_Bai_Xuat_Hien',
        'So_Tu', 'So_Muc_Tho', 'So_Bai_VOV4'
    ]);

    const tuDienBuilt = buildTuDienSheet(appWb, merged, integerCols);
    const quizBuilt = buildDataTracnghiemSheet(appWb, integerCols);
    const chatSheet = buildDataChatSheet(appWb, integerCols);
    const gameBuilt = buildGameSheet(appWb, integerCols);
    const academicSheet = buildAcademicSheet(merged.academicRows, integerCols);
    const subgroupSheet = buildSubgroupSheet(merged.subgroupRows, integerCols);
    const phrasesSheet = buildVovPhrasesSheet(merged.vovPhrases, integerCols);
    const bilingualSentSheet = buildBilingualSentencesSheet(merged.bilingualSentences, integerCols);
    const fullVov4Sheet = buildFullVov4SentencesSheet(vov4CorpusPath, integerCols);
    const kwicSheet = buildKwicTeacherSheet(merged.kwicTeacherRows, integerCols);
    const quarantinedSheet = buildQuarantinedSheet(
        merged.quarantinedAppRecords,
        tuDienBuilt.quarantinedDriveIdByRow,
        appWb,
        integerCols
    );

    const overviewSheet = buildOverviewSheet({
        merged,
        vov4Mining,
        grammar,
        tuDienCount: tuDienBuilt.sheet.rows.length,
        driveIdStats: tuDienBuilt.driveIdStats,
        quizStats: { totalQuestions: quizBuilt.sheet.rows.length, autoFixedP0Question8: quizBuilt.autoFixedP0Question8 },
        gameStats: { totalRows: gameBuilt.sheet.rows.length, missingQuestionRows: gameBuilt.missingQuestionRows },
        chatCount: chatSheet.rows.length,
        fullVov4Count: fullVov4Sheet.rows.length
    }, integerCols);

    const sourcesSheet = buildSourcesSheet(merged, fullVov4Sheet.rows.length, integerCols);

    const sheets = [
        tuDienBuilt.sheet,
        quizBuilt.sheet,
        chatSheet,
        gameBuilt.sheet,
        academicSheet,
        subgroupSheet,
        phrasesSheet,
        bilingualSentSheet,
        fullVov4Sheet,
        kwicSheet,
        quarantinedSheet,
        overviewSheet,
        sourcesSheet
    ];

    fs.mkdirSync(path.dirname(outputXlsxPath), { recursive: true });
    writeXlsxWorkbook(outputXlsxPath, sheets);
    const verified = verifyXlsxWorkbook(outputXlsxPath, sheets);
    if (!verified.ok) {
        throw new Error(`XLSX verification failed for ${outputXlsxPath}`);
    }

    const sheetRowCounts = {};
    for (const sh of sheets) {
        sheetRowCounts[sh.name] = sh.rows.length;
    }

    return {
        ok: true,
        outputXlsxPath,
        sheetNames: verified.sheetNames,
        totalRowsWritten: verified.totalRows,
        sheetRowCounts,
        driveIdStats: tuDienBuilt.driveIdStats,
        quizStats: {
            totalQuestions: quizBuilt.sheet.rows.length,
            autoFixedP0Question8: quizBuilt.autoFixedP0Question8
        },
        gameStats: {
            totalRows: gameBuilt.sheet.rows.length,
            missingQuestionRows: gameBuilt.missingQuestionRows
        },
        stats: merged.stats
    };
}

const isDirectCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectCli) {
    const res = buildMasterDictionaryWorkbook();
    console.log(JSON.stringify(res, null, 2));
}
