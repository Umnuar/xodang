import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import chatHtml from '@/features/chat/chat.html?raw';
import { initChat } from '@/features/chat/chat';
import * as sheetsService from '@/services/sheets.service';
import { eventBus } from '@/utils/event-bus';

describe('Chat Inert Focus Management & FAQ Fallback (CDX-01, PUB-06)', () => {
    beforeEach(() => {
        document.body.innerHTML = `<div id="chatWidgetMount">${chatHtml}</div>`;
    });

    afterEach(() => {
        eventBus.clear();
        vi.restoreAllMocks();
    });

    it('keeps #chatWindow inert when closed, removes inert before focusing input on open, and restores focus to FAB on close', () => {
        vi.spyOn(sheetsService, 'fetchChatData').mockResolvedValue([
            ['Xin chào tiếng Xơ Đăng?', 'Bơ rơ ha']
        ]);

        initChat(false);

        const chatWindow = document.getElementById('chatWindow')!;
        const chatToggleBtn = document.getElementById('chatToggleBtn')!;
        const closeChatBtn = document.getElementById('closeChatBtn')!;
        const chatInput = document.getElementById('chatInput')!;

        expect(chatWindow.classList.contains('active')).toBe(false);
        expect(chatWindow.hasAttribute('inert')).toBe(true);
        expect(chatWindow.getAttribute('aria-hidden')).toBe('true');

        chatToggleBtn.click();
        expect(chatWindow.classList.contains('active')).toBe(true);
        expect(chatWindow.hasAttribute('inert')).toBe(false);
        expect(chatWindow.getAttribute('aria-hidden')).toBe('false');
        expect(document.activeElement).toBe(chatInput);

        closeChatBtn.click();
        expect(chatWindow.classList.contains('active')).toBe(false);
        expect(chatWindow.hasAttribute('inert')).toBe(true);
        expect(chatWindow.getAttribute('aria-hidden')).toBe('true');
        expect(document.activeElement).toBe(chatToggleBtn);
    });

    it('refreshes suggestion container when FAQs finish loading and shows retry button when loading fails', async () => {
        let rejectFirst!: (err: Error) => void;
        const fetchSpy = vi.spyOn(sheetsService, 'fetchChatData')
            .mockImplementationOnce(
                () => new Promise<string[][]>((_resolve, reject) => {
                    rejectFirst = reject;
                })
            )
            .mockResolvedValueOnce([
                ['Câu hỏi mới 1?', 'Trả lời 1'],
                ['Câu hỏi mới 2?', 'Trả lời 2'],
                ['Câu hỏi mới 3?', 'Trả lời 3']
            ]);

        initChat(true);

        rejectFirst(new Error('Network down'));

        await vi.waitFor(() => {
            const status = document.getElementById('chatFaqStatus')!;
            expect(status.hidden).toBe(false);
            expect(status.querySelector('.chat-retry-faq-btn')?.textContent).toContain('Thử tải lại');
        });

        (document.querySelector('.chat-retry-faq-btn') as HTMLButtonElement).click();

        await vi.waitFor(() => {
            expect(fetchSpy).toHaveBeenCalledTimes(2);
            const status = document.getElementById('chatFaqStatus')!;
            expect(status.hidden).toBe(true);
            const suggestionsText = document.getElementById('chatSuggestionsList')?.textContent ?? '';
            expect(suggestionsText).toContain('Câu hỏi mới');
        });
    });
});
