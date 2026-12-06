import {
    bulkCreateSupabaseDictionaryEntries,
    bulkDeleteSupabaseDictionaryEntries,
    bulkUpdateSupabaseDictionaryEntries,
    createSupabaseDictionaryEntry,
    deleteSupabaseDictionaryEntry,
    fetchSupabaseDictionaryPage,
    fetchSupabaseP0Reviews,
    isAdminAuthenticated,
    isSupabaseConfigured,
    updateSupabaseDictionaryEntry,
    type SupabaseDictionaryRow
} from '@/services/supabase.service';
import type {
    DashboardContext,
    DictionaryHealthFilter,
    DictionarySubTabId,
    EntryKindFilter,
    TuDienRow
} from '../dashboard-types';
import {
    ENTRY_KIND_LABELS,
    TUDIEN_STATUS_LABELS,
    formatFriendlyEntryKind,
    formatFriendlySource,
    formatFriendlyStatus
} from '../dashboard-labels';
import {
    getCachedCloudDictionaryPage,
    invalidateCloudDictionaryCache,
    loadP0QaData,
    loadTuDienData,
    normalizeOrthography,
    paginateList,
    setCachedCloudDictionaryPage
} from '../dashboard-data.service';
import {
    createEmptyBox,
    createLoadingBox,
    createPaginationBar,
    debounce,
    el,
    formatNumber,
    iconNode
} from '../dashboard-dom';
import {
    humanizeTrace,
    openDashboardConfirmModal,
    wireSubtabListKeyboard
} from '../dashboard-shared';
import { inferEntryKindFromText, openDictionaryEntryModal } from './dictionary-modal';
import { openDictionaryImportModal } from './dictionary-import-modal';
import { renderP0Section } from './p0-section';
import { renderKwicSection } from './kwic-tab';

const PAGE_SIZE = 40;
const BASE_SEARCH_BLOB_CACHE = new WeakMap<TuDienRow[], Map<number, string>>();

function createErrorPanel(message: string, onRetry: () => void): HTMLElement {
    const retryBtn = el('button', { className: 'dash-btn dash-btn-primary', type: 'button' }, [
        iconNode('refresh-cw', 15),
        el('span', { textContent: 'Thử tải lại' })
    ]);
    retryBtn.addEventListener('click', onRetry);

    return el('div', { className: 'dash-panel' }, [
        el('div', { className: 'dash-warn-banner' }, [
            iconNode('alert-triangle', 16),
            el('span', { textContent: message })
        ]),
        retryBtn
    ]);
}

function mapSupabaseToTuDienRow(row: SupabaseDictionaryRow, fallbackIdx: number): TuDienRow {
    return {
        i: row.source_index ?? -(row.id || fallbackIdx),
        sbId: row.id,
        v: row.viet || '',
        x: row.ethnic || '',
        kind: row.entry_kind || inferEntryKindFromText(row.viet || '', row.ethnic || ''),
        p: row.pronunciation || '',
        a: row.audio_url || '',
        ev: row.example_viet || '',
        ex: row.example_ethnic || '',
        t: row.topic || '',
        d: row.dak_to_variant || '',
        b: row.vov4_variant || '',
        s: row.source_index ? ['TUDIEN_APP'] : [],
        f: 0,
        st: row.status || 'DA_XAC_THUC_DA_NGUON',
        tr: row.source_index ? '' : 'Cập nhật trên máy chủ',
        hidden: Boolean(row.is_hidden)
    };
}

function applyLocalEditsToRows(baseRows: TuDienRow[], ctx: DashboardContext): TuDienRow[] {
    const withLocal = [...ctx.persisted.addedEntries, ...baseRows];
    const resolved: TuDienRow[] = [];
    for (const row of withLocal) {
        const edit = ctx.persisted.tuDienEdits[row.i];
        if (edit?.deleted) continue;
        if (!edit) {
            resolved.push({
                ...row,
                kind: row.kind || inferEntryKindFromText(row.v, row.x)
            });
            continue;
        }
        resolved.push({
            ...row,
            v: edit.viet ?? row.v,
            x: edit.ethnic ?? row.x,
            kind: edit.kind ?? row.kind ?? inferEntryKindFromText(row.v, row.x),
            p: edit.pronunciation ?? row.p,
            a: edit.audioUrl ?? row.a,
            ev: edit.exampleViet ?? row.ev,
            ex: edit.exampleEthnic ?? row.ex,
            t: edit.topic ?? row.t,
            d: edit.dakTo ?? row.d,
            b: edit.vov4 ?? row.b,
            st: edit.status ?? row.st,
            hidden: edit.hidden ?? row.hidden
        });
    }
    return resolved;
}

function buildSearchBlob(row: TuDienRow): string {
    return normalizeOrthography(
        `${row.v} ${row.x} ${row.p} ${row.d} ${row.b} ${row.t} ${row.ev} ${row.ex}`.toLowerCase()
    );
}

function buildCloudPageCacheKey(ctx: DashboardContext): string {
    return JSON.stringify([
        ctx.state.tuDienPage,
        PAGE_SIZE,
        ctx.state.tuDienSearch.trim().toLowerCase(),
        ctx.state.tuDienKindFilter,
        ctx.state.tuDienStatusFilter || 'ALL',
        ctx.state.tuDienAudioOnly,
        ctx.state.tuDienHealthFilter || 'ALL',
        ctx.state.tuDienShowHidden
    ]);
}

