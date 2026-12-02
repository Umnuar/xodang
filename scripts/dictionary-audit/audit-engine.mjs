import fs from 'node:fs';
import path from 'node:path';
import { readXlsxWorkbook } from './xlsx-reader.mjs';
import {
    detectFormattingIssues,
    normalizeLookupKey,
    normalizeNfc,
    normalizeXoDangVariants,
    stripParentheticalNotes,
    stripToSkeleton,
    tokenizeXoDang
} from './normalizer.mjs';

function pushMapArray(map, key, val) {
    if (!key) return;
    let arr = map.get(key);
    if (!arr) {
        arr = [];
        map.set(key, arr);
    }
    arr.push(val);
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
    const cleaned = String(ipa ?? '')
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
    return cleaned;
}

function splitXdSubVariants(xdRaw) {
    const clean = stripParentheticalNotes(xdRaw)
        .replace(/["“”]/g, '')
        .trim();
    if (!clean) return [];
    const parts = clean
        .split(/[\/;,]|\s+hoặc\s+|\s+or\s+/i)
        .map((p) => p.replace(/\.+$/, '').trim())
        .filter((p) => p.length > 0 && !/^\.{2,}$/.test(p));
    const unique = [];
    const seen = new Set();
    for (const item of [clean.replace(/\.+$/, '').trim(), ...parts]) {
        if (item && !seen.has(item)) {
            seen.add(item);
            unique.push(item);
        }
    }
    return unique;
}

function addKnownTokenVariants(text, indices) {
    for (const tok of tokenizeXoDang(text)) {
        const vars = normalizeXoDangVariants(tok);
        if (vars.exact) indices.knownXdExact.add(vars.exact);
        if (vars.orthographyUnified) indices.knownXdUnified.add(vars.orthographyUnified);
        if (vars.dialectUnified) indices.knownXdUnified.add(vars.dialectUnified);
        if (vars.skeleton && vars.skeleton.length >= 2) indices.knownXdSkeleton.add(vars.skeleton);
    }
}

export function loadReferenceSources(options) {
    const vxdByVi = new Map();
    const vxdByXd = new Map();
    const sedSentences = [];
    const sedByToken = new Map();
    const sealangBySkeleton = new Map();
    const kaikkiByXd = new Map();
    const kaikkiByVi = new Map();
    const lexibankBySkeleton = new Map();
    const hadangBySkeleton = new Map();
    const vovByExact = new Map();
    const vovByUnified = new Map();
    const vovBySkeleton = new Map();
    const knownXdExact = new Set();
    const knownXdUnified = new Set();
    const knownXdSkeleton = new Set();

    const indices = {
        vxdRowsCount: 0,
        sedRowsCount: 0,
        sealangCount: 0,
        kaikkiCount: 0,
        sidwellSedangCount: 0,
        peirosSedangCount: 0,
        peirosHadangCount: 0,
        vovArticlesCount: 0,
        vovSentencesCount: 0,
        vovWordsCount: 0,
        vxdByVi,
        vxdByXd,
        sedSentences,
        sedByToken,
        sealangBySkeleton,
        kaikkiByXd,
        kaikkiByVi,
        lexibankBySkeleton,
        hadangBySkeleton,
        vovByExact,
        vovByUnified,
        vovBySkeleton,
        knownXdExact,
        knownXdUnified,
        knownXdSkeleton
    };

    const vxdWb = readXlsxWorkbook(options.vxd2008Path);
    const vxdSheet = vxdWb.sheets.get('Tu_Dien_Chi_Tiet') || [];
    for (let i = 1; i < vxdSheet.length; i += 1) {
        const r = vxdSheet[i];
        const vi = normalizeNfc(r[3] ?? '');
        const xd = normalizeNfc(r[6] ?? '');
        if (!vi && !xd) continue;
        indices.vxdRowsCount += 1;
        const entry = {
            source: 'VXD2008',
            vi,
            xd,
            page: normalizeNfc(r[1] ?? ''),
            exVi: normalizeNfc(r[7] ?? ''),
            exXd: normalizeNfc(r[8] ?? '')
        };
        const viKey = normalizeLookupKey(vi);
        if (viKey) pushMapArray(vxdByVi, viKey, entry);
        for (const vKey of viKey.split(/[,;/]/).map((s) => s.trim()).filter(Boolean)) {
            if (vKey !== viKey) pushMapArray(vxdByVi, vKey, entry);
        }
        for (const sub of splitXdSubVariants(xd)) {
            const vars = normalizeXoDangVariants(sub);
            for (const key of [vars.exact, vars.orthographyUnified, vars.dialectUnified, vars.skeleton]) {
                if (key) pushMapArray(vxdByXd, key, entry);
            }
        }
        addKnownTokenVariants(`${xd} ${entry.exXd}`, indices);
    }

    const sedWb = readXlsxWorkbook(options.sed1976Path);
    const sedSheet = sedWb.sheets.get('Bai_Hoc_Hoi_Thoai') || [];
    for (let i = 1; i < sedSheet.length; i += 1) {
        const r = sedSheet[i];
        const xd = normalizeNfc(r[8] ?? '');
        const vi = normalizeNfc(r[9] ?? '');
        const en = normalizeNfc(r[10] ?? '');
        if (!xd) continue;
        indices.sedRowsCount += 1;
        const entry = {
            source: 'SED1976',
            vi,
            xd,
            page: `tr.${normalizeNfc(r[2] ?? '')} (B${normalizeNfc(r[3] ?? '')})`,
            exVi: vi,
            exXd: xd,
            glossEn: en
        };
        sedSentences.push(entry);
        for (const tok of tokenizeXoDang(xd)) {
            const vars = normalizeXoDangVariants(tok);
            for (const k of [vars.exact, vars.orthographyUnified, vars.dialectUnified, vars.skeleton]) {
                if (k) pushMapArray(sedByToken, k, entry);
            }
        }
        addKnownTokenVariants(xd, indices);
    }
    const dialectSheet = sedWb.sheets.get('Doi_Chieu_Tho_Ngu') || [];
    for (let i = 1; i < dialectSheet.length; i += 1) {
        const r = dialectSheet[i];
        const dt = normalizeNfc(r[1] ?? '');
        const tmr = normalizeNfc(r[2] ?? '');
        const vi = normalizeNfc(r[3] ?? '');
        const en = normalizeNfc(r[4] ?? '');
        for (const form of [dt, tmr]) {
            if (!form) continue;
            const entry = {
                source: 'SED1976_DIALECT',
                vi,
                xd: form,
                page: 'Bảng đối chiếu thổ ngữ',
                exVi: `${dt} / ${tmr}`,
                exXd: form,
                glossEn: en
            };
            const vars = normalizeXoDangVariants(form);
            for (const k of [vars.exact, vars.orthographyUnified, vars.dialectUnified, vars.skeleton]) {
                if (k) pushMapArray(sedByToken, k, entry);
            }
            addKnownTokenVariants(form, indices);
        }
    }

    const sealangPath = path.join(options.cacheDir, 'sealang_sedang.tsv');
    if (fs.existsSync(sealangPath)) {
        const lines = fs.readFileSync(sealangPath, 'utf8').split(/\r?\n/);
        for (const line of lines) {
            const m = line.match(/id="([^"]+)"[^>]*>.*?<ipa[^>]*>([^<]+)<\/ipa>\s*<gloss>([^<]*)<\/gloss>/i);
            if (!m) continue;
            const id = normalizeNfc(m[1]);
            const ipa = normalizeNfc(m[2]);
            const gloss = normalizeNfc(m[3]);
            const sk = ipaToSkeleton(ipa);
            if (!sk) continue;
            indices.sealangCount += 1;
            const entry = {
                source: `SEALANG:${id}`,
                vi: '',
                xd: ipa,
                page: id,
                exVi: gloss,
                exXd: ipa,
                ipa,
                glossEn: gloss
            };
            pushMapArray(sealangBySkeleton, sk, entry);
        }
    }

    const kaikkiPath = path.join(options.cacheDir, 'kaikki_xodang.jsonl');
    if (fs.existsSync(kaikkiPath)) {
        const lines = fs.readFileSync(kaikkiPath, 'utf8').split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
            try {
                const obj = JSON.parse(line);
                const word = normalizeNfc(obj.word ?? '');
                if (!word) continue;
                indices.kaikkiCount += 1;
                const glosses = [];
                let firstExXd = '';
                let firstExVi = '';
                for (const sense of obj.senses || []) {
                    for (const g of sense.glosses || []) {
                        glosses.push(normalizeNfc(g));
                    }
                    if (!firstExXd && Array.isArray(sense.examples) && sense.examples.length > 0) {
                        firstExXd = normalizeNfc(sense.examples[0].text ?? '');
                        firstExVi = normalizeNfc(sense.examples[0].translation ?? '');
                    }
                }
                const entry = {
                    source: 'WIKTIONARY_SED',
                    vi: glosses.join('; '),
                    xd: word,
                    page: normalizeNfc(obj.pos_title ?? obj.pos ?? ''),
                    exVi: firstExVi,
                    exXd: firstExXd
                };
                const vars = normalizeXoDangVariants(word);
                for (const k of [vars.exact, vars.orthographyUnified, vars.dialectUnified, vars.skeleton]) {
                    if (k) pushMapArray(kaikkiByXd, k, entry);
                }
                for (const g of glosses) {
                    const gk = normalizeLookupKey(g);
                    if (gk) pushMapArray(kaikkiByVi, gk, entry);
                }
                addKnownTokenVariants(`${word} ${firstExXd}`, indices);
            } catch {
            }
        }
    }

    const loadLexibank = (formsFile, paramsFile, langPattern, sourceLabel, targetMap, counterKey) => {
        const fPath = path.join(options.cacheDir, formsFile);
        if (!fs.existsSync(fPath)) return;
        const paramGloss = new Map();
        const pPath = path.join(options.cacheDir, paramsFile);
        if (fs.existsSync(pPath)) {
            const pLines = fs.readFileSync(pPath, 'utf8').split(/\r?\n/).filter(Boolean);
            for (let i = 1; i < pLines.length; i += 1) {
                const cells = splitCsvLine(pLines[i]);
                if (cells[0]) {
                    paramGloss.set(cells[0], normalizeNfc(cells[1] || cells[3] || cells[0]));
                }
            }
        }
        const fLines = fs.readFileSync(fPath, 'utf8').split(/\r?\n/).filter(Boolean);
        for (let i = 1; i < fLines.length; i += 1) {
            const cells = splitCsvLine(fLines[i]);
            const langId = normalizeNfc(cells[2] ?? '');
            if (!langPattern.test(langId)) continue;
            const paramId = normalizeNfc(cells[3] ?? '');
            const form = normalizeNfc(cells[5] || cells[4] || '');
            const sk = ipaToSkeleton(form);
            if (!sk) continue;
            indices[counterKey] += 1;
            const glossEn = paramGloss.get(paramId) || paramId;
            pushMapArray(targetMap, sk, {
                source: `${sourceLabel}:${langId}`,
                vi: '',
                xd: form,
                page: paramId,
                exVi: glossEn,
                exXd: form,
                ipa: form,
                glossEn
            });
        }
    };

    loadLexibank(
        'lexibank_sidwell_forms.csv',
        'lexibank_sidwell_parameters.csv',
        /^sedang$/i,
        'LEXIBANK_SIDWELL',
        lexibankBySkeleton,
        'sidwellSedangCount'
    );
    loadLexibank(
        'lexibank_peiros_forms.csv',
        'lexibank_peiros_parameters.csv',
        /^sedang$/i,
        'LEXIBANK_PEIROS',
        lexibankBySkeleton,
        'peirosSedangCount'
    );
    loadLexibank(
        'lexibank_peiros_forms.csv',
        'lexibank_peiros_parameters.csv',
        /^hadang$/i,
        'LEXIBANK_PEIROS',
        hadangBySkeleton,
        'peirosHadangCount'
    );

    const vovPath = path.join(options.cacheDir, 'vov4_corpus.json');
    if (fs.existsSync(vovPath)) {
        const excludedMultimedia = new Set([
            'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
            'video-clip-hodrue-xuang-video-clip-ca-nhac',
            'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
        ]);
        const corpus = JSON.parse(fs.readFileSync(vovPath, 'utf8'));
        const articles = (Array.isArray(corpus.articles) ? corpus.articles : []).filter(
            (a) => !excludedMultimedia.has(normalizeNfc(a?.category || ''))
        );
        indices.vovArticlesCount = articles.length;
        indices.vovSentencesCount = articles.reduce((a, b) => a + (b.sentences?.length || 0), 0);
        indices.vovWordsCount = articles.reduce((a, b) => a + (b.wordCount || 0), 0);

        const bumpVov = (map, key, token, sentence, url, title) => {
            if (!key) return;
            const existing = map.get(key);
            if (existing) {
                existing.count += 1;
            } else {
                map.set(key, {
                    token,
                    count: 1,
                    sampleSentence: sentence,
                    sampleUrl: url,
                    sampleTitle: title
                });
            }
        };

        for (const art of articles) {
            const url = normalizeNfc(art.url ?? '');
            const title = normalizeNfc(art.title ?? '');
            for (const sent of art.sentences || []) {
                const sClean = normalizeNfc(sent);
                for (const tok of tokenizeXoDang(sClean)) {
                    const vars = normalizeXoDangVariants(tok);
                    if (vars.exact) {
                        bumpVov(vovByExact, vars.exact, tok, sClean, url, title);
                        knownXdExact.add(vars.exact);
                    }
                    if (vars.orthographyUnified) {
                        bumpVov(vovByUnified, vars.orthographyUnified, tok, sClean, url, title);
                        knownXdUnified.add(vars.orthographyUnified);
                    }
                    if (vars.dialectUnified && vars.dialectUnified !== vars.orthographyUnified) {
                        bumpVov(vovByUnified, vars.dialectUnified, tok, sClean, url, title);
                        knownXdUnified.add(vars.dialectUnified);
                    }
                    if (vars.skeleton && vars.skeleton.length >= 2) {
                        bumpVov(vovBySkeleton, vars.skeleton, tok, sClean, url, title);
                        knownXdSkeleton.add(vars.skeleton);
                    }
                }
            }
        }
    }

    return indices;
}

