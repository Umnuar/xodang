import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const TUDIEN_PATH = path.join(ROOT_DIR, 'public/data/dashboard/tudien.json');
const P0_QA_PATH = path.join(ROOT_DIR, 'public/data/dashboard/p0-qa.json');
const WORDS_PATH = path.join(ROOT_DIR, 'public/data/words.json');
const PHRASES_PATH = path.join(ROOT_DIR, 'public/data/phrases.json');
const QUIZ_OUT_PATH = path.join(ROOT_DIR, 'public/data/quiz.json');
const QUIZ_TOPICS_OUT_DIR = path.join(ROOT_DIR, 'public/data/quiz-topics');
const TOPICS_OUT_PATH = path.join(ROOT_DIR, 'public/data/topics.json');
const PRACTICE_CARDS_OUT_PATH = path.join(ROOT_DIR, 'public/data/practice-cards.json');
const MANIFEST_PATH = path.join(ROOT_DIR, 'public/data/dict-manifest.json');

const VERIFIED_STATUSES = new Set(['DA_XAC_THUC_DA_NGUON', 'CHUAN_NGUON_A']);
const SEED = 20261209;

function viWordRegex(terms) {
    const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
}

function exactWordSet(terms) {
    return new Set(terms.map((t) => t.normalize('NFC').toLowerCase()));
}

// 32 standardized study topics covering core daily life, culture, school, nature, and language structure
export const STUDY_TOPICS = [
    {
        slug: 'gia-dinh',
        name: 'Gia đình',
        description: 'Xưng hô thân tộc, cha mẹ, ông bà, anh chị em và quan hệ họ hàng.',
        sortOrder: 1
    },
    {
        slug: 'thoi-gian-thu-ngay',
        name: 'Thời gian & Thứ ngày',
        description: 'Các thứ trong tuần, buổi trong ngày, mùa, tháng năm và mốc thời gian.',
        sortOrder: 2
    },
    {
        slug: 'so-dem-luong-tu',
        name: 'Số đếm & Lượng từ',
        description: 'Số đếm cơ bản, đơn vị đo lường và từ chỉ số lượng.',
        sortOrder: 3
    },
    {
        slug: 'con-vat',
        name: 'Con vật',
        description: 'Gia súc, gia cầm, thú rừng, chim chóc, cá và côn trùng.',
        sortOrder: 4
    },
    {
        slug: 'cay-coi-nong-nghiep',
        name: 'Cây cối & Nông nghiệp',
        description: 'Cây rừng, hoa quả, cây lương thực và hoạt động nương rẫy.',
        sortOrder: 5
    },
    {
        slug: 'am-thuc-do-uong',
        name: 'Ẩm thực & Đồ uống',
        description: 'Món ăn truyền thống, thức uống, hương vị và chế biến.',
        sortOrder: 6
    },
    {
        slug: 'co-the-nguoi',
        name: 'Cơ thể người',
        description: 'Các bộ phận trên cơ thể và giác quan.',
        sortOrder: 7
    },
    {
        slug: 'giao-duc-truong-hoc',
        name: 'Giáo dục & Trường học',
        description: 'Thầy cô, học sinh, môn học, lớp học và hoạt động học tập.',
        sortOrder: 8
    },
    {
        slug: 'sinh-hoat-hang-ngay',
        name: 'Sinh hoạt hằng ngày',
        description: 'Ăn uống, ngủ nghỉ, tắm giặt và nếp sống thường nhật.',
        sortOrder: 9
    },
    {
        slug: 'do-dung-gia-dinh',
        name: 'Đồ dùng gia đình',
        description: 'Vật dụng trong nhà, đồ bếp và vật dụng cá nhân.',
        sortOrder: 10
    },
    {
        slug: 'dung-cu-lao-dong',
        name: 'Dụng cụ lao động',
        description: 'Nông cụ, công cụ sản xuất và đồ nghề thường dùng.',
        sortOrder: 11
    },
    {
        slug: 'phuong-tien-giao-thong',
        name: 'Phương tiện & Giao thông',
        description: 'Xe cộ, thuyền bè, đường sá và việc đi lại.',
        sortOrder: 12
    },
    {
        slug: 'mau-sac',
        name: 'Màu sắc',
        description: 'Màu cơ bản và sắc thái mô tả màu sắc phong phú.',
        sortOrder: 13
    },
    {
        slug: 'am-thanh-tu-tuong-thanh',
        name: 'Âm thanh & Từ tượng thanh',
        description: 'Tiếng động tự nhiên, tiếng kêu và từ mô phỏng âm thanh.',
        sortOrder: 14
    },
    {
        slug: 'thien-nhien-thoi-tiet',
        name: 'Thiên nhiên & Thời tiết',
        description: 'Mưa nắng, gió bão, sông suối, rừng núi và bầu trời.',
        sortOrder: 15
    },
    {
        slug: 'dia-ly-buon-lang',
        name: 'Địa lý & Buôn làng',
        description: 'Địa hình, địa danh, thôn làng và không gian cư trú.',
        sortOrder: 16
    },
    {
        slug: 'nha-cua-xay-dung',
        name: 'Nhà cửa & Xây dựng',
        description: 'Kiến trúc nhà sàn, vật liệu và hoạt động dựng nhà.',
        sortOrder: 17
    },
    {
        slug: 'quan-ao-trang-phuc',
        name: 'Quần áo & Trang phục',
        description: 'Áo quần, vải vóc, trang sức và việc ăn mặc.',
        sortOrder: 18
    },
    {
        slug: 'giao-tiep-chao-hoi',
        name: 'Giao tiếp & Chào hỏi',
        description: 'Lời chào, cảm ơn, xin lỗi, hỏi thăm và cách nói chuyện.',
        sortOrder: 19
    },
    {
        slug: 'cam-xuc-tam-trang',
        name: 'Cảm xúc & Tâm trạng',
        description: 'Vui buồn, yêu thương, lo lắng và trạng thái tình cảm.',
        sortOrder: 20
    },
    {
        slug: 'tinh-cach-pham-chat',
        name: 'Tính cách & Phẩm chất',
        description: 'Đức tính tốt đẹp, thái độ sống và phẩm chất con người.',
        sortOrder: 21
    },
    {
        slug: 'suc-khoe-y-te',
        name: 'Sức khỏe & Y tế',
        description: 'Bệnh tật, thuốc men, chăm sóc sức khỏe và khám chữa bệnh.',
        sortOrder: 22
    },
    {
        slug: 'van-hoa-le-hoi',
        name: 'Văn hóa & Lễ hội',
        description: 'Phong tục, cồng chiêng, lễ hội và đời sống tinh thần.',
        sortOrder: 23
    },
    {
        slug: 'nghe-nghiep-lao-dong',
        name: 'Nghề nghiệp & Lao động',
        description: 'Công việc, nghề nghiệp và hoạt động sản xuất.',
        sortOrder: 24
    },
    {
        slug: 'xa-hoi-cong-dong',
        name: 'Xã hội & Cộng đồng',
        description: 'Đời sống tập thể, đoàn kết và quan hệ cộng đồng.',
        sortOrder: 25
    },
    {
        slug: 'kinh-te-mua-ban',
        name: 'Kinh tế & Mua bán',
        description: 'Trao đổi hàng hóa, tiền bạc, chợ búa và thương mại.',
        sortOrder: 26
    },
    {
        slug: 'phap-luat-hanh-chinh',
        name: 'Pháp luật & Hành chính',
        description: 'Quy định, tổ chức hành chính và quản lý xã hội.',
        sortOrder: 27
    },
    {
        slug: 'vi-tri-phuong-huong',
        name: 'Vị trí & Phương hướng',
        description: 'Trên dưới, trong ngoài, trái phải và phương hướng.',
        sortOrder: 28
    },
    {
        slug: 'hanh-dong-co-ban',
        name: 'Hành động cơ bản',
        description: 'Các động từ thông dụng trong giao tiếp và đời sống.',
        sortOrder: 29
    },
    {
        slug: 'tinh-tu-trang-thai',
        name: 'Tính từ & Trạng thái',
        description: 'Kích thước, hình dáng, tính chất và mức độ sự vật.',
        sortOrder: 30
    },
    {
        slug: 'dai-tu-tu-noi',
        name: 'Đại từ & Từ nối',
        description: 'Đại từ nhân xưng, từ để hỏi, liên từ và trợ từ câu.',
        sortOrder: 31
    },
    {
        slug: 'tu-duy-nhan-thuc',
        name: 'Tư duy & Nhận thức',
        description: 'Suy nghĩ, ghi nhớ, hiểu biết, quyết định và kỹ năng.',
        sortOrder: 32
    }
];

const TOPIC_BY_NAME = new Map(STUDY_TOPICS.map((t) => [t.name, t]));

const LEGACY_QUIZ_CATEGORY_MAP = {
    'Thứ ngày': 'Thời gian & Thứ ngày',
    'Con vật': 'Con vật',
    'Số đếm': 'Số đếm & Lượng từ',
    'Gia đình': 'Gia đình',
    'Các bộ phận cơ thể': 'Cơ thể người',
    'Sinh hoạt hằng ngày': 'Sinh hoạt hằng ngày',
    'Đồ dùng': 'Đồ dùng gia đình',
    'Dụng cụ lao động': 'Dụng cụ lao động',
    'Giáo dục': 'Giáo dục & Trường học',
    'Cây cối': 'Cây cối & Nông nghiệp',
    'Phương tiện Giao thông': 'Phương tiện & Giao thông',
    'Màu sắc': 'Màu sắc',
    'Âm thanh': 'Âm thanh & Từ tượng thanh',
    'Ẩm thực': 'Ẩm thực & Đồ uống'
};

