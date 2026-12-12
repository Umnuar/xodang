import type { ContributionStatusOption } from '@/services/supabase.service';
import type { DashboardTabId } from './dashboard-types';

export const SHEET_LABELS: Record<string, string> = {
    Tu_Dien: 'Từ điển chính',
    Loi_P0_Can_Sua: 'Mục cần sửa gấp',
    Game: 'Câu hỏi trò chơi',
    Data_Tracnghiem: 'Trắc nghiệm',
    Data_Chat: 'Hỏi đáp nhanh',
    Tu_Don_VOV4_KWIC_Cho_Duyet: 'Từ mới báo VOV4',
    Contributions: 'Đóng góp cộng đồng'
};

export const FIELD_LABELS: Record<string, string> = {
    Tu_Xo_Dang: 'Từ Xơ Đăng sửa lại',
    Cau_Hoi: 'Câu hỏi tiếng Việt',
    Ghi_Chu_Doi_Chieu: 'Ghi chú kiểm duyệt',
    Nghia_Viet_Chot: 'Nghĩa tiếng Việt đã chọn',
    DakTo_Trang_Thai: 'Cách viết Kon Tum & Trạng thái',
    Chi_Tiet_Muc_Tu: 'Chi tiết mục từ đầy đủ',
    Giong_Doc: 'Giọng đọc phát âm',
    Them_Muc_Moi: 'Thêm mục mới',
    Xoa_Muc: 'Xóa mục',
    Cap_Nhat_Hoc_Lieu: 'Cập nhật học liệu'
};

export const FLAG_LABELS: Record<string, string> = {
    EMPTY_TARGET_XD: 'Trống nghĩa Xơ Đăng',
    UNACCENTED_VIETNAMESE_LEAK: 'Nghi lẫn chữ Việt / thiếu dấu',
    IDENTICAL_VI_XD_POSSIBLE_UNTRANSLATED: 'Chưa dịch (trùng tiếng Việt)',
    META_COMMENT_LEAK: 'Lẫn ghi chú biên tập',
    TRUNCATED_HEADWORD_UNRESTORED: 'Mục từ bị cắt dở',
    P0_THIEU_CAU_HOI_GOC: 'Thiếu câu hỏi tiếng Việt',
    P0_MAT_DAU_CAN_RA: 'Thiếu dấu thanh cần rà',
    P1_CAN_RA_TIEN_TO_KUE: 'Cần rà tiền tố Kuê̆',
    OK_DA_CHUAN_HOA_NFC: 'Đã đạt chuẩn'
};

export const PRIORITY_LABELS: Record<string, string> = {
    P1_RAT_PHO_BIEN: 'Rất hay gặp',
    P2_PHO_BIEN: 'Hay gặp',
    P3_BO_SUNG: 'Bổ sung'
};

export const ORIGIN_LABELS: Record<string, string> = {
    VOV4_MOI_HOAN_TOAN: 'Từ mới hoàn toàn',
    VOV4_BIEN_THE_CHINH_TA: 'Cách viết khác trên báo',
    CAU_SONG_NGU_MOI: 'Từ mới trong câu mẫu'
};

export const KWIC_DECISION_LABELS: Record<string, string> = {
    CHOT_THEM_TU_DIEN: 'Thêm thành từ mới vào Từ điển',
    BO_SUNG_BIEN_THE_VOV4: 'Gắn làm cách viết khác (biến thể)',
    GIU_NGUYEN_CHUA_CHOT: 'Để lại, cần trao đổi thêm',
    BO_QUA_TU_LOI: 'Bỏ qua (lỗi gõ hoặc tên riêng)'
};

export const TUDIEN_STATUS_LABELS: Record<string, string> = {
    DA_XAC_THUC_DA_NGUON: 'Đã kiểm chứng nhiều nguồn',
    CHUAN_NGUON_A: 'Chuẩn theo tài liệu gốc',
    CAN_GIAO_VIEN_DUYET: 'Cần kiểm duyệt',
    DA_KHOI_PHUC_TU_VXD2008: 'Khôi phục từ Từ điển 2008',
    DA_GIONG_CAU: 'Đã đối chiếu báo song ngữ',
    DA_GIONG_CAU_SONG_NGU: 'Đã đối chiếu câu song ngữ',
    DA_GIONG_BAO_SONG_NGU_VOV4: 'Đã đối chiếu báo VOV4'
};

export const TUDIEN_STATUS_SHORT_LABELS: Record<string, string> = {
    DA_XAC_THUC_DA_NGUON: 'Đã xác thực',
    CHUAN_NGUON_A: 'Chuẩn gốc',
    CAN_GIAO_VIEN_DUYET: 'Cần duyệt',
    DA_KHOI_PHUC_TU_VXD2008: 'Khôi phục 2008',
    DA_GIONG_CAU: 'Đối chiếu câu',
    DA_GIONG_CAU_SONG_NGU: 'Câu song ngữ',
    DA_GIONG_BAO_SONG_NGU_VOV4: 'Báo VOV4'
};

