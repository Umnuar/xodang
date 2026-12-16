import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readXlsxWorkbook } from '../dictionary-audit/xlsx-reader.mjs';
import {
    normalizeLookupKey,
    normalizeNfc,
    normalizeXoDangVariants,
    stripParentheticalNotes,
    stripToSkeleton,
    tokenizeXoDang
} from '../dictionary-audit/normalizer.mjs';
import {
    DEFAULT_CORPUS_CACHE_DIR,
    forEachVov4ArticleSync,
    resolveVov4CorpusFile
} from '../dictionary-audit/corpus-reader.mjs';

const DEFAULT_CACHE_DIR = DEFAULT_CORPUS_CACHE_DIR;
const DEFAULT_XLSX_PATH = 'docs/tu-dien-xo-dang-tong-hop-chuan-hoa.xlsx';
const USER_AGENT = 'TuDienXoDangResearchHarvester/2.0 (+academic-language-preservation)';

const EXCLUDED_XD_MULTIMEDIA_CATS = new Set([
    'hodrue-tay-nguyen-bai-hat-hay-tay-nguyen',
    'video-clip-hodrue-xuang-video-clip-ca-nhac',
    'rongei-ting-ting-tay-nguyen-dan-ca-tay-nguyen'
]);

const ETHNIC_VOV4_PREFIXES = new Set([
    'xodang', 'bahnar', 'ede', 'jarai', 'kho', 'mnong', 'taynung',
    'dao', 'mong', 'thai', 'cotu', 'cham', 'khmer',
    'multimedia', 'anh', 'video', 'podcast', 'gioi-thieu',
    'thong-nhat-trong-da-dang', 'tag', 'user', 'search', 'node', 'taxonomy', 'home'
]);

const SEED_VOV4_VI_CATEGORIES = [
    'dan-toc-va-phat-trien',
    'nguoi-mien-nui-chat',
    'sac-mau-cac-dan-toc',
    'bien-gioi-xanh',
    'tri-thuc-ban-dia',
    'ket-noi-54',
    'cac-dan-toc-tren-the-gioi',
    'thoi-su',
    'chinh-sach',
    'kinh-te',
    'tin-tuc',
    'bao-ton-vh',
    'chuyen-vung-dan-toc'
];

const VOV4_VI_TAGS = [
    'tỉnh Đắk Lắk',
    'tỉnh Gia Lai',
    'tỉnh Lâm Đồng',
    'tỉnh Quảng Ngãi',
    'tỉnh Khánh Hòa',
    'Tây Nguyên',
    'Kon Tum',
    'Đắk Lắk',
    'Gia Lai',
    'đồng bào dân tộc thiểu số'
];

const VOV_VN_REGIONAL_TAGS = [
    'dak-lak',
    'gia-lai',
    'lam-dong',
    'quang-ngai',
    'tay-nguyen',
    'kon-tum',
    'khanh-hoa',
    'tinh-khanh-hoa',
    'dak-nong',
    'da-nang',
    'van-phong',
    'nam-trung-bo',
    'ca-phe',
    'sau-rieng',
    'nong-thon-moi',
    'dan-toc-thieu-so',
    'xo-dang',
    'apec',
    'quy-nhon',
    'buon-ma-thuot',
    'to-lam',
    'quoc-hoi'
];

const VOV_VN_SECTIONS = [
    'chinh-tri',
    'chinh-tri/dang',
    'chinh-tri/quoc-hoi',
    'xa-hoi',
    'xa-hoi/giao-duc',
    'kinh-te',
    'thi-truong',
    'van-hoa',
    'van-hoa/di-san',
    'suc-khoe',
    'quan-su-quoc-phong',
    'doi-song',
    'du-lich',
    'the-gioi'
];

const PROVINCE_MACRO_ANCHORS = new Set([
    'dak lak', 'gia lai', 'lam dong', 'khanh hoa', 'quang ngai', 'kon tum',
    'dak nong', 'da nang', 'tay nguyen', 'nam trung bo', 'phu yen', 'binh dinh',
    'viet nam', 'ha noi', 'ho chi minh', 'tp hcm', 'tphcm',
    'trung quoc', 'sinua', 'campuchia', 'kul', 'lao', 'leo', 'my', 'mih',
    'nga', 'rusi', 'han quoc', 'nhat ban', 'singapore', 'asean', 'dong nam a'
]);

const LEADER_PERSON_ANCHORS = new Set([
    'to lam', 'le minh hung', 'tran thanh man', 'pham minh chinh', 'ho chi minh'
]);

const CROSS_LINGUAL_EQUIV = new Map([
    ['sinua', 'trung quoc'],
    ['kul', 'campuchia'],
    ['leo', 'lao'],
    ['mih', 'my'],
    ['rusi', 'nga'],
    ['mang deang', 'mang den'],
    ['rode', 'e de'],
    ['bohnea', 'bahnar'],
    ['jarai', 'gia rai'],
    ['xodang', 'xo dang'],
    ['dinh bo', 'dinh bo']
]);

const STOPWORD_CAPITAL_NFCS = new Set([
    'vov', 'vov4', 'vn', 'pôa', 'poa', 'jâ', 'ja', 'nâ', 'na', 'ngoh', 'vâi', 'mâu', 'tung',
    'a', 'ing', 'ƀă', 'cho', 'xua', 'laga', 'kơnôm', 'klêi', 'drêng',
    'trong', 'theo', 'tại', 'với', 'những', 'các', 'nhiều', 'hiện',
    'sau', 'trước', 'ngày', 'tháng', 'năm', 'tỉnh', 'thành', 'phố', 'huyện',
    'xã', 'phường', 'thôn', 'buôn', 'làng', 'bộ', 'ban', 'sở', 'ngành', 'chính',
    'quốc', 'đảng', 'nhà', 'ủy', 'hội', 'đoàn', 'công', 'trung', 'ương', 'thủ',
    'tướng', 'tổng', 'bí', 'chủ', 'tịch', 'trưởng', 'giám', 'đốc', 'đại', 'biểu',
    'ubnd', 'hdnd', 'mttq', 'khu', 'vực', 'địa', 'phương', 'đơn', 'vị', 'tổ',
    'chức', 'lễ', 'nghị', 'kỳ', 'họp', 'lần', 'thứ', 'nhiệm',
    'chương', 'trình', 'dự', 'án', 'đề', 'kế', 'hoạch', 'mục', 'tiêu', 'giá',
    'trị', 'phát', 'triển', 'kinh', 'tế', 'xã', 'hội', 'văn', 'hóa', 'thể',
    'thao', 'du', 'lịch', 'nông', 'nghiệp', 'môi', 'trường', 'y', 'tế', 'giáo',
    'dục', 'đào', 'tạo', 'quốc', 'phòng', 'an', 'ninh', 'xây', 'dựng', 'bảo',
    'vệ', 'tồn', 'vùng', 'miền', 'núi', 'biển', 'giới', 'hải', 'đảo', 'dân',
    'tộc', 'thiểu', 'số', 'đồng', 'bào', 'nhân', 'cư', 'tri', 'cán',
    'viên', 'chiến', 'sĩ', 'lực', 'lượng', 'vũ', 'trang',
    'kong', 'pơlê', 'pơla', 'kuăn', 'tơdroăng', 'tơnêi', 'têa', 'khu', 'kăn',
    'xiâm', 'pơkuâ', 'hnê', 'ngăn', 'chin', 'phuh', 'kuô̆k', 'hô̆i', 'vi', 'ƀan', 'măt',
    'trâ̆n', 'hôm', 'nay', 'chiều', 'sáng', 'tối', 'đêm', 'trưa', 'qua', 'mới',
    'hơnăm', 'khế', 'hâi', 'lơ', 'rôh', 'má', 'tiô', 'pơkâ', 'tơkêa', 'bro',
    'hriâm', 'hngêi', 'trung', 'kơpong', 'cheăm', 'tơring', 'bêng', 'kơphô̆',
    'kô', 'hiăng', 'dế', 'vâ', 'mê', 'ki', 'dêi', 'ăm', 'xâ', 'tro', 'châ',
    'là', 'người', 'ông', 'bà', 'anh', 'chị', 'em', 'cô', 'bác', 'thầy',
    'từ', 'đến', 'về', 'trên', 'dưới', 'giữa', 'của', 'cho', 'được',
    'đã', 'sẽ', 'đang', 'phải', 'cần', 'muốn', 'nhằm', 'góp', 'phần', 'thông',
    'tin', 'báo', 'chí', 'phát', 'thanh', 'truyền', 'hình', 'điện', 'tử',
    'thêm', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười',
    'một', 'péa', 'pái', 'pŭn', 'kơxo', 'a'
]);

const VI_STOPWORDS = new Set([
    'cua', 'va', 'cac', 'nhung', 'duoc', 'trong', 'voi', 'cho', 'tai', 'tu',
    'den', 'nay', 'do', 'la', 'co', 'da', 'se', 'dang', 'de', 've', 'tren',
    'duoi', 'theo', 'nham', 'gop', 'phan', 'khi', 'sau', 'truoc', 'nhieu',
    'mot', 'hai', 'ba', 'bon', 'nam', 'sau', 'bay', 'tam', 'chin', 'muoi',
    'nhung', 'ma', 'thi', 'nhu', 'cung', 'con', 'lai', 'ra', 'vao', 'len',
    'xuong', 'qua', 'het', 'hon', 'nhat', 'rat', 'qua', 'chi', 'moi', 'vua',
    'tung', 'van', 'se', 'khong', 'chua', 'chang', 'biet', 'noi', 'lam',
    'di', 've', 'o', 'tai', 'bang', 'qua', 'tu', 'den', 'cung', 'voi', 'va',
    'hay', 'hoac', 'neu', 'vi', 'do', 'nen', 'ma', 'uy', 'nhung', 'ay', 'kia',
    'day', 'nay', 'nua', 'hon', 'kem', 'gan', 'khoang', 'tren', 'duoi',
    'vov', 'vov4', 'vn', 'vovvn', 'anh', 'minh', 'hoa'
]);

