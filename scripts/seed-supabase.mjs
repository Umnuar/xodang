import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const FUNCTIONAL_REQUIRED_TABLES = [
    'study_topics',
    'dictionary_entries',
    'quiz_questions',
    'practice_cards',
    'assistant_faqs',
    'quality_reviews'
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
        mode: 'auto',
        overwriteDictionary: false
    };
    for (const arg of argv) {
        if (arg === '--dry-run') {
            opts.dryRun = true;
        } else if (arg === '--overwrite-dictionary') {
            opts.overwriteDictionary = true;
        } else if (arg.startsWith('--mode=')) {
            const val = arg.slice('--mode='.length).trim().toLowerCase();
            if (val === 'auto' || val === 'functional' || val === 'legacy') {
                opts.mode = val;
            }
        }
    }
    return opts;
}

function cleanText(raw) {
    return String(raw ?? '').normalize('NFC').trim();
}

export function classifyKind(viet, ethnic) {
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

function extractStoragePath(audioUrl) {
    const marker = '/storage/v1/object/public/contributions-audio/';
    const idx = (audioUrl || '').indexOf(marker);
    if (idx < 0) return '';
    return decodeURIComponent(audioUrl.slice(idx + marker.length).split('?')[0]);
}

function classifyP0ReviewType(item) {
    const flag = cleanText(item.flag).toUpperCase();
    if (cleanText(item.audioId) && flag.includes('AUDIO')) return 'audio';
    if (/(NFC|CARON|TONE|ORTHO|DIACRITIC|KUE)/.test(flag)) return 'orthography';
    return 'lexicon';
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

function parseContentRangeTotal(headerVal) {
    if (!headerVal) return null;
    const m = /\/(\d+)$/.exec(headerVal.trim());
    return m ? Number.parseInt(m[1], 10) : null;
}

async function probeTableExists(supabaseUrl, serviceKey, tableName) {
    const res = await fetch(`${supabaseUrl}/rest/v1/${tableName}?select=*&limit=0`, {
        method: 'GET',
        headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            Accept: 'application/json'
        }
    });
    if (res.ok) return true;
    const errText = await res.text();
    if (isMissingTableError(res.status, errText)) {
        return false;
    }
    throw new Error(`Probe ${tableName} failed (${res.status}): ${errText}`);
}

async function fetchJsonPaginated(supabaseUrl, serviceKey, pathAndQuery, pageSize = 1000) {
    const rows = [];
    let offset = 0;
    let reportedTotal = null;

    while (true) {
        const res = await fetch(`${supabaseUrl}/rest/v1/${pathAndQuery}`, {
            method: 'GET',
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
                Accept: 'application/json',
                Prefer: 'count=exact',
                Range: `${offset}-${offset + pageSize - 1}`
            }
        });
        if (res.status === 416) break;
        if (!res.ok) {
            throw new Error(`Fetch ${pathAndQuery} failed (${res.status}): ${await res.text()}`);
        }
        const totalFromHeader = parseContentRangeTotal(res.headers.get('content-range'));
        if (totalFromHeader !== null) {
            reportedTotal = totalFromHeader;
        }
        const page = await res.json();
        if (!Array.isArray(page) || page.length === 0) break;
        rows.push(...page);
        if (reportedTotal !== null && rows.length >= reportedTotal) break;
        offset += page.length;
    }
    return rows;
}

async function upsertBatch(
    supabaseUrl,
    serviceKey,
    table,
    rows,
    onConflict,
    dryRun = false,
    resolution = 'merge-duplicates'
) {
    if (dryRun) {
        console.log(
            `[dry-run] Would ${resolution === 'ignore-duplicates' ? 'insert-missing' : 'upsert'} ${table} (on_conflict=${onConflict || 'none'}): ${rows.length} rows`
        );
        return;
    }
    const chunkSize = 500;
    let total = 0;
    for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const query = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
        const preferHeader = onConflict
            ? `resolution=${resolution},return=minimal`
            : 'return=minimal';
        const res = await fetch(`${supabaseUrl}/rest/v1/${table}${query}`, {
            method: 'POST',
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
                'Content-Type': 'application/json',
                Prefer: preferHeader
            },
            body: JSON.stringify(chunk)
        });
        if (!res.ok) {
            const errText = await res.text();
            throw new Error(`Write ${table} failed (${res.status}): ${errText}`);
        }
        total += chunk.length;
    }
    console.log(
        `${resolution === 'ignore-duplicates' ? 'Seeded (preserve existing)' : 'Seeded'} ${table}: ${total} rows`
    );
}

