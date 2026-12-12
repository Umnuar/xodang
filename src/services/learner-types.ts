export type CertificateSourceType = 'game' | 'quiz';

export interface LearnerSession {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    userId: string;
    email: string;
}

export interface LearnerProfile {
    userId: string | null;
    email: string;
    displayName: string;
    avatarColor: string;
    updatedAt: number;
}

export interface QuizAttemptRecord {
    id: string;
    topicSlug: string;
    topicName: string;
    score: number;
    total: number;
    percent: number;
    durationSeconds: number;
    completedAt: number;
}

export interface UnifiedCertificateRecord {
    id: string;
    certCode: string;
    sourceType: CertificateSourceType;
    title: string;
    studentName: string;
    score: number;
    level: number;
    date: string;
    timestamp: number;
    metadata?: Record<string, string | number>;
}

export interface LegacyCertificateInput {
    id?: string;
    certCode?: string;
    sourceType?: CertificateSourceType;
    title?: string;
    gameTitle?: string;
    studentName?: string;
    score?: number;
    level?: number;
    date?: string;
    timestamp?: number;
    totalQuestions?: number;
    percent?: number;
    metadata?: Record<string, string | number>;
}

export interface LearnerGameScoreEntry {
    score: number;
    level: number;
    timestamp: number;
    completed?: boolean;
}

export interface LearnerGameStatsSnapshot {
    totalScore: number;
    bestScore: number;
    level: number;
    gamesPlayed: number;
    gamesCompleted: number;
    highestLevels: Record<string, number>;
    recentScores: Record<string, LearnerGameScoreEntry[]>;
    updatedAt: number;
}

export type LearnerSyncStatus =
    | 'local_only'
    | 'syncing'
    | 'synced'
    | 'offline'
    | 'schema_pending'
    | 'error';

export interface LearnerSyncMeta {
    status: LearnerSyncStatus;
    lastSyncedAt: number | null;
    lastError: string;
}

export interface LocalLearnerBackup {
    version: 1;
    exportedAt: string;
    profile: LearnerProfile;
    studyProgress: Record<string, string[]>;
    quizAttempts: QuizAttemptRecord[];
    certificates: UnifiedCertificateRecord[];
    gameStats: LearnerGameStatsSnapshot;
}
