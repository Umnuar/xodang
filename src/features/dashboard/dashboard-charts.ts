import { el, svgEl, iconNode, formatNumber, createEmptyBox } from './dashboard-dom';
import {
    PRIORITY_LABELS,
    ORIGIN_LABELS,
    TUDIEN_STATUS_LABELS
} from './dashboard-labels';
import type {
    DashboardOverviewData,
    StatusBucket
} from './dashboard-types';

const CHART_COLOR_VARS = [
    'var(--chart-1, #1e7e48)',
    'var(--chart-2, #2c5282)',
    'var(--chart-3, #d97706)',
    'var(--chart-4, #c05621)',
    'var(--chart-5, #0284c7)',
    'var(--chart-6, #6b6661)'
];

const HEX_TO_CHART_VAR: Record<string, string> = {
    '#1e7e48': CHART_COLOR_VARS[0],
    '#2c5282': CHART_COLOR_VARS[1],
    '#d97706': CHART_COLOR_VARS[2],
    '#c05621': CHART_COLOR_VARS[3],
    '#0284c7': CHART_COLOR_VARS[4],
    '#6b6661': CHART_COLOR_VARS[5]
};

function resolveChartColor(rawColor: string | undefined, index: number): string {
    const key = (rawColor || '').trim().toLowerCase();
    if (key && HEX_TO_CHART_VAR[key]) {
        return HEX_TO_CHART_VAR[key];
    }
    return CHART_COLOR_VARS[index % CHART_COLOR_VARS.length];
}

function resolveBucketLabel(bucket: StatusBucket, labelMap: Record<string, string>, fallback: string): string {
    if (labelMap[bucket.key]) {
        return labelMap[bucket.key];
    }
    if (bucket.label && !/^[A-Z0-9_]+$/.test(bucket.label)) {
        return bucket.label;
    }
    return fallback;
}

function buildHorizontalSvgBar(ratio: number, color: string): SVGElement {
    const clamped = Math.max(0, Math.min(1, ratio));
    const rawWidth = Math.round(clamped * 240 * 10) / 10;
    const fillWidth = clamped > 0 && rawWidth < 2 ? 2 : rawWidth;
    return svgEl(
        'svg',
        {
            className: 'dash-bar-svg',
            viewBox: '0 0 240 8',
            preserveAspectRatio: 'none',
            'aria-hidden': 'true'
        },
        [
            svgEl('rect', {
                x: 0,
                y: 0,
                width: 240,
                height: 8,
                rx: 4,
                fill: 'var(--border-subtle)'
            }),
            svgEl('rect', {
                x: 0,
                y: 0,
                width: fillWidth,
                height: 8,
                rx: 4,
                fill: color
            })
        ]
    );
}

