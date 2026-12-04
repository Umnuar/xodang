import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    parseQuizRows,
    groupQuestionsByTopic,
    selectQuizQuestions,
    evaluateQuiz
} from '@/services/quiz.service';
import { FlashcardManager } from '@/features/quiz/flashcard';
import { initQuiz } from '@/features/quiz/quiz';
import quizHtml from '@/features/quiz/quiz.html?raw';
import * as sheetsService from '@/services/sheets.service';
import { eventBus } from '@/utils/event-bus';

describe('Quiz Service Unit Tests', () => {
    const rawRows = [
        ['1', 'Từ "chào" trong tiếng Xơ Đăng là gì?', 'Bơ rơ ha', 'Brơi', 'Ka me', 'Hnam', '1', 'Chào hỏi'],
        ['2', 'Từ "tạm biệt" là gì?', 'Hnam', 'Brơi', 'Mê', 'Đak', '2', 'Chào hỏi'],
        ['3', 'Từ "nước" là gì?', 'Pơ ro', 'Bri', 'Đak', 'Kông', '3', 'Thiên nhiên'],
        ['4', 'Từ "núi" là gì?', 'Kông', 'Ka', 'Hla', 'Long', '1', 'Thiên nhiên'],
        ['5', 'Từ "rừng" là gì?', 'Hnam', 'Mẹ', 'Bri', 'Rơ pu', '3', 'Thiên nhiên'],
        ['6', 'Từ "cây" là gì?', 'Long', 'Chêm', 'Khế', 'Bri', '1', 'Thiên nhiên']
    ];

    it('parses raw sheet rows into structured QuizQuestion objects', () => {
        const questions = parseQuizRows(rawRows);
        expect(questions.length).toBe(6);
        expect(questions[0].id).toBe('1');
        expect(questions[0].question).toBe('Từ "chào" trong tiếng Xơ Đăng là gì?');
        expect(questions[0].options).toEqual(['Bơ rơ ha', 'Brơi', 'Ka me', 'Hnam']);
        expect(questions[0].correctAnswer).toBe(1);
        expect(questions[0].topic).toBe('Chào hỏi');
    });

    it('UX-10 & CDX-02: parses A..D answers, filters empty options, drops out-of-range answers, and strips emojis from evaluateQuiz', () => {
        const parsed = parseQuizRows([
            ['10', 'Câu A', 'Opt1', 'Opt2', '', '   ', 'b', 'Chủ đề'],
            ['11', 'Câu D', 'O1', 'O2', 'O3', 'O4', 'D', 'Chủ đề'],
            ['12', 'Câu Lệch', 'X1', 'X2', '', '', '4', 'Chủ đề'],
            ['13', '', 'A', 'B', 'C', 'D', '1', 'Chủ đề']
        ]);

        expect(parsed.length).toBe(2);
        expect(parsed[0].options).toEqual(['Opt1', 'Opt2']);
        expect(parsed[0].correctAnswer).toBe(2);
        expect(parsed[1].correctAnswer).toBe(4);

        const summary = evaluateQuiz(parsed, [2, 4]);
        expect(summary.title).toBe('Xuất sắc!');
        expect(summary.title).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    });

    it('groups questions correctly by topic', () => {
        const questions = parseQuizRows(rawRows);
        const grouped = groupQuestionsByTopic(questions);

        expect(grouped.size).toBe(2);
        expect(grouped.has('Chào hỏi')).toBe(true);
        expect(grouped.get('Chào hỏi')?.length).toBe(2);
        expect(grouped.has('Thiên nhiên')).toBe(true);
        expect(grouped.get('Thiên nhiên')?.length).toBe(4);
    });

    it('selects requested count of questions from pool and shuffles options while preserving correctAnswer mapping', () => {
        const questions = parseQuizRows(rawRows);
        const expectedCorrectTextById = new Map(
            questions.map((q) => [q.id, q.options[q.correctAnswer - 1]])
        );
        const expectedOptionsById = new Map(
            questions.map((q) => [q.id, q.options])
        );

        const selected = selectQuizQuestions(questions, 3);
        expect(selected.length).toBe(3);

        for (const q of selected) {
            expect(q.options.length).toBe(4);
            expect(new Set(q.options)).toEqual(new Set(expectedOptionsById.get(q.id)));
            expect(q.correctAnswer).toBeGreaterThanOrEqual(1);
            expect(q.correctAnswer).toBeLessThanOrEqual(q.options.length);
            expect(q.options[q.correctAnswer - 1]).toBe(expectedCorrectTextById.get(q.id));
        }
    });

    it('evaluates quiz answers and calculates accurate score and messages', () => {
        const questions = parseQuizRows(rawRows).slice(0, 5);
        const userAnswers = [1, 2, 3, 1, 4];

        const summary = evaluateQuiz(questions, userAnswers);

        expect(summary.score).toBe(4);
        expect(summary.total).toBe(5);
        expect(summary.percentage).toBe(80);
        expect(summary.title).toBe('Rất tốt!');
        expect(summary.details.length).toBe(5);
        expect(summary.details[0].isCorrect).toBe(true);
        expect(summary.details[4].isCorrect).toBe(false);
    });

    it('evaluates perfect score (5/5) with "Xuất sắc!" message', () => {
        const questions = parseQuizRows(rawRows).slice(0, 5);
        const userAnswers = [1, 2, 3, 1, 3];

        const summary = evaluateQuiz(questions, userAnswers);

        expect(summary.score).toBe(5);
        expect(summary.percentage).toBe(100);
        expect(summary.title).toBe('Xuất sắc!');
    });

    it('evaluates 2-question and 10-question pools using percentage thresholds', () => {
        const twoQuestions = parseQuizRows(rawRows).slice(0, 2);
        expect(evaluateQuiz(twoQuestions, [1, 2]).title).toBe('Xuất sắc!');
        expect(evaluateQuiz(twoQuestions, [1, 1]).title).toBe('Cần cố gắng thêm!');

        const tenQuestions = Array.from({ length: 10 }, (_, idx) => ({
            id: String(idx + 1),
            question: `Q${idx + 1}`,
            options: ['A', 'B', 'C', 'D'],
            correctAnswer: 1,
            topic: 'Tổng hợp'
        }));
        const eightRight = [1, 1, 1, 1, 1, 1, 1, 1, 2, 2];
        const sixRight = [1, 1, 1, 1, 1, 1, 2, 2, 2, 2];
        const fiveRight = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2];
        expect(evaluateQuiz(tenQuestions, eightRight).title).toBe('Rất tốt!');
        expect(evaluateQuiz(tenQuestions, sixRight).title).toBe('Khá tốt!');
        expect(evaluateQuiz(tenQuestions, fiveRight).title).toBe('Cần cố gắng thêm!');
    });

    it('maps 1-indexed correctAnswer accurately and resets flip transition without back-face flash (UX-26)', () => {
        document.body.innerHTML = quizHtml;
        const manager = new FlashcardManager();
        const questions = parseQuizRows([
            ['1', 'Chào', 'Bơ rơ ha', 'Brơi', 'Ka me', 'Hnam', '1', 'Chào hỏi'],
            ['2', 'Đáp án 4', 'Opt1', 'Opt2', 'Opt3', 'Opt4', '4', 'Chào hỏi']
        ]);

        manager.setCards('Chào hỏi', questions);
        const flashcard = document.getElementById('flashcard')!;
        expect(document.getElementById('flashcardAnswer')?.textContent).toBe('Bơ rơ ha');

        manager.flipCard();
        expect(flashcard.classList.contains('flipped')).toBe(true);

        const transitionLog: string[] = [];
        const originalDescriptor = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'transition');
        let currentTransition = '';
        Object.defineProperty(flashcard.style, 'transition', {
            get: () => currentTransition,
            set: (val: string) => {
                currentTransition = val;
                transitionLog.push(val);
            },
            configurable: true
        });

        manager.nextCard();
        expect(flashcard.classList.contains('flipped')).toBe(false);
        expect(transitionLog).toEqual(['none', '']);
        expect(document.getElementById('flashcardAnswer')?.textContent).toBe('Opt4');

        if (originalDescriptor) {
            delete (flashcard.style as unknown as { transition?: string }).transition;
        }
    });
});

