import {
    bulkCreateSupabaseDictionaryEntries,
    bulkDeleteSupabaseDictionaryEntries,
    bulkUpdateSupabaseDictionaryEntries,
    createSupabaseDictionaryEntry,
    deleteSupabaseDictionaryEntry,
    deleteSupabaseStorageAudio,
    extractAudioStoragePathFromUrl,
    fetchSupabaseDictionaryEntryById,
    fetchSupabaseDictionaryPage,
    fetchSupabaseP0Reviews,
    findSupabaseDictionaryBySourceIndex,
    findSupabaseDictionaryDuplicate,
    isAdminAuthenticated,
    isSupabaseConfigured,
    updateSupabaseDictionaryAudio,
    updateSupabaseDictionaryEntry,
    uploadDictionaryEntryAudio,
    type SupabaseDictionaryRow
} from '@/services/supabase-admin.service';
import type {
    DashboardContext,
    DictionaryHealthFilter,
    DictionarySubTabId,
    EntryKindFilter,
    TuDienEdit,
    TuDienRow
} from '../dashboard-types';
import {
    ENTRY_KIND_LABELS,
    STANDARD_TOPICS,
    TUDIEN_STATUS_LABELS,
    formatFriendlyEntryKind,
    formatFriendlyStatus,
    formatShortEntryKind,
    formatShortStatus,
    getStatusPillTone
} from '../dashboard-labels';
import {
    deleteLocalEntryAudio,
    getLocalEntryAudioRecord,
    isLocalAudioRef,
    saveLocalEntryAudio
} from '../dashboard-audio-store';
import {
    getCachedCloudDictionaryPage,
    invalidateCloudDictionaryCache,
    loadP0OnlyData,
    loadTuDienData,
    normalizeOrthography,
    paginateList,
    setCachedCloudDictionaryPage,
    updateCachedCloudDictionaryRowAudio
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
    openDashboardConfirmModal,
    wireSubtabListKeyboard
} from '../dashboard-shared';
import { saveDashboardStateDurable } from '../dashboard-store';
import {
    openEntryAudioRecorderModal,
    removeEntryAudio
} from './audio-recorder-modal';
import { renderAudioStudioPanel, type AudioStudioHandle } from './audio-studio-section';
import { openDictionaryDetailDrawer } from './dictionary-detail-drawer';
import { inferEntryKindFromText, openDictionaryEntryModal } from './dictionary-modal';
import { openDictionaryImportModal } from './dictionary-import-modal';
import { renderP0Section } from './p0-section';
import { renderKwicSection } from './kwic-tab';

const DESKTOP_PAGE_SIZE = 40;
const MOBILE_PAGE_SIZE = 20;
const STUDIO_BATCH_SIZE = 40;
function getPageSize(): number {
    return typeof window !== 'undefined' && window.innerWidth <= 720 ? MOBILE_PAGE_SIZE : DESKTOP_PAGE_SIZE;
}
const BASE_SEARCH_BLOB_CACHE = new WeakMap<TuDienRow[], Map<number, string>>();
let activeLocalAudioSyncInFlight = false;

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

function mapSupabaseToTuDienRow(row: SupabaseDictionaryRow, fallbackIdx: number, ctx: DashboardContext): TuDienRow {
    const rowIdx = row.source_index ?? -(row.id || fallbackIdx);
    const localEdit = ctx.persisted.tuDienEdits[rowIdx];
    const serverAudio = (row.audio_url || '').trim();
    const pendingLocalAudio = isLocalAudioRef(localEdit?.audioUrl) ? (localEdit?.audioUrl || '').trim() : '';
    return {
        i: rowIdx,
        sbId: row.id,
        v: row.viet || '',
        x: row.ethnic || '',
        kind: row.entry_kind || inferEntryKindFromText(row.viet || '', row.ethnic || ''),
        p: row.pronunciation || '',
        a: serverAudio || pendingLocalAudio,
        ev: row.example_viet || '',
        ex: row.example_ethnic || '',
        t: row.topic || '',
        d: row.dak_to_variant || '',
        b: row.vov4_variant || '',
        s: row.source_index ? ['TUDIEN_APP'] : [],
        f: 0,
        st: row.status || 'DA_XAC_THUC_DA_NGUON',
        tr: row.source_index ? '' : 'Cập nhật trên máy chủ',
        note:
            typeof row.review_notes === 'string' && row.review_notes.length > 0
                ? row.review_notes
                : (localEdit?.reviewNote || ''),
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
            note: edit.reviewNote ?? row.note,
            hidden: edit.hidden ?? row.hidden
        });
    }
    return resolved;
}

function buildSearchBlob(row: TuDienRow): string {
    return normalizeOrthography(
        `${row.v} ${row.x} ${row.p} ${row.d} ${row.b} ${row.t} ${row.ev} ${row.ex} ${row.note || ''}`.toLowerCase()
    );
}

function rankHeadwordMatch(row: TuDienRow, query: string): number {
    const headwords = [row.v, row.x, row.d, row.b].map((value) =>
        normalizeOrthography((value || '').trim().toLowerCase())
    );
    if (headwords.includes(query)) return 2;
    return headwords.some((value) => value.startsWith(query)) ? 1 : 0;
}

function buildCloudPageCacheKey(ctx: DashboardContext, pageSize: number): string {
    return JSON.stringify([
        ctx.state.tuDienPage,
        pageSize,
        ctx.state.tuDienSearch.trim().toLowerCase(),
        ctx.state.tuDienKindFilter,
        ctx.state.tuDienStatusFilter || 'ALL',
        ctx.state.tuDienTopicFilter || 'ALL',
        ctx.state.tuDienAudioOnly,
        ctx.state.tuDienHealthFilter || 'ALL',
        ctx.state.tuDienShowHidden
    ]);
}