async function renderDictionaryCrudPane(
    host: HTMLElement,
    headerActionSlot: HTMLElement,
    ctx: DashboardContext
): Promise<void> {
    headerActionSlot.replaceChildren();

    const searchInput = el('input', {
        className: 'dash-input',
        type: 'search',
        'aria-label': 'Tìm mục từ trong kho từ điển',
        placeholder: 'Tìm từ tiếng Việt, tiếng Xơ Đăng, câu ví dụ hoặc chủ đề...'
    });
    searchInput.value = ctx.state.tuDienSearch;

    const kindSelect = el('select', { className: 'dash-select', 'aria-label': 'Lọc loại mục từ' });
    const kindOptions: Array<[EntryKindFilter, string]> = [
        ['ALL', 'Mọi loại từ'],
        ['word', ENTRY_KIND_LABELS.word],
        ['phrase', ENTRY_KIND_LABELS.phrase],
        ['sentence', ENTRY_KIND_LABELS.sentence]
    ];
    for (const [val, label] of kindOptions) {
        const opt = el('option', { textContent: label });
        opt.value = val;
        opt.selected = ctx.state.tuDienKindFilter === val;
        kindSelect.appendChild(opt);
    }

    const statusSelect = el('select', { className: 'dash-select', 'aria-label': 'Lọc trạng thái kiểm duyệt' });
    const statusOptions: Array<[string, string]> = [
        ['ALL', 'Tất cả trạng thái'],
        ...Object.entries(TUDIEN_STATUS_LABELS)
    ];
    for (const [val, label] of statusOptions) {
        const opt = el('option', { textContent: label });
        opt.value = val;
        opt.selected = (ctx.state.tuDienStatusFilter || 'ALL') === val;
        statusSelect.appendChild(opt);
    }

    const audioToggleBtn = el('button', {
        type: 'button',
        className: ctx.state.tuDienAudioOnly ? 'dash-toggle-chip active' : 'dash-toggle-chip',
        'aria-pressed': String(ctx.state.tuDienAudioOnly)
    }, [iconNode('volume-2', 14), el('span', { textContent: 'Có giọng đọc' })]);

    const hiddenToggleBtn = el('button', {
        type: 'button',
        className: ctx.state.tuDienShowHidden ? 'dash-toggle-chip active' : 'dash-toggle-chip',
        'aria-pressed': String(ctx.state.tuDienShowHidden)
    }, [iconNode('eye', 14), el('span', { textContent: 'Hiện mục đã ẩn' })]);

    const refreshBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-sm'
    }, [iconNode('refresh-cw', 14), el('span', { textContent: 'Làm mới' })]);

    const importBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-sm'
    }, [iconNode('upload', 14), el('span', { textContent: 'Nhập hàng loạt' })]);

    const addBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-primary'
    }, [iconNode('plus', 15), el('span', { textContent: 'Thêm từ / cụm từ / câu' })]);

    headerActionSlot.replaceChildren(refreshBtn, importBtn, addBtn);

    const fallbackBannerHost = el('div');
    const tableHost = el('div');

    const healthFilterDefs: Array<{ id: DictionaryHealthFilter; label: string }> = [
        { id: 'MISSING_AUDIO', label: 'Thiếu giọng đọc' },
        { id: 'MISSING_PRONUNCIATION', label: 'Thiếu phiên âm' },
        { id: 'MISSING_EXAMPLE', label: 'Thiếu ví dụ' },
        { id: 'PENDING_REVIEW', label: 'Cần rà soát' }
    ];

    const healthButtons: Array<{ id: DictionaryHealthFilter; btn: HTMLButtonElement }> = [];
    const syncHealthChipUi = (): void => {
        for (const item of healthButtons) {
            const active = ctx.state.tuDienHealthFilter === item.id;
            item.btn.className = active ? 'dash-toggle-chip active' : 'dash-toggle-chip';
            item.btn.setAttribute('aria-pressed', String(active));
        }
    };

    const healthChipsRow = el(
        'div',
        { className: 'dash-health-chips', role: 'group', 'aria-label': 'Lọc nhanh sức khỏe dữ liệu' },
        [
            el('span', { className: 'dash-health-chips-label', textContent: 'Lọc nhanh:' }),
            ...healthFilterDefs.map((def) => {
                const active = ctx.state.tuDienHealthFilter === def.id;
                const btn = el(
                    'button',
                    {
                        type: 'button',
                        className: active ? 'dash-toggle-chip active' : 'dash-toggle-chip',
                        'aria-pressed': String(active),
                        onClick: () => {
                            ctx.state.tuDienHealthFilter =
                                ctx.state.tuDienHealthFilter === def.id ? 'ALL' : def.id;
                            if (ctx.state.tuDienHealthFilter === 'MISSING_AUDIO' && ctx.state.tuDienAudioOnly) {
                                ctx.state.tuDienAudioOnly = false;
                                audioToggleBtn.className = 'dash-toggle-chip';
                                audioToggleBtn.setAttribute('aria-pressed', 'false');
                            }
                            ctx.state.tuDienPage = 1;
                            syncHealthChipUi();
                            void loadAndRenderPage(false);
                        }
                    },
                    [el('span', { textContent: def.label })]
                );
                healthButtons.push({ id: def.id, btn });
                return btn;
            })
        ]
    );

    const filterBar = el('div', { className: 'dash-filter-bar' }, [
        el('div', { className: 'dash-search-wrap' }, [
            iconNode('search', 15, 'lucide-icon dash-search-icon'),
            searchInput
        ]),
        kindSelect,
        statusSelect,
        audioToggleBtn,
        hiddenToggleBtn
    ]);

    host.replaceChildren(fallbackBannerHost, filterBar, healthChipsRow, tableHost);

    let baseRowsRef: TuDienRow[] | null = null;
    let localRows: TuDienRow[] = [];
    let localSearchIndex: Map<number, string> | null = null;
    let localLoaded = false;
    let usingFallback = false;
    let pageRequestSeq = 0;

    const getLocalSearchIndex = (): Map<number, string> => {
        if (localSearchIndex) {
            return localSearchIndex;
        }
        let baseCache = baseRowsRef ? BASE_SEARCH_BLOB_CACHE.get(baseRowsRef) : undefined;
        if (!baseCache && baseRowsRef) {
            baseCache = new Map<number, string>();
            for (const row of baseRowsRef) {
                baseCache.set(row.i, buildSearchBlob(row));
            }
            BASE_SEARCH_BLOB_CACHE.set(baseRowsRef, baseCache);
        }
        const index = new Map<number, string>(baseCache);
        for (const row of ctx.persisted.addedEntries) {
            index.set(row.i, buildSearchBlob(row));
        }
        for (const row of localRows) {
            if (ctx.persisted.tuDienEdits[row.i]) {
                index.set(row.i, buildSearchBlob(row));
            }
        }
        localSearchIndex = index;
        return index;
    };

    const ensureLocalLoaded = async (): Promise<void> => {
        if (localLoaded) return;
        const baseRows = await loadTuDienData();
        baseRowsRef = baseRows;
        localRows = applyLocalEditsToRows(baseRows, ctx);
        localSearchIndex = null;
        localLoaded = true;
    };

    const showFallbackBanner = (reason: string): void => {
        fallbackBannerHost.replaceChildren(
            el('div', { className: 'dash-warn-banner dash-fallback-banner' }, [
                iconNode('alert-triangle', 16),
                el('span', {
                    textContent: `Không thể tải Kho Từ điển từ máy chủ (${reason}). Đang hiển thị dữ liệu dự phòng trên máy.`
                }),
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-sm',
                    onClick: () => {
                        usingFallback = false;
                        invalidateCloudDictionaryCache();
                        void loadAndRenderPage(true);
                    }
                }, [iconNode('refresh-cw', 13), el('span', { textContent: 'Thử tải lại' })])
            ])
        );
    };

    const ensureCanEdit = (): boolean => {
        if (!ctx.state.unlocked) {
            ctx.openAuthModal();
            ctx.notify(
                isSupabaseConfigured()
                    ? 'Vui lòng đăng nhập tài khoản quản trị để thêm hoặc sửa Từ điển.'
                    : 'Mở khóa chế độ chỉnh sửa để thực hiện thao tác này.',
                'warning'
            );
            return false;
        }
        return true;
    };

    const renderRowsTable = (
        pageItems: TuDienRow[],
        page: number,
        totalPages: number,
        totalItems: number
    ): void => {
        if (totalItems === 0 || pageItems.length === 0) {
            tableHost.replaceChildren(
                createEmptyBox('Không tìm thấy mục từ phù hợp', 'Thử thay đổi từ khóa hoặc bỏ bớt điều kiện lọc.')
            );
            return;
        }

        const selectedRows = new Map<string, TuDienRow>();
        const rowKeyOf = (row: TuDienRow): string => (row.sbId ? `sb:${row.sbId}` : `loc:${row.i}`);
        const rowCheckboxes: Array<{ key: string; row: TuDienRow; input: HTMLInputElement }> = [];
        let bulkBusy = false;

        const bulkBar = el('div', { className: 'dash-bulk-bar', style: { display: 'none' } });
        const selectAllCheckbox = el('input', {
            type: 'checkbox',
            className: 'dash-checkbox',
            'aria-label': 'Chọn tất cả mục từ trên trang này'
        });

        const executeBulkAction = async (action: 'verify' | 'hide' | 'unhide' | 'delete'): Promise<void> => {
            if (bulkBusy || selectedRows.size === 0 || !ensureCanEdit()) return;
            const targets = Array.from(selectedRows.values());

            if (action === 'delete') {
                const confirmed = await openDashboardConfirmModal({
                    title: `Xóa ${formatNumber(targets.length)} mục từ đã chọn?`,
                    message: 'Các mục từ đã chọn sẽ bị xóa khỏi Kho Từ điển. Thao tác này không thể hoàn tác.',
                    confirmLabel: `Xóa ${formatNumber(targets.length)} mục`,
                    danger: true
                });
                if (!confirmed) return;
            }

            bulkBusy = true;
            syncBulkBar();
            try {
                if (isSupabaseConfigured() && isAdminAuthenticated()) {
                    const sbIds = targets.map((r) => r.sbId).filter((id): id is number => typeof id === 'number' && id > 0);
                    if (sbIds.length === 0) {
                        ctx.notify('Không có mục máy chủ nào để cập nhật hàng loạt.', 'warning');
                        return;
                    }
                    if (action === 'verify') {
                        await bulkUpdateSupabaseDictionaryEntries(sbIds, { status: 'DA_XAC_THUC_DA_NGUON' });
                    } else if (action === 'hide') {
                        await bulkUpdateSupabaseDictionaryEntries(sbIds, { is_hidden: true });
                    } else if (action === 'unhide') {
                        await bulkUpdateSupabaseDictionaryEntries(sbIds, { is_hidden: false });
                    } else {
                        await bulkDeleteSupabaseDictionaryEntries(sbIds);
                    }
                    invalidateCloudDictionaryCache();
                    ctx.setCloudSyncStatus('synced');
                    ctx.refreshAppData('dictionary', { skipPendingCount: true });
                } else {
                    for (const row of targets) {
                        if (action === 'delete') {
                            ctx.persisted.addedEntries = ctx.persisted.addedEntries.filter((x) => x.i !== row.i);
                            ctx.persisted.tuDienEdits[row.i] = {
                                ...(ctx.persisted.tuDienEdits[row.i] || { dakTo: row.d, status: row.st }),
                                deleted: true
                            };
                            localRows = localRows.filter((r) => r.i !== row.i);
                            localSearchIndex?.delete(row.i);
                        } else if (action === 'verify') {
                            row.st = 'DA_XAC_THUC_DA_NGUON';
                            ctx.persisted.tuDienEdits[row.i] = {
                                ...(ctx.persisted.tuDienEdits[row.i] || { dakTo: row.d, status: row.st }),
                                status: 'DA_XAC_THUC_DA_NGUON'
                            };
                        } else {
                            const nextHidden = action === 'hide';
                            row.hidden = nextHidden;
                            ctx.persisted.tuDienEdits[row.i] = {
                                ...(ctx.persisted.tuDienEdits[row.i] || { dakTo: row.d, status: row.st }),
                                hidden: nextHidden
                            };
                        }
                    }
                    const actionLabel =
                        action === 'verify'
                            ? 'Xác thực hàng loạt'
                            : action === 'hide'
                              ? 'Ẩn hàng loạt'
                              : action === 'unhide'
                                ? 'Hiện lại hàng loạt'
                                : 'Xóa hàng loạt';
                    ctx.stageEdit(
                        'Tu_Dien',
                        `${targets.length} mục từ`,
                        'Thao_Tac_Hang_Loat',
                        '',
                        actionLabel,
                        targets.slice(0, 3).map((r) => r.v).join(', ')
                    );
                    await ctx.savePersisted();
                }

                const verb =
                    action === 'verify'
                        ? 'Đã xác thực'
                        : action === 'hide'
                          ? 'Đã ẩn'
                          : action === 'unhide'
                            ? 'Đã hiện lại'
                            : 'Đã xóa';
                ctx.notify(`${verb} ${formatNumber(targets.length)} mục từ.`, action === 'delete' ? 'info' : 'success');
                selectedRows.clear();
                void loadAndRenderPage(true);
            } catch (err: unknown) {
                ctx.notify(err instanceof Error ? err.message : 'Không thể thực hiện thao tác hàng loạt.', 'error');
            } finally {
                bulkBusy = false;
                syncBulkBar();
            }
        };

        const syncBulkBar = (): void => {
            const count = selectedRows.size;
            selectAllCheckbox.checked = count > 0 && count === pageItems.length;
            selectAllCheckbox.indeterminate = count > 0 && count < pageItems.length;
            if (count === 0) {
                bulkBar.style.display = 'none';
                bulkBar.replaceChildren();
                return;
            }
            bulkBar.style.display = 'flex';
            bulkBar.replaceChildren(
                el('span', { className: 'dash-bulk-count', textContent: `Đã chọn ${formatNumber(count)} mục` }),
                el('div', { className: 'dash-chip-row' }, [
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'dash-btn dash-btn-primary dash-btn-sm',
                            disabled: bulkBusy,
                            onClick: () => void executeBulkAction('verify')
                        },
                        [iconNode('check', 14), el('span', { textContent: 'Xác thực' })]
                    ),
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'dash-btn dash-btn-sm',
                            disabled: bulkBusy,
                            onClick: () => void executeBulkAction('hide')
                        },
                        [iconNode('eye-off', 14), el('span', { textContent: 'Ẩn' })]
                    ),
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'dash-btn dash-btn-sm',
                            disabled: bulkBusy,
                            onClick: () => void executeBulkAction('unhide')
                        },
                        [iconNode('eye', 14), el('span', { textContent: 'Hiện lại' })]
                    ),
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'dash-btn dash-btn-danger dash-btn-sm',
                            disabled: bulkBusy,
                            onClick: () => void executeBulkAction('delete')
                        },
                        [iconNode('trash-2', 14), el('span', { textContent: 'Xóa' })]
                    ),
                    el(
                        'button',
                        {
                            type: 'button',
                            className: 'dash-btn dash-btn-sm',
                            disabled: bulkBusy,
                            textContent: 'Bỏ chọn',
                            onClick: () => {
                                selectedRows.clear();
                                for (const item of rowCheckboxes) {
                                    item.input.checked = false;
                                }
                                syncBulkBar();
                            }
                        }
                    )
                ])
            );
        };

        selectAllCheckbox.addEventListener('change', () => {
            if (selectAllCheckbox.checked) {
                for (const item of rowCheckboxes) {
                    item.input.checked = true;
                    selectedRows.set(item.key, item.row);
                }
            } else {
                selectedRows.clear();
                for (const item of rowCheckboxes) {
                    item.input.checked = false;
                }
            }
            syncBulkBar();
        });

        const tbody = el('tbody');
        for (const row of pageItems) {
            const key = rowKeyOf(row);
            const rowCheckbox = el('input', {
                type: 'checkbox',
                className: 'dash-checkbox',
                'aria-label': `Chọn mục ${row.v}`
            });
            rowCheckbox.addEventListener('change', () => {
                if (rowCheckbox.checked) {
                    selectedRows.set(key, row);
                } else {
                    selectedRows.delete(key);
                }
                syncBulkBar();
            });
            rowCheckboxes.push({ key, row, input: rowCheckbox });
            const viCellNodes: HTMLElement[] = [
                el('div', { className: 'dash-td-strong', textContent: row.v }),
                el('div', { className: 'dash-chip-row dash-cell-tags' }, [
                    el('span', { className: 'dash-pill dash-pill-tertiary', textContent: formatFriendlyEntryKind(row.kind) }),
                    row.t ? el('span', { className: 'dash-pill dash-pill-secondary', textContent: row.t }) : null,
                    row.hidden ? el('span', { className: 'dash-pill dash-pill-danger', textContent: 'Đang ẩn' }) : null
                ])
            ];

            const xdMetaNodes: HTMLElement[] = [
                el('div', { className: 'dash-xd-word', textContent: row.x })
            ];
            if (row.p) {
                xdMetaNodes.push(el('div', { className: 'dash-cell-meta', textContent: row.p }));
            }
            if (row.a) {
                const isPlaying = ctx.state.playingAudioId === row.a;
                xdMetaNodes.push(
                    el('div', { className: 'dash-cell-audio' }, [
                        el('button', {
                            className: isPlaying ? 'dash-audio-pill playing is-playing' : 'dash-audio-pill',
                            type: 'button',
                            'data-audio-id': row.a,
                            'data-audio-variant': 'pill',
                            'aria-pressed': String(isPlaying),
                            onClick: () => ctx.playAudio(row.a)
                        }, [
                            iconNode(isPlaying ? 'pause' : 'volume-2', 13),
                            el('span', { textContent: isPlaying ? 'Đang phát' : 'Nghe' })
                        ])
                    ])
                );
            }

            const variantNodes: HTMLElement[] = [];
            if (row.d) variantNodes.push(el('div', { className: 'dash-variant-line', textContent: `Đăk Tô: ${row.d}` }));
            if (row.b) variantNodes.push(el('div', { className: 'dash-variant-line', textContent: `VOV4: ${row.b}` }));
            const examplePreview = [row.ex, row.ev].filter(Boolean).join(' — ');
            if (examplePreview) {
                variantNodes.push(
                    el('div', {
                        className: 'dash-clamp-2 dash-cell-meta',
                        title: examplePreview,
                        textContent: examplePreview
                    })
                );
            }
            if (variantNodes.length === 0) {
                variantNodes.push(el('span', { className: 'dash-cell-meta', textContent: 'Chưa có ví dụ' }));
            }

            const sources = row.s || [];
            const visibleSources = sources.slice(0, 2);
            const extraSourceCount = sources.length - visibleSources.length;
            const sourceChips = visibleSources.map((code) =>
                el('span', {
                    className: 'dash-pill',
                    textContent: formatFriendlySource(code)
                })
            );
            if (extraSourceCount > 0) {
                sourceChips.push(
                    el('span', {
                        className: 'dash-pill',
                        title: sources.map((code) => formatFriendlySource(code)).join(', '),
                        textContent: `+${extraSourceCount}`
                    })
                );
            }
            const cleanTrace = humanizeTrace(row.tr);

            let rowBusy = false;
            const setRowBusy = (busy: boolean): void => {
                rowBusy = busy;
                editBtn.disabled = busy;
                toggleHideBtn.disabled = busy;
                deleteBtn.disabled = busy;
            };

            const editBtn = el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-secondary dash-btn-sm',
                title: 'Sửa đầy đủ thông tin mục từ',
                onClick: () => {
                    if (rowBusy || !ensureCanEdit()) return;
                    openDictionaryEntryModal({
                        mode: 'edit',
                        initial: row,
                        playingAudioId: ctx.state.playingAudioId,
                        playAudio: ctx.playAudio,
                        notify: ctx.notify,
                        onSubmit: async (values) => {
                            if (isSupabaseConfigured() && isAdminAuthenticated()) {
                                if (row.sbId) {
                                    const updated = await updateSupabaseDictionaryEntry(row.sbId, {
                                        viet: values.viet,
                                        ethnic: values.ethnic,
                                        entry_kind: values.kind,
                                        pronunciation: values.pronunciation,
                                        audio_url: values.audioUrl,
                                        example_viet: values.exampleViet,
                                        example_ethnic: values.exampleEthnic,
                                        topic: values.topic,
                                        dak_to_variant: values.dakTo,
                                        vov4_variant: values.vov4,
                                        status: values.status,
                                        is_hidden: values.hidden
                                    });
                                    row.sbId = updated.id;
                                } else {
                                    const created = await createSupabaseDictionaryEntry({
                                        source_index: row.i > 0 ? row.i : null,
                                        viet: values.viet,
                                        ethnic: values.ethnic,
                                        entry_kind: values.kind,
                                        pronunciation: values.pronunciation,
                                        audio_url: values.audioUrl,
                                        example_viet: values.exampleViet,
                                        example_ethnic: values.exampleEthnic,
                                        topic: values.topic,
                                        dak_to_variant: values.dakTo,
                                        vov4_variant: values.vov4,
                                        status: values.status,
                                        is_hidden: values.hidden
                                    });
                                    row.sbId = created.id;
                                }
                                invalidateCloudDictionaryCache();
                                ctx.setCloudSyncStatus('synced');
                                ctx.refreshAppData('dictionary', { skipPendingCount: true });
                                ctx.notify(`Đã cập nhật "${values.viet}" trên máy chủ.`, 'success');
                            } else {
                                ctx.stageEdit(
                                    'Tu_Dien',
                                    row.v,
                                    'Chi_Tiet_Muc_Tu',
                                    `${row.v} — ${row.x}`,
                                    `${values.viet} — ${values.ethnic}`,
                                    values.topic
                                );
                                ctx.persisted.tuDienEdits[row.i] = {
                                    viet: values.viet,
                                    ethnic: values.ethnic,
                                    kind: values.kind,
                                    pronunciation: values.pronunciation,
                                    audioUrl: values.audioUrl,
                                    exampleViet: values.exampleViet,
                                    exampleEthnic: values.exampleEthnic,
                                    topic: values.topic,
                                    dakTo: values.dakTo,
                                    vov4: values.vov4,
                                    status: values.status,
                                    hidden: values.hidden
                                };
                                await ctx.savePersisted();
                            }

                            row.v = values.viet;
                            row.x = values.ethnic;
                            row.kind = values.kind;
                            row.p = values.pronunciation;
                            row.a = values.audioUrl;
                            row.ev = values.exampleViet;
                            row.ex = values.exampleEthnic;
                            row.t = values.topic;
                            row.d = values.dakTo;
                            row.b = values.vov4;
                            row.st = values.status;
                            row.hidden = values.hidden;
                            if (localLoaded && localSearchIndex) {
                                localSearchIndex.set(row.i, buildSearchBlob(row));
                            }
                            void loadAndRenderPage(false);
                        }
                    });
                }
            }, [iconNode('edit-3', 13), el('span', { textContent: 'Sửa' })]);

            const toggleHideBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm',
                title: row.hidden ? 'Hiển thị lại mục từ' : 'Ẩn tạm khỏi tra cứu',
                'aria-label': row.hidden ? 'Hiển thị lại' : 'Ẩn tạm',
                onClick: () => {
                    if (rowBusy) return;
                    void (async () => {
                        if (!ensureCanEdit()) return;
                        setRowBusy(true);
                        try {
                            const nextHidden = !row.hidden;
                            if (isSupabaseConfigured() && isAdminAuthenticated()) {
                                if (row.sbId) {
                                    await updateSupabaseDictionaryEntry(row.sbId, { is_hidden: nextHidden });
                                } else {
                                    const created = await createSupabaseDictionaryEntry({
                                        source_index: row.i > 0 ? row.i : null,
                                        viet: row.v,
                                        ethnic: row.x,
                                        entry_kind: row.kind || 'word',
                                        pronunciation: row.p,
                                        audio_url: row.a,
                                        example_viet: row.ev,
                                        example_ethnic: row.ex,
                                        topic: row.t,
                                        dak_to_variant: row.d,
                                        vov4_variant: row.b,
                                        status: row.st,
                                        is_hidden: nextHidden
                                    });
                                    row.sbId = created.id;
                                }
                                invalidateCloudDictionaryCache();
                                ctx.setCloudSyncStatus('synced');
                                ctx.refreshAppData('dictionary', { skipPendingCount: true });
                            } else {
                                ctx.persisted.tuDienEdits[row.i] = {
                                    ...(ctx.persisted.tuDienEdits[row.i] || { dakTo: row.d, status: row.st }),
                                    hidden: nextHidden
                                };
                                ctx.stageEdit(
                                    'Tu_Dien',
                                    row.v,
                                    'Xoa_Muc',
                                    row.hidden ? 'Đang ẩn' : 'Đang hiện',
                                    nextHidden ? 'Ẩn tạm' : 'Hiện lại',
                                    row.x
                                );
                                await ctx.savePersisted();
                            }
                            row.hidden = nextHidden;
                            ctx.notify(nextHidden ? `Đã ẩn "${row.v}" khỏi Từ điển.` : `Đã hiển thị lại "${row.v}".`, 'info');
                            void loadAndRenderPage(false);
                        } catch (err: unknown) {
                            ctx.notify(err instanceof Error ? err.message : 'Không thể đổi trạng thái ẩn.', 'error');
                        } finally {
                            setRowBusy(false);
                        }
                    })();
                }
            }, [iconNode(row.hidden ? 'eye' : 'eye-off', 14)]);

            const deleteBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm dash-icon-btn-danger',
                title: 'Xóa mục từ này',
                'aria-label': `Xóa ${row.v}`,
                onClick: () => {
                    if (rowBusy) return;
                    void (async () => {
                        if (!ensureCanEdit()) return;
                        const ok = await openDashboardConfirmModal({
                            title: 'Xóa mục Từ điển?',
                            message: `Xóa "${row.v} — ${row.x}" khỏi kho Từ điển?`,
                            confirmLabel: 'Xóa mục từ',
                            danger: true
                        });
                        if (!ok) return;
                        setRowBusy(true);
                        try {
                            if (isSupabaseConfigured() && isAdminAuthenticated()) {
                                if (row.sbId) {
                                    await deleteSupabaseDictionaryEntry(row.sbId);
                                } else {
                                    await createSupabaseDictionaryEntry({
                                        source_index: row.i > 0 ? row.i : null,
                                        viet: row.v,
                                        ethnic: row.x,
                                        entry_kind: row.kind || 'word',
                                        pronunciation: row.p,
                                        audio_url: row.a,
                                        example_viet: row.ev,
                                        example_ethnic: row.ex,
                                        topic: row.t,
                                        dak_to_variant: row.d,
                                        vov4_variant: row.b,
                                        status: row.st,
                                        is_hidden: true
                                    });
                                }
                                invalidateCloudDictionaryCache();
                                ctx.setCloudSyncStatus('synced');
                                ctx.refreshAppData('dictionary', { skipPendingCount: true });
                            } else {
                                ctx.persisted.addedEntries = ctx.persisted.addedEntries.filter((x) => x.i !== row.i);
                                ctx.persisted.tuDienEdits[row.i] = {
                                    ...(ctx.persisted.tuDienEdits[row.i] || { dakTo: row.d, status: row.st }),
                                    deleted: true
                                };
                                ctx.stageEdit('Tu_Dien', row.v, 'Xoa_Muc', `${row.v} — ${row.x}`, '(đã xóa)', row.t);
                                await ctx.savePersisted();
                                localRows = localRows.filter((r) => r.i !== row.i);
                                localSearchIndex?.delete(row.i);
                            }
                            ctx.notify(`Đã xóa "${row.v}".`, 'info');
                            void loadAndRenderPage(false);
                        } catch (err: unknown) {
                            ctx.notify(err instanceof Error ? err.message : 'Không thể xóa mục này.', 'error');
                        } finally {
                            setRowBusy(false);
                        }
                    })();
                }
            }, [iconNode('trash-2', 14)]);

            tbody.appendChild(
                el('tr', null, [
                    el('td', { className: 'dash-td-check' }, [rowCheckbox]),
                    el('td', null, viCellNodes),
                    el('td', null, xdMetaNodes),
                    el('td', null, variantNodes),
                    el('td', null, [
                        el('div', { className: 'dash-pill dash-pill-primary', textContent: formatFriendlyStatus(row.st) }),
                        sourceChips.length > 0 ? el('div', { className: 'dash-chip-row dash-cell-tags' }, sourceChips) : null,
                        cleanTrace ? el('div', { className: 'dash-clamp-1 dash-cell-meta', title: cleanTrace, textContent: cleanTrace }) : null
                    ]),
                    el('td', { className: 'dash-td-actions' }, [
                        el('div', { className: 'dash-row-actions' }, [editBtn, toggleHideBtn, deleteBtn])
                    ])
                ])
            );
        }

        const table = el('table', { className: 'dash-table dash-table-dict' }, [
            el('thead', null, [
                el('tr', null, [
                    el('th', { className: 'dash-th-check' }, [selectAllCheckbox]),
                    el('th', { textContent: 'Tiếng Việt' }),
                    el('th', { textContent: 'Tiếng Xơ Đăng' }),
                    el('th', { textContent: 'Biến thể & Ví dụ' }),
                    el('th', { textContent: 'Kiểm chứng' }),
                    el('th', { textContent: 'Thao tác', style: { textAlign: 'right' } })
                ])
            ]),
            tbody
        ]);

        const pagination = createPaginationBar(
            page,
            totalPages,
            totalItems,
            PAGE_SIZE,
            (nextPage) => {
                ctx.state.tuDienPage = nextPage;
                void loadAndRenderPage(false);
            }
        );

        tableHost.replaceChildren(
            el('div', { className: 'dash-panel dash-panel-flush' }, [
                el('div', { className: 'dash-panel-head' }, [
                    el('h3', { className: 'dash-panel-title', textContent: 'Kho Từ điển chính' }),
                    el('span', { className: 'dash-pill', textContent: `${formatNumber(totalItems)} mục khớp bộ lọc` })
                ]),
                bulkBar,
                el('div', { className: 'dash-table-wrap dash-table-flush' }, [table]),
                pagination
            ])
        );
    };

    const renderLocalPage = (): void => {
        const query = normalizeOrthography(ctx.state.tuDienSearch.trim().toLowerCase());
        const statusFilter = ctx.state.tuDienStatusFilter || 'ALL';
        const kindFilter = ctx.state.tuDienKindFilter;
        const audioOnly = ctx.state.tuDienAudioOnly;
        const healthFilter = ctx.state.tuDienHealthFilter || 'ALL';
        const showHidden = ctx.state.tuDienShowHidden;

        const filtered = localRows.filter((row) => {
            if (!showHidden && row.hidden) return false;
            if (audioOnly && !row.a) return false;
            if (healthFilter === 'MISSING_AUDIO' && row.a) return false;
            if (healthFilter === 'MISSING_PRONUNCIATION' && row.p) return false;
            if (healthFilter === 'MISSING_EXAMPLE' && row.ev) return false;
            if (healthFilter === 'PENDING_REVIEW' && row.st === 'DA_XAC_THUC_DA_NGUON') return false;
            if (kindFilter !== 'ALL' && (row.kind || 'word') !== kindFilter) return false;
            if (statusFilter !== 'ALL' && row.st !== statusFilter) return false;
            if (!query) return true;
            const blob = getLocalSearchIndex().get(row.i) ?? buildSearchBlob(row);
            return blob.includes(query);
        });

        const paged = paginateList(filtered, ctx.state.tuDienPage, PAGE_SIZE);
        ctx.state.tuDienPage = paged.page;
        renderRowsTable(paged.items, paged.page, paged.totalPages, paged.totalItems);
    };

    const loadAndRenderPage = async (forceRefresh: boolean): Promise<void> => {
        const seq = ++pageRequestSeq;
        const useCloud = isSupabaseConfigured() && !usingFallback;

        if (!useCloud) {
            if (!localLoaded) {
                tableHost.replaceChildren(createLoadingBox('Đang tải kho dữ liệu Từ điển chính...'));
                try {
                    await ensureLocalLoaded();
                } catch {
                    if (seq !== pageRequestSeq || !host.isConnected) return;
                    tableHost.replaceChildren(
                        createErrorPanel('Không thể tải dữ liệu Từ điển chính lúc này.', () => {
                            void loadAndRenderPage(true);
                        })
                    );
                    return;
                }
            }
            if (seq !== pageRequestSeq || !host.isConnected) return;
            renderLocalPage();
            return;
        }

        const cacheKey = buildCloudPageCacheKey(ctx);
        const cached = !forceRefresh ? getCachedCloudDictionaryPage(cacheKey) : null;
        if (cached) {
            fallbackBannerHost.replaceChildren();
            ctx.setCloudSyncStatus('synced');
            const totalPages = Math.max(1, Math.ceil(cached.total / PAGE_SIZE));
            const mapped = cached.rows.map((r, idx) => mapSupabaseToTuDienRow(r, idx + 1));
            renderRowsTable(mapped, ctx.state.tuDienPage, totalPages, cached.total);
            return;
        }

        tableHost.replaceChildren(createLoadingBox('Đang tải trang Từ điển từ máy chủ...'));
        try {
            const pageRes = await fetchSupabaseDictionaryPage({
                page: ctx.state.tuDienPage,
                pageSize: PAGE_SIZE,
                search: ctx.state.tuDienSearch,
                kind: ctx.state.tuDienKindFilter,
                status: ctx.state.tuDienStatusFilter,
                audioOnly: ctx.state.tuDienAudioOnly,
                healthFilter: ctx.state.tuDienHealthFilter,
                showHidden: ctx.state.tuDienShowHidden
            });
            if (seq !== pageRequestSeq || ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'entries' || !host.isConnected) {
                return;
            }
            setCachedCloudDictionaryPage(cacheKey, pageRes);
            fallbackBannerHost.replaceChildren();
            ctx.setCloudSyncStatus('synced');
            const totalPages = Math.max(1, Math.ceil(pageRes.total / PAGE_SIZE));
            if (ctx.state.tuDienPage > totalPages) {
                ctx.state.tuDienPage = totalPages;
                void loadAndRenderPage(false);
                return;
            }
            const mapped = pageRes.rows.map((r, idx) => mapSupabaseToTuDienRow(r, idx + 1));
            renderRowsTable(mapped, ctx.state.tuDienPage, totalPages, pageRes.total);
        } catch (err: unknown) {
            if (seq !== pageRequestSeq || ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'entries' || !host.isConnected) {
                return;
            }
            const reason = err instanceof Error ? err.message : 'Lỗi kết nối máy chủ';
            usingFallback = true;
            ctx.setCloudSyncStatus('fallback', reason);
            showFallbackBanner(reason);
            try {
                await ensureLocalLoaded();
                if (seq !== pageRequestSeq || !host.isConnected) return;
                renderLocalPage();
            } catch {
                if (seq !== pageRequestSeq || !host.isConnected) return;
                tableHost.replaceChildren(
                    createErrorPanel('Không thể tải dữ liệu Từ điển chính lúc này.', () => {
                        usingFallback = false;
                        void loadAndRenderPage(true);
                    })
                );
            }
        }
    };

    refreshBtn.addEventListener('click', () => {
        usingFallback = false;
        invalidateCloudDictionaryCache();
        void loadAndRenderPage(true);
    });

    addBtn.addEventListener('click', () => {
        if (!ensureCanEdit()) return;
        openDictionaryEntryModal({
            mode: 'create',
            playingAudioId: ctx.state.playingAudioId,
            playAudio: ctx.playAudio,
            notify: ctx.notify,
            onSubmit: async (values) => {
                if (isSupabaseConfigured() && isAdminAuthenticated()) {
                    await createSupabaseDictionaryEntry({
                        source_index: null,
                        viet: values.viet,
                        ethnic: values.ethnic,
                        entry_kind: values.kind,
                        pronunciation: values.pronunciation,
                        audio_url: values.audioUrl,
                        example_viet: values.exampleViet,
                        example_ethnic: values.exampleEthnic,
                        topic: values.topic,
                        dak_to_variant: values.dakTo,
                        vov4_variant: values.vov4,
                        status: values.status,
                        is_hidden: values.hidden
                    });
                    invalidateCloudDictionaryCache();
                    ctx.setCloudSyncStatus('synced');
                    ctx.refreshAppData('dictionary', { skipPendingCount: true });
                    ctx.notify(`Đã thêm "${values.viet} — ${values.ethnic}" lên máy chủ.`, 'success');
                } else {
                    const localId = -Math.floor(Date.now() % 1_000_000_000);
                    const addedRow: TuDienRow = {
                        i: localId,
                        v: values.viet,
                        x: values.ethnic,
                        kind: values.kind,
                        p: values.pronunciation,
                        a: values.audioUrl,
                        ev: values.exampleViet,
                        ex: values.exampleEthnic,
                        t: values.topic,
                        d: values.dakTo,
                        b: values.vov4,
                        s: [],
                        f: 0,
                        st: values.status,
                        tr: 'Mới thêm trên máy',
                        hidden: values.hidden
                    };
                    ctx.persisted.addedEntries = [addedRow, ...ctx.persisted.addedEntries];
                    ctx.stageEdit('Tu_Dien', values.viet, 'Them_Muc_Moi', '(mới)', `${values.viet} — ${values.ethnic}`, values.topic);
                    await ctx.savePersisted();
                    localRows = [addedRow, ...localRows];
                    localSearchIndex?.set(addedRow.i, buildSearchBlob(addedRow));
                }
                ctx.state.tuDienPage = 1;
                void loadAndRenderPage(true);
            }
        });
    });

    importBtn.addEventListener('click', () => {
        if (!ensureCanEdit()) return;
        openDictionaryImportModal({
            notify: ctx.notify,
            onImport: async (items) => {
                if (isSupabaseConfigured() && isAdminAuthenticated()) {
                    const inserted = await bulkCreateSupabaseDictionaryEntries(
                        items.map((item) => ({
                            source_index: null,
                            viet: item.viet,
                            ethnic: item.ethnic,
                            entry_kind: item.kind,
                            pronunciation: item.pronunciation,
                            audio_url: item.audioUrl,
                            example_viet: item.exampleViet,
                            example_ethnic: item.exampleEthnic,
                            topic: item.topic,
                            dak_to_variant: item.dakTo,
                            vov4_variant: item.vov4,
                            status: item.status,
                            is_hidden: false
                        }))
                    );
                    invalidateCloudDictionaryCache();
                    ctx.setCloudSyncStatus('synced');
                    ctx.refreshAppData('dictionary', { skipPendingCount: true });
                    ctx.notify(`Đã nhập thành công ${formatNumber(inserted)} mục từ lên máy chủ.`, 'success');
                } else {
                    const baseIdx = Date.now();
                    const addedRows: TuDienRow[] = items.map((item, idx) => ({
                        i: -(baseIdx + idx),
                        v: item.viet,
                        x: item.ethnic,
                        kind: item.kind,
                        p: item.pronunciation,
                        a: item.audioUrl,
                        ev: item.exampleViet,
                        ex: item.exampleEthnic,
                        t: item.topic,
                        d: item.dakTo,
                        b: item.vov4,
                        s: [],
                        f: 0,
                        st: item.status,
                        tr: 'Nhập hàng loạt trên máy',
                        hidden: false
                    }));
                    ctx.persisted.addedEntries = [...addedRows, ...ctx.persisted.addedEntries];
                    ctx.stageEdit(
                        'Tu_Dien',
                        `${addedRows.length} mục từ`,
                        'Nhap_Hang_Loat',
                        '(mới)',
                        `Nhập ${addedRows.length} mục từ`,
                        addedRows.slice(0, 3).map((r) => r.v).join(', ')
                    );
                    await ctx.savePersisted();
                    localRows = [...addedRows, ...localRows];
                    for (const row of addedRows) {
                        localSearchIndex?.set(row.i, buildSearchBlob(row));
                    }
                    ctx.notify(`Đã nhập thành công ${formatNumber(addedRows.length)} mục từ trên máy.`, 'success');
                }
                ctx.state.tuDienPage = 1;
                void loadAndRenderPage(true);
            }
        });
    });

    const onSearch = debounce(() => {
        ctx.state.tuDienSearch = searchInput.value;
        ctx.state.tuDienPage = 1;
        void loadAndRenderPage(false);
    }, 180);
    searchInput.addEventListener('input', onSearch);

    kindSelect.addEventListener('change', () => {
        ctx.state.tuDienKindFilter = kindSelect.value as EntryKindFilter;
        ctx.state.tuDienPage = 1;
        void loadAndRenderPage(false);
    });

    statusSelect.addEventListener('change', () => {
        ctx.state.tuDienStatusFilter = statusSelect.value;
        ctx.state.tuDienPage = 1;
        void loadAndRenderPage(false);
    });

    audioToggleBtn.addEventListener('click', () => {
        ctx.state.tuDienAudioOnly = !ctx.state.tuDienAudioOnly;
        audioToggleBtn.classList.toggle('active', ctx.state.tuDienAudioOnly);
        audioToggleBtn.setAttribute('aria-pressed', String(ctx.state.tuDienAudioOnly));
        ctx.state.tuDienPage = 1;
        void loadAndRenderPage(false);
    });

    hiddenToggleBtn.addEventListener('click', () => {
        ctx.state.tuDienShowHidden = !ctx.state.tuDienShowHidden;
        hiddenToggleBtn.classList.toggle('active', ctx.state.tuDienShowHidden);
        hiddenToggleBtn.setAttribute('aria-pressed', String(ctx.state.tuDienShowHidden));
        ctx.state.tuDienPage = 1;
        void loadAndRenderPage(false);
    });

    await loadAndRenderPage(false);
}

