import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';
import { normalizeOrthography } from '../dashboard-data.service';
import { debounce, el, formatNumber, iconNode } from '../dashboard-dom';
import { formatFriendlyEntryKind } from '../dashboard-labels';
import type { EntryKindValue } from '../dashboard-types';
import { inferEntryKindFromText } from './dictionary-modal';

export interface ImportedDictionaryDraft {
    viet: string;
    ethnic: string;
    kind: EntryKindValue;
    pronunciation: string;
    audioUrl: string;
    exampleViet: string;
    exampleEthnic: string;
    topic: string;
    dakTo: string;
    vov4: string;
    status: string;
    normalizedChanged: boolean;
}

export interface ParsedImportBatch {
    items: ImportedDictionaryDraft[];
    skipped: number;
    normalizedCount: number;
    error?: string;
}

function normalizeHeaderKey(raw: string): string {
    return raw
        .replace(/^\uFEFF/, '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

const HEADER_ALIASES: Record<string, keyof Omit<ImportedDictionaryDraft, 'normalizedChanged'>> = {
    v: 'viet',
    vi: 'viet',
    viet: 'viet',
    vietnamese: 'viet',
    tieng_viet: 'viet',
    nghia_viet: 'viet',
    x: 'ethnic',
    xd: 'ethnic',
    ethnic: 'ethnic',
    xodang: 'ethnic',
    xo_dang: 'ethnic',
    tieng_xo_dang: 'ethnic',
    tu_xo_dang: 'ethnic',
    kind: 'kind',
    loai: 'kind',
    loai_tu: 'kind',
    entry_kind: 'kind',
    p: 'pronunciation',
    pronunciation: 'pronunciation',
    phien_am: 'pronunciation',
    phat_am: 'pronunciation',
    a: 'audioUrl',
    audio: 'audioUrl',
    audio_url: 'audioUrl',
    giong_doc: 'audioUrl',
    ev: 'exampleViet',
    example_viet: 'exampleViet',
    vi_du_viet: 'exampleViet',
    ex: 'exampleEthnic',
    example_ethnic: 'exampleEthnic',
    vi_du_xo_dang: 'exampleEthnic',
    t: 'topic',
    topic: 'topic',
    chu_de: 'topic',
    d: 'dakTo',
    dak_to: 'dakTo',
    dak_to_variant: 'dakTo',
    b: 'vov4',
    vov4: 'vov4',
    vov4_variant: 'vov4',
    st: 'status',
    status: 'status',
    trang_thai: 'status'
};

function parseKindValue(raw: string, viet: string, ethnic: string): EntryKindValue {
    const clean = normalizeHeaderKey(raw);
    if (clean === 'word' || clean === 'tu' || clean === 'tu_don') return 'word';
    if (clean === 'phrase' || clean === 'cum' || clean === 'cum_tu') return 'phrase';
    if (clean === 'sentence' || clean === 'cau') return 'sentence';
    return inferEntryKindFromText(viet, ethnic);
}

function buildDraftFromRecord(rawRecord: Record<string, unknown>): ImportedDictionaryDraft | null {
    const mapped: Partial<Record<keyof Omit<ImportedDictionaryDraft, 'normalizedChanged'>, string>> = {};
    for (const [k, v] of Object.entries(rawRecord)) {
        const targetKey = HEADER_ALIASES[normalizeHeaderKey(k)];
        if (targetKey && v !== null && v !== undefined) {
            mapped[targetKey] = String(v).trim();
        }
    }

    const rawViet = mapped.viet || '';
    const rawEthnic = mapped.ethnic || '';
    const viet = normalizeOrthography(rawViet).trim();
    const ethnic = normalizeOrthography(rawEthnic).trim();
    if (!viet || !ethnic) {
        return null;
    }

    const rawPron = mapped.pronunciation || '';
    const rawExV = mapped.exampleViet || '';
    const rawExX = mapped.exampleEthnic || '';
    const rawTopic = mapped.topic || '';
    const rawDakTo = mapped.dakTo || '';
    const rawVov4 = mapped.vov4 || '';

    const pronunciation = normalizeOrthography(rawPron).trim();
    const exampleViet = normalizeOrthography(rawExV).trim();
    const exampleEthnic = normalizeOrthography(rawExX).trim();
    const topic = normalizeOrthography(rawTopic).trim();
    const dakTo = normalizeOrthography(rawDakTo).trim();
    const vov4 = normalizeOrthography(rawVov4).trim();

    const normalizedChanged =
        viet !== rawViet ||
        ethnic !== rawEthnic ||
        pronunciation !== rawPron ||
        exampleViet !== rawExV ||
        exampleEthnic !== rawExX ||
        dakTo !== rawDakTo ||
        vov4 !== rawVov4;

    return {
        viet,
        ethnic,
        kind: parseKindValue(mapped.kind || '', viet, ethnic),
        pronunciation,
        audioUrl: (mapped.audioUrl || '').trim(),
        exampleViet,
        exampleEthnic,
        topic,
        dakTo,
        vov4,
        status: (mapped.status || '').trim() || 'DA_XAC_THUC_DA_NGUON',
        normalizedChanged
    };
}

function detectDelimiter(headerLine: string): string {
    const candidates = [',', ';', '\t'];
    let best = ',';
    let bestCount = -1;
    for (const delim of candidates) {
        const count = headerLine.split(delim).length - 1;
        if (count > bestCount) {
            bestCount = count;
            best = delim;
        }
    }
    return best;
}

function parseCsvRows(text: string): string[][] {
    const clean = text.replace(/^\uFEFF/, '');
    const firstNewline = clean.search(/\r?\n/);
    const headerSlice = firstNewline >= 0 ? clean.slice(0, firstNewline) : clean;
    const delimiter = detectDelimiter(headerSlice);

    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i += 1) {
        const ch = clean[i];
        if (inQuotes) {
            if (ch === '"') {
                if (clean[i + 1] === '"') {
                    currentField += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                currentField += ch;
            }
            continue;
        }

        if (ch === '"') {
            inQuotes = true;
        } else if (ch === delimiter) {
            currentRow.push(currentField);
            currentField = '';
        } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && clean[i + 1] === '\n') {
                i += 1;
            }
            currentRow.push(currentField);
            if (currentRow.some((cell) => cell.trim() !== '')) {
                rows.push(currentRow);
            }
            currentRow = [];
            currentField = '';
        } else {
            currentField += ch;
        }
    }

    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
    }

    return rows;
}

