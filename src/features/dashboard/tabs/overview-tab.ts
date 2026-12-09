import { el, iconNode, formatNumber } from '../dashboard-dom';
import { buildTuDienDonutChart } from '../dashboard-charts';
import { getCachedKwicData, getCachedP0QaData } from '../dashboard-data.service';
import { formatFriendlyEntryKind, formatShortStatus } from '../dashboard-labels';
import { computeVov4Coverage, countReviewedKwicP1, isKwicJudgmentReviewed } from '../dashboard-shared';
import type {
    DashboardOverviewData,
    DashboardContext,
    DictionaryHealthFilter
} from '../dashboard-types';

function formatGeneratedDate(raw: string, isLive: boolean): string {
    if (!raw) return isLive ? 'Số liệu trực tuyến' : 'Cập nhật gần nhất';
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return isLive ? 'Số liệu trực tuyến' : 'Số liệu mới nhất';
    if (isLive) {
        return `Trực tuyến · ${parsed.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
    }
    return `Cập nhật: ${parsed.toLocaleDateString('vi-VN')}`;
}

function formatRelativeTime(raw: string): string {
    if (!raw) return '';
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return '';
    const diffMs = Date.now() - parsed.getTime();
    if (diffMs < 60_000) return 'Vừa xong';
    const diffMin = Math.floor(diffMs / 60_000);
    if (diffMin < 60) return `${diffMin} phút trước`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour} giờ trước`;
    return parsed.toLocaleDateString('vi-VN');
}

function buildHealthRow(
    label: string,
    count: number,
    total: number,
    missingLabel: string,
    filter: DictionaryHealthFilter,
    toneClass: string,
    ctx: DashboardContext
): HTMLElement {
    const safeTotal = Math.max(1, total);
    const pct = Math.min(100, Math.round((count / safeTotal) * 1000) / 10);
    const missing = Math.max(0, total - count);

    return el(
        'button',
        {
            type: 'button',
            className: 'dash-health-row',
            onClick: () =>
                ctx.jumpToTab('dictionary', (s) => {
                    s.dictSubTab = 'entries';
                    s.tuDienHealthFilter = filter;
                    s.tuDienAudioOnly = false;
                    s.tuDienStatusFilter = 'ALL';
                    s.tuDienPage = 1;
                })
        },
        [
            el('div', { className: 'dash-health-row-top' }, [
                el('span', { className: 'dash-health-label', textContent: label }),
                el('span', {
                    className: 'dash-health-stat',
                    textContent: `${pct.toFixed(1)}% (${formatNumber(count)}/${formatNumber(total)})`
                })
            ]),
            el('div', { className: 'dash-progress-track' }, [
                el('div', {
                    className: `dash-progress-fill ${toneClass}`,
                    style: { width: `${Math.max(2, pct)}%` }
                })
            ]),
            el('div', { className: 'dash-health-row-foot' }, [
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: missing > 0 ? `Còn ${formatNumber(missing)} ${missingLabel} · Nhấn để lọc` : 'Đã hoàn thiện'
                }),
                iconNode('arrow-right', 13)
            ])
        ]
    );
}

