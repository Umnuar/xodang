import type {
    CertificateSourceType,
    LearnerGameScoreEntry,
    LearnerGameStatsSnapshot,
    LegacyCertificateInput,
    QuizAttemptRecord,
    UnifiedCertificateRecord
} from './learner-types';

export const MAX_QUIZ_ATTEMPTS = 100;
export const MAX_GAME_SCORE_ENTRIES = 50;
export const QUIZ_CERT_MIN_QUESTIONS = 5;
export const QUIZ_CERT_MIN_PERCENT = 80;
export const DEFAULT_LEARNER_NAME = 'Người học Xơ Đăng';
export const DEFAULT_AVATAR_COLOR = '#1e7e48';

export function shouldAwardQuizCertificate(score: number, total: number): boolean {
    if (!Number.isFinite(score) || !Number.isFinite(total)) return false;
    const safeTotal = Math.floor(total);
    if (safeTotal < QUIZ_CERT_MIN_QUESTIONS) return false;
    const safeScore = Math.max(0, Math.min(Math.floor(score), safeTotal));
    return Math.round((safeScore / safeTotal) * 100) >= QUIZ_CERT_MIN_PERCENT;
}

export function formatCertificateCode(id: string): string {
    const trimmed = String(id ?? '').trim().toUpperCase();
    if (/^XEDANG-EDU-[A-Z0-9]{4,32}$/.test(trimmed)) {
        return trimmed;
    }
    const alnum = trimmed.replace(/[^A-Z0-9]/g, '');
    const suffix = (alnum.slice(-6) || '000000').padStart(6, '0');
    return `XEDANG-EDU-${suffix}`;
}

export function normalizeLegacyCertificate(raw: LegacyCertificateInput): UnifiedCertificateRecord {
    const timestamp =
        typeof raw.timestamp === 'number' && Number.isFinite(raw.timestamp) && raw.timestamp > 0
            ? Math.floor(raw.timestamp)
            : Date.now();
    const id = String(raw.id || `cert_${timestamp}`).trim() || `cert_${timestamp}`;
    const sourceType: CertificateSourceType = raw.sourceType === 'quiz' ? 'quiz' : 'game';
    const certCode = formatCertificateCode(raw.certCode || id);
    const title = String(raw.title ?? raw.gameTitle ?? '').normalize('NFC').trim();
    const studentName = String(raw.studentName ?? '').normalize('NFC').trim() || DEFAULT_LEARNER_NAME;
    const score = typeof raw.score === 'number' && Number.isFinite(raw.score) ? Math.max(0, Math.floor(raw.score)) : 0;
    const level = typeof raw.level === 'number' && Number.isFinite(raw.level) ? Math.max(0, Math.floor(raw.level)) : 1;
    const date = String(raw.date ?? '').trim() || new Date(timestamp).toLocaleDateString('vi-VN');

    const metadata: Record<string, string | number> = {};
    if (raw.metadata && typeof raw.metadata === 'object') {
        for (const [k, v] of Object.entries(raw.metadata)) {
            if (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) {
                metadata[k] = v;
            }
        }
    }
    if (typeof raw.totalQuestions === 'number' && Number.isFinite(raw.totalQuestions) && metadata.totalQuestions === undefined) {
        metadata.totalQuestions = Math.max(0, Math.floor(raw.totalQuestions));
    }
    if (typeof raw.percent === 'number' && Number.isFinite(raw.percent) && metadata.percent === undefined) {
        metadata.percent = Math.max(0, Math.min(100, Math.round(raw.percent)));
    }

    const record: UnifiedCertificateRecord = {
        id,
        certCode,
        sourceType,
        title,
        studentName,
        score,
        level,
        date,
        timestamp
    };
    if (Object.keys(metadata).length > 0) {
        record.metadata = metadata;
    }
    return record;
}

export function mergeStudyProgressMaps(
    local: Record<string, string[]>,
    remote: Record<string, string[]>
): Record<string, string[]> {
    const merged: Record<string, string[]> = {};
    const topics = new Set<string>([...Object.keys(local || {}), ...Object.keys(remote || {})]);

    for (const rawTopic of topics) {
        const topic = rawTopic.normalize('NFC').trim();
        if (!topic) continue;
        const union = new Set<string>();
        for (const item of local?.[rawTopic] ?? []) {
            const clean = String(item ?? '').trim();
            if (clean) union.add(clean);
        }
        for (const item of remote?.[rawTopic] ?? []) {
            const clean = String(item ?? '').trim();
            if (clean) union.add(clean);
        }
        if (union.size > 0) {
            merged[topic] = Array.from(union).sort();
        }
    }

    return merged;
}