function loadLocalSeedSources() {
    const tuDienPath = path.join(ROOT_DIR, 'public/data/dashboard/tudien.json');
    const p0QaPath = path.join(ROOT_DIR, 'public/data/dashboard/p0-qa.json');
    const topicsPath = path.join(ROOT_DIR, 'public/data/topics.json');
    const quizPath = path.join(ROOT_DIR, 'public/data/quiz.json');
    const practiceCardsPath = path.join(ROOT_DIR, 'public/data/practice-cards.json');

    const tuDienRows = JSON.parse(fs.readFileSync(tuDienPath, 'utf-8'));
    const p0QaData = JSON.parse(fs.readFileSync(p0QaPath, 'utf-8'));
    const topicsPayload = fs.existsSync(topicsPath)
        ? JSON.parse(fs.readFileSync(topicsPath, 'utf-8'))
        : { topics: [] };
    const quizRows = fs.existsSync(quizPath)
        ? JSON.parse(fs.readFileSync(quizPath, 'utf-8'))
        : [];
    const practiceCards = fs.existsSync(practiceCardsPath)
        ? JSON.parse(fs.readFileSync(practiceCardsPath, 'utf-8'))
        : null;

    return { tuDienRows, p0QaData, topicsPayload, quizRows, practiceCards };
}

function buildQuizSeedItems(quizRows, p0QaData) {
    if (Array.isArray(quizRows) && quizRows.length > 0) {
        return quizRows.map((row) => {
            const rawType = cleanText(row[8]);
            const questionType = ['vi_to_xd', 'xd_to_vi', 'fill_example', 'topic_usage'].includes(rawType)
                ? rawType
                : 'vi_to_xd';
            const parsedDiff = Number.parseInt(cleanText(row[9]), 10);
            const difficulty = parsedDiff >= 1 && parsedDiff <= 3 ? parsedDiff : 1;
            const parsedSrcIdx = Number.parseInt(cleanText(row[11]), 10);
            return {
                id: cleanText(row[0]),
                question: cleanText(row[1]),
                option_a: cleanText(row[2]),
                option_b: cleanText(row[3]),
                option_c: cleanText(row[4]),
                option_d: cleanText(row[5]),
                correct_answer: ['A', 'B', 'C', 'D'].includes(cleanText(row[6]).toUpperCase())
                    ? cleanText(row[6]).toUpperCase()
                    : 'A',
                category: cleanText(row[7]) || 'Chung',
                question_type: questionType,
                difficulty,
                explanation: cleanText(row[10]),
                source_index: Number.isFinite(parsedSrcIdx) && parsedSrcIdx > 0 ? parsedSrcIdx : null
            };
        });
    }

    return (p0QaData.quiz || []).map((item) => ({
        id: cleanText(item.id),
        question: cleanText(item.q),
        option_a: cleanText(item.a),
        option_b: cleanText(item.b),
        option_c: cleanText(item.c),
        option_d: cleanText(item.d),
        correct_answer: ['A', 'B', 'C', 'D'].includes(cleanText(item.ans).toUpperCase())
            ? cleanText(item.ans).toUpperCase()
            : 'A',
        category: cleanText(item.cat) || 'Chung',
        question_type: 'vi_to_xd',
        difficulty: 1,
        explanation: cleanText(item.note),
        source_index: null
    }));
}

