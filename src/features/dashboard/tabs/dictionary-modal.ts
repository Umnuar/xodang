import {
    isAdminAuthenticated,
    isSupabaseConfigured,
    uploadContributionAudio
} from '@/services/supabase.service';
import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';
import { normalizeOrthography } from '../dashboard-data.service';
import { el, iconNode } from '../dashboard-dom';
import { ENTRY_KIND_LABELS, TUDIEN_STATUS_LABELS } from '../dashboard-labels';
import {
    createDiacriticKeypad,
    nextFieldId,
    renderOrthoBanner
} from '../dashboard-shared';
import type { EntryKindValue, TuDienRow } from '../dashboard-types';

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
    hidden: boolean;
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
    playingAudioId?: string | null;
    playAudio: (id: string) => void;
    notify: (msg: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
    onSubmit: (values: DictionaryFormValues) => Promise<void>;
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
    const exVietId = nextFieldId('dictExViet');
    const exEthnicId = nextFieldId('dictExEthnic');
    const dakToId = nextFieldId('dictDakTo');
    const vov4Id = nextFieldId('dictVov4');
    const audioFieldId = nextFieldId('dictAudio');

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

    const pronInput = el('input', {
        id: pronId,
        className: 'dash-input',
        type: 'text',
        placeholder: 'Phiên âm đọc (nếu có)...'
    });
    pronInput.value = initial?.p || '';

    const topicInput = el('input', {
        id: topicId,
        className: 'dash-input',
        type: 'text',
        placeholder: 'Chủ đề (vd: Đời sống, Gia đình, Giao tiếp...)'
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
        placeholder: 'Mã file âm thanh hoặc đường dẫn trực tiếp...'
    });
    audioInput.value = initial?.a || '';

    const hiddenCheckbox = el('input', { type: 'checkbox' });
    hiddenCheckbox.checked = Boolean(initial?.hidden);

    const orthoHost = el('div');
    const refreshOrtho = (): void => {
        renderOrthoBanner(orthoHost, ethnicInput.value);
    };
    refreshOrtho();
    ethnicInput.addEventListener('input', refreshOrtho);

    const audioFileInput = el('input', {
        type: 'file',
        accept: 'audio/*',
        style: { display: 'none' }
    });
    const uploadAudioBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-secondary dash-btn-sm'
    }, [iconNode('upload', 14), el('span', { textContent: 'Tải lên giọng đọc' })]);

    const initialAudioId = (initial?.a || '').trim();
    const initialPlaying = Boolean(initialAudioId && options.playingAudioId === initialAudioId);

    const playBtn = el('button', {
        type: 'button',
        className: initialPlaying
            ? 'dash-btn dash-btn-secondary dash-btn-sm is-playing'
            : 'dash-btn dash-btn-secondary dash-btn-sm',
        'data-audio-id': initialAudioId,
        'data-audio-variant': 'button',
        'data-audio-idle-label': 'Nghe thử',
        'data-audio-playing-label': 'Đang phát...',
        'aria-pressed': String(initialPlaying)
    }, [
        iconNode(initialPlaying ? 'pause' : 'volume-2', 14),
        el('span', { textContent: initialPlaying ? 'Đang phát...' : 'Nghe thử' })
    ]);

    audioInput.addEventListener('input', () => {
        playBtn.dataset.audioId = audioInput.value.trim();
    });

    uploadAudioBtn.addEventListener('click', () => {
        if (!isSupabaseConfigured() || !isAdminAuthenticated()) {
            options.notify('Chỉ tải tệp âm thanh trực tiếp khi đã đăng nhập quản trị trực tuyến.', 'warning');
            return;
        }
        audioFileInput.click();
    });

    audioFileInput.addEventListener('change', () => {
        const file = audioFileInput.files?.[0];
        if (!file) return;
        void (async () => {
            uploadAudioBtn.disabled = true;
            try {
                const uploaded = await uploadContributionAudio(file, file.name, true);
                audioInput.value = uploaded.publicUrl;
                playBtn.dataset.audioId = uploaded.publicUrl;
                options.notify('Đã tải tệp âm thanh lên kho lưu trữ.', 'success');
            } catch (err: unknown) {
                options.notify(err instanceof Error ? err.message : 'Lỗi tải âm thanh.', 'error');
            } finally {
                uploadAudioBtn.disabled = false;
                audioFileInput.value = '';
            }
        })();
    });

    playBtn.addEventListener('click', () => {
        const val = audioInput.value.trim();
        if (!val) {
            options.notify('Chưa có đường dẫn hoặc mã âm thanh.', 'warning');
            return;
        }
        playBtn.dataset.audioId = val;
        options.playAudio(val);
    });

    const normalizeBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-secondary dash-btn-sm',
        textContent: 'Chuẩn hóa dấu Xơ Đăng',
        onClick: () => {
            ethnicInput.value = normalizeOrthography(ethnicInput.value);
            exampleEthnicInput.value = normalizeOrthography(exampleEthnicInput.value);
            dakToInput.value = normalizeOrthography(dakToInput.value);
            refreshOrtho();
        }
    });

    let closing = false;
    const close = (): void => {
        if (closing) return;
        closing = true;
        closeAccessibleModal(backdrop);
        backdrop.remove();
    };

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
            el('h3', {
                id: titleId,
                className: 'dash-panel-title',
                textContent: options.mode === 'create' ? 'Thêm từ / cụm từ / câu mới' : 'Chỉnh sửa mục Từ điển đầy đủ'
            }),
            el('button', {
                type: 'button',
                className: 'dash-icon-btn',
                'aria-label': 'Đóng',
                onClick: close
            }, [iconNode('x', 16)])
        ]),
        el('div', { className: 'dash-modal-body' }, [
            el('div', { className: 'dash-form-grid' }, [
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: kindId, textContent: 'Loại mục từ' }),
                    kindSelect
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: statusId, textContent: 'Trạng thái kiểm duyệt' }),
                    statusSelect
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: vietId, textContent: 'Nghĩa Tiếng Việt' }),
                    vietInput
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: ethnicId, textContent: 'Từ / cụm từ / câu Xơ Đăng' }),
                    ethnicInput
                ]),
                el('div', { className: 'dash-field dash-field-full' }, [
                    el('span', { className: 'dash-field-label', textContent: 'Chèn nhanh ký tự Xơ Đăng' }),
                    createDiacriticKeypad(ethnicInput, refreshOrtho),
                    orthoHost
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: pronId, textContent: 'Phiên âm đọc' }),
                    pronInput
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: topicId, textContent: 'Chủ đề' }),
                    topicInput
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: exVietId, textContent: 'Ví dụ Tiếng Việt' }),
                    exampleVietInput
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: exEthnicId, textContent: 'Ví dụ Tiếng Xơ Đăng' }),
                    exampleEthnicInput
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: dakToId, textContent: 'Cách viết Kon Tum / Đăk Tô' }),
                    dakToInput
                ]),
                el('div', { className: 'dash-field' }, [
                    el('label', { className: 'dash-field-label', htmlFor: vov4Id, textContent: 'Cách viết báo VOV4' }),
                    vov4Input
                ]),
                el('div', { className: 'dash-field dash-field-full' }, [
                    el('label', { className: 'dash-field-label', htmlFor: audioFieldId, textContent: 'Giọng đọc (mã file hoặc liên kết âm thanh)' }),
                    audioInput,
                    audioFileInput,
                    el('div', { className: 'dash-chip-row', style: { marginTop: '0.25rem' } }, [
                        uploadAudioBtn,
                        playBtn,
                        normalizeBtn
                    ])
                ]),
                el('div', { className: 'dash-field dash-field-full' }, [
                    el('label', { className: 'dash-checkbox-card' }, [
                        hiddenCheckbox,
                        el('span', { textContent: 'Tạm ẩn mục này khỏi giao diện tra cứu công khai' })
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
        void (async () => {
            const vietVal = normalizeOrthography(vietInput.value).trim();
            const ethnicVal = normalizeOrthography(ethnicInput.value).trim();
            if (!vietVal || !ethnicVal) {
                options.notify('Vui lòng nhập đầy đủ cả Tiếng Việt và Tiếng Xơ Đăng.', 'warning');
                return;
            }
            submitBtn.disabled = true;
            try {
                await options.onSubmit({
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
                    hidden: hiddenCheckbox.checked
                });
                close();
            } catch (err: unknown) {
                options.notify(err instanceof Error ? err.message : 'Không thể lưu mục Từ điển.', 'error');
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
        initialFocus: vietInput,
        labelledById: titleId
    });
}
