import '@/styles/features/dashboard.css';

import { eventBus } from '@/utils/event-bus';
import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';
import { router } from '@/router';
import { getAudioUrl } from '@/services/offline-sync.service';
import { clearSheetsCache, fetchDictionaryData } from '@/services/sheets.service';
import { isDarkMode, setDarkMode } from '@/services/storage.service';
import {
    countSupabasePendingContributions,
    fetchSupabaseKwicDecisions,
    fetchSupabaseLiveOverviewMetrics,
    fetchSupabaseP0Reviews,
    getCurrentAdminEmail,
    isAdminAuthenticated,
    isSupabaseConfigured,
    refreshAdminSessionIfNeeded,
    signInAdmin,
    signOutAdmin
} from '@/services/supabase-admin.service';
import { showToast } from '@/components/toast';
import {
    DASHBOARD_NAV_ITEMS,
    FIELD_LABELS,
    SHEET_LABELS
} from './dashboard-labels';
import {
    isLocalAudioRef,
    resolveLocalAudioUrl,
    revokeAllLocalAudioUrls,
    setActivePlayingLocalAudioRef
} from './dashboard-audio-store';
import {
    invalidateCloudDictionaryCache,
    loadOverviewData,
    normalizeOrthography
} from './dashboard-data.service';
import {
    createEmptyPersistedState,
    exportQueueAsCsv,
    isDashboardEditingAllowed,
    loadDashboardState,
    reconcileSyncedQueue,
    saveDashboardState,
    setLocalPreviewUnlocked,
    syncQueueToGoogleSheet
} from './dashboard-store';
import {
    createLoadingBox,
    el,
    formatNumber,
    iconNode
} from './dashboard-dom';
import {
    openDashboardConfirmModal,
    setElementInert,
    syncAudioButtons
} from './dashboard-shared';
import type {
    CloudSyncStatus,
    DashboardContext,
    DashboardEditItem,
    DashboardOverviewData,
    DashboardPersistedState,
    DashboardTabId,
    DashboardUiState
} from './dashboard-types';
import { renderOverviewTab } from './tabs/overview-tab';
import { renderContributionsTab } from './tabs/contributions-tab';
import { renderTuDienTab } from './tabs/tudien-tab';
import { disposeSharedLevelMeterAudioContext } from './tabs/audio-recorder-modal';
import { renderContentTab } from './tabs/content-tab';
import { renderLearnersTab } from './tabs/learners-tab';

