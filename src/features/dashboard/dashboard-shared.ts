import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';
import { inspectOrthography } from './dashboard-data.service';
import { el, iconNode } from './dashboard-dom';
import { SOURCE_CODE_LABELS, TUDIEN_STATUS_LABELS } from './dashboard-labels';
import type { KwicJudgment, KwicRow } from './dashboard-types';

export const XODANG_DIACRITIC_KEYS = [
    'ă',
    'â',
    'ê',
    'ô',
    'ơ',
    'ư',
    'ĕ',
    'ĭ',
    'ŏ',
    'ŭ',
    'ƀ',
    'ê̆',
    'ô̆',
    'ơ̆',
    'â̆',
    'ư̆',
    'đ',
    '’'
];

export const BASE_VOV4_COVERAGE = 78.0;
export const TARGET_VOV4_COVERAGE = 93.5;

const TRACE_CODE_MAP: Record<string, string> = {
    ...SOURCE_CODE_LABELS,
    ...TUDIEN_STATUS_LABELS
};

const TRACE_CODE_REGEX = new RegExp(
    `\\b(${Object.keys(TRACE_CODE_MAP).join('|')})\\b`,
    'g'
);

let fieldIdSeq = 0;

export function nextFieldId(prefix = 'dashField'): string {
    fieldIdSeq += 1;
    return `${prefix}-${fieldIdSeq}`;
}

export function setElementInert(element: HTMLElement, inert: boolean): void {
    const target = element as HTMLElement & { inert?: boolean };
    target.inert = inert;
    if (inert) {
        element.setAttribute('inert', '');
    } else {
        element.removeAttribute('inert');
    }
}

export function isKwicJudgmentReviewed(judgment: KwicJudgment | undefined, teacherInit = ''): boolean {
    if (judgment) {
        return judgment.vi.trim().length > 0 || judgment.status === 'BO_QUA_TU_LOI';
    }
    return teacherInit.trim().length > 0;
}

export function countReviewedKwicP1(
    judgments: Record<number, KwicJudgment>,
    kwicRows?: KwicRow[] | null
): number {
    if (kwicRows && kwicRows.length > 0) {
        return kwicRows.filter(
            (row) => row.priority === 'P1_RAT_PHO_BIEN' && isKwicJudgmentReviewed(judgments[row.stt], row.teacherInit)
        ).length;
    }
    return Object.values(judgments).filter(
        (judgment) =>
            (!judgment.priority || judgment.priority === 'P1_RAT_PHO_BIEN') &&
            isKwicJudgmentReviewed(judgment)
    ).length;
}

export function computeVov4Coverage(p1Done: number, p1Total: number): {
    p1Done: number;
    p1Total: number;
    pct: number;
    formatted: string;
    fillPct: number;
} {
    const safeTotal = Math.max(1, p1Total);
    const safeDone = Math.min(safeTotal, Math.max(0, p1Done));
    const ratio = safeDone / safeTotal;
    const pct = BASE_VOV4_COVERAGE + ratio * (TARGET_VOV4_COVERAGE - BASE_VOV4_COVERAGE);
    const fillPct = Math.min(100, Math.max(0, Math.round(pct * 10) / 10));
    return {
        p1Done: safeDone,
        p1Total: safeTotal,
        pct,
        formatted: pct.toFixed(1).replace('.', ','),
        fillPct
    };
}

export function syncAudioButtons(playingId: string | null): void {
    const buttons = document.querySelectorAll<HTMLButtonElement>('button[data-audio-id]');
    buttons.forEach((btn) => {
        const audioId = btn.dataset.audioId || '';
        const isPlaying = Boolean(playingId && audioId === playingId);
        const variant = btn.dataset.audioVariant || 'button';

        btn.classList.toggle('is-playing', isPlaying);
        btn.setAttribute('aria-pressed', String(isPlaying));

        if (variant === 'pill') {
            btn.classList.toggle('playing', isPlaying);
            btn.replaceChildren(
                iconNode(isPlaying ? 'pause' : 'volume-2', 13),
                el('span', { textContent: isPlaying ? 'Đang phát' : 'Nghe' })
            );
            return;
        }

        if (variant === 'icon') {
            btn.classList.toggle('dash-audio-icon-playing', isPlaying);
            const label = isPlaying ? 'Dừng phát âm' : 'Nghe file ghi âm gốc';
            btn.title = label;
            btn.setAttribute('aria-label', label);
            btn.replaceChildren(iconNode(isPlaying ? 'pause' : 'volume-2', 14));
            return;
        }

        const idleLabel = btn.dataset.audioIdleLabel || 'Nghe bản thu âm';
        const playingLabel = btn.dataset.audioPlayingLabel || 'Đang phát...';
        btn.replaceChildren(
            iconNode(isPlaying ? 'pause' : 'volume-2', 14),
            el('span', { textContent: isPlaying ? playingLabel : idleLabel })
        );
    });
}

export function wireSubtabListKeyboard(
    tablist: HTMLElement,
    onActivateIndex: (index: number) => void
): void {
    tablist.addEventListener('keydown', (e: KeyboardEvent) => {
        const tabs = Array.from(tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        if (tabs.length === 0) return;
        const currentIdx = tabs.findIndex((t) => t === document.activeElement);
        if (currentIdx < 0) return;

        let nextIdx = -1;
        if (e.key === 'ArrowRight') {
            nextIdx = (currentIdx + 1) % tabs.length;
        } else if (e.key === 'ArrowLeft') {
            nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
        } else if (e.key === 'Home') {
            nextIdx = 0;
        } else if (e.key === 'End') {
            nextIdx = tabs.length - 1;
        }
        if (nextIdx >= 0) {
            e.preventDefault();
            tabs[nextIdx].focus();
            onActivateIndex(nextIdx);
        }
    });
}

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
    const out = raw.replace(TRACE_CODE_REGEX, (matched) => TRACE_CODE_MAP[matched] || matched);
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
    cancelLabel?: string;
    danger?: boolean;
    signal?: AbortSignal;
}): Promise<boolean> {
    if (options.signal?.aborted) {
        return Promise.resolve(false);
    }
    return new Promise((resolve) => {
        let settled = false;
        const onAbort = (): void => finish(false);
        const finish = (accepted: boolean): void => {
            if (settled) return;
            settled = true;
            options.signal?.removeEventListener('abort', onAbort);
            closeAccessibleModal(backdrop);
            backdrop.remove();
            resolve(accepted);
        };
        options.signal?.addEventListener('abort', onAbort, { once: true });

        const titleId = nextFieldId('dashConfirmTitle');
        const cancelBtn = el('button', {
            type: 'button',
            className: 'dash-btn',
            textContent: options.cancelLabel || 'Hủy bỏ',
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
                el('h3', { id: titleId, className: 'dash-panel-title', textContent: options.title }),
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
            'aria-labelledby': titleId
        }, [card]);

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) {
                finish(false);
            }
        });

        document.body.appendChild(backdrop);
        openAccessibleModal(backdrop, {
            onClose: () => finish(false),
            initialFocus: cancelBtn,
            labelledById: titleId
        });
    });
}
