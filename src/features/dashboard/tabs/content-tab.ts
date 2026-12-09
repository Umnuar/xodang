import {
    createSupabaseChatFaq,
    createSupabaseGameItem,
    createSupabaseQuizItem,
    deleteSupabaseChatFaq,
    deleteSupabaseGameItem,
    deleteSupabaseQuizItem,
    fetchSupabaseChatFaqs,
    fetchSupabaseGameItems,
    fetchSupabaseQuizItems,
    isAdminAuthenticated,
    isSupabaseConfigured,
    updateSupabaseChatFaq,
    updateSupabaseGameItem,
    updateSupabaseQuizItem
} from '@/services/supabase.service';
import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';
import type {
    ChatReviewItem,
    ContentSubTabId,
    DashboardContext,
    DashboardP0QaData,
    GameReviewItem,
    QuizReviewItem
} from '../dashboard-types';
import { FLAG_LABELS, formatFriendlyFlag } from '../dashboard-labels';
import {
    loadP0QaData,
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
import {
    createDiacriticKeypad,
    humanizeTrace,
    nextFieldId,
    openDashboardConfirmModal,
    renderOrthoBanner,
    wireSubtabListKeyboard
} from '../dashboard-shared';

const PAGE_SIZE = 30;

function isMissingPromptItem(item: GameReviewItem): boolean {
    return item.missingPrompt || !item.prompt || item.prompt.includes('CAN_GIAO_VIEN_BO_SUNG_CAU_HOI');
}

function isNeedsReviewGameItem(item: GameReviewItem): boolean {
    return isMissingPromptItem(item) || item.status !== 'OK_DA_CHUAN_HOA_NFC';
}

function formatQuizNote(raw: string): string {
    const trimmed = (raw || '').trim();
    if (!trimmed || trimmed === 'OK_DA_CHUAN_HOA_NFC') {
        return '';
    }
    if (FLAG_LABELS[trimmed]) {
        return FLAG_LABELS[trimmed];
    }
    return humanizeTrace(trimmed);
}

function getNextSafeNumericId(existingIds: string[]): string {
    let maxId = 0;
    for (const rawId of existingIds) {
        const parsed = Number.parseInt(String(rawId).trim(), 10);
        if (Number.isFinite(parsed) && parsed > maxId) {
            maxId = parsed;
        }
    }
    return String(maxId + 1);
}

function isFormControl(node: HTMLElement): boolean {
    return (
        node instanceof HTMLInputElement ||
        node instanceof HTMLSelectElement ||
        node instanceof HTMLTextAreaElement
    );
}

function openFormModal(options: {
    title: string;
    fields: Array<{ label: string; input: HTMLElement; full?: boolean }>;
    submitLabel: string;
    onSubmit: () => Promise<void>;
}): void {
    let closed = false;
    const close = (): void => {
        if (closed) return;
        closed = true;
        closeAccessibleModal(backdrop);
        backdrop.remove();
    };

    const titleId = nextFieldId('contentModalTitle');
    const errorBox = el('div', {
        className: 'dash-warn-banner',
        role: 'alert',
        style: { display: 'none' }
    });

    const submitBtn = el('button', {
        type: 'submit',
        className: 'dash-btn dash-btn-primary'
    }, [iconNode('save', 15), el('span', { textContent: options.submitLabel })]);

    let firstControl: HTMLElement | null = null;
    const fieldNodes = options.fields.map((f) => {
        if (isFormControl(f.input)) {
            if (!f.input.id) {
                f.input.id = nextFieldId('contentField');
            }
            if (!firstControl && !(f.input as HTMLInputElement).readOnly) {
                firstControl = f.input;
            }
            return el('div', { className: f.full ? 'dash-field dash-field-full' : 'dash-field' }, [
                el('label', { className: 'dash-field-label', htmlFor: f.input.id, textContent: f.label }),
                f.input
            ]);
        }
        return el('div', { className: f.full ? 'dash-field dash-field-full' : 'dash-field' }, [
            el('span', { className: 'dash-field-label', textContent: f.label }),
            f.input
        ]);
    });

    const form = el('form', { className: 'dash-modal dash-modal-wide' }, [
        el('div', { className: 'dash-modal-head' }, [
            el('h3', { id: titleId, className: 'dash-panel-title', textContent: options.title }),
            el('button', {
                type: 'button',
                className: 'dash-icon-btn',
                'aria-label': 'Đóng',
                onClick: close
            }, [iconNode('x', 16)])
        ]),
        el('div', { className: 'dash-modal-body' }, [
            el('div', { className: 'dash-form-grid' }, fieldNodes),
            errorBox
        ]),
        el('div', { className: 'dash-modal-foot' }, [
            el('button', { type: 'button', className: 'dash-btn', textContent: 'Hủy', onClick: close }),
            submitBtn
        ])
    ]);

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        void (async () => {
            errorBox.style.display = 'none';
            errorBox.replaceChildren();
            submitBtn.disabled = true;
            try {
                await options.onSubmit();
                close();
            } catch (err: unknown) {
                const msg = err instanceof Error && err.message
                    ? err.message
                    : 'Không thể lưu dữ liệu. Vui lòng kiểm tra lại và thử lại.';
                errorBox.replaceChildren(iconNode('alert-triangle', 15), el('span', { textContent: msg }));
                errorBox.style.display = 'flex';
            } finally {
                submitBtn.disabled = false;
            }
        })();
    });

    const backdrop = el('div', {
        className: 'dash-modal-backdrop open',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId
    }, [form]);

    backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
    });

    document.body.appendChild(backdrop);
    openAccessibleModal(backdrop, {
        onClose: close,
        initialFocus: firstControl,
        labelledById: titleId
    });
}

