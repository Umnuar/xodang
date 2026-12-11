import { AudioRecorder, MAX_RECORDING_SECONDS } from '@/features/contribute/recorder';
import {
    createSupabaseDictionaryEntry,
    deleteSupabaseStorageAudio,
    isAdminAuthenticated,
    isSupabaseConfigured,
    updateSupabaseDictionaryAudio,
    uploadDictionaryEntryAudio,
    validateAudioFileOrBlob
} from '@/services/supabase-admin.service';
import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';
import {
    deleteLocalEntryAudio,
    isLocalAudioRef,
    saveLocalEntryAudio
} from '../dashboard-audio-store';
import { updateCachedCloudDictionaryRowAudio } from '../dashboard-data.service';
import { el, iconNode } from '../dashboard-dom';
import { nextFieldId, openDashboardConfirmModal } from '../dashboard-shared';
import { saveDashboardStateDurable } from '../dashboard-store';
import type { DashboardContext, TuDienRow } from '../dashboard-types';

export type VoiceRecorderState =
    | 'idle'
    | 'requesting_mic'
    | 'recording'
    | 'recorded'
    | 'uploading'
    | 'error';

export interface CapturedAudioClip {
    blob: Blob;
    mimeType: string;
    fileName: string;
    durationSec: number;
    source: 'mic' | 'file';
}

export interface VoiceRecorderWidgetHandle {
    root: HTMLElement;
    getClip: () => CapturedAudioClip | null;
    getState: () => VoiceRecorderState;
    setLocked: (locked: boolean) => void;
    toggleRecordOrStop: () => void;
    togglePreview: () => void;
    triggerSave: () => void;
    reset: () => void;
    destroy: () => void;
}

export interface SaveEntryAudioResult {
    audioUrl: string;
    storageMode: 'cloud' | 'local';
}

const LEVEL_BAR_COUNT = 16;
const LEVEL_METER_INTERVAL_MS = 100;

let sharedLevelMeterAudioCtx: AudioContext | null = null;

function getOrCreateSharedLevelMeterAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (sharedLevelMeterAudioCtx && sharedLevelMeterAudioCtx.state !== 'closed') {
        return sharedLevelMeterAudioCtx;
    }
    const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedLevelMeterAudioCtx = new AudioCtx();
    return sharedLevelMeterAudioCtx;
}

export function disposeSharedLevelMeterAudioContext(): void {
    if (!sharedLevelMeterAudioCtx) return;
    const ctx = sharedLevelMeterAudioCtx;
    sharedLevelMeterAudioCtx = null;
    try {
        if (ctx.state !== 'closed') {
            void ctx.close().catch(() => {});
        }
    } catch {
        void 0;
    }
}

