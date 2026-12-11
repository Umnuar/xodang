import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { eventBus } from '@/utils/event-bus';

const initHomeMock = vi.fn(async () => {});
const initDashboardMock = vi.fn(async () => {});

vi.mock('@/features/home/home', () => ({
    initHome: () => initHomeMock()
}));

vi.mock('@/features/dashboard/dashboard', () => ({
    initDashboard: () => initDashboardMock()
}));

describe('NEW-P2-5: Defer initHome() when opening directly on #dashboard', () => {
    beforeEach(() => {
        vi.resetModules();
        initHomeMock.mockClear();
        initDashboardMock.mockClear();
        document.body.innerHTML = '<div id="app"></div><div id="app-loading"></div>';
        Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    });

    afterEach(() => {
        eventBus.clear();
        window.location.hash = '';
        vi.restoreAllMocks();
    });

    it('does not call initHome() on initial #dashboard load, and initializes Home exactly once when navigating to #home', async () => {
        window.location.hash = '#dashboard';

        await import('@/main');

        await vi.waitFor(() => {
            expect(initDashboardMock).toHaveBeenCalledTimes(1);
        });
        expect(initHomeMock).not.toHaveBeenCalled();

        // Navigating to #home initializes Home once
        window.location.hash = '#home';
        window.dispatchEvent(new HashChangeEvent('hashchange'));

        await vi.waitFor(() => {
            expect(initHomeMock).toHaveBeenCalledTimes(1);
        });

        // Navigating away and back to #home does not re-initialize Home
        window.location.hash = '#dashboard';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        window.location.hash = '#home';
        window.dispatchEvent(new HashChangeEvent('hashchange'));

        await Promise.resolve();
        expect(initHomeMock).toHaveBeenCalledTimes(1);
    });
});