const VI_RAW_STOPWORDS = new Set([
    'của', 'và', 'các', 'những', 'được', 'trong', 'với', 'cho', 'tại', 'từ',
    'đến', 'này', 'đó', 'là', 'có', 'đã', 'sẽ', 'đang', 'để', 'về', 'trên',
    'dưới', 'theo', 'nhằm', 'góp', 'phần', 'khi', 'sau', 'trước', 'nhiều',
    'một', 'mà', 'thì', 'như', 'cũng', 'còn', 'lại', 'ra', 'vào', 'lên',
    'xuống', 'qua', 'hơn', 'nhất', 'rất', 'chỉ', 'mới', 'vừa', 'vẫn', 'không',
    'chưa', 'bằng', 'hay', 'hoặc', 'nếu', 'vì', 'nên', 'vào', 'lúc', 'tới',
    'vov', 'vov4', 'vn', 'ở', 'bởi', 'tuy', 'nhưng', 'nào', 'ấy', 'kia',
    'đây', 'nữa', 'gần', 'khoảng', 'ngoài', 'giữa', 'bên', 'cạnh', 'cùng'
]);

const XD_FUNCTION_SKIP = new Set([
    'a', 'u', 'i', 'e', 'o', 'ba', "'ba", "'bang", 'bă', 'ƀă', 'va', 'vâ',
    'cho', 'dei', 'dêi', 'ki', 'la', 'me', 'mê', 'tung', 'ing', 'troh',
    'ko', 'kô', 'hiang', 'hiăng', 'de', 'dế', 'oh', 'ôh', 'ta', 'tá', 'ti',
    'tu', 'mau', 'mâu', 'am', 'ăm', 'xa', 'na', "'na", 'nai', "'nai", 'po',
    'pin', 'gin', 'ngin', 'ga', 'gá', 'vai', 'vâi', 'prei', 'prếi', 'poa',
    'pôa', 'ja', 'jâ', 'ko', 'kơ', 'to', 'tơ', 'mo', 'mơ', 'ai', 'oi', 'ối',
    'xodang', 'vov', 'vov4', 'vn'
]);

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtmlEntities(text) {
    return String(text || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&apos;/gi, "'")
        .replace(/&rsquo;/gi, '’')
        .replace(/&lsquo;/gi, '‘')
        .replace(/&rdquo;/gi, '”')
        .replace(/&ldquo;/gi, '“')
        .replace(/&ndash;/gi, '–')
        .replace(/&mdash;/gi, '—')
        .replace(/&hellip;/gi, '…')
        .replace(/&agrave;/g, 'à').replace(/&aacute;/g, 'á').replace(/&acirc;/g, 'â').replace(/&atilde;/g, 'ã')
        .replace(/&egrave;/g, 'è').replace(/&eacute;/g, 'é').replace(/&ecirc;/g, 'ê')
        .replace(/&igrave;/g, 'ì').replace(/&iacute;/g, 'í')
        .replace(/&ograve;/g, 'ò').replace(/&oacute;/g, 'ó').replace(/&ocirc;/g, 'ô').replace(/&otilde;/g, 'õ')
        .replace(/&ugrave;/g, 'ù').replace(/&uacute;/g, 'ú')
        .replace(/&yacute;/g, 'ý')
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function stripTags(html) {
    return decodeHtmlEntities(
        String(html || '')
            .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
            .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
            .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/\s+/g, ' ')
        .trim()
        .normalize('NFC');
}

function stripLeadingNewsPrefix(text) {
    return normalizeNfc(text)
        .replace(/^(?:XODANG\.VOV\.VN|VOV4?\.VOV\.VN|VOV4?\.Xơ\s*Đăng|VOV\.VN|VOV4?|\[VOV4?\])\s*[-–—:]\s*/iu, '')
        .trim();
}

function isViBoilerplateParagraph(text) {
    if (!text || text.length < 15) return true;
    const lowered = text.toLowerCase();
    const blocked = [
        'trụ sở:',
        'địa chỉ:',
        'tòa soạn:',
        'giấy phép báo điện tử',
        'giấy phép số',
        'tổng biên tập',
        'phó tổng biên tập',
        'cơ quan chủ quản',
        'liên hệ quảng cáo',
        'báo giá quảng cáo',
        'không được sao chép lại',
        'chọn vov làm nguồn ưu tiên',
        'mời quý độc giả theo dõi',
        'viết bình luận',
        'bình luận của bạn',
        'gửi bình luận',
        'hộp thư thoại',
        'bước 1:',
        'bước 2:',
        'privacy policy',
        'terms of service',
        'protected by recaptcha',
        'video player is loading',
        'beginning of dialog window',
        'color black white red',
        'font size 50%',
        'đặt mặc định xem',
        'chọn cỡ chữ',
        'copy link thành công',
        'theo dõi vov',
        'bản quyền thuộc về',
        'số điện thoại:',
        'thư điện tử:',
        'baodientuvov@vov.vn',
        'toasoanvov.vn@gmail.com',
        'quangcao@vovnews.vn',
        'tin cùng chuyên mục',
        'tin liên quan',
        'nhảy đến nội dung',
        'menu mobile',
        'chứng nhận tín nhiệm mạng'
    ];
    if (blocked.some((frag) => lowered.includes(frag))) return true;
    if (/^(?:ảnh|nguồn|thực hiện|tác giả|pv|ctv)[:\s]/i.test(lowered) && text.length < 60) return true;
    if (/^[A-Za-zÀ-Ỹà-ỹ\s./-]{2,35}\/VOV(?:\.[A-Z]+)?$/i.test(text.trim())) return true;
    return false;
}

function looksVietnameseArticleText(text) {
    const clean = normalizeNfc(text);
    if (clean.length < 40) return false;
    const xdCharHits = (clean.match(/[ƀĕĭŏŭĚǏǑŬ]|(?:ơ|ư|ê|ô)\u0306/giu) || []).length;
    if (xdCharHits >= 3) return false;
    const lower = clean.toLowerCase();
    if (/(?:tơdroăng|mơnhông|tơnêi\s+têa|kuăn\s+pơlê|pêi\s+pro)/iu.test(lower)) return false;
    const viChars = (lower.match(/[ăâđêôơưàáạảãằắặẳẵầấậẩẫềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/g) || []).length;
    return viChars >= 4;
}

function splitViSentences(paragraphs) {
    const sentences = [];
    for (const para of paragraphs) {
        const cleanPara = stripLeadingNewsPrefix(para);
        const parts = cleanPara
            .split(/(?<=[.!?…])\s+(?=[A-ZÀ-ỸĐ“"'(0-9])/u)
            .map((s) => normalizeNfc(s))
            .filter((s) => s.length >= 10);
        for (const s of parts) {
            sentences.push(s);
        }
    }
    return sentences;
}

function parseDmyDate(dateStr) {
    const m = String(dateStr || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!m) return null;
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1990 || year > 2035) return null;
    return {
        day,
        month,
        year,
        ym: year * 100 + month,
        formatted: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
        epochDay: Math.floor(Date.UTC(year, month - 1, day) / 86400000)
    };
}

function isWithinDateWindow(dateStr, minYm = 202510, maxYm = 202612) {
    const parsed = parseDmyDate(dateStr);
    if (!parsed) return false;
    return parsed.ym >= minYm && parsed.ym <= maxYm;
}

function extractDateFromHtml(html, h1EndIdx) {
    const metaIso = html.match(/<meta\b[^>]*property=["']article:published_time["'][^>]*content=["']([^"']+)["']/i)
        || html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']article:published_time["']/i)
        || html.match(/"datePublished"\s*:\s*"([^"]+)"/i);
    if (metaIso) {
        const isoMatch = metaIso[1].match(/(\d{4})-(\d{2})-(\d{2})/);
        if (isoMatch) {
            return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
        }
        const dmyMeta = metaIso[1].match(/(\d{1,2})\/(\d{1,2})\/(20\d{2})/);
        if (dmyMeta) {
            return `${dmyMeta[1].padStart(2, '0')}/${dmyMeta[2].padStart(2, '0')}/${dmyMeta[3]}`;
        }
    }

    if (h1EndIdx >= 0) {
        const headerSlice = stripTags(html.slice(Math.max(0, h1EndIdx - 300), Math.min(html.length, h1EndIdx + 1500)));
        const dmyHeader = headerSlice.match(/(\d{1,2}\/\d{1,2}\/20\d{2})/);
        if (dmyHeader) return dmyHeader[1];
    }

    const safePrefix = html.split(/Không được sao chép|Giấy phép báo Điện tử|Giấy phép số/i)[0] || html;
    const dmyFallback = stripTags(safePrefix.slice(0, 18000)).match(/(\d{1,2}\/\d{1,2}\/202[4-7])/);
    return dmyFallback ? dmyFallback[1] : '';
}

function isWafOrBlocked(resStatus, htmlText, headers) {
    if (resStatus === 403 || resStatus === 429 || resStatus === 401) {
        return `HTTP ${resStatus}`;
    }
    const cf = headers?.get?.('cf-mitigated') || '';
    if (cf) return `WAF cf-mitigated: ${cf}`;
    const snippet = (htmlText || '').slice(0, 2500).toLowerCase();
    if (snippet.includes('just a moment...') || snippet.includes('cf-browser-verification') || snippet.includes('g-recaptcha') && !snippet.includes('baodientuvov')) {
        return 'WAF challenge page';
    }
    return '';
}

async function fetchWithTimeout(url, timeoutMs = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            redirect: 'follow',
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.5'
            }
        });
        const buf = Buffer.from(await res.arrayBuffer());
        const text = buf.toString('utf8');
        const blockedReason = isWafOrBlocked(res.status, text, res.headers);
        return {
            ok: res.ok && !blockedReason,
            status: res.status,
            finalUrl: res.url,
            blockedReason,
            text
        };
    } finally {
        clearTimeout(timer);
    }
}