function createInitialUiState(): DashboardUiState {
    const cloudConfigured = isSupabaseConfigured();
    return {
        activeTab: 'overview',
        activeDonutKey: null,
        contribStatusFilter: 'pending',
        contribSearch: '',
        contribPage: 1,
        dictSubTab: 'entries',
        contentSubTab: 'quiz',
        gameFilter: 'ALL',
        gamePage: 1,
        gameSearch: '',
        quizSearch: '',
        quizPage: 1,
        chatSearch: '',
        chatPage: 1,
        kwicPriorityFilter: 'ALL',
        kwicOriginFilter: 'ALL',
        kwicStatusFilter: 'ALL',
        kwicSearch: '',
        kwicPage: 1,
        kwicSelectedStt: null,
        tuDienSearch: '',
        tuDienKindFilter: 'ALL',
        tuDienStatusFilter: 'ALL',
        tuDienTopicFilter: 'ALL',
        tuDienAudioOnly: false,
        tuDienHealthFilter: 'ALL',
        tuDienShowHidden: false,
        tuDienPage: 1,
        tuDienStudioMode: false,
        dictToolsExpanded: false,
        learnersSubTab: 'learners',
        learnersSearch: '',
        learnersPage: 1,
        learnersCertFilter: 'ALL',
        playingAudioId: null,
        unlocked: isDashboardEditingAllowed(),
        adminEmail: getCurrentAdminEmail(),
        isCloudMode: cloudConfigured,
        cloudSyncStatus: cloudConfigured ? 'configured' : 'local',
        cloudSyncDetail: '',
        pendingContributionsCount: null,
        p0TotalCount: null,
        liveMetrics: null
    };
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'xodang_dashboard_sidebar_collapsed';

function readStoredSidebarCollapsed(): boolean {
    try {
        if (typeof localStorage === 'undefined') return false;
        const val = localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
        return val === '1' || val === 'true';
    } catch {
        return false;
    }
}

function writeStoredSidebarCollapsed(collapsed: boolean): void {
    try {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
        return;
    }
}

let activeAudio: HTMLAudioElement | null = null;
let teardownListeners: (() => void) | null = null;

function stopActiveAudio(): void {
    if (activeAudio) {
        try {
            activeAudio.pause();
            activeAudio.removeAttribute?.('src');
            activeAudio.load?.();
        } catch {
            void 0;
        }
        activeAudio = null;
    }
}

export async function initDashboard(): Promise<void> {
    const root = document.getElementById('dashboard');
    if (!root) {
        return;
    }

    if (teardownListeners) {
        teardownListeners();
        teardownListeners = null;
    }
    stopActiveAudio();

    if (isSupabaseConfigured()) {
        await refreshAdminSessionIfNeeded().catch(() => null);
    }

    const state = createInitialUiState();
    let persisted: DashboardPersistedState = createEmptyPersistedState();
    let overview: DashboardOverviewData | null = null;
    let renderToken = 0;

    const topbarMenuBtn = el(
        'button',
        {
            type: 'button',
            className: 'dash-icon-btn dash-mobile-menu-btn',
            'aria-label': 'Mở danh mục quản trị',
            'aria-expanded': 'false',
            'aria-controls': 'dashSidebar'
        },
        [iconNode('menu', 18)]
    );
    const topbarCrumb = el('span', { className: 'dash-topbar-crumb', textContent: 'Tổng quan' });
    const topbarModeBadge = el('span', { className: 'dash-pill dash-pill-secondary' });

    const themeToggleBtn = el('button', {
        type: 'button',
        id: 'dashThemeToggle',
        className: 'dash-icon-btn',
        'aria-label': 'Chuyển giao diện sáng tối',
        title: 'Chuyển giao diện sáng / tối'
    });

    const syncThemeButtonUi = (dark: boolean): void => {
        themeToggleBtn.setAttribute('aria-pressed', String(dark));
        themeToggleBtn.replaceChildren(iconNode(dark ? 'sun' : 'moon', 17));
        themeToggleBtn.title = dark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối';

        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
            meta.setAttribute('content', dark ? '#0f1012' : '#1e7e48');
        }

        const navToggle = document.getElementById('darkModeToggle');
        if (navToggle) {
            navToggle.setAttribute('aria-pressed', String(dark));
            navToggle.replaceChildren(
                iconNode(dark ? 'sun' : 'moon', 16),
                document.createTextNode(' '),
                el('span', { className: 'theme-label', textContent: dark ? 'Chế độ sáng' : 'Chế độ tối' })
            );
        }
    };

    const initialDark =
        document.documentElement.classList.contains('dark-mode') ||
        document.body.classList.contains('dark-mode') ||
        isDarkMode();
    if (initialDark) {
        document.documentElement.classList.add('dark-mode');
        document.body.classList.add('dark-mode');
    }
    syncThemeButtonUi(initialDark);

    const topbarQueueBtn = el('button', { type: 'button', className: 'dash-btn dash-btn-sm' });
    const topbarExportBtn = el(
        'button',
        { type: 'button', className: 'dash-btn dash-btn-sm', title: 'Tải bảng tổng hợp Excel (.csv)' },
        [iconNode('file-spreadsheet', 15), el('span', { className: 'dash-hide-sm', textContent: 'Xuất CSV' })]
    );
    const topbarAuthBtn = el('button', { type: 'button', className: 'dash-btn dash-btn-sm' });

    const topbar = el('header', { className: 'dash-topbar' }, [
        el('div', { className: 'dash-topbar-left' }, [
            topbarMenuBtn,
            topbarCrumb,
            topbarModeBadge
        ]),
        el('div', { className: 'dash-topbar-actions' }, [
            themeToggleBtn,
            topbarQueueBtn,
            topbarExportBtn,
            topbarAuthBtn
        ])
    ]);

    const sidebarCloseBtn = el(
        'button',
        {
            type: 'button',
            className: 'dash-icon-btn dash-sidebar-close',
            'aria-label': 'Đóng danh mục quản trị'
        },
        [iconNode('x', 16)]
    );

    const sidebarCollapseBtn = el(
        'button',
        {
            type: 'button',
            id: 'dashSidebarCollapseBtn',
            className: 'dash-icon-btn dash-icon-btn-sm dash-sidebar-collapse-btn',
            'aria-controls': 'dashSidebar'
        }
    );

    const sidebarHead = el('div', { className: 'dash-sidebar-head' }, [
        el('div', { className: 'dash-brand', title: 'Từ điển Xơ Đăng — Quản trị nội dung' }, [
            el('div', { className: 'dash-brand-mark' }, [iconNode('book-marked', 18)]),
            el('div', { className: 'dash-brand-copy' }, [
                el('h1', { className: 'dash-brand-title', textContent: 'Từ điển Xơ Đăng' }),
                el('p', { className: 'dash-brand-sub', textContent: 'Quản trị nội dung' })
            ])
        ]),
        sidebarCollapseBtn,
        sidebarCloseBtn
    ]);

    const railNav = el('nav', { className: 'dash-rail-nav', 'aria-label': 'Danh mục quản trị' });

    const backBtn = el(
        'button',
        {
            type: 'button',
            className: 'dash-back-link',
            title: 'Về trang tra cứu',
            'aria-label': 'Về trang tra cứu',
            onClick: () => {
                closeSidebar();
                router.navigate('home');
            }
        },
        [iconNode('arrow-left', 15), el('span', { textContent: 'Về trang tra cứu' })]
    );

    const sidebarFoot = el('div', { className: 'dash-sidebar-foot' }, [
        backBtn
    ]);

    const sidebar = el('aside', {
        id: 'dashSidebar',
        className: 'dash-sidebar',
        'aria-label': 'Thanh điều hướng quản trị'
    }, [
        sidebarHead,
        railNav,
        sidebarFoot
    ]);

    const sidebarBackdrop = el('div', { className: 'dash-sidebar-backdrop' });

    const mainView = el('main', {
        className: 'dash-main',
        id: 'dashMain',
        tabIndex: -1
    });

    const skipLink = el('a', {
        href: '#dashMain',
        className: 'dash-skip-link',
        textContent: 'Bỏ qua đến nội dung chính',
        onClick: (e: MouseEvent) => {
            e.preventDefault();
            mainView.focus();
        }
    });

    const mobileBottomNav = el('nav', {
        className: 'dash-mobile-bottom-nav',
        'aria-label': 'Điều hướng nhanh trên di động'
    });

    const workspace = el('div', { className: 'dash-workspace' }, [
        topbar,
        el('div', { className: 'dash-main-wrap' }, [mainView]),
        mobileBottomNav
    ]);

    const drawerListHost = el('div', { className: 'dash-drawer-body' });
    const drawerCloseBtn = el('button', { type: 'button', className: 'dash-icon-btn', 'aria-label': 'Đóng nhật ký' }, [
        iconNode('x', 16)
    ]);
    const drawerSyncBtn = el('button', { type: 'button', className: 'dash-btn dash-btn-primary', textContent: 'Gửi dữ liệu dự phòng' });
    const drawerExportBtn = el('button', { type: 'button', className: 'dash-btn dash-btn-sm', textContent: 'Tải Excel (.csv)' });
    const drawerClearBtn = el('button', { type: 'button', className: 'dash-btn dash-btn-danger dash-btn-sm', textContent: 'Xóa danh sách' });

    const drawerPanel = el('div', { className: 'dash-drawer' }, [
        el('div', { className: 'dash-drawer-head' }, [
            el('div', null, [
                el('h2', { className: 'dash-panel-title', textContent: 'Nhật ký thay đổi' }),
                el('p', { className: 'dash-panel-sub', textContent: 'Các thay đổi lưu cục bộ có thể tải ra bảng tính Excel (.csv)' })
            ]),
            drawerCloseBtn
        ]),
        drawerListHost,
        el('div', { className: 'dash-drawer-foot' }, [
            drawerSyncBtn,
            el('div', { className: 'dash-chip-row' }, [drawerExportBtn, drawerClearBtn])
        ])
    ]);

    const drawerBackdrop = el('div', {
        className: 'dash-drawer-backdrop',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': 'Nhật ký thay đổi'
    }, [drawerPanel]);

    const emailInput = el('input', {
        id: 'dashAuthEmail',
        type: 'email',
        className: 'dash-input',
        placeholder: 'admin@xodang.vn',
        autocomplete: 'email'
    });
    const passwordInput = el('input', {
        id: 'dashAuthPassword',
        type: 'password',
        className: 'dash-input',
        placeholder: 'Nhập mật khẩu quản trị...',
        autocomplete: 'current-password'
    });
    const authErrorBox = el('div', { className: 'dash-warn-banner', role: 'alert', style: { display: 'none' } });
    const authCloseIconBtn = el('button', { type: 'button', className: 'dash-icon-btn', 'aria-label': 'Đóng' }, [
        iconNode('x', 16)
    ]);
    const authCancelBtn = el('button', { type: 'button', className: 'dash-btn', textContent: 'Hủy' });
    const authSubmitBtn = el('button', { type: 'submit', className: 'dash-btn dash-btn-primary', textContent: 'Đăng nhập quản trị' });

    const authForm = el('form', { className: 'dash-modal' }, [
        el('div', { className: 'dash-modal-head' }, [
            el('h2', { id: 'dashAuthTitle', className: 'dash-panel-title', textContent: 'Đăng nhập Quản trị viên' }),
            authCloseIconBtn
        ]),
        el('div', { className: 'dash-modal-body' }, [
            el('p', {
                className: 'dash-panel-sub',
                textContent: 'Đăng nhập bằng tài khoản quản trị để duyệt đóng góp và đồng bộ kho dữ liệu trực tuyến.'
            }),
            el('div', { className: 'dash-field' }, [
                el('label', { className: 'dash-field-label', htmlFor: 'dashAuthEmail', textContent: 'Email tài khoản' }),
                emailInput
            ]),
            el('div', { className: 'dash-field' }, [
                el('label', { className: 'dash-field-label', htmlFor: 'dashAuthPassword', textContent: 'Mật khẩu' }),
                passwordInput
            ]),
            authErrorBox
        ]),
        el('div', { className: 'dash-modal-foot' }, [authCancelBtn, authSubmitBtn])
    ]);

    const authBackdrop = el('div', {
        className: 'dash-modal-backdrop',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'dashAuthTitle'
    }, [authForm]);

    const shell = el('div', { className: 'dashboard-shell' }, [
        skipLink,
        sidebar,
        sidebarBackdrop,
        workspace,
        drawerBackdrop,
        authBackdrop
    ]);

    setElementInert(drawerBackdrop, true);
    setElementInert(authBackdrop, true);

    const isMobileViewport = (): boolean => {
        if (typeof window.matchMedia === 'function') {
            if (window.matchMedia('(max-width: 900px)').matches) {
                return true;
            }
        }
        return typeof window.innerWidth === 'number' && window.innerWidth <= 900;
    };

    const syncSidebarInert = (): void => {
        if (sidebar.classList.contains('open')) {
            setElementInert(sidebar, false);
            return;
        }
        setElementInert(sidebar, isMobileViewport());
    };

    let sidebarCollapsed = readStoredSidebarCollapsed();

    const syncDesktopSidebarCollapsed = (): void => {
        shell.classList.toggle('sidebar-collapsed', sidebarCollapsed);
        sidebar.classList.toggle('collapsed', sidebarCollapsed);
        sidebar.dataset.collapsed = String(sidebarCollapsed);
        const label = sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên';
        sidebarCollapseBtn.setAttribute('aria-expanded', String(!sidebarCollapsed));
        sidebarCollapseBtn.setAttribute('aria-label', label);
        sidebarCollapseBtn.title = label;
        sidebarCollapseBtn.replaceChildren(iconNode(sidebarCollapsed ? 'chevron-right' : 'chevron-left', 16));
    };

    syncDesktopSidebarCollapsed();
    sidebarCollapseBtn.addEventListener('click', () => {
        sidebarCollapsed = !sidebarCollapsed;
        writeStoredSidebarCollapsed(sidebarCollapsed);
        syncDesktopSidebarCollapsed();
    });

    syncSidebarInert();
    root.replaceChildren(shell);

    const openSidebar = (): void => {
        if (sidebar.classList.contains('open')) return;
        setElementInert(sidebar, false);
        sidebar.classList.add('open');
        sidebarBackdrop.classList.add('open');
        topbarMenuBtn.setAttribute('aria-expanded', 'true');
        openAccessibleModal(sidebar, {
            onClose: closeSidebar,
            initialFocus: sidebarCloseBtn
        });
    };

    const closeSidebar = (): void => {
        if (!sidebar.classList.contains('open')) return;
        sidebar.classList.remove('open');
        sidebarBackdrop.classList.remove('open');
        topbarMenuBtn.setAttribute('aria-expanded', 'false');
        closeAccessibleModal(sidebar);
        sidebar.removeAttribute('aria-modal');
        sidebar.removeAttribute('role');
        syncSidebarInert();
        if (document.activeElement === document.body && topbarMenuBtn.isConnected) {
            topbarMenuBtn.focus();
        }
    };

    const handleResize = (): void => {
        if (!isMobileViewport() && sidebar.classList.contains('open')) {
            closeSidebar();
            return;
        }
        syncSidebarInert();
    };
    window.addEventListener('resize', handleResize);

    topbarMenuBtn.addEventListener('click', openSidebar);
    sidebarCloseBtn.addEventListener('click', closeSidebar);
    sidebarBackdrop.addEventListener('click', closeSidebar);

    const notify = (msg: string, variant: 'success' | 'warning' | 'error' | 'info' = 'info'): void => {
        showToast(msg, variant);
    };

    const openAuthModal = (): void => {
        if (!state.isCloudMode) {
            setLocalPreviewUnlocked(true);
            state.unlocked = true;
            renderChrome();
            notify('Đã mở khóa chỉnh sửa trên máy cá nhân.', 'success');
            return;
        }
        authErrorBox.style.display = 'none';
        authErrorBox.replaceChildren();
        passwordInput.value = '';
        setElementInert(authBackdrop, false);
        authBackdrop.classList.add('open');
        openAccessibleModal(authBackdrop, {
            onClose: closeAuthModal,
            initialFocus: emailInput,
            labelledById: 'dashAuthTitle'
        });
    };

    const closeAuthModal = (): void => {
        if (!authBackdrop.classList.contains('open')) return;
        authBackdrop.classList.remove('open');
        closeAccessibleModal(authBackdrop);
        setElementInert(authBackdrop, true);
        if (document.activeElement === document.body && topbarAuthBtn.isConnected) {
            topbarAuthBtn.focus();
        }
    };

    const setCloudSyncStatus = (status: CloudSyncStatus, detail = ''): void => {
        const nextStatus: CloudSyncStatus = state.isCloudMode ? status : 'local';
        if (state.cloudSyncStatus === nextStatus && state.cloudSyncDetail === detail) {
            return;
        }
        state.cloudSyncStatus = nextStatus;
        state.cloudSyncDetail = detail;
        renderChrome();
    };

    const rerenderOverviewIfActive = (): void => {
        if (state.activeTab === 'overview' && overview && mainView.isConnected) {
            renderOverviewTab(mainView, overview, ctx);
        }
    };

    let liveMetricsSeq = 0;

    const loadLiveOverviewMetrics = async (): Promise<void> => {
        if (!isSupabaseConfigured()) {
            state.liveMetrics = null;
            return;
        }
        const seq = ++liveMetricsSeq;
        try {
            const metrics = await fetchSupabaseLiveOverviewMetrics();
            if (!metrics || seq !== liveMetricsSeq) return;
            state.liveMetrics = {
                dictTotal: metrics.dictTotal,
                dictWithAudio: metrics.dictWithAudio,
                dictWithPronunciation: metrics.dictWithPronunciation,
                dictWithExample: metrics.dictWithExample,
                dictVerified: metrics.dictVerified,
                quizTotal: metrics.quizTotal,
                gameTotal: metrics.gameTotal,
                chatTotal: metrics.chatTotal,
                recentEntries: metrics.recentEntries.map((item) => ({
                    id: item.id,
                    viet: item.viet,
                    ethnic: item.ethnic,
                    entryKind: item.entry_kind,
                    status: item.status,
                    updatedAt: item.updated_at
                })),
                fetchedAt: metrics.fetchedAt
            };
            if (state.cloudSyncStatus === 'configured') {
                state.cloudSyncStatus = 'synced';
                state.cloudSyncDetail = '';
            }
            renderChrome();
            rerenderOverviewIfActive();
        } catch {
            // Keep static overview fallback silently
        }
    };

    const loadPendingContributionsCount = async (): Promise<void> => {
        if (!isSupabaseConfigured() || !isAdminAuthenticated()) {
            state.pendingContributionsCount = null;
            renderChrome();
            rerenderOverviewIfActive();
            return;
        }
        try {
            const count = await countSupabasePendingContributions();
            state.pendingContributionsCount = count;
            if (state.cloudSyncStatus === 'configured') {
                state.cloudSyncStatus = 'synced';
                state.cloudSyncDetail = '';
            }
            renderChrome();
            rerenderOverviewIfActive();
        } catch (err: unknown) {
            const detail = err instanceof Error ? err.message : 'Không thể đồng bộ số đóng góp chờ duyệt.';
            setCloudSyncStatus('fallback', detail);
        }
    };

    const syncCloudReviewStates = async (): Promise<void> => {
        if (!isSupabaseConfigured() || !isAdminAuthenticated()) {
            return;
        }
        const [p0Res, kwicRes] = await Promise.allSettled([
            fetchSupabaseP0Reviews(),
            fetchSupabaseKwicDecisions()
        ]);
        let mutated = false;
        let failedCount = 0;

        if (p0Res.status === 'fulfilled') {
            for (const row of p0Res.value) {
                if (row.resolved && row.ethnic_fixed) {
                    const key = String(row.id);
                    if (persisted.p0Fixed[key] !== row.ethnic_fixed) {
                        persisted.p0Fixed[key] = row.ethnic_fixed;
                        mutated = true;
                    }
                }
            }
        } else {
            failedCount += 1;
        }

        if (kwicRes.status === 'fulfilled') {
            for (const dec of kwicRes.value) {
                const next = {
                    vi: dec.viet_meaning || '',
                    status: dec.decision || 'GIU_NGUYEN_CHUA_CHOT',
                    note: dec.note || '',
                    word: dec.word || '',
                    priority: dec.priority || ''
                };
                const prev = persisted.kwicJudgments[dec.stt];
                if (
                    !prev ||
                    prev.vi !== next.vi ||
                    prev.status !== next.status ||
                    prev.note !== next.note ||
                    prev.priority !== next.priority
                ) {
                    persisted.kwicJudgments[dec.stt] = next;
                    mutated = true;
                }
            }
        } else {
            failedCount += 1;
        }

        if (mutated) {
            await savePersisted();
            renderChrome();
            rerenderOverviewIfActive();
        }
        if (failedCount > 0) {
            setCloudSyncStatus('fallback', 'Một phần tiến độ rà soát chưa thể đồng bộ từ máy chủ.');
        } else if (state.cloudSyncStatus === 'configured') {
            setCloudSyncStatus('synced');
        }
    };

    const refreshAppData = (
        scope: 'dictionary' | 'quiz' | 'chat' | 'all',
        options?: {
            skipPendingCount?: boolean;
            lightweight?: boolean;
            audioCountDelta?: number;
            dictTotalDelta?: number;
        }
    ): void => {
        if (options?.lightweight) {
            const audioDelta = typeof options.audioCountDelta === 'number' ? options.audioCountDelta : 0;
            const totalDelta = typeof options.dictTotalDelta === 'number' ? options.dictTotalDelta : 0;
            if ((audioDelta !== 0 || totalDelta !== 0) && state.liveMetrics) {
                liveMetricsSeq += 1;
                const nextTotal = Math.max(0, state.liveMetrics.dictTotal + totalDelta);
                const nextWithAudio = Math.max(
                    0,
                    Math.min(nextTotal, state.liveMetrics.dictWithAudio + audioDelta)
                );
                state.liveMetrics = {
                    ...state.liveMetrics,
                    dictTotal: nextTotal,
                    dictWithAudio: nextWithAudio
                };
            }
            renderChrome();
            return;
        }
        clearSheetsCache(false);
        if (scope === 'dictionary' || scope === 'all') {
            invalidateCloudDictionaryCache();
            void fetchDictionaryData()
                .then((entries) => {
                    if (Array.isArray(entries) && entries.length > 0) {
                        eventBus.emit('dictionary:updated', entries);
                    }
                })
                .catch(() => {});
        }
        if (!options?.skipPendingCount) {
            void loadPendingContributionsCount();
        }
        void loadLiveOverviewMetrics();
    };

    const renderQueueDrawer = (): void => {
        drawerListHost.replaceChildren();
        if (persisted.queue.length === 0) {
            drawerListHost.appendChild(
                el('div', {
                    className: 'dash-empty',
                    textContent: 'Chưa có chỉnh sửa cục bộ nào chờ xuất.'
                })
            );
            return;
        }

        for (const item of persisted.queue) {
            const card = el('div', { className: 'dash-queue-card' }, [
                el('div', { className: 'dash-kwic-word-line' }, [
                    el('span', {
                        className: 'dash-pill dash-pill-secondary',
                        textContent: `${item.sheetLabel || SHEET_LABELS[item.sheet] || item.sheet} · ${item.rowId}`
                    }),
                    el('span', { className: 'dash-panel-sub', textContent: item.ts })
                ]),
                el('div', { className: 'dash-queue-change' }, [
                    el('strong', { textContent: `${item.fieldLabel || FIELD_LABELS[item.fieldKey] || item.fieldKey}: ` }),
                    el('span', { className: 'dash-queue-val', textContent: item.newVal })
                ]),
                item.oldVal ? el('div', { className: 'dash-panel-sub', textContent: `Trước đó: ${item.oldVal}` }) : null,
                item.note ? el('div', { className: 'dash-panel-sub', textContent: `Ghi chú: ${item.note}` }) : null,
                el('div', { className: 'dash-queue-actions' }, [
                    el('button', {
                        type: 'button',
                        className: 'dash-btn dash-btn-sm',
                        textContent: 'Gỡ mục này',
                        onClick: () => {
                            persisted.queue = persisted.queue.filter((x) => x.id !== item.id);
                            void savePersisted();
                            renderChrome();
                            renderQueueDrawer();
                        }
                    })
                ])
            ]);
            drawerListHost.appendChild(card);
        }
    };

    const getNavBadgeText = (tabId: DashboardTabId): string => {
        const counts = overview?.sheetCounts;
        const live = state.liveMetrics;
        if (tabId === 'overview') {
            if (live) {
                return formatNumber(live.dictTotal + live.quizTotal + live.gameTotal + live.chatTotal);
            }
            return overview ? formatNumber(overview.totalRows) : '—';
        }
        if (tabId === 'contributions') {
            if (state.pendingContributionsCount !== null) {
                return `${formatNumber(state.pendingContributionsCount)} chờ`;
            }
            return state.isCloudMode ? '—' : 'Trên máy';
        }
        if (tabId === 'dictionary') {
            if (live) {
                return formatNumber(live.dictTotal);
            }
            return formatNumber((counts?.Tu_Dien ?? 9203) + persisted.addedEntries.length);
        }
        if (tabId === 'learners') {
            return state.isCloudMode ? '—' : 'Trên máy';
        }
        const q = live?.quizTotal ?? counts?.Data_Tracnghiem ?? 0;
        const g = live ? live.gameTotal : (counts?.Game ?? 153);
        const c = live ? live.chatTotal : (counts?.Data_Chat ?? 39);
        return formatNumber(q + g + c);
    };

    const renderModeBadge = (): void => {
        let pillClass = 'dash-pill dash-pill-secondary';
        let dotClass = 'dash-status-dot';
        let label = 'Lưu trên máy';
        let title = 'Dữ liệu chỉnh sửa đang lưu tạm trên trình duyệt này.';

        if (state.cloudSyncStatus === 'synced') {
            pillClass = 'dash-pill dash-pill-primary';
            dotClass = 'dash-status-dot online';
            label = 'Đã đồng bộ';
            title = 'Đang hiển thị dữ liệu trực tuyến mới nhất từ máy chủ.';
        } else if (state.cloudSyncStatus === 'configured') {
            pillClass = 'dash-pill dash-pill-primary';
            dotClass = 'dash-status-dot online';
            label = 'Trực tuyến';
            title = 'Đã kết nối cấu hình máy chủ trực tuyến.';
        } else if (state.cloudSyncStatus === 'fallback') {
            pillClass = 'dash-pill dash-pill-warning';
            dotClass = 'dash-status-dot warning';
            label = 'Bản dự phòng';
            title = state.cloudSyncDetail || 'Không thể tải dữ liệu mới nhất từ máy chủ; đang hiển thị bản dự phòng.';
        }

        topbarModeBadge.className = pillClass;
        topbarModeBadge.title = title;
        topbarModeBadge.replaceChildren(
            el('span', { className: dotClass }),
            el('span', { className: 'dash-mode-badge-text', textContent: label })
        );
    };

    const renderChrome = (): void => {
        const activeNav = DASHBOARD_NAV_ITEMS.find((n) => n.id === state.activeTab) || DASHBOARD_NAV_ITEMS[0];
        topbarCrumb.textContent = activeNav.label;
        renderModeBadge();

        if (state.isCloudMode) {
            const authText = state.unlocked
                ? state.adminEmail || 'Đăng xuất'
                : 'Đăng nhập';
            topbarAuthBtn.replaceChildren(
                iconNode(state.unlocked ? 'log-out' : 'lock', 14),
                el('span', { className: 'dash-auth-label', textContent: authText })
            );
            topbarAuthBtn.title = state.unlocked
                ? `Đang đăng nhập: ${state.adminEmail || 'Quản trị viên'} (nhấn để đăng xuất)`
                : 'Đăng nhập tài khoản quản trị';
            topbarAuthBtn.setAttribute(
                'aria-label',
                state.unlocked ? `Đăng xuất tài khoản ${state.adminEmail || 'quản trị'}` : 'Đăng nhập quản trị'
            );
            topbarAuthBtn.className = state.unlocked ? 'dash-btn dash-btn-sm dash-btn-secondary dash-auth-btn' : 'dash-btn dash-btn-sm dash-btn-primary dash-auth-btn';
        } else {
            topbarAuthBtn.replaceChildren(
                iconNode(state.unlocked ? 'unlock' : 'lock', 14),
                el('span', { className: 'dash-auth-label', textContent: state.unlocked ? 'Đang sửa' : 'Mở khóa' })
            );
            topbarAuthBtn.title = state.unlocked ? 'Đang bật chỉnh sửa trên máy' : 'Mở khóa chỉnh sửa trên máy';
            topbarAuthBtn.setAttribute('aria-label', state.unlocked ? 'Khóa chỉnh sửa' : 'Mở khóa chỉnh sửa');
            topbarAuthBtn.className = state.unlocked ? 'dash-btn dash-btn-sm dash-btn-primary dash-auth-btn' : 'dash-btn dash-btn-sm dash-auth-btn';
        }

        const hideCloudLegacyBtns = state.isCloudMode && persisted.queue.length === 0;
        topbarQueueBtn.style.display = hideCloudLegacyBtns ? 'none' : '';
        topbarExportBtn.style.display = state.isCloudMode ? 'none' : '';

        topbarQueueBtn.replaceChildren(
            iconNode('list-checks', 14),
            el('span', { className: 'dash-hide-sm', textContent: 'Nhật ký' }),
            el('span', { className: persisted.queue.length > 0 ? 'dash-pill dash-pill-secondary' : 'dash-pill', textContent: formatNumber(persisted.queue.length) })
        );
        topbarQueueBtn.className = 'dash-btn dash-btn-sm';

        railNav.replaceChildren();
        mobileBottomNav.replaceChildren();
        const shortMobileLabels: Record<DashboardTabId, string> = {
            overview: 'Tổng quan',
            contributions: 'Đóng góp',
            dictionary: 'Từ điển',
            content: 'Nội dung',
            learners: 'Học viên'
        };
        for (const nav of DASHBOARD_NAV_ITEMS) {
            const active = state.activeTab === nav.id;
            const handleNavClick = (): void => {
                closeSidebar();
                if (state.activeTab !== nav.id) {
                    state.activeTab = nav.id;
                    renderAll();
                    if (typeof window.scrollTo === 'function') {
                        window.scrollTo({ top: 0 });
                    }
                }
            };
            const badgeText = getNavBadgeText(nav.id);
            railNav.appendChild(
                el(
                    'button',
                    {
                        type: 'button',
                        className: active ? 'dash-rail-item active' : 'dash-rail-item',
                        'aria-current': active ? 'page' : 'false',
                        'aria-label': nav.label,
                        title: badgeText && badgeText !== '—' ? `${nav.label} (${badgeText})` : nav.label,
                        onClick: handleNavClick
                    },
                    [
                        el('span', { className: 'dash-rail-item-label' }, [
                            iconNode(nav.icon, 16),
                            el('span', { textContent: nav.label })
                        ]),
                        el('span', { className: active ? 'dash-pill dash-pill-primary' : 'dash-pill', textContent: badgeText })
                    ]
                )
            );
            const pendingBadge =
                nav.id === 'contributions' && state.pendingContributionsCount && state.pendingContributionsCount > 0
                    ? el('span', {
                          className: 'dash-mobile-nav-badge',
                          textContent: state.pendingContributionsCount > 99 ? '99+' : String(state.pendingContributionsCount)
                      })
                    : null;
            mobileBottomNav.appendChild(
                el(
                    'button',
                    {
                        type: 'button',
                        className: active ? 'dash-mobile-nav-item active' : 'dash-mobile-nav-item',
                        'aria-current': active ? 'page' : 'false',
                        onClick: handleNavClick
                    },
                    [
                        el('span', { className: 'dash-mobile-nav-icon' }, [iconNode(nav.icon, 18), pendingBadge]),
                        el('span', { className: 'dash-mobile-nav-label', textContent: shortMobileLabels[nav.id] })
                    ]
                )
            );
        }
    };

    const savePersisted = async (): Promise<void> => {
        await saveDashboardState(persisted);
    };

    const stageEdit = (
        sheetKey: string,
        rowLabel: string,
        fieldKey: string,
        oldVal: string,
        newVal: string,
        noteVal = ''
    ): boolean => {
        if (!state.unlocked) {
            openAuthModal();
            notify(
                state.isCloudMode
                    ? 'Vui lòng đăng nhập tài khoản quản trị trước khi chỉnh sửa.'
                    : 'Đã nhắc mở khóa chế độ chỉnh sửa cục bộ.',
                'warning'
            );
            return false;
        }
        const cleanNew = normalizeOrthography(newVal).trim();
        const sheetLabel = SHEET_LABELS[sheetKey] || sheetKey;
        const fieldLabel = FIELD_LABELS[fieldKey] || fieldKey;
        const cleanOld =
            oldVal === '[CAN_GIAO_VIEN_BO_SUNG_CAU_HOI]'
                ? '(trống)'
                : String(oldVal || '');

        const item: DashboardEditItem = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sheet: sheetKey,
            sheetLabel,
            rowId: String(rowLabel),
            fieldKey,
            fieldLabel,
            oldVal: cleanOld,
            newVal: cleanNew,
            note: normalizeOrthography(noteVal).trim(),
            ts: new Date().toLocaleTimeString('vi-VN')
        };

        persisted.queue = [item, ...persisted.queue];
        void savePersisted();
        renderChrome();
        return true;
    };

    let audioPlaySeq = 0;
    const activeViewCleanups = new Set<() => void>();
    const activeOverlayCleanups = new Set<() => void>();

    const runCleanups = (bucket: Set<() => void>): void => {
        const items = Array.from(bucket);
        bucket.clear();
        for (const fn of items) {
            try {
                fn();
            } catch {
                void 0;
            }
        }
    };

    const registerViewCleanup = (fn: () => void): (() => void) => {
        activeViewCleanups.add(fn);
        return () => {
            activeViewCleanups.delete(fn);
        };
    };

    const registerOverlayCleanup = (fn: () => void): (() => void) => {
        activeOverlayCleanups.add(fn);
        return () => {
            activeOverlayCleanups.delete(fn);
        };
    };

    const stopAndInvalidateAudio = (): void => {
        audioPlaySeq += 1;
        stopActiveAudio();
        setActivePlayingLocalAudioRef(null);
        if (state.playingAudioId) {
            state.playingAudioId = null;
            syncAudioButtons(null);
        }
    };

    const startAudioPlayback = (audioId: string, url: string): void => {
        stopActiveAudio();
        const audio = new Audio(url);
        activeAudio = audio;
        state.playingAudioId = audioId;
        setActivePlayingLocalAudioRef(isLocalAudioRef(audioId) ? audioId : null);

        audio.addEventListener('ended', () => {
            if (activeAudio === audio) {
                activeAudio = null;
                state.playingAudioId = null;
                setActivePlayingLocalAudioRef(null);
                syncAudioButtons(null);
            }
        });
        audio.addEventListener('error', () => {
            if (activeAudio === audio) {
                activeAudio = null;
                state.playingAudioId = null;
                setActivePlayingLocalAudioRef(null);
                notify('Không phát được file ghi âm lúc này.', 'warning');
                syncAudioButtons(null);
            }
        });

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
                if (activeAudio === audio) {
                    activeAudio = null;
                    state.playingAudioId = null;
                    setActivePlayingLocalAudioRef(null);
                    notify('Trình duyệt không thể tự phát âm thanh.', 'warning');
                    syncAudioButtons(null);
                }
            });
        }
        syncAudioButtons(state.playingAudioId);
    };

    const playAudio = (audioId: string): void => {
        const cleanId = (audioId || '').trim();
        if (!cleanId) {
            notify('Mục này chưa có file ghi âm.', 'warning');
            return;
        }

        if (state.playingAudioId === cleanId && activeAudio) {
            audioPlaySeq += 1;
            stopActiveAudio();
            state.playingAudioId = null;
            setActivePlayingLocalAudioRef(null);
            syncAudioButtons(null);
            return;
        }

        const seq = ++audioPlaySeq;

        if (isLocalAudioRef(cleanId)) {
            setActivePlayingLocalAudioRef(cleanId);
            void resolveLocalAudioUrl(cleanId).then((localUrl) => {
                if (seq !== audioPlaySeq) {
                    if (!state.playingAudioId || !isLocalAudioRef(state.playingAudioId)) {
                        setActivePlayingLocalAudioRef(null);
                    }
                    return;
                }
                if (!localUrl) {
                    setActivePlayingLocalAudioRef(null);
                    notify('Không tìm thấy bản ghi âm cục bộ cho mục này.', 'warning');
                    return;
                }
                startAudioPlayback(cleanId, localUrl);
            });
            return;
        }

        const url = getAudioUrl(cleanId);
        if (!url) {
            notify('Mục này chưa có file ghi âm.', 'warning');
            return;
        }

        startAudioPlayback(cleanId, url);
    };

    const ctx: DashboardContext = {
        state,
        persisted,
        overview,
        rerender: () => renderAll(),
        rerenderChrome: () => renderChrome(),
        jumpToTab: (tab, configure) => {
            state.activeTab = tab;
            if (configure) {
                configure(state);
            }
            closeSidebar();
            renderAll();
            if (typeof window.scrollTo === 'function') {
                window.scrollTo({ top: 0 });
            }
        },
        exportCsv: () => handleExport(),
        stageEdit,
        savePersisted,
        playAudio,
        syncAudioButtons: (playingId = state.playingAudioId) => syncAudioButtons(playingId),
        notify,
        openAuthModal,
        refreshAppData,
        setPendingCount: (count) => {
            state.pendingContributionsCount = count;
            renderChrome();
            rerenderOverviewIfActive();
        },
        setCloudSyncStatus,
        setP0TotalCount: (count) => {
            if (state.p0TotalCount === count) return;
            state.p0TotalCount = count;
            rerenderOverviewIfActive();
        },
        registerViewCleanup,
        registerOverlayCleanup
    };

    const renderMain = (): void => {
        runCleanups(activeViewCleanups);
        stopAndInvalidateAudio();
        const myToken = ++renderToken;
        if (state.activeTab === 'overview') {
            if (overview) {
                renderOverviewTab(mainView, overview, ctx);
                return;
            }
            mainView.replaceChildren(createLoadingBox('Đang tải số liệu tổng quan...'));
            void loadOverviewData()
                .then((loadedOverview) => {
                    if (myToken !== renderToken || state.activeTab !== 'overview' || !mainView.isConnected) {
                        return;
                    }
                    overview = loadedOverview;
                    ctx.overview = loadedOverview;
                    renderChrome();
                    renderOverviewTab(mainView, loadedOverview, ctx);
                })
                .catch((err: unknown) => {
                    if (myToken !== renderToken || !mainView.isConnected) {
                        return;
                    }
                    const msg = err instanceof Error ? err.message : 'Không thể tải dữ liệu tổng quan.';
                    mainView.replaceChildren(
                        el('div', { className: 'dash-panel' }, [
                            el('div', { className: 'dash-warn-banner', textContent: msg }),
                            el('button', {
                                type: 'button',
                                className: 'dash-btn dash-btn-primary',
                                textContent: 'Thử tải lại',
                                onClick: () => renderMain()
                            })
                        ])
                    );
                });
            return;
        }

        if (state.activeTab === 'contributions') {
            void renderContributionsTab(mainView, ctx);
        } else if (state.activeTab === 'dictionary') {
            void renderTuDienTab(mainView, ctx);
        } else if (state.activeTab === 'learners') {
            void renderLearnersTab(mainView, ctx);
        } else {
            void renderContentTab(mainView, ctx);
        }
    };

    const renderAll = (): void => {
        renderChrome();
        renderMain();
    };

    themeToggleBtn.addEventListener('click', () => {
        const nextDark = !document.documentElement.classList.contains('dark-mode');
        document.documentElement.classList.toggle('dark-mode', nextDark);
        document.body.classList.toggle('dark-mode', nextDark);
        setDarkMode(nextDark);
        syncThemeButtonUi(nextDark);
    });

    topbarAuthBtn.addEventListener('click', () => {
        if (state.isCloudMode) {
            if (state.unlocked) {
                void signOutAdmin().then(() => {
                    state.unlocked = false;
                    state.adminEmail = null;
                    state.pendingContributionsCount = null;
                    renderAll();
                    notify('Đã đăng xuất tài khoản quản trị.', 'info');
                });
            } else {
                openAuthModal();
            }
            return;
        }

        const nextUnlocked = !state.unlocked;
        setLocalPreviewUnlocked(nextUnlocked);
        state.unlocked = nextUnlocked;
        renderChrome();
        notify(
            nextUnlocked ? 'Đã mở khóa chế độ chỉnh sửa cục bộ.' : 'Đã khóa chỉnh sửa (chỉ xem).',
            nextUnlocked ? 'success' : 'info'
        );
    });

    authForm.addEventListener('submit', (e) => {
        e.preventDefault();
        void (async () => {
            const email = emailInput.value.trim();
            const pwd = passwordInput.value;
            if (!email || !pwd) {
                authErrorBox.replaceChildren(el('span', { textContent: 'Vui lòng nhập đầy đủ email và mật khẩu.' }));
                authErrorBox.style.display = 'flex';
                return;
            }
            authSubmitBtn.disabled = true;
            try {
                const session = await signInAdmin(email, pwd);
                state.unlocked = true;
                state.adminEmail = session.email;
                state.cloudSyncStatus = 'configured';
                state.cloudSyncDetail = '';
                closeAuthModal();
                renderAll();
                void loadPendingContributionsCount();
                void loadLiveOverviewMetrics();
                void syncCloudReviewStates();
                notify('Đăng nhập quản trị thành công.', 'success');
            } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : 'Đăng nhập thất bại.';
                authErrorBox.replaceChildren(el('span', { textContent: msg }));
                authErrorBox.style.display = 'flex';
            } finally {
                authSubmitBtn.disabled = false;
            }
        })();
    });

    authCloseIconBtn.addEventListener('click', closeAuthModal);
    authCancelBtn.addEventListener('click', closeAuthModal);
    authBackdrop.addEventListener('click', (e) => {
        if (e.target === authBackdrop) closeAuthModal();
    });

    const openQueueDrawer = (): void => {
        if (drawerBackdrop.classList.contains('open')) return;
        renderQueueDrawer();
        setElementInert(drawerBackdrop, false);
        drawerBackdrop.classList.add('open');
        openAccessibleModal(drawerBackdrop, {
            onClose: closeQueueDrawer,
            initialFocus: drawerCloseBtn
        });
    };
    const closeQueueDrawer = (): void => {
        if (!drawerBackdrop.classList.contains('open')) return;
        drawerBackdrop.classList.remove('open');
        closeAccessibleModal(drawerBackdrop);
        setElementInert(drawerBackdrop, true);
        if (document.activeElement === document.body && topbarQueueBtn.isConnected) {
            topbarQueueBtn.focus();
        }
    };

    topbarQueueBtn.addEventListener('click', openQueueDrawer);
    drawerCloseBtn.addEventListener('click', closeQueueDrawer);
    drawerBackdrop.addEventListener('click', (e) => {
        if (e.target === drawerBackdrop) closeQueueDrawer();
    });

    const handleExport = (): void => {
        const res = exportQueueAsCsv(persisted.queue, overview);
        notify(
            res.count > 0
                ? `Đã tải bảng Excel (.csv) gồm ${formatNumber(res.count)} mục chỉnh sửa.`
                : 'Chưa có chỉnh sửa mới — đã tải bảng tổng hợp mẫu (.csv).',
            'success'
        );
    };

    topbarExportBtn.addEventListener('click', handleExport);
    drawerExportBtn.addEventListener('click', handleExport);

    drawerSyncBtn.addEventListener('click', () => {
        void (async () => {
            const batch = [...persisted.queue];
            if (batch.length === 0) {
                notify('Không có thay đổi nào cần gửi.', 'warning');
                return;
            }
            const sentIds = new Set(batch.map((item) => item.id));
            drawerSyncBtn.disabled = true;
            try {
                const res = await syncQueueToGoogleSheet(batch);
                if (res.mode === 'remote' && res.syncedCount > 0) {
                    persisted.queue = reconcileSyncedQueue(persisted.queue, sentIds);
                    await savePersisted();
                    renderChrome();
                    renderQueueDrawer();
                    notify(res.message, 'success');
                } else {
                    notify(res.message, res.syncedCount > 0 ? 'info' : 'warning');
                }
            } catch (err) {
                notify(err instanceof Error ? err.message : 'Lỗi khi gửi dữ liệu.', 'error');
            } finally {
                drawerSyncBtn.disabled = false;
            }
        })();
    });

    drawerClearBtn.addEventListener('click', () => {
        if (persisted.queue.length === 0) return;
        void (async () => {
            const ok = await openDashboardConfirmModal({
                title: 'Xóa toàn bộ nhật ký thay đổi?',
                message: `Xóa vĩnh viễn ${formatNumber(persisted.queue.length)} mục chỉnh sửa đang chờ trong nhật ký? Bạn nên tải tệp Excel (.csv) trước khi xóa.`,
                confirmLabel: 'Xóa danh sách',
                danger: true
            });
            if (!ok) return;
            persisted.queue = [];
            await savePersisted();
            renderChrome();
            renderQueueDrawer();
            notify('Đã xóa nhật ký chỉnh sửa.', 'info');
        })();
    });

    let needsRerenderOnReturn = false;
    const handleTabChange = (sectionId: unknown): void => {
        const route = typeof sectionId === 'string' ? sectionId : '';
        document.body.classList.toggle('dashboard-mode', route === 'dashboard');
        if (route !== 'dashboard') {
            if (activeViewCleanups.size > 0) {
                needsRerenderOnReturn = true;
            }
            runCleanups(activeViewCleanups);
            runCleanups(activeOverlayCleanups);
            closeSidebar();
            closeQueueDrawer();
            closeAuthModal();
            stopAndInvalidateAudio();
            disposeSharedLevelMeterAudioContext();
        } else if (needsRerenderOnReturn) {
            needsRerenderOnReturn = false;
            renderAll();
        }
    };
    const unsubscribeTabChange = eventBus.on('tab:change', handleTabChange);

    teardownListeners = () => {
        window.removeEventListener('resize', handleResize);
        unsubscribeTabChange();
        runCleanups(activeViewCleanups);
        runCleanups(activeOverlayCleanups);
        closeSidebar();
        closeQueueDrawer();
        closeAuthModal();
        stopAndInvalidateAudio();
        disposeSharedLevelMeterAudioContext();
        revokeAllLocalAudioUrls();
    };

    renderChrome();
    mainView.replaceChildren(createLoadingBox('Đang tải không gian quản trị...'));

    const [loadedPersisted, loadedOverview] = await Promise.all([
        loadDashboardState().catch(() => createEmptyPersistedState()),
        loadOverviewData().catch(() => null)
    ]);

    persisted = loadedPersisted;
    ctx.persisted = loadedPersisted;
    overview = loadedOverview;
    ctx.overview = loadedOverview;
    if (loadedOverview?.sheetCounts?.Loi_P0_Can_Sua !== undefined) {
        state.p0TotalCount = loadedOverview.sheetCounts.Loi_P0_Can_Sua;
    }

    renderAll();
    void loadPendingContributionsCount();
    void loadLiveOverviewMetrics();
    void syncCloudReviewStates();
}