function renderQuizPane(
    host: HTMLElement,
    baseItems: QuizReviewItem[],
    ctx: DashboardContext,
    canEdit: () => boolean,
    onCountChange: (nextCount: number) => void
): void {
    const deletedSet = new Set(ctx.persisted.deletedQuizIds);
    let items: QuizReviewItem[] = [
        ...ctx.persisted.addedQuizzes,
        ...baseItems
            .filter((item) => !deletedSet.has(item.id))
            .map((item) => ctx.persisted.quizEdits[item.id] || item)
    ];
    onCountChange(items.length);

    const searchInput = el('input', {
        className: 'dash-input',
        type: 'search',
        'aria-label': 'Tìm kiếm câu hỏi trắc nghiệm',
        placeholder: 'Tìm câu hỏi trắc nghiệm, đáp án hoặc chủ đề...'
    });
    searchInput.value = ctx.state.quizSearch;

    const addBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-primary'
    }, [iconNode('plus', 15), el('span', { textContent: 'Thêm câu trắc nghiệm' })]);

    const resultsHost = el('div');

    const openQuizEditor = (mode: 'create' | 'edit', existing?: QuizReviewItem): void => {
        if (!canEdit()) return;
        const suggestedId = getNextSafeNumericId([
            ...items.map((x) => x.id),
            ...ctx.persisted.deletedQuizIds
        ]);
        const idInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Số thứ tự / mã câu...' });
        idInput.value = existing?.id || suggestedId;
        idInput.readOnly = mode === 'edit';

        const catInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Chủ đề...' });
        catInput.value = existing?.cat || 'Chung';

        const qInput = el('textarea', { className: 'dash-input dash-textarea', rows: '2', placeholder: 'Nội dung câu hỏi...' });
        qInput.value = existing?.q || '';

        const aInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Lựa chọn A...' });
        aInput.value = existing?.a || '';
        const bInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Lựa chọn B...' });
        bInput.value = existing?.b || '';
        const cInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Lựa chọn C...' });
        cInput.value = existing?.c || '';
        const dInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Lựa chọn D...' });
        dInput.value = existing?.d || '';

        const ansSelect = el('select', { className: 'dash-select' });
        for (const ch of ['A', 'B', 'C', 'D']) {
            const opt = el('option', { textContent: `Đáp án ${ch}` });
            opt.value = ch;
            opt.selected = (existing?.ans || 'A').toUpperCase() === ch;
            ansSelect.appendChild(opt);
        }

        const noteInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Giải thích hoặc ghi chú...' });
        noteInput.value = formatQuizNote(existing?.note || '');

        openFormModal({
            title: mode === 'create' ? 'Thêm câu hỏi trắc nghiệm mới' : `Chỉnh sửa Câu ${existing?.id || ''}`,
            submitLabel: mode === 'create' ? 'Thêm câu hỏi' : 'Lưu câu hỏi',
            fields: [
                { label: 'Mã câu', input: idInput },
                { label: 'Chủ đề', input: catInput },
                { label: 'Nội dung câu hỏi', input: qInput, full: true },
                { label: 'Chèn ký tự Xơ Đăng', input: createDiacriticKeypad(qInput), full: true },
                { label: 'Đáp án A', input: aInput },
                { label: 'Đáp án B', input: bInput },
                { label: 'Đáp án C', input: cInput },
                { label: 'Đáp án D', input: dInput },
                { label: 'Đáp án đúng', input: ansSelect },
                { label: 'Ghi chú / giải thích', input: noteInput }
            ],
            onSubmit: async () => {
                const trimmedId = idInput.value.trim();
                const ansKey = ansSelect.value as 'A' | 'B' | 'C' | 'D';
                const nextItem: QuizReviewItem = {
                    id: trimmedId || suggestedId,
                    q: normalizeOrthography(qInput.value).trim(),
                    a: normalizeOrthography(aInput.value).trim(),
                    b: normalizeOrthography(bInput.value).trim(),
                    c: normalizeOrthography(cInput.value).trim(),
                    d: normalizeOrthography(dInput.value).trim(),
                    ans: ansKey,
                    cat: normalizeOrthography(catInput.value).trim() || 'Chung',
                    note: normalizeOrthography(noteInput.value).trim()
                };
                if (!nextItem.q || !nextItem.a || !nextItem.b) {
                    throw new Error('Vui lòng nhập nội dung câu hỏi và tối thiểu 2 lựa chọn A, B.');
                }
                const optionValues: Record<'A' | 'B' | 'C' | 'D', string> = {
                    A: nextItem.a,
                    B: nextItem.b,
                    C: nextItem.c,
                    D: nextItem.d
                };
                if (!optionValues[ansKey]) {
                    throw new Error(
                        `Đáp án đúng đang chọn là ${ansKey} nhưng ô Đáp án ${ansKey} đang trống. Vui lòng nhập nội dung cho đáp án ${ansKey} hoặc chọn lại đáp án đúng.`
                    );
                }
                if (mode === 'create' && items.some((x) => x.id === nextItem.id)) {
                    throw new Error(`Mã câu "${nextItem.id}" đã tồn tại. Vui lòng chọn mã câu khác để không ghi đè câu cũ.`);
                }

                if (isSupabaseConfigured() && isAdminAuthenticated()) {
                    if (mode === 'create') {
                        await createSupabaseQuizItem({
                            id: nextItem.id,
                            question: nextItem.q,
                            option_a: nextItem.a,
                            option_b: nextItem.b,
                            option_c: nextItem.c,
                            option_d: nextItem.d,
                            correct_answer: ansKey,
                            category: nextItem.cat,
                            note: nextItem.note
                        });
                    } else {
                        await updateSupabaseQuizItem(nextItem.id, {
                            question: nextItem.q,
                            option_a: nextItem.a,
                            option_b: nextItem.b,
                            option_c: nextItem.c,
                            option_d: nextItem.d,
                            correct_answer: ansKey,
                            category: nextItem.cat,
                            note: nextItem.note
                        });
                    }
                    ctx.setCloudSyncStatus('synced');
                    ctx.refreshAppData('quiz', { skipPendingCount: true });
                } else {
                    if (mode === 'create') {
                        ctx.persisted.addedQuizzes = [nextItem, ...ctx.persisted.addedQuizzes];
                    } else {
                        ctx.persisted.quizEdits[nextItem.id] = nextItem;
                    }
                    ctx.stageEdit('Data_Tracnghiem', `Câu ${nextItem.id}`, 'Cap_Nhat_Hoc_Lieu', existing?.q || '(mới)', nextItem.q, nextItem.cat);
                    await ctx.savePersisted();
                }

                if (mode === 'create') {
                    items = [nextItem, ...items];
                } else {
                    items = items.map((x) => (x.id === nextItem.id ? nextItem : x));
                }
                onCountChange(items.length);
                ctx.notify(`Đã lưu Câu ${nextItem.id}.`, 'success');
                renderList();
            }
        });
    };

    const renderList = (): void => {
        const query = normalizeOrthography(ctx.state.quizSearch.trim().toLowerCase());
        const filtered = query
            ? items.filter((q) => {
                const blob = normalizeOrthography(
                    `${q.id} ${q.q} ${q.a} ${q.b} ${q.c} ${q.d} ${q.cat} ${formatQuizNote(q.note)}`.toLowerCase()
                );
                return blob.includes(query);
            })
            : items;

        if (filtered.length === 0) {
            resultsHost.replaceChildren(createEmptyBox('Không tìm thấy câu trắc nghiệm', 'Thử từ khóa tìm kiếm khác.'));
            return;
        }

        const paged = paginateList(filtered, ctx.state.quizPage, PAGE_SIZE);
        ctx.state.quizPage = paged.page;
        const topicCount = new Set(items.map((item) => item.cat.trim()).filter(Boolean)).size;

        const tbody = el('tbody');
        for (const q of paged.items) {
            let rowBusy = false;
            const editBtn = el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-secondary dash-btn-sm',
                onClick: () => {
                    if (!rowBusy) openQuizEditor('edit', q);
                }
            }, [iconNode('edit-3', 13), el('span', { textContent: 'Sửa' })]);

            const deleteBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm dash-icon-btn-danger',
                title: `Xóa Câu ${q.id}`,
                'aria-label': `Xóa Câu ${q.id}`,
                onClick: () => {
                    if (rowBusy) return;
                    void (async () => {
                        if (!canEdit()) return;
                        const ok = await openDashboardConfirmModal({
                            title: `Xóa Câu ${q.id}?`,
                            message: `Xóa câu hỏi "${q.q}" khỏi danh sách Trắc nghiệm?`,
                            confirmLabel: 'Xóa câu hỏi',
                            danger: true
                        });
                        if (!ok) return;
                        rowBusy = true;
                        editBtn.disabled = true;
                        deleteBtn.disabled = true;
                        try {
                            if (isSupabaseConfigured() && isAdminAuthenticated()) {
                                await deleteSupabaseQuizItem(q.id);
                                ctx.setCloudSyncStatus('synced');
                                ctx.refreshAppData('quiz', { skipPendingCount: true });
                            } else {
                                ctx.persisted.addedQuizzes = ctx.persisted.addedQuizzes.filter((x) => x.id !== q.id);
                                ctx.persisted.deletedQuizIds = [...ctx.persisted.deletedQuizIds, q.id];
                                ctx.stageEdit('Data_Tracnghiem', `Câu ${q.id}`, 'Xoa_Muc', q.q, '(đã xóa)', q.cat);
                                await ctx.savePersisted();
                            }
                            items = items.filter((x) => x.id !== q.id);
                            onCountChange(items.length);
                            ctx.notify(`Đã xóa Câu ${q.id}.`, 'info');
                            renderList();
                        } catch (err: unknown) {
                            ctx.notify(err instanceof Error ? err.message : 'Không thể xóa câu hỏi lúc này.', 'error');
                        } finally {
                            rowBusy = false;
                            editBtn.disabled = false;
                            deleteBtn.disabled = false;
                        }
                    })();
                }
            }, [iconNode('trash-2', 14)]);

            const correctKey = (q.ans || 'A').toUpperCase();
            const optionDefs: Array<[string, string]> = [
                ['A', q.a],
                ['B', q.b],
                ['C', q.c],
                ['D', q.d]
            ];
            const optionChips: HTMLElement[] = [];
            for (const [letter, optText] of optionDefs) {
                if (!optText) continue;
                const isCorrect = letter === correctKey;
                optionChips.push(
                    el('span', {
                        className: isCorrect ? 'dash-pill dash-pill-correct' : 'dash-pill dash-pill-tertiary'
                    }, [
                        isCorrect ? iconNode('check', 12) : null,
                        el('span', { textContent: `${letter}. ${optText}` })
                    ])
                );
            }

            const friendlyNote = formatQuizNote(q.note);

            tbody.appendChild(
                el('tr', null, [
                    el('td', { className: 'dash-td-meta-col', 'data-label': 'Mã câu' }, [
                        el('div', { className: 'dash-td-strong', textContent: 'Câu ' + q.id }),
                        el('span', { className: 'dash-topic-tag', title: q.cat || 'Chung', textContent: q.cat || 'Chung' })
                    ]),
                    el('td', { 'data-label': 'Nội dung & Đáp án' }, [
                        el('div', { className: 'dash-td-strong dash-clamp-2', title: q.q, textContent: q.q }),
                        el('div', { className: 'dash-chip-row dash-cell-tags' }, optionChips),
                        friendlyNote ? el('div', { className: 'dash-cell-meta dash-clamp-1', title: friendlyNote, textContent: friendlyNote }) : null
                    ]),
                    el('td', { className: 'dash-td-actions', 'data-label': 'Thao tác' }, [
                        el('div', { className: 'dash-row-actions' }, [editBtn, deleteBtn])
                    ])
                ])
            );
        }

        const table = el('table', { className: 'dash-table dash-table-quiz' }, [
            el('thead', null, [
                el('tr', null, [
                    el('th', { textContent: 'Mã câu & Chủ đề' }),
                    el('th', { textContent: 'Nội dung & Đáp án' }),
                    el('th', { textContent: 'Thao tác', style: { textAlign: 'right' } })
                ])
            ]),
            tbody
        ]);

        resultsHost.replaceChildren(
            el('div', { className: 'dash-panel dash-panel-flush' }, [
                el('div', { className: 'dash-panel-head' }, [
                    el('h3', { className: 'dash-panel-title', textContent: `Ngân hàng câu Trắc nghiệm (${formatNumber(items.length)})` }),
                    el('span', {
                        className: 'dash-pill',
                        textContent: query
                            ? `${formatNumber(filtered.length)} câu khớp bộ lọc`
                            : `${formatNumber(topicCount)} chủ đề`
                    })
                ]),
                el('div', { className: 'dash-table-wrap dash-table-wrap-cards dash-table-flush' }, [table]),
                createPaginationBar(paged.page, paged.totalPages, paged.totalItems, paged.pageSize, (nextPage) => {
                    ctx.state.quizPage = nextPage;
                    renderList();
                })
            ])
        );
    };

    addBtn.addEventListener('click', () => openQuizEditor('create'));
    const onSearch = debounce(() => {
        ctx.state.quizSearch = searchInput.value;
        ctx.state.quizPage = 1;
        renderList();
    }, 180);
    searchInput.addEventListener('input', onSearch);

    const filterBar = el('div', { className: 'dash-filter-bar' }, [
        el('div', { className: 'dash-search-wrap' }, [
            iconNode('search', 15, 'lucide-icon dash-search-icon'),
            searchInput
        ]),
        addBtn
    ]);

    host.replaceChildren(filterBar, resultsHost);
    renderList();
}

