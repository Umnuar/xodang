import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { eventBus } from '@/utils/event-bus';
import {
    getRawStorageItem,
    getStorageItem,
    loadStudyProgress,
    saveStudyProgress,
    setRawStorageItem,
    setStorageItem
} from './storage.service';
import {
    isMissingTableResponse,
    isSupabaseConfigured,
    SupabaseRestError,
    supabaseRestRequest
} from './supabase.service';
import {
    getLearnerSession,
    isLearnerAuthenticated,
    refreshLearnerSessionIfNeeded
} from './learner-auth.service';
import {
    createEmptyGameStats,
    DEFAULT_AVATAR_COLOR,
    DEFAULT_LEARNER_NAME,
    mergeCertificates,
    mergeGameStats,
    mergeQuizAttempts,
    mergeStudyProgressMaps,
    normalizeLegacyCertificate
} from './learner-merge';
import type {
    LearnerGameScoreEntry,
    LearnerGameStatsSnapshot,
    LearnerProfile,
    LearnerSyncMeta,
    LearnerSyncStatus,
    LegacyCertificateInput,
    LocalLearnerBackup,
    QuizAttemptRecord,
    UnifiedCertificateRecord
} from './learner-types';

export const LEARNER_SYNC_EVENT = 'learner:sync-change';
const SYNC_DEBOUNCE_MS = 2000;

interface StoredGameUser {
    name: string;
    totalScore: number;
    bestScore: number;
    level: number;
    gamesPlayed: number;
    gamesCompleted?: number;
    lastPlayed: number;
    gameScores?: Record<string, LearnerGameScoreEntry[]>;
    highestLevels?: Record<string, number>;
}

interface RemoteProfileRow {
    user_id: string;
    email?: string;
    display_name?: string;
    avatar_color?: string;
    last_synced_at?: string | null;
    updated_at?: string;
}

interface RemoteStudyProgressRow {
    user_id: string;
    topic_slug: string;
    topic_name?: string;
    learned_card_ids?: unknown;
    total_cards?: number;
}

interface RemoteQuizAttemptRow {
    id: string;
    user_id: string;
    topic_slug?: string;
    topic_name?: string;
    score: number;
    total: number;
    percent: number;
    duration_seconds?: number;
    completed_at?: string;
}

interface RemoteCertificateRow {
    id: string;
    user_id: string;
    cert_code: string;
    source_type: 'game' | 'quiz';
    title: string;
    student_name: string;
    score: number;
    level: number;
    metadata?: Record<string, string | number>;
    issued_date: string;
    issued_at?: string;
}

interface RemoteGameStatsRow {
    user_id: string;
    total_score?: number;
    best_score?: number;
    level?: number;
    games_played?: number;
    games_completed?: number;
    highest_levels?: Record<string, number>;
    recent_scores?: Record<string, LearnerGameScoreEntry[]>;
    updated_at?: string;
}

let syncDebounceTimerId: ReturnType<typeof setTimeout> | null = null;
let inFlightSyncPromise: Promise<{ status: LearnerSyncStatus; detail: string }> | null = null;

function toTopicSlug(topicName: string): string {
    const slug = (topicName || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 120);
    return slug || 'khac';
}

function parseIsoMs(raw: string | null | undefined, fallback: number = 0): number {
    if (!raw) return fallback;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : fallback;
}

function readStudyProgressRecord(): Record<string, string[]> {
    const map = loadStudyProgress();
    const record: Record<string, string[]> = {};
    map.forEach((cards, topic) => {
        if (cards.size > 0) {
            record[topic] = Array.from(cards);
        }
    });
    return record;
}

function writeStudyProgressRecord(record: Record<string, string[]>): void {
    const nextMap = new Map<string, Set<string>>();
    for (const [topic, cards] of Object.entries(record)) {
        if (Array.isArray(cards) && cards.length > 0) {
            nextMap.set(topic, new Set(cards.map(String)));
        }
    }
    saveStudyProgress(nextMap);
}

