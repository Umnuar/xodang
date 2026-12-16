import '@/styles/features/grammar-guide.css';
import {
    clearGrammarCache,
    fetchGrammarV4,
    type GrammarV4Data,
    type GrammarV4DiachronicYear,
    type GrammarV4Section,
    type GrammarV4TerminologyItem
} from '@/services/grammar.service';
import { stripDiacritics } from '@/services/dictionary.service';

export type GrammarGroupId = 'all' | 'am-vi' | 'cu-phap' | 'dien-ngon' | 'phong-cach';

export interface GrammarGuideHandle {
    refresh(): Promise<void>;
    destroy(): void;
}

interface NormalizedRule {
    label: string;
    form: string;
    meaning: string;
    countVov4: number;
    example: string;
}

interface NormalizedSection {
    id: string;
    chapter: string;
    title: string;
    category: Exclude<GrammarGroupId, 'all'>;
    summary: string;
    formula: string;
    rules: NormalizedRule[];
    searchText: string;
    searchTextFolded: string;
}

interface NormalizedYear {
    year: number;
    articles: number;
    pureUnicodePct: number;
    legacyImePct: number;
    htmlEntityPct: number;
}

interface NormalizedTerm {
    group: string;
    phrase: string;
    glossVi: string;
    freq: number;
    articles: number;
}

interface RawRuleShape {
    label?: unknown;
    title?: unknown;
    form?: unknown;
    pattern?: unknown;
    meaning?: unknown;
    summary?: unknown;
    note?: unknown;
    countVov4?: unknown;
    count?: unknown;
    example?: unknown;
    examples?: Array<{ xd?: string; vi?: string }>;
}

interface RawTermShape extends Partial<GrammarV4TerminologyItem> {
    phrase?: unknown;
    freq?: unknown;
    articles?: unknown;
}

const GROUP_DEFS: ReadonlyArray<{ id: GrammarGroupId; label: string }> = [
    { id: 'all', label: 'Tất cả' },
    { id: 'am-vi', label: 'Âm vị & Chính tả' },
    { id: 'cu-phap', label: 'Cú pháp & Từ loại' },
    { id: 'dien-ngon', label: 'Diễn ngôn & So sánh' },
    { id: 'phong-cach', label: 'Văn phong & Lịch đại' }
];

const activeHandles = new WeakMap<HTMLElement, GrammarGuideHandle>();

function formatIntVi(value: number): string {
    return Math.round(value).toLocaleString('vi-VN');
}

function formatPctVi(value: number): string {
    return `${value.toFixed(2).replace('.', ',')}%`;
}

function formatMillionsVi(value: number): string {
    if (value >= 1_000_000) {
        return `${(value / 1_000_000).toFixed(2).replace('.', ',')} triệu`;
    }
    return formatIntVi(value);
}

function normalizeQueryText(raw: string): { lower: string; folded: string } {
    const nfc = String(raw || '').normalize('NFC').replace(/\s+/g, ' ').trim();
    const lower = nfc.toLowerCase();
    const folded = stripDiacritics(lower).toLowerCase();
    return { lower, folded };
}

function normalizeCategory(raw: unknown): Exclude<GrammarGroupId, 'all'> {
    if (raw === 'am-vi' || raw === 'cu-phap' || raw === 'dien-ngon' || raw === 'phong-cach') {
        return raw;
    }
    return 'cu-phap';
}

