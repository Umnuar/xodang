import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readXlsxWorkbook } from './xlsx-reader.mjs';
import { normalizeNfc } from './normalizer.mjs';

const DEFAULT_OUTPUT_JSON_PATH = 'C:\\Users\\umnuar\\.gemini\\antigravity-cli\\brain\\9f2735a4-e6c4-4737-b370-8a5b0d9f7750\\scratch\\audit_corpus\\extracted\\expanded_verification_report.json';

const EXTERNAL_LANGUAGE_RE = /\b(?:hadang|hre|halang|rengao|ren|jeh|cua|bahnar|jrai)\b/i;
const CARON_RE = /[ěǒǎǐǔĚǑǍǏǓ]/;
const BOILERPLATE_RE = /(?:19A Lê Duẩn|chuongtrinhxodang|0262\.3853052|ngế chêh hlá)/i;
const XO_DANG_MARKER_RE = /(?:ơ̆|ơ|ư̆|ê̆|ô̆|ă|ŏ|ĕ|ĭ|ŭ|ƀ|kơ|tơ|pơ|mơ|rơ|hơ|lơ|hl|hm|hn|hng|hnh|hơ'|'b|'d|'m|'n|gá|vâi|nôkố|nốkố|dêi|châ|túa|mâu|hiăng|xiâm|pêi|hriâm|pơlê|tơdroăng|kơnôm|laga|rêm)/i;

const SUSPECT_PHRASE_HINT_RE = /^(?:biên|dịch ngày|trú liên cấp tiểu|chủ tịch nước tô|nước tô lâm|định danh tính hài|tỉnh quảng ngãi|người có uy|dân phố|xã ea|xã ia|xã biên giới ia|biên giới ia|bí thư)$/i;
const TRUNCATED_OR_OVERGENERAL_PHRASE_RE = /^(?:quy nhơn|kăn xiâm|xiâm pơkuâ|cheăm ea|cheăm ia|tôh kơphô|kuăn pơlê loi|tơkŭm 'bă mơnhên inâi)$|\b(?:kuô\s+k|mố\s+đô$|mố$|quảng$|ia$|má\s+môi\s+'bă\s+râ|môi\s+'bă\s+râ\s+má|râ\s+kăn\s+xiâm|khu\s+râ\s+kăn\s+xiâm|hnê\s+ngăn\s+tơnêi|xiâm\s+hnê\s+ngăn\s+tơnêi|pơkuâ\s+hnê\s+ngăn|kăn\s+xiâm\s+pơkuâ|xiâm\s+pơkuâ\s+hnê|hnê\s+ngăn\s+kuô|ngăn\s+kuô|xiâm\s+hnê\s+ngăn\s+kuô)/i;

const KNOWN_HOMOGRAPH_OR_LOAN_TRAP_XD = new Set([
    'tŏng', 'đồng', 'mơnhên', 'tơkăng', 'ngân', 'kơvâ', 'tâng', 'đô',
    'mơ', 'tô', 'tơná', 'mâu', 'châ', 'ngăn', 'kâ', 'kal', 'tâi',
    'deăng', 'veăng', 'pơkâ', 'tơrŭm', 'rơtế', 'hneăng', 'drêng',
    'plĕng', 'tơkêa', 'hlâu', 'ngiâ', "'noăng", 'kơdrâm',
    'kuô', 'mố', 'sầu', 'riêng'
]);

const VIET_LOAN_XD_RE = /^(?:đồng|viên|chưk|công|nhân|tỉnh|huyện|xã|phường|chính|phủ|quốc|hội|đảng|đoàn|tập|thuật|nghệ|khoa|học|sinh|trường|lớp|phòng|ban|bộ|sở|ngành|đội)$/i;

const CLEAN_VOV_SINGLE_WORDS = new Set([
    'vùng', 'trồng', 'tổ chức', 'gia đình', 'hỗ trợ', 'cấp', 'tìm', 'gặp',
    'nghèo', 'phường', 'dệt', 'đọc', 'bón', 'bữa', 'thổ cẩm', 'xây dựng'
]);

const NOISY_VOV_FRAGMENT_RE = /^(?:tiêu|quan|hợp|tham|tỷ|nông|hài cốt|tổng|đầu|xây|chị|cốt liệt|quốc hội|sầu riêng)$/i;

function checkSheetIntegrity(rows, integrity, externalCheckCols) {
    for (const row of rows) {
        for (const cell of row) {
            const str = String(cell ?? '');
            if (str !== str.normalize('NFC')) integrity.allCellsNfc = false;
            if (CARON_RE.test(str)) integrity.caronCount += 1;
            if (BOILERPLATE_RE.test(str)) integrity.boilerplateCount += 1;
        }
        if (externalCheckCols && externalCheckCols.length > 0) {
            const joined = externalCheckCols.map((ci) => row[ci] ?? '').join(' ');
            if (EXTERNAL_LANGUAGE_RE.test(joined)) integrity.externalLangLeakCount += 1;
        }
    }
}

export function verifyExpandedCorpus(customOptions = {}) {
    const masterXlsxPath = customOptions.masterXlsxPath || 'docs/tu-dien-xo-dang-tong.xlsx';
    const outputJsonPath = customOptions.outputJsonPath !== undefined
        ? customOptions.outputJsonPath
        : DEFAULT_OUTPUT_JSON_PATH;
    const wb = readXlsxWorkbook(masterXlsxPath);

    const integrity = {
        allCellsNfc: true,
        caronCount: 0,
        boilerplateCount: 0,
        externalLangLeakCount: 0
    };

    const ipaRows = (wb.sheets.get('Tu_Vung_Hoc_Thuat_IPA') || []).slice(1);
    checkSheetIntegrity(ipaRows, integrity, [4, 6, 7]);
    let ipaVerified = 0;
    let ipaReview = 0;
    let ipaFlagged = 0;
    let crossMatchedVxdCount = 0;
    let brandNewAcademicCount = 0;
    const ipaSampleVerified = [];
    const ipaSampleFlagged = [];

    for (const r of ipaRows) {
        const xdOrIpa = normalizeNfc(r[1] ?? '').trim();
        const english = normalizeNfc(r[2] ?? '').trim();
        const vxdCrossMatch = normalizeNfc(r[3] ?? '').trim();
        const category = normalizeNfc(r[4] ?? '').trim();
        const sources = normalizeNfc(r[6] ?? '').trim();
        const tier = normalizeNfc(r[8] ?? '').trim();

        const isFlagged = !xdOrIpa || !english || /^\?/.test(english) || EXTERNAL_LANGUAGE_RE.test(`${sources} ${category}`);
        if (isFlagged) {
            ipaFlagged += 1;
            if (ipaSampleFlagged.length < 8) {
                ipaSampleFlagged.push({
                    sheetName: 'Tu_Vung_Hoc_Thuat_IPA',
                    term: xdOrIpa,
                    reason: /^\?/.test(english) ? 'Mục động vật chưa rõ định danh (?)' : 'Thiếu trường hoặc nguồn ngoại lai',
                    detail: `${english} (${sources})`
                });
            }
        } else if (tier === 'A' && english.length >= 1) {
            ipaVerified += 1;
            if (vxdCrossMatch) {
                crossMatchedVxdCount += 1;
            } else {
                brandNewAcademicCount += 1;
            }
            if (ipaSampleVerified.length < 15 && !vxdCrossMatch && (sources.includes('SEALANG') || sources.includes('LEXIBANK') || sources.includes('SMITH'))) {
                ipaSampleVerified.push({ xdOrIpa, english, vxdCrossMatch, sources, category });
            }
        } else {
            ipaReview += 1;
        }
    }

    const sgRows = (wb.sheets.get('Tu_Vung_Dia_Phuong_Xo_Dang') || []).slice(1);
    checkSheetIntegrity(sgRows, integrity, [1, 2, 7, 8]);
    let sgVerified = 0;
    let sgReview = 0;
    let sgFlagged = 0;
    let verifiedAcademicEnCount = 0;
    let verifiedCleanViCount = 0;
    let flaggedWiktionaryPlaceholderCount = 0;
    let flaggedTruncatedCaDongCount = 0;
    const sgSampleVerified = [];
    const sgSampleFlagged = [];

    for (const r of sgRows) {
        const subgroup = normalizeNfc(r[1] ?? '').trim();
        const iso = normalizeNfc(r[2] ?? '').trim();
        const xdForm = normalizeNfc(r[3] ?? '').trim();
        const glossEn = normalizeNfc(r[4] ?? '').trim();
        const glossVi = normalizeNfc(r[5] ?? '').trim();
        const sourceId = normalizeNfc(r[7] ?? '').trim();
        const tier = normalizeNfc(r[9] ?? '').trim();

        const isPlaceholder = /^\(Đầu mục Wiktionary/i.test(glossVi);
        const isTruncatedCaDong = sourceId === 'CADONG_PORTAL_QN' && /^(?:Trống có|Về chiêng|loại \d+)/i.test(glossVi);
        const isExtLeak = EXTERNAL_LANGUAGE_RE.test(`${subgroup} ${iso}`);

        if (isPlaceholder || isTruncatedCaDong || isExtLeak || !xdForm) {
            sgFlagged += 1;
            if (isPlaceholder) flaggedWiktionaryPlaceholderCount += 1;
            if (isTruncatedCaDong) flaggedTruncatedCaDongCount += 1;
            if (sgSampleFlagged.length < 10) {
                sgSampleFlagged.push({
                    sheetName: 'Tu_Vung_Dia_Phuong_Xo_Dang',
                    term: xdForm,
                    reason: isPlaceholder ? 'Đầu mục Wiktionary thiếu nghĩa' : (isTruncatedCaDong ? 'Cắt cụt từ cổng Ca Dong' : 'Lệch nhóm ngôn ngữ'),
                    detail: `${subgroup}: ${glossVi || glossEn}`
                });
            }
        } else if ((tier === 'A' && (glossEn || glossVi)) || (sourceId === 'CADONG_PORTAL_QN' && glossVi)) {
            sgVerified += 1;
            if (glossEn) verifiedAcademicEnCount += 1;
            if (glossVi) verifiedCleanViCount += 1;
            if (sgSampleVerified.length < 15 && (sourceId === 'CADONG_PORTAL_QN' || sgSampleVerified.length < 10)) {
                sgSampleVerified.push({ subgroup, iso, xdForm, glossEn, glossVi, sourceId });
            }
        } else {
            sgReview += 1;
        }
    }

    const phrRows = (wb.sheets.get('Cum_Tu_Thuat_Ngu_VOV4') || []).slice(1);
    checkSheetIntegrity(phrRows, integrity, null);
    let phrVerified = 0;
    let phrReview = 0;
    let phrFlagged = 0;
    let compositionalHintCount = 0;
    let noHintFormVerifiedCount = 0;
    const verifiedPhrases = [];
    const phrSampleFlagged = [];

    for (const r of phrRows) {
        const phrase = normalizeNfc(r[1] ?? '').trim();
        const totalFreq = Number(r[3] || 0);
        const articles = Number(r[4] || 0);
        const semanticGroup = normalizeNfc(r[5] ?? '').trim();
        const hint = normalizeNfc(r[10] ?? '').trim();

        const vovMatch = hint.match(/^(.+?)\s*\[VOV\s+(\d+)\s+bài,\s*sc=([\d.]+)\]/i);
        if (vovMatch) {
            const viHint = vovMatch[1].trim();
            const matchedArts = Number(vovMatch[2]);
            const score = Number(vovMatch[3]);
            const cleanPhrase = phrase.toLowerCase();
            const isOvergeneralTitle = cleanPhrase === 'hnê ngăn' && /^chủ tịch$/i.test(viHint);
            const isBadFragment = SUSPECT_PHRASE_HINT_RE.test(viHint)
                || TRUNCATED_OR_OVERGENERAL_PHRASE_RE.test(cleanPhrase)
                || isOvergeneralTitle
                || matchedArts < 5
                || score < 0.75;

            if (isBadFragment) {
                phrFlagged += 1;
                if (phrSampleFlagged.length < 15) {
                    phrSampleFlagged.push({
                        sheetName: 'Cum_Tu_Thuat_Ngu_VOV4',
                        term: phrase,
                        reason: 'Mảnh cắt n-gram hoặc gióng tràn chức danh VOV4',
                        detail: hint
                    });
                }
            } else {
                phrVerified += 1;
                verifiedPhrases.push({
                    phrase,
                    viHint,
                    articles,
                    totalFreq,
                    semanticGroup
                });
            }
        } else {
            phrReview += 1;
            if (hint.startsWith('Ghép từ:')) {
                compositionalHintCount += 1;
            } else {
                noHintFormVerifiedCount += 1;
            }
        }
    }

    const biRows = (wb.sheets.get('Kho_Cau_Mau_Song_Ngu') || []).slice(1);
    checkSheetIntegrity(biRows, integrity, null);
    let biVerified = 0;
    let biReview = 0;
    let biFlagged = 0;
    let verifiedTierACount = 0;
    let verifiedVovParallelCount = 0;

    for (const r of biRows) {
        const xd = normalizeNfc(r[1] ?? '').trim();
        const vi = normalizeNfc(r[2] ?? '').trim();
        const en = normalizeNfc(r[3] ?? '').trim();
        const tier = normalizeNfc(r[7] ?? '').trim();
        const dialectTag = normalizeNfc(r[8] ?? '').trim();

        const isBad = !xd || (!vi && !en) || /(?:\.\.\.|…)/.test(`${xd} ${vi}`) || /(?:lỗi sách|in đè lên)/i.test(`${xd} ${vi}`) || CARON_RE.test(`${xd} ${vi}`);
        if (isBad) {
            biFlagged += 1;
        } else if (tier === 'A' || dialectTag.includes('Báo chí VOV4↔VOV')) {
            biVerified += 1;
            if (dialectTag.includes('Báo chí VOV4↔VOV')) {
                verifiedVovParallelCount += 1;
            } else {
                verifiedTierACount += 1;
            }
        } else {
            biReview += 1;
        }
    }

    const vovRows = (wb.sheets.get('Kho_Cau_VOV4_Day_Du') || []).slice(1);
    checkSheetIntegrity(vovRows, integrity, null);
    let vovVerified = 0;
    const vovReview = 0;
    let vovFlagged = 0;
    let withGrammarTagCount = 0;
    const uniqueUrlSet = new Set();

    for (const r of vovRows) {
        const grammarTags = normalizeNfc(r[3] ?? '').trim();
        const sent = normalizeNfc(r[5] ?? '').trim();
        const url = normalizeNfc(r[7] ?? '').trim();
        if (url) uniqueUrlSet.add(url);
        if (grammarTags) withGrammarTagCount += 1;

        const isBad = BOILERPLATE_RE.test(sent)
            || CARON_RE.test(sent)
            || !XO_DANG_MARKER_RE.test(sent)
            || !url.startsWith('https://vov4.vov.vn/');
        if (isBad) {
            vovFlagged += 1;
        } else {
            vovVerified += 1;
        }
    }

    const kwicRows = (wb.sheets.get('Tu_Don_VOV4_KWIC_Cho_Duyet') || []).slice(1);
    checkSheetIntegrity(kwicRows, integrity, null);
    let kwicVerified = 0;
    let kwicReview = 0;
    let kwicFlagged = 0;
    let verifiedExactVxdVariantCount = 0;
    let verifiedVovOrSentWordCount = 0;
    let p1AwaitingCount = 0;
    let withSealangCrossRefCount = 0;
    const verifiedKwicCandidates = [];
    const kwicFlaggedExamples = [];

    for (const r of kwicRows) {
        const xdWord = normalizeNfc(r[1] ?? '').trim();
        const xdLower = xdWord.toLowerCase();
        const priority = normalizeNfc(r[3] ?? '').trim();
        const vovFreq = Number(r[4] || 0);
        const phoneticHints = normalizeNfc(r[9] ?? '').trim();
        const inducedVi = normalizeNfc(r[10] ?? '').trim();
        const confidenceNote = normalizeNfc(r[11] ?? '').trim();
        const sampleKwic = normalizeNfc(r[12] ?? '').trim();

        if (phoneticHints.includes('SEALANG')) withSealangCrossRefCount += 1;

        const isHomographTrap = Boolean(inducedVi) && KNOWN_HOMOGRAPH_OR_LOAN_TRAP_XD.has(xdLower);
        const sentMatch = confidenceNote.match(/^Gióng câu song ngữ\s*\((\d+)\/(\d+),\s*([^,]+),\s*dice=([\d.]+)\)/);
        const vovAlignMatch = confidenceNote.match(/^Gióng báo VOV\s*\((\d+)\s*bài,\s*([^,]+),\s*sc=([\d.]+)\)/);
        const isExactSkel = confidenceNote.includes('EXACT_SKELETON, HIGH');

        let isWeakOrTrapped = isHomographTrap;
        let trapReason = isHomographTrap ? 'Cảnh báo đồng âm/vay mượn ngắn cần xem ngữ cảnh KWIC' : '';

        if (!isWeakOrTrapped && sentMatch) {
            const coOcc = Number(sentMatch[1]);
            const dice = Number(sentMatch[4]);
            if (coOcc < 3 || dice < 0.40) {
                isWeakOrTrapped = true;
                trapReason = `Gióng câu song ngữ yếu (co=${coOcc}, dice=${dice})`;
            }
        }
        if (!isWeakOrTrapped && vovAlignMatch) {
            const arts = Number(vovAlignMatch[1]);
            const sc = Number(vovAlignMatch[3]);
            const viLow = inducedVi.toLowerCase();
            const badVi = !CLEAN_VOV_SINGLE_WORDS.has(viLow) && (viLow.length < 3 || NOISY_VOV_FRAGMENT_RE.test(viLow));
            if (arts < 10 || sc < 0.60 || badVi) {
                isWeakOrTrapped = true;
                trapReason = badVi ? `Nghĩa gióng VOV còn mảnh ghép ("${inducedVi}")` : `Điểm gióng VOV chưa đạt ngưỡng chuẩn (${arts} bài, sc=${sc})`;
            }
        }

        if (isWeakOrTrapped) {
            kwicFlagged += 1;
            kwicFlaggedExamples.push({
                sheetName: 'Tu_Don_VOV4_KWIC_Cho_Duyet',
                term: xdWord,
                reason: trapReason,
                detail: `${inducedVi} [${confidenceNote}]`
            });
            continue;
        }

        const bareLen = xdWord.replace(/[^a-zA-ZÀ-ỹơưđ]/g, '').length;
        const passesVxd = isExactSkel && bareLen >= 4 && !VIET_LOAN_XD_RE.test(xdLower);
        const passesVov = Boolean(vovAlignMatch) && Number(vovAlignMatch[1]) >= 10 && Number(vovAlignMatch[3]) >= 0.60;
        const passesSent = Boolean(sentMatch) && Number(sentMatch[1]) >= 3 && sentMatch[3].trim() === 'HIGH' && Number(sentMatch[4]) >= 0.45;

        if (inducedVi && (passesVxd || passesVov || passesSent)) {
            kwicVerified += 1;
            if (passesVxd) {
                verifiedExactVxdVariantCount += 1;
            } else {
                verifiedVovOrSentWordCount += 1;
            }
            if (verifiedKwicCandidates.length < 30) {
                verifiedKwicCandidates.push({
                    xdWord,
                    priority,
                    vovFreq,
                    inducedVi,
                    confidenceNote,
                    phoneticHints,
                    sampleKwic
                });
            }
        } else {
            kwicReview += 1;
            if (priority === 'P1_RAT_PHO_BIEN') p1AwaitingCount += 1;
        }
    }

    const sheetSummaries = [
        { sheetName: 'Tu_Vung_Hoc_Thuat_IPA', total: ipaRows.length, verifiedCount: ipaVerified, reviewCount: ipaReview, flaggedCount: ipaFlagged },
        { sheetName: 'Tu_Vung_Dia_Phuong_Xo_Dang', total: sgRows.length, verifiedCount: sgVerified, reviewCount: sgReview, flaggedCount: sgFlagged },
        { sheetName: 'Cum_Tu_Thuat_Ngu_VOV4', total: phrRows.length, verifiedCount: phrVerified, reviewCount: phrReview, flaggedCount: phrFlagged },
        { sheetName: 'Kho_Cau_Mau_Song_Ngu', total: biRows.length, verifiedCount: biVerified, reviewCount: biReview, flaggedCount: biFlagged },
        { sheetName: 'Kho_Cau_VOV4_Day_Du', total: vovRows.length, verifiedCount: vovVerified, reviewCount: vovReview, flaggedCount: vovFlagged },
        { sheetName: 'Tu_Don_VOV4_KWIC_Cho_Duyet', total: kwicRows.length, verifiedCount: kwicVerified, reviewCount: kwicReview, flaggedCount: kwicFlagged }
    ];

    const totalRows = sheetSummaries.reduce((acc, s) => acc + s.total, 0);

    const report = {
        verifiedAt: new Date().toISOString(),
        masterXlsxPath,
        totalRows,
        integrity,
        sheetSummaries,
        ipaBreakdown: {
            crossMatchedVxdCount,
            brandNewAcademicCount,
            sampleVerified: ipaSampleVerified,
            sampleFlagged: ipaSampleFlagged
        },
        subgroupBreakdown: {
            verifiedAcademicEnCount,
            verifiedCleanViCount,
            flaggedWiktionaryPlaceholderCount,
            flaggedTruncatedCaDongCount,
            sampleVerified: sgSampleVerified,
            sampleFlagged: sgSampleFlagged
        },
        vovPhrasesBreakdown: {
            verifiedParallelPhraseCount: phrVerified,
            compositionalHintCount,
            noHintFormVerifiedCount,
            flaggedSuspectHintCount: phrFlagged,
            verifiedPhrases,
            sampleFlagged: phrSampleFlagged
        },
        bilingualSentencesBreakdown: {
            verifiedTierACount,
            verifiedVovParallelCount,
            reviewTierBCount: biReview
        },
        fullVov4Breakdown: {
            withGrammarTagCount,
            uniqueArticleUrlCount: uniqueUrlSet.size,
            flaggedMissingMarkerCount: vovFlagged
        },
        kwicBreakdown: {
            verifiedExactVxdVariantCount,
            verifiedVovOrSentWordCount,
            p1AwaitingCount,
            withSealangCrossRefCount,
            verifiedCandidates: verifiedKwicCandidates,
            flaggedExamples: kwicFlaggedExamples
        }
    };

    if (outputJsonPath) {
        fs.mkdirSync(path.dirname(outputJsonPath), { recursive: true });
        fs.writeFileSync(outputJsonPath, JSON.stringify(report, null, 2), 'utf8');
    }

    return report;
}

const isDirectCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectCli) {
    const res = verifyExpandedCorpus();
    console.log(JSON.stringify(res, null, 2));
}