function readLocalGameStats(displayName: string): LearnerGameStatsSnapshot {
    const users = getStorageItem<Record<string, StoredGameUser>>(STORAGE_KEYS.GAME_USERS, {});
    const currentName = getRawStorageItem(STORAGE_KEYS.GAME_CURRENT_USER) || displayName;
    const target = users[currentName] || users[displayName] || Object.values(users)[0];
    if (!target) return createEmptyGameStats();
    return {
        totalScore: Math.max(0, Math.floor(target.totalScore || 0)),
        bestScore: Math.max(0, Math.floor(target.bestScore || 0)),
        level: Math.max(1, Math.floor(target.level || 1)),
        gamesPlayed: Math.max(0, Math.floor(target.gamesPlayed || 0)),
        gamesCompleted: Math.max(0, Math.floor(target.gamesCompleted || 0)),
        highestLevels: target.highestLevels || {},
        recentScores: target.gameScores || {},
        updatedAt: Number.isFinite(target.lastPlayed) ? Math.floor(target.lastPlayed) : 0
    };
}

function writeLocalGameStats(displayName: string, stats: LearnerGameStatsSnapshot): void {
    const users = getStorageItem<Record<string, StoredGameUser>>(STORAGE_KEYS.GAME_USERS, {});
    const nameKey = displayName || getRawStorageItem(STORAGE_KEYS.GAME_CURRENT_USER) || DEFAULT_LEARNER_NAME;
    users[nameKey] = {
        name: nameKey,
        totalScore: stats.totalScore,
        bestScore: stats.bestScore,
        level: stats.level,
        gamesPlayed: stats.gamesPlayed,
        gamesCompleted: stats.gamesCompleted,
        lastPlayed: stats.updatedAt || Date.now(),
        highestLevels: stats.highestLevels,
        gameScores: stats.recentScores
    };
    setStorageItem(STORAGE_KEYS.GAME_USERS, users);
}

function writeUnifiedCertificates(certs: UnifiedCertificateRecord[]): void {
    // Preserve legacy `gameTitle` field alongside modern `title`/`sourceType`/`certCode`
    const compatible = certs.map((cert) => ({
        ...cert,
        gameTitle: cert.title,
        ...(typeof cert.metadata?.totalQuestions === 'number' ? { totalQuestions: cert.metadata.totalQuestions } : {}),
        ...(typeof cert.metadata?.percent === 'number' ? { percent: cert.metadata.percent } : {})
    }));
    setStorageItem(STORAGE_KEYS.GAME_CERTIFICATES, compatible);
}

function saveSyncMeta(meta: LearnerSyncMeta): void {
    setStorageItem(STORAGE_KEYS.LEARNER_SYNC_META, meta);
    eventBus.emit(LEARNER_SYNC_EVENT, meta);
}

export function getLearnerSyncMeta(): LearnerSyncMeta {
    return getStorageItem<LearnerSyncMeta>(STORAGE_KEYS.LEARNER_SYNC_META, {
        status: isLearnerAuthenticated() ? 'local_only' : 'local_only',
        lastSyncedAt: null,
        lastError: ''
    });
}

export function getLocalLearnerProfile(): LearnerProfile {
    const session = getLearnerSession();
    const stored = getStorageItem<Partial<LearnerProfile> | null>(STORAGE_KEYS.LEARNER_PROFILE, null);
    const gameUser = (getRawStorageItem(STORAGE_KEYS.GAME_CURRENT_USER) || '').normalize('NFC').trim();
    const storedName = typeof stored?.displayName === 'string' ? stored.displayName.normalize('NFC').trim() : '';
    const displayName = storedName || gameUser || DEFAULT_LEARNER_NAME;

    return {
        userId: session?.userId ?? (typeof stored?.userId === 'string' ? stored.userId : null),
        email: session?.email ?? (typeof stored?.email === 'string' ? stored.email : ''),
        displayName,
        avatarColor: typeof stored?.avatarColor === 'string' && stored.avatarColor.trim()
            ? stored.avatarColor.trim()
            : DEFAULT_AVATAR_COLOR,
        updatedAt: typeof stored?.updatedAt === 'number' && Number.isFinite(stored.updatedAt) ? stored.updatedAt : 0
    };
}

export function updateLocalLearnerDisplayName(displayName: string): LearnerProfile {
    const cleanName = (displayName || '').normalize('NFC').trim().slice(0, 120) || DEFAULT_LEARNER_NAME;
    const current = getLocalLearnerProfile();
    const updated: LearnerProfile = {
        ...current,
        displayName: cleanName,
        updatedAt: Date.now()
    };
    setStorageItem(STORAGE_KEYS.LEARNER_PROFILE, updated);
    setRawStorageItem(STORAGE_KEYS.GAME_CURRENT_USER, cleanName);
    scheduleLearnerCloudSync('profile');
    return updated;
}

