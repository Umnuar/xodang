import { fetchDictionaryData, fetchStaticManifest, onDictionaryUpdated } from '@/services/sheets.service';
import {
    getSuggestions,
    normalizeUnicodeNFC,
    searchDictionaryPaginated,
    type DictionaryEntry,
    type PaginatedSearchResult,
    type SearchDirection
} from '@/services/dictionary.service';
import {
    getSuggestionsAsync,
    isLowEndDevice,
    isSearchWorkerActive,
    searchDictionaryAsync,
    setSearchCorpus,
    translateTextAsync,
    warmTranslatorAsync
} from '@/services/search-client.service';
import {
    isVietnameseTtsSupported,
    speakVietnamese,
    stopVietnameseSpeech
} from '@/services/tts.service';
import { appendWordCards, renderWordCards } from './word-card';
import { showToast } from '@/components/toast';
import {
    startSmartVietnameseSpeech,
    type SmartSpeechHandle,
    type SpeechFallbackInfo,
    type SpeechState
} from '@/services/speech.service';
import {
    downloadOfflineAudio,
    fetchAudioPackIndex,
    filterValidDriveIds,
    getAudioUrl,
    hasOfflineAudioUpdates,
    type AudioPackIndex
} from '@/services/offline-sync.service';
import {
    findSimilarMemoryMatches,
    getCorpusIndex,
    translateText,
    type TranslationResult
} from '@/services/translation.service';
import {
    isAiTranslationConfigured,
    requestAiTranslation,
    shouldAutoUpgradeToAi
} from '@/services/ai-translation.service';
import { getLucideIcon } from '@/utils/icons';
import { eventBus } from '@/utils/event-bus';

const SEARCH_PAGE_SIZE = 30;
const SUGGESTIONS_DEBOUNCE_MS = 70;
const AUTO_AI_DEBOUNCE_MS = 1400;
const LONG_SEGMENTS_COLLAPSE_THRESHOLD = 8;
const FEATURED_PARAGRAPH_VOCAB_LIMIT = 6;
const MAX_PARAGRAPH_VOCAB_ENTRIES = 18;

const FUNCTION_STOP_WORDS = new Set([
    'tung', 'a', 'ki', 'dêi', 'cho', 'ƀă', 'bă', 'mâu', 'rêm', 'mê', 'kố', 'kô',
    'hiăng', 'châ', 'xuân', 'á', 'gá', 'o', 'vâi', 'eh', 'ngin', 'pin', 'pó', 'ti', 'ta', 'ôh',
    'trong', 'ở', 'mà', 'của', 'là', 'và', 'các', 'mỗi', 'đó', 'này', 'sẽ', 'đã',
    'được', 'cũng', 'tôi', 'nó', 'em', 'họ', 'bạn', 'với', 'từ', 'về', 'có', 'không'
]);
let dictionaryData: DictionaryEntry[] = [];

interface QuickChipItem {
    query: string;
    label: string;
}

const VIET_QUICK_CHIPS: QuickChipItem[] = [
    { query: 'chào hỏi', label: 'Chào hỏi' },
    { query: 'cảm ơn', label: 'Cảm ơn' },
    { query: 'nhà', label: 'Nhà' },
    { query: 'rừng', label: 'Rừng' },
    { query: 'nước', label: 'Nước' },
    { query: 'cơm', label: 'Cơm' },
    { query: 'mẹ', label: 'Mẹ' }
];

const DEFAULT_ETHNIC_QUICK_CHIPS: QuickChipItem[] = [
    { query: 'koh eng', label: 'Koh eng' },
    { query: 'mơnê', label: 'Mơnê' },
    { query: 'hngêi', label: 'Hngêi' },
    { query: 'ka hme', label: 'Ka hme' }
];

function isValidOptionalField(value?: string): boolean {
    const trimmed = (value || '').trim();
    if (!trimmed) return false;
    const lower = trimmed.toLowerCase();
    return lower !== 'null' && lower !== 'undefined';
}

const PLAYBACK_RATE_STORAGE_KEY = 'tudien_playback_rate';

function loadSavedPlaybackRate(): 0.75 | 1 {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            return window.localStorage.getItem(PLAYBACK_RATE_STORAGE_KEY) === '0.75' ? 0.75 : 1;
        }
    } catch {
        void 0;
    }
    return 1;
}

function savePlaybackRate(rate: 0.75 | 1): void {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(PLAYBACK_RATE_STORAGE_KEY, String(rate));
        }
    } catch {
        void 0;
    }
}

function getQuickChips(dictionary: DictionaryEntry[], direction: SearchDirection): QuickChipItem[] {
    const isViet = direction === 'viet_to_ethnic';
    const defaults = isViet ? VIET_QUICK_CHIPS : DEFAULT_ETHNIC_QUICK_CHIPS;
    const defaultSet = new Set(defaults.map((chip) => chip.query));
    const foundDefaults = new Set<string>();
    const fallback: QuickChipItem[] = [];
    const fallbackSeen = new Set<string>();

    for (let i = 0; i < dictionary.length; i += 1) {
        const entry = dictionary[i];
        if (!isValidOptionalField(entry.viet) || !isValidOptionalField(entry.ethnic)) continue;
        const raw = (isViet ? entry.viet : entry.ethnic).trim();
        if (raw.length > 24) continue;
        const lower = raw.toLowerCase();
        const key = defaultSet.has(lower) ? lower : normalizeUnicodeNFC(raw).toLowerCase();
        if (defaultSet.has(key)) {
            foundDefaults.add(key);
            if (foundDefaults.size === defaultSet.size) break;
        } else if (fallback.length < 6 && raw.length <= 20 && !fallbackSeen.has(key)) {
            fallbackSeen.add(key);
            fallback.push({ query: key, label: raw });
        }
    }

    const matchedDefaults = defaults.filter((chip) => foundDefaults.has(chip.query));
    return matchedDefaults.length > 0 ? matchedDefaults : fallback;
}

export function renderNoResult(resultDiv: HTMLElement, keyword: string): void {
    const noResultDiv = document.createElement('div');
    noResultDiv.className = 'no-result';

    const iconDiv = document.createElement('div');
    iconDiv.className = 'no-result-icon';
    iconDiv.innerHTML = getLucideIcon('alert-circle', 'lucide-icon', 32);
    iconDiv.style.cssText = 'margin-bottom: 0.75rem; color: var(--color-warning); display: flex; justify-content: center;';

    const mainP = document.createElement('p');
    mainP.append('Không tìm thấy kết quả phù hợp cho "');
    const strong = document.createElement('strong');
    strong.textContent = keyword;
    mainP.append(strong);
    mainP.append('"');

    const subP = document.createElement('p');
    subP.style.cssText = 'font-size: 0.9rem; margin-top: 0.5rem; color: var(--text-secondary);';
    subP.textContent = 'Thử đổi hướng dịch hoặc kiểm tra lại chính tả.';

    noResultDiv.appendChild(iconDiv);
    noResultDiv.appendChild(mainP);
    noResultDiv.appendChild(subP);

    resultDiv.replaceChildren(noResultDiv);
}

let mountedHome: HTMLElement | null = null;
let homeLoad: Promise<void> | undefined;
let disposeHome: (() => void) | undefined;

export function initHome(): Promise<void> {
    const home = document.getElementById('home');
    if (home === mountedHome && homeLoad) return homeLoad;
    disposeHome?.();
    mountedHome = home;
    homeLoad = home ? mountHome() : Promise.resolve();
    return homeLoad;
}