function cleanCanonicalUrl(raw, baseUrl) {
    try {
        const u = new URL(raw, baseUrl);
        u.hash = '';
        return u.toString();
    } catch {
        return '';
    }
}

function isValidVov4ViArticleUrl(urlStr) {
    try {
        const u = new URL(urlStr);
        if (u.hostname !== 'vov4.vov.vn') return false;
        const parts = u.pathname.split('/').filter(Boolean);
        if (parts.length < 2) return false;
        if (ETHNIC_VOV4_PREFIXES.has(parts[0].toLowerCase())) return false;
        return /\-\d+\.vov4$/i.test(u.pathname);
    } catch {
        return false;
    }
}

function isValidVovVnArticleUrl(urlStr) {
    try {
        const u = new URL(urlStr);
        if (u.hostname !== 'vov.vn') return false;
        const p = u.pathname.toLowerCase();
        if (p.startsWith('/emagazine') || p.startsWith('/multimedia') || p.startsWith('/podcast') || p.startsWith('/video')) {
            return false;
        }
        return /(?:-post\d+|\-\d+)\.vov$/i.test(p);
    } catch {
        return false;
    }
}

function extractArticleUrlsAndNextPage(html, pageUrl) {
    const urls = [];
    const seen = new Set();
    const hrefRegex = /href=["']([^"']+)["']/gi;
    let m;
    while ((m = hrefRegex.exec(html)) !== null) {
        const abs = cleanCanonicalUrl(m[1], pageUrl);
        if (!abs) continue;
        const baseNoQuery = abs.split('?')[0];
        if (isValidVov4ViArticleUrl(baseNoQuery) || isValidVovVnArticleUrl(baseNoQuery)) {
            if (!seen.has(baseNoQuery)) {
                seen.add(baseNoQuery);
                urls.push(baseNoQuery);
            }
        }
    }
    return urls;
}