function buildHealthPanel(
    overview: DashboardOverviewData,
    tuDienTotal: number,
    audioCount: number,
    ctx: DashboardContext
): HTMLElement {
    const live = ctx.state.liveMetrics;
    const verifiedStatic =
        overview.tuDienStatus.find((b) => b.key === 'DA_XAC_THUC_DA_NGUON')?.count ?? 0;

    const rows: HTMLElement[] = [
        buildHealthRow(
            'Có giọng đọc',
            audioCount,
            tuDienTotal,
            'mục thiếu giọng đọc',
            'MISSING_AUDIO',
            'dash-progress-primary',
            ctx
        ),
        buildHealthRow(
            'Đã xác thực đa nguồn',
            live ? live.dictVerified : verifiedStatic,
            tuDienTotal,
            'mục cần rà soát',
            'PENDING_REVIEW',
            'dash-progress-secondary',
            ctx
        )
    ];

    if (live) {
        rows.splice(
            1,
            0,
            buildHealthRow(
                'Có phiên âm',
                live.dictWithPronunciation,
                tuDienTotal,
                'mục thiếu phiên âm',
                'MISSING_PRONUNCIATION',
                'dash-progress-tertiary',
                ctx
            ),
            buildHealthRow(
                'Có câu ví dụ',
                live.dictWithExample,
                tuDienTotal,
                'mục thiếu ví dụ',
                'MISSING_EXAMPLE',
                'dash-progress-primary',
                ctx
            )
        );
    }

    return el('div', { className: 'dash-panel dash-health-panel' }, [
        el('div', { className: 'dash-panel-head' }, [
            el('div', null, [
                el('h3', { className: 'dash-panel-title', textContent: 'Sức khỏe kho từ' }),
                el('p', {
                    className: 'dash-panel-sub',
                    textContent: 'Nhấn vào từng tiêu chí để lọc nhanh các mục cần bổ sung.'
                })
            ])
        ]),
        el('div', { className: 'dash-health-list' }, rows)
    ]);
}

function buildRecentActivityPanel(ctx: DashboardContext): HTMLElement {
    const liveRecent = ctx.state.liveMetrics?.recentEntries ?? [];
    const items: HTMLElement[] = [];

    if (liveRecent.length > 0) {
        for (const item of liveRecent) {
            items.push(
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'dash-activity-item',
                        onClick: () =>
                            ctx.jumpToTab('dictionary', (s) => {
                                s.dictSubTab = 'entries';
                                s.tuDienSearch = item.viet;
                                s.tuDienHealthFilter = 'ALL';
                                s.tuDienPage = 1;
                            })
                    },
                    [
                        el('div', { className: 'dash-activity-main' }, [
                            el('strong', { className: 'dash-activity-word', textContent: item.viet }),
                            el('span', { className: 'dash-activity-sep', textContent: '→' }),
                            el('span', { className: 'dash-activity-ethnic', textContent: item.ethnic })
                        ]),
                        el('div', { className: 'dash-activity-meta' }, [
                            el('span', {
                                className: 'dash-pill',
                                textContent: formatFriendlyEntryKind(item.entryKind)
                            }),
                            el('span', {
                                className: 'dash-pill dash-pill-secondary',
                                textContent: formatShortStatus(item.status)
                            }),
                            item.updatedAt
                                ? el('span', {
                                      className: 'dash-activity-time',
                                      textContent: formatRelativeTime(item.updatedAt)
                                  })
                                : null
                        ])
                    ]
                )
            );
        }
    } else if (ctx.persisted.queue.length > 0) {
        for (const qItem of ctx.persisted.queue.slice(0, 8)) {
            items.push(
                el('div', { className: 'dash-activity-item dash-activity-static' }, [
                    el('div', { className: 'dash-activity-main' }, [
                        el('strong', { className: 'dash-activity-word', textContent: qItem.rowId }),
                        el('span', { className: 'dash-activity-sep', textContent: '·' }),
                        el('span', { className: 'dash-activity-ethnic', textContent: qItem.newVal })
                    ]),
                    el('div', { className: 'dash-activity-meta' }, [
                        el('span', { className: 'dash-pill', textContent: qItem.sheetLabel }),
                        el('span', { className: 'dash-activity-time', textContent: qItem.ts })
                    ])
                ])
            );
        }
    }

    return el('div', { className: 'dash-panel dash-activity-panel' }, [
        el('div', { className: 'dash-panel-head' }, [
            el('div', null, [
                el('h3', { className: 'dash-panel-title', textContent: 'Hoạt động gần đây' }),
                el('p', {
                    className: 'dash-panel-sub',
                    textContent:
                        liveRecent.length > 0
                            ? '10 mục từ được thêm hoặc chỉnh sửa mới nhất trên hệ thống.'
                            : 'Các thay đổi mới nhất của bạn sẽ hiển thị tại đây.'
                })
            ])
        ]),
        items.length > 0
            ? el('div', { className: 'dash-activity-list' }, items)
            : el('div', {
                  className: 'dash-empty',
                  textContent: 'Chưa có cập nhật mới nào được ghi nhận.'
              })
    ]);
}