async function mountHome(): Promise<void> {
    const searchForm = document.getElementById('searchForm') as HTMLFormElement | null;
    const wordInput = document.getElementById('word') as HTMLInputElement | HTMLTextAreaElement | null;
    const clearSearchBtn = document.getElementById('clearSearchBtn') as HTMLButtonElement | null;
    const directionSelect = document.getElementById('direction') as HTMLSelectElement | null;
    const sourceLangLabel = document.getElementById('sourceLangLabel');
    const targetLangLabel = document.getElementById('targetLangLabel');
    const btnSwapLang = document.getElementById('btnSwapLang') as HTMLButtonElement | null;
    const sourceCharCount = document.getElementById('sourceCharCount');
    const translationBadge = document.getElementById('translationBadge');
    const translationOutput = document.getElementById('translationOutput');
    const translationPronunciation = document.getElementById('translationPronunciation');
    const translationSegments = document.getElementById('translationSegments');
    const btnPlayTranslation = document.getElementById('btnPlayTranslation') as HTMLButtonElement | null;
    const btnPlaybackRate = document.getElementById('btnPlaybackRate') as HTMLButtonElement | null;
    const btnPlaySource = document.getElementById('btnPlaySource') as HTMLButtonElement | null;
    const btnCopyTranslation = document.getElementById('btnCopyTranslation') as HTMLButtonElement | null;
    const btnAiTranslate = document.getElementById('btnAiTranslate') as HTMLButtonElement | null;
    const speechBtn = document.getElementById('speechButton');
    const resultDiv = document.getElementById('result');
    const errorDiv = document.getElementById('error');
    const inlineLoadingEl = document.getElementById('loading');
    const searchStatus = document.getElementById('searchStatus');
    const suggestionsList = document.getElementById('suggestions') as HTMLUListElement | null;
    const quickChipsList = document.getElementById('quickChipsList') || document.querySelector('.chips-list');

    const dictCount = document.getElementById('dictionary-count');
    const statWords = document.getElementById('stat-words');
    const statAudio = document.getElementById('stat-audio');
    const statExamples = document.getElementById('stat-examples');
    const statQuestions = document.getElementById('stat-questions');

    const offlinePopoverWrap = document.getElementById('offline-popover-wrap');
    const btnOfflinePopoverToggle = document.getElementById('btn-offline-popover-toggle') as HTMLButtonElement | null;
    const offlineAudioPopover = document.getElementById('offline-audio-popover');
    const btnCloseOfflinePopover = document.getElementById('btn-close-offline-popover') as HTMLButtonElement | null;

    const btnDownload = document.getElementById('btn-download-offline') as HTMLButtonElement | null;
    const progressContainer = document.getElementById('download-progress-container');
    const progressBar = document.getElementById('download-progress-bar');
    const progressText = document.getElementById('download-progress-text');
    const downloadStatus = document.getElementById('download-status');

    const closeOfflinePopover = (): void => {
        if (!offlineAudioPopover || offlineAudioPopover.hidden) return;
        offlineAudioPopover.hidden = true;
        btnOfflinePopoverToggle?.setAttribute('aria-expanded', 'false');
    };

    const setOfflineTriggerState = (mode: 'idle' | 'downloading' | 'ready', label: string): void => {
        if (!btnOfflinePopoverToggle) return;
        btnOfflinePopoverToggle.classList.toggle('is-ready', mode === 'ready');
        btnOfflinePopoverToggle.classList.toggle('is-downloading', mode === 'downloading');
        btnOfflinePopoverToggle.title = label;
        btnOfflinePopoverToggle.setAttribute('aria-label', label);
        const iconName = mode === 'ready' ? 'check-circle' : mode === 'downloading' ? 'rotate-ccw' : 'download';
        btnOfflinePopoverToggle.innerHTML = getLucideIcon(iconName, 'lucide-icon', 16);
    };

    const handleOfflineDocClick = (event: MouseEvent): void => {
        if (!offlineAudioPopover || offlineAudioPopover.hidden) return;
        if (offlinePopoverWrap && event.target instanceof Node && offlinePopoverWrap.contains(event.target)) {
            return;
        }
        closeOfflinePopover();
    };

    const handleOfflineKeydown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape' && offlineAudioPopover && !offlineAudioPopover.hidden) {
            closeOfflinePopover();
            btnOfflinePopoverToggle?.focus();
        }
    };

    if (btnOfflinePopoverToggle && offlineAudioPopover) {
        btnOfflinePopoverToggle.addEventListener('click', (event) => {
            event.stopPropagation();
            const willOpen = offlineAudioPopover.hidden;
            offlineAudioPopover.hidden = !willOpen;
            btnOfflinePopoverToggle.setAttribute('aria-expanded', String(willOpen));
            if (willOpen) {
                void checkOfflineAudioState();
            }
        });
        btnCloseOfflinePopover?.addEventListener('click', () => {
            closeOfflinePopover();
            btnOfflinePopoverToggle.focus();
        });
        document.addEventListener('click', handleOfflineDocClick);
        document.addEventListener('keydown', handleOfflineKeydown);
    }

    const voiceFallbackPanel = document.getElementById('voiceFallbackPanel') as HTMLElement | null;
    const voiceFallbackMessage = document.getElementById('voiceFallbackMessage') as HTMLElement | null;
    const voiceWasmProgress = document.getElementById('voiceWasmProgress') as HTMLElement | null;
    const voiceWasmProgressBar = document.getElementById('voiceWasmProgressBar') as HTMLElement | null;
    const voiceWasmProgressText = document.getElementById('voiceWasmProgressText') as HTMLElement | null;
    const btnVoiceKeyboard = document.getElementById('btnVoiceKeyboard') as HTMLButtonElement | null;
    const btnVoiceWasm = document.getElementById('btnVoiceWasm') as HTMLButtonElement | null;
    const btnCloseVoiceFallback = document.getElementById('btnCloseVoiceFallback') as HTMLButtonElement | null;

    let activeSuggestionIndex = -1;
    let currentSuggestionTerms: string[] = [];
    let latestSearchSeq = 0;
    let latestSuggestionSeq = 0;
    let receivedCorpusUpdate = false;
    let disposed = false;

    let latestTranslation: TranslationResult | null = null;
    let latestDisplayedTranslationText = '';
    let latestDisplayedDriveIds: string[] = [];
    let latestSourceDriveIds: string[] = [];
    let latestTranslationSeq = 0;
    let pendingEmptyParagraphSearch: {
        query: string;
        direction: SearchDirection;
        seq: number;
    } | null = null;
    let aiTranslationSeq = 0;
    let autoAiTimer: number | null = null;
    let clearPendingSearchTimers: () => void = () => {};
    let activeTranslationAudio: HTMLAudioElement | null = null;
    let activeAudioTriggerBtn: HTMLButtonElement | null = null;
    let activeTranslationPlaybackSeq = 0;
    let playbackRate: 0.75 | 1 = loadSavedPlaybackRate();

    const syncPlaybackRateButton = (): void => {
        if (!btnPlaybackRate) return;
        const isSlow = playbackRate < 1;
        const label = btnPlaybackRate.querySelector('span');
        if (label) {
            label.textContent = isSlow ? '0.75×' : '1×';
        } else {
            btnPlaybackRate.textContent = isSlow ? '0.75×' : '1×';
        }
        btnPlaybackRate.setAttribute('aria-pressed', String(isSlow));
        btnPlaybackRate.classList.toggle('is-slow', isSlow);
    };
    syncPlaybackRateButton();

    if (btnPlaybackRate) {
        btnPlaybackRate.addEventListener('click', () => {
            playbackRate = playbackRate === 1 ? 0.75 : 1;
            savePlaybackRate(playbackRate);
            syncPlaybackRateButton();
            if (activeTranslationAudio) {
                try {
                    activeTranslationAudio.playbackRate = playbackRate;
                } catch {
                    void 0;
                }
            }
        });
    }

    const clearAutoAiTimer = (): void => {
        if (autoAiTimer !== null) {
            window.clearTimeout(autoAiTimer);
            autoAiTimer = null;
        }
    };

    const runAiTranslationUpgrade = (
        rawText: string,
        direction: SearchDirection,
        mySeq: number,
        isAuto: boolean
    ): void => {
        if (!rawText || !isAiTranslationConfigured()) return;
        if (btnAiTranslate) {
            btnAiTranslate.disabled = true;
            btnAiTranslate.classList.add('is-loading');
        }

        void requestAiTranslation(rawText, direction, latestTranslation, dictionaryData)
            .then((aiRes) => {
                if (disposed || mySeq !== aiTranslationSeq) return;
                latestDisplayedTranslationText = aiRes.translatedText;
                if (translationOutput) {
                    translationOutput.classList.remove('is-placeholder');
                    translationOutput.textContent = aiRes.translatedText;
                }
                if (translationBadge) {
                    translationBadge.hidden = false;
                    translationBadge.className = 'translator-badge is-ai';
                    translationBadge.textContent = aiRes.fromCache
                        ? 'Dịch mượt AI (đã lưu)'
                        : isAuto
                          ? 'Dịch ngữ cảnh AI'
                          : 'Dịch mượt bằng AI';
                }
                if (btnCopyTranslation) {
                    btnCopyTranslation.disabled = false;
                }
                if (btnPlayTranslation && direction === 'ethnic_to_viet') {
                    btnPlayTranslation.disabled = !aiRes.translatedText.trim();
                }
            })
            .catch((err: unknown) => {
                if (disposed || mySeq !== aiTranslationSeq) return;
                if (!isAuto) {
                    const msg = err instanceof Error ? err.message : 'Không thể dịch bằng AI lúc này.';
                    showToast(msg, 'warning');
                }
            })
            .finally(() => {
                if (disposed || mySeq !== aiTranslationSeq) return;
                if (btnAiTranslate) {
                    btnAiTranslate.classList.remove('is-loading');
                    btnAiTranslate.disabled = !wordInput?.value.trim();
                }
            });
    };

    let idleWarmupHandle: number | null = null;
    let idleWarmupUsesIdleCallback = false;

    const cancelIdleTranslatorWarmup = (): void => {
        if (idleWarmupHandle === null) return;
        const handle = idleWarmupHandle;
        idleWarmupHandle = null;
        if (
            idleWarmupUsesIdleCallback &&
            typeof window !== 'undefined' &&
            typeof window.cancelIdleCallback === 'function'
        ) {
            window.cancelIdleCallback(handle);
        } else {
            clearTimeout(handle);
        }
        idleWarmupUsesIdleCallback = false;
    };

    const scheduleIdleTranslatorWarmup = (entries: DictionaryEntry[]): void => {
        cancelIdleTranslatorWarmup();
        if (disposed || entries.length === 0 || typeof window === 'undefined') return;
        // On low-RAM/low-CPU devices (<=2GB RAM or <=2 cores), skip speculative eager warmup
        // and build the translation index strictly on demand (inside the search worker when available).
        if (isLowEndDevice()) return;

        const runWarmup = (): void => {
            idleWarmupHandle = null;
            idleWarmupUsesIdleCallback = false;
            if (disposed || entries !== dictionaryData) return;
            if (isSearchWorkerActive()) {
                void warmTranslatorAsync(entries);
                return;
            }
            try {
                getCorpusIndex(entries);
            } catch {
                void 0;
            }
        };

        if (typeof window.requestIdleCallback === 'function') {
            idleWarmupUsesIdleCallback = true;
            idleWarmupHandle = window.requestIdleCallback(runWarmup, { timeout: 2500 });
        } else {
            idleWarmupUsesIdleCallback = false;
            idleWarmupHandle = window.setTimeout(runWarmup, 1500);
        }
    };

    const releaseAudioElement = (audio: HTMLAudioElement | null): void => {
        if (!audio) return;
        try {
            audio.pause();
            if (typeof audio.removeAttribute === 'function') {
                audio.removeAttribute('src');
            } else {
                audio.src = '';
            }
            if (typeof audio.load === 'function') {
                audio.load();
            }
        } catch {
            void 0;
        }
    };

    const pauseResultCardAudios = (): void => {
        resultDiv?.querySelectorAll('audio').forEach((audio) => {
            if (!audio.paused) {
                audio.pause();
            }
        });
    };

    const stopTranslationAudio = (): void => {
        activeTranslationPlaybackSeq += 1;
        stopVietnameseSpeech();
        if (activeTranslationAudio) {
            releaseAudioElement(activeTranslationAudio);
            activeTranslationAudio = null;
        }
        activeAudioTriggerBtn?.classList.remove('is-playing');
        activeAudioTriggerBtn = null;
        btnPlayTranslation?.classList.remove('is-playing');
        btnPlaySource?.classList.remove('is-playing');
    };

    const playVietnameseTts = (text: string, triggerBtn: HTMLButtonElement | null): void => {
        const clean = (text || '').trim();
        if (!clean) return;
        pauseResultCardAudios();
        stopTranslationAudio();
        const mySeq = activeTranslationPlaybackSeq;
        activeAudioTriggerBtn = triggerBtn;
        triggerBtn?.classList.add('is-playing');

        const started = speakVietnamese(clean, {
            rate: playbackRate,
            onEnd: () => {
                if (mySeq === activeTranslationPlaybackSeq) {
                    triggerBtn?.classList.remove('is-playing');
                    if (activeAudioTriggerBtn === triggerBtn) activeAudioTriggerBtn = null;
                }
            },
            onError: () => {
                if (mySeq === activeTranslationPlaybackSeq) {
                    triggerBtn?.classList.remove('is-playing');
                    if (activeAudioTriggerBtn === triggerBtn) activeAudioTriggerBtn = null;
                    showToast('Trình duyệt hiện không đọc được giọng Tiếng Việt.', 'warning');
                }
            }
        });

        if (!started) {
            triggerBtn?.classList.remove('is-playing');
            if (activeAudioTriggerBtn === triggerBtn) activeAudioTriggerBtn = null;
            showToast('Trình duyệt này chưa hỗ trợ đọc giọng Tiếng Việt (TTS).', 'warning');
        }
    };

    const playAudioSequence = (
        driveIds: string[],
        triggerBtn: HTMLButtonElement | null = btnPlayTranslation
    ): void => {
        const urls = driveIds.map((id) => getAudioUrl(id)).filter(Boolean);
        if (urls.length === 0) {
            showToast('Chưa có file phát âm cho cụm từ này.', 'warning');
            return;
        }
        pauseResultCardAudios();
        stopTranslationAudio();
        const mySeq = activeTranslationPlaybackSeq;
        activeAudioTriggerBtn = triggerBtn;
        triggerBtn?.classList.add('is-playing');

        const playAt = (idx: number): void => {
            if (disposed || mySeq !== activeTranslationPlaybackSeq || idx >= urls.length) {
                if (mySeq === activeTranslationPlaybackSeq) {
                    releaseAudioElement(activeTranslationAudio);
                    activeTranslationAudio = null;
                    triggerBtn?.classList.remove('is-playing');
                    if (activeAudioTriggerBtn === triggerBtn) activeAudioTriggerBtn = null;
                }
                return;
            }
            const audio = new Audio(urls[idx]);
            try {
                audio.playbackRate = playbackRate;
            } catch {
                void 0;
            }
            activeTranslationAudio = audio;
            let settled = false;
            const advance = (): void => {
                if (settled) return;
                settled = true;
                if (activeTranslationAudio === audio) {
                    releaseAudioElement(audio);
                    activeTranslationAudio = null;
                }
                if (disposed || mySeq !== activeTranslationPlaybackSeq) return;
                playAt(idx + 1);
            };
            audio.addEventListener('ended', advance, { once: true });
            audio.addEventListener('error', advance, { once: true });
            const p = audio.play();
            if (p && typeof p.catch === 'function') {
                p.catch(() => advance());
            }
        };

        playAt(0);
    };

    const syncSpeechButtonState = (direction: SearchDirection): void => {
        if (!speechBtn) return;
        const isVietInput = direction === 'viet_to_ethnic';
        speechBtn.classList.toggle('is-lang-unsupported', !isVietInput);
        const label = isVietInput
            ? 'Nhập bằng giọng nói tiếng Việt'
            : 'Nhập giọng nói hiện chỉ hỗ trợ Tiếng Việt — đổi chiều sang Việt → Xơ Đăng để dùng mic';
        speechBtn.title = label;
        speechBtn.setAttribute('aria-label', label);
    };

    const syncDirectionLabels = (direction: SearchDirection): void => {
        const isVietToEthnic = direction === 'viet_to_ethnic';
        if (sourceLangLabel) sourceLangLabel.textContent = isVietToEthnic ? 'Tiếng Việt' : 'Tiếng Xơ Đăng';
        if (targetLangLabel) targetLangLabel.textContent = isVietToEthnic ? 'Tiếng Xơ Đăng' : 'Tiếng Việt';
        if (translationOutput && translationOutput.classList.contains('is-placeholder')) {
            translationOutput.textContent = isVietToEthnic
                ? 'Bản dịch tiếng Xơ Đăng sẽ hiển thị tại đây...'
                : 'Bản dịch tiếng Việt sẽ hiển thị tại đây...';
        }
        syncSpeechButtonState(direction);
    };

    let resizeRafId: number | null = null;
    let lastResizeLen = -1;
    let lastResizeNewlines = -1;

    const autoResizeSourceInput = (): void => {
        if (!(wordInput instanceof HTMLTextAreaElement)) return;
        const val = wordInput.value;
        if (!val) {
            if (resizeRafId !== null && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(resizeRafId);
                resizeRafId = null;
            }
            lastResizeLen = 0;
            lastResizeNewlines = 0;
            wordInput.style.minHeight = '';
            return;
        }
        let newlines = 0;
        for (let i = 0; i < val.length; i += 1) {
            if (val.charCodeAt(i) === 10) newlines += 1;
        }
        // Avoid synchronous scrollHeight forced layout on every keystroke for short single-line input
        if (val.length < 40 && newlines === 0 && lastResizeLen < 40 && lastResizeNewlines === 0) {
            lastResizeLen = val.length;
            return;
        }
        if (val.length === lastResizeLen && newlines === lastResizeNewlines) {
            return;
        }
        lastResizeLen = val.length;
        lastResizeNewlines = newlines;

        const applyMeasure = () => {
            resizeRafId = null;
            if (disposed || !(wordInput instanceof HTMLTextAreaElement) || !wordInput.value) return;
            wordInput.style.minHeight = '112px';
            wordInput.style.height = 'auto';
            const nextHeight = Math.max(112, Math.min(wordInput.scrollHeight, 560));
            wordInput.style.minHeight = `${nextHeight}px`;
            wordInput.style.height = '';
        };

        if (typeof requestAnimationFrame === 'function') {
            if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
            resizeRafId = requestAnimationFrame(applyMeasure);
        } else {
            applyMeasure();
        }
    };

    const syncClearButton = (): void => {
        if (!wordInput) return;
        const hasText = wordInput.value.length > 0;
        if (clearSearchBtn) {
            clearSearchBtn.hidden = !hasText;
        }
        if (sourceCharCount) {
            sourceCharCount.textContent = `${wordInput.value.length} / 2000`;
        }
        if (btnPlaySource && directionSelect?.value === 'viet_to_ethnic') {
            const canSpeakViet = hasText && isVietnameseTtsSupported();
            btnPlaySource.hidden = !canSpeakViet;
            btnPlaySource.disabled = !canSpeakViet;
            btnPlaySource.title = 'Nghe văn bản Tiếng Việt (TTS)';
            btnPlaySource.setAttribute('aria-label', 'Nghe văn bản Tiếng Việt');
        } else if (btnPlaySource && !hasText) {
            btnPlaySource.hidden = true;
            btnPlaySource.disabled = true;
        }
        autoResizeSourceInput();
    };

    const buildPronunciationLine = (res: TranslationResult): string => {
        if (res.mode === 'unmatched' || res.mode === 'empty') return '';
        const parts: string[] = [];
        for (let i = 0; i < res.segments.length; i += 1) {
            const seg = res.segments[i];
            if (seg.isPunctuation || !seg.matched) continue;
            const pron = (seg.pronunciation || '').trim();
            if (pron) {
                parts.push(pron);
            }
        }
        if (parts.length > 0) return parts.join(' ');
        return (res.primaryEntry?.pronunciation || '').trim();
    };

    const findAlternativeSenseEntry = (
        sourceQuery: string,
        optionText: string,
        direction: SearchDirection
    ): DictionaryEntry | null => {
        const cleanSrc = sourceQuery.trim().toLowerCase();
        const cleanOpt = optionText.trim().toLowerCase();
        if (!cleanSrc || !cleanOpt) return null;

        const matchesField = (field: string | undefined, target: string): boolean => {
            if (!field) return false;
            const norm = field.trim().toLowerCase();
            if (norm === target) return true;
            const parts = norm.split(/[;,/|]/);
            for (let k = 0; k < parts.length; k += 1) {
                const p = parts[k].replace(/\([^)]*\)/g, '').trim();
                if (p === target) return true;
            }
            return false;
        };

        let fallbackMatch: DictionaryEntry | null = null;
        for (let i = 0; i < dictionaryData.length; i += 1) {
            const e = dictionaryData[i];
            const srcOk =
                direction === 'viet_to_ethnic'
                    ? matchesField(e.viet, cleanSrc)
                    : matchesField(e.ethnic, cleanSrc) || matchesField(e.vov4Variant, cleanSrc);
            if (!srcOk) continue;
            const tgtOk =
                direction === 'viet_to_ethnic'
                    ? matchesField(e.ethnic, cleanOpt) || matchesField(e.vov4Variant, cleanOpt)
                    : matchesField(e.viet, cleanOpt);
            if (!tgtOk) continue;
            if (e.driveId && e.driveId.trim()) return e;
            if (!fallbackMatch) fallbackMatch = e;
        }
        return fallbackMatch;
    };

    const invalidatePendingTranslation = (clearRendered: boolean): void => {
        clearAutoAiTimer();
        latestTranslationSeq += 1;
        aiTranslationSeq += 1;
        if (btnCopyTranslation) btnCopyTranslation.disabled = true;
        if (btnPlayTranslation) btnPlayTranslation.disabled = true;
        if (clearRendered) {
            latestTranslation = null;
            latestDisplayedTranslationText = '';
            latestDisplayedDriveIds = [];
            latestSourceDriveIds = [];
            if (btnPlaySource) {
                btnPlaySource.disabled = true;
            }
        }
    };

    const applyRenderedTranslation = (
        trimmed: string,
        direction: SearchDirection,
        res: TranslationResult,
        similarMemories: Array<{ source: string; target: string; score: number }>,
        currentSeq: number
    ): void => {
        if (disposed || typeof document === 'undefined' || !translationOutput) return;
        latestTranslation = res;
        latestDisplayedTranslationText = res.mode === 'unmatched' ? '' : res.translatedText;

        translationOutput.classList.remove('is-placeholder');
        translationOutput.textContent =
            res.mode === 'unmatched'
                ? 'Chưa tìm thấy bản dịch phù hợp trong kho từ điển.'
                : res.translatedText;

        const primaryPronLine = buildPronunciationLine(res);
        if (translationPronunciation) {
            if (primaryPronLine) {
                translationPronunciation.hidden = false;
                translationPronunciation.textContent = `Phiên âm: /${primaryPronLine}/`;
            } else {
                translationPronunciation.hidden = true;
                translationPronunciation.textContent = '';
            }
        }

        if (translationBadge) {
            translationBadge.className = 'translator-badge';
            if (res.mode === 'exact') {
                translationBadge.hidden = false;
                translationBadge.classList.add('is-exact');
                translationBadge.textContent = 'Khớp chính xác';
            } else if (res.mode === 'memory') {
                translationBadge.hidden = false;
                translationBadge.classList.add('is-memory');
                translationBadge.textContent = 'Khớp câu mẫu từ điển';
            } else if (res.mode === 'phrase') {
                translationBadge.hidden = false;
                translationBadge.classList.add('is-phrase');
                translationBadge.textContent = 'Dịch theo cụm từ';
            } else if (res.mode === 'partial') {
                translationBadge.hidden = false;
                translationBadge.classList.add('is-partial');
                translationBadge.textContent = `Dịch từng phần (${res.matchedCount}/${res.totalCount} từ)`;
            } else {
                translationBadge.hidden = false;
                translationBadge.classList.add('is-unmatched');
                translationBadge.textContent = 'Chưa có trong kho từ';
            }
        }

        const playableDriveIds = res.segments
            .map((seg) => seg.driveId || '')
            .filter((id) => Boolean(id && id.trim()));
        latestDisplayedDriveIds = playableDriveIds;
        latestSourceDriveIds = playableDriveIds;

        if (btnCopyTranslation) {
            btnCopyTranslation.disabled = res.mode === 'unmatched' || !res.translatedText;
        }
        if (btnPlayTranslation) {
            if (direction === 'ethnic_to_viet') {
                btnPlayTranslation.disabled = !latestDisplayedTranslationText.trim();
                btnPlayTranslation.setAttribute('aria-label', 'Nghe đọc bản dịch Tiếng Việt');
                btnPlayTranslation.title = 'Nghe đọc bản dịch Tiếng Việt';
            } else {
                btnPlayTranslation.disabled = playableDriveIds.length === 0;
                btnPlayTranslation.setAttribute('aria-label', 'Nghe phát âm bản ngữ Tiếng Xơ Đăng');
                btnPlayTranslation.title = 'Nghe phát âm bản ngữ Tiếng Xơ Đăng';
            }
        }
        if (btnPlaySource) {
            if (direction === 'ethnic_to_viet') {
                const hasNativeSource = playableDriveIds.length > 0;
                btnPlaySource.hidden = !hasNativeSource;
                btnPlaySource.disabled = !hasNativeSource;
                btnPlaySource.title = 'Nghe phát âm nguồn Tiếng Xơ Đăng';
                btnPlaySource.setAttribute('aria-label', 'Nghe phát âm nguồn Tiếng Xơ Đăng');
            } else {
                const canSpeakViet = Boolean(trimmed) && isVietnameseTtsSupported();
                btnPlaySource.hidden = !canSpeakViet;
                btnPlaySource.disabled = !canSpeakViet;
                btnPlaySource.title = 'Nghe văn bản Tiếng Việt (TTS)';
                btnPlaySource.setAttribute('aria-label', 'Nghe văn bản Tiếng Việt');
            }
        }

        if (translationSegments) {
            const wordSegments = res.segments.filter((seg) => !seg.isPunctuation);
            const hasTopAlternatives = Boolean(res.mode === 'exact' && res.alternatives && res.alternatives.length > 0);
            const hasContent =
                (wordSegments.length > 0 && res.mode !== 'unmatched') ||
                hasTopAlternatives ||
                similarMemories.length > 0;

            if (!hasContent) {
                translationSegments.hidden = true;
                translationSegments.replaceChildren();
            } else {
                translationSegments.hidden = false;
                const frag = document.createDocumentFragment();
                const buildSegmentChip = (seg: TranslationResult['segments'][number]): HTMLButtonElement => {
                    const chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = seg.matched
                        ? (seg.driveId ? 'translator-seg-chip has-audio' : 'translator-seg-chip')
                        : 'translator-seg-chip is-unmatched';
                    const altHint =
                        seg.alternatives && seg.alternatives.length > 0
                            ? ` | Nghĩa khác: ${seg.alternatives.join(', ')}`
                            : '';
                    chip.title = seg.matched
                        ? `${seg.source} → ${seg.target}${seg.pronunciation ? ` (${seg.pronunciation})` : ''}${altHint}`
                        : `Chưa có từ "${seg.source}" trong từ điển`;

                    const labelSpan = document.createElement('span');
                    labelSpan.textContent = seg.matched ? `${seg.source} → ${seg.target}` : seg.source;
                    chip.appendChild(labelSpan);

                    const cleanPron = (seg.pronunciation || '').trim();
                    if (
                        seg.matched &&
                        cleanPron &&
                        cleanPron.toLowerCase() !== seg.target.trim().toLowerCase() &&
                        cleanPron.toLowerCase() !== seg.source.trim().toLowerCase()
                    ) {
                        const pronSpan = document.createElement('span');
                        pronSpan.className = 'translator-seg-pron';
                        pronSpan.textContent = `/${cleanPron}/`;
                        chip.appendChild(pronSpan);
                    }

                    if (seg.driveId) {
                        const iconWrap = document.createElement('span');
                        iconWrap.className = 'translator-seg-audio';
                        iconWrap.innerHTML = getLucideIcon('volume-2', 'lucide-icon', 13);
                        chip.appendChild(iconWrap);
                        chip.addEventListener('click', () => {
                            playAudioSequence([seg.driveId!], chip);
                        });
                    } else {
                        chip.disabled = true;
                    }
                    return chip;
                };

                if (res.mode !== 'unmatched' && wordSegments.length > 0) {
                    if (wordSegments.length > LONG_SEGMENTS_COLLAPSE_THRESHOLD) {
                        const seenKeys = new Set<string>();
                        const dedupedMatched: TranslationResult['segments'] = [];
                        for (const seg of wordSegments) {
                            if (!seg.matched) continue;
                            const key = `${seg.source.trim().toLowerCase()}||${seg.target.trim().toLowerCase()}`;
                            if (seenKeys.has(key)) continue;
                            seenKeys.add(key);
                            dedupedMatched.push(seg);
                        }
                        dedupedMatched.sort((a, b) => {
                            const aAudio = a.driveId ? 1 : 0;
                            const bAudio = b.driveId ? 1 : 0;
                            if (aAudio !== bAudio) return bAudio - aAudio;
                            const aWords = a.source.trim().split(/\s+/).length;
                            const bWords = b.source.trim().split(/\s+/).length;
                            return bWords - aWords;
                        });

                        if (dedupedMatched.length > 0) {
                            const audioCount = dedupedMatched.filter((s) => Boolean(s.driveId)).length;
                            const details = document.createElement('details');
                            details.className = 'translator-segments-collapse';
                            const summary = document.createElement('summary');
                            summary.className = 'translator-segments-summary';
                            summary.textContent =
                                audioCount > 0
                                    ? `Phân tích từ vựng trong đoạn (${dedupedMatched.length} từ · ${audioCount} có phát âm)`
                                    : `Phân tích từ vựng trong đoạn (${dedupedMatched.length} từ)`;
                            details.appendChild(summary);

                            const chipWrap = document.createElement('div');
                            chipWrap.className = 'translator-segments-list';
                            for (const seg of dedupedMatched) {
                                chipWrap.appendChild(buildSegmentChip(seg));
                            }
                            details.appendChild(chipWrap);
                            frag.appendChild(details);
                        }
                    } else {
                        for (const seg of wordSegments) {
                            frag.appendChild(buildSegmentChip(seg));
                        }
                    }
                }

                if (hasTopAlternatives && res.alternatives) {
                    const altGroup = document.createElement('div');
                    altGroup.className = 'translator-alternatives-group';
                    altGroup.setAttribute('role', 'group');
                    altGroup.setAttribute('aria-label', 'Chọn nghĩa đồng âm khác');

                    const altLabel = document.createElement('span');
                    altLabel.className = 'translator-alternatives-label';
                    altLabel.textContent = 'Nghĩa đồng âm khác:';
                    altGroup.appendChild(altLabel);

                    const allOptions: string[] = [res.translatedText];
                    for (let i = 0; i < res.alternatives.length; i += 1) {
                        const opt = res.alternatives[i];
                        if (opt && opt.toLowerCase() !== res.translatedText.toLowerCase()) {
                            allOptions.push(opt);
                        }
                    }

                    const pills: HTMLButtonElement[] = [];
                    for (let i = 0; i < allOptions.length; i += 1) {
                        const optionText = allOptions[i];
                        const pill = document.createElement('button');
                        pill.type = 'button';
                        pill.className = i === 0 ? 'translator-alt-pill is-selected' : 'translator-alt-pill';
                        pill.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
                        pill.textContent = optionText;
                        pill.addEventListener('click', () => {
                            stopTranslationAudio();
                            latestDisplayedTranslationText = optionText;
                            if (translationOutput) {
                                translationOutput.classList.remove('is-placeholder');
                                translationOutput.textContent = optionText;
                            }
                            for (let j = 0; j < pills.length; j += 1) {
                                const isActive = pills[j] === pill;
                                pills[j].classList.toggle('is-selected', isActive);
                                pills[j].setAttribute('aria-pressed', isActive ? 'true' : 'false');
                            }

                            let selectedPron = '';
                            let selectedDriveIds: string[] = [];
                            if (i === 0) {
                                selectedPron = primaryPronLine;
                                selectedDriveIds = playableDriveIds;
                            } else {
                                const altEntry = findAlternativeSenseEntry(trimmed, optionText, direction);
                                selectedPron = (altEntry?.pronunciation || '').trim();
                                const altDriveId = (altEntry?.driveId || '').trim();
                                if (altDriveId) {
                                    selectedDriveIds = [altDriveId];
                                }
                            }
                            latestDisplayedDriveIds = selectedDriveIds;

                            if (translationPronunciation) {
                                if (selectedPron) {
                                    translationPronunciation.hidden = false;
                                    translationPronunciation.textContent = `Phiên âm: /${selectedPron}/`;
                                } else {
                                    translationPronunciation.hidden = true;
                                    translationPronunciation.textContent = '';
                                }
                            }
                            if (btnCopyTranslation) {
                                btnCopyTranslation.disabled = !optionText.trim();
                            }
                            if (btnPlayTranslation) {
                                btnPlayTranslation.disabled =
                                    direction === 'ethnic_to_viet'
                                        ? !optionText.trim()
                                        : selectedDriveIds.length === 0;
                            }
                        });
                        pills.push(pill);
                        altGroup.appendChild(pill);
                    }
                    frag.appendChild(altGroup);
                }

                for (const mem of similarMemories) {
                    const memNote = document.createElement('span');
                    memNote.className = 'translator-memory-hint';
                    memNote.textContent = `Câu mẫu gần nghĩa: "${mem.source}" → ${mem.target}`;
                    frag.appendChild(memNote);
                }

                translationSegments.replaceChildren(frag);
            }
        }

        if (
            pendingEmptyParagraphSearch &&
            pendingEmptyParagraphSearch.seq === latestSearchSeq &&
            pendingEmptyParagraphSearch.direction === direction &&
            pendingEmptyParagraphSearch.query.trim() === trimmed
        ) {
            const pending = pendingEmptyParagraphSearch;
            pendingEmptyParagraphSearch = null;
            renderPaginatedResults(
                { entries: [], total: 0, hasMore: false, nextOffset: 0 },
                pending.query,
                pending.direction,
                false,
                pending.seq
            );
        }

        const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
        if (isOnline && shouldAutoUpgradeToAi(trimmed, res)) {
            autoAiTimer = window.setTimeout(() => {
                autoAiTimer = null;
                if (disposed || currentSeq !== aiTranslationSeq) return;
                runAiTranslationUpgrade(trimmed, direction, currentSeq, true);
            }, AUTO_AI_DEBOUNCE_MS);
        }
    };

    const renderTranslationOutput = (query: string, direction: SearchDirection): void => {
        if (disposed || typeof document === 'undefined' || !translationOutput) return;
        const trimmed = query.trim();
        clearAutoAiTimer();
        const myTranslationSeq = ++latestTranslationSeq;
        const currentSeq = ++aiTranslationSeq;
        if (btnAiTranslate) {
            const configured = isAiTranslationConfigured();
            btnAiTranslate.hidden = !configured;
            btnAiTranslate.disabled = !configured || !trimmed;
            btnAiTranslate.classList.remove('is-loading');
        }
        if (!trimmed) {
            latestTranslation = null;
            latestDisplayedTranslationText = '';
            latestDisplayedDriveIds = [];
            latestSourceDriveIds = [];
            translationOutput.classList.add('is-placeholder');
            translationOutput.textContent =
                direction === 'viet_to_ethnic'
                    ? 'Bản dịch tiếng Xơ Đăng sẽ hiển thị tại đây...'
                    : 'Bản dịch tiếng Việt sẽ hiển thị tại đây...';
            if (translationPronunciation) {
                translationPronunciation.hidden = true;
                translationPronunciation.textContent = '';
            }
            if (translationBadge) {
                translationBadge.hidden = true;
                translationBadge.textContent = '';
            }
            if (translationSegments) {
                translationSegments.hidden = true;
                translationSegments.replaceChildren();
            }
            if (btnCopyTranslation) btnCopyTranslation.disabled = true;
            if (btnPlayTranslation) btnPlayTranslation.disabled = true;
            if (btnPlaySource) {
                btnPlaySource.hidden = true;
                btnPlaySource.disabled = true;
            }
            return;
        }

        if (!isSearchWorkerActive()) {
            const res = translateText(trimmed, direction, dictionaryData);
            const similarMemories =
                res.mode === 'partial' || res.mode === 'unmatched'
                    ? findSimilarMemoryMatches(trimmed, direction, dictionaryData, 2).filter((m) => m.score >= 0.45)
                    : [];
            applyRenderedTranslation(trimmed, direction, res, similarMemories, currentSeq);
            return;
        }

        if (btnCopyTranslation) btnCopyTranslation.disabled = true;
        if (btnPlayTranslation) btnPlayTranslation.disabled = true;
        if (btnPlaySource && direction === 'ethnic_to_viet') {
            btnPlaySource.disabled = true;
        }
        void translateTextAsync(trimmed, direction, dictionaryData, true).then(({ result, similarMemories }) => {
            if (disposed || myTranslationSeq !== latestTranslationSeq) return;
            applyRenderedTranslation(trimmed, direction, result, similarMemories, currentSeq);
        });
    };

    if (directionSelect) {
        syncDirectionLabels(directionSelect.value as SearchDirection);
    }

    if (btnSwapLang && directionSelect && wordInput) {
        btnSwapLang.addEventListener('click', () => {
            const nextDirection: SearchDirection =
                directionSelect.value === 'viet_to_ethnic' ? 'ethnic_to_viet' : 'viet_to_ethnic';
            const prevTranslated =
                latestDisplayedTranslationText.trim() ||
                (latestTranslation && latestTranslation.mode !== 'unmatched' && latestTranslation.translatedText
                    ? latestTranslation.translatedText
                    : '');
            directionSelect.value = nextDirection;
            syncDirectionLabels(nextDirection);
            if (prevTranslated) {
                wordInput.value = prevTranslated;
                syncClearButton();
            }
            directionSelect.dispatchEvent(new Event('change'));
        });
    }

    if (btnPlayTranslation) {
        btnPlayTranslation.addEventListener('click', () => {
            const dir = (directionSelect?.value as SearchDirection) || 'viet_to_ethnic';
            if (dir === 'ethnic_to_viet') {
                const vietText = latestDisplayedTranslationText.trim();
                if (!vietText) return;
                playVietnameseTts(vietText, btnPlayTranslation);
                return;
            }
            if (latestDisplayedDriveIds.length === 0) return;
            playAudioSequence(latestDisplayedDriveIds, btnPlayTranslation);
        });
    }

    if (btnPlaySource) {
        btnPlaySource.addEventListener('click', () => {
            const dir = (directionSelect?.value as SearchDirection) || 'viet_to_ethnic';
            if (dir === 'viet_to_ethnic') {
                const sourceText = wordInput?.value.trim() || '';
                if (!sourceText) return;
                playVietnameseTts(sourceText, btnPlaySource);
                return;
            }
            if (latestSourceDriveIds.length === 0) return;
            playAudioSequence(latestSourceDriveIds, btnPlaySource);
        });
    }

    if (btnCopyTranslation) {
        btnCopyTranslation.addEventListener('click', () => {
            const textToCopy = latestDisplayedTranslationText.trim();
            if (!textToCopy) return;
            if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                void navigator.clipboard
                    .writeText(textToCopy)
                    .then(() => showToast('Đã sao chép bản dịch!', 'success'))
                    .catch(() => showToast('Không thể sao chép lúc này.', 'warning'));
            }
        });
    }

    if (btnAiTranslate && wordInput && directionSelect) {
        btnAiTranslate.hidden = !isAiTranslationConfigured();
        btnAiTranslate.addEventListener('click', () => {
            const rawText = wordInput.value.trim();
            if (!rawText || !isAiTranslationConfigured()) return;
            clearAutoAiTimer();
            const direction = directionSelect.value as SearchDirection;
            const mySeq = ++aiTranslationSeq;
            runAiTranslationUpgrade(rawText, direction, mySeq, false);
        });
    }

    const closeSuggestionsListbox = (): void => {
        latestSuggestionSeq++;
        activeSuggestionIndex = -1;
        if (suggestionsList) {
            suggestionsList.hidden = true;
        }
        if (wordInput) {
            wordInput.setAttribute('aria-expanded', 'false');
            wordInput.removeAttribute('aria-activedescendant');
        }
    };

    const setActiveSuggestion = (index: number): void => {
        if (!suggestionsList || !wordInput) return;
        const options = suggestionsList.querySelectorAll<HTMLElement>('[role="option"]');
        if (options.length === 0 || index < 0 || index >= options.length) {
            activeSuggestionIndex = -1;
            options.forEach((opt) => opt.setAttribute('aria-selected', 'false'));
            wordInput.removeAttribute('aria-activedescendant');
            return;
        }
        activeSuggestionIndex = index;
        options.forEach((opt, idx) => {
            const selected = idx === index;
            opt.setAttribute('aria-selected', selected ? 'true' : 'false');
        });
        const activeOption = options[index];
        wordInput.setAttribute('aria-activedescendant', activeOption.id);
        activeOption.scrollIntoView?.({ block: 'nearest' });
    };

    function getEmptyQuerySuggestions(direction: SearchDirection): string[] {
        const unique = new Set<string>();
        for (const entry of dictionaryData) {
            const val = (direction === 'viet_to_ethnic' ? entry.viet : entry.ethnic).trim();
            if (val) {
                unique.add(val);
                if (unique.size >= 10) break;
            }
        }
        return Array.from(unique);
    }

    function renderSuggestionsList(terms: string[], shouldOpen: boolean): void {
        if (!suggestionsList || !wordInput) return;
        currentSuggestionTerms = terms;
        activeSuggestionIndex = -1;
        wordInput.removeAttribute('aria-activedescendant');

        if (currentSuggestionTerms.length === 0) {
            suggestionsList.replaceChildren();
            closeSuggestionsListbox();
            return;
        }

        if (disposed || typeof document === 'undefined') {
            return;
        }
        const fragment = document.createDocumentFragment();
        currentSuggestionTerms.forEach((term, idx) => {
            const li = document.createElement('li');
            li.id = `suggestion-opt-${idx}`;
            li.className = 'suggestion-option';
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', 'false');
            li.dataset.value = term;
            li.textContent = term;
            fragment.appendChild(li);
        });
        suggestionsList.replaceChildren(fragment);

        if (shouldOpen) {
            suggestionsList.hidden = false;
            wordInput.setAttribute('aria-expanded', 'true');
        } else {
            suggestionsList.hidden = true;
            wordInput.setAttribute('aria-expanded', 'false');
        }
    }

    async function updateSuggestions(
        query: string,
        direction: SearchDirection,
        shouldOpen: boolean = false
    ): Promise<void> {
        if (!suggestionsList || !wordInput) return;
        const trimmed = query.trim();
        const seq = ++latestSuggestionSeq;

        if (!trimmed) {
            renderSuggestionsList(getEmptyQuerySuggestions(direction), shouldOpen);
            return;
        }

        if (!isSearchWorkerActive()) {
            renderSuggestionsList(getSuggestions(trimmed, direction, dictionaryData, 10), shouldOpen);
            return;
        }

        const terms = await getSuggestionsAsync(trimmed, direction, dictionaryData, 10);
        if (seq !== latestSuggestionSeq) return;
        renderSuggestionsList(terms, shouldOpen);
    }

    function renderQuickChips(direction: SearchDirection): void {
        if (!quickChipsList || disposed) return;
        const chips = getQuickChips(dictionaryData, direction);
        const fragment = document.createDocumentFragment();
        chips.forEach((chip) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'suggest-chip';
            btn.dataset.query = chip.query;
            btn.textContent = chip.label;
            fragment.appendChild(btn);
        });
        quickChipsList.replaceChildren(fragment);
    }

    function setInlineDictionaryLoading(visible: boolean): void {
        if (!inlineLoadingEl) return;
        inlineLoadingEl.style.display = visible ? 'flex' : 'none';
    }

    function showDictionaryLoadError(): void {
        if (!errorDiv) return;
        const msg = document.createElement('p');
        msg.textContent = 'Lỗi nạp dữ liệu từ điển. Vui lòng kiểm tra kết nối mạng.';

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.id = 'retryLoadDictBtn';
        retryBtn.className = 'error-retry-btn';
        retryBtn.innerHTML = `${getLucideIcon('rotate-ccw', 'lucide-icon', 16)} <span>Thử lại</span>`;
        retryBtn.addEventListener('click', () => {
            void loadDictionaryData();
        });

        errorDiv.replaceChildren(msg, retryBtn);
        errorDiv.hidden = false;
    }

    function clearDictionaryError(): void {
        if (!errorDiv) return;
        errorDiv.replaceChildren();
        errorDiv.hidden = true;
    }

    function applyLoadedCorpus(entries: DictionaryEntry[], shouldRefreshActiveSearch: boolean): void {
        dictionaryData = entries;

        if (dictCount) dictCount.textContent = `${dictionaryData.length.toLocaleString('vi-VN')}+ từ vựng chuẩn`;
        if (statWords) statWords.textContent = `${dictionaryData.length.toLocaleString('vi-VN')}+`;

        // Single-pass stats calculation across 9,205+ entries (avoids multiple temporary arrays)
        const seenAudioIds = new Set<string>();
        let exampleCount = 0;
        for (let i = 0; i < dictionaryData.length; i += 1) {
            const item = dictionaryData[i];
            const cleanDriveId = (item.driveId || '').trim();
            if (cleanDriveId && cleanDriveId !== 'null' && cleanDriveId !== 'undefined') {
                seenAudioIds.add(cleanDriveId);
            }
            if (isValidOptionalField(item.exampleViet) || isValidOptionalField(item.exampleEthnic)) {
                exampleCount += 1;
            }
        }
        if (statAudio) statAudio.textContent = `${seenAudioIds.size.toLocaleString('vi-VN')}+`;
        if (statExamples) statExamples.textContent = `${exampleCount.toLocaleString('vi-VN')}+`;
        void setSearchCorpus(dictionaryData);

        const currentDir = (directionSelect?.value as SearchDirection) || 'viet_to_ethnic';
        const keepSuggestionsOpen = Boolean(suggestionsList && !suggestionsList.hidden);
        void updateSuggestions(wordInput?.value || '', currentDir, keepSuggestionsOpen);
        renderQuickChips(currentDir);

        if (shouldRefreshActiveSearch && wordInput && wordInput.value.trim().length > 0) {
            cancelIdleTranslatorWarmup();
            executeSearch(wordInput.value, currentDir);
        } else {
            scheduleIdleTranslatorWarmup(entries);
        }
    }

    async function loadDictionaryData(): Promise<void> {
        try {
            setInlineDictionaryLoading(true);
            clearDictionaryError();
            const entries = await fetchDictionaryData();
            if (!disposed && !receivedCorpusUpdate) {
                applyLoadedCorpus(entries, true);
            }
        } catch (err: unknown) {
            if (disposed || receivedCorpusUpdate) return;
            console.error('Failed to load dictionary:', err);
            showToast('Không thể tải dữ liệu từ điển từ máy chủ.', 'error');
            showDictionaryLoadError();
        } finally {
            setInlineDictionaryLoading(false);
        }
    }

    function renderPaginatedResults(
        page: PaginatedSearchResult,
        query: string,
        direction: SearchDirection,
        append: boolean,
        seq: number
    ): void {
        if (!resultDiv) return;
        resultDiv.querySelector('.load-more-results-wrap')?.remove();

        if (!append && page.entries.length === 0) {
            const wordCount = query.trim().split(/\s+/).filter(Boolean).length;
            const isLongParagraph = wordCount >= 5 || query.trim().length > 48;
            if (isLongParagraph) {
                const seen = new Set<string>();
                const candidates: Array<{ entry: DictionaryEntry; score: number; isStop: boolean }> = [];
                for (const seg of latestTranslation?.segments ?? []) {
                    if (!seg.matched || !seg.entry) continue;
                    const key = `${seg.entry.viet.toLowerCase()}||${seg.entry.ethnic.toLowerCase()}`;
                    if (seen.has(key)) continue;
                    seen.add(key);

                    const srcLower = seg.source.trim().toLowerCase();
                    const tgtLower = seg.target.trim().toLowerCase();
                    const isMultiWord =
                        seg.entry.ethnic.trim().split(/\s+/).length >= 2 ||
                        seg.entry.viet.trim().split(/\s+/).length >= 2;
                    const isStop =
                        !isMultiWord &&
                        (FUNCTION_STOP_WORDS.has(srcLower) || FUNCTION_STOP_WORDS.has(tgtLower));
                    const score =
                        (isStop ? 0 : 5) +
                        (seg.entry.driveId?.trim() ? 4 : 0) +
                        (isMultiWord ? 3 : 0) +
                        (seg.entry.exampleViet?.trim() && seg.entry.exampleEthnic?.trim() ? 2 : 0);
                    candidates.push({ entry: seg.entry, score, isStop });
                }

                const contentOnly = candidates.filter((c) => !c.isStop);
                const pool = contentOnly.length >= 3 ? contentOnly : candidates;
                pool.sort((a, b) => b.score - a.score);
                const extractedEntries = pool.slice(0, MAX_PARAGRAPH_VOCAB_ENTRIES).map((c) => c.entry);

                if (extractedEntries.length > 0 && latestTranslation?.sourceText.trim() === query.trim()) {
                    pendingEmptyParagraphSearch = null;
                    const initialBatch = extractedEntries.slice(0, FEATURED_PARAGRAPH_VOCAB_LIMIT);
                    const restBatch = extractedEntries.slice(FEATURED_PARAGRAPH_VOCAB_LIMIT);
                    renderWordCards(resultDiv, initialBatch, direction);
                    if (searchStatus) {
                        searchStatus.textContent =
                            restBatch.length > 0
                                ? `Từ vựng nổi bật trong đoạn (hiển thị ${initialBatch.length}/${extractedEntries.length} mục):`
                                : `Từ vựng nổi bật trong đoạn (${extractedEntries.length} mục):`;
                    }
                    if (restBatch.length > 0) {
                        const loadMoreWrap = document.createElement('div');
                        loadMoreWrap.className = 'load-more-results-wrap';
                        const loadMoreBtn = document.createElement('button');
                        loadMoreBtn.type = 'button';
                        loadMoreBtn.className = 'btn btn-secondary load-more-results-btn';
                        loadMoreBtn.textContent = `Xem thêm ${restBatch.length} từ vựng trong đoạn`;
                        loadMoreBtn.addEventListener('click', () => {
                            loadMoreWrap.remove();
                            appendWordCards(resultDiv, restBatch, direction);
                            if (searchStatus) {
                                searchStatus.textContent = `Từ vựng nổi bật trong đoạn (${extractedEntries.length} mục):`;
                            }
                        });
                        loadMoreWrap.appendChild(loadMoreBtn);
                        resultDiv.appendChild(loadMoreWrap);
                    }
                    return;
                }
                if (latestTranslation?.sourceText.trim() !== query.trim()) {
                    pendingEmptyParagraphSearch = { query, direction, seq };
                }
                if (searchStatus) searchStatus.textContent = '';
                resultDiv.replaceChildren();
                return;
            }
            if (searchStatus) searchStatus.textContent = `Không tìm thấy từ: "${query}"`;
            renderNoResult(resultDiv, query);
            return;
        }

        if (append) {
            appendWordCards(resultDiv, page.entries, direction);
        } else {
            renderWordCards(resultDiv, page.entries, direction);
        }

        if (searchStatus) {
            searchStatus.textContent =
                page.total > page.nextOffset
                    ? `Tìm thấy ${page.total} kết quả cho "${query}" (hiển thị ${page.nextOffset}/${page.total}):`
                    : `Tìm thấy ${page.total} kết quả cho "${query}":`;
        }

        if (page.hasMore) {
            const loadMoreWrap = document.createElement('div');
            loadMoreWrap.className = 'load-more-results-wrap';
            const loadMoreBtn = document.createElement('button');
            loadMoreBtn.type = 'button';
            loadMoreBtn.className = 'btn btn-secondary load-more-results-btn';
            const remaining = page.total - page.nextOffset;
            loadMoreBtn.textContent = `Xem thêm ${Math.min(SEARCH_PAGE_SIZE, remaining)} kết quả (còn ${remaining})`;
            loadMoreBtn.addEventListener('click', () => {
                loadMoreBtn.disabled = true;
                const nextOptions = { offset: page.nextOffset, limit: SEARCH_PAGE_SIZE };
                if (!isSearchWorkerActive()) {
                    const nextPage = searchDictionaryPaginated(query, direction, dictionaryData, nextOptions);
                    if (seq === latestSearchSeq) {
                        renderPaginatedResults(nextPage, query, direction, true, seq);
                    }
                    return;
                }
                void searchDictionaryAsync(query, direction, dictionaryData, nextOptions).then((nextPage) => {
                    if (seq === latestSearchSeq) {
                        renderPaginatedResults(nextPage, query, direction, true, seq);
                    }
                });
            });
            loadMoreWrap.appendChild(loadMoreBtn);
            resultDiv.appendChild(loadMoreWrap);
        }
    }

    function executeSearch(query: string, direction: SearchDirection): void {
        if (disposed || typeof document === 'undefined' || !resultDiv) return;
        cancelIdleTranslatorWarmup();
        const trimmed = query.trim();
        const seq = ++latestSearchSeq;

        if (!trimmed) {
            renderTranslationOutput('', direction);
            if (searchStatus) searchStatus.textContent = '';
            resultDiv.innerHTML = `
                <div class="no-result">
                    <div class="no-result-icon" style="margin-bottom: 0.75rem; color: var(--text-tertiary); display: flex; justify-content: center;">
                        ${getLucideIcon('search', 'lucide-icon', 32)}
                    </div>
                    <p>Nhập từ hoặc câu vào khung dịch ở trên để xem bản dịch và mục từ chi tiết</p>
                    <p style="font-size: 0.9rem; margin-top: 0.5rem; color: var(--text-secondary);">Hoặc bấm vào các gợi ý nhanh và micro để nhập giọng nói</p>
                </div>
            `;
            return;
        }

        // On sync path (no worker), translate first so long-paragraph featured cards see latestTranslation.
        // On worker path, dispatch fast dictionary search BEFORE translation so cold corpus indexing
        // in the shared worker never delays immediate dictionary lookup results.
        pendingEmptyParagraphSearch = null;
        const pageOptions = { offset: 0, limit: SEARCH_PAGE_SIZE };
        if (!isSearchWorkerActive()) {
            renderTranslationOutput(trimmed, direction);
            const page = searchDictionaryPaginated(trimmed, direction, dictionaryData, pageOptions);
            renderPaginatedResults(page, trimmed, direction, false, seq);
            return;
        }

        void searchDictionaryAsync(trimmed, direction, dictionaryData, pageOptions).then((page) => {
            if (seq !== latestSearchSeq) return;
            renderPaginatedResults(page, trimmed, direction, false, seq);
        });
        renderTranslationOutput(trimmed, direction);
    }

    if (resultDiv) {
        resultDiv.addEventListener('play', (e: Event) => {
            const target = e.target;
            if (!(target instanceof HTMLAudioElement)) return;
            stopTranslationAudio();
            resultDiv.querySelectorAll('audio').forEach((audio) => {
                if (audio !== target && !audio.paused) {
                    audio.pause();
                }
            });
        }, true);
    }

    let speechState: SpeechState = 'idle';
    let activeSpeechAbort: AbortController | null = null;
    let activeSpeechHandle: SmartSpeechHandle | null = null;
    let activeWasmPreloadAbort: AbortController | null = null;

    const isHomeActive = (): boolean => {
        const homeSection = document.getElementById('home');
        return homeSection ? homeSection.classList.contains('active') : true;
    };

    const resetSpeechButton = (): void => {
        if (!speechBtn) return;
        speechBtn.classList.remove('recording');
        speechBtn.setAttribute('aria-pressed', 'false');
    };

    const hideVoiceFallbackPanel = (): void => {
        if (activeWasmPreloadAbort) {
            activeWasmPreloadAbort.abort();
            activeWasmPreloadAbort = null;
        }
        if (voiceWasmProgress) voiceWasmProgress.hidden = true;
        if (btnVoiceWasm) btnVoiceWasm.disabled = false;
        if (voiceFallbackPanel) voiceFallbackPanel.hidden = true;
    };

    const cancelActiveSpeech = (): void => {
        if (activeWasmPreloadAbort) {
            activeWasmPreloadAbort.abort();
            activeWasmPreloadAbort = null;
        }
        if (activeSpeechAbort) {
            activeSpeechAbort.abort();
            activeSpeechAbort = null;
        }
        if (activeSpeechHandle) {
            activeSpeechHandle.cancel();
            activeSpeechHandle = null;
        }
        speechState = 'idle';
        resetSpeechButton();
    };

    if (searchForm && wordInput && directionSelect) {
        let debounceTimer: ReturnType<typeof setTimeout> | undefined;
        let suggestionDebounceTimer: ReturnType<typeof setTimeout> | undefined;
        let isComposingInput = false;

        const clearSearchTimers = (): void => {
            if (debounceTimer !== undefined) {
                clearTimeout(debounceTimer);
                debounceTimer = undefined;
            }
            if (suggestionDebounceTimer !== undefined) {
                clearTimeout(suggestionDebounceTimer);
                suggestionDebounceTimer = undefined;
            }
        };
        clearPendingSearchTimers = clearSearchTimers;

        const handleInputChange = (): void => {
            clearSearchTimers();
            closeSuggestionsListbox();
            syncClearButton();
            invalidatePendingTranslation(false);
            const direction = directionSelect.value as SearchDirection;
            const trimmed = wordInput.value.trim();

            if (trimmed.length === 0) {
                void updateSuggestions('', direction, false);
                executeSearch('', direction);
                return;
            }

            suggestionDebounceTimer = setTimeout(() => {
                suggestionDebounceTimer = undefined;
                void updateSuggestions(wordInput.value, directionSelect.value as SearchDirection, true);
            }, SUGGESTIONS_DEBOUNCE_MS);
            debounceTimer = setTimeout(() => {
                debounceTimer = undefined;
                executeSearch(wordInput.value, directionSelect.value as SearchDirection);
            }, 250);
        };

        const selectSuggestionTerm = (term: string): void => {
            clearSearchTimers();
            wordInput.value = term;
            syncClearButton();
            closeSuggestionsListbox();
            hideVoiceFallbackPanel();
            executeSearch(term, directionSelect.value as SearchDirection);
            wordInput.focus();
        };

        searchForm.addEventListener('submit', (e: Event) => {
            e.preventDefault();
            clearSearchTimers();
            closeSuggestionsListbox();
            hideVoiceFallbackPanel();
            executeSearch(wordInput.value, directionSelect.value as SearchDirection);
        });

        wordInput.addEventListener('compositionstart', () => {
            isComposingInput = true;
            clearSearchTimers();
            closeSuggestionsListbox();
        });

        wordInput.addEventListener('compositionend', () => {
            isComposingInput = false;
            handleInputChange();
        });

        wordInput.addEventListener('input', (e: Event) => {
            if (isComposingInput || (e as InputEvent).isComposing) {
                return;
            }
            handleInputChange();
        });

        wordInput.addEventListener('keydown', (evt: Event) => {
            const e = evt as KeyboardEvent;
            if (e.isComposing || isComposingInput) return;
            if (!suggestionsList) return;
            const options = suggestionsList.querySelectorAll<HTMLElement>('[role="option"]');

            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (suggestionsList.hidden) {
                    if (suggestionDebounceTimer !== undefined) {
                        clearTimeout(suggestionDebounceTimer);
                        suggestionDebounceTimer = undefined;
                    }
                    const openPromise = updateSuggestions(
                        wordInput.value,
                        directionSelect.value as SearchDirection,
                        true
                    );
                    const seqAtOpen = latestSuggestionSeq;
                    void openPromise.then(() => {
                        if (latestSuggestionSeq !== seqAtOpen || suggestionsList.hidden) return;
                        const reopened = suggestionsList.querySelectorAll<HTMLElement>('[role="option"]');
                        if (reopened.length > 0) {
                            setActiveSuggestion(0);
                        }
                    });
                    return;
                }
                if (options.length > 0) {
                    const nextIdx = activeSuggestionIndex < options.length - 1 ? activeSuggestionIndex + 1 : 0;
                    setActiveSuggestion(nextIdx);
                }
            } else if (e.key === 'ArrowUp') {
                if (suggestionsList.hidden || options.length === 0) return;
                e.preventDefault();
                const prevIdx = activeSuggestionIndex <= 0 ? options.length - 1 : activeSuggestionIndex - 1;
                setActiveSuggestion(prevIdx);
            } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!suggestionsList.hidden && activeSuggestionIndex >= 0 && options[activeSuggestionIndex]) {
                    const chosen = options[activeSuggestionIndex].dataset.value || options[activeSuggestionIndex].textContent || '';
                    if (chosen) {
                        selectSuggestionTerm(chosen);
                    }
                } else {
                    clearSearchTimers();
                    closeSuggestionsListbox();
                    hideVoiceFallbackPanel();
                    executeSearch(wordInput.value, directionSelect.value as SearchDirection);
                }
            } else if (e.key === 'Escape') {
                if (suggestionDebounceTimer !== undefined) {
                    clearTimeout(suggestionDebounceTimer);
                    suggestionDebounceTimer = undefined;
                }
                if (!suggestionsList.hidden) {
                    e.preventDefault();
                }
                closeSuggestionsListbox();
            }
        });

        wordInput.addEventListener('blur', () => {
            if (suggestionDebounceTimer !== undefined) {
                clearTimeout(suggestionDebounceTimer);
                suggestionDebounceTimer = undefined;
            }
            closeSuggestionsListbox();
        });

        if (suggestionsList) {
            suggestionsList.addEventListener('mousedown', (e: MouseEvent) => {
                const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="option"]');
                if (!target) return;
                e.preventDefault();
                const value = target.dataset.value || target.textContent || '';
                if (value) {
                    selectSuggestionTerm(value);
                }
            });
        }

        if (clearSearchBtn) {
            clearSearchBtn.addEventListener('click', () => {
                clearSearchTimers();
                wordInput.value = '';
                syncClearButton();
                const direction = directionSelect.value as SearchDirection;
                void updateSuggestions('', direction, false);
                executeSearch('', direction);
                wordInput.focus();
            });
        }

        directionSelect.addEventListener('change', () => {
            if (suggestionDebounceTimer !== undefined) {
                clearTimeout(suggestionDebounceTimer);
                suggestionDebounceTimer = undefined;
            }
            stopTranslationAudio();
            invalidatePendingTranslation(true);
            const direction = directionSelect.value as SearchDirection;
            syncDirectionLabels(direction);
            void updateSuggestions(wordInput.value, direction, false);
            renderQuickChips(direction);
            if (wordInput.value.trim().length > 0) {
                executeSearch(wordInput.value, direction);
            } else {
                renderTranslationOutput('', direction);
            }
        });

        const diacriticBtns = document.querySelectorAll('.diacritic-btn');
        diacriticBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const char = (btn as HTMLElement).dataset.char || btn.textContent || '';
                const start = wordInput.selectionStart ?? wordInput.value.length;
                const end = wordInput.selectionEnd ?? wordInput.value.length;
                const val = wordInput.value;
                wordInput.value = val.substring(0, start) + char + val.substring(end);
                wordInput.focus();
                const newPos = start + char.length;
                wordInput.setSelectionRange(newPos, newPos);
                syncClearButton();
                wordInput.dispatchEvent(new Event('input'));
            });
        });

        if (quickChipsList) {
            quickChipsList.addEventListener('click', (e: Event) => {
                const chip = (e.target as HTMLElement | null)?.closest<HTMLElement>('.suggest-chip');
                if (!chip) return;
                clearSearchTimers();
                const query = chip.dataset.query || chip.textContent || '';
                hideVoiceFallbackPanel();
                closeSuggestionsListbox();
                wordInput.value = query;
                syncClearButton();
                wordInput.focus();
                executeSearch(query, directionSelect.value as SearchDirection);
            });
        }

        syncClearButton();
    }

    const showVoiceFallbackPanel = (info: SpeechFallbackInfo): void => {
        if (!wordInput || !isHomeActive()) return;
        wordInput.focus();
        if (!voiceFallbackPanel) return;
        if (voiceFallbackMessage) {
            voiceFallbackMessage.textContent = info.isWasmCached
                ? 'Không nhận được giọng nói từ trình duyệt. Hãy bấm mic trên bàn phím (Gboard / iOS / Win+H / Fn — 0 MB) hoặc chạy AI Whisper WASM đã lưu offline.'
                : 'Trình duyệt hoặc mạng chưa hỗ trợ đọc trực tiếp. Hãy bấm mic trên bàn phím (Gboard / iOS / Win+H / Fn — 0 MB), hoặc tải AI Whisper WASM (~45MB) làm phương án dự phòng offline.';
        }
        if (btnVoiceWasm) {
            btnVoiceWasm.disabled = !info.canUseWasm || (!info.isOnline && !info.isWasmCached);
            const labelSpan = btnVoiceWasm.querySelector('span');
            if (labelSpan) {
                labelSpan.textContent = info.isWasmCached
                    ? 'Chạy AI Whisper WASM (đã lưu)'
                    : 'Tải & chạy AI Whisper WASM (~45MB)';
            }
        }
        voiceFallbackPanel.hidden = false;
    };

    const runSpeechCapture = async (forceWasm: boolean): Promise<void> => {
        if (!speechBtn || !wordInput || !directionSelect) return;
        if (!isHomeActive()) return;

        if (speechState !== 'idle') {
            if (speechState === 'listening' && activeSpeechHandle) {
                speechState = 'processing';
                activeSpeechHandle.stop();
                return;
            }
            cancelActiveSpeech();
            return;
        }

        if (directionSelect.value !== 'viet_to_ethnic') {
            showToast(
                'Nhập giọng nói hiện chỉ hỗ trợ Tiếng Việt — bấm đổi chiều sang Việt → Xơ Đăng để dùng mic',
                'info'
            );
            return;
        }

        speechState = 'starting';
        const controller = new AbortController();
        activeSpeechAbort = controller;

        const handle = await startSmartVietnameseSpeech({
            forceWasm,
            signal: controller.signal,
            onStateChange: (nextState) => {
                if (controller.signal.aborted || activeSpeechAbort !== controller) return;
                speechState = nextState;
            },
            onTierSelected: (tier) => {
                if (controller.signal.aborted || activeSpeechAbort !== controller) return;
                if (voiceFallbackPanel && tier !== 'keyboard') {
                    voiceFallbackPanel.hidden = true;
                }
            },
            onStatus: (message) => {
                if (controller.signal.aborted || activeSpeechAbort !== controller) return;
                showToast(message, 'info');
            },
            onStart: (tier) => {
                if (controller.signal.aborted || activeSpeechAbort !== controller) return;
                speechState = 'listening';
                speechBtn.classList.add('recording');
                speechBtn.setAttribute('aria-pressed', 'true');
                const toastMessage = tier === 'on-device'
                    ? 'Đang nghe tiếng Việt offline (trên thiết bị)...'
                    : tier === 'wasm'
                        ? 'Đang ghi âm AI offline... Nhấn micro lần nữa để dừng'
                        : 'Đang lắng nghe... Hãy nói từ cần tra';
                showToast(toastMessage, 'info');
            },
            onProcessing: () => {
                if (controller.signal.aborted || activeSpeechAbort !== controller) return;
                speechState = 'processing';
                showToast('Đang chuyển giọng nói thành chữ...', 'info');
            },
            onResult: (recognizedText: string) => {
                if (controller.signal.aborted || activeSpeechAbort !== controller) return;
                speechState = 'idle';
                activeSpeechAbort = null;
                activeSpeechHandle = null;
                resetSpeechButton();
                closeSuggestionsListbox();
                wordInput.value = recognizedText;
                syncClearButton();
                executeSearch(recognizedText, directionSelect.value as SearchDirection);
            },
            onError: (err: string) => {
                if (controller.signal.aborted || activeSpeechAbort !== controller) return;
                speechState = 'idle';
                activeSpeechAbort = null;
                activeSpeechHandle = null;
                resetSpeechButton();
                showToast(`Lỗi nhận diện giọng nói: ${err}`, 'error');
            },
            onEnd: () => {
                if (activeSpeechAbort === controller) {
                    speechState = 'idle';
                    activeSpeechAbort = null;
                    activeSpeechHandle = null;
                    resetSpeechButton();
                }
            },
            onFallbackKeyboard: (info) => {
                if (controller.signal.aborted || activeSpeechAbort !== controller) return;
                speechState = 'idle';
                activeSpeechAbort = null;
                activeSpeechHandle = null;
                resetSpeechButton();
                showVoiceFallbackPanel(info);
            }
        });

        if (controller.signal.aborted || activeSpeechAbort !== controller || !isHomeActive()) {
            handle.cancel();
            if (activeSpeechAbort === controller) {
                activeSpeechAbort = null;
                activeSpeechHandle = null;
                speechState = 'idle';
                resetSpeechButton();
            }
            return;
        }

        const latestState = speechState as SpeechState;
        if (handle.tier !== 'keyboard' && latestState !== 'idle') {
            activeSpeechHandle = handle;
        } else if (latestState === 'starting') {
            speechState = 'idle';
            if (activeSpeechAbort === controller) {
                activeSpeechAbort = null;
            }
        }
    };

    if (speechBtn && wordInput && directionSelect) {
        speechBtn.addEventListener('click', () => {
            void runSpeechCapture(false);
        });
    }

    if (btnVoiceKeyboard && wordInput) {
        btnVoiceKeyboard.addEventListener('click', () => {
            hideVoiceFallbackPanel();
            wordInput.focus();
            showToast('Nhấn nút micro trên bàn phím điện thoại hoặc Win+H / Fn để nhập giọng nói.', 'info');
        });
    }

    if (btnCloseVoiceFallback && voiceFallbackPanel) {
        btnCloseVoiceFallback.addEventListener('click', () => {
            hideVoiceFallbackPanel();
        });
    }

    if (btnVoiceWasm) {
        btnVoiceWasm.addEventListener('click', async () => {
            if (!isHomeActive() || voiceFallbackPanel?.hidden) return;
            btnVoiceWasm.disabled = true;
            if (voiceWasmProgress) voiceWasmProgress.hidden = false;
            if (voiceWasmProgressBar) voiceWasmProgressBar.style.width = '0%';
            if (voiceWasmProgressText) voiceWasmProgressText.textContent = 'Đang khởi tạo AI Whisper WASM (~45MB)...';

            const preloadController = new AbortController();
            activeWasmPreloadAbort = preloadController;

            try {
                const { preloadWhisperModel } = await import('@/services/whisper-stt.service');
                await preloadWhisperModel((percent: number) => {
                    if (preloadController.signal.aborted) return;
                    if (voiceWasmProgressBar) voiceWasmProgressBar.style.width = `${percent}%`;
                    if (voiceWasmProgressText) voiceWasmProgressText.textContent = `Đang tải mô hình AI tiếng Việt: ${percent}%`;
                }, preloadController.signal);

                if (preloadController.signal.aborted || activeWasmPreloadAbort !== preloadController) {
                    return;
                }
                activeWasmPreloadAbort = null;

                const canLaunchMic = isHomeActive() && Boolean(voiceFallbackPanel && !voiceFallbackPanel.hidden);
                if (voiceWasmProgress) voiceWasmProgress.hidden = true;
                if (voiceFallbackPanel) voiceFallbackPanel.hidden = true;
                btnVoiceWasm.disabled = false;

                if (!canLaunchMic) {
                    return;
                }
                await runSpeechCapture(true);
            } catch (err: unknown) {
                if (activeWasmPreloadAbort === preloadController) {
                    activeWasmPreloadAbort = null;
                }
                btnVoiceWasm.disabled = false;
                if (voiceWasmProgress) voiceWasmProgress.hidden = true;
                if (preloadController.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
                    return;
                }
                const message = err instanceof Error ? err.message : 'Không thể tải mô hình AI Whisper WASM.';
                showToast(message, 'error');
            }
        });
    }

    const unsubscribeTab = eventBus.on('tab:change', (sectionId: string) => {
        if (sectionId !== 'home') {
            cancelActiveSpeech();
            stopTranslationAudio();
            hideVoiceFallbackPanel();
            closeSuggestionsListbox();
            closeOfflinePopover();
            resultDiv?.querySelectorAll('audio').forEach((audio) => {
                if (!audio.paused) {
                    audio.pause();
                }
            });
        }
    });

    const unsubscribeDictionary = onDictionaryUpdated((updated: DictionaryEntry[]) => {
        receivedCorpusUpdate = true;
        applyLoadedCorpus(updated, true);
        if (offlineAudioPopover && !offlineAudioPopover.hidden) {
            void checkOfflineAudioState();
        }
    });
    disposeHome = () => {
        disposed = true;
        latestSearchSeq++;
        latestTranslationSeq++;
        if (resizeRafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(resizeRafId);
            resizeRafId = null;
        }
        closeSuggestionsListbox();
        closeOfflinePopover();
        document.removeEventListener('click', handleOfflineDocClick);
        document.removeEventListener('keydown', handleOfflineKeydown);
        unsubscribeTab();
        unsubscribeDictionary();
        cancelActiveSpeech();
        cancelIdleTranslatorWarmup();
        clearPendingSearchTimers();
        clearAutoAiTimer();
        stopTranslationAudio();
    };

    let packIndexPromise: Promise<AudioPackIndex | null> | undefined;
    let downloadingAudio = false;
    const getPackIndex = (): Promise<AudioPackIndex | null> => {
        packIndexPromise ??= fetchAudioPackIndex().then((index) => {
            if (!index) packIndexPromise = undefined;
            return index;
        });
        return packIndexPromise;
    };

    function setOfflineReadyUI(cached: number, total: number, statusMessage: string): void {
        if (!btnDownload || !downloadStatus || !progressContainer) return;
        progressContainer.style.display = 'none';
        progressContainer.setAttribute('aria-valuenow', '100');
        btnDownload.innerHTML = `${getLucideIcon('check-circle', 'lucide-icon', 18)} <span>Đã sẵn sàng offline (${cached}/${total})</span>`;
        btnDownload.style.background = 'var(--color-primary)';
        btnDownload.style.color = 'var(--text-inverse)';
        btnDownload.style.borderColor = 'var(--color-primary-hover)';
        btnDownload.style.opacity = '1';
        btnDownload.disabled = true;
        downloadStatus.textContent = statusMessage;
        setOfflineTriggerState('ready', `Đã sẵn sàng offline (${cached}/${total} âm thanh)`);
    }

    async function runOfflineAudioSync(): Promise<void> {
        if (!btnDownload || !progressContainer || !progressBar || !progressText || !downloadStatus) return;
        if (downloadingAudio) return;

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            progressContainer.style.display = 'none';
            progressContainer.setAttribute('aria-valuenow', '0');
            showToast('Đang ngoại tuyến. Vui lòng kết nối mạng để tải gói phát âm.', 'warning');
            return;
        }

        downloadingAudio = true;
        setOfflineTriggerState('downloading', 'Đang tải gói phát âm ngoại tuyến...');
        btnDownload.disabled = true;
        btnDownload.style.opacity = '0.7';
        btnDownload.innerHTML = `${getLucideIcon('rotate-ccw', 'lucide-icon', 18)} <span>Đang chuẩn bị dữ liệu...</span>`;
        progressBar.style.width = '0%';
        progressContainer.setAttribute('aria-valuenow', '0');
        progressContainer.style.display = 'block';

        const corpus = dictionaryData;
        const driveIds = filterValidDriveIds(corpus.map(d => d.driveId));
        try {
            const packIndexToUse = await getPackIndex();
            const result = await downloadOfflineAudio(
                driveIds,
                (loaded: number, total: number, percent: number) => {
                    progressBar.style.width = `${percent}%`;
                    progressContainer.setAttribute('aria-valuenow', String(percent));
                    progressText.textContent = `Đang tải: ${loaded}/${total} (${percent}%)`;
                },
                packIndexToUse
            );

            btnDownload.style.opacity = '1';
            if (result.total > 0 && result.cached >= result.total) {
                setOfflineReadyUI(
                    result.cached,
                    result.total,
                    `Đã sẵn sàng offline (${result.cached}/${result.total} tệp âm thanh). Bạn có thể nghe phát âm khi mất mạng.`
                );
                showToast('Tải thành công âm thanh offline!', 'success');
            } else {
                progressContainer.style.display = 'none';
                btnDownload.disabled = false;
                btnDownload.style.background = '';
                btnDownload.style.color = '';
                btnDownload.style.borderColor = '';
                btnDownload.innerHTML = `${getLucideIcon('download', 'lucide-icon', 18)} <span>Thử tải lại (${result.cached}/${result.total})</span>`;
                downloadStatus.textContent = `Đã tải được ${result.cached}/${result.total} file âm thanh. Vui lòng thử lại khi mạng ổn định.`;
                setOfflineTriggerState('idle', `Gói phát âm ngoại tuyến (${result.cached}/${result.total})`);
                showToast(`Chỉ tải được ${result.cached}/${result.total} file âm thanh.`, 'warning');
            }
        } catch {
            progressContainer.style.display = 'none';
            btnDownload.style.opacity = '1';
            btnDownload.disabled = false;
            btnDownload.style.background = '';
            btnDownload.style.color = '';
            btnDownload.style.borderColor = '';
            btnDownload.innerHTML = `${getLucideIcon('download', 'lucide-icon', 18)} <span>Thử tải lại</span>`;
            setOfflineTriggerState('idle', 'Gói phát âm ngoại tuyến — nhấn để thử tải lại');
            showToast('Tải gói âm thanh offline thất bại. Vui lòng thử lại.', 'error');
        } finally {
            downloadingAudio = false;
            if (corpus !== dictionaryData) void checkOfflineAudioState();
        }
    }

    async function checkOfflineAudioState(): Promise<void> {
        if (!btnDownload || !downloadStatus) return;
        const corpus = dictionaryData;
        const driveIds = filterValidDriveIds(corpus.map(d => d.driveId));
        if (typeof window === 'undefined' || !('caches' in window) || driveIds.length === 0) {
            return;
        }
        const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
        const packIndex = isOnline ? await getPackIndex() : null;
        const status = await hasOfflineAudioUpdates(driveIds, packIndex);
        if (disposed || downloadingAudio || corpus !== dictionaryData) return;

        if (status.total > 0 && !status.needsSync) {
            setOfflineReadyUI(
                status.cached,
                status.total,
                `Đã sẵn sàng offline (${status.cached}/${status.total} tệp âm thanh). Sẵn sàng học offline 100%!`
            );
            return;
        }

        if (status.cached > 0) {
            btnDownload.innerHTML = `${getLucideIcon('download', 'lucide-icon', 18)} <span>Cập nhật âm thanh (${status.cached}/${status.total})</span>`;
            downloadStatus.textContent = `Đã lưu ${status.cached}/${status.total} file âm thanh mới nhất.`;
        }
    }

    if (btnDownload && progressContainer && progressBar && progressText && downloadStatus) {
        btnDownload.addEventListener('click', () => {
            void runOfflineAudioSync();
        });
    }

    if (statQuestions) {
        void fetchStaticManifest().then((manifest) => {
            const count = manifest?.chunks.quiz.count;
            if (!disposed && typeof count === 'number' && count > 0) {
                statQuestions.textContent = `${count.toLocaleString('vi-VN')}+`;
            }
        });
    }
    await loadDictionaryData();
}

export function getLoadedDictionary(): DictionaryEntry[] {
    return dictionaryData;
}
