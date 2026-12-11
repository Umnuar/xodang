import fs from 'fs';
import path from 'path';
import { readXlsxWorkbook } from './dictionary-audit/xlsx-reader.mjs';

const WORKBOOK_PATH = path.resolve('docs/tu-dien-xo-dang-tong.xlsx');
const DATA_DIR = path.resolve('public/data');
const OUT_DIR = path.join(DATA_DIR, 'dashboard');

// Curated polite-communication supplements derived verbatim from attested VXD2008 entries
const CURATED_COMMUNICATION_SUPPLEMENTS = [
    {
        v: 'xin chào',
        x: 'kôh',
        p: '',
        a: '',
        ev: 'Nó chắp tay chào | Khoanh tay chào',
        ex: 'gá kua kóng hlối kôh | kua kóng kôh',
        t: 'Giao tiếp & Chào hỏi',
        d: 'kôh',
        b: 'kôh',
        s: ['TUDIEN_APP', 'VXD2008'],
        f: 0,
        st: 'CAN_GIAO_VIEN_DUYET',
        tr: 'Bổ sung cách gọi lịch sự "xin chào" từ gốc chuẩn "chào" (kôh — Từ điển 2008, mục 1907) và ví dụ nguyên văn Từ điển 2008 tr.114 (mục 5443) & tr.325 (mục 7043)'
    },
    {
        v: 'xin cảm ơn',
        x: 'Mơnê',
        p: 'Mơ-nê',
        a: '',
        ev: 'Xin cảm ơn anh nhé!',
        ex: 'mơnê kơ eh hôu!',
        t: 'Giao tiếp & Chào hỏi',
        d: 'mơnê',
        b: 'Mơnê',
        s: ['TUDIEN_APP', 'VXD2008'],
        f: 0,
        st: 'CAN_GIAO_VIEN_DUYET',
        tr: 'Bổ sung cách gọi lịch sự "xin cảm ơn" từ gốc chuẩn "cảm ơn" (Mơnê — Từ điển 2008 tr.86, mục 143) và câu ví dụ nguyên văn "mơnê kơ eh hôu!"'
    }
];

function readAppData(filename) {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, filename), 'utf8'));
}

function isHttpUrl(raw) {
    try {
        const u = new URL(String(raw || '').trim());
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
        return false;
    }
}

function cleanText(val) {
    return String(val ?? '').normalize('NFC').trim();
}

function splitTags(raw) {
    return cleanText(raw)
        .split(';')
        .map((t) => t.replace(/[[\]]/g, '').trim())
        .filter(Boolean);
}

function formatKwicRefs(raw) {
    if (!cleanText(raw)) return [];
    return cleanText(raw)
        .split(/\s*;\s*/)
        .map((part) => {
            let item = part.trim();
            item = item.replace(/^VXD2008\s*\(gần âm\)\s*tr\.(\d+):\s*/i, 'Từ điển 2008 (gần âm, tr. $1): ');
            item = item.replace(/^VXD2008\s*tr\.(\d+):\s*/i, 'Từ điển 2008 (tr. $1): ');
            item = item.replace(/^SEALANG\s+Smi2000:([^:]+):\s*/i, 'Tư liệu Smith 2000 (mã $1): ');
            return item;
        })
        .filter(Boolean);
}

function formatAutoAlignNote(raw, autoVi) {
    const clean = cleanText(raw);
    if (!clean || !cleanText(autoVi)) return '';
    if (/\bHIGH\b/i.test(clean)) return 'Gợi ý tự động từ báo song ngữ (độ tin cậy cao)';
    if (/\bMEDIUM\b/i.test(clean)) return 'Gợi ý tự động từ báo song ngữ (cần kiểm tra thêm)';
    return 'Gợi ý tự động từ đối chiếu câu song ngữ';
}

function formatPhraseGloss(raw) {
    const clean = cleanText(raw);
    if (!clean) return { viHint: '', matchNote: '' };
    const m = clean.match(/^(.*?)\s*\[VOV\s+(\d+)\s*bài[^\]]*\]$/i);
    if (m) {
        return {
            viHint: m[1].trim(),
            matchNote: `Khớp ${m[2]} bài báo VOV`
        };
    }
    return {
        viHint: clean.replace(/\[[^\]]*\]/g, '').trim(),
        matchNote: ''
    };
}