function renderGamePane(
    host: HTMLElement,
    baseItems: GameReviewItem[],
    ctx: DashboardContext,
    canEdit: () => boolean,
    onCountChange: (nextCount: number) => void
): void {
    const deletedSet = new Set(ctx.persisted.deletedGameIds);
    let items: GameReviewItem[] = [
        ...ctx.persisted.addedGames,
        ...baseItems
            .filter((item) => !deletedSet.has(item.id))
            .map((item) => ctx.persisted.gameEdits[item.id] || item)
    ];
    onCountChange(items.length);

    const searchInput = el('input', {
        className: 'dash-input',
        type: 'search',
        'aria-label': 'Tìm kiếm thẻ trò chơi',
        placeholder: 'Tìm câu hỏi, đáp án Xơ Đăng hoặc chế độ...'
    });
    searchInput.value = ctx.state.gameSearch;

    const addBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-primary'
    }, [iconNode('plus', 15), el('span', { textContent: 'Thêm thẻ trò chơi' })]);

    const chipRow = el('div', { className: 'dash-subtabs', role: 'group', 'aria-label': 'Lọc thẻ trò chơi' });
    const resultsHost = el('div');

    const openGameEditor = (mode: 'create' | 'edit', existing?: GameReviewItem): void => {
        if (!canEdit()) return;
        const suggestedId = getNextSafeNumericId([
            ...items.map((x) => x.id),
            ...ctx.persisted.deletedGameIds
        ]);
        const idInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Mã thẻ...' });
        idInput.value = existing?.id || suggestedId;
        idInput.readOnly = mode === 'edit';

        const gameModeInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Tên trò chơi / chế độ...' });
        gameModeInput.value = existing?.mode || 'Bảo vệ làng';

        const promptInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Câu hỏi tiếng Việt...' });
        promptInput.value = existing && !isMissingPromptItem(existing) ? existing.prompt : '';

        const answerInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Đáp án tiếng Xơ Đăng...' });
        answerInput.value = existing?.answer || '';

        const blockInput = el('input', { className: 'dash-input', type: 'number', min: '1', max: '20' });
        blockInput.value = String(existing?.block || 1);

        const catInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Chủ đề / Khối...' });
        catInput.value = existing?.cat || 'Khối 1';

        openFormModal({
            title: mode === 'create' ? 'Thêm thẻ trò chơi mới' : `Chỉnh sửa Thẻ ${existing?.id || ''}`,
            submitLabel: mode === 'create' ? 'Thêm thẻ' : 'Lưu thẻ',
            fields: [
                { label: 'Mã thẻ', input: idInput },
                { label: 'Chế độ chơi', input: gameModeInput },
                { label: 'Câu hỏi tiếng Việt', input: promptInput, full: true },
                { label: 'Đáp án Xơ Đăng', input: answerInput, full: true },
                { label: 'Chèn ký tự Xơ Đăng', input: createDiacriticKeypad(answerInput), full: true },
                { label: 'Khối', input: blockInput },
                { label: 'Nhóm / Chủ đề', input: catInput }
            ],
            onSubmit: async () => {
                const promptVal = normalizeOrthography(promptInput.value).trim();
                const answerVal = normalizeOrthography(answerInput.value).trim();
                if (!promptVal || !answerVal) {
                    throw new Error('Vui lòng nhập đầy đủ câu hỏi tiếng Việt và đáp án Xơ Đăng.');
                }
                const nextItem: GameReviewItem = {
                    id: idInput.value.trim() || suggestedId,
                    mode: normalizeOrthography(gameModeInput.value).trim() || 'Thẻ ôn tập',
                    prompt: promptVal,
                    missingPrompt: false,
                    answer: answerVal,
                    block: Math.max(1, Number.parseInt(blockInput.value, 10) || 1),
                    cat: normalizeOrthography(catInput.value).trim() || 'Chung',
                    status: 'OK_DA_CHUAN_HOA_NFC'
                };
                if (mode === 'create' && items.some((x) => x.id === nextItem.id)) {
                    throw new Error(`Mã thẻ "${nextItem.id}" đã tồn tại. Vui lòng đổi mã thẻ khác để không ghi đè thẻ cũ.`);
                }

                if (isSupabaseConfigured() && isAdminAuthenticated()) {
                    if (mode === 'create') {
                        await createSupabaseGameItem({
                            id: nextItem.id,
                            mode: nextItem.mode,
                            prompt: nextItem.prompt,
                            answer: nextItem.answer,
                            block: nextItem.block,
                            category: nextItem.cat,
                            status: nextItem.status
                        });
                    } else {
                        await updateSupabaseGameItem(nextItem.id, {
                            mode: nextItem.mode,
                            prompt: nextItem.prompt,
                            answer: nextItem.answer,
                            block: nextItem.block,
                            category: nextItem.cat,
                            status: nextItem.status
                        });
                    }
                    ctx.setCloudSyncStatus('synced');
                    ctx.refreshAppData('all', { skipPendingCount: true });
                } else {
                    if (mode === 'create') {
                        ctx.persisted.addedGames = [nextItem, ...ctx.persisted.addedGames];
                    } else {
                        ctx.persisted.gameEdits[nextItem.id] = nextItem;
                        ctx.persisted.gameFixed[nextItem.id] = nextItem.prompt;
                    }
                    ctx.stageEdit('Game', `Thẻ ${nextItem.id}`, 'Cap_Nhat_Hoc_Lieu', existing?.prompt || '(trống)', `${nextItem.prompt} — ${nextItem.answer}`, nextItem.mode);
                    await ctx.savePersisted();
                }

                if (mode === 'create') {
                    items = [nextItem, ...items];
                } else {
                    items = items.map((x) => (x.id === nextItem.id ? nextItem : x));
                }
                onCountChange(items.length);
                ctx.notify(`Đã lưu Thẻ ${nextItem.id}.`, 'success');
                renderList();
            }
        });
    };

    const renderList = (): void => {
        const filterDefs: Array<{ key: string; label: string }> = [
            { key: 'ALL', label: `Tất cả (${formatNumber(items.length)})` },
            { key: 'NEEDS_REVIEW', label: `Cần rà (${formatNumber(items.filter(isNeedsReviewGameItem).length)})` },
            { key: 'P0_THIEU_CAU_HOI_GOC', label: `Thiếu câu hỏi (${formatNumber(items.filter(isMissingPromptItem).length)})` }
        ];

        chipRow.replaceChildren();
        const activeFilter = ctx.state.gameFilter || 'ALL';
        for (const def of filterDefs) {
            const isActive = def.key === activeFilter;
            chipRow.appendChild(
                el('button', {
                    type: 'button',
                    className: isActive ? 'dash-subtab active' : 'dash-subtab',
                    'aria-pressed': String(isActive),
                    textContent: def.label,
                    onClick: () => {
                        ctx.state.gameFilter = def.key;
                        ctx.state.gamePage = 1;
                        renderList();
                    }
                })
            );
        }

        const query = normalizeOrthography(ctx.state.gameSearch.trim().toLowerCase());
        const filtered = items.filter((item) => {
            if (activeFilter === 'NEEDS_REVIEW' && !isNeedsReviewGameItem(item)) return false;
            if (activeFilter === 'P0_THIEU_CAU_HOI_GOC' && !isMissingPromptItem(item)) return false;
            if (!query) return true;
            const blob = normalizeOrthography(`${item.id} ${item.prompt} ${item.answer} ${item.mode} ${item.cat}`.toLowerCase());
            return blob.includes(query);
        });

        if (filtered.length === 0) {
            resultsHost.replaceChildren(createEmptyBox('Không có thẻ trò chơi nào phù hợp', 'Thử bộ lọc khác hoặc thêm thẻ mới.'));
            return;
        }

        const paged = paginateList(filtered, ctx.state.gamePage, PAGE_SIZE);
        ctx.state.gamePage = paged.page;

        const tbody = el('tbody');
        for (const item of paged.items) {
            let rowBusy = false;
            const missing = isMissingPromptItem(item);
            const editBtn = el('button', {
                type: 'button',
                className: missing ? 'dash-btn dash-btn-primary dash-btn-sm' : 'dash-btn dash-btn-secondary dash-btn-sm',
                onClick: () => {
                    if (!rowBusy) openGameEditor('edit', item);
                }
            }, [iconNode('edit-3', 13), el('span', { textContent: missing ? 'Bổ sung' : 'Sửa' })]);

            const deleteBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm dash-icon-btn-danger',
                title: `Xóa Thẻ ${item.id}`,
                'aria-label': `Xóa Thẻ ${item.id}`,
                onClick: () => {
                    if (rowBusy) return;
                    void (async () => {
                        if (!canEdit()) return;
                        const ok = await openDashboardConfirmModal({
                            title: `Xóa Thẻ ${item.id}?`,
                            message: `Xóa thẻ trò chơi "${item.answer}"?`,
                            confirmLabel: 'Xóa thẻ',
                            danger: true
                        });
                        if (!ok) return;
                        rowBusy = true;
                        editBtn.disabled = true;
                        deleteBtn.disabled = true;
                        try {
                            if (isSupabaseConfigured() && isAdminAuthenticated()) {
                                await deleteSupabaseGameItem(item.id);
                                ctx.setCloudSyncStatus('synced');
                                ctx.refreshAppData('all', { skipPendingCount: true });
                            } else {
                                ctx.persisted.addedGames = ctx.persisted.addedGames.filter((x) => x.id !== item.id);
                                ctx.persisted.deletedGameIds = [...ctx.persisted.deletedGameIds, item.id];
                                ctx.stageEdit('Game', `Thẻ ${item.id}`, 'Xoa_Muc', item.answer, '(đã xóa)', item.mode);
                                await ctx.savePersisted();
                            }
                            items = items.filter((x) => x.id !== item.id);
                            onCountChange(items.length);
                            ctx.notify(`Đã xóa Thẻ ${item.id}.`, 'info');
                            renderList();
                        } catch (err: unknown) {
                            ctx.notify(err instanceof Error ? err.message : 'Không thể xóa thẻ trò chơi lúc này.', 'error');
                        } finally {
                            rowBusy = false;
                            editBtn.disabled = false;
                            deleteBtn.disabled = false;
                        }
                    })();
                }
            }, [iconNode('trash-2', 14)]);

            tbody.appendChild(
                el('tr', null, [
                    el('td', { className: 'dash-td-meta-col', 'data-label': 'Thẻ' }, [
                        el('div', { className: 'dash-td-strong', textContent: 'Thẻ ' + item.id }),
                        el('div', { className: 'dash-cell-meta', textContent: `${item.cat || 'Chung'} · Khối ${item.block}` })
                    ]),
                    el('td', { 'data-label': 'Đáp án Xơ Đăng' }, [
                        el('div', { className: 'dash-xd-word dash-clamp-1', title: item.answer, textContent: item.answer }),
                        el('div', { className: 'dash-chip-row dash-cell-tags' }, [
                            el('span', {
                                className: missing ? 'dash-pill dash-pill-danger' : 'dash-pill dash-pill-primary',
                                textContent: formatFriendlyFlag(item.status)
                            })
                        ])
                    ]),
                    el('td', { 'data-label': 'Câu hỏi' }, [
                        el('div', {
                            className: missing ? 'dash-missing-prompt' : 'dash-clamp-2',
                            title: missing ? 'Chưa có câu hỏi tiếng Việt' : item.prompt,
                            textContent: missing ? 'Chưa có câu hỏi tiếng Việt' : item.prompt
                        })
                    ]),
                    el('td', { className: 'dash-td-actions', 'data-label': 'Thao tác' }, [
                        el('div', { className: 'dash-row-actions' }, [editBtn, deleteBtn])
                    ])
                ])
            );
        }

        const table = el('table', { className: 'dash-table dash-table-game' }, [
            el('thead', null, [
                el('tr', null, [
                    el('th', { textContent: 'Thẻ' }),
                    el('th', { textContent: 'Đáp án Xơ Đăng & Tình trạng' }),
                    el('th', { textContent: 'Câu hỏi tiếng Việt' }),
                    el('th', { textContent: 'Thao tác', style: { textAlign: 'right' } })
                ])
            ]),
            tbody
        ]);

        resultsHost.replaceChildren(
            el('div', { className: 'dash-panel dash-panel-flush' }, [
                el('div', { className: 'dash-table-wrap dash-table-wrap-cards dash-table-flush' }, [table]),
                createPaginationBar(paged.page, paged.totalPages, paged.totalItems, paged.pageSize, (nextPage) => {
                    ctx.state.gamePage = nextPage;
                    renderList();
                })
            ])
        );
    };

    addBtn.addEventListener('click', () => openGameEditor('create'));
    const onSearch = debounce(() => {
        ctx.state.gameSearch = searchInput.value;
        ctx.state.gamePage = 1;
        renderList();
    }, 180);
    searchInput.addEventListener('input', onSearch);

    const filterBar = el('div', { className: 'dash-filter-bar' }, [
        chipRow,
        el('div', { className: 'dash-search-wrap' }, [
            iconNode('search', 15, 'lucide-icon dash-search-icon'),
            searchInput
        ]),
        addBtn
    ]);

    host.replaceChildren(filterBar, resultsHost);
    renderList();
}