function viGlossWords(text) {
    return normalizeLookupKey(text)
        .replace(/\(.*?\)/g, ' ')
        .split(/[\s,;/()]+/)
        .filter((w) => w.length >= 2 && !['cái', 'con', 'sự', 'của', 'cho', 'và', 'là', 'bị', 'được', 'làm', 'người'].includes(w));
}

function checkVovCoverageForPhrase(phrase, indices) {
    const tokens = tokenizeXoDang(stripParentheticalNotes(phrase)).filter((t) => !/^\d+$/.test(t));
    if (tokens.length === 0) {
        return { matched: 0, total: 0, minCount: 0, totalHits: 0, matchMode: 'NONE' };
    }
    let exactHits = 0;
    let unifiedHits = 0;
    let totalCount = 0;
    let minCount = Infinity;

    for (const tok of tokens) {
        const vars = normalizeXoDangVariants(tok);
        const exInfo = indices.vovByExact.get(vars.exact);
        const uniInfo = indices.vovByUnified.get(vars.orthographyUnified) || indices.vovByUnified.get(vars.dialectUnified);
        const chosen = exInfo || uniInfo;
        if (exInfo) exactHits += 1;
        if (chosen) {
            unifiedHits += 1;
            totalCount += chosen.count;
            if (chosen.count < minCount) minCount = chosen.count;
        } else {
            minCount = 0;
        }
    }

    const matchMode = exactHits === tokens.length
        ? 'EXACT'
        : unifiedHits === tokens.length
            ? 'DIALECT_OR_ORTHO'
            : unifiedHits > 0
                ? 'PARTIAL'
                : 'NONE';

    return {
        matched: unifiedHits,
        total: tokens.length,
        minCount: minCount === Infinity ? 0 : minCount,
        totalHits: totalCount,
        matchMode
    };
}