export function getSavedQuizAttempts(): QuizAttemptRecord[] {
    const raw = getStorageItem<QuizAttemptRecord[]>(STORAGE_KEYS.LEARNER_QUIZ_ATTEMPTS, []);
    if (!Array.isArray(raw)) return [];
    return mergeQuizAttempts(raw, []);
}

export function recordQuizAttempt(
    attempt: Omit<QuizAttemptRecord, 'id' | 'percent' | 'completedAt'>
): QuizAttemptRecord {
    const completedAt = Date.now();
    const safeTotal = Math.max(1, Math.floor(attempt.total || 1));
    const safeScore = Math.max(0, Math.min(Math.floor(attempt.score || 0), safeTotal));
    const percent = Math.round((safeScore / safeTotal) * 100);
    const rand = Math.random().toString(36).slice(2, 7);
    const created: QuizAttemptRecord = {
        id: `qa_${completedAt}_${rand}`,
        topicSlug: (attempt.topicSlug || toTopicSlug(attempt.topicName)).trim(),
        topicName: (attempt.topicName || 'Tổng hợp').normalize('NFC').trim(),
        score: safeScore,
        total: safeTotal,
        percent,
        durationSeconds: Math.max(0, Math.floor(attempt.durationSeconds || 0)),
        completedAt
    };

    const existing = getSavedQuizAttempts();
    const next = mergeQuizAttempts([created], existing);
    setStorageItem(STORAGE_KEYS.LEARNER_QUIZ_ATTEMPTS, next);
    scheduleLearnerCloudSync('quiz');
    return created;
}

export function getUnifiedCertificates(): UnifiedCertificateRecord[] {
    const raw = getStorageItem<LegacyCertificateInput[]>(STORAGE_KEYS.GAME_CERTIFICATES, []);
    if (!Array.isArray(raw)) return [];
    return mergeCertificates(raw.map(normalizeLegacyCertificate), []);
}

export function cancelScheduledLearnerCloudSync(): void {
    if (syncDebounceTimerId !== null) {
        clearTimeout(syncDebounceTimerId);
        syncDebounceTimerId = null;
    }
}

export function scheduleLearnerCloudSync(_reason?: string): void {
    if (!isLearnerAuthenticated() || !isSupabaseConfigured()) {
        return;
    }
    cancelScheduledLearnerCloudSync();
    syncDebounceTimerId = setTimeout(() => {
        syncDebounceTimerId = null;
        void syncLearnerDataNow();
    }, SYNC_DEBOUNCE_MS);
}

function isLearnerSchemaMissingError(err: unknown): boolean {
    return err instanceof SupabaseRestError && isMissingTableResponse(err.status, err.rawBody, 'learner_');
}

