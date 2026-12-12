import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/components/common.css';
import '@/styles/features/games.css';

import gamesHtml from '@/features/games/games.html?raw';
import { initGames, launchGame, type GameId } from '@/features/games/games';
import { setGameDictionary } from '@/features/games/game-data';
import { fetchDictionaryData, onDictionaryUpdated } from '@/services/sheets.service';
import type { DictionaryEntry } from '@/services/dictionary.service';
import { getRawStorageItem, setDarkMode } from '@/services/storage.service';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { initOfflineIndicator } from '@/components/offline-indicator';
import { showToast } from '@/components/toast';
import { getLucideIcon } from '@/utils/icons';
import { isLearnerAuthenticated } from '@/services/learner-auth.service';
import { syncLearnerDataNow } from '@/services/learner-sync.service';

const VALID_GAME_IDS = new Set<GameId>(['game1', 'game2', 'game3', 'game4']);
const DICT_DEEP_LINK_TIMEOUT_MS = 2500;
let unsubscribeDictionary: (() => void) | undefined;

function resolveInitialDarkMode(): boolean {
    const stored = getRawStorageItem(STORAGE_KEYS.DARK_MODE);
    if (stored !== null) {
        return stored === 'true';
    }
    if (document.documentElement.classList.contains('dark-mode')) {
        return true;
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
}

function applyGamesThemeUI(toggleBtn: HTMLElement | null, isDark: boolean): void {
    document.documentElement.classList.toggle('dark-mode', isDark);
    document.body.classList.toggle('dark-mode', isDark);

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
        themeMeta.setAttribute('content', isDark ? '#0f1012' : '#1e7e48');
    }

    if (toggleBtn) {
        toggleBtn.setAttribute('aria-pressed', String(isDark));
        toggleBtn.innerHTML = isDark
            ? `${getLucideIcon('sun', 'lucide-icon theme-icon', 16)}<span class="theme-label">Chế độ sáng</span>`
            : `${getLucideIcon('moon', 'lucide-icon theme-icon', 16)}<span class="theme-label">Chế độ tối</span>`;
    }
}

export async function bootstrapGamesApp(): Promise<void> {
    const root = document.getElementById('gamesApp');
    if (!root) return;

    root.innerHTML = `
        <div id="offlineIndicator" class="offline-indicator" role="status" aria-live="polite" aria-hidden="true">
            ${getLucideIcon('wifi-off', 'lucide-icon', 16)}
            <span>Ngoại tuyến</span>
        </div>
        <div id="toastContainer" role="status" aria-live="polite"></div>
        <header class="games-portal-bar">
            <div class="games-portal-bar-inner">
                <a href="./index.html" class="games-back-dict-btn" aria-label="Quay lại Từ điển Xơ Đăng">
                    ${getLucideIcon('arrow-left', 'lucide-icon', 18)}
                    <span>Từ điển Xơ Đăng</span>
                </a>
                <div class="games-portal-actions">
                    <span id="gamesVocabStatus" class="games-vocab-pill">Kho từ mặc định</span>
                    <a href="./index.html#profile" class="games-theme-toggle-btn" aria-label="Hồ sơ học viên">
                        ${getLucideIcon('user', 'lucide-icon', 16)}
                        <span class="theme-label">Hồ sơ</span>
                    </a>
                    <button type="button" id="gamesThemeToggle" class="games-theme-toggle-btn" aria-label="Chuyển chế độ sáng tối" aria-pressed="false" title="Chuyển chế độ giao diện">
                        ${getLucideIcon('moon', 'lucide-icon theme-icon', 16)}
                        <span class="theme-label">Chế độ tối</span>
                    </button>
                </div>
            </div>
        </header>
        <main id="gamesMainContent" class="games-main" tabindex="-1">
            ${gamesHtml}
        </main>
    `;

    const skipLink = document.getElementById('skipToMainLink');
    const mainEl = document.getElementById('gamesMainContent');
    if (skipLink && mainEl) {
        skipLink.addEventListener('click', (e: Event) => {
            e.preventDefault();
            mainEl.focus();
            if (typeof mainEl.scrollIntoView === 'function') {
                mainEl.scrollIntoView({ behavior: 'auto', block: 'start' });
            }
        });
    }

    const themeToggleBtn = document.getElementById('gamesThemeToggle');
    if (themeToggleBtn) {
        applyGamesThemeUI(themeToggleBtn, resolveInitialDarkMode());
        themeToggleBtn.addEventListener('click', () => {
            const nextDark = !document.documentElement.classList.contains('dark-mode');
            setDarkMode(nextDark);
            applyGamesThemeUI(themeToggleBtn, nextDark);
        });
    }

    initOfflineIndicator();
    initGames();

    if (isLearnerAuthenticated() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        void syncLearnerDataNow().catch(() => {});
    }

    if ('serviceWorker' in navigator) {
        const registerSw = () => {
            navigator.serviceWorker.register('./service-worker.js').catch(() => {});
        };
        if (document.readyState === 'complete') {
            registerSw();
        } else {
            window.addEventListener('load', registerSw, { once: true });
        }
    }

    const statusEl = root.querySelector('#gamesVocabStatus');
    const applyDictionary = (entries: DictionaryEntry[]): boolean => {
        if (Array.isArray(entries) && entries.length >= 4) {
            setGameDictionary(entries);
            if (statusEl) {
                statusEl.textContent = `${entries.length.toLocaleString('vi-VN')} từ vựng`;
            }
            return true;
        }
        return false;
    };
    let receivedCorpusUpdate = false;
    unsubscribeDictionary?.();
    const unsubscribe = onDictionaryUpdated((entries) => {
        receivedCorpusUpdate = true;
        applyDictionary(entries);
    });
    unsubscribeDictionary = unsubscribe;

    const dictPromise = fetchDictionaryData()
        .then((entries) => {
            if (!receivedCorpusUpdate && unsubscribeDictionary === unsubscribe) {
                return applyDictionary(entries);
            }
            return receivedCorpusUpdate;
        })
        .catch(() => false);

    const playParam = new URLSearchParams(window.location.search).get('play')?.trim().toLowerCase() as GameId | undefined;
    if (playParam && VALID_GAME_IDS.has(playParam)) {
        if (statusEl) {
            statusEl.textContent = 'Đang tải kho từ...';
        }
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        const loadedInTime = await Promise.race([
            dictPromise,
            new Promise<boolean>((resolve) => {
                timeoutId = setTimeout(() => resolve(false), DICT_DEEP_LINK_TIMEOUT_MS);
            })
        ]);
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
        }
        if (!loadedInTime && statusEl) {
            statusEl.textContent = 'Đang dùng bộ từ dự phòng';
        }
        if (!document.body.classList.contains('game-focus-mode')) {
            launchGame(playParam, 1, 0);
            if (!loadedInTime) {
                showToast('Ván này đang dùng bộ từ dự phòng.', 'info');
            }
        }
        return;
    }

    await dictPromise;
}

if (document.getElementById('gamesApp') || document.readyState === 'loading') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            if (document.getElementById('gamesApp')) {
                void bootstrapGamesApp();
            }
        }, { once: true });
    } else if (document.getElementById('gamesApp')) {
        void bootstrapGamesApp();
    }
}
