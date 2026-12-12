import '@/styles/features/profile.css';

import { syncNavbarLearnerBadge } from '@/components/navbar/navbar';
import { showToast } from '@/components/toast';
import { showCertificateModal } from '@/features/games/certificate';
import { getUserBadges } from '@/features/games/leaderboard';
import {
    getLearnerSession,
    isLearnerAuthenticated,
    onLearnerAuthChange,
    signOutLearner
} from '@/services/learner-auth.service';
import {
    exportLearnerBackupJson,
    getLearnerSyncMeta,
    getLocalLearnerProfile,
    getSavedQuizAttempts,
    getUnifiedCertificates,
    importLearnerBackupJson,
    LEARNER_SYNC_EVENT,
    syncLearnerDataNow,
    updateLocalLearnerDisplayName
} from '@/services/learner-sync.service';
import type {
    CertificateSourceType,
    LearnerSyncStatus,
    UnifiedCertificateRecord
} from '@/services/learner-types';
import { fetchQuizTopicsIndex, type QuizTopicSummary } from '@/services/quiz.service';
import { loadStudyProgress } from '@/services/storage.service';
import { eventBus } from '@/utils/event-bus';
import { closeLearnerAuthModal, openLearnerAuthModal } from './profile-auth-modal';

type ProfileTabId = 'progress' | 'certificates' | 'history';
type CertFilterMode = 'ALL' | CertificateSourceType;

let cachedTopics: QuizTopicSummary[] = [];
let activeTab: ProfileTabId = 'progress';
let activeCertFilter: CertFilterMode = 'ALL';
let cleanupSubscriptions: Array<() => void> = [];
let isSyncingClick = false;

function formatNumber(n: number): string {
    return Math.max(0, Math.floor(n || 0)).toLocaleString('vi-VN');
}