function renderChatPane(
    host: HTMLElement,
    baseItems: ChatReviewItem[],
    ctx: DashboardContext,
    canEdit: () => boolean,
    onCountChange: (nextCount: number) => void
): void {
    const deletedSet = new Set(ctx.persisted.deletedChatIds);
    let items: ChatReviewItem[] = [
        ...ctx.persisted.addedChats,
        ...baseItems
            .filter((item) => !deletedSet.has(item.id))
            .map((item) => ctx.persisted.chatEdits[item.id] || item)
    ];
    onCountChange(items.length);

    const checkInput = el('input', {
        className: 'dash-input',
        type: 'text',
        'aria-label': 'Kiểm tra nhanh dấu chữ Xơ Đăng',
        placeholder: 'Kiểm tra nhanh dấu chữ Xơ Đăng (nhập từ cần rà)...'
    });
    const diagHost = el('div');
    const updateDiag = (): void => {
        renderOrthoBanner(diagHost, checkInput.value);
    };
    checkInput.addEventListener('input', updateDiag);

    const inlineChecker = el('div', { className: 'dash-inline-checker' }, [
        el('div', { className: 'dash-inline-checker-row' }, [
            el('div', { className: 'dash-search-wrap' }, [
                iconNode('sparkles', 15, 'lucide-icon dash-search-icon'),
                checkInput
            ]),
            el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-secondary dash-btn-sm',
                textContent: 'Chuẩn hóa dấu',
                onClick: () => {
                    checkInput.value = normalizeOrthography(checkInput.value);
                    updateDiag();
                }
            })
        ]),
        diagHost
    ]);

    const addBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-primary'
    }, [iconNode('plus', 15), el('span', { textContent: 'Thêm câu hỏi Chatbot' })]);

    const searchInput = el('input', {
        className: 'dash-input',
        type: 'search',
        'aria-label': 'Tìm kiếm cặp hỏi đáp',
        placeholder: 'Tìm câu hỏi mẫu hoặc câu trả lời...'
    });
    searchInput.value = ctx.state.chatSearch;

    const tableHost = el('div');

    const openChatEditor = (mode: 'create' | 'edit', existing?: ChatReviewItem): void => {
        if (!canEdit()) return;
        const qInput = el('input', { className: 'dash-input', type: 'text', placeholder: 'Câu hỏi người dùng thường hỏi...' });
        qInput.value = existing?.q || '';
        const aInput = el('textarea', { className: 'dash-input dash-textarea', rows: '3', placeholder: 'Câu trả lời của Trợ lý Xơ Đăng...' });
        aInput.value = existing?.a || '';

        openFormModal({
            title: mode === 'create' ? 'Thêm cặp hỏi đáp mới' : 'Chỉnh sửa cặp hỏi đáp',
            submitLabel: mode === 'create' ? 'Thêm hỏi đáp' : 'Lưu thay đổi',
            fields: [
                { label: 'Câu hỏi mẫu', input: qInput, full: true },
                { label: 'Câu trả lời tiếng Xơ Đăng / Tiếng Việt', input: aInput, full: true },
                { label: 'Chèn ký tự Xơ Đăng', input: createDiacriticKeypad(aInput), full: true }
            ],
            onSubmit: async () => {
                const nextQ = normalizeOrthography(qInput.value).trim();
                const nextA = normalizeOrthography(aInput.value).trim();
                if (!nextQ || !nextA) {
                    throw new Error('Vui lòng nhập đầy đủ cả câu hỏi mẫu và câu trả lời.');
                }
                if (isSupabaseConfigured() && isAdminAuthenticated()) {
                    if (mode === 'create') {
                        const created = await createSupabaseChatFaq({ question: nextQ, answer: nextA });
                        items = [{ id: created.id, q: created.question, a: created.answer }, ...items];
                    } else if (existing) {
                        await updateSupabaseChatFaq(existing.id, { question: nextQ, answer: nextA });
                        items = items.map((x) => (x.id === existing.id ? { ...x, q: nextQ, a: nextA } : x));
                    }
                    ctx.setCloudSyncStatus('synced');
                    ctx.refreshAppData('chat', { skipPendingCount: true });
                } else {
                    if (mode === 'create') {
                        const newItem: ChatReviewItem = { id: -Math.floor(Date.now() % 1_000_000_000), q: nextQ, a: nextA };
                        ctx.persisted.addedChats = [newItem, ...ctx.persisted.addedChats];
                        items = [newItem, ...items];
                    } else if (existing) {
                        const updated: ChatReviewItem = { id: existing.id, q: nextQ, a: nextA };
                        ctx.persisted.chatEdits[existing.id] = updated;
                        items = items.map((x) => (x.id === existing.id ? updated : x));
                    }
                    ctx.stageEdit('Data_Chat', nextQ, 'Cap_Nhat_Hoc_Lieu', existing?.a || '(mới)', nextA);
                    await ctx.savePersisted();
                }
                onCountChange(items.length);
                ctx.notify('Đã lưu cặp hỏi đáp.', 'success');
                renderTable();
            }
        });
    };

    const renderTable = (): void => {
        const query = normalizeOrthography(ctx.state.chatSearch.trim().toLowerCase());
        const filtered = query
            ? items.filter((r) => normalizeOrthography(`${r.q} ${r.a}`.toLowerCase()).includes(query))
            : items;

        if (filtered.length === 0) {
            tableHost.replaceChildren(createEmptyBox('Chưa có cặp hỏi đáp phù hợp', 'Thử tìm kiếm khác hoặc thêm mới.'));
            return;
        }

        const paged = paginateList(filtered, ctx.state.chatPage, PAGE_SIZE);
        ctx.state.chatPage = paged.page;

        const tbody = el('tbody');
        paged.items.forEach((row, idx) => {
            let rowBusy = false;
            const sttNum = (paged.page - 1) * paged.pageSize + idx + 1;
            const editBtn = el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-secondary dash-btn-sm',
                onClick: () => {
                    if (!rowBusy) openChatEditor('edit', row);
                }
            }, [iconNode('edit-3', 13), el('span', { textContent: 'Sửa' })]);

            const deleteBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-sm dash-icon-btn-danger',
                title: 'Xóa câu hỏi đáp',
                'aria-label': `Xóa câu hỏi ${row.q}`,
                onClick: () => {
                    if (rowBusy) return;
                    void (async () => {
                        if (!canEdit()) return;
                        const ok = await openDashboardConfirmModal({
                            title: 'Xóa câu hỏi đáp?',
                            message: `Xóa cặp hỏi đáp "${row.q}"?`,
                            confirmLabel: 'Xóa',
                            danger: true
                        });
                        if (!ok) return;
                        rowBusy = true;
                        editBtn.disabled = true;
                        deleteBtn.disabled = true;
                        try {
                            if (isSupabaseConfigured() && isAdminAuthenticated()) {
                                await deleteSupabaseChatFaq(row.id);
                                ctx.setCloudSyncStatus('synced');
                                ctx.refreshAppData('chat', { skipPendingCount: true });
                            } else {
                                ctx.persisted.addedChats = ctx.persisted.addedChats.filter((x) => x.id !== row.id);
                                ctx.persisted.deletedChatIds = [...ctx.persisted.deletedChatIds, row.id];
                                ctx.stageEdit('Data_Chat', row.q, 'Xoa_Muc', row.a, '(đã xóa)');
                                await ctx.savePersisted();
                            }
                            items = items.filter((x) => x.id !== row.id);
                            onCountChange(items.length);
                            ctx.notify('Đã xóa cặp hỏi đáp.', 'info');
                            renderTable();
                        } catch (err: unknown) {
                            ctx.notify(err instanceof Error ? err.message : 'Không thể xóa cặp hỏi đáp lúc này.', 'error');
                        } finally {
                            rowBusy = false;
                            editBtn.disabled = false;
                            deleteBtn.disabled = false;
                        }
                    })();
                }
            }, [iconNode('trash-2', 14)]);

            tbody.appendChild(
                el('tr', null, [
                    el('td', { className: 'dash-td-muted', 'data-label': 'STT', textContent: String(sttNum) }),
                    el('td', { className: 'dash-td-strong', 'data-label': 'Câu hỏi mẫu' }, [
                        el('div', { className: 'dash-clamp-2', title: row.q, textContent: row.q })
                    ]),
                    el('td', { 'data-label': 'Câu trả lời' }, [
                        el('div', { className: 'dash-clamp-2', title: row.a, textContent: row.a })
                    ]),
                    el('td', { className: 'dash-td-actions', 'data-label': 'Thao tác' }, [
                        el('div', { className: 'dash-row-actions' }, [editBtn, deleteBtn])
                    ])
                ])
            );
        });

        const table = el('table', { className: 'dash-table dash-table-chat' }, [
            el('thead', null, [
                el('tr', null, [
                    el('th', { textContent: 'STT', style: { width: '56px' } }),
                    el('th', { textContent: 'Câu hỏi mẫu' }),
                    el('th', { textContent: 'Câu trả lời' }),
                    el('th', { textContent: 'Thao tác', style: { textAlign: 'right' } })
                ])
            ]),
            tbody
        ]);

        tableHost.replaceChildren(
            el('div', { className: 'dash-panel dash-panel-flush' }, [
                el('div', { className: 'dash-panel-head' }, [
                    el('h3', { className: 'dash-panel-title', textContent: `Bộ câu hỏi Trợ lý (${formatNumber(items.length)})` }),
                    el('span', { className: 'dash-pill', textContent: `${formatNumber(filtered.length)} cặp` })
                ]),
                el('div', { className: 'dash-table-wrap dash-table-wrap-cards dash-table-flush' }, [table]),
                createPaginationBar(paged.page, paged.totalPages, paged.totalItems, paged.pageSize, (nextPage) => {
                    ctx.state.chatPage = nextPage;
                    renderTable();
                })
            ])
        );
    };

    addBtn.addEventListener('click', () => openChatEditor('create'));
    const onSearch = debounce(() => {
        ctx.state.chatSearch = searchInput.value;
        ctx.state.chatPage = 1;
        renderTable();
    }, 180);
    searchInput.addEventListener('input', onSearch);

    const filterBar = el('div', { className: 'dash-filter-bar' }, [
        el('div', { className: 'dash-search-wrap' }, [
            iconNode('search', 15, 'lucide-icon dash-search-icon'),
            searchInput
        ]),
        addBtn
    ]);

    host.replaceChildren(inlineChecker, filterBar, tableHost);
    renderTable();
}