export function mergeQuizAttempts(
    local: QuizAttemptRecord[],
    remote: QuizAttemptRecord[],
    maxItems: number = MAX_QUIZ_ATTEMPTS
): QuizAttemptRecord[] {
    const cap = Number.isFinite(maxItems) && maxItems > 0 ? Math.floor(maxItems) : MAX_QUIZ_ATTEMPTS;
    const byId = new Map<string, QuizAttemptRecord>();

    const ingest = (items: QuizAttemptRecord[]) => {
        for (const item of items || []) {
            if (!item || !item.id || !Number.isFinite(item.total) || item.total <= 0) continue;
            const prev = byId.get(item.id);
            if (!prev || item.completedAt > prev.completedAt) {
                byId.set(item.id, {
                    id: String(item.id).trim(),
                    topicSlug: String(item.topicSlug || '').trim(),
                    topicName: String(item.topicName || '').normalize('NFC').trim(),
                    score: Math.max(0, Math.floor(item.score)),
                    total: Math.max(1, Math.floor(item.total)),
                    percent: Math.max(0, Math.min(100, Math.round(item.percent))),
                    durationSeconds: Math.max(0, Math.floor(item.durationSeconds || 0)),
                    completedAt: Number.isFinite(item.completedAt) ? Math.floor(item.completedAt) : Date.now()
                });
            }
        }
    };

    ingest(local);
    ingest(remote);

    return Array.from(byId.values())
        .sort((a, b) => (b.completedAt - a.completedAt) || a.id.localeCompare(b.id))
        .slice(0, cap);
}

export function mergeCertificates(
    local: UnifiedCertificateRecord[],
    remote: UnifiedCertificateRecord[]
): UnifiedCertificateRecord[] {
    const results: UnifiedCertificateRecord[] = [];
    const seenIds = new Set<string>();
    const seenCodes = new Set<string>();

    const all = [...(local || []), ...(remote || [])]
        .filter((item): item is UnifiedCertificateRecord => Boolean(item && item.id))
        .map((item) => normalizeLegacyCertificate(item))
        .sort((a, b) => (b.timestamp - a.timestamp) || a.id.localeCompare(b.id));

    for (const cert of all) {
        const idKey = cert.id.trim().toLowerCase();
        const codeKey = cert.certCode.trim().toUpperCase();
        if (seenIds.has(idKey) || seenCodes.has(codeKey)) continue;
        seenIds.add(idKey);
        seenCodes.add(codeKey);
        results.push(cert);
    }

    return results;
}

export function createEmptyGameStats(): LearnerGameStatsSnapshot {
    return {
        totalScore: 0,
        bestScore: 0,
        level: 1,
        gamesPlayed: 0,
        gamesCompleted: 0,
        highestLevels: {},
        recentScores: {},
        updatedAt: 0
    };
}

export function mergeGameStats(
    local: LearnerGameStatsSnapshot,
    remote: LearnerGameStatsSnapshot
): LearnerGameStatsSnapshot {
    const safeLocal = local || createEmptyGameStats();
    const safeRemote = remote || createEmptyGameStats();

    const highestLevels: Record<string, number> = {};
    const levelKeys = new Set<string>([
        ...Object.keys(safeLocal.highestLevels || {}),
        ...Object.keys(safeRemote.highestLevels || {})
    ]);
    for (const key of levelKeys) {
        const lv = Math.max(
            Number(safeLocal.highestLevels?.[key]) || 0,
            Number(safeRemote.highestLevels?.[key]) || 0
        );
        if (lv > 0) highestLevels[key] = Math.floor(lv);
    }

    const recentScores: Record<string, LearnerGameScoreEntry[]> = {};
    const scoreKeys = new Set<string>([
        ...Object.keys(safeLocal.recentScores || {}),
        ...Object.keys(safeRemote.recentScores || {})
    ]);
    for (const gameKey of scoreKeys) {
        const dedup = new Map<string, LearnerGameScoreEntry>();
        const combined = [
            ...(safeLocal.recentScores?.[gameKey] || []),
            ...(safeRemote.recentScores?.[gameKey] || [])
        ];
        for (const entry of combined) {
            if (!entry || !Number.isFinite(entry.timestamp)) continue;
            const clean: LearnerGameScoreEntry = {
                score: Math.max(0, Math.floor(entry.score || 0)),
                level: Math.max(1, Math.floor(entry.level || 1)),
                timestamp: Math.floor(entry.timestamp),
                ...(entry.completed !== undefined ? { completed: Boolean(entry.completed) } : {})
            };
            const key = `${clean.timestamp}|${clean.score}|${clean.level}`;
            if (!dedup.has(key)) dedup.set(key, clean);
        }
        const sorted = Array.from(dedup.values())
            .sort((a, b) => a.timestamp - b.timestamp)
            .slice(-MAX_GAME_SCORE_ENTRIES);
        if (sorted.length > 0) {
            recentScores[gameKey] = sorted;
        }
    }

    return {
        totalScore: Math.max(0, Math.floor(safeLocal.totalScore || 0), Math.floor(safeRemote.totalScore || 0)),
        bestScore: Math.max(0, Math.floor(safeLocal.bestScore || 0), Math.floor(safeRemote.bestScore || 0)),
        level: Math.max(1, Math.floor(safeLocal.level || 1), Math.floor(safeRemote.level || 1)),
        gamesPlayed: Math.max(0, Math.floor(safeLocal.gamesPlayed || 0), Math.floor(safeRemote.gamesPlayed || 0)),
        gamesCompleted: Math.max(0, Math.floor(safeLocal.gamesCompleted || 0), Math.floor(safeRemote.gamesCompleted || 0)),
        highestLevels,
        recentScores,
        updatedAt: Math.max(0, Math.floor(safeLocal.updatedAt || 0), Math.floor(safeRemote.updatedAt || 0))
    };
}
