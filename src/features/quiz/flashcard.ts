import type { QuizQuestion, QuizTopicSummary } from '@/services/quiz.service';
import { loadStudyProgress, saveStudyProgress } from '@/services/storage.service';
import { scheduleLearnerCloudSync } from '@/services/learner-sync.service';
import { getLucideIcon } from '@/utils/icons';

export interface StudyCard {
    id: string;
    index: number;
    question: string;
    answer: string;
}

export class FlashcardManager {
    private cards: StudyCard[] = [];
    private currentIndex = 0;
    private currentTopic = '';
    private studiedCards = new Set<string>();
    private allTopicProgress: Map<string, Set<string>> = new Map();
    private allTopicsQuestions: Map<string, QuizQuestion[]> = new Map();
    private topicCatalogCounts: Map<string, number> = new Map();
    private completionTimerId: ReturnType<typeof setTimeout> | null = null;
    private transitionResetRafId: number | null = null;
    private lastStartBtnStateKey = '';

    private onProgressChange?: (percent: number, isReady: boolean) => void;

    constructor(onProgressChange?: (percent: number, isReady: boolean) => void) {
        this.onProgressChange = onProgressChange;
        this.allTopicProgress = loadStudyProgress();
    }

    setTopicCatalog(topics: QuizTopicSummary[]): void {
        this.topicCatalogCounts.clear();
        for (const topic of topics) {
            if (topic.name && topic.questionCount > 0) {
                this.topicCatalogCounts.set(topic.name, topic.questionCount);
            }
        }
        this.updateOverallProgress();
    }

    setAllTopics(topicsMap: Map<string, QuizQuestion[]>): void {
        this.allTopicsQuestions = new Map(topicsMap);
        this.topicCatalogCounts.clear();
        let anyMigrated = false;

        this.allTopicsQuestions.forEach((questions, topic) => {
            this.topicCatalogCounts.set(topic, questions.length);
            const { ids, migrated } = this.resolveTopicStudiedIds(topic, questions);
            if (migrated) {
                anyMigrated = true;
                if (ids.size > 0) {
                    this.allTopicProgress.set(topic, ids);
                } else {
                    this.allTopicProgress.delete(topic);
                }
            }
        });

        if (anyMigrated) {
            saveStudyProgress(this.allTopicProgress);
            scheduleLearnerCloudSync('flashcard');
        }

        this.updateOverallProgress();
    }

    private cancelPendingTransitionReset(): void {
        if (this.transitionResetRafId !== null) {
            if (typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(this.transitionResetRafId);
            }
            this.transitionResetRafId = null;
        }
    }

    private cancelCompletionTimer(): void {
        if (this.completionTimerId !== null) {
            clearTimeout(this.completionTimerId);
            this.completionTimerId = null;
        }
    }

    dispose(): void {
        this.cancelCompletionTimer();
        this.cancelPendingTransitionReset();
        const completionEffect = document.getElementById('cardCompletionEffect');
        if (completionEffect) {
            completionEffect.classList.remove('active');
        }
        const flashcard = document.getElementById('flashcard');
        if (flashcard) {
            flashcard.style.transitionDuration = '';
        }
    }

    private resolveTopicStudiedIds(topic: string, questions: QuizQuestion[]): { ids: Set<string>; migrated: boolean } {
        const validIds = new Set(questions.map((q) => q.id));
        const saved = this.allTopicProgress.get(topic);
        if (!saved || saved.size === 0) {
            return { ids: new Set<string>(), migrated: false };
        }

        const entries = Array.from(saved);
        const hasLegacyZero = !validIds.has('0') && saved.has('0');
        const allInvalidAsIds = entries.every((entry) => !validIds.has(entry));
        const shouldMigrateLegacyIndices =
            (hasLegacyZero || allInvalidAsIds) &&
            entries.some((entry) => /^\d+$/.test(entry) && Number(entry) >= 0 && Number(entry) < questions.length);

        const resolved = new Set<string>();
        if (shouldMigrateLegacyIndices) {
            entries.forEach((entry) => {
                if (/^\d+$/.test(entry)) {
                    const idx = Number(entry);
                    if (idx >= 0 && idx < questions.length) {
                        resolved.add(questions[idx].id);
                    }
                } else if (validIds.has(entry)) {
                    resolved.add(entry);
                }
            });
        } else {
            entries.forEach((entry) => {
                if (validIds.has(entry)) {
                    resolved.add(entry);
                }
            });
        }

        const migrated =
            resolved.size !== saved.size ||
            Array.from(resolved).some((id) => !saved.has(id));

        return { ids: resolved, migrated };
    }

