import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function loadEnvFile(filePath) {
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
        }
        if (!(key in process.env)) {
            process.env[key] = val;
        }
    }
}

loadEnvFile(path.join(ROOT_DIR, '.env.local'));
loadEnvFile(path.join(ROOT_DIR, '.env'));

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.');
    process.exit(1);
}

const VOV4_LEXICON_ENTRIES = [
    ['hát dân ca', 'rơngêi ting ting', 'phrase', 'Văn hóa'],
    ['Nghệ nhân Ưu tú', 'ngế nhân ưu tũ', 'phrase', 'Văn hóa'],
    ['nghỉ học', 'pơtê mơhriâm', 'phrase', 'Giáo dục'],
    ['buổi tối rảnh rỗi', "mơ'nui măng tĩng", 'phrase', 'Đời sống'],
    ['công việc', 'hnoăng cheăng', 'phrase', 'Xã hội'],
    ['Nhà nước', 'tơnêi têa', 'phrase', 'Xã hội'],
    ['phong tặng', 'pôk pơto', 'phrase', 'Văn hóa'],
    ['thực hiện', 'pêi pro', 'phrase', 'Xã hội'],
    ['liên quan đến', 'tơdjâk troh', 'phrase', 'Xã hội'],
    ['truyền dạy', 'hnê mơhno', 'phrase', 'Giáo dục'],
    ['truyền dạy', 'mơhno', 'word', 'Giáo dục'],
    ['học tập', 'mơhriâm', 'word', 'Giáo dục'],
    ['bà', 'jâ', 'word', 'Gia đình'],
    ['tiền', 'liăn', 'word', 'Kinh tế'],
    ['đi', 'lăm', 'word', 'Đời sống'],
    ['nét đẹp văn hóa', 'túa lĕm tro', 'phrase', 'Văn hóa'],
    ['đồng bào dân tộc thiểu số', 'hdrông kuăn ngo', 'phrase', 'Xã hội'],
    ['người dân các dân tộc thiểu số', 'kuăn pơlê hdrông kuăn ngo', 'phrase', 'Xã hội'],
    ['hiệu trưởng', 'ngế pơkuâ hngêi trung', 'phrase', 'Giáo dục'],
    ['trường học', 'hngêi trung hnê hriâm', 'phrase', 'Giáo dục'],
    ['trường học', 'hngêi trung', 'phrase', 'Giáo dục'],
    ['tiểu học', 'râ má môi', 'phrase', 'Giáo dục'],
    ['THCS', 'râ má péa', 'phrase', 'Giáo dục'],
    ['cho biết', "ăm 'nâi", 'phrase', 'Báo chí'],
    ['đời sống', 'tơdroăng rêh ối', 'phrase', 'Đời sống'],
    ['đời sống', 'rêh ối', 'phrase', 'Đời sống'],
    ['trưng bày', 'mơđah tơbleăng', 'phrase', 'Văn hóa'],
    ['tự hào', 'hâk tơngăm', 'phrase', 'Cảm xúc'],
    ['vui mừng', 'hâk vâ', 'phrase', 'Cảm xúc'],
    ['gìn giữ', 'rak vế', 'phrase', 'Văn hóa'],
    ['chung sức', 'tơdjuôm ivá', 'phrase', 'Xã hội'],
    ['cồng chiêng', 'chêng koăng', 'phrase', 'Văn hóa'],
    ['tỉnh', 'kong pơlê', 'phrase', 'Địa lý'],
    ['không chỉ là', 'ôh tá xê', 'phrase', 'Ngữ pháp'],
    ['không', 'ôh tá', 'phrase', 'Ngữ pháp'],
    ['trong đó', 'tung mê', 'phrase', 'Ngữ pháp'],
    ['phần lớn', 'ki hên', 'phrase', 'Ngữ pháp'],
    ['các bạn', 'mâu vâi', 'phrase', 'Giao tiếp'],
    ['như là', 'môi tiah', 'phrase', 'Ngữ pháp'],
    ['bên cạnh đó', 'rơtế amê', 'phrase', 'Ngữ pháp'],
    ['cùng với', 'rơtế ƀă', 'phrase', 'Ngữ pháp'],
    ['các vật dụng', 'mâu kế tơmeăm', 'phrase', 'Đời sống'],
    ['đồ vật', 'kế tơmeăm', 'phrase', 'Đời sống'],
    ['ra chơi', 'pơtê hriâm', 'phrase', 'Giáo dục'],
    ['giờ ra chơi', 'chôu pơtê hriâm', 'phrase', 'Giáo dục'],
    ['thật sự', 'ngăn xêh', 'phrase', 'Ngữ pháp'],
    ['nhiều', 'hên', 'word', 'Chung'],
    ['đẹp', 'lĕm', 'word', 'Chung'],
    ['học', 'hriâm', 'word', 'Giáo dục'],
    ['dạy', 'hnê', 'word', 'Giáo dục'],
    ['con', 'kuăn', 'word', 'Gia đình'],
    ['dân tộc', 'hdrông', 'word', 'Xã hội'],
    ['được', 'châ', 'word', 'Ngữ pháp'],
    ['muốn', 'vâ', 'word', 'Ngữ pháp'],
    ['cũng', 'xuân', 'word', 'Ngữ pháp'],
    ['rất', 'khât', 'word', 'Ngữ pháp'],
    ['cùng nhau', 'rơtế', 'word', 'Xã hội'],
    ['giữ gìn', 'rak', 'word', 'Văn hóa'],
    ['hiện nay', 'nôkố', 'word', 'Thời gian'],
    ['quản lý', 'pơkuâ', 'word', 'Xã hội'],
    ['chú trọng', 'tơtrŏng', 'word', 'Xã hội'],
    ['xây dựng', 'mơjiâng', 'word', 'Xã hội'],
    ['bên cạnh', 'pakĭng', 'word', 'Ngữ pháp'],
    ['công việc', 'cheăng', 'word', 'Xã hội'],
    ['nâng cao', 'mơdêk', 'word', 'Xã hội'],
    ['chất lượng', 'rơkê', 'word', 'Xã hội'],
    ['tham gia', 'veăng', 'word', 'Xã hội'],
    ['quyết tâm', 'tơhrâ', 'word', 'Cảm xúc'],
    ['chung tay', 'tơdjuôm', 'word', 'Xã hội'],
    ['sức lực', 'ivá', 'word', 'Sức khỏe'],
    ['vui', 'hâk', 'word', 'Cảm xúc'],
    ['khi', 'drêng', 'word', 'Ngữ pháp'],
    ['mình', 'tơná', 'word', 'Ngữ pháp'],
    ['sẽ', 'kô', 'word', 'Ngữ pháp'],
    ['làng', 'pơlê', 'word', 'Địa lý'],
    ['xã', 'cheăm', 'word', 'Địa lý'],
    ['thường', 'hmâ', 'word', 'Ngữ pháp'],
    ['gắn liền', 'chê', 'word', 'Xã hội'],
    ['đến', 'troh', 'word', 'Đời sống'],
    ['nơi', 'tíu', 'word', 'Địa lý'],
    ['vật dụng', 'tơmeăm', 'word', 'Đời sống'],
    ['dùng', 'xúa', 'word', 'Đời sống'],
    ['góc', 'kơƀeăng', 'word', 'Đời sống'],
    ['nghe', 'tăng', 'word', 'Đời sống'],
    ['tập trung', 'tơkŭm', 'word', 'Xã hội'],
    ['điệu', 'tơdrá', 'word', 'Văn hóa'],
    ['đàn', 'prôa', 'word', 'Văn hóa'],
    ['theo', 'tiô', 'word', 'Ngữ pháp'],
    ['tự hào', 'tơngăm', 'word', 'Cảm xúc'],
    ['quen thuộc', 'tơviah', 'word', 'Đời sống'],
    ['về', "'na", 'word', 'Ngữ pháp'],
    ['biết', "'nâi", 'word', 'Đời sống'],
    ['cho', 'ăm', 'word', 'Ngữ pháp'],
    ['đã', 'hiăng', 'word', 'Ngữ pháp'],
    ['được', 'tŏn', 'word', 'Ngữ pháp'],
    ['em', 'o', 'word', 'Gia đình'],
    ['bạn', 'pú', 'word', 'Giao tiếp'],
    ['lớp', 'lâm', 'word', 'Giáo dục'],
    ['học sinh', 'hok tro', 'phrase', 'Giáo dục']
];

