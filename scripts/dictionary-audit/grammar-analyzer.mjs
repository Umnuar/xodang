import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readXlsxWorkbook } from './xlsx-reader.mjs';
import { normalizeNfc, tokenizeXoDang } from './normalizer.mjs';
import { forEachVov4ArticleSync, resolveVov4CorpusFile } from './corpus-reader.mjs';

export const GRAMMAR_ANALYZER_VERSION = '4.0';

const EXCLUDED_MULTIMEDIA_CATS = new Set([
    'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
    'video-clip-hodrue-xuang-video-clip-ca-nhac',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
]);

const FOLK_CULTURE_CATS = new Set([
    'mohno-tua-lem-tro-van-hoa',
    'cheh-xo-ing-pole-pola-van-nghe-dan-gian',
    'pro-poro-san-khau-truyen-thanh'
]);

const VOV4_CATEGORY_ALIASES = {
    'troang-mono-pro-xiam-a-reh-oi-chinh-sach-va-cuoc-song':
        'troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song'
};

const DIACHRONIC_YEAR_START = 2015;
const DIACHRONIC_YEAR_END = 2026;
const VOV_MASTHEAD_RE = /^VOV4?\.?\s*Xơ\s*Đăng\s*[-–—:]\s*/i;

// 56 original v3.0 specs + 16 new v4.0 specs = 72 grammar feature specs
const FEATURE_SPECS = [
    { id: 'pron_1sg_a', category: 'Đại từ', label: 'Ngôi 1 số ít (á / áu)', regex: '(?:^|[^\\p{L}])(?:á|áu)(?=[^\\p{L}]|$)', fastAny: ['á'] },
    { id: 'pron_1du_excl_ma', category: 'Đại từ', label: 'Ngôi 1 đôi trừ (má)', regex: '(?:^|[^\\p{L}])má(?=[^\\p{L}]|$)', fastAny: ['má'] },
    { id: 'pron_1pl_excl_ngien', category: 'Đại từ', label: 'Ngôi 1 nhiều trừ (ngin/ngiên/ngian)', regex: '(?:^|[^\\p{L}])(?:ngin|ngiên|ngian|ngiĕn)(?=[^\\p{L}]|$)', fastAny: ['ngi'] },
    { id: 'pron_1du_incl_pa', category: 'Đại từ', label: 'Ngôi 1 đôi gộp (pá)', regex: '(?:^|[^\\p{L}])pá(?=[^\\p{L}]|$)', fastAny: ['pá'] },
    { id: 'pron_1pl_incl_pi', category: 'Đại từ', label: 'Ngôi 1 nhiều gộp (pin/piên/pian)', regex: '(?:^|[^\\p{L}])(?:pin|piên|pian|piĕn)(?=[^\\p{L}]|$)', fastAny: ['pi'] },
    { id: 'pron_2sg_eh', category: 'Đại từ', label: 'Ngôi 2 số ít (eh / êh)', regex: '(?:^|[^\\p{L}])(?:eh|êh)(?=[^\\p{L}]|$)', fastAny: ['eh', 'êh'] },
    { id: 'pron_2_po', category: 'Đại từ', label: 'Ngôi 2 đôi/nhiều (pó)', regex: '(?:^|[^\\p{L}])pó(?=[^\\p{L}]|$)', fastAny: ['pó'] },
    { id: 'pron_3sg_ga', category: 'Đại từ', label: 'Ngôi 3 số ít & lặp chủ đề (gá)', regex: '(?:^|[^\\p{L}])gá(?=[^\\p{L}]|$)', fastAny: ['gá'] },
    { id: 'pron_3du_prei', category: 'Đại từ', label: 'Ngôi 3 đôi (préi / prếi)', regex: '(?:^|[^\\p{L}])(?:préi|prếi)(?=[^\\p{L}]|$)', fastAny: ['préi', 'prếi'] },
    { id: 'pron_3pl_vai', category: 'Đại từ', label: 'Ngôi 3 nhiều (vai / vâi)', regex: '(?:^|[^\\p{L}])(?:vai|vâi)(?=[^\\p{L}]|$)', fastAny: ['vai', 'vâi'] },
    { id: 'pron_refl_xeh', category: 'Đại từ', label: 'Đồng sở chỉ / tự thân (xeh / xêh)', regex: '(?:^|[^\\p{L}])x[eê]h(?=[^\\p{L}]|$)', fastAny: ['xeh', 'xêh'] },
    { id: 'pron_poss_dei', category: 'Đại từ', label: 'Sở hữu trang trọng / tự thân (dêi)', regex: '(?:^|[^\\p{L}])dêi(?=[^\\p{L}]|$)', fastAny: ['dêi'] },
    { id: 'pron_recip_deipo', category: 'Đại từ', label: 'Tương hỗ (dêi pó / dêi rơpó)', regex: '(?:^|[^\\p{L}])dêi\\s+(?:rơ)?pó(?=[^\\p{L}]|$)', fastAll: ['dêi', 'pó'] },
    { id: 'tam_perf_hiang', category: 'TAM', label: 'Đã / hoàn thành (hiáng/híêng/hiăng/hiă)', regex: '(?:^|[^\\p{L}])(?:hiáng|híêng|hiăng|hiă|hĭăng)(?=[^\\p{L}]|$)', fastAny: ['hiá', 'híê', 'hiă', 'hĭă'] },
    { id: 'tam_prog_de', category: 'TAM', label: 'Đang diễn tiến (dế)', regex: '(?:^|[^\\p{L}])dế(?=[^\\p{L}]|$)', fastAny: ['dế'] },
    { id: 'tam_recent_neu', category: 'TAM', label: 'Vừa mới / nữa (neố / nếu / nếo)', regex: '(?:^|[^\\p{L}])(?:neố|nếu|nếo)(?=[^\\p{L}]|$)', fastAny: ['neố', 'nếu', 'nếo'] },
    { id: 'tam_compl_klei', category: 'TAM', label: 'Xong / sau đó (klei / klêi)', regex: '(?:^|[^\\p{L}])(?:klei|klêi)(?=[^\\p{L}]|$)', fastAny: ['klei', 'klêi'] },
    { id: 'tam_va', category: 'TAM', label: 'Muốn / sắp / để (va / vâ)', regex: '(?:^|[^\\p{L}])(?:va|vâ)(?=[^\\p{L}]|$)', fastAny: ['va', 'vâ'] },
    { id: 'tam_ko', category: 'TAM', label: 'Tương lai (kô)', regex: '(?:^|[^\\p{L}])kô(?=[^\\p{L}]|$)', fastAny: ['kô'] },
    { id: 'mod_athe', category: 'Tình thái', label: 'Phải / cần (athế / thế)', regex: '(?:^|[^\\p{L}])(?:athế|thế)(?=[^\\p{L}]|$)', fastAny: ['thế'] },
    { id: 'mod_khoh', category: 'Tình thái', label: 'Có thể / được (khoh)', regex: '(?:^|[^\\p{L}])khoh(?=[^\\p{L}]|$)', fastAny: ['khoh'] },
    { id: 'mod_chieng', category: 'Tình thái', label: 'Có thể / trở thành (chiêng / chiang / chiâng)', regex: '(?:^|[^\\p{L}])(?:chiêng|chiang|chiâng)(?=[^\\p{L}]|$)', fastAny: ['chi'] },
    { id: 'mod_pang', category: 'Tình thái', label: 'Đủ sức / dám (páng)', regex: '(?:^|[^\\p{L}])páng(?=[^\\p{L}]|$)', fastAny: ['páng'] },
    { id: 'mod_cha', category: 'Tình thái & Bị động', label: 'Đạt được / được hưởng (châ / cha)', regex: '(?:^|[^\\p{L}])(?:châ|cha)(?=[^\\p{L}]|$)', fastAny: ['châ', 'cha'] },
    { id: 'mod_xun', category: 'Tình thái', label: 'Cũng / Vẫn (xun / xuân / hơnun)', regex: '(?:^|[^\\p{L}])(?:xun|xuân|hơnun)(?=[^\\p{L}]|$)', fastAny: ['xun', 'xuân', 'hơnun'] },
    { id: 'neg_oh_ta', category: 'Phủ định', label: 'Phủ định (ôh tá / ôh ta)', regex: '(?:^|[^\\p{L}])ôh\\s+t(?:a|á|u)(?=[^\\p{L}]|$)', fastAny: ['ôh'] },
    { id: 'neg_oh_ti', category: 'Phủ định', label: 'Phủ định (ôh ti)', regex: '(?:^|[^\\p{L}])ôh\\s+ti(?=[^\\p{L}]|$)', fastAll: ['ôh', 'ti'] },
    { id: 'neg_cop_xe', category: 'Phủ định', label: 'Phủ định định danh ((ôh) ta/ti xê)', regex: '(?:^|[^\\p{L}])(?:ôh\\s+)?t(?:a|á|i)\\s+xê(?=[^\\p{L}]|$)', fastAny: ['xê'] },
    { id: 'neg_not_yet', category: 'Phủ định', label: 'Chưa (ta hài / ti hai / hai... iêh)', regex: '(?:^|[^\\p{L}])(?:t(?:a|á)\\s+hài|ti\\s+hai)(?=[^\\p{L}]|$)', fastAny: ['hài', 'hai'] },
    { id: 'neg_prohib', category: 'Phủ định', label: 'Cấm đoán (ma ta / pôi ta / pôu tá)', regex: '(?:^|[^\\p{L}])(?:ma\\s+ta|p[ôo][iu]\\s+t[aá])(?=[^\\p{L}]|$)', fastAny: ['ma ta', 'pôi', 'pôu', 'poi', 'pou'] },
    { id: 'q_hom', category: 'Nghi vấn', label: 'Câu hỏi Có/Không ((a) hôm)', regex: '(?:^|[^\\p{L}])(?:a\\s+)?hôm(?=[^\\p{L}]|$)', fastAny: ['hôm'] },
    { id: 'q_kobo', category: 'Nghi vấn', label: 'Từ hỏi Ai (kơbố)', regex: '(?:^|[^\\p{L}])kơbố(?=[^\\p{L}]|$)', fastAny: ['kơbố'] },
    { id: 'q_klai', category: 'Nghi vấn', label: 'Từ hỏi Cái gì / Nào (ki klai / klâi / kilai)', regex: '(?:^|[^\\p{L}])(?:ki\\s+kl[aâ]i|k[i]?l[aâ]i)(?=[^\\p{L}]|$)', fastAny: ['klai', 'klâi', 'kilai', 'kilâi'] },
    { id: 'q_u_lai', category: 'Nghi vấn', label: 'Từ hỏi Ở đâu (u lai / u lâi)', regex: '(?:^|[^\\p{L}])u\\s+l[aâ]i(?=[^\\p{L}]|$)', fastAny: ['lai', 'lâi'] },
    { id: 'q_to_lai', category: 'Nghi vấn', label: 'Từ hỏi Bao nhiêu / Mấy (to lai / to lâi / tơkéa lai)', regex: '(?:^|[^\\p{L}])(?:to|tơkéa)\\s+l[aâ]i(?=[^\\p{L}]|$)', fastAny: ['lai', 'lâi'] },
    { id: 'q_ti_lai', category: 'Nghi vấn', label: 'Từ hỏi Tại sao / Thế nào (ti lai / ti lâi)', regex: '(?:^|[^\\p{L}])ti\\s+l[aâ]i(?=[^\\p{L}]|$)', fastAny: ['lai', 'lâi'] },
    { id: 'q_choice_lo', category: 'Nghi vấn', label: 'Câu hỏi lựa chọn (lo)', regex: '(?:^|[^\\p{L}])lo(?=[^\\p{L}]|$)', fastAny: ['lo'] },
    { id: 'syn_rel_ki', category: 'Cú pháp', label: 'Từ quan hệ / xác định (ki)', regex: '(?:^|[^\\p{L}])ki(?=[^\\p{L}]|$)', fastAny: ['ki'] },
    { id: 'syn_nom_todroang', category: 'Danh hóa', label: 'Danh hóa trừu tượng (tơdroăng / tơdróang / tơdroă)', regex: '(?:^|[^\\p{L}])tơdr(?:oăng|óang|ôang|oă)(?=[^\\p{L}]|$)', fastAny: ['tơdr'] },
    { id: 'syn_nom_tua', category: 'Danh hóa', label: 'Danh hóa nơi chốn/người (túa)', regex: '(?:^|[^\\p{L}])túa(?=[^\\p{L}]|$)', fastAny: ['túa'] },
    { id: 'syn_nom_ke', category: 'Danh hóa', label: 'Danh hóa sự vật (kế)', regex: '(?:^|[^\\p{L}])kế(?=[^\\p{L}]|$)', fastAny: ['kế'] },
    { id: 'syn_pass_tro', category: 'Bị động', label: 'Bị động / chịu tác động (tro)', regex: '(?:^|[^\\p{L}])tro(?=[^\\p{L}]|$)', fastAny: ['tro'] },
    { id: 'syn_res_i', category: 'Cú pháp', label: 'Tiểu từ kết quả / mục đích (i)', regex: '(?:^|[^\\p{L}])i(?=[^\\p{L}]|$)', fastAny: ['i'] },
    { id: 'quant_mau', category: 'Lượng từ', label: 'Chỉ số nhiều (mâu / mau)', regex: '(?:^|[^\\p{L}])(?:mâu|mau)(?=[^\\p{L}]|$)', fastAny: ['mâu', 'mau'] },
    { id: 'quant_khu', category: 'Lượng từ', label: 'Loại từ / nhóm (khu)', regex: '(?:^|[^\\p{L}])khu(?=[^\\p{L}]|$)', fastAny: ['khu'] },
    { id: 'quant_tum', category: 'Lượng từ', label: 'Tất cả / toàn thể (tâi tâng / tai tang / túm)', regex: '(?:^|[^\\p{L}])(?:tâi\\s+tâng|tai\\s+tang|túm)(?=[^\\p{L}]|$)', fastAny: ['tâi', 'tai', 'túm'] },
    { id: 'quant_rem', category: 'Lượng từ', label: 'Mỗi / mọi (rem / rêm / tơrêm)', regex: '(?:^|[^\\p{L}])(?:tơ)?r[eê]m(?=[^\\p{L}]|$)', fastAny: ['rem', 'rêm'] },
    { id: 'corr_not_only', category: 'Câu phức', label: 'Không những... mà còn (ôh tá xê to ... mê ối)', regex: '(?:^|[^\\p{L}])ôh\\s+t[aá]\\s+xê\\s+(?:to|tô)[^.!?]*?mê\\s+(?:ối|xun)(?=[^\\p{L}]|$)', fastAll: ['ôh', 'xê', 'mê'] },
    { id: 'corr_re_re', category: 'Câu phức', label: 'Càng... càng... (rế ... rế ...)', regex: '(?:^|[^\\p{L}])rế(?=[^\\p{L}])[^.!?]*?(?:^|[^\\p{L}])rế(?=[^\\p{L}]|$)', fastAny: ['rế'] },
    { id: 'corr_hloi_hloi', category: 'Câu phức', label: 'Vừa... vừa... (hlối ... hlối ...)', regex: '(?:^|[^\\p{L}])hlối(?=[^\\p{L}])[^.!?]*?(?:^|[^\\p{L}])hlối(?=[^\\p{L}]|$)', fastAny: ['hlối'] },
    { id: 'conj_tang', category: 'Liên từ', label: 'Điều kiện Nếu (tâng / tang)', regex: '(?:^|[^\\p{L}])(?:tâng|tang)(?=[^\\p{L}]|$)', fastAny: ['tâng', 'tang'] },
    { id: 'conj_xua', category: 'Liên từ', label: 'Nguyên nhân Vì (xúa / xua)', regex: '(?:^|[^\\p{L}])x[uú]a(?=[^\\p{L}]|$)', fastAny: ['xua', 'xúa'] },
    { id: 'conj_laga', category: 'Liên từ', label: 'Tương phản Nhưng / Tuy nhiên (laga)', regex: '(?:^|[^\\p{L}])laga(?=[^\\p{L}]|$)', fastAny: ['laga'] },
    { id: 'conj_konom', category: 'Liên từ', label: 'Nhờ vào / Nhờ có (kơnôm)', regex: '(?:^|[^\\p{L}])kơnôm(?=[^\\p{L}]|$)', fastAny: ['kơnôm'] },
    { id: 'conj_melua', category: 'Liên từ', label: 'Nhượng bộ Dù / Tuy (me lua / méluâ)', regex: '(?:^|[^\\p{L}])(?:me\\s+lua|melua|méluâ)(?=[^\\p{L}]|$)', fastAny: ['lua', 'luâ'] },
    { id: 'conj_bang', category: 'Giới từ & Liên từ', label: 'Đa năng Với / Và / Bằng (\'báng / \'bă / ƀă)', regex: '(?:^|[^\\p{L}])(?:\'báng|\'bă|ƀă|ƀáng)(?=[^\\p{L}]|$)', fastAny: ['\'b', 'ƀ'] },

    // === 16 new v4.0 grammar & discourse markers ===
    { id: 'cop_cho', category: 'Cú pháp', label: 'Hệ từ định danh trang trọng (cho)', regex: '(?:^|[^\\p{L}])cho(?=[^\\p{L}]|$)', fastAny: ['cho'] },
    { id: 'neg_bu', category: 'Phủ định', label: 'Tiểu từ phủ nhận tồn tại / chưa đạt (bu)', regex: '(?:^|[^\\p{L}])bu(?=[^\\p{L}]|$)', fastAny: ['bu'] },
    { id: 'disc_klei_ko_nai', category: 'Liên kết diễn ngôn', label: 'Chuyển tiếp sau đó (klêi kơ \'nâi / klêi mê)', regex: '(?:^|[^\\p{L}])kl[eê]i\\s+(?:kơ\\s+\'?n[aâ]i|mê)(?=[^\\p{L}]|$)', fastAny: ['klêi', 'klei'] },
    { id: 'disc_dreng', category: 'Liên kết diễn ngôn', label: 'Thời điểm khi / lúc (drêng / tơdrêng)', regex: '(?:^|[^\\p{L}])(?:tơ)?drêng(?=[^\\p{L}]|$)', fastAny: ['drêng'] },
    { id: 'disc_sap_ing_troh', category: 'Liên kết diễn ngôn', label: 'Phạm vi từ ... đến ... (sap ing ... troh)', regex: '(?:^|[^\\p{L}])sap\\s+ing[^.!?]{1,140}?(?:^|[^\\p{L}])troh(?=[^\\p{L}]|$)', fastAll: ['sap', 'ing', 'troh'] },
    { id: 'disc_paking', category: 'Liên kết diễn ngôn', label: 'Bổ sung ngoài ra / bên cạnh (pakĭng)', regex: '(?:^|[^\\p{L}])pak[iĭ]ng(?=[^\\p{L}]|$)', fastAny: ['pakĭng', 'paking'] },
    { id: 'disc_maloi', category: 'Liên kết diễn ngôn', label: 'Nhấn mạnh đặc biệt là (malối)', regex: '(?:^|[^\\p{L}])mal[oôố]i(?=[^\\p{L}]|$)', fastAny: ['malối', 'malôi', 'maloi'] },
    { id: 'disc_tio', category: 'Liên kết diễn ngôn', label: 'Theo / căn cứ theo (tiô)', regex: '(?:^|[^\\p{L}])tiô(?=[^\\p{L}]|$)', fastAny: ['tiô'] },
    { id: 'disc_moi_tiah', category: 'Liên kết diễn ngôn', label: 'So sánh tương đồng như là (môi tiah)', regex: '(?:^|[^\\p{L}])môi\\s+tiah(?=[^\\p{L}]|$)', fastAll: ['môi', 'tiah'] },
    { id: 'disc_xua_me', category: 'Liên kết diễn ngôn', label: 'Kết luận vì vậy / do đó (xua mê)', regex: '(?:^|[^\\p{L}])x[uú]a\\s+mê(?=[^\\p{L}]|$)', fastAll: ['mê'], fastAny: ['xua', 'xúa'] },
    { id: 'disc_la_ngia', category: 'Liên kết diễn ngôn', label: 'Hướng tương lai / phía trước (la ngiâ)', regex: '(?:^|[^\\p{L}])la\\s+ngi[aâ](?=[^\\p{L}]|$)', fastAny: ['la ngiâ', 'la ngia'] },
    { id: 'disc_hdr_nah', category: 'Liên kết diễn ngôn', label: 'Quá khứ / trước đây (hdrối / nah)', regex: '(?:^|[^\\p{L}])(?:hdrối|nah)(?=[^\\p{L}]|$)', fastAny: ['hdrối', 'nah'] },
    { id: 'comp_ta', category: 'So sánh', label: 'So sánh hơn (tâ)', regex: '(?:^|[^\\p{L}])tâ(?=[^\\p{L}]|$)', fastAny: ['tâ'] },
    { id: 'comp_pochong', category: 'So sánh', label: 'So sánh đối chiếu (pơchông / tơxâng)', regex: '(?:^|[^\\p{L}])(?:pơchông|tơxâng)(?=[^\\p{L}]|$)', fastAny: ['pơchông', 'tơxâng'] },
    { id: 'mod_potoi', category: 'Tình thái', label: 'Tiếp diễn / tiếp tục (pơtối)', regex: '(?:^|[^\\p{L}])pơtối(?=[^\\p{L}]|$)', fastAny: ['pơtối'] },
    { id: 'corr_re_hia_re', category: 'Câu phức', label: 'Tăng tiến ngày càng (rế hía rế)', regex: '(?:^|[^\\p{L}])rế\\s+h[ií]a\\s+rế(?=[^\\p{L}]|$)', fastAny: ['rế hía rế', 'rế hia rế'] }
];