    setCards(topic: string, questions: QuizQuestion[]): void {
        this.cancelCompletionTimer();
        this.cancelPendingTransitionReset();
        this.currentTopic = topic;
        this.currentIndex = 0;
        this.lastStartBtnStateKey = '';

        this.allTopicsQuestions.set(topic, questions);
        this.topicCatalogCounts.set(topic, questions.length);

        const completionEffect = document.getElementById('cardCompletionEffect');
        if (completionEffect) {
            completionEffect.classList.remove('active');
        }

        this.cards = questions.map((q, idx) => ({
            id: q.id,
            index: idx,
            question: q.question,
            answer: q.correctAnswer >= 1 && q.correctAnswer <= q.options.length ? q.options[q.correctAnswer - 1] : ''
        }));

        const { ids, migrated } = this.resolveTopicStudiedIds(topic, questions);
        this.studiedCards = ids;

        if (migrated) {
            if (ids.size > 0) {
                this.allTopicProgress.set(topic, new Set(ids));
            } else {
                this.allTopicProgress.delete(topic);
            }
            saveStudyProgress(this.allTopicProgress);
            scheduleLearnerCloudSync('flashcard');
        }

        this.updateCardDisplay();
        this.updateProgress();
    }

    private announce(message: string): void {
        const liveRegion = document.getElementById('flashcardLiveRegion');
        if (!liveRegion) return;
        liveRegion.textContent = '';
        liveRegion.textContent = message;
    }

    flipCard(): void {
        const flashcard = document.getElementById('flashcard');
        if (!flashcard) return;

        this.cancelPendingTransitionReset();
        flashcard.style.transitionDuration = '';

        const isFlipped = flashcard.classList.toggle('flipped');
        flashcard.setAttribute('aria-pressed', isFlipped ? 'true' : 'false');

        const flipBtn = document.getElementById('flipCardBtn');
        if (flipBtn) {
            flipBtn.setAttribute('aria-pressed', isFlipped ? 'true' : 'false');
        }

        const currentCard = this.cards[this.currentIndex];
        if (currentCard) {
            if (isFlipped) {
                flashcard.setAttribute('aria-label', `Mặt sau đáp án: ${currentCard.answer}. Nhấn để quay lại mặt trước`);
                this.announce(`Đáp án: ${currentCard.answer}`);
            } else {
                flashcard.setAttribute('aria-label', `Mặt trước câu hỏi: ${currentCard.question}. Nhấn để lật xem đáp án`);
                this.announce(`Câu hỏi: ${currentCard.question}`);
            }
        }

        if (isFlipped) {
            this.markCurrentCardStudied();
        }
    }

    prevCard(): void {
        if (this.currentIndex > 0) {
            this.currentIndex--;
            this.updateCardDisplay();
        }
    }

    nextCard(): void {
        if (this.currentIndex < this.cards.length - 1) {
            this.currentIndex++;
            this.updateCardDisplay();
        }
    }

    private markCurrentCardStudied(): void {
        const currentCard = this.cards[this.currentIndex];
        if (!currentCard) return;

        if (!this.studiedCards.has(currentCard.id)) {
            this.studiedCards.add(currentCard.id);

            const frontTick = document.getElementById('frontTick');
            const backTick = document.getElementById('backTick');
            if (frontTick) frontTick.classList.add('visible');
            if (backTick) backTick.classList.add('visible');

            const completionEffect = document.getElementById('cardCompletionEffect');
            if (completionEffect) {
                this.cancelCompletionTimer();
                completionEffect.classList.add('active');
                this.completionTimerId = setTimeout(() => {
                    completionEffect.classList.remove('active');
                    this.completionTimerId = null;
                }, 400);
            }

            this.allTopicProgress.set(this.currentTopic, new Set(this.studiedCards));
            saveStudyProgress(this.allTopicProgress);
            scheduleLearnerCloudSync('flashcard');

            this.updateProgress();
        }
    }