function normalizeSections(sections: GrammarV4Section[]): NormalizedSection[] {
    return sections.map((sec, idx) => {
        const record = sec as Record<string, unknown>;
        const chapter =
            typeof record.chapter === 'string' && record.chapter.trim()
                ? record.chapter.trim()
                : typeof sec.badge === 'string' && sec.badge.trim()
                    ? sec.badge.trim()
                    : `Ch. ${sec.order ?? idx + 1}`;
        const title = String(sec.title || '').trim();
        const summary = String(sec.summary || sec.subtitle || '').trim();
        const formula = typeof record.formula === 'string' ? record.formula.trim() : '';
        const category = normalizeCategory(record.category);

        const rawRules = Array.isArray(sec.rules) ? (sec.rules as RawRuleShape[]) : [];
        const rules: NormalizedRule[] = rawRules.map((r) => {
            const label = String(r.label ?? r.title ?? '').trim();
            const form = String(r.form ?? r.pattern ?? label).trim();
            const meaning = String(r.meaning ?? r.summary ?? r.note ?? '').trim();
            const countVal = Number(r.countVov4 ?? r.count ?? 0);
            const countVov4 = Number.isFinite(countVal) && countVal > 0 ? countVal : 0;
            let example = typeof r.example === 'string' ? r.example.trim() : '';
            if (!example && Array.isArray(r.examples) && r.examples.length > 0) {
                const first = r.examples[0];
                example = [first?.xd, first?.vi].filter(Boolean).join(' — ');
            }
            return { label, form, meaning, countVov4, example };
        });

        const searchParts = [
            chapter,
            title,
            summary,
            formula,
            ...rules.flatMap((r) => [r.label, r.form, r.meaning, r.example])
        ];
        const combined = searchParts.join(' ').normalize('NFC').toLowerCase();
        const folded = stripDiacritics(combined).toLowerCase();

        return {
            id: sec.id || `chapter-${idx + 1}`,
            chapter,
            title,
            category,
            summary,
            formula,
            rules,
            searchText: combined,
            searchTextFolded: folded
        };
    });
}

function normalizeDiachronicYears(rawDiachronic: GrammarV4Data['diachronic'] | GrammarV4DiachronicYear[]): NormalizedYear[] {
    const rawList: Array<Record<string, unknown>> = Array.isArray(rawDiachronic)
        ? (rawDiachronic as unknown as Array<Record<string, unknown>>)
        : Array.isArray(rawDiachronic?.years)
            ? (rawDiachronic.years as unknown as Array<Record<string, unknown>>)
            : [];

    return rawList
        .map((item) => {
            const year = Number(item.year ?? 0);
            const articles = Number(item.articles ?? 0);
            const pureUnicodePct = Number(item.pureUnicodePct ?? 0);
            const legacyImePct = Number(item.legacyImePct ?? 0);
            const htmlEntityPct = Number(item.htmlEntityPct ?? item.htmlNamedEntityPct ?? 0);
            return {
                year: Number.isFinite(year) ? year : 0,
                articles: Number.isFinite(articles) ? articles : 0,
                pureUnicodePct: Number.isFinite(pureUnicodePct) ? Math.max(0, Math.min(100, pureUnicodePct)) : 0,
                legacyImePct: Number.isFinite(legacyImePct) ? legacyImePct : 0,
                htmlEntityPct: Number.isFinite(htmlEntityPct) ? htmlEntityPct : 0
            };
        })
        .filter((y) => y.year > 0)
        .sort((a, b) => a.year - b.year);
}

function normalizeTerminology(rawTerms: GrammarV4Data['terminology']): NormalizedTerm[] {
    if (!Array.isArray(rawTerms)) return [];
    return (rawTerms as RawTermShape[])
        .map((item) => {
            const phrase = String(item.phrase ?? item.pattern ?? '').trim();
            const group = String(item.group ?? 'Khác').trim() || 'Khác';
            const glossVi = typeof item.glossVi === 'string' ? item.glossVi.trim() : '';
            const freqRaw = Number(item.freq ?? item.totalFreq ?? 0);
            const articlesRaw = Number(item.articles ?? item.articleCount ?? 0);
            return {
                group,
                phrase,
                glossVi,
                freq: Number.isFinite(freqRaw) ? freqRaw : 0,
                articles: Number.isFinite(articlesRaw) ? articlesRaw : 0
            };
        })
        .filter((t) => t.phrase.length > 0);
}

