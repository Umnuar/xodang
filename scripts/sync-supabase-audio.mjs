import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(ROOT_DIR, 'public', 'audio');
const PACK_BIN_PATH = path.join(ROOT_DIR, 'public', 'audio-pack.bin');
const PACK_INDEX_PATH = path.join(ROOT_DIR, 'public', 'audio-pack.index.json');
const STORAGE_BUCKET = 'contributions-audio';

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

const args = new Map();
for (const arg of process.argv.slice(2)) {
    const [k, v] = arg.split('=');
    args.set(k.replace(/^--/, ''), v ?? 'true');
}

const PHASE = args.get('phase') || 'fetch';
const MANIFEST_PATH = args.get('manifest') || path.join(os.tmpdir(), 'supabase-audio-sync-manifest.json');
const PAGES_BASE_URL = (args.get('pages-url') || process.env.PAGES_BASE_URL || '').replace(/\/+$/, '');
const DELETE_REMOTE = args.get('delete-remote') === 'true';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

function requireSupabaseConfig() {
    if (!SUPABASE_URL || !SERVICE_KEY) {
        console.error('Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.');
        process.exit(1);
    }
}

function sha256Prefix(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

export function rebuildAudioPack(audioDir = AUDIO_DIR, binPath = PACK_BIN_PATH, indexPath = PACK_INDEX_PATH) {
    const filenames = fs
        .readdirSync(audioDir)
        .filter((name) => name.toLowerCase().endsWith('.webm'))
        .sort((a, b) => a.localeCompare(b));

    const chunks = [];
    const files = {};
    let offset = 0;
    const versionHash = crypto.createHash('sha256');

    for (const filename of filenames) {
        const id = filename.slice(0, -5);
        const buf = fs.readFileSync(path.join(audioDir, filename));
        const hash = sha256Prefix(buf);
        files[id] = [offset, buf.byteLength, hash];
        chunks.push(buf);
        offset += buf.byteLength;
        versionHash.update(`${id}:${buf.byteLength}:${hash}\n`);
    }

    fs.writeFileSync(binPath, Buffer.concat(chunks));
    const index = {
        version: versionHash.digest('hex').slice(0, 16),
        totalBytes: offset,
        count: filenames.length,
        files
    };
    fs.writeFileSync(indexPath, JSON.stringify(index));
    return index;
}

function hasFfmpeg() {
    try {
        execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}

function extractStoragePath(audioUrl) {
    const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
    const idx = audioUrl.indexOf(marker);
    if (idx < 0) return null;
    const rawPath = audioUrl.slice(idx + marker.length).split('?')[0];
    return decodeURIComponent(rawPath);
}

async function fetchApprovedSupabaseAudioEntries() {
    const marker = encodeURIComponent(`*/storage/v1/object/public/${STORAGE_BUCKET}/*`);
    const url = `${SUPABASE_URL}/rest/v1/dictionary_entries?select=id,audio_url&is_hidden=eq.false&audio_url=like.${marker}&order=id.asc&limit=500`;
    const res = await fetch(url, {
        headers: {
            apikey: SERVICE_KEY,
            Authorization: `Bearer ${SERVICE_KEY}`
        }
    });
    if (!res.ok) {
        throw new Error(`Failed querying dictionary_entries (${res.status}): ${await res.text()}`);
    }
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
}

async function runFetchPhase() {
    requireSupabaseConfig();
    const entries = await fetchApprovedSupabaseAudioEntries();
    if (entries.length === 0) {
        console.log('No approved Supabase Storage audio entries to sync.');
        fs.writeFileSync(MANIFEST_PATH, JSON.stringify({ items: [] }, null, 2));
        return;
    }

    fs.mkdirSync(AUDIO_DIR, { recursive: true });
    const ffmpegAvailable = hasFfmpeg();
    const syncedItems = [];
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-audio-sync-'));

    try {
        for (const row of entries) {
            const audioUrl = String(row.audio_url || '').trim();
            const storagePath = extractStoragePath(audioUrl);
            if (!storagePath) continue;

            const safeId = `sb_${row.id}`;
            const targetPath = path.join(AUDIO_DIR, `${safeId}.webm`);

            const res = await fetch(audioUrl);
            if (!res.ok) {
                console.warn(`Skipping entry #${row.id}: failed downloading ${audioUrl} (${res.status})`);
                continue;
            }
            const bytes = Buffer.from(await res.arrayBuffer());
            if (bytes.byteLength === 0) {
                console.warn(`Skipping entry #${row.id}: empty audio payload.`);
                continue;
            }

            const ext = path.extname(storagePath).toLowerCase() || '.webm';
            if (ext === '.webm' && !ffmpegAvailable) {
                fs.writeFileSync(targetPath, bytes);
            } else if (ffmpegAvailable) {
                const inputPath = path.join(tmpDir, `${safeId}${ext}`);
                fs.writeFileSync(inputPath, bytes);
                execFileSync(
                    'ffmpeg',
                    ['-y', '-i', inputPath, '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', targetPath],
                    { stdio: 'ignore' }
                );
            } else {
                console.warn(`Skipping entry #${row.id}: ${ext} requires ffmpeg to convert to .webm.`);
                continue;
            }

            syncedItems.push({
                id: row.id,
                safeId,
                storagePath,
                oldUrl: audioUrl
            });
        }
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    if (syncedItems.length > 0) {
        const packInfo = rebuildAudioPack();
        console.log(`Synced ${syncedItems.length} audio file(s). Rebuilt pack: ${packInfo.count} files (${packInfo.totalBytes} bytes).`);
    } else {
        console.log('No audio files were converted/saved.');
    }

    fs.writeFileSync(MANIFEST_PATH, JSON.stringify({ items: syncedItems }, null, 2));
}

async function waitForUrl200(url, maxAttempts = 20, delayMs = 15000) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const res = await fetch(url, { method: 'HEAD' });
            if (res.ok) return true;
        } catch {
            // retry
        }
        if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, delayMs));
        }
    }
    return false;
}

