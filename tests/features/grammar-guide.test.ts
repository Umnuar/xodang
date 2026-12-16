import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearGrammarCache } from '@/services/grammar.service';
import { mountGrammarGuide } from '@/features/quiz/grammar-guide';
import { initQuiz } from '@/features/quiz/quiz';
import quizHtml from '@/features/quiz/quiz.html?raw';
import { eventBus } from '@/utils/event-bus';

const REPO_ROOT = path.resolve(__dirname, '../..');
const REAL_GRAMMAR_JSON = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'public/data/grammar-v4.json'), 'utf8')
);
const GRAMMAR_CSS_SOURCE = fs.readFileSync(
    path.join(REPO_ROOT, 'src/styles/features/grammar-guide.css'),
    'utf8'
);

function mockGrammarFetchOnceOrAlways(payload: unknown | null): ReturnType<typeof vi.fn> {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('grammar-v4.json')) {
            if (payload === null) {
                return { ok: false, status: 503, json: async () => null } as Response;
            }
            return {
                ok: true,
                status: 200,
                json: async () => payload
            } as Response;
        }
        return {
            ok: false,
            status: 404,
            json: async () => null
        } as Response;
    });
    vi.stubGlobal('fetch', mockFetch);
    return mockFetch;
}

describe('Cẩm nang Ngữ pháp Tiếng Xơ Đăng v4.0 (lazy UI in #quiz)', () => {
    beforeEach(() => {
        clearGrammarCache();
        eventBus.clear();
        window.location.hash = '';
        document.body.innerHTML = '';
    });

    afterEach(() => {
        clearGrammarCache();
        eventBus.clear();
        window.location.hash = '';
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('complies with low-end CSS guardrails (0 backdrop-filter, 0 transition: all)', () => {
        expect(GRAMMAR_CSS_SOURCE).not.toMatch(/backdrop-filter\s*:/i);
        expect(GRAMMAR_CSS_SOURCE).not.toMatch(/transition\s*:\s*all\b/i);
        expect(GRAMMAR_CSS_SOURCE).toContain('[data-theme=\'dark\']');
        expect(GRAMMAR_CSS_SOURCE).toContain('body.lite-mode');
        expect(GRAMMAR_CSS_SOURCE).toContain('.grammar-table-wrap');
        expect(GRAMMAR_CSS_SOURCE).toContain('overflow-x: auto');
    });

    it('renders all 12 chapters, 4 KPI cards, 12 diachronic years, and 24 modern terminology patterns from real grammar-v4.json', async () => {
        mockGrammarFetchOnceOrAlways(REAL_GRAMMAR_JSON);
        const host = document.createElement('div');
        document.body.appendChild(host);

        const handle = await mountGrammarGuide(host);

        // 4 KPI cards
        const kpiCards = host.querySelectorAll('.grammar-kpi-card');
        expect(kpiCards).toHaveLength(4);
        const kpiText = host.querySelector('.grammar-kpi-grid')?.textContent || '';
        expect(kpiText).toContain('42.013');
        expect(kpiText).toContain('331.777');
        expect(kpiText).toContain('11,61 triệu');
        expect(kpiText).toContain('72 quy tắc');
        expect(kpiText).toContain('2015–2026');

        // 12 grammar chapters (Chapter 1 open by default)
        const chapters = host.querySelectorAll<HTMLDetailsElement>('.grammar-chapter');
        expect(chapters).toHaveLength(12);
        expect(chapters[0].open).toBe(true);
        expect(chapters[1].open).toBe(false);

        // 12 diachronic years (2015 -> 2026, 26,04% -> 100,00%)
        const yearRows = host.querySelectorAll('.grammar-diachronic-row');
        expect(yearRows).toHaveLength(12);
        expect(yearRows[0].textContent).toContain('2015');
        expect(yearRows[0].textContent).toContain('26,04%');
        expect(yearRows[11].textContent).toContain('2026');
        expect(yearRows[11].textContent).toContain('100,00%');

        // 24 modern terminology patterns
        const termCards = host.querySelectorAll('.grammar-term-card');
        expect(termCards).toHaveLength(24);
        expect(termCards[0].textContent).toContain('kong pơlê');

        handle.destroy();
        expect(host.children).toHaveLength(0);
    });

    it('filters chapters by Vietnamese diacriticless search, Xơ Đăng forms (tơdroăng, ôh tá, châ), and 5 group chips', async () => {
        mockGrammarFetchOnceOrAlways(REAL_GRAMMAR_JSON);
        const host = document.createElement('div');
        document.body.appendChild(host);

        const handle = await mountGrammarGuide(host);
        const searchInput = host.querySelector<HTMLInputElement>('#grammarSearchInput');
        expect(searchInput).not.toBeNull();

        const runSearch = (query: string) => {
            searchInput!.value = query;
            searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
            return Array.from(host.querySelectorAll<HTMLDetailsElement>('.grammar-chapter'));
        };

        // Xơ Đăng term: tơdroăng
        const todroangMatches = runSearch('tơdroăng');
        expect(todroangMatches.length).toBeGreaterThan(0);
        expect(todroangMatches.every((el) => el.open)).toBe(true);

        // Xơ Đăng term: ôh tá (negation chapter)
        const ohTaMatches = runSearch('ôh tá');
        expect(ohTaMatches.some((el) => el.dataset.chapterId === 'phu-dinh-nghi-van')).toBe(true);

        // Xơ Đăng term: châ (passive / VP chapter)
        const chaMatches = runSearch('châ');
        expect(chaMatches.some((el) => el.dataset.chapterId === 'cum-dong-tu-tam-bi-dong')).toBe(true);

        // Vietnamese diacriticless search: "bi dong" -> matches "Bị động"
        const biDongMatches = runSearch('bi dong');
        expect(biDongMatches.some((el) => el.dataset.chapterId === 'cum-dong-tu-tam-bi-dong')).toBe(true);

        // Clear search
        const clearBtn = host.querySelector<HTMLButtonElement>('.grammar-clear-btn');
        expect(clearBtn?.hidden).toBe(false);
        clearBtn?.click();
        expect(host.querySelectorAll('.grammar-chapter')).toHaveLength(12);

        // Group filter chips (5 chips total)
        const groupChips = host.querySelectorAll<HTMLButtonElement>('[data-grammar-group]');
        expect(groupChips).toHaveLength(5);

        const amViChip = host.querySelector<HTMLButtonElement>('[data-grammar-group="am-vi"]');
        amViChip?.click();
        const amViChapters = host.querySelectorAll<HTMLDetailsElement>('.grammar-chapter');
        expect(amViChapters).toHaveLength(2);
        expect(Array.from(amViChapters).every((c) => c.dataset.chapterCategory === 'am-vi')).toBe(true);

        const phongCachChip = host.querySelector<HTMLButtonElement>('[data-grammar-group="phong-cach"]');
        phongCachChip?.click();
        expect(host.querySelectorAll('.grammar-chapter')).toHaveLength(2);

        const allChip = host.querySelector<HTMLButtonElement>('[data-grammar-group="all"]');
        allChip?.click();
        expect(host.querySelectorAll('.grammar-chapter')).toHaveLength(12);

        handle.destroy();
    });

    it('lazy-loads grammar guide exactly once on #quiz tab switch without duplicating DOM or listeners', async () => {
        const mockFetch = mockGrammarFetchOnceOrAlways(REAL_GRAMMAR_JSON);
        document.body.innerHTML = quizHtml;

        await initQuiz();

        const practiceTab = document.getElementById('quizModePracticeTab') as HTMLButtonElement;
        const grammarTab = document.getElementById('quizModeGrammarTab') as HTMLButtonElement;
        const practiceView = document.getElementById('quizPracticeView') as HTMLElement;
        const grammarView = document.getElementById('quizGrammarView') as HTMLElement;

        // Before clicking Grammar tab: grammar-v4.json is NOT fetched
        const grammarFetchCount = () =>
            mockFetch.mock.calls.filter((args) => String(args[0]).includes('grammar-v4.json')).length;
        expect(grammarFetchCount()).toBe(0);
        expect(grammarView.hidden).toBe(true);
        expect(practiceView.hidden).toBe(false);

        // Click Grammar tab -> lazy loads once
        grammarTab.click();
        await vi.waitFor(() => {
            expect(grammarView.querySelectorAll('.grammar-chapter')).toHaveLength(12);
        });
        expect(grammarFetchCount()).toBe(1);
        expect(grammarView.hidden).toBe(false);
        expect(practiceView.hidden).toBe(true);
        expect(grammarTab.getAttribute('aria-selected')).toBe('true');
        expect(practiceTab.getAttribute('aria-selected')).toBe('false');

        // Toggle back and forth 3 times -> still single fetch and single .grammar-guide root
        practiceTab.click();
        expect(grammarView.hidden).toBe(true);
        expect(practiceView.hidden).toBe(false);

        grammarTab.click();
        practiceTab.click();
        grammarTab.click();
        await Promise.resolve();

        expect(grammarFetchCount()).toBe(1);
        expect(grammarView.querySelectorAll('.grammar-guide')).toHaveLength(1);
        expect(grammarView.querySelectorAll('.grammar-chapter')).toHaveLength(12);

        // Direct hash entry #ngu-phap activates Grammar tab automatically
        window.location.hash = '#ngu-phap';
        practiceTab.click();
        eventBus.emit('tab:change', 'quiz');
        await Promise.resolve();
        expect(grammarView.hidden).toBe(false);
        expect(grammarTab.getAttribute('aria-selected')).toBe('true');
    });

    it('renders offline/error fallback with retry button when fetchGrammarV4() returns null', async () => {
        mockGrammarFetchOnceOrAlways(null);
        const host = document.createElement('div');
        document.body.appendChild(host);

        const handle = await mountGrammarGuide(host);

        expect(host.querySelector('.grammar-status-box')).not.toBeNull();
        expect(host.textContent).toContain('Chưa thể tải Cẩm nang Ngữ pháp v4.0');
        const retryBtn = host.querySelector<HTMLButtonElement>('.grammar-retry-btn');
        expect(retryBtn?.textContent).toBe('Thử tải lại');

        // Switch mock to succeed and click retry
        mockGrammarFetchOnceOrAlways(REAL_GRAMMAR_JSON);
        retryBtn?.click();
        await vi.waitFor(() => {
            expect(host.querySelectorAll('.grammar-chapter')).toHaveLength(12);
        });

        handle.destroy();
    });
});