export const STANDARD_TOPICS: string[] = [
    'Giao tiếp',
    'Gia đình',
    'Đời sống',
    'Thiên nhiên',
    'Động vật',
    'Thực vật',
    'Ẩm thực',
    'Cơ thể người',
    'Số đếm',
    'Thời gian',
    'Trường học',
    'Sức khỏe',
    'Sản xuất',
    'Lễ hội & Văn hóa',
    'Báo VOV4'
];

export const ENTRY_KIND_SHORT_LABELS: Record<string, string> = {
    word: 'Từ',
    phrase: 'Cụm',
    sentence: 'Câu'
};

export const SOURCE_CODE_LABELS: Record<string, string> = {
    TUDIEN_APP: 'Bản App',
    TUDIEN_COPYSHEET1: 'Bảng phụ 1',
    TUDIEN_DATACU: 'Dữ liệu cũ',
    VXD2008: 'Từ điển 2008',
    CHINH_DIU_2017: 'Chinh & Dịu 2017',
    WIKTIONARY_SED: 'Wiktionary',
    VOV4: 'Báo VOV4',
    VOV4_PARALLEL: 'Báo song ngữ VOV4',
    SMITH_1976: 'Kenneth Smith 1976',
    SED1976_DIALECT: 'Kenneth Smith 1976',
    QD_748_2023: 'Quyết định 748',
    QD748_KONTUM_2023: 'Quyết định 748 (2023)',
    SENTENCE_INDUCTION: 'Suy từ câu song ngữ'
};

export const ENTRY_KIND_LABELS: Record<string, string> = {
    word: 'Từ đơn',
    phrase: 'Cụm từ',
    sentence: 'Câu'
};

export const CONTRIBUTION_STATUS_LABELS: Record<ContributionStatusOption | 'all', string> = {
    pending: 'Chờ duyệt',
    approved: 'Đã duyệt',
    rejected: 'Đã từ chối',
    all: 'Tất cả'
};

export const CONTRIBUTION_TYPE_LABELS: Record<'vocab' | 'voice', string> = {
    vocab: 'Đóng góp từ vựng',
    voice: 'Đóng góp giọng đọc'
};

export const DASHBOARD_NAV_ITEMS: Array<{
    id: DashboardTabId;
    label: string;
    icon: string;
}> = [
    { id: 'overview', label: 'Tổng quan', icon: 'bar-chart-2' },
    { id: 'contributions', label: 'Đóng góp cộng đồng', icon: 'inbox' },
    { id: 'dictionary', label: 'Kho từ điển', icon: 'book-open' },
    { id: 'content', label: 'Ôn tập & Nội dung', icon: 'sliders' },
    { id: 'learners', label: 'Học viên & Chứng chỉ', icon: 'users' }
];

export function formatFriendlySource(code: string): string {
    if (SOURCE_CODE_LABELS[code]) return SOURCE_CODE_LABELS[code];
    return /^[A-Z0-9_]+$/.test(code) ? 'Nguồn dữ liệu khác' : code;
}

export function formatFriendlyFlag(flag: string): string {
    return FLAG_LABELS[flag] || 'Cần kiểm tra';
}

export function formatFriendlyStatus(status: string): string {
    return TUDIEN_STATUS_LABELS[status] || 'Chờ kiểm duyệt';
}

export function formatShortStatus(status: string): string {
    return TUDIEN_STATUS_SHORT_LABELS[status] || 'Chờ duyệt';
}

export function getStatusPillTone(status: string): string {
    if (status === 'DA_XAC_THUC_DA_NGUON') return 'dash-pill dash-pill-primary';
    if (status === 'CAN_GIAO_VIEN_DUYET') return 'dash-pill dash-pill-warning';
    if (
        status === 'CHUAN_NGUON_A' ||
        status === 'DA_GIONG_CAU' ||
        status === 'DA_GIONG_CAU_SONG_NGU' ||
        status === 'DA_GIONG_BAO_SONG_NGU_VOV4'
    ) {
        return 'dash-pill dash-pill-tertiary';
    }
    return 'dash-pill';
}

export function formatFriendlyEntryKind(kind: string | undefined): string {
    return ENTRY_KIND_LABELS[kind || 'word'] || 'Từ đơn';
}

export function formatShortEntryKind(kind: string | undefined): string {
    return ENTRY_KIND_SHORT_LABELS[kind || 'word'] || 'Từ';
}
