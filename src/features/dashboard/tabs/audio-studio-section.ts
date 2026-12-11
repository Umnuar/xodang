import {
    isAdminAuthenticated,
    isSupabaseConfigured
} from '@/services/supabase-admin.service';
import { createEmptyBox, createLoadingBox, el, formatNumber, iconNode } from '../dashboard-dom';
import { formatFriendlyEntryKind } from '../dashboard-labels';
import { openDashboardConfirmModal } from '../dashboard-shared';
import type { DashboardContext, TuDienRow } from '../dashboard-types';
import {
    createVoiceRecorderWidget,
    removeEntryAudio,
    saveEntryAudio,
    type VoiceRecorderWidgetHandle
} from './audio-recorder-modal';

export interface AudioStudioHandle {
    destroy: () => void;
    requestClose: () => void;
    getRecordedCount: () => number;
}

export interface AudioStudioBatchResult {
    rows: TuDienRow[];
    totalMissing: number;
    hasMore?: boolean;
}

const PREFETCH_THRESHOLD = 3;

function getStudioRowId(row: TuDienRow): number {
    return row.sbId ?? row.i;
}

function isEditableTarget(node: EventTarget | null): boolean {
    if (!node || !(node instanceof HTMLElement)) return false;
    const tag = node.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (node.isContentEditable) return true;
    return Boolean(node.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
}

function isInteractiveControlTarget(node: EventTarget | null): boolean {
    if (!node || !(node instanceof HTMLElement)) return false;
    return Boolean(node.closest('button, a, [role="button"]'));
}

function buildStudioModeBanner(ctx: DashboardContext): HTMLElement | null {
    if (!isSupabaseConfigured()) return null;
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const adminAuthed = isAdminAuthenticated();

    if (!adminAuthed) {
        return el('div', { className: 'dash-warn-banner dash-studio-mode-banner', role: 'status' }, [
            iconNode('alert-triangle', 16),
            el('span', {
                className: 'dash-studio-mode-text',
                textContent:
                    'Đang ở chế độ lưu cục bộ trên máy (chưa đăng nhập quản trị) — nhấn Đăng nhập để lưu thẳng lên máy chủ'
            }),
            el(
                'button',
                {
                    type: 'button',
                    className: 'dash-btn dash-btn-primary dash-btn-sm',
                    onClick: () => ctx.openAuthModal()
                },
                [iconNode('lock', 13), el('span', { textContent: 'Đăng nhập ngay' })]
            )
        ]);
    }

    if (isOffline) {
        return el('div', { className: 'dash-warn-banner dash-studio-mode-banner', role: 'status' }, [
            iconNode('alert-triangle', 16),
            el('span', {
                className: 'dash-studio-mode-text',
                textContent:
                    'Đang ở chế độ lưu cục bộ trên máy (ngoại tuyến) — các bản thu sẽ được lưu tạm để đồng bộ lên máy chủ khi có mạng.'
            })
        ]);
    }

    return null;
}

function buildShortcutHintsBar(): HTMLElement {
    const item = (keyLabel: string, desc: string): HTMLElement =>
        el('span', { className: 'dash-studio-shortcut-item' }, [
            el('kbd', { className: 'dash-kbd', textContent: keyLabel }),
            el('span', { textContent: desc })
        ]);

    return el('div', { className: 'dash-studio-shortcuts', 'aria-label': 'Phím tắt thu âm nhanh' }, [
        item('Space', 'Thu / Dừng'),
        item('R', 'Nghe lại'),
        item('Enter', 'Lưu & tiếp'),
        item('←', 'Từ trước'),
        item('→', 'Bỏ qua')
    ]);
}

export function renderAudioStudioPanel(options: {
    host: HTMLElement;
    entries: TuDienRow[];
    totalMissingCount?: number;
    loadMoreEntries?: (excludeIds: Set<number>) => Promise<AudioStudioBatchResult>;
    ctx: DashboardContext;
    ensureCanEdit: () => boolean;
    onEntrySaved: (row: TuDienRow, mode: 'cloud' | 'local' | 'removed') => void;
    onCloseStudio: (recordedInSession: number) => void;
}): AudioStudioHandle {
    const { host, ctx } = options;

    const dedupeMissing = (rows: TuDienRow[]): TuDienRow[] => {
        const seen = new Set<number>();
        const out: TuDienRow[] = [];
        for (const row of rows) {
            if (row.hidden || (row.a || '').trim()) continue;
            const id = getStudioRowId(row);
            if (seen.has(id)) continue;
            seen.add(id);
            out.push(row);
        }
        return out;
    };

    let queue: TuDienRow[] = dedupeMissing(options.entries);
    let currentIndex = 0;
    let recordedInSession = 0;
    let totalMissingCount = Math.max(queue.length, options.totalMissingCount ?? queue.length);
    const recordedIds = new Set<number>();
    const skippedIds = new Set<number>();

    let activeWidget: VoiceRecorderWidgetHandle | null = null;
    let destroyed = false;
    let isSaving = false;
    let confirmingDiscard = false;
    let discardConfirmController: AbortController | null = null;
    let isFetchingMore = false;
    let hasMoreOnServer = Boolean(options.loadMoreEntries) && (totalMissingCount > queue.length || queue.length === 0);
    let fetchMoreSeq = 0;
    let fetchMoreError = '';

    // Live references to header/progress DOM nodes so background prefetch updates counters
    // in-place without tearing down an active recording widget.
    let progressSummaryEl: HTMLElement | null = null;
    let headerTitleEl: HTMLElement | null = null;
    let progressFillEl: HTMLElement | null = null;
    let skipBtnEl: HTMLButtonElement | null = null;
    let prevBtnEl: HTMLButtonElement | null = null;

    const cleanupWidget = (): void => {
        if (activeWidget) {
            activeWidget.destroy();
            activeWidget = null;
        }
        progressSummaryEl = null;
        headerTitleEl = null;
        progressFillEl = null;
        skipBtnEl = null;
        prevBtnEl = null;
    };

    const formatProgressSummary = (): string =>
        `Đã thu ${formatNumber(recordedInSession)} từ phiên này · Còn ${formatNumber(totalMissingCount)} mục thiếu giọng đọc`;

    const computeProgressPct = (): number => {
        const denominator = recordedInSession + totalMissingCount;
        if (denominator <= 0) return 100;
        return Math.round((recordedInSession / denominator) * 100);
    };

    const syncLiveCountersInPlace = (): void => {
        if (progressSummaryEl) {
            progressSummaryEl.textContent = formatProgressSummary();
        }
        if (headerTitleEl && queue.length > 0) {
            headerTitleEl.textContent = `Mục ${formatNumber(currentIndex + 1)} / ${formatNumber(queue.length)}`;
        }
        if (progressFillEl) {
            progressFillEl.style.width = `${Math.max(4, computeProgressPct())}%`;
        }
        if (prevBtnEl) {
            prevBtnEl.disabled = isSaving || currentIndex <= 0;
        }
        if (skipBtnEl) {
            skipBtnEl.disabled = isSaving || (queue.length <= 1 && !hasMoreOnServer);
        }
    };

    const maybeFetchMore = (advanceWhenLoaded = false): void => {
        if (destroyed || !options.loadMoreEntries || isFetchingMore || !hasMoreOnServer) {
            return;
        }
        const remainingAhead = queue.length - currentIndex;
        if (queue.length > PREFETCH_THRESHOLD && remainingAhead > PREFETCH_THRESHOLD && !advanceWhenLoaded) {
            return;
        }

        const excludeIds = new Set<number>([...recordedIds, ...skippedIds]);
        for (const item of queue) {
            excludeIds.add(getStudioRowId(item));
        }

        isFetchingMore = true;
        fetchMoreError = '';
        const seq = ++fetchMoreSeq;
        const recordedAtFetchStart = recordedInSession;
        const prevQueueLen = queue.length;

        if (queue.length === 0) {
            render();
        }

        void options
            .loadMoreEntries(excludeIds)
            .then((batch) => {
                if (destroyed || seq !== fetchMoreSeq) return;
                isFetchingMore = false;
                const needsFullRender = queue.length === 0 || !activeWidget;
                const existingQueueIds = new Set(queue.map(getStudioRowId));
                const freshRows: TuDienRow[] = [];
                for (const row of batch.rows) {
                    if (row.hidden || (row.a || '').trim()) continue;
                    const id = getStudioRowId(row);
                    if (recordedIds.has(id) || skippedIds.has(id) || existingQueueIds.has(id)) continue;
                    existingQueueIds.add(id);
                    freshRows.push(row);
                }

                const savedDuringFetch = Math.max(0, recordedInSession - recordedAtFetchStart);
                const adjustedServerTotal = Math.max(0, batch.totalMissing - savedDuringFetch);

                if (freshRows.length > 0) {
                    queue = [...queue, ...freshRows];
                    totalMissingCount = Math.max(queue.length, adjustedServerTotal);
                    hasMoreOnServer =
                        typeof batch.hasMore === 'boolean'
                            ? batch.hasMore
                            : adjustedServerTotal > queue.length + skippedIds.size || freshRows.length >= 20;
                } else {
                    totalMissingCount = Math.max(queue.length, adjustedServerTotal);
                    hasMoreOnServer = batch.hasMore === true;
                }

                if (needsFullRender) {
                    if (currentIndex >= queue.length) {
                        currentIndex = Math.max(0, queue.length - 1);
                    }
                    render();
                    return;
                }

                if (
                    advanceWhenLoaded &&
                    freshRows.length > 0 &&
                    activeWidget &&
                    activeWidget.getState() === 'idle' &&
                    !isSaving
                ) {
                    currentIndex = Math.min(prevQueueLen, queue.length - 1);
                    render();
                    return;
                }

                syncLiveCountersInPlace();
            })
            .catch((err: unknown) => {
                if (destroyed || seq !== fetchMoreSeq) return;
                isFetchingMore = false;
                fetchMoreError = err instanceof Error ? err.message : 'Không thể nạp thêm mục từ thiếu giọng đọc.';
                if (queue.length === 0 || !activeWidget) {
                    render();
                } else {
                    ctx.notify(fetchMoreError, 'warning');
                }
            });
    };

    const isNavigationBlockedByRecorder = (): boolean => {
        const widgetState = activeWidget?.getState();
        return widgetState === 'recording' || widgetState === 'requesting_mic' || widgetState === 'uploading';
    };

    const confirmDiscardUnsavedClip = (action: () => void): void => {
        if (destroyed || isSaving || isNavigationBlockedByRecorder() || confirmingDiscard) return;
        const widget = activeWidget;
        const clipSnapshot = widget ? widget.getClip() : null;
        if (!clipSnapshot) {
            action();
            return;
        }
        confirmingDiscard = true;
        const controller = new AbortController();
        discardConfirmController = controller;
        const currentWord = queue[currentIndex]?.v || 'mục từ này';
        void openDashboardConfirmModal({
            title: 'Bỏ bản thu âm chưa lưu?',
            message: `Bạn vừa thu âm cho từ "${currentWord}" nhưng chưa bấm Lưu.`,
            confirmLabel: 'Bỏ bản thu',
            cancelLabel: 'Ở lại để lưu',
            danger: true,
            signal: controller.signal
        })
            .then((confirmed) => {
                if (discardConfirmController === controller) {
                    discardConfirmController = null;
                }
                confirmingDiscard = false;
                if (destroyed || !confirmed || isSaving || isNavigationBlockedByRecorder()) return;
                if (activeWidget !== widget || !activeWidget || activeWidget.getClip() !== clipSnapshot) return;
                action();
            })
            .catch(() => {
                if (discardConfirmController === controller) {
                    discardConfirmController = null;
                }
                confirmingDiscard = false;
            });
    };

    const goPrev = (): void => {
        if (destroyed || isSaving || isNavigationBlockedByRecorder() || currentIndex <= 0) return;
        confirmDiscardUnsavedClip(() => {
            if (currentIndex > 0) {
                currentIndex -= 1;
                render();
            }
        });
    };

    const goNext = (): void => {
        if (destroyed || isSaving || isNavigationBlockedByRecorder() || queue.length === 0) return;
        const canMove =
            currentIndex + 1 < queue.length ||
            (hasMoreOnServer && Boolean(options.loadMoreEntries)) ||
            queue.length > 1;
        if (!canMove) return;

        confirmDiscardUnsavedClip(() => {
            const current = queue[currentIndex];
            if (current) {
                skippedIds.add(getStudioRowId(current));
            }

            if (currentIndex + 1 < queue.length) {
                currentIndex += 1;
                render();
                if (queue.length - currentIndex <= PREFETCH_THRESHOLD) {
                    maybeFetchMore(false);
                }
                return;
            }

            if (hasMoreOnServer && options.loadMoreEntries) {
                maybeFetchMore(true);
                return;
            }

            if (queue.length > 1) {
                currentIndex = 0;
                render();
            }
        });
    };

    const executeCloseStudio = (): void => {
        if (destroyed) return;
        const count = recordedInSession;
        destroy();
        options.onCloseStudio(count);
    };

    const closeStudio = (): void => {
        if (destroyed || isSaving || isNavigationBlockedByRecorder()) return;
        confirmDiscardUnsavedClip(executeCloseStudio);
    };

    const handleKeyDown = (e: KeyboardEvent): void => {
        if (destroyed || !host.isConnected || e.defaultPrevented || confirmingDiscard) return;
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
        if (document.querySelector('.dash-modal-backdrop.open')) return;
        if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
        if (isSaving) return;

        const widgetState = activeWidget?.getState();

        if (e.code === 'Space' || e.key === ' ') {
            if (isInteractiveControlTarget(e.target) || isInteractiveControlTarget(document.activeElement)) {
                return;
            }
            if (!activeWidget || widgetState === 'requesting_mic' || widgetState === 'uploading') {
                return;
            }
            e.preventDefault();
            activeWidget.toggleRecordOrStop();
            return;
        }

        if (e.key === 'r' || e.key === 'R') {
            if (!activeWidget || widgetState !== 'recorded') return;
            e.preventDefault();
            activeWidget.togglePreview();
            return;
        }

        if (e.key === 'Enter') {
            if (isInteractiveControlTarget(e.target) || isInteractiveControlTarget(document.activeElement)) {
                return;
            }
            if (!activeWidget || widgetState !== 'recorded') return;
            e.preventDefault();
            activeWidget.triggerSave();
            return;
        }

        if (e.key === 'ArrowRight') {
            if (isNavigationBlockedByRecorder()) return;
            e.preventDefault();
            goNext();
            return;
        }

        if (e.key === 'ArrowLeft') {
            if (isNavigationBlockedByRecorder()) return;
            e.preventDefault();
            goPrev();
        }
    };

    window.addEventListener('keydown', handleKeyDown);

    const render = (): void => {
        cleanupWidget();
        if (destroyed || !host.isConnected) return;

        const modeBanner = buildStudioModeBanner(ctx);

        if (queue.length === 0) {
            if (isFetchingMore) {
                host.replaceChildren(
                    el('div', { className: 'dash-panel dash-studio-panel' }, [
                        modeBanner,
                        el('div', { className: 'dash-panel-head' }, [
                            el('div', null, [
                                el('h3', { className: 'dash-panel-title', textContent: 'Phòng thu giọng đọc nhanh' }),
                                el('p', {
                                    className: 'dash-panel-sub',
                                    textContent: formatProgressSummary()
                                })
                            ]),
                            el(
                                'button',
                                {
                                    type: 'button',
                                    className: 'dash-btn dash-btn-sm',
                                    onClick: closeStudio
                                },
                                [iconNode('x', 14), el('span', { textContent: 'Đóng phòng thu' })]
                            )
                        ]),
                        createLoadingBox('Đang tự động nạp lô từ thiếu giọng đọc tiếp theo...')
                    ])
                );
                return;
            }

            if (fetchMoreError && options.loadMoreEntries) {
                host.replaceChildren(
                    el('div', { className: 'dash-panel dash-studio-panel' }, [
                        modeBanner,
                        el('div', { className: 'dash-panel-head' }, [
                            el('div', null, [
                                el('h3', { className: 'dash-panel-title', textContent: 'Phòng thu giọng đọc nhanh' }),
                                el('p', { className: 'dash-panel-sub', textContent: formatProgressSummary() })
                            ]),
                            el(
                                'button',
                                {
                                    type: 'button',
                                    className: 'dash-btn dash-btn-sm',
                                    onClick: closeStudio
                                },
                                [iconNode('x', 14), el('span', { textContent: 'Đóng phòng thu' })]
                            )
                        ]),
                        el('div', { className: 'dash-warn-banner' }, [
                            iconNode('alert-triangle', 16),
                            el('span', { textContent: fetchMoreError }),
                            el(
                                'button',
                                {
                                    type: 'button',
                                    className: 'dash-btn dash-btn-primary dash-btn-sm',
                                    onClick: () => {
                                        hasMoreOnServer = true;
                                        maybeFetchMore(false);
                                    }
                                },
                                [iconNode('refresh-cw', 13), el('span', { textContent: 'Thử nạp lại' })]
                            )
                        ])
                    ])
                );
                return;
            }

            host.replaceChildren(
                el('div', { className: 'dash-panel dash-studio-panel' }, [
                    modeBanner,
                    el('div', { className: 'dash-panel-head' }, [
                        el('div', null, [
                            el('h3', { className: 'dash-panel-title', textContent: 'Phòng thu giọng đọc nhanh' }),
                            el('p', {
                                className: 'dash-panel-sub',
                                textContent:
                                    recordedInSession > 0
                                        ? `Tuyệt vời! Bạn vừa thu âm xong ${formatNumber(recordedInSession)} mục từ trong phiên này.`
                                        : 'Tất cả mục từ theo bộ lọc hiện tại đều đã có giọng đọc.'
                            })
                        ]),
                        el(
                            'button',
                            {
                                type: 'button',
                                className: 'dash-btn dash-btn-primary dash-btn-sm',
                                onClick: closeStudio
                            },
                            [iconNode('arrow-left', 14), el('span', { textContent: 'Quay lại bảng từ điển' })]
                        )
                    ]),
                    createEmptyBox(
                        'Đã hoàn tất danh sách thiếu giọng đọc',
                        'Bạn có thể quay lại bảng từ điển hoặc đổi bộ lọc chủ đề/loại từ để tiếp tục thu âm.'
                    )
                ])
            );
            return;
        }

        if (currentIndex >= queue.length) {
            currentIndex = Math.max(0, queue.length - 1);
        }
        const current = queue[currentIndex];
        const progressPct = computeProgressPct();

        const prevBtn = el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                disabled: isSaving || currentIndex <= 0,
                onClick: goPrev
            },
            [iconNode('chevron-left', 14), el('span', { textContent: 'Từ trước' })]
        );

        const skipBtn = el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-secondary dash-btn-sm',
                disabled: isSaving || (queue.length <= 1 && !hasMoreOnServer),
                onClick: goNext
            },
            [el('span', { textContent: 'Bỏ qua từ này' }), iconNode('chevron-right', 14)]
        );

        prevBtnEl = prevBtn;
        skipBtnEl = skipBtn;

        const setNavBusy = (busy: boolean): void => {
            isSaving = busy;
            prevBtn.disabled = busy || currentIndex <= 0;
            skipBtn.disabled = busy || (queue.length <= 1 && !hasMoreOnServer);
        };

        activeWidget = createVoiceRecorderWidget({
            existingAudioId: current.a,
            playingAudioId: ctx.state.playingAudioId,
            playExistingAudio: ctx.playAudio,
            notify: ctx.notify,
            saveLabel: 'Lưu & sang từ tiếp theo',
            onSaveClip: async (clip) => {
                if (!options.ensureCanEdit()) {
                    throw new Error('Cần mở khóa chỉnh sửa hoặc đăng nhập quản trị trước khi lưu giọng đọc.');
                }
                setNavBusy(true);
                try {
                    const saved = await saveEntryAudio(current, clip, ctx);
                    recordedInSession += 1;
                    options.onEntrySaved(current, saved.storageMode);
                    if (destroyed) return;
                    const savedId = getStudioRowId(current);
                    recordedIds.add(savedId);
                    skippedIds.delete(savedId);
                    queue = queue.filter((item) => getStudioRowId(item) !== savedId);
                    totalMissingCount = Math.max(queue.length, totalMissingCount - 1);
                    if (currentIndex >= queue.length) {
                        currentIndex = Math.max(0, queue.length - 1);
                    }
                    ctx.notify(
                        saved.storageMode === 'cloud'
                            ? `Đã lưu giọng đọc cho "${current.v}". Đang chuyển sang từ tiếp theo.`
                            : `Đã lưu giọng đọc cục bộ cho "${current.v}" — chờ đồng bộ.`,
                        'success'
                    );
                    render();
                    if (queue.length <= PREFETCH_THRESHOLD || queue.length - currentIndex <= PREFETCH_THRESHOLD) {
                        maybeFetchMore(false);
                    }
                } finally {
                    if (!destroyed) {
                        setNavBusy(false);
                    }
                }
            },
            onRemoveExisting: async () => {
                if (!options.ensureCanEdit()) return;
                setNavBusy(true);
                try {
                    await removeEntryAudio(current, ctx);
                    options.onEntrySaved(current, 'removed');
                    if (destroyed) return;
                    render();
                } finally {
                    if (!destroyed) {
                        setNavBusy(false);
                    }
                }
            }
        });

        const closeBtn = el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                onClick: closeStudio
            },
            [iconNode('x', 14), el('span', { textContent: 'Đóng phòng thu' })]
        );

        const summaryPill = el('p', {
            className: 'dash-panel-sub dash-studio-progress-summary',
            textContent: formatProgressSummary()
        });
        const headingTitle = el('h3', {
            className: 'dash-panel-title',
            style: { marginTop: '0.35rem' },
            textContent: `Mục ${formatNumber(currentIndex + 1)} / ${formatNumber(queue.length)}`
        });
        const progressFill = el('div', {
            className: 'dash-progress-fill dash-progress-primary',
            style: { width: `${Math.max(4, progressPct)}%` }
        });

        progressSummaryEl = summaryPill;
        headerTitleEl = headingTitle;
        progressFillEl = progressFill;

        const panel = el('section', { className: 'dash-panel dash-studio-panel', 'aria-label': 'Phòng thu giọng đọc liên hoàn' }, [
            modeBanner,
            el('div', { className: 'dash-panel-head' }, [
                el('div', null, [
                    el('div', { className: 'dash-chip-row' }, [
                        el('span', { className: 'dash-pill dash-pill-secondary', textContent: 'Phòng thu giọng đọc' }),
                        el('span', {
                            className: 'dash-pill dash-pill-primary',
                            textContent: `Đã thu ${formatNumber(recordedInSession)} từ`
                        })
                    ]),
                    headingTitle,
                    summaryPill
                ]),
                closeBtn
            ]),
            el('div', { className: 'dash-progress-track' }, [progressFill]),
            el('div', { className: 'dash-studio-card' }, [
                el('div', { className: 'dash-chip-row' }, [
                    el('span', { className: 'dash-pill dash-pill-tertiary', textContent: formatFriendlyEntryKind(current.kind) }),
                    current.t ? el('span', { className: 'dash-pill dash-pill-secondary', textContent: current.t }) : null
                ]),
                el('div', { className: 'dash-studio-viet', textContent: current.v }),
                el('div', { className: 'dash-studio-xd', textContent: current.x }),
                current.p
                    ? el('div', { className: 'dash-studio-pron', textContent: `Phiên âm: ${current.p}` })
                    : null,
                current.ex
                    ? el('div', {
                          className: 'dash-studio-example',
                          textContent: [current.ex, current.ev].filter(Boolean).join(' — ')
                      })
                    : null
            ]),
            activeWidget.root,
            buildShortcutHintsBar(),
            el('div', { className: 'dash-studio-nav' }, [prevBtn, skipBtn])
        ]);

        host.replaceChildren(panel);
    };

    const destroy = (): void => {
        if (destroyed) return;
        destroyed = true;
        fetchMoreSeq += 1;
        if (discardConfirmController) {
            discardConfirmController.abort();
            discardConfirmController = null;
        }
        confirmingDiscard = false;
        window.removeEventListener('keydown', handleKeyDown);
        cleanupWidget();
    };

    render();
    if (queue.length <= PREFETCH_THRESHOLD && hasMoreOnServer) {
        maybeFetchMore(false);
    }

    return {
        destroy,
        requestClose: closeStudio,
        getRecordedCount: () => recordedInSession
    };
}