export function buildTuDienDonutChart(
    overview: DashboardOverviewData,
    activeKey: string | null,
    onSelectSlice: (key: string | null, focusKey?: string) => void,
    onJumpToStatus: (statusKey: string) => void
): HTMLElement {
    const buckets = overview.tuDienStatus;
    const total = buckets.reduce((acc, b) => acc + b.count, 0);
    const activeBucket = activeKey ? buckets.find((b) => b.key === activeKey) || null : null;

    const headerActions = activeBucket
        ? el('div', { className: 'dash-toolbar' }, [
              el(
                  'button',
                  {
                      type: 'button',
                      className: 'dash-btn dash-btn-sm dash-btn-primary',
                      onClick: () => onJumpToStatus(activeBucket.key)
                  },
                  ['Xem mục đã chọn', iconNode('arrow-right', 13)]
              ),
              el('button', {
                  type: 'button',
                  className: 'dash-btn dash-btn-sm',
                  textContent: 'Bỏ lọc',
                  onClick: () => onSelectSlice(null, activeBucket.key)
              })
          ])
        : null;

    const head = el('div', { className: 'dash-panel-head' }, [
        el('div', null, [
            el('h3', { className: 'dash-panel-title', textContent: 'Cơ cấu kiểm chứng Từ điển chính' }),
            el('p', {
                className: 'dash-panel-sub',
                textContent: 'Chọn nhóm trạng thái để đối chiếu tỷ lệ, hoặc mở thẳng danh sách theo trạng thái duyệt'
            })
        ]),
        headerActions
    ]);

    if (!buckets.length || total <= 0) {
        return el('section', { className: 'dash-panel' }, [
            head,
            createEmptyBox('Chưa có số liệu Từ điển', 'Không tìm thấy phân bổ trạng thái kiểm chứng.')
        ]);
    }

    const radius = 72;
    const circumference = 2 * Math.PI * radius;
    const svg = svgEl('svg', {
        className: 'dash-donut-svg',
        viewBox: '0 0 200 200',
        role: 'img',
        'aria-label': 'Biểu đồ cơ cấu kiểm chứng Từ điển chính'
    });

    svg.appendChild(
        svgEl('circle', {
            cx: 100,
            cy: 100,
            r: radius,
            fill: 'none',
            stroke: 'var(--border-subtle)',
            'stroke-width': 24
        })
    );

    const visibleBuckets = buckets.filter((b) => b.count > 0);
    let accumulatedDeg = -90;
    visibleBuckets.forEach((bucket, idx) => {
        const ratio = bucket.count / total;
        const sliceDeg = ratio * 360;
        const arcLen = Math.max(2, ratio * circumference - (visibleBuckets.length > 1 ? 1.5 : 0));
        const isSelected = activeKey === bucket.key;
        const isDimmed = activeKey !== null && !isSelected;
        const strokeColor = resolveChartColor(bucket.color, idx);

        const slice = svgEl('circle', {
            className: 'dash-donut-slice',
            cx: 100,
            cy: 100,
            r: radius,
            fill: 'none',
            stroke: strokeColor,
            'stroke-width': isSelected ? 29 : 24,
            'stroke-dasharray': `${arcLen} ${circumference}`,
            transform: `rotate(${accumulatedDeg} 100 100)`,
            opacity: isDimmed ? 0.32 : 1,
            'aria-hidden': 'true',
            onClick: () => onSelectSlice(isSelected ? null : bucket.key, bucket.key)
        });
        svg.appendChild(slice);
        accumulatedDeg += sliceDeg;
    });

    const centerMain = activeBucket ? formatNumber(activeBucket.count) : formatNumber(total);
    const centerSub = activeBucket
        ? `${((activeBucket.count / total) * 100).toFixed(1)}% đang chọn`
        : 'tổng mục từ';

    svg.appendChild(
        svgEl('text', {
            x: 100,
            y: 96,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            className: 'dash-donut-center-num',
            textContent: centerMain
        })
    );
    svg.appendChild(
        svgEl('text', {
            x: 100,
            y: 118,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            className: 'dash-donut-center-sub',
            textContent: centerSub
        })
    );

    const legendList = el('div', { className: 'dash-legend-list' });
    buckets.forEach((bucket, idx) => {
        const isSelected = activeKey === bucket.key;
        const label = resolveBucketLabel(bucket, TUDIEN_STATUS_LABELS, 'Trạng thái từ điển');
        const pct = ((bucket.count / total) * 100).toFixed(1);
        const swatchColor = resolveChartColor(bucket.color, idx);

        const row = el(
            'div',
            {
                className: isSelected ? 'dash-legend-row active' : 'dash-legend-row'
            },
            [
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'dash-legend-trigger',
                        'data-donut-key': bucket.key,
                        'aria-pressed': isSelected ? 'true' : 'false',
                        onClick: () => onSelectSlice(isSelected ? null : bucket.key, bucket.key)
                    },
                    [
                        el('span', { className: 'dash-legend-label' }, [
                            el('span', {
                                className: 'dash-legend-swatch',
                                style: { backgroundColor: swatchColor }
                            }),
                            el('span', { textContent: label })
                        ]),
                        el('span', {
                            className: 'dash-legend-value',
                            textContent: `${formatNumber(bucket.count)} (${pct}%)`
                        })
                    ]
                ),
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'dash-icon-btn dash-icon-btn-sm',
                        title: `Mở danh sách: ${label}`,
                        'aria-label': `Mở danh sách ${label}`,
                        onClick: () => onJumpToStatus(bucket.key)
                    },
                    [iconNode('arrow-right', 14)]
                )
            ]
        );
        legendList.appendChild(row);
    });

    return el('section', { className: 'dash-panel' }, [
        head,
        el('div', { className: 'dash-donut-wrap' }, [svg, legendList])
    ]);
}