async function fetchExistingKeys() {
    const keys = new Set();
    const pageSize = 1000;
    for (let page = 0; page < 20; page++) {
        const start = page * pageSize;
        const end = start + pageSize - 1;
        const res = await fetch(`${SUPABASE_URL}/rest/v1/dictionary_entries?select=viet,ethnic`, {
            headers: {
                apikey: SERVICE_KEY,
                Authorization: `Bearer ${SERVICE_KEY}`,
                Range: `${start}-${end}`
            }
        });
        if (res.status === 416) break;
        if (!res.ok) {
            throw new Error(`Failed reading dictionary_entries (${res.status}): ${await res.text()}`);
        }
        const rows = await res.json();
        if (!Array.isArray(rows) || rows.length === 0) break;
        for (const r of rows) {
            const key = `${String(r.viet || '').normalize('NFC').trim().toLowerCase()}||${String(r.ethnic || '').normalize('NFC').trim().toLowerCase()}`;
            keys.add(key);
        }
        if (rows.length < pageSize) break;
    }
    return keys;
}

async function main() {
    const existingKeys = await fetchExistingKeys();
    const toInsert = [];
    const nowIso = new Date().toISOString();

    for (const [rawViet, rawEthnic, entryKind, topic] of VOV4_LEXICON_ENTRIES) {
        const viet = rawViet.normalize('NFC').trim();
        const ethnic = rawEthnic.normalize('NFC').trim();
        const key = `${viet.toLowerCase()}||${ethnic.toLowerCase()}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        toInsert.push({
            source_index: null,
            viet,
            ethnic,
            vov4_variant: ethnic,
            entry_kind: entryKind,
            pronunciation: '',
            audio_url: '',
            example_viet: '',
            example_ethnic: '',
            topic,
            dak_to_variant: '',
            status: 'DA_XAC_THUC_DA_NGUON',
            is_hidden: false,
            updated_at: nowIso
        });
    }

    if (toInsert.length === 0) {
        console.log('All VOV4 core entries already exist in Supabase dictionary_entries.');
        return;
    }

    const res = await fetch(`${SUPABASE_URL}/rest/v1/dictionary_entries`, {
        method: 'POST',
        headers: {
            apikey: SERVICE_KEY,
            Authorization: `Bearer ${SERVICE_KEY}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal'
        },
        body: JSON.stringify(toInsert)
    });
    if (!res.ok) {
        throw new Error(`Insert failed (${res.status}): ${await res.text()}`);
    }
    console.log(`Inserted ${toInsert.length} new VOV4 entries into Supabase dictionary_entries.`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
