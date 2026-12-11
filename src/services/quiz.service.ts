import { APP_CONFIG } from '@/shared/constants/config';

export type QuizQuestionType = 'vi_to_xd' | 'xd_to_vi' | 'fill_example' | 'topic_usage';

export interface QuizTopicSummary {
    slug: string;
    name: string;
    description?: string;
    sortOrder?: number;
    isActive?: boolean;
    questionCount: number;
    entryCount?: number;
}

export interface QuizTopicsIndexPayload {
    version?: number;
    generatedAt?: string;
    totalTopics: number;
    totalQuestions: number;
    topics: QuizTopicSummary[];
}

export interface QuizQuestion {
    id: string;
    question: string;
    options: string[];
    correctAnswer: number;
    topic: string;
    questionType?: QuizQuestionType;
    difficulty?: 1 | 2 | 3;
    explanation?: string;
}

export interface QuizEvaluationItem {
    question: string;
    userAnswer: number | null;
    correctAnswer: number;
    options: string[];
    isCorrect: boolean;
    explanation?: string;
}

export interface QuizSummary {
    score: number;
    total: number;
    percentage: number;
    title: string;
    description: string;
    details: QuizEvaluationItem[];
}

const VALID_QUESTION_TYPES = new Set<QuizQuestionType>([
    'vi_to_xd',
    'xd_to_vi',
    'fill_example',
    'topic_usage'
]);

function parseRawCorrectSlot(rawAnswer: string | undefined): number | null {
    const normalized = (rawAnswer ?? '').trim().toUpperCase();
    if (/^[A-D]$/.test(normalized)) {
        return normalized.charCodeAt(0) - 65;
    }
    if (/^[1-4]$/.test(normalized)) {
        return Number.parseInt(normalized, 10) - 1;
    }
    return null;
}

