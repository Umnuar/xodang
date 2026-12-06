import { describe, expect, it } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import { HashRouter } from '@/router';
import {
    normalizeUnicodeNFC,
    stripDiacritics
} from '@/services/dictionary.service';
import {
    getAudioUrl,
    sanitizeFilename
} from '@/services/offline-sync.service';
import {
    evaluateQuiz,
    parseQuizRows,
    shuffleQuestionOptions
} from '@/services/quiz.service';
import { mergeSupabaseDictionaryRows } from '@/services/sheets.service';
import type { SupabaseDictionaryRow } from '@/services/supabase.service';
import {
    normalizeOrthography,
    paginateList
} from '@/features/dashboard/dashboard-data.service';
import { exportQueueAsCsv } from '@/features/dashboard/dashboard-store';

function createRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (1664525 * state + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
    return items[Math.floor(rng() * items.length)];
}

function randomString(rng: () => number, alphabet: readonly string[], maxLen: number): string {
    const len = Math.floor(rng() * (maxLen + 1));
    let out = '';
    for (let i = 0; i < len; i++) {
        out += pick(rng, alphabet);
    }
    return out;
}

describe('Bug Regression Property Tests (Seeded Deterministic Fuzz)', () => {
    it('Property 1 (NFC + Caron-to-Breve): normalizeOrthography is idempotent, NFC, and caron-free across 250 inputs', () => {
        const rng = createRng(0x101);
        const alphabet = [
            'a', 'e', 'o', 'u', 'i', ' ', '-', '\u0306', '\u0301', '\u0323',
            'ơ', 'ư', 'ê', 'ă', 'ĕ', 'ŏ', 'ĭ', 'ŭ', 'đ', 'Đ',
            'ě', 'ǒ', 'ǎ', 'ǐ', 'ǔ', 'Ě', 'Ǒ', 'Ǎ', 'Ǐ', 'Ǔ',
            'm', 'k', 't', 'r', 'p', 'h', 'n', 'g'
        ];

        for (let i = 0; i < 250; i++) {
            const raw = randomString(rng, alphabet, 40);
            const once = normalizeOrthography(raw);
            const twice = normalizeOrthography(once);

            expect(twice).toBe(once);
            expect(once).toBe(once.normalize('NFC'));
            expect(/[ěǒǎǐǔĚǑǍǏǓ]/.test(once)).toBe(false);

            const strippedNfc = stripDiacritics(raw.normalize('NFC'));
            const strippedNfd = stripDiacritics(raw.normalize('NFD'));
            expect(strippedNfc).toBe(strippedNfd);
            expect(/[\u0300-\u036fđĐ]/.test(strippedNfc)).toBe(false);
        }
    });

    it('Property 2 (SEC-11 & N2 Audio Allowlist): rejects untrusted origins/schemes/traversal and preserves trusted Supabase URLs', () => {
        const rng = createRng(0x202);
        const badSchemes = ['javascript:', 'data:audio/webm;base64,', 'file:///', 'blob:https://evil.test/', 'http://evil.test/'];
        const badHosts = ['https://evil.example/', 'https://attacker.supabase.co/storage/v1/object/public/contributions-audio/', 'https://proj.supabase.co/storage/v1/object/public/other-bucket/'];
        const originalSupabase = APP_CONFIG.SUPABASE_URL;
        const originalAudioBase = APP_CONFIG.AUDIO_BASE_URL;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://proj.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).AUDIO_BASE_URL = './audio';

        try {
            for (let i = 0; i < 150; i++) {
                const badPrefix = i % 2 === 0 ? pick(rng, badSchemes) : pick(rng, badHosts);
                const payload = `${badPrefix}clip_${i}.webm`;
                expect(getAudioUrl(payload)).toBe('');

                const traversal = `https://proj.supabase.co/storage/v1/object/public/contributions-audio/%2f..%5csecret_${i}.webm`;
                expect(getAudioUrl(traversal)).toBe('');

                const trusted = `https://proj.supabase.co/storage/v1/object/public/contributions-audio/uploads/2026-12-06/c_${i}.webm?v=${i}`;
                expect(getAudioUrl(trusted)).toBe(trusted);

                const driveId = `drive_${i}_id`;
                expect(getAudioUrl(driveId)).toBe(`./audio/${driveId}.webm`);
            }
        } finally {
            (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = originalSupabase;
            (APP_CONFIG as unknown as Record<string, string>).AUDIO_BASE_URL = originalAudioBase;
        }
    });

    it('Property 3 (Filename & SEC-18 CSV Formula Neutralization): outputs safe ASCII filenames and neutralizes all spreadsheet formulas', () => {
        const rng = createRng(0x303);
        const chars = ['a', 'Z', '0', '9', '/', '\\', '.', ' ', '\t', '\r', '\n', 'đ', 'Đ', 'ơ̆', 'ê̆', '=', '+', '-', '@', '"', ','];
        const triggers = ['=', '+', '-', '@', '\t', '\r'];

        for (let i = 0; i < 200; i++) {
            const rawName = randomString(rng, chars, 60);
            const clean = sanitizeFilename(rawName);
            expect(clean).toMatch(/^[a-z0-9_]*$/);
            expect(clean.length).toBeLessThanOrEqual(30);
        }

        for (let i = 0; i < 60; i++) {
            const trigger = pick(rng, triggers);
            const prefixSpaces = ' '.repeat(i % 3);
            const payload = `${prefixSpaces}${trigger}CMD("calc")_${i}`;
            const { csv } = exportQueueAsCsv([
                {
                    id: `q-${i}`,
                    sheet: 'Tu_Dien',
                    sheetLabel: 'Từ điển',
                    rowId: String(i),
                    fieldKey: 'viet',
                    fieldLabel: 'Tiếng Việt',
                    oldVal: 'old',
                    newVal: payload,
                    note: payload,
                    ts: '2026-12-06T00:00:00Z'
                }
            ]);
            const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/);
            expect(lines.length).toBeGreaterThanOrEqual(2);
            expect(lines[1]).toContain(`"'${payload.replace(/"/g, '""')}"`);
        }
    });

    it('Property 4 (CDX-02 Quiz Sparse Options & Evaluation Bounds): preserves keyed option text across parse, shuffle, and scoring', () => {
        const rng = createRng(0x404);
        const answerKeys = ['A', 'B', 'C', 'D', '1', '2', '3', '4', 'a', 'b', 'c', 'd', '', 'E', '0'];

        for (let i = 0; i < 250; i++) {
            const slots = [0, 1, 2, 3].map((slot) => (rng() < 0.35 ? '' : `Opt_${i}_${slot}`));
            const key = pick(rng, answerKeys);
            const parsed = parseQuizRows([[String(i + 1), `Question ${i}?`, slots[0], slots[1], slots[2], slots[3], key, 'Chủ đề']]);

            const normalizedKey = key.trim().toUpperCase();
            const expectedSlot = /^[A-D]$/.test(normalizedKey)
                ? normalizedKey.charCodeAt(0) - 65
                : /^[1-4]$/.test(normalizedKey)
                    ? Number.parseInt(normalizedKey, 10) - 1
                    : null;
            const nonEmptyCount = slots.filter(Boolean).length;
            const shouldAccept = expectedSlot !== null && nonEmptyCount >= 2 && Boolean(slots[expectedSlot]);

            expect(parsed.length).toBe(shouldAccept ? 1 : 0);
            if (shouldAccept) {
                const q = parsed[0];
                expect(q.correctAnswer).toBeGreaterThanOrEqual(1);
                expect(q.correctAnswer).toBeLessThanOrEqual(q.options.length);
                expect(q.options[q.correctAnswer - 1]).toBe(slots[expectedSlot!]);

                const shuffled = shuffleQuestionOptions(q);
                expect([...shuffled.options].sort()).toEqual([...q.options].sort());
                expect(shuffled.options[shuffled.correctAnswer - 1]).toBe(slots[expectedSlot!]);

                const userPick = rng() < 0.25 ? null : Math.floor(rng() * q.options.length) + 1;
                const summary = evaluateQuiz([q], [userPick]);
                expect(summary.total).toBe(1);
                expect(summary.score).toBe(userPick === q.correctAnswer ? 1 : 0);
                expect(summary.percentage).toBeGreaterThanOrEqual(0);
                expect(summary.percentage).toBeLessThanOrEqual(100);
            }
        }
    });

    it('Property 5 (Pagination Completeness & Clamping): partitions any array cleanly with zero duplicates or drops', () => {
        const rng = createRng(0x505);

        for (let trial = 0; trial < 120; trial++) {
            const len = Math.floor(rng() * 120);
            const pageSize = Math.floor(rng() * 25) + 1;
            const items = Array.from({ length: len }, (_, idx) => idx);

            const first = paginateList(items, 1, pageSize);
            const reconstructed: number[] = [];
            for (let p = 1; p <= first.totalPages; p++) {
                const slice = paginateList(items, p, pageSize);
                expect(slice.page).toBe(p);
                expect(slice.items.length).toBeLessThanOrEqual(pageSize);
                reconstructed.push(...slice.items);
            }
            expect(reconstructed).toEqual(items);

            for (const wildPage of [-50, 0, first.totalPages + 99, Number.NaN, Number.POSITIVE_INFINITY]) {
                const clamped = paginateList(items, wildPage, pageSize);
                expect(clamped.page).toBeGreaterThanOrEqual(1);
                expect(clamped.page).toBeLessThanOrEqual(clamped.totalPages);
            }
        }
    });

    it('Property 6 (Supabase Merge & Hidden-Row Filtering): never leaks is_hidden rows and preserves NFC entries', () => {
        const rng = createRng(0x606);

        for (let trial = 0; trial < 80; trial++) {
            const baseCount = Math.floor(rng() * 20) + 1;
            const base = Array.from({ length: baseCount }, (_, idx) => ({
                viet: `Từ_${trial}_${idx}`,
                ethnic: `Kơ_${trial}_${idx}`
            }));

            const sbCount = Math.floor(rng() * 25);
            const sbRows: SupabaseDictionaryRow[] = Array.from({ length: sbCount }, (_, idx) => {
                const isOverride = idx < baseCount && rng() < 0.5;
                return {
                    id: idx + 1,
                    source_index: isOverride ? idx + 1 : null,
                    viet: isOverride ? base[idx].viet : `Mới_${trial}_${idx}`,
                    ethnic: isOverride ? base[idx].ethnic : `Hơ_${trial}_${idx}`,
                    entry_kind: 'word',
                    pronunciation: '',
                    audio_url: '',
                    example_viet: '',
                    example_ethnic: '',
                    topic: '',
                    dak_to_variant: '',
                    vov4_variant: '',
                    status: 'DA_XAC_THUC_DA_NGUON',
                    is_hidden: rng() < 0.35
                };
            });

            const hiddenKeys = new Set(
                sbRows
                    .filter((r) => r.is_hidden)
                    .map((r) => `${normalizeUnicodeNFC(r.viet).toLowerCase()}||${normalizeUnicodeNFC(r.ethnic).toLowerCase()}`)
            );

            const merged = mergeSupabaseDictionaryRows(base, sbRows);
            for (const entry of merged) {
                const key = `${normalizeUnicodeNFC(entry.viet).toLowerCase()}||${normalizeUnicodeNFC(entry.ethnic).toLowerCase()}`;
                expect(hiddenKeys.has(key)).toBe(false);
                expect(entry.viet).toBe(entry.viet.normalize('NFC'));
                expect(entry.ethnic).toBe(entry.ethnic.normalize('NFC'));
            }
        }
    });

    it('Property 7 (Router Allowlist & Alias Safety): never resolves outside allowlist on adversarial hashes', () => {
        const rng = createRng(0x707);
        const allowlist = ['home', 'contribute', 'quiz', 'game', 'dashboard'];
        const router = new HashRouter(allowlist, 'home', { admin: 'dashboard' });
        const observed: string[] = [];
        router.init((route) => {
            observed.push(route);
        });

        const adversarial = [
            '#admin', '#/ADMIN?tab=1', '#dashboard?x=<script>', '#javascript:alert(1)',
            '#../../etc/passwd', '#%3Cimg%3E', '', '###', '#HOME', '#quiz?topic=1'
        ];
        for (let i = 0; i < 60; i++) {
            const candidate = i < adversarial.length ? adversarial[i] : `#rand_${Math.floor(rng() * 1000)}`;
            router.navigate(candidate);
        }

        for (const r of observed) {
            expect(allowlist).toContain(r);
        }
        router.navigate('#admin');
        expect(observed[observed.length - 1]).toBe('dashboard');
    });
});
