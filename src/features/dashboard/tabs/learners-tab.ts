import { getSavedCertificates, type CertificateRecord } from '@/features/games/certificate';
import {
    fetchSupabaseLearnerCertificatesPage,
    fetchSupabaseLearnersPage,
    isAdminAuthenticated,
    isSupabaseConfigured,
    type SupabaseLearnerCertificateAdminRow,
    type SupabaseLearnerSummaryRow
} from '@/services/supabase-admin.service';
import { paginateList } from '../dashboard-data.service';
import {
    createEmptyBox,
    createLoadingBox,
    createPaginationBar,
    el,
    formatNumber,
    iconNode
} from '../dashboard-dom';
import { wireSubtabListKeyboard } from '../dashboard-shared';
import type {
    DashboardContext,
    LearnersCertFilter,
    LearnersSubTabId
} from '../dashboard-types';

const DESKTOP_PAGE_SIZE = 40;
const MOBILE_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 200;

type LocalCertificateView = CertificateRecord & {
    sourceType?: 'game' | 'quiz';
    certCode?: string;
};

function getPageSize(): number {
    return typeof window !== 'undefined' && window.innerWidth <= 720
        ? MOBILE_PAGE_SIZE
        : DESKTOP_PAGE_SIZE;
}

function formatDateTime(raw: string | null | undefined): string {
    if (!raw) return 'Chưa đồng bộ';
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return raw;
    return `${parsed.toLocaleDateString('vi-VN')} · ${parsed.toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit'
    })}`;
}

function formatCertCode(rawCode: string | undefined, fallbackId: string): string {
    const clean = (rawCode || '').trim();
    if (clean) return clean;
    const suffix = (fallbackId || '000000').replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || '000000';
    return `XEDANG-EDU-${suffix}`;
}

function formatSourceLabel(sourceType: 'game' | 'quiz'): string {
    return sourceType === 'quiz' ? 'Trắc nghiệm' : 'Trò chơi';
}

function mapLocalCertificateRow(record: LocalCertificateView): SupabaseLearnerCertificateAdminRow {
    const sourceType: 'game' | 'quiz' = record.sourceType === 'quiz' ? 'quiz' : 'game';
    return {
        id: String(record.id || ''),
        cert_code: formatCertCode(record.certCode, record.id),
        source_type: sourceType,
        title: String(record.gameTitle || ''),
        student_name: String(record.studentName || ''),
        score: Number(record.score) || 0,
        level: Number(record.level) || 1,
        issued_date: String(record.date || ''),
        issued_at: record.timestamp ? new Date(record.timestamp).toISOString() : ''
    };
}

function buildLearnersTable(rows: SupabaseLearnerSummaryRow[]): HTMLElement {
    const tbody = el('tbody');
    for (const row of rows) {
        tbody.appendChild(
            el('tr', null, [
                el('td', { 'data-label': 'Học viên' }, [
                    el('div', {
                        className: 'dash-td-strong',
                        textContent: row.display_name || 'Học viên chưa đặt tên'
                    })
                ]),
                el('td', { 'data-label': 'Email' }, [
                    el('span', {
                        className: 'dash-td-muted',
                        textContent: row.email_masked || '—'
                    })
                ]),
                el('td', { 'data-label': 'Đồng bộ gần nhất' }, [
                    el('span', {
                        className: 'dash-cell-meta',
                        textContent: formatDateTime(row.last_synced_at || row.updated_at)
                    })
                ])
            ])
        );
    }

    return el('table', { className: 'dash-table dash-table-learners' }, [
        el('thead', null, [
            el('tr', null, [
                el('th', { textContent: 'Học viên' }),
                el('th', { textContent: 'Email (đã ẩn)' }),
                el('th', { textContent: 'Lần đồng bộ cuối' })
            ])
        ]),
        tbody
    ]);
}