export async function renderContentTab(container: HTMLElement, ctx: DashboardContext): Promise<void> {
    container.replaceChildren(createLoadingBox('Đang tải dữ liệu Quiz, Trò chơi và Hỏi đáp...'));

    let data: DashboardP0QaData;
    const failedDatasets: string[] = [];
    try {
        const baseData = await loadP0QaData();
        let sbQuizzes: QuizReviewItem[] | null = null;
        let sbGames: GameReviewItem[] | null = null;
        let sbChats: ChatReviewItem[] | null = null;

        if (isSupabaseConfigured()) {
            const [quizRes, gameRes, chatRes] = await Promise.allSettled([
                fetchSupabaseQuizItems(),
                fetchSupabaseGameItems(),
                fetchSupabaseChatFaqs()
            ]);

            if (quizRes.status === 'fulfilled') {
                sbQuizzes = quizRes.value.map((q) => ({
                    id: String(q.id),
                    q: q.question,
                    a: q.option_a,
                    b: q.option_b,
                    c: q.option_c,
                    d: q.option_d,
                    ans: q.correct_answer,
                    cat: q.category || 'Chung',
                    note: q.note || ''
                }));
            } else {
                failedDatasets.push('Trắc nghiệm');
            }

            if (gameRes.status === 'fulfilled') {
                sbGames = gameRes.value.map((g) => ({
                    id: String(g.id),
                    mode: g.mode,
                    prompt: g.prompt,
                    missingPrompt: !g.prompt,
                    answer: g.answer,
                    block: g.block,
                    cat: g.category || '',
                    status: g.status
                }));
            } else {
                failedDatasets.push('Trò chơi');
            }

            if (chatRes.status === 'fulfilled') {
                sbChats = chatRes.value.map((c) => ({
                    id: c.id,
                    q: c.question,
                    a: c.answer
                }));
            } else {
                failedDatasets.push('Hỏi đáp');
            }

            if (failedDatasets.length > 0) {
                ctx.setCloudSyncStatus(
                    'fallback',
                    `Không thể tải ${failedDatasets.join(', ')} từ máy chủ; đang dùng dữ liệu dự phòng.`
                );
            } else {
                ctx.setCloudSyncStatus('synced');
            }
        }

        data = {
            ...baseData,
            quiz: sbQuizzes && sbQuizzes.length > 0 ? sbQuizzes : baseData.quiz,
            game: sbGames && sbGames.length > 0 ? sbGames : baseData.game,
            chat: sbChats && sbChats.length > 0 ? sbChats : baseData.chat
        };
    } catch {
        if (ctx.state.activeTab !== 'content' || !container.isConnected) return;
        container.replaceChildren(
            el('div', { className: 'dash-panel' }, [
                el('div', { className: 'dash-warn-banner' }, [
                    iconNode('alert-triangle', 16),
                    el('span', { textContent: 'Không thể tải dữ liệu học liệu lúc này.' })
                ]),
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-primary',
                    onClick: () => {
                        void renderContentTab(container, ctx);
                    }
                }, [iconNode('refresh-cw', 15), el('span', { textContent: 'Thử tải lại' })])
            ])
        );
        return;
    }

    if (ctx.state.activeTab !== 'content' || !container.isConnected) return;

    const canEdit = (): boolean => {
        if (!ctx.state.unlocked) {
            ctx.openAuthModal();
            ctx.notify(
                isSupabaseConfigured()
                    ? 'Vui lòng đăng nhập tài khoản quản trị để chỉnh sửa học liệu.'
                    : 'Mở khóa chế độ chỉnh sửa để thực hiện thao tác này.',
                'warning'
            );
            return false;
        }
        return true;
    };

    const deletedQuizSet = new Set(ctx.persisted.deletedQuizIds);
    const deletedGameSet = new Set(ctx.persisted.deletedGameIds);
    const deletedChatSet = new Set(ctx.persisted.deletedChatIds);

    const subtabCounts: Record<ContentSubTabId, number> = {
        quiz: ctx.persisted.addedQuizzes.length + data.quiz.filter((x) => !deletedQuizSet.has(x.id)).length,
        game: ctx.persisted.addedGames.length + data.game.filter((x) => !deletedGameSet.has(x.id)).length,
        chat: ctx.persisted.addedChats.length + data.chat.filter((x) => !deletedChatSet.has(x.id)).length
    };

    const subtabDefs: Array<{ id: ContentSubTabId; title: string }> = [
        { id: 'quiz', title: 'Trắc nghiệm' },
        { id: 'game', title: 'Thẻ học & Trò chơi' },
        { id: 'chat', title: 'Hỏi đáp Chatbot' }
    ];

    const subtabsBar = el('div', {
        className: 'dash-subtabs',
        role: 'tablist',
        'aria-label': 'Phân mục học liệu tương tác'
    });
    const subtabHost = el('div', {
        id: 'dashContentTabPanel',
        className: 'dash-stack-md',
        role: 'tabpanel',
        'aria-labelledby': `dashContentTab-${ctx.state.contentSubTab}`
    });

    const tabButtons = new Map<ContentSubTabId, HTMLButtonElement>();

    const updateSubtabCount = (id: ContentSubTabId, count: number): void => {
        subtabCounts[id] = count;
        const btn = tabButtons.get(id);
        const def = subtabDefs.find((d) => d.id === id);
        if (btn && def) {
            btn.textContent = `${def.title} (${formatNumber(count)})`;
        }
    };

    const renderActiveSubtab = (): void => {
        subtabDefs.forEach((def) => {
            const btn = tabButtons.get(def.id);
            if (!btn) return;
            const isActive = def.id === ctx.state.contentSubTab;
            btn.className = isActive ? 'dash-subtab active' : 'dash-subtab';
            btn.setAttribute('aria-selected', String(isActive));
            btn.tabIndex = isActive ? 0 : -1;
        });
        subtabHost.setAttribute('aria-labelledby', `dashContentTab-${ctx.state.contentSubTab}`);

        if (ctx.state.contentSubTab === 'game') {
            renderGamePane(subtabHost, data.game, ctx, canEdit, (n) => updateSubtabCount('game', n));
            return;
        }
        if (ctx.state.contentSubTab === 'chat') {
            renderChatPane(subtabHost, data.chat, ctx, canEdit, (n) => updateSubtabCount('chat', n));
            return;
        }
        renderQuizPane(subtabHost, data.quiz, ctx, canEdit, (n) => updateSubtabCount('quiz', n));
    };

    for (const def of subtabDefs) {
        const isActive = def.id === ctx.state.contentSubTab;
        const btn = el('button', {
            id: `dashContentTab-${def.id}`,
            className: isActive ? 'dash-subtab active' : 'dash-subtab',
            type: 'button',
            role: 'tab',
            'aria-selected': String(isActive),
            'aria-controls': 'dashContentTabPanel',
            tabIndex: isActive ? 0 : -1,
            textContent: `${def.title} (${formatNumber(subtabCounts[def.id])})`,
            onClick: () => {
                if (ctx.state.contentSubTab !== def.id) {
                    ctx.state.contentSubTab = def.id;
                    renderActiveSubtab();
                }
            }
        });
        tabButtons.set(def.id, btn);
        subtabsBar.appendChild(btn);
    }

    wireSubtabListKeyboard(subtabsBar, (idx) => {
        const def = subtabDefs[idx];
        if (def && ctx.state.contentSubTab !== def.id) {
            ctx.state.contentSubTab = def.id;
            renderActiveSubtab();
        }
    });

    const header = el('div', { className: 'dash-view-head' }, [
        el('div', null, [
            el('h2', { className: 'dash-view-title', textContent: 'Ôn tập & Nội dung' }),
            el('p', {
                className: 'dash-view-desc',
                textContent: 'Quản lý câu hỏi trắc nghiệm, thẻ học trò chơi và hỏi đáp tự động của Trợ lý.'
            })
        ])
    ]);

    const fallbackBanner = failedDatasets.length > 0
        ? el('div', { className: 'dash-warn-banner dash-fallback-banner' }, [
            iconNode('alert-triangle', 16),
            el('span', {
                textContent: `Không thể đồng bộ ${failedDatasets.join(', ')} từ máy chủ. Đang hiển thị dữ liệu dự phòng trên máy.`
            }),
            el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                onClick: () => {
                    void renderContentTab(container, ctx);
                }
            }, [iconNode('refresh-cw', 13), el('span', { textContent: 'Thử tải lại' })])
        ])
        : null;

    container.replaceChildren(
        header,
        ...(fallbackBanner ? [fallbackBanner] : []),
        subtabsBar,
        subtabHost
    );
    renderActiveSubtab();
}
