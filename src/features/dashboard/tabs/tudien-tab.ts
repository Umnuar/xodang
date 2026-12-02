import {
    createSupabaseDictionaryEntry,
    deleteSupabaseDictionaryEntry,
    fetchSupabaseDictionaryEntries,
    isAdminAuthenticated,
    isSupabaseConfigured,
    updateSupabaseDictionaryEntry,
    type SupabaseDictionaryRow
} from '@/services/supabase.service';
import type {
    DashboardContext,
    DictionarySubTabId,
    EntryKindFilter,
    TuDienRow
} from '../dashboard-types';
import {
    ENTRY_KIND_LABELS,
    SOURCE_CODE_LABELS,
    TUDIEN_STATUS_LABELS,
    formatFriendlyEntryKind,
    formatFriendlyStatus
} from '../dashboard-labels';
import {
    loadP0QaData,
    loadTuDienData,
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
    iconNode
} from '../dashboard-dom';
import { humanizeTrace, openDashboardConfirmModal } from '../dashboard-shared';
import { inferEntryKindFromText, openDictionaryEntryModal } from './dictionary-modal';
import { renderP0Section } from './p0-section';
import { renderKwicSection } from './kwic-tab';

const PAGE_SIZE = 40;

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

function mergeRowsWithCloudAndLocal(
    baseRows: TuDienRow[],
    sbRows: SupabaseDictionaryRow[],
    ctx: DashboardContext
): TuDienRow[] {
    let working: TuDienRow[];

    if (sbRows.length >= Math.max(100, Math.floor(baseRows.length * 0.5))) {
        const baseByIdx = new Map<number, TuDienRow>();
        for (const r of baseRows) {
            baseByIdx.set(r.i, r);
        }
        working = sbRows.map((sb, idx) => {
            const mapped = mapSupabaseToTuDienRow(sb, idx + 1);
            const orig = sb.source_index !== null ? baseByIdx.get(sb.source_index) : undefined;
            if (orig) {
                mapped.s = orig.s;
                mapped.f = orig.f;
                mapped.tr = orig.tr;
            }
            return mapped;
        });
        working.sort((a, b) => {
            const aCustom = a.i < 0 ? 1 : 0;
            const bCustom = b.i < 0 ? 1 : 0;
            if (aCustom !== bCustom) return bCustom - aCustom;
            return a.i - b.i;
        });
    } else {
        const sbBySource = new Map<number, SupabaseDictionaryRow>();
        const sbExtras: TuDienRow[] = [];
        sbRows.forEach((sb, idx) => {
            if (sb.source_index !== null && sb.source_index !== undefined) {
                sbBySource.set(sb.source_index, sb);
            } else {
                sbExtras.push(mapSupabaseToTuDienRow(sb, idx + 1));
            }
        });

        working = baseRows.map((row) => {
            const matched = sbBySource.get(row.i);
            if (!matched) {
                return {
                    ...row,
                    kind: row.kind || inferEntryKindFromText(row.v, row.x)
                };
            }
            const merged = mapSupabaseToTuDienRow(matched, row.i);
            merged.s = row.s;
            merged.f = row.f;
            merged.tr = row.tr;
            return merged;
        });

        if (sbExtras.length > 0) {
            working = [...sbExtras.reverse(), ...working];
        }
    }

    const withLocal = [...ctx.persisted.addedEntries, ...working];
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

async function renderDictionaryCrudPane(
    host: HTMLElement,
    headerActionSlot: HTMLElement,
    ctx: DashboardContext
): Promise<void> {
    headerActionSlot.replaceChildren();
    host.replaceChildren(createLoadingBox('Đang tải kho dữ liệu Từ điển chính...'));

    let baseRows: TuDienRow[];
    let sbRows: SupabaseDictionaryRow[] = [];
    try {
        baseRows = await loadTuDienData();
        if (isSupabaseConfigured()) {
            sbRows = await fetchSupabaseDictionaryEntries().catch(() => []);
        }
    } catch {
        if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'entries' || !host.isConnected) return;
        host.replaceChildren(
            createErrorPanel('Không thể tải dữ liệu Từ điển chính lúc này.', () => {
                void renderDictionaryCrudPane(host, headerActionSlot, ctx);
            })
        );
        return;
    }

    if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'entries' || !host.isConnected) return;

    let rows = mergeRowsWithCloudAndLocal(baseRows, sbRows, ctx);

    const searchInput = el('input', {
        className: 'dash-input',
        type: 'search',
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

    const addBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-primary'
    }, [iconNode('plus', 15), el('span', { textContent: 'Thêm từ / cụm từ / câu' })]);

    headerActionSlot.replaceChildren(addBtn);

    const tableHost = el('div');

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

    addBtn.addEventListener('click', () => {
        if (!ensureCanEdit()) return;
        openDictionaryEntryModal({
            mode: 'create',
            playAudio: ctx.playAudio,
            notify: ctx.notify,
            onSubmit: async (values) => {
                if (isSupabaseConfigured() && isAdminAuthenticated()) {
                    const created = await createSupabaseDictionaryEntry({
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
                    rows = [mapSupabaseToTuDienRow(created, 0), ...rows];
                    ctx.refreshAppData('dictionary');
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
                    rows = [addedRow, ...rows];
                }
                ctx.state.tuDienPage = 1;
                renderTable();
            }
        });
    });

    const renderTable = (): void => {
        const query = normalizeOrthography(ctx.state.tuDienSearch.trim().toLowerCase());
        const statusFilter = ctx.state.tuDienStatusFilter || 'ALL';
        const kindFilter = ctx.state.tuDienKindFilter;
        const audioOnly = ctx.state.tuDienAudioOnly;
        const showHidden = ctx.state.tuDienShowHidden;

        const filtered = rows.filter((row) => {
            if (!showHidden && row.hidden) return false;
            if (audioOnly && !row.a) return false;
            if (kindFilter !== 'ALL' && (row.kind || 'word') !== kindFilter) return false;
            if (statusFilter !== 'ALL' && row.st !== statusFilter) return false;
            if (!query) return true;
            const haystack = normalizeOrthography(
                `${row.v} ${row.x} ${row.p} ${row.d} ${row.b} ${row.t} ${row.ev} ${row.ex}`.toLowerCase()
            );
            return haystack.includes(query);
        });

        if (filtered.length === 0) {
            tableHost.replaceChildren(
                createEmptyBox('Không tìm thấy mục từ phù hợp', 'Thử thay đổi từ khóa hoặc bỏ bớt điều kiện lọc.')
            );
            return;
        }

        const paged = paginateList(filtered, ctx.state.tuDienPage, PAGE_SIZE);
        ctx.state.tuDienPage = paged.page;

        const tbody = el('tbody');
        for (const row of paged.items) {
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
                            className: isPlaying ? 'dash-audio-pill playing' : 'dash-audio-pill',
                            type: 'button',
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
                    textContent: SOURCE_CODE_LABELS[code] || 'Nguồn bổ sung'
                })
            );
            if (extraSourceCount > 0) {
                sourceChips.push(
                    el('span', {
                        className: 'dash-pill',
                        title: sources.map((code) => SOURCE_CODE_LABELS[code] || code).join(', '),
                        textContent: `+${extraSourceCount}`
                    })
                );
            }
            const cleanTrace = humanizeTrace(row.tr);

            const editBtn = el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-secondary dash-btn-sm',
                title: 'Sửa đầy đủ 10 cột',
                onClick: () => {
                    if (!ensureCanEdit()) return;
                    openDictionaryEntryModal({
                        mode: 'edit',
                        initial: row,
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
                                ctx.refreshAppData('dictionary');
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
                            renderTable();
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
                    void (async () => {
                        if (!ensureCanEdit()) return;
                        const nextHidden = !row.hidden;
                        if (isSupabaseConfigured() && isAdminAuthenticated()) {
                            try {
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
                                ctx.refreshAppData('dictionary');
                            } catch (err: unknown) {
                                ctx.notify(err instanceof Error ? err.message : 'Không thể đổi trạng thái ẩn.', 'error');
                                return;
                            }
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
                        renderTable();
                    })();
                }
            }, [iconNode(row.hidden ? 'eye' : 'eye-off', 14)]);

            const deleteBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm dash-icon-btn-danger',
                title: 'Xóa mục từ này',
                'aria-label': `Xóa ${row.v}`,
                onClick: () => {
                    void (async () => {
                        if (!ensureCanEdit()) return;
                        const ok = await openDashboardConfirmModal({
                            title: 'Xóa mục Từ điển?',
                            message: `Xóa "${row.v} — ${row.x}" khỏi kho Từ điển?`,
                            confirmLabel: 'Xóa mục từ',
                            danger: true
                        });
                        if (!ok) return;
                        if (isSupabaseConfigured() && isAdminAuthenticated()) {
                            try {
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
                                ctx.refreshAppData('dictionary');
                            } catch (err: unknown) {
                                ctx.notify(err instanceof Error ? err.message : 'Không thể xóa mục này.', 'error');
                                return;
                            }
                        } else {
                            ctx.persisted.addedEntries = ctx.persisted.addedEntries.filter((x) => x.i !== row.i);
                            ctx.persisted.tuDienEdits[row.i] = {
                                ...(ctx.persisted.tuDienEdits[row.i] || { dakTo: row.d, status: row.st }),
                                deleted: true
                            };
                            ctx.stageEdit('Tu_Dien', row.v, 'Xoa_Muc', `${row.v} — ${row.x}`, '(đã xóa)', row.t);
                            await ctx.savePersisted();
                        }
                        rows = rows.filter((r) => r.i !== row.i);
                        ctx.notify(`Đã xóa "${row.v}".`, 'info');
                        renderTable();
                    })();
                }
            }, [iconNode('trash-2', 14)]);

            tbody.appendChild(
                el('tr', null, [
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
            paged.page,
            paged.totalPages,
            paged.totalItems,
            paged.pageSize,
            (nextPage) => {
                ctx.state.tuDienPage = nextPage;
                renderTable();
            }
        );

        tableHost.replaceChildren(
            el('div', { className: 'dash-panel dash-panel-flush' }, [
                el('div', { className: 'dash-panel-head' }, [
                    el('h3', { className: 'dash-panel-title', textContent: 'Kho Từ điển chính' }),
                    el('span', { className: 'dash-pill', textContent: `${formatNumber(filtered.length)} mục khớp bộ lọc` })
                ]),
                el('div', { className: 'dash-table-wrap dash-table-flush' }, [table]),
                pagination
            ])
        );
    };

    const onSearch = debounce(() => {
        ctx.state.tuDienSearch = searchInput.value;
        ctx.state.tuDienPage = 1;
        renderTable();
    }, 180);
    searchInput.addEventListener('input', onSearch);

    kindSelect.addEventListener('change', () => {
        ctx.state.tuDienKindFilter = kindSelect.value as EntryKindFilter;
        ctx.state.tuDienPage = 1;
        renderTable();
    });

    statusSelect.addEventListener('change', () => {
        ctx.state.tuDienStatusFilter = statusSelect.value;
        ctx.state.tuDienPage = 1;
        renderTable();
    });

    audioToggleBtn.addEventListener('click', () => {
        ctx.state.tuDienAudioOnly = !ctx.state.tuDienAudioOnly;
        audioToggleBtn.classList.toggle('active', ctx.state.tuDienAudioOnly);
        audioToggleBtn.setAttribute('aria-pressed', String(ctx.state.tuDienAudioOnly));
        ctx.state.tuDienPage = 1;
        renderTable();
    });

    hiddenToggleBtn.addEventListener('click', () => {
        ctx.state.tuDienShowHidden = !ctx.state.tuDienShowHidden;
        hiddenToggleBtn.classList.toggle('active', ctx.state.tuDienShowHidden);
        hiddenToggleBtn.setAttribute('aria-pressed', String(ctx.state.tuDienShowHidden));
        ctx.state.tuDienPage = 1;
        renderTable();
    });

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

    host.replaceChildren(filterBar, tableHost);
    renderTable();
}

