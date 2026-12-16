import { APP_CONFIG } from '@/shared/constants/config';

export interface GrammarV4CorpusScale {
    vov4Articles: number;
    vov4Sentences: number;
    vov4Words: number;
    vov4Categories?: number;
    diachronicYears?: [number, number] | number[];
    academicSources?: string[];
    grandTotalSentences?: number;
    grandTotalWords?: number;
    [key: string]: unknown;
}

export interface GrammarV4Example {
    xd: string;
    vi?: string;
    citation?: string;
    corpus?: string;
    url?: string;
}

export interface GrammarV4RuleItem {
    id?: string;
    title?: string;
    pattern?: string;
    summary?: string;
    note?: string;
    count?: number;
    per1k?: number;
    examples?: GrammarV4Example[];
}

export interface GrammarV4Table {
    caption?: string;
    headers: string[];
    rows: Array<Array<string | number>>;
}

export interface GrammarV4Section {
    id: string;
    order?: number;
    title: string;
    subtitle?: string;
    badge?: string;
    summary?: string;
    highlights?: string[];
    rules?: GrammarV4RuleItem[];
    tables?: GrammarV4Table[];
    examples?: GrammarV4Example[];
    [key: string]: unknown;
}

export interface GrammarV4DiachronicYear {
    year: number;
    articles: number;
    sentences?: number;
    words?: number;
    avgSentenceLength?: number;
    htmlNamedEntityPct?: number;
    legacyImePct?: number;
    pureUnicodePct?: number;
    ratesPer1k?: Record<string, number>;
    counts?: Record<string, number>;
}

export interface GrammarV4Diachronic {
    yearRange?: [number, number];
    summary?: string;
    years: GrammarV4DiachronicYear[];
    encodingTotals?: {
        totalUniqueArticles?: number;
        htmlNamedEntityPct?: number;
        legacyImePct?: number;
        pureUnicodePct?: number;
    };
}

export interface GrammarV4TerminologyItem {
    group: string;
    pattern: string;
    glossVi?: string;
    totalFreq: number;
    articleCount: number;
    ratePer1kWords?: number;
}

export interface GrammarV4Data {
    version: string;
    generatedAt: string;
    corpusScale: GrammarV4CorpusScale;
    aiRules: string[];
    sections: GrammarV4Section[];
    diachronic: GrammarV4Diachronic;
    terminology: GrammarV4TerminologyItem[];
}

export interface GrammarAiRulesPayload {
    version: string;
    rules: string[];
}

const GRAMMAR_FETCH_TIMEOUT_MS = Math.min(APP_CONFIG.REQUEST_TIMEOUT_MS, 5000);
const MAX_AI_GRAMMAR_RULES = 20;
const MAX_AI_GRAMMAR_RULE_CHARS = 260;

let cachedGrammarV4: GrammarV4Data | null = null;
let inFlightGrammarRequest: Promise<GrammarV4Data | null> | null = null;

function resolveGrammarV4Url(): string {
    const viteBase =
        typeof import.meta !== 'undefined'
            ? (import.meta as { env?: Record<string, string | undefined> }).env?.BASE_URL
            : undefined;
    if (viteBase && viteBase !== './' && viteBase !== '/') {
        const baseWithSlash = viteBase.endsWith('/') ? viteBase : `${viteBase}/`;
        return `${baseWithSlash}data/grammar-v4.json`;
    }
    return `${APP_CONFIG.DATA_BASE_URL}/grammar-v4.json`;
}

function isValidGrammarV4Data(candidate: unknown): candidate is GrammarV4Data {
    if (!candidate || typeof candidate !== 'object') return false;
    const obj = candidate as Partial<GrammarV4Data>;
    return (
        typeof obj.version === 'string' &&
        obj.version.trim().length > 0 &&
        Array.isArray(obj.aiRules) &&
        Array.isArray(obj.sections)
    );
}

function sanitizeAiRules(rawRules: unknown): string[] {
    if (!Array.isArray(rawRules)) return [];
    const cleaned: string[] = [];
    for (let i = 0; i < rawRules.length && cleaned.length < MAX_AI_GRAMMAR_RULES; i += 1) {
        const line = String(rawRules[i] ?? '')
            .normalize('NFC')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, MAX_AI_GRAMMAR_RULE_CHARS);
        if (line) cleaned.push(line);
    }
    return cleaned;
}

/**
 * Lazily loads `data/grammar-v4.json` with single-flight deduplication and session caching.
 * Silently returns `null` when offline, on network/parse error, or when unavailable so
 * callers (including AI translation RAG) never fail or block.
 */
export async function fetchGrammarV4(): Promise<GrammarV4Data | null> {
    if (cachedGrammarV4) {
        return cachedGrammarV4;
    }
    if (inFlightGrammarRequest) {
        return inFlightGrammarRequest;
    }
    if (typeof fetch !== 'function') {
        return null;
    }

    const request = (async (): Promise<GrammarV4Data | null> => {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller
            ? setTimeout(() => controller.abort(), GRAMMAR_FETCH_TIMEOUT_MS)
            : null;

        try {
            const url = resolveGrammarV4Url();
            const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
            if (!res || !res.ok) {
                return null;
            }
            const parsed = (await res.json().catch(() => null)) as unknown;
            if (!isValidGrammarV4Data(parsed)) {
                return null;
            }
            cachedGrammarV4 = parsed;
            return cachedGrammarV4;
        } catch {
            return null;
        } finally {
            if (timeoutId !== null) clearTimeout(timeoutId);
            inFlightGrammarRequest = null;
        }
    })();

    inFlightGrammarRequest = request;
    return request;
}

/**
 * Synchronously reads already-cached Grammar v4.0 AI rules without issuing a network fetch.
 */
export function getCachedGrammarAiRules(): GrammarAiRulesPayload | null {
    if (!cachedGrammarV4) return null;
    const rules = sanitizeAiRules(cachedGrammarV4.aiRules);
    if (rules.length === 0) return null;
    return {
        version: cachedGrammarV4.version.trim(),
        rules
    };
}

/**
 * Dynamically retrieves compact Grammar v4.0 rules for AI RAG prompt injection.
 */
export async function getGrammarAiRules(): Promise<GrammarAiRulesPayload | null> {
    const cached = getCachedGrammarAiRules();
    if (cached) return cached;

    const data = await fetchGrammarV4();
    if (!data) return null;

    const rules = sanitizeAiRules(data.aiRules);
    if (rules.length === 0) return null;
    return {
        version: data.version.trim(),
        rules
    };
}

export function preloadGrammarV4(): Promise<GrammarV4Data | null> {
    return fetchGrammarV4();
}

export function clearGrammarCache(): void {
    cachedGrammarV4 = null;
    inFlightGrammarRequest = null;
}