function formatTuDienTrace(raw) {
    const clean = cleanText(raw);
    if (!clean) return '';
    return clean
        .replace(/VXD\s*2008/gi, 'Từ điển 2008')
        .replace(/CHINH_DIU_2017/g, 'Chinh & Dịu 2017')
        .replace(/Copy of Sheet1/gi, 'Bảng phụ 1')
        .replace(/Data\.Củ/gi, 'Dữ liệu cũ')
        .replace(/\bTu_Dien\b/g, 'Từ điển chính');
}

function formatBilingualSrc(raw) {
    return cleanText(raw)
        .replace(/VXD\s*2008/gi, 'Từ điển 2008')
        .replace(/Copy of Sheet1/gi, 'Bảng phụ 1')
        .replace(/Data\.Củ/gi, 'Dữ liệu cũ');
}

function formatBilingualRegion(raw) {
    return cleanText(raw)
        .replace(/Chuyển thể VXD\s*→\s*TMR/gi, 'đối chiếu VOV4')
        .replace(/Chuyển thể VXD\s*->\s*TMR/gi, 'đối chiếu VOV4')
        .replace(/Kon Tum\s*\/\s*DakTo/gi, 'Kon Tum / DakTo');
}

function formatIpaField(raw) {
    const clean = cleanText(raw);
    const map = {
        insect: 'Côn trùng',
        bird: 'Chim chóc',
        fish: 'Cá & thủy sinh',
        mammal: 'Thú',
        reptile: 'Bò sát & lưỡng cư',
        animal: 'Động vật chung',
        verb: 'Động từ',
        noun: 'Danh từ',
        adj: 'Tính từ',
        adjective: 'Tính từ'
    };
    return map[clean.toLowerCase()] || clean || 'Mục từ chung';
}

function formatIpaNote(rawCode, rawRef) {
    const code = cleanText(rawCode);
    const ref = cleanText(rawRef)
        .replace(/SMITH1976_MKS5_ANIMALS\s*/g, '')
        .replace(/MKS\s*(\d+):/g, 'tập $1, mục ')
        .replace(/Smi2000/gi, 'từ điển Smith 2000')
        .replace(/SEALANG/gi, 'Kho ngữ âm Smith')
        .trim();
    if (code.includes('SMITH1976')) {
        return `Kenneth Smith 1976${ref ? ` (${ref})` : ''}`;
    }
    if (code.includes('Smi2000') || code.includes('SEALANG')) {
        return `Từ điển Smith 2000${ref ? ` (${ref})` : ''}`;
    }
    if (code.includes('LEXIBANK') || code.includes('SIDWELL')) {
        return `Tư liệu so sánh Sidwell & Peiros${ref ? ` (${ref})` : ''}`;
    }
    return ref || 'Tư liệu học thuật đối chiếu';
}

function humanizeSourceTier(raw) {
    const clean = cleanText(raw);
    if (clean === 'Tier A') return 'Độ tin cậy cao';
    if (clean.startsWith('Tier B')) return 'Cần đối chiếu thêm';
    if (clean.startsWith('Tier A/B')) return 'Tách bảng riêng';
    if (clean === 'Chưa truy cập') return 'Cần đăng nhập nguồn';
    if (clean === 'Quy trình chuẩn') return 'Kiểm tra chất lượng';
    return clean;
}

function humanizeSourceLocation(raw) {
    const clean = cleanText(raw);
    if (isHttpUrl(clean)) return clean;
    if (clean.endsWith('.mjs') || clean.startsWith('scripts/')) {
        return 'Quy trình kiểm tra tự động trong dự án';
    }
    return 'Tài liệu lưu trong kho dự án';
}