async function renderP0SubtabPane(
    host: HTMLElement,
    ctx: DashboardContext,
    onP0CountsChanged: (remaining: number, total: number) => void
): Promise<void> {
    host.replaceChildren(createLoadingBox('Đang tải danh sách mục cần sửa gấp...'));
    try {
        const data = await loadP0QaData();
        let syncWarning = '';
        if (isSupabaseConfigured() && isAdminAuthenticated()) {
            try {
                const remoteReviews = await fetchSupabaseP0Reviews();
                for (const review of remoteReviews) {
                    if (review.resolved && review.ethnic_fixed) {
                        ctx.persisted.p0Fixed[String(review.id)] = review.ethnic_fixed;
                    }
                }
                ctx.setCloudSyncStatus('synced');
            } catch (err: unknown) {
                syncWarning = err instanceof Error
                    ? err.message
                    : 'Không thể đồng bộ trạng thái sửa gấp từ máy chủ.';
                ctx.setCloudSyncStatus('fallback', syncWarning);
            }
        }
        if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'p0' || !host.isConnected) return;

        ctx.setP0TotalCount(data.p0.length);
        const warningHost = el('div');
        if (syncWarning) {
            warningHost.appendChild(
                el('div', { className: 'dash-warn-banner dash-fallback-banner' }, [
                    iconNode('alert-triangle', 16),
                    el('span', { textContent: `Đang dùng trạng thái lưu trên máy (${syncWarning})` }),
                    el('button', {
                        type: 'button',
                        className: 'dash-btn dash-btn-sm',
                        onClick: () => {
                            void renderP0SubtabPane(host, ctx, onP0CountsChanged);
                        }
                    }, [iconNode('refresh-cw', 13), el('span', { textContent: 'Thử tải lại' })])
                ])
            );
        }

        const inner = el('div');
        const refresh = (): void => {
            const resolved = data.p0.filter((item) => ctx.persisted.p0Fixed[String(item.id)] !== undefined).length;
            onP0CountsChanged(Math.max(0, data.p0.length - resolved), data.p0.length);
            renderP0Section(inner, data.p0, ctx, refresh);
        };
        host.replaceChildren(warningHost, inner);
        refresh();
    } catch {
        if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'p0' || !host.isConnected) return;
        host.replaceChildren(
            createErrorPanel('Không thể tải danh sách mục cần sửa gấp.', () => {
                void renderP0SubtabPane(host, ctx, onP0CountsChanged);
            })
        );
    }
}