const RAW_TUDIEN_TOPIC_MAP = new Map([
    ['gia đình', 'Gia đình'],
    ['thời gian', 'Thời gian & Thứ ngày'],
    ['tần suất', 'Thời gian & Thứ ngày'],
    ['số đếm', 'Số đếm & Lượng từ'],
    ['số từ', 'Số đếm & Lượng từ'],
    ['số lượng', 'Số đếm & Lượng từ'],
    ['định lượng', 'Số đếm & Lượng từ'],
    ['số đếm & định lượng', 'Số đếm & Lượng từ'],
    ['đơn vị', 'Số đếm & Lượng từ'],
    ['động vật', 'Con vật'],
    ['thế giới động vật', 'Con vật'],
    ['loại chim', 'Con vật'],
    ['ong, côn trùng', 'Con vật'],
    ['thực vật', 'Cây cối & Nông nghiệp'],
    ['nông nghiệp', 'Cây cối & Nông nghiệp'],
    ['cây lương thực & rau củ (nông nghiệp)', 'Cây cối & Nông nghiệp'],
    ['lao động & sản xuất (nông nghiệp)', 'Cây cối & Nông nghiệp'],
    ['ẩm thực', 'Ẩm thực & Đồ uống'],
    ['ẩm thực & chế biến', 'Ẩm thực & Đồ uống'],
    ['cơ thể', 'Cơ thể người'],
    ['sinh lý', 'Cơ thể người'],
    ['giác quan', 'Cơ thể người'],
    ['thị giác', 'Cơ thể người'],
    ['cảm giác', 'Cơ thể người'],
    ['cảm giác, xúc giác', 'Cơ thể người'],
    ['tư thế, cử chỉ cơ thể', 'Cơ thể người'],
    ['giáo dục', 'Giáo dục & Trường học'],
    ['giáo dục & trường học', 'Giáo dục & Trường học'],
    ['học tập', 'Giáo dục & Trường học'],
    ['sinh hoạt', 'Sinh hoạt hằng ngày'],
    ['đời sống', 'Sinh hoạt hằng ngày'],
    ['vệ sinh', 'Sinh hoạt hằng ngày'],
    ['giải trí', 'Sinh hoạt hằng ngày'],
    ['vật dụng', 'Đồ dùng gia đình'],
    ['vật dụng & công nghệ', 'Đồ dùng gia đình'],
    ['công nghệ', 'Đồ dùng gia đình'],
    ['dụng cụ lao động', 'Dụng cụ lao động'],
    ['công cụ', 'Dụng cụ lao động'],
    ['giao thông', 'Phương tiện & Giao thông'],
    ['phương tiện đi lại', 'Phương tiện & Giao thông'],
    ['du lịch', 'Phương tiện & Giao thông'],
    ['màu sắc', 'Màu sắc'],
    ['tính từ & màu sắc', 'Màu sắc'],
    ['âm thanh', 'Âm thanh & Từ tượng thanh'],
    ['tự nhiên', 'Thiên nhiên & Thời tiết'],
    ['thời tiết', 'Thiên nhiên & Thời tiết'],
    ['địa lý', 'Địa lý & Buôn làng'],
    ['địa hình', 'Địa lý & Buôn làng'],
    ['xây dựng', 'Nhà cửa & Xây dựng'],
    ['vật liệu', 'Nhà cửa & Xây dựng'],
    ['trang phục', 'Quần áo & Trang phục'],
    ['giao tiếp', 'Giao tiếp & Chào hỏi'],
    ['các kiểu nói', 'Giao tiếp & Chào hỏi'],
    ['cảm thán', 'Giao tiếp & Chào hỏi'],
    ['cảm xúc', 'Cảm xúc & Tâm trạng'],
    ['tình yêu & cảm xúc', 'Cảm xúc & Tâm trạng'],
    ['tính cách', 'Tính cách & Phẩm chất'],
    ['đạo đức', 'Tính cách & Phẩm chất'],
    ['thái độ', 'Tính cách & Phẩm chất'],
    ['phẩm chất tiêu cực', 'Tính cách & Phẩm chất'],
    ['y tế', 'Sức khỏe & Y tế'],
    ['sức khỏe & y tế', 'Sức khỏe & Y tế'],
    ['văn hóa & tín ngưỡng', 'Văn hóa & Lễ hội'],
    ['tôn giáo', 'Văn hóa & Lễ hội'],
    ['nghề nghiệp', 'Nghề nghiệp & Lao động'],
    ['lao động & sản xuất', 'Nghề nghiệp & Lao động'],
    ['chức vụ', 'Nghề nghiệp & Lao động'],
    ['xã hội', 'Xã hội & Cộng đồng'],
    ['dân tộc & cộng đồng', 'Xã hội & Cộng đồng'],
    ['đối đãi xã hội', 'Xã hội & Cộng đồng'],
    ['cạnh tranh', 'Xã hội & Cộng đồng'],
    ['kinh tế', 'Kinh tế & Mua bán'],
    ['thương mại', 'Kinh tế & Mua bán'],
    ['pháp luật', 'Pháp luật & Hành chính'],
    ['chính trị', 'Pháp luật & Hành chính'],
    ['chính trị & đất nước', 'Pháp luật & Hành chính'],
    ['vị trí', 'Vị trí & Phương hướng'],
    ['phương hướng', 'Vị trí & Phương hướng'],
    ['phương hướng & vị trí', 'Vị trí & Phương hướng'],
    ['hành động', 'Hành động cơ bản'],
    ['động từ', 'Hành động cơ bản'],
    ['di chuyển', 'Hành động cơ bản'],
    ['chuyển động nhỏ', 'Hành động cơ bản'],
    ['mang, vác', 'Hành động cơ bản'],
    ['tấn công', 'Hành động cơ bản'],
    ['bạo lực', 'Hành động cơ bản'],
    ['tính từ', 'Tính từ & Trạng thái'],
    ['trạng thái', 'Tính từ & Trạng thái'],
    ['tính chất', 'Tính từ & Trạng thái'],
    ['kích thước', 'Tính từ & Trạng thái'],
    ['mức độ', 'Tính từ & Trạng thái'],
    ['cân đối', 'Tính từ & Trạng thái'],
    ['hư hỏng', 'Tính từ & Trạng thái'],
    ['đại từ', 'Đại từ & Từ nối'],
    ['hư từ', 'Đại từ & Từ nối'],
    ['hư từ & logic', 'Đại từ & Từ nối'],
    ['trợ từ', 'Đại từ & Từ nối'],
    ['liên từ', 'Đại từ & Từ nối'],
    ['tư duy', 'Tư duy & Nhận thức'],
    ['kỹ năng', 'Tư duy & Nhận thức']
]);

// Compound idioms classified first so ambiguous roots (da, đầu, chân, bè, nước, nhà...) never misclassify
const COMPOUND_OVERRIDE_RULES = [
    { topic: 'Màu sắc', re: viWordRegex(['da trời', 'xanh da trời', 'trong xanh', 'đỏ rực', 'đỏ lòm', 'đỏ hỏn', 'đỏ au', 'đỏ hoe', 'trắng tinh', 'trắng toát', 'trắng bệch', 'đen nhánh', 'đen sì', 'đen láy', 'vàng vọt', 'hồng hào']) },
    { topic: 'Xã hội & Cộng đồng', re: viWordRegex(['bè bạn', 'bạn bè', 'bà con', 'con người', 'nhân dân', 'đồng bào', 'cầm đầu', 'đứng đầu', 'lãnh đạo', 'hàng xóm', 'láng giềng']) },
    { topic: 'Tính cách & Phẩm chất', re: viWordRegex(['chân thật', 'chân thành', 'thành thật', 'anh hùng', 'tốt bụng', 'hiền lành', 'chăm chỉ', 'siêng năng', 'lười biếng', 'dũng cảm', 'can đảm', 'hiếu thảo', 'lễ phép', 'khiêm tốn', 'kiêu ngạo', 'thật thà', 'trung thực']) },
    { topic: 'Thời gian & Thứ ngày', re: viWordRegex(['bắt đầu', 'đầu tiên', 'ban đầu', 'cuối cùng', 'lần đầu', 'trước kia', 'sau đó', 'bây giờ', 'hôm nay', 'hôm qua', 'ngày mai', 'suốt đời']) },
    { topic: 'Pháp luật & Hành chính', re: viWordRegex(['nhà nước', 'chính quyền', 'chính phủ', 'công an', 'cảnh sát', 'quân đội', 'bộ đội', 'bầu cử', 'an ninh', 'pháp luật']) },
    { topic: 'Sức khỏe & Y tế', re: viWordRegex(['bệnh viện', 'trạm xá', 'bác sĩ', 'y tá', 'khám bệnh', 'chữa bệnh', 'đau đầu', 'đau bụng', 'đau răng', 'sức khỏe']) },
    { topic: 'Thiên nhiên & Thời tiết', re: viWordRegex(['mặt trời', 'mặt trăng', 'ngôi sao', 'bầu trời', 'ánh nắng', 'cơn mưa', 'nước lũ', 'nước suối', 'nước sông', 'bờ sông']) },
    { topic: 'Ẩm thực & Đồ uống', re: viWordRegex(['nước ngọt', 'nước chanh', 'nước trái cây', 'nước uống', 'nước sôi', 'nước mắm', 'cá kho', 'bánh chưng', 'bánh tét', 'bánh mì', 'bánh cuốn', 'bữa sáng', 'bữa trưa', 'bữa tối', 'rượu cần']) },
    { topic: 'Cơ thể người', re: viWordRegex(['nước mắt', 'nước bọt', 'bàn tay', 'ngón tay', 'móng tay', 'cánh tay', 'khuỷu tay', 'bàn chân', 'ngón chân', 'đầu gối', 'gót chân', 'lông mày', 'lông mi', 'dạ dày', 'mồ hôi', 'hơi thở']) },
    { topic: 'Phương tiện & Giao thông', re: viWordRegex(['xe đạp', 'xe máy', 'xe hơi', 'xe tải', 'xe buýt', 'xe bò', 'xe lửa', 'tàu hỏa', 'tàu thủy', 'tàu biển', 'thuyền buồm', 'máy bay', 'sân bay', 'nhà ga', 'bến xe', 'bến tàu', 'vỉa hè', 'lòng đường', 'trạm xăng', 'con đường', 'đường mòn', 'cây cầu']) },
    { topic: 'Tính từ & Trạng thái', re: viWordRegex(['bé bỏng', 'xa hoa', 'giàu sang', 'nghèo nàn', 'nhỏ bé', 'to lớn']) }
];