const GENRE_CORE_FEATURE_IDS = [
    'pron_poss_dei',
    'syn_nom_tua',
    'cop_cho',
    'syn_nom_todroang',
    'pron_3pl_vai',
    'syn_rel_ki',
    'syn_pass_tro',
    'pron_3sg_ga',
    'corr_re_hia_re',
    'mod_cha',
    'neg_oh_ta',
    'pron_1du_excl_ma',
    'pron_1sg_a',
    'pron_2sg_eh',
    'conj_laga',
    'conj_konom',
    'neg_bu',
    'mod_potoi'
];
const GENRE_CORE_FEATURE_SET = new Set(GENRE_CORE_FEATURE_IDS);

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

const SVC_ACTION_RESULT_PAIRS = [
    'pêi pro',
    'pêi lo',
    'pêi klêi',
    'pêi kâ',
    'pêi cheăng'
];

const SVC_MOTION_GOAL_PAIRS = [
    'lăm troh',
    'lăm ngăn',
    'lăm pêi',
    'lăm hriâm',
    'troh lăm',
    'lo lăm',
    'vêh pro',
    'chu troh'
];

const SVC_ACTION_RESULT_SET = new Set(SVC_ACTION_RESULT_PAIRS);
const SVC_MOTION_GOAL_SET = new Set(SVC_MOTION_GOAL_PAIRS);