async function seedFunctionalSchema(supabaseUrl, serviceKey, sources, opts) {
    const { dryRun, overwriteDictionary } = opts;
    const { tuDienRows, p0QaData, topicsPayload, quizRows, practiceCards } = sources;

    // 1. study_topics
    const mappedTopics = (topicsPayload.topics || []).map((t, idx) => ({
        slug: cleanText(t.slug),
        name: cleanText(t.name),
        description: cleanText(t.description),
        sort_order: Number(t.sortOrder) || idx + 1,
        is_active: t.isActive !== false
    }));

    if (!dryRun && mappedTopics.length > 0) {
        const existingTopics = await fetchJsonPaginated(
            supabaseUrl,
            serviceKey,
            'study_topics?select=id,slug,name&order=id.asc'
        );
        const existingByName = new Map(existingTopics.map((r) => [cleanText(r.name).toLowerCase(), r]));
        const toUpsert = [];
        for (const topic of mappedTopics) {
            const match = existingByName.get(topic.name.toLowerCase());
            if (match && match.slug !== topic.slug) {
                const res = await fetch(`${supabaseUrl}/rest/v1/study_topics?id=eq.${match.id}`, {
                    method: 'PATCH',
                    headers: {
                        apikey: serviceKey,
                        Authorization: `Bearer ${serviceKey}`,
                        'Content-Type': 'application/json',
                        Prefer: 'return=minimal'
                    },
                    body: JSON.stringify(topic)
                });
                if (!res.ok) {
                    throw new Error(`Patch study_topics ${topic.slug} failed (${res.status}): ${await res.text()}`);
                }
            } else {
                toUpsert.push(topic);
            }
        }
        if (toUpsert.length > 0) {
            await upsertBatch(supabaseUrl, serviceKey, 'study_topics', toUpsert, 'slug', false);
        } else {
            console.log(`Seeded study_topics: ${mappedTopics.length} rows (patched existing)`);
        }
    } else {
        await upsertBatch(supabaseUrl, serviceKey, 'study_topics', mappedTopics, 'slug', dryRun);
    }

    const topicIdByName = new Map();
    const topicIdBySlug = new Map();
    if (!dryRun) {
        const liveTopics = await fetchJsonPaginated(
            supabaseUrl,
            serviceKey,
            'study_topics?select=id,slug,name&order=id.asc'
        );
        for (const t of liveTopics) {
            topicIdByName.set(cleanText(t.name).toLowerCase(), t.id);
            topicIdBySlug.set(cleanText(t.slug).toLowerCase(), t.id);
        }
    } else {
        mappedTopics.forEach((t, idx) => {
            topicIdByName.set(t.name.toLowerCase(), idx + 1);
            topicIdBySlug.set(t.slug.toLowerCase(), idx + 1);
        });
    }

    // 2. dictionary_entries — default ignore-duplicates so live admin edits (translations, audio, hidden flags) are NEVER overwritten
    const mappedDictionary = tuDienRows.map((row) => {
        const topicName = cleanText(row.t);
        const audioUrl = cleanText(row.a);
        return {
            source_index: row.i,
            viet: cleanText(row.v),
            ethnic: cleanText(row.x),
            entry_kind: classifyKind(row.v || '', row.x || ''),
            pronunciation: cleanText(row.p),
            audio_path: extractStoragePath(audioUrl),
            audio_url: audioUrl,
            example_viet: cleanText(row.ev),
            example_ethnic: cleanText(row.ex),
            topic_id: topicIdByName.get(topicName.toLowerCase()) ?? null,
            topic: topicName,
            dak_to_variant: cleanText(row.d),
            vov4_variant: cleanText(row.b),
            status: row.st || 'DA_XAC_THUC_DA_NGUON',
            review_notes: cleanText(row.tr),
            is_hidden: false
        };
    });

    await upsertBatch(
        supabaseUrl,
        serviceKey,
        'dictionary_entries',
        mappedDictionary,
        'source_index',
        dryRun,
        overwriteDictionary ? 'merge-duplicates' : 'ignore-duplicates'
    );

    // Map source_index -> dictionary_entries.id so quiz_questions.source_entry_id links cleanly
    const entryIdBySourceIndex = new Map();
    if (!dryRun) {
        const entryRefs = await fetchJsonPaginated(
            supabaseUrl,
            serviceKey,
            'dictionary_entries?select=id,source_index&source_index=not.is.null&order=id.asc'
        );
        for (const ref of entryRefs) {
            if (ref.source_index !== null && ref.source_index !== undefined) {
                entryIdBySourceIndex.set(Number(ref.source_index), ref.id);
            }
        }
    }

    // 3. quiz_questions
    const rawQuizItems = buildQuizSeedItems(quizRows, p0QaData);
    const mappedQuizQuestions = rawQuizItems.map((item) => ({
        id: item.id,
        topic_id: topicIdByName.get(item.category.toLowerCase()) ?? null,
        category: item.category,
        question_type: item.question_type,
        difficulty: item.difficulty,
        question: item.question,
        option_a: item.option_a,
        option_b: item.option_b,
        option_c: item.option_c,
        option_d: item.option_d,
        correct_answer: item.correct_answer,
        explanation: item.explanation,
        source_entry_id: item.source_index !== null ? (entryIdBySourceIndex.get(item.source_index) ?? null) : null
    }));

    await upsertBatch(supabaseUrl, serviceKey, 'quiz_questions', mappedQuizQuestions, 'id', dryRun);

    // 4. practice_cards
    const mappedPracticeCards = (Array.isArray(practiceCards) && practiceCards.length > 0
        ? practiceCards
        : (p0QaData.game || []).map((item) => ({
            id: cleanText(item.id),
            mode: cleanText(item.mode) || 'Thẻ ôn tập',
            prompt: item.missingPrompt ? '' : cleanText(item.prompt),
            answer: cleanText(item.answer),
            block: Number(item.block) || 1,
            topicSlug: '',
            category: cleanText(item.cat),
            status: cleanText(item.status) || 'OK_DA_CHUAN_HOA_NFC'
        }))
    ).map((card) => ({
        id: cleanText(card.id),
        mode: cleanText(card.mode) || 'Thẻ ôn tập',
        prompt: cleanText(card.prompt),
        answer: cleanText(card.answer),
        block: Number(card.block) || 1,
        topic_id:
            topicIdBySlug.get(cleanText(card.topicSlug).toLowerCase()) ??
            topicIdByName.get(cleanText(card.category).toLowerCase()) ??
            null,
        category: cleanText(card.category),
        status: cleanText(card.status) || 'OK_DA_CHUAN_HOA_NFC'
    }));

    await upsertBatch(supabaseUrl, serviceKey, 'practice_cards', mappedPracticeCards, 'id', dryRun);

    // 5. assistant_faqs — insert without explicit IDs so PostgreSQL identity sequence always advances cleanly
    const rawFaqs = (p0QaData.chat || []).map((item, idx) => ({
        question: cleanText(item.q),
        answer: cleanText(item.a),
        sort_order: Number(item.id) || idx + 1
    }));

    if (!dryRun) {
        const existingFaqs = await fetchJsonPaginated(
            supabaseUrl,
            serviceKey,
            'assistant_faqs?select=question&order=id.asc'
        );
        const existingQuestions = new Set(existingFaqs.map((f) => cleanText(f.question).toLowerCase()));
        const missingFaqs = rawFaqs.filter((f) => f.question && !existingQuestions.has(f.question.toLowerCase()));
        if (missingFaqs.length > 0) {
            await upsertBatch(supabaseUrl, serviceKey, 'assistant_faqs', missingFaqs, '', false);
        } else {
            console.log('Seeded assistant_faqs: 0 new rows (all FAQs already present)');
        }
    } else {
        await upsertBatch(supabaseUrl, serviceKey, 'assistant_faqs', rawFaqs, '', true, 'ignore-duplicates');
    }

    // 6. quality_reviews — insert-missing only on source_ref so existing admin triage decisions are preserved
    const mappedReviews = (p0QaData.p0 || []).map((item) => ({
        review_type: classifyP0ReviewType(item),
        priority: 'P0',
        source_ref: `p0:${Number(item.id)}`,
        viet: cleanText(item.vi),
        ethnic_current: cleanText(item.xd),
        ethnic_suggested: '',
        audio_id: cleanText(item.audioId),
        issue_flag: cleanText(item.flag),
        decision: 'pending',
        note: [
            cleanText(item.sheet) && cleanText(item.origRow)
                ? `${cleanText(item.sheet)}:${cleanText(item.origRow)}`
                : cleanText(item.sheet),
            cleanText(item.note)
        ]
            .filter(Boolean)
            .join(' | '),
        resolved: false
    }));

    await upsertBatch(
        supabaseUrl,
        serviceKey,
        'quality_reviews',
        mappedReviews,
        'source_ref',
        dryRun,
        'ignore-duplicates'
    );
}

