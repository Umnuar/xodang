import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { APP_CONFIG } from '@/shared/constants/config';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { loadStudyProgress, saveStudyProgress, setStorageItem } from '@/services/storage.service';
import {
    cancelScheduledLearnerCloudSync,
    exportLearnerBackupJson,
    getLocalLearnerProfile,
    getSavedQuizAttempts,
    getUnifiedCertificates,
    importLearnerBackupJson,
    recordQuizAttempt,
    scheduleLearnerCloudSync,
    syncLearnerDataNow,
    updateLocalLearnerDisplayName
} from '@/services/learner-sync.service';

const mutableConfig = APP_CONFIG as unknown as { SUPABASE_URL: string; SUPABASE_ANON_KEY: string };
const ORIGINAL_SUPABASE_URL = mutableConfig.SUPABASE_URL;
const ORIGINAL_SUPABASE_ANON_KEY = mutableConfig.SUPABASE_ANON_KEY;

function createMemoryStorage(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
            store.set(k, String(v));
        },
        removeItem: (k: string) => {
            store.delete(k);
        },
        clear: () => {
            store.clear();
        },
        get length() {
            return store.size;
        },
        key: (i: number) => Array.from(store.keys())[i] ?? null
    };
}

describe('learner-sync.service (offline-first local store + cloud sync)', () => {
    beforeEach(() => {
        const localMock = createMemoryStorage();
        Object.defineProperty(window, 'localStorage', { value: localMock, configurable: true, writable: true });
        Object.defineProperty(globalThis, 'localStorage', { value: localMock, configurable: true, writable: true });
        cancelScheduledLearnerCloudSync();
        mutableConfig.SUPABASE_URL = 'https://example.supabase.co';
        mutableConfig.SUPABASE_ANON_KEY = 'anon-public-key';
    });

    afterEach(() => {
        cancelScheduledLearnerCloudSync();
        mutableConfig.SUPABASE_URL = ORIGINAL_SUPABASE_URL;
        mutableConfig.SUPABASE_ANON_KEY = ORIGINAL_SUPABASE_ANON_KEY;
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('persists guest profile, display name sync to GAME_CURRENT_USER, and quiz attempts locally without cloud session', async () => {
        const updated = updateLocalLearnerDisplayName('Y Minh');
        expect(updated.displayName).toBe('Y Minh');
        expect(localStorage.getItem(STORAGE_KEYS.GAME_CURRENT_USER)).toBe('Y Minh');
        expect(getLocalLearnerProfile().displayName).toBe('Y Minh');

        const attempt = recordQuizAttempt({
            topicSlug: 'gia-dinh',
            topicName: 'Gia đình',
            score: 9,
            total: 10,
            durationSeconds: 35
        });
        expect(attempt.percent).toBe(90);
        expect(getSavedQuizAttempts().length).toBe(1);

        const syncRes = await syncLearnerDataNow();
        expect(syncRes.status).toBe('local_only');
    });

    it('pulls remote learner tables, deterministically merges with local data, and upserts merged records back', async () => {
        // Seed authenticated learner session
        setStorageItem(STORAGE_KEYS.LEARNER_SESSION, {
            accessToken: 'learner-jwt',
            refreshToken: 'learner-ref',
            expiresAt: Math.floor(Date.now() / 1000) + 3600,
            userId: 'user-123',
            email: 'yhoa@example.com'
        });
        updateLocalLearnerDisplayName('Y Hoa');
        saveStudyProgress(new Map([['Gia đình', new Set(['1', '2'])]]));
        recordQuizAttempt({
            topicSlug: 'gia-dinh',
            topicName: 'Gia đình',
            score: 8,
            total: 10,
            durationSeconds: 42
        });
        setStorageItem(STORAGE_KEYS.GAME_CERTIFICATES, [
            {
                id: 'cert_local_1',
                gameTitle: 'Bảo Vệ Làng',
                studentName: 'Y Hoa',
                score: 120,
                level: 2,
                date: '11/12/2026',
                timestamp: 1700000000000
            }
        ]);

        const pushedTables: string[] = [];
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const url = String(input);
            const method = (init?.method || 'GET').toUpperCase();

            if (method === 'GET') {
                if (url.includes('/learner_profiles')) {
                    return new Response(
                        JSON.stringify([{ user_id: 'user-123', email: 'yhoa@example.com', display_name: 'Y Hoa', avatar_color: '#1e7e48', updated_at: '2026-12-10T00:00:00Z' }]),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    );
                }
                if (url.includes('/learner_study_progress')) {
                    return new Response(
                        JSON.stringify([{ user_id: 'user-123', topic_slug: 'gia-dinh', topic_name: 'Gia đình', learned_card_ids: ['2', '3'] }]),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    );
                }
                if (url.includes('/learner_quiz_attempts')) {
                    return new Response(
                        JSON.stringify([{ id: 'qa_remote_1', user_id: 'user-123', topic_slug: 'con-vat', topic_name: 'Con vật', score: 10, total: 10, percent: 100, duration_seconds: 25, completed_at: '2026-12-11T00:00:00Z' }]),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    );
                }
                if (url.includes('/learner_certificates')) {
                    return new Response(
                        JSON.stringify([{ id: 'cert_remote_1', user_id: 'user-123', cert_code: 'XEDANG-EDU-REM001', source_type: 'quiz', title: 'Con vật', student_name: 'Y Hoa', score: 10, level: 1, metadata: { totalQuestions: 10, percent: 100 }, issued_date: '11/12/2026', issued_at: '2026-12-11T00:00:00Z' }]),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    );
                }
                if (url.includes('/learner_game_stats')) {
                    return new Response(
                        JSON.stringify([{ user_id: 'user-123', total_score: 300, best_score: 150, level: 3, games_played: 4, games_completed: 3, highest_levels: { memory: 3 }, recent_scores: {} }]),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    );
                }
            }

            if (method === 'POST') {
                const match = /\/rest\/v1\/([a-z0-9_]+)/i.exec(url);
                if (match) pushedTables.push(match[1]);
                return new Response('', { status: 201 });
            }

            return new Response('Not Found', { status: 404 });
        });

        const result = await syncLearnerDataNow();
        expect(result.status).toBe('synced');

        // Verify local union merged cleanly without losing local or remote records
        const mergedProgress = loadStudyProgress();
        expect(Array.from(mergedProgress.get('Gia đình') || []).sort()).toEqual(['1', '2', '3']);
        expect(getSavedQuizAttempts().length).toBe(2);
        expect(getUnifiedCertificates().length).toBe(2);
        expect(new Set(pushedTables)).toEqual(
            new Set([
                'learner_profiles',
                'learner_study_progress',
                'learner_quiz_attempts',
                'learner_certificates',
                'learner_game_stats'
            ])
        );
    });

    it('degrades gracefully to schema_pending on PGRST205 missing table without losing local data', async () => {
        setStorageItem(STORAGE_KEYS.LEARNER_SESSION, {
            accessToken: 'learner-jwt',
            refreshToken: 'learner-ref',
            expiresAt: Math.floor(Date.now() / 1000) + 3600,
            userId: 'user-123',
            email: 'yhoa@example.com'
        });
        saveStudyProgress(new Map([['Màu sắc', new Set(['5'])]]));

        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(
                JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.learner_profiles' in the schema cache" }),
                { status: 404, headers: { 'Content-Type': 'application/json' } }
            )
        );

        const result = await syncLearnerDataNow();
        expect(result.status).toBe('schema_pending');
        expect(Array.from(loadStudyProgress().get('Màu sắc') || [])).toEqual(['5']);
    });

    it('debounces scheduleLearnerCloudSync over 2 seconds', async () => {
        vi.useFakeTimers();
        setStorageItem(STORAGE_KEYS.LEARNER_SESSION, {
            accessToken: 'learner-jwt',
            refreshToken: 'learner-ref',
            expiresAt: Math.floor(Date.now() / 1000) + 3600,
            userId: 'user-123',
            email: 'yhoa@example.com'
        });
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
        );

        scheduleLearnerCloudSync('a');
        scheduleLearnerCloudSync('b');
        scheduleLearnerCloudSync('c');
        expect(fetchMock).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(2100);
        expect(fetchMock).toHaveBeenCalled();
    });

    it('exports and imports JSON backup with strict validation and deterministic merge', () => {
        updateLocalLearnerDisplayName('A Hùng');
        saveStudyProgress(new Map([['Gia đình', new Set(['10'])]]));
        recordQuizAttempt({
            topicSlug: 'gia-dinh',
            topicName: 'Gia đình',
            score: 8,
            total: 10,
            durationSeconds: 30
        });
        setStorageItem(STORAGE_KEYS.GAME_CERTIFICATES, [
            {
                id: 'cert_bk_1',
                gameTitle: 'Nông Trại Số',
                studentName: 'A Hùng',
                score: 200,
                level: 3,
                date: '12/12/2026',
                timestamp: 1700000005000
            }
        ]);

        const exported = exportLearnerBackupJson();

        // Simulate fresh device with a different local card
        localStorage.clear();
        saveStudyProgress(new Map([['Gia đình', new Set(['99'])]]));

        const summary = importLearnerBackupJson(exported);
        expect(summary.mergedTopics).toBe(1);
        expect(summary.mergedAttempts).toBe(1);
        expect(summary.mergedCerts).toBe(1);
        expect(Array.from(loadStudyProgress().get('Gia đình') || []).sort()).toEqual(['10', '99']);
        expect(getLocalLearnerProfile().displayName).toBe('A Hùng');

        // Reject malformed or invalid-version payloads without corrupting existing data
        expect(() => importLearnerBackupJson('{invalid-json')).toThrow(/JSON hợp lệ/);
        expect(() => importLearnerBackupJson(JSON.stringify({ version: 99 }))).toThrow(/Phiên bản/);
        expect(() =>
            importLearnerBackupJson(JSON.stringify({ version: 1, studyProgress: 'bad', quizAttempts: [], certificates: [] }))
        ).toThrow(/studyProgress/);
        expect(Array.from(loadStudyProgress().get('Gia đình') || []).sort()).toEqual(['10', '99']);
    });
});