// Function words, pronouns, determiners, and particles excluded from passive `châ/tro + V` right-slot
const NON_VERB_PASSIVE_SLOT = new Set([
    'a', 'u', 'i', 'o', 'ơ', 'cho', 'la', 'mê', 'xua', 'xúa', 'ing', 'tung', 'dêi', 'ki',
    'ƀă', "'bă", "'báng", 'va', 'vâ', 'nếo', 'kô', 'mâu', 'mau', 'rêm', 'rem', 'tơrêm',
    'vâi', 'vai', 'gá', 'á', 'áu', 'má', 'pá', 'pin', 'ngin', 'pó', 'eh', 'êh', 'prếi',
    'ngế', 'môi', 'to', 'tô', 'hên', 'khu', 'laga', 'kơnôm', 'tâng', 'tang', 'xun', 'xuân',
    'ôh', 'tá', 'ta', 'ti', 'bu', 'kơ', 'tơ', 'pơ', 'mơ', 'rơ', 'hơ', 'lơ', 'tiah', 'tiô', 'tâ', 'rế', 'hlối', 'nhên', 'khât',
    'drêng', 'nah', 'hdrối', 'nôkố', 'nốkố', 'lâp', 'tơdroăng', 'hơnăm', 'pơlê', 'tơnêi',
    'hâi', 'khê', 'kế', 'túa', 'châ', 'tro', 'hiăng', 'hiáng', 'dế', 'ối', 'hôm', 'lo',
    'bêng', 'kong', 'cheăm', 'việt', 'nam', 'đảng', 'nhà', 'nước', 'trung', 'ương'
]);

// Curated core Xơ Đăng verbs for accurate V1 + V2 + V3 serial verb chain mining
const CORE_SERIAL_VERBS = new Set([
    'lăm', 'lám', 'troh', 'lo', 'mot', 'vêh', 'chu', 'tăk', 'pêi', 'pro', 'klêi', 'kâ',
    'ôu', 'ngăn', 'hriâm', 'hok', 'tối', 'xo', 'gum', 'rêh', 'ối', 'pơkâ', 'tơbleăng',
    'tơkŭm', 'mơnhông', 'pơtối', 'rak', 'veăng', 'hnê', 'mơdêk', 'tăng', 'pơkuâ', 'mơđah',
    'chêh', 'châ', 'tro', 'djâ', 'pêt', 'păn', 'mơdró', 'kơtau', 'kơtâu', 'kơxô', 'tơrŭm',
    'pơchên', 'mơhno', "hơ'muăn", 'pơreăng', 'tơplôu', 'hlo', 'kơdĕng', 'tơvâ', 'mơnhên',
    'tuăn', 'pơxiam', 'tơgăm', 'mơgêi', 'tơmot', "tơ'mot", 'tơxâng', 'pơchông', 'tơpui',
    'tơpŭi', 'ăm', 'hlê', "'nâi", 'nâi', 'pơlơ', 'mơjiâng', 'prôk', 'sĕa', 'séa', 'kring',
    'vế', 'teăn', 'pế', 'bơk', 'pơxêh', 'krô', 'hơnha', 'rơhêng', 'pơlă', 'tơkêa'
]);

