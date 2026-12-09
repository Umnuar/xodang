#!/usr/bin/env node
/**
 * QA Thread 6 — Comprehensive 12-Dimension Translation Stress Matrix (120+ cases)
 *
 * Tests the live TypeScript translation engine (`src/services/translation.service.ts`)
 * via Vite SSR against BOTH:
 *   1. Full Dictionary Corpus (`public/data/dashboard/tudien.json`, 9,203 entries)
 *   2. Static Runtime Corpus (`public/data/words.json` + `public/data/phrases.json`, 1,260 entries)
 *
 * Usage:
 *   node scripts/qa-translation-matrix.mjs
 *   node scripts/qa-translation-matrix.mjs --json
 *   node scripts/qa-translation-matrix.mjs --out <path.json>
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const FULL_CORPUS_PATH = path.join(REPO_ROOT, 'public', 'data', 'dashboard', 'tudien.json');
const WORDS_PATH = path.join(REPO_ROOT, 'public', 'data', 'words.json');
const PHRASES_PATH = path.join(REPO_ROOT, 'public', 'data', 'phrases.json');

const DIMENSIONS = [
  { id: 'D01', name: '1. Từ đơn cơ bản Việt↔Xơ Đăng' },
  { id: 'D02', name: '2. Chào hỏi, lễ phép, giao tiếp xã giao' },
  { id: 'D03', name: '3. Gia đình & quan hệ xưng hô' },
  { id: 'D04', name: '4. Trường học & giáo dục' },
  { id: 'D05', name: '5. Sinh hoạt hằng ngày & ẩm thực' },
  { id: 'D06', name: '6. Thiên nhiên, cây cối, con vật, buôn làng' },
  { id: 'D07', name: '7. Câu hỏi, phủ định, câu dài nhiều mệnh đề & dấu câu' },
  { id: 'D08', name: '8. Số đếm, ngày tháng, đơn vị, số định dạng & tên riêng' },
  { id: 'D09', name: '9. Không dấu tiếng Việt, lỗi chính tả nhẹ, HOA, dư khoảng trắng, ký tự đặc biệt' },
  { id: 'D10', name: '10. Chiều Xơ Đăng→Việt: từ đồng âm / đa nghĩa trong ngữ cảnh (WSD)' },
  { id: 'D11', name: '11. Biến thể chính tả, gạch nối, caron/breve & phương ngữ Đăk Tô / VOV4' },
  { id: 'D12', name: '12. Ngoài kho (OOV), kỹ thuật hiện đại, trộn song ngữ, round-trip & hiệu năng' }
];

/**
 * 126 test cases spanning all 12 required dimensions.
 */