export function buildKwicBreakdownChart(
    overview: DashboardOverviewData,
    onJumpPriority: (prio: string) => void,
    onJumpOrigin: (origin: string) => void
): HTMLElement {
    const priorities = overview.kwicPriority;
    const origins = overview.kwicOrigin;
    const totalPrio = Math.max(
        1,
        priorities.reduce((acc, b) => acc + b.count, 0)
    );
    const totalOrigin = Math.max(
        1,
        origins.reduce((acc, b) => acc + b.count, 0)
    );

    const head = el('div', { className: 'dash-panel-head' }, [
        el('div', null, [
            el('h3', { className: 'dash-panel-title', textContent: 'Phân bố từ mới chờ đặt nghĩa' }),
            el('p', {
                className: 'dash-panel-sub',
                textContent: 'Nhấn mức độ phổ biến hoặc nguồn xuất hiện để mở bàn đặt nghĩa đã lọc sẵn'
            })
        ])
    ]);

    if (!priorities.length && !origins.length) {
        return el('section', { className: 'dash-panel' }, [
            head,
            createEmptyBox('Chưa có số liệu từ mới', 'Danh sách từ mới chờ duyệt hiện chưa có thống kê.')
        ]);
    }

    const prioList = el('div', { className: 'dash-bar-list' });
    priorities.forEach((bucket, idx) => {
        const label = resolveBucketLabel(bucket, PRIORITY_LABELS, 'Mức ưu tiên');
        const ratio = bucket.count / totalPrio;
        const pct = Math.round(ratio * 1000) / 10;

        prioList.appendChild(
            el(
                'button',
                {
                    type: 'button',
                    className: 'dash-bar-row',
                    onClick: () => onJumpPriority(bucket.key)
                },
                [
                    el('div', { className: 'dash-bar-head' }, [
                        el('span', { className: 'dash-bar-label', textContent: label }),
                        el('span', {
                            className: 'dash-bar-meta',
                            textContent: `${formatNumber(bucket.count)} từ (${pct}%)`
                        })
                    ]),
                    buildHorizontalSvgBar(ratio, resolveChartColor(bucket.color, idx))
                ]
            )
        );
    });

    const originList = el('div', { className: 'dash-bar-list' });
    origins.forEach((bucket, idx) => {
        const label = resolveBucketLabel(bucket, ORIGIN_LABELS, 'Nguồn phát hiện');
        const ratio = bucket.count / totalOrigin;
        const pct = Math.round(ratio * 1000) / 10;

        originList.appendChild(
            el(
                'button',
                {
                    type: 'button',
                    className: 'dash-bar-row',
                    onClick: () => onJumpOrigin(bucket.key)
                },
                [
                    el('div', { className: 'dash-bar-head' }, [
                        el('span', { className: 'dash-bar-label', textContent: label }),
                        el('span', {
                            className: 'dash-bar-meta',
                            textContent: `${formatNumber(bucket.count)} từ (${pct}%)`
                        })
                    ]),
                    buildHorizontalSvgBar(ratio, resolveChartColor(bucket.color, idx))
                ]
            )
        );
    });

    const body = el('div', { className: 'dash-chart-stack' }, [
        el('div', null, [
            el('h4', { className: 'dash-chart-group-title', textContent: 'Theo mức độ hay gặp' }),
            prioList
        ]),
        el('div', null, [
            el('h4', { className: 'dash-chart-group-title', textContent: 'Theo nguồn gốc phát hiện' }),
            originList
        ])
    ]);

    return el('section', { className: 'dash-panel' }, [head, body]);
}
