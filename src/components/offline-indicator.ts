import { getLucideIcon } from '@/utils/icons';

function syncGameOfflineBadge(isOnline: boolean): void {
    const hudBadge = document.getElementById('gameOfflineBadge');
    if (hudBadge) {
        hudBadge.hidden = isOnline;
    }
}

export function initOfflineIndicator(): void {
    const indicator = document.getElementById('offlineIndicator');
    if (!indicator) return;

    let hideTimeoutId: ReturnType<typeof setTimeout> | null = null;

    function clearHideTimeout(): void {
        if (hideTimeoutId !== null) {
            clearTimeout(hideTimeoutId);
            hideTimeoutId = null;
        }
    }

    function updateStatus(isOnline: boolean): void {
        syncGameOfflineBadge(isOnline);
        if (!indicator) return;
        clearHideTimeout();

        if (isOnline) {
            indicator.classList.add('online', 'show');
            indicator.setAttribute('aria-hidden', 'false');
            indicator.innerHTML = `${getLucideIcon('wifi', 'lucide-icon', 16)} <span>Đã kết nối lại</span>`;

            hideTimeoutId = setTimeout(() => {
                hideTimeoutId = null;
                indicator.classList.remove('online', 'show');
                indicator.setAttribute('aria-hidden', 'true');
            }, 3000);
        } else {
            indicator.classList.remove('online');
            indicator.classList.add('show');
            indicator.setAttribute('aria-hidden', 'false');
            indicator.innerHTML = `${getLucideIcon('wifi-off', 'lucide-icon', 16)} <span>Đang offline</span>`;
        }
    }

    window.addEventListener('online', () => updateStatus(true));
    window.addEventListener('offline', () => updateStatus(false));

    const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine;
    syncGameOfflineBadge(onlineNow);
    if (!onlineNow) {
        indicator.classList.add('show');
        indicator.setAttribute('aria-hidden', 'false');
    } else {
        indicator.classList.remove('show', 'online');
        indicator.setAttribute('aria-hidden', 'true');
    }
}