function checkExampleCoverage(exXd, indices) {
    const tokens = tokenizeXoDang(exXd).filter((t) => !/^\d+$/.test(t));
    if (tokens.length === 0) return 'KHONG_CO_VI_DU';
    let hits = 0;
    for (const tok of tokens) {
        const vars = normalizeXoDangVariants(tok);
        if (
            indices.knownXdExact.has(vars.exact)
            || indices.knownXdUnified.has(vars.orthographyUnified)
            || indices.knownXdUnified.has(vars.dialectUnified)
            || (vars.skeleton.length >= 3 && indices.knownXdSkeleton.has(vars.skeleton))
        ) {
            hits += 1;
        }
    }
    const pct = Math.round((hits / tokens.length) * 100);
    return `${pct}% (${hits}/${tokens.length})`;
}

function stripViClassifierPrefix(viKey) {
    return viKey.replace(/^(?:con|cái|cây|quả|trái|sự|việc)\s+/, '').trim();
}

function getVxdEntriesForVi(viKey, indices) {
    if (!viKey) return [];
    const direct = indices.vxdByVi.get(viKey);
    if (direct && direct.length > 0) return direct;
    const bare = stripViClassifierPrefix(viKey);
    if (bare && bare !== viKey) {
        return indices.vxdByVi.get(bare) || [];
    }
    return [];
}

function findVxdRestoration(viRaw, xdRaw, indices) {
    const viKey = normalizeLookupKey(viRaw);
    if (!viKey) return '';
    const candidates = getVxdEntriesForVi(viKey, indices);
    if (candidates.length === 0) return '';
    const xdSk = stripToSkeleton(stripParentheticalNotes(xdRaw).replace(/\.+$/, ''));
    const best = candidates.find((c) => {
        const cSk = stripToSkeleton(c.xd);
        return xdSk && (cSk.startsWith(xdSk) || xdSk.startsWith(cSk));
    }) || candidates[0];
    if (!best) return '';
    const parts = [`VXD2008 tr.${best.page}: ${best.xd}`];
    if (best.exXd) {
        parts.push(`VD: "${best.exVi}" -> "${best.exXd}"`);
    }
    return parts.join(' | ');
}