function buildCertificatesTable(rows: SupabaseLearnerCertificateAdminRow[]): HTMLElement {
    const tbody = el('tbody');
    for (const row of rows) {
        const isQuiz = row.source_type === 'quiz';
        const issuedLabel = row.issued_date || formatDateTime(row.issued_at);
        tbody.appendChild(
            el('tr', null, [
                el('td', { 'data-label': 'Mã chứng chỉ' }, [
                    el('span', {
                        className: 'dash-td-strong',
                        textContent: formatCertCode(row.cert_code, row.id)
                    })
                ]),
                el('td', { 'data-label': 'Nguồn' }, [
                    el('span', {
                        className: isQuiz ? 'dash-pill dash-pill-primary' : 'dash-pill dash-pill-secondary',
                        textContent: formatSourceLabel(row.source_type)
                    })
                ]),
                el('td', { 'data-label': 'Học viên' }, [
                    el('div', {
                        className: 'dash-td-strong',
                        textContent: row.student_name || 'Người học Xơ Đăng'
                    })
                ]),
                el('td', { 'data-label': 'Chủ đề / Trò chơi' }, [
                    el('span', { textContent: row.title || '—' })
                ]),
                el('td', { 'data-label': 'Điểm / Cấp độ' }, [
                    el('span', {
                        className: 'dash-cell-meta',
                        textContent: isQuiz
                            ? `${formatNumber(row.score)} điểm`
                            : `${formatNumber(row.score)} điểm · Cấp ${formatNumber(row.level)}`
                    })
                ]),
                el('td', { 'data-label': 'Ngày cấp' }, [
                    el('span', {
                        className: 'dash-cell-meta',
                        textContent: issuedLabel || '—'
                    })
                ])
            ])
        );
    }

    return el('table', { className: 'dash-table dash-table-certificates' }, [
        el('thead', null, [
            el('tr', null, [
                el('th', { textContent: 'Mã chứng chỉ' }),
                el('th', { textContent: 'Nguồn' }),
                el('th', { textContent: 'Học viên' }),
                el('th', { textContent: 'Chủ đề / Trò chơi' }),
                el('th', { textContent: 'Điểm / Cấp độ' }),
                el('th', { textContent: 'Ngày cấp' })
            ])
        ]),
        tbody
    ]);
}

