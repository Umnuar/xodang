import {
    approveSupabaseContribution,
    deleteSupabaseContribution,
    isAdminAuthenticated,
    isSupabaseConfigured,
    listSupabaseContributions,
    rejectSupabaseContribution,
    type ContributionStatusOption,
    type EntryKindOption,
    type SupabaseContributionRow
} from '@/services/supabase.service';
import { normalizeOrthography } from '../dashboard-data.service';
import {
    createEmptyBox,
    createLoadingBox,
    debounce,
    el,
    formatNumber,
    iconNode
} from '../dashboard-dom';
import {
    CONTRIBUTION_STATUS_LABELS,
    CONTRIBUTION_TYPE_LABELS,
    ENTRY_KIND_LABELS
} from '../dashboard-labels';
import {
    createDiacriticKeypad,
    openDashboardConfirmModal,
    renderOrthoBanner
} from '../dashboard-shared';
import type { ContributionFilterStatus, DashboardContext } from '../dashboard-types';

function formatDateTime(raw: string): string {
    if (!raw) return 'Vừa gửi';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    return `${d.toLocaleDateString('vi-VN')} · ${d.toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit'
    })}`;
}

function getStatusPillClass(status: ContributionStatusOption): string {
    if (status === 'approved') return 'dash-pill dash-pill-primary';
    if (status === 'rejected') return 'dash-pill dash-pill-danger';
    return 'dash-pill dash-pill-secondary';
}

