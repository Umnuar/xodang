import { el, iconNode, formatNumber } from '../dashboard-dom';
import {
    buildTuDienDonutChart,
    buildKwicBreakdownChart
} from '../dashboard-charts';
import { getCachedKwicData, getCachedP0QaData } from '../dashboard-data.service';
import { computeVov4Coverage, countReviewedKwicP1, isKwicJudgmentReviewed } from '../dashboard-shared';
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
    const cachedP0 = getCachedP0QaData();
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
    const quizTotal = overview.sheetCounts?.Data_Tracnghiem ?? 221;
    const gameTotal = overview.sheetCounts?.Game ?? 153;
    const chatTotal = overview.sheetCounts?.Data_Chat ?? 39;
    const missingGameCount = overview.gameStatus?.missingPrompt ?? 14;

    const p0FixedCount = cachedP0
        ? cachedP0.p0.filter((item) => ctx.persisted.p0Fixed[String(item.id)] !== undefined).length
        : Math.min(p0Total, Object.keys(ctx.persisted.p0Fixed).length);
    const kwicReviewedTotal = cachedKwic
        ? cachedKwic.filter((row) => isKwicJudgmentReviewed(ctx.persisted.kwicJudgments[row.stt], row.teacherInit)).length
        : Object.values(ctx.persisted.kwicJudgments).filter((judgment) => isKwicJudgmentReviewed(judgment)).length;

    const pendingNum = ctx.state.pendingContributionsCount !== null
        ? formatNumber(ctx.state.pendingContributionsCount)
        : '—';
    const pendingSub = ctx.state.pendingContributionsCount !== null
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
                el('span', { className: 'dash-kpi-num', textContent: `${coverage.formatted}%` }),
                el('div', { className: 'dash-progress-track' }, [
                    el('div', { className: 'dash-progress-fill', style: { width: `${coverage.fillPct}%` } })
                ]),
                el('span', {
                    className: 'dash-kpi-meta',
                    textContent: `${formatNumber(p0FixedCount)}/${formatNumber(p0Total)} mục lỗi · ${formatNumber(kwicReviewedTotal)}/${formatNumber(kwicTotal)} từ mới`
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
