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

function classifyKind(viet, ethnic) {
    const cleanViet = (viet || '').replace(/\([^)]*\)/g, ' ').trim();
    const cleanEthnic = (ethnic || '').replace(/\([^)]*\)/g, ' ').trim();
    if (/[.?!]/.test(cleanViet) || /[.?!]/.test(cleanEthnic)) {
        return 'sentence';
    }
    const vCount = cleanViet ? cleanViet.split(/\s+/).filter(Boolean).length : 0;
    const eCount = cleanEthnic ? cleanEthnic.split(/\s+/).filter(Boolean).length : 0;
    if (vCount >= 6 || eCount >= 6) {
        return 'sentence';
    }
    if (vCount <= 2 && eCount <= 2 && !/[,;]/.test(cleanViet)) {
        return 'word';
    }
    return 'phrase';
}

async function upsertBatch(table, rows, onConflict) {
    const chunkSize = 500;
    let total = 0;
    for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const query = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
        const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
            method: 'POST',
            headers: {
                apikey: SERVICE_KEY,
                Authorization: `Bearer ${SERVICE_KEY}`,
                'Content-Type': 'application/json',
                Prefer: 'resolution=merge-duplicates,return=minimal'
            },
            body: JSON.stringify(chunk)
        });
        if (!res.ok) {
            const errText = await res.text();
            throw new Error(`Upsert ${table} failed (${res.status}): ${errText}`);
        }
        total += chunk.length;
    }
    console.log(`Seeded ${table}: ${total} rows`);
}

async function main() {
    const tuDienPath = path.join(ROOT_DIR, 'public/data/dashboard/tudien.json');
    const p0QaPath = path.join(ROOT_DIR, 'public/data/dashboard/p0-qa.json');

    const tuDienRows = JSON.parse(fs.readFileSync(tuDienPath, 'utf-8'));
    const p0QaData = JSON.parse(fs.readFileSync(p0QaPath, 'utf-8'));

    const mappedDictionary = tuDienRows.map((row) => ({
        source_index: row.i,
        viet: (row.v || '').normalize('NFC').trim(),
        ethnic: (row.x || '').normalize('NFC').trim(),
        entry_kind: classifyKind(row.v || '', row.x || ''),
        pronunciation: (row.p || '').normalize('NFC').trim(),
        audio_url: (row.a || '').trim(),
        example_viet: (row.ev || '').normalize('NFC').trim(),
        example_ethnic: (row.ex || '').normalize('NFC').trim(),
        topic: (row.t || '').normalize('NFC').trim(),
        dak_to_variant: (row.d || '').normalize('NFC').trim(),
        vov4_variant: (row.b || '').normalize('NFC').trim(),
        status: row.st || 'DA_XAC_THUC_DA_NGUON',
        is_hidden: false
    }));

    const mappedQuizzes = (p0QaData.quiz || []).map((item) => ({
        id: String(item.id),
        question: (item.q || '').normalize('NFC').trim(),
        option_a: (item.a || '').normalize('NFC').trim(),
        option_b: (item.b || '').normalize('NFC').trim(),
        option_c: (item.c || '').normalize('NFC').trim(),
        option_d: (item.d || '').normalize('NFC').trim(),
        correct_answer: ['A', 'B', 'C', 'D'].includes(String(item.ans || '').toUpperCase())
            ? String(item.ans).toUpperCase()
            : 'A',
        category: (item.cat || 'Chung').normalize('NFC').trim(),
        note: (item.note || '').normalize('NFC').trim()
    }));

    const mappedGames = (p0QaData.game || []).map((item) => ({
        id: String(item.id),
        mode: (item.mode || 'Thẻ ôn tập').normalize('NFC').trim(),
        prompt: item.missingPrompt ? '' : (item.prompt || '').normalize('NFC').trim(),
        answer: (item.answer || '').normalize('NFC').trim(),
        block: Number(item.block) || 1,
        category: (item.cat || '').normalize('NFC').trim(),
        status: item.status || 'OK_DA_CHUAN_HOA_NFC'
    }));

    const mappedChats = (p0QaData.chat || []).map((item) => ({
        id: Number(item.id),
        question: (item.q || '').normalize('NFC').trim(),
        answer: (item.a || '').normalize('NFC').trim()
    }));

    const mappedP0 = (p0QaData.p0 || []).map((item) => ({
        id: Number(item.id),
        sheet: item.sheet || 'Tu_Dien',
        orig_row: String(item.origRow || ''),
        viet: (item.vi || '').normalize('NFC').trim(),
        ethnic_old: (item.xd || '').normalize('NFC').trim(),
        ethnic_fixed: '',
        audio_id: (item.audioId || '').trim(),
        flag: item.flag || '',
        note: (item.note || '').normalize('NFC').trim(),
        resolved: false
    }));

    await upsertBatch('dictionary_entries', mappedDictionary, 'source_index');
    await upsertBatch('quiz_items', mappedQuizzes, 'id');
    await upsertBatch('game_items', mappedGames, 'id');
    await upsertBatch('chat_faqs', mappedChats, 'id');
    await upsertBatch('p0_reviews', mappedP0, 'id');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
