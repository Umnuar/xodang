import { eventBus } from '@/utils/event-bus';
import { getRawStorageItem, setDarkMode } from '@/services/storage.service';
import { STORAGE_KEYS } from '@/shared/constants/storage-keys';
import { router } from '@/router';
import { getLucideIcon } from '@/utils/icons';
import { openOnboarding } from '@/features/onboarding/onboarding';

let unsubscribeLearnerAuthNav: (() => void) | null = null;

function readStoredLearnerBadgeInfo(): { signedIn: boolean; shortName: string; email: string } {
    try {
        const rawSession = getRawStorageItem(STORAGE_KEYS.LEARNER_SESSION);
        if (!rawSession) return { signedIn: false, shortName: '', email: '' };
        const session = JSON.parse(rawSession) as { accessToken?: string; email?: string; userId?: string } | null;
        if (!session || !session.accessToken || !session.userId) {
            return { signedIn: false, shortName: '', email: '' };
        }
        let displayName = '';
        const rawProfile = getRawStorageItem(STORAGE_KEYS.LEARNER_PROFILE);
        if (rawProfile) {
            const parsedProfile = JSON.parse(rawProfile) as { displayName?: string } | null;
            if (typeof parsedProfile?.displayName === 'string') {
                displayName = parsedProfile.displayName.trim();
            }
        }
        if (!displayName) {
            displayName = (getRawStorageItem(STORAGE_KEYS.GAME_CURRENT_USER) || '').trim();
        }
        const shortName = displayName
            ? displayName.split(/\s+/).slice(-1)[0].slice(0, 12)
            : (session.email || '').split('@')[0].slice(0, 12);
        return {
            signedIn: true,
            shortName,
            email: session.email || ''
        };
    } catch {
        return { signedIn: false, shortName: '', email: '' };
    }
}

export function syncNavbarLearnerBadge(): void {
    const info = readStoredLearnerBadgeInfo();
    document.querySelectorAll<HTMLElement>('.nav-profile-link').forEach((link) => {
        link.classList.toggle('is-signed-in', info.signedIn);
        const dot = link.querySelector<HTMLElement>('.nav-profile-dot');
        if (dot) {
            dot.hidden = !info.signedIn;
            if (info.signedIn) {
                dot.style.display = 'inline-block';
                dot.style.width = '7px';
                dot.style.height = '7px';
                dot.style.borderRadius = '999px';
                dot.style.backgroundColor = 'var(--color-primary, #1e7e48)';
                dot.style.flexShrink = '0';
            } else {
                dot.style.display = 'none';
            }
        }
        const label = link.querySelector<HTMLElement>('.nav-profile-label');
        if (label) {
            const isMobileLink = Boolean(link.closest('.mobile-bottom-nav'));
            label.textContent = info.signedIn && !isMobileLink && info.shortName ? info.shortName : 'Hồ sơ';
        }
        const tooltip = info.signedIn
            ? `Hồ sơ học tập (${info.email || info.shortName})`
            : 'Hồ sơ học tập';
        link.setAttribute('title', tooltip);
        link.setAttribute('aria-label', tooltip);
    });
}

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

export function setActiveNavLink(sectionId: string): void {
    document.querySelectorAll('.menu-link').forEach(link => {
        const href = link.getAttribute('href');
        const dataSection = (link as HTMLElement).dataset.section;
        const isActive = href === `#${sectionId}` || dataSection === sectionId;
        link.classList.toggle('active', isActive);
        if (isActive) {
            link.setAttribute('aria-current', 'page');
        } else {
            link.removeAttribute('aria-current');
        }
    });
}

function applyThemeUI(darkModeToggle: HTMLElement | null, isDark: boolean): void {
    document.documentElement.classList.toggle('dark-mode', isDark);
    document.body.classList.toggle('dark-mode', isDark);

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
        themeMeta.setAttribute('content', isDark ? '#0f1012' : '#1e7e48');
    }

    if (darkModeToggle) {
        darkModeToggle.setAttribute('aria-pressed', String(isDark));
        darkModeToggle.innerHTML = isDark
            ? `${getLucideIcon('sun', 'lucide-icon theme-icon', 16)} <span class="theme-label">Chế độ sáng</span>`
            : `${getLucideIcon('moon', 'lucide-icon theme-icon', 16)} <span class="theme-label">Chế độ tối</span>`;
    }
}

export function showSection(sectionId: string): void {
    const targetSection = document.getElementById(sectionId);
    if (!targetSection) return;
    if (targetSection.classList.contains('active')) {
        setActiveNavLink(sectionId);
        return;
    }

    document.querySelectorAll('.container').forEach(section => {
        section.classList.remove('active');
    });
    targetSection.classList.add('active');
    document.body.classList.toggle('dashboard-mode', sectionId === 'dashboard');

    setActiveNavLink(sectionId);

    if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }

    eventBus.emit('tab:change', sectionId);
}

export function initNavbar(): void {
    const navContainers = document.querySelectorAll('.navbar, .mobile-bottom-nav');
    if (navContainers.length === 0) return;

    const handleNavClick = (e: Event): void => {
        const target = e.target as HTMLElement;
        const link = target.closest('.menu-link') as HTMLAnchorElement | null;
        if (link) {
            const href = link.getAttribute('href') || '';
            const sectionId = link.dataset.section || (href.startsWith('#') ? href.slice(1) : '');
            if (!sectionId) {
                return;
            }
            e.preventDefault();
            router.navigate(sectionId);
        }
    };

    navContainers.forEach(container => {
        container.addEventListener('click', handleNavClick);
    });

    const openOnboardingBtn = document.getElementById('openOnboardingBtn');
    openOnboardingBtn?.addEventListener('click', () => {
        openOnboarding();
    });

    const footerOnboardingBtn = document.getElementById('footerOnboardingBtn');
    footerOnboardingBtn?.addEventListener('click', () => {
        openOnboarding();
    });

    const mainEl = document.querySelector<HTMLElement>('main');
    if (mainEl) {
        if (!mainEl.id) mainEl.id = 'mainContent';
        if (!mainEl.hasAttribute('tabindex')) mainEl.setAttribute('tabindex', '-1');
    }

    const skipLink = document.getElementById('skipToMainLink');
    if (skipLink && !skipLink.dataset.boundSkipLink) {
        skipLink.dataset.boundSkipLink = 'true';
        skipLink.addEventListener('click', (e: Event) => {
            e.preventDefault();
            const targetMain = document.querySelector<HTMLElement>('main');
            if (!targetMain) return;
            if (!targetMain.hasAttribute('tabindex')) targetMain.setAttribute('tabindex', '-1');
            targetMain.focus();
            if (typeof targetMain.scrollIntoView === 'function') {
                targetMain.scrollIntoView({ behavior: 'auto', block: 'start' });
            }
        });
    }

    const darkModeToggle = document.getElementById('darkModeToggle');
    if (darkModeToggle) {
        applyThemeUI(darkModeToggle, resolveInitialDarkMode());

        darkModeToggle.addEventListener('click', () => {
            const nextDark = !document.documentElement.classList.contains('dark-mode');
            setDarkMode(nextDark);
            applyThemeUI(darkModeToggle, nextDark);
        });
    }

    syncNavbarLearnerBadge();
    unsubscribeLearnerAuthNav?.();
    unsubscribeLearnerAuthNav = eventBus.on('learner:auth-change', () => {
        syncNavbarLearnerBadge();
    });
}