export function parseDictionaryImportText(rawText: string): ParsedImportBatch {
    const trimmed = (rawText || '').replace(/^\uFEFF/, '').trim();
    if (!trimmed) {
        return { items: [], skipped: 0, normalizedCount: 0 };
    }

    const items: ImportedDictionaryDraft[] = [];
    let skipped = 0;
    let normalizedCount = 0;

    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
            const parsed = JSON.parse(trimmed) as unknown;
            const list = Array.isArray(parsed)
                ? parsed
                : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
                      ? (parsed as { items: unknown[] }).items
                      : [parsed]);

            for (const item of list) {
                if (!item || typeof item !== 'object') {
                    skipped += 1;
                    continue;
                }
                const draft = buildDraftFromRecord(item as Record<string, unknown>);
                if (!draft) {
                    skipped += 1;
                    continue;
                }
                if (draft.normalizedChanged) normalizedCount += 1;
                items.push(draft);
            }
            return { items, skipped, normalizedCount };
        } catch {
            return {
                items: [],
                skipped: 0,
                normalizedCount: 0,
                error: 'Không thể đọc cấu trúc dữ liệu dán vào. Hãy kiểm tra lại định dạng bảng tính hoặc tệp dữ liệu.'
            };
        }
    }

    const rows = parseCsvRows(trimmed);
    if (rows.length === 0) {
        return { items: [], skipped: 0, normalizedCount: 0 };
    }

    const firstRow = rows[0];
    const hasHeader = firstRow.some((cell) => Boolean(HEADER_ALIASES[normalizeHeaderKey(cell)]));
    const headers = hasHeader
        ? firstRow
        : ['viet', 'ethnic', 'pronunciation', 'topic', 'example_viet', 'example_ethnic'];
    const dataRows = hasHeader ? rows.slice(1) : rows;

    for (const row of dataRows) {
        const record: Record<string, string> = {};
        for (let i = 0; i < headers.length; i += 1) {
            record[headers[i]] = row[i] ?? '';
        }
        const draft = buildDraftFromRecord(record);
        if (!draft) {
            skipped += 1;
            continue;
        }
        if (draft.normalizedChanged) normalizedCount += 1;
        items.push(draft);
    }

    return { items, skipped, normalizedCount };
}