export async function syncLearnerDataNow(): Promise<{ status: LearnerSyncStatus; detail: string }> {
    if (inFlightSyncPromise) {
        return inFlightSyncPromise;
    }

    const run = async (): Promise<{ status: LearnerSyncStatus; detail: string }> => {
        if (!isSupabaseConfigured()) {
            const detail = 'Đang dùng chế độ lưu cục bộ (chưa cấu hình máy chủ trực tuyến).';
            saveSyncMeta({ status: 'local_only', lastSyncedAt: getLearnerSyncMeta().lastSyncedAt, lastError: '' });
            return { status: 'local_only', detail };
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            const detail = 'Thiết bị đang ngoại tuyến; dữ liệu đã được lưu an toàn trên máy.';
            saveSyncMeta({ status: 'offline', lastSyncedAt: getLearnerSyncMeta().lastSyncedAt, lastError: '' });
            return { status: 'offline', detail };
        }

        const session = await refreshLearnerSessionIfNeeded();
        if (!session) {
            const detail = 'Chưa đăng nhập tài khoản học viên; dữ liệu đang lưu trên thiết bị.';
            saveSyncMeta({ status: 'local_only', lastSyncedAt: null, lastError: '' });
            return { status: 'local_only', detail };
        }

        saveSyncMeta({ status: 'syncing', lastSyncedAt: getLearnerSyncMeta().lastSyncedAt, lastError: '' });

        const uid = encodeURIComponent(session.userId);
        const token = session.accessToken;

        try {
            // 1. PULL remote rows across all 5 learner tables
            const [remoteProfiles, remoteProgressRows, remoteAttemptRows, remoteCertRows, remoteGameRows] =
                await Promise.all([
                    supabaseRestRequest<RemoteProfileRow[]>(`learner_profiles?user_id=eq.${uid}&limit=1`, { bearerToken: token }),
                    supabaseRestRequest<RemoteStudyProgressRow[]>(`learner_study_progress?user_id=eq.${uid}`, { bearerToken: token }),
                    supabaseRestRequest<RemoteQuizAttemptRow[]>(`learner_quiz_attempts?user_id=eq.${uid}&order=completed_at.desc&limit=100`, { bearerToken: token }),
                    supabaseRestRequest<RemoteCertificateRow[]>(`learner_certificates?user_id=eq.${uid}&order=issued_at.desc`, { bearerToken: token }),
                    supabaseRestRequest<RemoteGameStatsRow[]>(`learner_game_stats?user_id=eq.${uid}&limit=1`, { bearerToken: token })
                ]);

            // 2. MERGE local + remote deterministically
            const localProfile = getLocalLearnerProfile();
            const remoteProfile = Array.isArray(remoteProfiles) ? remoteProfiles[0] : undefined;
            const remoteProfileUpdated = parseIsoMs(remoteProfile?.updated_at, 0);
            const remoteName = (remoteProfile?.display_name || '').normalize('NFC').trim();
            const mergedDisplayName =
                localProfile.displayName !== DEFAULT_LEARNER_NAME && localProfile.updatedAt >= remoteProfileUpdated
                    ? localProfile.displayName
                    : remoteName || localProfile.displayName;
            const mergedProfile: LearnerProfile = {
                userId: session.userId,
                email: session.email,
                displayName: mergedDisplayName,
                avatarColor: (remoteProfile?.avatar_color || localProfile.avatarColor || DEFAULT_AVATAR_COLOR).trim(),
                updatedAt: Math.max(localProfile.updatedAt, remoteProfileUpdated, Date.now())
            };
            setStorageItem(STORAGE_KEYS.LEARNER_PROFILE, mergedProfile);
            setRawStorageItem(STORAGE_KEYS.GAME_CURRENT_USER, mergedProfile.displayName);

            const localProgress = readStudyProgressRecord();
            const remoteProgress: Record<string, string[]> = {};
            for (const row of remoteProgressRows || []) {
                const topicKey = (row.topic_name || row.topic_slug || '').normalize('NFC').trim();
                if (topicKey && Array.isArray(row.learned_card_ids)) {
                    remoteProgress[topicKey] = row.learned_card_ids.map(String);
                }
            }
            const mergedProgress = mergeStudyProgressMaps(localProgress, remoteProgress);
            writeStudyProgressRecord(mergedProgress);

            const localAttempts = getSavedQuizAttempts();
            const remoteAttempts: QuizAttemptRecord[] = (remoteAttemptRows || []).map((row) => ({
                id: row.id,
                topicSlug: row.topic_slug || toTopicSlug(row.topic_name || ''),
                topicName: (row.topic_name || row.topic_slug || 'Tổng hợp').normalize('NFC').trim(),
                score: row.score,
                total: row.total,
                percent: row.percent,
                durationSeconds: row.duration_seconds || 0,
                completedAt: parseIsoMs(row.completed_at, Date.now())
            }));
            const mergedAttempts = mergeQuizAttempts(localAttempts, remoteAttempts);
            setStorageItem(STORAGE_KEYS.LEARNER_QUIZ_ATTEMPTS, mergedAttempts);

            const localCerts = getUnifiedCertificates();
            const remoteCerts: UnifiedCertificateRecord[] = (remoteCertRows || []).map((row) => ({
                id: row.id,
                certCode: row.cert_code,
                sourceType: row.source_type === 'quiz' ? 'quiz' : 'game',
                title: (row.title || '').normalize('NFC').trim(),
                studentName: (row.student_name || mergedProfile.displayName).normalize('NFC').trim(),
                score: row.score,
                level: row.level,
                date: row.issued_date || '',
                timestamp: parseIsoMs(row.issued_at, Date.now()),
                ...(row.metadata && Object.keys(row.metadata).length > 0 ? { metadata: row.metadata } : {})
            }));
            const mergedCerts = mergeCertificates(localCerts, remoteCerts);
            writeUnifiedCertificates(mergedCerts);

            const localGame = readLocalGameStats(mergedProfile.displayName);
            const remoteGameRow = Array.isArray(remoteGameRows) ? remoteGameRows[0] : undefined;
            const remoteGame: LearnerGameStatsSnapshot = remoteGameRow
                ? {
                    totalScore: remoteGameRow.total_score || 0,
                    bestScore: remoteGameRow.best_score || 0,
                    level: remoteGameRow.level || 1,
                    gamesPlayed: remoteGameRow.games_played || 0,
                    gamesCompleted: remoteGameRow.games_completed || 0,
                    highestLevels: remoteGameRow.highest_levels || {},
                    recentScores: remoteGameRow.recent_scores || {},
                    updatedAt: parseIsoMs(remoteGameRow.updated_at, 0)
                }
                : createEmptyGameStats();
            const mergedGame = mergeGameStats(localGame, remoteGame);
            if (mergedGame.gamesPlayed > 0 || mergedGame.totalScore > 0 || Object.keys(mergedGame.highestLevels).length > 0) {
                writeLocalGameStats(mergedProfile.displayName, mergedGame);
            }

            // 3. PUSH merged records back to Supabase (idempotent upsert)
            const nowIso = new Date().toISOString();
            const upsertHeaders = { Prefer: 'resolution=merge-duplicates,return=minimal' };

            const pushOps: Array<Promise<unknown>> = [
                supabaseRestRequest<void>('learner_profiles?on_conflict=user_id', {
                    method: 'POST',
                    bearerToken: token,
                    headers: upsertHeaders,
                    body: {
                        user_id: session.userId,
                        email: session.email,
                        display_name: mergedProfile.displayName,
                        avatar_color: mergedProfile.avatarColor,
                        last_synced_at: nowIso
                    }
                }),
                supabaseRestRequest<void>('learner_game_stats?on_conflict=user_id', {
                    method: 'POST',
                    bearerToken: token,
                    headers: upsertHeaders,
                    body: {
                        user_id: session.userId,
                        total_score: mergedGame.totalScore,
                        best_score: mergedGame.bestScore,
                        level: mergedGame.level,
                        games_played: mergedGame.gamesPlayed,
                        games_completed: mergedGame.gamesCompleted,
                        highest_levels: mergedGame.highestLevels,
                        recent_scores: mergedGame.recentScores
                    }
                })
            ];

            const progressPayload = Object.entries(mergedProgress).map(([topicName, ids]) => ({
                user_id: session.userId,
                topic_slug: toTopicSlug(topicName),
                topic_name: topicName,
                learned_card_ids: ids,
                total_cards: ids.length
            }));
            if (progressPayload.length > 0) {
                pushOps.push(
                    supabaseRestRequest<void>('learner_study_progress?on_conflict=user_id,topic_slug', {
                        method: 'POST',
                        bearerToken: token,
                        headers: upsertHeaders,
                        body: progressPayload
                    })
                );
            }

            if (mergedAttempts.length > 0) {
                pushOps.push(
                    supabaseRestRequest<void>('learner_quiz_attempts?on_conflict=id', {
                        method: 'POST',
                        bearerToken: token,
                        headers: upsertHeaders,
                        body: mergedAttempts.map((a) => ({
                            id: a.id,
                            user_id: session.userId,
                            topic_slug: a.topicSlug || toTopicSlug(a.topicName),
                            topic_name: a.topicName,
                            score: a.score,
                            total: a.total,
                            percent: a.percent,
                            duration_seconds: a.durationSeconds,
                            completed_at: new Date(a.completedAt).toISOString()
                        }))
                    })
                );
            }

            if (mergedCerts.length > 0) {
                pushOps.push(
                    supabaseRestRequest<void>('learner_certificates?on_conflict=id', {
                        method: 'POST',
                        bearerToken: token,
                        headers: upsertHeaders,
                        body: mergedCerts.map((c) => ({
                            id: c.id,
                            user_id: session.userId,
                            cert_code: c.certCode,
                            source_type: c.sourceType,
                            title: c.title,
                            student_name: c.studentName,
                            score: c.score,
                            level: c.level,
                            metadata: c.metadata || {},
                            issued_date: c.date,
                            issued_at: new Date(c.timestamp).toISOString()
                        }))
                    })
                );
            }

            await Promise.all(pushOps);

            const syncedAt = Date.now();
            const detail = 'Đã đồng bộ dữ liệu học tập lên đám mây.';
            saveSyncMeta({ status: 'synced', lastSyncedAt: syncedAt, lastError: '' });
            return { status: 'synced', detail };
        } catch (err: unknown) {
            if (isLearnerSchemaMissingError(err)) {
                const detail = 'Hệ thống đồng bộ đám mây đang chờ kích hoạt bảng dữ liệu; tiến độ vẫn được lưu an toàn trên máy.';
                saveSyncMeta({ status: 'schema_pending', lastSyncedAt: getLearnerSyncMeta().lastSyncedAt, lastError: '' });
                return { status: 'schema_pending', detail };
            }
            const detail = err instanceof Error ? err.message : 'Không thể đồng bộ dữ liệu lúc này.';
            saveSyncMeta({ status: 'error', lastSyncedAt: getLearnerSyncMeta().lastSyncedAt, lastError: detail });
            return { status: 'error', detail };
        }
    };

    inFlightSyncPromise = run();
    return inFlightSyncPromise.finally(() => {
        inFlightSyncPromise = null;
    });
}

