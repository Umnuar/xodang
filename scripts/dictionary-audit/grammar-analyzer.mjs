import fs from 'node:fs';
import path from 'node:path';
import { readXlsxWorkbook } from './xlsx-reader.mjs';
import { normalizeNfc, tokenizeXoDang } from './normalizer.mjs';

const FEATURE_SPECS = [
    { id: 'pron_1sg_a', category: 'Đại từ', label: 'Ngôi 1 số ít (á / áu)', regex: '(?:^|[^\\p{L}])(?:á|áu)(?=[^\\p{L}]|$)' },
    { id: 'pron_1du_excl_ma', category: 'Đại từ', label: 'Ngôi 1 đôi trừ (má)', regex: '(?:^|[^\\p{L}])má(?=[^\\p{L}]|$)' },
    { id: 'pron_1pl_excl_ngien', category: 'Đại từ', label: 'Ngôi 1 nhiều trừ (ngin/ngiên/ngian)', regex: '(?:^|[^\\p{L}])(?:ngin|ngiên|ngian|ngiĕn)(?=[^\\p{L}]|$)' },
    { id: 'pron_1du_incl_pa', category: 'Đại từ', label: 'Ngôi 1 đôi gộp (pá)', regex: '(?:^|[^\\p{L}])pá(?=[^\\p{L}]|$)' },
    { id: 'pron_1pl_incl_pi', category: 'Đại từ', label: 'Ngôi 1 nhiều gộp (pin/piên/pian)', regex: '(?:^|[^\\p{L}])(?:pin|piên|pian|piĕn)(?=[^\\p{L}]|$)' },
    { id: 'pron_2sg_eh', category: 'Đại từ', label: 'Ngôi 2 số ít (eh / êh)', regex: '(?:^|[^\\p{L}])(?:eh|êh)(?=[^\\p{L}]|$)' },
    { id: 'pron_2_po', category: 'Đại từ', label: 'Ngôi 2 đôi/nhiều (pó)', regex: '(?:^|[^\\p{L}])pó(?=[^\\p{L}]|$)' },
    { id: 'pron_3sg_ga', category: 'Đại từ', label: 'Ngôi 3 số ít & lặp chủ đề (gá)', regex: '(?:^|[^\\p{L}])gá(?=[^\\p{L}]|$)' },
    { id: 'pron_3du_prei', category: 'Đại từ', label: 'Ngôi 3 đôi (préi / prếi)', regex: '(?:^|[^\\p{L}])(?:préi|prếi)(?=[^\\p{L}]|$)' },
    { id: 'pron_3pl_vai', category: 'Đại từ', label: 'Ngôi 3 nhiều (vai / vâi)', regex: '(?:^|[^\\p{L}])(?:vai|vâi)(?=[^\\p{L}]|$)' },
    { id: 'pron_refl_xeh', category: 'Đại từ', label: 'Đồng sở chỉ / tự thân (xeh / xêh)', regex: '(?:^|[^\\p{L}])x[eê]h(?=[^\\p{L}]|$)' },
    { id: 'pron_poss_dei', category: 'Đại từ', label: 'Sở hữu trang trọng / tự thân (dêi)', regex: '(?:^|[^\\p{L}])dêi(?=[^\\p{L}]|$)' },
    { id: 'pron_recip_deipo', category: 'Đại từ', label: 'Tương hỗ (dêi pó / dêi rơpó)', regex: '(?:^|[^\\p{L}])dêi\\s+(?:rơ)?pó(?=[^\\p{L}]|$)' },
    { id: 'tam_perf_hiang', category: 'TAM', label: 'Đã / hoàn thành (hiáng/híêng/hiăng/hiă)', regex: '(?:^|[^\\p{L}])(?:hiáng|híêng|hiăng|hiă|hĭăng)(?=[^\\p{L}]|$)' },
    { id: 'tam_prog_de', category: 'TAM', label: 'Đang diễn tiến (dế)', regex: '(?:^|[^\\p{L}])dế(?=[^\\p{L}]|$)' },
    { id: 'tam_recent_neu', category: 'TAM', label: 'Vừa mới / nữa (neố / nếu / nếo)', regex: '(?:^|[^\\p{L}])(?:neố|nếu|nếo)(?=[^\\p{L}]|$)' },
    { id: 'tam_compl_klei', category: 'TAM', label: 'Xong / sau đó (klei / klêi)', regex: '(?:^|[^\\p{L}])(?:klei|klêi)(?=[^\\p{L}]|$)' },
    { id: 'tam_va', category: 'TAM', label: 'Muốn / sắp / để (va / vâ)', regex: '(?:^|[^\\p{L}])(?:va|vâ)(?=[^\\p{L}]|$)' },
    { id: 'tam_ko', category: 'TAM', label: 'Tương lai (kô)', regex: '(?:^|[^\\p{L}])kô(?=[^\\p{L}]|$)' },
    { id: 'mod_athe', category: 'Tình thái', label: 'Phải / cần (athế / thế)', regex: '(?:^|[^\\p{L}])(?:athế|thế)(?=[^\\p{L}]|$)' },
    { id: 'mod_khoh', category: 'Tình thái', label: 'Có thể / được (khoh)', regex: '(?:^|[^\\p{L}])khoh(?=[^\\p{L}]|$)' },
    { id: 'mod_chieng', category: 'Tình thái', label: 'Có thể / trở thành (chiêng / chiang / chiâng)', regex: '(?:^|[^\\p{L}])(?:chiêng|chiang|chiâng)(?=[^\\p{L}]|$)' },
    { id: 'mod_pang', category: 'Tình thái', label: 'Đủ sức / dám (páng)', regex: '(?:^|[^\\p{L}])páng(?=[^\\p{L}]|$)' },
    { id: 'mod_cha', category: 'Tình thái & Bị động', label: 'Đạt được / được hưởng (châ / cha)', regex: '(?:^|[^\\p{L}])(?:châ|cha)(?=[^\\p{L}]|$)' },
    { id: 'mod_xun', category: 'Tình thái', label: 'Cũng / Vẫn (xun / xuân / hơnun)', regex: '(?:^|[^\\p{L}])(?:xun|xuân|hơnun)(?=[^\\p{L}]|$)' },
    { id: 'neg_oh_ta', category: 'Phủ định', label: 'Phủ định (ôh tá / ôh ta)', regex: '(?:^|[^\\p{L}])ôh\\s+t(?:a|á|u)(?=[^\\p{L}]|$)' },
    { id: 'neg_oh_ti', category: 'Phủ định', label: 'Phủ định (ôh ti)', regex: '(?:^|[^\\p{L}])ôh\\s+ti(?=[^\\p{L}]|$)' },
    { id: 'neg_cop_xe', category: 'Phủ định', label: 'Phủ định định danh ((ôh) ta/ti xê)', regex: '(?:^|[^\\p{L}])(?:ôh\\s+)?t(?:a|á|i)\\s+xê(?=[^\\p{L}]|$)' },
    { id: 'neg_not_yet', category: 'Phủ định', label: 'Chưa (ta hài / ti hai / hai... iêh)', regex: '(?:^|[^\\p{L}])(?:t(?:a|á)\\s+hài|ti\\s+hai)(?=[^\\p{L}]|$)' },
    { id: 'neg_prohib', category: 'Phủ định', label: 'Cấm đoán (ma ta / pôi ta / pôu tá)', regex: '(?:^|[^\\p{L}])(?:ma\\s+ta|p[ôo][iu]\\s+t[aá])(?=[^\\p{L}]|$)' },
    { id: 'q_hom', category: 'Nghi vấn', label: 'Câu hỏi Có/Không ((a) hôm)', regex: '(?:^|[^\\p{L}])(?:a\\s+)?hôm(?=[^\\p{L}]|$)' },
    { id: 'q_kobo', category: 'Nghi vấn', label: 'Từ hỏi Ai (kơbố)', regex: '(?:^|[^\\p{L}])kơbố(?=[^\\p{L}]|$)' },
    { id: 'q_klai', category: 'Nghi vấn', label: 'Từ hỏi Cái gì / Nào (ki klai / klâi / kilai)', regex: '(?:^|[^\\p{L}])(?:ki\\s+kl[aâ]i|k[i]?l[aâ]i)(?=[^\\p{L}]|$)' },
    { id: 'q_u_lai', category: 'Nghi vấn', label: 'Từ hỏi Ở đâu (u lai / u lâi)', regex: '(?:^|[^\\p{L}])u\\s+l[aâ]i(?=[^\\p{L}]|$)' },
    { id: 'q_to_lai', category: 'Nghi vấn', label: 'Từ hỏi Bao nhiêu / Mấy (to lai / to lâi / tơkéa lai)', regex: '(?:^|[^\\p{L}])(?:to|tơkéa)\\s+l[aâ]i(?=[^\\p{L}]|$)' },
    { id: 'q_ti_lai', category: 'Nghi vấn', label: 'Từ hỏi Tại sao / Thế nào (ti lai / ti lâi)', regex: '(?:^|[^\\p{L}])ti\\s+l[aâ]i(?=[^\\p{L}]|$)' },
    { id: 'q_choice_lo', category: 'Nghi vấn', label: 'Câu hỏi lựa chọn (lo)', regex: '(?:^|[^\\p{L}])lo(?=[^\\p{L}]|$)' },
    { id: 'syn_rel_ki', category: 'Cú pháp', label: 'Từ quan hệ / xác định (ki)', regex: '(?:^|[^\\p{L}])ki(?=[^\\p{L}]|$)' },
    { id: 'syn_nom_todroang', category: 'Danh hóa', label: 'Danh hóa trừu tượng (tơdroăng / tơdróang / tơdroă)', regex: '(?:^|[^\\p{L}])tơdr(?:oăng|óang|ôang|oă)(?=[^\\p{L}]|$)' },
    { id: 'syn_nom_tua', category: 'Danh hóa', label: 'Danh hóa nơi chốn/người (túa)', regex: '(?:^|[^\\p{L}])túa(?=[^\\p{L}]|$)' },
    { id: 'syn_nom_ke', category: 'Danh hóa', label: 'Danh hóa sự vật (kế)', regex: '(?:^|[^\\p{L}])kế(?=[^\\p{L}]|$)' },
    { id: 'syn_pass_tro', category: 'Bị động', label: 'Bị động / chịu tác động (tro)', regex: '(?:^|[^\\p{L}])tro(?=[^\\p{L}]|$)' },
    { id: 'syn_res_i', category: 'Cú pháp', label: 'Tiểu từ kết quả / mục đích (i)', regex: '(?:^|[^\\p{L}])i(?=[^\\p{L}]|$)' },
    { id: 'quant_mau', category: 'Lượng từ', label: 'Chỉ số nhiều (mâu / mau)', regex: '(?:^|[^\\p{L}])(?:mâu|mau)(?=[^\\p{L}]|$)' },
    { id: 'quant_khu', category: 'Lượng từ', label: 'Loại từ / nhóm (khu)', regex: '(?:^|[^\\p{L}])khu(?=[^\\p{L}]|$)' },
    { id: 'quant_tum', category: 'Lượng từ', label: 'Tất cả / toàn thể (tâi tâng / tai tang / túm)', regex: '(?:^|[^\\p{L}])(?:tâi\\s+tâng|tai\\s+tang|túm)(?=[^\\p{L}]|$)' },
    { id: 'quant_rem', category: 'Lượng từ', label: 'Mỗi / mọi (rem / rêm / tơrêm)', regex: '(?:^|[^\\p{L}])(?:tơ)?r[eê]m(?=[^\\p{L}]|$)' },
    { id: 'corr_not_only', category: 'Câu phức', label: 'Không những... mà còn (ôh tá xê to ... mê ối)', regex: '(?:^|[^\\p{L}])ôh\\s+t[aá]\\s+xê\\s+(?:to|tô)[^.!?]*?mê\\s+(?:ối|xun)(?=[^\\p{L}]|$)' },
    { id: 'corr_re_re', category: 'Câu phức', label: 'Càng... càng... (rế ... rế ...)', regex: '(?:^|[^\\p{L}])rế(?=[^\\p{L}])[^.!?]*?(?:^|[^\\p{L}])rế(?=[^\\p{L}]|$)' },
    { id: 'corr_hloi_hloi', category: 'Câu phức', label: 'Vừa... vừa... (hlối ... hlối ...)', regex: '(?:^|[^\\p{L}])hlối(?=[^\\p{L}])[^.!?]*?(?:^|[^\\p{L}])hlối(?=[^\\p{L}]|$)' },
    { id: 'conj_tang', category: 'Liên từ', label: 'Điều kiện Nếu (tâng / tang)', regex: '(?:^|[^\\p{L}])(?:tâng|tang)(?=[^\\p{L}]|$)' },
    { id: 'conj_xua', category: 'Liên từ', label: 'Nguyên nhân Vì (xúa / xua)', regex: '(?:^|[^\\p{L}])x[uú]a(?=[^\\p{L}]|$)' },
    { id: 'conj_laga', category: 'Liên từ', label: 'Tương phản Nhưng / Tuy nhiên (laga)', regex: '(?:^|[^\\p{L}])laga(?=[^\\p{L}]|$)' },
    { id: 'conj_konom', category: 'Liên từ', label: 'Nhờ vào / Nhờ có (kơnôm)', regex: '(?:^|[^\\p{L}])kơnôm(?=[^\\p{L}]|$)' },
    { id: 'conj_melua', category: 'Liên từ', label: 'Nhượng bộ Dù / Tuy (me lua / méluâ)', regex: '(?:^|[^\\p{L}])(?:me\\s+lua|melua|méluâ)(?=[^\\p{L}]|$)' },
    { id: 'conj_bang', category: 'Giới từ & Liên từ', label: 'Đa năng Với / Và / Bằng (\'báng / \'bă / ƀă)', regex: '(?:^|[^\\p{L}])(?:\'báng|\'bă|ƀă|ƀáng)(?=[^\\p{L}]|$)' }
];

