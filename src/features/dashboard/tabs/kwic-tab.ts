import {
    createSupabaseDictionaryEntry,
    fetchSupabaseKwicDecisions,
    isAdminAuthenticated,
    isSupabaseConfigured,
    upsertSupabaseKwicDecision
} from '@/services/supabase.service';
import type { DashboardContext, KwicRow } from '../dashboard-types';
import {
    KWIC_DECISION_LABELS,
    ORIGIN_LABELS,
    PRIORITY_LABELS
} from '../dashboard-labels';
import {
    loadKwicData,
    normalizeOrthography,
    paginateList
} from '../dashboard-data.service';
import {
    createEmptyBox,
    createLoadingBox,
    createPaginationBar,
    debounce,
    el,
    formatNumber,
    iconNode,
    renderHighlightedText,
    safeExternalLink
} from '../dashboard-dom';
import {
    createDiacriticKeypad,
    humanizeTrace,
    renderOrthoBanner
} from '../dashboard-shared';

const PAGE_SIZE = 30;
const BASE_VOV4_COVERAGE = 78.0;
const TARGET_VOV4_COVERAGE = 93.5;

interface KwicShortcutHandle {
    save: () => void;
    move: (delta: number) => void;
}

const activeKeyListeners = new WeakMap<HTMLElement, (e: KeyboardEvent) => void>();

function isKwicReviewed(row: KwicRow, ctx: DashboardContext): boolean {
    const saved = ctx.persisted.kwicJudgments[row.stt];
    if (saved) {
        return saved.vi.trim().length > 0 || saved.status === 'BO_QUA_TU_LOI';
    }
    return row.teacherInit.trim().length > 0;
}

function getPriorityPillClass(priority: string): string {
    if (priority === 'P1_RAT_PHO_BIEN') return 'dash-pill dash-pill-danger';
    if (priority === 'P2_PHO_BIEN') return 'dash-pill dash-pill-secondary';
    return 'dash-pill dash-pill-tertiary';
}

function createErrorPanel(onRetry: () => void): HTMLElement {
    const retryBtn = el('button', { className: 'dash-btn dash-btn-primary', type: 'button' }, [
        iconNode('refresh-cw', 15),
        el('span', { textContent: 'Thử tải lại' })
    ]);
    retryBtn.addEventListener('click', onRetry);

    return el('div', { className: 'dash-panel' }, [
        el('div', { className: 'dash-warn-banner' }, [
            iconNode('alert-triangle', 16),
            el('span', { textContent: 'Không thể tải danh sách từ mới báo VOV4 lúc này.' })
        ]),
        el('p', {
            className: 'dash-panel-sub',
            textContent: 'Vui lòng kiểm tra kết nối mạng rồi nhấn thử tải lại.'
        }),
        retryBtn
    ]);
}

