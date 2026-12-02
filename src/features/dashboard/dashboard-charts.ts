import { el, svgEl, iconNode, formatNumber, createEmptyBox } from './dashboard-dom';
import {
    PRIORITY_LABELS,
    ORIGIN_LABELS,
    TUDIEN_STATUS_LABELS,
    VOV_CATEGORY_LABELS,
    formatFriendlyVovCat
} from './dashboard-labels';
import type {
    DashboardOverviewData,
    StatusBucket,
    DerivativePrefixMetric
} from './dashboard-types';

const FALLBACK_PREFIXES: DerivativePrefixMetric[] = [
    { prefix: 'pơ-', role: 'Động từ khiến động', hits: 1420 },
    { prefix: 'tơ-', role: 'Tương hỗ / danh từ hóa', hits: 1180 },
    { prefix: 'mơ-', role: 'Trạng thái / tính chất', hits: 790 },
    { prefix: 'rơ-', role: 'Danh từ / hiện tượng', hits: 510 },
    { prefix: 'kơ-', role: 'Cấu tạo danh từ gốc', hits: 430 },
    { prefix: 'hơ-', role: 'Hành động lặp / mở rộng', hits: 280 }
];

const DIALECT_SUBGROUP_LABELS: Record<string, string> = {
    TODRA: 'Tơ Đrá',
    CADONG: 'Ca Dong',
    MONAM: 'Mơ Nâm',
    XOTENG: 'Xơ Teng',
    HALANG: 'Hà Lăng',
    SEDANG: 'Xơ Đăng chuẩn'
};

function resolveBucketLabel(bucket: StatusBucket, labelMap: Record<string, string>, fallback: string): string {
    if (labelMap[bucket.key]) {
        return labelMap[bucket.key];
    }
    if (bucket.label && !/^[A-Z0-9_]+$/.test(bucket.label)) {
        return bucket.label;
    }
    return fallback;
}

