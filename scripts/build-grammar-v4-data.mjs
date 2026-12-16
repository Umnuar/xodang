import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeVov4LegacyEncoding } from './dictionary-merge/vov4-corpus-io.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const DEFAULT_ANALYSIS_DIR = path.resolve(
    process.env.VOV4_ANALYSIS_DIR || 'C:\\Users\\umnuar\\Downloads\\tudien-main\\data-cache\\vov4-full\\analysis'
);
const DEFAULT_OUT_PATH = path.join(REPO_ROOT, 'public', 'data', 'grammar-v4.json');

const CARON_TO_BREVE = {
    'ǎ': 'ă',
    'Ǎ': 'Ă',
    'ě': 'ĕ',
    'Ě': 'Ĕ',
    'ǐ': 'ĭ',
    'Ǐ': 'Ĭ',
    'ǒ': 'ŏ',
    'Ǒ': 'Ŏ',
    'ǔ': 'ŭ',
    'Ǔ': 'Ŭ'
};

function sanitizeExample(raw, maxLen = 160) {
    if (!raw || typeof raw !== 'string') return '';
    let text = normalizeVov4LegacyEncoding(raw)
        .replace(/[ǎǍěĚǐǏǒǑǔǓ]/g, (ch) => CARON_TO_BREVE[ch] || ch)
        .replace(/^[\s\-–—•"“”']+/, '')
        .replace(/\s+/g, ' ')
        .trim();

    // Remove stray unbalanced trailing/leading quote marks
    if ((text.match(/[“”"]/g) || []).length === 1) {
        text = text.replace(/[“”"]/g, '').trim();
    }

    if (text.length > maxLen) {
        const sliced = text.slice(0, maxLen - 1);
        const lastSpace = sliced.lastIndexOf(' ');
        const cut = lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced;
        text = `${cut.replace(/[,;:.\s]+$/, '')}…`;
    }
    return text.normalize('NFC');
}

function isCleanExample(raw) {
    if (!raw || typeof raw !== 'string') return false;
    const cleaned = sanitizeExample(raw);
    if (cleaned.length < 8) return false;
    // Reject noisy legacy OCR/IME symbols or URLs or multi-variant pipe dumps
    if (/[#^~\\|<>]|https?:\/\/|&[a-zA-Z0-9#]+;/.test(cleaned)) return false;
    return true;
}

function pickFeatureExample(feature, fallback = '') {
    const examples = Array.isArray(feature?.examples) ? feature.examples : [];
    // Prefer short, clean VOV4 example first, then clean dictionary/SED example
    const preferred = [
        ...examples.filter((e) => e.corpus === 'VOV4'),
        ...examples.filter((e) => e.corpus !== 'VOV4')
    ];
    for (const ex of preferred) {
        const candidate = ex?.xd || '';
        if (isCleanExample(candidate)) {
            const clean = sanitizeExample(candidate, 115);
            if (clean.length <= 120) return clean;
        }
    }
    return sanitizeExample(fallback, 115);
}

function pickSvcExample(item, fallback = '') {
    if (isCleanExample(item?.sampleSentence)) {
        return sanitizeExample(item.sampleSentence, 115);
    }
    return sanitizeExample(fallback, 115);
}

export function buildGrammarV4Data(options = {}) {
    const analysisDir = path.resolve(options.analysisDir || DEFAULT_ANALYSIS_DIR);
    const outPath = path.resolve(options.outPath || DEFAULT_OUT_PATH);

    const statsPath = path.join(analysisDir, 'grammar_v4_stats.json');
    const summaryPath = path.join(analysisDir, 'vov4-full-summary.json');
    const kwicPath = path.join(analysisDir, 'vov4-kwic-candidates.json');

    const stats = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
    const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
    const kwic = JSON.parse(fs.readFileSync(kwicPath, 'utf8'));

    const featureMap = new Map((stats.features || []).map((f) => [f.id, f]));
    const affixMap = new Map((stats.affixes || []).map((a) => [a.prefixOrInfix, a]));
    const genreMap = new Map((stats.genreComparison?.metrics || []).map((m) => [m.id, m]));
    const vov4Ortho = (stats.orthographyByCorpus || []).find((c) => c.corpus === 'VOV4') || {};

    const fCount = (id) => Number(featureMap.get(id)?.countsByCorpus?.VOV4 ?? 0);
    const fRule = (id, label, form, meaning, fallbackExample = '') => ({
        label,
        form,
        meaning,
        countVov4: fCount(id),
        example: pickFeatureExample(featureMap.get(id), fallbackExample)
    });

    const yearBounds = stats.diachronicByYear?.yearRange || [2015, 2026];
    const corpusScale = {
        vov4Articles: stats.corpusTotals.VOV4.articles,
        vov4Sentences: stats.corpusTotals.VOV4.sentences,
        vov4Words: stats.corpusTotals.VOV4.words,
        vov4WithAudio: summary.totals.articlesWithAudio,
        vov4AudioRatePct: summary.totals.audioArticleRatePct,
        totalUnits: stats.corpusTotals.grandTotalSentences,
        totalWords: stats.corpusTotals.grandTotalWords,
        yearRange: `${yearBounds[0]}–${yearBounds[1]}`,
        featuresCount: (stats.features || []).length,
        uniqueTypes: summary.coverage.corpusUniqueTokens,
        kwicCandidates: kwic.stats.totalCandidates
    };

    const aiRules = [
        'Trật tự cụm danh từ (NP): [Lượng từ (mâu/rêm/tâi tâng)] + [Số + Loại từ (to)] + Danh từ trung tâm + [Định ngữ] + [Sở hữu (dêi + N)] + [Mệnh đề quan hệ (ki + VP)] + [Chỉ định (kố/me/tá)].',
        'Trật tự cụm động từ (VP): pvAdv + vPt (phủ định/tồn tại) + pVb (tình thái/TAM) + Động từ chuỗi (V₁-V₂-V₃) + [NP] + [i + kết quả].',
        'Thì–Thể–Tình thái (TAM) đứng trước động từ: vâ (muốn/sắp/để), hiăng (đã), châ (được), cho (hệ từ định danh), nếo (vừa mới), xuân (cũng), athế/thế (phải/cần), kô (sẽ), chiâng (có thể/thành), pơtối (tiếp tục), dế (đang).',
        'Động từ chuỗi (SVC) bậc 2 và bậc 3 nối trực tiếp không cần liên từ: pêi cheăng, pêi pro, lăm troh, pơkuâ hnê ngăn, tối ăm ’nâi, kâ rêh ối, pêi pro tro, pơtối rak vế.',
        'Bị động chia đôi theo sắc thái: châ + V diễn đạt bị động tích cực/hưởng lợi ("được"), tro + V diễn đạt chịu tác động bất lợi ("bị") hoặc đạt chuẩn.',
        'Danh hóa 3 hình vị chọn theo ngữ nghĩa: tơdroăng (sự việc, chương trình), túa (mô hình, bản sắc, nơi chốn), kế (vật thể, công cụ).',
        'Phủ định phân biệt rõ vai trò: ôh tá + V (không làm hành động), bu + châ/ối + số/mức (chưa đạt ngưỡng/không tồn tại), (ôh) tá/ti xê (không phải là), pôi tá (cấm đoán/đừng).',
        'Câu nghi vấn giữ từ hỏi tại vị trí gốc hoặc đảo đầu kèm tiểu từ trọng tâm há; phân biệt klai (cái gì, tập mở) vs kilai (cái nào, tập đóng); ti lâi đứng đầu câu = tại sao, sau động từ = thế nào; tuyển chọn dùng lo.',
        'Câu phức & cặp liên từ: rế… rế / rế hía rế (càng… càng / ngày càng), hlối… hlối (vừa… vừa), ôh tá xê to… mê ối (không những… mà còn), tâng (nếu), xua (vì), laga (nhưng), kơnôm (nhờ có), méluâ (mặc dù).',
        'Liên kết diễn ngôn & 3 tầng so sánh: tiô (theo), hdrối/nah (trước đây), drêng (thực tế/khi), malối (đặc biệt), xua mê (vì vậy), klêi kơ ’nâi (sau đó), môi tiah (tương đồng như), tâ (so sánh hơn), pơchông (đối chiếu).',
        'Phân tầng văn phong: văn hóa–dân gian giàu eh (5,00×), túa (2,84×), vâi (2,63×), á (2,05×), cho (1,60×); báo chí thời sự giàu tơdroăng, laga, gá và câu dài (TB 35,75 từ/câu).',
        'Chính tả Unicode NFC đương đại theo VOV4: ưu tiên ƀă (tỷ lệ 547:1 so với ’b), hiăng, chiâng, xuân, mâu, ôh tá; dùng dấu trăng breve (ă ĕ ĭ ŏ ŭ), tuyệt đối tránh lỗi dấu caron, đồng thời bảo toàn chuẩn Đăk Tô (VXD 2008) song song.'
    ];

    const svc = stats.serialVerbMatrix || {};
    const findSvc = (list, pat) => (list || []).find((x) => x.pattern === pat) || {};
    const infixMap = new Map((stats.infixNominalizations || []).map((x) => [x.form, x]));
    const diagTotals = stats.diachronicByYear?.rawEncodingCurve?.totals || {};

    const sections = [
        {
            id: 'am-vi-thanh-chat',
            chapter: 'Ch. 1',
            title: 'Âm vị học, Thanh chất 4 phẩm chất & Chính tả đương đại',
            category: 'am-vi',
            summary:
                'Hệ thống 55 âm vị, cấu trúc âm tiết tối đa 2 âm tiết (C₁)ơ-C₂(C₃)V(C₄) và 4 phẩm chất thanh chất nguyên âm; kho 42.013 bài VOV4 xác nhận chuẩn chính tả Unicode hiện đại (ƀă, breve).',
            formula: '(C₁)ơ - C₂(C₃)V(C₄) · 4 thanh chất: Thường (a) · Hầu âm (á) · Mũi (à) · Hầu mũi (ã)',
            rules: [
                {
                    label: 'Dạng breve / tắc thanh hầu TMR–VOV4',
                    form: 'hiăng, mă, kŏ, ƀă, tơdroăng, mâu, châ, vâ',
                    meaning: 'Chuẩn chính tả báo chí đương đại thống trị trên kho full VOV4 (so với chỉ 8 dạng Đăk Tô sót)',
                    countVov4: Number(vov4Ortho.tmrVovCount ?? 0),
                    example: 'Mơ’no tơdroăng pro xiam ƀa rếh ối kon pơlê.'
                },
                {
                    label: 'Ký tự tiền thanh hầu Unicode ƀ (U+0180)',
                    form: 'ƀă, ƀlêi, kơ-ƀăn (tỷ lệ 547:1 so với ’b)',
                    meaning: 'VOV4 dùng ký tự đơn Unicode ƀ thay cho ghép ’b của từ điển cũ',
                    countVov4: Number(vov4Ortho.bStrokeCount ?? 0),
                    example: 'Tơdroăng cheăng pêi ƀă hnoăng cheăng pêi ki nhên dêi tơrêm ngế kăn.'
                },
                {
                    label: 'Đối lập phương ngữ Đăk Tô vs Tu Mơ Rông',
                    form: 'máng/mă · kóng/kŏ · hiáng/hiăng · ’báng/ƀă',
                    meaning: 'Chuẩn Đăk Tô (VXD 2008) giữ phụ âm mũi cuối -ng/-m/-n; Tu Mơ Rông/VOV4 rụng mũi thành nguyên âm ngắn breve',
                    countVov4: Number(vov4Ortho.dakToCount ?? 0),
                    example: 'VXD 2008: hiáng, ’báng, tơdróang ↔ VOV4: hiăng, ƀă, tơdroăng.'
                },
                {
                    label: 'Kỷ luật dấu trăng breve (không dùng caron)',
                    form: 'ă ĕ ĭ ŏ ŭ (dấu trăng breve chuẩn, tránh lỗi caron)',
                    meaning: 'Chỉ còn 125 caron sót (0,04% câu) trên toàn kho 331.777 câu VOV4',
                    countVov4: Number(vov4Ortho.caronErrorCount ?? 0),
                    example: 'Túa lĕm tro tiô khôi hmâ vâi krâ nah.'
                }
            ]
        },
        {
            id: 'dai-tu-hoi-chieu',
            chapter: 'Ch. 2',
            title: 'Đại từ nhân xưng (3 số × Gộp/Trừ) & Hồi chiếu diễn ngôn',
            category: 'cu-phap',
            summary:
                'Phân biệt 3 số (Ít – Đôi – Nhiều) và Gộp/Trừ người nghe ở ngôi 1; giới từ sở hữu dêi đạt 141.003 lượt VOV4, còn ngôi 2 số ít eh gần như chỉ xuất hiện trong lời thoại trực tiếp.',
            formula: 'Ngôi 1 trừ: á / má / ngin · Ngôi 1 gộp: pá / pin · Ngôi 2: eh / pó · Ngôi 3: gá / prếi / vâi',
            rules: [
                fRule('pron_poss_dei', 'Giới từ sở hữu trang trọng', 'dêi', 'Đánh dấu ranh giới cụm sở hữu dài trong văn báo chí (~12,1 lượt/1.000 từ)', 'Tơdroăng cheăng pêi ƀă hnoăng cheăng pêi ki nhên dêi tơrêm ngế kăn.'),
                fRule('pron_3pl_vai', 'Ngôi 3 số nhiều', 'vâi / vai', 'Họ / cộng đồng / người xưa (vâi krâ nah)', 'Vâi rơtăm pơtâp chêng koăng, vâi kơdrâi hbrâ mâu kế kâ.'),
                fRule('pron_1du_excl_ma', 'Ngôi 1 đôi & nhiều trừ', 'má (đôi) · ngin/ngiên (nhiều)', 'Chúng tôi (không gồm người nghe; ngin: 9.250 lượt VOV4)', 'Troh nôkố á púi vâ má môi cho tơbleăng túa lĕm tro dêi kuăn ngo tơná.'),
                fRule('pron_1du_incl_pa', 'Ngôi 1 đôi & nhiều gộp', 'pá (đôi) · pin/piên (nhiều)', 'Chúng ta (gồm cả người nghe; pin: 13.176 lượt VOV4)', 'Rêm rôh prôk môi tiah mê pin hlo hên vâi o hơnăm ối nếo.'),
                fRule('pron_1sg_a', 'Ngôi 1 số ít', 'á / áu', 'Tôi (đậm trong tự sự dân gian và hội thoại)', 'Á kố hla mơ-éa a hơdrối o ám pa.'),
                fRule('pron_3sg_ga', 'Ngôi 3 số ít & lặp chủ đề', 'gá (đôi: prếi)', 'Đảm nhiệm 6 vai trò cú pháp kể cả chủ ngữ lặp chủ đề (Topic Resumption)', 'Ngo Éang gá a kố.'),
                fRule('pron_recip_deipo', 'Tương hỗ & Phản thân', 'dêi pó / dêi rơpó · xêh', 'Nhau/lẫn nhau (8.568 lượt) và tự thân/phản thân xêh (5.159 lượt)', 'Nâ Diện tối, prếi mâi gá xo dêi rơpó.'),
                fRule('pron_2sg_eh', 'Ngôi 2 khẩu ngữ vs số nhiều', 'eh / êh (ít) · pó (nhiều)', 'eh chỉ 270 lượt VOV4 (đậm trong kịch thoại); pó 6.174 lượt', 'Mê êh kơ-êng tăng A Nâng ai tơdroăng klâi há?')
            ]
        },
        {
            id: 'cum-danh-tu-danh-hoa',
            chapter: 'Ch. 3',
            title: 'Cụm danh từ (NP), Danh hóa & Lượng từ',
            category: 'cu-phap',
            summary:
                'Từ quan hệ ki là hình vị tần suất cao nhất toàn hệ thống (258.261 lượt VOV4); danh hóa phân chia rành mạch giữa tơdroăng (sự việc), túa (mô hình/nơi chốn) và kế (vật thể).',
            formula: '[Lượng từ] + [Số + Loại từ (to)] + N + [Định ngữ] + [Sở hữu (dêi + N)] + [ki + VP] + [kố / me / tá]',
            rules: [
                fRule('syn_rel_ki', 'Từ quan hệ / xác định', 'ki', 'Liên kết mệnh đề định ngữ sau danh từ và tạo số thứ tự (ki má môi)', 'Ngế ki rak khôi túa lĕm tro dêi kuăn pơlê.'),
                fRule('syn_nom_todroang', 'Danh hóa sự việc / chương trình', 'tơdroăng / tơdróang', 'Hình vị danh hóa phổ biến nhất (~19,4 lượt/1.000 từ): tơdroăng pơkâ, tơdroăng rêh ối', 'Tơdroăng cheăng châ pêi pro thâ rĕng.'),
                fRule('quant_mau', 'Lượng từ số nhiều', 'mâu / mau', 'Các / những (lượng từ tần suất cao nhất)', 'Vâi kơdrâi hbrâ mâu kế kâ tiô khôi hmâ vâi krâ.'),
                fRule('quant_khu', 'Lượng từ tập hợp / tổ chức', 'khu', 'Nhóm, đoàn, ban ngành, họ loài (khu xiâm, khu pêi chiâk deăng)', 'Khu tŏn chêng nôkố xuân ối pơtối pêi tro hnoăng cheăng.'),
                fRule('syn_nom_tua', 'Danh hóa phương thức / bản sắc', 'túa', 'Mô hình, quy tắc, nơi chốn, lối sống (túa lĕm tro)', 'Túa pêi pro ki kố dế vâ rế hía lôi.'),
                fRule('syn_nom_ke', 'Danh hóa vật thể / công cụ', 'kế', 'Đồ vật, thức ăn, công cụ (kế kâ, kế tơmeăm)', 'Ôh ta xê to kế kâ ki kơhiâm dêi kong ngo.'),
                fRule('quant_rem', 'Lượng từ phân phối', 'rêm / tơrêm / rem', 'Mỗi / từng (rêm hơnăm, tơrêm ngế)', 'Rêm hâi, ai chât khu tơmối troh lăm pôu pơlê.'),
                fRule('quant_tum', 'Lượng từ toàn thể', 'tâi tâng / túm', 'Tất cả / toàn bộ (tâi tâng kơvâ cheăng)', 'Tâi rơpŏng athế lăm pêi cheăng vâi.')
            ]
        },
        {
            id: 'cum-dong-tu-tam-bi-dong',
            chapter: 'Ch. 4',
            title: 'Cụm động từ (VP), Hệ từ, TAM & Bị động (châ / tro)',
            category: 'cu-phap',
            summary:
                'Thì–Thể–Tình thái đứng trước động từ; hệ từ khẳng định trang trọng cho thống trị văn định nghĩa (69.186 lượt), còn bị động tách rạch ròi giữa châ (hưởng lợi) và tro (chịu tác động).',
            formula: 'pvAdv + vPt + pVb(TAM) + (Vb-)Vb-Vb + [NP] + [i + Kết quả]',
            rules: [
                fRule('tam_va', 'Muốn / Sắp / Để (mục đích)', 'vâ / va', 'Hình vị TAM tần suất cao nhất: kiêm tiền động từ tình thái và liên từ mục đích', 'Mâu rôh mơđah tiah mê cho rôh vâ tơbleăng túa lĕm tro.'),
                fRule('tam_perf_hiang', 'Đã / Hoàn thành', 'hiăng (DakTo: hiáng)', 'VOV4 dùng nhất quán dạng breve hiăng trước động từ', 'Hồ sơ hiăng châ chêh bro tŭm, tro pơkâ.'),
                fRule('mod_cha', 'Đạt được / Bị động hưởng lợi', 'châ / cha', 'Diễn đạt kết quả tốt hoặc bị động tích cực ("được")', 'Tơdroăng cheăng châ pêi pro thâ rĕng.'),
                fRule('cop_cho', 'Hệ từ định danh trang trọng', 'cho', 'Thống trị câu định nghĩa/chỉ định báo chí ("là")', 'Kố châ ngăn cho pơlê xiâm má péa.'),
                fRule('syn_pass_tro', 'Bị động chịu tác động / Đúng chuẩn', 'tro', 'Chịu tác động bất lợi (tro pơreăng, tro têa) hoặc đúng chuẩn (tro luât)', 'Chó tơ’lêi tro pơreăng ƀă kâ mơngế.'),
                fRule('tam_recent_neu', 'Vừa mới / Cũng / Phải', 'nếo · xuân · athế/thế', 'nếo (48.464), xuân (43.099), athế/thế (39.286) đứng trước động từ', 'Tâi rơpŏng athế lăm pêi cheăng vâi.'),
                fRule('tam_ko', 'Tương lai & Hoàn tất', 'kô (sẽ) · klêi (xong)', 'kô dự báo tương lai (27.205); klêi đánh dấu hoàn tất (23.391)', 'Châ mơjiâng ƀă pêi klêi tung 6 khế.'),
                fRule('mod_chieng', 'Có thể / Trở thành', 'chiâng · khoh', 'chiâng chuẩn hóa dấu ô (21.933); khoh sống mạnh trên VOV4 (2.222)', 'Hneăng hôp châ tơkŭm po chiâng 2 rôh.'),
                fRule('mod_potoi', 'Tiếp diễn & Đang diễn tiến', 'pơtối (mới v4.0) · dế', 'pơtối tiếp tục (19.125) và dế đang diễn tiến (18.868)', 'Tuăn hiâm tơrŭm mê xuân châ pơtối rak vế.')
            ]
        },
        {
            id: 'phu-dinh-nghi-van',
            chapter: 'Ch. 5',
            title: 'Phủ định (ôh tá / bu / pôi tá) & Câu nghi vấn (klai / kilai)',
            category: 'cu-phap',
            summary:
                'Bản v4.0 phát hiện quy luật phân lập giữa ôh tá (phủ định hành động) và bu (phủ nhận tồn tại/chưa đạt ngưỡng số liệu — 5.186 lượt VOV4), cùng 56 mẫu nghi vấn đối chiếu thực tế.',
            formula: 'ôh tá + V (không làm) · bu + châ/ối + số/mức (chưa đạt) · (ôh) tá/ti xê + NP (không phải là)',
            rules: [
                fRule('neg_oh_ta', 'Phủ định hành động chuẩn', 'ôh tá (cũ: ôh ti)', 'Chuẩn thống trị trên VOV4 (tỷ lệ ~27:1 so với ôh ti 1.781 lượt)', 'Laga vêh pro ki nếo ôh tá tơniăn to lâi.'),
                fRule('neg_cop_xe', 'Phủ định định danh', '(ôh) tá/ti xê', 'Phủ định vị ngữ danh từ ("không phải là")', 'Ôh ta xê to kế kâ ki kơhiâm dêi kong ngo.'),
                fRule('neg_bu', 'Phủ nhận tồn tại / Chưa đạt mức (mới v4.0)', 'bu (+ châ / ối)', 'Phủ định ngưỡng số liệu, tiêu chí hoặc sự tồn tại ("không đạt / không có")', 'Laga, tơtêk cheăng kâ bu châ 7,91%.'),
                fRule('neg_prohib', 'Cấm đoán / Khuyên ngăn', 'pôi tá / ma ta', 'Đừng / chớ làm hành động', 'Pó pôi tá lôi mâu proâ, vâ pó hơniâp ro hriâm.'),
                fRule('q_choice_lo', 'Liên từ hỏi tuyển chọn', 'lo', 'Hay là / hoặc (nối hai vế lựa chọn)', 'Châ pêi pro tiô tơdroăng kố lo tơdroăng mê.'),
                fRule('q_klai', 'Hỏi cái gì vs cái nào', 'klai (mở) vs kilai (tập đóng)', 'klai hỏi chưa giới hạn tập chọn; kilai hỏi chọn trong tập đã biết', 'Ka kơchai klai? / Ếu kilai ó rơhú ta?'),
                fRule('q_hom', 'Hỏi Có/Không & Số lượng', '(a) hôm · to lâi · kơbố', 'hôm (2.367), to lâi bao nhiêu (2.366), kơbố ai (834), u lâi ở đâu (66)', 'Nôkố kuăn pơlê kơbố xuân ai tơdroăng cheăng tơniăn.'),
                fRule('q_ti_lai', 'Hỏi nguyên nhân / cách thức', 'ti lâi / ti lai', 'Đầu câu = tại sao; sau động từ = thế nào; đảo từ hỏi kèm há', 'Pro ti lâi vâ châ rak vế đi đo idrâp ki tơviah.')
            ]
        },
        {
            id: 'lien-ket-dien-ngon-so-sanh',
            chapter: 'Ch. 6',
            title: 'Liên kết diễn ngôn, Thời gian–Không gian & So sánh (Mới v4.0)',
            category: 'dien-ngon',
            summary:
                'Lần đầu tiên v4.0 định lượng 12 chỉ số tổ chức diễn ngôn và 3 tầng so sánh (tương đồng môi tiah, hơn kém tâ, đối chiếu pơchông) với mật độ ~18 chỉ số/1.000 từ.',
            formula: 'Dẫn nguồn (tiô) → Thực tế (drêng) → Nhấn mạnh (malối/sap ing) → Kết luận (xua mê/klêi kơ ’nâi)',
            rules: [
                fRule('disc_tio', 'Dẫn nguồn / Căn cứ', 'tiô', 'Theo / căn cứ theo (3,48 lượt/1.000 từ)', 'Vâi kơdrâi hbrâ mâu kế kâ tiô khôi hmâ vâi krâ.'),
                fRule('disc_hdr_nah', 'Mốc thời gian Quá khứ ↔ Tương lai', 'hdrối / nah · la ngiâ', 'Trước đây (39.129) và hướng tương lai/sắp tới la ngiâ (7.657)', 'Pơla hdrối kô nah, a tíu mơđah tơbleăng um kong pơlê Dak Lak.'),
                fRule('comp_ta', 'So sánh hơn', 'tâ', 'Đặt sau tính từ/trạng từ (3,03 lượt/1.000 từ)', 'Ing mê, kong kô châ rak ngăn khât tâ.'),
                fRule('disc_dreng', 'Mốc thực tế / Khi', 'drêng / tơdrêng', 'Khi / thực tế là / trong lúc (2,78 lượt/1.000 từ)', 'Malối drêng troh a pơlê pêi cheăng dêi kuăn mơngế.'),
                fRule('disc_moi_tiah', 'So sánh tương đồng & Đối chiếu', 'môi tiah · pơchông', 'Giống như môi tiah (19.911) và đối chiếu chuẩn pơchông (5.630)', 'Rêm rôh prôk môi tiah mê pin hlo hên vâi o hơnăm ối nếo.'),
                fRule('disc_maloi', 'Nhấn mạnh & Liệt kê phạm vi', 'malối · sap ing … troh', 'Đặc biệt là malối (6.416) và phạm vi sap ing… troh (5.043)', 'Sap ing mâu tơdroăng mơdĭng chal krâ troh túa lĕm tro.'),
                fRule('disc_xua_me', 'Kết luận hệ quả', 'xua mê', 'Vì vậy / do đó (0,51 lượt/1.000 từ)', 'Xua mê cheăng tĕn ếo pơtâk chal krâ xuân pơtối rak vế.'),
                fRule('disc_klei_ko_nai', 'Chuyển tiếp & Bổ sung ý', 'klêi kơ ’nâi · pakĭng', 'Sau đó/kế tiếp klêi kơ ’nâi (4.306) và ngoài ra pakĭng (1.660)', 'Pakĭng mê, cheăng tĕn ếo pơtâk chal krâ xuân pơtối rak vế.')
            ]
        },
        {
            id: 'cau-phuc-lien-tu',
            chapter: 'Ch. 7',
            title: 'Câu phức & Các cặp liên từ đẳng lập – phụ thuộc',
            category: 'cu-phap',
            summary:
                'Các cặp liên từ tương quan (rế… rế, hlối… hlối, ôh tá xê to… mê ối) và phụ thuộc (xua, tâng, laga, kơnôm, méluâ) tạo khung lập luận nhiều tầng cho câu phức tiếng Xơ Đăng.',
            formula: 'Điều kiện (tâng) · Nguyên nhân (xua) · Tương phản (laga / méluâ) · Tăng tiến (rế… rế) · Kết quả (i + Adj/V)',
            rules: [
                fRule('conj_bang', 'Liên từ đẳng lập đa năng', 'ƀă / ’bă / ’báng', 'Và / với / bằng (VOV4 chuẩn hóa dạng ƀă)', 'Châ mơjiâng ƀă pêi klêi tung 6 khế.'),
                fRule('conj_xua', 'Nguyên nhân & Kết quả', 'xua (vì) · i + Adj/V (để)', 'xua chỉ nguyên nhân (44.912); tiểu từ kết quả i (40.384)', 'Pêi tâi i hiâm tâi mơno tơná.'),
                fRule('conj_tang', 'Điều kiện giả định', 'tâng / tang', 'Nếu … thì …', 'Tâng pro xôi ’na liăn ngân kô pơxâu phak tro ’na liăn ngân.'),
                fRule('conj_laga', 'Tương phản & Nhượng bộ', 'laga (nhưng) · méluâ (mặc dù)', 'laga đậm trong báo chí (6.483); méluâ nhượng bộ (26)', 'Laga a hên rơpŏng hngêi, hơpiâp on ton nah xuân ối rak ƀă ngôi on.'),
                fRule('corr_re_re', 'Tăng tiến tương quan', 'rế … rế … / rế hía rế', 'Càng … càng … / ngày càng (rế hía rế: 2.897 lượt)', 'Ing tơrêm rôh pơtâp, idrâp chêng rế hía rế rơ-eăng ro, hmâ achê.'),
                fRule('conj_konom', 'Nhờ có nguyên nhân tích cực', 'kơnôm (ai)', 'Nhờ vào / nhờ có', 'Kơnôm ai kong mêi tro, tôu ’ló, báu hiăng kân.'),
                fRule('corr_not_only', 'Tăng cấp & Song hành', 'ôh tá xê to… mê ối · hlối… hlối', 'Không những… mà còn (741) và vừa… vừa (439)', 'Ôh ta xê to kế kâ ki kơhiâm dêi kong ngo, kơlêa ối cho vâ rak vế.')
            ]
        },
        {
            id: 'hinh-thai-phu-to',
            chapter: 'Ch. 8',
            title: 'Hình thái học 7 Tiền tố & Trung tố danh hóa -ơn-',
            category: 'am-vi',
            summary:
                'Phái sinh tiền âm tiết rất năng sản trên 11,86 triệu token VOV4 (đứng đầu là tơ- với 816.177 lượt); trung tố danh hóa -ơn- xuất hiện mạnh ở tơná (10.096) và kơdrum (5.279).',
            formula: 'Tiền tố (tơ- / pơ- / mơ- / kơ- / rơ- / hơ- / lơ-) + Căn tố · Trung tố -ơn- (C₁ + ơn + V...)',
            rules: [
                {
                    label: 'Tiền tố tơ- (tương hỗ / danh hóa)',
                    form: `tơ- (${affixMap.get('tơ-')?.uniqueTypesVov4 ?? 0} loại từ)`,
                    meaning: 'Tạo động từ tương hỗ, danh hóa trừu tượng và tách số đếm',
                    countVov4: Number(affixMap.get('tơ-')?.totalTokensVov4 ?? 0),
                    example: 'tơdroăng (225.765), tơnêi (94.147), tơbleăng (49.269), tơrŭm (37.005).'
                },
                {
                    label: 'Tiền tố pơ- (gây khiến trước âm vô thanh)',
                    form: `pơ- (${affixMap.get('pơ-')?.uniqueTypesVov4 ?? 0} loại từ)`,
                    meaning: 'Gây khiến hoặc lập quy chuẩn trước phụ âm vô thanh',
                    countVov4: Number(affixMap.get('pơ-')?.totalTokensVov4 ?? 0),
                    example: 'pơlê (198.435), pơkuâ (58.108), pơkâ (57.912), pơtối (19.140).'
                },
                {
                    label: 'Tiền tố mơ- (gây khiến trước hữu thanh / nguyên âm)',
                    form: `mơ- (${affixMap.get('mơ-')?.uniqueTypesVov4 ?? 0} loại từ)`,
                    meaning: 'Gây khiến, kiến tạo trạng thái trước hữu thanh/nguyên âm',
                    countVov4: Number(affixMap.get('mơ-')?.totalTokensVov4 ?? 0),
                    example: 'mơjiâng (40.034), mơnhông (31.674), mơdêk (30.955), mơnhên (15.330).'
                },
                {
                    label: 'Tiền tố kơ- (từ mượn / bổ nghĩa)',
                    form: `kơ- (${affixMap.get('kơ-')?.uniqueTypesVov4 ?? 0} loại từ)`,
                    meaning: 'Tạo danh từ địa bàn, số lượng, tổ chức và tiếp nhận từ mượn',
                    countVov4: Number(affixMap.get('kơ-')?.totalTokensVov4 ?? 0),
                    example: 'kơpong (28.754), kơxo (22.625), kơvâ (16.996), kơphế (13.670).'
                },
                {
                    label: 'Tiền tố rơ- (danh hóa sự vật / nơi chốn)',
                    form: `rơ- (${affixMap.get('rơ-')?.uniqueTypesVov4 ?? 0} loại từ)`,
                    meaning: 'Chỉ gia đình, phương tiện, phẩm chất và tập thể',
                    countVov4: Number(affixMap.get('rơ-')?.totalTokensVov4 ?? 0),
                    example: 'rơpŏng (25.430), rơkê (18.438), rơtế (13.177), rơxế (7.124).'
                },
                {
                    label: 'Tiền tố hơ- (thời gian / hiện tượng)',
                    form: `hơ- (${affixMap.get('hơ-')?.uniqueTypesVov4 ?? 0} loại từ)`,
                    meaning: 'Danh hóa thời gian, hiện tượng văn hóa và nhận thức',
                    countVov4: Number(affixMap.get('hơ-')?.totalTokensVov4 ?? 0),
                    example: 'hơnăm (70.226), hơlâ (13.651), hơniâp (4.155), hơdruê (3.985).'
                },
                {
                    label: 'Tiền tố lơ- (tình thái bất lợi)',
                    form: `lơ- (${affixMap.get('lơ-')?.uniqueTypesVov4 ?? 0} loại từ)`,
                    meaning: 'Tiền tố duy nhất có thể gắn thêm mang sắc thái bất lợi',
                    countVov4: Number(affixMap.get('lơ-')?.totalTokensVov4 ?? 0),
                    example: 'lơgât (173), lơng (162), lơtreng (147).'
                },
                {
                    label: 'Trung tố danh hóa -ơn- (tơná, kơdrum)',
                    form: 'tơná · kơdrum · kơnêa',
                    meaning: 'Danh hóa công cụ/kết quả năng sản trong báo chí hiện đại',
                    countVov4:
                        Number(infixMap.get('tơná')?.count ?? 0) +
                        Number(infixMap.get('kơdrum')?.count ?? 0) +
                        Number(infixMap.get('kơnêa')?.count ?? 0),
                    example: 'tơná (10.096 lượt), kơdrum (5.279 lượt — giải cụm *kơnrum), kơnêa (28 lượt).'
                }
            ]
        },
        {
            id: 'dong-tu-chuoi-svc',
            chapter: 'Ch. 9',
            title: 'Ma trận Động từ chuỗi (SVC) bậc 2 & bậc 3',
            category: 'cu-phap',
            summary:
                'Động từ chuỗi ghép trực tiếp 2–3 động từ không dùng liên từ nối ở giữa là xương sống cú pháp tiếng Xơ Đăng, đặc biệt trong văn báo chí hiện đại.',
            formula: 'V₁ + V₂ (Hành động–Kết quả · Vận động–Đích · Bị động châ/tro + V) · V₁ + V₂ + V₃',
            rules: [
                {
                    label: 'Hành động – Triển khai: pêi cheăng',
                    form: 'pêi cheăng',
                    meaning: 'Làm việc / lao động sản xuất (mẫu SVC bậc 2 phổ biến nhất)',
                    countVov4: Number(findSvc(svc.actionResult, 'pêi cheăng').count ?? 0),
                    example: pickSvcExample(findSvc(svc.actionResult, 'pêi cheăng'), 'Kum vâi kơdrâi pơxiâm vâ pêi cheăng.')
                },
                {
                    label: 'Hành động – Thực hiện: pêi pro',
                    form: 'pêi pro',
                    meaning: 'Thực hiện / triển khai làm ra',
                    countVov4: Number(findSvc(svc.actionResult, 'pêi pro').count ?? 0),
                    example: pickSvcExample(findSvc(svc.actionResult, 'pêi pro'), 'Túa pêi pro ki kố dế vâ rế hía lôi.')
                },
                {
                    label: 'Vận động – Đích: lăm troh / lăm pêi',
                    form: 'lăm troh · lăm pêi · lăm ngăn',
                    meaning: 'Đi đến / đi làm / đi xem (ghép trực tiếp động từ chuyển động + đích)',
                    countVov4: Number(findSvc(svc.motionGoal, 'lăm troh').count ?? 0),
                    example: pickSvcExample(findSvc(svc.motionGoal, 'lăm pêi'), 'Tâi rơpŏng athế lăm pêi cheăng vâi.')
                },
                {
                    label: 'Bị động hưởng lợi: châ + V',
                    form: 'châ xo · châ hlo · châ pêi · châ mơjiâng',
                    meaning: 'Được nhận, được phát hiện, được triển khai, được xây dựng',
                    countVov4: Number(findSvc(svc.passiveBenefactiveCha, 'châ xo').count ?? 0),
                    example: pickSvcExample(findSvc(svc.passiveBenefactiveCha, 'châ pêi'), 'Tơdroăng cheăng châ pêi pro thâ rĕng.')
                },
                {
                    label: 'Bị động chịu tác động: tro + V',
                    form: 'tro pơreăng · tro luât · tro lŭp · tro têa',
                    meaning: 'Bị bệnh/dịch, phạm luật, bị thiệt hại, bị ngập lụt',
                    countVov4: Number(findSvc(svc.passiveAdversativeTro, 'tro pơreăng').count ?? 0),
                    example: pickSvcExample(findSvc(svc.passiveAdversativeTro, 'tro pơreăng'), 'Chó tơ’lêi tro pơreăng ƀă kâ mơngế.')
                },
                {
                    label: 'Chuỗi 3 động từ: pơkuâ hnê ngăn',
                    form: 'pơkuâ hnê ngăn',
                    meaning: 'Quản lý – chỉ đạo – giám sát (chuỗi 3 động từ số 1 toàn kho)',
                    countVov4: Number(findSvc(svc.tripleSerialVerbs, 'pơkuâ hnê ngăn').count ?? 0),
                    example: pickSvcExample(findSvc(svc.tripleSerialVerbs, 'pơkuâ hnê ngăn'), 'Pôa hlối cho Kăn xiâm pơkuâ hnê ngăn.')
                },
                {
                    label: 'Chuỗi 3 động từ: tối ăm ’nâi',
                    form: 'tối ăm ’nâi',
                    meaning: 'Nói cho biết / phát biểu thông tin (khung trích dẫn phỏng vấn)',
                    countVov4: Number(findSvc(svc.tripleSerialVerbs, "tối ăm 'nâi").count ?? 0),
                    example: pickSvcExample(findSvc(svc.tripleSerialVerbs, "tối ăm 'nâi"), 'Pôa Liêng Hot Ha Siêng tối ăm ’nâi:')
                },
                {
                    label: 'Chuỗi 3 động từ: kâ rêh ối',
                    form: 'kâ rêh ối',
                    meaning: 'Ăn ở sinh sống / đời sống dân sinh',
                    countVov4: Number(findSvc(svc.tripleSerialVerbs, 'kâ rêh ối').count ?? 0),
                    example: pickSvcExample(findSvc(svc.tripleSerialVerbs, 'kâ rêh ối'), 'Dak Lak châ 14/18 tơdroăng pơkâ, cheăng kâ rêh ối.')
                },
                {
                    label: 'Chuỗi 3 động từ: pêi pro tro & pơtối rak vế',
                    form: 'pêi pro tro · pơtối rak vế · châ pêi pro',
                    meaning: 'Làm đúng quy chuẩn / tiếp tục gìn giữ bảo tồn / được triển khai',
                    countVov4: Number(findSvc(svc.tripleSerialVerbs, 'pêi pro tro').count ?? 0),
                    example: pickSvcExample(findSvc(svc.tripleSerialVerbs, 'pêi pro tro'), 'Pêi pro tro tiô tơdroăng pơlât ngăn krâu.')
                }
            ]
        },
        {
            id: 'doi-chieu-van-phong',
            chapter: 'Ch. 10',
            title: 'Đối chiếu 2 văn phong: Dân gian–Văn hóa vs Thời sự–Chính sách',
            category: 'phong-cach',
            summary:
                'Đo 18 chỉ số trên 1.000 từ giữa 4.724 bài Dân gian–Văn hóa–Sân khấu (TB ~24–28 từ/câu) và 37.289 bài Thời sự–Chính sách–Kinh tế (TB ~38 từ/câu), lộ rõ cặp đối lập túa ↔ tơdroăng.',
            formula: 'rateRatio = Mật độ Dân gian (/1.000 từ) ÷ Mật độ Thời sự (/1.000 từ)',
            rules: [
                {
                    label: 'Dấu ấn hội thoại dân gian: eh (5,00×)',
                    form: `eh: ${genreMap.get('pron_2sg_eh')?.danGianPer1k ?? 0} vs ${genreMap.get('pron_2sg_eh')?.thoiSuPer1k ?? 0} /1k từ`,
                    meaning: 'Lời thoại trực tiếp đậm gấp 5 lần trong kịch truyền thanh và văn nghệ dân gian',
                    countVov4: fCount('pron_2sg_eh'),
                    example: 'Mê êh kơ-êng tăng A Nâng ai tơdroăng klâi há?'
                },
                {
                    label: 'Cặp đối lập bản sắc vs hành chính: túa (2,84×) ↔ tơdroăng (0,86×)',
                    form: `túa ${genreMap.get('syn_nom_tua')?.rateRatio ?? 0}× dân gian · tơdroăng ${genreMap.get('syn_nom_todroang')?.thoiSuPer1k ?? 0}/1k thời sự`,
                    meaning: 'Văn hóa nói về bản sắc/mô hình (túa lĕm tro); thời sự nói về sự việc/chương trình (tơdroăng)',
                    countVov4: fCount('syn_nom_tua'),
                    example: 'Dân gian: túa lĕm tro tiô khôi hmâ ↔ Thời sự: tơdroăng pơkâ pêi pro.'
                },
                {
                    label: 'Tự sự cộng đồng & cá nhân: vâi (2,63×), á (2,05×), cho (1,60×)',
                    form: `vâi ${genreMap.get('pron_3pl_vai')?.rateRatio ?? 0}× · á ${genreMap.get('pron_1sg_a')?.rateRatio ?? 0}× · cho ${genreMap.get('cop_cho')?.rateRatio ?? 0}×`,
                    meaning: 'Truyện kể và nghi lễ quy chiếu người xưa (vâi krâ nah), xưng tôi (á) và giải thích sự tích (cho)',
                    countVov4: fCount('pron_3pl_vai'),
                    example: 'Vâi rơtăm pơtâp chêng koăng, vâi kơdrâi hbrâ mâu kế kâ.'
                },
                {
                    label: 'Dấu ấn lập luận thời sự: gá (0,49×) & laga (0,57×)',
                    form: `gá ${genreMap.get('pron_3sg_ga')?.thoiSuPer1k ?? 0}/1k · laga ${genreMap.get('conj_laga')?.thoiSuPer1k ?? 0}/1k (thời sự)`,
                    meaning: 'Báo chí lặp chủ đề số liệu bằng gá gấp đôi và dùng tương phản laga nhiều gần gấp đôi',
                    countVov4: fCount('conj_laga'),
                    example: 'Laga, tơtêk cheăng kâ bu châ 7,91%.'
                },
                {
                    label: 'Độ dài câu phân tầng giữa 4 kho',
                    form: 'VOV4: 35,75 · SED 1976: 6,42 · VXD 2008: 4,10 · Từ Điển.xlsx: 3,35 từ/câu',
                    meaning: 'Khoảng cách gần 6 lần xác định vai trò bổ trợ: từ điển dạy từ, hội thoại dạy nói, báo chí dạy đọc hiểu',
                    countVov4: stats.corpusTotals.VOV4.sentences,
                    example: 'VOV4 trung vị p50 = 32 từ/câu, p90 = 67 từ/câu; SED 1976 hội thoại p50 = 6 từ/câu.'
                }
            ]
        },
        {
            id: 'lich-dai-so-hoa',
            chapter: 'Ch. 11',
            title: 'Biến đổi lịch đại & Đường cong số hóa 12 năm (2015–2026)',
            category: 'phong-cach',
            summary:
                'Lịch sử số hóa tiếng Xơ Đăng trên VOV4 trải 3 giai đoạn rõ rệt: IME cũ (2015–2016) → quá độ CMS lẫn HTML entities (2016–2022) → chuẩn hóa 100,00% Unicode NFC thuần (2025–2026).',
            formula: '2015 (26,04% Unicode) → 2021 (92,94% HTML entities) → 2023 (99,63%) → 2025–2026 (100,00% NFC)',
            rules: [
                {
                    label: 'Giai đoạn 1 (2015–2016): Bộ gõ IME Tây Nguyên cũ',
                    form: 'IME Tây Nguyên cũ → Unicode breve & ƀ / Ƀ',
                    meaning: 'Năm 2015 có 73,96% bài dùng bộ gõ cũ và 0% lỗi thực thể HTML; tổng 12 năm có 19.403 bài IME cũ (46,18%)',
                    countVov4: Number(diagTotals.legacyImeArticles ?? 0),
                    example: 'Sau chuẩn hóa tự động về Unicode NFC: ƀăng deăng, tơrŭm, kơdrĕng, Ƀuôn, ƀă.'
                },
                {
                    label: 'Giai đoạn 2 (2016–2022): Quá độ CMS lẫn thực thể HTML',
                    form: 'Thực thể HTML Latin-1 → â, ê, ô, á, í…',
                    meaning: 'Tổng 21.446 bài (51,05%) từng sót 44 mã thực thể HTML, đạt đỉnh 92,94% vào năm 2021',
                    countVov4: Number(diagTotals.htmlNamedEntityArticles ?? 0),
                    example: 'Sau giải mã sạch 44 thực thể HTML4: Kong pơlê Lâm Đồng, tơdroăng nếo ai.'
                },
                {
                    label: 'Giai đoạn 3 (2023–2026): Chuẩn hóa 100% Unicode NFC',
                    form: '2023: 99,63% · 2024: 99,67% · 2025–2026: 100,00%',
                    meaning: 'Hai năm liên tiếp 2025–2026 đạt 0 HTML entity và 0 IME cũ trên 5.772 bài báo',
                    countVov4: Number(diagTotals.pureUnicodeArticles ?? 0),
                    example: 'Tất cả bài mới nhất 2025–2026 đều viết thuần Unicode NFC chuẩn ƀă, hiăng, chiâng, xuân.'
                },
                {
                    label: 'Ổn định chính tả xuyên suốt 12 năm',
                    form: 'ƀă · ôh tá · chiâng · xuân · mâu · hiăng',
                    meaning: 'xun biến mất gần như hoàn toàn từ 2019 nhường chỗ cho xuân; hiăng (breve) thắng tuyệt đối 100%',
                    countVov4: fCount('tam_perf_hiang'),
                    example: '2015–2026: ’bă chỉ xuất hiện đúng 1 lượt (2023) so với hàng trăm nghìn lượt ƀă.'
                }
            ]
        },
        {
            id: 'thuat-ngu-hien-dai',
            chapter: 'Ch. 12',
            title: 'Cụm từ cố định & Cơ chế tạo thuật ngữ hiện đại (24 khuôn)',
            category: 'dien-ngon',
            summary:
                '24 khuôn thuật ngữ đa âm tiết lặp lại hàng chục nghìn lần trong 6 lĩnh vực hành chính, đời sống, sản xuất và truyền thông; kho 42k bài đạt 30.453 token duy nhất và phát hiện 5.945 ứng viên KWIC chờ giáo viên duyệt.',
            formula: 'Danh từ gốc + Định ngữ chức năng (kong pơlê, tơnêi têa, hnê ngăn, tơdroăng cheăng, pêi cheăng)',
            rules: [
                {
                    label: 'Địa lý – Hành chính lãnh thổ',
                    form: 'kong pơlê · tơnêi têa · kuăn pơlê · pơlê pơla',
                    meaning: 'Tỉnh/địa phương, đất nước, nhân dân/đồng bào, buôn làng',
                    countVov4: Number((stats.compoundTerminologyPatterns || []).find((p) => p.pattern === 'kong pơlê')?.totalFreq ?? 0),
                    example: 'kong pơlê (76.959 lượt / 22.263 bài), tơnêi têa (67.070), kuăn pơlê (58.371).'
                },
                {
                    label: 'Lãnh đạo – Quản trị công',
                    form: 'hnê ngăn · kăn xiâm · xiâm hnê ngăn · pơkuâ hnê ngăn',
                    meaning: 'Chỉ đạo, lãnh đạo chủ chốt, người đứng đầu, quản lý điều hành',
                    countVov4: Number((stats.compoundTerminologyPatterns || []).find((p) => p.pattern === 'hnê ngăn')?.totalFreq ?? 0),
                    example: 'hnê ngăn (47.625 lượt / 18.611 bài), kăn xiâm (27.168), pơkuâ hnê ngăn (6.685).'
                },
                {
                    label: 'Danh hóa sự việc & Đời sống',
                    form: 'hnoăng cheăng · tơdroăng cheăng · tơdroăng rêh ối · túa lĕm tro',
                    meaning: 'Nhiệm vụ công tác, công việc/chương trình, đời sống, bản sắc tốt đẹp',
                    countVov4: Number((stats.compoundTerminologyPatterns || []).find((p) => p.pattern === 'hnoăng cheăng')?.totalFreq ?? 0),
                    example: 'hnoăng cheăng (24.170), tơdroăng cheăng (19.048), túa lĕm tro (6.630).'
                },
                {
                    label: 'Lao động – Sản xuất & Truyền thông',
                    form: 'pêi cheăng · pêi pro · cheăng kâ · tơplôu ƀă tơbleăng',
                    meaning: 'Lao động, triển khai, sinh kế kinh tế, tuyên truyền phổ biến',
                    countVov4: Number((stats.compoundTerminologyPatterns || []).find((p) => p.pattern === 'pêi cheăng')?.totalFreq ?? 0),
                    example: 'pêi cheăng (44.174), pêi pro (37.601), tơplôu ƀă tơbleăng (19.618).'
                }
            ]
        }
    ];

    const diachronic = (stats.diachronicByYear?.rawEncodingCurve?.byYear || []).map((row) => ({
        year: Number(row.year),
        articles: Number(row.articles),
        pureUnicodePct: Number(row.pureUnicodePct),
        legacyImePct: Number(row.legacyImePct),
        htmlEntityPct: Number(row.htmlNamedEntityPct)
    }));

    const terminology = (stats.compoundTerminologyPatterns || []).map((item) => ({
        group: String(item.group || '').normalize('NFC').trim(),
        phrase: String(item.pattern || '').normalize('NFC').trim(),
        freq: Number(item.totalFreq),
        articles: Number(item.articleCount)
    }));

    const payload = {
        version: '4.0',
        generatedAt: stats.analyzedAt || new Date().toISOString(),
        corpusScale,
        aiRules: aiRules.map((r) => r.normalize('NFC')),
        sections,
        diachronic,
        terminology
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const serialized = `${JSON.stringify(payload)}\n`;
    fs.writeFileSync(outPath, serialized, 'utf8');

    return {
        outPath,
        bytes: Buffer.byteLength(serialized, 'utf8'),
        payload
    };
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
    const result = buildGrammarV4Data();
    console.log(
        JSON.stringify(
            {
                outPath: result.outPath,
                bytes: result.bytes,
                kb: Number((result.bytes / 1024).toFixed(2)),
                version: result.payload.version,
                sections: result.payload.sections.length,
                aiRules: result.payload.aiRules.length,
                diachronicYears: result.payload.diachronic.length,
                terminologyPatterns: result.payload.terminology.length
            },
            null,
            2
        )
    );
}
