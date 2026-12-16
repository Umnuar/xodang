import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

interface GrammarRule {
    label: string;
    form: string;
    meaning: string;
    countVov4: number;
    example: string;
}

interface GrammarSection {
    id: string;
    chapter: string;
    title: string;
    category: 'am-vi' | 'cu-phap' | 'dien-ngon' | 'phong-cach';
    summary: string;
    formula?: string;
    rules: GrammarRule[];
}

interface DiachronicYear {
    year: number;
    articles: number;
    pureUnicodePct: number;
    legacyImePct: number;
    htmlEntityPct: number;
}

interface TerminologyPattern {
    group: string;
    phrase: string;
    freq: number;
    articles: number;
}

interface GrammarV4Payload {
    version: string;
    generatedAt: string;
    corpusScale: {
        vov4Articles: number;
        vov4Sentences: number;
        vov4Words: number;
        vov4WithAudio: number;
        vov4AudioRatePct: number;
        totalUnits: number;
        totalWords: number;
        yearRange: string;
        featuresCount: number;
        uniqueTypes: number;
        kwicCandidates: number;
    };
    aiRules: string[];
    sections: GrammarSection[];
    diachronic: DiachronicYear[];
    terminology: TerminologyPattern[];
}

const GRAMMAR_V4_PATH = path.resolve('public/data/grammar-v4.json');
const CHAT_JSON_PATH = path.resolve('public/data/chat.json');
const HTML_ENTITY_RE = /&(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);/;
const CARON_RE = /[ǎǍěĚǐǏǒǑǔǓ]/;
const ALLOWED_CATEGORIES = new Set(['am-vi', 'cu-phap', 'dien-ngon', 'phong-cach']);

describe('public/data/grammar-v4.json integrity & schema contract', () => {
    const raw = fs.readFileSync(GRAMMAR_V4_PATH, 'utf8');
    const data = JSON.parse(raw) as GrammarV4Payload;
    const sizeBytes = fs.statSync(GRAMMAR_V4_PATH).size;

    it('is valid compact UTF-8 NFC JSON under 45 KB with zero HTML entities or carons', () => {
        expect(sizeBytes).toBeGreaterThan(10 * 1024);
        expect(sizeBytes).toBeLessThan(45 * 1024);
        expect(raw).toBe(raw.normalize('NFC'));
        expect(HTML_ENTITY_RE.test(raw)).toBe(false);
        expect(CARON_RE.test(raw)).toBe(false);
    });

    it('matches exact v4.0 version and empirical corpusScale metrics', () => {
        expect(data.version).toBe('4.0');
        expect(Number.isNaN(Date.parse(data.generatedAt))).toBe(false);
        expect(data.corpusScale).toEqual({
            vov4Articles: 42013,
            vov4Sentences: 331777,
            vov4Words: 11613327,
            vov4WithAudio: 8372,
            vov4AudioRatePct: 19.93,
            totalUnits: 343449,
            totalWords: 11656433,
            yearRange: '2015–2026',
            featuresCount: 72,
            uniqueTypes: 30453,
            kwicCandidates: 5945
        });
    });

    it('contains at least 10 concise machine-actionable aiRules and at least 10 valid sections', () => {
        expect(data.aiRules.length).toBeGreaterThanOrEqual(10);
        for (const rule of data.aiRules) {
            expect(typeof rule).toBe('string');
            expect(rule.trim().length).toBeGreaterThan(20);
        }

        expect(data.sections.length).toBeGreaterThanOrEqual(10);
        const ids = new Set<string>();
        for (const section of data.sections) {
            expect(section.id.trim().length).toBeGreaterThan(0);
            expect(ids.has(section.id)).toBe(false);
            ids.add(section.id);

            expect(section.chapter).toMatch(/^Ch\.\s*\d+$/);
            expect(section.title.trim().length).toBeGreaterThan(3);
            expect(ALLOWED_CATEGORIES.has(section.category)).toBe(true);
            expect(section.summary.trim().length).toBeGreaterThan(20);
            expect(section.rules.length).toBeGreaterThanOrEqual(4);

            for (const rule of section.rules) {
                expect(rule.label.trim().length).toBeGreaterThan(2);
                expect(rule.form.trim().length).toBeGreaterThan(0);
                expect(rule.meaning.trim().length).toBeGreaterThan(5);
                expect(typeof rule.countVov4).toBe('number');
                expect(rule.countVov4).toBeGreaterThanOrEqual(0);
                expect(rule.example.trim().length).toBeGreaterThan(5);
                expect(rule.example.length).toBeLessThanOrEqual(160);
            }
        }
    });

    it('contains all 12 diachronic years (2015–2026) and all 24 terminology patterns', () => {
        expect(data.diachronic).toHaveLength(12);
        expect(data.diachronic.map((d) => d.year)).toEqual([
            2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026
        ]);
        const y2025 = data.diachronic.find((d) => d.year === 2025);
        const y2026 = data.diachronic.find((d) => d.year === 2026);
        expect(y2025?.pureUnicodePct).toBe(100);
        expect(y2026?.pureUnicodePct).toBe(100);

        expect(data.terminology).toHaveLength(24);
        expect(data.terminology[0].phrase).toBe('kong pơlê');
        expect(data.terminology[0].freq).toBe(76959);
        expect(data.terminology[0].articles).toBe(22263);
        for (const item of data.terminology) {
            expect(item.group.length).toBeGreaterThan(3);
            expect(item.phrase.length).toBeGreaterThan(2);
            expect(item.freq).toBeGreaterThan(0);
            expect(item.articles).toBeGreaterThan(0);
        }
    });
});

describe('public/data/chat.json v4.0 grammar FAQ additions', () => {
    const raw = fs.readFileSync(CHAT_JSON_PATH, 'utf8');
    const rows = JSON.parse(raw) as [string, string][];

    it('appends 8 new v4.0 grammar FAQs cleanly while keeping all 202 original entries intact', () => {
        expect(rows.length).toBe(210);
        expect(raw).toBe(raw.normalize('NFC'));
        expect(HTML_ENTITY_RE.test(raw)).toBe(false);

        const last8Questions = rows.slice(-8).map(([q]) => q);
        expect(last8Questions).toEqual([
            'Ngữ pháp tiếng Xơ Đăng v4.0 có gì mới?',
            'Tiểu từ "bu" và "ôh tá" khác nhau thế nào?',
            'Hệ từ "cho" trong tiếng Xơ Đăng dùng khi nào?',
            'Động từ chuỗi (SVC) 2 và 3 động từ trong tiếng Xơ Đăng là gì?',
            'Cách dùng "châ" và "tro" trong câu bị động tiếng Xơ Đăng?',
            "Các từ nối diễn ngôn & so sánh phổ biến (tiô, drêng, môi tiah, tâ, klêi kơ 'nâi)?",
            'Sự khác nhau giữa tiếng Xơ Đăng văn hóa – dân gian và báo chí thời sự?',
            'Chính tả tiếng Xơ Đăng trên VOV4 thay đổi thế nào qua 12 năm 2015–2026?'
        ]);

        const seen = new Set<string>();
        for (const [q, a] of rows) {
            expect(typeof q).toBe('string');
            expect(typeof a).toBe('string');
            expect(q.trim().length).toBeGreaterThan(0);
            expect(a.trim().length).toBeGreaterThan(10);
            const normQ = q.trim().toLowerCase();
            expect(seen.has(normQ)).toBe(false);
            seen.add(normQ);
        }
    });
});
