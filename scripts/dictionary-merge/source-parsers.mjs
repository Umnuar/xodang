import fs from 'node:fs';
import path from 'node:path';
import { readXlsxWorkbook } from '../dictionary-audit/xlsx-reader.mjs';
import {
    detectFormattingIssues,
    normalizeLookupKey,
    normalizeNfc,
    normalizeXoDangVariants,
    stripParentheticalNotes,
    stripToSkeleton
} from '../dictionary-audit/normalizer.mjs';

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

function splitCsvLine(line) {
    const cells = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (inQuotes) {
            if (ch === '"') {
                if (line[i + 1] === '"') {
                    current += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                current += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            cells.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    cells.push(current);
    return cells;
}

function ipaToSkeleton(ipa) {
    return String(ipa ?? '')
        .normalize('NFC')
        .toLowerCase()
        .replace(/[.¹²³⁴⁵⁶⁷⁸⁹⁰\s]+/g, ' ')
        .replace(/\.[a-z0-9]+$/g, '')
        .replace(/tɕ|tʃ|c/g, 'ch')
        .replace(/dʑ|ɟ/g, 'j')
        .replace(/ɲ/g, 'nh')
        .replace(/ŋ/g, 'ng')
        .replace(/ʔ([bd])/g, '$1')
        .replace(/ʔ/g, '')
        .replace(/kʰ/g, 'kh')
        .replace(/pʰ/g, 'ph')
        .replace(/tʰ/g, 'th')
        .replace(/ʰ/g, 'h')
        .replace(/ʷ/g, 'u')
        .replace(/ʲ/g, 'i')
        .replace(/[əɘɜɔɒ]/g, 'o')
        .replace(/[ɛæ]/g, 'e')
        .replace(/[ɨɯʊ]/g, 'u')
        .replace(/[ɪ]/g, 'i')
        .replace(/[ɐɑ]/g, 'a')
        .replace(/ɡ/g, 'g')
        .replace(/ɾ/g, 'r')
        .replace(/ʋ|β/g, 'v')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function stripViPrefix(viKey) {
    return viKey.replace(/^(?:con|cái|cây|quả|trái|sự|việc)\s+/, '').trim();
}

function addCount(counts, key, delta = 1) {
    counts[key] = (counts[key] || 0) + delta;
}

function tryRestoreFromVxd(viRaw, xdRaw, exViRaw, exXdRaw, vxdByVi) {
    const viKey = normalizeLookupKey(viRaw);
    if (!viKey) return null;
    const candidates = vxdByVi.get(viKey) || vxdByVi.get(stripViPrefix(viKey)) || [];
    if (candidates.length === 0) return null;
    const xdClean = stripParentheticalNotes(xdRaw).replace(/\.{2,}$|…$/g, '').trim();
    const xdSk = stripToSkeleton(xdClean);
    const match = candidates.find((c) => {
        const cSk = stripToSkeleton(c.xd);
        return xdSk && (cSk.startsWith(xdSk) || xdSk.startsWith(cSk));
    }) || (candidates.length === 1 ? candidates[0] : null);
    if (!match) return null;

    let finalXd = xdRaw;
    let finalExVi = exViRaw;
    let finalExXd = exXdRaw;
    let restored = false;

    if (/(?:\.\.\.|…)$/.test(xdRaw) && match.xd && !/(?:\.\.\.|…)$/.test(match.xd)) {
        finalXd = match.xd;
        restored = true;
    }
    if (/(?:\.\.\.|…)/.test(exXdRaw) && match.exXd && !/(?:\.\.\.|…)/.test(match.exXd)) {
        finalExXd = match.exXd;
        finalExVi = match.exVi || finalExVi;
        restored = true;
    }
    if (/(?:\.\.\.|…)/.test(exViRaw) && match.exVi && !/(?:\.\.\.|…)/.test(match.exVi)) {
        finalExVi = match.exVi;
        restored = true;
    }
    if (!finalExVi && finalExXd && match.exVi && match.exXd) {
        const exSk = stripToSkeleton(finalExXd);
        const mExSk = stripToSkeleton(match.exXd);
        if (exSk && (exSk === mExSk || mExSk.startsWith(exSk) || exSk.startsWith(mExSk))) {
            finalExVi = match.exVi;
            if (mExSk.length > exSk.length) finalExXd = match.exXd;
            restored = true;
        }
    }

    return restored ? { xd: finalXd, exVi: finalExVi, exXd: finalExXd } : null;
}

export function parseAllStructuredSources(options) {
    const countsBySource = {};
    const bilingualEntries = [];
    const academicIpaEntries = [];
    const subgroupEntries = [];
    const bilingualSentences = [];
    const quarantinedAppRecords = [];
    const diagnostics = [];

    const vxdByVi = new Map();
    const vxdWb = readXlsxWorkbook(options.vxd2008Path);
    const vxdSheet = vxdWb.sheets.get('Tu_Dien_Chi_Tiet') || [];
    for (let i = 1; i < vxdSheet.length; i += 1) {
        const r = vxdSheet[i];
        const page = normalizeNfc(r[1] ?? '');
        const vi = normalizeNfc(r[3] ?? '');
        const xd = fixCaronToBreve(r[6] ?? '');
        const exVi = normalizeNfc(r[7] ?? '');
        const exXd = fixCaronToBreve(r[8] ?? '');
        if (!vi || !xd) continue;

        addCount(countsBySource, 'VXD2008_vocab');
        const entry = {
            vi,
            xdRaw: xd,
            xdNormalized: normalizeXoDangVariants(xd).dialectUnified,
            phonetic: '',
            exVi,
            exXd,
            topic: normalizeNfc(r[2] ? `Vần ${r[2]}` : ''),
            sourceId: 'VXD2008',
            sourceDetail: `VXD 2008 tr.${page}`,
            trustTier: 'A',
            dialectTag: 'Kon Tum / DakTo (-ng/-m/-n)',
            clusterId: 'VXD2008',
            wasRestoredFromVxd: false
        };
        bilingualEntries.push(entry);

        const k = normalizeLookupKey(vi);
        if (k) {
            let list = vxdByVi.get(k);
            if (!list) {
                list = [];
                vxdByVi.set(k, list);
            }
            list.push({ xd, exVi, exXd, page });
        }

        if (exVi && exXd && exXd.length >= 6) {
            addCount(countsBySource, 'VXD2008_sentences');
            bilingualSentences.push({
                xd: exXd,
                vi: exVi,
                en: '',
                sourceId: 'VXD2008',
                citation: `VXD 2008 tr.${page} (${vi})`,
                trustTier: 'A',
                dialectTag: 'Kon Tum / DakTo',
                topicOrUnit: vi,
                wasRestoredFromVxd: false
            });
        }
    }

    const sedWb = readXlsxWorkbook(options.sed1976Path);
    const sedDialogues = sedWb.sheets.get('Bai_Hoc_Hoi_Thoai') || [];
    for (let i = 1; i < sedDialogues.length; i += 1) {
        const r = sedDialogues[i];
        const pageBook = normalizeNfc(r[2] ?? '');
        const lesson = normalizeNfc(r[3] ?? '');
        const xd = fixCaronToBreve(r[8] ?? '');
        const vi = normalizeNfc(r[9] ?? '');
        const en = normalizeNfc(r[10] ?? '');
        if (!xd || !vi) continue;
        addCount(countsBySource, 'SED1976_sentences');
        bilingualSentences.push({
            xd,
            vi,
            en,
            sourceId: 'SED1976',
            citation: `SED 1976 Bài ${lesson} (tr.${pageBook})`,
            trustTier: 'A',
            dialectTag: 'Tou-mo-rong (SIL 1967/1976)',
            topicOrUnit: normalizeNfc(r[5] || `Bài ${lesson}`),
            wasRestoredFromVxd: false
        });
    }

    const sedDialect = sedWb.sheets.get('Doi_Chieu_Tho_Ngu') || [];
    for (let i = 1; i < sedDialect.length; i += 1) {
        const r = sedDialect[i];
        const dakTo = fixCaronToBreve(r[1] ?? '');
        const tmr = fixCaronToBreve(r[2] ?? '');
        const vi = normalizeNfc(r[3] ?? '');
        const rule = normalizeNfc(r[5] ?? '');
        if (vi && dakTo) {
            addCount(countsBySource, 'SED1976_dialect');
            bilingualEntries.push({
                vi,
                xdRaw: tmr ? `${dakTo} / ${tmr}` : dakTo,
                xdNormalized: normalizeXoDangVariants(dakTo).dialectUnified,
                phonetic: '',
                exVi: '',
                exXd: '',
                topic: rule || 'Đối chiếu thổ ngữ',
                sourceId: 'SED1976_DIALECT',
                sourceDetail: `SED 1976 Bảng thổ ngữ (${rule})`,
                trustTier: 'A',
                dialectTag: 'DakTo ↔ Tou-mo-rong',
                clusterId: 'SMITH_CORPUS',
                wasRestoredFromVxd: false
            });
        }
    }

    const appWb = readXlsxWorkbook(options.targetPath);
    const appSheetConfigs = [
        { name: 'Tu_Dien', sourceId: 'TUDIEN_APP', dialectTag: 'Tu Mơ Rông / App (-ă/-ŏ)' },
        { name: 'Copy of Sheet1', sourceId: 'TUDIEN_COPYSHEET1', dialectTag: 'Chuyển thể VXD → TMR' },
        { name: 'Data.Củ', sourceId: 'TUDIEN_DATACU', dialectTag: 'Dữ liệu cũ (DakTo/TMR)' }
    ];

    for (const cfg of appSheetConfigs) {
        const rows = appWb.sheets.get(cfg.name) || [];
        for (let i = 1; i < rows.length; i += 1) {
            const r = rows[i];
            if (!r.some((c) => normalizeNfc(c) !== '')) continue;
            const excelRow = i + 1;
            const viRaw = normalizeNfc(r[0] ?? '');
            const xdRawOrig = normalizeNfc(r[1] ?? '');
            const phonetic = normalizeNfc(r[2] ?? '');
            const exViOrig = normalizeNfc(r[4] ?? '');
            const exXdOrig = normalizeNfc(r[5] ?? '');
            const topic = normalizeNfc(r[6] ?? '');
            const issues = detectFormattingIssues(r, cfg.name, false);

            const criticalBlockers = issues.filter((code) => (
                code === 'EMPTY_HEADWORD_VI'
                || code === 'EMPTY_TARGET_XD'
                || code === 'META_COMMENT_LEAK'
                || code === 'UNACCENTED_VIETNAMESE_LEAK'
                || code === 'IDENTICAL_VI_XD_POSSIBLE_UNTRANSLATED'
            ));

            if (criticalBlockers.length > 0) {
                quarantinedAppRecords.push({
                    sheetName: cfg.name,
                    excelRow,
                    vi: viRaw,
                    xd: xdRawOrig,
                    reasonCodes: criticalBlockers,
                    detail: xdRawOrig || exXdOrig || 'Thiếu trường bắt buộc'
                });
                continue;
            }

            let xdClean = fixCaronToBreve(xdRawOrig);
            let exViClean = fixCaronToBreve(exViOrig).replace(/[,;]+$/, '').trim();
            let exXdClean = fixCaronToBreve(exXdOrig).replace(/[,;]+$/, '').trim();
            let wasRestoredFromVxd = false;

            const restored = tryRestoreFromVxd(viRaw, xdClean, exViClean, exXdClean, vxdByVi);
            if (restored) {
                xdClean = restored.xd;
                exViClean = restored.exVi;
                exXdClean = restored.exXd;
                wasRestoredFromVxd = true;
            }

            if (issues.includes('TRUNCATED_HEADWORD_ELLIPSIS') && /(?:\.\.\.|…)$/.test(xdClean)) {
                quarantinedAppRecords.push({
                    sheetName: cfg.name,
                    excelRow,
                    vi: viRaw,
                    xd: xdClean,
                    reasonCodes: ['TRUNCATED_HEADWORD_UNRESTORED'],
                    detail: 'Mục từ bị cắt "..." chưa có bản đầy đủ để khôi phục'
                });
                continue;
            }

            addCount(countsBySource, `${cfg.sourceId}_vocab`);
            bilingualEntries.push({
                vi: viRaw,
                xdRaw: xdClean,
                xdNormalized: normalizeXoDangVariants(xdClean).dialectUnified,
                phonetic,
                exVi: /(?:\.\.\.|…)/.test(exViClean) ? '' : exViClean,
                exXd: /(?:\.\.\.|…)/.test(exXdClean) ? '' : exXdClean,
                topic,
                sourceId: cfg.sourceId,
                sourceDetail: `${cfg.name} dòng ${excelRow}${wasRestoredFromVxd ? ' (đã khôi phục từ VXD 2008)' : ''}`,
                trustTier: cfg.name === 'Copy of Sheet1' ? 'B' : 'B',
                dialectTag: cfg.dialectTag,
                clusterId: cfg.name === 'Copy of Sheet1' ? 'APP_COPYSHEET1' : 'APP_LOCAL',
                wasRestoredFromVxd
            });

            const sentenceUsable = exXdClean.length >= 6 && !/(?:\.\.\.|…)/.test(`${exXdClean} ${exViClean}`);
            if (sentenceUsable && exViClean) {
                addCount(countsBySource, `${cfg.sourceId}_sentences`);
                bilingualSentences.push({
                    xd: exXdClean,
                    vi: exViClean,
                    en: '',
                    sourceId: cfg.sourceId,
                    citation: `${cfg.name} dòng ${excelRow} (${viRaw})`,
                    trustTier: 'B',
                    dialectTag: cfg.dialectTag,
                    topicOrUnit: topic || viRaw,
                    wasRestoredFromVxd
                });
            }
        }
    }

    const sealangPath = path.join(options.cacheDir, 'sealang_sedang.tsv');
    if (fs.existsSync(sealangPath)) {
        for (const line of fs.readFileSync(sealangPath, 'utf8').split(/\r?\n/)) {
            const m = line.match(/id="([^"]+)"[^>]*>.*?<ipa[^>]*>([^<]+)<\/ipa>\s*<gloss>([^<]*)<\/gloss>/i);
            if (!m) continue;
            const id = normalizeNfc(m[1]);
            const ipa = normalizeNfc(m[2]);
            const gloss = normalizeNfc(m[3]);
            const sk = ipaToSkeleton(ipa);
            if (!sk || !gloss) continue;
            addCount(countsBySource, 'SEALANG_Smi2000');
            academicIpaEntries.push({
                xd: '',
                ipa,
                english: gloss,
                skeleton: sk,
                topicOrPos: id.split(':')[1] || '',
                sourceId: 'SEALANG_SMI2000',
                sourceDetail: `SEALANG ${id}`,
                trustTier: 'A',
                clusterId: 'SMITH_CORPUS'
            });
        }
    }

    const loadLexibankSedang = (formsFile, paramsFile, sourceId, label) => {
        const fPath = path.join(options.cacheDir, formsFile);
        if (!fs.existsSync(fPath)) return;
        const pMap = new Map();
        const pPath = path.join(options.cacheDir, paramsFile);
        if (fs.existsSync(pPath)) {
            for (const line of fs.readFileSync(pPath, 'utf8').split(/\r?\n/).slice(1)) {
                const c = splitCsvLine(line);
                if (c[0]) pMap.set(c[0], normalizeNfc(c[1] || c[3] || c[0]));
            }
        }
        for (const line of fs.readFileSync(fPath, 'utf8').split(/\r?\n/).slice(1)) {
            if (!line.trim()) continue;
            const c = splitCsvLine(line);
            const langId = normalizeNfc(c[2] ?? '');
            if (!/^sedang$/i.test(langId)) continue;
            const paramId = normalizeNfc(c[3] ?? '');
            const form = normalizeNfc(c[5] || c[4] || '');
            const sk = ipaToSkeleton(form);
            if (!sk) continue;
            addCount(countsBySource, sourceId);
            academicIpaEntries.push({
                xd: '',
                ipa: form,
                english: pMap.get(paramId) || paramId,
                skeleton: sk,
                topicOrPos: paramId,
                sourceId,
                sourceDetail: `${label} (${paramId})`,
                trustTier: 'A',
                clusterId: 'SMITH_CORPUS'
            });
        }
    };

    loadLexibankSedang('lexibank_sidwell_forms.csv', 'lexibank_sidwell_parameters.csv', 'LEXIBANK_SIDWELL', 'Lexibank Sidwell 2015');
    loadLexibankSedang('lexibank_peiros_forms.csv', 'lexibank_peiros_parameters.csv', 'LEXIBANK_PEIROS_SEDANG', 'Lexibank Peiros 2004');

    const kaikkiPath = path.join(options.cacheDir, 'kaikki_xodang.jsonl');
    if (fs.existsSync(kaikkiPath)) {
        for (const line of fs.readFileSync(kaikkiPath, 'utf8').split(/\r?\n/).filter(Boolean)) {
            try {
                const obj = JSON.parse(line);
                const word = fixCaronToBreve(obj.word ?? '');
                if (!word) continue;
                const pos = normalizeNfc(obj.pos_title || obj.pos || '');
                for (const sense of obj.senses || []) {
                    const glossVi = (sense.glosses || []).map((g) => normalizeNfc(g).replace(/\.$/, '')).filter(Boolean).join('; ');
                    if (!glossVi) continue;
                    const firstEx = Array.isArray(sense.examples) && sense.examples.length > 0 ? sense.examples[0] : null;
                    const exXd = firstEx ? fixCaronToBreve(firstEx.text ?? '') : '';
                    const exVi = firstEx ? normalizeNfc(firstEx.translation ?? '') : '';
                    addCount(countsBySource, 'WIKTIONARY_SED_vocab');
                    bilingualEntries.push({
                        vi: glossVi,
                        xdRaw: word,
                        xdNormalized: normalizeXoDangVariants(word).dialectUnified,
                        phonetic: '',
                        exVi,
                        exXd,
                        topic: pos,
                        sourceId: 'WIKTIONARY_SED',
                        sourceDetail: `vi.wiktionary/Kaikki (${pos || 'sed'})`,
                        trustTier: 'B',
                        dialectTag: 'Hỗn hợp VXD / VOV',
                        clusterId: 'WIKTIONARY',
                        wasRestoredFromVxd: false
                    });
                    if (exXd && exVi) {
                        addCount(countsBySource, 'WIKTIONARY_SED_sentences');
                        bilingualSentences.push({
                            xd: exXd,
                            vi: exVi,
                            en: '',
                            sourceId: 'WIKTIONARY_SED',
                            citation: `Wiktionary sed (${word})`,
                            trustTier: 'B',
                            dialectTag: 'VXD / VOV',
                            topicOrUnit: pos || word,
                            wasRestoredFromVxd: false
                        });
                    }
                }
            } catch {
            }
        }
    }

    const qdPath = path.join(options.cacheDir, 'qd748_kontum.html');
    if (fs.existsSync(qdPath)) {
        const rawHtml = fs.readFileSync(qdPath, 'utf8');
        const stripped = rawHtml
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<\/(?:p|tr|div|li|h\d)>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/[ \t]+/g, ' ');
        const xStart = stripped.indexOf('TIẾNG XÊ ĐĂNG', Math.max(0, stripped.indexOf('PHỤ LỤC 2') + 5000));
        const xEnd = stripped.indexOf('PHỤ LỤC 4', Math.max(0, xStart));
        if (xStart >= 0 && xEnd > xStart) {
            const xSection = stripped.slice(xStart, xEnd);
            const pairRe = /\b([A-Za-zÀ-Ỹà-ỹƠƯĐơưđƀ'‘’-]{1,}(?:[\s,/\-]+[A-Za-zÀ-Ỹà-ỹƠƯĐơưđƀ'‘’-]{1,}){0,5})\s*\(([^()]{2,40})\)/g;
            let pm;
            const qdSkip = /sau đây gọi tắt|nghe, nói|tiết|phút|chứng chỉ|kiểm tra|kết hợp|cơ quan|học viên|tự luận|quân đội|mẫu câu|chi tiết/i;
            while ((pm = pairRe.exec(xSection)) !== null) {
                let leftRaw = normalizeNfc(pm[1]).replace(/^[“"‘':\-–\s]+|[”"’',\s]+$/g, '').trim();
                const rightRaw = normalizeNfc(pm[2]).trim();
                if (!leftRaw || !rightRaw) continue;
                if (qdSkip.test(`${leftRaw} ${rightRaw}`)) continue;
                if (leftRaw === 'dế' && /ở giữa/i.test(rightRaw)) leftRaw = 'a dế';
                leftRaw = leftRaw.replace(/^.*?(?:hướng|sau|chỉ|như|cản|từ|lại|hỏi)\s*:\s*/i, '').trim();
                const looksXodang = /(?:ôh|kiklai|tilai|klai|kơ|tơ|pơ|mơ|a\s+dế|lơ|pa['‘]?mă|pa\s+êu|pa\s+pêng|ăthé|melua|xúa|chiang|hơté|rơpó|‘di’do|hma|u\s+lai|ti\s+hai|khu\s+|kơso\s+ah|dế\s+(?:ái|trôh))/i.test(leftRaw);
                if (!looksXodang) continue;
                addCount(countsBySource, 'QD748_KONTUM_2023');
                bilingualEntries.push({
                    vi: rightRaw,
                    xdRaw: fixCaronToBreve(leftRaw),
                    xdNormalized: normalizeXoDangVariants(leftRaw).dialectUnified,
                    phonetic: '',
                    exVi: '',
                    exXd: '',
                    topic: 'Khung QĐ 748/QĐ-UBND Kon Tum',
                    sourceId: 'QD748_KONTUM_2023',
                    sourceDetail: 'QĐ 748/QĐ-UBND (2023) Phụ lục 3',
                    trustTier: 'A',
                    dialectTag: 'Chuẩn giáo dục Kon Tum',
                    clusterId: 'QD748_CHINHDIU',
                    wasRestoredFromVxd: false
                });
            }
        }
    }

    const rosettaPath = path.join(options.cacheDir, 'rosetta_tdr.txt');
    if (fs.existsSync(rosettaPath)) {
        for (const line of fs.readFileSync(rosettaPath, 'utf8').split(/\r?\n/).filter(Boolean)) {
            const idx = line.indexOf(':');
            if (idx <= 0) continue;
            const glossEn = normalizeNfc(line.slice(0, idx).trim());
            const xdForm = normalizeNfc(line.slice(idx + 1).trim());
            if (!glossEn || !xdForm) continue;
            addCount(countsBySource, 'ROSETTA_TDR');
            subgroupEntries.push({
                subgroup: 'Tơ Đrá (Todrah)',
                isoOrCode: 'tdr',
                xdForm,
                glossEn,
                glossVi: '',
                protoForm: '',
                sourceId: 'ROSETTA_TDR_SWADESH',
                sourceDetail: 'Rosetta Project Swadesh 100 (tdr)',
                trustTier: 'A'
            });
        }
    }

    const cadongPath = path.join(options.cacheDir, 'cadong_quangngai.html');
    if (fs.existsSync(cadongPath)) {
        const html = fs.readFileSync(cadongPath, 'utf8');
        const bodyText = html
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/\s+/g, ' ');
        const mStart = bodyText.lastIndexOf('Dân tộc Ca Dong');
        if (mStart >= 0) {
            const snippet = bodyText.slice(mStart);
            const glossedPairRe = /\b([A-Za-zÀ-Ỹà-ỹƠƯĐơưđ'’\-]{2,}(?:\s+[A-Za-zÀ-Ỹà-ỹƠƯĐơưđ'’\-]{1,}){0,3})\s*\(([^()]{2,50})\)/g;
            let pm;
            const seenCd = new Set();
            const isCdRe = /^(?:deac\s|ha-lơi|ka-i\s*ling|ra-muông|ka-pen|ha-tu|ha-pong|ching|hơ-gâr|vroac|ra-đong|ra-ngoiq|a-vam|tờ-rưng|a-khung|plài|kraq|kiêc|kalêu|ra ngê)/i;
            while ((pm = glossedPairRe.exec(snippet)) !== null) {
                const left = normalizeNfc(pm[1]).trim();
                const right = normalizeNfc(pm[2]).trim();
                if (/^(?:số liệu|ngày|năm|huyện|tỉnh|xã|nay|tức|gồm)/i.test(right)) continue;
                let cdForm = '';
                let viMeaning = '';
                if (isCdRe.test(right)) {
                    cdForm = right;
                    viMeaning = left.replace(/^(?:loại|có|con|cái|như|là|và|gọi là)\s+/i, '').trim();
                } else if (isCdRe.test(left)) {
                    cdForm = left;
                    viMeaning = right;
                }
                if (cdForm && viMeaning && !seenCd.has(cdForm.toLowerCase())) {
                    seenCd.add(cdForm.toLowerCase());
                    addCount(countsBySource, 'CADONG_QUANGNGAI');
                    subgroupEntries.push({
                        subgroup: 'Ca Dong (Quảng Ngãi)',
                        isoOrCode: 'kxy',
                        xdForm: cdForm,
                        glossEn: '',
                        glossVi: viMeaning,
                        protoForm: '',
                        sourceId: 'CADONG_PORTAL_QN',
                        sourceDetail: 'Sở DT&TG Quảng Ngãi',
                        trustTier: 'B'
                    });
                }
            }
            const inlineCalledRe = /(?:gọi là|tên là)\s+([A-Za-zÀ-Ỹà-ỹđĐ'’\-\s–]{2,35}?)(?=[.,;(])/g;
            let im;
            while ((im = inlineCalledRe.exec(snippet)) !== null) {
                const candidate = normalizeNfc(im[1]).trim();
                if (isCdRe.test(candidate) && !seenCd.has(candidate.toLowerCase())) {
                    seenCd.add(candidate.toLowerCase());
                    const sliceBefore = snippet.slice(Math.max(0, im.index - 65), im.index);
                    const lastDelim = Math.max(sliceBefore.lastIndexOf('.'), sliceBefore.lastIndexOf(','), sliceBefore.lastIndexOf(';'));
                    const viCtx = normalizeNfc(lastDelim >= 0 ? sliceBefore.slice(lastDelim + 1) : sliceBefore).trim();
                    addCount(countsBySource, 'CADONG_QUANGNGAI');
                    subgroupEntries.push({
                        subgroup: 'Ca Dong (Quảng Ngãi)',
                        isoOrCode: 'kxy',
                        xdForm: candidate,
                        glossEn: '',
                        glossVi: viCtx,
                        protoForm: '',
                        sourceId: 'CADONG_PORTAL_QN',
                        sourceDetail: 'Sở DT&TG Quảng Ngãi',
                        trustTier: 'B'
                    });
                }
            }
        }
    }

    const wiktLivePath = path.join(options.cacheDir, 'wiktionary_live.json');
    if (fs.existsSync(wiktLivePath)) {
        try {
            const wLive = JSON.parse(fs.readFileSync(wiktLivePath, 'utf8'));
            for (const t of wLive?.categories?.['Thể_loại:Mục_từ_tiếng_Tơ_Đrá']?.titles || []) {
                if (t.startsWith('Thể loại:')) continue;
                addCount(countsBySource, 'WIKTIONARY_TDR_HEADWORDS');
                subgroupEntries.push({
                    subgroup: 'Tơ Đrá (Todrah)',
                    isoOrCode: 'tdr',
                    xdForm: normalizeNfc(t),
                    glossEn: '',
                    glossVi: '(Đầu mục Wiktionary tiếng Tơ Đrá — cần bổ sung nghĩa khi nạp chi tiết)',
                    protoForm: '',
                    sourceId: 'WIKTIONARY_TDR_LIVE',
                    sourceDetail: 'vi.wiktionary Thể loại:Mục từ tiếng Tơ Đrá',
                    trustTier: 'B'
                });
            }
            for (const t of wLive?.categories?.['Thể_loại:Mục_từ_tiếng_Mơ_Nâm']?.titles || []) {
                if (t.startsWith('Thể loại:')) continue;
                addCount(countsBySource, 'WIKTIONARY_MOO_HEADWORDS');
                subgroupEntries.push({
                    subgroup: 'Mơ Nâm (Monom)',
                    isoOrCode: 'moo',
                    xdForm: normalizeNfc(t),
                    glossEn: '',
                    glossVi: '(Đầu mục Wiktionary tiếng Mơ Nâm)',
                    protoForm: '',
                    sourceId: 'WIKTIONARY_MOO_LIVE',
                    sourceDetail: 'vi.wiktionary Thể loại:Mục từ tiếng Mơ Nâm',
                    trustTier: 'B'
                });
            }
        } catch {
        }
    }

    return {
        parsedAt: new Date().toISOString(),
        countsBySource,
        bilingualEntries,
        academicIpaEntries,
        subgroupEntries,
        bilingualSentences,
        quarantinedAppRecords,
        diagnostics
    };
}