export function renderOverviewTab(
    container: HTMLElement,
    overview: DashboardOverviewData,
    ctx: DashboardContext
): void {
    container.replaceChildren();

    const live = ctx.state.liveMetrics;
    const tuDienTotal = live
        ? live.dictTotal
        : (overview.sheetCounts?.Tu_Dien ??
              overview.tuDienStatus.reduce((acc, item) => acc + item.count, 0)) +
          ctx.persisted.addedEntries.length;
    const tuDienAudio = live ? live.dictWithAudio : overview.tuDienAudio;
    const missingAudioCount = Math.max(0, tuDienTotal - tuDienAudio);
    const audioCoveragePct = tuDienTotal > 0 ? Math.round((tuDienAudio / tuDienTotal) * 1000) / 10 : 0;
    const cachedP0 = getCachedP0QaData();
    const topicCount = overview.quizTopicCount ?? new Set(cachedP0?.quiz.map((item) => item.cat)).size;
    const p0Total =
        cachedP0?.p0.length ??
        ctx.state.p0TotalCount ??
        overview.sheetCounts?.Loi_P0_Can_Sua ??
        0;
    const cachedKwic = getCachedKwicData();
    const kwicTotal =
        cachedKwic?.length ??
        overview.sheetCounts?.Tu_Don_VOV4_KWIC_Cho_Duyet ??
        overview.kwicPriority.reduce((acc, item) => acc + item.count, 0);
    const quizTotal = live?.quizTotal ?? overview.sheetCounts?.Data_Tracnghiem ?? cachedP0?.quiz.length ?? 0;
    const gameTotal = live ? live.gameTotal : (overview.sheetCounts?.Game ?? 153);
    const chatTotal = live ? live.chatTotal : (overview.sheetCounts?.Data_Chat ?? 39);
    const missingGameCount = overview.gameStatus?.missingPrompt ?? 14;

    const p0FixedCount = cachedP0
        ? cachedP0.p0.filter((item) => ctx.persisted.p0Fixed[String(item.id)] !== undefined).length
        : Math.min(p0Total, Object.keys(ctx.persisted.p0Fixed).length);
    const kwicReviewedTotal = cachedKwic
        ? cachedKwic.filter((row) => isKwicJudgmentReviewed(ctx.persisted.kwicJudgments[row.stt], row.teacherInit)).length
        : Object.values(ctx.persisted.kwicJudgments).filter((judgment) => isKwicJudgmentReviewed(judgment)).length;

    const pendingCount = ctx.state.pendingContributionsCount;
    const pendingNum = pendingCount !== null ? formatNumber(pendingCount) : '—';
    const pendingSub = pendingCount !== null
        ? 'Từ vựng & giọng đọc cộng đồng'
        : (ctx.state.isCloudMode ? 'Đăng nhập để xem hàng chờ' : 'Lưu trên máy cá nhân');

    const p1Total =
        cachedKwic?.filter((row) => row.priority === 'P1_RAT_PHO_BIEN').length ||
        overview.kwicPriority.find((b) => b.key === 'P1_RAT_PHO_BIEN')?.count ||
        387;
    const p1Done = countReviewedKwicP1(ctx.persisted.kwicJudgments, cachedKwic);
    const coverage = computeVov4Coverage(p1Done, p1Total);

    const viewHead = el('div', { className: 'dash-view-head' }, [
        el('div', null, [
            el('h2', { className: 'dash-view-title', textContent: 'Tổng quan' }),
            el('p', {
                className: 'dash-view-desc',
                textContent: 'Theo dõi đóng góp cộng đồng, kho từ điển và nội dung tương tác.'
            })
        ]),
        el('span', {
            className: 'dash-pill dash-pill-primary',
            textContent: formatGeneratedDate(live ? live.fetchedAt : overview.generatedAt, Boolean(live))
        })
    ]);

    const quickActions = el('div', { className: 'dash-quick-actions', role: 'group', 'aria-label': 'Tác vụ nhanh' }, [
        el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-record dash-btn-sm',
                onClick: () =>
                    ctx.jumpToTab('dictionary', (s) => {
                        s.dictSubTab = 'entries';
                        s.tuDienHealthFilter = 'MISSING_AUDIO';
                        s.tuDienAudioOnly = false;
                        s.tuDienStudioMode = true;
                        s.tuDienPage = 1;
                    })
            },
            [iconNode('mic', 15), el('span', { textContent: 'Thu âm nhanh (Phòng thu)' })]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-primary dash-btn-sm',
                onClick: () =>
                    ctx.jumpToTab('dictionary', (s) => {
                        s.dictSubTab = 'entries';
                        s.tuDienHealthFilter = 'ALL';
                        s.tuDienStudioMode = false;
                    })
            },
            [iconNode('plus', 15), el('span', { textContent: 'Thêm từ mới' })]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                onClick: () => ctx.jumpToTab('contributions')
            },
            [
                iconNode('inbox', 15),
                el('span', {
                    textContent:
                        pendingCount && pendingCount > 0
                            ? `Duyệt ${formatNumber(pendingCount)} đóng góp`
                            : 'Đóng góp cộng đồng'
                })
            ]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                onClick: () =>
                    ctx.jumpToTab('content', (s) => {
                        s.contentSubTab = 'quiz';
                    })
            },
            [iconNode('help-circle', 15), el('span', { textContent: 'Ôn tập & Nội dung' })]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                onClick: () => ctx.exportCsv()
            },
            [iconNode('file-spreadsheet', 15), el('span', { textContent: 'Xuất bảng tính' })]
        )
    ]);

    const kpiGrid = el('div', { className: 'dash-kpi-grid' }, [
        el(
            'button',
            {
                type: 'button',
                className: 'dash-kpi-card',
                onClick: () =>
                    ctx.jumpToTab('dictionary', (s) => {
                        s.dictSubTab = 'entries';
                        s.tuDienHealthFilter = 'ALL';
                        s.tuDienStudioMode = false;
                    })
            },
            [
                el('div', { className: 'dash-kpi-head' }, [
                    el('span', { className: 'dash-kpi-label', textContent: 'Kho từ điển' }),
                    el('span', { className: 'dash-kpi-icon dash-kpi-icon-primary' }, [iconNode('book-open', 16)])
                ]),
                el('span', { className: 'dash-kpi-num', textContent: formatNumber(tuDienTotal) }),
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: `${formatNumber(tuDienAudio)} mục có giọng đọc (${audioCoveragePct.toFixed(1).replace('.', ',')}%)`
                })
            ]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-kpi-card dash-kpi-card-accent',
                onClick: () =>
                    ctx.jumpToTab('dictionary', (s) => {
                        s.dictSubTab = 'entries';
                        s.tuDienHealthFilter = 'MISSING_AUDIO';
                        s.tuDienAudioOnly = false;
                        s.tuDienStudioMode = true;
                        s.tuDienPage = 1;
                    })
            },
            [
                el('div', { className: 'dash-kpi-head' }, [
                    el('span', { className: 'dash-kpi-label', textContent: 'Thiếu giọng đọc' }),
                    el('span', { className: 'dash-kpi-icon dash-kpi-icon-secondary' }, [iconNode('mic', 16)])
                ]),
                el('span', { className: 'dash-kpi-num', textContent: formatNumber(missingAudioCount) }),
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: missingAudioCount > 0 ? 'Mở phòng thu để đọc & lưu ngay' : 'Tất cả mục đã có giọng đọc'
                })
            ]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-kpi-card',
                onClick: () =>
                    ctx.jumpToTab('content', (s) => {
                        s.contentSubTab = missingGameCount > 0 ? 'game' : 'quiz';
                        if (missingGameCount > 0) {
                            s.gameFilter = 'P0_THIEU_CAU_HOI_GOC';
                            s.gamePage = 1;
                        }
                    })
            },
            [
                el('div', { className: 'dash-kpi-head' }, [
                    el('span', { className: 'dash-kpi-label', textContent: 'Ôn tập & Chủ đề' }),
                    el('span', { className: 'dash-kpi-icon dash-kpi-icon-tertiary' }, [iconNode('sliders', 16)])
                ]),
                el('span', { className: 'dash-kpi-num', textContent: formatNumber(quizTotal + gameTotal + chatTotal) }),
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: `${formatNumber(quizTotal)} trắc nghiệm · ${formatNumber(gameTotal)} thẻ học · ${formatNumber(topicCount)} chủ đề`
                }),
                missingGameCount > 0
                    ? el('span', {
                          className: 'dash-pill dash-pill-secondary',
                          textContent: `${formatNumber(missingGameCount)} thẻ thiếu câu hỏi`
                      })
                    : null
            ]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-kpi-card',
                onClick: () => ctx.jumpToTab('contributions')
            },
            [
                el('div', { className: 'dash-kpi-head' }, [
                    el('span', { className: 'dash-kpi-label', textContent: 'Đóng góp & Kiểm duyệt' }),
                    el('span', { className: 'dash-kpi-icon dash-kpi-icon-primary' }, [iconNode('inbox', 16)])
                ]),
                el('span', { className: 'dash-kpi-num', textContent: pendingNum }),
                el('div', { className: 'dash-progress-track' }, [
                    el('div', { className: 'dash-progress-fill', style: { width: `${coverage.fillPct}%` } })
                ]),
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: `${pendingSub} · Kiểm duyệt ${formatNumber(p0FixedCount)}/${formatNumber(p0Total)} (${formatNumber(kwicReviewedTotal)}/${formatNumber(kwicTotal)} từ VOV4)`
                })
            ]
        )
    ]);

    const donutHost = el('div');

    const renderDonut = (focusKey?: string): void => {
        const chartNode = buildTuDienDonutChart(
            overview,
            ctx.state.activeDonutKey,
            (nextKey, triggerKey) => {
                ctx.state.activeDonutKey = nextKey;
                renderDonut(triggerKey);
            },
            (statusKey) => {
                ctx.jumpToTab('dictionary', (nextState) => {
                    nextState.dictSubTab = 'entries';
                    nextState.tuDienStatusFilter = statusKey;
                    nextState.tuDienHealthFilter = 'ALL';
                    nextState.tuDienPage = 1;
                });
            }
        );
        donutHost.replaceChildren(chartNode);
        if (focusKey) {
            const buttons = donutHost.querySelectorAll<HTMLButtonElement>('.dash-legend-trigger');
            for (const btn of buttons) {
                if (btn.dataset.donutKey === focusKey) {
                    btn.focus();
                    break;
                }
            }
        }
    };

    renderDonut();

    const chartsGrid = el('div', { className: 'dash-charts-grid' }, [
        donutHost,
        buildHealthPanel(overview, tuDienTotal, tuDienAudio, ctx)
    ]);

    const recentPanel = buildRecentActivityPanel(ctx);

    container.appendChild(viewHead);
    container.appendChild(quickActions);
    container.appendChild(kpiGrid);
    container.appendChild(chartsGrid);
    container.appendChild(recentPanel);
}
