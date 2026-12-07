import '@/styles/features/chat.css';
import { fetchChatData } from '@/services/sheets.service';
import {
    getInitialFaqItems,
    parseFaqRows,
    findFaqAnswer,
    pickRandomFaqSuggestions,
    type BotFAQ
} from '@/services/faq.service';
import { getLucideIcon } from '@/utils/icons';
import { hasOpenedChat, setHasOpenedChat } from '@/services/storage.service';
import { eventBus } from '@/utils/event-bus';

export function createSuggestionButton(questionText: string, onClick: (q: string) => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chat-suggestion-btn';
    btn.textContent = questionText;
    btn.addEventListener('click', () => onClick(questionText));
    return btn;
}

export function initChat(autoOpen: boolean = false): void {
    const chatToggleBtn = document.getElementById('chatToggleBtn');
    const closeChatBtn = document.getElementById('closeChatBtn');
    const chatBackdrop = document.getElementById('chatBackdrop');
    const chatWindow = document.getElementById('chatWindow');
    const chatNotification = document.getElementById('chatNotification');
    const chatMessages = document.getElementById('chatMessages');
    const chatInput = document.getElementById('chatInput') as HTMLInputElement | null;
    const sendChatBtn = document.getElementById('sendChatBtn');

    let faqs: BotFAQ[] = getInitialFaqItems();
    let isChatOpen = false;
    let isLoadingFaqs = false;
    const usedQuestions = new Set<string>();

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

    syncChatWindowInert(false);

    function renderInitialSuggestions(): void {
        const suggestionsList = document.getElementById('chatSuggestionsList');
        if (!suggestionsList) return;
        suggestionsList.replaceChildren();
        const randomSuggestions = pickRandomFaqSuggestions(faqs, 3, usedQuestions);
        randomSuggestions.forEach((q: BotFAQ) => {
            const btn = createSuggestionButton(q.question, (selectedQuestion: string) => {
                handleUserMessage(selectedQuestion);
            });
            suggestionsList.appendChild(btn);
        });
    }

    function setFaqStatus(message: string | null): void {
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
        retryBtn.addEventListener('click', () => {
            void loadFaqs();
        });

        statusEl.appendChild(msgSpan);
        statusEl.appendChild(retryBtn);
        statusEl.hidden = false;
    }

    async function loadFaqs(): Promise<void> {
        if (isLoadingFaqs) return;
        isLoadingFaqs = true;
        try {
            const rawRows = await fetchChatData();
            const loadedFaqs = parseFaqRows(rawRows);
            if (loadedFaqs.length > 0) {
                faqs = loadedFaqs;
                setFaqStatus(null);
                renderInitialSuggestions();
            } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                setFaqStatus('Bạn đang ngoại tuyến. Đang dùng bộ câu hỏi gợi ý cơ bản.');
            }
        } catch (err: unknown) {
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
        if (chatMessages && chatMessages.children.length === 0) {
            displayWelcome();
        }
    }

    function toggleChat(forceOpen?: boolean, returnFocus: boolean = false): void {
        if (!chatWindow) return;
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
        chatToggleBtn.addEventListener('click', () => toggleChat());
    }

    if (closeChatBtn) {
        closeChatBtn.addEventListener('click', () => toggleChat(false, true));
    }

    if (chatBackdrop) {
        chatBackdrop.addEventListener('click', () => toggleChat(false, true));
    }

    document.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Escape' && isChatOpen) {
            e.preventDefault();
            toggleChat(false, true);
        }
    });

    eventBus.on('tab:change', () => {
        if (isChatOpen && window.innerWidth <= 768) {
            toggleChat(false, false);
        }
    });

    function formatCurrentTime(): string {
        const now = new Date();
        return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }

    function displayMessage(text: string, sender: 'user' | 'bot'): void {
        if (!chatMessages) return;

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
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function showTypingIndicator(): HTMLElement | null {
        if (!chatMessages) return null;
        chatMessages.querySelectorAll('.typing-indicator').forEach(el => el.remove());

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
        return typingDiv;
    }

    function displayWelcome(): void {
        if (!chatMessages || chatMessages.children.length > 0) return;

        displayMessage('Xin chào! Tôi là trợ lý tiếng Xơ Đăng. Tôi có thể giúp bạn tìm hiểu về ngôn ngữ và văn hóa Xơ Đăng.', 'bot');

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

    async function handleUserMessage(message: string): Promise<void> {
        const trimmed = message.trim();
        if (!trimmed || !chatMessages) return;

        displayMessage(trimmed, 'user');
        if (chatInput) chatInput.value = '';

        const typingElem = showTypingIndicator();
        await new Promise(r => setTimeout(r, 500));
        if (typingElem) typingElem.remove();

        const answer = findFaqAnswer(trimmed, faqs) || 'Xin lỗi, tôi chưa hiểu câu hỏi của bạn. Hãy thử chọn một câu hỏi gợi ý bên dưới!';
        displayMessage(answer, 'bot');

        const newSuggestions = pickRandomFaqSuggestions(faqs, 1, usedQuestions);
        if (newSuggestions.length > 0) {
            const followUpBox = document.createElement('div');
            followUpBox.className = 'chat-followup-box';

            const btn = createSuggestionButton(newSuggestions[0].question, (q: string) => {
                handleUserMessage(q);
            });
            followUpBox.appendChild(btn);
            chatMessages.appendChild(followUpBox);
            chatMessages.scrollTop = chatMessages.scrollHeight;
        }
    }

    if (sendChatBtn && chatInput) {
        sendChatBtn.addEventListener('click', () => {
            handleUserMessage(chatInput.value);
        });

        chatInput.addEventListener('keydown', (e: KeyboardEvent) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleUserMessage(chatInput.value);
            }
        });
    }

    displayWelcome();
    if (autoOpen) {
        toggleChat(true);
    }
    void loadFaqs();
}