function formatDateTime(ts: number): string {
    if (!Number.isFinite(ts) || ts <= 0) return '—';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.toLocaleDateString('vi-VN')} · ${d.toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit'
    })}`;
}

function getAvatarInitial(displayName: string): string {
    const clean = (displayName || '').trim();
    if (!clean) return 'X';
    const words = clean.split(/\s+/);
    const pick = words[words.length - 1] || clean;
    return pick.charAt(0).toUpperCase();
}

function describeSyncPill(
    signedIn: boolean,
    status: LearnerSyncStatus
): { label: string; className: string } {
    if (!signedIn) {
        return { label: 'Lưu trên máy', className: 'profile-sync-pill is-local' };
    }
    if (status === 'synced') {
        return { label: 'Đã đồng bộ đám mây', className: 'profile-sync-pill is-synced' };
    }
    if (status === 'syncing') {
        return { label: 'Đang đồng bộ...', className: 'profile-sync-pill is-syncing' };
    }
    if (status === 'schema_pending') {
        return { label: 'Cần cập nhật bảng Cloud', className: 'profile-sync-pill is-warning' };
    }
    if (status === 'offline' || status === 'error') {
        return { label: 'Chờ đồng bộ', className: 'profile-sync-pill is-warning' };
    }
    return { label: 'Chờ đồng bộ', className: 'profile-sync-pill is-local' };
}

function renderTopicProgress(section: HTMLElement, progressMap: Map<string, Set<string>>): void {
    const grid = section.querySelector<HTMLElement>('#profileTopicsGrid');
    if (!grid) return;

    const topics: QuizTopicSummary[] =
        cachedTopics.length > 0
            ? cachedTopics
            : Array.from(progressMap.entries()).map(([name, cards]) => ({
                  slug: name.toLowerCase().replace(/\s+/g, '-'),
                  name,
                  questionCount: Math.max(cards.size, 10)
              }));

    if (topics.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'profile-empty-box';
        empty.textContent = 'Chưa có dữ liệu chủ đề học. Hãy mở mục Học & Thi để bắt đầu học thẻ từ vựng.';
        grid.replaceChildren(empty);
        return;
    }

    const fragment = document.createDocumentFragment();
    for (const topic of topics) {
        const learnedByName = progressMap.get(topic.name)?.size ?? 0;
        const learnedBySlug = progressMap.get(topic.slug)?.size ?? 0;
        const learned = Math.max(learnedByName, learnedBySlug);
        const total = Math.max(topic.entryCount || topic.questionCount || 10, learned, 1);
        const pct = Math.min(100, Math.round((learned / total) * 100));

        const card = document.createElement('article');
        card.className = 'profile-topic-card';

        const top = document.createElement('div');
        top.className = 'profile-topic-top';

        const nameEl = document.createElement('span');
        nameEl.className = 'profile-topic-name';
        nameEl.textContent = topic.name;

        const statEl = document.createElement('span');
        statEl.className = 'profile-topic-stat';
        statEl.textContent = `${formatNumber(learned)}/${formatNumber(total)} (${pct}%)`;

        top.append(nameEl, statEl);

        const track = document.createElement('div');
        track.className = 'profile-progress-track';
        const fill = document.createElement('div');
        fill.className = 'profile-progress-fill';
        fill.style.width = `${pct}%`;
        track.appendChild(fill);

        card.append(top, track);
        fragment.appendChild(card);
    }

    grid.replaceChildren(fragment);
}

function renderCertificates(section: HTMLElement, certs: UnifiedCertificateRecord[]): void {
    const grid = section.querySelector<HTMLElement>('#profileCertsGrid');
    if (!grid) return;

    section.querySelectorAll<HTMLButtonElement>('[data-cert-filter]').forEach((btn) => {
        const active = btn.dataset.certFilter === activeCertFilter;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
    });

    const filtered =
        activeCertFilter === 'ALL'
            ? certs
            : certs.filter((cert) => cert.sourceType === activeCertFilter);

    if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'profile-empty-box';
        empty.textContent =
            certs.length === 0
                ? 'Bạn chưa có chứng chỉ nào. Hoàn thành bài Trắc nghiệm đạt từ 80% hoặc vượt cấp Trò chơi để nhận chứng chỉ!'
                : 'Không có chứng chỉ nào thuộc nhóm đang lọc.';
        grid.replaceChildren(empty);
        return;
    }

    const fragment = document.createDocumentFragment();
    for (const cert of filtered) {
        const isQuiz = cert.sourceType === 'quiz';
        const card = document.createElement('article');
        card.className = 'profile-cert-card';

        const top = document.createElement('div');
        top.className = 'profile-cert-top';

        const codeEl = document.createElement('span');
        codeEl.className = 'profile-cert-code';
        codeEl.textContent = cert.certCode;

        const badgeEl = document.createElement('span');
        badgeEl.className = `profile-cert-badge ${isQuiz ? 'is-quiz' : 'is-game'}`;
        badgeEl.textContent = isQuiz ? 'Trắc nghiệm' : 'Trò chơi';

        top.append(codeEl, badgeEl);

        const titleEl = document.createElement('h3');
        titleEl.className = 'profile-cert-title';
        titleEl.textContent = cert.title;

        const metaEl = document.createElement('div');
        metaEl.className = 'profile-cert-meta';
        const percentVal = typeof cert.metadata?.percent === 'number' ? cert.metadata.percent : null;
        const scorePart = isQuiz && percentVal !== null
            ? `${formatNumber(cert.score)} điểm (${percentVal}%)`
            : `${formatNumber(cert.score)} điểm · Cấp ${formatNumber(cert.level)}`;
        metaEl.textContent = `${cert.studentName} · ${scorePart}`;

        const foot = document.createElement('div');
        foot.className = 'profile-cert-foot';

        const dateEl = document.createElement('span');
        dateEl.className = 'profile-history-date';
        dateEl.textContent = cert.date || formatDateTime(cert.timestamp);

        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'profile-btn profile-btn-primary profile-btn-sm';
        viewBtn.textContent = 'Xem & Tải PNG';
        viewBtn.addEventListener('click', () => {
            const totalQuestions =
                typeof cert.metadata?.totalQuestions === 'number' ? cert.metadata.totalQuestions : undefined;
            const percent = typeof cert.metadata?.percent === 'number' ? cert.metadata.percent : undefined;
            showCertificateModal({
                studentName: cert.studentName,
                gameTitle: cert.title,
                score: cert.score,
                level: cert.level,
                date: cert.date,
                id: cert.id,
                sourceType: cert.sourceType,
                certCode: cert.certCode,
                ...(totalQuestions !== undefined ? { totalQuestions } : {}),
                ...(percent !== undefined ? { percent } : {}),
                persist: false
            });
        });

        foot.append(dateEl, viewBtn);
        card.append(top, titleEl, metaEl, foot);
        fragment.appendChild(card);
    }

    grid.replaceChildren(fragment);
}

function renderHistoryAndBadges(section: HTMLElement): void {
    const historyList = section.querySelector<HTMLElement>('#profileHistoryList');
    const badgesGrid = section.querySelector<HTMLElement>('#profileBadgesGrid');

    if (historyList) {
        const attempts = getSavedQuizAttempts();
        if (attempts.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'profile-empty-box';
            empty.textContent = 'Chưa có lịch sử làm bài trắc nghiệm nào được lưu.';
            historyList.replaceChildren(empty);
        } else {
            const fragment = document.createDocumentFragment();
            for (const item of attempts.slice(0, 30)) {
                const row = document.createElement('div');
                row.className = 'profile-history-item';

                const left = document.createElement('div');
                const topicEl = document.createElement('div');
                topicEl.className = 'profile-history-topic';
                topicEl.textContent = item.topicName;
                const dateEl = document.createElement('div');
                dateEl.className = 'profile-history-date';
                dateEl.textContent = formatDateTime(item.completedAt);
                left.append(topicEl, dateEl);

                const scoreEl = document.createElement('div');
                scoreEl.className = 'profile-history-score';
                scoreEl.textContent = `${item.score}/${item.total} (${item.percent}%)`;

                row.append(left, scoreEl);
                fragment.appendChild(row);
            }
            historyList.replaceChildren(fragment);
        }
    }

    if (badgesGrid) {
        const badges = getUserBadges();
        const fragment = document.createDocumentFragment();
        for (const badge of badges) {
            const card = document.createElement('article');
            card.className = `profile-badge-card ${badge.isUnlocked ? 'is-unlocked' : 'is-locked'}`;

            const nameEl = document.createElement('div');
            nameEl.className = 'profile-badge-name';
            nameEl.textContent = badge.isUnlocked ? `${badge.name} ✓` : badge.name;

            const descEl = document.createElement('div');
            descEl.className = 'profile-badge-desc';
            descEl.textContent = badge.desc;

            card.append(nameEl, descEl);
            fragment.appendChild(card);
        }
        badgesGrid.replaceChildren(fragment);
    }
}

function syncActiveTabUi(section: HTMLElement): void {
    const panels: Record<ProfileTabId, HTMLElement | null> = {
        progress: section.querySelector('#profilePanelProgress'),
        certificates: section.querySelector('#profilePanelCerts'),
        history: section.querySelector('#profilePanelHistory')
    };

    section.querySelectorAll<HTMLButtonElement>('[data-profile-tab]').forEach((btn) => {
        const id = btn.dataset.profileTab as ProfileTabId;
        const isSelected = id === activeTab;
        btn.classList.toggle('active', isSelected);
        btn.setAttribute('aria-selected', String(isSelected));
        btn.tabIndex = isSelected ? 0 : -1;
    });

    (Object.keys(panels) as ProfileTabId[]).forEach((tabId) => {
        const panel = panels[tabId];
        if (!panel) return;
        const active = tabId === activeTab;
        panel.hidden = !active;
        panel.classList.toggle('active', active);
    });
}

export function refreshProfileView(): void {
    const section = document.getElementById('profile');
    if (!section) return;

    const profile = getLocalLearnerProfile();
    const session = getLearnerSession();
    const signedIn = isLearnerAuthenticated() && Boolean(session);
    const syncMeta = getLearnerSyncMeta();
    const progressMap = loadStudyProgress();
    const attempts = getSavedQuizAttempts();
    const certs = getUnifiedCertificates();

    const avatarEl = section.querySelector<HTMLElement>('#profileAvatar');
    if (avatarEl) {
        avatarEl.textContent = getAvatarInitial(profile.displayName);
        avatarEl.style.backgroundColor = profile.avatarColor || '#1e7e48';
    }

    const nameEl = section.querySelector<HTMLElement>('#profileDisplayName');
    if (nameEl) {
        nameEl.textContent = profile.displayName;
    }

    const subEl = section.querySelector<HTMLElement>('#profileAccountSub');
    if (subEl) {
        subEl.textContent = signedIn && session?.email
            ? `${session.email}${syncMeta.lastSyncedAt ? ` · Đồng bộ lần cuối ${formatDateTime(syncMeta.lastSyncedAt)}` : ''}`
            : 'Chế độ khách — tiến độ đang lưu an toàn trên thiết bị này';
    }

    const syncBadge = section.querySelector<HTMLElement>('#profileSyncBadge');
    if (syncBadge) {
        const pill = describeSyncPill(signedIn, syncMeta.status);
        syncBadge.textContent = pill.label;
        syncBadge.className = pill.className;
    }

    const openAuthBtn = section.querySelector<HTMLButtonElement>('#btnProfileOpenAuth');
    const syncNowBtn = section.querySelector<HTMLButtonElement>('#btnProfileSyncNow');
    const signOutBtn = section.querySelector<HTMLButtonElement>('#btnProfileSignOut');
    if (openAuthBtn) openAuthBtn.hidden = signedIn;
    if (syncNowBtn) syncNowBtn.hidden = !signedIn;
    if (signOutBtn) signOutBtn.hidden = !signedIn;

    // 4 KPI Cards
    const totalTopicCount = cachedTopics.length > 0 ? cachedTopics.length : 32;
    let startedTopics = 0;
    let totalLearnedCards = 0;
    progressMap.forEach((cards) => {
        if (cards.size > 0) {
            startedTopics += 1;
            totalLearnedCards += cards.size;
        }
    });

    const kpiTopics = section.querySelector<HTMLElement>('#profileKpiTopics');
    const kpiTopicsSub = section.querySelector<HTMLElement>('#profileKpiTopicsSub');
    const kpiCards = section.querySelector<HTMLElement>('#profileKpiCards');
    const kpiQuizzes = section.querySelector<HTMLElement>('#profileKpiQuizzes');
    const kpiQuizBest = section.querySelector<HTMLElement>('#profileKpiQuizBest');
    const kpiCerts = section.querySelector<HTMLElement>('#profileKpiCerts');

    if (kpiTopics) kpiTopics.textContent = `${formatNumber(startedTopics)} / ${formatNumber(totalTopicCount)}`;
    if (kpiTopicsSub) {
        kpiTopicsSub.textContent =
            startedTopics > 0
                ? `Đã bắt đầu ${formatNumber(startedTopics)} chủ đề`
                : 'Bắt đầu học thẻ từ vựng';
    }
    if (kpiCards) kpiCards.textContent = formatNumber(totalLearnedCards);
    if (kpiQuizzes) kpiQuizzes.textContent = formatNumber(attempts.length);
    if (kpiQuizBest) {
        const bestPct = attempts.reduce((max, item) => Math.max(max, item.percent || 0), 0);
        kpiQuizBest.textContent = attempts.length > 0 ? `Cao nhất: ${bestPct}%` : 'Cao nhất: —';
    }
    if (kpiCerts) kpiCerts.textContent = formatNumber(certs.length);

    syncActiveTabUi(section);
    renderTopicProgress(section, progressMap);
    renderCertificates(section, certs);
    renderHistoryAndBadges(section);
    syncNavbarLearnerBadge();
}

function triggerJsonDownload(jsonContent: string): void {
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `xodang-ho-so-hoc-tap-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function clearProfileSubscriptions(): void {
    for (const off of cleanupSubscriptions) {
        try {
            off();
        } catch {
            void 0;
        }
    }
    cleanupSubscriptions = [];
}