const DIACHRONIC_MARKERS = [
    { id: 'bBar_ba', label: 'ƀă', group: 'implosive_ba', regex: '(?:^|[^\\p{L}])ƀă(?=[^\\p{L}]|$)', fastAny: ['ƀă'] },
    { id: 'apos_ba', label: '\'bă', group: 'implosive_ba', regex: '(?:^|[^\\p{L}])\'bă(?=[^\\p{L}]|$)', fastAny: ['\'bă'] },
    { id: 'apos_bang', label: '\'báng', group: 'implosive_ba', regex: '(?:^|[^\\p{L}])\'báng(?=[^\\p{L}]|$)', fastAny: ['\'báng'] },
    { id: 'oh_ta', label: 'ôh tá/ta', group: 'negation', regex: '(?:^|[^\\p{L}])ôh\\s+t[aá](?=[^\\p{L}]|$)', fastAny: ['ôh'] },
    { id: 'oh_ti', label: 'ôh ti', group: 'negation', regex: '(?:^|[^\\p{L}])ôh\\s+ti(?=[^\\p{L}]|$)', fastAll: ['ôh', 'ti'] },
    { id: 'chiang_circ', label: 'chiâng', group: 'chiang', regex: '(?:^|[^\\p{L}])chiâng(?=[^\\p{L}]|$)', fastAny: ['chiâng'] },
    { id: 'chiang_plain', label: 'chiang', group: 'chiang', regex: '(?:^|[^\\p{L}])chiang(?=[^\\p{L}]|$)', fastAny: ['chiang'] },
    { id: 'xuan', label: 'xuân', group: 'xun', regex: '(?:^|[^\\p{L}])xuân(?=[^\\p{L}]|$)', fastAny: ['xuân'] },
    { id: 'xun', label: 'xun', group: 'xun', regex: '(?:^|[^\\p{L}])xun(?=[^\\p{L}]|$)', fastAny: ['xun'] },
    { id: 'mau_circ', label: 'mâu', group: 'mau', regex: '(?:^|[^\\p{L}])mâu(?=[^\\p{L}]|$)', fastAny: ['mâu'] },
    { id: 'mau_plain', label: 'mau', group: 'mau', regex: '(?:^|[^\\p{L}])mau(?=[^\\p{L}]|$)', fastAny: ['mau'] },
    { id: 'hiang_breve', label: 'hiăng', group: 'hiang', regex: '(?:^|[^\\p{L}])hiăng(?=[^\\p{L}]|$)', fastAny: ['hiăng'] },
    { id: 'hiang_acute', label: 'hiáng', group: 'hiang', regex: '(?:^|[^\\p{L}])hiáng(?=[^\\p{L}]|$)', fastAny: ['hiáng'] },
    { id: 'cha', label: 'châ', group: 'grammar', regex: '(?:^|[^\\p{L}])châ(?=[^\\p{L}]|$)', fastAny: ['châ'] },
    { id: 'bu', label: 'bu', group: 'grammar', regex: '(?:^|[^\\p{L}])bu(?=[^\\p{L}]|$)', fastAny: ['bu'] },
    { id: 'laga', label: 'laga', group: 'grammar', regex: '(?:^|[^\\p{L}])laga(?=[^\\p{L}]|$)', fastAny: ['laga'] },
    { id: 'konom', label: 'kơnôm', group: 'grammar', regex: '(?:^|[^\\p{L}])kơnôm(?=[^\\p{L}]|$)', fastAny: ['kơnôm'] }
];

const COMPOUND_TERMINOLOGY_SPECS = [
    // Group 1: Địa lý – Hành chính lãnh thổ
    { group: 'Địa lý – Hành chính lãnh thổ', pattern: 'kong pơlê' },
    { group: 'Địa lý – Hành chính lãnh thổ', pattern: 'tơnêi têa' },
    { group: 'Địa lý – Hành chính lãnh thổ', pattern: 'kuăn pơlê' },
    { group: 'Địa lý – Hành chính lãnh thổ', pattern: 'kuăn ngo' },
    { group: 'Địa lý – Hành chính lãnh thổ', pattern: 'pơlê pơla' },
    // Group 2: Lãnh đạo – Quản trị công
    { group: 'Lãnh đạo – Quản trị công', pattern: 'hnê ngăn' },
    { group: 'Lãnh đạo – Quản trị công', pattern: 'kăn xiâm' },
    { group: 'Lãnh đạo – Quản trị công', pattern: 'xiâm hnê ngăn' },
    { group: 'Lãnh đạo – Quản trị công', pattern: 'kăn xiâm hnê ngăn' },
    { group: 'Lãnh đạo – Quản trị công', pattern: 'pơkuâ hnê ngăn' },
    { group: 'Lãnh đạo – Quản trị công', pattern: 'ngế pro xiâm hnê' },
    // Group 3: Danh hóa sự việc & đời sống
    { group: 'Danh hóa sự việc & đời sống', pattern: 'tơdroăng rêh ối' },
    { group: 'Danh hóa sự việc & đời sống', pattern: 'tơdroăng cheăng' },
    { group: 'Danh hóa sự việc & đời sống', pattern: 'tơdroăng nếo ai' },
    { group: 'Danh hóa sự việc & đời sống', pattern: 'hnoăng cheăng' },
    { group: 'Danh hóa sự việc & đời sống', pattern: 'túa lĕm tro' },
    // Group 4: Tập hợp – Lượng hóa tổ chức
    { group: 'Tập hợp – Lượng hóa tổ chức', pattern: 'tơkŭm po' },
    { group: 'Tập hợp – Lượng hóa tổ chức', pattern: 'mâu tơdroăng' },
    { group: 'Tập hợp – Lượng hóa tổ chức', pattern: 'mâu ngế' },
    // Group 5: Lao động – Sản xuất – Kinh tế
    { group: 'Lao động – Sản xuất – Kinh tế', pattern: 'pêi cheăng' },
    { group: 'Lao động – Sản xuất – Kinh tế', pattern: 'pêi pro' },
    { group: 'Lao động – Sản xuất – Kinh tế', pattern: 'cheăng kâ' },
    { group: 'Lao động – Sản xuất – Kinh tế', pattern: 'chiâk deăng' },
    // Group 6: Truyền thông – Tuyên truyền
    { group: 'Truyền thông – Tuyên truyền', pattern: 'tơplôu ƀă tơbleăng' }
];

const HTML_NAMED_ENTITY_RE = /&[a-zA-Z]{2,12};/;
const HTML_NUMERIC_ENTITY_RE = /&(?:#\d{2,6}|#x[0-9a-fA-F]{2,5});/;
const LEGACY_BACKSLASH_BREVE_RE = /[aAeEiIoOuUơƠưƯêÊôÔâÂ]\\/;
const UNICODE_LETTER_RE = /\p{L}/u;

function cleanForPattern(text) {
    return normalizeNfc(text).replace(/[’‘`]/g, "'").toLowerCase();
}

function stripMasthead(text) {
    return normalizeNfc(text).replace(VOV_MASTHEAD_RE, '').trim();
}

function canonicalizeCategory(rawCategory) {
    const cleaned = normalizeNfc(rawCategory || 'khac');
    return VOV4_CATEGORY_ALIASES[cleaned] || cleaned;
}

function roundTo(value, decimals = 2) {
    if (!Number.isFinite(value)) return 0;
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}

function per1k(count, words) {
    return words > 0 ? roundTo((count / words) * 1000, 2) : 0;
}

function pct(part, total) {
    return total > 0 ? roundTo((part / total) * 100, 2) : 0;
}

function matchesFastFilter(lower, spec) {
    if (spec.fastAll) {
        for (let i = 0; i < spec.fastAll.length; i += 1) {
            if (!lower.includes(spec.fastAll[i])) return false;
        }
    }
    if (spec.fastAny) {
        for (let i = 0; i < spec.fastAny.length; i += 1) {
            if (lower.includes(spec.fastAny[i])) return true;
        }
        return false;
    }
    return true;
}

function countRegexMatches(re, str) {
    re.lastIndex = 0;
    let count = 0;
    while (re.exec(str) !== null) {
        count += 1;
    }
    return count;
}

function extractArticleYear(art) {
    const candidates = [art?.date, art?.publishedAt, art?.title, art?.url];
    for (const raw of candidates) {
        if (!raw) continue;
        const m = String(raw).match(/(?:^|[^\d])(20(?:1[5-9]|2[0-6]))(?:[^\d]|$)/);
        if (m) return Number(m[1]);
    }
    return null;
}

function extractArticleIdKey(art) {
    if (art?.articleId) return String(art.articleId);
    const url = String(art?.url || '').trim();
    if (!url) return '';
    const m = url.match(/-(\d+)\.vov4(?:\?|#|$)/i);
    return m ? m[1] : url;
}

function hasUnmatchedLegacyBracket(text, openChar, closeChar) {
    if (!text || !text.includes(openChar)) return false;
    const openStack = [];
    const matchedOpens = new Set();

    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (ch === openChar) {
            const prevChar = i > 0 ? text[i - 1] : '';
            const prev2 = i > 1 ? text[i - 2] : '';
            const isMidWord = UNICODE_LETTER_RE.test(prevChar)
                || prevChar === "'"
                || prevChar === '’'
                || (prevChar === '-' && UNICODE_LETTER_RE.test(prev2));
            if (!isMidWord) {
                openStack.push(i);
            }
        } else if (ch === closeChar && openStack.length > 0) {
            matchedOpens.add(openStack.pop());
        }
    }

    for (let i = 0; i < text.length; i += 1) {
        if (
            text[i] === openChar
            && !matchedOpens.has(i)
            && i + 1 < text.length
            && UNICODE_LETTER_RE.test(text[i + 1])
        ) {
            return true;
        }
    }
    return false;
}

function createOrthographyAccumulator(label) {
    const dakToRe = /\b(?:hiáng|híêng|máng|kóng|'báng|tơdróang|lóang|véang|kuán|pún)\b/gu;
    const tmrRe = /\b(?:hiăng|hiă|mă|kŏ|'bă|ƀă|tơdroăng|tơdroă|loă|veă|kuăn|kuĕ|pŭn|puĭ|mâu|châ|vâ|laga)\b/gu;
    const implosiveRe = /ƀ/g;
    const aposBRe = /'b/g;
    const caronRe = /[ěǒǎǐǔĚǑǍǏǓ]/g;

    let sentenceOrRowCount = 0;
    let dakToNasalCount = 0;
    let tmrVovBreveGlottalCount = 0;
    let implosiveBBarCount = 0;
    let apostropheBCount = 0;
    let caronTypoCount = 0;

    return {
        add(rawXd) {
            sentenceOrRowCount += 1;
            const clean = normalizeNfc(rawXd).replace(/[’‘`]/g, "'");
            const low = clean.toLowerCase();
            dakToNasalCount += countRegexMatches(dakToRe, low);
            tmrVovBreveGlottalCount += countRegexMatches(tmrRe, low);
            if (low.includes('ƀ')) implosiveBBarCount += countRegexMatches(implosiveRe, low);
            if (low.includes("'b")) apostropheBCount += countRegexMatches(aposBRe, low);
            caronTypoCount += countRegexMatches(caronRe, clean);
        },
        finalize() {
            return {
                corpus: label,
                sentenceOrRowCount,
                dakToNasalCount,
                tmrVovBreveGlottalCount,
                implosiveBBarCount,
                apostropheBCount,
                caronTypoCount
            };
        }
    };
}