const ATTESTED_INFIX_WORDS = [
    'tơnok',
    'kơnep',
    'kơnang',
    'tơnap',
    'kơnea',
    'mơneng',
    'hơnia',
    'hơnóang',
    'kơnêa',
    'kơdrum',
    'kơnê',
    'tơná'
];

function cleanForPattern(text) {
    return normalizeNfc(text).replace(/[’‘`]/g, "'").replace(/ƀ/g, 'ƀ').toLowerCase();
}

function collectSentenceBuckets(options) {
    const vovPath = path.join(options.cacheDir, 'vov4_corpus.json');
    const vovSentences = [];
    const vovCategoryMap = new Map();
    let vovArticlesCount = 0;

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
        vovArticlesCount = articles.length;
        for (const art of articles) {
            const cat = normalizeNfc(art.category || 'khac');
            const title = normalizeNfc(art.title || '');
            const url = normalizeNfc(art.url || '');
            const sents = Array.isArray(art.sentences) ? art.sentences : [];
            let catEntry = vovCategoryMap.get(cat);
            if (!catEntry) {
                catEntry = { category: cat, articles: 0, sentences: 0, words: 0 };
                vovCategoryMap.set(cat, catEntry);
            }
            catEntry.articles += 1;
            catEntry.sentences += sents.length;
            catEntry.words += Number(art.wordCount || 0);
            for (const s of sents) {
                const xd = normalizeNfc(s);
                if (!xd) continue;
                vovSentences.push({
                    corpus: 'VOV4',
                    citation: title ? `VOV4 [${title}] (${url})` : `VOV4 (${url})`,
                    xd,
                    vi: ''
                });
            }
        }
    }

    const wbTarget = readXlsxWorkbook(options.targetPath);
    const tuDienSents = [];
    const copySheet1Sents = [];
    const dataCuSents = [];

    const extractSheetExamples = (sheetName, dest) => {
        const rows = wbTarget.sheets.get(sheetName) || [];
        for (let i = 1; i < rows.length; i += 1) {
            const r = rows[i];
            const vi = normalizeNfc(r[0] ?? '');
            const xdHead = normalizeNfc(r[1] ?? '');
            const exVi = normalizeNfc(r[4] ?? '');
            const exXd = normalizeNfc(r[5] ?? '');
            if (exXd) {
                dest.push({
                    corpus: 'TuDien_Xlsx',
                    subCorpus: sheetName,
                    citation: `${sheetName} dòng ${i + 1} (mục "${vi}")`,
                    xd: exXd,
                    vi: exVi
                });
            } else if (xdHead) {
                dest.push({
                    corpus: 'TuDien_Xlsx',
                    subCorpus: sheetName,
                    citation: `${sheetName} dòng ${i + 1} (mục từ)`,
                    xd: xdHead,
                    vi
                });
            }
        }
    };

    extractSheetExamples('Tu_Dien', tuDienSents);
    extractSheetExamples('Copy of Sheet1', copySheet1Sents);
    extractSheetExamples('Data.Củ', dataCuSents);

    const wbVxd = readXlsxWorkbook(options.vxd2008Path);
    const vxdSheet = wbVxd.sheets.get('Tu_Dien_Chi_Tiet') || [];
    const vxdSents = [];
    for (let i = 1; i < vxdSheet.length; i += 1) {
        const r = vxdSheet[i];
        const exXd = normalizeNfc(r[8] ?? '');
        const exVi = normalizeNfc(r[7] ?? '');
        if (!exXd) continue;
        vxdSents.push({
            corpus: 'VXD2008',
            citation: `VXD 2008 tr.${normalizeNfc(r[1] ?? '')} (${normalizeNfc(r[3] ?? '')})`,
            xd: exXd,
            vi: exVi
        });
    }

    const wbSed = readXlsxWorkbook(options.sed1976Path);
    const sedSheet = wbSed.sheets.get('Bai_Hoc_Hoi_Thoai') || [];
    const sedSents = [];
    for (let i = 1; i < sedSheet.length; i += 1) {
        const r = sedSheet[i];
        const xd = normalizeNfc(r[8] ?? '');
        const vi = normalizeNfc(r[9] ?? '');
        if (!xd) continue;
        sedSents.push({
            corpus: 'SED1976',
            citation: `SED 1976 B${normalizeNfc(r[3] ?? '')} tr.${normalizeNfc(r[2] ?? '')}`,
            xd,
            vi
        });
    }

    return {
        vovArticlesCount,
        vovCategoryMap,
        vovSentences,
        tuDienSents,
        copySheet1Sents,
        dataCuSents,
        vxdSents,
        sedSents
    };
}

function countWords(sentences) {
    let words = 0;
    for (const s of sentences) {
        words += tokenizeXoDang(s.xd).length;
    }
    return words;
}

function computeOrthographyStats(label, sentences) {
    const dakToRe = /\b(?:hiáng|híêng|máng|kóng|'báng|tơdróang|lóang|véang|kuán|pún)\b/gu;
    const tmrRe = /\b(?:hiăng|hiă|mă|kŏ|'bă|ƀă|tơdroăng|tơdroă|loă|veă|kuăn|kuĕ|pŭn|puĭ|mâu|châ|vâ|laga)\b/gu;
    const implosiveRe = /ƀ/g;
    const aposBRe = /'b/g;
    const caronRe = /[ěǒǎǐǔĚǑǍǏǓ]/g;

    let dakToNasalCount = 0;
    let tmrVovBreveGlottalCount = 0;
    let implosiveBBarCount = 0;
    let apostropheBCount = 0;
    let caronTypoCount = 0;

    for (const item of sentences) {
        const clean = normalizeNfc(item.xd).replace(/[’‘`]/g, "'");
        const low = clean.toLowerCase();
        dakToNasalCount += (low.match(dakToRe) || []).length;
        tmrVovBreveGlottalCount += (low.match(tmrRe) || []).length;
        implosiveBBarCount += (low.match(implosiveRe) || []).length;
        apostropheBCount += (low.match(aposBRe) || []).length;
        caronTypoCount += (clean.match(caronRe) || []).length;
    }

    return {
        corpus: label,
        sentenceOrRowCount: sentences.length,
        dakToNasalCount,
        tmrVovBreveGlottalCount,
        implosiveBBarCount,
        apostropheBCount,
        caronTypoCount
    };
}