// Single-word exact matches for words that frequently appear inside unrelated compounds
const EXACT_HEADWORD_TOPIC_MAP = [
    { topic: 'Cơ thể người', set: exactWordSet(['đầu', 'da', 'tay', 'chân', 'mặt', 'mắt', 'mũi', 'tai', 'miệng', 'mồm', 'môi', 'răng', 'lưỡi', 'tóc', 'trán', 'má', 'cằm', 'râu', 'cổ', 'họng', 'vai', 'lưng', 'ngực', 'vú', 'bụng', 'rốn', 'eo', 'hông', 'mông', 'đùi', 'xương', 'máu', 'tim', 'gan', 'phổi', 'ruột', 'não', 'cái đầu', 'cái tay', 'cái chân', 'cái lưng', 'cái bụng', 'cái miệng']) },
    { topic: 'Gia đình', set: exactWordSet(['cha', 'bố', 'mẹ', 'má', 'ông', 'bà', 'anh', 'chị', 'em', 'con', 'cháu', 'chắt', 'cậu', 'mợ', 'chú', 'thím', 'bác', 'dì', 'dượng', 'vợ', 'chồng']) },
    { topic: 'Phương tiện & Giao thông', set: exactWordSet(['xe', 'thuyền', 'đò', 'xuồng', 'bè', 'cầu', 'đường']) },
    { topic: 'Nhà cửa & Xây dựng', set: exactWordSet(['nhà', 'cửa', 'sân', 'cổng', 'tường', 'vách', 'mái', 'cột', 'gác', 'phòng', 'giếng', 'chuồng', 'gạch']) },
    { topic: 'Thiên nhiên & Thời tiết', set: exactWordSet(['trời', 'mây', 'mưa', 'nắng', 'gió', 'bão', 'sấm', 'chớp', 'sét', 'sương', 'lũ', 'lụt', 'lửa', 'khói', 'tro', 'than', 'nước', 'sông', 'suối', 'thác', 'ao', 'hồ', 'biển', 'đất', 'đá', 'cát', 'bùn', 'sỏi', 'bụi', 'sao']) },
    { topic: 'Con vật', set: exactWordSet(['trâu', 'bò', 'gà', 'vịt', 'chó', 'mèo', 'lợn', 'heo', 'dê', 'ngựa', 'voi', 'hổ', 'cọp', 'báo', 'gấu', 'khỉ', 'vượn', 'nai', 'hươu', 'hoẵng', 'thỏ', 'chuột', 'sóc', 'nhím', 'chồn', 'cáo', 'sói', 'rắn', 'trăn', 'rùa', 'ếch', 'nhái', 'cóc', 'cá', 'tôm', 'cua', 'ốc', 'lươn', 'chim', 'cú', 'quạ', 'ong', 'kiến', 'muỗi', 'ruồi', 'bướm', 'dế', 'nhện', 'giun', 'đỉa', 'vắt', 'rết', 'bọ', 'trứng', 'sừng', 'đuôi']) }
];