async function seedLegacySchema(supabaseUrl, serviceKey, sources, opts) {
    const { dryRun, overwriteDictionary } = opts;
    const { tuDienRows, p0QaData, quizRows } = sources;

    const mappedDictionary = tuDienRows.map((row) => ({
        source_index: row.i,
        viet: cleanText(row.v),
        ethnic: cleanText(row.x),
        entry_kind: classifyKind(row.v || '', row.x || ''),
        pronunciation: cleanText(row.p),
        audio_url: cleanText(row.a),
        example_viet: cleanText(row.ev),
        example_ethnic: cleanText(row.ex),
        topic: cleanText(row.t),
        dak_to_variant: cleanText(row.d),
        vov4_variant: cleanText(row.b),
        status: row.st || 'DA_XAC_THUC_DA_NGUON',
        is_hidden: false
    }));

    const mappedQuizzes = buildQuizSeedItems(quizRows, p0QaData).map((item) => ({
        id: item.id,
        question: item.question,
        option_a: item.option_a,
        option_b: item.option_b,
        option_c: item.option_c,
        option_d: item.option_d,
        correct_answer: item.correct_answer,
        category: item.category,
        note: item.explanation
    }));

    const mappedGames = (p0QaData.game || []).map((item) => ({
        id: cleanText(item.id),
        mode: cleanText(item.mode) || 'Thẻ ôn tập',
        prompt: item.missingPrompt ? '' : cleanText(item.prompt),
        answer: cleanText(item.answer),
        block: Number(item.block) || 1,
        category: cleanText(item.cat),
        status: item.status || 'OK_DA_CHUAN_HOA_NFC'
    }));

    const mappedChats = (p0QaData.chat || []).map((item) => ({
        id: Number(item.id),
        question: cleanText(item.q),
        answer: cleanText(item.a)
    }));

    const mappedP0 = (p0QaData.p0 || []).map((item) => ({
        id: Number(item.id),
        sheet: item.sheet || 'Tu_Dien',
        orig_row: cleanText(item.origRow),
        viet: cleanText(item.vi),
        ethnic_old: cleanText(item.xd),
        ethnic_fixed: '',
        audio_id: cleanText(item.audioId),
        flag: cleanText(item.flag),
        note: cleanText(item.note),
        resolved: false
    }));

    await upsertBatch(
        supabaseUrl,
        serviceKey,
        'dictionary_entries',
        mappedDictionary,
        'source_index',
        dryRun,
        overwriteDictionary ? 'merge-duplicates' : 'ignore-duplicates'
    );
    await upsertBatch(supabaseUrl, serviceKey, 'quiz_items', mappedQuizzes, 'id', dryRun);
    await upsertBatch(supabaseUrl, serviceKey, 'game_items', mappedGames, 'id', dryRun);
    await upsertBatch(supabaseUrl, serviceKey, 'chat_faqs', mappedChats, 'id', dryRun, 'ignore-duplicates');
    await upsertBatch(supabaseUrl, serviceKey, 'p0_reviews', mappedP0, 'id', dryRun, 'ignore-duplicates');
}