const TEST_CASES = [
  // ================= D01: Basic single words Vi <-> XoDang (12 cases) =================
  { id: 'D01-01', dim: 'D01', dir: 'viet_to_ethnic', input: 'nhà', note: 'basic noun' },
  { id: 'D01-02', dim: 'D01', dir: 'viet_to_ethnic', input: 'nước', note: 'basic noun' },
  { id: 'D01-03', dim: 'D01', dir: 'viet_to_ethnic', input: 'cơm', note: 'basic noun' },
  { id: 'D01-04', dim: 'D01', dir: 'viet_to_ethnic', input: 'rừng', note: 'basic noun' },
  { id: 'D01-05', dim: 'D01', dir: 'viet_to_ethnic', input: 'ăn', note: 'basic verb' },
  { id: 'D01-06', dim: 'D01', dir: 'viet_to_ethnic', input: 'uống', note: 'basic verb' },
  { id: 'D01-07', dim: 'D01', dir: 'viet_to_ethnic', input: 'ngủ', note: 'basic verb' },
  { id: 'D01-08', dim: 'D01', dir: 'viet_to_ethnic', input: 'đẹp', note: 'basic adjective' },
  { id: 'D01-09', dim: 'D01', dir: 'ethnic_to_viet', input: 'hngêi', note: 'basic XoDang noun (nhà)' },
  { id: 'D01-10', dim: 'D01', dir: 'ethnic_to_viet', input: 'hme', note: 'basic XoDang noun (cơm)' },
  { id: 'D01-11', dim: 'D01', dir: 'ethnic_to_viet', input: 'tea', note: 'polysemous basic noun (nước vs tát)' },
  { id: 'D01-12', dim: 'D01', dir: 'ethnic_to_viet', input: 'mơnê', note: 'basic greeting/thanks (cảm ơn)' },

  // ================= D02: Greetings, politeness, social (10 cases) =================
  { id: 'D02-01', dim: 'D02', dir: 'viet_to_ethnic', input: 'xin chào', note: 'primary greeting chip on home' },
  { id: 'D02-02', dim: 'D02', dir: 'viet_to_ethnic', input: 'cảm ơn bạn', note: 'politeness' },
  { id: 'D02-03', dim: 'D02', dir: 'viet_to_ethnic', input: 'tạm biệt', note: 'farewell' },
  { id: 'D02-04', dim: 'D02', dir: 'viet_to_ethnic', input: 'chào buổi sáng', note: 'morning greeting' },
  { id: 'D02-05', dim: 'D02', dir: 'viet_to_ethnic', input: 'bạn khỏe không?', note: 'common greeting question' },
  { id: 'D02-06', dim: 'D02', dir: 'viet_to_ethnic', input: 'xin lỗi bạn', note: 'apology' },
  { id: 'D02-07', dim: 'D02', dir: 'viet_to_ethnic', input: 'chào thầy cô', note: 'greeting teachers' },
  { id: 'D02-08', dim: 'D02', dir: 'viet_to_ethnic', input: 'hẹn gặp lại', note: 'see you again' },
  { id: 'D02-09', dim: 'D02', dir: 'viet_to_ethnic', input: 'chúc ngủ ngon', note: 'good night' },
  { id: 'D02-10', dim: 'D02', dir: 'ethnic_to_viet', input: 'koh eng', note: 'XoDang greeting' },

  // ================= D03: Family & kinship (10 cases) =================
  { id: 'D03-01', dim: 'D03', dir: 'viet_to_ethnic', input: 'bố mẹ tôi ở nhà', note: 'family sentence' },
  { id: 'D03-02', dim: 'D03', dir: 'viet_to_ethnic', input: 'anh trai và chị gái đi học', note: 'siblings going to school' },
  { id: 'D03-03', dim: 'D03', dir: 'viet_to_ethnic', input: 'ông bà yêu cháu', note: 'grandparents love grandchild' },
  { id: 'D03-04', dim: 'D03', dir: 'viet_to_ethnic', input: 'gia đình tôi có năm người', note: 'family size' },
  { id: 'D03-05', dim: 'D03', dir: 'viet_to_ethnic', input: 'em gái đang chơi với bạn', note: 'younger sister playing' },
  { id: 'D03-06', dim: 'D03', dir: 'viet_to_ethnic', input: 'bố đi làm rẫy', note: 'father working fields' },
  { id: 'D03-07', dim: 'D03', dir: 'viet_to_ethnic', input: 'mẹ thương con nhiều lắm', note: 'mother loves child' },
  { id: 'D03-08', dim: 'D03', dir: 'viet_to_ethnic', input: 'chú bác đến thăm nhà tôi', note: 'uncles visiting' },
  { id: 'D03-09', dim: 'D03', dir: 'ethnic_to_viet', input: 'pa nôu á ối a hngêi', note: 'my parents are at home' },
  { id: 'D03-10', dim: 'D03', dir: 'ethnic_to_viet', input: 'ja poa ối tung pơlê', note: 'grandparents live in village' },

  // ================= D04: School & education (10 cases) =================
  { id: 'D04-01', dim: 'D04', dir: 'viet_to_ethnic', input: 'em đi học ở trường', note: 'going to school' },
  { id: 'D04-02', dim: 'D04', dir: 'viet_to_ethnic', input: 'thầy giáo giảng bài cho học sinh', note: 'teacher lecturing students' },
  { id: 'D04-03', dim: 'D04', dir: 'viet_to_ethnic', input: 'em đọc sách ở thư viện', note: 'reading at library' },
  { id: 'D04-04', dim: 'D04', dir: 'viet_to_ethnic', input: 'cô giáo viết chữ lên bảng', note: 'teacher writing on board' },
  { id: 'D04-05', dim: 'D04', dir: 'viet_to_ethnic', input: 'học sinh làm bài tập ở nhà', note: 'doing homework' },
  { id: 'D04-06', dim: 'D04', dir: 'viet_to_ethnic', input: 'lớp học của em rất sạch đẹp', note: 'clean classroom' },
  { id: 'D04-07', dim: 'D04', dir: 'viet_to_ethnic', input: 'em học tiếng Xơ Đăng mỗi ngày', note: 'learning XoDang daily' },
  { id: 'D04-08', dim: 'D04', dir: 'viet_to_ethnic', input: 'bạn cho em mượn cây bút', note: 'borrowing a pen' },
  { id: 'D04-09', dim: 'D04', dir: 'ethnic_to_viet', input: 'mâu hok trò lăm hok tung hngêi hok nếo', note: 'students go to new school' },
  { id: 'D04-10', dim: 'D04', dir: 'ethnic_to_viet', input: 'o pơre hla mơ-éa tung khu hok', note: 'I read book in classroom' },

  // ================= D05: Daily life & food (10 cases) =================
  { id: 'D05-01', dim: 'D05', dir: 'viet_to_ethnic', input: 'tôi đói bụng muốn ăn cơm', note: 'hungry want to eat rice' },
  { id: 'D05-02', dim: 'D05', dir: 'viet_to_ethnic', input: 'em uống nước và đi ngủ', note: 'drink water and sleep' },
  { id: 'D05-03', dim: 'D05', dir: 'viet_to_ethnic', input: 'mẹ nấu canh cá', note: 'mom cooks fish soup' },
  { id: 'D05-04', dim: 'D05', dir: 'viet_to_ethnic', input: 'sáng sớm em thức dậy đánh răng rửa mặt', note: 'morning routine' },
  { id: 'D05-05', dim: 'D05', dir: 'viet_to_ethnic', input: 'cơm hôm nay rất ngon', note: 'rice is delicious' },
  { id: 'D05-06', dim: 'D05', dir: 'viet_to_ethnic', input: 'tôi khát nước quá', note: 'very thirsty' },
  { id: 'D05-07', dim: 'D05', dir: 'viet_to_ethnic', input: 'buổi tối cả nhà ăn cơm cùng nhau', note: 'family dinner' },
  { id: 'D05-08', dim: 'D05', dir: 'viet_to_ethnic', input: 'bà đi chợ mua rau và thịt gà', note: 'going to market' },
  { id: 'D05-09', dim: 'D05', dir: 'ethnic_to_viet', input: 'á ka hme \'báng âu têa', note: 'I eat rice and drink water' },
  { id: 'D05-10', dim: 'D05', dir: 'ethnic_to_viet', input: 'nôu tiêng ka \'báng kơchai', note: 'mom cooks fish and vegetables' },

  // ================= D06: Nature, plants, animals, village (10 cases) =================
  { id: 'D06-01', dim: 'D06', dir: 'viet_to_ethnic', input: 'con trâu đi trên đường', note: 'buffalo on the road' },
  { id: 'D06-02', dim: 'D06', dir: 'viet_to_ethnic', input: 'trời mưa to ở làng', note: 'heavy rain in village' },
  { id: 'D06-03', dim: 'D06', dir: 'viet_to_ethnic', input: 'cây lúa xanh tốt', note: 'lush green rice plants' },
  { id: 'D06-04', dim: 'D06', dir: 'viet_to_ethnic', input: 'con chim bay trên trời cao', note: 'bird flying high' },
  { id: 'D06-05', dim: 'D06', dir: 'viet_to_ethnic', input: 'nước suối trong rừng rất mát', note: 'cool forest stream' },
  { id: 'D06-06', dim: 'D06', dir: 'viet_to_ethnic', input: 'con chó sủa trước nhà rông', note: 'dog barking before rong house' },
  { id: 'D06-07', dim: 'D06', dir: 'viet_to_ethnic', input: 'mặt trời mọc sau ngọn núi', note: 'sunrise behind mountain' },
  { id: 'D06-08', dim: 'D06', dir: 'viet_to_ethnic', input: 'con cá bơi dưới sông', note: 'fish swimming in river' },
  { id: 'D06-09', dim: 'D06', dir: 'ethnic_to_viet', input: 'kong mêi tơm tung pơlê', note: 'heavy rain in village' },
  { id: 'D06-10', dim: 'D06', dir: 'ethnic_to_viet', input: 'kơpô lăm a tróang', note: 'buffalo walks on road' },

  // ================= D07: Questions, negation, multi-clause & punctuation (10 cases) =================
  { id: 'D07-01', dim: 'D07', dir: 'viet_to_ethnic', input: 'Bạn đi đâu thế?', note: 'wh-question' },
  { id: 'D07-02', dim: 'D07', dir: 'viet_to_ethnic', input: 'Bạn tên là gì?', note: 'name question' },
  { id: 'D07-03', dim: 'D07', dir: 'viet_to_ethnic', input: 'Tôi không biết nói tiếng này.', note: 'negation' },
  { id: 'D07-04', dim: 'D07', dir: 'viet_to_ethnic', input: 'Em chưa ăn cơm, vì em chưa đói.', note: 'negation + clause comma' },
  { id: 'D07-05', dim: 'D07', dir: 'viet_to_ethnic', input: 'Hôm nay trời nắng, nhưng ngày mai có thể mưa!', note: 'contrastive multi-clause + !' },
  { id: 'D07-06', dim: 'D07', dir: 'viet_to_ethnic', input: 'Nếu trời mưa, chúng ta ở nhà đọc sách. Nếu trời nắng, chúng ta đi chơi!', note: 'multi-sentence conditional' },
  { id: 'D07-07', dim: 'D07', dir: 'viet_to_ethnic', input: 'Ai ở trong nhà vậy? Có ai không?', note: 'double question' },
  { id: 'D07-08', dim: 'D07', dir: 'viet_to_ethnic', input: 'Đừng đi vào rừng một mình!', note: 'negative imperative' },
  { id: 'D07-09', dim: 'D07', dir: 'ethnic_to_viet', input: 'Eh lăm a lăi? Á ôh ti lĕ.', note: 'multi-sentence XoDang Q+neg' },
  { id: 'D07-10', dim: 'D07', dir: 'ethnic_to_viet', input: 'Kơbố ối tung hngêi? Ôh ti ái kơbố.', note: 'who is in the house? nobody.' },

  // ================= D08: Numbers, dates, units, formatted numbers & proper nouns (12 cases) =================
  { id: 'D08-01', dim: 'D08', dir: 'viet_to_ethnic', input: 'Tôi có 15 quyển sách.', note: 'integer number' },
  { id: 'D08-02', dim: 'D08', dir: 'viet_to_ethnic', input: 'Giá là 2.500 đồng.', note: 'formatted number 2.500' },
  { id: 'D08-03', dim: 'D08', dir: 'viet_to_ethnic', input: 'Năm 2026 tôi học lớp 10.', note: 'year 2026 + grade 10' },
  { id: 'D08-04', dim: 'D08', dir: 'viet_to_ethnic', input: 'Hôm nay là thứ Hai, ngày 12/05/2026.', note: 'day of week + date slash' },
  { id: 'D08-05', dim: 'D08', dir: 'viet_to_ethnic', input: 'Minh sống ở Kon Tum.', note: 'single proper name + 2-word place' },
  { id: 'D08-06', dim: 'D08', dir: 'viet_to_ethnic', input: 'Lan đi đến Đăk Tô cùng Minh.', note: 'proper names Lan, Đăk Tô, Minh' },
  { id: 'D08-07', dim: 'D08', dir: 'viet_to_ethnic', input: 'Chào Minh!', note: 'TitleCase verb + ProperName at start of sentence!' },
  { id: 'D08-08', dim: 'D08', dir: 'viet_to_ethnic', input: 'Cô Lan dạy học ở Tu Mơ Rông.', note: 'TitleCase title + ProperName + 3-word place' },
  { id: 'D08-09', dim: 'D08', dir: 'viet_to_ethnic', input: 'Ba con trâu và hai con gà', note: 'spelled Vietnamese numbers' },
  { id: 'D08-10', dim: 'D08', dir: 'viet_to_ethnic', input: 'Làng cách trường 5km, đi mất 30 phút.', note: 'alphanumeric unit 5km + 30' },
  { id: 'D08-11', dim: 'D08', dir: 'ethnic_to_viet', input: 'Minh ối a Kon Tum \'báng Đăk Tô.', note: 'proper nouns E2V' },
  { id: 'D08-12', dim: 'D08', dir: 'viet_to_ethnic', input: 'Việt Nam có 54 dân tộc.', note: 'country name + number' },

  // ================= D09: Diacriticless, typos, UPPERCASE, whitespace, special chars (10 cases) =================
  { id: 'D09-01', dim: 'D09', dir: 'viet_to_ethnic', input: 'toi di hoc o truong', note: 'diacriticless Vietnamese sentence' },
  { id: 'D09-02', dim: 'D09', dir: 'viet_to_ethnic', input: 'cam on ban nhieu', note: 'diacriticless thanks' },
  { id: 'D09-03', dim: 'D09', dir: 'viet_to_ethnic', input: 'an com uong nuoc', note: 'diacriticless daily' },
  { id: 'D09-04', dim: 'D09', dir: 'viet_to_ethnic', input: 'XIN CHÀO BẠN', note: 'ALL CAPS with diacritics' },
  { id: 'D09-05', dim: 'D09', dir: 'viet_to_ethnic', input: 'TOI DI HOC', note: 'ALL CAPS without diacritics (tests acronym guard!)' },
  { id: 'D09-06', dim: 'D09', dir: 'viet_to_ethnic', input: '   bố    mẹ   ăn   cơm   ', note: 'extra leading/middle/trailing whitespace' },
  { id: 'D09-07', dim: 'D09', dir: 'viet_to_ethnic', input: 'tôi ăn cơmm và uốg nước', note: 'minor typos cơmm, uốg' },
  { id: 'D09-08', dim: 'D09', dir: 'viet_to_ethnic', input: 'Nhà — rừng (rất đẹp) #xodang @2026!', note: 'special chars, parens, hashtag, mention' },
  { id: 'D09-09', dim: 'D09', dir: 'viet_to_ethnic', input: 'Tôi Đi Học Ở Trường', note: 'Full Title Case sentence (tests proper noun guard!)' },
  { id: 'D09-10', dim: 'D09', dir: 'ethnic_to_viet', input: 'hngêi\nka hme\nâu têa', note: 'multiline newline preservation' },

  // ================= D10: XoDang -> Viet homonyms / polysemy in context (12 cases) =================
  { id: 'D10-01', dim: 'D10', dir: 'ethnic_to_viet', input: 'cho', note: 'standalone homonym cho (là / cho / chó?)' },
  { id: 'D10-02', dim: 'D10', dir: 'ethnic_to_viet', input: 'kơbố cho pa gá?', note: 'cho = là (copula) in context' },
  { id: 'D10-03', dim: 'D10', dir: 'ethnic_to_viet', input: 'ai', note: 'standalone homonym ai' },
  { id: 'D10-04', dim: 'D10', dir: 'ethnic_to_viet', input: 'á ái hngêi nếo', note: 'ái = có (have) in context' },
  { id: 'D10-05', dim: 'D10', dir: 'ethnic_to_viet', input: 'dêi', note: 'standalone homonym dêi (của / tốt?)' },
  { id: 'D10-06', dim: 'D10', dir: 'ethnic_to_viet', input: 'hngêi dêi á', note: 'dêi = của (possessive) in context' },
  { id: 'D10-07', dim: 'D10', dir: 'ethnic_to_viet', input: 'pa', note: 'standalone homonym pa (bố/cha vs xin/mổ)' },
  { id: 'D10-08', dim: 'D10', dir: 'ethnic_to_viet', input: 'pa gá lăm tung bri', note: 'pa = bố/cha in subject context' },
  { id: 'D10-09', dim: 'D10', dir: 'ethnic_to_viet', input: 'ối', note: 'standalone homonym ối (ở / còn / sống)' },
  { id: 'D10-10', dim: 'D10', dir: 'ethnic_to_viet', input: 'gá ối a hngêi', note: 'ối = ở (live/stay at) in context' },
  { id: 'D10-11', dim: 'D10', dir: 'ethnic_to_viet', input: 'ka', note: 'standalone homonym ka (ăn vs cá)' },
  { id: 'D10-12', dim: 'D10', dir: 'ethnic_to_viet', input: 'gá ka hme \'báng ka', note: 'ka1 = ăn (verb) vs ka2 = cá (noun) in same sentence!' },

  // ================= D11: Spelling variants, hyphens, caron/breve, dialects (10 cases) =================
  { id: 'D11-01', dim: 'D11', dir: 'ethnic_to_viet', input: 'pơ-tă', note: 'hyphenated presyllable' },
  { id: 'D11-02', dim: 'D11', dir: 'ethnic_to_viet', input: 'pơtă', note: 'unhyphenated presyllable variant' },
  { id: 'D11-03', dim: 'D11', dir: 'ethnic_to_viet', input: 'chiě', note: 'caron ě instead of breve ĕ (bạn)' },
  { id: 'D11-04', dim: 'D11', dir: 'ethnic_to_viet', input: 'chiĕ', note: 'breve ĕ (bạn)' },
  { id: 'D11-05', dim: 'D11', dir: 'ethnic_to_viet', input: 'tơdrǒang', note: 'caron ǒ variant' },
  { id: 'D11-06', dim: 'D11', dir: 'ethnic_to_viet', input: 'tơdroăng', note: 'VOV4 -oăng variant of tơdróang' },
  { id: 'D11-07', dim: 'D11', dir: 'ethnic_to_viet', input: 'ƀă', note: 'preglottal ƀ + breve (VOV4 và/với)' },
  { id: 'D11-08', dim: 'D11', dir: 'ethnic_to_viet', input: '\'báng', note: 'Đăk Tô preglottal \'b + nasal (và/với)' },
  { id: 'D11-09', dim: 'D11', dir: 'ethnic_to_viet', input: 'pơkeăng', note: 'VOV4 thuốc' },
  { id: 'D11-10', dim: 'D11', dir: 'ethnic_to_viet', input: 'kơ-so máng', note: 'hyphenated phrase vs kơso máng' },

  // ================= D12: OOV, modern tech, mixed bilingual, round-trip & perf (10 cases) =================
  { id: 'D12-01', dim: 'D12', dir: 'viet_to_ethnic', input: 'trí tuệ nhân tạo và điện toán đám mây', note: 'modern tech OOV' },
  { id: 'D12-02', dim: 'D12', dir: 'viet_to_ethnic', input: 'máy tính kết nối wifi để lập trình phần mềm', note: 'modern IT sentence' },
  { id: 'D12-03', dim: 'D12', dir: 'viet_to_ethnic', input: 'xyzqwk jklmnp bvfrty', note: '100% nonsense OOV' },
  { id: 'D12-04', dim: 'D12', dir: 'viet_to_ethnic', input: 'Hello bạn, hôm nay tôi đi school học coding.', note: 'mixed En-Vi bilingual' },
  { id: 'D12-05', dim: 'D12', dir: 'ethnic_to_viet', input: 'Á lăm siêu thị mua laptop \'báng điện thoại.', note: 'mixed XoDang-Vi-En' },
  { id: 'D12-06', dim: 'D12', dir: 'viet_to_ethnic', input: 'Tôi đi học ở trường và về nhà ăn cơm với bố mẹ.', note: 'round-trip stability long sentence' },
  { id: 'D12-07', dim: 'D12', dir: 'viet_to_ethnic', input: 'Con trâu ăn cỏ ngoài đồng còn con cá bơi dưới suối.', note: 'round-trip stability nature' },
  { id: 'D12-08', dim: 'D12', dir: 'viet_to_ethnic', input: 'Sáng sớm em thức dậy, uống nước, đọc sách rồi đi học cùng bạn ở trường làng.', note: 'long paragraph perf + coherence' },
  { id: 'D12-09', dim: 'D12', dir: 'viet_to_ethnic', input: 'Thuốc chữa bệnh ở trạm y tế xã', note: 'medical context (checks thuốc -> hat bug!)' },
  { id: 'D12-10', dim: 'D12', dir: 'viet_to_ethnic', input: '   ', note: 'whitespace-only empty guard' }
];

