import '@/styles/features/quiz.css';
import '@/styles/features/flashcard.css';
import { fetchQuizData } from '@/services/sheets.service';
import {
    parseQuizRows,
    groupQuestionsByTopic,
    filterTopicSummariesByQuery,
    fetchQuizTopicsIndex,
    fetchQuizTopicQuestions,
    selectQuizQuestions,
    evaluateQuiz,
    type QuizQuestion,
    type QuizTopicSummary
} from '@/services/quiz.service';
import { FlashcardManager } from './flashcard';
import { showToast } from '@/components/toast';
import { showLoading, hideLoading } from '@/components/loading-overlay';
import { eventBus } from '@/utils/event-bus';
import { getLucideIcon } from '@/utils/icons';
import { openAccessibleModal, closeAccessibleModal } from '@/utils/modal-a11y';
import { shouldAwardQuizCertificate } from '@/services/learner-merge';
import { getLocalLearnerProfile, recordQuizAttempt } from '@/services/learner-sync.service';
import { showCertificateModal } from '@/features/games/certificate';
import { consumePendingQuizSubView, isGrammarHash, type QuizSubView } from '@/router';
import type { GrammarGuideHandle } from './grammar-guide';

const INITIAL_VISIBLE_TOPICS = 12;
const SEARCH_DEBOUNCE_MS = 180;
const RANDOM_ALL_TOPIC_NAME = 'Ngẫu nhiên tất cả chủ đề';

let allQuestions: QuizQuestion[] = [];
let topicCatalog: QuizTopicSummary[] = [];
let totalCatalogQuestions = 0;
let topicsMap = new Map<string, QuizQuestion[]>();
let currentTopic = '';
let currentQuizQuestions: QuizQuestion[] = [];
let currentQuestionIndex = 0;
let userAnswers: Array<number | null> = [];
let quizTimerId: ReturnType<typeof setInterval> | null = null;
let searchDebounceTimerId: ReturnType<typeof setTimeout> | null = null;
let timeElapsedSeconds = 0;
let isQuizActive = false;
let isLoadingQuiz = false;
let isFullBankLoaded = false;
let topicSelectionEpoch = 0;
let topicFilterQuery = '';
let showAllTopics = false;
let selectedSessionSize = 10;
let activeQuizCleanup: (() => void) | null = null;
let activeQuizSubView: QuizSubView = 'practice';
let grammarGuideHandle: GrammarGuideHandle | null = null;
let grammarLoadPromise: Promise<void> | null = null;
let issuedQuizCertId: string | undefined;
let lastQuizCertPayload: {
    topicName: string;
    score: number;
    total: number;
    percent: number;
} | null = null;

