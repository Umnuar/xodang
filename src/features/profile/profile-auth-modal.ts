import { showToast } from '@/components/toast';
import { signInLearner, signUpLearner } from '@/services/learner-auth.service';
import { syncLearnerDataNow, updateLocalLearnerDisplayName } from '@/services/learner-sync.service';
import { isSupabaseConfigured } from '@/services/supabase.service';
import { getLucideIcon } from '@/utils/icons';
import { closeAccessibleModal, openAccessibleModal } from '@/utils/modal-a11y';

export interface ProfileAuthModalOptions {
    initialMode?: 'signin' | 'signup';
    onAuthenticated?: () => void | Promise<void>;
}

const MODAL_ID = 'learnerAuthModal';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let activeBackdrop: HTMLElement | null = null;

function createEl<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    textContent?: string
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textContent !== undefined) node.textContent = textContent;
    return node;
}

export function closeLearnerAuthModal(): void {
    const backdrop = activeBackdrop || document.getElementById(MODAL_ID);
    if (!backdrop) return;
    closeAccessibleModal(backdrop);
    backdrop.remove();
    if (activeBackdrop === backdrop) {
        activeBackdrop = null;
    }
}

export function openLearnerAuthModal(options: ProfileAuthModalOptions = {}): void {
    closeLearnerAuthModal();

    let mode: 'signin' | 'signup' = options.initialMode === 'signup' ? 'signup' : 'signin';
    let submitting = false;
    const cloudReady = isSupabaseConfigured();

    const backdrop = createEl('div', 'profile-modal-backdrop open');
    backdrop.id = MODAL_ID;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'learnerAuthModalTitle');

    const card = createEl('div', 'profile-modal-card');

    const head = createEl('div', 'profile-modal-head');
    const titleEl = createEl('h2', 'profile-modal-title', 'Tài khoản học tập Xơ Đăng');
    titleEl.id = 'learnerAuthModalTitle';

    const closeBtn = createEl('button', 'profile-icon-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Đóng hộp thoại đăng nhập');
    closeBtn.innerHTML = getLucideIcon('x', 'lucide-icon', 18);
    closeBtn.addEventListener('click', closeLearnerAuthModal);

    head.append(titleEl, closeBtn);

    const tabs = createEl('div', 'profile-auth-tabs');
    tabs.setAttribute('role', 'tablist');
    const tabSignIn = createEl('button', 'profile-auth-tab', 'Đăng nhập');
    tabSignIn.type = 'button';
    tabSignIn.setAttribute('role', 'tab');
    const tabSignUp = createEl('button', 'profile-auth-tab', 'Đăng ký');
    tabSignUp.type = 'button';
    tabSignUp.setAttribute('role', 'tab');
    tabs.append(tabSignIn, tabSignUp);

    const subtitle = createEl(
        'p',
        'profile-modal-sub',
        'Đăng nhập bằng Email để tự động gộp và đồng bộ tiến độ thẻ học, bài thi & chứng chỉ trên nhiều thiết bị.'
    );

    const feedbackBox = createEl('div', 'profile-modal-feedback');
    feedbackBox.setAttribute('role', 'alert');
    feedbackBox.hidden = true;

    const form = createEl('form', 'profile-auth-form');
    form.noValidate = true;

    const nameField = createEl('div', 'profile-field');
    const nameLabel = createEl('label', 'profile-label', 'Tên hiển thị');
    nameLabel.htmlFor = 'learnerAuthNameInput';
    const nameInput = createEl('input', 'profile-input');
    nameInput.id = 'learnerAuthNameInput';
    nameInput.type = 'text';
    nameInput.maxLength = 120;
    nameInput.placeholder = 'Ví dụ: A Blơng, Y Lan...';
    nameInput.autocomplete = 'name';
    nameField.append(nameLabel, nameInput);

    const emailField = createEl('div', 'profile-field');
    const emailLabel = createEl('label', 'profile-label', 'Email');
    emailLabel.htmlFor = 'learnerAuthEmailInput';
    const emailInput = createEl('input', 'profile-input');
    emailInput.id = 'learnerAuthEmailInput';
    emailInput.type = 'email';
    emailInput.required = true;
    emailInput.placeholder = 'tenban@email.com';
    emailInput.autocomplete = 'email';
    emailField.append(emailLabel, emailInput);

    const passField = createEl('div', 'profile-field');
    const passLabel = createEl('label', 'profile-label', 'Mật khẩu (tối thiểu 6 ký tự)');
    passLabel.htmlFor = 'learnerAuthPasswordInput';
    const passInput = createEl('input', 'profile-input');
    passInput.id = 'learnerAuthPasswordInput';
    passInput.type = 'password';
    passInput.required = true;
    passInput.minLength = 6;
    passInput.placeholder = '••••••';
    passInput.autocomplete = 'current-password';
    passField.append(passLabel, passInput);

    const actions = createEl('div', 'profile-modal-actions');
    const cancelBtn = createEl('button', 'profile-btn profile-btn-ghost', 'Đóng');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeLearnerAuthModal);

    const submitBtn = createEl('button', 'profile-btn profile-btn-primary', 'Đăng nhập');
    submitBtn.type = 'submit';
    if (!cloudReady) {
        submitBtn.disabled = true;
    }

    actions.append(cancelBtn, submitBtn);
    form.append(nameField, emailField, passField, feedbackBox, actions);

    const showFeedback = (message: string, tone: 'error' | 'info' | 'success'): void => {
        feedbackBox.textContent = message;
        feedbackBox.className = `profile-modal-feedback is-${tone}`;
        feedbackBox.hidden = !message;
    };

    const syncModeUi = (): void => {
        const isSignUp = mode === 'signup';
        tabSignIn.classList.toggle('active', !isSignUp);
        tabSignIn.setAttribute('aria-selected', String(!isSignUp));
        tabSignUp.classList.toggle('active', isSignUp);
        tabSignUp.setAttribute('aria-selected', String(isSignUp));
        nameField.hidden = !isSignUp;
        passInput.autocomplete = isSignUp ? 'new-password' : 'current-password';
        submitBtn.textContent = submitting
            ? isSignUp
                ? 'Đang tạo tài khoản...'
                : 'Đang đăng nhập...'
            : isSignUp
              ? 'Tạo tài khoản'
              : 'Đăng nhập';
        if (!cloudReady) {
            showFeedback(
                'Ứng dụng đang ở chế độ cục bộ (chưa cấu hình máy chủ trực tuyến). Tiến độ vẫn được lưu an toàn trên thiết bị này.',
                'info'
            );
        }
    };

    tabSignIn.addEventListener('click', () => {
        if (submitting) return;
        mode = 'signin';
        showFeedback('', 'info');
        syncModeUi();
        emailInput.focus();
    });

    tabSignUp.addEventListener('click', () => {
        if (submitting) return;
        mode = 'signup';
        showFeedback('', 'info');
        syncModeUi();
        nameInput.focus();
    });

    form.addEventListener('submit', (e: Event) => {
        e.preventDefault();
        if (submitting || !cloudReady) return;

        const cleanEmail = emailInput.value.trim().toLowerCase();
        const password = passInput.value;
        const cleanName = nameInput.value.trim();

        if (!EMAIL_RE.test(cleanEmail)) {
            showFeedback('Vui lòng nhập địa chỉ email hợp lệ.', 'error');
            emailInput.focus();
            return;
        }
        if (password.length < 6) {
            showFeedback('Mật khẩu cần tối thiểu 6 ký tự.', 'error');
            passInput.focus();
            return;
        }

        submitting = true;
        submitBtn.disabled = true;
        showFeedback('', 'info');
        syncModeUi();

        void (async () => {
            try {
                if (mode === 'signup') {
                    const result = await signUpLearner(cleanEmail, password, cleanName);
                    if (result.requiresEmailConfirmation || !result.session) {
                        submitting = false;
                        submitBtn.disabled = false;
                        syncModeUi();
                        showFeedback(
                            'Đăng ký thành công! Vui lòng mở hộp thư email để xác nhận tài khoản rồi quay lại đăng nhập.',
                            'success'
                        );
                        return;
                    }
                    if (cleanName) {
                        updateLocalLearnerDisplayName(cleanName);
                    }
                } else {
                    await signInLearner(cleanEmail, password);
                }

                await syncLearnerDataNow().catch(() => null);
                closeLearnerAuthModal();
                showToast(
                    mode === 'signup'
                        ? 'Đã tạo tài khoản và đồng bộ dữ liệu học tập!'
                        : 'Đã đăng nhập và đồng bộ tiến độ học tập!',
                    'success'
                );
                await options.onAuthenticated?.();
            } catch (err: unknown) {
                submitting = false;
                submitBtn.disabled = false;
                syncModeUi();
                const msg = err instanceof Error ? err.message : 'Không thể xác thực tài khoản lúc này.';
                showFeedback(msg, 'error');
            }
        })();
    });

    backdrop.addEventListener('click', (e: Event) => {
        if (e.target === backdrop && !submitting) {
            closeLearnerAuthModal();
        }
    });

    card.append(head, tabs, subtitle, form);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    activeBackdrop = backdrop;

    syncModeUi();
    openAccessibleModal(backdrop, {
        labelledById: 'learnerAuthModalTitle',
        initialFocus: mode === 'signup' ? nameInput : emailInput,
        onClose: () => {
            if (!submitting) closeLearnerAuthModal();
        }
    });
}