// Unicode-boundary-safe Vietnamese lexical classifier (matched strictly against headword entry.v)
const SEMANTIC_KEYWORD_RULES = [
    {
        topic: 'Gia đình',
        re: viWordRegex([
            'ba mẹ', 'bố mẹ', 'ông nội', 'ông ngoại', 'bà nội', 'bà ngoại', 'ông bà',
            'anh trai', 'anh rể', 'anh em', 'chị gái', 'chị dâu', 'em trai', 'em gái',
            'con trai', 'con gái', 'con dâu', 'con rể', 'con cái', 'vợ chồng',
            'gia đình', 'họ hàng', 'tổ tiên', 'mồ côi', 'cưới', 'hôn nhân', 'sinh con', 'mang thai', 'nhà nội', 'nhà ngoại'
        ])
    },
    {
        topic: 'Thời gian & Thứ ngày',
        re: viWordRegex([
            'thứ hai', 'thứ ba', 'thứ tư', 'thứ năm', 'thứ sáu', 'thứ bảy', 'chủ nhật',
            'ngày kia', 'tuần', 'tháng', 'năm ngoái', 'năm nay', 'sang năm', 'mùa xuân', 'mùa hạ',
            'mùa thu', 'mùa đông', 'mùa mưa', 'mùa khô', 'buổi sáng', 'buổi trưa', 'buổi chiều',
            'buổi tối', 'ban đêm', 'ban ngày', 'bình minh', 'hoàng hôn', 'nửa đêm', 'sáng sớm',
            'lúc nãy', 'ban nãy', 'khi xưa', 'ngày xưa', 'tương lai', 'quá khứ', 'thời gian',
            'phút', 'giây', 'thường xuyên', 'thỉnh thoảng', 'luôn luôn', 'đôi khi', 'mãi mãi'
        ])
    },
    {
        topic: 'Số đếm & Lượng từ',
        re: viWordRegex([
            'số một', 'số hai', 'số ba', 'số bốn', 'số năm', 'số sáu', 'số bảy', 'số tám',
            'số chín', 'số mười', 'mười một', 'mười hai', 'hai mươi', 'ba mươi', 'bốn mươi',
            'năm mươi', 'sáu mươi', 'bảy mươi', 'tám mươi', 'chín mươi', 'một trăm', 'một nghìn',
            'một ngàn', 'một triệu', 'trăm', 'nghìn', 'ngàn', 'chục', 'một nửa', 'phần trăm',
            'tất cả', 'bao nhiêu', 'mét', 'lít', 'gang tay', 'sải', 'thước'
        ])
    },
    {
        topic: 'Con vật',
        re: viWordRegex([
            'con trâu', 'con bò', 'con gà', 'con vịt', 'con chó', 'con mèo', 'con lợn', 'con heo',
            'con dê', 'con ngựa', 'con voi', 'con hổ', 'con cọp', 'con báo', 'con gấu', 'con khỉ',
            'con vượn', 'con nai', 'con hươu', 'con hoẵng', 'con thỏ', 'con chuột', 'con sóc',
            'con nhím', 'con chồn', 'con cáo', 'con sói', 'con rắn', 'con trăn', 'con rùa', 'con ếch',
            'con nhái', 'con cóc', 'con cá', 'con tôm', 'con cua', 'con ốc', 'con lươn', 'con chim',
            'diều hâu', 'đại bàng', 'bồ câu', 'chim sẻ', 'chuồn chuồn', 'châu chấu', 'tổ ong', 'thú rừng', 'gia súc', 'gia cầm'
        ])
    },
    {
        topic: 'Cây cối & Nông nghiệp',
        re: viWordRegex([
            'cây', 'lá cây', 'cành cây', 'rễ cây', 'thân cây', 'vỏ cây', 'hoa quả', 'hạt giống',
            'cỏ', 'rơm', 'lúa', 'gạo', 'ngô', 'bắp', 'sắn', 'khoai', 'đậu', 'lạc', 'rau',
            'bí', 'bầu', 'mướp', 'dưa', 'ớt', 'gừng', 'nghệ', 'tỏi', 'hành', 'sả', 'chuối', 'dừa',
            'xoài', 'cam', 'chanh', 'bưởi', 'ổi', 'mít', 'dứa', 'cà phê', 'cao su', 'tre', 'nứa',
            'trúc', 'giang', 'gỗ', 'củi', 'nương', 'rẫy', 'ruộng', 'cày', 'bừa', 'gieo', 'trồng',
            'gặt', 'phát rẫy', 'đốt rẫy', 'tưới', 'thu hoạch', 'mùa màng', 'vườn', 'măng'
        ])
    },
    {
        topic: 'Ẩm thực & Đồ uống',
        re: viWordRegex([
            'cơm', 'xôi', 'cháo', 'phở', 'bún', 'bánh', 'canh', 'súp', 'thịt', 'nướng', 'luộc',
            'xào', 'chiên', 'rán', 'hầm', 'hấp', 'nấu ăn', 'muối', 'mắm', 'giấm', 'dầu ăn', 'gia vị',
            'trà', 'chè', 'rượu', 'bia', 'sữa', 'mật ong', 'ngon', 'ngọt', 'mặn', 'chua', 'cay',
            'đắng', 'chát', 'thiu', 'đói bụng', 'no bụng', 'khát nước', 'cỗ', 'tiệc', 'chả', 'giò', 'dồi'
        ])
    },
    {
        topic: 'Giáo dục & Trường học',
        re: viWordRegex([
            'trường học', 'lớp học', 'học sinh', 'sinh viên', 'thầy giáo', 'cô giáo', 'giáo viên',
            'hiệu trưởng', 'bài học', 'bài tập', 'bài giảng', 'sách', 'vở', 'giấy', 'bút', 'thước kẻ',
            'bảng đen', 'phấn', 'thư viện', 'phòng học', 'sân trường', 'kiểm tra', 'thi cử', 'điểm số',
            'kiến thức', 'môn học', 'lịch sử', 'sinh học', 'hóa học', 'vật lý', 'thể dục', 'đọc sách',
            'viết chữ', 'chữ viết', 'khai giảng', 'tốt nghiệp', 'giáo dục', 'học tập', 'ôn tập', 'học bài'
        ])
    },
    {
        topic: 'Quần áo & Trang phục',
        re: viWordRegex([
            'quần áo', 'quần', 'áo', 'váy', 'khố', 'khăn', 'mũ', 'nón', 'giày', 'dép', 'tất', 'vớ',
            'thắt lưng', 'cúc áo', 'túi áo', 'vải', 'thổ cẩm', 'kim khâu', 'dệt', 'may mặc',
            'nhẫn', 'vòng tay', 'vòng cổ', 'hoa tai', 'khuyên tai', 'cườm', 'trang phục'
        ])
    },
    {
        topic: 'Nhà cửa & Xây dựng',
        re: viWordRegex([
            'nhà sàn', 'nhà rông', 'nhà bếp', 'mái nhà', 'cột nhà', 'kèo', 'cửa sổ', 'cửa chính',
            'hàng rào', 'cầu thang', 'sàn nhà', 'kho lúa', 'xây dựng', 'dựng nhà', 'sửa nhà',
            'đóng đinh', 'cưa gỗ', 'xi măng', 'ngói', 'gian nhà'
        ])
    },
    {
        topic: 'Đồ dùng gia đình',
        re: viWordRegex([
            'cái bàn', 'cái ghế', 'giường', 'tủ lạnh', 'tủ quần áo', 'chăn', 'mền', 'chiếu', 'gối',
            'nồi', 'xoong', 'chảo', 'bát', 'chén', 'đĩa', 'đũa', 'thìa', 'muỗng', 'cốc', 'ly',
            'ấm trà', 'phích', 'chai', 'chum', 'vại', 'ghè', 'gùi', 'thúng', 'mủng', 'rổ', 'nia',
            'sàng', 'nong', 'chổi', 'xô', 'chậu', 'gáo', 'khăn mặt', 'bàn chải', 'lược', 'gương',
            'đèn', 'quạt', 'đồng hồ', 'tivi', 'điện thoại', 'máy tính', 'bếp', 'diêm', 'bật lửa', 'ba lô', 'túi xách'
        ])
    },
    {
        topic: 'Dụng cụ lao động',
        re: viWordRegex([
            'con dao', 'dao', 'rựa', 'rìu', 'búa', 'cuốc', 'xẻng', 'xà beng', 'liềm', 'kéo', 'cưa',
            'đục', 'bào', 'dũa', 'kìm', 'cần câu', 'lưới', 'nơm', 'cung', 'nỏ', 'mũi tên', 'giáo',
            'mác', 'bẫy', 'cối giã', 'chày', 'đòn gánh', 'dây thừng', 'đinh', 'máy cày', 'máy bơm', 'dụng cụ'
        ])
    },
    {
        topic: 'Màu sắc',
        re: viWordRegex([
            'màu', 'màu đỏ', 'màu xanh', 'màu vàng', 'màu trắng', 'màu đen', 'màu tím', 'màu nâu',
            'màu hồng', 'màu xám', 'sặc sỡ', 'óng ánh', 'đốm', 'xanh mướt', 'xanh xao'
        ])
    },
    {
        topic: 'Âm thanh & Từ tượng thanh',
        re: viWordRegex([
            'âm thanh', 'ồn ào', 'ầm ĩ', 'im lặng', 'yên tĩnh', 'vang dội', 'gáy', 'sủa', 'hót',
            'rống', 'gầm', 'hú', 'rít', 'ào ào', 'rì rào', 'róc rách', 'lách cách', 'leng keng',
            'lộp bộp', 'xì xào', 'líu lo', 'vo ve', 'khàn', 'la hét', 'rên la', 'thì thầm', 'vỗ tay'
        ])
    },
    {
        topic: 'Địa lý & Buôn làng',
        re: viWordRegex([
            'buôn làng', 'bản làng', 'thôn làng', 'làng', 'buôn', 'thôn', 'xã', 'huyện', 'tỉnh',
            'thành phố', 'thị trấn', 'đất nước', 'quê hương', 'miền núi', 'đồng bằng', 'rừng núi',
            'rừng', 'núi', 'đồi', 'đèo', 'dốc', 'thung lũng', 'hang động', 'cánh đồng', 'biên giới', 'bản đồ', 'địa phương'
        ])
    },
    {
        topic: 'Sức khỏe & Y tế',
        re: viWordRegex([
            'bệnh tật', 'bệnh', 'ốm đau', 'sốt', 'ho', 'cảm cúm', 'sổ mũi', 'chóng mặt', 'buồn nôn',
            'tiêu chảy', 'ngứa', 'sưng', 'vết thương', 'bỏng', 'gãy xương', 'chảy máu', 'mù', 'điếc',
            'câm', 'què', 'khỏe mạnh', 'mạnh khỏe', 'mệt mỏi', 'ngất', 'thuốc', 'tiêm', 'khỏi bệnh'
        ])
    },
    {
        topic: 'Văn hóa & Lễ hội',
        re: viWordRegex([
            'lễ hội', 'cồng', 'chiêng', 'trống', 'đàn', 'sáo', 'hát', 'múa', 'xoang', 'kể chuyện',
            'sử thi', 'phong tục', 'tập quán', 'tín ngưỡng', 'giàng', 'cúng', 'tế', 'đâm trâu',
            'mừng lúa mới', 'bỏ mả', 'lễ cưới', 'đám ma', 'di sản', 'truyền thống', 'văn hóa', 'văn nghệ'
        ])
    },
    {
        topic: 'Kinh tế & Mua bán',
        re: viWordRegex([
            'mua bán', 'mua', 'bán', 'trả tiền', 'tiền bạc', 'tiền', 'bạc', 'giá cả', 'đắt', 'rẻ',
            'nợ', 'vay', 'trả nợ', 'giàu', 'nghèo', 'của cải', 'tài sản', 'chợ', 'cửa hàng',
            'hàng hóa', 'kinh tế', 'thương mại', 'tiết kiệm', 'chi tiêu', 'thu nhập', 'buôn bán'
        ])
    },
    {
        topic: 'Pháp luật & Hành chính',
        re: viWordRegex([
            'quy định', 'chính sách', 'đảng', 'ủy ban', 'tòa án', 'tội phạm', 'phạt', 'bắt giam',
            'quyền lợi', 'nghĩa vụ', 'hòa bình', 'chiến tranh', 'trật tự', 'giấy tờ', 'hành chính', 'luật'
        ])
    },
    {
        topic: 'Nghề nghiệp & Lao động',
        re: viWordRegex([
            'nghề nghiệp', 'nghề', 'công việc', 'lao động', 'làm việc', 'nông dân', 'công nhân',
            'thợ rèn', 'thợ mộc', 'thợ săn', 'cán bộ', 'trưởng thôn', 'già làng', 'chủ tịch',
            'kỹ sư', 'chăn nuôi', 'đánh cá', 'săn bắn', 'hái lượm', 'làm thuê', 'sản xuất'
        ])
    },
    {
        topic: 'Giao tiếp & Chào hỏi',
        re: viWordRegex([
            'chào hỏi', 'chào', 'tạm biệt', 'cảm ơn', 'xin lỗi', 'làm ơn', 'đồng ý', 'từ chối',
            'hỏi thăm', 'trả lời', 'nói chuyện', 'trò chuyện', 'nhắn', 'mời', 'chúc', 'khen',
            'chê', 'mắng', 'cãi', 'hứa', 'thề', 'nói dối', 'nói thật', 'bàn bạc', 'thảo luận', 'giải thích', 'đối thoại'
        ])
    },
    {
        topic: 'Cảm xúc & Tâm trạng',
        re: viWordRegex([
            'vui vẻ', 'vui mừng', 'hạnh phúc', 'hân hoan', 'phấn khởi', 'buồn bã', 'buồn', 'khóc',
            'cười', 'giận', 'tức giận', 'ghét', 'yêu thương', 'yêu', 'thương', 'sợ hãi', 'hoảng sợ',
            'lo lắng', 'bồn chồn', 'ngạc nhiên', 'bất ngờ', 'xấu hổ', 'ngại', 'tiếc', 'chán nản',
            'hy vọng', 'thất vọng', 'ghen', 'tự hào', 'yên tâm', 'hồi hộp'
        ])
    },
    {
        topic: 'Tính cách & Phẩm chất',
        re: viWordRegex([
            'nhân hậu', 'gian dối', 'nhút nhát', 'hèn nhát', 'kiên nhẫn', 'nóng tính', 'ác độc',
            'ích kỷ', 'hào phóng', 'keo kiệt', 'khôn ngoan', 'thông minh', 'ngốc', 'cẩn thận',
            'cẩu thả', 'ngoan ngoãn', 'biết ơn', 'giỏi'
        ])
    },
    {
        topic: 'Xã hội & Cộng đồng',
        re: viWordRegex([
            'cộng đồng', 'xã hội', 'dân tộc', 'tập thể', 'khách', 'chủ nhà', 'người lạ', 'người quen',
            'giúp đỡ', 'chia sẻ', 'nhường nhịn', 'hợp tác', 'đoàn kết', 'họp mặt', 'thăm hỏi',
            'bảo vệ', 'chăm sóc', 'nuôi dưỡng'
        ])
    },
    {
        topic: 'Vị trí & Phương hướng',
        re: viWordRegex([
            'phía trên', 'phía dưới', 'bên trong', 'bên ngoài', 'phía trước', 'phía sau', 'bên trái',
            'bên phải', 'ở giữa', 'bên cạnh', 'phương đông', 'phương tây', 'phương nam', 'phương bắc',
            'đỉnh', 'đáy', 'xung quanh', 'đối diện', 'khắp nơi', 'phương hướng', 'vị trí', 'nơi', 'gần', 'xa'
        ])
    },
    {
        topic: 'Sinh hoạt hằng ngày',
        re: viWordRegex([
            'ăn cơm', 'uống nước', 'đi ngủ', 'thức dậy', 'tắm rửa', 'đánh răng', 'chải đầu',
            'quét nhà', 'dọn dẹp', 'giặt giũ', 'nghỉ ngơi', 'sinh hoạt', 'ăn', 'uống', 'ngủ', 'tắm', 'ngồi', 'đứng', 'nằm'
        ])
    },
    {
        topic: 'Tư duy & Nhận thức',
        re: viWordRegex([
            'suy nghĩ', 'nghĩ', 'hiểu biết', 'hiểu', 'ghi nhớ', 'quên', 'tin tưởng', 'nghi ngờ',
            'đoán', 'tính toán', 'so sánh', 'chọn lựa', 'quyết định', 'phân biệt', 'nhận ra',
            'tưởng tượng', 'kinh nghiệm', 'ý kiến', 'lý do', 'mục đích', 'kế hoạch', 'chú ý',
            'tập trung', 'nhầm lẫn', 'rõ ràng', 'quen biết', 'biết'
        ])
    },
    {
        topic: 'Đại từ & Từ nối',
        re: viWordRegex([
            'tôi', 'chúng tôi', 'chúng ta', 'các bạn', 'anh ấy', 'chị ấy', 'chúng nó', 'ai',
            'cái gì', 'tại sao', 'như thế nào', 'nhưng', 'hoặc', 'nếu', 'tuy', 'không', 'chẳng',
            'đừng', 'hãy', 'rất', 'quá', 'lắm', 'cũng', 'vẫn', 'đều', 'ấy', 'này'
        ])
    }
];