function discoverVov4HomeCategories(html) {
    const cats = new Set(SEED_VOV4_VI_CATEGORIES);
    const hrefRegex = /href=["'](?:https:\/\/vov4\.vov\.vn)?\/([a-z0-9-]+)["']/gi;
    let m;
    while ((m = hrefRegex.exec(html)) !== null) {
        const slug = m[1].toLowerCase();
        if (slug && !ETHNIC_VOV4_PREFIXES.has(slug)) {
            cats.add(slug);
        }
    }
    return [...cats];
}

function parseViArticle(html, url) {
    const isVov4 = url.includes('vov4.vov.vn');
    const idMatch = url.match(/(?:-post|-)(\d+)\.(?:vov4|vov)$/i);
    const articleId = idMatch ? idMatch[1] : url;

    const h1Match = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    const h1EndIdx = h1Match ? h1Match.index + h1Match[0].length : -1;
    const ogTitleMatch = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([\s\S]*?)["']/i)
        || html.match(/<meta\b[^>]*content=["']([\s\S]*?)["'][^>]*property=["']og:title["']/i);
    const titleTagMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    const title = stripTags(h1Match?.[1] || ogTitleMatch?.[1] || titleTagMatch?.[1] || '')
        .replace(/\s*\|\s*(?:VOV4(?:\.VOV\.VN)?|VOV\.VN|BÁO ĐIỆN TỬ VOV).*$/i, '')
        .trim();

    const date = extractDateFromHtml(html, h1EndIdx);

    const ogDescMatch = html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([\s\S]*?)["']/i)
        || html.match(/<meta\b[^>]*content=["']([\s\S]*?)["'][^>]*property=["']og:description["']/i)
        || html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([\s\S]*?)["']/i);
    const sapoMatch = html.match(/<(?:h2|div|p)\b[^>]*class=["'][^"']*(?:sapo|lead|article-sapo|field--name-field-sapo)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h2|div|p)>/i);
    const leadRaw = stripLeadingNewsPrefix(stripTags(sapoMatch?.[1] || ogDescMatch?.[1] || ''));
    const lead = isViBoilerplateParagraph(leadRaw) ? '' : leadRaw;

    const relatedUrls = [];
    const relSliceIdx = html.search(/Tin liên quan|TIN CÙNG CHUYÊN MỤC|class=["'][^"']*related/i);
    if (relSliceIdx >= 0) {
        const relLinks = extractArticleUrlsAndNextPage(html.slice(relSliceIdx, relSliceIdx + 25000), url);
        for (const r of relLinks.slice(0, 8)) relatedUrls.push(r);
    }

    const bodyStart = h1EndIdx >= 0 ? h1EndIdx : 0;
    let bodyHtml = html.slice(bodyStart)
        .replace(/<aside\b[\s\S]*?<\/aside>/gi, ' ')
        .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ');
    const bodyContainerMatch = bodyHtml.match(/<div\b[^>]*class=["'][^"']*(?:article-body|article__body|detail-content|field--name-body|text-long|cms-body|main-content-detail)[^"']*["'][^>]*>([\s\S]*)/i);
    if (bodyContainerMatch) {
        bodyHtml = bodyContainerMatch[1];
    } else {
        const artMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
        if (artMatch) bodyHtml = artMatch[1].replace(/<aside\b[\s\S]*?<\/aside>/gi, ' ');
    }

    const stopMarker = bodyHtml.search(/>Tin liên quan<|>TIN CÙNG CHUYÊN MỤC<|>Viết bình luận<|Chọn VOV làm nguồn ưu tiên|Mời quý độc giả theo dõi|class=["'][^"']*(?:box-comment|comment-box|article-tags|box-tags)[^"']*["']/i);
    if (stopMarker > 250) {
        bodyHtml = bodyHtml.slice(0, stopMarker);
    }

    const rawParagraphs = [];
    const pRegex = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
    let pm;
    while ((pm = pRegex.exec(bodyHtml)) !== null) {
        const rawText = stripTags(pm[1]);
        if (lead && /^(?:VOV(?:\.VN|4(?:\.VOV\.VN)?)?|\[VOV4?\])\s*[-–—:]/i.test(rawText) && rawText.toLowerCase() !== lead.toLowerCase()) {
            continue;
        }
        const clean = stripLeadingNewsPrefix(rawText);
        if (!isViBoilerplateParagraph(clean)) {
            rawParagraphs.push(clean);
        }
    }

    const paragraphs = [];
    const seen = new Set();
    if (lead) {
        const k = lead.toLowerCase();
        seen.add(k);
        paragraphs.push(lead);
    }
    for (const p of rawParagraphs) {
        const k = p.toLowerCase();
        if (!seen.has(k)) {
            seen.add(k);
            paragraphs.push(p);
        }
    }

    const sentences = splitViSentences(paragraphs);
    const wordCount = paragraphs.join(' ').split(/\s+/).filter(Boolean).length;

    let category = 'khac';
    try {
        const parts = new URL(url).pathname.split('/').filter(Boolean);
        if (parts.length >= 2) category = parts[0];
    } catch {
    }

    return {
        url,
        articleId,
        source: isVov4 ? 'vov4.vov.vn' : 'vov.vn',
        category,
        title,
        date,
        lead: lead || paragraphs[0] || '',
        paragraphs,
        sentences,
        wordCount,
        relatedUrls
    };
}

function buildSeedTagAndSectionFeeds(vov4Categories) {
    const feeds = [];
    const seen = new Set();
    const pushFeed = (url, priority, round, kind) => {
        if (!seen.has(url)) {
            seen.add(url);
            feeds.push({ url, priority, round, kind });
        }
    };

    pushFeed('https://vov4.vov.vn/', 1, 0, 'vov4_home');
    for (let p = 0; p < 8; p += 1) {
        for (const cat of vov4Categories) {
            const url = p === 0 ? `https://vov4.vov.vn/${cat}` : `https://vov4.vov.vn/${cat}?page=${p}`;
            pushFeed(url, 1, p, `vov4_cat:${cat}`);
        }
    }

    for (let p = 0; p < 4; p += 1) {
        for (const tag of VOV4_VI_TAGS) {
            const enc = encodeURIComponent(tag).replace(/%20/g, '+');
            const url = p === 0 ? `https://vov4.vov.vn/tag/${enc}` : `https://vov4.vov.vn/tag/${enc}?page=${p}`;
            pushFeed(url, 1, p, `vov4_tag:${tag}`);
        }
    }

    const tagPageOffsets = [1, 2, 3, 4, 5, 6, 8, 10, 14, 18, 24, 30];
    for (let idx = 0; idx < tagPageOffsets.length; idx += 1) {
        const p = tagPageOffsets[idx];
        for (const tag of VOV_VN_REGIONAL_TAGS) {
            const url = p === 1 ? `https://vov.vn/tag/${tag}` : `https://vov.vn/tag/${tag}?page=${p}`;
            pushFeed(url, 2, idx, `vov_tag:${tag}`);
        }
    }

    for (let p = 0; p < 5; p += 1) {
        for (const sec of VOV_VN_SECTIONS) {
            const url = p === 0 ? `https://vov.vn/${sec}` : `https://vov.vn/${sec}?page=${p}`;
            pushFeed(url, 3, p, `vov_sec:${sec}`);
        }
    }

    return feeds.sort((a, b) => (a.round - b.round) || (a.priority - b.priority));
}

export async function fetchVovVietnameseCorpus(options = {}) {
    const cacheDir = options.cacheDir || DEFAULT_CACHE_DIR;
    const outPath = options.outPath || path.join(cacheDir, 'vov_vi_articles.json');
    const maxArticles = Math.max(10, Number(options.maxArticles) || 1400);
    const delayMs = Math.max(0, Number(options.delayMs ?? 80));
    const concurrency = Math.min(6, Math.max(1, Number(options.concurrency) || 6));
    const timeoutMs = Math.max(3000, Number(options.timeoutMs) || 12000);
    const minYm = Number(options.minYm) || 202510;
    const maxYm = Number(options.maxYm) || 202612;
    const timeBudgetMs = Math.max(30000, Number(options.timeBudgetMs) || 175000);
    const startedAt = Date.now();

    const blockedEndpoints = [];
    const blockedSet = new Set();
    const recordBlocked = (url, status, reason) => {
        if (!blockedSet.has(url)) {
            blockedSet.add(url);
            blockedEndpoints.push({ url, status, reason });
        }
    };

    let discoveredVov4Categories = [...SEED_VOV4_VI_CATEGORIES];
    try {
        const homeRes = await fetchWithTimeout('https://vov4.vov.vn/', timeoutMs);
        if (homeRes.ok) {
            discoveredVov4Categories = discoverVov4HomeCategories(homeRes.text);
        } else if (homeRes.blockedReason) {
            recordBlocked('https://vov4.vov.vn/', homeRes.status, homeRes.blockedReason);
        }
    } catch (err) {
        recordBlocked('https://vov4.vov.vn/', 0, err?.message || 'network error');
    }

    const feeds = buildSeedTagAndSectionFeeds(discoveredVov4Categories);
    const urlPriorityMap = new Map();
    const feedSeenPerPrefix = new Map();
    let listingPagesFetched = 0;

    for (let i = 0; i < feeds.length; i += concurrency) {
        if ((listingPagesFetched >= 150 && urlPriorityMap.size >= maxArticles * 1.35) || Date.now() - startedAt > 24000) break;
        const batch = feeds.slice(i, i + concurrency);
        const results = await Promise.all(batch.map(async (f) => {
            try {
                const res = await fetchWithTimeout(f.url, timeoutMs);
                return { feed: f, res };
            } catch (err) {
                return { feed: f, err: err?.message || 'fetch error' };
            }
        }));
        listingPagesFetched += batch.length;

        for (const item of results) {
            if (item.err) continue;
            if (item.res.blockedReason) {
                recordBlocked(item.feed.url, item.res.status, item.res.blockedReason);
                continue;
            }
            if (!item.res.ok) continue;
            const found = extractArticleUrlsAndNextPage(item.res.text, item.feed.url);
            let addedForFeed = 0;
            const prefixKey = item.feed.kind;
            let prefixSeen = feedSeenPerPrefix.get(prefixKey);
            if (!prefixSeen) {
                prefixSeen = new Set();
                feedSeenPerPrefix.set(prefixKey, prefixSeen);
            }
            for (const u of found) {
                if (!prefixSeen.has(u)) {
                    prefixSeen.add(u);
                    addedForFeed += 1;
                }
                const prev = urlPriorityMap.get(u);
                if (!prev || item.feed.priority < prev.priority) {
                    urlPriorityMap.set(u, { url: u, priority: item.feed.priority, sourceHint: prefixKey });
                }
            }
        }
        if (delayMs > 0) await sleep(delayMs);
    }

    const force = Boolean(options.force);
    const articles = [];
    const seenArticleIds = new Set();
    const existingUrls = new Set();
    let vov4ViCount = 0;
    let vovVnCount = 0;

    if (!force && fs.existsSync(outPath)) {
        try {
            const cached = JSON.parse(fs.readFileSync(outPath, 'utf8'));
            if (Array.isArray(cached?.articles)) {
                for (const art of cached.articles) {
                    if (!art || !art.url || !art.title || !Array.isArray(art.paragraphs) || art.paragraphs.length === 0) continue;
                    if (art.date && !isWithinDateWindow(art.date, minYm, maxYm)) continue;
                    const dedupKey = `${art.source}:${art.articleId}`;
                    if (seenArticleIds.has(dedupKey)) continue;
                    seenArticleIds.add(dedupKey);
                    existingUrls.add(art.url);
                    articles.push(art);
                    if (art.source === 'vov4.vov.vn') vov4ViCount += 1;
                    else vovVnCount += 1;
                }
            }
        } catch {
        }
    }

    const sortedCandidates = [...urlPriorityMap.values()]
        .filter((item) => !existingUrls.has(item.url))
        .sort((a, b) => {
            if (a.priority !== b.priority) return a.priority - b.priority;
            const idA = Number((a.url.match(/(?:-post|-)(\d+)\.(?:vov4|vov)$/i) || [])[1] || 0);
            const idB = Number((b.url.match(/(?:-post|-)(\d+)\.(?:vov4|vov)$/i) || [])[1] || 0);
            return idB - idA;
        });

    const remainingNeeded = Math.max(0, maxArticles - articles.length);
    const targetQueueSize = remainingNeeded === 0 ? 0 : Math.min(sortedCandidates.length, Math.max(200, Math.round(remainingNeeded * 1.9)));
    const queue = sortedCandidates.slice(0, targetQueueSize);
    const queuedSet = new Set([...existingUrls, ...queue.map((x) => x.url)]);
    let articlesAttempted = 0;
    let fetchFailures = 0;
    let filteredOutsideWindow = 0;
    const regionRegex = /(?:đắk lắk|gia lai|lâm đồng|khánh hòa|quảng ngãi|kon tum|tây nguyên|xơ đăng|vân phong|quy nhơn|lê minh hưng|tô lâm|trần thanh mẫn)/i;

    for (let i = 0; i < queue.length && articles.length < maxArticles; i += concurrency) {
        if (Date.now() - startedAt > timeBudgetMs) break;
        const batch = queue.slice(i, i + concurrency);
        const results = await Promise.all(batch.map(async (item) => {
            try {
                const res = await fetchWithTimeout(item.url, timeoutMs);
                return { item, res };
            } catch (err) {
                return { item, err: err?.message || 'fetch error' };
            }
        }));
        articlesAttempted += batch.length;

        for (const r of results) {
            if (r.err) {
                fetchFailures += 1;
                continue;
            }
            if (r.res.blockedReason) {
                recordBlocked(r.item.url, r.res.status, r.res.blockedReason);
                continue;
            }
            if (!r.res.ok) {
                fetchFailures += 1;
                continue;
            }
            const parsed = parseViArticle(r.res.text, r.res.finalUrl || r.item.url);
            if (!parsed.title || parsed.paragraphs.length === 0) continue;
            const fullText = `${parsed.title} ${parsed.paragraphs.join(' ')}`;
            if (!looksVietnameseArticleText(fullText)) continue;

            if (parsed.date && !isWithinDateWindow(parsed.date, minYm, maxYm)) {
                filteredOutsideWindow += 1;
                continue;
            }

            const dedupKey = `${parsed.source}:${parsed.articleId}`;
            if (seenArticleIds.has(dedupKey)) continue;
            seenArticleIds.add(dedupKey);
            existingUrls.add(parsed.url);

            if (regionRegex.test(fullText) && queue.length < Math.max(150, remainingNeeded * 1.55)) {
                for (const relUrl of parsed.relatedUrls) {
                    if (!queuedSet.has(relUrl)) {
                        queuedSet.add(relUrl);
                        queue.push({ url: relUrl, priority: 1, sourceHint: 'related' });
                    }
                }
            }

            const { relatedUrls: _drop, ...cleanArticle } = parsed;
            articles.push(cleanArticle);
            if (cleanArticle.source === 'vov4.vov.vn') vov4ViCount += 1;
            else vovVnCount += 1;
        }
        if (delayMs > 0) await sleep(delayMs);
    }

    const payload = {
        fetchedAt: new Date().toISOString(),
        dateWindow: { minYm, maxYm },
        discoveredVov4Categories,
        blockedEndpoints,
        crawlStats: {
            listingPagesFetched,
            candidateUrlsDiscovered: urlPriorityMap.size,
            articlesAttempted,
            fetchFailures,
            filteredOutsideWindow,
            vov4ViCount,
            vovVnCount,
            elapsedMs: Date.now() - startedAt
        },
        totalArticles: articles.length,
        articles
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(payload, null, 2).normalize('NFC'), 'utf8');
    return payload;
}

function normalizeAsciiVi(text) {
    return normalizeNfc(text)
        .replace(/ƀ/g, 'b')
        .replace(/Ƀ/g, 'B')
        .replace(/[’‘`]/g, "'")
        .toLowerCase()
        .replace(/đ/g, 'd')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function cleanXdTextForAlignment(text) {
    return normalizeNfc(text)
        .replace(/[’‘`]/g, "'")
        .replace(/^VOV4?(?:\.VOV\.VN)?\.?\s*(?:Xơ\s*Đăng)?\s*[-–—:]\s*/iu, '')
        .replace(/^XODANG\.VOV\.VN\s*[-–—:]\s*/i, '')
        .trim();
}

function cleanXdSentences(art) {
    const raw = Array.isArray(art.sentences) && art.sentences.length > 0
        ? art.sentences
        : (Array.isArray(art.paragraphs) ? art.paragraphs : []);
    const out = [];
    for (const s of raw) {
        const cleaned = cleanXdTextForAlignment(s);
        if (!cleaned || cleaned.length < 8) continue;
        if (/^[“"']?(?:Troăng nếo troh a pơlê|Tăm K’Jồng ki khên tơnôu|Koan hai gê̆ ta chiâng yŏ vi|Tơdroăng nếo ai\s*[–-])/i.test(cleaned) && /\d{2}\/\d{2}\/20\d{2}$/.test(cleaned)) {
            continue;
        }
        out.push(cleaned);
    }
    return out;
}

function resolveXdArticleDate(art) {
    const direct = parseDmyDate(art.date);
    if (direct && direct.year >= 2020) return direct;
    const bodyHead = `${art.lead || ''} ${(art.paragraphs || [])[0] || ''}`;
    const matches = [...bodyHead.matchAll(/(\d{1,2}\/\d{1,2}\/202[0-9])/g)];
    for (const m of matches) {
        const cand = parseDmyDate(m[1]);
        if (cand && cand.year >= 2020) return cand;
    }
    return null;
}

function isTrivialYear(numStr) {
    if (!/^\d{4}$/.test(numStr)) return false;
    const n = Number(numStr);
    return n >= 1940 && n <= 2050;
}

function extractAnchors(text, isXd = false) {
    const anchors = new Map();
    const addAnchor = (key, tier, weight) => {
        const prev = anchors.get(key);
        if (!prev || weight > prev.weight) {
            anchors.set(key, { key, tier, weight });
        }
    };

    const normalizedText = normalizeNfc(text).replace(/[’‘`]/g, "'");
    const maskedDateText = normalizedText
        .replace(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g, ' ')
        .replace(/\b\d{1,2}\/\d{1,2}\b/g, ' ');

    const pctRegex = /\b(\d+(?:[.,]\d+)?)\s*%/g;
    let m;
    while ((m = pctRegex.exec(maskedDateText)) !== null) {
        const num = m[1].replace(',', '.');
        const val = Number(num);
        if (Number.isFinite(val)) {
            const isWeakPct = val === 100 || val === 50 || val === 10;
            addAnchor(`pct:${num}`, isWeakPct ? 'medium' : 'specific', isWeakPct ? 1.5 : 4.5);
        }
    }

    const docCodeRegex = /\b(\d+\/\d{4}(?:\/[A-ZĐ-]+)?|APEC\s+202[4-9]|[A-Z]\d{2,3}|[A-Z]\d|GRDP|AIPA|IFFE|ADB|WHO|UNICEF|UNESCO|OCOP|KPI|ARV|FDI|HIV\/AIDS)\b/g;
    while ((m = docCodeRegex.exec(normalizedText)) !== null) {
        const code = m[1].toLowerCase().replace(/\s+/g, ' ');
        if (code === 'ocop' || code === 'kpi') {
            addAnchor(`code:${code}`, 'medium', 1.6);
        } else {
            addAnchor(`code:${code}`, 'specific', 4.2);
        }
    }

    const numRegex = /(?:^|[^\p{L}\p{N}])(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+,\d+|\d{2,})(?=$|[^\p{L}\p{N}])/gu;
    while ((m = numRegex.exec(maskedDateText)) !== null) {
        const raw = m[1];
        if (raw.includes('.') && /^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
            const canonical = raw.replace(/\./g, '');
            addAnchor(`num:${canonical}`, 'specific', 4.5);
        } else if (raw.includes(',')) {
            const canonical = raw.replace(',', '.');
            addAnchor(`num:${canonical}`, 'specific', 4.0);
        } else if (/^\d+$/.test(raw)) {
            if (isTrivialYear(raw)) continue;
            const n = Number(raw);
            if (n >= 100) {
                addAnchor(`num:${raw}`, 'specific', 4.0);
            } else if (n >= 15) {
                addAnchor(`num:${raw}`, 'medium', 2.0);
            }
        }
    }

    if (isXd) {
        const xdScaledNumRegex = /\b(\d+(?:[.,]\d+)?)\s+(rơtal|rơtuh|rơpâu)\b/gi;
        while ((m = xdScaledNumRegex.exec(maskedDateText)) !== null) {
            const base = Number(m[1].replace(',', '.'));
            const unit = m[2].toLowerCase();
            if (!Number.isFinite(base)) continue;
            if (unit === 'rơpâu') {
                const scaled = Math.round(base * 1000);
                addAnchor(`num:${scaled}`, 'specific', 4.5);
            } else if (unit === 'rơtal' && base >= 15) {
                addAnchor(`num:${m[1].replace(',', '.')}`, 'specific', 4.0);
            }
        }
    }

    const capTokenRe = /(?:^|[\s(“"'"‘,:;-])((?:[A-ZÀ-ỸĐɃ][a-zà-ỹđơưăâêôƀ'’-]{1,}|[A-ZĐ]{2,})(?:\s+(?:[A-ZÀ-ỸĐɃ][a-zà-ỹđơưăâêôƀ'’-]{1,}|[A-ZĐ]{2,})){1,3})/gu;
    while ((m = capTokenRe.exec(normalizedText)) !== null) {
        const span = m[1].trim();
        const words = span.split(/\s+/);
        while (words.length > 0 && STOPWORD_CAPITAL_NFCS.has(words[0].toLowerCase())) {
            words.shift();
        }
        while (words.length > 0 && STOPWORD_CAPITAL_NFCS.has(words[words.length - 1].toLowerCase())) {
            words.pop();
        }
        if (words.length < 2) continue;
        const asciiSpan = normalizeAsciiVi(words.join(' ')).replace(/['’`-]/g, '');
        if (!asciiSpan || asciiSpan.length < 4) continue;
        const mapped = CROSS_LINGUAL_EQUIV.get(asciiSpan) || asciiSpan;
        if (PROVINCE_MACRO_ANCHORS.has(mapped)) {
            addAnchor(`loc:${mapped}`, 'macro', 1.2);
        } else if (LEADER_PERSON_ANCHORS.has(mapped)) {
            addAnchor(`leader:${mapped}`, 'leader', 2.2);
        } else {
            addAnchor(`ent:${mapped}`, 'specific', words.length >= 3 ? 4.2 : 3.5);
        }
    }

    const asciiLower = normalizeAsciiVi(normalizedText);
    for (const macro of PROVINCE_MACRO_ANCHORS) {
        if (macro.length >= 5 && asciiLower.includes(macro)) {
            const canonical = CROSS_LINGUAL_EQUIV.get(macro) || macro;
            addAnchor(`loc:${canonical}`, 'macro', 1.2);
        }
    }
    for (const [xdAlias, viCanon] of CROSS_LINGUAL_EQUIV.entries()) {
        const re = new RegExp(`(?:^|[^a-z0-9])${xdAlias}(?:$|[^a-z0-9])`);
        if (re.test(asciiLower)) {
            if (PROVINCE_MACRO_ANCHORS.has(viCanon)) {
                addAnchor(`loc:${viCanon}`, 'macro', 1.2);
            } else {
                addAnchor(`ent:${viCanon}`, 'specific', 3.4);
            }
        }
    }

    return anchors;
}

function tokenizeXdWordsPreserveGlottal(text) {
    const cleaned = normalizeNfc(text)
        .replace(/[’‘`]/g, "'")
        .replace(/ƀ/g, "'b")
        .replace(/Ƀ/g, "'B")
        .toLowerCase();
    const matches = cleaned.match(/[']?[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu) || [];
    return matches
        .map((t) => t.replace(/^[-]+|[-']+$/g, ''))
        .filter((t) => t && !/^\d+$/.test(t));
}

function tokenizeViRawWords(text) {
    const cleaned = normalizeNfc(text).toLowerCase();
    const matches = cleaned.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) || [];
    return matches.filter((t) => t && !/^\d+$/.test(t));
}

function loadDictionaryResources(xlsxPath) {
    const wb = readXlsxWorkbook(xlsxPath);
    const vocabRows = wb.sheets.get('Tu_Vung_Viet_Xo_Dang') || [];
    const phraseRows = wb.sheets.get('Cum_Tu_Va_Thuat_Ngu_VOV4') || [];

    const knownSingleXd = new Set();
    const knownAnyXd = new Set();
    const seedXdToViTokens = new Map();

    const addSeed = (xdKey, viTokens) => {
        if (!xdKey || viTokens.length === 0) return;
        let set = seedXdToViTokens.get(xdKey);
        if (!set) {
            set = new Set();
            seedXdToViTokens.set(xdKey, set);
        }
        for (const vt of viTokens) set.add(vt);
    };

    for (let i = 1; i < vocabRows.length; i += 1) {
        const r = vocabRows[i];
        const viRaw = normalizeNfc(r[1] ?? '');
        if (!viRaw) continue;
        const viClean = stripParentheticalNotes(viRaw);
        const viToks = tokenizeViRawWords(viClean).filter((t) => !VI_RAW_STOPWORDS.has(t) && t.length >= 2);

        for (const colIdx of [2, 3, 4]) {
            const xdCell = stripParentheticalNotes(r[colIdx] ?? '');
            if (!xdCell) continue;
            for (const alt of xdCell.split(/[\/;,]/)) {
                const glottalToks = tokenizeXdWordsPreserveGlottal(alt);
                const stdToks = tokenizeXoDang(alt);
                for (const t of [...glottalToks, ...stdToks]) {
                    const vars = normalizeXoDangVariants(t);
                    for (const k of [vars.exact, vars.orthographyUnified, vars.dialectUnified]) {
                        if (k) {
                            knownAnyXd.add(k);
                            if (glottalToks.length === 1 || stdToks.length === 1) {
                                knownSingleXd.add(k);
                            }
                            if (viToks.length > 0 && glottalToks.length <= 2) {
                                addSeed(k, viToks);
                            }
                        }
                    }
                }
            }
        }
    }

    const vov4Phrases = [];
    const seenPhrase = new Set();
    for (let i = 1; i < phraseRows.length; i += 1) {
        const r = phraseRows[i];
        const phrase = normalizeNfc(r[1] ?? '');
        if (!phrase) continue;
        const toks = tokenizeXoDang(phrase);
        if (toks.length < 2) continue;
        const key = toks.join(' ');
        if (seenPhrase.has(key)) continue;
        seenPhrase.add(key);
        vov4Phrases.push({
            phrase,
            tokensKey: key,
            tokenCount: toks.length,
            corpusTotalFreq: Number(r[3] ?? 0) || 0,
            semanticGroup: normalizeNfc(r[5] ?? '')
        });
    }

    return {
        knownSingleXd,
        knownAnyXd,
        seedXdToViTokens,
        vov4Phrases
    };
}

function getProjectedViSet(xdText, seedXdToViTokens) {
    const projected = new Set();
    const toks = [...tokenizeXdWordsPreserveGlottal(xdText), ...tokenizeXoDang(xdText)];
    for (const t of toks) {
        if (XD_FUNCTION_SKIP.has(t)) continue;
        const vars = normalizeXoDangVariants(t);
        for (const k of [vars.exact, vars.orthographyUnified, vars.dialectUnified]) {
            const mapped = seedXdToViTokens.get(k);
            if (mapped) {
                for (const vt of mapped) projected.add(vt);
            }
        }
    }
    return projected;
}

function computeSeedLexicalSimilarity(xdText, viText, seedXdToViTokens) {
    const projected = getProjectedViSet(xdText, seedXdToViTokens);
    if (projected.size === 0) return 0;
    const viToks = new Set(tokenizeViRawWords(viText).filter((t) => !VI_RAW_STOPWORDS.has(t) && t.length >= 2));
    if (viToks.size === 0) return 0;
    let hits = 0;
    for (const vt of viToks) {
        if (projected.has(vt)) hits += 1;
    }
    const denom = Math.min(viToks.size, Math.max(4, Math.round(projected.size * 0.6)));
    return hits / denom;
}

function alignSentencesForPair(xdSents, viSents, xdAnchorsList, viAnchorsList, seedXdToViTokens) {
    const n = xdSents.length;
    const m = viSents.length;
    if (n === 0 || m === 0) return [];

    const scoreMatrix = Array.from({ length: n }, () => Array(m).fill(-1));
    const sharedMatrix = Array.from({ length: n }, () => Array(m).fill(null));
    const ratioMatrix = Array.from({ length: n }, () => Array(m).fill(0));

    for (let i = 0; i < n; i += 1) {
        const xdWords = xdSents[i].split(/\s+/).filter(Boolean).length;
        const xdAnc = xdAnchorsList[i];
        const xdPos = n > 1 ? i / (n - 1) : 0;

        for (let j = 0; j < m; j += 1) {
            const viWords = viSents[j].split(/\s+/).filter(Boolean).length;
            if (xdWords < 4 || viWords < 4) continue;
            const ratio = xdWords / viWords;
            if (ratio < 0.45 || ratio > 2.3) continue;

            const viAnc = viAnchorsList[j];
            const shared = [];
            let anchorBonus = 0;
            for (const [k, aInfo] of xdAnc.entries()) {
                if (viAnc.has(k)) {
                    shared.push(k);
                    anchorBonus += aInfo.tier === 'specific' ? 4.2 : (aInfo.tier === 'leader' ? 2.2 : 1.0);
                }
            }

            const lexScore = computeSeedLexicalSimilarity(xdSents[i], viSents[j], seedXdToViTokens);
            const viPos = m > 1 ? j / (m - 1) : 0;
            const posSim = Math.max(0, 1 - Math.abs(xdPos - viPos));
            const leadBoost = (i === 0 && j === 0) ? 2.0 : 0;
            const total = anchorBonus + lexScore * 5.0 + posSim * 1.1 + leadBoost;

            if (shared.some((k) => xdAnc.get(k)?.tier === 'specific') || lexScore >= 0.24 || (i === 0 && j === 0 && lexScore >= 0.12)) {
                scoreMatrix[i][j] = total;
                sharedMatrix[i][j] = shared;
                ratioMatrix[i][j] = Number(ratio.toFixed(3));
            }
        }
    }

    const dp = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
    const choice = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));

    for (let i = 1; i <= n; i += 1) {
        for (let j = 1; j <= m; j += 1) {
            let best = dp[i - 1][j];
            let act = 1;
            if (dp[i][j - 1] > best) {
                best = dp[i][j - 1];
                act = 2;
            }
            const pairScore = scoreMatrix[i - 1][j - 1];
            if (pairScore > 0 && dp[i - 1][j - 1] + pairScore > best) {
                best = dp[i - 1][j - 1] + pairScore;
                act = 3;
            }
            dp[i][j] = best;
            choice[i][j] = act;
        }
    }

    const aligned = [];
    let ci = n;
    let cj = m;
    while (ci > 0 && cj > 0) {
        const act = choice[ci][cj];
        if (act === 3) {
            aligned.push({
                xdIndex: ci - 1,
                viIndex: cj - 1,
                xd: xdSents[ci - 1],
                vi: viSents[cj - 1],
                score: Number(scoreMatrix[ci - 1][cj - 1].toFixed(3)),
                lengthRatio: ratioMatrix[ci - 1][cj - 1],
                sharedAnchors: sharedMatrix[ci - 1][cj - 1] || []
            });
            ci -= 1;
            cj -= 1;
        } else if (act === 1) {
            ci -= 1;
        } else {
            cj -= 1;
        }
    }
    return aligned.reverse();
}

function extractViNgrams(viText, maxN = 2) {
    const clauses = normalizeNfc(viText)
        .replace(/[“”"‘’'()\[\]–—]/g, ' ')
        .split(/[,.;:!?/]+/);
    const candidates = new Set();
    const tokenPositions = new Map();
    let offset = 0;

    for (const clause of clauses) {
        const rawToks = clause.toLowerCase().match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) || [];
        const cleanToks = rawToks.filter((t) => t && !/^\d+(?:[.,]\d+)?%?$/.test(t));
        for (let i = 0; i < cleanToks.length; i += 1) {
            for (let n = 1; n <= maxN; n += 1) {
                if (i + n > cleanToks.length) continue;
                const slice = cleanToks.slice(i, i + n);
                if (VI_RAW_STOPWORDS.has(slice[0]) || VI_RAW_STOPWORDS.has(slice[slice.length - 1])) continue;
                if (slice.every((w) => w.length <= 1 || VI_RAW_STOPWORDS.has(w))) continue;
                const term = slice.join(' ');
                if (term.length < 2) continue;
                candidates.add(term);
                if (!tokenPositions.has(term)) {
                    tokenPositions.set(term, offset + i);
                }
            }
        }
        offset += cleanToks.length;
    }

    return {
        candidates: [...candidates],
        tokenPositions,
        totalLength: Math.max(1, offset)
    };
}

function isCapitalizedTokenInCorpus(xdText, targetWord) {
    const words = xdText.split(/\s+/);
    let capCount = 0;
    let totalCount = 0;
    for (let i = 0; i < words.length; i += 1) {
        const w = words[i].replace(/^[“"‘'(]+|[”"’'),.!?:;]+$/g, '');
        if (!w) continue;
        const low = w.toLowerCase().replace(/[’‘`]/g, "'").replace(/ƀ/g, "'b");
        if (low === targetWord) {
            totalCount += 1;
            if (i > 0 && /^[A-ZÀ-ỸĐɃ]/.test(w)) {
                capCount += 1;
            }
        }
    }
    return { capCount, totalCount };
}

function induceAlignmentsForTargets(parallelUnits, targetExtractor, options) {
    const {
        minArticles = 2,
        minCooc = 2,
        viMaxN = 2,
        seedXdToViTokens,
        properNounSkewMap = null
    } = options;

    const totalUnits = parallelUnits.length;
    if (totalUnits === 0) return [];

    const unitViData = [];
    const viDocFreq = new Map();

    for (const unit of parallelUnits) {
        const viInfo = extractViNgrams(unit.vi, viMaxN);
        const explainedSet = new Set();
        const xdProj = getProjectedViSet(unit.xd, seedXdToViTokens);
        for (const vt of xdProj) explainedSet.add(vt);

        for (const cand of viInfo.candidates) {
            viDocFreq.set(cand, (viDocFreq.get(cand) || 0) + 1);
        }
        unitViData.push({
            ...viInfo,
            explainedSet
        });
    }

    const xdMap = new Map();

    for (let uIdx = 0; uIdx < totalUnits; uIdx += 1) {
        const unit = parallelUnits[uIdx];
        const viData = unitViData[uIdx];
        const targets = targetExtractor(unit);
        if (targets.length === 0) continue;

        for (const tInfo of targets) {
            const xdKey = tInfo.key;
            let entry = xdMap.get(xdKey);
            if (!entry) {
                entry = {
                    key: xdKey,
                    display: tInfo.display,
                    meta: tInfo.meta || null,
                    unitCount: 0,
                    articleIds: new Set(),
                    viStats: new Map(),
                    samples: []
                };
                xdMap.set(xdKey, entry);
            }
            entry.unitCount += 1;
            entry.articleIds.add(unit.xdArticleId);
            if (entry.samples.length < 15) {
                entry.samples.push({
                    xd: unit.xd,
                    vi: unit.vi,
                    xdUrl: unit.xdUrl,
                    viUrl: unit.viUrl,
                    xdArticleId: unit.xdArticleId
                });
            }

            const xdRelPos = tInfo.relPos;
            for (const viCand of viData.candidates) {
                const viWords = viCand.split(' ');
                const allExplained = viWords.every((w) => viData.explainedSet.has(w));
                const unexplainedWeight = allExplained ? 0.25 : 1.0;
                const viPos = (viData.tokenPositions.get(viCand) || 0) / viData.totalLength;
                const posScore = Math.max(0.2, 1 - Math.abs(xdRelPos - viPos));

                let vs = entry.viStats.get(viCand);
                if (!vs) {
                    vs = {
                        cooc: 0,
                        articles: new Set(),
                        weightSum: 0,
                        posWeightSum: 0
                    };
                    entry.viStats.set(viCand, vs);
                }
                vs.cooc += 1;
                vs.articles.add(unit.xdArticleId);
                vs.weightSum += unexplainedWeight;
                vs.posWeightSum += unexplainedWeight * posScore;
            }
        }
    }

    const results = [];
    for (const entry of xdMap.values()) {
        if (entry.articleIds.size < minArticles || entry.unitCount < minCooc) continue;
        if (properNounSkewMap) {
            const pStats = properNounSkewMap.get(entry.key);
            if (pStats && pStats.total >= 3 && pStats.cap / pStats.total >= 0.72) continue;
        }

        const xdSkel = stripToSkeleton(entry.display);
        const candidates = [];
        const xdWordsCount = entry.display.split(/\s+/).length;

        for (const [viCand, vs] of entry.viStats.entries()) {
            const artCooc = vs.articles.size;
            if (artCooc < minArticles || vs.cooc < minCooc) continue;
            const viSkel = stripToSkeleton(viCand);
            if (!viSkel || (xdSkel && xdSkel === viSkel)) continue;

            const dfV = viDocFreq.get(viCand) || vs.cooc;
            const dfX = entry.unitCount;
            const dice = (2 * vs.cooc) / (dfX + dfV);
            const pmi = Math.log2((vs.cooc * totalUnits) / (dfX * dfV));
            const pGivenX = vs.cooc / dfX;
            const unexplainedRatio = vs.weightSum / vs.cooc;
            const viWordsCount = viCand.split(' ').length;
            const lengthSim = 1 / (1 + 0.2 * Math.abs(viWordsCount - xdWordsCount));
            const compoundBonus = viWordsCount >= 2 ? 1.15 : 1.0;

            const rawScore = dice * (0.45 + 0.55 * Math.min(1, Math.max(0, pmi / 6))) * Math.sqrt(artCooc) * (0.55 + 0.45 * unexplainedRatio) * lengthSim * compoundBonus * (0.65 + 0.35 * pGivenX);

            if ((dice >= 0.16 && pmi >= 1.15) || (dice >= 0.30 && pmi >= 0.85)) {
                candidates.push({
                    vi: viCand,
                    artCooc,
                    cooc: vs.cooc,
                    dice,
                    pmi,
                    pGivenX,
                    score: rawScore
                });
            }
        }

        if (candidates.length === 0) continue;
        candidates.sort((a, b) => b.score - a.score);

        for (let i = 0; i < candidates.length; i += 1) {
            const c = candidates[i];
            if (c.vi.includes(' ')) continue;
            const strongerCompound = candidates.find((o) => o.vi.includes(' ') && o.vi.split(' ').includes(c.vi) && o.cooc >= c.cooc * 0.72 && o.score >= c.score * 0.85);
            if (strongerCompound) {
                c.score *= 0.65;
            }
        }
        candidates.sort((a, b) => b.score - a.score);

        const best = candidates[0];
        if (best.dice < 0.18 || best.artCooc < minArticles) continue;

        const bestTokens = new Set(best.vi.split(' '));
        const matchingSamples = entry.samples
            .filter((s) => {
                const low = s.vi.toLowerCase();
                return low.includes(best.vi) || [...bestTokens].every((t) => low.includes(t));
            })
            .slice(0, 3)
            .map(({ xdArticleId: _drop, ...rest }) => rest);

        const confidence = (best.artCooc >= 4 && best.dice >= 0.30 && best.pGivenX >= 0.40) ? 'high' : 'medium';

        results.push({
            key: entry.key,
            display: entry.display,
            meta: entry.meta,
            inducedVi: best.vi,
            alternativeVi: candidates.slice(1, 4).map((x) => `${x.vi} (${x.dice.toFixed(2)})`),
            matchedArticles: entry.articleIds.size,
            coocCount: best.cooc,
            xdDocFreq: entry.unitCount,
            score: Number(best.score.toFixed(3)),
            dice: Number(best.dice.toFixed(3)),
            pmi: Number(best.pmi.toFixed(3)),
            confidence,
            sampleSentences: matchingSamples.length > 0 ? matchingSamples : entry.samples.slice(0, 2).map(({ xdArticleId: _drop, ...rest }) => rest)
        });
    }

    return results.sort((a, b) => b.score - a.score);
}

export function alignVovParallelCorpora(options = {}) {
    const cacheDir = options.cacheDir || DEFAULT_CACHE_DIR;
    const vov4CorpusPath = options.vov4CorpusPath
        ? resolveVov4CorpusFile(options.vov4CorpusPath)
        : resolveVov4CorpusFile(cacheDir);
    const viArticlesPath = options.viArticlesPath || path.join(cacheDir, 'vov_vi_articles.json');
    const xlsxPath = options.xlsxPath || DEFAULT_XLSX_PATH;
    const outPath = options.outPath || path.join(cacheDir, 'extracted', 'vov_parallel_aligned.json');

    const viRaw = JSON.parse(fs.readFileSync(viArticlesPath, 'utf8'));
    const dict = loadDictionaryResources(xlsxPath);

    const xdPure = [];
    let xdTotalArticles = 0;
    let xdExcludedMultimedia = 0;
    forEachVov4ArticleSync(vov4CorpusPath, (art) => {
        xdTotalArticles += 1;
        const cat = normalizeNfc(art.category || '');
        if (EXCLUDED_XD_MULTIMEDIA_CATS.has(cat)) {
            xdExcludedMultimedia += 1;
            return;
        }
        const title = cleanXdTextForAlignment(art.title || '');
        const sentences = cleanXdSentences(art);
        if (!title && sentences.length === 0) return;
        const fullText = `${title}. ${sentences.join(' ')}`;
        xdPure.push({
            articleId: String(art.articleId || art.url || ''),
            url: normalizeNfc(art.url || ''),
            category: cat,
            title,
            dateObj: resolveXdArticleDate(art),
            dateStr: normalizeNfc(art.date || ''),
            sentences,
            anchors: extractAnchors(fullText, true)
        });
    });

    const viAll = Array.isArray(viRaw.articles) ? viRaw.articles : [];
    const viClean = [];
    const anchorToViIndices = new Map();

    for (let i = 0; i < viAll.length; i += 1) {
        const art = viAll[i];
        const title = normalizeNfc(art.title || '');
        const sentences = (Array.isArray(art.sentences) ? art.sentences : [])
            .map((s) => stripLeadingNewsPrefix(s))
            .filter((s) => s.length >= 10);
        if (!title && sentences.length === 0) continue;
        const fullText = `${title}. ${sentences.join(' ')}`;
        const anchors = extractAnchors(fullText, false);
        const idx = viClean.length;
        viClean.push({
            articleId: String(art.articleId || art.url || ''),
            url: normalizeNfc(art.url || ''),
            source: normalizeNfc(art.source || ''),
            category: normalizeNfc(art.category || ''),
            title,
            dateObj: parseDmyDate(art.date),
            dateStr: normalizeNfc(art.date || ''),
            sentences,
            anchors
        });
        for (const k of anchors.keys()) {
            let list = anchorToViIndices.get(k);
            if (!list) {
                list = [];
                anchorToViIndices.set(k, list);
            }
            list.push(idx);
        }
    }

    const candidatePairs = [];
    for (let xi = 0; xi < xdPure.length; xi += 1) {
        const xd = xdPure[xi];
        const viHits = new Map();
        for (const [k, aInfo] of xd.anchors.entries()) {
            const list = anchorToViIndices.get(k);
            if (!list) continue;
            for (const viIdx of list) {
                let arr = viHits.get(viIdx);
                if (!arr) {
                    arr = [];
                    viHits.set(viIdx, arr);
                }
                arr.push({ key: k, tier: aInfo.tier, weight: aInfo.weight });
            }
        }

        for (const [viIdx, sharedList] of viHits.entries()) {
            if (sharedList.length < 2) continue;
            const specificCount = sharedList.filter((a) => a.tier === 'specific').length;
            const hasLeaderPlusNonMacro = sharedList.some((a) => a.tier === 'leader')
                && sharedList.some((a) => a.tier === 'specific' || a.tier === 'medium');
            if (specificCount < 1 && !hasLeaderPlusNonMacro) continue;

            const vi = viClean[viIdx];
            let dateDiffDays = null;
            let dateBonus = 0;
            if (xd.dateObj && vi.dateObj) {
                dateDiffDays = Math.abs(xd.dateObj.epochDay - vi.dateObj.epochDay);
                if (dateDiffDays > 60) continue;
                if (dateDiffDays <= 4) dateBonus = 4.0;
                else if (dateDiffDays <= 10) dateBonus = 2.5;
                else if (dateDiffDays <= 21) dateBonus = 1.0;
            }

            const xdHead = `${xd.title} ${xd.sentences[0] || ''}`;
            const viHead = `${vi.title} ${vi.sentences[0] || ''}`;
            const seedLexicalScore = computeSeedLexicalSimilarity(xdHead, viHead, dict.seedXdToViTokens);
            const titleLexScore = computeSeedLexicalSimilarity(xd.title, vi.title, dict.seedXdToViTokens);

            let anchorScore = 0;
            for (const a of sharedList) anchorScore += a.weight;
            const totalScore = anchorScore + dateBonus + seedLexicalScore * 5.0 + titleLexScore * 3.0;

            if (specificCount === 1 && sharedList.length === 2 && seedLexicalScore < 0.14 && dateBonus < 2.0) {
                continue;
            }
            if (totalScore < 7.0) continue;

            candidatePairs.push({
                xi,
                viIdx,
                score: totalScore,
                dateDiffDays,
                sharedAnchors: sharedList.map((a) => a.key),
                specificCount,
                seedLexicalScore
            });
        }
    }

    candidatePairs.sort((a, b) => b.score - a.score);
    const usedXd = new Set();
    const usedVi = new Set();
    const matchedArticlePairs = [];
    const alignedSentences = [];

    for (const cand of candidatePairs) {
        if (usedXd.has(cand.xi) || usedVi.has(cand.viIdx)) continue;
        const xd = xdPure[cand.xi];
        const vi = viClean[cand.viIdx];

        const xdAnchorsList = xd.sentences.map((s) => extractAnchors(s, true));
        const viAnchorsList = vi.sentences.map((s) => extractAnchors(s, false));
        const bodyAligned = alignSentencesForPair(xd.sentences, vi.sentences, xdAnchorsList, viAnchorsList, dict.seedXdToViTokens);

        const xdTitleWords = xd.title.split(/\s+/).filter(Boolean).length;
        const viTitleWords = vi.title.split(/\s+/).filter(Boolean).length;
        const titleRatio = viTitleWords > 0 ? xdTitleWords / viTitleWords : 0;
        const titleOk = titleRatio >= 0.45 && titleRatio <= 2.3;

        if (!titleOk && bodyAligned.length === 0) continue;
        if (bodyAligned.length === 0 && cand.specificCount < 2 && cand.seedLexicalScore < 0.18) continue;

        usedXd.add(cand.xi);
        usedVi.add(cand.viIdx);

        if (titleOk) {
            const tXdAnc = extractAnchors(xd.title, true);
            const tViAnc = extractAnchors(vi.title, false);
            const tShared = [...tXdAnc.keys()].filter((k) => tViAnc.has(k));
            alignedSentences.push({
                type: 'title',
                xdArticleId: xd.articleId,
                viArticleId: vi.articleId,
                xdUrl: xd.url,
                viUrl: vi.url,
                xd: xd.title,
                vi: vi.title,
                score: Number(cand.score.toFixed(3)),
                lengthRatio: Number(titleRatio.toFixed(3)),
                sharedAnchors: tShared
            });
        }

        for (const bs of bodyAligned) {
            alignedSentences.push({
                type: 'body',
                xdArticleId: xd.articleId,
                viArticleId: vi.articleId,
                xdUrl: xd.url,
                viUrl: vi.url,
                xd: bs.xd,
                vi: bs.vi,
                score: bs.score,
                lengthRatio: bs.lengthRatio,
                sharedAnchors: bs.sharedAnchors
            });
        }

        matchedArticlePairs.push({
            xdArticleId: xd.articleId,
            xdUrl: xd.url,
            xdCategory: xd.category,
            xdTitle: xd.title,
            xdDate: xd.dateStr,
            viArticleId: vi.articleId,
            viUrl: vi.url,
            viSource: vi.source,
            viCategory: vi.category,
            viTitle: vi.title,
            viDate: vi.dateStr,
            score: Number(cand.score.toFixed(3)),
            dateDiffDays: cand.dateDiffDays,
            anchorCount: cand.sharedAnchors.length,
            specificAnchorCount: cand.specificCount,
            matchedAnchors: cand.sharedAnchors,
            seedLexicalScore: Number(cand.seedLexicalScore.toFixed(3)),
            alignedSentenceCount: bodyAligned.length + (titleOk ? 1 : 0)
        });
    }

    const properNounSkewMap = new Map();
    for (const unit of alignedSentences) {
        const toks = tokenizeXdWordsPreserveGlottal(unit.xd);
        for (const tok of new Set(toks)) {
            const stats = isCapitalizedTokenInCorpus(unit.xd, tok);
            if (stats.totalCount > 0) {
                let prev = properNounSkewMap.get(tok);
                if (!prev) {
                    prev = { cap: 0, total: 0 };
                    properNounSkewMap.set(tok, prev);
                }
                prev.cap += stats.capCount;
                prev.total += stats.totalCount;
            }
        }
    }

    const inducedWordsRaw = induceAlignmentsForTargets(
        alignedSentences,
        (unit) => {
            const toks = tokenizeXdWordsPreserveGlottal(unit.xd);
            const seenInUnit = new Set();
            const out = [];
            for (let i = 0; i < toks.length; i += 1) {
                const t = toks[i];
                if (t.length < 2 || XD_FUNCTION_SKIP.has(t) || /^\d+$/.test(t)) continue;
                const vars = normalizeXoDangVariants(t);
                const isKnown = dict.knownAnyXd.has(vars.exact)
                    || dict.knownAnyXd.has(vars.orthographyUnified)
                    || dict.knownAnyXd.has(vars.dialectUnified);
                if (isKnown) continue;
                const canonicalKey = vars.dialectUnified || vars.orthographyUnified || vars.exact;
                if (!canonicalKey || seenInUnit.has(canonicalKey)) continue;
                seenInUnit.add(canonicalKey);
                out.push({
                    key: canonicalKey,
                    display: t,
                    relPos: toks.length > 1 ? i / (toks.length - 1) : 0
                });
            }
            return out;
        },
        {
            minArticles: 2,
            minCooc: 2,
            viMaxN: 2,
            seedXdToViTokens: dict.seedXdToViTokens,
            properNounSkewMap
        }
    );

    const inducedWords = inducedWordsRaw.map((w) => ({
        xdWord: w.display,
        normalizedKey: w.key,
        inducedVi: w.inducedVi,
        alternativeVi: w.alternativeVi,
        matchedArticles: w.matchedArticles,
        coocCount: w.coocCount,
        xdDocFreq: w.xdDocFreq,
        score: w.score,
        dice: w.dice,
        pmi: w.pmi,
        confidence: w.confidence,
        sampleSentences: w.sampleSentences
    }));

    const phraseIndexByFirstTok = new Map();
    for (const p of dict.vov4Phrases) {
        const firstTok = p.tokensKey.split(' ')[0];
        let arr = phraseIndexByFirstTok.get(firstTok);
        if (!arr) {
            arr = [];
            phraseIndexByFirstTok.set(firstTok, arr);
        }
        arr.push(p);
    }

    const inducedPhrasesRaw = induceAlignmentsForTargets(
        alignedSentences,
        (unit) => {
            const toks = tokenizeXoDang(unit.xd);
            const found = [];
            const seenKeys = new Set();
            for (let i = 0; i < toks.length; i += 1) {
                const cands = phraseIndexByFirstTok.get(toks[i]);
                if (!cands) continue;
                for (const p of cands) {
                    if (i + p.tokenCount > toks.length) continue;
                    const sliceKey = toks.slice(i, i + p.tokenCount).join(' ');
                    if (sliceKey === p.tokensKey && !seenKeys.has(p.tokensKey)) {
                        seenKeys.add(p.tokensKey);
                        found.push({
                            key: p.tokensKey,
                            display: p.phrase,
                            meta: {
                                semanticGroup: p.semanticGroup,
                                corpusTotalFreq: p.corpusTotalFreq
                            },
                            relPos: toks.length > 1 ? i / (toks.length - 1) : 0
                        });
                    }
                }
            }
            return found;
        },
        {
            minArticles: 2,
            minCooc: 2,
            viMaxN: 4,
            seedXdToViTokens: dict.seedXdToViTokens,
            properNounSkewMap: null
        }
    );

    const inducedPhrases = inducedPhrasesRaw.map((p) => ({
        phrase: p.display,
        inducedVi: p.inducedVi,
        alternativeVi: p.alternativeVi,
        semanticGroup: p.meta?.semanticGroup || '',
        corpusTotalFreq: p.meta?.corpusTotalFreq || 0,
        matchedArticles: p.matchedArticles,
        coocCount: p.coocCount,
        score: p.score,
        dice: p.dice,
        pmi: p.pmi,
        confidence: p.confidence,
        sampleSentences: p.sampleSentences
    }));

    const titlePairsCount = alignedSentences.filter((s) => s.type === 'title').length;
    const bodyPairsCount = alignedSentences.filter((s) => s.type === 'body').length;
    const blockedEndpoints = Array.isArray(viRaw.blockedEndpoints) ? viRaw.blockedEndpoints : [];

    const result = {
        alignedAt: new Date().toISOString(),
        stats: {
            xdTotalArticles,
            xdPureArticles: xdPure.length,
            xdExcludedMultimedia,
            viTotalArticles: viClean.length,
            matchedArticlePairsCount: matchedArticlePairs.length,
            alignedTitlePairsCount: titlePairsCount,
            alignedBodySentencePairsCount: bodyPairsCount,
            alignedTotalUnitsCount: alignedSentences.length,
            inducedWordsCount: inducedWords.length,
            inducedHighConfWordsCount: inducedWords.filter((w) => w.confidence === 'high').length,
            inducedPhrasesCount: inducedPhrases.length,
            blockedEndpointsCount: blockedEndpoints.length
        },
        blockedEndpoints,
        matchedArticlePairs,
        alignedSentences,
        inducedWords,
        inducedPhrases
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(result, null, 2).normalize('NFC'), 'utf8');
    return result;
}

function parseCliArgs(argv) {
    const opts = {
        mode: 'all',
        cacheDir: DEFAULT_CACHE_DIR,
        xlsxPath: DEFAULT_XLSX_PATH,
        outPath: '',
        corpusPath: '',
        viPath: '',
        maxArticles: 1400,
        delayMs: 80,
        concurrency: 6,
        force: false
    };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--fetch-only') opts.mode = 'fetch';
        else if (arg === '--align-only') opts.mode = 'align';
        else if (arg === '--force') opts.force = true;
        else if (arg === '--cache-dir' && argv[i + 1]) opts.cacheDir = path.resolve(argv[++i]);
        else if (arg === '--out' && argv[i + 1]) opts.outPath = path.resolve(argv[++i]);
        else if (arg === '--corpus' && argv[i + 1]) opts.corpusPath = path.resolve(argv[++i]);
        else if (arg === '--vi-path' && argv[i + 1]) opts.viPath = path.resolve(argv[++i]);
        else if (arg === '--xlsx' && argv[i + 1]) opts.xlsxPath = path.resolve(argv[++i]);
        else if (arg === '--max-articles' && argv[i + 1]) opts.maxArticles = Math.max(10, Number(argv[++i]) || 1400);
        else if (arg === '--delay-ms' && argv[i + 1]) opts.delayMs = Math.max(0, Number(argv[++i]) || 80);
        else if (arg === '--concurrency' && argv[i + 1]) opts.concurrency = Math.min(6, Math.max(1, Number(argv[++i]) || 6));
    }
    return opts;
}

async function runCli() {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.mode === 'fetch' || opts.mode === 'all') {
        const fetchOut = opts.mode === 'fetch' && opts.outPath
            ? opts.outPath
            : path.join(opts.cacheDir, 'vov_vi_articles.json');
        const fetched = await fetchVovVietnameseCorpus({
            cacheDir: opts.cacheDir,
            outPath: fetchOut,
            maxArticles: opts.maxArticles,
            delayMs: opts.delayMs,
            concurrency: opts.concurrency,
            force: opts.force
        });
        console.log(JSON.stringify({
            mode: 'fetch',
            outPath: fetchOut,
            totalArticles: fetched.totalArticles,
            blockedEndpointsCount: fetched.blockedEndpoints.length,
            crawlStats: fetched.crawlStats
        }, null, 2));
        if (opts.mode === 'fetch') return;
    }

    const aligned = alignVovParallelCorpora({
        cacheDir: opts.cacheDir,
        vov4CorpusPath: opts.corpusPath || undefined,
        viArticlesPath: opts.viPath || undefined,
        xlsxPath: opts.xlsxPath,
        outPath: opts.outPath || undefined
    });
    console.log(JSON.stringify({
        mode: 'align',
        stats: aligned.stats
    }, null, 2));
}

const isDirectCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectCli) {
    runCli().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