async function main() {
    loadEnvFile(path.join(ROOT_DIR, '.env.local'));
    loadEnvFile(path.join(ROOT_DIR, '.env'));

    const opts = parseArgs(process.argv.slice(2));
    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

    if (!opts.dryRun && (!supabaseUrl || !serviceKey)) {
        console.error('Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.');
        process.exit(1);
    }

    const sources = loadLocalSeedSources();
    let targetSchema = opts.mode;

    if (targetSchema === 'auto') {
        if (opts.dryRun || !supabaseUrl || !serviceKey) {
            targetSchema = 'functional';
        } else {
            const probeResults = await Promise.all(
                FUNCTIONAL_REQUIRED_TABLES.map((table) => probeTableExists(supabaseUrl, serviceKey, table))
            );
            const allPresent = probeResults.every(Boolean);
            const somePresent = probeResults.some(Boolean);
            if (allPresent) {
                targetSchema = 'functional';
            } else if (somePresent) {
                const missing = FUNCTIONAL_REQUIRED_TABLES.filter((_, idx) => !probeResults[idx]);
                throw new Error(
                    `Partially migrated Supabase schema detected (missing: ${missing.join(', ')}). Apply supabase/migrations/002_functional_schema_restructure.sql first.`
                );
            } else {
                targetSchema = 'legacy';
            }
        }
    }

    console.log(
        `Target Supabase schema mode: ${targetSchema}${opts.dryRun ? ' (dry-run)' : ''}${opts.overwriteDictionary ? ' [overwrite-dictionary]' : ' [preserve-live-dictionary]'}`
    );

    if (targetSchema === 'functional') {
        await seedFunctionalSchema(supabaseUrl, serviceKey, sources, opts);
    } else {
        await seedLegacySchema(supabaseUrl, serviceKey, sources, opts);
    }
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirect) {
    main().catch((err) => {
        console.error(err instanceof Error ? err.message : String(err));
        process.exit(1);
    });
}