export async function renderKwicSection(container: HTMLElement, ctx: DashboardContext): Promise<void> {
    container.replaceChildren(createLoadingBox('Đang tải danh sách từ mới trên báo VOV4...'));

    let rows: KwicRow[];
    try {
        rows = await loadKwicData();
        if (isSupabaseConfigured() && isAdminAuthenticated()) {
            const remoteDecisions = await fetchSupabaseKwicDecisions().catch(() => []);
            for (const dec of remoteDecisions) {
                ctx.persisted.kwicJudgments[dec.stt] = {
                    vi: dec.viet_meaning || '',
                    status: dec.decision || 'GIU_NGUYEN_CHUA_CHOT',
                    note: dec.note || ''
                };
            }
        }
    } catch {
        if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'kwic' || !container.isConnected) {
            return;
        }
        container.replaceChildren(createErrorPanel(() => {
            void renderKwicSection(container, ctx);
        }));
        return;
    }

    if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'kwic' || !container.isConnected) {
        return;
    }

    const p1Rows = rows.filter((r) => r.priority === 'P1_RAT_PHO_BIEN');
    const p1Total = p1Rows.length || 387;

    const searchInput = el('input', {
        className: 'dash-input',
        type: 'search',
        placeholder: 'Tìm từ Xơ Đăng, gợi ý nghĩa hoặc câu ví dụ...'
    });
    searchInput.value = ctx.state.kwicSearch;

    const prioritySelect = el('select', { className: 'dash-select', 'aria-label': 'Mức độ hay gặp' });
    const prioOptions: Array<[string, string]> = [
        ['ALL', 'Tất cả mức độ'],
        ...Object.entries(PRIORITY_LABELS)
    ];
    for (const [val, label] of prioOptions) {
        const opt = el('option', { textContent: label });
        opt.value = val;
        opt.selected = (ctx.state.kwicPriorityFilter || 'ALL') === val;
        prioritySelect.appendChild(opt);
    }

    const originSelect = el('select', { className: 'dash-select', 'aria-label': 'Nguồn gốc phát hiện' });
    const originOptions: Array<[string, string]> = [
        ['ALL', 'Tất cả nguồn gốc'],
        ...Object.entries(ORIGIN_LABELS)
    ];
    for (const [val, label] of originOptions) {
        const opt = el('option', { textContent: label });
        opt.value = val;
        opt.selected = (ctx.state.kwicOriginFilter || 'ALL') === val;
        originSelect.appendChild(opt);
    }

    const statusSelect = el('select', { className: 'dash-select', 'aria-label': 'Tiến độ đặt nghĩa' });
    const statusOptions: Array<['ALL' | 'UNREVIEWED' | 'REVIEWED', string]> = [
        ['ALL', 'Mọi tiến độ'],
        ['UNREVIEWED', 'Chưa đặt nghĩa'],
        ['REVIEWED', 'Đã đặt nghĩa']
    ];
    for (const [val, label] of statusOptions) {
        const opt = el('option', { textContent: label });
        opt.value = val;
        opt.selected = ctx.state.kwicStatusFilter === val;
        statusSelect.appendChild(opt);
    }

    const coverageBannerHost = el('div');
    const splitHost = el('div');
    let currentShortcut: KwicShortcutHandle | null = null;
    let focusNextMeaning = false;

    const getFiltered = (): KwicRow[] => {
        const q = normalizeOrthography(ctx.state.kwicSearch.trim().toLowerCase());
        const prio = ctx.state.kwicPriorityFilter || 'ALL';
        const origin = ctx.state.kwicOriginFilter || 'ALL';
        const statusFilter = ctx.state.kwicStatusFilter || 'ALL';

        return rows.filter((row) => {
            if (prio !== 'ALL' && row.priority !== prio) return false;
            if (origin !== 'ALL' && row.origin !== origin) return false;
            const reviewed = isKwicReviewed(row, ctx);
            if (statusFilter === 'UNREVIEWED' && reviewed) return false;
            if (statusFilter === 'REVIEWED' && !reviewed) return false;
            if (!q) return true;
            const saved = ctx.persisted.kwicJudgments[row.stt];
            const haystack = normalizeOrthography(
                `${row.word} ${row.autoVi} ${saved?.vi || ''} ${row.c1} ${row.c2} ${row.c3}`.toLowerCase()
            );
            return haystack.includes(q);
        });
    };

    const renderCoverageBanner = (): void => {
        const p1Done = p1Rows.filter((r) => isKwicReviewed(r, ctx)).length;
        const ratio = p1Total > 0 ? p1Done / p1Total : 0;
        const liveCoverage = (BASE_VOV4_COVERAGE + ratio * (TARGET_VOV4_COVERAGE - BASE_VOV4_COVERAGE)).toFixed(1).replace('.', ',');
        const fillPct = Math.round((BASE_VOV4_COVERAGE + ratio * (TARGET_VOV4_COVERAGE - BASE_VOV4_COVERAGE)) * 10) / 10;

        coverageBannerHost.replaceChildren(
            el('div', { className: 'dash-coverage-bar' }, [
                el('div', { className: 'dash-chip-row' }, [
                    iconNode('sparkles', 15),
                    el('span', {
                        className: 'dash-td-strong',
                        textContent: `Độ phủ từ vựng báo VOV4: ${liveCoverage}%`
                    }),
                    el('span', {
                        className: 'dash-cell-meta',
                        textContent: `(${formatNumber(p1Done)}/${formatNumber(p1Total)} từ trọng tâm · mục tiêu ${String(TARGET_VOV4_COVERAGE).replace('.', ',')}%)`
                    })
                ]),
                el('div', { className: 'dash-progress-track dash-coverage-track' }, [
                    el('div', { className: 'dash-progress-fill', style: { width: `${Math.min(100, fillPct)}%` } })
                ])
            ])
        );
    };

    const renderWorkspace = (): void => {
        renderCoverageBanner();
        const filtered = getFiltered();

        if (filtered.length === 0) {
            currentShortcut = null;
            splitHost.replaceChildren(
                createEmptyBox('Không tìm thấy từ mới phù hợp', 'Thử chọn mức độ khác hoặc xóa bớt từ khóa tìm kiếm.')
            );
            return;
        }

        const paged = paginateList(filtered, ctx.state.kwicPage, PAGE_SIZE);
        ctx.state.kwicPage = paged.page;

        let selected = filtered.find((row) => row.stt === ctx.state.kwicSelectedStt) || null;
        if (!selected || !paged.items.some((item) => item.stt === selected?.stt)) {
            selected = paged.items[0];
            ctx.state.kwicSelectedStt = selected.stt;
        }

        const listEl = el('div', { className: 'dash-kwic-list' });
        for (const item of paged.items) {
            const isActive = item.stt === selected.stt;
            const reviewed = isKwicReviewed(item, ctx);
            const saved = ctx.persisted.kwicJudgments[item.stt];
            const displayMeaning = saved?.vi || item.autoVi;

            const cardBtn = el(
                'button',
                {
                    type: 'button',
                    className: isActive ? 'dash-kwic-item active' : 'dash-kwic-item'
                },
                [
                    el('div', { className: 'dash-kwic-word-line' }, [
                        el('span', { className: 'dash-kwic-word', textContent: item.word }),
                        el('span', {
                            className: getPriorityPillClass(item.priority),
                            textContent: `${formatNumber(item.freq)} lượt`
                        })
                    ]),
                    el('div', { className: 'dash-chip-row' }, [
                        el('span', {
                            className: reviewed ? 'dash-pill dash-pill-primary' : 'dash-pill',
                            textContent: reviewed ? 'Đã đặt nghĩa' : 'Chờ đặt nghĩa'
                        }),
                        displayMeaning
                            ? el('span', { className: 'dash-cell-meta dash-clamp-1', textContent: displayMeaning })
                            : null
                    ])
                ]
            );
            cardBtn.addEventListener('click', () => {
                ctx.state.kwicSelectedStt = item.stt;
                renderWorkspace();
            });
            listEl.appendChild(cardBtn);
        }

        const queuePane = el('aside', { className: 'dash-kwic-queue' }, [
            el('div', { className: 'dash-kwic-queue-head' }, [
                el('strong', { textContent: `Danh sách (${formatNumber(filtered.length)} từ)` }),
                el('span', { className: 'dash-cell-meta', textContent: `Trang ${paged.page}/${paged.totalPages}` })
            ]),
            listEl,
            createPaginationBar(
                paged.page,
                paged.totalPages,
                paged.totalItems,
                paged.pageSize,
                (nextPage) => {
                    ctx.state.kwicPage = nextPage;
                    const nextPageItems = paginateList(filtered, nextPage, PAGE_SIZE).items;
                    if (nextPageItems[0]) {
                        ctx.state.kwicSelectedStt = nextPageItems[0].stt;
                    }
                    renderWorkspace();
                }
            )
        ]);

        const savedRecord = ctx.persisted.kwicJudgments[selected.stt];
        const initialVi = savedRecord?.vi ?? selected.teacherInit ?? selected.autoVi ?? '';
        const initialDecision = savedRecord?.status || 'CHOT_THEM_TU_DIEN';
        const initialNote = savedRecord?.note ?? humanizeTrace(selected.autoNote);

        const deskHead = el('div', { className: 'dash-panel-head' }, [
            el('div', null, [
                el('div', { className: 'dash-chip-row', style: { marginBottom: '0.4rem' } }, [
                    el('span', {
                        className: getPriorityPillClass(selected.priority),
                        textContent: PRIORITY_LABELS[selected.priority] || 'Từ mới'
                    }),
                    el('span', {
                        className: 'dash-pill dash-pill-tertiary',
                        textContent: ORIGIN_LABELS[selected.origin] || 'Báo VOV4'
                    })
                ]),
                el('h3', { className: 'dash-kwic-hero-word', textContent: selected.word }),
                el('p', {
                    className: 'dash-panel-sub',
                    textContent: `Xuất hiện ${formatNumber(selected.freq)} lần trên ${formatNumber(selected.articles)} bài viết · Gợi ý loại từ: ${selected.posGuess || 'Đang xác định'}`
                })
            ]),
            safeExternalLink(selected.url, 'Mở bài báo gốc', 'dash-btn dash-btn-secondary dash-btn-sm')
        ]);

        const deskChildren: HTMLElement[] = [deskHead];

        const contextCards: HTMLElement[] = [];
        for (const sentence of [selected.c1, selected.c2, selected.c3]) {
            if (!sentence || !sentence.trim()) continue;
            const sentenceBox = el('div', { className: 'dash-kwic-sentence' });
            renderHighlightedText(sentenceBox, sentence, selected.word);
            contextCards.push(sentenceBox);
        }
        if (contextCards.length > 0) {
            deskChildren.push(
                el('div', { className: 'dash-panel' }, [
                    el('h4', { className: 'dash-panel-title', textContent: 'Câu ví dụ thực tế từ báo chí' }),
                    el('div', { className: 'dash-stack-sm' }, contextCards)
                ])
            );
        }

        const refs = selected.refs.map((r) => humanizeTrace(r)).filter(Boolean);
        if (selected.collocations.length > 0 || refs.length > 0) {
            const clueBlocks: HTMLElement[] = [];
            if (selected.collocations.length > 0) {
                clueBlocks.push(
                    el('div', { className: 'dash-stack-xs' }, [
                        el('div', { className: 'dash-field-label', textContent: 'Cụm từ hay đi kèm' }),
                        el(
                            'div',
                            { className: 'dash-chip-row' },
                            selected.collocations.map((col) =>
                                el('span', { className: 'dash-pill dash-pill-secondary', textContent: col })
                            )
                        )
                    ])
                );
            }
            if (refs.length > 0) {
                clueBlocks.push(
                    el('div', { className: 'dash-stack-xs' }, [
                        el('div', { className: 'dash-field-label', textContent: 'Đối chiếu từ điển hiện có' }),
                        ...refs.map((r) => el('div', { className: 'dash-panel-sub', textContent: r }))
                    ])
                );
            }
            deskChildren.push(el('div', { className: 'dash-panel' }, clueBlocks));
        }

        const meaningInput = el('input', {
            className: 'dash-input dash-input-full',
            type: 'text',
            placeholder: 'Nhập nghĩa tiếng Việt ngắn gọn...'
        });
        meaningInput.value = initialVi;

        const decisionSelect = el('select', { className: 'dash-select dash-input-full' });
        for (const [dKey, dLabel] of Object.entries(KWIC_DECISION_LABELS)) {
            const opt = el('option', { textContent: dLabel });
            opt.value = dKey;
            opt.selected = dKey === initialDecision;
            decisionSelect.appendChild(opt);
        }

        const noteInput = el('input', {
            className: 'dash-input dash-input-full',
            type: 'text',
            placeholder: 'Ghi chú ngữ cảnh (không bắt buộc)...'
        });
        noteInput.value = initialNote;

        const orthoBannerHost = el('div');
        const refreshOrtho = (): void => {
            renderOrthoBanner(orthoBannerHost, meaningInput.value);
        };
        refreshOrtho();
        meaningInput.addEventListener('input', refreshOrtho);

        const selectedIndex = filtered.findIndex((r) => r.stt === selected.stt);

        const moveSelection = (delta: number): void => {
            if (filtered.length === 0) return;
            const nextIdx = Math.max(0, Math.min(filtered.length - 1, selectedIndex + delta));
            const nextItem = filtered[nextIdx];
            ctx.state.kwicSelectedStt = nextItem.stt;
            ctx.state.kwicPage = Math.floor(nextIdx / PAGE_SIZE) + 1;
            renderWorkspace();
        };

        const saveAndNext = async (): Promise<void> => {
            const viText = normalizeOrthography(meaningInput.value).trim();
            const statusVal = decisionSelect.value;
            const noteText = normalizeOrthography(noteInput.value).trim();

            if (!viText && statusVal !== 'BO_QUA_TU_LOI') {
                ctx.notify('Vui lòng nhập nghĩa tiếng Việt trước khi lưu hoặc chọn Bỏ qua.', 'warning');
                meaningInput.focus();
                return;
            }

            const decisionLabel = KWIC_DECISION_LABELS[statusVal] || statusVal;
            const newSummary = viText ? `${viText} (${decisionLabel})` : decisionLabel;
            const oldSummary = selected.teacherInit || '(chưa đặt nghĩa)';

            if (!ctx.stageEdit(
                'Tu_Don_VOV4_KWIC_Cho_Duyet',
                selected.word,
                'Nghia_Viet_Chot',
                oldSummary,
                newSummary,
                noteText
            )) {
                return;
            }

            if (isSupabaseConfigured() && isAdminAuthenticated()) {
                try {
                    await upsertSupabaseKwicDecision({
                        stt: selected.stt,
                        word: selected.word,
                        priority: selected.priority,
                        viet_meaning: viText,
                        decision: statusVal,
                        note: noteText
                    });
                    if (statusVal === 'CHOT_THEM_TU_DIEN' && viText) {
                        await createSupabaseDictionaryEntry({
                            source_index: null,
                            viet: viText,
                            ethnic: normalizeOrthography(selected.word).trim(),
                            entry_kind: selected.word.trim().includes(' ') ? 'phrase' : 'word',
                            pronunciation: '',
                            audio_url: '',
                            example_viet: '',
                            example_ethnic: selected.c1 || '',
                            topic: 'Báo VOV4',
                            dak_to_variant: '',
                            vov4_variant: selected.word,
                            status: 'DA_GIONG_BAO_SONG_NGU_VOV4',
                            is_hidden: false
                        });
                        ctx.refreshAppData('dictionary');
                    }
                } catch (err: unknown) {
                    ctx.notify(err instanceof Error ? err.message : 'Lỗi đồng bộ từ VOV4 lên máy chủ.', 'error');
                    return;
                }
            }

            const nextTargetStt = selectedIndex >= 0 && selectedIndex + 1 < filtered.length
                ? filtered[selectedIndex + 1].stt
                : null;

            ctx.persisted.kwicJudgments[selected.stt] = {
                vi: viText,
                status: statusVal,
                note: noteText
            };
            await ctx.savePersisted();

            const afterFiltered = getFiltered();
            if (afterFiltered.length === 0) {
                ctx.state.kwicSelectedStt = null;
                renderWorkspace();
                return;
            }

            let nextIdx = nextTargetStt !== null
                ? afterFiltered.findIndex((r) => r.stt === nextTargetStt)
                : -1;
            if (nextIdx < 0) {
                nextIdx = Math.min(Math.max(selectedIndex, 0), afterFiltered.length - 1);
            }
            ctx.state.kwicSelectedStt = afterFiltered[nextIdx].stt;
            ctx.state.kwicPage = Math.floor(nextIdx / PAGE_SIZE) + 1;
            focusNextMeaning = true;
            renderWorkspace();
        };

        currentShortcut = {
            save: () => {
                void saveAndNext();
            },
            move: moveSelection
        };

        const saveBtn = el('button', { className: 'dash-btn dash-btn-primary', type: 'button' }, [
            iconNode('save', 15),
            el('span', { textContent: 'Lưu & sang từ tiếp theo (Ctrl+Enter)' })
        ]);
        saveBtn.addEventListener('click', () => {
            void saveAndNext();
        });

        const fixOrthoBtn = el('button', { className: 'dash-btn dash-btn-secondary', type: 'button' }, [
            el('span', { textContent: 'Chuẩn hóa dấu' })
        ]);
        fixOrthoBtn.addEventListener('click', () => {
            meaningInput.value = normalizeOrthography(meaningInput.value);
            noteInput.value = normalizeOrthography(noteInput.value);
            refreshOrtho();
        });

        const formActionButtons: HTMLElement[] = [saveBtn];
        if (selected.autoVi.trim()) {
            const useSuggestBtn = el('button', { className: 'dash-btn dash-btn-secondary', type: 'button' }, [
                el('span', { textContent: `Dùng gợi ý "${selected.autoVi}"` })
            ]);
            useSuggestBtn.addEventListener('click', () => {
                meaningInput.value = selected.autoVi;
                refreshOrtho();
                meaningInput.focus();
            });
            formActionButtons.push(useSuggestBtn);
        }
        formActionButtons.push(fixOrthoBtn);

        deskChildren.push(
            el('div', { className: 'dash-panel' }, [
                el('div', null, [
                    el('h4', { className: 'dash-panel-title', textContent: 'Đặt nghĩa & Quyết định xử lý' }),
                    el('p', {
                        className: 'dash-panel-sub',
                        textContent: 'Phím tắt: Ctrl+Enter để lưu & chuyển tiếp · Alt+Lên/Xuống để đổi từ.'
                    })
                ]),
                el('div', { className: 'dash-form-grid' }, [
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Nghĩa tiếng Việt' }),
                        meaningInput,
                        createDiacriticKeypad(meaningInput, refreshOrtho)
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Hướng xử lý' }),
                        decisionSelect
                    ]),
                    el('div', { className: 'dash-field dash-field-full' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Ghi chú bổ sung' }),
                        noteInput
                    ])
                ]),
                orthoBannerHost,
                el('div', { className: 'dash-chip-row' }, formActionButtons)
            ])
        );

        const deskPane = el('section', { className: 'dash-kwic-desk' }, deskChildren);
        splitHost.replaceChildren(el('div', { className: 'dash-kwic-split' }, [queuePane, deskPane]));

        if (focusNextMeaning) {
            focusNextMeaning = false;
            meaningInput.focus();
        }
    };

    const previousListener = activeKeyListeners.get(container);
    if (previousListener) {
        document.removeEventListener('keydown', previousListener);
    }

    const onKeyDown = (e: KeyboardEvent): void => {
        if (!container.isConnected || ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'kwic') {
            document.removeEventListener('keydown', onKeyDown);
            activeKeyListeners.delete(container);
            return;
        }
        if (!currentShortcut) return;
        const target = e.target as Node | null;
        if (target && target !== document.body && !container.contains(target)) {
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            currentShortcut.save();
            return;
        }
        if (e.altKey && e.key === 'ArrowDown') {
            e.preventDefault();
            currentShortcut.move(1);
            return;
        }
        if (e.altKey && e.key === 'ArrowUp') {
            e.preventDefault();
            currentShortcut.move(-1);
        }
    };
    activeKeyListeners.set(container, onKeyDown);
    document.addEventListener('keydown', onKeyDown);

    const onFilterChange = (): void => {
        ctx.state.kwicPage = 1;
        const nextFiltered = getFiltered();
        const firstPage = paginateList(nextFiltered, 1, PAGE_SIZE).items;
        if (!firstPage.some((item) => item.stt === ctx.state.kwicSelectedStt)) {
            ctx.state.kwicSelectedStt = firstPage[0]?.stt ?? null;
        }
        renderWorkspace();
    };

    const debouncedSearch = debounce(() => {
        ctx.state.kwicSearch = searchInput.value;
        onFilterChange();
    }, 180);
    searchInput.addEventListener('input', debouncedSearch);

    prioritySelect.addEventListener('change', () => {
        ctx.state.kwicPriorityFilter = prioritySelect.value;
        onFilterChange();
    });

    originSelect.addEventListener('change', () => {
        ctx.state.kwicOriginFilter = originSelect.value;
        onFilterChange();
    });

    statusSelect.addEventListener('change', () => {
        ctx.state.kwicStatusFilter = statusSelect.value as DashboardContext['state']['kwicStatusFilter'];
        onFilterChange();
    });

    const filterBar = el('div', { className: 'dash-filter-bar' }, [
        el('div', { className: 'dash-search-wrap' }, [
            iconNode('search', 15, 'lucide-icon dash-search-icon'),
            searchInput
        ]),
        prioritySelect,
        originSelect,
        statusSelect
    ]);

    container.replaceChildren(coverageBannerHost, filterBar, splitHost);
    renderWorkspace();
}