function formatTime(totalSeconds: number): string {
    const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
    const secs = String(totalSeconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
}

export async function initQuiz(): Promise<void> {
    if (activeQuizCleanup) {
        activeQuizCleanup();
        activeQuizCleanup = null;
    }

    allQuestions = [];
    topicCatalog = [];
    totalCatalogQuestions = 0;
    topicsMap = new Map<string, QuizQuestion[]>();
    currentTopic = '';
    currentQuizQuestions = [];
    currentQuestionIndex = 0;
    userAnswers = [];
    timeElapsedSeconds = 0;
    isQuizActive = false;
    isLoadingQuiz = false;
    isFullBankLoaded = false;
    topicSelectionEpoch = 0;
    topicFilterQuery = '';
    showAllTopics = false;
    selectedSessionSize = 10;
    activeQuizSubView = 'practice';
    grammarGuideHandle = null;
    grammarLoadPromise = null;
    issuedQuizCertId = undefined;
    lastQuizCertPayload = null;

    const practiceTabBtn = document.getElementById('quizModePracticeTab') as HTMLButtonElement | null;
    const grammarTabBtn = document.getElementById('quizModeGrammarTab') as HTMLButtonElement | null;
    const practiceView = document.getElementById('quizPracticeView');
    const grammarView = document.getElementById('quizGrammarView');
    const uiAbortController = new AbortController();
    let isDisposed = false;

    const topicSelection = document.getElementById('studyQuizTopicSelection');
    const topicsGrid = document.getElementById('studyQuizTopicsGrid');
    const topicSearchInput = document.getElementById('quizTopicSearchInput') as HTMLInputElement | null;
    const sessionSizeSelect = document.getElementById('quizSessionSizeSelect') as HTMLSelectElement | null;
    const randomAllBtn = document.getElementById('quizRandomAllBtn') as HTMLButtonElement | null;
    const topicSummary = document.getElementById('quizTopicSummary');
    const topicsMoreWrap = document.getElementById('quizTopicsMoreWrap');
    const topicsShowMoreBtn = document.getElementById('quizTopicsShowMoreBtn');
    const studyInterface = document.getElementById('studyInterface');
    const quizInterface = document.getElementById('quizInterface');
    const quizResult = document.getElementById('quizResult');

    const flashcardElem = document.getElementById('flashcard');
    const flipCardBtn = document.getElementById('flipCardBtn');
    const prevCardBtn = document.getElementById('prevCardBtn');
    const nextCardBtn = document.getElementById('nextCardBtn');
    const startQuizBtn = document.getElementById('startQuizBtn');
    const backToTopicsFromStudyBtn = document.getElementById('backToTopicsFromStudyBtn');
    const backToTopicsFromQuizBtn = document.getElementById('backToTopicsFromQuizBtn');

    const questionText = document.getElementById('questionText');
    const optionsContainer = document.getElementById('optionsContainer');
    const prevQuestionBtn = document.getElementById('prevQuestionBtn') as HTMLButtonElement | null;
    const nextQuestionBtn = document.getElementById('nextQuestionBtn') as HTMLButtonElement | null;
    const submitQuizBtn = document.getElementById('submitQuizBtn') as HTMLButtonElement | null;
    const quizTimer = document.getElementById('quizTimer');

    const retryQuizBtn = document.getElementById('retryQuizBtn');
    const newTopicBtn = document.getElementById('newTopicBtn');
    const shareResultBtn = document.getElementById('shareResultBtn');
    const quizCertAction = document.getElementById('quizCertAction');
    const btnClaimQuizCertificate = document.getElementById('btnClaimQuizCertificate');
    const quizExitConfirmModal = document.getElementById('quizExitConfirmModal');
    const btnCancelQuizExit = document.getElementById('btnCancelQuizExit');
    const btnConfirmQuizExit = document.getElementById('btnConfirmQuizExit');

    const flashcardManager = new FlashcardManager();

    function clearSearchDebounce(): void {
        if (searchDebounceTimerId !== null) {
            clearTimeout(searchDebounceTimerId);
            searchDebounceTimerId = null;
        }
    }

    if (sessionSizeSelect) {
        const parsed = Number.parseInt(sessionSizeSelect.value, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
            selectedSessionSize = parsed;
        }
        sessionSizeSelect.addEventListener('change', () => {
            const nextVal = Number.parseInt(sessionSizeSelect.value, 10);
            if (Number.isFinite(nextVal) && nextVal > 0) {
                selectedSessionSize = nextVal;
            }
        });
    }

    if (topicSearchInput) {
        topicSearchInput.addEventListener('input', () => {
            const nextQuery = topicSearchInput.value.trim();
            clearSearchDebounce();
            searchDebounceTimerId = setTimeout(() => {
                searchDebounceTimerId = null;
                topicFilterQuery = nextQuery;
                renderTopicGrid();
            }, SEARCH_DEBOUNCE_MS);
        });
    }

    if (randomAllBtn) {
        randomAllBtn.addEventListener('click', () => {
            void startRandomAllTopicsQuiz();
        });
    }

    if (topicsShowMoreBtn) {
        topicsShowMoreBtn.addEventListener('click', () => {
            showAllTopics = !showAllTopics;
            renderTopicGrid();
        });
    }

    function closeQuizExitConfirm(): void {
        if (!quizExitConfirmModal) return;
        quizExitConfirmModal.style.display = 'none';
        closeAccessibleModal(quizExitConfirmModal);
    }

    function openQuizExitConfirm(): void {
        if (!quizExitConfirmModal) {
            returnToTopicSelection();
            return;
        }
        quizExitConfirmModal.style.display = 'flex';
        openAccessibleModal(quizExitConfirmModal, {
            onClose: closeQuizExitConfirm,
            initialFocus: btnCancelQuizExit ?? btnConfirmQuizExit ?? undefined,
            labelledById: 'quizExitModalTitle'
        });
    }

    stopTimer();
    clearSearchDebounce();

    const ensureGrammarGuideLoaded = (): Promise<void> => {
        if (isDisposed || !grammarView) return Promise.resolve();
        if (grammarGuideHandle) return Promise.resolve();
        if (grammarLoadPromise) return grammarLoadPromise;

        const pending = (async () => {
            const { mountGrammarGuide } = await import('./grammar-guide');
            if (isDisposed || !grammarView) return;
            grammarGuideHandle = await mountGrammarGuide(grammarView);
        })();
        grammarLoadPromise = pending;
        return pending
            .catch((err: unknown) => {
                console.error('Failed to load grammar guide:', err);
                showToast('Không thể tải Cẩm nang Ngữ pháp v4.0.', 'error');
            })
            .finally(() => {
                if (grammarLoadPromise === pending) {
                    grammarLoadPromise = null;
                }
            });
    };

    const setQuizSubView = (nextView: QuizSubView): void => {
        activeQuizSubView = nextView;
        const isGrammar = nextView === 'grammar';

        if (practiceTabBtn) {
            practiceTabBtn.setAttribute('aria-selected', String(!isGrammar));
            practiceTabBtn.tabIndex = isGrammar ? -1 : 0;
            practiceTabBtn.classList.toggle('btn-secondary', isGrammar);
        }
        if (grammarTabBtn) {
            grammarTabBtn.setAttribute('aria-selected', String(isGrammar));
            grammarTabBtn.tabIndex = isGrammar ? 0 : -1;
            grammarTabBtn.classList.toggle('btn-secondary', !isGrammar);
        }
        if (practiceView) {
            practiceView.hidden = isGrammar;
        }
        if (grammarView) {
            grammarView.hidden = !isGrammar;
        }

        if (isGrammar) {
            stopTimer();
            void ensureGrammarGuideLoaded();
        } else if (topicCatalog.length === 0) {
            void loadTopicCatalog();
        } else if (isQuizActive && quizInterface && quizInterface.style.display !== 'none') {
            startTimer(false);
        }
    };

    if (practiceTabBtn) {
        practiceTabBtn.addEventListener(
            'click',
            () => {
                setQuizSubView('practice');
            },
            { signal: uiAbortController.signal }
        );
    }

    if (grammarTabBtn) {
        grammarTabBtn.addEventListener(
            'click',
            () => {
                setQuizSubView('grammar');
            },
            { signal: uiAbortController.signal }
        );
    }

    const handleTabChange = (sectionId: string): void => {
        if (sectionId === 'quiz') {
            const requestedSubView =
                consumePendingQuizSubView() ?? (isGrammarHash(window.location.hash) ? 'grammar' : null);
            if (requestedSubView === 'grammar') {
                setQuizSubView('grammar');
                return;
            }
            if (activeQuizSubView === 'grammar') {
                void ensureGrammarGuideLoaded();
                return;
            }
            if (topicCatalog.length === 0) {
                void loadTopicCatalog();
            } else if (isQuizActive && quizInterface && quizInterface.style.display !== 'none') {
                startTimer(false);
            }
        } else {
            stopTimer();
            clearSearchDebounce();
            flashcardManager.dispose();
            closeQuizExitConfirm();
        }
    };
    const unsubscribeTabChange = eventBus.on('tab:change', handleTabChange);

    if (consumePendingQuizSubView() === 'grammar' || isGrammarHash(window.location.hash)) {
        setQuizSubView('grammar');
    }

    activeQuizCleanup = () => {
        isDisposed = true;
        uiAbortController.abort();
        stopTimer();
        clearSearchDebounce();
        flashcardManager.dispose();
        unsubscribeTabChange();
        if (grammarGuideHandle) {
            grammarGuideHandle.destroy();
            grammarGuideHandle = null;
        }
        grammarLoadPromise = null;
    };

    function renderTopicErrorState(): void {
        if (!topicsGrid) return;
        topicsGrid.replaceChildren();
        if (topicsMoreWrap) topicsMoreWrap.style.display = 'none';

        const errorBox = document.createElement('div');
        errorBox.className = 'quiz-load-error';

        const msg = document.createElement('p');
        msg.textContent = 'Không thể tải dữ liệu câu hỏi. Vui lòng kiểm tra kết nối và thử lại.';

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'quiz-retry-load-btn';
        retryBtn.innerHTML = `${getLucideIcon('rotate-ccw', 'lucide-icon', 16)} <span>Thử lại</span>`;
        retryBtn.addEventListener('click', () => {
            void loadTopicCatalog();
        });

        errorBox.appendChild(msg);
        errorBox.appendChild(retryBtn);
        topicsGrid.appendChild(errorBox);
    }

    async function loadFullQuizBank(): Promise<boolean> {
        if (isFullBankLoaded && allQuestions.length > 0) {
            return true;
        }
        const rawRows = await fetchQuizData();
        const parsed = parseQuizRows(rawRows);
        if (parsed.length === 0) {
            return false;
        }
        allQuestions = parsed;
        topicsMap = groupQuestionsByTopic(allQuestions);
        isFullBankLoaded = true;
        if (topicCatalog.length === 0) {
            topicCatalog = Array.from(topicsMap.entries()).map(([name, questions], idx) => ({
                slug: '',
                name,
                sortOrder: idx + 1,
                isActive: true,
                questionCount: questions.length
            }));
        }
        totalCatalogQuestions = allQuestions.length;
        flashcardManager.setAllTopics(topicsMap);
        return true;
    }

    async function loadTopicCatalog(): Promise<void> {
        if (isLoadingQuiz) return;
        isLoadingQuiz = true;
        showLoading('Đang tải danh sách chủ đề ôn tập...');
        try {
            const topicsIndex = await fetchQuizTopicsIndex();
            if (topicsIndex && topicsIndex.topics.length > 0) {
                topicCatalog = topicsIndex.topics;
                totalCatalogQuestions = topicsIndex.totalQuestions;
                flashcardManager.setTopicCatalog(topicCatalog);
                renderTopicGrid();
                return;
            }

            const loadedFull = await loadFullQuizBank();
            if (loadedFull) {
                renderTopicGrid();
            } else {
                renderTopicErrorState();
            }
        } catch (err: unknown) {
            console.error('Failed to load quiz data:', err);
            showToast('Không thể tải dữ liệu câu hỏi.', 'error');
            renderTopicErrorState();
        } finally {
            isLoadingQuiz = false;
            hideLoading();
        }
    }

    function renderTopicGrid(): void {
        if (!topicsGrid) return;
        topicsGrid.replaceChildren();

        if (topicCatalog.length === 0) {
            renderTopicErrorState();
            return;
        }

        const filteredTopics = filterTopicSummariesByQuery(topicCatalog, topicFilterQuery);

        if (topicSummary) {
            if (topicFilterQuery) {
                topicSummary.textContent = `Hiển thị ${filteredTopics.length}/${topicCatalog.length} chủ đề`;
            } else {
                const countDisplay = totalCatalogQuestions || topicCatalog.reduce((acc, t) => acc + t.questionCount, 0);
                topicSummary.textContent = `${topicCatalog.length} chủ đề · ${countDisplay.toLocaleString('vi-VN')} câu hỏi`;
            }
        }

        if (filteredTopics.length === 0) {
            if (topicsMoreWrap) topicsMoreWrap.style.display = 'none';
            const emptyBox = document.createElement('div');
            emptyBox.className = 'quiz-load-error';

            const msg = document.createElement('p');
            msg.textContent = `Không tìm thấy chủ đề nào khớp với "${topicFilterQuery}".`;

            const clearBtn = document.createElement('button');
            clearBtn.type = 'button';
            clearBtn.className = 'quiz-retry-load-btn';
            clearBtn.textContent = 'Xóa bộ lọc';
            clearBtn.addEventListener('click', () => {
                clearSearchDebounce();
                topicFilterQuery = '';
                if (topicSearchInput) topicSearchInput.value = '';
                renderTopicGrid();
            });

            emptyBox.appendChild(msg);
            emptyBox.appendChild(clearBtn);
            topicsGrid.appendChild(emptyBox);
            return;
        }

        const shouldLimit = !topicFilterQuery && !showAllTopics && filteredTopics.length > INITIAL_VISIBLE_TOPICS;
        const visibleTopics = shouldLimit ? filteredTopics.slice(0, INITIAL_VISIBLE_TOPICS) : filteredTopics;

        const fragment = document.createDocumentFragment();
        visibleTopics.forEach((topic) => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'topic-card study-quiz-topic-card';
            if (topic.slug) {
                card.dataset.topicSlug = topic.slug;
            }

            const iconDiv = document.createElement('div');
            iconDiv.className = 'topic-icon';
            iconDiv.innerHTML = getLucideIcon('book-open', 'lucide-icon', 22);

            const title = document.createElement('h3');
            title.textContent = topic.name;

            const count = document.createElement('p');
            count.textContent = `${topic.questionCount} câu hỏi / từ vựng`;

            card.appendChild(iconDiv);
            card.appendChild(title);
            card.appendChild(count);

            card.addEventListener('click', () => {
                void selectTopic(topic);
            });

            fragment.appendChild(card);
        });

        topicsGrid.appendChild(fragment);

        if (topicsMoreWrap && topicsShowMoreBtn) {
            if (!topicFilterQuery && filteredTopics.length > INITIAL_VISIBLE_TOPICS) {
                topicsMoreWrap.style.display = 'flex';
                const remaining = filteredTopics.length - INITIAL_VISIBLE_TOPICS;
                const span = topicsShowMoreBtn.querySelector('span');
                const label = showAllTopics
                    ? 'Thu gọn danh sách chủ đề'
                    : `Xem tất cả ${filteredTopics.length} chủ đề (+${remaining})`;
                if (span) {
                    span.textContent = label;
                } else {
                    topicsShowMoreBtn.textContent = label;
                }
            } else {
                topicsMoreWrap.style.display = 'none';
            }
        }
    }

    function returnToTopicSelection(): void {
        topicSelectionEpoch++;
        closeQuizExitConfirm();
        isQuizActive = false;
        stopTimer();
        flashcardManager.dispose();
        if (studyInterface) studyInterface.style.display = 'none';
        if (quizInterface) quizInterface.style.display = 'none';
        if (quizResult) quizResult.style.display = 'none';
        if (topicSelection) topicSelection.style.display = 'block';
        flashcardManager.updateOverallProgress();
    }

    function openStudyInterfaceForTopic(topicName: string, topicQuestions: QuizQuestion[]): void {
        if (topicQuestions.length === 0) {
            showToast('Chủ đề này chưa có câu hỏi.', 'warning');
            return;
        }

        currentTopic = topicName;
        if (topicSelection) topicSelection.style.display = 'none';
        if (quizInterface) quizInterface.style.display = 'none';
        if (quizResult) quizResult.style.display = 'none';
        if (studyInterface) studyInterface.style.display = 'block';

        const topicTitle = document.getElementById('currentStudyTopicTitle');
        const totalCards = document.getElementById('totalStudyCards');
        if (topicTitle) topicTitle.textContent = `Chủ đề: ${topicName}`;
        if (totalCards) totalCards.textContent = String(topicQuestions.length);

        flashcardManager.setCards(topicName, topicQuestions);
    }

    async function selectTopic(topic: QuizTopicSummary): Promise<void> {
        isQuizActive = false;
        stopTimer();
        const topicName = topic.name;
        const cached = topicsMap.get(topicName);
        if (cached && cached.length > 0) {
            openStudyInterfaceForTopic(topicName, cached);
            return;
        }

        const requestEpoch = ++topicSelectionEpoch;
        showLoading(`Đang tải chủ đề "${topicName}"...`);
        try {
            let loadedQuestions: QuizQuestion[] | null = null;
            if (topic.slug) {
                loadedQuestions = await fetchQuizTopicQuestions(topic.slug);
            }
            if (requestEpoch !== topicSelectionEpoch) return;

            if (loadedQuestions && loadedQuestions.length > 0) {
                topicsMap.set(topicName, loadedQuestions);
                openStudyInterfaceForTopic(topicName, loadedQuestions);
                return;
            }

            const loadedFull = await loadFullQuizBank();
            if (requestEpoch !== topicSelectionEpoch) return;

            const fallbackQuestions = loadedFull ? (topicsMap.get(topicName) || []) : [];
            if (fallbackQuestions.length === 0) {
                showToast('Không thể tải câu hỏi cho chủ đề này.', 'error');
                return;
            }
            openStudyInterfaceForTopic(topicName, fallbackQuestions);
        } catch (err: unknown) {
            console.error(`Failed to load topic "${topicName}":`, err);
            showToast('Không thể tải câu hỏi cho chủ đề này.', 'error');
        } finally {
            if (requestEpoch === topicSelectionEpoch) {
                hideLoading();
            }
        }
    }

    function launchQuizWithPool(topicLabel: string, pool: QuizQuestion[]): void {
        if (pool.length === 0) {
            showToast('Chủ đề này chưa có câu hỏi.', 'warning');
            return;
        }

        currentTopic = topicLabel;
        currentQuizQuestions = selectQuizQuestions(pool, selectedSessionSize);
        currentQuestionIndex = 0;
        userAnswers = new Array(currentQuizQuestions.length).fill(null);
        isQuizActive = true;
        issuedQuizCertId = undefined;
        lastQuizCertPayload = null;
        if (quizCertAction) quizCertAction.hidden = true;

        if (topicSelection) topicSelection.style.display = 'none';
        if (studyInterface) studyInterface.style.display = 'none';
        if (quizResult) quizResult.style.display = 'none';
        if (quizInterface) quizInterface.style.display = 'block';

        const quizTopicTitle = document.getElementById('currentQuizTopicTitle');
        if (quizTopicTitle) quizTopicTitle.textContent = `Chủ đề: ${topicLabel}`;

        startTimer(true);
        displayQuestion();
    }

    async function startRandomAllTopicsQuiz(): Promise<void> {
        const requestEpoch = ++topicSelectionEpoch;
        if (!isFullBankLoaded || allQuestions.length === 0) {
            showLoading('Đang tải ngân hàng câu hỏi ngẫu nhiên...');
        }
        try {
            const loaded = await loadFullQuizBank();
            if (requestEpoch !== topicSelectionEpoch) return;
            if (!loaded || allQuestions.length === 0) {
                showToast('Không thể tải ngân hàng câu hỏi ngẫu nhiên.', 'error');
                return;
            }
            launchQuizWithPool(RANDOM_ALL_TOPIC_NAME, allQuestions);
        } catch (err: unknown) {
            console.error('Failed to load random quiz bank:', err);
            showToast('Không thể tải ngân hàng câu hỏi ngẫu nhiên.', 'error');
        } finally {
            if (requestEpoch === topicSelectionEpoch) {
                hideLoading();
            }
        }
    }

    function startQuizForCurrentTopic(): void {
        const pool = currentTopic === RANDOM_ALL_TOPIC_NAME
            ? allQuestions
            : (topicsMap.get(currentTopic) || []);
        launchQuizWithPool(currentTopic, pool);
    }

    if (flashcardElem) {
        flashcardElem.addEventListener('click', () => flashcardManager.flipCard());
        flashcardElem.addEventListener('keydown', (e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                flashcardManager.flipCard();
            }
        });
    }
    if (flipCardBtn) {
        flipCardBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            flashcardManager.flipCard();
        });
    }
    if (prevCardBtn) {
        prevCardBtn.addEventListener('click', () => flashcardManager.prevCard());
    }
    if (nextCardBtn) {
        nextCardBtn.addEventListener('click', () => flashcardManager.nextCard());
    }

    if (backToTopicsFromStudyBtn) {
        backToTopicsFromStudyBtn.addEventListener('click', () => {
            returnToTopicSelection();
        });
    }
    if (backToTopicsFromQuizBtn) {
        backToTopicsFromQuizBtn.addEventListener('click', () => {
            const hasAnswered = isQuizActive && userAnswers.some((ans) => ans !== null);
            if (hasAnswered) {
                openQuizExitConfirm();
            } else {
                returnToTopicSelection();
            }
        });
    }

    btnCancelQuizExit?.addEventListener('click', () => {
        closeQuizExitConfirm();
    });

    btnConfirmQuizExit?.addEventListener('click', () => {
        returnToTopicSelection();
    });

    quizExitConfirmModal?.addEventListener('click', (e) => {
        if (e.target === quizExitConfirmModal) {
            closeQuizExitConfirm();
        }
    });

    if (startQuizBtn) {
        startQuizBtn.addEventListener('click', () => {
            startQuizForCurrentTopic();
        });
    }

    function startTimer(reset: boolean = true): void {
        if (quizTimerId) clearInterval(quizTimerId);
        if (reset) {
            timeElapsedSeconds = 0;
            if (quizTimer) {
                quizTimer.textContent = '00:00';
            }
        }
        quizTimerId = setInterval(() => {
            timeElapsedSeconds++;
            if (quizTimer) {
                quizTimer.textContent = formatTime(timeElapsedSeconds);
            }
        }, 1000);
    }

    function stopTimer(): void {
        if (quizTimerId) {
            clearInterval(quizTimerId);
            quizTimerId = null;
        }
    }

    function updateSubmitButtonState(): void {
        if (!submitQuizBtn) return;
        const total = currentQuizQuestions.length;
        const answered = userAnswers.filter((ans) => ans !== null).length;
        const labelSpan = submitQuizBtn.querySelector('span');
        if (labelSpan) {
            labelSpan.textContent = total > 0 ? `Nộp bài (${answered}/${total})` : 'Nộp bài';
        }
        submitQuizBtn.disabled = false;
    }

    function selectOption(optIndex: number): void {
        userAnswers[currentQuestionIndex] = optIndex + 1;
        if (!optionsContainer) return;

        const optionButtons = optionsContainer.querySelectorAll<HTMLButtonElement>('.option');
        optionButtons.forEach((btn, idx) => {
            const isSelected = idx === optIndex;
            btn.classList.toggle('selected', isSelected);
            btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
            btn.tabIndex = isSelected ? 0 : -1;
        });

        updateSubmitButtonState();
    }

    function displayQuestion(): void {
        if (currentQuizQuestions.length === 0 || !questionText || !optionsContainer) return;

        const q = currentQuizQuestions[currentQuestionIndex];
        const currentQNum = document.getElementById('currentQuestionNumber');
        if (currentQNum) currentQNum.textContent = `${currentQuestionIndex + 1}/${currentQuizQuestions.length}`;

        questionText.textContent = q.question;
        optionsContainer.replaceChildren();

        const selectedAnswer = userAnswers[currentQuestionIndex];
        const activeFocusIndex = selectedAnswer !== null && selectedAnswer >= 1 && selectedAnswer <= q.options.length
            ? selectedAnswer - 1
            : 0;

        const fragment = document.createDocumentFragment();
        q.options.forEach((optText, optIndex) => {
            const optionBtn = document.createElement('button');
            optionBtn.type = 'button';
            optionBtn.setAttribute('role', 'radio');
            const isSelected = selectedAnswer === optIndex + 1;
            optionBtn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
            optionBtn.tabIndex = optIndex === activeFocusIndex ? 0 : -1;
            optionBtn.className = `option ${isSelected ? 'selected' : ''}`;

            const labelSpan = document.createElement('span');
            labelSpan.className = 'option-label';
            labelSpan.textContent = `${String.fromCharCode(65 + optIndex)}. `;

            const textSpan = document.createElement('span');
            textSpan.className = 'option-text';
            textSpan.textContent = optText;

            optionBtn.appendChild(labelSpan);
            optionBtn.appendChild(textSpan);

            optionBtn.addEventListener('click', () => {
                selectOption(optIndex);
            });

            optionBtn.addEventListener('keydown', (e: KeyboardEvent) => {
                const optionButtons = Array.from(optionsContainer.querySelectorAll<HTMLButtonElement>('.option'));
                const count = optionButtons.length;
                if (count === 0) return;

                if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    const nextIdx = (optIndex + 1) % count;
                    selectOption(nextIdx);
                    optionButtons[nextIdx]?.focus();
                } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                    e.preventDefault();
                    const prevIdx = (optIndex - 1 + count) % count;
                    selectOption(prevIdx);
                    optionButtons[prevIdx]?.focus();
                } else if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    selectOption(optIndex);
                }
            });

            fragment.appendChild(optionBtn);
        });

        optionsContainer.appendChild(fragment);

        if (prevQuestionBtn) prevQuestionBtn.disabled = currentQuestionIndex === 0;
        if (nextQuestionBtn) nextQuestionBtn.disabled = currentQuestionIndex === currentQuizQuestions.length - 1;
        updateSubmitButtonState();
    }

    if (prevQuestionBtn) {
        prevQuestionBtn.addEventListener('click', () => {
            if (currentQuestionIndex > 0) {
                currentQuestionIndex--;
                displayQuestion();
            }
        });
    }

    if (nextQuestionBtn) {
        nextQuestionBtn.addEventListener('click', () => {
            if (currentQuestionIndex < currentQuizQuestions.length - 1) {
                currentQuestionIndex++;
                displayQuestion();
            }
        });
    }

    if (submitQuizBtn) {
        submitQuizBtn.addEventListener('click', () => {
            const firstUnansweredIndex = userAnswers.findIndex((ans) => ans === null);
            if (firstUnansweredIndex !== -1) {
                currentQuestionIndex = firstUnansweredIndex;
                displayQuestion();
                showToast(`Vui lòng trả lời câu ${firstUnansweredIndex + 1} trước khi nộp bài!`, 'warning');
                return;
            }
            isQuizActive = false;
            stopTimer();
            showQuizResults();
        });
    }

    function showQuizResults(): void {
        const answersAsNumbers = userAnswers.map((a) => a ?? -1);
        const { score, total, title, description, details } = evaluateQuiz(currentQuizQuestions, answersAsNumbers);

        const matchedTopic = topicCatalog.find((t) => t.name === currentTopic);
        recordQuizAttempt({
            topicSlug: matchedTopic?.slug || '',
            topicName: currentTopic || 'Tổng hợp',
            score,
            total,
            durationSeconds: timeElapsedSeconds
        });

        issuedQuizCertId = undefined;
        const percent = total > 0 ? Math.round((score / total) * 100) : 0;
        const canAwardCert = shouldAwardQuizCertificate(score, total);
        lastQuizCertPayload = canAwardCert
            ? {
                topicName: currentTopic || 'Tổng hợp',
                score,
                total,
                percent
            }
            : null;
        if (quizCertAction) {
            quizCertAction.hidden = !canAwardCert;
        }

        if (quizInterface) quizInterface.style.display = 'none';
        if (quizResult) quizResult.style.display = 'block';

        const finalScore = document.getElementById('finalScore');
        const maxScore = document.getElementById('maxScore');
        const resultTopic = document.getElementById('resultTopic');
        const resultTime = document.getElementById('resultTime');
        const resultTitle = document.getElementById('resultTitle');
        const resultDesc = document.getElementById('resultDescription');
        const resultDetails = document.getElementById('resultDetails');

        if (finalScore) finalScore.textContent = String(score);
        if (maxScore) maxScore.textContent = `/${total}`;
        if (resultTopic) resultTopic.textContent = `Chủ đề: ${currentTopic}`;
        if (resultTime) resultTime.textContent = `Thời gian hoàn thành: ${formatTime(timeElapsedSeconds)}`;
        if (resultTitle) resultTitle.textContent = title;
        if (resultDesc) resultDesc.textContent = description;

        if (resultDetails) {
            resultDetails.replaceChildren();
            const fragment = document.createDocumentFragment();

            details.forEach((item, idx) => {
                const itemDiv = document.createElement('div');
                itemDiv.className = `result-detail-item ${item.isCorrect ? 'correct' : 'incorrect'}`;

                const qTitle = document.createElement('strong');
                qTitle.textContent = `Câu ${idx + 1}: ${item.question}`;

                const userAns = document.createElement('p');
                const userChoice = (item.userAnswer !== null && item.userAnswer > 0)
                    ? (item.options[item.userAnswer - 1] || 'Chưa trả lời')
                    : 'Chưa trả lời';
                userAns.textContent = `Bạn chọn: ${userChoice}`;

                const correctAns = document.createElement('p');
                correctAns.textContent = `Đáp án đúng: ${item.options[item.correctAnswer - 1] || ''}`;

                itemDiv.appendChild(qTitle);
                itemDiv.appendChild(userAns);
                itemDiv.appendChild(correctAns);

                if (item.explanation) {
                    const expEl = document.createElement('p');
                    expEl.style.fontSize = '0.85rem';
                    expEl.style.opacity = '0.85';
                    expEl.textContent = item.explanation;
                    itemDiv.appendChild(expEl);
                }

                fragment.appendChild(itemDiv);
            });

            resultDetails.appendChild(fragment);
        }
    }

    if (btnClaimQuizCertificate) {
        btnClaimQuizCertificate.addEventListener('click', () => {
            if (!lastQuizCertPayload) return;
            const studentName = getLocalLearnerProfile().displayName;
            const certId = showCertificateModal({
                studentName,
                gameTitle: lastQuizCertPayload.topicName,
                score: lastQuizCertPayload.score,
                level: 1,
                sourceType: 'quiz',
                totalQuestions: lastQuizCertPayload.total,
                percent: lastQuizCertPayload.percent,
                id: issuedQuizCertId,
                persist: !issuedQuizCertId
            });
            if (!issuedQuizCertId && certId) {
                issuedQuizCertId = certId;
            }
        });
    }

    if (retryQuizBtn) {
        retryQuizBtn.addEventListener('click', () => {
            stopTimer();
            startQuizForCurrentTopic();
        });
    }

    if (newTopicBtn) {
        newTopicBtn.addEventListener('click', () => {
            returnToTopicSelection();
        });
    }

    if (shareResultBtn) {
        shareResultBtn.addEventListener('click', () => {
            if (navigator.share) {
                navigator.share({
                    title: 'Kết quả học tiếng Xơ Đăng',
                    text: `Tôi vừa hoàn thành bài kiểm tra chủ đề "${currentTopic}" trên Từ Điển Xơ Đăng!`,
                    url: window.location.href
                }).catch(() => {});
            } else if (navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(window.location.href)
                    .then(() => showToast('Đã sao chép liên kết vào bộ nhớ tạm!', 'info'))
                    .catch(() => showToast('Không thể sao chép liên kết.', 'error'));
            } else {
                showToast('Trình duyệt không hỗ trợ chia sẻ hoặc sao chép liên kết.', 'warning');
            }
        });
    }
}