function auditSingleDictionaryRow(sheetName, excelRow, row, indices) {
    const viRaw = normalizeNfc(row[0] ?? '');
    const xdRaw = normalizeNfc(row[1] ?? '');
    const phonRaw = normalizeNfc(row[2] ?? '');
    const audioOrPronounce = normalizeNfc(row[3] ?? '');
    const exViRaw = normalizeNfc(row[4] ?? '');
    const exXdRaw = normalizeNfc(row[5] ?? '');
    const topicRaw = normalizeNfc(row[6] ?? '');

    const issues = detectFormattingIssues(row, sheetName, false);
    const viKey = normalizeLookupKey(viRaw);
    const subVariants = splitXdSubVariants(xdRaw);

    const clusters = new Set();
    const evidenceNotes = [];
    let hasExactTierA = false;
    let neededDialectShift = false;
    let semanticWarning = '';

    const vxdForVi = getVxdEntriesForVi(viKey, indices);
    const bareViKey = stripViClassifierPrefix(viKey);
    for (const sub of subVariants) {
        const vars = normalizeXoDangVariants(sub);
        const byExact = indices.vxdByXd.get(vars.exact) || [];
        const byUni = [
            ...(indices.vxdByXd.get(vars.orthographyUnified) || []),
            ...(indices.vxdByXd.get(vars.dialectUnified) || [])
        ];
        const bySk = vars.skeleton.length >= 2 ? (indices.vxdByXd.get(vars.skeleton) || []) : [];

        const viMatchIn = (list) => list.find((e) => {
            const eVi = normalizeLookupKey(e.vi);
            if (!viKey || !eVi) return false;
            if (eVi === viKey || (bareViKey && eVi === bareViKey)) return true;
            const w1 = viGlossWords(viRaw);
            const w2 = viGlossWords(e.vi);
            return w1.some((w) => w2.includes(w));
        });

        const vxdExactViMatch = viMatchIn(byExact);
        const vxdUniViMatch = viMatchIn(byUni);
        const vxdSkViMatch = viMatchIn(bySk);

        if (vxdExactViMatch) {
            clusters.add('VXD2008');
            hasExactTierA = true;
            evidenceNotes.push(`VXD2008 tr.${vxdExactViMatch.page} (khớp trực tiếp "${vxdExactViMatch.xd}")`);
        } else if (vxdUniViMatch) {
            clusters.add('VXD2008');
            neededDialectShift = true;
            evidenceNotes.push(`VXD2008 tr.${vxdUniViMatch.page} (biến thể thổ ngữ/chính tả "${vxdUniViMatch.xd}")`);
        } else if (vxdSkViMatch) {
            clusters.add('VXD2008');
            neededDialectShift = true;
            evidenceNotes.push(`VXD2008 tr.${vxdSkViMatch.page} (gần âm/khung "${vxdSkViMatch.xd}")`);
        } else if (byExact.length > 0 || byUni.length > 0) {
            const alt = byExact[0] || byUni[0];
            clusters.add('VXD2008_FORM');
            evidenceNotes.push(`Từ XD "${sub}" có trong VXD2008 tr.${alt.page} nghĩa "${alt.vi}"`);
        }

        const toks = tokenizeXoDang(sub);
        if (toks.length === 1) {
            const tokVars = normalizeXoDangVariants(toks[0]);
            const sedExact = indices.sedByToken.get(tokVars.exact) || [];
            const sedUni = indices.sedByToken.get(tokVars.dialectUnified) || [];
            if (sedExact.length > 0) {
                clusters.add('SMITH_CORPUS');
                hasExactTierA = true;
                evidenceNotes.push(`SED1976 ${sedExact[0].page}`);
            } else if (sedUni.length > 0) {
                clusters.add('SMITH_CORPUS');
                neededDialectShift = true;
                evidenceNotes.push(`SED1976 ${sedUni[0].page} (quy đổi "${sedUni[0].xd}")`);
            }
        } else if (toks.length > 1) {
            const allInSed = toks.every((t) => {
                const tv = normalizeXoDangVariants(t);
                return indices.sedByToken.has(tv.exact) || indices.sedByToken.has(tv.dialectUnified);
            });
            if (allInSed) {
                clusters.add('SMITH_CORPUS');
                const firstTok = normalizeXoDangVariants(toks[0]);
                const sample = (indices.sedByToken.get(firstTok.exact) || indices.sedByToken.get(firstTok.dialectUnified) || [])[0];
                if (sample) evidenceNotes.push(`SED1976 (đủ thành tố tại ${sample.page})`);
            }
        }

        const sealangHits = vars.skeleton.length >= 2 ? (indices.sealangBySkeleton.get(vars.skeleton) || []) : [];
        if (sealangHits.length > 0) {
            clusters.add('SMITH_CORPUS');
            evidenceNotes.push(`SEALANG ${sealangHits[0].page} [/${sealangHits[0].ipa}/ "${sealangHits[0].glossEn}"]`);
        }

        const lexHits = vars.skeleton.length >= 2 ? (indices.lexibankBySkeleton.get(vars.skeleton) || []) : [];
        if (lexHits.length > 0) {
            clusters.add('SMITH_CORPUS');
            evidenceNotes.push(`${lexHits[0].source} [/${lexHits[0].ipa}/ "${lexHits[0].glossEn}"]`);
        }

        const hadangHits = vars.skeleton.length >= 2 ? (indices.hadangBySkeleton.get(vars.skeleton) || []) : [];
        if (hadangHits.length > 0) {
            evidenceNotes.push(`Tham khảo cận thân Hadang [/${hadangHits[0].ipa}/]`);
        }

        const kaikkiHits = indices.kaikkiByXd.get(vars.exact) || indices.kaikkiByXd.get(vars.dialectUnified) || [];
        if (kaikkiHits.length > 0) {
            clusters.add('WIKTIONARY');
            evidenceNotes.push(`Wiktionary sed ("${kaikkiHits[0].vi}")`);
        }
    }

    let bestVovCov = { matched: 0, total: 0, minCount: 0, totalHits: 0, matchMode: 'NONE' };
    for (const sub of subVariants) {
        const cov = checkVovCoverageForPhrase(sub, indices);
        if (cov.total > 0 && cov.matched === cov.total && (cov.minCount > bestVovCov.minCount || cov.matchMode === 'EXACT')) {
            bestVovCov = cov;
        } else if (bestVovCov.total === 0) {
            bestVovCov = cov;
        }
    }
    if (bestVovCov.total > 0 && bestVovCov.matched === bestVovCov.total && bestVovCov.minCount >= 2) {
        clusters.add('VOV4');
        if (bestVovCov.matchMode === 'EXACT' && bestVovCov.minCount >= 3) {
            hasExactTierA = true;
        } else if (bestVovCov.matchMode === 'DIALECT_OR_ORTHO') {
            neededDialectShift = true;
        }
        evidenceNotes.push(`VOV4 (${bestVovCov.matched}/${bestVovCov.total} từ xuất hiện >= ${bestVovCov.minCount} lần)`);
    } else if (bestVovCov.matched > 0) {
        evidenceNotes.push(`VOV4 bộ phận (${bestVovCov.matched}/${bestVovCov.total} từ)`);
    }

    if (
        vxdForVi.length > 0
        && !clusters.has('VXD2008')
        && !clusters.has('VOV4')
        && subVariants.length > 0
    ) {
        const firstSubVars = normalizeXoDangVariants(subVariants[0]);
        const otherVxd = indices.vxdByXd.get(firstSubVars.exact) || indices.vxdByXd.get(firstSubVars.dialectUnified) || [];
        if (otherVxd.length > 0) {
            const vxdMeanings = vxdForVi.slice(0, 2).map((x) => `${x.xd} (tr.${x.page})`).join('; ');
            const actualMeaning = `${otherVxd[0].vi} (tr.${otherVxd[0].page})`;
            semanticWarning = `CHU_Y_LECH_NGHIA_VXD2008: VXD cho "${viRaw}" dùng [${vxdMeanings}], còn "${subVariants[0]}" trong VXD nghĩa là "${actualMeaning}"`;
            issues.push('SEMANTIC_DIVERGENCE_VS_VXD2008');
        }
    }

    const independentTierA = ['VXD2008', 'SMITH_CORPUS', 'VOV4'].filter((c) => clusters.has(c));
    const hasCriticalError = issues.some((code) => (
        code === 'EMPTY_HEADWORD_VI'
        || code === 'EMPTY_TARGET_XD'
        || code === 'META_COMMENT_LEAK'
        || code === 'UNACCENTED_VIETNAMESE_LEAK'
        || code === 'IDENTICAL_VI_XD_POSSIBLE_UNTRANSLATED'
    ));
    const hasTechOrOrthoIssue = issues.some((code) => (
        code === 'TRUNCATED_HEADWORD_ELLIPSIS'
        || code === 'TRUNCATED_EXAMPLE_ELLIPSIS'
        || code === 'CARON_INSTEAD_OF_BREVE'
        || code === 'PARTIAL_EXAMPLE'
        || code === 'TRAILING_PUNCT_IN_EXAMPLE'
        || code === 'SEMANTIC_DIVERGENCE_VS_VXD2008'
    ));

    let verdict = 'CAN_THAM_DINH_BAN_NGU';
    if (hasCriticalError) {
        verdict = 'LOI_NGHIEM_TRONG';
    } else if (hasTechOrOrthoIssue || (independentTierA.length > 0 && neededDialectShift && !hasExactTierA)) {
        verdict = 'BIEN_THE_THO_NGU_HOAC_CHINH_TA';
    } else if (independentTierA.length >= 2 || (independentTierA.length === 1 && clusters.has('WIKTIONARY'))) {
        verdict = 'XAC_THUC_DA_NGUON';
    } else if (independentTierA.length === 1) {
        verdict = 'XAC_THUC_1_NGUON_A';
    }

    let priority = 'P2';
    if (verdict === 'LOI_NGHIEM_TRONG') {
        priority = 'P0';
    } else if (verdict === 'BIEN_THE_THO_NGU_HOAC_CHINH_TA' || issues.includes('SEMANTIC_DIVERGENCE_VS_VXD2008')) {
        priority = 'P1';
    } else if (verdict === 'XAC_THUC_DA_NGUON' || verdict === 'XAC_THUC_1_NGUON_A') {
        priority = issues.includes('MISSING_PHONETIC') || issues.includes('MISSING_TOPIC') ? 'P2' : 'P3';
    }

    const suggestions = [];
    if (issues.includes('EMPTY_HEADWORD_VI') || issues.includes('EMPTY_TARGET_XD')) {
        suggestions.push('Hàng bị khuyết cột từ khóa Việt hoặc Xơ Đăng; cần đối chiếu điền lại trước khi đưa vào app.');
    }
    if (issues.includes('META_COMMENT_LEAK')) {
        suggestions.push('Xóa ghi chú biên tập/lỗi sách bị lọt vào ô dữ liệu và nhập lại câu ví dụ chuẩn.');
    }
    if (issues.includes('CARON_INSTEAD_OF_BREVE')) {
        suggestions.push('Chuẩn hóa dấu phụ sai mã (ě/ǒ/ǎ/ǐ/ǔ caron -> ĕ/ŏ/ă/ĭ/ŭ breve) về chuẩn Unicode NFC.');
    }
    if (issues.includes('UNACCENTED_VIETNAMESE_LEAK')) {
        suggestions.push('Rà soát từ mượn tiếng Việt bị mất dấu hoặc Việt hóa sai chính tả (ví dụ -c thành -k).');
    }
    if (issues.includes('IDENTICAL_VI_XD_POSSIBLE_UNTRANSLATED')) {
        suggestions.push('Tiếng Việt và tiếng Xơ Đăng giống hệt nhau; kiểm tra xem có bị quên dịch không.');
    }
    if (issues.includes('TRUNCATED_HEADWORD_ELLIPSIS') || issues.includes('TRUNCATED_EXAMPLE_ELLIPSIS')) {
        const restored = findVxdRestoration(viRaw, xdRaw, indices);
        suggestions.push(restored ? `Khôi phục phần bị cắt "...": ${restored}` : 'Khôi phục phần văn bản bị cắt "..." từ bản gốc.');
    }
    if (issues.includes('TRAILING_PUNCT_IN_EXAMPLE')) {
        suggestions.push('Bỏ dấu phẩy/chấm phẩy thừa ở cuối ví dụ.');
    }
    if (semanticWarning) {
        suggestions.push(semanticWarning);
    }

    return {
        sheetName,
        excelRow,
        vi: viRaw,
        xd: xdRaw,
        phonetic: phonRaw,
        audioOrPronounce,
        exVi: exViRaw,
        exXd: exXdRaw,
        topic: topicRaw,
        verdict,
        priority,
        matchedClusters: [...clusters].sort(),
        sourceDetails: evidenceNotes.length > 0 ? evidenceNotes.slice(0, 4).join(' ; ') : 'Chưa khớp nguồn chuẩn ngoài',
        vovFrequency: bestVovCov.minCount,
        exampleCoverage: checkExampleCoverage(exXdRaw, indices),
        issueCodes: issues,
        suggestion: suggestions.join(' | ')
    };
}

