import { createLucideIconElement } from '../../utils/icons';

export const SVG_NS = 'http:' + '/' + '/www.w3.org/2000/svg';

function appendChildValue(parent: Node, child: unknown): void {
    if (child === null || child === undefined || typeof child === 'boolean') {
        return;
    }
    if (Array.isArray(child)) {
        for (const item of child) {
            appendChildValue(parent, item);
        }
        return;
    }
    if (child instanceof Node) {
        parent.appendChild(child);
        return;
    }
    parent.appendChild(document.createTextNode(String(child)));
}

function applyInlineStyles(styleObj: CSSStyleDeclaration, value: unknown): void {
    if (!value || typeof value !== 'object') {
        return;
    }
    for (const [prop, styleVal] of Object.entries(value as Record<string, unknown>)) {
        if (styleVal !== null && styleVal !== undefined) {
            (styleObj as unknown as Record<string, string>)[prop] = String(styleVal);
        }
    }
}

export function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs?: Record<string, unknown> | null,
    children?: unknown
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    let hasPendingValue = false;
    let pendingValue: unknown;

    if (attrs) {
        for (const [key, val] of Object.entries(attrs)) {
            if (key === 'value') {
                hasPendingValue = true;
                pendingValue = val;
                continue;
            }
            if (key === 'className' || key === 'class') {
                node.className = val === null || val === undefined ? '' : String(val);
                continue;
            }
            if (key === 'textContent') {
                if (val !== null && val !== undefined) {
                    node.textContent = String(val);
                }
                continue;
            }
            if (key === 'checked' && 'checked' in node) {
                (node as unknown as { checked: boolean }).checked = Boolean(val);
                continue;
            }
            if (key === 'disabled' && 'disabled' in node) {
                (node as unknown as { disabled: boolean }).disabled = Boolean(val);
                continue;
            }
            if (key === 'selected' && 'selected' in node) {
                (node as unknown as { selected: boolean }).selected = Boolean(val);
                continue;
            }
            if (key === 'readOnly' && 'readOnly' in node) {
                (node as unknown as { readOnly: boolean }).readOnly = Boolean(val);
                continue;
            }
            if (key === 'tabIndex') {
                node.tabIndex = Number(val);
                continue;
            }
            if (key === 'htmlFor') {
                if (val !== null && val !== undefined) {
                    node.setAttribute('for', String(val));
                }
                continue;
            }
            if (key === 'colSpan' || key === 'rowSpan') {
                if (val !== null && val !== undefined) {
                    node.setAttribute(key.toLowerCase(), String(val));
                }
                continue;
            }
            if (key === 'style') {
                if (typeof val === 'string') {
                    node.setAttribute('style', val);
                } else {
                    applyInlineStyles(node.style, val);
                }
                continue;
            }
            if (key === 'dataset' && val && typeof val === 'object') {
                for (const [dataKey, dataVal] of Object.entries(val as Record<string, unknown>)) {
                    if (dataVal !== null && dataVal !== undefined) {
                        node.dataset[dataKey] = String(dataVal);
                    }
                }
                continue;
            }
            if (key.startsWith('on') && typeof val === 'function') {
                node.addEventListener(key.slice(2).toLowerCase(), val as EventListener);
                continue;
            }
            if (key.startsWith('aria-') || key.startsWith('data-')) {
                if (val !== null && val !== undefined) {
                    node.setAttribute(key, String(val));
                }
                continue;
            }
            if (typeof val === 'boolean') {
                if (val) {
                    node.setAttribute(key, '');
                }
                continue;
            }
            if (val !== null && val !== undefined) {
                node.setAttribute(key, String(val));
            }
        }
    }

    appendChildValue(node, children);

    if (hasPendingValue && pendingValue !== undefined && pendingValue !== null) {
        if ('value' in node) {
            (node as unknown as { value: string }).value = String(pendingValue);
        } else {
            node.setAttribute('value', String(pendingValue));
        }
    }

    return node;
}