export function analyzeGrammarCorpora(options) {
    const buckets = collectSentenceBuckets(options);
    const tuDienXlsxAll = [
        ...buckets.tuDienSents,
        ...buckets.copySheet1Sents,
        ...buckets.dataCuSents
    ];

    const compiledSpecs = FEATURE_SPECS.map((spec) => ({
        spec,
        re: new RegExp(spec.regex, 'giu'),
        counts: { VOV4: 0, TuDien_Xlsx: 0, VXD2008: 0, SED1976: 0, total: 0 },
        examples: []
    }));

    const scanList = [
        { corpusKey: 'VOV4', list: buckets.vovSentences },
        { corpusKey: 'TuDien_Xlsx', list: tuDienXlsxAll },
        { corpusKey: 'VXD2008', list: buckets.vxdSents },
        { corpusKey: 'SED1976', list: buckets.sedSents }
    ];

    const prefixDefs = ['pơ', 'mơ', 'tơ', 'lơ', 'kơ', 'rơ', 'hơ'];
    const prefixStats = new Map();
    for (const p of prefixDefs) {
        prefixStats.set(p, { vovTypes: new Set(), allTypes: new Set(), vovTokens: 0, tokenFreq: new Map() });
    }
    const infixMap = new Map();
    for (const w of ATTESTED_INFIX_WORDS) {
        infixMap.set(w, { countAll: 0, corpora: new Set() });
    }

    for (const { corpusKey, list } of scanList) {
        for (const item of list) {
            const lower = cleanForPattern(item.xd);
            for (const f of compiledSpecs) {
                f.re.lastIndex = 0;
                const matches = lower.match(f.re);
                if (matches && matches.length > 0) {
                    f.counts[corpusKey] += matches.length;
                    f.counts.total += matches.length;
                    if (
                        f.examples.filter((e) => e.corpus === corpusKey).length < 1
                        && f.examples.length < 3
                        && item.xd.length >= 12
                        && item.xd.length <= 220
                    ) {
                        f.examples.push({
                            corpus: corpusKey,
                            citation: item.citation,
                            xd: item.xd,
                            vi: item.vi
                        });
                    }
                }
            }

            for (const tok of tokenizeXoDang(lower)) {
                const bare = tok.replace(/^'/, '');
                if (bare.length >= 4) {
                    for (const p of prefixDefs) {
                        if (bare.startsWith(p) || bare.startsWith(`${p}-`)) {
                            const stat = prefixStats.get(p);
                            stat.allTypes.add(bare);
                            stat.tokenFreq.set(bare, (stat.tokenFreq.get(bare) || 0) + 1);
                            if (corpusKey === 'VOV4') {
                                stat.vovTypes.add(bare);
                                stat.vovTokens += 1;
                            }
                        }
                    }
                }
                if (infixMap.has(bare)) {
                    const entry = infixMap.get(bare);
                    entry.countAll += 1;
                    entry.corpora.add(corpusKey);
                }
            }
        }
    }

    const features = compiledSpecs.map((f) => ({
        id: f.spec.id,
        category: f.spec.category,
        label: f.spec.label,
        countsByCorpus: f.counts,
        examples: f.examples
    }));

    const affixes = prefixDefs.map((p) => {
        const s = prefixStats.get(p);
        const topExamples = [...s.tokenFreq.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([form, count]) => ({ form, count }));
        return {
            prefixOrInfix: `${p}-`,
            uniqueTypesVov4: s.vovTypes.size,
            totalTokensVov4: s.vovTokens,
            uniqueTypesAll: s.allTypes.size,
            topExamples
        };
    });

    const infixNominalizations = [...infixMap.entries()]
        .map(([form, data]) => ({
            form,
            countAll: data.countAll,
            corpora: [...data.corpora].sort()
        }))
        .sort((a, b) => b.countAll - a.countAll);

    const vovWords = [...buckets.vovCategoryMap.values()].reduce((acc, c) => acc + c.words, 0);
    const tuDienWords = countWords(buckets.tuDienSents);
    const copySheet1Words = countWords(buckets.copySheet1Sents);
    const dataCuWords = countWords(buckets.dataCuSents);
    const vxdWords = countWords(buckets.vxdSents);
    const sedWords = countWords(buckets.sedSents);

    return {
        analyzedAt: new Date().toISOString(),
        corpusTotals: {
            VOV4: {
                articles: buckets.vovArticlesCount,
                sentences: buckets.vovSentences.length,
                words: vovWords,
                byCategory: [...buckets.vovCategoryMap.values()].sort((a, b) => b.sentences - a.sentences)
            },
            Tu_Dien: { sentences: buckets.tuDienSents.length, words: tuDienWords },
            CopySheet1: { sentences: buckets.copySheet1Sents.length, words: copySheet1Words },
            DataCu: { sentences: buckets.dataCuSents.length, words: dataCuWords },
            TuDien_Xlsx: {
                sentences: tuDienXlsxAll.length,
                words: tuDienWords + copySheet1Words + dataCuWords
            },
            VXD2008: { sentences: buckets.vxdSents.length, words: vxdWords },
            SED1976: { sentences: buckets.sedSents.length, words: sedWords },
            grandTotalSentences: buckets.vovSentences.length + tuDienXlsxAll.length + buckets.vxdSents.length + buckets.sedSents.length,
            grandTotalWords: vovWords + tuDienWords + copySheet1Words + dataCuWords + vxdWords + sedWords
        },
        features,
        affixes,
        infixNominalizations,
        orthographyByCorpus: [
            computeOrthographyStats('VOV4', buckets.vovSentences),
            computeOrthographyStats('Tu_Dien', buckets.tuDienSents),
            computeOrthographyStats('CopySheet1', buckets.copySheet1Sents),
            computeOrthographyStats('Data.Củ', buckets.dataCuSents),
            computeOrthographyStats('VXD2008', buckets.vxdSents),
            computeOrthographyStats('SED1976', buckets.sedSents)
        ]
    };
}
