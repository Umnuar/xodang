import { el, iconNode, formatNumber } from '../dashboard-dom';
import {
    buildTuDienDonutChart,
    buildKwicBreakdownChart
} from '../dashboard-charts';
import type {
    DashboardOverviewData,
    DashboardContext
} from '../dashboard-types';

function formatGeneratedDate(raw: string): string {
    if (!raw) return 'Cập nhật gần nhất';
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return 'Số liệu mới nhất';
    return `Cập nhật: ${parsed.toLocaleDateString('vi-VN')}`;
}

export function renderOverviewTab(
    container: HTMLElement,
    overview: DashboardOverviewData,
    ctx: DashboardContext
): void {
    container.replaceChildren();

    const tuDienTotal =
        (overview.sheetCounts?.Tu_Dien ??
            overview.tuDienStatus.reduce((acc, item) => acc + item.count, 0)) +
        ctx.persisted.addedEntries.length;
    const p0Total = overview.sheetCounts?.Loi_P0_Can_Sua ?? 29;
    const kwicTotal =
        overview.sheetCounts?.Tu_Don_VOV4_KWIC_Cho_Duyet ??
        overview.kwicPriority.reduce((acc, item) => acc + item.count, 0);
    const quizTotal = overview.sheetCounts?.Data_Tracnghiem ?? 221;
    const gameTotal = overview.sheetCounts?.Game ?? 153;
    const chatTotal = overview.sheetCounts?.Data_Chat ?? 39;
    const missingGameCount = overview.gameStatus?.missingPrompt ?? 14;

    const p0FixedCount = Object.keys(ctx.persisted.p0Fixed).length;
    const kwicJudgedCount = Object.keys(ctx.persisted.kwicJudgments).length;
    const pendingNum = ctx.state.pendingContributionsCount !== null
        ? formatNumber(ctx.state.pendingContributionsCount)
        : '0';
    const pendingSub = ctx.state.pendingContributionsCount !== null
        ? 'Từ vựng & giọng đọc cộng đồng'
        : (ctx.state.isCloudMode ? 'Đăng nhập để xem hàng chờ' : 'Chế độ cục bộ');

    const p1Done = Math.min(387, kwicJudgedCount);
    const coverageRatio = Math.min(1, Math.max(0, (78.0 + (p1Done / 387) * (93.5 - 78.0)) / 100));
    const liveVov4Coverage = (78.0 + (p1Done / 387) * (93.5 - 78.0)).toFixed(1).replace('.', ',');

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
            textContent: formatGeneratedDate(overview.generatedAt)
        })
    ]);

    const kpiGrid = el('div', { className: 'dash-kpi-grid' }, [
        el(
            'button',
            {
                type: 'button',
                className: 'dash-kpi-card',
                onClick: () => ctx.jumpToTab('contributions')
            },
            [
                el('div', { className: 'dash-kpi-head' }, [
                    el('span', { className: 'dash-kpi-label', textContent: 'Đóng góp chờ duyệt' }),
                    el('span', { className: 'dash-kpi-icon dash-kpi-icon-secondary' }, [iconNode('inbox', 16)])
                ]),
                el('span', { className: 'dash-kpi-num', textContent: pendingNum }),
                el('span', { className: 'dash-kpi-meta', textContent: pendingSub })
            ]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-kpi-card',
                onClick: () =>
                    ctx.jumpToTab('dictionary', (s) => {
                        s.dictSubTab = 'entries';
                    })
            },
            [
                el('div', { className: 'dash-kpi-head' }, [
                    el('span', { className: 'dash-kpi-label', textContent: 'Từ điển' }),
                    el('span', { className: 'dash-kpi-icon dash-kpi-icon-primary' }, [iconNode('book-open', 16)])
                ]),
                el('span', { className: 'dash-kpi-num', textContent: formatNumber(tuDienTotal) }),
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: `${formatNumber(overview.tuDienAudio)} mục có phát âm`
                })
            ]
        ),
        el(
            'button',
            {
                type: 'button',
                className: 'dash-kpi-card',
                onClick: () =>
                    ctx.jumpToTab('dictionary', (s) => {
                        s.dictSubTab = 'kwic';
                    })
            },
            [
                el('div', { className: 'dash-kpi-head' }, [
                    el('span', { className: 'dash-kpi-label', textContent: 'Độ phủ VOV4' }),
                    el('span', { className: 'dash-kpi-icon dash-kpi-icon-tertiary' }, [iconNode('sparkles', 16)])
                ]),
                el('span', { className: 'dash-kpi-num', textContent: `${liveVov4Coverage}%` }),
                el('div', { className: 'dash-progress-track' }, [
                    el('div', { className: 'dash-progress-fill', style: { width: `${Math.round(coverageRatio * 100)}%` } })
                ]),
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: `${formatNumber(p0FixedCount)}/${formatNumber(p0Total)} mục lỗi · ${formatNumber(kwicJudgedCount)}/${formatNumber(kwicTotal)} từ mới`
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
                    el('span', { className: 'dash-kpi-label', textContent: 'Nội dung tương tác' }),
                    el('span', { className: 'dash-kpi-icon dash-kpi-icon-primary' }, [iconNode('sliders', 16)])
                ]),
                el('span', { className: 'dash-kpi-num', textContent: formatNumber(quizTotal + gameTotal + chatTotal) }),
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: `${formatNumber(quizTotal)} trắc nghiệm · ${formatNumber(gameTotal)} trò chơi · ${formatNumber(chatTotal)} hỏi đáp`
                }),
                missingGameCount > 0
                    ? el('span', {
                          className: 'dash-pill dash-pill-secondary',
                          textContent: `${formatNumber(missingGameCount)} thẻ thiếu câu hỏi`
                      })
                    : null
            ]
        )
    ]);

    const chartsGrid = el('div', { className: 'dash-charts-grid' }, [
        buildTuDienDonutChart(
            overview,
            ctx.state.activeDonutKey,
            (nextKey) => {
                ctx.state.activeDonutKey = nextKey;
                ctx.rerender();
            },
            (statusKey) => {
                ctx.jumpToTab('dictionary', (nextState) => {
                    nextState.dictSubTab = 'entries';
                    nextState.tuDienStatusFilter = statusKey;
                    nextState.tuDienPage = 1;
                });
            }
        ),
        buildKwicBreakdownChart(
            overview,
            (prio) => {
                ctx.jumpToTab('dictionary', (nextState) => {
                    nextState.dictSubTab = 'kwic';
                    nextState.kwicPriorityFilter = prio;
                    nextState.kwicOriginFilter = 'ALL';
                    nextState.kwicPage = 1;
                });
            },
            (origin) => {
                ctx.jumpToTab('dictionary', (nextState) => {
                    nextState.dictSubTab = 'kwic';
                    nextState.kwicOriginFilter = origin;
                    nextState.kwicPriorityFilter = 'ALL';
                    nextState.kwicPage = 1;
                });
            }
        )
    ]);

    container.appendChild(viewHead);
    container.appendChild(kpiGrid);
    container.appendChild(chartsGrid);
}
