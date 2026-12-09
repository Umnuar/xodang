#!/usr/bin/env node
/**
 * Independent Provenance & Corpus Accuracy Verification Script
 * Recomputes 100% reproducible statistics directly from on-disk workbooks,
 * JSON datasets, and native audio assets in this repository.
 *
 * Usage:
 *   node scripts/verify-provenance-stats.mjs
 *   node scripts/verify-provenance-stats.mjs --json
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readXlsxWorkbook } from './dictionary-audit/xlsx-reader.mjs';
import { verifyExpandedCorpus } from './dictionary-audit/verify-expanded-corpus.mjs';

const CARON_RE = /[ěǒǎǐǔĚǑǍǏǓ]/g;
const BREVE_CHAR_RE = /[ăĕĭŏŭĂĔĬŎŬ]|(?:[ơưêôƠƯÊÔ]\u0306)/g;
const BOILERPLATE_RE = /(?:19A Lê Duẩn|chuongtrinhxodang|0262\.3853052|ngế chêh hlá)/i;

function pct(part, total) {
    if (!total) return '0.00%';
    return `${((part / total) * 100).toFixed(2)}%`;
}

function sha256File(filePath) {
    const buf = fs.readFileSync(filePath);
    return {
        bytes: buf.length,
        sha256: crypto.createHash('sha256').update(buf).digest('hex')
    };
}

function countNonEmptyRows(rows) {
    let n = 0;
    for (let i = 1; i < rows.length; i += 1) {
        if (rows[i].some((c) => String(c ?? '').trim() !== '')) n += 1;
    }
    return n;
}

function scanWorkbookIntegrity(filePath) {
    const wb = readXlsxWorkbook(filePath);
    const meta = sha256File(filePath);
    let totalCells = 0;
    let nonNfcCells = 0;
    let caronCells = 0;
    let caronChars = 0;
    let breveCells = 0;
    let boilerplateCells = 0;
    const sheets = [];

    for (const [name, rows] of wb.sheets) {
        const dataRows = countNonEmptyRows(rows);
        let sheetNonNfc = 0;
        let sheetCaronCells = 0;
        let sheetCaronChars = 0;
        let sheetBoilerplate = 0;

        for (let r = 0; r < rows.length; r += 1) {
            for (const cell of rows[r]) {
                const s = String(cell ?? '');
                if (!s) continue;
                totalCells += 1;
                if (s !== s.normalize('NFC')) {
                    nonNfcCells += 1;
                    sheetNonNfc += 1;
                }
                const carons = s.match(CARON_RE);
                if (carons) {
                    caronCells += 1;
                    caronChars += carons.length;
                    sheetCaronCells += 1;
                    sheetCaronChars += carons.length;
                }
                if (BREVE_CHAR_RE.test(s)) {
                    breveCells += 1;
                }
                BREVE_CHAR_RE.lastIndex = 0;
                if (BOILERPLATE_RE.test(s)) {
                    boilerplateCells += 1;
                    sheetBoilerplate += 1;
                }
            }
        }

        sheets.push({
            name,
            totalRows: rows.length,
            dataRows,
            nonNfcCells: sheetNonNfc,
            caronCells: sheetCaronCells,
            caronChars: sheetCaronChars,
            boilerplateCells: sheetBoilerplate
        });
    }

    return {
        filePath,
        bytes: meta.bytes,
        sha256: meta.sha256,
        sheetCount: sheets.length,
        totalDataRows: sheets.reduce((acc, s) => acc + s.dataRows, 0),
        totalCells,
        nonNfcCells,
        nfcComplianceRate: pct(totalCells - nonNfcCells, totalCells),
        caronCells,
        caronChars,
        breveCells,
        boilerplateCells,
        sheets,
        wb
    };
}

function normKey(s) {
    return String(s ?? '').normalize('NFC').trim().toLowerCase();
}

function extractCrossSourceSamples(workbooks, audioFileSet) {
    const vxdRows = (workbooks.vxd2008.wb.sheets.get('Tu_Dien_Chi_Tiet') || []).slice(1);
    const sedDialogues = (workbooks.sed1976.wb.sheets.get('Bai_Hoc_Hoi_Thoai') || []).slice(1);
    const sedDialects = (workbooks.sed1976.wb.sheets.get('Doi_Chieu_Tho_Ngu') || []).slice(1);
    const masterTd = (workbooks.master.wb.sheets.get('Tu_Dien') || []).slice(1);
    const masterIpa = (workbooks.master.wb.sheets.get('Tu_Vung_Hoc_Thuat_IPA') || []).slice(1);
    const masterVov = (workbooks.master.wb.sheets.get('Kho_Cau_VOV4_Day_Du') || []).slice(1);

    const vxdByViAll = new Map();
    for (const r of vxdRows) {
        const k = normKey(r[3]);
        if (!k) continue;
        if (!vxdByViAll.has(k)) vxdByViAll.set(k, []);
        vxdByViAll.get(k).push({
            page: String(r[1] ?? '').trim(),
            homonym: String(r[4] ?? '').trim(),
            sense: String(r[5] ?? '').trim(),
            vi: String(r[3] ?? '').trim(),
            xd: String(r[6] ?? '').trim(),
            exVi: String(r[7] ?? '').trim(),
            exXd: String(r[8] ?? '').trim()
        });
    }

    const sedDialectByVi = new Map();
    for (const r of sedDialects) {
        const k = normKey(r[3]);
        if (k) {
            sedDialectByVi.set(k, {
                dakTo: String(r[1] ?? '').trim(),
                tmr: String(r[2] ?? '').trim(),
                vi: String(r[3] ?? '').trim(),
                en: String(r[4] ?? '').trim()
            });
        }
    }

    const ipaRowsParsed = masterIpa.map((r) => ({
        xdOrIpa: String(r[1] ?? '').trim(),
        en: String(r[2] ?? '').trim(),
        vxdMatch: String(r[3] ?? '').trim(),
        source: String(r[6] ?? '').trim(),
        ref: String(r[7] ?? '').trim()
    }));

    const targetWords = [
        { vi: 'tay', vxdXdHint: 'kóng', ipaRefHint: 'Smi2000:C:114', sedSearch: 'kŏ' },
        { vi: 'nước', vxdXdHint: 'tea', ipaRefHint: 'Smi2000:C:2899', sedSearch: 'têa' },
        { vi: 'nhà', vxdXdHint: 'hngêi', ipaRefHint: 'Smi2000:C:1400', sedSearch: 'hngêi' },
        { vi: 'làng', vxdXdHint: 'pơlê', ipaRefHint: 'Smi2000:C:2851', sedSearch: 'pơ-lê' },
        { vi: 'người', vxdXdHint: 'mơngế', ipaRefHint: 'Smi2000:C:1912', sedSearch: 'mơngế' },
        { vi: 'ăn', vxdXdHint: 'ka', ipaRefHint: '23_eat', sedSearch: 'ka' },
        { vi: 'uống', vxdXdHint: 'ôu', ipaRefHint: 'Smi2000:C:865', sedSearch: 'ôu' },
        { vi: 'đi', vxdXdHint: 'lám', ipaRefHint: 'Smi2000:C:1194', sedSearch: 'lám' },
        { vi: 'một', vxdXdHint: 'môi', ipaRefHint: 'Smi2000:C:1834', sedSearch: 'môi' },
        { vi: 'bốn', vxdXdHint: 'pún', ipaRefHint: 'Smi2000:C:1139', sedSearch: 'pún' },
        { vi: 'năm', masterViHint: 'số năm', vxdXdHint: 'pơtám', ipaRefHint: 'Smi2000:C:1079', sedSearch: 'pơtám' },
        { vi: 'tên', vxdXdHint: 'inai', ipaRefHint: 'Smi2000:C:1761', sedSearch: 'inai' },
        { vi: 'thuốc', vxdXdHint: 'pơkéang', ipaRefHint: 'Smi2000:C:1697', sedSearch: 'pơkéang' },
        { vi: 'tiền', vxdXdHint: 'líên', ipaRefHint: 'Smi2000:C:1733', sedSearch: 'lián' },
        { vi: 'cây', vxdXdHint: 'lóang', ipaRefHint: 'Smi2000:C:2762', sedSearch: 'loă' },
        { vi: 'tốt', vxdXdHint: 'lém', ipaRefHint: 'Smi2000:C:1229', sedSearch: 'lém' },
        { vi: 'tối', vxdXdHint: 'rơmáng', ipaRefHint: 'Smi2000:C:1789', sedSearch: 'mă' }
    ];

    const samples = [];
    for (const t of targetWords) {
        const masterMatch = (t.masterViHint && masterTd.find((r) => normKey(r[0]).includes(t.masterViHint)))
            || masterTd.find((r) => normKey(r[0]) === t.vi && String(r[3] ?? '').trim() !== '')
            || masterTd.find((r) => normKey(r[0]) === t.vi);
        const vxdList = vxdByViAll.get(t.vi) || [];
        const vxd = vxdList.find((x) => normKey(x.xd).includes(normKey(t.vxdXdHint))) || vxdList[0] || null;
        const sedDial = sedDialectByVi.get(t.vi) || null;

        let sedLesson = null;
        for (const r of sedDialogues) {
            const xdText = normKey(r[8]);
            const viText = normKey(r[9]);
            if (xdText.includes(t.sedSearch) || viText.includes(t.vi)) {
                sedLesson = {
                    lesson: String(r[3] ?? '').trim(),
                    pdfPage: String(r[1] ?? '').trim(),
                    bookPage: String(r[2] ?? '').trim(),
                    xd: String(r[8] ?? '').trim(),
                    vi: String(r[9] ?? '').trim()
                };
                break;
            }
        }

        const ipa = ipaRowsParsed.find((x) => x.ref.includes(t.ipaRefHint)) || null;

        const vovToken = masterMatch
            ? (String(masterMatch[8] ?? '').trim() || String(masterMatch[1] ?? '').trim()).split(/[,;/]/)[0].trim().toLowerCase()
            : '';
        let vovSampleUrl = '';
        if (vovToken) {
            for (const r of masterVov) {
                const sent = String(r[5] ?? '').toLowerCase();
                if (sent.includes(vovToken)) {
                    vovSampleUrl = String(r[7] ?? '').trim();
                    break;
                }
            }
        }

        const audioId = masterMatch ? String(masterMatch[3] ?? '').trim() : '';
        samples.push({
            vi: masterMatch ? String(masterMatch[0]).trim() : t.vi,
            xdMerged: masterMatch ? String(masterMatch[1]).trim() : '',
            vxd2008: vxd ? `${vxd.xd} (tr. ${vxd.page})` : '—',
            sed1976: sedDial
                ? `DakTo: ${sedDial.dakTo} / TMR: ${sedDial.tmr} (Bảng đối chiếu)`
                : (sedLesson ? `Bài ${sedLesson.lesson} (tr. ${sedLesson.bookPage}/PDF ${sedLesson.pdfPage})` : '—'),
            sealangIpa: ipa ? `${ipa.xdOrIpa} "${ipa.en}" [${ipa.source}${ipa.ref ? ` ${ipa.ref}` : ''}]` : '—',
            vov4Variant: masterMatch ? (String(masterMatch[8] ?? '').trim() || '—') : '—',
            vov4Freq: masterMatch ? Number(masterMatch[11] || 0) : 0,
            vov4Url: vovSampleUrl,
            independentClusters: masterMatch ? Number(masterMatch[10] || 0) : 0,
            sources: masterMatch ? String(masterMatch[9] ?? '').trim() : '',
            status: masterMatch ? String(masterMatch[12] ?? '').trim() : '',
            audioId,
            audioOnDisk: audioId ? audioFileSet.has(audioId) : false
        });
    }

    return samples;
}

export function runProvenanceVerification() {
    const workbooks = {
        rawApp: scanWorkbookIntegrity('docs/Từ Điển.xlsx'),
        vxd2008: scanWorkbookIntegrity('docs/tu-dien-viet-xo-dang-2008.xlsx'),
        sed1976: scanWorkbookIntegrity('docs/bai-hoc-tieng-se-dang-1976.xlsx'),
        merged: scanWorkbookIntegrity('docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx'),
        master: scanWorkbookIntegrity('docs/tu-dien-xo-dang-tong.xlsx'),
        audit: scanWorkbookIntegrity('docs/kiem-duyet-tu-dien.xlsx')
    };

    // 1. Public JSON & audio assets
    const manifest = JSON.parse(fs.readFileSync('public/data/dict-manifest.json', 'utf8'));
    const words = JSON.parse(fs.readFileSync('public/data/words.json', 'utf8'));
    const phrases = JSON.parse(fs.readFileSync('public/data/phrases.json', 'utf8'));
    const quiz = JSON.parse(fs.readFileSync('public/data/quiz.json', 'utf8'));
    const chat = JSON.parse(fs.readFileSync('public/data/chat.json', 'utf8'));
    const overview = JSON.parse(fs.readFileSync('public/data/dashboard/overview.json', 'utf8'));
    const p0Qa = JSON.parse(fs.readFileSync('public/data/dashboard/p0-qa.json', 'utf8'));

    const AUDIO_EXTS = new Set(['.webm', '.mp3', '.ogg', '.wav', '.m4a']);
    const audioDirEntries = fs.readdirSync('public/audio');
    const audioFileSet = new Set();
    let audioTotalBytes = 0;
    let vocabWebmCount = 0;
    const audioExtCounts = {};
    for (const file of audioDirEntries) {
        const full = path.join('public/audio', file);
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        const ext = path.extname(file).toLowerCase();
        if (!AUDIO_EXTS.has(ext)) continue;
        audioTotalBytes += st.size;
        audioExtCounts[ext] = (audioExtCounts[ext] || 0) + 1;
        if (ext === '.webm') vocabWebmCount += 1;
        audioFileSet.add(file.slice(0, file.length - ext.length));
    }

    const audioPackIndex = JSON.parse(fs.readFileSync('public/audio-pack.index.json', 'utf8'));
    const audioPackBinMeta = sha256File('public/audio-pack.bin');

    const appEntries = [...words, ...phrases];
    const appWithAudioId = appEntries.filter((e) => String(e[3] ?? '').trim() !== '');
    const appAudioVerifiedOnDisk = appWithAudioId.filter((e) => audioFileSet.has(String(e[3]).trim()));

    // Check NFC & caron in public JSON
    let jsonNonNfc = 0;
    let jsonCaron = 0;
    for (const row of appEntries) {
        for (const field of row) {
            const s = String(field ?? '');
            if (s !== s.normalize('NFC')) jsonNonNfc += 1;
            if (CARON_RE.test(s)) jsonCaron += 1;
            CARON_RE.lastIndex = 0;
        }
    }

    // 2. Master Tu_Dien detailed provenance breakdown (9,203 rows)
    const masterTd = (workbooks.master.wb.sheets.get('Tu_Dien') || []).slice(1);
    const statusCounts = {};
    const clusterDist = {};
    const sourceTagCounts = {};
    let multiSourceCount = 0;
    let tierACount = 0;
    let vovFreqGe2Count = 0;
    let dakToFilledCount = 0;
    let tmrVovFilledCount = 0;
    let masterAudioIds = 0;
    let masterAudioOnDisk = 0;
    let masterAudioVerifiedMultiOrTierA = 0;
    let masterAudioNeedsReview = 0;
    let singleWordVi = 0;
    let phraseVi = 0;
    let singleWordXd = 0;
    let phraseXd = 0;

    for (const r of masterTd) {
        const vi = String(r[0] ?? '').trim();
        const xd = String(r[1] ?? '').trim();
        const audioId = String(r[3] ?? '').trim();
        const dakTo = String(r[7] ?? '').trim();
        const tmrVov = String(r[8] ?? '').trim();
        const sources = String(r[9] ?? '').trim();
        const clusters = Number(r[10] || 0);
        const vovFreq = Number(r[11] || 0);
        const status = String(r[12] ?? '').trim();

        if (!vi.includes(' ')) singleWordVi += 1; else phraseVi += 1;
        if (!xd.includes(' ')) singleWordXd += 1; else phraseXd += 1;

        statusCounts[status] = (statusCounts[status] || 0) + 1;
        const cKey = String(clusters);
        clusterDist[cKey] = (clusterDist[cKey] || 0) + 1;
        if (clusters >= 2) multiSourceCount += 1;
        if (vovFreq >= 2) vovFreqGe2Count += 1;
        if (dakTo) dakToFilledCount += 1;
        if (tmrVov) tmrVovFilledCount += 1;

        const tags = sources.split(/[,;+|]/).map((s) => s.trim()).filter(Boolean);
        let hasTierA = false;
        for (const tag of tags) {
            sourceTagCounts[tag] = (sourceTagCounts[tag] || 0) + 1;
            if (/^(?:VXD2008|SED1976|VOV4|QD748|CHINH_DIU|SMITH|SEALANG|LEXIBANK|MKS)/i.test(tag)) {
                hasTierA = true;
            }
        }
        if (hasTierA) tierACount += 1;

        if (audioId) {
            masterAudioIds += 1;
            if (audioFileSet.has(audioId)) masterAudioOnDisk += 1;
            if (status === 'CAN_GIAO_VIEN_DUYET') {
                masterAudioNeedsReview += 1;
            } else {
                masterAudioVerifiedMultiOrTierA += 1;
            }
        }
    }

    // 3. Raw Từ Điển.xlsx audio IDs & P0 quarantine preservation
    const rawTdRows = (workbooks.rawApp.wb.sheets.get('Tu_Dien') || []).slice(1);
    const rawTdAudioIds = new Set();
    for (const r of rawTdRows) {
        const id = String(r[3] ?? '').trim();
        if (id) rawTdAudioIds.add(id);
    }
    const p0Rows = (workbooks.master.wb.sheets.get('Loi_P0_Can_Sua') || []).slice(1);
    const p0AudioIds = p0Rows.map((r) => String(r[5] ?? '').trim()).filter(Boolean);
    const p0AudioOnDisk = p0AudioIds.filter((id) => audioFileSet.has(id));
    const p0ByFlag = {};
    const p0BySheet = {};
    for (const r of p0Rows) {
        const sh = String(r[1] ?? '').trim();
        const fl = String(r[6] ?? '').trim();
        p0BySheet[sh] = (p0BySheet[sh] || 0) + 1;
        p0ByFlag[fl] = (p0ByFlag[fl] || 0) + 1;
    }

    // 4. Audit workbook priority breakdown across all 6 sheets of Từ Điển.xlsx
    const auditSheets = [
        { key: 'Kiem_Duyet_Tu_Dien', label: 'Tu_Dien', priorityCol: 10 },
        { key: 'Kiem_Duyet_CopySheet1', label: 'Copy of Sheet1', priorityCol: 10 },
        { key: 'Kiem_Duyet_DataCu', label: 'Data.Củ', priorityCol: 10 },
        { key: 'Kiem_Duyet_TracNghiem', label: 'Data_Tracnghiem', priorityCol: 12 },
        { key: 'Kiem_Duyet_Game_Chat', label: 'Game & Data_Chat', priorityCol: 10 }
    ];
    const auditBreakdown = [];
    for (const spec of auditSheets) {
        const rows = (workbooks.audit.wb.sheets.get(spec.key) || []).slice(1);
        const counts = { total: rows.length, P0: 0, P1: 0, P2: 0, P3: 0, other: 0 };
        for (const r of rows) {
            const p = String(r[spec.priorityCol] ?? '').trim();
            if (p.startsWith('P0')) counts.P0 += 1;
            else if (p.startsWith('P1')) counts.P1 += 1;
            else if (p.startsWith('P2')) counts.P2 += 1;
            else if (p.startsWith('P3')) counts.P3 += 1;
            else counts.other += 1;
        }
        auditBreakdown.push({ sheet: spec.label, ...counts });
    }

    // 5. VXD2008 & SED1976 specific source stats
    const vxdDetail = (workbooks.vxd2008.wb.sheets.get('Tu_Dien_Chi_Tiet') || []).slice(1);
    const vxdSummary = (workbooks.vxd2008.wb.sheets.get('Muc_Tu_Tong_Hop') || []).slice(1);
    const vxdUniqueVi = new Set(vxdDetail.map((r) => normKey(r[3])).filter(Boolean));
    const vxdWithExampleBoth = vxdDetail.filter((r) => String(r[7] ?? '').trim() && String(r[8] ?? '').trim()).length;
    const vxdWarnings = (workbooks.vxd2008.wb.sheets.get('Chi_Tiet_Canh_Bao') || []).slice(1);
    const vxdWarnByCode = {};
    for (const r of vxdWarnings) {
        const code = String(r[3] ?? '').trim();
        vxdWarnByCode[code] = (vxdWarnByCode[code] || 0) + 1;
    }

    const sedDialogues = (workbooks.sed1976.wb.sheets.get('Bai_Hoc_Hoi_Thoai') || []).slice(1);
    const sedDialects = (workbooks.sed1976.wb.sheets.get('Doi_Chieu_Tho_Ngu') || []).slice(1);
    const sedJeh = (workbooks.sed1976.wb.sheets.get('Trang_Dong_Nham_Tieng_Jeh') || []).slice(1);

    // 6. Expanded corpus 6-sheet verification (25,801 rows) without writing external scratch files
    const expanded = verifyExpandedCorpus({
        masterXlsxPath: 'docs/tu-dien-xo-dang-tong.xlsx',
        outputJsonPath: null
    });

    // 7. VOV4 full corpus sentence stats from master sheet Kho_Cau_VOV4_Day_Du
    const vovFullRows = (workbooks.master.wb.sheets.get('Kho_Cau_VOV4_Day_Du') || []).slice(1);
    const vovUrls = new Set();
    const vovCats = {};
    let vovWordTokens = 0;
    let vovTaggedGrammar = 0;
    let vovBarBCount = 0;
    let vovApostBCount = 0;
    for (const r of vovFullRows) {
        const cat = String(r[1] ?? '').trim();
        const tag = String(r[3] ?? '').trim();
        const wordsCount = Number(r[4] || 0);
        const sent = String(r[5] ?? '');
        const url = String(r[7] ?? '').trim();
        if (url) vovUrls.add(url);
        vovCats[cat] = (vovCats[cat] || 0) + 1;
        vovWordTokens += wordsCount;
        if (tag && tag !== '—' && tag !== '-') vovTaggedGrammar += 1;
        const barMatches = sent.match(/ƀ/gi);
        if (barMatches) vovBarBCount += barMatches.length;
        const apoMatches = sent.match(/'b/gi);
        if (apoMatches) vovApostBCount += apoMatches.length;
    }

    // 8. Real cross-source samples
    const crossSourceSamples = extractCrossSourceSamples(workbooks, audioFileSet);

    return {
        generatedAt: new Date().toISOString(),
        workbooks: Object.fromEntries(
            Object.entries(workbooks).map(([k, v]) => [k, {
                filePath: v.filePath,
                bytes: v.bytes,
                sha256: v.sha256,
                sheetCount: v.sheetCount,
                totalDataRows: v.totalDataRows,
                totalCells: v.totalCells,
                nonNfcCells: v.nonNfcCells,
                nfcComplianceRate: v.nfcComplianceRate,
                caronCells: v.caronCells,
                caronChars: v.caronChars,
                breveCells: v.breveCells,
                boilerplateCells: v.boilerplateCells,
                sheets: v.sheets
            }])
        ),
        primarySources: {
            vxd2008: {
                senses: vxdDetail.length,
                headwordRows: vxdSummary.length,
                uniqueViHeadwords: vxdUniqueVi.size,
                completeBilingualExamples: vxdWithExampleBoth,
                warningsTotal: vxdWarnings.length,
                warningsByCode: vxdWarnByCode
            },
            sed1976: {
                dialogueRows: sedDialogues.length,
                dialectPairs: sedDialects.length,
                isolatedJehRows: sedJeh.length,
                dialectTable: sedDialects.map((r) => ({
                    stt: r[0], dakTo: r[1], tmr: r[2], vi: r[3], en: r[4]
                }))
            },
            vov4FullSheet: {
                sentences: vovFullRows.length,
                uniqueArticles: vovUrls.size,
                totalWordTokens: vovWordTokens,
                grammarTaggedSentences: vovTaggedGrammar,
                categoriesCount: Object.keys(vovCats).length,
                categories: vovCats,
                preglottalBarBCount: vovBarBCount,
                preglottalApostropheBCount: vovApostBCount
            }
        },
        masterTuDien: {
            totalEntries: masterTd.length,
            singleWordVi,
            phraseVi,
            singleWordXd,
            phraseXd,
            multiSourceCount,
            multiSourceRate: pct(multiSourceCount, masterTd.length),
            tierACount,
            tierARate: pct(tierACount, masterTd.length),
            vovFreqGe2Count,
            vovFreqGe2Rate: pct(vovFreqGe2Count, masterTd.length),
            dakToFilledCount,
            dakToFilledRate: pct(dakToFilledCount, masterTd.length),
            tmrVovFilledCount,
            tmrVovFilledRate: pct(tmrVovFilledCount, masterTd.length),
            statusCounts,
            clusterDistribution: clusterDist,
            sourceTagCounts,
            verifiedReadyTotal: masterTd.length - (statusCounts.CAN_GIAO_VIEN_DUYET || 0),
            verifiedReadyRate: pct(masterTd.length - (statusCounts.CAN_GIAO_VIEN_DUYET || 0), masterTd.length),
            needsTeacherReviewTotal: statusCounts.CAN_GIAO_VIEN_DUYET || 0,
            needsTeacherReviewRate: pct(statusCounts.CAN_GIAO_VIEN_DUYET || 0, masterTd.length)
        },
        audioAndApp: {
            appWordsCount: words.length,
            appPhrasesCount: phrases.length,
            appTotalEntries: appEntries.length,
            manifestTotalEntries: manifest.totalEntries,
            quizCount: quiz.length,
            chatCount: chat.length,
            appWithAudioId: appWithAudioId.length,
            appAudioVerifiedOnDisk: appAudioVerifiedOnDisk.length,
            appAudioCoverageRate: pct(appAudioVerifiedOnDisk.length, appEntries.length),
            diskAudioFilesCount: audioFileSet.size,
            diskVocabWebmCount: vocabWebmCount,
            diskAudioTotalBytes: audioTotalBytes,
            diskAudioExtCounts: audioExtCounts,
            audioPackCount: audioPackIndex.count,
            audioPackBinBytes: audioPackBinMeta.bytes,
            audioPackBinSha256: audioPackBinMeta.sha256,
            rawTuDienUniqueAudioIds: rawTdAudioIds.size,
            masterTuDienAudioIds: masterAudioIds,
            masterTuDienAudioOnDisk: masterAudioOnDisk,
            masterTuDienAudioVerifiedRate: pct(masterAudioOnDisk, masterAudioIds),
            masterAudioCrossVerified: masterAudioVerifiedMultiOrTierA,
            masterAudioNeedsReview,
            p0PreservedAudioIds: p0AudioIds.length,
            p0PreservedAudioOnDisk: p0AudioOnDisk.length,
            appJsonNonNfcFields: jsonNonNfc,
            appJsonCaronFields: jsonCaron
        },
        p0AndAudit: {
            p0Total: p0Rows.length,
            p0BySheet,
            p0ByFlag,
            dashboardP0Count: (p0Qa.p0 || []).length,
            dashboardOverviewTotalRows: overview.totalRows,
            auditBreakdown
        },
        expandedCorpus: {
            totals: {
                total: expanded.totalRows,
                verified: expanded.sheetSummaries.reduce((a, s) => a + s.verifiedCount, 0),
                review: expanded.sheetSummaries.reduce((a, s) => a + s.reviewCount, 0),
                flagged: expanded.sheetSummaries.reduce((a, s) => a + s.flaggedCount, 0)
            },
            integrity: expanded.integrity,
            sheets: Object.fromEntries(
                expanded.sheetSummaries.map((s) => [s.sheetName, {
                    total: s.total,
                    verified: s.verifiedCount,
                    review: s.reviewCount,
                    flagged: s.flaggedCount
                }])
            ),
            breakdowns: {
                ipaCrossMatchedVxd: expanded.ipaBreakdown.crossMatchedVxdCount,
                ipaBrandNewAcademic: expanded.ipaBreakdown.brandNewAcademicCount,
                subgroupVerifiedAcademicEn: expanded.subgroupBreakdown.verifiedAcademicEnCount,
                subgroupVerifiedCleanVi: expanded.subgroupBreakdown.verifiedCleanViCount,
                subgroupFlaggedWiktionary: expanded.subgroupBreakdown.flaggedWiktionaryPlaceholderCount,
                subgroupFlaggedCaDong: expanded.subgroupBreakdown.flaggedTruncatedCaDongCount,
                vovPhrasesVerified: expanded.vovPhrasesBreakdown.verifiedParallelPhraseCount,
                vovPhrasesCompositional: expanded.vovPhrasesBreakdown.compositionalHintCount,
                vovPhrasesNoHint: expanded.vovPhrasesBreakdown.noHintFormVerifiedCount,
                bilingualTierA: expanded.bilingualSentencesBreakdown.verifiedTierACount,
                bilingualVovParallel: expanded.bilingualSentencesBreakdown.verifiedVovParallelCount,
                bilingualTierBReview: expanded.bilingualSentencesBreakdown.reviewTierBCount,
                fullVovGrammarTagged: expanded.fullVov4Breakdown.withGrammarTagCount,
                fullVovUniqueUrls: expanded.fullVov4Breakdown.uniqueArticleUrlCount,
                kwicVerifiedVxdVariants: expanded.kwicBreakdown.verifiedExactVxdVariantCount,
                kwicVerifiedVovOrSent: expanded.kwicBreakdown.verifiedVovOrSentWordCount,
                kwicP1Awaiting: expanded.kwicBreakdown.p1AwaitingCount
            }
        },
        crossSourceSamples
    };
}

function printHumanReport(report) {
    console.log('========================================================================');
    console.log('BAO CAO KIEM CHUNG DOC LAP NGUON GOC & DO CHINH XAC KHO TIENG XO DANG');
    console.log(`Thoi diem chay: ${report.generatedAt}`);
    console.log('========================================================================\n');

    console.log('1. TOAN VEN TEP EXCEL & CHUAN HOA UNICODE NFC / CARON');
    for (const wb of Object.values(report.workbooks)) {
        console.log(
            `- ${wb.filePath}: ${wb.sheetCount} sheet | ${wb.totalDataRows} dong du lieu | ` +
            `${wb.totalCells} o | NFC=${wb.nfcComplianceRate} (loi=${wb.nonNfcCells}) | ` +
            `caron=${wb.caronChars} ky tu (${wb.caronCells} o) | boilerplate=${wb.boilerplateCells} | ` +
            `SHA256=${wb.sha256.slice(0, 16)}...`
        );
    }

    const m = report.masterTuDien;
    console.log('\n2. TONG HOP TU DIEN CHINH (Tu_Dien trong tu-dien-xo-dang-tong.xlsx)');
    console.log(`- Tong so muc tu hop nhat: ${m.totalEntries} (${m.singleWordVi} tu don VI / ${m.phraseVi} cum VI; ${m.singleWordXd} tu don XD / ${m.phraseXd} cum XD)`);
    console.log(`- Xac thuc da nguon doc lap (>= 2 cum nguon): ${m.multiSourceCount}/${m.totalEntries} (${m.multiSourceRate})`);
    console.log(`- Co nguon hoc thuat/chinh thong Tier A: ${m.tierACount}/${m.totalEntries} (${m.tierARate})`);
    console.log(`- Xuat hien >= 2 luot tren bao chi VOV4: ${m.vovFreqGe2Count}/${m.totalEntries} (${m.vovFreqGe2Rate})`);
    console.log(`- Co cot chuan DakTo (VXD 2008): ${m.dakToFilledCount} (${m.dakToFilledRate}) | Co bien the TMR/VOV4: ${m.tmrVovFilledCount} (${m.tmrVovFilledRate})`);
    console.log(`- Phan loai trang thai kiem dinh:`, m.statusCounts);
    console.log(`- Phan bo so cum nguon doc lap:`, m.clusterDistribution);
    console.log(`- San sang / Da xac thuc & khôi phuc: ${m.verifiedReadyTotal} (${m.verifiedReadyRate}) | Can giao vien duyet: ${m.needsTeacherReviewTotal} (${m.needsTeacherReviewRate})`);

    const a = report.audioAndApp;
    console.log('\n3. KIEM CHUNG AM THANH BAN NGU & DU LIEU UNG DUNG (public/)');
    console.log(`- Ung dung hien hanh: ${a.appWordsCount} tu (words.json) + ${a.appPhrasesCount} cum (phrases.json) = ${a.appTotalEntries} muc (manifest=${a.manifestTotalEntries})`);
    console.log(`- Bao phu am thanh ban ngu tren dia: ${a.appAudioVerifiedOnDisk}/${a.appTotalEntries} (${a.appAudioCoverageRate}) | Tep am thanh trong public/audio/: ${a.diskAudioFilesCount} (${a.diskVocabWebmCount} ban ghi am tu vung .webm + ${a.diskAudioFilesCount - a.diskVocabWebmCount} tep .mp3, tong ${(a.diskAudioTotalBytes / (1024 * 1024)).toFixed(2)} MB)`);
    console.log(`- Goi offline audio-pack: ${a.audioPackCount} tep (${(a.audioPackBinBytes / (1024 * 1024)).toFixed(2)} MB, SHA256=${a.audioPackBinSha256.slice(0, 16)}...)`);
    console.log(`- Bao toan ID giong doc trong tu-dien-xo-dang-tong.xlsx: ${a.masterTuDienAudioIds} o Tu_Dien (${a.masterTuDienAudioOnDisk} khop tren dia = ${a.masterTuDienAudioVerifiedRate}) + ${a.p0PreservedAudioIds} o Loi_P0_Can_Sua (${a.p0PreservedAudioOnDisk} khop tren dia)`);
    console.log(`- Trong ${a.masterTuDienAudioIds} muc co am thanh ban ngu tai Tu_Dien: ${a.masterAudioCrossVerified} da xac thuc da nguon/Tier A/VXD2008 (${pct(a.masterAudioCrossVerified, a.masterTuDienAudioIds)}), ${a.masterAudioNeedsReview} can giao vien ra soat them (${pct(a.masterAudioNeedsReview, a.masterTuDienAudioIds)})`);
    console.log(`- Kiem tra JSON ung dung: non-NFC=${a.appJsonNonNfcFields}, caron=${a.appJsonCaronFields}`);

    const e = report.expandedCorpus;
    console.log('\n4. KIEM CHUNG 6 SHEET KHO MO RONG (25.801 DONG)');
    console.log(`- Tong: ${e.totals.total} | Chinh xac san dung: ${e.totals.verified} (${pct(e.totals.verified, e.totals.total)}) | Cho chot nghia: ${e.totals.review} (${pct(e.totals.review, e.totals.total)}) | Canh bao/Cach ly: ${e.totals.flagged} (${pct(e.totals.flagged, e.totals.total)})`);
    console.log(`- Toan ven toan cuc:`, e.integrity);
    for (const [sheet, s] of Object.entries(e.sheets)) {
        console.log(`  * ${sheet}: tong=${s.total}, chinh_xac=${s.verified} (${pct(s.verified, s.total)}), cho_duyet=${s.review}, canh_bao=${s.flagged}`);
    }

    const p = report.p0AndAudit;
    console.log('\n5. MINH BACH CACH LY LOI P0 & PHAN TANG KIEM DUYET TU DIEN GOC');
    console.log(`- Tong muc P0 cach ly: ${p.p0Total} | Theo sheet:`, p.p0BySheet, '| Theo ma loi:', p.p0ByFlag);
    for (const row of p.auditBreakdown) {
        console.log(`  * ${row.sheet}: tong=${row.total} | P0=${row.P0} | P1=${row.P1} | P2=${row.P2} | P3=${row.P3}`);
    }

    console.log(`\n6. BANG DOI CHIEU MAU DA NGUON (${report.crossSourceSamples.length} MUC TU THUC TE)`);
    for (const s of report.crossSourceSamples) {
        console.log(
            `- ${s.vi} -> ${s.xdMerged} | VXD2008: ${s.vxd2008} | SED1976: ${s.sed1976} | ` +
            `IPA: ${s.sealangIpa} | VOV4: ${s.vov4Variant} (${s.vov4Freq} luot) | ` +
            `CumNguon=${s.independentClusters} | Audio=${s.audioOnDisk ? 'CO' : 'KHONG'} (${s.audioId || '-'})`
        );
    }
}

const isCli = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
    const report = runProvenanceVerification();
    if (process.argv.includes('--json')) {
        console.log(JSON.stringify(report, null, 2));
    } else {
        printHumanReport(report);
    }
}
