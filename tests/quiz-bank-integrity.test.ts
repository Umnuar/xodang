import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    parseQuizRows,
    filterTopicsByQuery,
    filterTopicSummariesByQuery,
    clearQuizTopicCache,
    normalizeQuizSessionLength,
    groupQuestionsByTopic
} from '@/services/quiz.service';
import { FlashcardManager } from '@/features/quiz/flashcard';
import { initQuiz } from '@/features/quiz/quiz';
import quizHtml from '@/features/quiz/quiz.html?raw';
import * as sheetsService from '@/services/sheets.service';
import { eventBus } from '@/utils/event-bus';

const ROOT_DIR = path.resolve(__dirname, '..');
const QUIZ_PATH = path.join(ROOT_DIR, 'public/data/quiz.json');
const QUIZ_TOPICS_DIR = path.join(ROOT_DIR, 'public/data/quiz-topics');
const TOPICS_PATH = path.join(ROOT_DIR, 'public/data/topics.json');
const MANIFEST_PATH = path.join(ROOT_DIR, 'public/data/dict-manifest.json');
const TUDIEN_PATH = path.join(ROOT_DIR, 'public/data/dashboard/tudien.json');
const P0_QA_PATH = path.join(ROOT_DIR, 'public/data/dashboard/p0-qa.json');
const P0_ONLY_PATH = path.join(ROOT_DIR, 'public/data/dashboard/p0-only.json');
const SCHEMA_PATH = path.join(ROOT_DIR, 'supabase/schema.sql');
const MIGRATION_PATH = path.join(ROOT_DIR, 'supabase/migrations/002_functional_schema_restructure.sql');
const MIGRATION_003_PATH = path.join(ROOT_DIR, 'supabase/migrations/003_learner_profiles_progress_certificates.sql');

interface TopicEntry {
    slug: string;
    name: string;
    description: string;
    sortOrder: number;
    isActive: boolean;
    questionCount: number;
    entryCount: number;
}

interface TopicsPayload {
    version: number;
    generatedAt: string;
    totalTopics: number;
    totalQuestions: number;
    topics: TopicEntry[];
}

interface TuDienRow {
    i: number;
    v: string;
    x: string;
    d?: string;
    b?: string;
    st?: string;
}

