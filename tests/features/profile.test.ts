import * as nodeFs from 'fs';
import * as nodePath from 'path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import navbarHtml from '@/components/navbar/navbar.html?raw';
import { initNavbar } from '@/components/navbar/navbar';
import profileHtml from '@/features/profile/profile.html?raw';
import { initProfile, refreshProfileView } from '@/features/profile/profile';
import { closeLearnerAuthModal } from '@/features/profile/profile-auth-modal';
import { closeCertificateModal } from '@/features/games/certificate';
import { exportLearnerBackupJson } from '@/services/learner-sync.service';
import { APP_CONFIG } from '@/shared/constants/config';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { eventBus } from '@/utils/event-bus';

function installMemoryStorage(): void {
    const createMockStorage = (): Storage => {
        const map = new Map<string, string>();
        return {
            get length() {
                return map.size;
            },
            clear: () => map.clear(),
            getItem: (k: string) => map.get(k) ?? null,
            key: (i: number) => Array.from(map.keys())[i] ?? null,
            removeItem: (k: string) => {
                map.delete(k);
            },
            setItem: (k: string, v: string) => {
                map.set(k, String(v));
            }
        };
    };
    Object.defineProperty(window, 'localStorage', {
        value: createMockStorage(),
        configurable: true,
        writable: true
    });
    Object.defineProperty(window, 'sessionStorage', {
        value: createMockStorage(),
        configurable: true,
        writable: true
    });
}

const SAMPLE_TOPICS_INDEX = {
    version: 1,
    totalTopics: 2,
    totalQuestions: 20,
    topics: [
        { slug: 'gia-dinh', name: 'Gia đình', questionCount: 10, entryCount: 10 },
        { slug: 'thien-nhien', name: 'Thiên nhiên', questionCount: 10, entryCount: 10 }
    ]
};

