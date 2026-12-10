import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import chatHtml from '@/features/chat/chat.html?raw';
import navbarHtml from '@/components/navbar/navbar.html?raw';
import { initChat } from '@/features/chat/chat';
import { initNavbar, showSection } from '@/components/navbar/navbar';
import * as sheetsService from '@/services/sheets.service';
import { eventBus } from '@/utils/event-bus';

describe('Chat & Navbar Regression Tests (UX-15, UX-18)', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            ${navbarHtml}
            <main>
                <section id="home" class="container active"></section>
                <section id="quiz" class="container"></section>
                <section id="game" class="container"></section>
                <section id="contribute" class="container"></section>
            </main>
            <div id="chatWidgetMount">${chatHtml}</div>
        `;
        Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true, writable: true });
        initNavbar();
    });

    afterEach(() => {
        eventBus.clear();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('UX-15: loadFaqs preserves early user messages, prevents duplicate typing indicators, and closes on Escape / mobile tab:change', async () => {
        let resolveFaqFetch!: (rows: string[][]) => void;
        vi.spyOn(sheetsService, 'fetchChatData').mockImplementation(
            () => new Promise<string[][]>((resolve) => {
                resolveFaqFetch = resolve;
            })
        );

        initChat(true);

        const chatWindow = document.getElementById('chatWindow')!;
        const chatToggleBtn = document.getElementById('chatToggleBtn')!;
        const chatMessages = document.getElementById('chatMessages')!;
        const chatInput = document.getElementById('chatInput') as HTMLInputElement;
        const sendChatBtn = document.getElementById('sendChatBtn')!;

        expect(chatWindow.classList.contains('active')).toBe(true);
        expect(chatToggleBtn.getAttribute('aria-expanded')).toBe('true');

        chatInput.value = 'Xin chào?';
        sendChatBtn.click();
        chatInput.value = 'Cảm ơn?';
        sendChatBtn.click();

        expect(chatMessages.querySelectorAll('.typing-indicator').length).toBe(1);
        expect(chatMessages.querySelectorAll('.message.user').length).toBe(2);

        resolveFaqFetch([
            ['Xin chào?', 'Bơ rơ ha'],
            ['Cảm ơn?', 'Mơnê']
        ]);

        await vi.waitFor(() => {
            expect(chatMessages.querySelectorAll('.message.user').length).toBe(2);
            expect(chatMessages.textContent).toContain('Xin chào?');
            expect(chatMessages.textContent).toContain('Cảm ơn?');
        });

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(chatWindow.classList.contains('active')).toBe(false);
        expect(document.activeElement).toBe(chatToggleBtn);

        chatToggleBtn.click();
        expect(chatWindow.classList.contains('active')).toBe(true);

        eventBus.emit('tab:change', 'quiz');
        expect(chatWindow.classList.contains('active')).toBe(false);
    });

    it('UX-18: showSection suppresses duplicate tab:change when targeting the already active section', () => {
        const events: string[] = [];
        eventBus.on('tab:change', (sectionId) => {
            events.push(sectionId as string);
        });

        showSection('home');
        expect(events).toEqual([]);

        showSection('quiz');
        expect(events).toEqual(['quiz']);
        expect(document.querySelector('.desktop-menu .menu-link[data-section="quiz"]')?.getAttribute('aria-current')).toBe('page');

        showSection('quiz');
        expect(events).toEqual(['quiz']);
    });

    it('PUB-13: skip-link focuses main content without changing SPA hash route', () => {
        document.body.insertAdjacentHTML('afterbegin', '<a href="#mainContent" id="skipToMainLink" class="skip-link">Bỏ qua đến nội dung chính</a>');
        initNavbar();

        const skipLink = document.getElementById('skipToMainLink') as HTMLAnchorElement;
        const mainEl = document.querySelector('main') as HTMLElement;
        expect(mainEl.getAttribute('tabindex')).toBe('-1');

        const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
        skipLink.dispatchEvent(clickEvent);
        expect(clickEvent.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(mainEl);
    });

    it('falls back to offline dictionary lookup with strict direction & multi-glosses, shows ranked top-3 near-miss suggestions, and cleans up listeners/timers on re-init & teardown', async () => {
        vi.useFakeTimers();
        vi.spyOn(sheetsService, 'fetchChatData').mockResolvedValue([
            ['Tôi muốn đóng góp giọng đọc?', 'Cảm ơn bạn! Hãy vào mục Đóng góp để thu âm.'],
            ['Tại sao nhiều từ chỉ cây cối lại bắt đầu bằng "Loáng"?', 'Loáng nghĩa gốc là cây/gỗ.'],
            ['Ứng dụng có cần mạng không?', 'Dùng Offline được nhờ PWA.'],
            ['Làm sao bật chế độ tối?', 'Chọn Dark Mode trên Menu.'],
            ['Dân tộc Xơ Đăng sống ở đâu?', 'Tập trung ở Kon Tum (Quảng Ngãi).'],
            ['Nhà Rông dùng để làm gì?', 'Là nơi sinh hoạt cộng đồng buôn làng.'],
            ['Tại sao không nghe được tiếng?', 'Kiểm tra chế độ im lặng của điện thoại.'],
            ['Gửi file ghi âm có sẵn được không?', 'Chọn nút Tải lên file MP3 hoặc WAV.']
        ]);
        vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([
            {
                viet: 'nhà',
                ethnic: 'hngêi',
                pronunciation: 'h-ngêi',
                exampleViet: 'Tôi ở nhà',
                exampleEthnic: 'Á ối a hngêi'
            },
            { viet: 'cảm ơn', ethnic: 'mơnê' },
            { viet: 'cây', ethnic: 'lóang' },
            { viet: 'con gà', ethnic: 'í' },
            { viet: 'Cái cặp', ethnic: 'kơtŏng' },
            { viet: 'Cái túi', ethnic: 'kơtŏng' }
        ]);

        initChat(true);
        await vi.advanceTimersByTimeAsync(10);

        const chatWindow = document.getElementById('chatWindow')!;
        const chatToggleBtn = document.getElementById('chatToggleBtn')!;
        const chatMessages = document.getElementById('chatMessages')!;
        const chatInput = document.getElementById('chatInput') as HTMLInputElement;
        const sendChatBtn = document.getElementById('sendChatBtn')!;

        // 1. Explicit translation beats tangential semantic FAQ ("dịch cảm ơn" -> mơnê, not recording FAQ)
        chatInput.value = 'dịch cảm ơn';
        sendChatBtn.click();
        await vi.advanceTimersByTimeAsync(520);
        const botMsgs1 = chatMessages.querySelectorAll('.message.bot');
        expect(botMsgs1[botMsgs1.length - 1].textContent).toContain('mơnê');

        // 2. Multi-gloss lookup shows all distinct senses ("kơtŏng" -> Cái cặp, Cái túi)
        chatInput.value = 'dịch kơtŏng sang tiếng Việt';
        sendChatBtn.click();
        await vi.advanceTimersByTimeAsync(520);
        const botMsgs2 = chatMessages.querySelectorAll('.message.bot');
        expect(botMsgs2[botMsgs2.length - 1].textContent).toContain('Cái cặp');
        expect(botMsgs2[botMsgs2.length - 1].textContent).toContain('Cái túi');

        // 3. Explicit direction is strictly honored (must NOT translate Vietnamese "con gà" into Xơ Đăng when asked "sang tiếng Việt")
        chatInput.value = 'dịch con gà sang tiếng Việt';
        sendChatBtn.click();
        await vi.advanceTimersByTimeAsync(520);
        const botMsgs3 = chatMessages.querySelectorAll('.message.bot');
        expect(botMsgs3[botMsgs3.length - 1].textContent).not.toContain('Dịch nhanh sang tiếng Xơ Đăng');

        // 4. Near-miss fallback displays ranked top-3 closest FAQ buttons
        chatInput.value = 'điện thoại kiểm tra';
        sendChatBtn.click();
        await vi.advanceTimersByTimeAsync(520);
        const followupBoxes = chatMessages.querySelectorAll('.chat-followup-box');
        const lastButtons = Array.from(
            followupBoxes[followupBoxes.length - 1].querySelectorAll('.chat-suggestion-btn')
        ).map((b) => b.textContent);
        expect(lastButtons.length).toBeGreaterThanOrEqual(1);
        expect(lastButtons.length).toBeLessThanOrEqual(3);
        expect(lastButtons[0]).toContain('nghe được tiếng');

        // 5. XSS safety: HTML tags in user input render as escaped plain text, never injected elements
        chatInput.value = '<img src=x onerror=alert(1)> tiếng xơ đăng là gì';
        sendChatBtn.click();
        await vi.advanceTimersByTimeAsync(520);
        expect(chatMessages.querySelector('img')).toBeNull();
        expect(chatMessages.textContent).toContain('<img src=x onerror=alert(1)>');

        // 6. Re-init mid-delay cleans up pending typing indicator, resets open .active class, and does not stack listeners
        chatInput.value = 'tắt mạng dùng đc ko';
        sendChatBtn.click();
        expect(chatMessages.querySelectorAll('.typing-indicator').length).toBe(1);

        initChat(false);
        expect(chatWindow.classList.contains('active')).toBe(false);
        expect(chatWindow.hasAttribute('inert')).toBe(true);
        expect(chatMessages.querySelectorAll('.typing-indicator').length).toBe(0);

        initChat(false);
        const focusSpy = vi.spyOn(chatInput, 'focus');
        chatToggleBtn.click();
        expect(focusSpy).toHaveBeenCalledTimes(1);

        // 7. Pending timer after DOM detach/teardown must NOT throw ReferenceError
        chatInput.value = 'nhà tiếng xơ đăng là gì?';
        sendChatBtn.click();
        document.body.innerHTML = '';
        await expect(vi.advanceTimersByTimeAsync(600)).resolves.not.toThrow();
    });
});