async function runFinalizePhase() {
    requireSupabaseConfig();
    if (!fs.existsSync(MANIFEST_PATH)) {
        console.log('No sync manifest found; nothing to finalize.');
        return;
    }
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
    const items = Array.isArray(manifest.items) ? manifest.items : [];
    if (items.length === 0) {
        console.log('Manifest is empty; nothing to finalize.');
        return;
    }

    let updatedCount = 0;
    for (const item of items) {
        if (PAGES_BASE_URL) {
            const publicUrl = `${PAGES_BASE_URL}/audio/${encodeURIComponent(item.safeId)}.webm`;
            const ready = await waitForUrl200(publicUrl);
            if (!ready) {
                console.warn(`Pages URL not ready for #${item.id} (${publicUrl}); keeping Supabase URL for now.`);
                continue;
            }
        }

        const patchRes = await fetch(
            `${SUPABASE_URL}/rest/v1/dictionary_entries?id=eq.${encodeURIComponent(String(item.id))}`,
            {
                method: 'PATCH',
                headers: {
                    apikey: SERVICE_KEY,
                    Authorization: `Bearer ${SERVICE_KEY}`,
                    'Content-Type': 'application/json',
                    Prefer: 'return=minimal'
                },
                body: JSON.stringify({ audio_url: item.safeId })
            }
        );
        if (!patchRes.ok) {
            console.warn(`Failed updating audio_url for #${item.id} (${patchRes.status}): ${await patchRes.text()}`);
            continue;
        }
        updatedCount += 1;

        if (DELETE_REMOTE && item.storagePath) {
            const delRes = await fetch(
                `${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${item.storagePath.split('/').map(encodeURIComponent).join('/')}`,
                {
                    method: 'DELETE',
                    headers: {
                        apikey: SERVICE_KEY,
                        Authorization: `Bearer ${SERVICE_KEY}`
                    }
                }
            );
            if (!delRes.ok) {
                console.warn(`Could not delete remote audio ${item.storagePath} (${delRes.status}).`);
            }
        }
    }

    console.log(`Finalized ${updatedCount}/${items.length} audio pointer(s) on Supabase.`);
}

async function main() {
    if (PHASE === 'pack-only') {
        const packInfo = rebuildAudioPack();
        console.log(`Rebuilt audio pack: ${packInfo.count} files (${packInfo.totalBytes} bytes, version ${packInfo.version}).`);
        return;
    }
    if (PHASE === 'finalize') {
        await runFinalizePhase();
        return;
    }
    await runFetchPhase();
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