export async function renderContributionsTab(
    container: HTMLElement,
    ctx: DashboardContext
): Promise<void> {
    const header = el('div', { className: 'dash-view-head' }, [
        el('div', null, [
            el('h2', { className: 'dash-view-title', textContent: 'Kiểm duyệt đóng góp từ cộng đồng' }),
            el('p', {
                className: 'dash-view-desc',
                textContent: 'Nghe kiểm tra bản thu âm, chỉnh sửa chính tả và duyệt đưa từ mới trực tiếp vào Từ điển.'
            })
        ])
    ]);

    if (!isSupabaseConfigured()) {
        const guideCard = el('div', { className: 'dash-panel dash-split-callout' }, [
            el('div', { className: 'dash-callout-copy' }, [
                el('div', { className: 'dash-chip-row' }, [
                    el('span', { className: 'dash-pill dash-pill-secondary', textContent: 'Chế độ cục bộ' }),
                    el('span', { className: 'dash-pill', textContent: 'Lưu trên trình duyệt' })
                ]),
                el('h3', { className: 'dash-panel-title', textContent: 'Hàng chờ trực tuyến đang tắt' }),
                el('p', {
                    className: 'dash-panel-sub',
                    textContent: 'Kết nối cơ sở dữ liệu trực tuyến để tiếp nhận, nghe phát âm và duyệt đóng góp trực tiếp vào Từ điển.'
                })
            ]),
            el('div', { className: 'dash-callout-actions' }, [
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-primary',
                    onClick: () => ctx.jumpToTab('dictionary', (s) => {
                        s.dictSubTab = 'entries';
                    })
                }, [iconNode('book-open', 15), el('span', { textContent: 'Mở kho Từ điển' })]),
                el('button', {
                    type: 'button',
                    className: 'dash-btn',
                    onClick: () => ctx.jumpToTab('content', (s) => {
                        s.contentSubTab = 'quiz';
                    })
                }, [iconNode('sliders', 15), el('span', { textContent: 'Quản lý Quiz & Trò chơi' })])
            ])
        ]);

        container.replaceChildren(header, guideCard);
        return;
    }

    if (!isAdminAuthenticated()) {
        const loginCard = el('div', { className: 'dash-panel' }, [
            el('div', { className: 'dash-empty' }, [
                iconNode('lock', 28),
                el('h3', { className: 'dash-empty-title', textContent: 'Cần đăng nhập tài khoản quản trị' }),
                el('p', {
                    className: 'dash-empty-desc',
                    textContent: 'Chỉ quản trị viên đã xác thực mới có quyền xem và duyệt đóng góp cộng đồng.'
                }),
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-primary',
                    onClick: () => ctx.openAuthModal()
                }, [iconNode('unlock', 15), el('span', { textContent: 'Đăng nhập quản trị' })])
            ])
        ]);

        container.replaceChildren(header, loginCard);
        return;
    }

    container.replaceChildren(header, createLoadingBox('Đang tải danh sách đóng góp từ máy chủ...'));

    let rows: SupabaseContributionRow[];
    try {
        rows = await listSupabaseContributions(ctx.state.contribStatusFilter);
        if (ctx.state.contribStatusFilter === 'pending') {
            ctx.setPendingCount(rows.length);
        }
    } catch (err: unknown) {
        if (ctx.state.activeTab !== 'contributions' || !container.isConnected) return;
        const msg = err instanceof Error ? err.message : 'Không thể tải danh sách đóng góp.';
        container.replaceChildren(
            header,
            el('div', { className: 'dash-panel' }, [
                el('div', { className: 'dash-warn-banner' }, [
                    iconNode('alert-triangle', 16),
                    el('span', { textContent: msg })
                ]),
                el('button', {
                    type: 'button',
                    className: 'dash-btn dash-btn-primary',
                    onClick: () => {
                        void renderContributionsTab(container, ctx);
                    }
                }, [iconNode('refresh-cw', 15), el('span', { textContent: 'Thử tải lại' })])
            ])
        );
        return;
    }

    if (ctx.state.activeTab !== 'contributions' || !container.isConnected) return;

    const statusFilters: Array<{ key: ContributionFilterStatus; label: string }> = [
        { key: 'pending', label: CONTRIBUTION_STATUS_LABELS.pending },
        { key: 'approved', label: CONTRIBUTION_STATUS_LABELS.approved },
        { key: 'rejected', label: CONTRIBUTION_STATUS_LABELS.rejected },
        { key: 'all', label: CONTRIBUTION_STATUS_LABELS.all }
    ];

    const filterRow = el('div', { className: 'dash-subtabs' });
    for (const def of statusFilters) {
        const active = ctx.state.contribStatusFilter === def.key;
        filterRow.appendChild(
            el('button', {
                type: 'button',
                className: active ? 'dash-subtab active' : 'dash-subtab',
                textContent: def.label,
                onClick: () => {
                    ctx.state.contribStatusFilter = def.key;
                    void renderContributionsTab(container, ctx);
                }
            })
        );
    }

    const searchInput = el('input', {
        className: 'dash-input',
        type: 'search',
        placeholder: 'Tìm theo tiếng Việt, tiếng Xơ Đăng hoặc tên người gửi...'
    });
    searchInput.value = ctx.state.contribSearch;

    const refreshBtn = el('button', {
        type: 'button',
        className: 'dash-btn dash-btn-sm',
        onClick: () => {
            void renderContributionsTab(container, ctx);
        }
    }, [iconNode('refresh-cw', 14), el('span', { textContent: 'Làm mới' })]);

    const listHost = el('div', { className: 'dash-contrib-list' });

    const renderCards = (): void => {
        const query = normalizeOrthography(ctx.state.contribSearch.trim().toLowerCase());
        const filtered = query
            ? rows.filter((r) => {
                const blob = normalizeOrthography(
                    `${r.vietnamese} ${r.xodang} ${r.reading_content} ${r.contributor_name} ${r.review_note}`.toLowerCase()
                );
                return blob.includes(query);
            })
            : rows;

        if (filtered.length === 0) {
            listHost.replaceChildren(
                createEmptyBox(
                    'Không có mục đóng góp nào',
                    ctx.state.contribStatusFilter === 'pending'
                        ? 'Hiện chưa có đóng góp mới nào đang chờ duyệt.'
                        : 'Không tìm thấy mục nào khớp điều kiện lọc.'
                )
            );
            return;
        }

        const fragment = document.createDocumentFragment();
        for (const item of filtered) {
            const kindSelect = el('select', { className: 'dash-select' });
            for (const [kVal, kLabel] of Object.entries(ENTRY_KIND_LABELS)) {
                const opt = el('option', { textContent: kLabel });
                opt.value = kVal;
                opt.selected = (item.entry_kind || 'word') === kVal;
                kindSelect.appendChild(opt);
            }

            const vietInput = el('input', {
                className: 'dash-input',
                type: 'text',
                placeholder: 'Nghĩa tiếng Việt...'
            });
            vietInput.value = item.vietnamese || '';

            const xdInput = el('input', {
                className: 'dash-input',
                type: 'text',
                placeholder: 'Từ / cụm từ / câu tiếng Xơ Đăng...'
            });
            xdInput.value = item.xodang || item.reading_content || '';

            const pronInput = el('input', {
                className: 'dash-input',
                type: 'text',
                placeholder: 'Phiên âm đọc (nếu có)...'
            });
            pronInput.value = item.pronunciation || '';

            const topicInput = el('input', {
                className: 'dash-input',
                type: 'text',
                placeholder: 'Chủ đề (vd: Đời sống, Thiên nhiên...)'
            });

            const noteInput = el('input', {
                className: 'dash-input',
                type: 'text',
                placeholder: 'Ghi chú kiểm duyệt...'
            });
            noteInput.value = item.review_note || '';

            const orthoHost = el('div');
            const refreshOrtho = (): void => {
                renderOrthoBanner(orthoHost, xdInput.value);
            };
            refreshOrtho();
            xdInput.addEventListener('input', refreshOrtho);

            const keypadWrap = el('div', { style: { display: 'none' } }, [
                createDiacriticKeypad(xdInput, refreshOrtho)
            ]);
            const keypadToggleBtn = el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-sm',
                onClick: () => {
                    const isShown = keypadWrap.style.display !== 'none';
                    keypadWrap.style.display = isShown ? 'none' : 'block';
                    keypadToggleBtn.setAttribute('aria-expanded', String(!isShown));
                }
            }, [iconNode('keyboard', 14), el('span', { textContent: 'Ký tự Xơ Đăng' })]);
            keypadToggleBtn.setAttribute('aria-expanded', 'false');

            const normalizeBtn = el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-secondary dash-btn-sm',
                textContent: 'Chuẩn hóa dấu',
                onClick: () => {
                    xdInput.value = normalizeOrthography(xdInput.value);
                    refreshOrtho();
                }
            });

            const audioControls: HTMLElement[] = [];
            if (item.audio_url) {
                const isPlaying = ctx.state.playingAudioId === item.audio_url;
                audioControls.push(
                    el('button', {
                        type: 'button',
                        className: 'dash-btn dash-btn-secondary dash-btn-sm',
                        onClick: () => ctx.playAudio(item.audio_url)
                    }, [
                        iconNode(isPlaying ? 'pause' : 'volume-2', 14),
                        el('span', { textContent: isPlaying ? 'Đang phát...' : 'Nghe bản thu âm' })
                    ])
                );
            } else {
                audioControls.push(
                    el('span', { className: 'dash-pill', textContent: 'Không có âm thanh' })
                );
            }

            const approveBtn = el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-primary dash-btn-sm'
            }, [iconNode('check', 14), el('span', { textContent: 'Duyệt & Nhập Từ điển' })]);

            approveBtn.addEventListener('click', () => {
                void (async () => {
                    const vietVal = normalizeOrthography(vietInput.value).trim();
                    const xdVal = normalizeOrthography(xdInput.value).trim();
                    if (!vietVal || !xdVal) {
                        ctx.notify('Vui lòng nhập đầy đủ nghĩa tiếng Việt và tiếng Xơ Đăng trước khi duyệt.', 'warning');
                        return;
                    }
                    approveBtn.disabled = true;
                    try {
                        await approveSupabaseContribution({
                            contributionId: item.id,
                            viet: vietVal,
                            ethnic: xdVal,
                            entryKind: kindSelect.value as EntryKindOption,
                            pronunciation: pronInput.value.trim(),
                            topic: topicInput.value.trim(),
                            reviewNote: noteInput.value.trim()
                        });
                        ctx.notify(`Đã duyệt "${vietVal} — ${xdVal}" vào Từ điển chính.`, 'success');
                        ctx.refreshAppData('dictionary');
                        await renderContributionsTab(container, ctx);
                    } catch (err: unknown) {
                        ctx.notify(err instanceof Error ? err.message : 'Lỗi khi duyệt mục đóng góp.', 'error');
                    } finally {
                        approveBtn.disabled = false;
                    }
                })();
            });

            const rejectBtn = el('button', {
                type: 'button',
                className: 'dash-btn dash-btn-secondary dash-btn-sm'
            }, [iconNode('x', 14), el('span', { textContent: 'Từ chối' })]);

            rejectBtn.addEventListener('click', () => {
                void (async () => {
                    rejectBtn.disabled = true;
                    try {
                        await rejectSupabaseContribution(
                            item.id,
                            noteInput.value.trim() || 'Chưa đạt yêu cầu kiểm duyệt.'
                        );
                        ctx.notify('Đã chuyển mục đóng góp sang trạng thái Từ chối.', 'info');
                        await renderContributionsTab(container, ctx);
                    } catch (err: unknown) {
                        ctx.notify(err instanceof Error ? err.message : 'Không thể từ chối mục này.', 'error');
                    } finally {
                        rejectBtn.disabled = false;
                    }
                })();
            });

            const deleteBtn = el('button', {
                type: 'button',
                className: 'dash-icon-btn dash-icon-btn-danger',
                title: 'Xóa bản đóng góp',
                'aria-label': 'Xóa bản đóng góp'
            }, [iconNode('trash-2', 15)]);

            deleteBtn.addEventListener('click', () => {
                void (async () => {
                    const ok = await openDashboardConfirmModal({
                        title: 'Xóa bản đóng góp?',
                        message: `Xóa vĩnh viễn đóng góp của "${item.contributor_name || 'Người học'}" khỏi hàng chờ?`,
                        confirmLabel: 'Xóa bản ghi',
                        danger: true
                    });
                    if (!ok) return;
                    deleteBtn.disabled = true;
                    try {
                        await deleteSupabaseContribution(item.id);
                        ctx.notify('Đã xóa bản đóng góp.', 'info');
                        await renderContributionsTab(container, ctx);
                    } catch (err: unknown) {
                        ctx.notify(err instanceof Error ? err.message : 'Không thể xóa mục này.', 'error');
                    } finally {
                        deleteBtn.disabled = false;
                    }
                })();
            });

            const actionBtns: HTMLElement[] = [];
            if (item.status === 'pending') {
                actionBtns.push(rejectBtn, approveBtn);
            }
            actionBtns.push(deleteBtn);

            const card = el('article', { className: 'dash-panel' }, [
                el('div', { className: 'dash-panel-head' }, [
                    el('div', { className: 'dash-chip-row' }, [
                        el('span', {
                            className: getStatusPillClass(item.status),
                            textContent: CONTRIBUTION_STATUS_LABELS[item.status] || item.status
                        }),
                        el('span', {
                            className: 'dash-pill dash-pill-tertiary',
                            textContent: CONTRIBUTION_TYPE_LABELS[item.type] || 'Đóng góp'
                        }),
                        el('span', {
                            className: 'dash-panel-sub',
                            textContent: `${item.contributor_name || 'Ẩn danh'} · ${formatDateTime(item.created_at)}`
                        })
                    ]),
                    el('div', { className: 'dash-chip-row' }, audioControls)
                ]),
                item.reading_content
                    ? el('div', { className: 'dash-panel-sub', textContent: `Nội dung đọc mẫu: "${item.reading_content}"` })
                    : null,
                el('div', { className: 'dash-form-grid' }, [
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Phân loại' }),
                        kindSelect
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Tiếng Việt' }),
                        vietInput
                    ]),
                    el('div', { className: 'dash-field dash-field-full' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Tiếng Xơ Đăng' }),
                        xdInput,
                        keypadWrap,
                        orthoHost
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Phiên âm' }),
                        pronInput
                    ]),
                    el('div', { className: 'dash-field' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Chủ đề' }),
                        topicInput
                    ]),
                    el('div', { className: 'dash-field dash-field-full' }, [
                        el('label', { className: 'dash-field-label', textContent: 'Ghi chú kiểm duyệt' }),
                        noteInput
                    ])
                ]),
                el('div', { className: 'dash-card-foot' }, [
                    el('div', { className: 'dash-chip-row' }, [normalizeBtn, keypadToggleBtn]),
                    el('div', { className: 'dash-chip-row' }, actionBtns)
                ])
            ]);

            fragment.appendChild(card);
        }

        listHost.replaceChildren(fragment);
    };

    const debouncedSearch = debounce(() => {
        ctx.state.contribSearch = searchInput.value;
        renderCards();
    }, 150);
    searchInput.addEventListener('input', debouncedSearch);

    const filterBar = el('div', { className: 'dash-filter-bar' }, [
        filterRow,
        el('div', { className: 'dash-search-wrap' }, [
            iconNode('search', 15, 'lucide-icon dash-search-icon'),
            searchInput
        ]),
        el('div', { className: 'dash-chip-row' }, [
            el('span', { className: 'dash-panel-sub', textContent: `${formatNumber(rows.length)} mục` }),
            refreshBtn
        ])
    ]);

    container.replaceChildren(header, filterBar, listHost);
    renderCards();
}