const ACTION_FALLBACK_RE = viWordRegex([
    'làm', 'đi', 'chạy', 'nhảy', 'bay', 'bò', 'trèo', 'kéo', 'đẩy', 'ném', 'đập', 'cắt', 'chặt',
    'bẻ', 'mở', 'đóng', 'đặt', 'để', 'lấy', 'cầm', 'nắm', 'giữ', 'vứt', 'đổ', 'trộn', 'bôi', 'xoa',
    'bóp', 'cạo', 'đào', 'lấp', 'phá', 'sửa', 'tìm', 'kiếm', 'xem', 'nhìn', 'nghe', 'ngửi', 'nếm',
    'sờ', 'chạm', 'đợi', 'chờ', 'theo', 'đuổi', 'tránh', 'trốn', 'gặp', 'chia', 'tách', 'ghép',
    'buộc', 'trói', 'gỡ', 'gửi', 'mang', 'vác', 'cõng', 'bế', 'đưa', 'nhận', 'trả', 'mượn',
    'đánh', 'bắn', 'đâm', 'chém', 'bắt', 'thả', 'rửa', 'lau', 'quét', 'nhổ', 'hái'
]);

const ADJ_FALLBACK_RE = viWordRegex([
    'to', 'nhỏ', 'lớn', 'bé', 'cao', 'thấp', 'dài', 'ngắn', 'rộng', 'hẹp', 'dày', 'mỏng', 'nặng',
    'nhẹ', 'nhanh', 'chậm', 'mạnh', 'yếu', 'cứng', 'mềm', 'sắc', 'cùn', 'trơn', 'nhẵn', 'nhám',
    'sạch', 'bẩn', 'mới', 'cũ', 'già', 'trẻ', 'khô', 'ướt', 'nóng', 'lạnh', 'ấm', 'mát', 'sáng',
    'tối', 'đầy', 'vơi', 'rỗng', 'chặt', 'lỏng', 'cong', 'tròn', 'vuông', 'nhọn', 'nghiêng',
    'dốc', 'sâu', 'nông', 'cạn', 'đẹp', 'xấu', 'tốt', 'dở', 'dễ', 'khó', 'tràn đầy', 'chậm chạp'
]);