function findMatchingMeaningsInReferences(optionText, targetViKey, indices) {
    const subs = splitXdSubVariants(optionText);
    const matchedEntries = [];
    for (const sub of subs) {
        const vars = normalizeXoDangVariants(sub);
        const hits = [
            ...(indices.vxdByXd.get(vars.exact) || []),
            ...(indices.vxdByXd.get(vars.dialectUnified) || []),
            ...(indices.kaikkiByXd.get(vars.exact) || []),
            ...(indices.kaikkiByXd.get(vars.dialectUnified) || [])
        ];
        for (const h of hits) matchedEntries.push(h);
    }
    const targetWords = viGlossWords(targetViKey);
    const matchesTarget = matchedEntries.some((h) => {
        const hv = normalizeLookupKey(h.vi);
        if (hv === targetViKey) return true;
        const hw = viGlossWords(h.vi);
        return targetWords.length > 0 && targetWords.every((w) => hw.includes(w));
    });
    const sedMatch = targetViKey
        ? indices.sedSentences.find((s) => {
            const sv = normalizeLookupKey(s.vi);
            return sv.includes(targetViKey) && splitXdSubVariants(optionText).some((sub) => {
                const subUni = normalizeXoDangVariants(sub).dialectUnified;
                return normalizeXoDangVariants(s.xd).dialectUnified.includes(subUni);
            });
        })
        : null;
    return {
        matchedEntries,
        matchesTarget: matchesTarget || Boolean(sedMatch)
    };
}