function exactKey(raw: string): string {
    return String(raw ?? '')
        .normalize('NFC')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/[“”"'`.,;:!?()[\]{}]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function foldKey(raw: string): string {
    return exactKey(raw)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .replace(/[-'’]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function splitGlossVariants(raw: string): string[] {
    return String(raw ?? '')
        .normalize('NFC')
        .replace(/\([^)]*\)/g, ' ')
        .split(/\s*(?:\/|;|,|\bhoặc\b)\s*/i)
        .map((s) => s.trim())
        .filter(Boolean);
}

describe('Quiz Bank, Standardized Topics & Schema Integrity', () => {
    const quizRows = JSON.parse(fs.readFileSync(QUIZ_PATH, 'utf-8')) as string[][];
    const topicsPayload = JSON.parse(fs.readFileSync(TOPICS_PATH, 'utf-8')) as TopicsPayload;
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8')) as {
        chunks: Record<string, { path: string; sha256: string; count: number; bytes: number }>;
    };
    const tuDienRows = JSON.parse(fs.readFileSync(TUDIEN_PATH, 'utf-8')) as TuDienRow[];

    it('contains >= 25 standardized active topics with valid slugs and exact question counts', () => {
        expect(topicsPayload.totalTopics).toBeGreaterThanOrEqual(25);
        expect(topicsPayload.topics.length).toBe(topicsPayload.totalTopics);
        expect(topicsPayload.totalQuestions).toBe(quizRows.length);

        const slugs = new Set<string>();
        const names = new Set<string>();
        const actualCounts = new Map<string, number>();

        for (const row of quizRows) {
            const cat = row[7];
            actualCounts.set(cat, (actualCounts.get(cat) || 0) + 1);
        }

        for (const topic of topicsPayload.topics) {
            expect(topic.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
            expect(slugs.has(topic.slug)).toBe(false);
            slugs.add(topic.slug);

            expect(topic.name.trim().length).toBeGreaterThan(0);
            expect(topic.name).toBe(topic.name.normalize('NFC'));
            expect(names.has(topic.name)).toBe(false);
            names.add(topic.name);

            expect(topic.description.trim().length).toBeGreaterThan(10);
            expect(topic.isActive).toBe(true);
            expect(topic.questionCount).toBeGreaterThanOrEqual(15);
            expect(actualCounts.get(topic.name)).toBe(topic.questionCount);
        }
    });

    it('parses >= 1,500 quiz questions with 0 dropped rows, 0 duplicates, 0 NFC/caron defects, and fixed legacy bugs', () => {
        expect(quizRows.length).toBeGreaterThanOrEqual(1500);

        const parsed = parseQuizRows(quizRows);
        expect(parsed.length).toBe(quizRows.length);

        const validTopicNames = new Set(topicsPayload.topics.map((t) => t.name));
        const seenIds = new Set<string>();
        const seenQuestions = new Set<string>();
        const typeCounts = new Map<string, number>();
        const answerCounts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };

        for (const row of quizRows) {
            const [id, q, a, b, c, d, ans, cat, qType] = row;
            expect(id.trim().length).toBeGreaterThan(0);
            expect(seenIds.has(id)).toBe(false);
            seenIds.add(id);

            expect(q.trim().length).toBeGreaterThan(5);
            expect(q).not.toMatch(/trong danh sách/i);
            expect(q).not.toContain('Xê Đăng');

            const qNormKey = exactKey(q);
            expect(seenQuestions.has(qNormKey), `Duplicate question: ${q}`).toBe(false);
            seenQuestions.add(qNormKey);

            const opts = [a, b, c, d];
            for (const cell of [q, ...opts, cat]) {
                expect(cell.trim().length).toBeGreaterThan(0);
                expect(cell, `Non-NFC string: ${cell}`).toBe(cell.normalize('NFC'));
                expect(cell, `Caron character found in: ${cell}`).not.toMatch(/[ǎǍěĚǐǏǒǑǔǓ]/);
            }

            const lowerOpts = new Set(opts.map((o) => o.trim().toLowerCase()));
            expect(lowerOpts.size, `Duplicate options in #${id}: ${opts.join(' | ')}`).toBe(4);

            expect(['A', 'B', 'C', 'D']).toContain(ans);
            answerCounts[ans] = (answerCounts[ans] || 0) + 1;

            expect(validTopicNames.has(cat), `Unknown category "${cat}" in #${id}`).toBe(true);
            typeCounts.set(qType, (typeCounts.get(qType) || 0) + 1);
        }

        // Verify legacy Q2/Q3 have no Kon Tum cross-dialect weekday collisions, and Q8 vs Q9 is permanently fixed
        const q2 = quizRows.find((r) => r[0] === '2');
        const q3 = quizRows.find((r) => r[0] === '3');
        const q8 = quizRows.find((r) => r[0] === '8');
        const q9 = quizRows.find((r) => r[0] === '9');
        expect(q2).toBeDefined();
        expect(q3).toBeDefined();
        expect(q8).toBeDefined();
        expect(q9).toBeDefined();
        expect([q2![2], q2![3], q2![4], q2![5]].map(foldKey)).not.toContain('hai pea');
        expect([q3![2], q3![3], q3![4], q3![5]].map(foldKey)).not.toContain('hai pai');
        const q8Ans = q8![2 + ['A', 'B', 'C', 'D'].indexOf(q8![6])];
        const q9Ans = q9![2 + ['A', 'B', 'C', 'D'].indexOf(q9![6])];
        expect(foldKey(q8Ans)).toBe('hai ko');
        expect(foldKey(q9Ans)).toBe('hai hnah');

        // Verify zero paper-dictionary cross-reference leaks (e.g., "xem bảng") in any option
        for (const row of quizRows) {
            for (const opt of [row[2], row[3], row[4], row[5]]) {
                expect(opt, `Cross-reference leaked in #${row[0]}: ${opt}`).not.toMatch(/^(xem|như trên|nt\.)\s/i);
            }
        }

        // Verify all 4 question types are meaningfully represented
        expect(typeCounts.get('vi_to_xd') ?? 0).toBeGreaterThanOrEqual(400);
        expect(typeCounts.get('xd_to_vi') ?? 0).toBeGreaterThanOrEqual(400);
        expect(typeCounts.get('fill_example') ?? 0).toBeGreaterThanOrEqual(200);
        expect(typeCounts.get('topic_usage') ?? 0).toBeGreaterThanOrEqual(150);

        // Verify balanced A/B/C/D answer distribution (~25% each, within ±4%)
        for (const letter of ['A', 'B', 'C', 'D']) {
            const ratio = answerCounts[letter] / quizRows.length;
            expect(ratio, `Answer ${letter} share ${(ratio * 100).toFixed(1)}%`).toBeGreaterThanOrEqual(0.21);
            expect(ratio, `Answer ${letter} share ${(ratio * 100).toFixed(1)}%`).toBeLessThanOrEqual(0.29);
        }
    });

    it('guarantees zero 2-correct-answer collisions against the full 9,203-row dictionary corpus', () => {
        const entryBySourceIndex = new Map<number, TuDienRow>();
        const vietToEthnics = new Map<string, Set<string>>();
        const ethnicToViets = new Map<string, Set<string>>();

        for (const row of tuDienRows) {
            entryBySourceIndex.set(row.i, row);
            const vList = [row.v, ...splitGlossVariants(row.v)];
            const xList = [row.x, row.d || '', row.b || '', ...splitGlossVariants(row.x)];
            for (const v of vList) {
                const vk = exactKey(v);
                if (!vk) continue;
                for (const x of xList) {
                    const xk = exactKey(x);
                    const xf = foldKey(x);
                    if (!xk) continue;
                    if (!vietToEthnics.has(vk)) vietToEthnics.set(vk, new Set());
                    vietToEthnics.get(vk)!.add(xk);
                    vietToEthnics.get(vk)!.add(xf);

                    if (!ethnicToViets.has(xk)) ethnicToViets.set(xk, new Set());
                    ethnicToViets.get(xk)!.add(vk);
                }
            }
        }

        const collisions: string[] = [];
        for (const row of quizRows) {
            const [id, , a, b, c, d, ans, , qType, , , srcIdxRaw] = row;
            const srcIdx = Number.parseInt(srcIdxRaw || '', 10);
            if (!Number.isFinite(srcIdx) || srcIdx <= 0) continue;

            const src = entryBySourceIndex.get(srcIdx);
            expect(src, `Missing source_index ${srcIdx} for quiz #${id}`).toBeDefined();
            if (!src) continue;

            const opts = [a, b, c, d];
            const ansIdx = ['A', 'B', 'C', 'D'].indexOf(ans);
            const distractors = opts.filter((_, idx) => idx !== ansIdx);

            if (qType === 'xd_to_vi') {
                const validViets = ethnicToViets.get(exactKey(src.x.split('/')[0])) || new Set<string>();
                for (const dist of distractors) {
                    if (validViets.has(exactKey(dist))) {
                        collisions.push(`#${id} (xd_to_vi): distractor "${dist}" is also a valid meaning of "${src.x}"`);
                    }
                }
            } else {
                const validEthnics = vietToEthnics.get(exactKey(src.v)) || new Set<string>();
                for (const dist of distractors) {
                    if (validEthnics.has(exactKey(dist)) || validEthnics.has(foldKey(dist))) {
                        collisions.push(`#${id} (${qType}): distractor "${dist}" is also a valid Xơ Đăng translation of "${src.v}"`);
                    }
                }
            }
        }

        expect(collisions, collisions.slice(0, 10).join('\n')).toEqual([]);
    });

    it('keeps dict-manifest.json checksums synchronized with words, phrases, quiz, and topics plus core polite entries', () => {
        const wordsPath = path.join(ROOT_DIR, 'public/data/words.json');
        const phrasesPath = path.join(ROOT_DIR, 'public/data/phrases.json');
        const overviewPath = path.join(ROOT_DIR, 'public/data/dashboard/overview.json');

        const wordsText = fs.readFileSync(wordsPath, 'utf-8');
        const phrasesText = fs.readFileSync(phrasesPath, 'utf-8');
        const wordsRows = JSON.parse(wordsText) as string[][];
        const phrasesRows = JSON.parse(phrasesText) as string[][];
        const overview = JSON.parse(fs.readFileSync(overviewPath, 'utf-8')) as {
            sheetCounts: { Tu_Dien: number };
            tuDienStatus: Array<{ count: number }>;
        };

        const wordsRaw = new TextEncoder().encode(wordsText);
        const phrasesRaw = new TextEncoder().encode(phrasesText);
        const quizRaw = new TextEncoder().encode(fs.readFileSync(QUIZ_PATH, 'utf-8'));
        const topicsRaw = new TextEncoder().encode(fs.readFileSync(TOPICS_PATH, 'utf-8'));

        expect(manifest.chunks.words.count).toBe(wordsRows.length);
        expect(manifest.chunks.words.bytes).toBe(wordsRaw.byteLength);
        expect(manifest.chunks.words.sha256).toBe(crypto.createHash('sha256').update(wordsRaw).digest('hex'));

        expect(manifest.chunks.phrases.count).toBe(phrasesRows.length);
        expect(manifest.chunks.phrases.bytes).toBe(phrasesRaw.byteLength);
        expect(manifest.chunks.phrases.sha256).toBe(crypto.createHash('sha256').update(phrasesRaw).digest('hex'));

        expect(manifest.chunks.quiz.count).toBe(quizRows.length);
        expect(manifest.chunks.quiz.bytes).toBe(quizRaw.byteLength);
        expect(manifest.chunks.quiz.sha256).toBe(crypto.createHash('sha256').update(quizRaw).digest('hex'));

        expect(manifest.chunks.topics).toBeDefined();
        expect(manifest.chunks.topics.count).toBe(topicsPayload.totalTopics);
        expect(manifest.chunks.topics.bytes).toBe(topicsRaw.byteLength);
        expect(manifest.chunks.topics.sha256).toBe(crypto.createHash('sha256').update(topicsRaw).digest('hex'));

        // Verify core polite communication terms exist in both full tudien.json and offline static packs
        const requiredCoreTerms = ['xin chào', 'xin cảm ơn', 'chào', 'cảm ơn', 'xin lỗi', 'tạm biệt'];
        const tudienVietSet = new Set(tuDienRows.map((r) => r.v.normalize('NFC').trim().toLowerCase()));
        const staticVietSet = new Set(
            [...wordsRows, ...phrasesRows].map((r) => String(r[0] || '').normalize('NFC').trim().toLowerCase())
        );
        for (const term of requiredCoreTerms) {
            expect(tudienVietSet.has(term), `Missing "${term}" in tudien.json`).toBe(true);
            expect(staticVietSet.has(term), `Missing "${term}" in static words/phrases pack`).toBe(true);
        }

        expect(overview.sheetCounts.Tu_Dien).toBe(tuDienRows.length);
        const statusSum = overview.tuDienStatus.reduce((acc, s) => acc + s.count, 0);
        expect(statusSum).toBe(tuDienRows.length);
    });

    it('splits quiz.json into 32 topic chunks (<= 28 KB each) matching 2,415 rows with 0 duplicates or missing rows', () => {
        expect(fs.existsSync(QUIZ_TOPICS_DIR)).toBe(true);
        const readdirSync = (fs as unknown as { readdirSync: (dir: string) => string[] }).readdirSync;
        const chunkFiles = readdirSync(QUIZ_TOPICS_DIR).filter((f: string) => f.endsWith('.json')).sort();
        const expectedFiles = topicsPayload.topics.map((t) => `${t.slug}.json`).sort();
        expect(chunkFiles).toEqual(expectedFiles);
        expect(chunkFiles.length).toBe(32);

        const combinedIds = new Set<string>();
        const quizRowById = new Map<string, string[]>(quizRows.map((row) => [row[0], row]));
        let totalChunkRows = 0;

        for (const topic of topicsPayload.topics) {
            const chunkPath = path.join(QUIZ_TOPICS_DIR, `${topic.slug}.json`);
            const rawText = fs.readFileSync(chunkPath, 'utf-8');
            const rawBytes = new TextEncoder().encode(rawText).byteLength;
            expect(rawBytes, `Topic chunk ${topic.slug} exceeds 28 KB (${rawBytes} bytes)`).toBeLessThanOrEqual(28 * 1024);
            expect(rawText).toBe(rawText.normalize('NFC'));
            expect(rawText).not.toMatch(/[ǎǍěĚǐǏǒǑǔǓ]/);

            const rows = JSON.parse(rawText) as string[][];
            expect(rows.length).toBe(topic.questionCount);
            expect(parseQuizRows(rows).length).toBe(rows.length);

            for (const row of rows) {
                expect(row[7]).toBe(topic.name);
                expect(combinedIds.has(row[0]), `Duplicate question ID ${row[0]} across topic chunks`).toBe(false);
                combinedIds.add(row[0]);
                expect(quizRowById.get(row[0])).toEqual(row);
            }
            totalChunkRows += rows.length;
        }

        expect(totalChunkRows).toBe(quizRows.length);
        expect(combinedIds.size).toBe(quizRows.length);
    });

    it('generates lightweight p0-only.json (~5 KB) matching 100% of p0-qa.json p0 array', () => {
        expect(fs.existsSync(P0_ONLY_PATH)).toBe(true);
        const p0OnlyRaw = fs.readFileSync(P0_ONLY_PATH, 'utf-8');
        const p0OnlyBytes = new TextEncoder().encode(p0OnlyRaw).byteLength;
        expect(p0OnlyBytes).toBeLessThan(10 * 1024);
        expect(p0OnlyRaw).toBe(p0OnlyRaw.normalize('NFC'));

        const p0Only = JSON.parse(p0OnlyRaw) as unknown[];
        const p0Qa = JSON.parse(fs.readFileSync(P0_QA_PATH, 'utf-8')) as { p0: unknown[] };
        expect(Array.isArray(p0Only)).toBe(true);
        expect(p0Only.length).toBe(p0Qa.p0.length);
        expect(p0Only).toEqual(p0Qa.p0);
    });

    it('defines all 8 functional tables in schema.sql and idempotent migration 002 without legacy table names in schema.sql', () => {
        const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf-8');
        const migrationSql = fs.readFileSync(MIGRATION_PATH, 'utf-8');

        const functionalTables = [
            'public.admin_users',
            'public.study_topics',
            'public.dictionary_entries',
            'public.quiz_questions',
            'public.practice_cards',
            'public.community_contributions',
            'public.quality_reviews',
            'public.assistant_faqs'
        ];

        for (const table of functionalTables) {
            expect(schemaSql).toContain(`create table if not exists ${table}`);
            expect(migrationSql).toContain(`create table if not exists ${table}`);
        }

        expect(schemaSql).not.toContain('public.p0_reviews');
        expect(schemaSql).not.toContain('public.kwic_decisions');
        expect(schemaSql).not.toContain('public.quiz_items');
        expect(schemaSql).not.toContain('public.game_items');
        expect(schemaSql).not.toContain('public.chat_faqs');

        expect(schemaSql).toContain('audio_path text not null default');
        expect(schemaSql).toContain('topic_id bigint references public.study_topics(id)');
        expect(schemaSql).toContain('review_notes text not null default');

        expect(schemaSql).toContain('revoke all on table');
        expect(schemaSql).toContain('public.is_audio_object_referenced');
        expect(migrationSql).toContain('revoke all on table');
        expect(migrationSql).toContain('get diagnostics v_legacy_rows = row_count');
        expect(migrationSql).toContain('public.is_audio_object_referenced');
        expect(migrationSql).toContain('on conflict (id) do nothing');
        expect(migrationSql).toContain('on conflict (source_ref) do nothing');
        expect(migrationSql).toContain('public.approve_contribution');
        expect(migrationSql).toContain('public.reject_contribution');

        // Migration 003: 5 additive learner_* tables mirrored into schema.sql with strict RLS
        const migration003Sql = fs.readFileSync(MIGRATION_003_PATH, 'utf-8');
        const learnerTables = [
            'public.learner_profiles',
            'public.learner_study_progress',
            'public.learner_quiz_attempts',
            'public.learner_certificates',
            'public.learner_game_stats'
        ];
        for (const table of learnerTables) {
            expect(migration003Sql).toContain(`create table if not exists ${table}`);
            expect(schemaSql).toContain(`create table if not exists ${table}`);
            expect(migration003Sql).toContain(`alter table ${table} enable row level security`);
            expect(schemaSql).toContain(`alter table ${table} enable row level security`);
        }
        expect(migration003Sql).toContain('revoke all on table');
        expect(migration003Sql).toContain('using (auth.uid() = user_id)');
        expect(migration003Sql).toContain('using (public.is_admin())');
        expect(migration003Sql).toContain('public.set_updated_at()');
        expect(schemaSql).toContain('public.set_updated_at()');
    });
});

describe('Quiz Service & UI Scaling for Large Topic Banks', () => {
    afterEach(() => {
        clearQuizTopicCache();
        eventBus.clear();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('filters topics accent-insensitively and normalizes session lengths', () => {
        const grouped = groupQuestionsByTopic(
            parseQuizRows([
                ['1', 'Q1', 'A', 'B', 'C', 'D', 'A', 'Gia đình'],
                ['2', 'Q2', 'A', 'B', 'C', 'D', 'B', 'Ẩm thực & Đồ uống'],
                ['3', 'Q3', 'A', 'B', 'C', 'D', 'C', 'Đồ dùng gia đình']
            ])
        );

        expect(filterTopicsByQuery(grouped, 'gia dinh').map(([name]) => name)).toEqual([
            'Gia đình',
            'Đồ dùng gia đình'
        ]);
        expect(filterTopicsByQuery(grouped, 'am thuc').map(([name]) => name)).toEqual([
            'Ẩm thực & Đồ uống'
        ]);
        expect(
            filterTopicSummariesByQuery(
                [
                    { slug: 'gia-dinh', name: 'Gia đình', questionCount: 85 },
                    { slug: 'am-thuc-do-uong', name: 'Ẩm thực & Đồ uống', questionCount: 85 }
                ],
                'am thuc'
            ).map((t) => t.slug)
        ).toEqual(['am-thuc-do-uong']);
        expect(normalizeQuizSessionLength(20, 85)).toBe(20);
        expect(normalizeQuizSessionLength(30, 12)).toBe(12);
        expect(normalizeQuizSessionLength(0, 12)).toBe(10);
    });

    it('paginates >12 topics initially, debounces search, and respects selected session size (10/20/30)', async () => {
        document.body.innerHTML = `<div id="toastContainer"></div>${quizHtml}`;

        const rows: string[][] = [];
        for (let t = 1; t <= 16; t++) {
            for (let q = 1; q <= 25; q++) {
                rows.push([
                    `${t}-${q}`,
                    `Câu ${q} chủ đề ${t}?`,
                    `A${q}`,
                    `B${q}`,
                    `C${q}`,
                    `D${q}`,
                    'B',
                    t === 16 ? 'Ẩm thực đặc sắc' : `Chủ đề ${t}`
                ]);
            }
        }
        vi.spyOn(sheetsService, 'fetchQuizData').mockResolvedValue(rows);

        await initQuiz();
        eventBus.emit('tab:change', 'quiz');
        await vi.waitFor(() => {
            expect(document.querySelectorAll('.study-quiz-topic-card').length).toBe(12);
        });

        const showMoreBtn = document.getElementById('quizTopicsShowMoreBtn') as HTMLButtonElement;
        expect(showMoreBtn).toBeTruthy();
        showMoreBtn.click();
        expect(document.querySelectorAll('.study-quiz-topic-card').length).toBe(16);

        const searchInput = document.getElementById('quizTopicSearchInput') as HTMLInputElement;
        searchInput.value = 'am thuc';
        searchInput.dispatchEvent(new Event('input'));
        // Debounced: should not synchronously tear down all 16 cards on the same tick
        expect(document.querySelectorAll('.study-quiz-topic-card').length).toBe(16);
        await vi.waitFor(() => {
            expect(document.querySelectorAll('.study-quiz-topic-card').length).toBe(1);
        });

        const sizeSelect = document.getElementById('quizSessionSizeSelect') as HTMLSelectElement;
        sizeSelect.value = '20';
        sizeSelect.dispatchEvent(new Event('change'));

        (document.querySelector('.study-quiz-topic-card') as HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(document.getElementById('studyInterface')?.style.display).toBe('block');
        });

        // Flip 7 cards (capped unlock threshold for 25-card topic)
        const flashcard = document.getElementById('flashcard')!;
        const nextCardBtn = document.getElementById('nextCardBtn')!;
        for (let i = 0; i < 7; i++) {
            flashcard.click();
            if (i < 6) nextCardBtn.click();
        }

        const startBtn = document.getElementById('startQuizBtn') as HTMLButtonElement;
        expect(startBtn.disabled).toBe(false);
        startBtn.click();

        expect(document.getElementById('currentQuestionNumber')?.textContent).toBe('1/20');
    });

    it('lazy-loads topics.json first, fetches only selected topic chunk, caches it, and loads full quiz only on Random All', async () => {
        document.body.innerHTML = `<div id="toastContainer"></div>${quizHtml}`;

        const topicRows: string[][] = Array.from({ length: 10 }, (_, idx) => [
            `gd-${idx + 1}`,
            `Câu gia đình ${idx + 1}?`,
            `Đáp án A${idx + 1}`,
            `Đáp án B${idx + 1}`,
            `Đáp án C${idx + 1}`,
            `Đáp án D${idx + 1}`,
            'A',
            'Gia đình'
        ]);

        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = String(input);
            if (url.endsWith('/topics.json')) {
                return new Response(
                    JSON.stringify({
                        version: 1,
                        totalTopics: 2,
                        totalQuestions: 20,
                        topics: [
                            { slug: 'gia-dinh', name: 'Gia đình', questionCount: 10, isActive: true },
                            { slug: 'con-vat', name: 'Con vật', questionCount: 10, isActive: true }
                        ]
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            }
            if (url.endsWith('/quiz-topics/gia-dinh.json')) {
                return new Response(JSON.stringify(topicRows), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }
            return new Response('Not Found', { status: 404 });
        });

        const fetchQuizDataSpy = vi.spyOn(sheetsService, 'fetchQuizData').mockResolvedValue(topicRows);

        await initQuiz();
        eventBus.emit('tab:change', 'quiz');
        await vi.waitFor(() => {
            expect(document.querySelectorAll('.study-quiz-topic-card').length).toBe(2);
        });

        // Opening #quiz must ONLY fetch topics.json and must NOT download the 662 KB quiz.json
        expect(fetchQuizDataSpy).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // Selecting Gia đình fetches only quiz-topics/gia-dinh.json
        (document.querySelector('[data-topic-slug="gia-dinh"]') as HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(document.getElementById('studyInterface')?.style.display).toBe('block');
        });
        expect(fetchQuizDataSpy).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(document.getElementById('totalStudyCards')?.textContent).toBe('10');

        // Returning and re-selecting Gia đình uses memory cache (no extra network call)
        document.getElementById('backToTopicsFromStudyBtn')!.click();
        (document.querySelector('[data-topic-slug="gia-dinh"]') as HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(document.getElementById('studyInterface')?.style.display).toBe('block');
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);

        // Random All lazily invokes fetchQuizData on demand
        document.getElementById('backToTopicsFromStudyBtn')!.click();
        document.getElementById('quizRandomAllBtn')!.click();
        await vi.waitFor(() => {
            expect(document.getElementById('quizInterface')?.style.display).toBe('block');
        });
        expect(fetchQuizDataSpy).toHaveBeenCalledTimes(1);
    });

    it('advances flipped flashcards without reading offsetWidth (zero forced synchronous layout)', () => {
        document.body.innerHTML = quizHtml;
        const manager = new FlashcardManager();
        manager.setCards(
            'Gia đình',
            parseQuizRows([
                ['1', 'Bố là gì?', 'Pa', 'Nôu', 'Ngoh', 'Na', 'A', 'Gia đình'],
                ['2', 'Mẹ là gì?', 'Pa', 'Nôu', 'Ngoh', 'Na', 'B', 'Gia đình']
            ])
        );

        const flashcard = document.getElementById('flashcard')!;
        const offsetWidthGetter = vi.fn(() => 320);
        Object.defineProperty(flashcard, 'offsetWidth', {
            get: offsetWidthGetter,
            configurable: true
        });

        manager.flipCard();
        expect(flashcard.classList.contains('flipped')).toBe(true);

        manager.nextCard();
        expect(flashcard.classList.contains('flipped')).toBe(false);
        expect(offsetWidthGetter).not.toHaveBeenCalled();
        expect(document.getElementById('flashcardQuestion')?.textContent).toBe('Mẹ là gì?');

        manager.dispose();
    });
});