function normalizeSearchToken(input: string): string {
    return input
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

export function parseQuizRows(rows: string[][]): QuizQuestion[] {
    const questions: QuizQuestion[] = [];
    rows.forEach((row, index) => {
        const question = (row[1] ?? '').trim();
        const validEntries = [row[2], row[3], row[4], row[5]]
            .map((opt, slot) => ({ slot, text: (opt ?? '').trim() }))
            .filter((entry) => entry.text.length > 0);
        if (!question || validEntries.length < 2) return;

        const rawSlot = parseRawCorrectSlot(row[6]);
        if (rawSlot === null) return;

        const mappedIndex = validEntries.findIndex((entry) => entry.slot === rawSlot);
        if (mappedIndex === -1) return;

        const rawId = (row[0] ?? '').trim();
        const id = rawId || String(index + 1);
        const topic = (row[7] ?? '').trim() || 'Khác';

        const parsedQuestion: QuizQuestion = {
            id,
            question,
            options: validEntries.map((entry) => entry.text),
            correctAnswer: mappedIndex + 1,
            topic
        };

        const rawType = (row[8] ?? '').trim() as QuizQuestionType;
        if (VALID_QUESTION_TYPES.has(rawType)) {
            parsedQuestion.questionType = rawType;
        }

        const rawDiff = Number.parseInt((row[9] ?? '').trim(), 10);
        if (rawDiff === 1 || rawDiff === 2 || rawDiff === 3) {
            parsedQuestion.difficulty = rawDiff;
        }

        const rawExplanation = (row[10] ?? '').trim();
        if (rawExplanation) {
            parsedQuestion.explanation = rawExplanation;
        }

        questions.push(parsedQuestion);
    });
    return questions;
}

export function groupQuestionsByTopic(questions: QuizQuestion[]): Map<string, QuizQuestion[]> {
    const topics = new Map<string, QuizQuestion[]>();
    for (const q of questions) {
        const topic = q.topic || 'Khác';
        if (!topics.has(topic)) {
            topics.set(topic, []);
        }
        topics.get(topic)!.push(q);
    }
    return topics;
}

export function filterTopicsByQuery(
    topicsMap: Map<string, QuizQuestion[]>,
    query: string
): Array<[string, QuizQuestion[]]> {
    const entries = Array.from(topicsMap.entries());
    const needle = normalizeSearchToken(query);
    if (!needle) {
        return entries;
    }
    return entries.filter(([topicName]) => normalizeSearchToken(topicName).includes(needle));
}

export function filterTopicSummariesByQuery(
    topics: QuizTopicSummary[],
    query: string
): QuizTopicSummary[] {
    const needle = normalizeSearchToken(query);
    if (!needle) {
        return topics;
    }
    return topics.filter((topic) => normalizeSearchToken(topic.name).includes(needle));
}

const VALID_TOPIC_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
let cachedTopicsIndex: QuizTopicsIndexPayload | null = null;
let inflightTopicsIndex: Promise<QuizTopicsIndexPayload | null> | null = null;
const cachedTopicQuestions = new Map<string, QuizQuestion[]>();
const inflightTopicQuestions = new Map<string, Promise<QuizQuestion[] | null>>();

export function clearQuizTopicCache(): void {
    cachedTopicsIndex = null;
    inflightTopicsIndex = null;
    cachedTopicQuestions.clear();
    inflightTopicQuestions.clear();
}

async function fetchStaticQuizJson<T>(relativePath: string): Promise<T | null> {
    if (typeof fetch !== 'function') return null;
    const cleanRel = relativePath.replace(/^\/+/, '');
    const url = `${APP_CONFIG.DATA_BASE_URL}/${cleanRel}`;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timerId = controller
        ? setTimeout(() => controller.abort(), APP_CONFIG.REQUEST_TIMEOUT_MS)
        : null;
    try {
        const res = await fetch(url, {
            method: 'GET',
            ...(controller ? { signal: controller.signal } : {})
        });
        if (!res || !res.ok) return null;
        return (await res.json()) as T;
    } catch {
        return null;
    } finally {
        if (timerId !== null) clearTimeout(timerId);
    }
}

export async function fetchQuizTopicsIndex(): Promise<QuizTopicsIndexPayload | null> {
    if (cachedTopicsIndex) return cachedTopicsIndex;
    if (inflightTopicsIndex) return inflightTopicsIndex;

    const pending = (async (): Promise<QuizTopicsIndexPayload | null> => {
        const raw = await fetchStaticQuizJson<QuizTopicsIndexPayload>('topics.json');
        if (!raw || !Array.isArray(raw.topics) || raw.topics.length === 0) {
            return null;
        }
        const validTopics: QuizTopicSummary[] = raw.topics
            .filter(
                (t): t is QuizTopicSummary =>
                    Boolean(t) &&
                    typeof t.slug === 'string' &&
                    VALID_TOPIC_SLUG_RE.test(t.slug) &&
                    typeof t.name === 'string' &&
                    t.name.trim().length > 0 &&
                    typeof t.questionCount === 'number' &&
                    t.questionCount > 0 &&
                    t.isActive !== false
            )
            .map((t) => ({
                slug: t.slug,
                name: t.name.normalize('NFC').trim(),
                description: typeof t.description === 'string' ? t.description.normalize('NFC').trim() : undefined,
                sortOrder: typeof t.sortOrder === 'number' ? t.sortOrder : undefined,
                isActive: true,
                questionCount: t.questionCount,
                entryCount: typeof t.entryCount === 'number' ? t.entryCount : undefined
            }));

        if (validTopics.length === 0) return null;

        const payload: QuizTopicsIndexPayload = {
            version: raw.version,
            generatedAt: raw.generatedAt,
            totalTopics: validTopics.length,
            totalQuestions:
                typeof raw.totalQuestions === 'number' && raw.totalQuestions > 0
                    ? raw.totalQuestions
                    : validTopics.reduce((sum, item) => sum + item.questionCount, 0),
            topics: validTopics
        };
        cachedTopicsIndex = payload;
        return payload;
    })();

    inflightTopicsIndex = pending;
    return pending.finally(() => {
        if (inflightTopicsIndex === pending) {
            inflightTopicsIndex = null;
        }
    });
}

export async function fetchQuizTopicQuestions(slug: string): Promise<QuizQuestion[] | null> {
    const cleanSlug = (slug || '').trim().toLowerCase();
    if (!VALID_TOPIC_SLUG_RE.test(cleanSlug)) return null;

    const cached = cachedTopicQuestions.get(cleanSlug);
    if (cached) return cached;

    const inflight = inflightTopicQuestions.get(cleanSlug);
    if (inflight) return inflight;

    const pending = (async (): Promise<QuizQuestion[] | null> => {
        const rawRows = await fetchStaticQuizJson<string[][]>(`quiz-topics/${cleanSlug}.json`);
        if (!Array.isArray(rawRows) || rawRows.length === 0) {
            return null;
        }
        const parsed = parseQuizRows(rawRows);
        if (parsed.length === 0) return null;
        cachedTopicQuestions.set(cleanSlug, parsed);
        return parsed;
    })();

    inflightTopicQuestions.set(cleanSlug, pending);
    return pending.finally(() => {
        if (inflightTopicQuestions.get(cleanSlug) === pending) {
            inflightTopicQuestions.delete(cleanSlug);
        }
    });
}

export function normalizeQuizSessionLength(requested: number, available: number): number {
    if (available <= 0) return 0;
    const safeRequested = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : 10;
    return Math.min(safeRequested, available);
}

export function shuffleQuestionOptions(question: QuizQuestion): QuizQuestion {
    if (question.options.length <= 1) {
        return {
            ...question,
            options: [...question.options],
            correctAnswer: 1
        };
    }

    const indexed = question.options.map((text, idx) => ({
        text,
        isCorrect: idx + 1 === question.correctAnswer
    }));

    for (let i = indexed.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
    }

    const newCorrectIndex = indexed.findIndex((item) => item.isCorrect);
    return {
        ...question,
        options: indexed.map((item) => item.text),
        correctAnswer: newCorrectIndex >= 0 ? newCorrectIndex + 1 : 1
    };
}

export function selectQuizQuestions(pool: QuizQuestion[], count: number = 10): QuizQuestion[] {
    const targetCount = normalizeQuizSessionLength(count, pool.length);
    if (targetCount === 0) return [];
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const selected = shuffled.length <= targetCount ? shuffled : shuffled.slice(0, targetCount);
    return selected.map(shuffleQuestionOptions);
}

export function evaluateQuiz(
    questions: QuizQuestion[],
    userAnswers: (number | null)[]
): QuizSummary {
    let score = 0;
    const details: QuizEvaluationItem[] = [];

    questions.forEach((question, index) => {
        const userAnswer = userAnswers[index] ?? null;
        const isCorrect = userAnswer === question.correctAnswer;

        if (isCorrect) {
            score++;
        }

        const detail: QuizEvaluationItem = {
            question: question.question,
            userAnswer,
            correctAnswer: question.correctAnswer,
            options: question.options,
            isCorrect
        };
        if (question.explanation) {
            detail.explanation = question.explanation;
        }
        details.push(detail);
    });

    const total = questions.length;
    const percentage = total > 0 ? Math.round((score / total) * 100) : 0;

    let title = '';
    let description = '';

    if (total > 0 && percentage === 100) {
        title = 'Xuất sắc!';
        description = 'Bạn đã trả lời đúng tất cả các câu hỏi!';
    } else if (percentage >= 80) {
        title = 'Rất tốt!';
        description = 'Bạn đã nắm rất vững kiến thức phần này.';
    } else if (percentage >= 60) {
        title = 'Khá tốt!';
        description = 'Bạn đã vượt qua bài kiểm tra. Hãy ôn tập thêm để đạt điểm cao hơn!';
    } else {
        title = 'Cần cố gắng thêm!';
        description = 'Hãy xem lại các câu trả lời sai và ôn tập lại nhé!';
    }

    return {
        score,
        total,
        percentage,
        title,
        description,
        details
    };
}