function humanizeSourceText(raw) {
    return cleanText(raw)
        .replace(/docs\/Từ Điển\.xlsx\s*\([^)]+\)/gi, 'Bảng từ vựng, Trắc nghiệm, Trò chơi và Hỏi đáp đang dùng')
        .replace(/SEALANG Smi2000 \+ Lexibank Sidwell & Peiros \+ PDF MKS 3\/4\/5 & PL-B50/gi, 'Kho ngữ âm Kenneth Smith & Tư liệu Đông Nam Á')
        .replace(/\(MKS 4 \+ Rosetta \+ Wiktionary tdr\)/gi, '(tư liệu đối chiếu phương ngữ)')
        .replace(/UBND Kon Tum QĐ 748\/QĐ-UBND \(2023\)/gi, 'Quyết định 748 UBND Kon Tum (2023)')
        .replace(/Wiktionary tiếng Xơ Đăng \(Kaikki JSONL \+ API sống\)/gi, 'Từ điển cộng đồng mở Wiktionary tiếng Xơ Đăng')
        .replace(/tudien\.vov\.gov\.vn \(yêu cầu đăng nhập\) & SIL LCDD_17 \/ StarLing nobet/gi, 'Trang từ điển VOV & một số kho tư liệu cần tài khoản riêng')
        .replace(/Gom cụm SMITH_CORPUS tránh đếm lặp/gi, 'Đã gộp trùng lặp tư liệu học thuật')
        .replace(/Xếp bảng riêng Tu_Vung_Dia_Phuong_Xo_Dang, không trộn bừa vào chuẩn chính/gi, 'Tách sang bảng vùng miền riêng để không trộn lẫn vào chuẩn chính')
        .replace(/Cách ly 29 P0 vào Loi_P0_Can_Sua/gi, 'Tách 29 mục cần sửa gấp sang bảng riêng')
        .replace(/\b13 sheet\b/gi, '13 bảng dữ liệu')
        .replace(/\bmặt chữ App\b/gi, 'mặt chữ trên ứng dụng')
        .replace(/sửa caron\/NFC/gi, 'sửa lỗi dấu chữ')
        .replace(/VXD\s*2008/gi, 'Từ điển 2008')
        .replace(/\(Tier D\)/gi, '(cần tài khoản)')
        .replace(/\bPDF 26\b/gi, 'trang 26')
        .replace(/\bP0\b/g, 'cần sửa gấp')
        .replace(/\bTier A\b/g, 'nguồn chuẩn')
        .replace(/\bTier B\b/g, 'nguồn phụ')
        .replace(/\bLoi_P0_Can_Sua\b/g, 'bảng Mục cần sửa gấp')
        .replace(/\bKho_Cau_VOV4_Day_Du\b/g, 'Kho câu báo VOV4')
        .replace(/\b13 sheet OOXML tương thích App\b/gi, '13 bảng dữ liệu tương thích ứng dụng')
        .replace(/\bLF\/NFC chuẩn xác\b/gi, 'dấu chữ chuẩn xác')
        .replace(/\b100% Unicode NFC\b/gi, '100% dấu chữ chuẩn')
        .replace(/\bNFC\b/g, 'dấu chữ chuẩn')
        .replace(/\bID Giọng đọc Drive\b/gi, 'file ghi âm giọng đọc')
        .replace(/\bID Drive\b/gi, 'file ghi âm')
        .replace(/\bOOXML\b/gi, 'bảng tính');
}

function writeJson(filename, payload) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const fullPath = path.join(OUT_DIR, filename);
    const json = JSON.stringify(payload).normalize('NFC');
    fs.writeFileSync(fullPath, json, 'utf8');
    return { filename, bytes: Buffer.byteLength(json, 'utf8') };
}

