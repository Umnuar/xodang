import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const BACKUP_TABLES = [
    // Functional schema tables
    { name: 'admin_users', order: 'created_at.asc,user_id.asc', group: 'functional' },
    { name: 'study_topics', order: 'sort_order.asc,id.asc', group: 'functional' },
    { name: 'dictionary_entries', order: 'id.asc', group: 'functional' },
    { name: 'quiz_questions', order: 'id.asc', group: 'functional' },
    { name: 'practice_cards', order: 'id.asc', group: 'functional' },
    { name: 'community_contributions', order: 'created_at.asc,id.asc', group: 'functional' },
    { name: 'quality_reviews', order: 'id.asc', group: 'functional' },
    { name: 'assistant_faqs', order: 'id.asc', group: 'functional' },
    // Legacy schema tables (preserved during transition)
    { name: 'contributions', order: 'created_at.asc,id.asc', group: 'legacy' },
    { name: 'quiz_items', order: 'id.asc', group: 'legacy' },
    { name: 'game_items', order: 'id.asc', group: 'legacy' },
    { name: 'chat_faqs', order: 'id.asc', group: 'legacy' },
    { name: 'p0_reviews', order: 'id.asc', group: 'legacy' },
    { name: 'kwic_decisions', order: 'stt.asc', group: 'legacy' }
];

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

function parseArgs(argv) {
    const opts = {
        dryRun: false,
        outPath: '',
        pageSize: 1000
    };
    for (const arg of argv) {
        if (arg === '--dry-run') {
            opts.dryRun = true;
        } else if (arg.startsWith('--out=')) {
            opts.outPath = arg.slice('--out='.length).trim();
        } else if (arg.startsWith('--page-size=')) {
            const parsed = Number.parseInt(arg.slice('--page-size='.length), 10);
            if (Number.isFinite(parsed) && parsed > 0 && parsed <= 5000) {
                opts.pageSize = parsed;
            }
        }
    }
    return opts;
}

function parseContentRangeTotal(headerVal) {
    if (!headerVal) return null;
    const m = /\/(\d+)$/.exec(headerVal.trim());
    return m ? Number.parseInt(m[1], 10) : null;
}

function isMissingTableError(status, bodyText) {
    if (status !== 404 && status !== 400) return false;
    const lower = (bodyText || '').toLowerCase();
    return (
        lower.includes('42p01') ||
        lower.includes('pgrst205') ||
        lower.includes('could not find the table') ||
        (lower.includes('relation') && lower.includes('does not exist'))
    );
}

function sha256OfJson(value) {
    return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function fetchAllTableRows(supabaseUrl, serviceKey, tableMeta, pageSize) {
    const rows = [];
    let offset = 0;
    let reportedTotal = null;

    while (true) {
        const rangeEnd = offset + pageSize - 1;
        const url = `${supabaseUrl}/rest/v1/${tableMeta.name}?select=*&order=${encodeURIComponent(tableMeta.order)}`;
        const res = await fetch(url, {
            method: 'GET',
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
                Accept: 'application/json',
                Prefer: 'count=exact',
                Range: `${offset}-${rangeEnd}`
            }
        });

        if (res.status === 416) {
            // Empty range after exact page boundary
            break;
        }

        if (!res.ok) {
            const errText = await res.text();
            if (isMissingTableError(res.status, errText)) {
                return { exists: false, rowCount: 0, rows: [], sha256: sha256OfJson([]) };
            }
            throw new Error(`Backup ${tableMeta.name} failed (${res.status}): ${errText}`);
        }

        const totalFromHeader = parseContentRangeTotal(res.headers.get('content-range'));
        if (totalFromHeader !== null) {
            reportedTotal = totalFromHeader;
        }

        const page = await res.json();
        if (!Array.isArray(page) || page.length === 0) {
            break;
        }
        rows.push(...page);
        if (reportedTotal !== null && rows.length >= reportedTotal) {
            break;
        }
        offset += page.length;
    }

    if (reportedTotal !== null && rows.length !== reportedTotal) {
        throw new Error(
            `Row count mismatch for ${tableMeta.name}: fetched ${rows.length}, header reported ${reportedTotal}`
        );
    }

    return {
        exists: true,
        rowCount: rows.length,
        rows,
        sha256: sha256OfJson(rows)
    };
}

function defaultBackupPath() {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    return path.join(ROOT_DIR, 'backups', `supabase-backup-${stamp}.json`);
}

async function main() {
    loadEnvFile(path.join(ROOT_DIR, '.env.local'));
    loadEnvFile(path.join(ROOT_DIR, '.env'));

    const opts = parseArgs(process.argv.slice(2));
    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const outPath = opts.outPath ? path.resolve(opts.outPath) : defaultBackupPath();

    if (opts.dryRun) {
        console.log(
            JSON.stringify(
                {
                    mode: 'dry-run',
                    configured: Boolean(supabaseUrl && serviceKey),
                    outPath,
                    pageSize: opts.pageSize,
                    tables: BACKUP_TABLES.map((t) => ({ name: t.name, group: t.group }))
                },
                null,
                2
            )
        );
        return;
    }

    if (!supabaseUrl || !serviceKey) {
        console.error('Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.');
        process.exit(1);
    }

    const exportedAt = new Date().toISOString();
    const tables = {};
    const summary = [];

    for (const tableMeta of BACKUP_TABLES) {
        const result = await fetchAllTableRows(supabaseUrl, serviceKey, tableMeta, opts.pageSize);
        tables[tableMeta.name] = result;
        summary.push({
            table: tableMeta.name,
            group: tableMeta.group,
            exists: result.exists,
            rowCount: result.rowCount,
            sha256: result.sha256.slice(0, 12)
        });
    }

    const payload = {
        version: 1,
        exportedAt,
        supabaseHost: new URL(supabaseUrl).host,
        tableCount: Object.values(tables).filter((t) => t.exists).length,
        totalRows: Object.values(tables).reduce((acc, t) => acc + t.rowCount, 0),
        tables
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');

    console.log(
        JSON.stringify(
            {
                status: 'ok',
                outPath,
                exportedAt,
                totalRows: payload.totalRows,
                summary
            },
            null,
            2
        )
    );
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirect) {
    main().catch((err) => {
        console.error(err instanceof Error ? err.message : String(err));
        process.exit(1);
    });
}