function formatElapsedTime(totalSeconds: number): string {
    const safe = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatByteSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function createLevelMeterController(host: HTMLElement): {
    start: (stream: MediaStream | null) => void;
    stop: () => void;
    destroy: () => void;
} {
    const bars: HTMLElement[] = [];
    for (let i = 0; i < LEVEL_BAR_COUNT; i += 1) {
        const bar = el('span', { className: 'dash-rec-bar' });
        bars.push(bar);
        host.appendChild(bar);
    }

    let intervalId: ReturnType<typeof setInterval> | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let dataArray: Uint8Array<ArrayBuffer> | null = null;
    let running = false;
    let tickStep = 0;

    const resetBars = (): void => {
        for (const bar of bars) {
            bar.style.transform = 'scaleY(0.18)';
        }
    };

    const disconnectNodes = (): void => {
        if (sourceNode) {
            try {
                sourceNode.disconnect();
            } catch {
                void 0;
            }
            sourceNode = null;
        }
        if (analyser) {
            try {
                analyser.disconnect();
            } catch {
                void 0;
            }
            analyser = null;
        }
        dataArray = null;
        if (sharedLevelMeterAudioCtx && sharedLevelMeterAudioCtx.state === 'running') {
            void sharedLevelMeterAudioCtx.suspend?.().catch(() => {});
        }
    };

    const stop = (): void => {
        running = false;
        if (intervalId !== null) {
            clearInterval(intervalId);
            intervalId = null;
        }
        disconnectNodes();
        resetBars();
    };

    const start = (stream: MediaStream | null): void => {
        stop();
        running = true;
        tickStep = 0;

        const isLiteMode =
            typeof document !== 'undefined' && Boolean(document.body?.classList?.contains('lite-mode'));
        if (isLiteMode) {
            return;
        }

        if (stream && typeof window !== 'undefined') {
            try {
                const ctx = getOrCreateSharedLevelMeterAudioContext();
                if (ctx) {
                    if (ctx.state === 'suspended') {
                        void ctx.resume?.().catch(() => {});
                    }
                    const source = ctx.createMediaStreamSource(stream);
                    const node = ctx.createAnalyser();
                    node.fftSize = 64;
                    source.connect(node);
                    sourceNode = source;
                    analyser = node;
                    dataArray = new Uint8Array(new ArrayBuffer(node.frequencyBinCount));
                }
            } catch {
                disconnectNodes();
            }
        }

        const tick = (): void => {
            if (!running) return;
            tickStep += 1;
            if (analyser && dataArray) {
                analyser.getByteFrequencyData(dataArray);
                const len = Math.max(1, dataArray.length);
                bars.forEach((bar, idx) => {
                    const raw = dataArray![idx % len] / 255;
                    const level = Math.max(0.16, Math.min(1, raw * 0.9 + 0.16));
                    bar.style.transform = `scaleY(${level.toFixed(2)})`;
                });
            } else {
                const phase = tickStep * 0.55;
                bars.forEach((bar, idx) => {
                    const wave = (Math.sin(phase + idx * 0.55) + 1) * 0.32 + 0.22;
                    bar.style.transform = `scaleY(${wave.toFixed(2)})`;
                });
            }
        };

        intervalId = setInterval(tick, LEVEL_METER_INTERVAL_MS);
    };

    resetBars();
    return {
        start,
        stop,
        destroy: () => {
            stop();
            bars.length = 0;
        }
    };
}

export async function saveEntryAudio(
    row: TuDienRow,
    clip: CapturedAudioClip,
    ctx: DashboardContext
): Promise<SaveEntryAudioResult> {
    const validation = validateAudioFileOrBlob(clip.blob, clip.fileName);
    if (!validation.valid) {
        throw new Error(validation.error || 'Tệp âm thanh không hợp lệ.');
    }

    const previousAudio = (row.a || '').trim();
    const hadServerAudioBefore = Boolean(previousAudio) && !isLocalAudioRef(previousAudio);
    const hadExistingCloudRow = Boolean(row.sbId);
    const canSaveCloud =
        isSupabaseConfigured() &&
        isAdminAuthenticated() &&
        (typeof navigator === 'undefined' || navigator.onLine !== false);

    if (canSaveCloud) {
        const uploaded = await uploadDictionaryEntryAudio(clip.blob, {
            entryId: row.sbId ?? (row.i > 0 ? row.i : null),
            viet: row.v,
            ethnic: row.x,
            filename: clip.fileName
        });

        try {
            if (row.sbId) {
                await updateSupabaseDictionaryAudio(row.sbId, uploaded.publicUrl, hadServerAudioBefore ? previousAudio : undefined);
            } else {
                const created = await createSupabaseDictionaryEntry({
                    source_index: row.i > 0 ? row.i : null,
                    viet: row.v,
                    ethnic: row.x,
                    entry_kind: row.kind || 'word',
                    pronunciation: row.p || '',
                    audio_url: uploaded.publicUrl,
                    example_viet: row.ev || '',
                    example_ethnic: row.ex || '',
                    topic: row.t || '',
                    dak_to_variant: row.d || '',
                    vov4_variant: row.b || '',
                    status: row.st || 'DA_XAC_THUC_DA_NGUON',
                    is_hidden: Boolean(row.hidden)
                });
                row.sbId = created.id;
            }
        } catch (err: unknown) {
            await deleteSupabaseStorageAudio(uploaded.path);
            throw err;
        }

        if (isLocalAudioRef(previousAudio)) {
            await deleteLocalEntryAudio(previousAudio);
        }

        row.a = uploaded.publicUrl;
        if (ctx.persisted.tuDienEdits[row.i] && isLocalAudioRef(ctx.persisted.tuDienEdits[row.i].audioUrl)) {
            ctx.persisted.tuDienEdits[row.i].audioUrl = uploaded.publicUrl;
            await ctx.savePersisted();
        }
        updateCachedCloudDictionaryRowAudio(row.sbId, uploaded.publicUrl);
        ctx.setCloudSyncStatus('synced');
        ctx.refreshAppData('dictionary', {
            lightweight: true,
            audioCountDelta: row.hidden || hadServerAudioBefore ? 0 : 1,
            dictTotalDelta: !hadExistingCloudRow && !row.hidden ? 1 : 0
        });
        return { audioUrl: uploaded.publicUrl, storageMode: 'cloud' };
    }

    const entryKey = row.sbId ? `sb_${row.sbId}` : `row_${row.i}`;
    const saved = await saveLocalEntryAudio(entryKey, clip.blob, {
        fileName: clip.fileName,
        durationSec: clip.durationSec
    });

    const prevEdit = ctx.persisted.tuDienEdits[row.i];
    const prevAdded = ctx.persisted.addedEntries;
    try {
        ctx.persisted.tuDienEdits[row.i] = {
            ...(prevEdit || { dakTo: row.d || '', status: row.st || 'DA_XAC_THUC_DA_NGUON' }),
            audioUrl: saved.localAudioId
        };
        ctx.persisted.addedEntries = prevAdded.map((item) =>
            item.i === row.i ? { ...item, a: saved.localAudioId } : item
        );
        const persistedDurably = await saveDashboardStateDurable(ctx.persisted);
        if (!persistedDurably) {
            throw new Error('Không thể lưu bền vững liên kết bản ghi âm vào bộ nhớ trình duyệt.');
        }
    } catch (err: unknown) {
        if (prevEdit) {
            ctx.persisted.tuDienEdits[row.i] = prevEdit;
        } else {
            delete ctx.persisted.tuDienEdits[row.i];
        }
        ctx.persisted.addedEntries = prevAdded;
        await deleteLocalEntryAudio(saved.localAudioId);
        throw err;
    }

    row.a = saved.localAudioId;
    if (previousAudio && isLocalAudioRef(previousAudio) && previousAudio !== saved.localAudioId) {
        await deleteLocalEntryAudio(previousAudio);
    }

    ctx.stageEdit(
        'Tu_Dien',
        row.v,
        'Giong_Doc',
        previousAudio || '(chưa có)',
        'Đã lưu cục bộ — chờ đồng bộ',
        row.x
    );

    return { audioUrl: saved.localAudioId, storageMode: 'local' };
}

export async function removeEntryAudio(
    row: TuDienRow,
    ctx: DashboardContext
): Promise<void> {
    const previousAudio = (row.a || '').trim();
    if (!previousAudio) return;

    const hadServerAudioBefore = !isLocalAudioRef(previousAudio);
    const hadExistingCloudRow = Boolean(row.sbId);
    const canSaveCloud =
        isSupabaseConfigured() &&
        isAdminAuthenticated() &&
        (typeof navigator === 'undefined' || navigator.onLine !== false);

    if (canSaveCloud) {
        if (row.sbId) {
            if (hadServerAudioBefore) {
                await updateSupabaseDictionaryAudio(row.sbId, '', previousAudio);
            }
        } else {
            const created = await createSupabaseDictionaryEntry({
                source_index: row.i > 0 ? row.i : null,
                viet: row.v,
                ethnic: row.x,
                entry_kind: row.kind || 'word',
                pronunciation: row.p || '',
                audio_url: '',
                example_viet: row.ev || '',
                example_ethnic: row.ex || '',
                topic: row.t || '',
                dak_to_variant: row.d || '',
                vov4_variant: row.b || '',
                status: row.st || 'DA_XAC_THUC_DA_NGUON',
                is_hidden: Boolean(row.hidden)
            });
            row.sbId = created.id;
        }
        if (isLocalAudioRef(previousAudio)) {
            await deleteLocalEntryAudio(previousAudio);
            if (ctx.persisted.tuDienEdits[row.i] && ctx.persisted.tuDienEdits[row.i].audioUrl === previousAudio) {
                ctx.persisted.tuDienEdits[row.i].audioUrl = '';
                await ctx.savePersisted();
            }
        }
        row.a = '';
        updateCachedCloudDictionaryRowAudio(row.sbId, '');
        ctx.setCloudSyncStatus('synced');
        ctx.refreshAppData('dictionary', {
            lightweight: true,
            audioCountDelta: !row.hidden && hadServerAudioBefore ? -1 : 0,
            dictTotalDelta: !hadExistingCloudRow && !row.hidden ? 1 : 0
        });
        return;
    }

    if (isLocalAudioRef(previousAudio)) {
        await deleteLocalEntryAudio(previousAudio);
    }
    row.a = '';
    ctx.persisted.tuDienEdits[row.i] = {
        ...(ctx.persisted.tuDienEdits[row.i] || { dakTo: row.d || '', status: row.st || 'DA_XAC_THUC_DA_NGUON' }),
        audioUrl: ''
    };
    ctx.persisted.addedEntries = ctx.persisted.addedEntries.map((item) =>
        item.i === row.i ? { ...item, a: '' } : item
    );
    ctx.stageEdit('Tu_Dien', row.v, 'Giong_Doc', previousAudio, '(đã xóa giọng đọc)', row.x);
    await ctx.savePersisted();
}

export function createVoiceRecorderWidget(options: {
    existingAudioId?: string;
    playingAudioId?: string | null;
    playExistingAudio?: (audioId: string) => void;
    compact?: boolean;
    saveLabel?: string;
    onSaveClip?: (clip: CapturedAudioClip) => Promise<void>;
    onRemoveExisting?: () => Promise<void>;
    onClipChanged?: (clip: CapturedAudioClip | null) => void;
    notify: (msg: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
}): VoiceRecorderWidgetHandle {
    const recorder = new AudioRecorder();
    let state: VoiceRecorderState = 'idle';
    let currentClip: CapturedAudioClip | null = null;
    let previewUrl: string | null = null;
    let previewAudio: HTMLAudioElement | null = null;
    let isPreviewPlaying = false;
    let elapsedSec = 0;
    let errorMessage = '';
    let destroyed = false;
    let externallyLocked = false;
    let existingAudioId = (options.existingAudioId || '').trim();

    const meterHost = el('div', {
        className: 'dash-rec-meter',
        'aria-hidden': 'true'
    });
    const meter = createLevelMeterController(meterHost);

    const statusLine = el('div', { className: 'dash-rec-status', role: 'status', 'aria-live': 'polite' });
    const timerBadge = el('span', { className: 'dash-rec-timer', textContent: '00:00' });
    const clipMetaLine = el('div', { className: 'dash-rec-clip-meta' });
    const errorBanner = el('div', {
        className: 'dash-warn-banner',
        role: 'alert',
        style: { display: 'none' }
    });

    const fileInput = el('input', {
        type: 'file',
        accept: '.webm,.mp3,.wav,.m4a,.ogg,.flac,audio/webm,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/flac',
        style: { display: 'none' },
        'aria-label': 'Tải tệp âm thanh có sẵn'
    });

    const recordBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-record'
    });
    const stopBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-danger'
    }, [iconNode('square', 14), el('span', { textContent: 'Dừng thu' })]);

    const uploadFileBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-secondary dash-btn-sm'
    }, [iconNode('upload', 14), el('span', { textContent: 'Tải tệp âm thanh' })]);

    const previewBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-secondary dash-btn-sm'
    });

    const retakeBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-sm'
    }, [iconNode('rotate-ccw', 14), el('span', { textContent: 'Thu lại' })]);

    const saveBtn = options.onSaveClip
        ? el('button', {
              type: 'button',
              className: 'dash-btn dash-btn-primary dash-btn-sm'
          }, [iconNode('save', 14), el('span', { textContent: options.saveLabel || 'Lưu vào từ này' })])
        : null;

    const existingHost = el('div', { className: 'dash-rec-existing' });
    const controlsHost = el('div', { className: 'dash-rec-controls' });

    const stopPreviewPlayback = (): void => {
        if (previewAudio) {
            try {
                previewAudio.pause();
                previewAudio.removeAttribute?.('src');
                previewAudio.load?.();
            } catch {
                void 0;
            }
            previewAudio = null;
        }
        isPreviewPlaying = false;
    };

    const revokePreviewUrl = (): void => {
        stopPreviewPlayback();
        if (previewUrl) {
            if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
                try {
                    URL.revokeObjectURL(previewUrl);
                } catch {
                    void 0;
                }
            }
            previewUrl = null;
        }
    };

    const renderExistingBar = (): void => {
        existingHost.replaceChildren();
        if (!existingAudioId) {
            existingHost.style.display = 'none';
            return;
        }
        existingHost.style.display = 'flex';
        const isPlaying = Boolean(options.playingAudioId && options.playingAudioId === existingAudioId);
        const isLocal = isLocalAudioRef(existingAudioId);

        const playExistingBtn = el('button', {
            type: 'button',
            className: isPlaying ? 'dash-audio-pill playing is-playing' : 'dash-audio-pill',
            'data-audio-id': existingAudioId,
            'data-audio-variant': 'pill',
            'aria-pressed': String(isPlaying),
            onClick: () => options.playExistingAudio?.(existingAudioId)
        }, [
            iconNode(isPlaying ? 'pause' : 'volume-2', 13),
            el('span', { textContent: isPlaying ? 'Đang phát' : 'Nghe bản hiện tại' })
        ]);

        const badge = el('span', {
            className: isLocal ? 'dash-pill dash-pill-warning' : 'dash-pill dash-pill-primary',
            textContent: isLocal ? 'Đã lưu cục bộ — chờ đồng bộ' : 'Đã có giọng đọc'
        });

        const removeBtn = options.onRemoveExisting
            ? el('button', {
                  type: 'button',
                  className: 'dash-btn dash-btn-danger dash-btn-sm',
                  disabled: externallyLocked || state === 'recording' || state === 'uploading',
                  onClick: () => {
                      void (async () => {
                          const ok = await openDashboardConfirmModal({
                              title: 'Xóa giọng đọc hiện tại?',
                              message: 'Giọng đọc đang gắn với mục từ này sẽ bị gỡ bỏ. Bạn có thể thu âm lại bất cứ lúc nào.',
                              confirmLabel: 'Xóa giọng đọc',
                              danger: true
                          });
                          if (!ok || destroyed) return;
                          state = 'uploading';
                          syncUi();
                          try {
                              await options.onRemoveExisting?.();
                              if (destroyed) return;
                              existingAudioId = '';
                              state = currentClip ? 'recorded' : 'idle';
                              syncUi();
                          } catch (err: unknown) {
                              if (destroyed) return;
                              errorMessage = err instanceof Error ? err.message : 'Không thể xóa giọng đọc.';
                              state = 'error';
                              syncUi();
                          }
                      })();
                  }
              }, [iconNode('trash-2', 13), el('span', { textContent: 'Xóa giọng cũ' })])
            : null;

        existingHost.append(
            el('div', { className: 'dash-chip-row' }, [badge, playExistingBtn]),
            ...(removeBtn ? [removeBtn] : [])
        );
    };

    const syncUi = (): void => {
        if (destroyed) return;
        root.dataset.recState = state;
        renderExistingBar();

        if (errorMessage) {
            errorBanner.replaceChildren(iconNode('alert-triangle', 15), el('span', { textContent: errorMessage }));
            errorBanner.style.display = 'flex';
        } else {
            errorBanner.style.display = 'none';
            errorBanner.replaceChildren();
        }

        timerBadge.textContent = formatElapsedTime(elapsedSec);
        meterHost.classList.toggle('is-active', state === 'recording');

        if (state === 'idle') {
            statusLine.replaceChildren(
                iconNode('mic', 15),
                el('span', { textContent: 'Sẵn sàng thu âm giọng nói hoặc tải tệp âm thanh có sẵn (tối đa 10MB).' })
            );
            clipMetaLine.replaceChildren();
            clipMetaLine.style.display = 'none';
            recordBtn.disabled = externallyLocked;
            recordBtn.replaceChildren(iconNode('mic', 15), el('span', { textContent: 'Bắt đầu thu âm' }));
            uploadFileBtn.disabled = externallyLocked;
            controlsHost.replaceChildren(recordBtn, uploadFileBtn);
            return;
        }

        if (state === 'requesting_mic') {
            statusLine.replaceChildren(
                iconNode('rotate-cw', 15, 'lucide-icon dash-spin'),
                el('span', { textContent: 'Đang xin quyền truy cập micro...' })
            );
            clipMetaLine.style.display = 'none';
            recordBtn.disabled = true;
            recordBtn.replaceChildren(iconNode('mic', 15), el('span', { textContent: 'Đang mở micro...' }));
            uploadFileBtn.disabled = true;
            controlsHost.replaceChildren(recordBtn, uploadFileBtn);
            return;
        }

        if (state === 'recording') {
            statusLine.replaceChildren(
                el('span', { className: 'dash-rec-dot' }),
                el('span', { textContent: `Đang thu âm (tối đa ${MAX_RECORDING_SECONDS} giây)...` })
            );
            clipMetaLine.style.display = 'none';
            stopBtn.disabled = externallyLocked;
            controlsHost.replaceChildren(stopBtn);
            return;
        }

        if (state === 'recorded' && currentClip) {
            statusLine.replaceChildren(
                iconNode('check-circle', 15),
                el('span', {
                    textContent:
                        currentClip.source === 'mic'
                            ? 'Đã thu xong. Hãy nghe lại trước khi lưu vào mục từ.'
                            : 'Đã chọn tệp âm thanh. Hãy nghe thử trước khi lưu.'
                })
            );
            clipMetaLine.style.display = 'flex';
            clipMetaLine.replaceChildren(
                el('span', { className: 'dash-pill dash-pill-primary', textContent: currentClip.fileName }),
                el('span', { className: 'dash-pill', textContent: formatByteSize(currentClip.blob.size) }),
                ...(currentClip.durationSec > 0
                    ? [el('span', { className: 'dash-pill', textContent: `${currentClip.durationSec} giây` })]
                    : [])
            );

            previewBtn.disabled = externallyLocked;
            previewBtn.classList.toggle('is-playing', isPreviewPlaying);
            previewBtn.replaceChildren(
                iconNode(isPreviewPlaying ? 'pause' : 'play', 14),
                el('span', { textContent: isPreviewPlaying ? 'Dừng nghe' : 'Nghe lại bản thu' })
            );
            retakeBtn.disabled = externallyLocked;
            uploadFileBtn.disabled = externallyLocked;
            if (saveBtn) {
                saveBtn.disabled = externallyLocked;
                saveBtn.replaceChildren(iconNode('save', 14), el('span', { textContent: options.saveLabel || 'Lưu vào từ này' }));
            }

            controlsHost.replaceChildren(
                previewBtn,
                retakeBtn,
                uploadFileBtn,
                ...(saveBtn ? [saveBtn] : [])
            );
            return;
        }

        if (state === 'uploading') {
            statusLine.replaceChildren(
                iconNode('rotate-cw', 15, 'lucide-icon dash-spin'),
                el('span', { textContent: 'Đang lưu giọng đọc vào mục từ...' })
            );
            previewBtn.disabled = true;
            retakeBtn.disabled = true;
            uploadFileBtn.disabled = true;
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.replaceChildren(iconNode('rotate-cw', 14, 'lucide-icon dash-spin'), el('span', { textContent: 'Đang lưu...' }));
            }
            controlsHost.replaceChildren(
                ...(currentClip ? [previewBtn, retakeBtn] : []),
                ...(saveBtn ? [saveBtn] : [])
            );
            return;
        }

        statusLine.replaceChildren(
            iconNode('alert-circle', 15),
            el('span', { textContent: 'Không thể thu âm. Bạn có thể thử lại hoặc tải tệp âm thanh có sẵn.' })
        );
        recordBtn.disabled = false;
        recordBtn.replaceChildren(iconNode('mic', 15), el('span', { textContent: 'Thử thu âm lại' }));
        uploadFileBtn.disabled = false;
        controlsHost.replaceChildren(recordBtn, uploadFileBtn);
    };

    const setCapturedClip = (clip: CapturedAudioClip): void => {
        revokePreviewUrl();
        currentClip = clip;
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            previewUrl = URL.createObjectURL(clip.blob);
        }
        errorMessage = '';
        state = 'recorded';
        options.onClipChanged?.(clip);
        syncUi();
    };

    const startRecording = async (): Promise<void> => {
        if (destroyed || state === 'requesting_mic' || state === 'recording' || state === 'uploading') {
            return;
        }
        errorMessage = '';
        stopPreviewPlayback();
        elapsedSec = 0;
        state = 'requesting_mic';
        syncUi();

        try {
            const stream = await recorder.start(
                (recorded) => {
                    meter.stop();
                    if (destroyed) return;
                    const ext = recorded.mimeType.includes('mp4')
                        ? 'm4a'
                        : recorded.mimeType.includes('ogg')
                          ? 'ogg'
                          : 'webm';
                    setCapturedClip({
                        blob: recorded.blob,
                        mimeType: recorded.mimeType,
                        fileName: `ghiam_${Date.now()}.${ext}`,
                        durationSec: Math.max(1, elapsedSec),
                        source: 'mic'
                    });
                },
                {
                    maxDurationSeconds: MAX_RECORDING_SECONDS,
                    onTick: (sec) => {
                        if (destroyed) return;
                        elapsedSec = sec;
                        timerBadge.textContent = formatElapsedTime(sec);
                    },
                    onMaxDurationReached: () => {
                        if (!destroyed) {
                            options.notify(`Đã đạt giới hạn thu âm ${MAX_RECORDING_SECONDS} giây.`, 'info');
                        }
                    }
                }
            );
            if (destroyed) {
                recorder.cancel();
                return;
            }
            state = 'recording';
            meter.start(stream);
            syncUi();
        } catch (err: unknown) {
            recorder.cancel();
            meter.stop();
            if (destroyed) return;
            const rawMsg = err instanceof Error ? err.message : '';
            if (/notallowed|permission/i.test(rawMsg)) {
                errorMessage = 'Trình duyệt chưa cấp quyền micro. Hãy cho phép micro hoặc dùng nút Tải tệp âm thanh.';
            } else if (/notfound|device/i.test(rawMsg)) {
                errorMessage = 'Không tìm thấy micro trên thiết bị. Bạn có thể tải tệp âm thanh có sẵn.';
            } else {
                errorMessage = rawMsg || 'Không thể bắt đầu thu âm trên trình duyệt này.';
            }
            state = 'error';
            syncUi();
        }
    };

    recordBtn.addEventListener('click', () => {
        void startRecording();
    });

    stopBtn.addEventListener('click', () => {
        if (state !== 'recording') return;
        meter.stop();
        recorder.stop();
    });

    uploadFileBtn.addEventListener('click', () => {
        if (state === 'recording' || state === 'uploading') return;
        fileInput.click();
    });

    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file || destroyed) return;
        const check = validateAudioFileOrBlob(file, file.name);
        if (!check.valid) {
            errorMessage = check.error || 'Tệp âm thanh không hợp lệ.';
            options.notify(errorMessage, 'warning');
            syncUi();
            return;
        }
        elapsedSec = 0;
        setCapturedClip({
            blob: file,
            mimeType: check.contentType,
            fileName: file.name,
            durationSec: 0,
            source: 'file'
        });
    });

    const togglePreviewPlayback = (): void => {
        if (destroyed || externallyLocked || state !== 'recorded' || !previewUrl || !currentClip) return;
        if (isPreviewPlaying && previewAudio) {
            stopPreviewPlayback();
            syncUi();
            return;
        }
        stopPreviewPlayback();
        const audio = new Audio(previewUrl);
        previewAudio = audio;
        isPreviewPlaying = true;
        audio.addEventListener('ended', () => {
            if (previewAudio === audio) {
                previewAudio = null;
                isPreviewPlaying = false;
                syncUi();
            }
        });
        audio.addEventListener('error', () => {
            if (previewAudio === audio) {
                previewAudio = null;
                isPreviewPlaying = false;
                options.notify('Không phát thử được tệp âm thanh này.', 'warning');
                syncUi();
            }
        });
        const playRes = audio.play();
        if (playRes && typeof playRes.catch === 'function') {
            playRes.catch(() => {
                if (previewAudio === audio) {
                    previewAudio = null;
                    isPreviewPlaying = false;
                    syncUi();
                }
            });
        }
        syncUi();
    };

    previewBtn.addEventListener('click', togglePreviewPlayback);

    const reset = (): void => {
        recorder.cancel();
        meter.stop();
        revokePreviewUrl();
        currentClip = null;
        elapsedSec = 0;
        errorMessage = '';
        state = 'idle';
        options.onClipChanged?.(null);
        syncUi();
    };

    retakeBtn.addEventListener('click', () => {
        if (state === 'uploading') return;
        reset();
    });

    const triggerSave = (): void => {
        if (destroyed || externallyLocked || !saveBtn || !options.onSaveClip || !currentClip || state !== 'recorded') {
            return;
        }
        const clipToSave = currentClip;
        void (async () => {
            stopPreviewPlayback();
            errorMessage = '';
            state = 'uploading';
            syncUi();
            try {
                await options.onSaveClip!(clipToSave);
                if (destroyed) return;
                revokePreviewUrl();
                currentClip = null;
                elapsedSec = 0;
                state = 'idle';
                options.onClipChanged?.(null);
                syncUi();
            } catch (err: unknown) {
                if (destroyed) return;
                errorMessage = err instanceof Error ? err.message : 'Không thể lưu giọng đọc vào mục từ.';
                state = 'recorded';
                syncUi();
            }
        })();
    };

    if (saveBtn && options.onSaveClip) {
        saveBtn.addEventListener('click', triggerSave);
    }

    const toggleRecordOrStop = (): void => {
        if (destroyed || externallyLocked || state === 'requesting_mic' || state === 'uploading') {
            return;
        }
        if (state === 'recording') {
            meter.stop();
            recorder.stop();
            return;
        }
        void startRecording();
    };

    const root = el('div', {
        className: options.compact ? 'dash-rec-widget dash-rec-widget-compact' : 'dash-rec-widget'
    }, [
        existingHost,
        el('div', { className: 'dash-rec-stage' }, [
            el('div', { className: 'dash-rec-stage-top' }, [statusLine, timerBadge]),
            meterHost,
            clipMetaLine
        ]),
        errorBanner,
        fileInput,
        controlsHost
    ]);

    syncUi();

    return {
        root,
        getClip: () => currentClip,
        getState: () => state,
        setLocked: (locked: boolean) => {
            externallyLocked = locked;
            if (locked) {
                stopPreviewPlayback();
            }
            syncUi();
        },
        toggleRecordOrStop,
        togglePreview: togglePreviewPlayback,
        triggerSave,
        reset,
        destroy: () => {
            if (destroyed) return;
            destroyed = true;
            recorder.cancel();
            meter.destroy();
            revokePreviewUrl();
            currentClip = null;
        }
    };
}