export async function renderLearnersTab(
    container: HTMLElement,
    ctx: DashboardContext
): Promise<void> {
    let disposed = false;
    let requestSeq = 0;
    let searchTimer: ReturnType<typeof setTimeout> | null = null;

    let learnersTotal: number | null = null;
    let certsTotal: number | null = null;
    let schemaMissing = false;

    const clearSearchTimer = (): void => {
        if (searchTimer !== null) {
            clearTimeout(searchTimer);
            searchTimer = null;
        }
    };

    const refreshBtn = el(
        'button',
        {
            type: 'button',
            className: 'dash-btn dash-btn-sm'
        },
        [iconNode('refresh-cw', 14), el('span', { textContent: 'Làm mới' })]
    );

    const header = el('div', { className: 'dash-view-head' }, [
        el('div', null, [
            el('h2', {
                className: 'dash-view-title',
                tabIndex: -1,
                textContent: 'Học viên & Chứng chỉ'
            }),
            el('p', {
                className: 'dash-view-desc',
                textContent: 'Theo dõi tổng quan học viên đã đăng ký và tra cứu kho chứng chỉ hoàn thành.'
            })
        ]),
        el('div', { className: 'dash-chip-row dash-header-actions' }, [refreshBtn])
    ]);

    const learnersKpiNum = el('span', { className: 'dash-kpi-num', textContent: '—' });
    const learnersKpiMeta = el('span', {
        className: 'dash-kpi-meta',
        textContent: 'Đang tải số liệu học viên...'
    });
    const certsKpiNum = el('span', { className: 'dash-kpi-num', textContent: '—' });
    const certsKpiMeta = el('span', {
        className: 'dash-kpi-meta',
        textContent: 'Đang tải số liệu chứng chỉ...'
    });

    const learnersKpiCard = el(
        'button',
        {
            type: 'button',
            className: 'dash-kpi-card',
            'data-kpi': 'learners'
        },
        [
            el('div', { className: 'dash-kpi-head' }, [
                el('span', { className: 'dash-kpi-label', textContent: 'Học viên đã đăng ký' }),
                el('span', { className: 'dash-kpi-icon dash-kpi-icon-primary' }, [iconNode('user', 16)])
            ]),
            learnersKpiNum,
            learnersKpiMeta
        ]
    );

    const certsKpiCard = el(
        'button',
        {
            type: 'button',
            className: 'dash-kpi-card',
            'data-kpi': 'certificates'
        },
        [
            el('div', { className: 'dash-kpi-head' }, [
                el('span', { className: 'dash-kpi-label', textContent: 'Chứng chỉ đã cấp' }),
                el('span', { className: 'dash-kpi-icon dash-kpi-icon-secondary' }, [iconNode('award', 16)])
            ]),
            certsKpiNum,
            certsKpiMeta
        ]
    );

    const kpiGrid = el('div', { className: 'dash-kpi-grid' }, [learnersKpiCard, certsKpiCard]);

    const subtabDefs: Array<{ id: LearnersSubTabId; label: string }> = [
        { id: 'learners', label: 'Danh sách học viên' },
        { id: 'certificates', label: 'Kho chứng chỉ' }
    ];
    const subtabsBar = el('div', {
        className: 'dash-subtabs',
        role: 'tablist',
        'aria-label': 'Phân mục Học viên và Chứng chỉ'
    });
    const tabButtons: HTMLButtonElement[] = [];

    const noticeHost = el('div');

    const searchInput = el('input', {
        type: 'search',
        className: 'dash-input dash-input-search',
        value: ctx.state.learnersSearch,
        'aria-label': 'Tìm kiếm học viên hoặc chứng chỉ'
    });

    const sourceSelect = el(
        'select',
        {
            className: 'dash-select',
            'aria-label': 'Lọc nguồn chứng chỉ'
        },
        [
            el('option', { value: 'ALL', textContent: 'Tất cả nguồn' }),
            el('option', { value: 'quiz', textContent: 'Trắc nghiệm' }),
            el('option', { value: 'game', textContent: 'Trò chơi' })
        ]
    );
    sourceSelect.value = ctx.state.learnersCertFilter || 'ALL';

    const filterBar = el('div', { className: 'dash-filter-bar' }, [
        el('div', { className: 'dash-search-wrap' }, [
            iconNode('search', 15, 'lucide-icon dash-search-icon'),
            searchInput
        ]),
        sourceSelect
    ]);

    const panelHost = el('div', {
        id: 'dashLearnersTabPanel',
        className: 'dash-stack-md',
        role: 'tabpanel'
    });

    const syncKpiUi = (isLocalMode: boolean, needsLogin: boolean): void => {
        if (isLocalMode) {
            const localCount = getSavedCertificates().length;
            learnersKpiNum.textContent = '—';
            learnersKpiMeta.textContent = 'Cần kết nối máy chủ để thống kê';
            certsKpiNum.textContent = formatNumber(localCount);
            certsKpiMeta.textContent = 'Chứng chỉ lưu trên thiết bị này';
            return;
        }
        if (needsLogin) {
            learnersKpiNum.textContent = '—';
            learnersKpiMeta.textContent = 'Đăng nhập quản trị để xem';
            certsKpiNum.textContent = '—';
            certsKpiMeta.textContent = 'Đăng nhập quản trị để xem';
            return;
        }
        if (schemaMissing) {
            learnersKpiNum.textContent = '0';
            learnersKpiMeta.textContent = 'Chưa khởi tạo bảng học viên';
            certsKpiNum.textContent = '0';
            certsKpiMeta.textContent = 'Chưa khởi tạo bảng chứng chỉ';
            return;
        }
        learnersKpiNum.textContent = learnersTotal !== null ? formatNumber(learnersTotal) : '—';
        learnersKpiMeta.textContent = 'Tài khoản học tập có đồng bộ';
        certsKpiNum.textContent = certsTotal !== null ? formatNumber(certsTotal) : '—';
        certsKpiMeta.textContent = 'Tổng chứng chỉ Trắc nghiệm & Trò chơi';
    };

    const syncSubtabControls = (): void => {
        const activeSub = ctx.state.learnersSubTab || 'learners';
        tabButtons.forEach((btn, idx) => {
            const active = subtabDefs[idx].id === activeSub;
            btn.className = active ? 'dash-subtab active' : 'dash-subtab';
            btn.setAttribute('aria-selected', String(active));
            btn.tabIndex = active ? 0 : -1;
        });
        panelHost.setAttribute('aria-labelledby', `dashLearnersTab-${activeSub}`);
        searchInput.placeholder =
            activeSub === 'certificates'
                ? 'Tìm mã chứng chỉ, học viên hoặc chủ đề...'
                : 'Tìm theo tên hiển thị hoặc email...';
        sourceSelect.style.display = activeSub === 'certificates' ? '' : 'none';
    };

    const renderSchemaPendingNotice = (): void => {
        noticeHost.replaceChildren(
            el('div', { className: 'dash-warn-banner' }, [
                iconNode('alert-triangle', 16),
                el('span', {
                    textContent:
                        'Cơ sở dữ liệu máy chủ chưa khởi tạo bảng học viên và chứng chỉ (cần chạy bản nâng cấp 003 trên máy chủ).'
                })
            ])
        );
    };

    const renderLocalView = (): void => {
        const localCerts = getSavedCertificates().map((c) => mapLocalCertificateRow(c as LocalCertificateView));
        syncKpiUi(true, false);
        noticeHost.replaceChildren(
            el('div', { className: 'dash-warn-banner' }, [
                iconNode('info', 16),
                el('span', {
                    textContent:
                        'Đang ở chế độ cục bộ. Tài khoản học viên chỉ đồng bộ khi bật kết nối máy chủ; mục Kho chứng chỉ hiển thị các chứng chỉ đã lưu trên thiết bị này.'
                })
            ])
        );

        const activeSub = ctx.state.learnersSubTab || 'learners';
        if (activeSub === 'learners') {
            panelHost.replaceChildren(
                createEmptyBox(
                    'Chưa bật đồng bộ học viên trực tuyến',
                    'Kết nối máy chủ trực tuyến và đăng nhập quản trị để xem danh sách học viên đã đăng ký.'
                )
            );
            return;
        }

        const q = (ctx.state.learnersSearch || '').trim().toLowerCase();
        const sourceFilter = ctx.state.learnersCertFilter || 'ALL';
        const filtered = localCerts.filter((item) => {
            if (sourceFilter !== 'ALL' && item.source_type !== sourceFilter) return false;
            if (!q) return true;
            return (
                item.cert_code.toLowerCase().includes(q) ||
                item.student_name.toLowerCase().includes(q) ||
                item.title.toLowerCase().includes(q)
            );
        });

        const pageSize = getPageSize();
        const paged = paginateList(filtered, ctx.state.learnersPage, pageSize);
        ctx.state.learnersPage = paged.page;

        if (paged.totalItems === 0) {
            panelHost.replaceChildren(
                createEmptyBox(
                    localCerts.length === 0 ? 'Chưa có chứng chỉ trên thiết bị này' : 'Không tìm thấy chứng chỉ phù hợp',
                    localCerts.length === 0
                        ? 'Hoàn thành bài trắc nghiệm đạt từ 80% hoặc vượt cấp trò chơi để nhận chứng chỉ.'
                        : 'Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc nguồn chứng chỉ.'
                )
            );
            return;
        }

        const pagination = createPaginationBar(
            paged.page,
            paged.totalPages,
            paged.totalItems,
            pageSize,
            (nextPage) => {
                ctx.state.learnersPage = nextPage;
                void loadAndRender(false);
            }
        );

        panelHost.replaceChildren(
            el('div', { className: 'dash-panel dash-panel-flush' }, [
                el('div', { className: 'dash-panel-head' }, [
                    el('div', null, [
                        el('h3', { className: 'dash-panel-title', textContent: 'Kho chứng chỉ trên thiết bị' }),
                        el('p', {
                            className: 'dash-panel-sub',
                            textContent: 'Danh sách chứng chỉ được lưu cục bộ trên trình duyệt hiện tại.'
                        })
                    ]),
                    el('span', { className: 'dash-pill', textContent: `${formatNumber(paged.totalItems)} chứng chỉ` })
                ]),
                el('div', { className: 'dash-table-wrap dash-table-flush' }, [buildCertificatesTable(paged.items)]),
                pagination
            ])
        );
    };

    const loadAndRender = async (refreshTotals: boolean): Promise<void> => {
        if (disposed || !container.isConnected) return;
        syncSubtabControls();

        if (!isSupabaseConfigured()) {
            renderLocalView();
            return;
        }

        if (!isAdminAuthenticated()) {
            syncKpiUi(false, true);
            noticeHost.replaceChildren();
            panelHost.replaceChildren(
                el('div', { className: 'dash-panel' }, [
                    el('div', { className: 'dash-empty' }, [
                        iconNode('lock', 28),
                        el('h3', { className: 'dash-empty-title', textContent: 'Cần đăng nhập tài khoản quản trị' }),
                        el('p', {
                            className: 'dash-empty-desc',
                            textContent: 'Chỉ quản trị viên đã xác thực mới có quyền xem thống kê học viên và chứng chỉ.'
                        }),
                        el(
                            'button',
                            {
                                type: 'button',
                                className: 'dash-btn dash-btn-primary',
                                onClick: () => ctx.openAuthModal()
                            },
                            [iconNode('lock', 15), el('span', { textContent: 'Đăng nhập quản trị' })]
                        )
                    ])
                ])
            );
            return;
        }

        const seq = ++requestSeq;
        const activeSub = ctx.state.learnersSubTab || 'learners';
        const pageSize = getPageSize();
        const search = (ctx.state.learnersSearch || '').trim();
        const sourceFilter: LearnersCertFilter = ctx.state.learnersCertFilter || 'ALL';

        panelHost.replaceChildren(
            createLoadingBox(
                activeSub === 'certificates'
                    ? 'Đang tải danh sách chứng chỉ từ máy chủ...'
                    : 'Đang tải danh sách học viên từ máy chủ...'
            )
        );

        try {
            const needTotalsFetch = refreshTotals || learnersTotal === null || certsTotal === null;

            if (activeSub === 'learners') {
                const [learnersRes, certsCountRes] = await Promise.all([
                    fetchSupabaseLearnersPage({
                        page: ctx.state.learnersPage,
                        pageSize,
                        search
                    }),
                    needTotalsFetch
                        ? fetchSupabaseLearnerCertificatesPage({ page: 1, pageSize: 1 })
                        : Promise.resolve(null)
                ]);

                if (disposed || seq !== requestSeq || !container.isConnected) return;

                schemaMissing = Boolean(learnersRes.schemaMissing || certsCountRes?.schemaMissing);
                if (schemaMissing) {
                    syncKpiUi(false, false);
                    renderSchemaPendingNotice();
                    panelHost.replaceChildren(
                        createEmptyBox(
                            'Bảng học viên chưa sẵn sàng',
                            'Sau khi chạy bản nâng cấp cơ sở dữ liệu số 003 trên máy chủ, danh sách học viên sẽ tự động hiển thị tại đây.'
                        )
                    );
                    return;
                }

                if (!search) {
                    learnersTotal = learnersRes.total;
                } else if (learnersTotal === null) {
                    learnersTotal = learnersRes.total;
                }
                if (certsCountRes) {
                    certsTotal = certsCountRes.total;
                }
                noticeHost.replaceChildren();
                syncKpiUi(false, false);
                ctx.setCloudSyncStatus('synced');

                const totalPages = Math.max(1, Math.ceil(learnersRes.total / pageSize));
                if (ctx.state.learnersPage > totalPages) {
                    ctx.state.learnersPage = totalPages;
                    void loadAndRender(false);
                    return;
                }

                if (learnersRes.rows.length === 0) {
                    panelHost.replaceChildren(
                        createEmptyBox(
                            search ? 'Không tìm thấy học viên phù hợp' : 'Chưa có học viên nào đăng ký',
                            search
                                ? 'Thử thay đổi từ khóa tìm kiếm.'
                                : 'Khi người học tạo tài khoản và đồng bộ tiến độ, hồ sơ sẽ hiển thị tại đây.'
                        )
                    );
                    return;
                }

                const pagination = createPaginationBar(
                    ctx.state.learnersPage,
                    totalPages,
                    learnersRes.total,
                    pageSize,
                    (nextPage) => {
                        ctx.state.learnersPage = nextPage;
                        void loadAndRender(false);
                    }
                );

                panelHost.replaceChildren(
                    el('div', { className: 'dash-panel dash-panel-flush' }, [
                        el('div', { className: 'dash-panel-head' }, [
                            el('div', null, [
                                el('h3', { className: 'dash-panel-title', textContent: 'Danh sách học viên' }),
                                el('p', {
                                    className: 'dash-panel-sub',
                                    textContent: 'Chế độ chỉ xem. Địa chỉ email được ẩn một phần để bảo vệ quyền riêng tư.'
                                })
                            ]),
                            el('span', { className: 'dash-pill', textContent: `${formatNumber(learnersRes.total)} học viên` })
                        ]),
                        el('div', { className: 'dash-table-wrap dash-table-flush' }, [buildLearnersTable(learnersRes.rows)]),
                        pagination
                    ])
                );
                return;
            }

            const [certsRes, learnersCountRes] = await Promise.all([
                fetchSupabaseLearnerCertificatesPage({
                    page: ctx.state.learnersPage,
                    pageSize,
                    search,
                    sourceType: sourceFilter
                }),
                needTotalsFetch
                    ? fetchSupabaseLearnersPage({ page: 1, pageSize: 1 })
                    : Promise.resolve(null)
            ]);

            if (disposed || seq !== requestSeq || !container.isConnected) return;

            schemaMissing = Boolean(certsRes.schemaMissing || learnersCountRes?.schemaMissing);
            if (schemaMissing) {
                syncKpiUi(false, false);
                renderSchemaPendingNotice();
                panelHost.replaceChildren(
                    createEmptyBox(
                        'Bảng chứng chỉ chưa sẵn sàng',
                        'Sau khi chạy bản nâng cấp cơ sở dữ liệu số 003 trên máy chủ, kho chứng chỉ trực tuyến sẽ hiển thị tại đây.'
                    )
                );
                return;
            }

            if (!search && sourceFilter === 'ALL') {
                certsTotal = certsRes.total;
            } else if (certsTotal === null) {
                certsTotal = certsRes.total;
            }
            if (learnersCountRes) {
                learnersTotal = learnersCountRes.total;
            }
            noticeHost.replaceChildren();
            syncKpiUi(false, false);
            ctx.setCloudSyncStatus('synced');

            const totalPages = Math.max(1, Math.ceil(certsRes.total / pageSize));
            if (ctx.state.learnersPage > totalPages) {
                ctx.state.learnersPage = totalPages;
                void loadAndRender(false);
                return;
            }

            if (certsRes.rows.length === 0) {
                panelHost.replaceChildren(
                    createEmptyBox(
                        search || sourceFilter !== 'ALL' ? 'Không tìm thấy chứng chỉ phù hợp' : 'Chưa có chứng chỉ nào được cấp',
                        search || sourceFilter !== 'ALL'
                            ? 'Thử thay đổi từ khóa hoặc chọn lại nguồn chứng chỉ.'
                            : 'Chứng chỉ từ bài Trắc nghiệm (đạt từ 80%) và Trò chơi sẽ được lưu tại đây.'
                    )
                );
                return;
            }

            const pagination = createPaginationBar(
                ctx.state.learnersPage,
                totalPages,
                certsRes.total,
                pageSize,
                (nextPage) => {
                    ctx.state.learnersPage = nextPage;
                    void loadAndRender(false);
                }
            );

            panelHost.replaceChildren(
                el('div', { className: 'dash-panel dash-panel-flush' }, [
                    el('div', { className: 'dash-panel-head' }, [
                        el('div', null, [
                            el('h3', { className: 'dash-panel-title', textContent: 'Kho chứng chỉ đã cấp' }),
                            el('p', {
                                className: 'dash-panel-sub',
                                textContent: 'Tra cứu mã chứng chỉ, học viên, nguồn cấp và thời điểm hoàn thành.'
                            })
                        ]),
                        el('span', { className: 'dash-pill', textContent: `${formatNumber(certsRes.total)} chứng chỉ` })
                    ]),
                    el('div', { className: 'dash-table-wrap dash-table-flush' }, [buildCertificatesTable(certsRes.rows)]),
                    pagination
                ])
            );
        } catch (err: unknown) {
            if (disposed || seq !== requestSeq || !container.isConnected) return;
            const msg = err instanceof Error ? err.message : 'Không thể tải dữ liệu học viên từ máy chủ.';
            noticeHost.replaceChildren();
            panelHost.replaceChildren(
                el('div', { className: 'dash-panel' }, [
                    el('div', { className: 'dash-warn-banner' }, [
                        iconNode('alert-triangle', 16),
                        el('span', { textContent: msg })
                    ]),
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'dash-btn dash-btn-primary',
                            onClick: () => void loadAndRender(true)
                        },
                        [iconNode('refresh-cw', 15), el('span', { textContent: 'Thử tải lại' })]
                    )
                ])
            );
        }
    };

    const switchSubTab = (nextSub: LearnersSubTabId): void => {
        if (ctx.state.learnersSubTab !== nextSub) {
            ctx.state.learnersSubTab = nextSub;
            ctx.state.learnersPage = 1;
            clearSearchTimer();
            void loadAndRender(false);
        }
    };

    for (const def of subtabDefs) {
        const isActive = def.id === (ctx.state.learnersSubTab || 'learners');
        const btn = el('button', {
            id: `dashLearnersTab-${def.id}`,
            type: 'button',
            className: isActive ? 'dash-subtab active' : 'dash-subtab',
            role: 'tab',
            'aria-selected': String(isActive),
            'aria-controls': 'dashLearnersTabPanel',
            tabIndex: isActive ? 0 : -1,
            textContent: def.label
        });
        const onSubtabClick = (): void => switchSubTab(def.id);
        btn.addEventListener('click', onSubtabClick);
        tabButtons.push(btn);
        subtabsBar.appendChild(btn);
    }

    wireSubtabListKeyboard(subtabsBar, (idx) => {
        const def = subtabDefs[idx];
        if (def) switchSubTab(def.id);
    });

    const onLearnersKpiClick = (): void => switchSubTab('learners');
    const onCertsKpiClick = (): void => switchSubTab('certificates');
    const onRefreshClick = (): void => {
        clearSearchTimer();
        void loadAndRender(true);
    };
    const onSearchInput = (): void => {
        clearSearchTimer();
        searchTimer = setTimeout(() => {
            searchTimer = null;
            if (disposed) return;
            ctx.state.learnersSearch = searchInput.value;
            ctx.state.learnersPage = 1;
            void loadAndRender(false);
        }, SEARCH_DEBOUNCE_MS);
    };
    const onSourceChange = (): void => {
        ctx.state.learnersCertFilter = sourceSelect.value as LearnersCertFilter;
        ctx.state.learnersPage = 1;
        void loadAndRender(false);
    };

    learnersKpiCard.addEventListener('click', onLearnersKpiClick);
    certsKpiCard.addEventListener('click', onCertsKpiClick);
    refreshBtn.addEventListener('click', onRefreshClick);
    searchInput.addEventListener('input', onSearchInput);
    sourceSelect.addEventListener('change', onSourceChange);

    ctx.registerViewCleanup(() => {
        disposed = true;
        clearSearchTimer();
        learnersKpiCard.removeEventListener('click', onLearnersKpiClick);
        certsKpiCard.removeEventListener('click', onCertsKpiClick);
        refreshBtn.removeEventListener('click', onRefreshClick);
        searchInput.removeEventListener('input', onSearchInput);
        sourceSelect.removeEventListener('change', onSourceChange);
    });

    container.replaceChildren(header, kpiGrid, noticeHost, subtabsBar, filterBar, panelHost);
    await loadAndRender(true);
}
