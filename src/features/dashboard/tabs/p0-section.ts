import { isAdminAuthenticated, isSupabaseConfigured, upsertSupabaseP0Review } from '@/services/supabase-admin.service';
import { normalizeOrthography } from '../dashboard-data.service';
import { createEmptyBox, debounce, el, formatNumber, iconNode } from '../dashboard-dom';
import { FLAG_LABELS, SHEET_LABELS, formatFriendlyFlag } from '../dashboard-labels';
import { XODANG_DIACRITIC_KEYS, getOrthoWarnings } from '../dashboard-shared';
import type { DashboardContext, P0Item } from '../dashboard-types';

function cleanFriendlyNote(raw: string): string {
    if (!raw) return '';
    return raw
        .replace(/\bTier\s*A\b/gi, 'Nguồn chuẩn ưu tiên')
        .replace(/\bTier\s*B\b/gi, 'Nguồn tham khảo')
        .replace(/\bTier\s*D\b/gi, 'Nguồn bổ sung')
        .replace(/\b(NFC|NFD|KWIC|JSON|OOXML)\b/gi, '')
        .replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, 'cần kiểm tra')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

export function renderP0Section(
    host: HTMLElement,
    items: P0Item[],
    ctx: DashboardContext,
    onSaved: () => void
): void {
    if (items.length === 0) {
        host.replaceChildren(createEmptyBox('Không có mục lỗi nặng', 'Tất cả mục ưu tiên sửa gấp đã hoàn tất.'));
        return;
    }

    let activeInput: HTMLInputElement | null = null;
    let activeSyncWarn: (() => void) | null = null;

    const keypadBtns = XODANG_DIACRITIC_KEYS.map((ch) =>
        el('button', {
            type: 'button',
            className: 'dash-keypad-btn',
            textContent: ch,
            title: `Chèn ký tự ${ch} vào ô đang chọn`,
            onMouseDown: (e: MouseEvent) => e.preventDefault(),
            onClick: () => {
                if (!activeInput) {
                    ctx.notify('Nhấn vào ô chữ Xơ Đăng của một dòng trước khi chèn ký tự.', 'info');
                    return;
                }
                const start = activeInput.selectionStart ?? activeInput.value.length;
                const end = activeInput.selectionEnd ?? activeInput.value.length;
                const val = activeInput.value;
                activeInput.value = val.slice(0, start) + ch + val.slice(end);
                activeInput.focus();
                const pos = start + ch.length;
                activeInput.setSelectionRange?.(pos, pos);
                activeSyncWarn?.();
            }
        })
    );

    const sharedKeypadBar = el('div', { className: 'dash-shared-keypad-bar' }, [
        el('div', { className: 'dash-chip-row' }, [
            iconNode('keyboard', 15),
            el('span', { className: 'dash-field-label', textContent: 'Bàn phím ký tự Xơ Đăng (chèn vào ô đang chọn):' })
        ]),
        el('div', { className: 'dash-keypad', style: { marginTop: '0' } }, keypadBtns)
    ]);

    const tbody = el('tbody');
    items.forEach((item, index) => {
        const key = String(item.id);
        const savedVal = ctx.persisted.p0Fixed[key];
        const currentVal = savedVal !== undefined ? savedVal : item.xd;
        const input = el('input', {
            className: 'dash-input dash-input-full',
            type: 'text',
            'aria-label': `Từ Xơ Đăng sửa lại cho dòng ${item.origRow} (${item.vi || 'chưa có nghĩa Việt'})`,
            placeholder: 'Nhập từ Xơ Đăng chuẩn...'
        });
        input.value = currentVal;

        const warnHost = el('div', { className: 'dash-p0-warn-host' });
        let lastWarnText = '';
        const syncWarn = (): void => {
            const val = input.value.trim();
            const nextWarnText = val ? (getOrthoWarnings(val)[0] || '') : '';
            if (nextWarnText === lastWarnText) {
                return;
            }
            lastWarnText = nextWarnText;
            if (!nextWarnText) {
                warnHost.replaceChildren();
                return;
            }
            warnHost.replaceChildren(
                el('span', { className: 'dash-pill dash-pill-secondary', textContent: nextWarnText })
            );
        };
        const debouncedSyncWarn = debounce(syncWarn, 140);
        syncWarn();

        if (index === 0) {
            activeInput = input;
            activeSyncWarn = syncWarn;
        }

        input.addEventListener('focus', () => {
            activeInput = input;
            activeSyncWarn = syncWarn;
        });
        input.addEventListener('input', debouncedSyncWarn);

        const fixBtn = el('button', {
            className: 'dash-icon-btn dash-icon-btn-sm',
            type: 'button',
            title: 'Tự động chuẩn hóa dấu chữ Xơ Đăng',
            'aria-label': 'Chuẩn hóa dấu'
        }, [iconNode('sparkles', 14)]);
        fixBtn.addEventListener('click', () => {
            input.value = normalizeOrthography(input.value);
            syncWarn();
        });

        const saveBtn = el('button', { className: 'dash-btn dash-btn-primary dash-btn-sm', type: 'button' }, [
            iconNode('save', 14),
            el('span', { textContent: 'Lưu' })
        ]);
        let isSavingRow = false;
        saveBtn.addEventListener('click', () => {
            if (isSavingRow) return;
            void (async () => {
                const val = normalizeOrthography(input.value).trim();
                if (!val) {
                    ctx.notify('Vui lòng nhập từ Xơ Đăng trước khi lưu.', 'warning');
                    input.focus();
                    return;
                }
                if (!ctx.state.unlocked) {
                    ctx.openAuthModal();
                    ctx.notify(
                        isSupabaseConfigured()
                            ? 'Vui lòng đăng nhập tài khoản quản trị trước khi lưu.'
                            : 'Vui lòng mở khóa chế độ chỉnh sửa trước khi lưu.',
                        'warning'
                    );
                    return;
                }
                isSavingRow = true;
                saveBtn.disabled = true;
                try {
                    if (isSupabaseConfigured() && isAdminAuthenticated()) {
                        await upsertSupabaseP0Review({
                            id: item.id,
                            sheet: item.sheet,
                            orig_row: item.origRow,
                            viet: item.vi,
                            ethnic_old: item.xd,
                            ethnic_fixed: val,
                            audio_id: item.audioId,
                            flag: item.flag,
                            note: item.note,
                            resolved: true
                        });
                        ctx.setCloudSyncStatus('synced');
                    } else {
                        if (!ctx.stageEdit('Loi_P0_Can_Sua', 'Dòng ' + item.origRow, 'Tu_Xo_Dang', item.xd, val, item.vi)) {
                            return;
                        }
                    }
                    ctx.persisted.p0Fixed[key] = val;
                    await ctx.savePersisted();
                    ctx.notify(`Đã lưu dòng ${item.origRow}.`, 'success');
                    onSaved();
                } catch (err: unknown) {
                    ctx.notify(
                        err instanceof Error ? err.message : 'Lỗi đồng bộ mục sửa gấp lên máy chủ.',
                        'error'
                    );
                } finally {
                    isSavingRow = false;
                    saveBtn.disabled = false;
                }
            })();
        });

        const isPlaying = Boolean(item.audioId && ctx.state.playingAudioId === item.audioId);
        const audioBtn = item.audioId
            ? el('button', {
                  className: isPlaying
                      ? 'dash-icon-btn dash-icon-btn-sm dash-audio-icon-playing is-playing'
                      : 'dash-icon-btn dash-icon-btn-sm',
                  type: 'button',
                  'data-audio-id': item.audioId,
                  'data-audio-variant': 'icon',
                  'aria-pressed': String(isPlaying),
                  title: isPlaying ? 'Dừng phát âm' : 'Nghe file ghi âm gốc',
                  'aria-label': isPlaying ? 'Dừng phát âm' : 'Nghe file ghi âm gốc',
                  onClick: () => ctx.playAudio(item.audioId)
              }, [
                  iconNode(isPlaying ? 'pause' : 'volume-2', 14)
              ])
            : null;

        const flagLabel = FLAG_LABELS[item.flag] || formatFriendlyFlag(item.flag);
        const sheetName = SHEET_LABELS[item.sheet] || 'Dữ liệu chính';
        const statusBadges: HTMLElement[] = [
            el('span', {
                className: savedVal !== undefined ? 'dash-pill dash-pill-primary' : 'dash-pill dash-pill-danger',
                textContent: savedVal !== undefined ? 'Đã xử lý' : flagLabel
            })
        ];

        tbody.appendChild(
            el('tr', null, [
                el('td', null, [
                    el('div', { className: 'dash-td-strong', textContent: 'Dòng ' + item.origRow }),
                    el('div', { className: 'dash-cell-meta', textContent: sheetName })
                ]),
                el('td', null, [
                    el('div', { className: 'dash-td-strong', textContent: item.vi || '(chưa có nghĩa Việt)' }),
                    item.note ? el('div', { className: 'dash-cell-meta', textContent: cleanFriendlyNote(item.note) }) : null
                ]),
                el('td', null, [el('div', { className: 'dash-chip-row' }, statusBadges)]),
                el('td', null, [
                    el('div', { className: 'dash-p0-input-cell' }, [input, warnHost])
                ]),
                el('td', { className: 'dash-td-actions' }, [
                    el('div', { className: 'dash-row-actions' }, [audioBtn, fixBtn, saveBtn])
                ])
            ])
        );
    });

    const table = el('table', { className: 'dash-table dash-table-p0' }, [
        el('thead', null, [
            el('tr', null, [
                el('th', { textContent: 'Vị trí' }),
                el('th', { textContent: 'Nghĩa tiếng Việt' }),
                el('th', { textContent: 'Tình trạng' }),
                el('th', { textContent: 'Từ Xơ Đăng sửa lại' }),
                el('th', { textContent: 'Thao tác', style: { textAlign: 'right' } })
            ])
        ]),
        tbody
    ]);

    const resolvedCount = items.filter((item) => ctx.persisted.p0Fixed[String(item.id)] !== undefined).length;

    host.replaceChildren(
        el('div', { className: 'dash-panel dash-panel-flush' }, [
            el('div', { className: 'dash-panel-head' }, [
                el('div', null, [
                    el('h3', { className: 'dash-panel-title', textContent: `Kiểm duyệt chính tả (${formatNumber(items.length)} mục)` }),
                    el('p', {
                        className: 'dash-panel-sub',
                        textContent: 'Chọn ô nhập bên dưới rồi bấm thanh ký tự ở đầu bảng để chèn nhanh chữ Xơ Đăng.'
                    })
                ]),
                el('span', {
                    className: 'dash-pill dash-pill-primary',
                    textContent: `Đã xử lý ${formatNumber(resolvedCount)}/${formatNumber(items.length)}`
                })
            ]),
            sharedKeypadBar,
            el('div', { className: 'dash-table-wrap dash-table-flush' }, [table])
        ])
    );
}
