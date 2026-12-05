import { describe, it, expect } from 'vitest';
import { parseQuizRows, evaluateQuiz } from '@/services/quiz.service';
import { FlashcardManager } from '@/features/quiz/flashcard';
import quizHtml from '@/features/quiz/quiz.html?raw';

describe('Quiz Answer Mapping & Corrupted Row Filtering (CDX-02)', () => {
    it('remaps correct answer D from original slot to filtered index when C is empty', () => {
        const parsed = parseQuizRows([
            ['q1', 'Từ nào nghĩa là nước?', 'Bri', 'Hnam', '', 'Đak', 'D', 'Thiên nhiên'],
            ['q2', 'Từ nào nghĩa là nhà?', 'Hnam', '', 'Bri', 'Đak', '4', 'Đời sống']
        ]);

        expect(parsed).toHaveLength(2);
        expect(parsed[0].options).toEqual(['Bri', 'Hnam', 'Đak']);
        expect(parsed[0].correctAnswer).toBe(3);
        expect(parsed[0].options[parsed[0].correctAnswer - 1]).toBe('Đak');

        expect(parsed[1].options).toEqual(['Hnam', 'Bri', 'Đak']);
        expect(parsed[1].correctAnswer).toBe(3);
        expect(parsed[1].options[parsed[1].correctAnswer - 1]).toBe('Đak');

        const rightSummary = evaluateQuiz(parsed, [3, 3]);
        expect(rightSummary.score).toBe(2);
        expect(rightSummary.percentage).toBe(100);

        const wrongSummary = evaluateQuiz(parsed, [1, 1]);
        expect(wrongSummary.score).toBe(0);
    });

    it('drops corrupted rows whose correct answer points to an empty slot or with fewer than 2 options', () => {
        const parsed = parseQuizRows([
            ['bad1', 'Chọn C bị trống', 'OptA', 'OptB', '', '', 'C', 'Chủ đề'],
            ['bad2', 'Chọn 4 bị trống', 'OptA', 'OptB', 'OptC', '', '4', 'Chủ đề'],
            ['bad3', 'Chỉ có 1 lựa chọn', 'OnlyA', '', '', '', 'A', 'Chủ đề'],
            ['bad4', 'Đáp án không hợp lệ', 'OptA', 'OptB', '', '', 'Z', 'Chủ đề'],
            ['ok1', 'Câu hợp lệ', 'OptA', '', 'OptC', '', 'C', 'Chủ đề']
        ]);

        expect(parsed).toHaveLength(1);
        expect(parsed[0].id).toBe('ok1');
        expect(parsed[0].options).toEqual(['OptA', 'OptC']);
        expect(parsed[0].correctAnswer).toBe(2);
    });

    it('uses remapped correctAnswer accurately in FlashcardManager and announces flip via live region', () => {
        document.body.innerHTML = quizHtml;
        const manager = new FlashcardManager();
        const parsed = parseQuizRows([
            ['q1', 'Nước là gì?', 'Bri', 'Hnam', '', 'Đak', 'D', 'Thiên nhiên']
        ]);

        manager.setCards('Thiên nhiên', parsed);
        expect(document.getElementById('flashcardAnswer')?.textContent).toBe('Đak');
        expect(document.getElementById('flashcardLiveRegion')?.textContent).toContain('Nước là gì?');

        manager.flipCard();
        expect(document.getElementById('flashcardLiveRegion')?.textContent).toContain('Đak');
    });
});