function resolveDialectLabel(code: string): string {
    const key = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return DIALECT_SUBGROUP_LABELS[key] || code;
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
    onSelectSlice: (key: string | null) => void,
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
                  onClick: () => onSelectSlice(null)
              })
          ])
        : null;

    const head = el('div', { className: 'dash-panel-head' }, [
        el('div', null, [
            el('h3', { className: 'dash-panel-title', textContent: 'Cơ cấu kiểm chứng Từ điển chính' }),
            el('p', {
                className: 'dash-panel-sub',
                textContent: 'Nhấn lát cắt để đối chiếu tỷ lệ, hoặc mở thẳng danh sách theo trạng thái duyệt'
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
    for (const bucket of visibleBuckets) {
        const ratio = bucket.count / total;
        const sliceDeg = ratio * 360;
        const arcLen = Math.max(2, ratio * circumference - (visibleBuckets.length > 1 ? 1.5 : 0));
        const isSelected = activeKey === bucket.key;
        const isDimmed = activeKey !== null && !isSelected;
        const label = resolveBucketLabel(bucket, TUDIEN_STATUS_LABELS, 'Trạng thái từ điển');

        const toggleSlice = (): void => {
            onSelectSlice(isSelected ? null : bucket.key);
        };

        const slice = svgEl('circle', {
            className: 'dash-donut-slice',
            cx: 100,
            cy: 100,
            r: radius,
            fill: 'none',
            stroke: bucket.color || 'var(--color-primary)',
            'stroke-width': isSelected ? 29 : 24,
            'stroke-dasharray': `${arcLen} ${circumference}`,
            transform: `rotate(${accumulatedDeg} 100 100)`,
            opacity: isDimmed ? 0.32 : 1,
            role: 'button',
            tabIndex: 0,
            'aria-label': `${label}: ${formatNumber(bucket.count)} mục`,
            onClick: toggleSlice,
            onKeydown: (evt: KeyboardEvent) => {
                if (evt.key === 'Enter' || evt.key === ' ') {
                    evt.preventDefault();
                    toggleSlice();
                }
            }
        });
        svg.appendChild(slice);
        accumulatedDeg += sliceDeg;
    }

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
    for (const bucket of buckets) {
        const isSelected = activeKey === bucket.key;
        const label = resolveBucketLabel(bucket, TUDIEN_STATUS_LABELS, 'Trạng thái từ điển');
        const pct = ((bucket.count / total) * 100).toFixed(1);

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
                        'aria-pressed': isSelected ? 'true' : 'false',
                        onClick: () => onSelectSlice(isSelected ? null : bucket.key)
                    },
                    [
                        el('span', { className: 'dash-legend-label' }, [
                            el('span', {
                                className: 'dash-legend-swatch',
                                style: { backgroundColor: bucket.color || 'var(--color-primary)' }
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
    }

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
    for (const bucket of priorities) {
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
                    buildHorizontalSvgBar(ratio, bucket.color || 'var(--color-primary)')
                ]
            )
        );
    }

    const originList = el('div', { className: 'dash-bar-list' });
    for (const bucket of origins) {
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
                    buildHorizontalSvgBar(ratio, bucket.color || 'var(--color-tertiary)')
                ]
            )
        );
    }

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

export function buildVovCategoriesChart(
    overview: DashboardOverviewData,
    onJumpCategory: (slug: string) => void
): HTMLElement {
    const categories = [...overview.vovCategories].sort((a, b) => b.sentences - a.sentences);
    const maxSentences = Math.max(1, ...categories.map((c) => c.sentences));

    const head = el('div', { className: 'dash-panel-head' }, [
        el('div', null, [
            el('h3', { className: 'dash-panel-title', textContent: 'Kho câu ví dụ báo VOV4 theo chuyên mục' }),
            el('p', {
                className: 'dash-panel-sub',
                textContent: 'Nhấn vào từng chuyên mục để đọc các câu tiếng Xơ Đăng thu thập từ phát thanh'
            })
        ])
    ]);

    if (!categories.length) {
        return el('section', { className: 'dash-panel' }, [
            head,
            createEmptyBox('Chưa có chuyên mục báo VOV4', 'Không có dữ liệu phân bố câu báo theo chuyên mục.')
        ]);
    }

    const list = el('div', { className: 'dash-bar-list' });
    for (const cat of categories) {
        const title =
            VOV_CATEGORY_LABELS[cat.slug] ||
            (cat.label && !/^[A-Z0-9_]+$/.test(cat.label) ? cat.label : formatFriendlyVovCat(cat.slug));
        const ratio = cat.sentences / maxSentences;

        list.appendChild(
            el(
                'button',
                {
                    type: 'button',
                    className: 'dash-bar-row',
                    onClick: () => onJumpCategory(cat.slug)
                },
                [
                    el('div', { className: 'dash-bar-head' }, [
                        el('span', { className: 'dash-bar-label', textContent: title }),
                        el('span', {
                            className: 'dash-bar-meta',
                            textContent: `${formatNumber(cat.sentences)} câu · ${formatNumber(cat.articles)} bài`
                        })
                    ]),
                    buildHorizontalSvgBar(ratio, 'var(--color-tertiary)')
                ]
            )
        );
    }

    return el('section', { className: 'dash-panel' }, [head, list]);
}

export function buildGrammarPrefixChart(overview?: DashboardOverviewData): HTMLElement {
    const prefixes = overview?.derivativePrefixes?.length
        ? overview.derivativePrefixes
        : FALLBACK_PREFIXES;
    const maxHits = Math.max(1, ...prefixes.map((p) => p.hits));

    const head = el('div', { className: 'dash-panel-head' }, [
        el('div', null, [
            el('h3', { className: 'dash-panel-title', textContent: 'Tiền tố cấu tạo từ tiếng Xơ Đăng' }),
            el('p', {
                className: 'dash-panel-sub',
                textContent: 'Tần suất bắt gặp các tiền tố phái sinh khi rà soát ngữ pháp và biến thể chữ viết'
            })
        ])
    ]);

    const barList = el('div', { className: 'dash-bar-list' });
    for (const item of prefixes) {
        const ratio = item.hits / maxHits;
        barList.appendChild(
            el('div', { className: 'dash-bar-row dash-bar-row-static' }, [
                el('div', { className: 'dash-bar-head' }, [
                    el('span', {
                        className: 'dash-bar-label',
                        textContent: item.role ? `${item.prefix} (${item.role})` : item.prefix
                    }),
                    el('span', {
                        className: 'dash-bar-meta',
                        textContent: `${formatNumber(item.hits)} lượt`
                    })
                ]),
                buildHorizontalSvgBar(ratio, 'var(--color-secondary)')
            ])
        );
    }

    const children: HTMLElement[] = [head, barList];

    if (overview?.dialectSubgroups?.length) {
        const chips = el('div', { className: 'dash-chip-row' });
        for (const sub of overview.dialectSubgroups) {
            chips.appendChild(
                el('span', {
                    className: 'dash-pill dash-pill-tertiary',
                    textContent: `${resolveDialectLabel(sub.code)}: ${formatNumber(sub.total)}`
                })
            );
        }
        children.push(
            el('div', null, [
                el('h4', { className: 'dash-chart-group-title', textContent: 'Phân bố phương ngữ vùng miền' }),
                chips
            ])
        );
    }

    return el('section', { className: 'dash-panel' }, children);
}