export function exportLearnerBackupJson(): string {
    const profile = getLocalLearnerProfile();
    const backup: LocalLearnerBackup = {
        version: 1,
        exportedAt: new Date().toISOString(),
        profile,
        studyProgress: readStudyProgressRecord(),
        quizAttempts: getSavedQuizAttempts(),
        certificates: getUnifiedCertificates(),
        gameStats: readLocalGameStats(profile.displayName)
    };
    return JSON.stringify(backup, null, 2);
}

export function importLearnerBackupJson(
    rawJson: string
): { mergedTopics: number; mergedAttempts: number; mergedCerts: number } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(rawJson);
    } catch {
        throw new Error('Tệp sao lưu không phải định dạng JSON hợp lệ.');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Cấu trúc tệp sao lưu học tập không hợp lệ.');
    }

    const candidate = parsed as Partial<LocalLearnerBackup>;
    if (candidate.version !== 1) {
        throw new Error('Phiên bản tệp sao lưu không được hỗ trợ (cần version = 1).');
    }
    if (
        !candidate.studyProgress ||
        typeof candidate.studyProgress !== 'object' ||
        Array.isArray(candidate.studyProgress)
    ) {
        throw new Error('Tệp sao lưu thiếu hoặc sai định dạng tiến độ Flashcard (studyProgress).');
    }
    for (const val of Object.values(candidate.studyProgress)) {
        if (!Array.isArray(val)) {
            throw new Error('Dữ liệu tiến độ chủ đề trong tệp sao lưu không hợp lệ.');
        }
    }
    if (!Array.isArray(candidate.quizAttempts) || !Array.isArray(candidate.certificates)) {
        throw new Error('Tệp sao lưu thiếu danh sách lịch sử trắc nghiệm hoặc chứng nhận.');
    }

    const localProfile = getLocalLearnerProfile();
    const importedName =
        candidate.profile && typeof candidate.profile.displayName === 'string'
            ? candidate.profile.displayName.normalize('NFC').trim().slice(0, 120)
            : '';
    if (localProfile.displayName === DEFAULT_LEARNER_NAME && importedName && importedName !== DEFAULT_LEARNER_NAME) {
        updateLocalLearnerDisplayName(importedName);
    }

    const mergedProgress = mergeStudyProgressMaps(readStudyProgressRecord(), candidate.studyProgress);
    writeStudyProgressRecord(mergedProgress);

    const mergedAttempts = mergeQuizAttempts(getSavedQuizAttempts(), candidate.quizAttempts);
    setStorageItem(STORAGE_KEYS.LEARNER_QUIZ_ATTEMPTS, mergedAttempts);

    const mergedCerts = mergeCertificates(
        getUnifiedCertificates(),
        candidate.certificates.map((c) => normalizeLegacyCertificate(c))
    );
    writeUnifiedCertificates(mergedCerts);

    if (candidate.gameStats && typeof candidate.gameStats === 'object' && !Array.isArray(candidate.gameStats)) {
        const activeName = getLocalLearnerProfile().displayName;
        const mergedGame = mergeGameStats(readLocalGameStats(activeName), candidate.gameStats);
        writeLocalGameStats(activeName, mergedGame);
    }

    scheduleLearnerCloudSync('import');

    return {
        mergedTopics: Object.keys(mergedProgress).length,
        mergedAttempts: mergedAttempts.length,
        mergedCerts: mergedCerts.length
    };
}