/**
 * Exact O(1)-RAM sentence length histogram for exact mean, p50, p90, min, max across 330k+ sentences.
 */
function createLengthHistogram(label) {
    const BUCKET_LIMIT = 512;
    const buckets = new Uint32Array(BUCKET_LIMIT);
    const overflow = new Map();
    let sentenceCount = 0;
    let totalWords = 0;
    let minWords = Infinity;
    let maxWords = 0;

    const getQuantile = (q) => {
        if (sentenceCount === 0) return 0;
        const targetRank = Math.max(1, Math.ceil(sentenceCount * q));
        let acc = 0;
        for (let len = 0; len < BUCKET_LIMIT; len += 1) {
            const c = buckets[len];
            if (c > 0) {
                acc += c;
                if (acc >= targetRank) return len;
            }
        }
        const sortedOverflow = [...overflow.entries()].sort((a, b) => a[0] - b[0]);
        for (const [len, c] of sortedOverflow) {
            acc += c;
            if (acc >= targetRank) return len;
        }
        return maxWords;
    };

    return {
        add(wordCount) {
            if (!Number.isFinite(wordCount) || wordCount <= 0) return;
            sentenceCount += 1;
            totalWords += wordCount;
            if (wordCount < minWords) minWords = wordCount;
            if (wordCount > maxWords) maxWords = wordCount;
            if (wordCount < BUCKET_LIMIT) {
                buckets[wordCount] += 1;
            } else {
                overflow.set(wordCount, (overflow.get(wordCount) || 0) + 1);
            }
        },
        finalize() {
            return {
                label,
                sentenceCount,
                totalWords,
                avgWords: sentenceCount > 0 ? roundTo(totalWords / sentenceCount, 2) : 0,
                p50: getQuantile(0.5),
                p90: getQuantile(0.9),
                minWords: sentenceCount > 0 ? minWords : 0,
                maxWords
            };
        }
    };
}

function updateSvcEntry(map, key, extraFields, cleanSent, title, url) {
    let rec = map.get(key);
    if (!rec) {
        rec = {
            pattern: key,
            ...extraFields,
            count: 0,
            sampleSentence: '',
            sampleTitle: '',
            sampleUrl: ''
        };
        map.set(key, rec);
    }
    rec.count += 1;
    if (cleanSent && cleanSent.length >= 25 && cleanSent.length <= 200) {
        if (!rec.sampleSentence || (cleanSent.length < rec.sampleSentence.length && cleanSent.length >= 35)) {
            rec.sampleSentence = cleanSent;
            rec.sampleTitle = title;
            rec.sampleUrl = url;
        }
    } else if (!rec.sampleSentence && cleanSent) {
        rec.sampleSentence = cleanSent.slice(0, 220);
        rec.sampleTitle = title;
        rec.sampleUrl = url;
    }
}

function isValidPassiveVerbToken(tok) {
    if (!tok || tok.length < 2) return false;
    if (/\d/.test(tok)) return false;
    if (NON_VERB_PASSIVE_SLOT.has(tok)) return false;
    return true;
}

function readOptionalWorkbook(filePath) {
    if (filePath && fs.existsSync(filePath)) {
        return readXlsxWorkbook(filePath);
    }
    return { sheets: new Map(), sheetOrder: [] };
}

function collectAcademicSentenceBuckets(options) {
    const targetPath = options.targetPath || 'docs/Từ Điển.xlsx';
    const vxd2008Path = options.vxd2008Path || 'docs/tu-dien-viet-xo-dang-2008.xlsx';
    const sed1976Path = options.sed1976Path || 'docs/bai-hoc-tieng-se-dang-1976.xlsx';

    const wbTarget = readOptionalWorkbook(targetPath);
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

    const wbVxd = readOptionalWorkbook(vxd2008Path);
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

    const wbSed = readOptionalWorkbook(sed1976Path);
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
        tuDienSents,
        copySheet1Sents,
        dataCuSents,
        vxdSents,
        sedSents
    };
}

/**
 * Lightweight single-pass scan over raw shard `.jsonl` files to measure the 12-year (2015-2026)
 * digital transition curve: HTML named/numeric entities, legacy Central Highlands IME (`a\`, `[ă`, `{uôn`),
 * vs pure Unicode articles.
 */
