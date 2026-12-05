import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as sheetsService from '@/services/sheets.service';
import { eventBus } from '@/utils/event-bus';

describe('Bootstrap Chat Toggle Race Regression Tests (UX-14)', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="app"></div><div id="app-loading"></div>';
        window.location.hash = '#home';
        Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
        vi.spyOn(sheetsService, 'fetchDictionaryData').mockResolvedValue([
            { viet: 'Nhà', ethnic: 'Hngêi' }
        ]);
    });

    afterEach(() => {
        eventBus.clear();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('defers chat loading until user click, handles double-click while load is in flight, and supports repeated toggles', async () => {
        const fetchChatSpy = vi.spyOn(sheetsService, 'fetchChatData').mockResolvedValue([
            ['Xin chào?', 'Bơ rơ ha']
        ]);
        const idleCallbacks: Array<() => void> = [];
        vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
            idleCallbacks.push(cb);
            return idleCallbacks.length;
        });

        await import('@/main');

        await vi.waitFor(() => {
            expect(document.getElementById('chatToggleBtn')).not.toBeNull();
        }, { timeout: 5000 });

        expect(document.getElementById('app-loading')!.style.display).toBe('none');
        idleCallbacks.forEach((cb) => cb());
        await Promise.resolve();
        expect(fetchChatSpy).not.toHaveBeenCalled();
        expect(document.getElementById('chatWindow')).toBeNull();

        const stubBtn = document.getElementById('chatToggleBtn')!;
        stubBtn.click();
        stubBtn.click();

        await vi.waitFor(() => {
            const chatWindow = document.getElementById('chatWindow');
            expect(chatWindow).not.toBeNull();
            expect(chatWindow!.classList.contains('active')).toBe(true);
        }, { timeout: 5000 });

        document.getElementById('closeChatBtn')!.click();
        expect(document.getElementById('chatWindow')!.classList.contains('active')).toBe(false);

        document.getElementById('chatToggleBtn')!.click();
        expect(document.getElementById('chatWindow')!.classList.contains('active')).toBe(true);
    });
});