export async function renderTuDienTab(container: HTMLElement, ctx: DashboardContext): Promise<void> {
    const headerActionSlot = el('div', { className: 'dash-chip-row' });

    const header = el('div', { className: 'dash-view-head' }, [
        el('div', null, [
            el('h2', { className: 'dash-view-title', textContent: 'Kho Từ điển' }),
            el('p', {
                className: 'dash-view-desc',
                textContent: 'Quản lý từ đơn, cụm từ, câu; xử lý mục lỗi và bổ sung từ mới từ báo VOV4.'
            })
        ]),
        headerActionSlot
    ]);

    const initialP0Total = ctx.state.p0TotalCount ?? ctx.overview?.sheetCounts?.Loi_P0_Can_Sua ?? 0;
    const initialP0Fixed = Math.min(initialP0Total, Object.keys(ctx.persisted.p0Fixed).length);
    const initialP0Remaining = Math.max(0, initialP0Total - initialP0Fixed);

    const formatP0TabLabel = (remaining: number, total: number): string => {
        if (total <= 0) return 'Sửa gấp';
        return `Sửa gấp (${formatNumber(remaining)}/${formatNumber(total)})`;
    };

    const subtabDefs: Array<{ id: DictionarySubTabId; label: string }> = [
        { id: 'entries', label: 'Kho Từ điển & Thêm mới' },
        { id: 'p0', label: formatP0TabLabel(initialP0Remaining, initialP0Total) },
        { id: 'kwic', label: 'Chốt từ mới báo VOV4' }
    ];

    const subtabsBar = el('div', {
        className: 'dash-subtabs dash-subtabs-dict',
        role: 'tablist',
        'aria-label': 'Phân mục Kho Từ điển'
    });
    const legacyToolsGroup = el('div', {
        className: 'dash-legacy-tools-group'
    });
    const legacyToggleBtn = el(
        'button',
        {
            type: 'button',
            className: 'dash-btn dash-btn-sm dash-legacy-toggle-btn',
            'aria-expanded': String(ctx.state.dictToolsExpanded || ctx.state.dictSubTab !== 'entries'),
            onClick: () => {
                ctx.state.dictToolsExpanded = !ctx.state.dictToolsExpanded;
                syncLegacyToolsVisibility();
            }
        },
        [iconNode('sliders', 14), el('span', { textContent: 'Dọn dữ liệu gốc' })]
    );
    const subtabHost = el('div', {
        id: 'dashDictTabPanel',
        className: 'dash-stack-md',
        role: 'tabpanel',
        'aria-labelledby': `dashDictTab-${ctx.state.dictSubTab}`
    });

    const tabButtons: HTMLButtonElement[] = [];

    const syncLegacyToolsVisibility = (): void => {
        const expanded = ctx.state.dictToolsExpanded || ctx.state.dictSubTab !== 'entries';
        legacyToolsGroup.classList.toggle('expanded', expanded);
        legacyToggleBtn.setAttribute('aria-expanded', String(expanded));
    };

    const updateP0TabLabel = (remaining: number, total: number): void => {
        const p0Btn = tabButtons[1];
        if (p0Btn) {
            p0Btn.textContent = formatP0TabLabel(remaining, total);
        }
    };

    const renderActiveSubtab = (): void => {
        tabButtons.forEach((btn, idx) => {
            const isActive = subtabDefs[idx].id === ctx.state.dictSubTab;
            btn.className = isActive ? 'dash-subtab active' : 'dash-subtab';
            btn.setAttribute('aria-selected', String(isActive));
            btn.tabIndex = isActive ? 0 : -1;
        });
        syncLegacyToolsVisibility();
        subtabHost.setAttribute('aria-labelledby', `dashDictTab-${ctx.state.dictSubTab}`);

        if (ctx.state.dictSubTab === 'p0') {
            headerActionSlot.replaceChildren();
            void renderP0SubtabPane(subtabHost, ctx, updateP0TabLabel);
            return;
        }
        if (ctx.state.dictSubTab === 'kwic') {
            headerActionSlot.replaceChildren();
            void renderKwicSection(subtabHost, ctx);
            return;
        }
        void renderDictionaryCrudPane(subtabHost, headerActionSlot, ctx);
    };

    for (const def of subtabDefs) {
        const isActive = def.id === ctx.state.dictSubTab;
        const btn = el('button', {
            id: `dashDictTab-${def.id}`,
            className: isActive ? 'dash-subtab active' : 'dash-subtab',
            type: 'button',
            role: 'tab',
            'aria-selected': String(isActive),
            'aria-controls': 'dashDictTabPanel',
            tabIndex: isActive ? 0 : -1,
            textContent: def.label,
            onClick: () => {
                if (ctx.state.dictSubTab !== def.id) {
                    ctx.state.dictSubTab = def.id;
                    if (def.id !== 'entries') {
                        ctx.state.dictToolsExpanded = true;
                    }
                    renderActiveSubtab();
                }
            }
        });
        tabButtons.push(btn);
        if (def.id === 'entries') {
            subtabsBar.appendChild(btn);
        } else {
            legacyToolsGroup.appendChild(btn);
        }
    }
    subtabsBar.appendChild(legacyToggleBtn);
    subtabsBar.appendChild(legacyToolsGroup);

    wireSubtabListKeyboard(subtabsBar, (idx) => {
        const def = subtabDefs[idx];
        if (def && ctx.state.dictSubTab !== def.id) {
            ctx.state.dictSubTab = def.id;
            renderActiveSubtab();
        }
    });

    container.replaceChildren(header, subtabsBar, subtabHost);
    renderActiveSubtab();
}
