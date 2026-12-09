import { createEmptyBox, el, formatNumber, iconNode } from '../dashboard-dom';
import { formatFriendlyEntryKind } from '../dashboard-labels';
import type { DashboardContext, TuDienRow } from '../dashboard-types';
import {
    createVoiceRecorderWidget,
    removeEntryAudio,
    saveEntryAudio,
    type VoiceRecorderWidgetHandle
} from './audio-recorder-modal';

export interface AudioStudioHandle {
    destroy: () => void;
}

export function renderAudioStudioPanel(options: {
    host: HTMLElement;
    entries: TuDienRow[];
    ctx: DashboardContext;
    ensureCanEdit: () => boolean;
    onEntrySaved: () => void;
    onCloseStudio: () => void;
}): AudioStudioHandle {
    const { host, ctx } = options;
    let queue = options.entries.filter((row) => !row.hidden && !(row.a || '').trim());
    let currentIndex = 0;
    let recordedInSession = 0;
    let activeWidget: VoiceRecorderWidgetHandle | null = null;
    let destroyed = false;

    const cleanupWidget = (): void => {
        if (activeWidget) {
            activeWidget.destroy();
            activeWidget = null;
        }
    };

    const render = (): void => {
        cleanupWidget();
        if (destroyed || !host.isConnected) return;

        if (queue.length === 0) {
            host.replaceChildren(
                el('div', { className: 'dash-panel dash-studio-panel' }, [
                    el('div', { className: 'dash-panel-head' }, [
                        el('div', null, [
                            el('h3', { className: 'dash-panel-title', textContent: 'Phòng thu giọng đọc nhanh' }),
                            el('p', {
                                className: 'dash-panel-sub',
                                textContent: recordedInSession > 0
                                    ? `Tuyệt vời! Bạn vừa thu âm xong ${formatNumber(recordedInSession)} mục từ trong phiên này.`
                                    : 'Tất cả mục từ trong trang hiện tại đều đã có giọng đọc.'
                            })
                        ]),
                        el('button', {
                            type: 'button',
                            className: 'dash-btn dash-btn-primary dash-btn-sm',
                            onClick: () => {
                                cleanupWidget();
                                options.onCloseStudio();
                            }
                        }, [iconNode('arrow-left', 14), el('span', { textContent: 'Quay lại bảng từ điển' })])
                    ]),
                    createEmptyBox(
                        'Đã hoàn tất danh sách thiếu giọng đọc',
                        'Bạn có thể quay lại bảng từ điển hoặc chuyển sang trang tiếp theo để tiếp tục thu âm.'
                    )
                ])
            );
            return;
        }

        if (currentIndex >= queue.length) {
            currentIndex = 0;
        }
        const current = queue[currentIndex];
        const totalRemaining = queue.length;
        const totalInBatch = totalRemaining + recordedInSession;
        const progressPct = totalInBatch > 0 ? Math.round((recordedInSession / totalInBatch) * 100) : 0;

        let isSaving = false;
        const prevBtn = el('button', {
            type: 'button',
            className: 'dash-btn dash-btn-sm',
            disabled: currentIndex <= 0,
            onClick: () => {
                if (isSaving) return;
                if (currentIndex > 0) {
                    currentIndex -= 1;
                    render();
                }
            }
        }, [iconNode('chevron-left', 14), el('span', { textContent: 'Từ trước' })]);

        const skipBtn = el('button', {
            type: 'button',
            className: 'dash-btn dash-btn-secondary dash-btn-sm',
            disabled: queue.length <= 1,
            onClick: () => {
                if (isSaving) return;
                if (queue.length > 1) {
                    currentIndex = (currentIndex + 1) % queue.length;
                    render();
                }
            }
        }, [el('span', { textContent: 'Bỏ qua từ này' }), iconNode('chevron-right', 14)]);

        const setNavBusy = (busy: boolean): void => {
            isSaving = busy;
            prevBtn.disabled = busy || currentIndex <= 0;
            skipBtn.disabled = busy || queue.length <= 1;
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
                    if (destroyed) return;
                    recordedInSession += 1;
                    queue = queue.filter((item) => item !== current);
                    if (currentIndex >= queue.length) {
                        currentIndex = Math.max(0, queue.length - 1);
                    }
                    ctx.notify(
                        saved.storageMode === 'cloud'
                            ? `Đã lưu giọng đọc cho "${current.v}". Đang chuyển sang từ tiếp theo.`
                            : `Đã lưu giọng đọc cục bộ cho "${current.v}" — chờ đồng bộ.`,
                        'success'
                    );
                    options.onEntrySaved();
                    render();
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
                    if (destroyed) return;
                    options.onEntrySaved();
                    render();
                } finally {
                    if (!destroyed) {
                        setNavBusy(false);
                    }
                }
            }
        });

        const closeBtn = el('button', {
            type: 'button',
            className: 'dash-btn dash-btn-sm',
            onClick: () => {
                cleanupWidget();
                options.onCloseStudio();
            }
        }, [iconNode('x', 14), el('span', { textContent: 'Đóng phòng thu' })]);

        const panel = el('section', { className: 'dash-panel dash-studio-panel', 'aria-label': 'Phòng thu giọng đọc liên hoàn' }, [
            el('div', { className: 'dash-panel-head' }, [
                el('div', null, [
                    el('div', { className: 'dash-chip-row' }, [
                        el('span', { className: 'dash-pill dash-pill-secondary', textContent: 'Phòng thu giọng đọc' }),
                        el('span', {
                            className: 'dash-pill dash-pill-primary',
                            textContent: `Đã thu ${formatNumber(recordedInSession)} từ`
                        }),
                        el('span', {
                            className: 'dash-pill',
                            textContent: `Còn ${formatNumber(totalRemaining)} từ trong hàng chờ`
                        })
                    ]),
                    el('h3', {
                        className: 'dash-panel-title',
                        style: { marginTop: '0.4rem' },
                        textContent: `Mục ${formatNumber(currentIndex + 1)} / ${formatNumber(totalRemaining)}`
                    })
                ]),
                closeBtn
            ]),
            el('div', { className: 'dash-progress-track' }, [
                el('div', {
                    className: 'dash-progress-fill dash-progress-primary',
                    style: { width: `${Math.max(4, progressPct)}%` }
                })
            ]),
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
            el('div', { className: 'dash-studio-nav' }, [prevBtn, skipBtn])
        ]);

        host.replaceChildren(panel);
    };

    render();

    return {
        destroy: () => {
            destroyed = true;
            cleanupWidget();
        }
    };
}
