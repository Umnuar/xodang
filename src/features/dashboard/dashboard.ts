import '@/styles/features/dashboard.css';

import { eventBus } from '@/utils/event-bus';
import { router } from '@/router';
import { getAudioUrl } from '@/services/offline-sync.service';
import { clearSheetsCache, fetchDictionaryData } from '@/services/sheets.service';
import { isDarkMode, setDarkMode } from '@/services/storage.service';
import {
    getCurrentAdminEmail,
    isAdminAuthenticated,
    isSupabaseConfigured,
    listSupabaseContributions,
    refreshAdminSessionIfNeeded,
    signInAdmin,
    signOutAdmin
} from '@/services/supabase.service';
import { showToast } from '@/components/toast';
import {
    DASHBOARD_NAV_ITEMS,
    FIELD_LABELS,
    SHEET_LABELS
} from './dashboard-labels';
import {
    loadOverviewData,
    normalizeOrthography
} from './dashboard-data.service';
import {
    createEmptyPersistedState,
    exportQueueAsCsv,
    isDashboardEditingAllowed,
    loadDashboardState,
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
import type {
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
import { renderContentTab } from './tabs/content-tab';

function createInitialUiState(): DashboardUiState {
    return {
        activeTab: 'overview',
        activeDonutKey: null,
        contribStatusFilter: 'pending',
        contribSearch: '',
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
        tuDienAudioOnly: false,
        tuDienShowHidden: false,
        tuDienPage: 1,
        playingAudioId: null,
        unlocked: isDashboardEditingAllowed(),
        adminEmail: getCurrentAdminEmail(),
        isCloudMode: isSupabaseConfigured(),
        pendingContributionsCount: null
    };
}

let activeAudio: HTMLAudioElement | null = null;
let teardownListeners: (() => void) | null = null;

function stopActiveAudio(): void {
    if (activeAudio) {
        try {
            activeAudio.pause();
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
            'aria-label': 'Mở danh mục quản trị'
        },
        [iconNode('menu', 18)]
    );
    const topbarCrumb = el('span', { className: 'dash-topbar-crumb', textContent: 'Tổng quan' });
    const topbarModeBadge = el(
        'span',
        { className: state.isCloudMode ? 'dash-pill dash-pill-primary' : 'dash-pill dash-pill-secondary' },
        [
            el('span', { className: state.isCloudMode ? 'dash-status-dot online' : 'dash-status-dot' }),
            el('span', { textContent: state.isCloudMode ? 'Trực tuyến' : 'Cục bộ' })
        ]
    );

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

    const sidebarHead = el('div', { className: 'dash-sidebar-head' }, [
        el('div', { className: 'dash-brand' }, [
            el('div', { className: 'dash-brand-mark' }, [iconNode('book-marked', 18)]),
            el('div', { className: 'dash-brand-copy' }, [
                el('h1', { className: 'dash-brand-title', textContent: 'Từ điển Xơ Đăng' }),
                el('p', { className: 'dash-brand-sub', textContent: 'Quản trị nội dung' })
            ])
        ]),
        sidebarCloseBtn
    ]);

    const railNav = el('nav', { className: 'dash-rail-nav', 'aria-label': 'Danh mục quản trị' });

    const backBtn = el(
        'button',
        {
            type: 'button',
            className: 'dash-back-link',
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

    const sidebar = el('aside', { className: 'dash-sidebar', 'aria-label': 'Thanh điều hướng quản trị' }, [
        sidebarHead,
        railNav,
        sidebarFoot
    ]);

    const sidebarBackdrop = el('div', { className: 'dash-sidebar-backdrop' });

    const mainView = el('div', { className: 'dash-main', id: 'dashMainView' });
    const workspace = el('div', { className: 'dash-workspace' }, [
        topbar,
        el('div', { className: 'dash-main-wrap' }, [mainView])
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
        type: 'email',
        className: 'dash-input',
        placeholder: 'admin@xodang.vn',
        autocomplete: 'email'
    });
    const passwordInput = el('input', {
        type: 'password',
        className: 'dash-input',
        placeholder: 'Nhập mật khẩu quản trị...',
        autocomplete: 'current-password'
    });
    const authErrorBox = el('div', { className: 'dash-warn-banner', style: { display: 'none' } });
    const authCloseIconBtn = el('button', { type: 'button', className: 'dash-icon-btn', 'aria-label': 'Đóng' }, [
        iconNode('x', 16)
    ]);
    const authCancelBtn = el('button', { type: 'button', className: 'dash-btn', textContent: 'Hủy' });
    const authSubmitBtn = el('button', { type: 'submit', className: 'dash-btn dash-btn-primary', textContent: 'Đăng nhập quản trị' });

    const authForm = el('form', { className: 'dash-modal' }, [
        el('div', { className: 'dash-modal-head' }, [
            el('h2', { className: 'dash-panel-title', textContent: 'Đăng nhập Quản trị viên' }),
            authCloseIconBtn
        ]),
        el('div', { className: 'dash-modal-body' }, [
            el('p', {
                className: 'dash-panel-sub',
                textContent: 'Đăng nhập bằng tài khoản quản trị để duyệt đóng góp và đồng bộ kho dữ liệu trực tuyến.'
            }),
            el('div', { className: 'dash-field' }, [
                el('label', { className: 'dash-field-label', textContent: 'Email tài khoản' }),
                emailInput
            ]),
            el('div', { className: 'dash-field' }, [
                el('label', { className: 'dash-field-label', textContent: 'Mật khẩu' }),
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
        'aria-label': 'Đăng nhập Quản trị viên'
    }, [authForm]);

    const shell = el('div', { className: 'dashboard-shell' }, [
        sidebar,
        sidebarBackdrop,
        workspace,
        drawerBackdrop,
        authBackdrop
    ]);

    root.replaceChildren(shell);

    const openSidebar = (): void => {
        sidebar.classList.add('open');
        sidebarBackdrop.classList.add('open');
    };

    const closeSidebar = (): void => {
        sidebar.classList.remove('open');
        sidebarBackdrop.classList.remove('open');
    };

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
            notify('Đã mở khóa chỉnh sửa ở chế độ cục bộ.', 'success');
            return;
        }
        authErrorBox.style.display = 'none';
        authErrorBox.replaceChildren();
        passwordInput.value = '';
        authBackdrop.classList.add('open');
        emailInput.focus();
    };

    const closeAuthModal = (): void => {
        authBackdrop.classList.remove('open');
    };

    const loadPendingContributionsCount = async (): Promise<void> => {
        if (!isSupabaseConfigured() || !isAdminAuthenticated()) {
            state.pendingContributionsCount = null;
            return;
        }
        try {
            const pendingRows = await listSupabaseContributions('pending');
            state.pendingContributionsCount = pendingRows.length;
            renderChrome();
        } catch {
            void 0;
        }
    };

    const refreshAppData = (scope: 'dictionary' | 'quiz' | 'chat' | 'all'): void => {
        clearSheetsCache(false);
        if (scope === 'dictionary' || scope === 'all') {
            void fetchDictionaryData()
                .then((entries) => {
                    if (Array.isArray(entries) && entries.length > 0) {
                        eventBus.emit('dictionary:updated', entries);
                    }
                })
                .catch(() => {});
        }
        void loadPendingContributionsCount();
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
        if (tabId === 'overview') {
            return formatNumber(overview?.totalRows ?? 35479);
        }
        if (tabId === 'contributions') {
            if (state.pendingContributionsCount !== null) {
                return `${formatNumber(state.pendingContributionsCount)} chờ`;
            }
            return state.isCloudMode ? 'Hàng chờ' : 'Cục bộ';
        }
        if (tabId === 'dictionary') {
            return formatNumber((counts?.Tu_Dien ?? 9203) + persisted.addedEntries.length);
        }
        const q = counts?.Data_Tracnghiem ?? 221;
        const g = counts?.Game ?? 153;
        const c = counts?.Data_Chat ?? 39;
        return formatNumber(q + g + c);
    };

    const renderChrome = (): void => {
        const activeNav = DASHBOARD_NAV_ITEMS.find((n) => n.id === state.activeTab) || DASHBOARD_NAV_ITEMS[0];
        topbarCrumb.textContent = activeNav.label;

        if (state.isCloudMode) {
            topbarAuthBtn.replaceChildren(
                iconNode(state.unlocked ? 'log-out' : 'lock', 14),
                el('span', {
                    textContent: state.unlocked
                        ? state.adminEmail || 'Đăng xuất'
                        : 'Đăng nhập'
                })
            );
            topbarAuthBtn.className = state.unlocked ? 'dash-btn dash-btn-sm dash-btn-secondary' : 'dash-btn dash-btn-sm dash-btn-primary';
        } else {
            topbarAuthBtn.replaceChildren(
                iconNode(state.unlocked ? 'unlock' : 'lock', 14),
                el('span', { textContent: state.unlocked ? 'Đang sửa' : 'Mở khóa' })
            );
            topbarAuthBtn.className = state.unlocked ? 'dash-btn dash-btn-sm dash-btn-primary' : 'dash-btn dash-btn-sm';
        }

        topbarQueueBtn.replaceChildren(
            iconNode('list-checks', 14),
            el('span', { className: 'dash-hide-sm', textContent: 'Nhật ký' }),
            el('span', { className: persisted.queue.length > 0 ? 'dash-pill dash-pill-secondary' : 'dash-pill', textContent: formatNumber(persisted.queue.length) })
        );
        topbarQueueBtn.className = 'dash-btn dash-btn-sm';

        railNav.replaceChildren();
        for (const nav of DASHBOARD_NAV_ITEMS) {
            const active = state.activeTab === nav.id;
            railNav.appendChild(
                el(
                    'button',
                    {
                        type: 'button',
                        className: active ? 'dash-rail-item active' : 'dash-rail-item',
                        'aria-current': active ? 'page' : 'false',
                        onClick: () => {
                            closeSidebar();
                            if (state.activeTab !== nav.id) {
                                state.activeTab = nav.id;
                                renderAll();
                                if (typeof window.scrollTo === 'function') {
                                    window.scrollTo({ top: 0 });
                                }
                            }
                        }
                    },
                    [
                        el('span', { className: 'dash-rail-item-label' }, [
                            iconNode(nav.icon, 16),
                            el('span', { textContent: nav.label })
                        ]),
                        el('span', { className: active ? 'dash-pill dash-pill-primary' : 'dash-pill', textContent: getNavBadgeText(nav.id) })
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

    const playAudio = (audioId: string): void => {
        const url = getAudioUrl(audioId);
        if (!url) {
            notify('Mục này chưa có file ghi âm.', 'warning');
            return;
        }

        if (state.playingAudioId === audioId && activeAudio) {
            stopActiveAudio();
            state.playingAudioId = null;
            renderMain();
            return;
        }

        stopActiveAudio();
        const audio = new Audio(url);
        activeAudio = audio;
        state.playingAudioId = audioId;

        audio.addEventListener('ended', () => {
            if (activeAudio === audio) {
                activeAudio = null;
                state.playingAudioId = null;
                renderMain();
            }
        });
        audio.addEventListener('error', () => {
            if (activeAudio === audio) {
                activeAudio = null;
                state.playingAudioId = null;
                notify('Không phát được file ghi âm lúc này.', 'warning');
                renderMain();
            }
        });

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
                if (activeAudio === audio) {
                    activeAudio = null;
                    state.playingAudioId = null;
                    notify('Trình duyệt không thể tự phát âm thanh.', 'warning');
                    renderMain();
                }
            });
        }
        renderMain();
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
        stageEdit,
        savePersisted,
        playAudio,
        notify,
        openAuthModal,
        refreshAppData,
        setPendingCount: (count) => {
            state.pendingContributionsCount = count;
            renderChrome();
        }
    };

    const renderMain = (): void => {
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
                closeAuthModal();
                renderAll();
                void loadPendingContributionsCount();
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
        renderQueueDrawer();
        drawerBackdrop.classList.add('open');
    };
    const closeQueueDrawer = (): void => {
        drawerBackdrop.classList.remove('open');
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
            drawerSyncBtn.disabled = true;
            try {
                const res = await syncQueueToGoogleSheet(persisted.queue);
                if (res.mode === 'remote' && res.syncedCount > 0) {
                    persisted.queue = [];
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
        persisted.queue = [];
        void savePersisted();
        renderChrome();
        renderQueueDrawer();
        notify('Đã xóa nhật ký chỉnh sửa.', 'info');
    });

    const handleKeydown = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') {
            closeSidebar();
            closeQueueDrawer();
            closeAuthModal();
        }
    };
    document.addEventListener('keydown', handleKeydown);

    const handleTabChange = (sectionId: unknown): void => {
        const route = typeof sectionId === 'string' ? sectionId : '';
        document.body.classList.toggle('dashboard-mode', route === 'dashboard');
        if (route !== 'dashboard') {
            closeSidebar();
            stopActiveAudio();
            if (state.playingAudioId) {
                state.playingAudioId = null;
            }
        }
    };
    const unsubscribeTabChange = eventBus.on('tab:change', handleTabChange);

    teardownListeners = () => {
        document.removeEventListener('keydown', handleKeydown);
        unsubscribeTabChange();
        stopActiveAudio();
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

    renderAll();
    void loadPendingContributionsCount();
}