function createEl<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function renderStatusBox(
    host: HTMLElement,
    title: string,
    description: string,
    action?: { label: string; onClick: () => void; signal: AbortSignal }
): void {
    host.replaceChildren();
    const box = createEl('div', 'grammar-status-box');
    box.setAttribute('role', 'status');
    box.appendChild(createEl('h3', 'grammar-status-title', title));
    box.appendChild(createEl('p', 'grammar-status-desc', description));
    if (action) {
        const btn = createEl('button', 'grammar-retry-btn', action.label);
        btn.type = 'button';
        btn.addEventListener('click', action.onClick, { signal: action.signal });
        box.appendChild(btn);
    }
    host.appendChild(box);
}

export async function mountGrammarGuide(container: HTMLElement): Promise<GrammarGuideHandle> {
    const previous = activeHandles.get(container);
    if (previous) {
        previous.destroy();
    }

    const controller = new AbortController();
    const { signal } = controller;
    let destroyed = false;
    let activeGroup: GrammarGroupId = 'all';
    let searchQuery = '';
    let activeTermGroup = 'ALL';

    const renderFullGuide = (data: GrammarV4Data): void => {
        if (destroyed) return;

        const sections = normalizeSections(data.sections || []);
        const diachronicYears = normalizeDiachronicYears(data.diachronic);
        const terminology = normalizeTerminology(data.terminology);

        const scale = (data.corpusScale || {}) as Record<string, unknown>;
        const articlesCount = Number(scale.vov4Articles ?? 0);
        const sentencesCount = Number(scale.vov4Sentences ?? 0);
        const wordsCount = Number(scale.vov4Words ?? 0);
        const featuresCount = Number(scale.featuresCount ?? 72);
        const yearRange =
            typeof scale.yearRange === 'string' && scale.yearRange.trim()
                ? scale.yearRange.trim()
                : diachronicYears.length >= 2
                    ? `${diachronicYears[0].year}–${diachronicYears[diachronicYears.length - 1].year}`
                    : '2015–2026';
        const yearSpanCount = diachronicYears.length > 0 ? diachronicYears.length : 12;

        const root = createEl('div', 'grammar-guide');
        root.dataset.grammarVersion = data.version || '4.0';

        // 1. Header + 4 KPI overview cards
        const hero = createEl('div', 'grammar-hero');
        const heroTop = createEl('div', 'grammar-hero-top');
        heroTop.appendChild(createEl('h2', 'grammar-hero-title', 'Cẩm nang Ngữ pháp Tiếng Xơ Đăng'));
        heroTop.appendChild(createEl('span', 'grammar-version-badge', `Phiên bản v${data.version || '4.0'}`));
        hero.appendChild(heroTop);
        hero.appendChild(
            createEl(
                'p',
                'grammar-hero-desc',
                'Hệ thống mô tả ngữ pháp thực chứng xây dựng từ kho báo chí & dân gian VOV4 tiếng Xơ Đăng giai đoạn 2015–2026, chuẩn hóa 100% Unicode NFC.'
            )
        );
        root.appendChild(hero);

        const kpiGrid = createEl('div', 'grammar-kpi-grid');
        kpiGrid.setAttribute('role', 'region');
        kpiGrid.setAttribute('aria-label', 'Quy mô ngữ liệu ngữ pháp v4.0');

        const kpiSpecs = [
            {
                value: formatIntVi(articlesCount),
                label: 'Bài viết VOV4',
                sub: 'Ngữ liệu báo chí & văn hóa Xơ Đăng'
            },
            {
                value: formatIntVi(sentencesCount),
                label: 'Câu thực chứng',
                sub: 'Trích xuất & chuẩn hóa Unicode NFC'
            },
            {
                value: formatMillionsVi(wordsCount),
                label: 'Lượt từ phân tích',
                sub: 'Đối chiếu tần suất & phân bố văn phong'
            },
            {
                value: `${formatIntVi(featuresCount)} quy tắc`,
                label: `${yearSpanCount} năm (${yearRange})`,
                sub: `${sections.length} chuyên đề · ${terminology.length} khuôn thuật ngữ`
            }
        ];

        for (const kpi of kpiSpecs) {
            const card = createEl('div', 'grammar-kpi-card');
            card.appendChild(createEl('div', 'grammar-kpi-value', kpi.value));
            card.appendChild(createEl('div', 'grammar-kpi-label', kpi.label));
            card.appendChild(createEl('div', 'grammar-kpi-sub', kpi.sub));
            kpiGrid.appendChild(card);
        }
        root.appendChild(kpiGrid);

        // 2. Search + 5 Group Filter Chips
        const controls = createEl('div', 'grammar-controls');
        const searchRow = createEl('div', 'grammar-search-row');
        const searchInput = createEl('input', 'grammar-search-input');
        searchInput.type = 'search';
        searchInput.id = 'grammarSearchInput';
        searchInput.placeholder = 'Tìm quy tắc, từ Xơ Đăng (tơdroăng, ôh tá, châ) hoặc tiếng Việt không dấu...';
        searchInput.setAttribute('aria-label', 'Tìm kiếm quy tắc ngữ pháp tiếng Xơ Đăng');
        searchInput.autocomplete = 'off';
        searchInput.value = searchQuery;

        const clearBtn = createEl('button', 'grammar-clear-btn', 'Xóa');
        clearBtn.type = 'button';
        clearBtn.hidden = searchQuery.length === 0;
        clearBtn.setAttribute('aria-label', 'Xóa từ khóa tìm kiếm ngữ pháp');

        searchRow.appendChild(searchInput);
        searchRow.appendChild(clearBtn);
        controls.appendChild(searchRow);

        const groupCounts = new Map<GrammarGroupId, number>();
        groupCounts.set('all', sections.length);
        for (const sec of sections) {
            groupCounts.set(sec.category, (groupCounts.get(sec.category) || 0) + 1);
        }

        const chipGroup = createEl('div', 'grammar-chip-group');
        chipGroup.setAttribute('role', 'group');
        chipGroup.setAttribute('aria-label', 'Lọc chuyên đề ngữ pháp theo nhóm');

        const chipButtons = new Map<GrammarGroupId, HTMLButtonElement>();
        for (const def of GROUP_DEFS) {
            const count = groupCounts.get(def.id) || 0;
            const chipLabel = def.id === 'all' ? `${def.label} (${count})` : def.label;
            const chip = createEl('button', 'grammar-chip', chipLabel);
            chip.type = 'button';
            chip.dataset.grammarGroup = def.id;
            chip.setAttribute('aria-pressed', String(activeGroup === def.id));
            if (activeGroup === def.id) chip.classList.add('is-active');
            chipButtons.set(def.id, chip);
            chipGroup.appendChild(chip);
        }
        controls.appendChild(chipGroup);

        const metaRow = createEl('div', 'grammar-meta-row');
        const resultCountEl = createEl('span', 'grammar-result-count');
        resultCountEl.setAttribute('aria-live', 'polite');
        metaRow.appendChild(resultCountEl);
        controls.appendChild(metaRow);
        root.appendChild(controls);

        // 3. Chapters Host
        const chaptersList = createEl('div', 'grammar-chapters-list');
        chaptersList.id = 'grammarChaptersList';
        root.appendChild(chaptersList);

        const syncChipStates = (): void => {
            for (const [id, btn] of chipButtons.entries()) {
                const isSelected = id === activeGroup;
                btn.classList.toggle('is-active', isSelected);
                btn.setAttribute('aria-pressed', String(isSelected));
            }
        };

        const renderChapters = (): void => {
            chaptersList.replaceChildren();
            const q = normalizeQueryText(searchQuery);
            const hasQuery = q.lower.length > 0;
            clearBtn.hidden = !hasQuery;

            const filtered = sections.filter((sec) => {
                if (activeGroup !== 'all' && sec.category !== activeGroup) {
                    return false;
                }
                if (!hasQuery) return true;
                return sec.searchText.includes(q.lower) || sec.searchTextFolded.includes(q.folded);
            });

            resultCountEl.textContent = `Hiển thị ${filtered.length} / ${sections.length} chuyên đề`;

            if (filtered.length === 0) {
                renderStatusBox(
                    chaptersList,
                    'Không tìm thấy chuyên đề phù hợp',
                    'Thử đổi từ khóa (ví dụ: tơdroăng, ôh tá, châ, bị động) hoặc chọn lại nhóm "Tất cả".',
                    {
                        label: 'Xóa bộ lọc',
                        onClick: () => {
                            searchQuery = '';
                            activeGroup = 'all';
                            searchInput.value = '';
                            syncChipStates();
                            renderChapters();
                        },
                        signal
                    }
                );
                return;
            }

            const frag = document.createDocumentFragment();
            filtered.forEach((sec, index) => {
                const details = createEl('details', 'grammar-chapter');
                details.dataset.chapterId = sec.id;
                details.dataset.chapterCategory = sec.category;
                if (hasQuery || index === 0) {
                    details.open = true;
                }

                const summaryEl = createEl('summary', 'grammar-chapter-summary');
                const head = createEl('div', 'grammar-chapter-head');
                head.appendChild(createEl('span', 'grammar-chapter-badge', sec.chapter));
                head.appendChild(createEl('span', 'grammar-chapter-title', sec.title));

                const right = createEl('div', 'grammar-chapter-right');
                right.appendChild(createEl('span', 'grammar-rule-count', `${sec.rules.length} quy tắc`));
                const chev = createEl('span', 'grammar-chevron');
                chev.setAttribute('aria-hidden', 'true');
                right.appendChild(chev);

                summaryEl.appendChild(head);
                summaryEl.appendChild(right);
                details.appendChild(summaryEl);

                const body = createEl('div', 'grammar-chapter-body');
                if (sec.summary) {
                    body.appendChild(createEl('p', 'grammar-chapter-summary-text', sec.summary));
                }

                if (sec.formula) {
                    const formulaBox = createEl('div', 'grammar-formula-box');
                    formulaBox.appendChild(createEl('span', 'grammar-formula-label', 'Công thức cú pháp'));
                    formulaBox.appendChild(createEl('code', 'grammar-formula-code', sec.formula));
                    body.appendChild(formulaBox);
                }

                if (sec.rules.length > 0) {
                    const tableWrap = createEl('div', 'grammar-table-wrap');
                    const table = createEl('table', 'grammar-rules-table');

                    const thead = document.createElement('thead');
                    const headRow = document.createElement('tr');
                    for (const colTitle of ['Ký hiệu / Dạng', 'Ý nghĩa & Quy tắc', 'Tần suất VOV4', 'Ví dụ thực chứng']) {
                        const th = document.createElement('th');
                        th.scope = 'col';
                        th.textContent = colTitle;
                        headRow.appendChild(th);
                    }
                    thead.appendChild(headRow);
                    table.appendChild(thead);

                    const tbody = document.createElement('tbody');
                    for (const rule of sec.rules) {
                        const tr = document.createElement('tr');

                        const tdForm = document.createElement('td');
                        tdForm.appendChild(createEl('span', 'grammar-rule-form', rule.form || rule.label));
                        if (rule.label && rule.label !== rule.form) {
                            tdForm.appendChild(createEl('span', 'grammar-rule-label', rule.label));
                        }
                        tr.appendChild(tdForm);

                        const tdMeaning = document.createElement('td');
                        tdMeaning.textContent = rule.meaning || '—';
                        tr.appendChild(tdMeaning);

                        const tdCount = createEl(
                            'td',
                            'grammar-rule-count-cell',
                            rule.countVov4 > 0 ? formatIntVi(rule.countVov4) : '—'
                        );
                        tr.appendChild(tdCount);

                        const tdEx = createEl('td', 'grammar-rule-example', rule.example || '—');
                        tr.appendChild(tdEx);

                        tbody.appendChild(tr);
                    }
                    table.appendChild(tbody);
                    tableWrap.appendChild(table);
                    body.appendChild(tableWrap);
                }

                details.appendChild(body);
                frag.appendChild(details);
            });

            chaptersList.appendChild(frag);
        };

        searchInput.addEventListener(
            'input',
            () => {
                searchQuery = searchInput.value;
                renderChapters();
            },
            { signal }
        );

        clearBtn.addEventListener(
            'click',
            () => {
                searchQuery = '';
                searchInput.value = '';
                renderChapters();
                searchInput.focus();
            },
            { signal }
        );

        for (const [groupId, btn] of chipButtons.entries()) {
            btn.addEventListener(
                'click',
                () => {
                    activeGroup = groupId;
                    syncChipStates();
                    renderChapters();
                },
                { signal }
            );
        }

        renderChapters();

        // 4. Diachronic 12-Year Digitization Curve (2015–2026)
        if (diachronicYears.length > 0) {
            const diaSection = createEl('section', 'grammar-section-card');
            diaSection.setAttribute('aria-label', 'Đường cong số hóa Unicode 12 năm');
            diaSection.appendChild(
                createEl(
                    'h3',
                    'grammar-section-title',
                    `Đường cong số hóa Unicode ${diachronicYears.length} năm (${yearRange})`
                )
            );
            const firstY = diachronicYears[0];
            const lastY = diachronicYears[diachronicYears.length - 1];
            diaSection.appendChild(
                createEl(
                    'p',
                    'grammar-section-sub',
                    `Tỷ lệ bài viết tiếng Xơ Đăng đạt chuẩn Unicode thuần trên VOV4 tăng từ ${formatPctVi(firstY.pureUnicodePct)} (${firstY.year}) lên ${formatPctVi(lastY.pureUnicodePct)} (${lastY.year}).`
                )
            );

            const diaList = createEl('div', 'grammar-diachronic-list');
            diaList.id = 'grammarDiachronicList';

            for (const row of diachronicYears) {
                const rowEl = createEl('div', 'grammar-diachronic-row');
                rowEl.dataset.year = String(row.year);

                rowEl.appendChild(createEl('span', 'grammar-year-label', String(row.year)));

                const track = createEl('div', 'grammar-bar-track');
                track.setAttribute('role', 'progressbar');
                track.setAttribute('aria-label', `Năm ${row.year}: ${formatPctVi(row.pureUnicodePct)} Unicode thuần`);
                track.setAttribute('aria-valuemin', '0');
                track.setAttribute('aria-valuemax', '100');
                track.setAttribute('aria-valuenow', String(Math.round(row.pureUnicodePct)));

                const fillClass =
                    row.pureUnicodePct >= 85
                        ? 'grammar-bar-fill'
                        : row.pureUnicodePct >= 45
                            ? 'grammar-bar-fill is-mid'
                            : 'grammar-bar-fill is-low';
                const fill = createEl('div', fillClass);
                fill.style.width = `${row.pureUnicodePct}%`;
                track.appendChild(fill);
                rowEl.appendChild(track);

                rowEl.appendChild(createEl('span', 'grammar-pct-label', formatPctVi(row.pureUnicodePct)));
                rowEl.appendChild(createEl('span', 'grammar-articles-label', `${formatIntVi(row.articles)} bài`));

                diaList.appendChild(rowEl);
            }
            diaSection.appendChild(diaList);
            root.appendChild(diaSection);
        }

        // 5. 24 Modern Terminology Patterns
        if (terminology.length > 0) {
            const termSection = createEl('section', 'grammar-section-card');
            termSection.setAttribute('aria-label', 'Khuôn mẫu thuật ngữ hiện đại tiếng Xơ Đăng');
            termSection.appendChild(
                createEl(
                    'h3',
                    'grammar-section-title',
                    `${terminology.length} khuôn mẫu thuật ngữ hiện đại trên VOV4`
                )
            );
            termSection.appendChild(
                createEl(
                    'p',
                    'grammar-section-sub',
                    'Các cụm thuật ngữ hành chính, kinh tế, cộng đồng và truyền thông có tần suất cao nhất trong 42.013 bài báo Xơ Đăng.'
                )
            );

            const termGroups = Array.from(new Set(terminology.map((t) => t.group)));
            const termChipRow = createEl('div', 'grammar-chip-group');
            termChipRow.setAttribute('role', 'group');
            termChipRow.setAttribute('aria-label', 'Lọc thuật ngữ theo lĩnh vực');

            const termChipButtons = new Map<string, HTMLButtonElement>();
            const allTermBtn = createEl('button', 'grammar-chip is-active', `Tất cả (${terminology.length})`);
            allTermBtn.type = 'button';
            allTermBtn.setAttribute('aria-pressed', 'true');
            termChipButtons.set('ALL', allTermBtn);
            termChipRow.appendChild(allTermBtn);

            for (const grp of termGroups) {
                const btn = createEl('button', 'grammar-chip', grp);
                btn.type = 'button';
                btn.setAttribute('aria-pressed', 'false');
                termChipButtons.set(grp, btn);
                termChipRow.appendChild(btn);
            }
            termSection.appendChild(termChipRow);

            const termGrid = createEl('div', 'grammar-term-grid');
            termGrid.id = 'grammarTerminologyGrid';
            termSection.appendChild(termGrid);

            const renderTerminology = (): void => {
                termGrid.replaceChildren();
                const items =
                    activeTermGroup === 'ALL'
                        ? terminology
                        : terminology.filter((t) => t.group === activeTermGroup);
                const frag = document.createDocumentFragment();
                for (const item of items) {
                    const card = createEl('div', 'grammar-term-card');
                    card.appendChild(createEl('div', 'grammar-term-phrase', item.phrase));
                    card.appendChild(createEl('span', 'grammar-term-group', item.group));
                    const metaText = item.glossVi
                        ? `${item.glossVi} · ${formatIntVi(item.freq)} lượt (${formatIntVi(item.articles)} bài)`
                        : `${formatIntVi(item.freq)} lượt · ${formatIntVi(item.articles)} bài`;
                    card.appendChild(createEl('div', 'grammar-term-meta', metaText));
                    frag.appendChild(card);
                }
                termGrid.appendChild(frag);
            };

            for (const [grpKey, btn] of termChipButtons.entries()) {
                btn.addEventListener(
                    'click',
                    () => {
                        activeTermGroup = grpKey;
                        for (const [k, b] of termChipButtons.entries()) {
                            const active = k === activeTermGroup;
                            b.classList.toggle('is-active', active);
                            b.setAttribute('aria-pressed', String(active));
                        }
                        renderTerminology();
                    },
                    { signal }
                );
            }

            renderTerminology();
            root.appendChild(termSection);
        }

        container.replaceChildren(root);
    };

    const loadAndRender = async (forceReload = false): Promise<void> => {
        if (destroyed) return;
        if (forceReload) {
            clearGrammarCache();
        }
        renderStatusBox(
            container,
            'Đang tải Cẩm nang Ngữ pháp v4.0...',
            'Đang nạp dữ liệu 12 chuyên đề ngữ pháp thực chứng từ kho VOV4.'
        );
        const data = await fetchGrammarV4();
        if (destroyed) return;
        if (!data || !Array.isArray(data.sections) || data.sections.length === 0) {
            renderStatusBox(
                container,
                'Chưa thể tải Cẩm nang Ngữ pháp v4.0',
                'Dữ liệu ngữ pháp đang ngoại tuyến hoặc không phản hồi. Vui lòng kiểm tra kết nối và thử lại.',
                {
                    label: 'Thử tải lại',
                    onClick: () => {
                        void loadAndRender(true);
                    },
                    signal
                }
            );
            return;
        }
        renderFullGuide(data);
    };

    const handle: GrammarGuideHandle = {
        refresh: () => loadAndRender(true),
        destroy: () => {
            if (destroyed) return;
            destroyed = true;
            controller.abort();
            container.replaceChildren();
            if (activeHandles.get(container) === handle) {
                activeHandles.delete(container);
            }
        }
    };

    activeHandles.set(container, handle);
    await loadAndRender(false);
    return handle;
}