export function openEntryAudioRecorderModal(options: {
    row: TuDienRow;
    ctx: DashboardContext;
    onAudioUpdated: (nextAudioUrl: string, storageMode: 'cloud' | 'local' | 'removed') => void;
}): void {
    const { row, ctx } = options;
    const titleId = nextFieldId('dashVoiceModalTitle');
    let closed = false;

    const close = (): void => {
        if (closed) return;
        closed = true;
        unregisterOverlay();
        widget.destroy();
        closeAccessibleModal(backdrop);
        backdrop.remove();
    };
    const unregisterOverlay = ctx.registerOverlayCleanup(close);

    const widget = createVoiceRecorderWidget({
        existingAudioId: row.a,
        playingAudioId: ctx.state.playingAudioId,
        playExistingAudio: ctx.playAudio,
        notify: ctx.notify,
        saveLabel: 'Lưu vào từ này',
        onSaveClip: async (clip) => {
            const result = await saveEntryAudio(row, clip, ctx);
            ctx.notify(
                result.storageMode === 'cloud'
                    ? `Đã lưu giọng đọc cho "${row.v}" lên máy chủ.`
                    : `Đã lưu giọng đọc cục bộ cho "${row.v}" — chờ đồng bộ.`,
                'success'
            );
            options.onAudioUpdated(result.audioUrl, result.storageMode);
            close();
        },
        onRemoveExisting: async () => {
            await removeEntryAudio(row, ctx);
            ctx.notify(`Đã xóa giọng đọc của "${row.v}".`, 'info');
            options.onAudioUpdated('', 'removed');
        }
    });

    const closeIconBtn = el('button', {
        type: 'button',
        className: 'dash-icon-btn',
        'aria-label': 'Đóng hộp thoại thu âm',
        onClick: close
    }, [iconNode('x', 16)]);

    const promptCard = el('div', { className: 'dash-voice-prompt-card' }, [
        el('div', { className: 'dash-voice-prompt-vi', textContent: row.v }),
        el('div', { className: 'dash-voice-prompt-xd', textContent: row.x }),
        row.p
            ? el('div', { className: 'dash-voice-prompt-pron', textContent: `Phiên âm: ${row.p}` })
            : el('div', { className: 'dash-voice-prompt-pron muted', textContent: 'Chưa có phiên âm' }),
        row.ex
            ? el('div', { className: 'dash-voice-prompt-ex', textContent: `Ví dụ: ${row.ex}` })
            : null
    ]);

    const modal = el('div', { className: 'dash-modal dash-modal-voice' }, [
        el('div', { className: 'dash-modal-head' }, [
            el('div', null, [
                el('h3', { id: titleId, className: 'dash-panel-title', textContent: 'Thu âm giọng đọc cho mục từ' }),
                el('p', {
                    className: 'dash-panel-sub',
                    textContent: 'Đọc rõ ràng tiếng Xơ Đăng rồi bấm Lưu để gắn trực tiếp vào từ điển.'
                })
            ]),
            closeIconBtn
        ]),
        el('div', { className: 'dash-modal-body' }, [
            promptCard,
            widget.root
        ]),
        el('div', { className: 'dash-modal-foot' }, [
            el('button', {
                type: 'button',
                className: 'dash-btn',
                textContent: 'Đóng',
                onClick: close
            })
        ])
    ]);

    const backdrop = el('div', {
        className: 'dash-modal-backdrop open',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId
    }, [modal]);

    backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
    });

    document.body.appendChild(backdrop);
    openAccessibleModal(backdrop, {
        onClose: close,
        initialFocus: closeIconBtn,
        labelledById: titleId
    });
}
