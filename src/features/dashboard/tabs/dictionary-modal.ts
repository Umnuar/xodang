import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';
import { normalizeOrthography } from '../dashboard-data.service';
import { el, iconNode } from '../dashboard-dom';
import {
    ENTRY_KIND_LABELS,
    STANDARD_TOPICS,
    TUDIEN_STATUS_LABELS
} from '../dashboard-labels';
import {
    createDiacriticKeypad,
    nextFieldId,
    renderOrthoBanner
} from '../dashboard-shared';
import type { EntryKindValue, TuDienRow } from '../dashboard-types';
import { createVoiceRecorderWidget, type CapturedAudioClip } from './audio-recorder-modal';

export interface DictionaryFormValues {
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
    reviewNote: string;
    hidden: boolean;
}

export interface DictionarySubmitMeta {
    pendingClip: CapturedAudioClip | null;
    previousAudioUrl: string;
}

export function inferEntryKindFromText(viet: string, ethnic: string): EntryKindValue {
    const cleanV = (viet || '').replace(/\([^)]*\)/g, ' ').trim();
    const cleanE = (ethnic || '').replace(/\([^)]*\)/g, ' ').trim();
    if (/[.?!]/.test(cleanV) || /[.?!]/.test(cleanE)) return 'sentence';
    const vc = cleanV ? cleanV.split(/\s+/).filter(Boolean).length : 0;
    const ec = cleanE ? cleanE.split(/\s+/).filter(Boolean).length : 0;
    if (vc >= 6 || ec >= 6) return 'sentence';
    if (vc <= 2 && ec <= 2 && !/[,;]/.test(cleanV)) return 'word';
    return 'phrase';
}