function auditQuizSheet(rows, localLexiconByVi, indices) {
    const results = [];
    for (let i = 1; i < rows.length; i += 1) {
        const r = rows[i];
        if (!r.some((c) => normalizeNfc(c) !== '')) continue;
        const tt = normalizeNfc(r[0] ?? '');
        const q = normalizeNfc(r[1] ?? '');
        const a = normalizeNfc(r[2] ?? '');
        const b = normalizeNfc(r[3] ?? '');
        const c = normalizeNfc(r[4] ?? '');
        const d = normalizeNfc(r[5] ?? '');
        const key = normalizeNfc(r[6] ?? '');
        const topic = normalizeNfc(r[7] ?? '');
        if (!q && !a) continue;

        const issues = [];
        const suggestions = [];
        if (key === 'A') {
            issues.push('QUIZ_ANSWER_KEY_ALWAYS_A');
        } else if (!['A', 'B', 'C', 'D'].includes(key)) {
            issues.push('QUIZ_INVALID_ANSWER_KEY');
        }
        if (/[ěǒǎǐǔĚǑǍǏǓ]/.test(`${a} ${b} ${c} ${d}`)) {
            issues.push('CARON_INSTEAD_OF_BREVE');
            suggestions.push('Sửa dấu caron (ě/ǒ/...) sang breve (ĕ/ŏ/...).');
        }

        const quotedMatch = q.match(/"([^"]+)"/);
        const extractedQuoted = quotedMatch ? normalizeNfc(quotedMatch[1]) : '';
        const isXdToViQuestion = Boolean(extractedQuoted) && /^[^"]*?"[^"]+"[^"]*?(?:có nghĩa là gì|thường dùng để chỉ ai)/i.test(q);
        const extractedVi = isXdToViQuestion ? a : extractedQuoted;
        const viKey = normalizeLookupKey(extractedVi);

        let aIsCorrectSemantic = false;
        let betterOptionLabel = '';
        if (isXdToViQuestion) {
            const xdCheck = viKey ? findMatchingMeaningsInReferences(extractedQuoted, viKey, indices) : { matchedEntries: [], matchesTarget: false };
            aIsCorrectSemantic = xdCheck.matchesTarget;
        } else {
            const aCheck = viKey ? findMatchingMeaningsInReferences(a, viKey, indices) : { matchedEntries: [], matchesTarget: false };
            if (aCheck.matchesTarget) {
                aIsCorrectSemantic = true;
            } else if (viKey && aCheck.matchedEntries.length > 0) {
                const altOptions = [
                    ['B', b],
                    ['C', c],
                    ['D', d]
                ];
                for (const [label, optText] of altOptions) {
                    if (!optText) continue;
                    const altCheck = findMatchingMeaningsInReferences(optText, viKey, indices);
                    if (altCheck.matchesTarget) {
                        betterOptionLabel = `${label} ("${optText}")`;
                        break;
                    }
                }
                if (betterOptionLabel) {
                    issues.push('QUIZ_WRONG_ANSWER_KEY');
                    const wrongMeaning = aCheck.matchedEntries[0].vi;
                    suggestions.push(
                        `SAI ĐÁP ÁN: Đề hỏi "${extractedQuoted}", đáp án A "${a}" thực chất nghĩa là "${wrongMeaning}"; phương án đúng trong đề là ${betterOptionLabel}!`
                    );
                }
            }
        }

        if (/^ku[eê][̆̀́̃]?\s+/i.test(a) && /(con vật|động vật)/i.test(topic)) {
            const bareNoun = a.replace(/^ku[eê][̆̀́̃]?\s+/i, '').trim();
            issues.push('UNVERIFIED_ANIMAL_PREFIX_KUE');
            suggestions.push(
                `Tiền tố "Kuê̆" không có trong VXD 2008 / SED 1976 / VOV4 (loại từ động vật chuẩn là "to", hoặc danh từ gốc "${bareNoun}").`
            );
        }

        if (/\b(hai\s+(pơ-tă|pŭn|pơ-tám|pún|tiếu))\b/i.test(`${a} ${b} ${c} ${d}`) && /thứ ngày/i.test(topic)) {
            if (/pơ-tă|pŭn/.test(a)) {
                issues.push('INCONSISTENT_ORTHOGRAPHY_TU_MO_RONG_VS_VXD');
            }
        }

        if (!a) {
            issues.push('QUIZ_EMPTY_TARGET_OPTION');
        }
        const xdPhraseToCheck = isXdToViQuestion ? extractedQuoted : a;
        const vovCov = checkVovCoverageForPhrase(xdPhraseToCheck, indices);
        const localHits = viKey ? (localLexiconByVi.get(viKey) || []) : [];
        const matchedSourcesList = [];
        if (aIsCorrectSemantic) matchedSourcesList.push('VXD2008/SED1976');
        if (vovCov.matched > 0 && vovCov.matched === vovCov.total) {
            matchedSourcesList.push(`VOV4(>=${vovCov.minCount})`);
        }
        if (localHits.length > 0) matchedSourcesList.push(`Nội bộ(${localHits[0].sheetName})`);

        let verdict = 'CAN_THAM_DINH_BAN_NGU';
        let priority = 'P2';
        if (issues.includes('QUIZ_WRONG_ANSWER_KEY') || issues.includes('QUIZ_EMPTY_TARGET_OPTION')) {
            verdict = 'LOI_NGHIEM_TRONG';
            priority = 'P0';
        } else if (issues.includes('CARON_INSTEAD_OF_BREVE') || issues.includes('UNVERIFIED_ANIMAL_PREFIX_KUE')) {
            verdict = 'BIEN_THE_THO_NGU_HOAC_CHINH_TA';
            priority = 'P1';
        } else if (aIsCorrectSemantic) {
            verdict = 'BIEN_THE_THO_NGU_HOAC_CHINH_TA';
            priority = 'P1';
            suggestions.push('Kiểm định nghĩa đúng nhưng 100% đáp án đều đặt ở cột A; cần xáo trộn vị trí đáp án.');
        } else {
            suggestions.push('Đảo vị trí đáp án A/B/C/D và xác minh thuật ngữ Xơ Đăng.');
        }

        results.push({
            excelRow: i + 1,
            tt,
            question: q,
            extractedVi,
            optionA: a,
            optionB: b,
            optionC: c,
            optionD: d,
            answerKey: key,
            topic,
            verdict,
            priority,
            matchedSources: matchedSourcesList.join(', ') || 'Chưa khớp trực tiếp',
            issueCodes: issues,
            suggestion: suggestions.join(' | ')
        });
    }
    return results;
}

function auditGameSheet(rows, indices) {
    const blocks = [
        { name: 'GAME LẬT Ô GHI NHỚ (B-E)', sttCol: 0, qCol: 1, ansCol: 2, dCols: [], levelCol: 3, topicCol: 4 },
        { name: 'MƯA TỪ VỰNG (F-M)', sttCol: 5, qCol: 6, ansCol: 7, dCols: [8, 9, 10], levelCol: 11, topicCol: 12 },
        { name: 'BẢO VỆ CỨ ĐIỂM (N-U)', sttCol: 13, qCol: 14, ansCol: 15, dCols: [16, 17, 18], levelCol: 19, topicCol: 20 },
        { name: 'GAME LẬT Ô GHI NHỚ 2 (V-AC)', sttCol: 21, qCol: 22, ansCol: 23, dCols: [24, 25, 26], levelCol: 27, topicCol: 28 }
    ];
    const results = [];
    for (const block of blocks) {
        for (let i = 2; i < rows.length; i += 1) {
            const r = rows[i];
            const stt = normalizeNfc(r[block.sttCol] ?? '');
            const q = normalizeNfc(r[block.qCol] ?? '');
            const ans = normalizeNfc(r[block.ansCol] ?? '');
            const distractors = block.dCols.map((c) => normalizeNfc(r[c] ?? '')).filter(Boolean).join(' | ');
            const level = normalizeNfc(r[block.levelCol] ?? '');
            const topic = normalizeNfc(r[block.topicCol] ?? '');
            if (!q && !ans && !distractors && !topic) continue;

            const issues = [];
            const suggestions = [];
            if (!q) {
                issues.push('GAME_MISSING_QUESTION');
                suggestions.push('Ô Câu hỏi bị bỏ trống dù có phương án đáp án; cần bổ sung hoặc xóa dòng.');
            }
            if (!ans) {
                issues.push('GAME_MISSING_ANSWER');
            }
            if (/^\d{3,4}$/.test(stt)) {
                issues.push('GAME_CORRUPTED_STT_ID');
                suggestions.push(`Cột STT chứa mã số bất thường (${stt}), nghi đè ID từ điển.`);
            }
            if (/\b(hoa hoc|sinh hok|the duc|le khai giang|hai tot nghiep)\b/i.test(`${ans} ${distractors}`)) {
                issues.push('UNACCENTED_VIETNAMESE_LEAK');
                suggestions.push('Chứa từ mượn tiếng Việt bị mất dấu hoặc lỗi chính tả (-k thay -c).');
            }
            if (/[ěǒǎǐǔĚǑǍǏǓ]/.test(`${ans} ${distractors}`)) {
                issues.push('CARON_INSTEAD_OF_BREVE');
            }
            if (/^ku[eê][̆̀́̃]?\s+/i.test(ans)) {
                issues.push('UNVERIFIED_ANIMAL_PREFIX_KUE');
                suggestions.push('Kiểm tra tiền tố động vật "Kuê̆" (khác loại từ chuẩn "to").');
            }
            if (block.dCols.length > 0) {
                issues.push('GAME_FIRST_COLUMN_ANSWER_BIAS');
            }

            const quoted = q.match(/"([^"]+)"/)?.[1] || '';
            const isXdToVi = Boolean(quoted) && /^[^"]*?"[^"]+"[^"]*?(?:có nghĩa là gì|thường dùng để chỉ ai)/i.test(q);
            const viKey = normalizeLookupKey(isXdToVi ? ans : quoted);
            const xdToCheck = isXdToVi ? quoted : ans;
            const vovCov = checkVovCoverageForPhrase(xdToCheck, indices);
            const semantic = viKey ? findMatchingMeaningsInReferences(xdToCheck, viKey, indices) : { matchesTarget: false };
            const matchedSources = [];
            if (semantic.matchesTarget) matchedSources.push('VXD2008/SED1976');
            if (vovCov.matched > 0 && vovCov.matched === vovCov.total) matchedSources.push(`VOV4(>=${vovCov.minCount})`);

            let verdict = 'CAN_THAM_DINH_BAN_NGU';
            let priority = 'P2';
            if (issues.includes('GAME_MISSING_QUESTION') || issues.includes('GAME_MISSING_ANSWER') || issues.includes('UNACCENTED_VIETNAMESE_LEAK')) {
                verdict = 'LOI_NGHIEM_TRONG';
                priority = 'P0';
            } else if (issues.includes('GAME_CORRUPTED_STT_ID') || issues.includes('CARON_INSTEAD_OF_BREVE') || issues.includes('UNVERIFIED_ANIMAL_PREFIX_KUE')) {
                verdict = 'BIEN_THE_THO_NGU_HOAC_CHINH_TA';
                priority = 'P1';
            } else if (semantic.matchesTarget || matchedSources.length > 0) {
                verdict = 'XAC_THUC_1_NGUON_A';
                priority = 'P3';
            }

            results.push({
                subGame: block.name,
                excelRow: i + 1,
                stt,
                question: q,
                correctAnswer: ans,
                distractors,
                level,
                topic,
                verdict,
                priority,
                matchedSources: matchedSources.join(', ') || 'Chưa khớp trực tiếp',
                issueCodes: issues,
                suggestion: suggestions.join(' | ')
            });
        }
    }
    return results;
}

function auditChatSheet(rows, tuDienCount) {
    const results = [];
    for (let i = 1; i < rows.length; i += 1) {
        const r = rows[i];
        const q = normalizeNfc(r[0] ?? '');
        const a = normalizeNfc(r[1] ?? '');
        if (!q && !a) continue;
        const issues = [];
        const notes = [];
        if (!q || !a) {
            issues.push('CHAT_INCOMPLETE_PAIR');
        }
        const numMatch = a.match(/(\d[\d.,]*)\s*(mục từ|từ vựng|câu hỏi|câu)/i);
        if (numMatch) {
            notes.push(`Câu trả lời nhắc số liệu "${numMatch[0]}" (Tu_Dien thực tế: ${tuDienCount} hàng)`);
        }
        results.push({
            excelRow: i + 1,
            question: q,
            answer: a,
            verdict: issues.length > 0 ? 'LOI_NGHIEM_TRONG' : 'XAC_THUC_1_NGUON_A',
            priority: issues.length > 0 ? 'P0' : 'P3',
            issueCodes: issues,
            note: notes.join('; ') || 'Hợp lệ về cấu trúc hỏi đáp hệ thống'
        });
    }
    return results;
}

function summarizeSheet(sheetName, items, headerIssues) {
    const verdictCounts = {};
    const priorityCounts = {};
    const issueCounts = {};
    for (const item of items) {
        verdictCounts[item.verdict] = (verdictCounts[item.verdict] || 0) + 1;
        priorityCounts[item.priority] = (priorityCounts[item.priority] || 0) + 1;
        for (const code of item.issueCodes) {
            issueCounts[code] = (issueCounts[code] || 0) + 1;
        }
    }
    for (const h of headerIssues) {
        issueCounts[h] = (issueCounts[h] || 0) + 1;
    }
    return {
        sheetName,
        totalDataRows: items.length,
        headerIssues,
        verdictCounts,
        priorityCounts,
        issueCounts
    };
}

export function runFullWorkbookAudit(options) {
    const indices = loadReferenceSources(options);
    const wb = readXlsxWorkbook(options.targetPath);

    const tuDienSheet = wb.sheets.get('Tu_Dien') || [];
    const copySheet1 = wb.sheets.get('Copy of Sheet1') || [];
    const dataCuSheet = wb.sheets.get('Data.Củ') || [];
    const tracNghiemSheet = wb.sheets.get('Data_Tracnghiem') || [];
    const gameSheet = wb.sheets.get('Game') || [];
    const chatSheet = wb.sheets.get('Data_Chat') || [];

    const tuDienHeaderIssues = tuDienSheet[0] ? detectFormattingIssues(tuDienSheet[0], 'Tu_Dien', true) : [];
    const tuDienRows = [];
    for (let i = 1; i < tuDienSheet.length; i += 1) {
        const r = tuDienSheet[i];
        if (!r.some((c) => normalizeNfc(c) !== '')) continue;
        tuDienRows.push(auditSingleDictionaryRow('Tu_Dien', i + 1, r, indices));
    }

    const copySheet1Rows = [];
    for (let i = 1; i < copySheet1.length; i += 1) {
        const r = copySheet1[i];
        if (!r.some((c) => normalizeNfc(c) !== '')) continue;
        copySheet1Rows.push(auditSingleDictionaryRow('Copy of Sheet1', i + 1, r, indices));
    }

    const dataCuRows = [];
    for (let i = 1; i < dataCuSheet.length; i += 1) {
        const r = dataCuSheet[i];
        if (!r.some((c) => normalizeNfc(c) !== '')) continue;
        dataCuRows.push(auditSingleDictionaryRow('Data.Củ', i + 1, r, indices));
    }

    const localLexiconByVi = new Map();
    for (const row of [...tuDienRows, ...copySheet1Rows, ...dataCuRows]) {
        const k = normalizeLookupKey(row.vi);
        if (k) pushMapArray(localLexiconByVi, k, row);
    }

    const quizRows = auditQuizSheet(tracNghiemSheet, localLexiconByVi, indices);
    const gameRows = auditGameSheet(gameSheet, indices);
    const chatRows = auditChatSheet(chatSheet, tuDienRows.length);

    const keySetAndDupCount = (items) => {
        const set = new Set();
        let dupCount = 0;
        for (const item of items) {
            const k = normalizeLookupKey(item.vi);
            if (!k) continue;
            if (set.has(k)) dupCount += 1;
            set.add(k);
        }
        return { set, dupCount };
    };

    const tdKeys = keySetAndDupCount(tuDienRows);
    const csKeys = keySetAndDupCount(copySheet1Rows);
    const dcKeys = keySetAndDupCount(dataCuRows);

    const countOverlap = (a, b) => {
        let count = 0;
        for (const k of a) {
            if (b.has(k)) count += 1;
        }
        return count;
    };

    const gameHeaderIssues = [];
    if (gameSheet[1] && normalizeNfc(gameSheet[1][21] ?? '') === 'STT' && normalizeNfc(gameSheet[1][22] ?? '') === 'STT') {
        gameHeaderIssues.push('GAME_BLOCK4_SHIFTED_HEADER');
    }

    return {
        workbookPath: options.targetPath,
        auditedAt: new Date().toISOString(),
        referenceStats: {
            vxdRowsCount: indices.vxdRowsCount,
            sedRowsCount: indices.sedRowsCount,
            sealangCount: indices.sealangCount,
            kaikkiCount: indices.kaikkiCount,
            sidwellSedangCount: indices.sidwellSedangCount,
            peirosSedangCount: indices.peirosSedangCount,
            peirosHadangCount: indices.peirosHadangCount,
            vovArticlesCount: indices.vovArticlesCount,
            vovSentencesCount: indices.vovSentencesCount,
            vovWordsCount: indices.vovWordsCount
        },
        sheetSummaries: [
            summarizeSheet('Tu_Dien', tuDienRows, tuDienHeaderIssues),
            summarizeSheet('Copy of Sheet1', copySheet1Rows, []),
            summarizeSheet('Data.Củ', dataCuRows, []),
            summarizeSheet('Data_Tracnghiem', quizRows, []),
            summarizeSheet('Game', gameRows, gameHeaderIssues),
            summarizeSheet('Data_Chat', chatRows, [])
        ],
        tuDienRows,
        copySheet1Rows,
        dataCuRows,
        quizRows,
        gameRows,
        chatRows,
        crossSheetDuplicates: {
            tuDienInVxdByVi: tuDienRows.filter((r) => getVxdEntriesForVi(normalizeLookupKey(r.vi), indices).length > 0).length,
            copySheet1InVxdByVi: copySheet1Rows.filter((r) => getVxdEntriesForVi(normalizeLookupKey(r.vi), indices).length > 0).length,
            dataCuInVxdByVi: dataCuRows.filter((r) => getVxdEntriesForVi(normalizeLookupKey(r.vi), indices).length > 0).length,
            tuDienOverlapCopySheet1: countOverlap(tdKeys.set, csKeys.set),
            tuDienOverlapDataCu: countOverlap(tdKeys.set, dcKeys.set),
            copySheet1OverlapDataCu: countOverlap(csKeys.set, dcKeys.set),
            dataCuInternalDuplicateViCount: dcKeys.dupCount,
            tuDienInternalDuplicateViCount: tdKeys.dupCount,
            copySheet1InternalDuplicateViCount: csKeys.dupCount
        }
    };
}