async function renderDictionaryCrudPane(
    host: HTMLElement,
    headerActionSlot: HTMLElement,
    ctx: DashboardContext,
    onCleanupRegister: (fn: () => void) => void
): Promise<void> {
    headerActionSlot.replaceChildren();

    let activeStudio: AudioStudioHandle | null = null;
    let studioDirty = false;
    const flushAfterStudioIfDirty = (shouldReloadTable: boolean): void => {
        if (!studioDirty) return;
        studioDirty = false;
        invalidateCloudDictionaryCache();
        if (isSupabaseConfigured() && isAdminAuthenticated()) {
            ctx.refreshAppData('dictionary', { skipPendingCount: true });
        }
        if (
            shouldReloadTable &&
            host.isConnected &&
            ctx.state.activeTab === 'dictionary' &&
            ctx.state.dictSubTab === 'entries'
        ) {
            void loadAndRenderPage(true);
        }
    };
    const teardownStudio = (shouldReloadTable = false): void => {
        if (activeStudio) {
            if (activeStudio.getRecordedCount() > 0) {
                studioDirty = true;
            }
            activeStudio.destroy();
            activeStudio = null;
        }
        flushAfterStudioIfDirty(shouldReloadTable);
    };
    onCleanupRegister(() => teardownStudio(false));

    const searchInput = el('input', {
        className: 'dash-input',
        type: 'search',
        'aria-label': 'Tìm mục từ trong kho từ điển',
        placeholder: 'Tìm tiếng Việt, tiếng Xơ Đăng, phiên âm hoặc chủ đề...'
    });
    searchInput.value = ctx.state.tuDienSearch;

    const topicSelect = el('select', { className: 'dash-select', 'aria-label': 'Lọc theo chủ đề' });
    const populateTopicOptions = (extraTopics: string[] = []): void => {
        const currentVal = ctx.state.tuDienTopicFilter || 'ALL';
        const allTopics = Array.from(new Set([...STANDARD_TOPICS, ...extraTopics].map((t) => t.trim())))
            .filter((topic) => topic &&
                !/^[a-z0-9_]*_[a-z0-9_]*$/i.test(topic) &&
                !/(?:<[-=]>|↔|⇔)/u.test(topic) &&
                !/^Vần\s+\p{L}$/iu.test(topic))
            .sort((a, b) => a.localeCompare(b, 'vi'));
        topicSelect.replaceChildren();
        const allOpt = el('option', { textContent: 'Mọi chủ đề' });
        allOpt.value = 'ALL';
        allOpt.selected = currentVal === 'ALL';
        topicSelect.appendChild(allOpt);
        for (const topic of allTopics) {
            const opt = el('option', { textContent: topic });
            opt.value = topic;
            opt.selected = currentVal === topic;
            topicSelect.appendChild(opt);
        }
    };
    populateTopicOptions();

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

    const statusSelect = el('select', { className: 'dash-select', 'aria-label': 'Lọc trạng thái xác thực' });
    const statusOptions: Array<[string, string]> = [
        ['ALL', 'Mọi trạng thái'],
        ...Object.entries(TUDIEN_STATUS_LABELS)
    ];
    for (const [val, label] of statusOptions) {
        const opt = el('option', { textContent: label });
        opt.value = val;
        opt.selected = (ctx.state.tuDienStatusFilter || 'ALL') === val;
        statusSelect.appendChild(opt);
    }

    const studioToggleBtn = el('button', {
        type: 'button',
        className: ctx.state.tuDienStudioMode ? 'dash-btn dash-btn-record dash-btn-sm' : 'dash-btn dash-btn-secondary dash-btn-sm',
        'aria-pressed': String(ctx.state.tuDienStudioMode)
    }, [
        iconNode('mic', 14),
        el('span', { textContent: ctx.state.tuDienStudioMode ? 'Đang mở Phòng thu' : 'Thu âm nhanh' })
    ]);

    const syncLocalAudioBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-secondary dash-btn-sm dash-sync-local-btn',
        style: { display: 'none' }
    }, [iconNode('upload', 14), el('span', { textContent: 'Đồng bộ bản thu cục bộ' })]);

    const refreshBtn = el('button', {
        type: 'button',
        className: 'dash-icon-btn dash-icon-btn-sm',
        title: 'Làm mới danh sách',
        'aria-label': 'Làm mới danh sách'
    }, [iconNode('refresh-cw', 14)]);

    const importBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-sm'
    }, [iconNode('upload', 14), el('span', { textContent: 'Nhập hàng loạt' })]);

    const addBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-primary dash-btn-sm'
    }, [iconNode('plus', 15), el('span', { textContent: 'Thêm từ / cụm từ / câu' })]);

    headerActionSlot.replaceChildren(syncLocalAudioBtn, studioToggleBtn, importBtn, refreshBtn, addBtn);

    const fallbackBannerHost = el('div');
    const studioHost = el('div');
    const tableHost = el('div');

    const healthFilterDefs: Array<{ id: DictionaryHealthFilter; label: string }> = [
        { id: 'MISSING_AUDIO', label: 'Thiếu giọng đọc' },
        { id: 'MISSING_PRONUNCIATION', label: 'Thiếu phiên âm' },
        { id: 'MISSING_EXAMPLE', label: 'Thiếu ví dụ' },
        { id: 'PENDING_REVIEW', label: 'Cần kiểm duyệt' }
    ];

    const audioOnlyChip = el('button', {
        type: 'button',
        className: ctx.state.tuDienAudioOnly ? 'dash-toggle-chip active' : 'dash-toggle-chip',
        'aria-pressed': String(ctx.state.tuDienAudioOnly)
    }, [iconNode('volume-2', 13), el('span', { textContent: 'Đã có giọng đọc' })]);

    const hiddenChip = el('button', {
        type: 'button',
        className: ctx.state.tuDienShowHidden ? 'dash-toggle-chip active' : 'dash-toggle-chip',
        'aria-pressed': String(ctx.state.tuDienShowHidden)
    }, [iconNode('eye', 13), el('span', { textContent: 'Hiện mục đã ẩn' })]);

    const healthButtons: Array<{ id: DictionaryHealthFilter; btn: HTMLButtonElement }> = [];
    const syncFilterChipsUi = (): void => {
        for (const item of healthButtons) {
            const active = ctx.state.tuDienHealthFilter === item.id;
            item.btn.className = active ? 'dash-toggle-chip active' : 'dash-toggle-chip';
            item.btn.setAttribute('aria-pressed', String(active));
        }
        audioOnlyChip.className = ctx.state.tuDienAudioOnly ? 'dash-toggle-chip active' : 'dash-toggle-chip';
        audioOnlyChip.setAttribute('aria-pressed', String(ctx.state.tuDienAudioOnly));
        hiddenChip.className = ctx.state.tuDienShowHidden ? 'dash-toggle-chip active' : 'dash-toggle-chip';
        hiddenChip.setAttribute('aria-pressed', String(ctx.state.tuDienShowHidden));
        studioToggleBtn.className = ctx.state.tuDienStudioMode
            ? 'dash-btn dash-btn-record dash-btn-sm'
            : 'dash-btn dash-btn-secondary dash-btn-sm';
        studioToggleBtn.setAttribute('aria-pressed', String(ctx.state.tuDienStudioMode));
        studioToggleBtn.replaceChildren(
            iconNode('mic', 14),
            el('span', { textContent: ctx.state.tuDienStudioMode ? 'Đang mở Phòng thu' : 'Thu âm nhanh' })
        );
    };

    const healthChipsRow = el(
        'div',
        { className: 'dash-health-chips', role: 'group', 'aria-label': 'Lọc nhanh kho từ điển' },
        [
            el('span', { className: 'dash-health-chips-label', textContent: 'Lọc nhanh:' }),
            ...healthFilterDefs.map((def, idx) => {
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
                            }
                            ctx.state.tuDienPage = 1;
                            syncFilterChipsUi();
                            void loadAndRenderPage(false);
                        }
                    },
                    [el('span', { textContent: def.label })]
                );
                healthButtons.push({ id: def.id, btn });
                return idx === 0 ? [btn, audioOnlyChip] : btn;
            }),
            hiddenChip
        ]
    );

    const filterBar = el('div', { className: 'dash-filter-bar dash-dict-filter-bar' }, [
        el('div', { className: 'dash-search-wrap' }, [
            iconNode('search', 15, 'lucide-icon dash-search-icon'),
            searchInput
        ]),
        topicSelect,
        kindSelect,
        statusSelect
    ]);

    host.replaceChildren(fallbackBannerHost, filterBar, healthChipsRow, studioHost, tableHost);

    let baseRowsRef: TuDienRow[] | null = null;
    let localRows: TuDienRow[] = [];
    let localSearchIndex: Map<number, string> | null = null;
    let localLoaded = false;
    let usingFallback = false;
    let pageRequestSeq = 0;
    let currentVisibleRows: TuDienRow[] = [];
    let currentPageNum = 1;
    let currentTotalPages = 1;
    let currentTotalItems = 0;
    let collectedTopics: string[] = [];

    interface PendingLocalAudioItem {
        rowIdx: number;
        localAudioId: string;
        edit?: TuDienEdit;
        addedEntry?: TuDienRow;
    }

    const collectPendingLocalAudioItems = (): PendingLocalAudioItem[] => {
        const items: PendingLocalAudioItem[] = [];
        const seenRowIdx = new Set<number>();
        const addedByIdx = new Map<number, TuDienRow>();
        for (const entry of ctx.persisted.addedEntries) {
            addedByIdx.set(entry.i, entry);
        }

        for (const [key, edit] of Object.entries(ctx.persisted.tuDienEdits)) {
            if (!edit || edit.deleted || !isLocalAudioRef(edit.audioUrl)) continue;
            const rowIdx = Number(key);
            if (!Number.isFinite(rowIdx)) continue;
            seenRowIdx.add(rowIdx);
            items.push({
                rowIdx,
                localAudioId: (edit.audioUrl || '').trim(),
                edit,
                addedEntry: addedByIdx.get(rowIdx)
            });
        }

        for (const entry of ctx.persisted.addedEntries) {
            if (seenRowIdx.has(entry.i) || !isLocalAudioRef(entry.a)) continue;
            seenRowIdx.add(entry.i);
            items.push({
                rowIdx: entry.i,
                localAudioId: entry.a.trim(),
                addedEntry: entry
            });
        }

        return items;
    };

    const refreshLocalSyncButton = (progressText?: string): void => {
        const pending = collectPendingLocalAudioItems();
        if (pending.length === 0 && !activeLocalAudioSyncInFlight) {
            syncLocalAudioBtn.style.display = 'none';
            syncLocalAudioBtn.disabled = false;
            return;
        }
        syncLocalAudioBtn.style.display = '';
        syncLocalAudioBtn.disabled = activeLocalAudioSyncInFlight;
        syncLocalAudioBtn.replaceChildren(
            iconNode(activeLocalAudioSyncInFlight ? 'rotate-cw' : 'upload', 14, activeLocalAudioSyncInFlight ? 'lucide-icon dash-spin' : 'lucide-icon'),
            el('span', {
                textContent: progressText || `Đồng bộ ${formatNumber(pending.length)} bản thu cục bộ`
            })
        );
    };

    refreshLocalSyncButton();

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
        collectedTopics = Array.from(new Set(localRows.map((r) => (r.t || '').trim()).filter(Boolean)));
        populateTopicOptions(collectedTopics);
        localSearchIndex = null;
        localLoaded = true;
    };

    const showFallbackBanner = (reason: string): void => {
        fallbackBannerHost.replaceChildren(
            el('div', { className: 'dash-warn-banner dash-fallback-banner' }, [
                iconNode('alert-triangle', 16),
                el('span', {
                    textContent: `Không thể tải Kho từ điển từ máy chủ (${reason}). Đang hiển thị dữ liệu dự phòng trên máy.`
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
        if (ctx.state.isCloudMode && !isAdminAuthenticated()) {
            if (ctx.state.unlocked) {
                ctx.state.unlocked = false;
                ctx.state.adminEmail = null;
                ctx.rerenderChrome();
            }
            ctx.openAuthModal();
            ctx.notify(
                'Vui lòng đăng nhập tài khoản quản trị để thêm, sửa hoặc thu âm giọng đọc.',
                'warning'
            );
            return false;
        }
        if (!ctx.state.unlocked) {
            ctx.openAuthModal();
            if (!ctx.state.isCloudMode && ctx.state.unlocked) {
                return true;
            }
            ctx.notify(
                ctx.state.isCloudMode
                    ? 'Vui lòng đăng nhập tài khoản quản trị để thêm, sửa hoặc thu âm giọng đọc.'
                    : 'Mở khóa chế độ chỉnh sửa để thực hiện thao tác này.',
                'warning'
            );
            return false;
        }
        return true;
    };

    const openEditModalForRow = (row: TuDienRow): void => {
        if (!ensureCanEdit()) return;
        openDictionaryEntryModal({
            mode: 'edit',
            initial: row,
            availableTopics: collectedTopics,
            playingAudioId: ctx.state.playingAudioId,
            playAudio: ctx.playAudio,
            notify: ctx.notify,
            registerOverlayCleanup: ctx.registerOverlayCleanup,
            onSubmit: async (values, meta) => {
                const saveToCloud =
                    isSupabaseConfigured() &&
                    isAdminAuthenticated() &&
                    (typeof navigator === 'undefined' || navigator.onLine !== false);
                const previousAudio = meta.previousAudioUrl;
                let finalAudioUrl = values.audioUrl;

                if (saveToCloud) {
                    let newlyUploadedPath = '';
                    if (meta.pendingClip) {
                        const uploaded = await uploadDictionaryEntryAudio(meta.pendingClip.blob, {
                            entryId: row.sbId ?? (row.i > 0 ? row.i : null),
                            viet: values.viet,
                            ethnic: values.ethnic,
                            filename: meta.pendingClip.fileName
                        });
                        newlyUploadedPath = uploaded.path;
                        finalAudioUrl = uploaded.publicUrl;
                    } else if (isLocalAudioRef(finalAudioUrl)) {
                        throw new Error('Bản ghi âm cục bộ chưa được đồng bộ lên máy chủ. Vui lòng thu âm lại hoặc tải tệp âm thanh khi trực tuyến.');
                    }

                    let displacedServerAudio = previousAudio;
                    if (row.sbId && previousAudio !== finalAudioUrl) {
                        const latestServerRow = await fetchSupabaseDictionaryEntryById(row.sbId).catch(() => null);
                        if (latestServerRow && (latestServerRow.audio_url || '').trim()) {
                            displacedServerAudio = latestServerRow.audio_url.trim();
                        }
                    }

                    let savedCloudRow: SupabaseDictionaryRow;
                    try {
                        if (row.sbId) {
                            savedCloudRow = await updateSupabaseDictionaryEntry(row.sbId, {
                                viet: values.viet,
                                ethnic: values.ethnic,
                                entry_kind: values.kind,
                                pronunciation: values.pronunciation,
                                audio_url: finalAudioUrl,
                                example_viet: values.exampleViet,
                                example_ethnic: values.exampleEthnic,
                                topic: values.topic,
                                dak_to_variant: values.dakTo,
                                vov4_variant: values.vov4,
                                status: values.status,
                                review_notes: values.reviewNote,
                                is_hidden: values.hidden
                            });
                            row.sbId = savedCloudRow.id;
                        } else {
                            savedCloudRow = await createSupabaseDictionaryEntry({
                                source_index: row.i > 0 ? row.i : null,
                                viet: values.viet,
                                ethnic: values.ethnic,
                                entry_kind: values.kind,
                                pronunciation: values.pronunciation,
                                audio_url: finalAudioUrl,
                                example_viet: values.exampleViet,
                                example_ethnic: values.exampleEthnic,
                                topic: values.topic,
                                dak_to_variant: values.dakTo,
                                vov4_variant: values.vov4,
                                status: values.status,
                                review_notes: values.reviewNote,
                                is_hidden: values.hidden
                            });
                            row.sbId = savedCloudRow.id;
                        }
                    } catch (err: unknown) {
                        if (newlyUploadedPath) {
                            await deleteSupabaseStorageAudio(newlyUploadedPath);
                        }
                        throw err;
                    }

                    const nextStoragePath = extractAudioStoragePathFromUrl(finalAudioUrl);
                    const displacedStoragePath = extractAudioStoragePathFromUrl(displacedServerAudio);
                    if (previousAudio && previousAudio !== finalAudioUrl && isLocalAudioRef(previousAudio)) {
                        await deleteLocalEntryAudio(previousAudio);
                    }
                    if (
                        displacedServerAudio &&
                        displacedServerAudio !== finalAudioUrl &&
                        !isLocalAudioRef(displacedServerAudio) &&
                        (!displacedStoragePath || displacedStoragePath !== nextStoragePath)
                    ) {
                        await deleteSupabaseStorageAudio(displacedServerAudio);
                    }

                    const normalizedNote = values.reviewNote.normalize('NFC').trim();
                    const existingLocalEdit = ctx.persisted.tuDienEdits[row.i];
                    const serverAckedReviewNotes =
                        typeof savedCloudRow.review_notes === 'string' &&
                        savedCloudRow.review_notes.normalize('NFC').trim() === normalizedNote;
                    if (serverAckedReviewNotes) {
                        if (existingLocalEdit) {
                            const updatedEdit = {
                                ...existingLocalEdit,
                                audioUrl: finalAudioUrl,
                                reviewNote: ''
                            };
                            ctx.persisted.tuDienEdits[row.i] = updatedEdit;
                            await ctx.savePersisted();
                        }
                    } else if (existingLocalEdit || normalizedNote) {
                        ctx.persisted.tuDienEdits[row.i] = {
                            ...(existingLocalEdit || { dakTo: values.dakTo, status: values.status }),
                            audioUrl: finalAudioUrl,
                            reviewNote: normalizedNote
                        };
                        await ctx.savePersisted();
                    }
                    invalidateCloudDictionaryCache();
                    ctx.setCloudSyncStatus('synced');
                    ctx.refreshAppData('dictionary', { skipPendingCount: true });
                    ctx.notify(`Đã cập nhật "${values.viet}" trên máy chủ.`, 'success');
                } else {
                    let newlySavedLocalId = '';
                    if (meta.pendingClip) {
                        const entryKey = row.sbId ? `sb_${row.sbId}` : `row_${row.i}`;
                        const savedLocal = await saveLocalEntryAudio(entryKey, meta.pendingClip.blob, {
                            fileName: meta.pendingClip.fileName,
                            durationSec: meta.pendingClip.durationSec
                        });
                        newlySavedLocalId = savedLocal.localAudioId;
                        finalAudioUrl = savedLocal.localAudioId;
                    }

                    const prevEdit = ctx.persisted.tuDienEdits[row.i];
                    try {
                        ctx.persisted.tuDienEdits[row.i] = {
                            viet: values.viet,
                            ethnic: values.ethnic,
                            kind: values.kind,
                            pronunciation: values.pronunciation,
                            audioUrl: finalAudioUrl,
                            exampleViet: values.exampleViet,
                            exampleEthnic: values.exampleEthnic,
                            topic: values.topic,
                            dakTo: values.dakTo,
                            vov4: values.vov4,
                            status: values.status,
                            reviewNote: values.reviewNote,
                            hidden: values.hidden
                        };
                        await ctx.savePersisted();
                    } catch (err: unknown) {
                        if (prevEdit) {
                            ctx.persisted.tuDienEdits[row.i] = prevEdit;
                        } else {
                            delete ctx.persisted.tuDienEdits[row.i];
                        }
                        if (newlySavedLocalId) {
                            await deleteLocalEntryAudio(newlySavedLocalId);
                        }
                        throw err;
                    }

                    if (previousAudio && previousAudio !== finalAudioUrl && isLocalAudioRef(previousAudio)) {
                        await deleteLocalEntryAudio(previousAudio);
                    }
                    ctx.stageEdit(
                        'Tu_Dien',
                        row.v,
                        'Chi_Tiet_Muc_Tu',
                        `${row.v} — ${row.x}`,
                        `${values.viet} — ${values.ethnic}`,
                        values.reviewNote || values.topic
                    );
                    await ctx.savePersisted();
                }

                row.v = values.viet;
                row.x = values.ethnic;
                row.kind = values.kind;
                row.p = values.pronunciation;
                row.a = finalAudioUrl;
                row.ev = values.exampleViet;
                row.ex = values.exampleEthnic;
                row.t = values.topic;
                row.d = values.dakTo;
                row.b = values.vov4;
                row.st = values.status;
                row.note = values.reviewNote;
                row.hidden = values.hidden;
                if (localLoaded && localSearchIndex) {
                    localSearchIndex.set(row.i, buildSearchBlob(row));
                }
                void loadAndRenderPage(false);
            }
        });
    };

    const toggleHiddenForRow = async (row: TuDienRow): Promise<void> => {
        if (!ensureCanEdit()) return;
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
    };

    const deleteRowWithConfirm = async (row: TuDienRow): Promise<boolean> => {
        if (!ensureCanEdit()) return false;
        const ok = await openDashboardConfirmModal({
            title: 'Xóa mục Từ điển?',
            message: `Xóa "${row.v} — ${row.x}" khỏi kho Từ điển?`,
            confirmLabel: 'Xóa mục từ',
            danger: true
        });
        if (!ok) return false;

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
        return true;
    };

    const openRecorderForRow = (row: TuDienRow): void => {
        if (!ensureCanEdit()) return;
        openEntryAudioRecorderModal({
            row,
            ctx,
            onAudioUpdated: () => {
                if (localLoaded && localSearchIndex) {
                    localSearchIndex.set(row.i, buildSearchBlob(row));
                }
                refreshLocalSyncButton();
                if (!isSupabaseConfigured() || usingFallback) {
                    renderLocalPage();
                } else if (ctx.state.tuDienHealthFilter === 'MISSING_AUDIO' || ctx.state.tuDienAudioOnly) {
                    invalidateCloudDictionaryCache();
                    void loadAndRenderPage(true);
                } else {
                    renderRowsTable(currentVisibleRows, currentPageNum, currentTotalPages, currentTotalItems);
                }
            }
        });
    };

    interface StudioFilterSnapshot {
        search: string;
        kind: EntryKindFilter;
        status: string;
        topic: string;
        showHidden: boolean;
    }

    const captureStudioFilters = (): StudioFilterSnapshot => ({
        search: ctx.state.tuDienSearch,
        kind: ctx.state.tuDienKindFilter,
        status: ctx.state.tuDienStatusFilter || 'ALL',
        topic: ctx.state.tuDienTopicFilter || 'ALL',
        showHidden: ctx.state.tuDienShowHidden
    });

    const filterLocalMissingRows = (snapshot: StudioFilterSnapshot): TuDienRow[] => {
        const query = normalizeOrthography(snapshot.search.trim().toLowerCase());
        return localRows.filter((row) => {
            if (!snapshot.showHidden && row.hidden) return false;
            if ((row.a || '').trim()) return false;
            if (snapshot.kind !== 'ALL' && (row.kind || 'word') !== snapshot.kind) return false;
            if (snapshot.status !== 'ALL' && row.st !== snapshot.status) return false;
            if (snapshot.topic !== 'ALL' && (row.t || '').trim().toLowerCase() !== snapshot.topic.toLowerCase()) return false;
            if (!query) return true;
            const blob = getLocalSearchIndex().get(row.i) ?? buildSearchBlob(row);
            return blob.includes(query);
        });
    };

    const createStudioBatchLoader = (snapshot: StudioFilterSnapshot) => {
        let nextScanPage = 1;
        return {
            resetCursor: () => {
                nextScanPage = 1;
            },
            loadMore: async (
                excludeIds: Set<number>
            ): Promise<{ rows: TuDienRow[]; totalMissing: number; hasMore: boolean }> => {
                const useCloud = isSupabaseConfigured() && !usingFallback;
                if (!useCloud) {
                    if (!localLoaded) {
                        await ensureLocalLoaded();
                    }
                    const missingLocal = filterLocalMissingRows(snapshot);
                    const remaining = missingLocal.filter((row) => !excludeIds.has(row.sbId ?? row.i));
                    const fresh = remaining.slice(0, STUDIO_BATCH_SIZE);
                    return {
                        rows: fresh,
                        totalMissing: missingLocal.length,
                        hasMore: remaining.length > fresh.length
                    };
                }

                const fresh: TuDienRow[] = [];
                const seenFresh = new Set<number>();
                let latestTotal = 0;
                const maxRequests = 8;
                let page = Math.max(1, nextScanPage);
                let reachedEndOfServer = false;

                for (let attempt = 0; attempt < maxRequests; attempt++) {
                    const pageRes = await fetchSupabaseDictionaryPage({
                        page,
                        pageSize: STUDIO_BATCH_SIZE,
                        search: snapshot.search,
                        kind: snapshot.kind,
                        status: snapshot.status,
                        topic: snapshot.topic,
                        audioOnly: false,
                        healthFilter: 'MISSING_AUDIO',
                        showHidden: snapshot.showHidden
                    });
                    latestTotal = pageRes.total;
                    const mapped = pageRes.rows.map((r, idx) => mapSupabaseToTuDienRow(r, idx + 1, ctx));
                    for (const row of mapped) {
                        if (row.hidden || (row.a || '').trim()) continue;
                        const rowId = row.sbId ?? row.i;
                        if (excludeIds.has(rowId) || seenFresh.has(rowId)) continue;
                        seenFresh.add(rowId);
                        fresh.push(row);
                    }
                    const totalPages = Math.max(1, Math.ceil(pageRes.total / STUDIO_BATCH_SIZE));
                    if (pageRes.rows.length < STUDIO_BATCH_SIZE || page >= totalPages) {
                        reachedEndOfServer = true;
                        nextScanPage = 1;
                        break;
                    }
                    page += 1;
                    nextScanPage = page;
                    if (fresh.length > 0) {
                        break;
                    }
                }

                return {
                    rows: fresh,
                    totalMissing: latestTotal,
                    hasMore: !reachedEndOfServer
                };
            }
        };
    };

    const getEstimatedTotalMissingForStudio = (initialList: TuDienRow[]): number => {
        const useCloud = isSupabaseConfigured() && !usingFallback;
        if (!useCloud) {
            return initialList.length;
        }
        if (ctx.state.tuDienHealthFilter === 'MISSING_AUDIO' && currentTotalItems > 0) {
            return currentTotalItems;
        }
        if (ctx.state.liveMetrics) {
            const liveMissing = Math.max(0, ctx.state.liveMetrics.dictTotal - ctx.state.liveMetrics.dictWithAudio);
            if (liveMissing > 0) return liveMissing;
        }
        return initialList.length;
    };

    const renderStudioIfEnabled = (forceRecreate = false): void => {
        if (!ctx.state.tuDienStudioMode) {
            teardownStudio(false);
            studioHost.replaceChildren();
            return;
        }
        // Keep an active Studio instance alive across background table refreshes
        // so unsaved takes and session progress are never wiped.
        if (activeStudio && !forceRecreate) {
            return;
        }
        teardownStudio(false);
        const filterSnapshot = captureStudioFilters();
        const batchLoader = createStudioBatchLoader(filterSnapshot);
        const isLocalOnly = localLoaded && (!isSupabaseConfigured() || usingFallback);
        const sourceList = isLocalOnly
            ? filterLocalMissingRows(filterSnapshot)
            : currentVisibleRows.filter((row) => !row.hidden && !(row.a || '').trim());
        const totalMissingCount = getEstimatedTotalMissingForStudio(sourceList);
        activeStudio = renderAudioStudioPanel({
            host: studioHost,
            entries: sourceList,
            totalMissingCount,
            loadMoreEntries: batchLoader.loadMore,
            ctx,
            ensureCanEdit,
            onEntrySaved: (savedRow) => {
                studioDirty = true;
                batchLoader.resetCursor();
                const savedId = savedRow.sbId ?? savedRow.i;
                for (const row of currentVisibleRows) {
                    if ((row.sbId ?? row.i) === savedId) {
                        row.a = savedRow.a;
                        if (savedRow.sbId) row.sbId = savedRow.sbId;
                    }
                }
                if (localLoaded) {
                    for (const row of localRows) {
                        if ((row.sbId ?? row.i) === savedId) {
                            row.a = savedRow.a;
                        }
                    }
                    if (localSearchIndex) {
                        localSearchIndex.set(savedRow.i, buildSearchBlob(savedRow));
                    }
                }
                updateCachedCloudDictionaryRowAudio(savedRow.sbId, savedRow.a);
                refreshLocalSyncButton();
                if (!ctx.state.tuDienStudioMode) {
                    flushAfterStudioIfDirty(true);
                }
            },
            onCloseStudio: (recordedInSession) => {
                if (recordedInSession > 0) {
                    studioDirty = true;
                }
                ctx.state.tuDienStudioMode = false;
                syncFilterChipsUi();
                activeStudio = null;
                studioHost.replaceChildren();
                flushAfterStudioIfDirty(true);
            }
        });
    };

    const syncAllLocalAudioToCloud = async (): Promise<void> => {
        if (activeLocalAudioSyncInFlight) return;
        const pending = collectPendingLocalAudioItems();
        if (pending.length === 0) {
            refreshLocalSyncButton();
            return;
        }
        if (!isSupabaseConfigured()) {
            ctx.notify('Chưa cấu hình máy chủ trực tuyến để đồng bộ bản thu cục bộ.', 'warning');
            return;
        }
        if (!isAdminAuthenticated()) {
            ctx.openAuthModal();
            ctx.notify('Vui lòng đăng nhập tài khoản quản trị để đồng bộ bản thu cục bộ lên máy chủ.', 'warning');
            return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            ctx.notify('Thiết bị đang ngoại tuyến. Vui lòng kết nối mạng rồi đồng bộ lại.', 'warning');
            return;
        }

        activeLocalAudioSyncInFlight = true;
        let syncedCount = 0;
        let failedCount = 0;
        let firstError = '';

        try {
            for (let idx = 0; idx < pending.length; idx++) {
                const item = pending[idx];
                refreshLocalSyncButton(`Đang đồng bộ ${idx + 1}/${pending.length}...`);

                try {
                    const record = await getLocalEntryAudioRecord(item.localAudioId);
                    if (!record || !record.blob) {
                        throw new Error('Không tìm thấy tệp âm thanh gốc trong bộ nhớ trình duyệt.');
                    }

                    const visibleMatch = currentVisibleRows.find((r) => r.i === item.rowIdx);
                    const localMatch = localRows.find((r) => r.i === item.rowIdx);
                    const rowMeta = visibleMatch || localMatch || item.addedEntry;

                    let resolvedSbId: number | null = rowMeta?.sbId ?? null;
                    let serverRow: SupabaseDictionaryRow | null = null;

                    if (resolvedSbId) {
                        serverRow = await fetchSupabaseDictionaryEntryById(resolvedSbId);
                    } else if (!item.addedEntry) {
                        if (item.rowIdx < 0) {
                            resolvedSbId = Math.abs(item.rowIdx);
                            serverRow = await fetchSupabaseDictionaryEntryById(resolvedSbId);
                        } else if (item.rowIdx > 0) {
                            serverRow = await findSupabaseDictionaryBySourceIndex(item.rowIdx);
                            if (serverRow) {
                                resolvedSbId = serverRow.id;
                            }
                        }
                    }

                    const viet = (item.edit?.viet ?? rowMeta?.v ?? serverRow?.viet ?? '').trim();
                    const ethnic = (item.edit?.ethnic ?? rowMeta?.x ?? serverRow?.ethnic ?? '').trim();

                    if (!serverRow && item.addedEntry && viet && ethnic) {
                        const existingDup = await findSupabaseDictionaryDuplicate(viet, ethnic);
                        if (existingDup) {
                            serverRow = existingDup;
                            resolvedSbId = existingDup.id;
                        }
                    }

                    if (serverRow && (serverRow.audio_url || '').trim()) {
                        throw new Error(
                            `Mục "${viet || `#${item.rowIdx}`}" đã có giọng đọc trên máy chủ nên bản thu cục bộ được giữ lại để tránh ghi đè.`
                        );
                    }

                    if (!resolvedSbId && (!viet || !ethnic)) {
                        throw new Error(`Thiếu thông tin từ vựng cho mục #${item.rowIdx}, không thể tự tạo bản ghi mới.`);
                    }

                    const uploaded = await uploadDictionaryEntryAudio(record.blob, {
                        entryId: resolvedSbId ?? (item.rowIdx > 0 ? item.rowIdx : null),
                        viet: viet || `entry_${item.rowIdx}`,
                        ethnic,
                        filename: record.fileName
                    });

                    try {
                        if (resolvedSbId) {
                            await updateSupabaseDictionaryAudio(resolvedSbId, uploaded.publicUrl, undefined, {
                                onlyIfAudioEmpty: true
                            });
                        } else {
                            const created = await createSupabaseDictionaryEntry({
                                source_index: item.rowIdx > 0 ? item.rowIdx : null,
                                viet,
                                ethnic,
                                entry_kind: item.edit?.kind ?? rowMeta?.kind ?? 'word',
                                pronunciation: item.edit?.pronunciation ?? rowMeta?.p ?? '',
                                audio_url: uploaded.publicUrl,
                                example_viet: item.edit?.exampleViet ?? rowMeta?.ev ?? '',
                                example_ethnic: item.edit?.exampleEthnic ?? rowMeta?.ex ?? '',
                                topic: item.edit?.topic ?? rowMeta?.t ?? '',
                                dak_to_variant: item.edit?.dakTo ?? rowMeta?.d ?? '',
                                vov4_variant: item.edit?.vov4 ?? rowMeta?.b ?? '',
                                status: item.edit?.status ?? rowMeta?.st ?? 'DA_XAC_THUC_DA_NGUON',
                                is_hidden: Boolean(item.edit?.hidden ?? rowMeta?.hidden)
                            });
                            resolvedSbId = created.id;
                        }
                    } catch (dbErr: unknown) {
                        await deleteSupabaseStorageAudio(uploaded.path);
                        throw dbErr;
                    }

                    // Compare-before-commit: only update persisted state if no newer local take replaced this clip.
                    const currentEdit = ctx.persisted.tuDienEdits[item.rowIdx];
                    const currentAdded = ctx.persisted.addedEntries.find((entry) => entry.i === item.rowIdx);
                    const editMatches = currentEdit && (currentEdit.audioUrl || '').trim() === item.localAudioId;
                    const addedMatches = currentAdded && (currentAdded.a || '').trim() === item.localAudioId;

                    if (editMatches && currentEdit) {
                        ctx.persisted.tuDienEdits[item.rowIdx] = {
                            ...currentEdit,
                            audioUrl: uploaded.publicUrl
                        };
                    }
                    if (addedMatches) {
                        ctx.persisted.addedEntries = ctx.persisted.addedEntries.filter((entry) => entry.i !== item.rowIdx);
                        if (localLoaded) {
                            localRows = localRows.filter((entry) => entry.i !== item.rowIdx);
                            localSearchIndex?.delete(item.rowIdx);
                        }
                    }

                    const durable = await saveDashboardStateDurable(ctx.persisted);
                    if (durable) {
                        await deleteLocalEntryAudio(item.localAudioId);
                    }

                    if (visibleMatch && visibleMatch.a.trim() === item.localAudioId) {
                        visibleMatch.a = uploaded.publicUrl;
                        if (resolvedSbId) visibleMatch.sbId = resolvedSbId;
                    }
                    if (localMatch && localMatch.a.trim() === item.localAudioId) {
                        localMatch.a = uploaded.publicUrl;
                        if (resolvedSbId) localMatch.sbId = resolvedSbId;
                    }
                    updateCachedCloudDictionaryRowAudio(resolvedSbId ?? undefined, uploaded.publicUrl);
                    syncedCount += 1;
                } catch (itemErr: unknown) {
                    failedCount += 1;
                    if (!firstError) {
                        firstError = itemErr instanceof Error ? itemErr.message : 'Lỗi không xác định khi tải lên.';
                    }
                }
            }
        } finally {
            activeLocalAudioSyncInFlight = false;
            refreshLocalSyncButton();
        }

        if (syncedCount > 0) {
            invalidateCloudDictionaryCache();
            ctx.setCloudSyncStatus('synced');
            ctx.refreshAppData('dictionary', { skipPendingCount: true });
            void loadAndRenderPage(true);
        }

        if (failedCount === 0) {
            ctx.notify(`Đã đồng bộ thành công ${formatNumber(syncedCount)} bản thu cục bộ lên máy chủ.`, 'success');
        } else if (syncedCount > 0) {
            ctx.notify(
                `Đã đồng bộ ${formatNumber(syncedCount)}/${formatNumber(pending.length)} bản thu. ${formatNumber(failedCount)} mục lỗi: ${firstError}`,
                'warning'
            );
        } else {
            ctx.notify(`Không thể đồng bộ bản thu cục bộ: ${firstError}`, 'error');
        }
    };

    syncLocalAudioBtn.addEventListener('click', () => {
        void syncAllLocalAudioToCloud();
    });

    const renderRowsTable = (
        pageItems: TuDienRow[],
        page: number,
        totalPages: number,
        totalItems: number
    ): void => {
        currentVisibleRows = pageItems;
        currentPageNum = page;
        currentTotalPages = totalPages;
        currentTotalItems = totalItems;
        refreshLocalSyncButton();
        renderStudioIfEnabled();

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
                    message: 'Các mục từ đã chọn sẽ bị xóa khỏi Kho từ điển. Thao tác này không thể hoàn tác.',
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
                    el('button', {
                        type: 'button',
                        className: 'dash-btn dash-btn-primary dash-btn-sm',
                        disabled: bulkBusy,
                        onClick: () => void executeBulkAction('verify')
                    }, [iconNode('check', 14), el('span', { textContent: 'Xác thực' })]),
                    el('button', {
                        type: 'button',
                        className: 'dash-btn dash-btn-sm',
                        disabled: bulkBusy,
                        onClick: () => void executeBulkAction('hide')
                    }, [iconNode('eye-off', 14), el('span', { textContent: 'Ẩn' })]),
                    el('button', {
                        type: 'button',
                        className: 'dash-btn dash-btn-sm',
                        disabled: bulkBusy,
                        onClick: () => void executeBulkAction('unhide')
                    }, [iconNode('eye', 14), el('span', { textContent: 'Hiện lại' })]),
                    el('button', {
                        type: 'button',
                        className: 'dash-btn dash-btn-danger dash-btn-sm',
                        disabled: bulkBusy,
                        onClick: () => void executeBulkAction('delete')
                    }, [iconNode('trash-2', 14), el('span', { textContent: 'Xóa' })]),
                    el('button', {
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
                    })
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
        const rowsByKey = new Map<string, TuDienRow>();
        const busyRowKeys = new Set<string>();

        const openDetailForRow = (row: TuDienRow): void => {
            openDictionaryDetailDrawer({
                row,
                ctx,
                onEdit: () => openEditModalForRow(row),
                onRecordAudio: () => openRecorderForRow(row),
                onRemoveAudio: async () => {
                    if (!ensureCanEdit()) return;
                    await removeEntryAudio(row, ctx);
                    ctx.notify(`Đã xóa giọng đọc của "${row.v}".`, 'info');
                    void loadAndRenderPage(false);
                },
                onToggleHidden: async () => {
                    await toggleHiddenForRow(row);
                },
                onDelete: async () => {
                    await deleteRowWithConfirm(row);
                }
            });
        };

        for (const row of pageItems) {
            const key = rowKeyOf(row);
            rowsByKey.set(key, row);

            const rowCheckbox = el('input', {
                type: 'checkbox',
                className: 'dash-checkbox',
                'data-row-select': key,
                'aria-label': `Chọn mục ${row.v}`
            });
            rowCheckboxes.push({ key, row, input: rowCheckbox });

            const vocabTrigger = el('button', {
                type: 'button',
                className: 'dash-vocab-cell-btn',
                'data-row-action': 'detail',
                title: `Xem chi tiết mục "${row.v}"`
            }, [
                el('div', { className: 'dash-vocab-top' }, [
                    el('span', { className: 'dash-vocab-vi', textContent: row.v }),
                    el('span', {
                        className: 'dash-kind-badge',
                        title: formatFriendlyEntryKind(row.kind),
                        textContent: formatShortEntryKind(row.kind)
                    }),
                    row.hidden
                        ? el('span', { className: 'dash-pill dash-pill-danger dash-pill-xs', textContent: 'Ẩn' })
                        : null
                ]),
                el('div', { className: 'dash-vocab-xd', textContent: row.x })
            ]);

            const topicCell = row.t
                ? el('span', {
                      className: 'dash-topic-tag',
                      title: row.t,
                      textContent: row.t
                  })
                : el('span', { className: 'dash-td-muted', textContent: '—' });

            const hasAudio = Boolean((row.a || '').trim());
            const isLocal = isLocalAudioRef(row.a);
            const isPlaying = Boolean(hasAudio && ctx.state.playingAudioId === row.a);

            const audioControls: HTMLElement[] = [];
            if (hasAudio) {
                audioControls.push(
                    el('button', {
                        className: isPlaying ? 'dash-audio-pill playing is-playing' : 'dash-audio-pill',
                        type: 'button',
                        'data-row-action': 'play',
                        'data-audio-id': row.a,
                        'data-audio-variant': 'pill',
                        'aria-pressed': String(isPlaying),
                        title: isLocal ? 'Phát bản ghi âm lưu cục bộ' : 'Nghe giọng đọc'
                    }, [
                        iconNode(isPlaying ? 'pause' : 'volume-2', 13),
                        el('span', { textContent: isPlaying ? 'Đang phát' : 'Nghe' })
                    ])
                );
                audioControls.push(
                    el('button', {
                        type: 'button',
                        className: 'dash-icon-btn dash-icon-btn-sm dash-record-inline-btn',
                        'data-row-action': 'record',
                        title: isLocal ? 'Thu âm lại (đang lưu cục bộ)' : 'Thu âm thay thế giọng đọc',
                        'aria-label': `Thu âm lại cho ${row.v}`
                    }, [iconNode('mic', 13)])
                );
                if (isLocal) {
                    audioControls.push(
                        el('span', {
                            className: 'dash-local-sync-dot',
                            title: 'Đã lưu cục bộ — chờ đồng bộ',
                            textContent: 'Cục bộ'
                        })
                    );
                }
            } else {
                audioControls.push(
                    el('button', {
                        type: 'button',
                        className: 'dash-audio-record-pill',
                        'data-row-action': 'record',
                        'aria-label': `Thu âm giọng đọc cho ${row.v}`
                    }, [
                        iconNode('mic', 13),
                        el('span', { textContent: 'Thu âm' })
                    ])
                );
            }

            const statusPill = el('span', {
                className: `${getStatusPillTone(row.st)} dash-status-badge`,
                title: formatFriendlyStatus(row.st),
                textContent: formatShortStatus(row.st)
            });

            const detailBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm',
                'data-row-action': 'detail',
                title: 'Xem chi tiết phiên âm, ví dụ & phương ngữ',
                'aria-label': `Chi tiết ${row.v}`
            }, [iconNode('info', 14)]);

            const editBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm',
                'data-row-action': 'edit',
                title: 'Chỉnh sửa mục từ',
                'aria-label': `Sửa ${row.v}`
            }, [iconNode('edit-3', 14)]);

            const toggleHideBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm',
                'data-row-action': 'toggle-hide',
                title: row.hidden ? 'Hiển thị lại mục từ' : 'Ẩn tạm khỏi tra cứu',
                'aria-label': row.hidden ? `Hiện lại ${row.v}` : `Ẩn tạm ${row.v}`
            }, [iconNode(row.hidden ? 'eye' : 'eye-off', 14)]);

            tbody.appendChild(
                el('tr', { className: row.hidden ? 'dash-row-hidden' : undefined, 'data-row-key': key }, [
                    el('td', { className: 'dash-td-check', 'data-label': 'Chọn' }, [rowCheckbox]),
                    el('td', { className: 'dash-td-vocab', 'data-label': 'Từ vựng' }, [vocabTrigger]),
                    el('td', { className: 'dash-td-topic', 'data-label': 'Chủ đề' }, [topicCell]),
                    el('td', { className: 'dash-td-audio', 'data-label': 'Giọng đọc' }, [
                        el('div', { className: 'dash-audio-cell-group' }, audioControls)
                    ]),
                    el('td', { className: 'dash-td-status', 'data-label': 'Trạng thái' }, [statusPill]),
                    el('td', { className: 'dash-td-actions', 'data-label': 'Thao tác' }, [
                        el('div', { className: 'dash-row-actions' }, [detailBtn, editBtn, toggleHideBtn])
                    ])
                ])
            );
        }

        // Single delegated change & click listeners on tbody instead of per-row closures.
        tbody.addEventListener('change', (event) => {
            const target = event.target as HTMLElement | null;
            if (!(target instanceof HTMLInputElement) || !target.dataset.rowSelect) return;
            const key = target.dataset.rowSelect;
            const row = rowsByKey.get(key);
            if (!row) return;
            if (target.checked) {
                selectedRows.set(key, row);
            } else {
                selectedRows.delete(key);
            }
            syncBulkBar();
        });

        tbody.addEventListener('click', (event) => {
            const target = event.target as HTMLElement | null;
            const actionBtn = target?.closest<HTMLButtonElement>('[data-row-action]');
            if (!actionBtn) return;
            const tr = actionBtn.closest<HTMLTableRowElement>('tr[data-row-key]');
            const key = tr?.dataset.rowKey;
            if (!key) return;
            const row = rowsByKey.get(key);
            if (!row) return;

            const action = actionBtn.dataset.rowAction;
            if (action === 'detail') {
                openDetailForRow(row);
            } else if (action === 'play') {
                ctx.playAudio(row.a);
            } else if (action === 'record') {
                openRecorderForRow(row);
            } else if (action === 'edit') {
                if (!busyRowKeys.has(key)) {
                    openEditModalForRow(row);
                }
            } else if (action === 'toggle-hide') {
                if (busyRowKeys.has(key)) return;
                void (async () => {
                    busyRowKeys.add(key);
                    actionBtn.disabled = true;
                    try {
                        await toggleHiddenForRow(row);
                    } catch (err: unknown) {
                        ctx.notify(err instanceof Error ? err.message : 'Không thể đổi trạng thái ẩn.', 'error');
                    } finally {
                        busyRowKeys.delete(key);
                        actionBtn.disabled = false;
                    }
                })();
            }
        });

        const table = el('table', { className: 'dash-table dash-table-dict' }, [
            el('thead', null, [
                el('tr', null, [
                    el('th', { className: 'dash-th-check' }, [selectAllCheckbox]),
                    el('th', { className: 'dash-th-vocab', textContent: 'Từ vựng' }),
                    el('th', { className: 'dash-th-topic', textContent: 'Chủ đề' }),
                    el('th', { className: 'dash-th-audio', textContent: 'Giọng đọc' }),
                    el('th', { className: 'dash-th-status', textContent: 'Trạng thái' }),
                    el('th', { className: 'dash-th-actions', textContent: 'Thao tác', style: { textAlign: 'right' } })
                ])
            ]),
            tbody
        ]);

        const activePageSize = getPageSize();
        const pagination = createPaginationBar(
            page,
            totalPages,
            totalItems,
            activePageSize,
            (nextPage) => {
                ctx.state.tuDienPage = nextPage;
                void loadAndRenderPage(false);
            }
        );

        tableHost.replaceChildren(
            el('div', { className: 'dash-panel dash-panel-flush' }, [
                el('div', { className: 'dash-panel-head' }, [
                    el('div', null, [
                        el('h3', { className: 'dash-panel-title', textContent: 'Danh sách từ điển' }),
                        el('p', {
                            className: 'dash-panel-sub',
                            textContent: 'Nhấn vào từ để xem chi tiết phiên âm, câu ví dụ & phương ngữ.'
                        })
                    ]),
                    el('span', { className: 'dash-pill', textContent: `${formatNumber(totalItems)} mục` })
                ]),
                bulkBar,
                el('div', { className: 'dash-table-wrap dash-table-wrap-cards dash-table-flush' }, [table]),
                pagination
            ])
        );
    };

    const renderLocalPage = (): void => {
        const query = normalizeOrthography(ctx.state.tuDienSearch.trim().toLowerCase());
        const statusFilter = ctx.state.tuDienStatusFilter || 'ALL';
        const topicFilter = ctx.state.tuDienTopicFilter || 'ALL';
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
            if (topicFilter !== 'ALL' && (row.t || '').trim().toLowerCase() !== topicFilter.toLowerCase()) return false;
            if (!query) return true;
            const blob = getLocalSearchIndex().get(row.i) ?? buildSearchBlob(row);
            return blob.includes(query);
        });

        const ranked = query
            ? filtered.map((row) => ({ row, rank: rankHeadwordMatch(row, query) }))
                .sort((a, b) => b.rank - a.rank || (a.rank > 0 ? a.row.v.length - b.row.v.length : 0))
                .map(({ row }) => row)
            : filtered;
        const activePageSize = getPageSize();
        const paged = paginateList(ranked, ctx.state.tuDienPage, activePageSize);
        ctx.state.tuDienPage = paged.page;
        renderRowsTable(paged.items, paged.page, paged.totalPages, paged.totalItems);
    };

    const loadAndRenderPage = async (forceRefresh: boolean): Promise<void> => {
        const seq = ++pageRequestSeq;
        const useCloud = isSupabaseConfigured() && !usingFallback;
        const activePageSize = getPageSize();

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

        const cacheKey = buildCloudPageCacheKey(ctx, activePageSize);
        const cached = !forceRefresh ? getCachedCloudDictionaryPage(cacheKey) : null;
        if (cached) {
            fallbackBannerHost.replaceChildren();
            ctx.setCloudSyncStatus('synced');
            const totalPages = Math.max(1, Math.ceil(cached.total / activePageSize));
            const mapped = cached.rows.map((r, idx) => mapSupabaseToTuDienRow(r, idx + 1, ctx));
            renderRowsTable(mapped, ctx.state.tuDienPage, totalPages, cached.total);
            return;
        }

        tableHost.replaceChildren(createLoadingBox('Đang tải trang Từ điển từ máy chủ...'));
        try {
            const pageRes = await fetchSupabaseDictionaryPage({
                page: ctx.state.tuDienPage,
                pageSize: activePageSize,
                search: ctx.state.tuDienSearch,
                kind: ctx.state.tuDienKindFilter,
                status: ctx.state.tuDienStatusFilter,
                topic: ctx.state.tuDienTopicFilter,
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
            const totalPages = Math.max(1, Math.ceil(pageRes.total / activePageSize));
            if (ctx.state.tuDienPage > totalPages) {
                ctx.state.tuDienPage = totalPages;
                void loadAndRenderPage(false);
                return;
            }
            const mapped = pageRes.rows.map((r, idx) => mapSupabaseToTuDienRow(r, idx + 1, ctx));
            const pageTopics = mapped.map((r) => r.t).filter(Boolean);
            if (pageTopics.length > 0) {
                collectedTopics = Array.from(new Set([...collectedTopics, ...pageTopics]));
                populateTopicOptions(collectedTopics);
            }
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

    studioToggleBtn.addEventListener('click', () => {
        const nextOpen = !ctx.state.tuDienStudioMode;
        if (!nextOpen) {
            if (activeStudio) {
                activeStudio.requestClose();
                return;
            }
            ctx.state.tuDienStudioMode = false;
            syncFilterChipsUi();
            teardownStudio(true);
            studioHost.replaceChildren();
            return;
        }
        ctx.state.tuDienStudioMode = true;
        if (ctx.state.tuDienHealthFilter !== 'MISSING_AUDIO') {
            ctx.state.tuDienHealthFilter = 'MISSING_AUDIO';
            ctx.state.tuDienAudioOnly = false;
            ctx.state.tuDienPage = 1;
            syncFilterChipsUi();
            teardownStudio(false);
            void loadAndRenderPage(false);
            return;
        }
        syncFilterChipsUi();
        renderStudioIfEnabled(true);
    });

    refreshBtn.addEventListener('click', () => {
        usingFallback = false;
        invalidateCloudDictionaryCache();
        void loadAndRenderPage(true);
    });

    addBtn.addEventListener('click', () => {
        if (!ensureCanEdit()) return;
        openDictionaryEntryModal({
            mode: 'create',
            availableTopics: collectedTopics,
            playingAudioId: ctx.state.playingAudioId,
            playAudio: ctx.playAudio,
            notify: ctx.notify,
            registerOverlayCleanup: ctx.registerOverlayCleanup,
            onSubmit: async (values, meta) => {
                const saveToCloud =
                    isSupabaseConfigured() &&
                    isAdminAuthenticated() &&
                    (typeof navigator === 'undefined' || navigator.onLine !== false);
                let finalAudioUrl = values.audioUrl;

                if (saveToCloud) {
                    let newlyUploadedPath = '';
                    if (meta.pendingClip) {
                        const uploaded = await uploadDictionaryEntryAudio(meta.pendingClip.blob, {
                            entryId: null,
                            viet: values.viet,
                            ethnic: values.ethnic,
                            filename: meta.pendingClip.fileName
                        });
                        newlyUploadedPath = uploaded.path;
                        finalAudioUrl = uploaded.publicUrl;
                    } else if (isLocalAudioRef(finalAudioUrl)) {
                        throw new Error('Không thể lưu đường dẫn âm thanh cục bộ lên máy chủ.');
                    }

                    let created: SupabaseDictionaryRow;
                    try {
                        created = await createSupabaseDictionaryEntry({
                            source_index: null,
                            viet: values.viet,
                            ethnic: values.ethnic,
                            entry_kind: values.kind,
                            pronunciation: values.pronunciation,
                            audio_url: finalAudioUrl,
                            example_viet: values.exampleViet,
                            example_ethnic: values.exampleEthnic,
                            topic: values.topic,
                            dak_to_variant: values.dakTo,
                            vov4_variant: values.vov4,
                            status: values.status,
                            review_notes: values.reviewNote,
                            is_hidden: values.hidden
                        });
                    } catch (err: unknown) {
                        if (newlyUploadedPath) {
                            await deleteSupabaseStorageAudio(newlyUploadedPath);
                        }
                        throw err;
                    }

                    if (values.reviewNote && created?.id && typeof created.review_notes !== 'string') {
                        ctx.persisted.tuDienEdits[-created.id] = {
                            dakTo: values.dakTo,
                            status: values.status,
                            reviewNote: values.reviewNote
                        };
                        await ctx.savePersisted();
                    }
                    invalidateCloudDictionaryCache();
                    ctx.setCloudSyncStatus('synced');
                    ctx.refreshAppData('dictionary', { skipPendingCount: true });
                    ctx.notify(`Đã thêm "${values.viet} — ${values.ethnic}" lên máy chủ.`, 'success');
                } else {
                    const localId = -Math.floor(Date.now() % 1_000_000_000);
                    let newlySavedLocalId = '';
                    if (meta.pendingClip) {
                        const savedLocal = await saveLocalEntryAudio(`row_${localId}`, meta.pendingClip.blob, {
                            fileName: meta.pendingClip.fileName,
                            durationSec: meta.pendingClip.durationSec
                        });
                        newlySavedLocalId = savedLocal.localAudioId;
                        finalAudioUrl = savedLocal.localAudioId;
                    }
                    const addedRow: TuDienRow = {
                        i: localId,
                        v: values.viet,
                        x: values.ethnic,
                        kind: values.kind,
                        p: values.pronunciation,
                        a: finalAudioUrl,
                        ev: values.exampleViet,
                        ex: values.exampleEthnic,
                        t: values.topic,
                        d: values.dakTo,
                        b: values.vov4,
                        s: [],
                        f: 0,
                        st: values.status,
                        tr: 'Mới thêm trên máy',
                        note: values.reviewNote,
                        hidden: values.hidden
                    };
                    const prevAdded = ctx.persisted.addedEntries;
                    try {
                        ctx.persisted.addedEntries = [addedRow, ...prevAdded];
                        await ctx.savePersisted();
                    } catch (err: unknown) {
                        ctx.persisted.addedEntries = prevAdded;
                        if (newlySavedLocalId) {
                            await deleteLocalEntryAudio(newlySavedLocalId);
                        }
                        throw err;
                    }
                    ctx.stageEdit('Tu_Dien', values.viet, 'Them_Muc_Moi', '(mới)', `${values.viet} — ${values.ethnic}`, values.reviewNote || values.topic);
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

    const resetStudioForFilterChange = (): void => {
        if (ctx.state.tuDienStudioMode) {
            teardownStudio(false);
        }
    };

    const onSearch = debounce(() => {
        ctx.state.tuDienSearch = searchInput.value;
        ctx.state.tuDienPage = 1;
        resetStudioForFilterChange();
        void loadAndRenderPage(false);
    }, 180);
    searchInput.addEventListener('input', onSearch);

    topicSelect.addEventListener('change', () => {
        ctx.state.tuDienTopicFilter = topicSelect.value;
        ctx.state.tuDienPage = 1;
        resetStudioForFilterChange();
        void loadAndRenderPage(false);
    });

    kindSelect.addEventListener('change', () => {
        ctx.state.tuDienKindFilter = kindSelect.value as EntryKindFilter;
        ctx.state.tuDienPage = 1;
        resetStudioForFilterChange();
        void loadAndRenderPage(false);
    });

    statusSelect.addEventListener('change', () => {
        ctx.state.tuDienStatusFilter = statusSelect.value;
        ctx.state.tuDienPage = 1;
        resetStudioForFilterChange();
        void loadAndRenderPage(false);
    });

    audioOnlyChip.addEventListener('click', () => {
        ctx.state.tuDienAudioOnly = !ctx.state.tuDienAudioOnly;
        if (ctx.state.tuDienAudioOnly && ctx.state.tuDienHealthFilter === 'MISSING_AUDIO') {
            ctx.state.tuDienHealthFilter = 'ALL';
        }
        ctx.state.tuDienPage = 1;
        resetStudioForFilterChange();
        syncFilterChipsUi();
        void loadAndRenderPage(false);
    });

    hiddenChip.addEventListener('click', () => {
        ctx.state.tuDienShowHidden = !ctx.state.tuDienShowHidden;
        ctx.state.tuDienPage = 1;
        resetStudioForFilterChange();
        syncFilterChipsUi();
        void loadAndRenderPage(false);
    });

    await loadAndRenderPage(false);
}

async function renderP0SubtabPane(
    host: HTMLElement,
    ctx: DashboardContext,
    onP0CountsChanged: (remaining: number, total: number) => void
): Promise<void> {
    host.replaceChildren(createLoadingBox('Đang tải danh sách kiểm duyệt chính tả...'));
    try {
        const p0Items = await loadP0OnlyData();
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
                    : 'Không thể đồng bộ tiến độ kiểm duyệt từ máy chủ.';
                ctx.setCloudSyncStatus('fallback', syncWarning);
            }
        }
        if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'p0' || !host.isConnected) return;

        ctx.setP0TotalCount(p0Items.length);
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
            const resolved = p0Items.filter((item) => ctx.persisted.p0Fixed[String(item.id)] !== undefined).length;
            onP0CountsChanged(Math.max(0, p0Items.length - resolved), p0Items.length);
            renderP0Section(inner, p0Items, ctx, refresh);
        };
        host.replaceChildren(warningHost, inner);
        refresh();
    } catch {
        if (ctx.state.activeTab !== 'dictionary' || ctx.state.dictSubTab !== 'p0' || !host.isConnected) return;
        host.replaceChildren(
            createErrorPanel('Không thể tải danh sách kiểm duyệt chính tả.', () => {
                void renderP0SubtabPane(host, ctx, onP0CountsChanged);
            })
        );
    }
}

export async function renderTuDienTab(container: HTMLElement, ctx: DashboardContext): Promise<void> {
    const headerActionSlot = el('div', { className: 'dash-chip-row dash-header-actions' });

    const header = el('div', { className: 'dash-view-head' }, [
        el('div', null, [
            el('h2', { className: 'dash-view-title', textContent: 'Kho từ điển' }),
            el('p', {
                className: 'dash-view-desc',
                textContent: 'Quản lý mục từ, thu âm giọng đọc trực tiếp và kiểm duyệt chất lượng chính tả.'
            })
        ]),
        headerActionSlot
    ]);

    const initialP0Total = ctx.state.p0TotalCount ?? ctx.overview?.sheetCounts?.Loi_P0_Can_Sua ?? 0;
    const initialP0Fixed = Math.min(initialP0Total, Object.keys(ctx.persisted.p0Fixed).length);
    const initialP0Remaining = Math.max(0, initialP0Total - initialP0Fixed);

    const formatP0TabLabel = (remaining: number, total: number): string => {
        if (total <= 0) return 'Kiểm duyệt chính tả';
        return `Kiểm duyệt chính tả (${formatNumber(remaining)}/${formatNumber(total)})`;
    };

    const subtabDefs: Array<{ id: DictionarySubTabId; label: string }> = [
        { id: 'entries', label: 'Kho từ điển' },
        { id: 'p0', label: formatP0TabLabel(initialP0Remaining, initialP0Total) },
        { id: 'kwic', label: 'Đối chiếu từ mới VOV4' }
    ];

    const subtabsBar = el('div', {
        className: 'dash-subtabs dash-subtabs-dict',
        role: 'tablist',
        'aria-label': 'Phân mục Kho từ điển và Kiểm duyệt chất lượng'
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
        [iconNode('shield', 14), el('span', { textContent: 'Kiểm duyệt chất lượng' })]
    );
    const subtabHost = el('div', {
        id: 'dashDictTabPanel',
        className: 'dash-stack-md',
        role: 'tabpanel',
        'aria-labelledby': `dashDictTab-${ctx.state.dictSubTab}`
    });

    const tabButtons: HTMLButtonElement[] = [];
    let currentPaneCleanup: (() => void) | null = null;

    const runCurrentPaneCleanup = (): void => {
        if (currentPaneCleanup) {
            currentPaneCleanup();
            currentPaneCleanup = null;
        }
    };
    ctx.registerViewCleanup(runCurrentPaneCleanup);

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
        runCurrentPaneCleanup();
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
            void renderKwicSection(subtabHost, ctx, (fn) => {
                currentPaneCleanup = fn;
            });
            return;
        }
        void renderDictionaryCrudPane(subtabHost, headerActionSlot, ctx, (fn) => {
            currentPaneCleanup = fn;
        });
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