async function renderP0SubtabPane(host: HTMLElement, ctx: DashboardContext): Promise<void> {
    host.replaceChildren(createLoadingBox('Đang tải 29 mục cần sửa gấp...'));
    try {
        const data = await loadP0QaData();
        if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'p0' || !host.isConnected) return;
        const inner = el('div');
        const refresh = (): void => {
            renderP0Section(inner, data.p0, ctx, refresh);
        };
        host.replaceChildren(inner);
        refresh();
    } catch {
        if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'p0' || !host.isConnected) return;
        host.replaceChildren(
            createErrorPanel('Không thể tải danh sách mục cần sửa gấp.', () => {
                void renderP0SubtabPane(host, ctx);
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

    const subtabDefs: Array<{ id: DictionarySubTabId; label: string }> = [
        { id: 'entries', label: 'Kho Từ điển & Thêm mới' },
        { id: 'p0', label: 'Sửa gấp (29 lỗi)' },
        { id: 'kwic', label: 'Chốt từ mới báo VOV4' }
    ];

    const subtabsBar = el('div', { className: 'dash-subtabs' });
    const subtabHost = el('div', { className: 'dash-stack-md' });

    const renderActiveSubtab = (): void => {
        Array.from(subtabsBar.children).forEach((btn, idx) => {
            btn.className = subtabDefs[idx].id === ctx.state.dictSubTab
                ? 'dash-subtab active'
                : 'dash-subtab';
        });

        if (ctx.state.dictSubTab === 'p0') {
            headerActionSlot.replaceChildren();
            void renderP0SubtabPane(subtabHost, ctx);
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
        const btn = el('button', {
            className: 'dash-subtab',
            type: 'button',
            textContent: def.label,
            onClick: () => {
                if (ctx.state.dictSubTab !== def.id) {
                    ctx.state.dictSubTab = def.id;
                    renderActiveSubtab();
                }
            }
        });
        subtabsBar.appendChild(btn);
    }

    container.replaceChildren(header, subtabsBar, subtabHost);
    renderActiveSubtab();
}