function loadFullCorpus() {
  const raw = JSON.parse(fs.readFileSync(FULL_CORPUS_PATH, 'utf8'));
  return raw.map((h) => ({
    viet: h.v || '',
    ethnic: h.x || '',
    vov4Variant: h.b || undefined,
    pronunciation: h.p || undefined,
    driveId: h.a || undefined,
    exampleViet: h.ev || undefined,
    exampleEthnic: h.ex || undefined
  }));
}

function loadStaticRuntimeCorpus() {
  const words = JSON.parse(fs.readFileSync(WORDS_PATH, 'utf8'));
  const phrases = JSON.parse(fs.readFileSync(PHRASES_PATH, 'utf8'));
  const unpack = (rows, kind) =>
    rows.map((r) => ({
      viet: String(r[0] || '').normalize('NFC').trim(),
      ethnic: String(r[1] || '').normalize('NFC').trim(),
      pronunciation: r[2] ? String(r[2]).normalize('NFC').trim() : undefined,
      driveId: r[3] ? String(r[3]).trim() : undefined,
      exampleViet: r[4] ? String(r[4]).normalize('NFC').trim() : undefined,
      exampleEthnic: r[5] ? String(r[5]).normalize('NFC').trim() : undefined,
      kind
    }));
  return [...unpack(words, 'word'), ...unpack(phrases, 'phrase')];
}