export async function initProfile(): Promise<void> {
    const section = document.getElementById('profile');
    if (!section) return;

    clearProfileSubscriptions();

    // Wire name editing
    const editBtn = section.querySelector<HTMLButtonElement>('#btnEditProfileName');
    const nameForm = section.querySelector<HTMLFormElement>('#profileNameForm');
    const nameInput = section.querySelector<HTMLInputElement>('#profileNameInput');
    const cancelNameBtn = section.querySelector<HTMLButtonElement>('#btnCancelProfileName');

    if (editBtn && nameForm && nameInput) {
        editBtn.addEventListener('click', () => {
            nameInput.value = getLocalLearnerProfile().displayName;
            nameForm.hidden = false;
            nameInput.focus();
            nameInput.select();
        });

        cancelNameBtn?.addEventListener('click', () => {
            nameForm.hidden = true;
            editBtn.focus();
        });

        nameForm.addEventListener('submit', (e: Event) => {
            e.preventDefault();
            const trimmed = nameInput.value.trim();
            if (!trimmed) {
                showToast('Vui lòng nhập tên hiển thị hợp lệ.', 'warning');
                nameInput.focus();
                return;
            }
            updateLocalLearnerDisplayName(trimmed);
            nameForm.hidden = true;
            refreshProfileView();
            editBtn.focus();
            showToast('Đã cập nhật tên hiển thị.', 'success');
        });
    }

    // Auth / Sync / Sign out buttons
    section.querySelector<HTMLButtonElement>('#btnProfileOpenAuth')?.addEventListener('click', () => {
        openLearnerAuthModal({
            initialMode: 'signin',
            onAuthenticated: () => refreshProfileView()
        });
    });

    const syncNowBtn = section.querySelector<HTMLButtonElement>('#btnProfileSyncNow');
    syncNowBtn?.addEventListener('click', () => {
        if (isSyncingClick) return;
        isSyncingClick = true;
        syncNowBtn.disabled = true;
        void syncLearnerDataNow()
            .then((res) => {
                refreshProfileView();
                showToast(
                    res.detail,
                    res.status === 'synced' ? 'success' : res.status === 'error' ? 'error' : 'info'
                );
            })
            .catch(() => {
                showToast('Không thể đồng bộ lúc này. Vui lòng thử lại.', 'error');
            })
            .finally(() => {
                isSyncingClick = false;
                syncNowBtn.disabled = false;
            });
    });

    section.querySelector<HTMLButtonElement>('#btnProfileSignOut')?.addEventListener('click', () => {
        void signOutLearner().then(() => {
            refreshProfileView();
            showToast('Đã đăng xuất tài khoản học tập. Dữ liệu trên thiết bị vẫn được giữ nguyên.', 'info');
        });
    });

    // JSON Backup Export / Import
    section.querySelector<HTMLButtonElement>('#btnProfileExportBackup')?.addEventListener('click', () => {
        try {
            const payload = exportLearnerBackupJson();
            triggerJsonDownload(payload);
            showToast('Đã tải tệp sao lưu hồ sơ học tập (.json).', 'success');
        } catch {
            showToast('Không thể xuất tệp sao lưu lúc này.', 'error');
        }
    });

    const importBtn = section.querySelector<HTMLButtonElement>('#btnProfileImportBackup');
    const fileInput = section.querySelector<HTMLInputElement>('#profileBackupFileInput');
    importBtn?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        void file
            .text()
            .then((raw) => {
                const res = importLearnerBackupJson(raw);
                refreshProfileView();
                showToast(
                    `Đã gộp sao lưu: ${res.mergedTopics} chủ đề, ${res.mergedAttempts} lượt thi, ${res.mergedCerts} chứng chỉ.`,
                    'success'
                );
            })
            .catch((err: unknown) => {
                const msg = err instanceof Error ? err.message : 'Tệp sao lưu không hợp lệ.';
                showToast(msg, 'error');
            })
            .finally(() => {
                fileInput.value = '';
            });
    });

    // Tab switching & Certificate filter
    section.querySelectorAll<HTMLButtonElement>('[data-profile-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextTab = btn.dataset.profileTab as ProfileTabId | undefined;
            if (!nextTab || nextTab === activeTab) return;
            activeTab = nextTab;
            syncActiveTabUi(section);
        });
    });

    section.querySelectorAll<HTMLButtonElement>('[data-cert-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const nextFilter = (btn.dataset.certFilter as CertFilterMode | undefined) || 'ALL';
            if (nextFilter === activeCertFilter) return;
            activeCertFilter = nextFilter;
            renderCertificates(section, getUnifiedCertificates());
        });
    });

    cleanupSubscriptions.push(
        onLearnerAuthChange(() => refreshProfileView()),
        eventBus.on(LEARNER_SYNC_EVENT, () => refreshProfileView()),
        eventBus.on('tab:change', (sectionId: string) => {
            if (sectionId === 'profile') {
                refreshProfileView();
            } else {
                closeLearnerAuthModal();
            }
        })
    );

    // Initial render immediately with local state, then enrich with lightweight topics.json (~9 KB)
    refreshProfileView();
    if (cachedTopics.length === 0) {
        const topicsPayload = await fetchQuizTopicsIndex().catch(() => null);
        if (topicsPayload?.topics?.length) {
            cachedTopics = topicsPayload.topics;
            refreshProfileView();
        }
    }
}