function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function cleanText(raw) {
    return String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

function normalizeCaronToBreve(raw) {
    return cleanText(raw)
        .replace(/ǎ/g, 'ă')
        .replace(/Ǎ/g, 'Ă')
        .replace(/ě/g, 'ĕ')
        .replace(/Ě/g, 'Ĕ')
        .replace(/ǐ/g, 'ĭ')
        .replace(/Ǐ/g, 'Ĭ')
        .replace(/ǒ/g, 'ŏ')
        .replace(/Ǒ/g, 'Ŏ')
        .replace(/ǔ/g, 'ŭ')
        .replace(/Ǔ/g, 'Ŭ')
        .normalize('NFC');
}

function exactKey(raw) {
    return normalizeCaronToBreve(raw)
        .replace(/\([^)]*\)/g, ' ')
        .replace(/[“”"'`.,;:!?()[\]{}]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function foldKey(raw) {
    return exactKey(raw)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .replace(/[-'’]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function splitGlossVariants(raw) {
    const clean = normalizeCaronToBreve(raw).replace(/\([^)]*\)/g, ' ');
    return clean
        .split(/\s*(?:\/|;|,|\bhoặc\b)\s*/i)
        .map((s) => s.trim())
        .filter(Boolean);
}

function stripOptionalPrefixForCompare(viet) {
    return exactKey(viet).replace(/^(con|cái|cây|món|màu|số|tiếng|người|hành động)\s+/i, '').trim();
}

function wordCount(text) {
    return cleanText(text).split(/\s+/).filter(Boolean).length;
}

function capitalizeFirst(str) {
    const s = cleanText(str);
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function matchLeadingCase(text, reference) {
    const s = cleanText(text);
    const ref = cleanText(reference);
    if (!s || !ref) return s;
    const refFirst = ref.charAt(0);
    const isRefUpper = refFirst === refFirst.toUpperCase() && refFirst !== refFirst.toLowerCase();
    return isRefUpper
        ? s.charAt(0).toUpperCase() + s.slice(1)
        : s.charAt(0).toLowerCase() + s.slice(1);
}

function classifyTopic(entry) {
    const rawTopic = cleanText(entry.t).toLowerCase();
    if (rawTopic && RAW_TUDIEN_TOPIC_MAP.has(rawTopic)) {
        return RAW_TUDIEN_TOPIC_MAP.get(rawTopic);
    }

    const headword = cleanText(entry.v);
    const headLower = headword.toLowerCase();

    for (const rule of COMPOUND_OVERRIDE_RULES) {
        if (rule.re.test(headword)) {
            return rule.topic;
        }
    }

    for (const group of EXACT_HEADWORD_TOPIC_MAP) {
        if (group.set.has(headLower)) {
            return group.topic;
        }
    }

    for (const rule of SEMANTIC_KEYWORD_RULES) {
        if (rule.re.test(headword)) {
            return rule.topic;
        }
    }

    if (ACTION_FALLBACK_RE.test(headword)) {
        return 'Hành động cơ bản';
    }
    if (ADJ_FALLBACK_RE.test(headword)) {
        return 'Tính từ & Trạng thái';
    }
    return null;
}

function buildEquivalenceGraph(tuDienRows, staticWords, staticPhrases) {
    const vietExactToEthnics = new Map();
    const vietFoldToEthnics = new Map();
    const ethnicExactToViets = new Map();
    const ethnicFoldToViets = new Map();

    const addEdge = (vRaw, xRaw) => {
        const vVariants = [cleanText(vRaw), ...splitGlossVariants(vRaw)];
        const xVariants = [cleanText(xRaw), ...splitGlossVariants(xRaw)];
        for (const v of vVariants) {
            const ve = exactKey(v);
            const vf = foldKey(v);
            const vs = stripOptionalPrefixForCompare(v);
            if (!ve) continue;
            for (const x of xVariants) {
                const xe = exactKey(x);
                const xf = foldKey(x);
                if (!xe) continue;

                for (const vk of [ve, vs]) {
                    if (!vk) continue;
                    if (!vietExactToEthnics.has(vk)) vietExactToEthnics.set(vk, new Set());
                    vietExactToEthnics.get(vk).add(xe);
                    vietExactToEthnics.get(vk).add(xf);
                }
                if (vf) {
                    if (!vietFoldToEthnics.has(vf)) vietFoldToEthnics.set(vf, new Set());
                    vietFoldToEthnics.get(vf).add(xe);
                    vietFoldToEthnics.get(vf).add(xf);
                }
                if (!ethnicExactToViets.has(xe)) ethnicExactToViets.set(xe, new Set());
                ethnicExactToViets.get(xe).add(ve);
                ethnicExactToViets.get(xe).add(vf);
                if (vs) ethnicExactToViets.get(xe).add(vs);

                if (xf) {
                    if (!ethnicFoldToViets.has(xf)) ethnicFoldToViets.set(xf, new Set());
                    ethnicFoldToViets.get(xf).add(ve);
                    ethnicFoldToViets.get(xf).add(vf);
                    if (vs) ethnicFoldToViets.get(xf).add(vs);
                }
            }
        }
    };

    for (const r of tuDienRows) {
        if (!r || !r.v || !r.x) continue;
        addEdge(r.v, r.x);
        if (r.d) addEdge(r.v, r.d);
        if (r.b) addEdge(r.v, r.b);
    }
    for (const row of [...staticWords, ...staticPhrases]) {
        if (Array.isArray(row) && row[0] && row[1]) {
            addEdge(row[0], row[1]);
        }
    }

    function getForbiddenEthnicKeys(vietText, correctEthnic) {
        const forbidden = new Set();
        const cExact = exactKey(correctEthnic);
        const cFold = foldKey(correctEthnic);
        if (cExact) forbidden.add(cExact);
        if (cFold) forbidden.add(cFold);

        for (const variant of [vietText, ...splitGlossVariants(vietText)]) {
            const ve = exactKey(variant);
            const vf = foldKey(variant);
            const vs = stripOptionalPrefixForCompare(variant);
            for (const set of [vietExactToEthnics.get(ve), vietExactToEthnics.get(vs), vietFoldToEthnics.get(vf)]) {
                if (set) for (const k of set) forbidden.add(k);
            }
        }
        for (const set of [ethnicExactToViets.get(cExact), ethnicFoldToViets.get(cFold)]) {
            if (!set) continue;
            for (const vKey of set) {
                const back = vietExactToEthnics.get(vKey) || vietFoldToEthnics.get(vKey);
                if (back) for (const xKey of back) forbidden.add(xKey);
            }
        }
        return forbidden;
    }

    function getForbiddenVietKeys(ethnicText, correctViet) {
        const forbidden = new Set();
        const cExact = exactKey(correctViet);
        const cFold = foldKey(correctViet);
        const cStrip = stripOptionalPrefixForCompare(correctViet);
        if (cExact) forbidden.add(cExact);
        if (cFold) forbidden.add(cFold);
        if (cStrip) forbidden.add(cStrip);

        for (const variant of [ethnicText, ...splitGlossVariants(ethnicText)]) {
            const xe = exactKey(variant);
            const xf = foldKey(variant);
            for (const set of [ethnicExactToViets.get(xe), ethnicFoldToViets.get(xf)]) {
                if (set) for (const k of set) forbidden.add(k);
            }
        }
        for (const set of [vietExactToEthnics.get(cExact), vietExactToEthnics.get(cStrip), vietFoldToEthnics.get(cFold)]) {
            if (!set) continue;
            for (const xKey of set) {
                const back = ethnicExactToViets.get(xKey) || ethnicFoldToViets.get(xKey);
                if (back) for (const vKey of back) forbidden.add(vKey);
            }
        }
        return forbidden;
    }

    return {
        vietExactToEthnics,
        vietFoldToEthnics,
        ethnicExactToViets,
        ethnicFoldToViets,
        getForbiddenEthnicKeys,
        getForbiddenVietKeys
    };
}

function isNearSubstringConflict(a, b) {
    const ka = exactKey(a);
    const kb = exactKey(b);
    if (!ka || !kb || ka === kb) return true;
    const sa = stripOptionalPrefixForCompare(a);
    const sb = stripOptionalPrefixForCompare(b);
    if (sa && sb && sa === sb) return true;
    if (foldKey(a) === foldKey(b)) return true;
    return false;
}

function pickDistractors(targetText, pool, forbiddenKeys, rng, count = 3) {
    const targetLen = cleanText(targetText).length;
    const targetWords = wordCount(targetText);
    const chosen = [];
    const chosenExact = new Set([exactKey(targetText)]);
    const chosenFold = new Set([foldKey(targetText)]);
    const chosenStrip = new Set([stripOptionalPrefixForCompare(targetText)]);

    const tryPickFrom = (candidates, enforceLength) => {
        if (candidates.length === 0 || chosen.length >= count) return;
        const startIdx = Math.floor(rng() * candidates.length);
        for (let offset = 0; offset < candidates.length && chosen.length < count; offset++) {
            const cand = candidates[(startIdx + offset) % candidates.length];
            const cText = cleanText(cand);
            if (!cText) continue;
            const cExact = exactKey(cText);
            const cFold = foldKey(cText);
            const cStrip = stripOptionalPrefixForCompare(cText);
            if (!cExact || !cFold) continue;
            if (chosenExact.has(cExact) || chosenFold.has(cFold) || (cStrip && chosenStrip.has(cStrip))) continue;
            if (forbiddenKeys.has(cExact) || forbiddenKeys.has(cFold) || (cStrip && forbiddenKeys.has(cStrip))) continue;
            if (isNearSubstringConflict(targetText, cText)) continue;

            if (enforceLength) {
                const cWords = wordCount(cText);
                const cLen = cText.length;
                if (Math.abs(cWords - targetWords) > 1) continue;
                if (cLen < Math.max(1, targetLen * 0.45) || cLen > Math.max(12, targetLen * 2.1)) continue;
            }

            chosen.push(matchLeadingCase(cText, targetText));
            chosenExact.add(cExact);
            chosenFold.add(cFold);
            if (cStrip) chosenStrip.add(cStrip);
        }
    };

    tryPickFrom(pool.sameTopic, true);
    tryPickFrom(pool.sameTopic, false);
    tryPickFrom(pool.allTopics, true);
    tryPickFrom(pool.allTopics, false);

    return chosen.length === count ? chosen : null;
}

function placeCorrectOptionBalanced(correctText, distractors, slotIndex) {
    const slots = [null, null, null, null];
    slots[slotIndex] = correctText;
    let dIdx = 0;
    for (let i = 0; i < 4; i++) {
        if (slots[i] === null) {
            slots[i] = distractors[dIdx++];
        }
    }
    const letters = ['A', 'B', 'C', 'D'];
    return {
        options: slots,
        correctLetter: letters[slotIndex]
    };
}

function extractQuotedTerm(questionText) {
    const m = /"([^"]+)"/.exec(questionText);
    return m ? cleanText(m[1]) : '';
}

function cleanLegacyQuestion(rawQ, slotIndex, graph, fallbackAnimalPool, fallbackColorPool, rng) {
    const id = cleanText(rawQ.id);
    let question = normalizeCaronToBreve(rawQ.q)
        .replace(/tiếng Xê Đăng/g, 'tiếng Xơ Đăng')
        .replace(/người Xê Đăng/g, 'người Xơ Đăng')
        .replace(/\s*trong danh sách bạn cung cấp\s*/gi, ' trong tiếng Xơ Đăng ')
        .replace(/\s*trong danh sách bạn gửi\s*/gi, ' trong tiếng Xơ Đăng ')
        .replace(/\s*trong danh sách\s*/gi, ' trong tiếng Xơ Đăng ')
        .replace(/\s+/g, ' ')
        .replace(/\s+([?:,])/g, '$1')
        .trim();

    const rawOpts = [rawQ.a, rawQ.b, rawQ.c, rawQ.d].map((o) => normalizeCaronToBreve(o));
    let rawAnsIdx = ['A', 'B', 'C', 'D'].indexOf(cleanText(rawQ.ans).toUpperCase());
    if (rawAnsIdx < 0) rawAnsIdx = 0;

    if (id === '8') {
        rawAnsIdx = rawOpts.findIndex((o) => foldKey(o) === 'hai ko');
        if (rawAnsIdx < 0) {
            rawOpts[0] = 'Hai kố';
            rawAnsIdx = 0;
        }
    }
    if (id === '111') {
        rawOpts[rawAnsIdx] = 'Kuê̆ chư';
    }

    const correct = rawOpts[rawAnsIdx];
    let distractors = rawOpts.filter((_, idx) => idx !== rawAnsIdx);

    // Avoid Kon Tum vs Vietnam weekday numbering overlap in Q1-Q3 (e.g., Hai péa / Hai pái)
    if (id === '1') {
        distractors = ['Hai tơ-drốu', 'Hai tơ-pah', 'Hai tiếu'];
    } else if (id === '2') {
        distractors = ['Hai tơ-drốu', 'Hai pơ-tă', 'Hai tiếu'];
    } else if (id === '3') {
        distractors = ['Hai tơ-pah', 'Hai kố', 'Hai tiếu'];
    } else if (id === '22' || id === '23') {
        const vietTerm = id === '22' ? 'con hổ' : 'con khỉ';
        const forbidden = graph.getForbiddenEthnicKeys(vietTerm, correct);
        const picked = pickDistractors(
            correct,
            { sameTopic: fallbackAnimalPool, allTopics: fallbackAnimalPool },
            forbidden,
            rng,
            3
        );
        if (picked) distractors = picked;
    } else if (id === '179') {
        const forbidden = graph.getForbiddenEthnicKeys('đốm', correct);
        const picked = pickDistractors(
            correct,
            { sameTopic: fallbackColorPool, allTopics: fallbackColorPool },
            forbidden,
            rng,
            3
        );
        if (picked) distractors = picked;
    }

    const mappedCategory = LEGACY_QUIZ_CATEGORY_MAP[cleanText(rawQ.cat)] || cleanText(rawQ.cat) || 'Sinh hoạt hằng ngày';
    const isXdToVi = id === '42' || id === '44' || id === '45';
    const { options, correctLetter } = placeCorrectOptionBalanced(correct, distractors, slotIndex);

    return {
        id,
        question,
        options,
        correctAnswer: correctLetter,
        category: mappedCategory,
        questionType: isXdToVi ? 'xd_to_vi' : 'vi_to_xd',
        difficulty: 1,
        explanation: `Đáp án đúng: ${correct}.`,
        sourceIndex: ''
    };
}

function buildClozeQuestion(entry, topicName) {
    if (!entry.ev || !entry.ex) return null;
    const evParts = entry.ev.split('|').map(cleanText).filter(Boolean);
    const exParts = entry.ex.split('|').map(cleanText).filter(Boolean);
    if (evParts.length === 0 || evParts.length !== exParts.length) return null;

    const targetEthnic = normalizeCaronToBreve(entry.ethnic).replace(/\([^)]*\)/g, '').split('/')[0].trim();
    if (targetEthnic.length < 2 || wordCount(targetEthnic) > 3) return null;

    const escaped = targetEthnic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped})(?![\\p{L}\\p{N}])`, 'iu');

    for (let i = 0; i < exParts.length; i++) {
        const ex = normalizeCaronToBreve(exParts[i]);
        const ev = cleanText(evParts[i]);
        if (ex.length < 12 || ex.length > 115 || ev.length < 10 || ev.length > 115) continue;
        if (wordCount(ex) < 3) continue;
        const match = re.exec(ex);
        if (!match) continue;

        const matchedText = match[1];
        const masked = `${ex.slice(0, match.index)}_____${ex.slice(match.index + match[0].length)}`;
        if (!masked.includes('_____') || masked === '_____') continue;
        if (re.test(masked)) continue;

        return {
            question: `Điền từ tiếng Xơ Đăng thích hợp vào chỗ trống ("${ev}"): "${masked}"`,
            answer: matchedText,
            explanation: `Câu hoàn chỉnh: "${ex}" (${ev}) — "${capitalizeFirst(entry.viet)}" = "${targetEthnic}".`,
            topicName
        };
    }
    return null;
}

function main() {
    const tuDienRows = JSON.parse(fs.readFileSync(TUDIEN_PATH, 'utf-8'));
    const p0QaData = JSON.parse(fs.readFileSync(P0_QA_PATH, 'utf-8'));
    const staticWords = JSON.parse(fs.readFileSync(WORDS_PATH, 'utf-8'));
    const staticPhrases = JSON.parse(fs.readFileSync(PHRASES_PATH, 'utf-8'));

    const rng = mulberry32(SEED);
    const graph = buildEquivalenceGraph(tuDienRows, staticWords, staticPhrases);

    const verifiedCandidates = [];
    const seenPairs = new Set();
    const topicEntryCounts = new Map(STUDY_TOPICS.map((t) => [t.name, 0]));

    for (const row of tuDienRows) {
        if (!VERIFIED_STATUSES.has(row.st)) continue;
        const vRaw = normalizeCaronToBreve(row.v);
        const xRaw = normalizeCaronToBreve(row.x);
        if (!vRaw || !xRaw) continue;
        if (vRaw.length < 2 || vRaw.length > 48 || xRaw.length < 2 || xRaw.length > 48) continue;
        if (foldKey(vRaw) === foldKey(xRaw)) continue;
        if (/^\d+$/.test(vRaw) || /^\d+$/.test(xRaw)) continue;
        if (/[\[\]{}<>=_\\]/.test(vRaw) || /[\[\]{}<>=_\\]/.test(xRaw)) continue;
        // Exclude paper-dictionary cross-references (e.g. "xem bảng")
        if (/^(xem|như|nt\.|như trên)\s/i.test(xRaw) || /^(xem|như|nt\.|như trên)\s/i.test(vRaw)) continue;
        // Require crisp single expressions without comma/semicolon lists
        if (vRaw.includes(';') || vRaw.includes(',') || xRaw.includes(';') || xRaw.includes(',')) continue;

        const cleanV = vRaw.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
        const primaryX = xRaw.split('/')[0].replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
        if (!cleanV || cleanV.length < 2 || !primaryX || primaryX.length < 2) continue;
        if (foldKey(cleanV) === foldKey(primaryX)) continue;
        if (wordCount(cleanV) > 6 || wordCount(primaryX) > 6) continue;

        const topicName = classifyTopic({ ...row, v: cleanV });
        if (!topicName || !TOPIC_BY_NAME.has(topicName)) continue;

        const pairKey = `${exactKey(cleanV)}||${exactKey(primaryX)}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        topicEntryCounts.set(topicName, (topicEntryCounts.get(topicName) || 0) + 1);
        verifiedCandidates.push({
            sourceIndex: row.i,
            viet: cleanV,
            ethnic: primaryX,
            pronunciation: normalizeCaronToBreve(row.p || ''),
            ev: normalizeCaronToBreve(row.ev || ''),
            ex: normalizeCaronToBreve(row.ex || ''),
            hasAudio: Boolean(row.a && String(row.a).trim()),
            freq: Number(row.f) || 0,
            multiSource: row.st === 'DA_XAC_THUC_DA_NGUON',
            topicName,
            kind: wordCount(cleanV) <= 2 && wordCount(primaryX) <= 2 ? 'word' : 'phrase'
        });
    }

    const ethnicPoolByTopic = new Map(STUDY_TOPICS.map((t) => [t.name, []]));
    const vietPoolByTopic = new Map(STUDY_TOPICS.map((t) => [t.name, []]));
    const allEthnicPool = [];
    const allVietPool = [];

    for (const c of verifiedCandidates) {
        const dispX = capitalizeFirst(c.ethnic);
        const dispV = capitalizeFirst(c.viet);
        ethnicPoolByTopic.get(c.topicName).push(dispX);
        vietPoolByTopic.get(c.topicName).push(dispV);
        allEthnicPool.push(dispX);
        allVietPool.push(dispV);
    }

    const generated = [];
    const seenQuestionTexts = new Set();
    const seenViPromptKeys = new Set();
    const seenXdPromptKeys = new Set();
    let balanceCursor = 0;

    const nextSlot = () => {
        const slot = balanceCursor % 4;
        balanceCursor++;
        return slot;
    };

    const fallbackAnimalPool = Array.from(
        new Set([
            'Kuê̆ kơpô',
            'Kuê̆ ro',
            'Kuê̆ rui',
            'Kuê̆ pah',
            'Kuê̆ chêm',
            'Kuê̆ to',
            'Kuê̆ klá',
            ...ethnicPoolByTopic.get('Con vật')
        ])
    );
    const fallbackColorPool = Array.from(
        new Set([
            "Blu 'blêi",
            'Tơgréng tơgre',
            'Prap',
            'Tum éang',
            'Bông kloa',
            'Práng mơnha',
            ...ethnicPoolByTopic.get('Màu sắc')
        ])
    );

    // 1. Clean & balance all 221 legacy quiz questions (preserving IDs 1..221)
    for (const rawQ of p0QaData.quiz || []) {
        const cleaned = cleanLegacyQuestion(
            rawQ,
            nextSlot(),
            graph,
            fallbackAnimalPool,
            fallbackColorPool,
            rng
        );
        const qKey = exactKey(cleaned.question);
        if (!seenQuestionTexts.has(qKey)) {
            seenQuestionTexts.add(qKey);
            generated.push(cleaned);
            const quoted = extractQuotedTerm(cleaned.question);
            const ansText = cleaned.options[['A', 'B', 'C', 'D'].indexOf(cleaned.correctAnswer)];
            if (cleaned.questionType === 'xd_to_vi') {
                if (quoted) seenXdPromptKeys.add(exactKey(quoted));
                seenXdPromptKeys.add(exactKey(ansText));
            } else {
                if (quoted) {
                    seenViPromptKeys.add(exactKey(quoted));
                    const stripped = stripOptionalPrefixForCompare(quoted);
                    if (stripped) seenViPromptKeys.add(stripped);
                }
                seenViPromptKeys.add(exactKey(ansText));
            }
        }
    }

    verifiedCandidates.sort((a, b) => {
        const scoreA = (a.multiSource ? 4 : 0) + (a.hasAudio ? 3 : 0) + (a.ev && a.ex ? 2 : 0) + Math.min(a.freq, 50) / 50;
        const scoreB = (b.multiSource ? 4 : 0) + (b.hasAudio ? 3 : 0) + (b.ev && b.ex ? 2 : 0) + Math.min(b.freq, 50) / 50;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.sourceIndex - b.sourceIndex;
    });

    const candidatesByTopic = new Map(STUDY_TOPICS.map((t) => [t.name, []]));
    for (const c of verifiedCandidates) {
        candidatesByTopic.get(c.topicName).push(c);
    }

    const viToXdTemplates = [
        (v) => `Trong tiếng Xơ Đăng, "${v}" được gọi là từ nào?`,
        (v) => `Từ "${v}" dịch sang tiếng Xơ Đăng là từ nào sau đây?`,
        (v) => `Để nói "${v}" bằng tiếng Xơ Đăng, em chọn đáp án nào?`,
        (v) => `Nghĩa tiếng Xơ Đăng của "${v}" là:`
    ];
    const xdToViTemplates = [
        (x) => `Từ tiếng Xơ Đăng "${x}" có nghĩa tiếng Việt là gì?`,
        (x) => `Trong tiếng Xơ Đăng, "${x}" mang nghĩa nào sau đây?`,
        (x) => `"${x}" dịch sang tiếng Việt là gì?`
    ];
    const topicUsageTemplates = [
        (v, topic) => `Trong chủ đề ${topic}, cách nói "${v}" bằng tiếng Xơ Đăng là:`,
        (v, topic) => `Khi giao tiếp về chủ đề ${topic}, "${v}" trong tiếng Xơ Đăng gọi là:`
    ];

    let nextGeneratedId = 222;
    const MAX_PER_TOPIC = 85;
    const QUOTA_CLOZE = 22;
    const QUOTA_USAGE = 14;
    const topicGeneratedCounts = new Map(STUDY_TOPICS.map((t) => [t.name, 0]));
    for (const q of generated) {
        topicGeneratedCounts.set(q.category, (topicGeneratedCounts.get(q.category) || 0) + 1);
    }

    const tryPushQuestion = (item) => {
        const qKey = exactKey(item.question);
        if (!qKey || seenQuestionTexts.has(qKey)) return false;

        if (item.questionType === 'vi_to_xd' || item.questionType === 'topic_usage') {
            const vk = exactKey(item.dedupCore);
            const vs = stripOptionalPrefixForCompare(item.dedupCore);
            if (seenViPromptKeys.has(vk) || (vs && seenViPromptKeys.has(vs))) return false;
            seenViPromptKeys.add(vk);
            if (vs) seenViPromptKeys.add(vs);
        } else if (item.questionType === 'xd_to_vi') {
            const xk = exactKey(item.dedupCore);
            const xf = foldKey(item.dedupCore);
            if (seenXdPromptKeys.has(xk) || seenXdPromptKeys.has(xf)) return false;
            seenXdPromptKeys.add(xk);
            seenXdPromptKeys.add(xf);
        }

        seenQuestionTexts.add(qKey);
        const { dedupCore: _unused, ...cleanItem } = item;
        generated.push(cleanItem);
        topicGeneratedCounts.set(item.category, (topicGeneratedCounts.get(item.category) || 0) + 1);
        return true;
    };

    for (const topic of STUDY_TOPICS) {
        const topicName = topic.name;
        const list = candidatesByTopic.get(topicName) || [];
        const ethnicPool = {
            sameTopic: ethnicPoolByTopic.get(topicName) || [],
            allTopics: allEthnicPool
        };
        const vietPool = {
            sameTopic: vietPoolByTopic.get(topicName) || [],
            allTopics: allVietPool
        };

        let viIdx = 0;
        let xdIdx = 0;
        let usageIdx = 0;
        let clozeCount = 0;

        for (const entry of list) {
            if (clozeCount >= QUOTA_CLOZE) break;
            if ((topicGeneratedCounts.get(topicName) || 0) >= MAX_PER_TOPIC) break;

            const cloze = buildClozeQuestion(entry, topicName);
            if (!cloze) continue;

            const forbiddenCloze = graph.getForbiddenEthnicKeys(entry.viet, cloze.answer);
            for (const tok of cleanText(entry.ex).split(/\s+/)) {
                const tk = exactKey(tok);
                const tf = foldKey(tok);
                if (tk) forbiddenCloze.add(tk);
                if (tf) forbiddenCloze.add(tf);
            }
            const distractorsCloze = pickDistractors(cloze.answer, ethnicPool, forbiddenCloze, rng, 3);
            if (!distractorsCloze) continue;

            const slot = nextSlot();
            const { options, correctLetter } = placeCorrectOptionBalanced(
                cloze.answer,
                distractorsCloze,
                slot
            );
            const pushed = tryPushQuestion({
                id: String(nextGeneratedId),
                question: cloze.question,
                options,
                correctAnswer: correctLetter,
                category: topicName,
                questionType: 'fill_example',
                difficulty: 3,
                explanation: cloze.explanation,
                sourceIndex: String(entry.sourceIndex),
                dedupCore: `${entry.ethnic}::${cloze.question}`
            });
            if (pushed) {
                nextGeneratedId++;
                clozeCount++;
            }
        }

        for (const entry of list) {
            if ((topicGeneratedCounts.get(topicName) || 0) >= MAX_PER_TOPIC) break;
            const displayV = capitalizeFirst(entry.viet);
            const displayX = capitalizeFirst(entry.ethnic);

            const wantTopicUsage = usageIdx < QUOTA_USAGE && (entry.kind === 'phrase' || (viIdx + usageIdx) % 4 === 3);
            const qType1 = wantTopicUsage ? 'topic_usage' : 'vi_to_xd';
            const forbiddenEth = graph.getForbiddenEthnicKeys(entry.viet, entry.ethnic);
            const distractorsEth = pickDistractors(displayX, ethnicPool, forbiddenEth, rng, 3);
            if (distractorsEth) {
                const slot = nextSlot();
                const { options, correctLetter } = placeCorrectOptionBalanced(displayX, distractorsEth, slot);
                const qText = wantTopicUsage
                    ? topicUsageTemplates[usageIdx % topicUsageTemplates.length](displayV, topicName)
                    : viToXdTemplates[viIdx % viToXdTemplates.length](displayV);
                const pronNote = entry.pronunciation ? ` (phiên âm: ${entry.pronunciation})` : '';
                const pushed = tryPushQuestion({
                    id: String(nextGeneratedId),
                    question: qText,
                    options,
                    correctAnswer: correctLetter,
                    category: topicName,
                    questionType: qType1,
                    difficulty: wantTopicUsage ? 2 : 1,
                    explanation: `"${displayV}" trong tiếng Xơ Đăng là "${displayX}"${pronNote}.`,
                    sourceIndex: String(entry.sourceIndex),
                    dedupCore: entry.viet
                });
                if (pushed) {
                    nextGeneratedId++;
                    if (wantTopicUsage) usageIdx++;
                    else viIdx++;
                }
            }

            if ((topicGeneratedCounts.get(topicName) || 0) >= MAX_PER_TOPIC) break;

            if (entry.ethnic.length >= 3) {
                const forbiddenVi = graph.getForbiddenVietKeys(entry.ethnic, entry.viet);
                const distractorsVi = pickDistractors(displayV, vietPool, forbiddenVi, rng, 3);
                if (distractorsVi) {
                    const slot = nextSlot();
                    const { options, correctLetter } = placeCorrectOptionBalanced(displayV, distractorsVi, slot);
                    const qText = xdToViTemplates[xdIdx % xdToViTemplates.length](displayX);
                    const pushed = tryPushQuestion({
                        id: String(nextGeneratedId),
                        question: qText,
                        options,
                        correctAnswer: correctLetter,
                        category: topicName,
                        questionType: 'xd_to_vi',
                        difficulty: entry.kind === 'phrase' ? 2 : 1,
                        explanation: `"${displayX}" có nghĩa tiếng Việt là "${displayV}".`,
                        sourceIndex: String(entry.sourceIndex),
                        dedupCore: entry.ethnic
                    });
                    if (pushed) {
                        nextGeneratedId++;
                        xdIdx++;
                    }
                }
            }
        }
    }

    const quizRows = generated.map((q) => [
        q.id,
        q.question,
        q.options[0],
        q.options[1],
        q.options[2],
        q.options[3],
        q.correctAnswer,
        q.category,
        q.questionType,
        String(q.difficulty),
        q.explanation,
        q.sourceIndex
    ]);

    const quizJson = JSON.stringify(quizRows).normalize('NFC');
    fs.writeFileSync(QUIZ_OUT_PATH, quizJson, 'utf-8');

    const finalTopicCounts = new Map();
    const typeCounts = { vi_to_xd: 0, xd_to_vi: 0, fill_example: 0, topic_usage: 0 };
    const answerCounts = { A: 0, B: 0, C: 0, D: 0 };

    for (const q of generated) {
        finalTopicCounts.set(q.category, (finalTopicCounts.get(q.category) || 0) + 1);
        typeCounts[q.questionType] = (typeCounts[q.questionType] || 0) + 1;
        answerCounts[q.correctAnswer] = (answerCounts[q.correctAnswer] || 0) + 1;
    }

    const generatedAt = new Date().toISOString();
    const topicsPayload = {
        version: 1,
        generatedAt,
        totalTopics: STUDY_TOPICS.length,
        totalQuestions: generated.length,
        topics: STUDY_TOPICS.map((t) => ({
            slug: t.slug,
            name: t.name,
            description: t.description,
            sortOrder: t.sortOrder,
            isActive: true,
            questionCount: finalTopicCounts.get(t.name) || 0,
            entryCount: topicEntryCounts.get(t.name) || 0
        }))
    };

    const topicsJson = `${JSON.stringify(topicsPayload, null, 2).normalize('NFC')}\n`;
    fs.writeFileSync(TOPICS_OUT_PATH, topicsJson, 'utf-8');

    const topicChunkStats = writeQuizTopicChunks(quizRows, topicsPayload.topics);

    const practiceCards = (p0QaData.game || []).map((item) => {
        const mappedCat = LEGACY_QUIZ_CATEGORY_MAP[cleanText(item.cat)] || cleanText(item.cat) || 'Sinh hoạt hằng ngày';
        const topicMeta = TOPIC_BY_NAME.get(mappedCat);
        return {
            id: cleanText(item.id),
            mode: normalizeCaronToBreve(item.mode || 'Thẻ ôn tập'),
            prompt: item.missingPrompt ? '' : normalizeCaronToBreve(item.prompt || '').replace(/tiếng Xê Đăng/g, 'tiếng Xơ Đăng'),
            answer: normalizeCaronToBreve(item.answer || ''),
            block: Number(item.block) || 1,
            topicSlug: topicMeta ? topicMeta.slug : 'sinh-hoat-hang-ngay',
            category: mappedCat,
            status: cleanText(item.status || 'OK_DA_CHUAN_HOA_NFC')
        };
    });
    const practiceCardsJson = JSON.stringify(practiceCards).normalize('NFC');
    fs.writeFileSync(PRACTICE_CARDS_OUT_PATH, practiceCardsJson, 'utf-8');

    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
    const quizBytes = Buffer.from(quizJson, 'utf-8');
    const topicsBytes = Buffer.from(topicsJson, 'utf-8');
    const practiceBytes = Buffer.from(practiceCardsJson, 'utf-8');

    manifest.generatedAt = generatedAt;
    manifest.chunks.quiz = {
        path: 'quiz.json',
        sha256: crypto.createHash('sha256').update(quizBytes).digest('hex'),
        count: quizRows.length,
        bytes: quizBytes.byteLength
    };
    manifest.chunks.topics = {
        path: 'topics.json',
        sha256: crypto.createHash('sha256').update(topicsBytes).digest('hex'),
        count: topicsPayload.totalTopics,
        bytes: topicsBytes.byteLength
    };
    manifest.chunks.practiceCards = {
        path: 'practice-cards.json',
        sha256: crypto.createHash('sha256').update(practiceBytes).digest('hex'),
        count: practiceCards.length,
        bytes: practiceBytes.byteLength
    };

    fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');

    console.log(JSON.stringify({
        totalTopics: STUDY_TOPICS.length,
        totalQuestions: generated.length,
        typeCounts,
        answerCounts,
        quizBytes: quizBytes.byteLength,
        topicChunks: topicChunkStats,
        practiceCards: practiceCards.length,
        topicsBreakdown: topicsPayload.topics.map((t) => ({
            slug: t.slug,
            name: t.name,
            questions: t.questionCount,
            entries: t.entryCount
        }))
    }, null, 2));
}