function main() {
    if (!fs.existsSync(WORKBOOK_PATH)) {
        throw new Error(`Missing workbook: ${WORKBOOK_PATH}`);
    }
    const wb = readXlsxWorkbook(WORKBOOK_PATH);
    const sheetRows = (name) => (wb.sheets.get(name) || []).slice(1);

    const sheetCounts = {};
    for (const name of wb.sheetOrder) {
        sheetCounts[name] = sheetRows(name).length;
    }

    const tuDienRowsRaw = sheetRows('Tu_Dien');
    const tuDienStatusCounts = new Map();
    let tuDienAudio = 0;
    const tuDien = tuDienRowsRaw.map((r, idx) => {
        const st = cleanText(r[12]) || 'CAN_GIAO_VIEN_DUYET';
        const mergedKey = (st === 'DA_GIONG_CAU_SONG_NGU' || st === 'DA_GIONG_BAO_SONG_NGU_VOV4') ? 'DA_GIONG_CAU' : st;
        tuDienStatusCounts.set(mergedKey, (tuDienStatusCounts.get(mergedKey) || 0) + 1);
        const audioId = cleanText(r[3]);
        if (audioId) tuDienAudio += 1;
        const sourceCodes = cleanText(r[9])
            .split(/\s*,\s*/)
            .filter(Boolean);
        return {
            i: idx + 1,
            v: cleanText(r[0]),
            x: cleanText(r[1]),
            p: cleanText(r[2]),
            a: audioId,
            ev: cleanText(r[4]),
            ex: cleanText(r[5]),
            t: cleanText(r[6]),
            d: cleanText(r[7]),
            b: cleanText(r[8]),
            s: sourceCodes,
            f: Number(cleanText(r[11])) || 0,
            st,
            tr: formatTuDienTrace(r[13])
        };
    });

    const existingTuDienKeys = new Set(
        tuDien.map((row) => `${row.v.toLowerCase()}||${row.x.toLowerCase()}`)
    );
    for (const supp of CURATED_COMMUNICATION_SUPPLEMENTS) {
        const key = `${cleanText(supp.v).toLowerCase()}||${cleanText(supp.x).toLowerCase()}`;
        if (existingTuDienKeys.has(key)) continue;
        existingTuDienKeys.add(key);
        const st = cleanText(supp.st) || 'CAN_GIAO_VIEN_DUYET';
        const mergedKey = (st === 'DA_GIONG_CAU_SONG_NGU' || st === 'DA_GIONG_BAO_SONG_NGU_VOV4') ? 'DA_GIONG_CAU' : st;
        tuDienStatusCounts.set(mergedKey, (tuDienStatusCounts.get(mergedKey) || 0) + 1);
        tuDien.push({
            i: tuDien.length + 1,
            v: cleanText(supp.v),
            x: cleanText(supp.x),
            p: cleanText(supp.p),
            a: cleanText(supp.a),
            ev: cleanText(supp.ev),
            ex: cleanText(supp.ex),
            t: cleanText(supp.t),
            d: cleanText(supp.d),
            b: cleanText(supp.b),
            s: supp.s,
            f: Number(supp.f) || 0,
            st,
            tr: cleanText(supp.tr)
        });
    }
    sheetCounts.Tu_Dien = tuDien.length;

    const p0 = sheetRows('Loi_P0_Can_Sua').map((r) => ({
        id: Number(cleanText(r[0])) || 0,
        sheet: cleanText(r[1]),
        origRow: cleanText(r[2]),
        vi: cleanText(r[3]),
        xd: cleanText(r[4]),
        audioId: cleanText(r[5]),
        flag: cleanText(r[6]),
        note: cleanText(r[7])
    }));

    const gameStatusCounts = new Map();
    const game = sheetRows('Game').map((r) => {
        const rawPrompt = cleanText(r[2]);
        const missingPrompt = !rawPrompt || rawPrompt === '[CAN_GIAO_VIEN_BO_SUNG_CAU_HOI]';
        const status = cleanText(r[9]) || 'OK_DA_CHUAN_HOA_NFC';
        gameStatusCounts.set(status, (gameStatusCounts.get(status) || 0) + 1);
        return {
            id: cleanText(r[0]),
            mode: cleanText(r[1]),
            prompt: missingPrompt ? '' : rawPrompt.replaceAll('Xê Đăng', 'Xơ Đăng'),
            missingPrompt,
            answer: cleanText(r[3]),
            block: Number(cleanText(r[7])) || 1,
            cat: cleanText(r[8]),
            status
        };
    });

    const quiz = readAppData('quiz.json').map((r) => ({
        id: cleanText(r[0]),
        q: cleanText(r[1]),
        a: cleanText(r[2]),
        b: cleanText(r[3]),
        c: cleanText(r[4]),
        d: cleanText(r[5]),
        ans: cleanText(r[6]),
        cat: cleanText(r[7]),
        note: cleanText(r[10])
    }));
    const quizTopicCount = readAppData('topics.json').topics.length;

    const chat = readAppData('chat.json').map((r, idx) => ({
        id: idx + 1,
        q: cleanText(r[0]),
        a: cleanText(r[1])
    }));
    sheetCounts.Data_Tracnghiem = quiz.length;
    sheetCounts.Data_Chat = chat.length;
    const totalRows = Object.values(sheetCounts).reduce((sum, count) => sum + count, 0);

    const kwicPrioCounts = new Map();
    const kwicOriginCounts = new Map();
    const kwic = sheetRows('Tu_Don_VOV4_KWIC_Cho_Duyet').map((r) => {
        const priority = cleanText(r[3]) || 'P3_BO_SUNG';
        const origin = cleanText(r[2]) || 'VOV4_MOI_HOAN_TOAN';
        kwicPrioCounts.set(priority, (kwicPrioCounts.get(priority) || 0) + 1);
        kwicOriginCounts.set(origin, (kwicOriginCounts.get(origin) || 0) + 1);
        const autoVi = cleanText(r[10]);
        return {
            stt: Number(cleanText(r[0])) || 0,
            word: cleanText(r[1]),
            origin,
            priority,
            freq: Number(cleanText(r[4])) || 0,
            articles: Number(cleanText(r[5])) || 0,
            morph: cleanText(r[6]),
            posGuess: cleanText(r[7]),
            collocations: cleanText(r[8]).split(/\s*\|\s*/).filter(Boolean),
            refs: formatKwicRefs(r[9]),
            autoVi,
            autoNote: formatAutoAlignNote(r[11], autoVi),
            c1: cleanText(r[12]),
            c2: cleanText(r[13]),
            c3: cleanText(r[14]),
            url: cleanText(r[15]),
            teacherInit: cleanText(r[16])
        };
    });

    const ipa = sheetRows('Tu_Vung_Hoc_Thuat_IPA').map((r) => ({
        stt: Number(cleanText(r[0])) || 0,
        xd: cleanText(r[1]),
        en: cleanText(r[2]),
        vi: cleanText(r[3]),
        field: formatIpaField(r[4]),
        note: formatIpaNote(r[6], r[7]),
        tier: cleanText(r[8]) === 'A' ? 'Độ tin cậy cao' : 'Tham khảo thêm'
    }));

    const dialectCounts = new Map();
    const dialect = sheetRows('Tu_Vung_Dia_Phuong_Xo_Dang').map((r) => {
        const subgroup = cleanText(r[1]);
        dialectCounts.set(subgroup, (dialectCounts.get(subgroup) || 0) + 1);
        return {
            stt: Number(cleanText(r[0])) || 0,
            subgroup,
            region: subgroup,
            xd: cleanText(r[3]),
            en: cleanText(r[4]),
            vi: cleanText(r[5]),
            src: cleanText(r[8]) || cleanText(r[7])
        };
    });

    const phrases = sheetRows('Cum_Tu_Thuat_Ngu_VOV4').map((r) => {
        const { viHint, matchNote } = formatPhraseGloss(r[10]);
        return {
            stt: Number(cleanText(r[0])) || 0,
            phrase: cleanText(r[1]),
            words: Number(cleanText(r[2])) || 2,
            freq: Number(cleanText(r[3])) || 0,
            articles: Number(cleanText(r[4])) || 0,
            domain: cleanText(r[5]),
            ex: cleanText(r[7]),
            title: cleanText(r[8]),
            url: cleanText(r[9]),
            viHint,
            matchNote
        };
    });

    const corpusBil = sheetRows('Kho_Cau_Mau_Song_Ngu').map((r) => ({
        stt: Number(cleanText(r[0])) || 0,
        xd: cleanText(r[1]),
        vi: cleanText(r[2]),
        en: cleanText(r[3]),
        tags: splitTags(r[4]),
        topic: cleanText(r[5]),
        src: formatBilingualSrc(r[6]),
        reliability: cleanText(r[7]) === 'A' ? 'Nguồn chuẩn' : 'Tham khảo',
        region: formatBilingualRegion(r[8])
    }));

    const corpusVov = sheetRows('Kho_Cau_VOV4_Day_Du').map((r) => ({
        stt: Number(cleanText(r[0])) || 0,
        cat: cleanText(r[1]),
        tags: splitTags(r[3]),
        wc: Number(cleanText(r[4])) || 0,
        xd: cleanText(r[5]),
        title: cleanText(r[6]),
        url: cleanText(r[7])
    }));

    const vovLabels = {
        'iva-suc-khoe': 'Ivá — Sức khỏe',
        'thon-pole-neo-nong-thon-moi': 'Thôn pơlê nếo — Nông thôn mới',
        'pei-chiak-nha-nong': 'Pêi chiâk — Nhà nông',
        'mohno-tua-lem-tro-van-hoa': 'Mơhno túa lĕm tro — Văn hóa',
        'troang-mono-pro-xiam-ba-reh-oi-chinh-sach-va-cuoc-song': 'Troăng mơ’no — Chính sách & Cuộc sống',
        'todroang-neo-ai-pole-pola-thoi-su-xa-hoi': 'Tơdroăng nếo — Thời sự xã hội',
        'pro-poro-san-khau-truyen-thanh': 'Pro pơro — Sân khấu truyền thanh',
        'cheh-xo-ing-pole-pola-van-nghe-dan-gian': 'Chêh xô ing — Văn nghệ dân gian',
        'topui-ing-rojiu-phat-thanh': 'Tơpui ing rơjiu — Phát thanh'
    };

    const vovCategories = sheetRows('Tong_Quan_Tu_Dien_Tong')
        .filter((r) => cleanText(r[1]).startsWith('Chuyên mục VOV4'))
        .map((r) => {
            const slug = cleanText(r[2]);
            const rawGroup = cleanText(r[1]);
            const group = rawGroup.includes('DanGian_VanHoa') ? 'Dân gian & Văn hóa' : 'Thời sự & Chính sách';
            const sentences = Number(cleanText(r[3])) || 0;
            const note = cleanText(r[4]);
            const m = note.match(/(\d+)\s+bài viết[^\d]+(\d+)\s+từ/);
            return {
                slug,
                label: vovLabels[slug] || slug,
                group,
                sentences,
                articles: m ? Number(m[1]) : 0,
                words: m ? Number(m[2]) : 0
            };
        })
        .sort((a, b) => b.sentences - a.sentences);

    const sourceRows = sheetRows('Nguon_Va_Quy_Trinh').map((r) => ({
        id: Number(cleanText(r[0])) || 0,
        group: humanizeSourceText(r[1]),
        name: humanizeSourceText(r[2]),
        tier: humanizeSourceTier(r[3]),
        inCount: cleanText(r[4]),
        outCount: humanizeSourceText(r[5]),
        loc: humanizeSourceLocation(r[6]),
        note: humanizeSourceText(r[7])
    }));

    const overview = {
        generatedAt: new Date().toISOString(),
        totalRows,
        sheetCounts,
        quizTopicCount,
        tuDienAudio,
        tuDienStatus: [
            { key: 'DA_XAC_THUC_DA_NGUON', label: 'Đã kiểm chứng nhiều nguồn', count: tuDienStatusCounts.get('DA_XAC_THUC_DA_NGUON') || 0, color: '#1e7e48' },
            { key: 'CHUAN_NGUON_A', label: 'Chuẩn theo tài liệu gốc', count: tuDienStatusCounts.get('CHUAN_NGUON_A') || 0, color: '#2c5282' },
            { key: 'CAN_GIAO_VIEN_DUYET', label: 'Cần giáo viên xem lại', count: tuDienStatusCounts.get('CAN_GIAO_VIEN_DUYET') || 0, color: '#d97706' },
            { key: 'DA_KHOI_PHUC_TU_VXD2008', label: 'Khôi phục từ Từ điển 2008', count: tuDienStatusCounts.get('DA_KHOI_PHUC_TU_VXD2008') || 0, color: '#0284c7' },
            { key: 'DA_GIONG_CAU', label: 'Đã đối chiếu báo song ngữ', count: tuDienStatusCounts.get('DA_GIONG_CAU') || 0, color: '#c05621' }
        ],
        kwicPriority: [
            { key: 'P1_RAT_PHO_BIEN', label: 'Rất hay gặp', count: kwicPrioCounts.get('P1_RAT_PHO_BIEN') || 0, color: '#c05621' },
            { key: 'P2_PHO_BIEN', label: 'Hay gặp', count: kwicPrioCounts.get('P2_PHO_BIEN') || 0, color: '#d97706' },
            { key: 'P3_BO_SUNG', label: 'Bổ sung', count: kwicPrioCounts.get('P3_BO_SUNG') || 0, color: '#2c5282' }
        ],
        kwicOrigin: [
            { key: 'VOV4_MOI_HOAN_TOAN', label: 'Từ mới hoàn toàn', count: kwicOriginCounts.get('VOV4_MOI_HOAN_TOAN') || 0, color: '#1e7e48' },
            { key: 'VOV4_BIEN_THE_CHINH_TA', label: 'Cách viết khác trên báo', count: kwicOriginCounts.get('VOV4_BIEN_THE_CHINH_TA') || 0, color: '#c05621' },
            { key: 'CAU_SONG_NGU_MOI', label: 'Từ mới trong câu mẫu', count: kwicOriginCounts.get('CAU_SONG_NGU_MOI') || 0, color: '#2c5282' }
        ],
        gameStatus: {
            ok: gameStatusCounts.get('OK_DA_CHUAN_HOA_NFC') || 0,
            missingPrompt: gameStatusCounts.get('P0_THIEU_CAU_HOI_GOC') || 0,
            missingTone: gameStatusCounts.get('P0_MAT_DAU_CAN_RA') || 0,
            kuePrefix: gameStatusCounts.get('P1_CAN_RA_TIEN_TO_KUE') || 0
        },
        vovCategories,
        dialectSubgroups: Array.from(dialectCounts.entries())
            .map(([code, total]) => ({ code, total }))
            .sort((a, b) => b.total - a.total),
        derivativePrefixes: [
            { prefix: 'tơ-', role: 'Tương hỗ / danh hóa / phản thân', hits: 24340 },
            { prefix: 'pơ-', role: 'Gây khiến / tác động', hits: 17459 },
            { prefix: 'kơ-', role: 'Danh từ / phẩm chất / động vật', hits: 10171 },
            { prefix: 'mơ-', role: 'Động từ / trạng thái nội tại', hits: 9437 },
            { prefix: 'rơ-', role: 'Trạng thái / láy tính chất', hits: 6324 },
            { prefix: 'hơ-', role: 'Danh từ / tính từ mở rộng', hits: 3620 }
        ],
        sourceRows
    };

    const files = [
        writeJson('overview.json', overview),
        writeJson('p0-qa.json', { p0, game, quiz, chat }),
        writeJson('p0-only.json', p0),
        writeJson('kwic.json', kwic),
        writeJson('tudien.json', tuDien),
        writeJson('scholar.json', { ipa, dialect, phrases }),
        writeJson('corpus-bil.json', corpusBil),
        writeJson('corpus-vov.json', corpusVov)
    ];

    console.log(JSON.stringify({
        totalRows,
        counts: {
            tuDien: tuDien.length,
            p0: p0.length,
            game: game.length,
            quiz: quiz.length,
            chat: chat.length,
            kwic: kwic.length,
            ipa: ipa.length,
            dialect: dialect.length,
            phrases: phrases.length,
            corpusBil: corpusBil.length,
            corpusVov: corpusVov.length
        },
        files
    }, null, 2));
}

function writeP0OnlyFromWorkbook() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const wb = readXlsxWorkbook(WORKBOOK_PATH);
    const rows = (wb.sheets.get('Loi_P0_Can_Sua') || []).slice(1);
    const p0 = rows.map((r) => ({
        id: Number(cleanText(r[0])) || 0,
        sheet: cleanText(r[1]),
        origRow: cleanText(r[2]),
        vi: cleanText(r[3]),
        xd: cleanText(r[4]),
        audioId: cleanText(r[5]),
        flag: cleanText(r[6]),
        note: cleanText(r[7])
    }));
    const written = writeJson('p0-only.json', p0);
    console.log(JSON.stringify({ p0Count: p0.length, file: written }, null, 2));
}

if (process.argv.includes('--p0-only')) {
    writeP0OnlyFromWorkbook();
} else {
    main();
}
