import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';
import { isLocalAudioRef } from '../dashboard-audio-store';
import { el, iconNode } from '../dashboard-dom';
import {
    formatFriendlyEntryKind,
    formatFriendlySource,
    formatFriendlyStatus,
    getStatusPillTone
} from '../dashboard-labels';
import { humanizeTrace, nextFieldId, openDashboardConfirmModal } from '../dashboard-shared';
import type { DashboardContext, TuDienRow } from '../dashboard-types';

let activeCloseDetailDrawer: (() => void) | null = null;

export function openDictionaryDetailDrawer(options: {
    row: TuDienRow;
    ctx: DashboardContext;
    onEdit: () => void;
    onRecordAudio: () => void;
    onRemoveAudio: () => Promise<void>;
    onToggleHidden: () => Promise<void>;
    onDelete: () => Promise<void>;
}): void {
    activeCloseDetailDrawer?.();
    const { row, ctx } = options;
    const titleId = nextFieldId('dashDetailDrawerTitle');
    let closed = false;

    const close = (): void => {
        if (closed) return;
        closed = true;
        activeCloseDetailDrawer = null;
        unregisterOverlay();
        closeAccessibleModal(backdrop);
        backdrop.remove();
    };
    const unregisterOverlay = ctx.registerOverlayCleanup(close);

    const closeBtn = el('button', {
        type: 'button',
        className: 'dash-icon-btn',
        'aria-label': 'Đóng ngăn chi tiết',
        onClick: close
    }, [iconNode('x', 16)]);

    const hasAudio = Boolean((row.a || '').trim());
    const isLocalAudio = isLocalAudioRef(row.a);
    const isPlaying = Boolean(hasAudio && ctx.state.playingAudioId === row.a);

    const audioCardBody: Array<HTMLElement | null> = [];
    if (hasAudio) {
        audioCardBody.push(
            el('div', { className: 'dash-chip-row' }, [
                el('button', {
                    type: 'button',
                    className: isPlaying ? 'dash-audio-pill playing is-playing' : 'dash-audio-pill',
                    'data-audio-id': row.a,
                    'data-audio-variant': 'pill',
                    'aria-pressed': String(isPlaying),
                    onClick: () => ctx.playAudio(row.a)
                }, [
                    iconNode(isPlaying ? 'pause' : 'volume-2', 14),
                    el('span', { textContent: isPlaying ? 'Đang phát' : 'Nghe' })
                ]),
                el('span', {
                    className: isLocalAudio ? 'dash-pill dash-pill-warning' : 'dash-pill dash-pill-primary',
                    textContent: isLocalAudio ? 'Đã lưu cục bộ — chờ đồng bộ' : 'Sẵn sàng phát âm'
                })
            ]),
            el('div', { className: 'dash-chip-row' }, [
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-secondary dash-btn-sm',
                    onClick: () => {
                        close();
                        options.onRecordAudio();
                    }
                }, [iconNode('mic', 14), el('span', { textContent: 'Thu âm thay thế' })]),
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-danger dash-btn-sm',
                    onClick: () => {
                        void (async () => {
                            const ok = await openDashboardConfirmModal({
                                title: 'Xóa giọng đọc của mục từ?',
                                message: `Gỡ bỏ giọng đọc hiện tại của "${row.v}"?`,
                                confirmLabel: 'Xóa giọng đọc',
                                danger: true
                            });
                            if (!ok) return;
                            await options.onRemoveAudio();
                            close();
                        })();
                    }
                }, [iconNode('trash-2', 14), el('span', { textContent: 'Xóa giọng đọc' })])
            ])
        );
    } else {
        audioCardBody.push(
            el('p', { className: 'dash-panel-sub', textContent: 'Mục từ này chưa có bản thu giọng đọc.' }),
            el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-primary dash-btn-sm',
                onClick: () => {
                    close();
                    options.onRecordAudio();
                }
            }, [iconNode('mic', 14), el('span', { textContent: 'Thu âm ngay' })])
        );
    }

    const sources = row.s || [];
    const sourceNodes = sources.length > 0
        ? el('div', { className: 'dash-chip-row' }, sources.map((code) =>
            el('span', { className: 'dash-pill', textContent: formatFriendlySource(code) })
        ))
        : el('span', { className: 'dash-cell-meta', textContent: 'Chưa gắn nguồn trích dẫn' });

    const cleanTrace = humanizeTrace(row.tr);
    const reviewNote = (row.note || '').trim();

    const detailRow = (label: string, valueNode: HTMLElement | string): HTMLElement =>
        el('div', { className: 'dash-detail-row' }, [
            el('span', { className: 'dash-detail-label', textContent: label }),
            typeof valueNode === 'string'
                ? el('div', { className: 'dash-detail-value', textContent: valueNode })
                : el('div', { className: 'dash-detail-value' }, [valueNode])
        ]);

    const panel = el('aside', { className: 'dash-drawer dash-detail-drawer' }, [
        el('div', { className: 'dash-drawer-head' }, [
            el('div', { className: 'dash-detail-head-copy' }, [
                el('div', { className: 'dash-chip-row' }, [
                    el('span', { className: 'dash-pill dash-pill-tertiary', textContent: formatFriendlyEntryKind(row.kind) }),
                    el('span', { className: getStatusPillTone(row.st), textContent: formatFriendlyStatus(row.st) }),
                    row.t ? el('span', { className: 'dash-pill dash-pill-secondary', textContent: row.t }) : null,
                    row.hidden ? el('span', { className: 'dash-pill dash-pill-danger', textContent: 'Đang ẩn' }) : null
                ]),
                el('h2', { id: titleId, className: 'dash-detail-title-vi', textContent: row.v }),
                el('div', { className: 'dash-detail-title-xd', textContent: row.x })
            ]),
            closeBtn
        ]),
        el('div', { className: 'dash-drawer-body' }, [
            el('section', { className: 'dash-detail-card' }, [
                el('h3', { className: 'dash-detail-card-title', textContent: 'Giọng đọc phát âm' }),
                ...audioCardBody
            ]),
            el('section', { className: 'dash-detail-card' }, [
                el('h3', { className: 'dash-detail-card-title', textContent: 'Phiên âm & Ví dụ' }),
                detailRow('Phiên âm', row.p || 'Chưa cập nhật'),
                detailRow('Ví dụ Tiếng Xơ Đăng', row.ex || 'Chưa có câu ví dụ'),
                detailRow('Ví dụ Tiếng Việt', row.ev || 'Chưa có câu ví dụ')
            ]),
            el('section', { className: 'dash-detail-card' }, [
                el('h3', { className: 'dash-detail-card-title', textContent: 'Phương ngữ & Biến thể' }),
                detailRow('Cách viết Kon Tum / Đăk Tô', row.d || 'Chưa ghi nhận'),
                detailRow('Cách viết báo VOV4', row.b || 'Chưa ghi nhận')
            ]),
            el('section', { className: 'dash-detail-card' }, [
                el('h3', { className: 'dash-detail-card-title', textContent: 'Nguồn & Ghi chú kiểm duyệt' }),
                detailRow('Nguồn trích dẫn', sourceNodes),
                cleanTrace ? detailRow('Đối chiếu tài liệu', cleanTrace) : null,
                detailRow('Ghi chú kiểm duyệt / người bản ngữ', reviewNote || 'Chưa có ghi chú')
            ])
        ]),
        el('div', { className: 'dash-drawer-foot' }, [
            el('div', { className: 'dash-chip-row' }, [
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-primary dash-btn-sm',
                    onClick: () => {
                        close();
                        options.onEdit();
                    }
                }, [iconNode('edit-3', 14), el('span', { textContent: 'Chỉnh sửa' })]),
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-secondary dash-btn-sm',
                    onClick: () => {
                        void options.onToggleHidden().then(close);
                    }
                }, [
                    iconNode(row.hidden ? 'eye' : 'eye-off', 14),
                    el('span', { textContent: row.hidden ? 'Hiện lại' : 'Ẩn mục' })
                ])
            ]),
            el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-danger dash-btn-sm',
                onClick: () => {
                    void options.onDelete().then((deleted) => {
                        if (deleted !== undefined) close();
                    });
                }
            }, [iconNode('trash-2', 14), el('span', { textContent: 'Xóa' })])
        ])
    ]);

    const backdrop = el('div', {
        className: 'dash-drawer-backdrop open',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId
    }, [panel]);

    backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
    });

    document.body.appendChild(backdrop);
    activeCloseDetailDrawer = close;
    openAccessibleModal(backdrop, {
        onClose: close,
        initialFocus: closeBtn,
        labelledById: titleId
    });
}
