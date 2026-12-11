import '@/styles/features/chat.css';
import { fetchChatData, fetchDictionaryData } from '@/services/sheets.service';
import {
    getInitialFaqItems,
    parseFaqRows,
    findFaqMatch,
    findTopFaqMatches,
    extractLexiconLookupIntent,
    pickRandomFaqSuggestions,
    type BotFAQ,
    type LexiconLookupIntent
} from '@/services/faq.service';
import {
    normalizeUnicodeNFC,
    stripDiacritics,
    type DictionaryEntry
} from '@/services/dictionary.service';
import { translateText } from '@/services/translation.service';
import { getLucideIcon } from '@/utils/icons';
import { hasOpenedChat, setHasOpenedChat } from '@/services/storage.service';
import { eventBus } from '@/utils/event-bus';

const MAX_CHAT_DOM_NODES = 80;
let activeChatCleanup: (() => void) | null = null;

export function createSuggestionButton(questionText: string, onClick: (q: string) => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chat-suggestion-btn';
    btn.textContent = questionText;
    btn.addEventListener('click', () => onClick(questionText));
    return btn;
}

function normalizeLookupKey(value: string): string {
    return normalizeUnicodeNFC(value)
        .toLowerCase()
        .trim()
        .replace(/[?!.,;:…]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function foldLookupKey(value: string): string {
    return stripDiacritics(normalizeLookupKey(value)).replace(/đ/g, 'd');
}

function findDirectDictionaryEntries(
    term: string,
    field: 'viet' | 'ethnic',
    entries: DictionaryEntry[]
): { exactMatches: DictionaryEntry[]; foldedMatches: DictionaryEntry[] } {
    const normTerm = normalizeLookupKey(term);
    if (!normTerm) return { exactMatches: [], foldedMatches: [] };
    const foldedTerm = foldLookupKey(term);

    const exactMatches: DictionaryEntry[] = [];
    const foldedMatches: DictionaryEntry[] = [];

    for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        const raw = field === 'viet' ? entry.viet : entry.ethnic;
        if (!raw) continue;
        const normVal = normalizeLookupKey(raw);
        if (normVal === normTerm) {
            exactMatches.push(entry);
            continue;
        }
        if (normVal.includes(';') || normVal.includes(',')) {
            const parts = normVal.split(/[;,]/).map((p) => p.trim());
            if (parts.includes(normTerm)) {
                exactMatches.push(entry);
                continue;
            }
        }
        if (foldLookupKey(raw) === foldedTerm) {
            foldedMatches.push(entry);
        }
    }
    return { exactMatches, foldedMatches };
}

function formatEntryFallbackReply(
    term: string,
    direction: 'viet_to_ethnic' | 'ethnic_to_viet',
    matchedEntries: DictionaryEntry[]
): string {
    const uniqueTargets: string[] = [];
    const seen = new Set<string>();
    let bestPron = '';
    let bestExampleEthnic = '';
    let bestExampleViet = '';

    for (let i = 0; i < matchedEntries.length; i += 1) {
        const e = matchedEntries[i];
        const targetVal = (direction === 'viet_to_ethnic' ? e.ethnic : e.viet).trim();
        const key = normalizeLookupKey(targetVal);
        if (targetVal && !seen.has(key) && uniqueTargets.length < 3) {
            seen.add(key);
            uniqueTargets.push(targetVal);
        }
        if (!bestPron && e.pronunciation) bestPron = e.pronunciation.trim();
        if (!bestExampleEthnic && e.exampleEthnic && e.exampleViet) {
            bestExampleEthnic = e.exampleEthnic.trim();
            bestExampleViet = e.exampleViet.trim();
        }
    }

    const targetsFormatted = uniqueTargets.map((t) => `"${t}"`).join(', ');
    const pron = bestPron ? ` (/${bestPron}/)` : '';
    const example =
        bestExampleEthnic && bestExampleViet
            ? `\nVí dụ: "${bestExampleEthnic}" — ${bestExampleViet}`
            : '';
    if (direction === 'viet_to_ethnic') {
        return `📖 Tra nhanh từ điển: "${term}" trong tiếng Xơ Đăng là ${targetsFormatted}${pron}.${example}`;
    }
    return `📖 Tra nhanh từ điển: "${term}" (tiếng Xơ Đăng) nghĩa là ${targetsFormatted}${pron}.${example}`;
}

function resolveLexiconReply(
    intent: LexiconLookupIntent,
    entries: DictionaryEntry[]
): string | null {
    if (entries.length === 0 || !intent.term) return null;
    const term = intent.term.trim();
    const normTerm = normalizeLookupKey(term);
    if (!normTerm) return null;

    // 1. Direct exact / folded headword lookup first (strictly honoring explicit directionHint!)
    if (intent.directionHint === 'viet_to_ethnic') {
        const vRes = findDirectDictionaryEntries(term, 'viet', entries);
        const hits = vRes.exactMatches.length > 0 ? vRes.exactMatches : vRes.foldedMatches;
        if (hits.length > 0) return formatEntryFallbackReply(term, 'viet_to_ethnic', hits);
    } else if (intent.directionHint === 'ethnic_to_viet') {
        const xRes = findDirectDictionaryEntries(term, 'ethnic', entries);
        const hits = xRes.exactMatches.length > 0 ? xRes.exactMatches : xRes.foldedMatches;
        if (hits.length > 0) return formatEntryFallbackReply(term, 'ethnic_to_viet', hits);
    } else {
        const xRes = findDirectDictionaryEntries(term, 'ethnic', entries);
        const vRes = findDirectDictionaryEntries(term, 'viet', entries);
        if (xRes.exactMatches.length > 0 && vRes.exactMatches.length === 0) {
            return formatEntryFallbackReply(term, 'ethnic_to_viet', xRes.exactMatches);
        }
        if (vRes.exactMatches.length > 0) {
            return formatEntryFallbackReply(term, 'viet_to_ethnic', vRes.exactMatches);
        }
        if (xRes.exactMatches.length > 0) {
            return formatEntryFallbackReply(term, 'ethnic_to_viet', xRes.exactMatches);
        }
        if (vRes.foldedMatches.length > 0) {
            return formatEntryFallbackReply(term, 'viet_to_ethnic', vRes.foldedMatches);
        }
        if (xRes.foldedMatches.length > 0) {
            return formatEntryFallbackReply(term, 'ethnic_to_viet', xRes.foldedMatches);
        }
    }

    // 2. Offline translator fallback: strictly honor explicit directionHint (NEVER silently flip target language!)
    const minConfidence = intent.isExplicit ? 0.7 : 0.9;
    const directions: Array<'viet_to_ethnic' | 'ethnic_to_viet'> =
        intent.directionHint === 'viet_to_ethnic'
            ? ['viet_to_ethnic']
            : intent.directionHint === 'ethnic_to_viet'
              ? ['ethnic_to_viet']
              : ['viet_to_ethnic', 'ethnic_to_viet'];

    let best: {
        direction: 'viet_to_ethnic' | 'ethnic_to_viet';
        text: string;
        isPartial: boolean;
        score: number;
    } | null = null;

    for (const dir of directions) {
        const res = translateText(term, dir, entries);
        if (res.mode === 'empty' || res.mode === 'unmatched' || res.matchedCount === 0) {
            continue;
        }
        if (res.confidence < minConfidence) continue;
        if (!intent.isExplicit && res.matchedCount < res.totalCount) continue;
        // Require full word coverage on short 1-2 word phrases so unknown words aren't presented as translated
        if (res.totalCount <= 2 && res.matchedCount < res.totalCount) continue;

        const outNorm = normalizeLookupKey(res.translatedText);
        if (!outNorm || outNorm === normTerm || foldLookupKey(res.translatedText) === foldLookupKey(term)) {
            continue;
        }
        const isPartial = res.matchedCount < res.totalCount;
        const rank =
            res.confidence +
            (res.mode === 'exact' || res.mode === 'memory' ? 0.25 : 0) -
            (isPartial ? 0.15 : 0);
        if (!best || rank > best.score) {
            best = { direction: dir, text: res.translatedText, isPartial, score: rank };
        }
    }

    if (!best) return null;
    const partialNote = best.isPartial
        ? ' (một số từ chưa có trong từ điển được giữ nguyên)'
        : '';
    if (best.direction === 'viet_to_ethnic') {
        return `📖 Dịch nhanh sang tiếng Xơ Đăng: "${term}" → "${best.text}".${partialNote}`;
    }
    return `📖 Dịch nhanh sang tiếng Việt: "${term}" → "${best.text}".${partialNote}`;
}

export function initChat(autoOpen: boolean = false): void {
    activeChatCleanup?.();

    const chatToggleBtn = document.getElementById('chatToggleBtn');
    const closeChatBtn = document.getElementById('closeChatBtn');
    const chatBackdrop = document.getElementById('chatBackdrop');
    const chatWindow = document.getElementById('chatWindow');
    const chatNotification = document.getElementById('chatNotification');
    const chatMessages = document.getElementById('chatMessages');
    const chatInput = document.getElementById('chatInput') as HTMLInputElement | null;
    const sendChatBtn = document.getElementById('sendChatBtn');

    let faqs: BotFAQ[] = getInitialFaqItems();
    let cachedDictionary: DictionaryEntry[] | null = null;
    let isChatOpen = false;
    let isLoadingFaqs = false;
    let isDisposed = false;
    let activeTypingTurns = 0;
    let replyQueue: Promise<void> = Promise.resolve();

    const usedQuestions = new Set<string>();
    const abortController = new AbortController();
    const { signal } = abortController;
    const pendingTimerResolvers = new Map<ReturnType<typeof setTimeout>, (alive: boolean) => void>();

    function isUiAlive(): boolean {
        return !isDisposed && typeof document !== 'undefined' && Boolean(chatMessages?.isConnected);
    }

    function waitSafe(ms: number): Promise<boolean> {
        return new Promise((resolve) => {
            if (!isUiAlive()) {
                resolve(false);
                return;
            }
            const timer = setTimeout(() => {
                pendingTimerResolvers.delete(timer);
                resolve(isUiAlive());
            }, ms);
            pendingTimerResolvers.set(timer, resolve);
        });
    }

    async function loadDictionaryEntriesSafe(): Promise<DictionaryEntry[]> {
        if (cachedDictionary && cachedDictionary.length > 0) {
            return cachedDictionary;
        }
        try {
            const entries = await fetchDictionaryData();
            if (Array.isArray(entries) && entries.length > 0) {
                cachedDictionary = entries;
                return entries;
            }
        } catch {
            // Silently fall back to FAQ suggestions if dictionary data is unavailable
        }
        return [];
    }

    function syncChatWindowInert(open: boolean): void {
        if (!chatWindow) return;
        chatWindow.setAttribute('aria-hidden', String(!open));
        if (open) {
            chatWindow.removeAttribute('inert');
            (chatWindow as HTMLElement & { inert?: boolean }).inert = false;
        } else {
            chatWindow.setAttribute('inert', '');
            (chatWindow as HTMLElement & { inert?: boolean }).inert = true;
        }
    }

    if (chatMessages) {
        chatMessages.setAttribute('role', 'log');
        chatMessages.setAttribute('aria-live', 'polite');
    }

    if (chatToggleBtn) {
        chatToggleBtn.setAttribute('aria-controls', 'chatWindow');
        chatToggleBtn.setAttribute('aria-expanded', 'false');
    }

    // Reset any leftover open visual state before initializing (handles re-init with autoOpen=false cleanly)
    chatWindow?.classList.remove('active');
    chatBackdrop?.classList.remove('active');
    syncChatWindowInert(false);

    function renderInitialSuggestions(): void {
        if (!isUiAlive()) return;
        const suggestionsList = document.getElementById('chatSuggestionsList');
        if (!suggestionsList) return;
        suggestionsList.replaceChildren();
        const randomSuggestions = pickRandomFaqSuggestions(faqs, 3, usedQuestions);
        randomSuggestions.forEach((q: BotFAQ) => {
            const btn = createSuggestionButton(q.question, (selectedQuestion: string) => {
                void handleUserMessage(selectedQuestion);
            });
            suggestionsList.appendChild(btn);
        });
    }

    function setFaqStatus(message: string | null): void {
        if (!isUiAlive()) return;
        const statusEl = document.getElementById('chatFaqStatus');
        if (!statusEl) return;
        if (!message) {
            statusEl.hidden = true;
            statusEl.replaceChildren();
            return;
        }
        statusEl.replaceChildren();
        const msgSpan = document.createElement('span');
        msgSpan.textContent = message;

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'chat-retry-faq-btn';
        retryBtn.innerHTML = `${getLucideIcon('rotate-ccw', 'lucide-icon', 14)}<span>Thử tải lại</span>`;
        retryBtn.addEventListener(
            'click',
            () => {
                void loadFaqs();
            },
            { signal }
        );

        statusEl.appendChild(msgSpan);
        statusEl.appendChild(retryBtn);
        statusEl.hidden = false;
    }

    async function loadFaqs(): Promise<void> {
        if (isLoadingFaqs || !isUiAlive()) return;
        isLoadingFaqs = true;
        try {
            const rawRows = await fetchChatData();
            if (!isUiAlive()) return;
            const loadedFaqs = parseFaqRows(rawRows);
            if (loadedFaqs.length > 0) {
                faqs = loadedFaqs;
                setFaqStatus(null);
                renderInitialSuggestions();
            } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                setFaqStatus('Bạn đang ngoại tuyến. Đang dùng bộ câu hỏi gợi ý cơ bản.');
            }
        } catch (err: unknown) {
            if (!isUiAlive()) return;
            console.error('Failed to load chat FAQs:', err);
            if (faqs.length === 0) {
                faqs = getInitialFaqItems();
            }
            const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
            setFaqStatus(
                isOffline
                    ? 'Bạn đang ngoại tuyến. Đang dùng bộ câu hỏi gợi ý cơ bản.'
                    : 'Không thể tải đầy đủ câu hỏi gợi ý. Đang dùng bộ gợi ý mặc định.'
            );
        } finally {
            isLoadingFaqs = false;
        }
        if (isUiAlive() && chatMessages && chatMessages.children.length === 0) {
            displayWelcome();
        }
    }

    function toggleChat(forceOpen?: boolean, returnFocus: boolean = false): void {
        if (!chatWindow || typeof document === 'undefined') return;
        const wasFocusInside = chatWindow.contains(document.activeElement);
        isChatOpen = forceOpen !== undefined ? forceOpen : !isChatOpen;

        if (chatToggleBtn) {
            chatToggleBtn.setAttribute('aria-expanded', String(isChatOpen));
        }

        if (isChatOpen) {
            syncChatWindowInert(true);
            chatWindow.classList.add('active');
            chatBackdrop?.classList.add('active');
            setHasOpenedChat(true);
            if (chatNotification) chatNotification.style.display = 'none';
            if (chatInput) chatInput.focus();
        } else {
            chatWindow.classList.remove('active');
            chatBackdrop?.classList.remove('active');
            syncChatWindowInert(false);
            if ((returnFocus || wasFocusInside) && chatToggleBtn) {
                chatToggleBtn.focus();
            }
        }
    }

    if (chatToggleBtn) {
        if (!hasOpenedChat() && chatNotification) {
            chatNotification.style.display = 'flex';
        }
        chatToggleBtn.addEventListener('click', () => toggleChat(), { signal });
    }

    if (closeChatBtn) {
        closeChatBtn.addEventListener('click', () => toggleChat(false, true), { signal });
    }

    if (chatBackdrop) {
        chatBackdrop.addEventListener('click', () => toggleChat(false, true), { signal });
    }

    document.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
            if (!isUiAlive()) return;
            if (e.key === 'Escape' && isChatOpen) {
                e.preventDefault();
                toggleChat(false, true);
            }
        },
        { signal }
    );

    const offTabChange = eventBus.on('tab:change', () => {
        if (!isUiAlive()) return;
        if (isChatOpen && typeof window !== 'undefined' && window.innerWidth <= 768) {
            toggleChat(false, false);
        }
    });

    activeChatCleanup = () => {
        isDisposed = true;
        abortController.abort();
        pendingTimerResolvers.forEach((resolve, timer) => {
            clearTimeout(timer);
            resolve(false);
        });
        pendingTimerResolvers.clear();
        chatMessages?.querySelectorAll('.typing-indicator').forEach((el) => el.remove());
        offTabChange();
    };

    function formatCurrentTime(): string {
        const now = new Date();
        return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }

    function pruneChatDomNodes(): void {
        if (!chatMessages) return;
        while (chatMessages.children.length > MAX_CHAT_DOM_NODES) {
            chatMessages.firstElementChild?.remove();
        }
    }

    function displayMessage(text: string, sender: 'user' | 'bot'): void {
        if (!isUiAlive() || !chatMessages) return;

        const msgDiv = document.createElement('div');
        msgDiv.className = `message ${sender}`;

        const textContent = document.createElement('div');
        textContent.textContent = text;

        const timeDiv = document.createElement('div');
        timeDiv.className = 'message-time';
        timeDiv.textContent = formatCurrentTime();

        msgDiv.appendChild(textContent);
        msgDiv.appendChild(timeDiv);

        chatMessages.appendChild(msgDiv);
        pruneChatDomNodes();
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function appendSuggestionButtons(suggestions: BotFAQ[]): void {
        if (!isUiAlive() || !chatMessages || suggestions.length === 0) return;

        const followUpBox = document.createElement('div');
        followUpBox.className = 'chat-followup-box';

        const list = document.createElement('div');
        list.className = 'chat-suggestions-list';

        for (let i = 0; i < suggestions.length; i += 1) {
            const btn = createSuggestionButton(suggestions[i].question, (q: string) => {
                void handleUserMessage(q);
            });
            list.appendChild(btn);
        }

        followUpBox.appendChild(list);
        chatMessages.appendChild(followUpBox);
        pruneChatDomNodes();
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function pickContextualFollowUps(query: string, excludeQuestion?: string, count: number = 2): BotFAQ[] {
        const selected: BotFAQ[] = [];
        const seen = new Set<string>();
        if (excludeQuestion) seen.add(excludeQuestion);

        const related = findTopFaqMatches(query, faqs, count + 2);
        for (let i = 0; i < related.length && selected.length < count; i += 1) {
            const q = related[i].item;
            if (!seen.has(q.question)) {
                seen.add(q.question);
                selected.push(q);
            }
        }

        if (selected.length < count) {
            const extras = pickRandomFaqSuggestions(
                faqs.filter((f) => !seen.has(f.question)),
                count - selected.length,
                usedQuestions
            );
            for (let i = 0; i < extras.length && selected.length < count; i += 1) {
                seen.add(extras[i].question);
                selected.push(extras[i]);
            }
        }

        return selected;
    }

    function showTypingIndicator(): void {
        if (!isUiAlive() || !chatMessages) return;
        chatMessages.querySelectorAll('.typing-indicator').forEach((el) => el.remove());

        const typingDiv = document.createElement('div');
        typingDiv.className = 'typing-indicator';
        typingDiv.setAttribute('aria-hidden', 'true');
        for (let i = 0; i < 3; i++) {
            const dot = document.createElement('div');
            dot.className = 'typing-dot';
            typingDiv.appendChild(dot);
        }
        chatMessages.appendChild(typingDiv);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function hideTypingIndicatorIfIdle(): void {
        if (activeTypingTurns <= 0 && chatMessages) {
            chatMessages.querySelectorAll('.typing-indicator').forEach((el) => el.remove());
        }
    }

    function displayWelcome(): void {
        if (!isUiAlive() || !chatMessages || chatMessages.children.length > 0) return;

        displayMessage(
            'Xin chào! Tôi là trợ lý tiếng Xơ Đăng. Bạn có thể hỏi tự nhiên về từ vựng, phát âm, văn hóa Xơ Đăng hoặc cách dùng ứng dụng.',
            'bot'
        );

        const suggestionsBox = document.createElement('div');
        suggestionsBox.className = 'welcome-message';

        const header = document.createElement('h4');
        header.innerHTML = `${getLucideIcon('lightbulb', 'lucide-icon', 16)} <span>Gợi ý câu hỏi:</span>`;
        suggestionsBox.appendChild(header);

        const buttonsContainer = document.createElement('div');
        buttonsContainer.id = 'chatSuggestionsList';
        buttonsContainer.className = 'chat-suggestions-list';

        const statusContainer = document.createElement('div');
        statusContainer.id = 'chatFaqStatus';
        statusContainer.className = 'chat-faq-status';
        statusContainer.setAttribute('role', 'status');
        statusContainer.setAttribute('aria-live', 'polite');
        statusContainer.hidden = true;

        suggestionsBox.appendChild(buttonsContainer);
        suggestionsBox.appendChild(statusContainer);
        chatMessages.appendChild(suggestionsBox);
        renderInitialSuggestions();
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    async function resolveBotTurn(trimmed: string): Promise<{ reply: string; suggestions: BotFAQ[] }> {
        const bestFaq = findFaqMatch(trimmed, faqs);
        const lookupIntent = extractLexiconLookupIntent(trimmed);

        // 1. Tier 1 exact / folded FAQ match ALWAYS takes top precedence
        if (bestFaq && (bestFaq.matchType === 'exact' || bestFaq.matchType === 'folded')) {
            return {
                reply: bestFaq.item.answer,
                suggestions: pickContextualFollowUps(trimmed, bestFaq.item.question, 2)
            };
        }

        // 2. Explicit dictionary/translation command ("dịch cảm ơn", "Cây tiếng Xơ Đăng là gì?", "hngêi là gì")
        //    takes priority over semantic/fuzzy FAQ matches so vocabulary lookups aren't hijacked by tangential FAQs
        if (lookupIntent?.isExplicit) {
            const entries = await loadDictionaryEntriesSafe();
            if (!isUiAlive()) return { reply: '', suggestions: [] };
            const lexiconReply = resolveLexiconReply(lookupIntent, entries);
            if (lexiconReply) {
                return {
                    reply: lexiconReply,
                    suggestions: pickContextualFollowUps(trimmed, undefined, 2)
                };
            }
        }

        // 3. High-confidence semantic / fuzzy FAQ match
        if (bestFaq) {
            return {
                reply: bestFaq.item.answer,
                suggestions: pickContextualFollowUps(trimmed, bestFaq.item.question, 2)
            };
        }

        // 4. Implicit short term lookup (1–3 words without FAQ hit)
        if (lookupIntent && !lookupIntent.isExplicit) {
            const entries = await loadDictionaryEntriesSafe();
            if (!isUiAlive()) return { reply: '', suggestions: [] };
            const lexiconReply = resolveLexiconReply(lookupIntent, entries);
            if (lexiconReply) {
                return {
                    reply: lexiconReply,
                    suggestions: pickContextualFollowUps(trimmed, undefined, 2)
                };
            }
        }

        // 5. Helpful near-miss fallback: top 3 closest FAQ questions or popular picks
        const closestMatches = findTopFaqMatches(trimmed, faqs, 3);
        if (closestMatches.length > 0) {
            return {
                reply: 'Mình chưa chắc chắn hoàn toàn ý bạn, nhưng đây là các câu hỏi gần nhất — chạm vào một câu để xem ngay nhé:',
                suggestions: closestMatches.map((m) => m.item)
            };
        }

        return {
            reply: 'Xin lỗi, mình chưa tìm thấy câu trả lời phù hợp. Bạn thử hỏi về từ vựng, phát âm, văn hóa Xơ Đăng hoặc chọn một gợi ý bên dưới nhé!',
            suggestions: pickRandomFaqSuggestions(faqs, 3, usedQuestions)
        };
    }

    async function handleUserMessage(message: string): Promise<void> {
        const trimmed = message.trim();
        if (!trimmed || !isUiAlive() || !chatMessages) return;

        displayMessage(trimmed, 'user');
        if (chatInput) chatInput.value = '';

        activeTypingTurns += 1;
        showTypingIndicator();

        const runTurn = async () => {
            try {
                const stillAlive = await waitSafe(500);
                if (!stillAlive) return;
                const { reply, suggestions } = await resolveBotTurn(trimmed);
                if (!isUiAlive() || !reply) return;

                // Remove typing indicator briefly before appending this turn's bot message,
                // then re-show at the bottom if another queued turn is still pending
                chatMessages.querySelectorAll('.typing-indicator').forEach((el) => el.remove());
                displayMessage(reply, 'bot');
                appendSuggestionButtons(suggestions);
            } finally {
                activeTypingTurns = Math.max(0, activeTypingTurns - 1);
                if (activeTypingTurns > 0 && isUiAlive()) {
                    showTypingIndicator();
                } else {
                    hideTypingIndicatorIfIdle();
                }
            }
        };

        // Serialize bot replies strictly in FIFO send order so slow dictionary lookups never overtake later turns
        replyQueue = replyQueue.then(runTurn, runTurn);
        await replyQueue;
    }

    if (sendChatBtn && chatInput) {
        sendChatBtn.addEventListener(
            'click',
            () => {
                void handleUserMessage(chatInput.value);
            },
            { signal }
        );

        chatInput.addEventListener(
            'keydown',
            (e: KeyboardEvent) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleUserMessage(chatInput.value);
                }
            },
            { signal }
        );
    }

    displayWelcome();
    if (autoOpen) {
        toggleChat(true);
    }
    void loadFaqs();
}