export function svgEl(
    tag: string,
    attrs?: Record<string, unknown> | null,
    children?: unknown
): SVGElement {
    const node = document.createElementNS(SVG_NS, tag) as SVGElement;

    if (attrs) {
        for (const [key, val] of Object.entries(attrs)) {
            if (key === 'className' || key === 'class') {
                node.setAttribute('class', val === null || val === undefined ? '' : String(val));
                continue;
            }
            if (key === 'textContent') {
                if (val !== null && val !== undefined) {
                    node.textContent = String(val);
                }
                continue;
            }
            if (key === 'style') {
                if (typeof val === 'string') {
                    node.setAttribute('style', val);
                } else {
                    applyInlineStyles((node as SVGElement & ElementCSSInlineStyle).style, val);
                }
                continue;
            }
            if (key.startsWith('on') && typeof val === 'function') {
                node.addEventListener(key.slice(2).toLowerCase(), val as EventListener);
                continue;
            }
            if (key === 'tabIndex') {
                node.setAttribute('tabindex', String(val));
                continue;
            }
            if (key.startsWith('aria-') || key.startsWith('data-')) {
                if (val !== null && val !== undefined) {
                    node.setAttribute(key, String(val));
                }
                continue;
            }
            if (typeof val === 'boolean') {
                if (val) {
                    node.setAttribute(key, '');
                }
                continue;
            }
            if (val !== null && val !== undefined) {
                node.setAttribute(key, String(val));
            }
        }
    }

    appendChildValue(node, children);
    return node;
}

export function iconNode(name: string, size = 16, className = 'lucide-icon'): SVGSVGElement {
    return createLucideIconElement(name, className, size);
}

export function safeExternalLink(rawUrl: string, label: string, className?: string): HTMLElement {
    let validHref: string | null = null;
    if (rawUrl && typeof rawUrl === 'string') {
        const trimmed = rawUrl.trim();
        if (trimmed) {
            try {
                const parsed = new URL(trimmed);
                if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                    validHref = parsed.href;
                }
            } catch {
                validHref = null;
            }
        }
    }

    if (!validHref) {
        return el('span', {
            className: className ? `${className} dash-link-fallback` : 'dash-link-fallback',
            textContent: label
        });
    }

    return el(
        'a',
        {
            href: validHref,
            target: '_blank',
            rel: 'noopener noreferrer',
            className: className ? `${className} dash-ext-link` : 'dash-ext-link'
        },
        [label, iconNode('external-link', 13)]
    );
}

const FOLD_APOSTROPHE_RE = /[\u2018\u2019\u02bc]/g;
const REGEX_META_RE = /[.*+?^${}()|[\]\\]/g;
const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}]/u;

function isWordBoundary(foldedText: string, foldedTarget: string, start: number, end: number): boolean {
    if (start > 0) {
        const prev = foldedText[start - 1];
        if (WORD_CHAR_RE.test(prev)) {
            return false;
        }
        if (
            prev === "'" &&
            !foldedTarget.startsWith("'") &&
            start >= 2 &&
            WORD_CHAR_RE.test(foldedText[start - 2])
        ) {
            return false;
        }
    }

    if (end < foldedText.length) {
        const next = foldedText[end];
        if (WORD_CHAR_RE.test(next)) {
            return false;
        }
        if (
            next === "'" &&
            !foldedTarget.endsWith("'") &&
            end + 1 < foldedText.length &&
            WORD_CHAR_RE.test(foldedText[end + 1])
        ) {
            return false;
        }
    }

    return true;
}

export function renderHighlightedText(container: HTMLElement, text: string, targetWord: string): void {
    container.replaceChildren();
    if (!text) {
        return;
    }

    const sourceText = text.normalize('NFC');
    const cleanTarget = targetWord.trim().normalize('NFC');
    if (!cleanTarget) {
        container.appendChild(document.createTextNode(sourceText));
        return;
    }

    const foldedText = sourceText.replace(FOLD_APOSTROPHE_RE, "'");
    const foldedTarget = cleanTarget.replace(FOLD_APOSTROPHE_RE, "'");
    const escaped = foldedTarget.replace(REGEX_META_RE, '\\$&');
    const matcher = new RegExp(escaped, 'giu');

    let lastIndex = 0;
    let match = matcher.exec(foldedText);
    while (match !== null) {
        const start = match.index;
        const matchedText = match[0];
        if (!matchedText.length) {
            matcher.lastIndex += 1;
            match = matcher.exec(foldedText);
            continue;
        }
        const end = start + matchedText.length;

        if (isWordBoundary(foldedText, foldedTarget, start, end)) {
            if (start > lastIndex) {
                container.appendChild(document.createTextNode(sourceText.slice(lastIndex, start)));
            }
            container.appendChild(
                el('mark', {
                    className: 'dash-kwic-hit',
                    textContent: sourceText.slice(start, end)
                })
            );
            lastIndex = end;
        }
        match = matcher.exec(foldedText);
    }

    if (lastIndex < sourceText.length) {
        container.appendChild(document.createTextNode(sourceText.slice(lastIndex)));
    }
}