export function openDictionaryImportModal(options: {
    onImport: (items: ImportedDictionaryDraft[]) => Promise<void>;
    notify: (msg: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
}): void {
    let parsedBatch: ParsedImportBatch = { items: [], skipped: 0, normalizedCount: 0 };

    const fileInput = el('input', {
        type: 'file',
        accept: '.csv,.json,.txt',
        className: 'dash-input',
        'aria-label': 'Chọn tệp dữ liệu để nhập hàng loạt'
    });

    const textArea = el('textarea', {
        className: 'dash-textarea dash-import-textarea',
        rows: 6,
        placeholder: 'Dán trực tiếp bảng tính (cột: Tiếng Việt, Tiếng Xơ Đăng, Phiên âm, Chủ đề, Ví dụ Việt, Ví dụ Xơ Đăng)...',
        'aria-label': 'Nội dung dữ liệu nhập hàng loạt'
    });

    const summaryHost = el('div', { className: 'dash-chip-row' });
    const errorBox = el('div', { className: 'dash-warn-banner', role: 'alert', style: { display: 'none' } });
    const previewHost = el('div', { className: 'dash-import-preview' });

    const closeIconBtn = el('button', { type: 'button', className: 'dash-icon-btn', 'aria-label': 'Đóng' }, [
        iconNode('x', 16)
    ]);
    const cancelBtn = el('button', { type: 'button', className: 'dash-btn', textContent: 'Hủy' });
    const submitBtn = el('button', {
        type: 'submit',
        className: 'dash-btn dash-btn-primary',
        disabled: true,
        textContent: 'Nhập vào Kho Từ điển'
    });

    const renderPreview = (): void => {
        if (parsedBatch.error) {
            errorBox.replaceChildren(el('span', { textContent: parsedBatch.error }));
            errorBox.style.display = 'flex';
        } else {
            errorBox.style.display = 'none';
            errorBox.replaceChildren();
        }

        summaryHost.replaceChildren();
        if (parsedBatch.items.length > 0 || parsedBatch.skipped > 0) {
            summaryHost.appendChild(
                el('span', {
                    className: 'dash-pill dash-pill-primary',
                    textContent: `${formatNumber(parsedBatch.items.length)} mục hợp lệ`
                })
            );
            if (parsedBatch.normalizedCount > 0) {
                summaryHost.appendChild(
                    el('span', {
                        className: 'dash-pill dash-pill-tertiary',
                        textContent: `${formatNumber(parsedBatch.normalizedCount)} mục đã tự chuẩn hóa chính tả`
                    })
                );
            }
            if (parsedBatch.skipped > 0) {
                summaryHost.appendChild(
                    el('span', {
                        className: 'dash-pill dash-pill-secondary',
                        textContent: `${formatNumber(parsedBatch.skipped)} dòng thiếu nghĩa bị bỏ qua`
                    })
                );
            }
        }

        submitBtn.disabled = parsedBatch.items.length === 0;
        submitBtn.textContent =
            parsedBatch.items.length > 0
                ? `Nhập ${formatNumber(parsedBatch.items.length)} mục vào Kho Từ điển`
                : 'Nhập vào Kho Từ điển';

        previewHost.replaceChildren();
        if (parsedBatch.items.length === 0) return;

        const previewRows = parsedBatch.items.slice(0, 10);
        const tbody = el(
            'tbody',
            null,
            previewRows.map((item) =>
                el('tr', null, [
                    el('td', { className: 'dash-td-strong', textContent: item.viet }),
                    el('td', { className: 'dash-xd-word', textContent: item.ethnic }),
                    el('td', { textContent: formatFriendlyEntryKind(item.kind) }),
                    el('td', { textContent: item.pronunciation || '—' }),
                    el('td', { textContent: item.topic || '—' })
                ])
            )
        );

        previewHost.appendChild(
            el('div', { className: 'dash-table-wrap' }, [
                el('table', { className: 'dash-table' }, [
                    el('thead', null, [
                        el('tr', null, [
                            el('th', { textContent: 'Tiếng Việt' }),
                            el('th', { textContent: 'Tiếng Xơ Đăng' }),
                            el('th', { textContent: 'Loại' }),
                            el('th', { textContent: 'Phiên âm' }),
                            el('th', { textContent: 'Chủ đề' })
                        ])
                    ]),
                    tbody
                ])
            ])
        );
        if (parsedBatch.items.length > previewRows.length) {
            previewHost.appendChild(
                el('p', {
                    className: 'dash-panel-sub',
                    textContent: `Đang xem trước 10/${formatNumber(parsedBatch.items.length)} mục đầu tiên.`
                })
            );
        }
    };

    let lastParsedRaw = '';
    const handleRawText = (raw: string): void => {
        lastParsedRaw = raw;
        parsedBatch = parseDictionaryImportText(raw);
        renderPreview();
    };

    const debouncedHandleRawText = debounce(() => {
        handleRawText(textArea.value);
    }, 250);

    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        void file
            .text()
            .then((content) => {
                textArea.value = content;
                handleRawText(content);
            })
            .catch(() => {
                options.notify('Không thể đọc tệp đã chọn.', 'error');
            });
    });

    textArea.addEventListener('input', () => {
        if (textArea.value.length > 2000) {
            debouncedHandleRawText();
        } else {
            handleRawText(textArea.value);
        }
    });

    const form = el('form', { className: 'dash-modal dash-modal-lg' }, [
        el('div', { className: 'dash-modal-head' }, [
            el('h2', { id: 'dashImportModalTitle', className: 'dash-panel-title', textContent: 'Nhập hàng loạt từ tệp bảng tính' }),
            closeIconBtn
        ]),
        el('div', { className: 'dash-modal-body' }, [
            el('p', {
                className: 'dash-panel-sub',
                textContent: 'Hỗ trợ tệp bảng tính (.csv) hoặc tệp dữ liệu có cấu trúc. Hệ thống tự động chuẩn hóa chính tả tiếng Xơ Đăng và cho xem trước trước khi lưu.'
            }),
            el('div', { className: 'dash-field' }, [
                el('label', { textContent: 'Chọn tệp từ máy' }),
                fileInput
            ]),
            el('div', { className: 'dash-field' }, [
                el('label', { textContent: 'Hoặc dán trực tiếp nội dung' }),
                textArea
            ]),
            errorBox,
            summaryHost,
            previewHost
        ]),
        el('div', { className: 'dash-modal-foot' }, [cancelBtn, submitBtn])
    ]);

    const backdrop = el(
        'div',
        {
            className: 'dash-modal-backdrop open',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': 'dashImportModalTitle'
        },
        [form]
    );

    const closeModal = (): void => {
        closeAccessibleModal(backdrop);
        backdrop.remove();
    };

    closeIconBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal();
    });

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (textArea.value !== lastParsedRaw) {
            handleRawText(textArea.value);
        }
        if (parsedBatch.items.length === 0) return;
        submitBtn.disabled = true;
        void (async () => {
            try {
                await options.onImport(parsedBatch.items);
                closeModal();
            } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : 'Không thể nhập dữ liệu hàng loạt.';
                errorBox.replaceChildren(el('span', { textContent: msg }));
                errorBox.style.display = 'flex';
                submitBtn.disabled = false;
            }
        })();
    });

    document.body.appendChild(backdrop);
    openAccessibleModal(backdrop, {
        onClose: closeModal,
        initialFocus: textArea,
        labelledById: 'dashImportModalTitle'
    });
}