function scanRawShardsEncodingCurve(rawShardsDir, chunkSize) {
    if (!rawShardsDir || !fs.existsSync(rawShardsDir)) {
        return null;
    }

    const stat = fs.statSync(rawShardsDir);
    const shardFiles = stat.isDirectory()
        ? fs.readdirSync(rawShardsDir)
            .filter((name) => name.toLowerCase().endsWith('.jsonl') && !name.toLowerCase().endsWith('.failed.jsonl'))
            .sort()
            .map((name) => path.join(rawShardsDir, name))
        : [rawShardsDir];

    if (shardFiles.length === 0) return null;

    const yearMap = new Map();
    for (let y = DIACHRONIC_YEAR_START; y <= DIACHRONIC_YEAR_END; y += 1) {
        yearMap.set(y, {
            year: y,
            articles: 0,
            htmlNamedEntityArticles: 0,
            htmlAnyEntityArticles: 0,
            legacyBackslashArticles: 0,
            legacyBracketArticles: 0,
            legacyImeArticles: 0,
            bothHtmlAndImeArticles: 0,
            pureUnicodeArticles: 0
        });
    }

    const seenIds = new Set();
    let totalUniqueArticles = 0;
    let unknownYearArticles = 0;
    let totalHtmlNamed = 0;
    let totalHtmlAny = 0;
    let totalLegacyBackslash = 0;
    let totalLegacyBracket = 0;
    let totalLegacyIme = 0;
    let totalPureUnicode = 0;

    for (const shardFile of shardFiles) {
        forEachVov4ArticleSync(shardFile, (art) => {
            const cat = canonicalizeCategory(art?.category || '');
            if (EXCLUDED_MULTIMEDIA_CATS.has(cat)) return;

            const idKey = extractArticleIdKey(art);
            if (idKey) {
                if (seenIds.has(idKey)) return;
                seenIds.add(idKey);
            }

            totalUniqueArticles += 1;
            const year = extractArticleYear(art);
            const bucket = year !== null ? yearMap.get(year) : null;
            if (!bucket) {
                unknownYearArticles += 1;
            }

            const parts = [];
            if (art?.title) parts.push(String(art.title));
            if (art?.lead) parts.push(String(art.lead));
            if (Array.isArray(art?.paragraphs) && art.paragraphs.length > 0) {
                for (let i = 0; i < art.paragraphs.length; i += 1) {
                    if (art.paragraphs[i]) parts.push(String(art.paragraphs[i]));
                }
            } else if (Array.isArray(art?.sentences)) {
                for (let i = 0; i < art.sentences.length; i += 1) {
                    if (art.sentences[i]) parts.push(String(art.sentences[i]));
                }
            }
            const rawJoined = parts.join('\n');

            const hasHtmlNamed = HTML_NAMED_ENTITY_RE.test(rawJoined);
            const hasHtmlNumeric = HTML_NUMERIC_ENTITY_RE.test(rawJoined);
            const hasHtmlAny = hasHtmlNamed || hasHtmlNumeric;
            const hasLegacyBackslash = LEGACY_BACKSLASH_BREVE_RE.test(rawJoined);
            const hasLegacyBracket = hasUnmatchedLegacyBracket(rawJoined, '[', ']')
                || hasUnmatchedLegacyBracket(rawJoined, '{', '}');
            const hasLegacyIme = hasLegacyBackslash || hasLegacyBracket;
            const isPureUnicode = !hasHtmlAny && !hasLegacyIme;

            if (hasHtmlNamed) totalHtmlNamed += 1;
            if (hasHtmlAny) totalHtmlAny += 1;
            if (hasLegacyBackslash) totalLegacyBackslash += 1;
            if (hasLegacyBracket) totalLegacyBracket += 1;
            if (hasLegacyIme) totalLegacyIme += 1;
            if (isPureUnicode) totalPureUnicode += 1;

            if (bucket) {
                bucket.articles += 1;
                if (hasHtmlNamed) bucket.htmlNamedEntityArticles += 1;
                if (hasHtmlAny) bucket.htmlAnyEntityArticles += 1;
                if (hasLegacyBackslash) bucket.legacyBackslashArticles += 1;
                if (hasLegacyBracket) bucket.legacyBracketArticles += 1;
                if (hasLegacyIme) bucket.legacyImeArticles += 1;
                if (hasHtmlAny && hasLegacyIme) bucket.bothHtmlAndImeArticles += 1;
                if (isPureUnicode) bucket.pureUnicodeArticles += 1;
            }
        }, { chunkSize });
    }

    const byYear = [...yearMap.values()].map((y) => ({
        ...y,
        htmlNamedEntityPct: pct(y.htmlNamedEntityArticles, y.articles),
        htmlAnyEntityPct: pct(y.htmlAnyEntityArticles, y.articles),
        legacyBackslashPct: pct(y.legacyBackslashArticles, y.articles),
        legacyBracketPct: pct(y.legacyBracketArticles, y.articles),
        legacyImePct: pct(y.legacyImeArticles, y.articles),
        pureUnicodePct: pct(y.pureUnicodeArticles, y.articles)
    }));

    return {
        rawShardsDir: path.resolve(rawShardsDir),
        shardFilesScanned: shardFiles.map((f) => path.basename(f)),
        totalUniqueArticles,
        unknownYearArticles,
        totals: {
            htmlNamedEntityArticles: totalHtmlNamed,
            htmlNamedEntityPct: pct(totalHtmlNamed, totalUniqueArticles),
            htmlAnyEntityArticles: totalHtmlAny,
            htmlAnyEntityPct: pct(totalHtmlAny, totalUniqueArticles),
            legacyBackslashArticles: totalLegacyBackslash,
            legacyBracketArticles: totalLegacyBracket,
            legacyImeArticles: totalLegacyIme,
            legacyImePct: pct(totalLegacyIme, totalUniqueArticles),
            pureUnicodeArticles: totalPureUnicode,
            pureUnicodePct: pct(totalPureUnicode, totalUniqueArticles)
        },
        byYear
    };
}

/**
 * Safety lock refusing writes into `public/` or `docs/*.xlsx` to protect live app bundles & workbooks.
 */
export function assertSafeGrammarOutputPath(outputPath) {
    if (!outputPath || typeof outputPath !== 'string') {
        throw new Error('Output path is required.');
    }
    const resolved = path.resolve(outputPath);
    const normalizedSlashes = resolved.replace(/\\/g, '/').toLowerCase();
    const cwdNormalized = path.resolve(process.cwd()).replace(/\\/g, '/').toLowerCase();
    const rel = path.relative(process.cwd(), resolved).replace(/\\/g, '/').toLowerCase();

    if (
        rel === 'public'
        || rel.startsWith('public/')
        || normalizedSlashes.startsWith(`${cwdNormalized}/public/`)
    ) {
        throw new Error(`Refusing to write grammar output inside public/: ${resolved}`);
    }
    if (
        (rel.startsWith('docs/') || normalizedSlashes.startsWith(`${cwdNormalized}/docs/`))
        && normalizedSlashes.endsWith('.xlsx')
    ) {
        throw new Error(`Refusing to overwrite workbook under docs/*.xlsx: ${resolved}`);
    }
    return resolved;
}