    private updateCardDisplay(): void {
        if (this.cards.length === 0) return;
        const card = this.cards[this.currentIndex];
        const isStudied = this.studiedCards.has(card.id);
        const total = this.cards.length;
        const num = this.currentIndex + 1;

        const currentCardNum = document.getElementById('currentStudyCardNumber');
        const frontCardNum = document.getElementById('frontCardNumber');
        const backCardNum = document.getElementById('backCardNumber');
        const frontTick = document.getElementById('frontTick');
        const backTick = document.getElementById('backTick');
        const questionText = document.getElementById('flashcardQuestion');
        const questionFull = document.getElementById('flashcardQuestionFull');
        const answerText = document.getElementById('flashcardAnswer');
        const flashcard = document.getElementById('flashcard');
        const flipBtn = document.getElementById('flipCardBtn');
        const prevBtn = document.getElementById('prevCardBtn') as HTMLButtonElement | null;
        const nextBtn = document.getElementById('nextCardBtn') as HTMLButtonElement | null;
        const sessionProgress = document.getElementById('studySessionProgressFill');

        if (flashcard) {
            if (flashcard.classList.contains('flipped')) {
                // Reset flip instantaneously without forcing synchronous layout (no offsetWidth reflow).
                // Keeping transitionDuration = '0s' across the paint frame prevents back-face flash;
                // double-rAF restores the normal CSS flip transition once the front face has painted.
                flashcard.style.transition = 'none';
                flashcard.classList.remove('flipped');
                flashcard.style.transition = '';
                flashcard.style.transitionDuration = '0s';
                this.cancelPendingTransitionReset();
                if (typeof requestAnimationFrame === 'function') {
                    this.transitionResetRafId = requestAnimationFrame(() => {
                        this.transitionResetRafId = requestAnimationFrame(() => {
                            this.transitionResetRafId = null;
                            flashcard.style.transitionDuration = '';
                        });
                    });
                } else {
                    flashcard.style.transitionDuration = '';
                }
            } else {
                flashcard.classList.remove('flipped');
            }
            flashcard.setAttribute('aria-pressed', 'false');
            flashcard.setAttribute('aria-label', `Thẻ ${num}/${total}. Câu hỏi: ${card.question}. Nhấn để lật xem đáp án`);
        }
        if (flipBtn) {
            flipBtn.setAttribute('aria-pressed', 'false');
        }

        if (currentCardNum) currentCardNum.textContent = String(num);
        if (frontCardNum) frontCardNum.textContent = `${num}/${total}`;
        if (backCardNum) backCardNum.textContent = `${num}/${total}`;

        if (questionText) questionText.textContent = card.question;
        if (questionFull) questionFull.textContent = card.question;
        if (answerText) answerText.textContent = card.answer;

        this.announce(`Thẻ ${num}/${total}. Câu hỏi: ${card.question}`);

        if (frontTick) {
            frontTick.classList.toggle('visible', isStudied);
        }
        if (backTick) {
            backTick.classList.toggle('visible', isStudied);
        }

        if (prevBtn) prevBtn.disabled = this.currentIndex === 0;
        if (nextBtn) nextBtn.disabled = this.currentIndex === total - 1;

        if (sessionProgress) {
            const percent = Math.min(100, Math.round(((this.currentIndex + 1) / total) * 100));
            sessionProgress.style.width = `${percent}%`;
            const progressBar = sessionProgress.closest('[role="progressbar"]');
            if (progressBar) {
                progressBar.setAttribute('aria-valuenow', String(percent));
            }
        }
    }

    updateOverallProgress(): void {
        let totalCards = 0;
        let totalStudied = 0;

        if (this.topicCatalogCounts.size > 0) {
            this.topicCatalogCounts.forEach((count, topic) => {
                totalCards += count;
                const loadedQuestions = this.allTopicsQuestions.get(topic);
                if (loadedQuestions && loadedQuestions.length > 0) {
                    const { ids } = this.resolveTopicStudiedIds(topic, loadedQuestions);
                    totalStudied += Math.min(ids.size, count);
                } else {
                    const saved = this.allTopicProgress.get(topic);
                    if (saved) {
                        totalStudied += Math.min(saved.size, count);
                    }
                }
            });
        } else if (this.allTopicsQuestions.size > 0) {
            this.allTopicsQuestions.forEach((questions, topic) => {
                totalCards += questions.length;
                const { ids } = this.resolveTopicStudiedIds(topic, questions);
                totalStudied += Math.min(ids.size, questions.length);
            });
        } else {
            totalCards = this.cards.length;
            totalStudied = Math.min(this.studiedCards.size, totalCards);
        }

        const overallPercent = totalCards > 0 ? Math.min(100, Math.round((totalStudied / totalCards) * 100)) : 0;
        const studyProgressFill = document.getElementById('studyProgressFill');
        if (studyProgressFill) {
            studyProgressFill.style.width = `${overallPercent}%`;
            const progressBar = studyProgressFill.closest('[role="progressbar"]');
            if (progressBar) {
                progressBar.setAttribute('aria-valuenow', String(overallPercent));
            }
        }
    }

    private getUnlockTarget(total: number): number {
        if (total <= 0) return 0;
        return Math.min(Math.ceil(total * 0.7), 7);
    }

    private updateProgress(): void {
        const total = this.cards.length;
        const studied = Math.min(this.studiedCards.size, total);
        const percent = total > 0 ? Math.min(100, Math.round((studied / total) * 100)) : 0;
        const unlockTarget = this.getUnlockTarget(total);

        const studyCompletion = document.getElementById('studyCompletion');
        const startQuizBtn = document.getElementById('startQuizBtn') as HTMLButtonElement | null;

        if (studyCompletion) studyCompletion.textContent = `${percent}% đã học`;

        const isReady = total > 0 && studied >= unlockTarget;
        if (startQuizBtn) {
            startQuizBtn.disabled = !isReady;
            const remaining = isReady ? 0 : Math.max(1, unlockTarget - studied);
            const nextKey = isReady ? 'ready' : `need:${remaining}`;
            if (this.lastStartBtnStateKey !== nextKey) {
                this.lastStartBtnStateKey = nextKey;
                if (isReady) {
                    startQuizBtn.innerHTML = `${getLucideIcon('play', 'lucide-icon', 18)} <span>Bắt đầu kiểm tra</span>`;
                } else {
                    startQuizBtn.innerHTML = `${getLucideIcon('play', 'lucide-icon', 18)} <span>Bắt đầu kiểm tra (ôn thêm ${remaining} thẻ)</span>`;
                }
            }
        }

        this.updateOverallProgress();

        if (this.onProgressChange) {
            this.onProgressChange(percent, isReady);
        }
    }
}