export function writeQuizTopicChunks(quizRows, topicsList) {
    fs.mkdirSync(QUIZ_TOPICS_OUT_DIR, { recursive: true });

    const byTopicName = new Map();
    for (const row of quizRows) {
        const topicName = String(row[7] ?? '').normalize('NFC').trim();
        if (!byTopicName.has(topicName)) {
            byTopicName.set(topicName, []);
        }
        byTopicName.get(topicName).push(row);
    }

    const expectedFiles = new Set();
    let totalRows = 0;
    let minBytes = Number.POSITIVE_INFINITY;
    let maxBytes = 0;
    let minSlug = '';
    let maxSlug = '';

    for (const topic of topicsList) {
        const rows = byTopicName.get(topic.name) || [];
        if (rows.length !== topic.questionCount) {
            throw new Error(
                `Topic count mismatch for "${topic.name}" (${topic.slug}): expected ${topic.questionCount}, got ${rows.length}`
            );
        }
        const fileName = `${topic.slug}.json`;
        expectedFiles.add(fileName);
        const json = JSON.stringify(rows).normalize('NFC');
        const outPath = path.join(QUIZ_TOPICS_OUT_DIR, fileName);
        fs.writeFileSync(outPath, json, 'utf-8');
        const bytes = Buffer.byteLength(json, 'utf-8');
        totalRows += rows.length;
        if (bytes < minBytes) {
            minBytes = bytes;
            minSlug = topic.slug;
        }
        if (bytes > maxBytes) {
            maxBytes = bytes;
            maxSlug = topic.slug;
        }
    }

    if (totalRows !== quizRows.length) {
        throw new Error(`Split topic chunk total (${totalRows}) does not match quizRows (${quizRows.length})`);
    }

    for (const existing of fs.readdirSync(QUIZ_TOPICS_OUT_DIR)) {
        if (existing.endsWith('.json') && !expectedFiles.has(existing)) {
            fs.unlinkSync(path.join(QUIZ_TOPICS_OUT_DIR, existing));
        }
    }

    return {
        fileCount: expectedFiles.size,
        totalRows,
        minSlug,
        minBytes,
        maxSlug,
        maxBytes
    };
}

function splitExistingQuizBank() {
    const quizRows = JSON.parse(fs.readFileSync(QUIZ_OUT_PATH, 'utf-8'));
    const topicsPayload = JSON.parse(fs.readFileSync(TOPICS_OUT_PATH, 'utf-8'));
    const stats = writeQuizTopicChunks(quizRows, topicsPayload.topics);
    console.log(JSON.stringify(stats, null, 2));
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirect) {
    if (process.argv.includes('--split-only')) {
        splitExistingQuizBank();
    } else {
        main();
    }
}