export function openDictionaryEntryModal(options: {
    mode: 'create' | 'edit';
    initial?: TuDienRow | null;
    availableTopics?: string[];
    playingAudioId?: string | null;
    playAudio: (id: string) => void;
    notify: (msg: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
    registerOverlayCleanup?: (fn: () => void) => () => void;
    onSubmit: (values: DictionaryFormValues, meta: DictionarySubmitMeta) => Promise<void>;
}): void {
    const initial = options.initial;
    const defaultKind: EntryKindValue =
        initial?.kind || (initial ? inferEntryKindFromText(initial.v, initial.x) : 'word');

    const titleId = nextFieldId('dictModalTitle');
    const kindId = nextFieldId('dictKind');
    const statusId = nextFieldId('dictStatus');
    const vietId = nextFieldId('dictViet');
    const ethnicId = nextFieldId('dictEthnic');
    const pronId = nextFieldId('dictPron');
    const topicId = nextFieldId('dictTopic');
    const topicListId = nextFieldId('dictTopicList');
    const exVietId = nextFieldId('dictExViet');
    const exEthnicId = nextFieldId('dictExEthnic');
    const dakToId = nextFieldId('dictDakTo');
    const vov4Id = nextFieldId('dictVov4');
    const audioFieldId = nextFieldId('dictAudio');
    const noteId = nextFieldId('dictNote');

    const vietInput = el('input', {
        id: vietId,
        className: 'dash-input',
        type: 'text',
        placeholder: 'Ví dụ: Xin chào / Con sông / Hôm nay trời đẹp...'
    });
    vietInput.value = initial?.v || '';

    const ethnicInput = el('input', {
        id: ethnicId,
        className: 'dash-input',
        type: 'text',
        placeholder: 'Nhập chữ tiếng Xơ Đăng chuẩn...'
    });
    ethnicInput.value = initial?.x || '';

    const kindSelect = el('select', { id: kindId, className: 'dash-select' });
    for (const [k, label] of Object.entries(ENTRY_KIND_LABELS)) {
        const opt = el('option', { textContent: label });
        opt.value = k;
        opt.selected = k === defaultKind;
        kindSelect.appendChild(opt);
    }

    const statusSelect = el('select', { id: statusId, className: 'dash-select' });
    const defaultStatus = initial?.st && TUDIEN_STATUS_LABELS[initial.st]
        ? initial.st
        : 'DA_XAC_THUC_DA_NGUON';
    for (const [k, label] of Object.entries(TUDIEN_STATUS_LABELS)) {
        const opt = el('option', { textContent: label });
        opt.value = k;
        opt.selected = k === defaultStatus;
        statusSelect.appendChild(opt);
    }

    const pronInput = el('input', {
        id: pronId,
        className: 'dash-input',
        type: 'text',
        placeholder: 'Phiên âm đọc (vd: Kơ-bố)...'
    });
    pronInput.value = initial?.p || '';

    const mergedTopics = Array.from(
        new Set([...STANDARD_TOPICS, ...(options.availableTopics || []), ...(initial?.t ? [initial.t] : [])])
    ).filter(Boolean);
    const topicDataList = el(
        'datalist',
        { id: topicListId },
        mergedTopics.map((topic) => el('option', { value: topic }))
    );

    const topicInput = el('input', {
        id: topicId,
        className: 'dash-input',
        type: 'text',
        list: topicListId,
        placeholder: 'Chọn hoặc nhập chủ đề (vd: Giao tiếp, Gia đình...)'
    });
    topicInput.value = initial?.t || '';

    const exampleVietInput = el('textarea', {
        id: exVietId,
        className: 'dash-input dash-textarea',
        rows: '2',
        placeholder: 'Câu ví dụ tiếng Việt...'
    });
    exampleVietInput.value = initial?.ev || '';

    const exampleEthnicInput = el('textarea', {
        id: exEthnicId,
        className: 'dash-input dash-textarea',
        rows: '2',
        placeholder: 'Câu ví dụ tiếng Xơ Đăng...'
    });
    exampleEthnicInput.value = initial?.ex || '';

    const dakToInput = el('input', {
        id: dakToId,
        className: 'dash-input',
        type: 'text',
        placeholder: 'Cách viết sách chuẩn Kon Tum / Đăk Tô...'
    });
    dakToInput.value = initial?.d || '';

    const vov4Input = el('input', {
        id: vov4Id,
        className: 'dash-input',
        type: 'text',
        placeholder: 'Cách viết trên báo VOV4 (nếu có)...'
    });
    vov4Input.value = initial?.b || '';

    const audioInput = el('input', {
        id: audioFieldId,
        className: 'dash-input',
        type: 'text',
        placeholder: 'Đường dẫn hoặc mã âm thanh (tự điền khi thu âm / tải tệp)...'
    });
    audioInput.value = initial?.a || '';

    const noteInput = el('textarea', {
        id: noteId,
        className: 'dash-input dash-textarea',
        rows: '2',
        placeholder: 'Ghi chú kiểm duyệt, ngữ cảnh vùng miền hoặc xác nhận của người bản ngữ...'
    });
    noteInput.value = initial?.note || '';

    const hiddenCheckbox = el('input', { type: 'checkbox' });
    hiddenCheckbox.checked = Boolean(initial?.hidden);

    const orthoHost = el('div');
    const refreshOrtho = (): void => {
        renderOrthoBanner(orthoHost, ethnicInput.value);
    };
    refreshOrtho();
    ethnicInput.addEventListener('input', refreshOrtho);

    const initialAudioUrl = (initial?.a || '').trim();
    let pendingClip: CapturedAudioClip | null = null;
    const voiceWidget = createVoiceRecorderWidget({
        existingAudioId: initialAudioUrl,
        playingAudioId: options.playingAudioId,
        playExistingAudio: options.playAudio,
        compact: true,
        notify: options.notify,
        onClipChanged: (clip) => {
            pendingClip = clip;
        },
        onRemoveExisting: async () => {
            // Stage removal only — never delete saved audio until form Submit commits.
            audioInput.value = '';
            options.notify('Đã đánh dấu gỡ giọng đọc hiện tại. Nhấn Lưu để áp dụng.', 'info');
        }
    });

    const normalizeBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-secondary dash-btn-sm',
        textContent: 'Chuẩn hóa dấu Xơ Đăng',
        onClick: () => {
            ethnicInput.value = normalizeOrthography(ethnicInput.value);
            exampleEthnicInput.value = normalizeOrthography(exampleEthnicInput.value);
            dakToInput.value = normalizeOrthography(dakToInput.value);
            vov4Input.value = normalizeOrthography(vov4Input.value);
            refreshOrtho();
        }
    });

    let closing = false;
    let submitting = false;
    const close = (): void => {
        if (closing) return;
        closing = true;
        unregisterOverlay?.();
        voiceWidget.destroy();
        closeAccessibleModal(backdrop);
        backdrop.remove();
    };
    const unregisterOverlay = options.registerOverlayCleanup?.(close);

    const cancelBtn = el('button', {
        type: 'button',
        className: 'dash-btn',
        textContent: 'Hủy',
        onClick: close
    });
    const submitBtn = el('button', {
        type: 'submit',
        className: 'dash-btn dash-btn-primary'
    }, [
        iconNode('save', 15),
        el('span', { textContent: options.mode === 'create' ? 'Thêm vào Từ điển' : 'Lưu thay đổi' })
    ]);

    const form = el('form', { className: 'dash-modal dash-modal-wide' }, [
        el('div', { className: 'dash-modal-head' }, [
            el('div', null, [
                el('h3', {
                    id: titleId,
                    className: 'dash-panel-title',
                    textContent: options.mode === 'create' ? 'Thêm từ / cụm từ / câu mới' : 'Chỉnh sửa mục Từ điển đầy đủ'
                }),
                el('p', {
                    className: 'dash-panel-sub',
                    textContent: 'Nhập nghĩa chuẩn, phiên âm, ví dụ và thu âm giọng đọc trực tiếp.'
                })
            ]),
            el('button', {
                type: 'button',
                className: 'dash-icon-btn',
                'aria-label': 'Đóng',
                onClick: close
            }, [iconNode('x', 16)])
        ]),
        el('div', { className: 'dash-modal-body' }, [
            el('div', { className: 'dash-form-section' }, [
                el('div', { className: 'dash-form-grid' }, [
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: vietId, textContent: 'Nghĩa Tiếng Việt *' }),
                        vietInput
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: ethnicId, textContent: 'Từ / cụm từ / câu Xơ Đăng *' }),
                        ethnicInput
                    ]),
                    el('div', { className: 'dash-field dash-field-full' }, [
                        el('div', { className: 'dash-field-head-inline' }, [
                            el('span', { className: 'dash-field-label', textContent: 'Chèn nhanh ký tự Xơ Đăng' }),
                            normalizeBtn
                        ]),
                        createDiacriticKeypad(ethnicInput, refreshOrtho),
                        orthoHost
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: kindId, textContent: 'Loại mục từ' }),
                        kindSelect
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: topicId, textContent: 'Chủ đề' }),
                        topicInput,
                        topicDataList
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: pronId, textContent: 'Phiên âm đọc' }),
                        pronInput
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: statusId, textContent: 'Trạng thái xác thực' }),
                        statusSelect
                    ])
                ])
            ]),
            el('div', { className: 'dash-form-section' }, [
                el('div', { className: 'dash-form-section-title', textContent: 'Giọng đọc phát âm' }),
                voiceWidget.root,
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: audioFieldId, textContent: 'Đường dẫn hoặc mã âm thanh (tùy chọn)' }),
                    audioInput
                ])
            ]),
            el('div', { className: 'dash-form-section' }, [
                el('div', { className: 'dash-form-section-title', textContent: 'Ví dụ, phương ngữ & kiểm duyệt' }),
                el('div', { className: 'dash-form-grid' }, [
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: exVietId, textContent: 'Ví dụ Tiếng Việt' }),
                        exampleVietInput
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: exEthnicId, textContent: 'Ví dụ Tiếng Xơ Đăng' }),
                        exampleEthnicInput
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: dakToId, textContent: 'Biến thể Kon Tum / Đăk Tô' }),
                        dakToInput
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', htmlFor: vov4Id, textContent: 'Biến thể báo VOV4' }),
                        vov4Input
                    ]),
                    el('div', { className: 'dash-field dash-field-full' }, [
                        el('label', { className: 'dash-field-label', htmlFor: noteId, textContent: 'Ghi chú kiểm duyệt / người bản ngữ' }),
                        noteInput
                    ]),
                    el('div', { className: 'dash-field dash-field-full' }, [
                        el('label', { className: 'dash-checkbox-card' }, [
                            hiddenCheckbox,
                            el('span', { textContent: 'Tạm ẩn mục này khỏi giao diện tra cứu công khai' })
                        ])
                    ])
                ])
            ])
        ]),
        el('div', { className: 'dash-modal-foot' }, [
            cancelBtn,
            submitBtn
        ])
    ]);

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (submitting) return;
        void (async () => {
            const recState = voiceWidget.getState();
            if (recState === 'recording' || recState === 'requesting_mic' || recState === 'uploading') {
                options.notify('Vui lòng dừng hoặc hoàn tất thao tác thu âm trước khi lưu mục từ.', 'warning');
                return;
            }
            const vietVal = normalizeOrthography(vietInput.value).trim();
            const ethnicVal = normalizeOrthography(ethnicInput.value).trim();
            if (!vietVal || !ethnicVal) {
                options.notify('Vui lòng nhập đầy đủ cả Tiếng Việt và Tiếng Xơ Đăng.', 'warning');
                return;
            }
            submitting = true;
            submitBtn.disabled = true;
            voiceWidget.setLocked(true);
            try {
                const clip = pendingClip || voiceWidget.getClip();
                await options.onSubmit(
                    {
                        viet: vietVal,
                        ethnic: ethnicVal,
                        kind: kindSelect.value as EntryKindValue,
                        pronunciation: normalizeOrthography(pronInput.value).trim(),
                        audioUrl: audioInput.value.trim(),
                        exampleViet: normalizeOrthography(exampleVietInput.value).trim(),
                        exampleEthnic: normalizeOrthography(exampleEthnicInput.value).trim(),
                        topic: normalizeOrthography(topicInput.value).trim(),
                        dakTo: normalizeOrthography(dakToInput.value).trim(),
                        vov4: normalizeOrthography(vov4Input.value).trim(),
                        status: statusSelect.value,
                        reviewNote: normalizeOrthography(noteInput.value).trim(),
                        hidden: hiddenCheckbox.checked
                    },
                    {
                        pendingClip: clip,
                        previousAudioUrl: initialAudioUrl
                    }
                );
                close();
            } catch (err: unknown) {
                options.notify(err instanceof Error ? err.message : 'Không thể lưu mục Từ điển.', 'error');
                submitting = false;
                submitBtn.disabled = false;
                voiceWidget.setLocked(false);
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
        initialFocus: vietInput,
        labelledById: titleId
    });
}
