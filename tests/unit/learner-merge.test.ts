import { describe, it, expect } from 'vitest';
import {
    MAX_QUIZ_ATTEMPTS,
    shouldAwardQuizCertificate,
    formatCertificateCode,
    normalizeLegacyCertificate,
    mergeStudyProgressMaps,
    mergeQuizAttempts,
    mergeCertificates,
    mergeGameStats,
    createEmptyGameStats
} from '@/services/learner-merge';
import type { QuizAttemptRecord, UnifiedCertificateRecord } from '@/services/learner-types';

describe('learner-merge pure domain logic', () => {
    it('evaluates quiz certificate eligibility with >= 5 questions and >= 80% rounded threshold', () => {
        expect(shouldAwardQuizCertificate(4, 5)).toBe(true); // 80%
        expect(shouldAwardQuizCertificate(5, 5)).toBe(true); // 100%
        expect(shouldAwardQuizCertificate(8, 10)).toBe(true); // 80%
        expect(shouldAwardQuizCertificate(16, 20)).toBe(true); // 80%
        expect(shouldAwardQuizCertificate(3, 5)).toBe(false); // 60%
        expect(shouldAwardQuizCertificate(7, 10)).toBe(false); // 70%
        expect(shouldAwardQuizCertificate(4, 4)).toBe(false); // < 5 questions
        expect(shouldAwardQuizCertificate(0, 0)).toBe(false);
        expect(shouldAwardQuizCertificate(Number.NaN, 10)).toBe(false);
    });

    it('formats canonical XEDANG-EDU certificate codes deterministically', () => {
        expect(formatCertificateCode('cert_1700000000000_ab12c')).toBe('XEDANG-EDU-0AB12C');
        expect(formatCertificateCode('XEDANG-EDU-9F8E7D')).toBe('XEDANG-EDU-9F8E7D');
        expect(formatCertificateCode('abc')).toBe('XEDANG-EDU-000ABC');
    });

    it('normalizes legacy game CertificateRecord payloads into UnifiedCertificateRecord', () => {
        const normalized = normalizeLegacyCertificate({
            id: 'cert_1710000000000_xy98z',
            gameTitle: 'Bảo Vệ Làng',
            studentName: 'A Yến',
            score: 150,
            level: 3,
            date: '12/12/2026',
            timestamp: 1710000000000
        });

        expect(normalized.sourceType).toBe('game');
        expect(normalized.title).toBe('Bảo Vệ Làng');
        expect(normalized.certCode).toBe('XEDANG-EDU-0XY98Z');
        expect(normalized.studentName).toBe('A Yến');
        expect(normalized.score).toBe(150);
    });

    it('unions flashcard study progress across local and remote without losing any card IDs', () => {
        const merged = mergeStudyProgressMaps(
            { 'Gia đình': ['1', '2', '3'], 'Con vật': ['10'] },
            { 'Gia đình': ['2', '4'], 'Màu sắc': ['20', '21'] }
        );

        expect(merged['Gia đình']).toEqual(['1', '2', '3', '4']);
        expect(merged['Con vật']).toEqual(['10']);
        expect(merged['Màu sắc']).toEqual(['20', '21']);
    });

    it('deduplicates quiz attempts by id, sorts newest first, and enforces cap of 100', () => {
        const local: QuizAttemptRecord[] = Array.from({ length: 70 }, (_, idx) => ({
            id: `att-${idx}`,
            topicSlug: 'gia-dinh',
            topicName: 'Gia đình',
            score: 8,
            total: 10,
            percent: 80,
            durationSeconds: 45,
            completedAt: 1000 + idx
        }));
        const remote: QuizAttemptRecord[] = [
            {
                id: 'att-69',
                topicSlug: 'gia-dinh',
                topicName: 'Gia đình',
                score: 9,
                total: 10,
                percent: 90,
                durationSeconds: 40,
                completedAt: 2000
            },
            ...Array.from({ length: 50 }, (_, idx) => ({
                id: `rem-${idx}`,
                topicSlug: 'con-vat',
                topicName: 'Con vật',
                score: 10,
                total: 10,
                percent: 100,
                durationSeconds: 30,
                completedAt: 3000 + idx
            }))
        ];

        const merged = mergeQuizAttempts(local, remote);
        expect(merged.length).toBe(MAX_QUIZ_ATTEMPTS);
        expect(merged[0].id).toBe('rem-49');
        const updated = merged.find((item) => item.id === 'att-69');
        expect(updated?.score).toBe(9);
        expect(updated?.completedAt).toBe(2000);
    });

    it('deduplicates certificates by both id and certCode while keeping newest ordering', () => {
        const c1: UnifiedCertificateRecord = {
            id: 'c-1',
            certCode: 'XEDANG-EDU-AAA111',
            sourceType: 'quiz',
            title: 'Gia đình',
            studentName: 'Y Hoa',
            score: 9,
            level: 1,
            date: '12/12/2026',
            timestamp: 5000
        };
        const dupCode: UnifiedCertificateRecord = {
            ...c1,
            id: 'c-1-remote',
            timestamp: 4000
        };
        const c2: UnifiedCertificateRecord = {
            id: 'c-2',
            certCode: 'XEDANG-EDU-BBB222',
            sourceType: 'game',
            title: 'Mưa Từ Vựng',
            studentName: 'Y Hoa',
            score: 220,
            level: 4,
            date: '11/12/2026',
            timestamp: 6000
        };

        const merged = mergeCertificates([c1], [dupCode, c2]);
        expect(merged.length).toBe(2);
        expect(merged.map((c) => c.id)).toEqual(['c-2', 'c-1']);
    });

    it('merges game stats using max counters, max per-game level, and deduplicated recent scores', () => {
        const local = {
            ...createEmptyGameStats(),
            totalScore: 500,
            bestScore: 180,
            level: 3,
            gamesPlayed: 5,
            gamesCompleted: 4,
            highestLevels: { memory: 3, catcher: 2 },
            recentScores: {
                memory: [
                    { score: 100, level: 2, timestamp: 1000, completed: true },
                    { score: 180, level: 3, timestamp: 2000, completed: true }
                ]
            },
            updatedAt: 2000
        };
        const remote = {
            ...createEmptyGameStats(),
            totalScore: 650,
            bestScore: 150,
            level: 4,
            gamesPlayed: 7,
            gamesCompleted: 3,
            highestLevels: { memory: 2, catcher: 4, farm: 1 },
            recentScores: {
                memory: [
                    { score: 180, level: 3, timestamp: 2000, completed: true },
                    { score: 150, level: 3, timestamp: 3000, completed: true }
                ]
            },
            updatedAt: 3000
        };

        const merged = mergeGameStats(local, remote);
        expect(merged.totalScore).toBe(650);
        expect(merged.bestScore).toBe(180);
        expect(merged.level).toBe(4);
        expect(merged.gamesPlayed).toBe(7);
        expect(merged.gamesCompleted).toBe(4);
        expect(merged.highestLevels).toEqual({ memory: 3, catcher: 4, farm: 1 });
        expect(merged.recentScores.memory.length).toBe(3);
        expect(merged.updatedAt).toBe(3000);
    });
});
