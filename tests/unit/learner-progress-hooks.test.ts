import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import quizHtml from '@/features/quiz/quiz.html?raw';
import gamesHtml from '@/features/games/games.html?raw';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import * as learnerSync from '@/services/learner-sync.service';
import * as learnerAuth from '@/services/learner-auth.service';
import * as quizService from '@/services/quiz.service';
import * as sheetsService from '@/services/sheets.service';
import { eventBus } from '@/utils/event-bus';
import {
    getSavedCertificates,
    renderCertificateCanvas,
    saveCertificate
} from '@/features/games/certificate';
import { FlashcardManager } from '@/features/quiz/flashcard';
import { initQuiz } from '@/features/quiz/quiz';
import { getUserBadges, recordGameScore } from '@/features/games/leaderboard';
import { initGames } from '@/features/games/games';
import { bootstrapGamesApp } from '@/games-app';

function createMockCanvasContext() {
    const fillTextCalls: string[] = [];
    const ctx = {
        save: vi.fn(),
        restore: vi.fn(),
        scale: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        quadraticCurveTo: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        fillText: vi.fn((text: string) => {
            fillTextCalls.push(String(text));
        }),
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left'
    };
    return { ctx, fillTextCalls };
}

function makeSampleQuestions(count: number, topic: string = 'Gia đình'): quizService.QuizQuestion[] {
    return Array.from({ length: count }, (_, idx) => ({
        id: `q-${idx + 1}`,
        question: `Câu hỏi ${idx + 1} về ${topic}?`,
        options: ['Đáp án A', 'Đáp án B', 'Đáp án C', 'Đáp án D'],
        correctAnswer: 1,
        topic,
        explanation: `Giải thích ${idx + 1}`
    }));
}

async function runQuizSession(totalQuestions: number, correctCount: number): Promise<void> {
    document.body.innerHTML = `<section id="quiz" class="active">${quizHtml}</section>`;
    const questions = makeSampleQuestions(totalQuestions, 'Gia đình');
    vi.spyOn(quizService, 'fetchQuizTopicsIndex').mockResolvedValue({
        version: 1,
        generatedAt: '2026-01-01',
        totalTopics: 1,
        totalQuestions,
        topics: [{ slug: 'gia-dinh', name: 'Gia đình', questionCount: totalQuestions }]
    });
    vi.spyOn(quizService, 'fetchQuizTopicQuestions').mockResolvedValue(questions);
    vi.spyOn(quizService, 'selectQuizQuestions').mockReturnValue(questions);

    await initQuiz();
    eventBus.emit('tab:change', 'quiz');

    await vi.waitFor(() => {
        expect(document.querySelector<HTMLElement>('.topic-card')).not.toBeNull();
    });

    // Open topic card -> click startQuizBtn
    const topicCard = document.querySelector<HTMLElement>('.topic-card');
    expect(topicCard).not.toBeNull();
    topicCard!.click();
    await vi.waitFor(() => {
        const study = document.getElementById('studyInterface');
        expect(study?.style.display).toBe('block');
    });

    const startBtn = document.getElementById('startQuizBtn') as HTMLButtonElement;
    const flipBtn = document.getElementById('flipCardBtn') as HTMLButtonElement;
    const nextCardBtn = document.getElementById('nextCardBtn') as HTMLButtonElement;
    for (let i = 0; i < totalQuestions && startBtn.disabled; i += 1) {
        flipBtn.click();
        if (i < totalQuestions - 1) {
            nextCardBtn.click();
        }
    }
    expect(startBtn.disabled).toBe(false);
    startBtn.click();

    for (let i = 0; i < totalQuestions; i += 1) {
        const options = document.querySelectorAll<HTMLButtonElement>('#optionsContainer .option');
        expect(options.length).toBeGreaterThanOrEqual(2);
        // Option 0 is correct (correctAnswer = 1); Option 1 is wrong
        options[i < correctCount ? 0 : 1].click();
        if (i < totalQuestions - 1) {
            (document.getElementById('nextQuestionBtn') as HTMLButtonElement).click();
        }
    }

    (document.getElementById('submitQuizBtn') as HTMLButtonElement).click();
}

