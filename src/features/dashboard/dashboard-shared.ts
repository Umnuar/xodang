import { inspectOrthography } from './dashboard-data.service';
import { el, iconNode } from './dashboard-dom';
import { SOURCE_CODE_LABELS, TUDIEN_STATUS_LABELS } from './dashboard-labels';

export const XODANG_DIACRITIC_KEYS = ['ă', 'â', 'ê', 'ô', 'ơ', 'ư', 'ĕ', 'ĭ', 'ŏ', 'ŭ', 'đ', '’'];

export function getOrthoWarnings(text: string): string[] {
    const check = inspectOrthography(text);
    const warnings: string[] = [];
    if (check.hasEllipsis) {
        warnings.push('Có dấu ba chấm hoặc ký tự viết tắt cần rà lại.');
    }
    if (check.hasCaron) {
        warnings.push('Có dấu mũ ngược cũ trên nguyên âm; nên đổi sang dấu trăng chuẩn.');
    }
    if (check.isUncombined) {
        warnings.push('Có dấu thanh tách rời khỏi chữ cái; nên gộp liền khối.');
    }
    return warnings;
}

export function renderOrthoBanner(host: HTMLElement, text: string): void {
    const trimmed = text.trim();
    if (!trimmed) {
        host.replaceChildren();
        return;
    }
    const warnings = getOrthoWarnings(trimmed);
    if (warnings.length === 0) {
        host.replaceChildren(
            el('div', { className: 'dash-ok-banner' }, [
                iconNode('check', 15),
                el('span', { textContent: 'Chữ viết đã gộp dấu chuẩn, sẵn sàng lưu.' })
            ])
        );
        return;
    }
    host.replaceChildren(
        el('div', { className: 'dash-warn-banner' }, [
            iconNode('alert-triangle', 15),
            el('span', { textContent: warnings.join(' ') })
        ])
    );
}

export function createDiacriticKeypad(
    targetInput: HTMLInputElement | HTMLTextAreaElement,
    onInsert?: () => void
): HTMLElement {
    const bar = el('div', { className: 'dash-keypad' });
    for (const ch of XODANG_DIACRITIC_KEYS) {
        const btn = el('button', {
            type: 'button',
            className: 'dash-keypad-btn',
            textContent: ch,
            title: `Chèn ký tự ${ch}`,
            onClick: () => {
                const start = targetInput.selectionStart ?? targetInput.value.length;
                const end = targetInput.selectionEnd ?? targetInput.value.length;
                const val = targetInput.value;
                targetInput.value = val.slice(0, start) + ch + val.slice(end);
                targetInput.focus();
                const pos = start + ch.length;
                targetInput.setSelectionRange?.(pos, pos);
                onInsert?.();
            }
        });
        bar.appendChild(btn);
    }
    return bar;
}

export function humanizeTrace(raw: string): string {
    if (!raw) {
        return '';
    }
    let out = raw;
    for (const [code, label] of Object.entries(SOURCE_CODE_LABELS)) {
        out = out.replace(new RegExp(`\\b${code}\\b`, 'g'), label);
    }
    for (const [code, label] of Object.entries(TUDIEN_STATUS_LABELS)) {
        out = out.replace(new RegExp(`\\b${code}\\b`, 'g'), label);
    }
    return out
        .replace(/\bTier\s*A\b/gi, 'Nguồn chuẩn ưu tiên')
        .replace(/\bTier\s*B\b/gi, 'Nguồn tham khảo')
        .replace(/\bTier\s*D\b/gi, 'Nguồn bổ sung')
        .replace(/\bdice\s*=\s*([0-9.]+)/gi, (full: string) => {
            const pct = Math.round(Number(full.split('=')[1]) * 100);
            return Number.isFinite(pct) ? `độ tương đồng ${pct}%` : '';
        })
        .replace(/\bsc\s*=\s*([0-9.]+)/gi, (full: string) => `mức khớp ${full.split('=')[1]}`)
        .replace(/\b(NFC|NFD|KWIC|JSON|OOXML)\b/gi, '')
        .replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, 'đã đối chiếu')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

export function openDashboardConfirmModal(options: {
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
}): Promise<boolean> {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (accepted: boolean): void => {
            if (settled) return;
            settled = true;
            document.removeEventListener('keydown', onKeyDown);
            backdrop.remove();
            resolve(accepted);
        };

        const onKeyDown = (e: KeyboardEvent): void => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                finish(false);
            }
        };

        const cancelBtn = el('button', {
            type: 'button',
            className: 'dash-btn',
            textContent: 'Hủy bỏ',
            onClick: () => finish(false)
        });

        const confirmBtn = el('button', {
            type: 'button',
            className: options.danger ? 'dash-btn dash-btn-danger' : 'dash-btn dash-btn-primary',
            textContent: options.confirmLabel || 'Xác nhận',
            onClick: () => finish(true)
        });

        const card = el('div', { className: 'dash-modal' }, [
            el('div', { className: 'dash-modal-head' }, [
                el('h3', { className: 'dash-panel-title', textContent: options.title }),
                el('button', {
                    type: 'button',
                    className: 'dash-icon-btn',
                    'aria-label': 'Đóng',
                    onClick: () => finish(false)
                }, [iconNode('x', 16)])
            ]),
            el('div', { className: 'dash-modal-body' }, [
                el('p', { className: 'dash-panel-sub', textContent: options.message })
            ]),
            el('div', { className: 'dash-modal-foot' }, [
                cancelBtn,
                confirmBtn
            ])
        ]);

        const backdrop = el('div', {
            className: 'dash-modal-backdrop open',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': options.title
        }, [card]);

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) {
                finish(false);
            }
        });

        document.addEventListener('keydown', onKeyDown);
        document.body.appendChild(backdrop);
        cancelBtn.focus();
    });
}
