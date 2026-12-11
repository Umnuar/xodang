export const MAX_BATCH_QUEUE_ITEMS = 20;
export const MAX_BATCH_QUEUE_BYTES_DEFAULT = 40 * 1024 * 1024;
export const MAX_BATCH_QUEUE_BYTES_LOW_MEM = 20 * 1024 * 1024;

export function getMaxBatchQueueBytes(): number {
    try {
        const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : null;
        const lowMem = typeof nav?.deviceMemory === 'number' && nav.deviceMemory <= 2;
        const liteMode = typeof document !== 'undefined' && Boolean(document.body?.classList?.contains('lite-mode'));
        if (lowMem || liteMode) {
            return MAX_BATCH_QUEUE_BYTES_LOW_MEM;
        }
    } catch {
        void 0;
    }
    return MAX_BATCH_QUEUE_BYTES_DEFAULT;
}

export interface BatchQueueItem {
    name: string;
    vietnamese?: string;
    xodang?: string;
    blob: Blob;
    size: string;
    type: 'recording' | 'upload';
    audioUrl: string;
}

export class BatchQueueManager {
    private items: BatchQueueItem[] = [];
    private playingIndex = -1;
    private audioPlayer: HTMLAudioElement | null = null;
    private onStateChange?: () => void;

    constructor(onStateChange?: () => void) {
        this.onStateChange = onStateChange;
    }

    getItems(): readonly BatchQueueItem[] {
        return this.items;
    }

    getPlayingIndex(): number {
        return this.playingIndex;
    }

    get length(): number {
        return this.items.length;
    }

    getTotalBytes(): number {
        return this.items.reduce((sum, item) => sum + (item.blob?.size || 0), 0);
    }

    canAccept(extraBytes: number, extraCount: number = 1): { ok: boolean; reason?: string } {
        if (this.items.length + extraCount > MAX_BATCH_QUEUE_ITEMS) {
            return {
                ok: false,
                reason: `Hàng đợi đạt tối đa ${MAX_BATCH_QUEUE_ITEMS} tệp. Vui lòng gửi hoặc xóa bớt trước khi thêm.`
            };
        }
        const maxBytes = getMaxBatchQueueBytes();
        if (this.getTotalBytes() + extraBytes > maxBytes) {
            const maxMb = Math.round(maxBytes / (1024 * 1024));
            return {
                ok: false,
                reason: `Tổng dung lượng hàng đợi vượt giới hạn ${maxMb}MB để tránh tràn bộ nhớ. Vui lòng gửi bớt trước khi thêm.`
            };
        }
        return { ok: true };
    }

    add(item: BatchQueueItem): void {
        this.items.push(item);
        this.onStateChange?.();
    }

    addMany(items: readonly BatchQueueItem[]): void {
        if (items.length === 0) return;
        this.items.push(...items);
        this.onStateChange?.();
    }

    updateLabels(index: number, labels: { vietnamese?: string; xodang?: string }): boolean {
        const item = this.items[index];
        if (!item) return false;
        if (labels.vietnamese !== undefined) {
            item.vietnamese = labels.vietnamese;
        }
        if (labels.xodang !== undefined) {
            item.xodang = labels.xodang;
        }
        return true;
    }

    removeAt(index: number): BatchQueueItem | null {
        if (index < 0 || index >= this.items.length) return null;
        if (this.playingIndex === index) {
            this.stopPlayback(false);
        } else if (index < this.playingIndex) {
            this.playingIndex--;
        }
        const [removed] = this.items.splice(index, 1);
        if (removed?.audioUrl) {
            URL.revokeObjectURL(removed.audioUrl);
        }
        this.onStateChange?.();
        return removed || null;
    }

    removeMany(indices: readonly number[]): BatchQueueItem[] {
        const uniqueValid = Array.from(
            new Set(indices.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < this.items.length))
        ).sort((a, b) => b - a);
        if (uniqueValid.length === 0) return [];

        const removedSet = new Set(uniqueValid);
        if (this.playingIndex !== -1) {
            if (removedSet.has(this.playingIndex)) {
                this.stopPlayback(false);
            } else {
                let shiftCount = 0;
                for (const idx of uniqueValid) {
                    if (idx < this.playingIndex) shiftCount++;
                }
                this.playingIndex -= shiftCount;
            }
        }

        const removedItems: BatchQueueItem[] = [];
        for (const idx of uniqueValid) {
            const [removed] = this.items.splice(idx, 1);
            if (removed) {
                if (removed.audioUrl) {
                    URL.revokeObjectURL(removed.audioUrl);
                }
                removedItems.push(removed);
            }
        }

        this.onStateChange?.();
        return removedItems.reverse();
    }

    clear(): void {
        this.stopPlayback(false);
        this.items.forEach((item) => {
            if (item.audioUrl) URL.revokeObjectURL(item.audioUrl);
        });
        this.items = [];
        this.onStateChange?.();
    }

    play(index: number, onEnded?: () => void, onError?: (message: string) => void): boolean {
        if (index < 0 || index >= this.items.length) return false;
        if (this.playingIndex === index) {
            this.stopPlayback();
            return false;
        }
        this.stopPlayback(false);
        const item = this.items[index];
        this.playingIndex = index;

        if (!this.audioPlayer) {
            this.audioPlayer = new Audio();
        }
        this.audioPlayer.onended = () => {
            this.stopPlayback();
            onEnded?.();
        };
        this.audioPlayer.onerror = () => {
            const wasPlaying = this.playingIndex !== -1;
            this.stopPlayback();
            onEnded?.();
            if (wasPlaying) {
                onError?.('Không thể phát tệp âm thanh này trên trình duyệt hiện tại.');
            }
        };
        this.audioPlayer.src = item.audioUrl;
        const playPromise = this.audioPlayer.play();
        if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
                const wasPlaying = this.playingIndex !== -1;
                this.stopPlayback();
                onEnded?.();
                if (wasPlaying) {
                    onError?.('Không thể phát tệp âm thanh này trên trình duyệt hiện tại.');
                }
            });
        }
        this.onStateChange?.();
        return true;
    }

    stopPlayback(notify: boolean = true): void {
        if (this.audioPlayer) {
            try {
                this.audioPlayer.pause();
                this.audioPlayer.removeAttribute?.('src');
                this.audioPlayer.load?.();
            } catch {
                void 0;
            }
        }
        this.playingIndex = -1;
        if (notify) {
            this.onStateChange?.();
        }
    }
}