describe('Quiz UI Controller Tests', () => {
    afterEach(() => {
        eventBus.clear();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('UX-08, UX-09, UX-24: resumes timer on tab return, displays completion time, and restarts quiz directly via #retryQuizBtn', async () => {
        vi.useFakeTimers();
        document.body.innerHTML = `<div id="toastContainer"></div>${quizHtml}`;
        vi.spyOn(sheetsService, 'fetchQuizData').mockResolvedValue([
            ['1', 'Q1', 'A1', 'B1', 'C1', 'D1', 'A', 'Chủ đề 2 câu'],
            ['2', 'Q2', 'A2', 'B2', 'C2', 'D2', 'B', 'Chủ đề 2 câu']
        ]);

        await initQuiz();
        eventBus.emit('tab:change', 'quiz');
        await vi.waitFor(() => {
            expect(document.querySelectorAll('.study-quiz-topic-card').length).toBe(1);
        });

        (document.querySelector('.study-quiz-topic-card') as HTMLElement).click();

        const flashcard = document.getElementById('flashcard')!;
        flashcard.click();
        document.getElementById('nextCardBtn')!.click();
        flashcard.click();

        const startBtn = document.getElementById('startQuizBtn') as HTMLButtonElement;
        expect(startBtn.disabled).toBe(false);
        startBtn.click();

        expect(document.getElementById('quizTimer')?.textContent).toBe('00:00');
        const badgeText = document.querySelector('.quiz-progress-badge')?.textContent?.replace(/\s+/g, ' ').trim();
        expect(badgeText).toBe('Câu 1/2');

        vi.advanceTimersByTime(3000);
        expect(document.getElementById('quizTimer')?.textContent).toBe('00:03');

        eventBus.emit('tab:change', 'home');
        vi.advanceTimersByTime(4000);
        expect(document.getElementById('quizTimer')?.textContent).toBe('00:03');

        eventBus.emit('tab:change', 'quiz');
        vi.advanceTimersByTime(2000);
        expect(document.getElementById('quizTimer')?.textContent).toBe('00:05');

        const expectedAnswersByQuestion: Record<string, string> = {
            Q1: 'A1',
            Q2: 'B2'
        };
        const expectedOptionsByQuestion: Record<string, string[]> = {
            Q1: ['A1', 'B1', 'C1', 'D1'],
            Q2: ['A2', 'B2', 'C2', 'D2']
        };

        const selectCorrectOptionForCurrentQuestion = (): string => {
            const qText = document.getElementById('questionText')?.textContent?.trim() ?? '';
            expect(qText in expectedAnswersByQuestion).toBe(true);
            const optionElements = Array.from(document.querySelectorAll('#optionsContainer .option'));
            expect(optionElements.length).toBe(4);
            const renderedOptionTexts = optionElements.map(
                (el) => el.querySelector('.option-text')?.textContent?.trim() ?? ''
            );
            expect(new Set(renderedOptionTexts)).toEqual(new Set(expectedOptionsByQuestion[qText]));
            const targetText = expectedAnswersByQuestion[qText];
            const matchingOption = optionElements.find(
                (el) => el.querySelector('.option-text')?.textContent?.trim() === targetText
            ) as HTMLElement | undefined;
            expect(matchingOption).toBeDefined();
            matchingOption!.click();
            return qText;
        };

        const firstQuestion = selectCorrectOptionForCurrentQuestion();
        document.getElementById('nextQuestionBtn')!.click();
        const secondQuestion = selectCorrectOptionForCurrentQuestion();
        expect(secondQuestion).not.toBe(firstQuestion);

        document.getElementById('submitQuizBtn')!.click();

        expect(document.getElementById('finalScore')?.textContent).toBe('2');
        expect(document.getElementById('maxScore')?.textContent).toBe('/2');
        expect(document.getElementById('resultTitle')?.textContent).toBe('Xuất sắc!');
        expect(document.getElementById('resultTime')?.textContent).toBe('Thời gian hoàn thành: 00:05');

        const studyInterface = document.getElementById('studyInterface') as HTMLElement;
        const quizInterface = document.getElementById('quizInterface') as HTMLElement;
        const quizResult = document.getElementById('quizResult') as HTMLElement;

        document.getElementById('retryQuizBtn')!.click();

        expect(quizInterface.style.display).toBe('block');
        expect(studyInterface.style.display).toBe('none');
        expect(quizResult.style.display).toBe('none');
        expect(document.getElementById('quizTimer')?.textContent).toBe('00:00');
    });

    it('PUB-10: connects radiogroup to questionText and prompts accessible confirmation modal before leaving an answered quiz', async () => {
        document.body.innerHTML = `<div id="toastContainer"></div>${quizHtml}`;
        vi.spyOn(sheetsService, 'fetchQuizData').mockResolvedValue([
            ['1', 'Câu hỏi 1', 'A1', 'B1', 'C1', 'D1', 'A', 'Chủ đề A'],
            ['2', 'Câu hỏi 2', 'A2', 'B2', 'C2', 'D2', 'B', 'Chủ đề A']
        ]);

        await initQuiz();
        eventBus.emit('tab:change', 'quiz');
        await vi.waitFor(() => {
            expect(document.querySelectorAll('.study-quiz-topic-card').length).toBe(1);
        });

        (document.querySelector('.study-quiz-topic-card') as HTMLElement).click();
        document.getElementById('flashcard')!.click();
        document.getElementById('nextCardBtn')!.click();
        document.getElementById('flashcard')!.click();
        document.getElementById('startQuizBtn')!.click();

        const optionsContainer = document.getElementById('optionsContainer')!;
        expect(optionsContainer.getAttribute('aria-labelledby')).toBe('questionText');

        const confirmModal = document.getElementById('quizExitConfirmModal')!;
        const backBtn = document.getElementById('backToTopicsFromQuizBtn')!;
        const quizInterface = document.getElementById('quizInterface')!;
        const topicSelection = document.getElementById('studyQuizTopicSelection')!;

        (document.querySelector('#optionsContainer .option') as HTMLButtonElement).click();
        backBtn.click();
        expect(confirmModal.style.display).toBe('flex');
        expect(quizInterface.style.display).toBe('block');

        document.getElementById('btnCancelQuizExit')!.click();
        expect(confirmModal.style.display).toBe('none');
        expect(quizInterface.style.display).toBe('block');

        backBtn.click();
        expect(confirmModal.style.display).toBe('flex');
        document.getElementById('btnConfirmQuizExit')!.click();
        expect(confirmModal.style.display).toBe('none');
        expect(topicSelection.style.display).toBe('block');
    });
});