function installMemoryLocalStorage(): void {
    const store = new Map<string, string>();
    const mockStorage: Storage = {
        get length() {
            return store.size;
        },
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
            store.set(k, String(v));
        },
        removeItem: (k: string) => {
            store.delete(k);
        },
        clear: () => {
            store.clear();
        }
    };
    Object.defineProperty(globalThis, 'localStorage', {
        value: mockStorage,
        configurable: true,
        writable: true
    });
    if (typeof window !== 'undefined') {
        Object.defineProperty(window, 'localStorage', {
            value: mockStorage,
            configurable: true,
            writable: true
        });
    }
}

describe('Steps 5 & 6 — Unified Certificates & Learner Progress Sync Hooks', () => {
    beforeEach(() => {
        installMemoryLocalStorage();
        localStorage.clear();
        document.body.innerHTML = '';
        vi.restoreAllMocks();
        learnerSync.cancelScheduledLearnerCloudSync();
    });

    afterEach(() => {
        learnerSync.cancelScheduledLearnerCloudSync();
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('renders quiz certificates with quiz heading, score/total (percent%), and XEDANG-EDU certCode, and schedules cloud sync on save', () => {
        const syncSpy = vi.spyOn(learnerSync, 'scheduleLearnerCloudSync').mockImplementation(() => {});
        const savedGame = saveCertificate({
            studentName: 'Y Blô',
            gameTitle: 'Trò chơi Ghép Từ',
            score: 120,
            level: 3,
            date: '12/12/2026'
        });
        expect(savedGame.sourceType).toBe('game');
        expect(savedGame.certCode).toMatch(/^XEDANG-EDU-[A-Z0-9]{4,32}$/);
        expect(syncSpy).toHaveBeenCalledWith('certificate');

        const savedQuiz = saveCertificate({
            studentName: 'A Pôm',
            gameTitle: 'Gia đình',
            score: 8,
            level: 1,
            date: '12/12/2026',
            sourceType: 'quiz',
            totalQuestions: 10,
            percent: 80
        });
        expect(savedQuiz.sourceType).toBe('quiz');
        expect(savedQuiz.totalQuestions).toBe(10);
        expect(savedQuiz.percent).toBe(80);
        expect(savedQuiz.certCode).toMatch(/^XEDANG-EDU-[A-Z0-9]{4,32}$/);

        const { ctx, fillTextCalls } = createMockCanvasContext();
        const getContextSpy = vi
            .spyOn(HTMLCanvasElement.prototype, 'getContext')
            .mockReturnValue(ctx as unknown as CanvasRenderingContext2D);

        renderCertificateCanvas({
            studentName: savedQuiz.studentName,
            gameTitle: savedQuiz.gameTitle,
            score: savedQuiz.score,
            level: savedQuiz.level,
            date: savedQuiz.date,
            id: savedQuiz.id,
            sourceType: 'quiz',
            certCode: savedQuiz.certCode,
            totalQuestions: 10,
            percent: 80
        });

        expect(getContextSpy).toHaveBeenCalledWith('2d');
        expect(fillTextCalls).toContain('GIẤY CHỨNG NHẬN HOÀN THÀNH BÀI KIỂM TRA');
        expect(fillTextCalls).toContain('"Gia đình"');
        expect(fillTextCalls).toContain('Điểm: 8/10 (80%)');
        expect(fillTextCalls).toContain(`Số hiệu: ${savedQuiz.certCode}`);
    });

    it('records quiz history and awards a single quiz certificate when score >= 80% with total >= 5', async () => {
        learnerSync.updateLocalLearnerDisplayName('Học viên A Mơ');
        const { ctx } = createMockCanvasContext();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);

        await runQuizSession(5, 4); // 80%

        const attempts = learnerSync.getSavedQuizAttempts();
        expect(attempts.length).toBe(1);
        expect(attempts[0].topicSlug).toBe('gia-dinh');
        expect(attempts[0].score).toBe(4);
        expect(attempts[0].total).toBe(5);
        expect(attempts[0].percent).toBe(80);

        const certBox = document.getElementById('quizCertAction');
        const claimBtn = document.getElementById('btnClaimQuizCertificate') as HTMLButtonElement | null;
        expect(certBox?.hidden).toBe(false);
        expect(claimBtn).not.toBeNull();

        // Clicking claim twice in the same quiz attempt must NOT create duplicate certificates
        claimBtn!.click();
        claimBtn!.click();

        const certs = getSavedCertificates();
        expect(certs.length).toBe(1);
        expect(certs[0].sourceType).toBe('quiz');
        expect(certs[0].studentName).toBe('Học viên A Mơ');
        expect(certs[0].gameTitle).toBe('Gia đình');
        expect(certs[0].score).toBe(4);
        expect(certs[0].totalQuestions).toBe(5);
        expect(certs[0].percent).toBe(80);
        expect(certs[0].certCode).toMatch(/^XEDANG-EDU-/);
    });

    it('blocks quiz certificate when score < 80% or total < 5 while still recording attempt history', async () => {
        await runQuizSession(5, 3); // 60%
        expect(learnerSync.getSavedQuizAttempts().length).toBe(1);
        expect(learnerSync.getSavedQuizAttempts()[0].percent).toBe(60);
        expect(document.getElementById('quizCertAction')?.hidden).toBe(true);
        expect(getSavedCertificates().length).toBe(0);

        await runQuizSession(4, 4); // 100% but total < 5
        expect(learnerSync.getSavedQuizAttempts().length).toBe(2);
        expect(document.getElementById('quizCertAction')?.hidden).toBe(true);
        expect(getSavedCertificates().length).toBe(0);
    });

    it('schedules flashcard cloud sync after studying a flashcard without forced reflow', () => {
        document.body.innerHTML = `<div id="flashcard"></div>`;
        const syncSpy = vi.spyOn(learnerSync, 'scheduleLearnerCloudSync').mockImplementation(() => {});

        const manager = new FlashcardManager();
        manager.setCards('Gia đình', makeSampleQuestions(3, 'Gia đình'));
        manager.flipCard();

        expect(syncSpy).toHaveBeenCalledWith('flashcard');
        manager.dispose();
    });

    it('schedules game cloud sync on recordGameScore and counts both quiz and game certificates in getUserBadges', () => {
        const syncSpy = vi.spyOn(learnerSync, 'scheduleLearnerCloudSync').mockImplementation(() => {});
        learnerSync.updateLocalLearnerDisplayName('Y Mên');
        syncSpy.mockClear();

        recordGameScore('game1', 150, 2, true);
        expect(syncSpy).toHaveBeenCalledWith('game');

        // Before any certificate, cert_1 is locked
        expect(getUserBadges().find((b) => b.id === 'cert_1')?.isUnlocked).toBe(false);

        // Award a QUIZ certificate for this learner -> unlocks cert_1 badge in Games too!
        saveCertificate({
            studentName: 'Y Mên',
            gameTitle: 'Gia đình',
            score: 9,
            level: 1,
            date: '12/12/2026',
            sourceType: 'quiz',
            totalQuestions: 10,
            percent: 90
        });
        expect(getUserBadges().find((b) => b.id === 'cert_1')?.isUnlocked).toBe(true);
    });

    it('unifies display name across Games and Learner Profile when renaming via #playerNameForm', () => {
        document.body.innerHTML = gamesHtml;
        const updateSpy = vi.spyOn(learnerSync, 'updateLocalLearnerDisplayName');

        initGames();

        const editBtn = document.getElementById('btnEditPlayerName') as HTMLButtonElement;
        const form = document.getElementById('playerNameForm') as HTMLFormElement;
        const input = document.getElementById('playerNameInput') as HTMLInputElement;

        editBtn.click();
        input.value = 'A Khôi Xơ Đăng';
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        expect(updateSpy).toHaveBeenCalledWith('A Khôi Xơ Đăng');
        expect(localStorage.getItem(STORAGE_KEYS.GAME_CURRENT_USER)).toBe('A Khôi Xơ Đăng');
        expect(learnerSync.getLocalLearnerProfile().displayName).toBe('A Khôi Xơ Đăng');
    });

    it('renders #profile link in games portal bar and triggers background sync when authenticated online', async () => {
        document.body.innerHTML = `<div id="gamesApp"></div>`;
        vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([]);
        vi.spyOn(learnerAuth, 'isLearnerAuthenticated').mockReturnValue(true);
        const syncNowSpy = vi.spyOn(learnerSync, 'syncLearnerDataNow').mockResolvedValue({
            status: 'synced',
            detail: 'ok'
        });

        await bootstrapGamesApp();

        const profileLink = document.querySelector<HTMLAnchorElement>('.games-portal-actions a[href="./index.html#profile"]');
        expect(profileLink).not.toBeNull();
        expect(profileLink?.textContent).toContain('Hồ sơ');
        expect(syncNowSpy).toHaveBeenCalledTimes(1);
    });
});