function round(v, d = 3) {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

function runSuite(label, corpus, translateText) {
  // Measure cold index warmup
  const warm0 = performance.now();
  translateText('nhà', 'viet_to_ethnic', corpus);
  const indexWarmupMs = round(performance.now() - warm0, 2);

  const latencies = [];
  const rows = [];

  for (const tc of TEST_CASES) {
    const revDir = tc.dir === 'viet_to_ethnic' ? 'ethnic_to_viet' : 'viet_to_ethnic';
    const t0 = performance.now();
    const fwd = translateText(tc.input, tc.dir, corpus);
    const ms = performance.now() - t0;
    latencies.push(ms);

    const back = fwd.translatedText
      ? translateText(fwd.translatedText, revDir, corpus)
      : { translatedText: '', mode: 'empty', confidence: 0 };

    const segSummary = (fwd.segments || [])
      .filter((s) => !s.isPunctuation)
      .map((s) => ({
        src: s.source,
        tgt: s.target,
        matched: s.matched,
        tier: s.matchTier || (s.matched ? 'exact' : 'oov'),
        alts: s.alternatives ? s.alternatives.slice(0, 3) : undefined
      }));

    rows.push({
      id: tc.id,
      dim: tc.dim,
      dir: tc.dir,
      note: tc.note,
      input: tc.input,
      output: fwd.translatedText,
      mode: fwd.mode,
      confidence: fwd.confidence,
      matchedCount: fwd.matchedCount,
      totalCount: fwd.totalCount,
      roundTrip: back.translatedText,
      roundTripMode: back.mode,
      latencyMs: round(ms, 3),
      segments: segSummary
    });
  }

  const sortedLat = [...latencies].sort((a, b) => a - b);
  const p50Ms = round(sortedLat[Math.floor(sortedLat.length * 0.5)] || 0, 3);
  const p95Ms = round(sortedLat[Math.floor(sortedLat.length * 0.95)] || 0, 3);
  const maxMs = round(sortedLat[sortedLat.length - 1] || 0, 3);

  const modeCounts = {};
  let totalMatchedWords = 0;
  let totalWords = 0;
  for (const r of rows) {
    modeCounts[r.mode] = (modeCounts[r.mode] || 0) + 1;
    if (r.dim !== 'D12' || (r.id !== 'D12-03' && r.id !== 'D12-10')) {
      totalMatchedWords += r.matchedCount;
      totalWords += r.totalCount;
    }
  }

  const byDimension = DIMENSIONS.map((d) => {
    const sub = rows.filter((r) => r.dim === d.id);
    const fullMatched = sub.filter((r) => ['exact', 'memory', 'phrase'].includes(r.mode)).length;
    const partial = sub.filter((r) => r.mode === 'partial').length;
    const unmatched = sub.filter((r) => r.mode === 'unmatched' || r.mode === 'empty').length;
    const avgConf = sub.length ? round(sub.reduce((a, b) => a + b.confidence, 0) / sub.length, 3) : 0;
    return {
      dim: d.id,
      name: d.name,
      total: sub.length,
      fullMatched,
      partial,
      unmatched,
      avgConf
    };
  });

  return {
    label,
    corpusSize: corpus.length,
    indexWarmupMs,
    caseCount: rows.length,
    p50Ms,
    p95Ms,
    maxMs,
    modeCounts,
    wordCoveragePct: totalWords > 0 ? round((totalMatchedWords / totalWords) * 100, 2) : 0,
    byDimension,
    rows
  };
}

function printMarkdown(fullReport, staticReport) {
  const lines = [];
  lines.push(`# QA Translation Stress Matrix Report (12 Dimensions, ${fullReport.caseCount} Cases)`);
  lines.push('');
  lines.push('## Summary Comparison: Full Corpus vs Static Runtime Corpus');
  lines.push('');
  lines.push('| Corpus | Entries | Index Warmup | Word Coverage | p50 | p95 | Max | Modes |');
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |');
  for (const rep of [fullReport, staticReport]) {
    const modeStr = Object.entries(rep.modeCounts).map(([k, v]) => `${k}:${v}`).join(', ');
    lines.push(
      `| ${rep.label} | ${rep.corpusSize} | ${rep.indexWarmupMs} ms | ${rep.wordCoveragePct}% | ${rep.p50Ms} ms | ${rep.p95Ms} ms | ${rep.maxMs} ms | ${modeStr} |`
    );
  }
  lines.push('');

  lines.push('## Breakdown by 12 Dimensions (Full 9,203 Corpus vs Static 1,260 Corpus)');
  lines.push('');
  lines.push('| Dim | Dimension | Cases | Full: Full/Part/Unm (Conf) | Static: Full/Part/Unm (Conf) |');
  lines.push('| :--- | :--- | ---: | :--- | :--- |');
  for (let i = 0; i < fullReport.byDimension.length; i += 1) {
    const f = fullReport.byDimension[i];
    const s = staticReport.byDimension[i];
    lines.push(
      `| ${f.dim} | ${f.name} | ${f.total} | ${f.fullMatched}/${f.partial}/${f.unmatched} (${Math.round(f.avgConf * 100)}%) | ${s.fullMatched}/${s.partial}/${s.unmatched} (${Math.round(s.avgConf * 100)}%) |`
    );
  }
  lines.push('');

  lines.push('## Detailed Case Outputs (Full 9,203 Corpus)');
  lines.push('');
  for (const dim of DIMENSIONS) {
    lines.push(`### ${dim.name}`);
    lines.push('');
    lines.push('| ID | Dir | Input | Full Output | Mode (Conf) | Round-Trip | Static Output (Mode) |');
    lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- |');
    const fullRows = fullReport.rows.filter((r) => r.dim === dim.id);
    const staticRows = staticReport.rows.filter((r) => r.dim === dim.id);
    for (let i = 0; i < fullRows.length; i += 1) {
      const fr = fullRows[i];
      const sr = staticRows[i];
      const esc = (x) => String(x || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ↵ ');
      lines.push(
        `| ${fr.id} | ${fr.dir === 'viet_to_ethnic' ? 'V→X' : 'X→V'} | ${esc(fr.input)} | ${esc(fr.output)} | ${fr.mode} (${Math.round(fr.confidence * 100)}%) | ${esc(fr.roundTrip)} | ${esc(sr.output)} (${sr.mode}) |`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const outputJson = args.includes('--json');
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;

  const fullCorpus = loadFullCorpus();
  const staticCorpus = loadStaticRuntimeCorpus();

  const server = await createServer({
    root: REPO_ROOT,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });

  try {
    const { translateText } = await server.ssrLoadModule('/src/services/translation.service.ts');

    const fullReport = runSuite('Full Corpus (dashboard/tudien.json)', fullCorpus, translateText);
    const staticReport = runSuite('Static Runtime (words+phrases.json)', staticCorpus, translateText);

    const payload = {
      generatedAt: new Date().toISOString(),
      dimensions: DIMENSIONS,
      fullReport,
      staticReport
    };

    if (outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
    }

    if (outputJson) {
      process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      process.stdout.write(printMarkdown(fullReport, staticReport));
    }
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
