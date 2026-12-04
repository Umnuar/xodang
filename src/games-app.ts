import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/components/common.css';
import '@/styles/features/games.css';

import gamesHtml from '@/features/games/games.html?raw';
import { initGames, launchGame, type GameId } from '@/features/games/games';
import { setGameDictionary } from '@/features/games/game-data';
import { fetchDictionaryData, onDictionaryUpdated } from '@/services/sheets.service';
import type { DictionaryEntry } from '@/services/dictionary.service';
import { isDarkMode, setDarkMode } from '@/services/storage.service';
import { initOfflineIndicator } from '@/components/offline-indicator';
import { getLucideIcon } from '@/utils/icons';

const VALID_GAME_IDS = new Set<GameId>(['game1', 'game2', 'game3', 'game4']);
let unsubscribeDictionary: (() => void) | undefined;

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
                    <button type="button" id="gamesThemeToggle" class="games-theme-toggle-btn" aria-label="Chuyển chế độ sáng tối" aria-pressed="false" title="Chuyển chế độ giao diện">
                        ${getLucideIcon('moon', 'lucide-icon theme-icon', 16)}
                        <span class="theme-label">Chế độ tối</span>
                    </button>
                </div>
            </div>
        </header>
        <main class="games-main">
            ${gamesHtml}
        </main>
    `;

    const themeToggleBtn = document.getElementById('gamesThemeToggle');
    if (themeToggleBtn) {
        applyGamesThemeUI(themeToggleBtn, isDarkMode());
        themeToggleBtn.addEventListener('click', () => {
            const nextDark = !document.documentElement.classList.contains('dark-mode');
            setDarkMode(nextDark);
            applyGamesThemeUI(themeToggleBtn, nextDark);
        });
    }

    initOfflineIndicator();
    initGames();

    const playParam = new URLSearchParams(window.location.search).get('play')?.trim().toLowerCase() as GameId | undefined;
    if (playParam && VALID_GAME_IDS.has(playParam)) {
        launchGame(playParam, 1, 0);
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
    const applyDictionary = (entries: DictionaryEntry[]): void => {
        if (entries.length >= 4) {
            setGameDictionary(entries);
            if (statusEl) {
                statusEl.textContent = `${entries.length.toLocaleString('vi-VN')} từ vựng`;
            }
        }
    };
    let receivedCorpusUpdate = false;
    unsubscribeDictionary?.();
    const unsubscribe = onDictionaryUpdated((entries) => {
        receivedCorpusUpdate = true;
        applyDictionary(entries);
    });
    unsubscribeDictionary = unsubscribe;
    try {
        const entries = await fetchDictionaryData();
        if (!receivedCorpusUpdate && unsubscribeDictionary === unsubscribe) applyDictionary(entries);
    } catch {
    }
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