export function analyzeGrammarCorpora(options = {}) {
    const buckets = collectAcademicSentenceBuckets(options);
    const tuDienXlsxAll = [
        ...buckets.tuDienSents,
        ...buckets.copySheet1Sents,
        ...buckets.dataCuSents
    ];

    const compiledSpecs = FEATURE_SPECS.map((spec) => ({
        spec,
        re: new RegExp(spec.regex, 'giu'),
        isGenreCore: GENRE_CORE_FEATURE_SET.has(spec.id),
        counts: { VOV4: 0, TuDien_Xlsx: 0, VXD2008: 0, SED1976: 0, total: 0 },
        danGianCount: 0,
        thoiSuCount: 0,
        examplesByCorpusCount: { VOV4: 0, TuDien_Xlsx: 0, VXD2008: 0, SED1976: 0 },
        examples: []
    }));

    const compiledDiachronic = DIACHRONIC_MARKERS.map((m) => ({
        spec: m,
        re: new RegExp(m.regex, 'giu')
    }));

    const compiledCompounds = COMPOUND_TERMINOLOGY_SPECS.map((c) => {
        const escaped = c.pattern
            .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            .replace(/\s+/g, '\\s+');
        return {
            group: c.group,
            pattern: c.pattern,
            re: new RegExp(`(?:^|[^\\p{L}])${escaped}(?=[^\\p{L}]|$)`, 'giu'),
            fastAll: c.pattern.split(/\s+/),
            totalFreq: 0,
            articleCount: 0,
            lastArtIdx: -1
        };
    });

    const prefixDefs = ['pơ', 'mơ', 'tơ', 'lơ', 'kơ', 'rơ', 'hơ'];
    const prefixStats = new Map();
    for (const p of prefixDefs) {
        prefixStats.set(p, { vovTypes: new Set(), allTypes: new Set(), vovTokens: 0, tokenFreq: new Map() });
    }
    const infixMap = new Map();
    for (const w of ATTESTED_INFIX_WORDS) {
        infixMap.set(w, { countAll: 0, corpora: new Set() });
    }

    // Streaming VOV4 accumulators (ZERO vovSentences array in RAM)
    const vovPath = resolveVov4CorpusFile(options.vov4CorpusPath || options.cacheDir);
    const vovCategoryMap = new Map();
    const vovLengthByCategory = new Map();
    const vovLengthOverall = createLengthHistogram('VOV4');
    const vovOrthoAcc = createOrthographyAccumulator('VOV4');

    let vovArticlesCount = 0;
    let vovSentencesCount = 0;
    let vovTokenWordsCount = 0;
    let danGianArticles = 0;
    let danGianSentences = 0;
    let danGianWords = 0;
    let thoiSuArticles = 0;
    let thoiSuSentences = 0;
    let thoiSuWords = 0;

    // Serial Verb Construction (SVC) maps
    const svcActionResult = new Map();
    for (const pair of SVC_ACTION_RESULT_PAIRS) {
        svcActionResult.set(pair, { pattern: pair, count: 0, sampleSentence: '', sampleTitle: '', sampleUrl: '' });
    }
    const svcMotionGoal = new Map();
    for (const pair of SVC_MOTION_GOAL_PAIRS) {
        svcMotionGoal.set(pair, { pattern: pair, count: 0, sampleSentence: '', sampleTitle: '', sampleUrl: '' });
    }
    const svcPassiveCha = new Map();
    const svcPassiveTro = new Map();
    const svcTripleChains = new Map();

    // Diachronic 2015..2026 buckets
    const diachronicYears = new Map();
    for (let y = DIACHRONIC_YEAR_START; y <= DIACHRONIC_YEAR_END; y += 1) {
        const counts = {};
        for (const dm of DIACHRONIC_MARKERS) counts[dm.id] = 0;
        diachronicYears.set(y, {
            year: y,
            articles: 0,
            sentences: 0,
            words: 0,
            counts
        });
    }
    let unknownYearArticles = 0;

    const processSentenceCore = (corpusKey, xd, vi, citation, meta = null) => {
        const lower = cleanForPattern(xd);
        const tokens = tokenizeXoDang(lower);

        for (let i = 0; i < compiledSpecs.length; i += 1) {
            const f = compiledSpecs[i];
            if (!matchesFastFilter(lower, f.spec)) continue;
            const hitCount = countRegexMatches(f.re, lower);
            if (hitCount > 0) {
                f.counts[corpusKey] += hitCount;
                f.counts.total += hitCount;
                if (meta && f.isGenreCore) {
                    if (meta.isDanGian) f.danGianCount += hitCount;
                    else f.thoiSuCount += hitCount;
                }
                if (
                    f.examplesByCorpusCount[corpusKey] < 1
                    && f.examples.length < 3
                    && xd.length >= 12
                    && xd.length <= 220
                ) {
                    f.examplesByCorpusCount[corpusKey] += 1;
                    f.examples.push({
                        corpus: corpusKey,
                        citation,
                        xd,
                        vi
                    });
                }
            }
        }

        for (let i = 0; i < tokens.length; i += 1) {
            const bare = tokens[i].replace(/^'/, '');
            if (bare.length >= 4) {
                const p2 = bare.slice(0, 2);
                const stat = prefixStats.get(p2);
                if (stat) {
                    stat.allTypes.add(bare);
                    stat.tokenFreq.set(bare, (stat.tokenFreq.get(bare) || 0) + 1);
                    if (corpusKey === 'VOV4') {
                        stat.vovTypes.add(bare);
                        stat.vovTokens += 1;
                    }
                }
            }
            const infixEntry = infixMap.get(bare);
            if (infixEntry) {
                infixEntry.countAll += 1;
                infixEntry.corpora.add(corpusKey);
            }
        }

        return { lower, tokens };
    };

    // === Single streaming pass over VOV4 corpus (O(1) sentence RAM) ===
    if (vovPath && fs.existsSync(vovPath)) {
        let artIdx = -1;
        forEachVov4ArticleSync(vovPath, (art) => {
            const cat = canonicalizeCategory(art?.category || 'khac');
            if (EXCLUDED_MULTIMEDIA_CATS.has(cat)) return;

            artIdx += 1;
            vovArticlesCount += 1;

            const isDanGian = FOLK_CULTURE_CATS.has(cat);
            if (isDanGian) danGianArticles += 1;
            else thoiSuArticles += 1;

            const title = normalizeNfc(art.title || '');
            const url = normalizeNfc(art.url || '');
            const citation = title ? `VOV4 [${title}] (${url})` : `VOV4 (${url})`;
            const sents = Array.isArray(art.sentences) ? art.sentences : [];

            let catEntry = vovCategoryMap.get(cat);
            if (!catEntry) {
                catEntry = { category: cat, articles: 0, sentences: 0, words: 0 };
                vovCategoryMap.set(cat, catEntry);
            }
            catEntry.articles += 1;

            let catLenHist = vovLengthByCategory.get(cat);
            if (!catLenHist) {
                catLenHist = createLengthHistogram(cat);
                vovLengthByCategory.set(cat, catLenHist);
            }

            const year = extractArticleYear(art);
            const yearBucket = year !== null ? diachronicYears.get(year) : null;
            if (yearBucket) {
                yearBucket.articles += 1;
            } else {
                unknownYearArticles += 1;
            }

            let artTokenWords = 0;
            let artNonEmptySents = 0;

            for (let sIdx = 0; sIdx < sents.length; sIdx += 1) {
                const xd = normalizeNfc(sents[sIdx]);
                if (!xd) continue;

                artNonEmptySents += 1;
                vovSentencesCount += 1;
                vovOrthoAcc.add(xd);

                const { lower, tokens } = processSentenceCore('VOV4', xd, '', citation, { isDanGian });
                const wc = tokens.length;
                artTokenWords += wc;
                vovTokenWordsCount += wc;

                vovLengthOverall.add(wc);
                catLenHist.add(wc);

                if (isDanGian) {
                    danGianSentences += 1;
                    danGianWords += wc;
                } else {
                    thoiSuSentences += 1;
                    thoiSuWords += wc;
                }

                if (yearBucket) {
                    yearBucket.sentences += 1;
                    yearBucket.words += wc;
                    for (let mIdx = 0; mIdx < compiledDiachronic.length; mIdx += 1) {
                        const dm = compiledDiachronic[mIdx];
                        if (!matchesFastFilter(lower, dm.spec)) continue;
                        const c = countRegexMatches(dm.re, lower);
                        if (c > 0) yearBucket.counts[dm.spec.id] += c;
                    }
                }

                // Compound modern terminology patterns (exact totalFreq & integer articleCount)
                for (let cIdx = 0; cIdx < compiledCompounds.length; cIdx += 1) {
                    const comp = compiledCompounds[cIdx];
                    if (!matchesFastFilter(lower, comp)) continue;
                    const hits = countRegexMatches(comp.re, lower);
                    if (hits > 0) {
                        comp.totalFreq += hits;
                        if (comp.lastArtIdx !== artIdx) {
                            comp.articleCount += 1;
                            comp.lastArtIdx = artIdx;
                        }
                    }
                }

                // Serial Verb Construction (SVC) extraction per clause so chains never cross punctuation
                const cleanSent = stripMasthead(xd);
                const cleanLower = cleanSent.replace(/[’‘`]/g, "'").toLowerCase();
                const clauses = cleanLower.split(/[,.;:!?()“”"«»–—/]+/);
                for (let clIdx = 0; clIdx < clauses.length; clIdx += 1) {
                    const clauseToks = tokenizeXoDang(clauses[clIdx]);
                    const len = clauseToks.length;
                    if (len < 2) continue;

                    for (let t = 0; t < len - 1; t += 1) {
                        const a = clauseToks[t];
                        const b = clauseToks[t + 1];
                        const pair = `${a} ${b}`;

                        if (SVC_ACTION_RESULT_SET.has(pair)) {
                            updateSvcEntry(svcActionResult, pair, {}, cleanSent, title, url);
                        }
                        if (SVC_MOTION_GOAL_SET.has(pair)) {
                            updateSvcEntry(svcMotionGoal, pair, {}, cleanSent, title, url);
                        }
                        if (a === 'châ' && isValidPassiveVerbToken(b)) {
                            updateSvcEntry(svcPassiveCha, pair, { verb: b }, cleanSent, title, url);
                        } else if (a === 'tro' && isValidPassiveVerbToken(b)) {
                            updateSvcEntry(svcPassiveTro, pair, { verb: b }, cleanSent, title, url);
                        }

                        if (t < len - 2) {
                            const c = clauseToks[t + 2];
                            if (
                                a !== b
                                && b !== c
                                && a !== c
                                && CORE_SERIAL_VERBS.has(a)
                                && CORE_SERIAL_VERBS.has(b)
                                && CORE_SERIAL_VERBS.has(c)
                            ) {
                                const triple = `${a} ${b} ${c}`;
                                updateSvcEntry(svcTripleChains, triple, {}, cleanSent, title, url);
                            }
                        }
                    }
                }
            }

            catEntry.sentences += artNonEmptySents;
            const reportedArtWords = Number(art.wordCount || 0);
            catEntry.words += reportedArtWords > 0 ? reportedArtWords : artTokenWords;
        }, { chunkSize: options.chunkSize });
    }

    // === Scan academic corpora (TuDien_Xlsx, VXD2008, SED1976) ===
    const academicOrtho = {
        Tu_Dien: createOrthographyAccumulator('Tu_Dien'),
        CopySheet1: createOrthographyAccumulator('CopySheet1'),
        DataCu: createOrthographyAccumulator('Data.Củ'),
        VXD2008: createOrthographyAccumulator('VXD2008'),
        SED1976: createOrthographyAccumulator('SED1976')
    };

    const academicLength = {
        TuDien_Xlsx: createLengthHistogram('TuDien_Xlsx'),
        VXD2008: createLengthHistogram('VXD2008'),
        SED1976: createLengthHistogram('SED1976')
    };

    const academicWords = {
        Tu_Dien: 0,
        CopySheet1: 0,
        DataCu: 0,
        VXD2008: 0,
        SED1976: 0
    };

    const scanAcademicList = (corpusKey, list, orthoKey, wordKey, lengthKey) => {
        for (let i = 0; i < list.length; i += 1) {
            const item = list[i];
            academicOrtho[orthoKey].add(item.xd);
            const { tokens } = processSentenceCore(corpusKey, item.xd, item.vi, item.citation, null);
            academicWords[wordKey] += tokens.length;
            academicLength[lengthKey].add(tokens.length);
        }
    };

    scanAcademicList('TuDien_Xlsx', buckets.tuDienSents, 'Tu_Dien', 'Tu_Dien', 'TuDien_Xlsx');
    scanAcademicList('TuDien_Xlsx', buckets.copySheet1Sents, 'CopySheet1', 'CopySheet1', 'TuDien_Xlsx');
    scanAcademicList('TuDien_Xlsx', buckets.dataCuSents, 'DataCu', 'DataCu', 'TuDien_Xlsx');
    scanAcademicList('VXD2008', buckets.vxdSents, 'VXD2008', 'VXD2008', 'VXD2008');
    scanAcademicList('SED1976', buckets.sedSents, 'SED1976', 'SED1976', 'SED1976');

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

    // Block 1: Genre Comparison (Folk/Culture/Stage vs News/Policy/Economy/Life)
    const specById = new Map(compiledSpecs.map((f) => [f.spec.id, f]));
    const genreComparison = {
        danGianCategories: [...FOLK_CULTURE_CATS],
        danGianArticles,
        danGianSentences,
        danGianWords,
        thoiSuArticles,
        thoiSuSentences,
        thoiSuWords,
        metrics: GENRE_CORE_FEATURE_IDS.map((id) => {
            const f = specById.get(id);
            const dgPer1k = per1k(f.danGianCount, danGianWords);
            const tsPer1k = per1k(f.thoiSuCount, thoiSuWords);
            return {
                id: f.spec.id,
                label: f.spec.label,
                danGianCount: f.danGianCount,
                danGianPer1k: dgPer1k,
                thoiSuCount: f.thoiSuCount,
                thoiSuPer1k: tsPer1k,
                rateRatio: tsPer1k > 0 ? roundTo(dgPer1k / tsPer1k, 2) : null
            };
        })
    };

    // Block 2: Serial Verb Construction (SVC) Matrix
    const sortSvcDesc = (map, limit = null) => {
        const arr = [...map.values()].sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern));
        return limit ? arr.filter((x) => x.count > 0).slice(0, limit) : arr;
    };
    const serialVerbMatrix = {
        actionResult: sortSvcDesc(svcActionResult),
        motionGoal: sortSvcDesc(svcMotionGoal),
        passiveBenefactiveCha: sortSvcDesc(svcPassiveCha, 15),
        passiveAdversativeTro: sortSvcDesc(svcPassiveTro, 15),
        tripleSerialVerbs: sortSvcDesc(svcTripleChains, 15)
    };

    // Block 3: Diachronic By Year (2015-2026) + optional raw shard digital encoding curve
    const rawEncodingCurve = scanRawShardsEncodingCurve(options.rawShardsDir, options.chunkSize);
    const diachronicByYear = {
        yearRange: [DIACHRONIC_YEAR_START, DIACHRONIC_YEAR_END],
        unknownYearArticles,
        markers: DIACHRONIC_MARKERS.map((m) => ({ id: m.id, label: m.label, group: m.group })),
        years: [...diachronicYears.values()].map((y) => {
            const ratesPer1k = {};
            for (const dm of DIACHRONIC_MARKERS) {
                ratesPer1k[dm.id] = per1k(y.counts[dm.id], y.words);
            }
            return {
                year: y.year,
                articles: y.articles,
                sentences: y.sentences,
                words: y.words,
                avgSentenceLength: y.sentences > 0 ? roundTo(y.words / y.sentences, 2) : 0,
                counts: y.counts,
                ratesPer1k
            };
        }),
        rawEncodingCurve
    };

    // Block 4: Sentence Length Stats (exact mean, p50, p90 per VOV4 category & academic corpora)
    const sentenceLengthStats = {
        VOV4: vovLengthOverall.finalize(),
        vov4ByCategory: [...vovLengthByCategory.values()]
            .map((h) => h.finalize())
            .sort((a, b) => b.sentenceCount - a.sentenceCount),
        VXD2008: academicLength.VXD2008.finalize(),
        SED1976: academicLength.SED1976.finalize(),
        TuDien_Xlsx: academicLength.TuDien_Xlsx.finalize()
    };

    // Block 5: Compound Modern Terminology Patterns
    const compoundTerminologyPatterns = compiledCompounds.map((c) => ({
        group: c.group,
        pattern: c.pattern,
        totalFreq: c.totalFreq,
        articleCount: c.articleCount,
        ratePer1kWords: per1k(c.totalFreq, vovTokenWordsCount)
    }));

    const vovWords = [...vovCategoryMap.values()].reduce((acc, c) => acc + c.words, 0);
    const tuDienXlsxWords = academicWords.Tu_Dien + academicWords.CopySheet1 + academicWords.DataCu;

    return {
        version: GRAMMAR_ANALYZER_VERSION,
        analyzedAt: new Date().toISOString(),
        corpusTotals: {
            VOV4: {
                articles: vovArticlesCount,
                sentences: vovSentencesCount,
                words: vovWords,
                tokenizedWords: vovTokenWordsCount,
                byCategory: [...vovCategoryMap.values()].sort((a, b) => b.sentences - a.sentences)
            },
            Tu_Dien: { sentences: buckets.tuDienSents.length, words: academicWords.Tu_Dien },
            CopySheet1: { sentences: buckets.copySheet1Sents.length, words: academicWords.CopySheet1 },
            DataCu: { sentences: buckets.dataCuSents.length, words: academicWords.DataCu },
            TuDien_Xlsx: {
                sentences: tuDienXlsxAll.length,
                words: tuDienXlsxWords
            },
            VXD2008: { sentences: buckets.vxdSents.length, words: academicWords.VXD2008 },
            SED1976: { sentences: buckets.sedSents.length, words: academicWords.SED1976 },
            grandTotalSentences: vovSentencesCount + tuDienXlsxAll.length + buckets.vxdSents.length + buckets.sedSents.length,
            grandTotalWords: vovWords + tuDienXlsxWords + academicWords.VXD2008 + academicWords.SED1976
        },
        features,
        affixes,
        infixNominalizations,
        orthographyByCorpus: [
            vovOrthoAcc.finalize(),
            academicOrtho.Tu_Dien.finalize(),
            academicOrtho.CopySheet1.finalize(),
            academicOrtho.DataCu.finalize(),
            academicOrtho.VXD2008.finalize(),
            academicOrtho.SED1976.finalize()
        ],
        genreComparison,
        serialVerbMatrix,
        diachronicByYear,
        sentenceLengthStats,
        compoundTerminologyPatterns
    };
}

function parseCliArgs(argv) {
    const opts = {};
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if ((arg === '--corpus' || arg === '--vov4') && argv[i + 1]) {
            opts.vov4CorpusPath = path.resolve(argv[++i]);
        } else if (arg === '--raw-shards-dir' && argv[i + 1]) {
            opts.rawShardsDir = path.resolve(argv[++i]);
        } else if (arg === '--out' && argv[i + 1]) {
            opts.outputPath = path.resolve(argv[++i]);
        } else if (arg === '--cache-dir' && argv[i + 1]) {
            opts.cacheDir = path.resolve(argv[++i]);
        } else if (arg === '--target-xlsx' && argv[i + 1]) {
            opts.targetPath = path.resolve(argv[++i]);
        } else if (arg === '--vxd-xlsx' && argv[i + 1]) {
            opts.vxd2008Path = path.resolve(argv[++i]);
        } else if (arg === '--sed-xlsx' && argv[i + 1]) {
            opts.sed1976Path = path.resolve(argv[++i]);
        }
    }
    return opts;
}

const isDirectCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectCli) {
    const cliOpts = parseCliArgs(process.argv.slice(2));
    const safeOut = cliOpts.outputPath ? assertSafeGrammarOutputPath(cliOpts.outputPath) : null;
    const t0 = Date.now();
    const result = analyzeGrammarCorpora(cliOpts);
    const elapsedMs = Date.now() - t0;
    const heapMb = roundTo(process.memoryUsage().heapUsed / (1024 * 1024), 2);
    const rssMb = roundTo(process.memoryUsage().rss / (1024 * 1024), 2);

    if (safeOut) {
        fs.mkdirSync(path.dirname(safeOut), { recursive: true });
        fs.writeFileSync(safeOut, `${JSON.stringify(result, null, 2).normalize('NFC')}\n`, 'utf8');
    }

    console.log(JSON.stringify({
        ok: true,
        version: result.version,
        elapsedMs,
        heapUsedMB: heapMb,
        rssMB: rssMb,
        outputPath: safeOut,
        vov4Articles: result.corpusTotals.VOV4.articles,
        vov4Sentences: result.corpusTotals.VOV4.sentences,
        vov4Words: result.corpusTotals.VOV4.words,
        featureCount: result.features.length,
        genreMetrics: result.genreComparison.metrics.length,
        hasRawEncodingCurve: Boolean(result.diachronicByYear.rawEncodingCurve),
        rawUniqueArticles: result.diachronicByYear.rawEncodingCurve?.totalUniqueArticles ?? 0
    }, null, 2));
}