describe('Steps 7-9 — Learner Profile Hub, Auth Modal, Navbar & Certificates', () => {
    const origUrl = APP_CONFIG.SUPABASE_URL;
    const origKey = APP_CONFIG.SUPABASE_ANON_KEY;

    beforeEach(() => {
        installMemoryStorage();
        eventBus.clear();
        closeLearnerAuthModal();
        closeCertificateModal();
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = '';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = '';

        document.body.innerHTML = `<div id="toastContainer"></div>${navbarHtml}<main>${profileHtml}</main>`;
        initNavbar();

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                if (String(input).includes('topics.json')) {
                    return {
                        ok: true,
                        json: async () => SAMPLE_TOPICS_INDEX
                    } as Response;
                }
                return { ok: false, status: 404, json: async () => ({}) } as Response;
            })
        );
    });

    afterEach(() => {
        closeLearnerAuthModal();
        closeCertificateModal();
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = origUrl;
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = origKey;
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('renders guest profile with KPIs, 32-topic progress, and switches cleanly across all 3 tabs', async () => {
        window.localStorage.setItem(
            STORAGE_KEYS.STUDY_PROGRESS_BY_TOPIC,
            JSON.stringify({ 'Gia đình': ['c1', 'c2', 'c3'] })
        );
        window.localStorage.setItem(
            STORAGE_KEYS.LEARNER_QUIZ_ATTEMPTS,
            JSON.stringify([
                {
                    id: 'qa_1',
                    topicSlug: 'gia-dinh',
                    topicName: 'Gia đình',
                    score: 9,
                    total: 10,
                    percent: 90,
                    durationSeconds: 45,
                    completedAt: Date.now()
                }
            ])
        );

        await initProfile();

        expect(document.getElementById('profileDisplayName')?.textContent).toBe('Người học Xơ Đăng');
        expect(document.getElementById('profileSyncBadge')?.textContent).toBe('Lưu trên máy');
        expect(document.getElementById('profileKpiCards')?.textContent).toBe('3');
        expect(document.getElementById('profileKpiQuizzes')?.textContent).toBe('1');
        expect(document.getElementById('profileKpiQuizBest')?.textContent).toContain('90%');
        expect(document.querySelectorAll('.profile-topic-card').length).toBeGreaterThanOrEqual(2);

        // Switch across 3 tabs
        const certsTab = document.getElementById('profileTabCerts') as HTMLButtonElement;
        const historyTab = document.getElementById('profileTabHistory') as HTMLButtonElement;
        const progressTab = document.getElementById('profileTabProgress') as HTMLButtonElement;

        certsTab.click();
        expect(document.getElementById('profilePanelCerts')?.hidden).toBe(false);
        expect(document.getElementById('profilePanelProgress')?.hidden).toBe(true);

        historyTab.click();
        expect(document.getElementById('profilePanelHistory')?.hidden).toBe(false);
        expect(document.querySelectorAll('.profile-history-item')).toHaveLength(1);
        expect(document.querySelectorAll('.profile-badge-card').length).toBeGreaterThanOrEqual(5);

        progressTab.click();
        expect(document.getElementById('profilePanelProgress')?.hidden).toBe(false);
    });

    it('escapes malicious XSS payloads in displayName, certificate titles, and quiz history', async () => {
        const maliciousName = '<img src=x onerror=alert(1)> Học viên';
        const maliciousTitle = '<script>window.__xss=1</script> Chủ đề';
        window.localStorage.setItem(
            STORAGE_KEYS.LEARNER_PROFILE,
            JSON.stringify({
                userId: null,
                email: '',
                displayName: maliciousName,
                avatarColor: '#1e7e48',
                updatedAt: Date.now()
            })
        );
        window.localStorage.setItem(
            STORAGE_KEYS.GAME_CERTIFICATES,
            JSON.stringify([
                {
                    id: 'cert_xss_1',
                    certCode: 'XEDANG-EDU-XSS001',
                    sourceType: 'quiz',
                    title: maliciousTitle,
                    gameTitle: maliciousTitle,
                    studentName: maliciousName,
                    score: 90,
                    level: 1,
                    date: '12/12/2026',
                    timestamp: Date.now()
                }
            ])
        );

        await initProfile();
        const section = document.getElementById('profile')!;
        expect(section.querySelector('img')).toBeNull();
        expect(section.querySelector('script')).toBeNull();
        expect(document.getElementById('profileDisplayName')?.textContent).toBe(maliciousName);

        (document.getElementById('profileTabCerts') as HTMLButtonElement).click();
        expect(section.querySelector('.profile-cert-title')?.textContent).toBe(maliciousTitle);
        expect(section.querySelector('script')).toBeNull();
    });

    it('filters unified certificates and opens certificate modal without duplicating localStorage records', async () => {
        window.localStorage.setItem(
            STORAGE_KEYS.GAME_CERTIFICATES,
            JSON.stringify([
                {
                    id: 'cert_q1',
                    certCode: 'XEDANG-EDU-QUIZ01',
                    sourceType: 'quiz',
                    title: 'Gia đình',
                    gameTitle: 'Gia đình',
                    studentName: 'A Blơng',
                    score: 9,
                    level: 1,
                    date: '12/12/2026',
                    timestamp: Date.now(),
                    metadata: { percent: 90, totalQuestions: 10 }
                },
                {
                    id: 'cert_g1',
                    certCode: 'XEDANG-EDU-GAME01',
                    sourceType: 'game',
                    title: 'Mưa Từ Vựng',
                    gameTitle: 'Mưa Từ Vựng',
                    studentName: 'A Blơng',
                    score: 420,
                    level: 2,
                    date: '11/12/2026',
                    timestamp: Date.now() - 1000
                }
            ])
        );

        await initProfile();
        (document.getElementById('profileTabCerts') as HTMLButtonElement).click();
        expect(document.querySelectorAll('.profile-cert-card')).toHaveLength(2);

        // Filter to quiz only
        document.querySelector<HTMLButtonElement>('[data-cert-filter="quiz"]')!.click();
        expect(document.querySelectorAll('.profile-cert-card')).toHaveLength(1);
        expect(document.querySelector('.profile-cert-code')?.textContent).toBe('XEDANG-EDU-QUIZ01');

        // Filter to game only
        document.querySelector<HTMLButtonElement>('[data-cert-filter="game"]')!.click();
        expect(document.querySelectorAll('.profile-cert-card')).toHaveLength(1);
        expect(document.querySelector('.profile-cert-code')?.textContent).toBe('XEDANG-EDU-GAME01');

        // Open preview modal (must NOT create duplicate certificate in localStorage)
        document.querySelector<HTMLButtonElement>('.profile-cert-card button')!.click();
        const modal = document.getElementById('certificateModal');
        expect(modal?.style.display).toBe('flex');
        const savedAfter = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.GAME_CERTIFICATES) || '[]');
        expect(savedAfter).toHaveLength(2);
    });

    it('supports inline display name edit, Email/Password auth modal validation + login sync, and navbar indicator', async () => {
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_URL = 'https://demo-xodang.supabase.co';
        (APP_CONFIG as unknown as Record<string, string>).SUPABASE_ANON_KEY = 'anon-demo-key';

        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.includes('topics.json')) {
                    return { ok: true, json: async () => SAMPLE_TOPICS_INDEX } as Response;
                }
                if (url.includes('/auth/v1/token?grant_type=password')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({
                            access_token: 'learner-jwt',
                            refresh_token: 'learner-refresh',
                            expires_in: 3600,
                            user: { id: 'learner-1', email: 'ylan@school.vn' }
                        })
                    } as Response;
                }
                if (url.includes('/auth/v1/logout')) {
                    return { ok: true, status: 204, text: async () => '' } as Response;
                }
                return { ok: true, status: 200, text: async () => '[]', json: async () => [] } as Response;
            })
        );

        await initProfile();

        // Inline display name edit
        (document.getElementById('btnEditProfileName') as HTMLButtonElement).click();
        const nameInput = document.getElementById('profileNameInput') as HTMLInputElement;
        nameInput.value = 'Y Lan';
        document.getElementById('profileNameForm')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        expect(document.getElementById('profileDisplayName')?.textContent).toBe('Y Lan');

        // Open auth modal & test client validation
        (document.getElementById('btnProfileOpenAuth') as HTMLButtonElement).click();
        const modal = document.getElementById('learnerAuthModal')!;
        expect(modal).not.toBeNull();

        const emailInput = document.getElementById('learnerAuthEmailInput') as HTMLInputElement;
        const passInput = document.getElementById('learnerAuthPasswordInput') as HTMLInputElement;
        const authForm = modal.querySelector('form')!;

        emailInput.value = 'ylan@school.vn';
        passInput.value = '123';
        authForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        expect(modal.querySelector('.profile-modal-feedback')?.textContent).toContain('tối thiểu 6 ký tự');

        // Valid sign in -> closes modal, updates profile + navbar indicator
        passInput.value = 'secret123';
        authForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        await vi.waitFor(() => {
            expect(document.getElementById('learnerAuthModal')).toBeNull();
        });
        expect(document.getElementById('btnProfileSignOut')?.hidden).toBe(false);
        expect(document.getElementById('profileAccountSub')?.textContent).toContain('ylan@school.vn');
        const desktopProfileLink = document.querySelector<HTMLElement>('.desktop-menu .nav-profile-link');
        expect(desktopProfileLink?.classList.contains('is-signed-in')).toBe(true);
        expect(desktopProfileLink?.querySelector<HTMLElement>('.nav-profile-dot')?.hidden).toBe(false);

        // Sign out clears session & navbar indicator
        (document.getElementById('btnProfileSignOut') as HTMLButtonElement).click();
        await vi.waitFor(() => {
            expect(document.getElementById('btnProfileOpenAuth')?.hidden).toBe(false);
        });
        expect(desktopProfileLink?.classList.contains('is-signed-in')).toBe(false);
    });

    it('exports and imports JSON backup cleanly via UI controls', async () => {
        window.localStorage.setItem(
            STORAGE_KEYS.STUDY_PROGRESS_BY_TOPIC,
            JSON.stringify({ 'Gia đình': ['c1'] })
        );
        const rawBackup = exportLearnerBackupJson();
        const parsed = JSON.parse(rawBackup);
        parsed.studyProgress['Thiên nhiên'] = ['t1', 't2'];
        parsed.quizAttempts.push({
            id: 'qa_import_1',
            topicSlug: 'thien-nhien',
            topicName: 'Thiên nhiên',
            score: 8,
            total: 10,
            percent: 80,
            durationSeconds: 30,
            completedAt: Date.now()
        });

        await initProfile();
        const fileInput = document.getElementById('profileBackupFileInput') as HTMLInputElement;
        const backupFile = {
            name: 'backup.json',
            text: async () => JSON.stringify(parsed)
        } as unknown as File;
        Object.defineProperty(fileInput, 'files', { value: [backupFile], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));

        await vi.waitFor(() => {
            expect(document.getElementById('profileKpiCards')?.textContent).toBe('3');
            expect(document.getElementById('profileKpiQuizzes')?.textContent).toBe('1');
        });
        refreshProfileView();
    });

    it('enforces low-end CSS constraints on profile.css (0 backdrop-filter, 0 transition: all, content-visibility & lite-mode)', () => {
        const css = (nodeFs as unknown as { readFileSync: (p: string, enc: string) => string }).readFileSync(
            nodePath.resolve(__dirname, '../../src/styles/features/profile.css'),
            'utf8'
        );
        const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
        expect(cssWithoutComments).not.toMatch(/backdrop-filter/i);
        expect(cssWithoutComments).not.toMatch(/transition\s*:\s*all\b/i);
        expect(cssWithoutComments).toContain('content-visibility: auto');
        expect(cssWithoutComments).toContain('body.lite-mode');
    });
});