export function formatNumber(n: number | string): string {
    const num = Number(n);
    if (Number.isNaN(num)) {
        return String(n);
    }
    return num.toLocaleString('vi-VN');
}

export function debounce<T extends (...args: never[]) => void>(fn: T, delayMs = 200): T {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return ((...args: unknown[]) => {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
        timer = setTimeout(() => {
            Reflect.apply(fn, undefined, args);
        }, delayMs);
    }) as unknown as T;
}

function buildPageRange(current: number, total: number): Array<number | '...'> {
    if (total <= 7) {
        return Array.from({ length: total }, (_, idx) => idx + 1);
    }
    const pages: Array<number | '...'> = [1];
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);

    if (start > 2) {
        pages.push('...');
    }
    for (let p = start; p <= end; p += 1) {
        pages.push(p);
    }
    if (end < total - 1) {
        pages.push('...');
    }
    pages.push(total);
    return pages;
}

export function createPaginationBar(
    page: number,
    totalPages: number,
    totalItems: number,
    pageSize: number,
    onPageChange: (nextPage: number) => void
): HTMLElement {
    const safeTotalPages = Math.max(1, totalPages);
    const safePage = Math.min(Math.max(1, page), safeTotalPages);
    const fromItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
    const toItem = Math.min(totalItems, safePage * pageSize);

    const info = el('div', {
        textContent:
            totalItems === 0
                ? 'Không có mục phù hợp'
                : `Hiển thị ${formatNumber(fromItem)}–${formatNumber(toItem)} / ${formatNumber(totalItems)} mục (Trang ${formatNumber(safePage)}/${formatNumber(safeTotalPages)})`
    });

    const controls = el('div', { className: 'dash-pagination-controls' });

    controls.appendChild(
        el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                disabled: safePage <= 1,
                'aria-label': 'Trang trước',
                onClick: () => {
                    if (safePage > 1) {
                        onPageChange(safePage - 1);
                    }
                }
            },
            [iconNode('chevron-left', 14), 'Trước']
        )
    );

    for (const token of buildPageRange(safePage, safeTotalPages)) {
        if (token === '...') {
            controls.appendChild(el('span', { className: 'dash-pill', textContent: '...' }));
            continue;
        }
        const targetPage = token;
        controls.appendChild(
            el('button', {
                type: 'button',
                className: targetPage === safePage ? 'dash-btn dash-btn-sm dash-btn-primary' : 'dash-btn dash-btn-sm',
                textContent: formatNumber(targetPage),
                'aria-current': targetPage === safePage ? 'page' : 'false',
                onClick: () => {
                    if (targetPage !== safePage) {
                        onPageChange(targetPage);
                    }
                }
            })
        );
    }

    controls.appendChild(
        el(
            'button',
            {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                disabled: safePage >= safeTotalPages,
                'aria-label': 'Trang sau',
                onClick: () => {
                    if (safePage < safeTotalPages) {
                        onPageChange(safePage + 1);
                    }
                }
            },
            ['Sau', iconNode('chevron-right', 14)]
        )
    );

    return el('div', { className: 'dash-pagination' }, [info, controls]);
}

export function createLoadingBox(message: string): HTMLElement {
    return el(
        'div',
        {
            className: 'dash-loading',
            role: 'status',
            'aria-live': 'polite'
        },
        [
            iconNode('rotate-cw', 22, 'lucide-icon dash-spin'),
            el('p', { className: 'dash-empty-desc', textContent: message })
        ]
    );
}

export function createEmptyBox(title: string, desc: string): HTMLElement {
    return el('div', { className: 'dash-empty' }, [
        iconNode('folder-open', 24),
        el('h3', { className: 'dash-empty-title', textContent: title }),
        el('p', { className: 'dash-empty-desc', textContent: desc })
    ]);
}
