export type DashboardTabId = 'overview' | 'contributions' | 'dictionary' | 'content' | 'learners';

export type DictionarySubTabId = 'entries' | 'p0' | 'kwic';
export type ContentSubTabId = 'quiz' | 'game' | 'chat';
export type LearnersSubTabId = 'learners' | 'certificates';
export type LearnersCertFilter = 'ALL' | 'game' | 'quiz';
export type ContributionFilterStatus = 'pending' | 'approved' | 'rejected' | 'all';
export type EntryKindValue = 'word' | 'phrase' | 'sentence';
export type EntryKindFilter = 'ALL' | EntryKindValue;
export type DictionaryHealthFilter =
    | 'ALL'
    | 'MISSING_AUDIO'
    | 'MISSING_PRONUNCIATION'
    | 'MISSING_EXAMPLE'
    | 'PENDING_REVIEW';
export type CloudSyncStatus = 'local' | 'configured' | 'synced' | 'fallback';

export interface LiveRecentEntry {
    id: number;
    viet: string;
    ethnic: string;
    entryKind: EntryKindValue;
    status: string;
    updatedAt: string;
}

export interface LiveOverviewMetrics {
    dictTotal: number;
    dictWithAudio: number;
    dictWithPronunciation: number;
    dictWithExample: number;
    dictVerified: number;
    quizTotal: number;
    gameTotal: number;
    chatTotal: number;
    recentEntries: LiveRecentEntry[];
    fetchedAt: string;
}

export type DashboardDatasetName =
    | 'overview'
    | 'p0-qa'
    | 'kwic'
    | 'tudien';

export interface StatusBucket {
    key: string;
    label: string;
    count: number;
    color: string;
}

export interface VovCategoryMetric {
    slug: string;
    label: string;
    group: string;
    sentences: number;
    articles: number;
    words: number;
}

export interface DerivativePrefixMetric {
    prefix: string;
    role: string;
    hits: number;
}

export interface DialectSubgroupMetric {
    code: string;
    total: number;
}

export interface SourceRow {
    id: number;
    group: string;
    name: string;
    tier: string;
    inCount: string;
    outCount: string;
    loc: string;
    note: string;
}

export interface DashboardOverviewData {
    generatedAt: string;
    totalRows: number;
    sheetCounts: Record<string, number>;
    quizTopicCount?: number;
    tuDienAudio: number;
    tuDienStatus: StatusBucket[];
    kwicPriority: StatusBucket[];
    kwicOrigin: StatusBucket[];
    gameStatus: {
        ok: number;
        missingPrompt: number;
        missingTone: number;
        kuePrefix: number;
    };
    vovCategories: VovCategoryMetric[];
    dialectSubgroups: DialectSubgroupMetric[];
    derivativePrefixes: DerivativePrefixMetric[];
    sourceRows: SourceRow[];
}

export interface P0Item {
    id: number;
    sheet: string;
    origRow: string;
    vi: string;
    xd: string;
    audioId: string;
    flag: string;
    note: string;
}

export interface GameReviewItem {
    id: string;
    mode: string;
    prompt: string;
    missingPrompt: boolean;
    answer: string;
    block: number;
    cat: string;
    status: string;
}

export interface QuizReviewItem {
    id: string;
    q: string;
    a: string;
    b: string;
    c: string;
    d: string;
    ans: string;
    cat: string;
    note: string;
}

export interface ChatReviewItem {
    id: number;
    q: string;
    a: string;
}

export interface DashboardP0QaData {
    p0: P0Item[];
    game: GameReviewItem[];
    quiz: QuizReviewItem[];
    chat: ChatReviewItem[];
}

export interface KwicRow {
    stt: number;
    word: string;
    origin: string;
    priority: string;
    freq: number;
    articles: number;
    morph: string;
    posGuess: string;
    collocations: string[];
    refs: string[];
    autoVi: string;
    autoNote: string;
    c1: string;
    c2: string;
    c3: string;
    url: string;
    teacherInit: string;
}

export interface TuDienRow {
    i: number;
    v: string;
    x: string;
    p: string;
    a: string;
    ev: string;
    ex: string;
    t: string;
    d: string;
    b: string;
    s: string[];
    f: number;
    st: string;
    tr: string;
    sbId?: number;
    kind?: EntryKindValue;
    hidden?: boolean;
    note?: string;
}

export interface KwicJudgment {
    vi: string;
    status: string;
    note: string;
    word?: string;
    priority?: string;
}

export interface TuDienEdit {
    viet?: string;
    ethnic?: string;
    kind?: EntryKindValue;
    pronunciation?: string;
    audioUrl?: string;
    exampleViet?: string;
    exampleEthnic?: string;
    topic?: string;
    dakTo: string;
    vov4?: string;
    status: string;
    reviewNote?: string;
    hidden?: boolean;
    deleted?: boolean;
}

export interface DashboardEditItem {
    id: string;
    sheet: string;
    sheetLabel: string;
    rowId: string;
    fieldKey: string;
    fieldLabel: string;
    oldVal: string;
    newVal: string;
    note: string;
    ts: string;
}

export interface DashboardPersistedState {
    queue: DashboardEditItem[];
    p0Fixed: Record<string, string>;
    gameFixed: Record<string, string>;
    quizFixed: Record<string, string>;
    kwicJudgments: Record<number, KwicJudgment>;
    tuDienEdits: Record<number, TuDienEdit>;
    addedEntries: TuDienRow[];
    quizEdits: Record<string, QuizReviewItem>;
    addedQuizzes: QuizReviewItem[];
    deletedQuizIds: string[];
    gameEdits: Record<string, GameReviewItem>;
    addedGames: GameReviewItem[];
    deletedGameIds: string[];
    chatEdits: Record<number, ChatReviewItem>;
    addedChats: ChatReviewItem[];
    deletedChatIds: number[];
}

export interface DashboardUiState {
    activeTab: DashboardTabId;
    activeDonutKey: string | null;
    contribStatusFilter: ContributionFilterStatus;
    contribSearch: string;
    contribPage: number;
    dictSubTab: DictionarySubTabId;
    contentSubTab: ContentSubTabId;
    gameFilter: string;
    gamePage: number;
    gameSearch: string;
    quizSearch: string;
    quizPage: number;
    chatSearch: string;
    chatPage: number;
    kwicPriorityFilter: string;
    kwicOriginFilter: string;
    kwicStatusFilter: 'ALL' | 'UNREVIEWED' | 'REVIEWED';
    kwicSearch: string;
    kwicPage: number;
    kwicSelectedStt: number | null;
    tuDienSearch: string;
    tuDienKindFilter: EntryKindFilter;
    tuDienStatusFilter: string;
    tuDienTopicFilter: string;
    tuDienAudioOnly: boolean;
    tuDienHealthFilter: DictionaryHealthFilter;
    tuDienShowHidden: boolean;
    tuDienPage: number;
    tuDienStudioMode: boolean;
    dictToolsExpanded: boolean;
    learnersSubTab: LearnersSubTabId;
    learnersSearch: string;
    learnersPage: number;
    learnersCertFilter: LearnersCertFilter;
    playingAudioId: string | null;
    unlocked: boolean;
    adminEmail: string | null;
    isCloudMode: boolean;
    cloudSyncStatus: CloudSyncStatus;
    cloudSyncDetail: string;
    pendingContributionsCount: number | null;
    p0TotalCount: number | null;
    liveMetrics: LiveOverviewMetrics | null;
}

export interface DashboardContext {
    state: DashboardUiState;
    persisted: DashboardPersistedState;
    overview: DashboardOverviewData | null;
    rerender: () => void;
    rerenderChrome: () => void;
    jumpToTab: (tab: DashboardTabId, configure?: (s: DashboardUiState) => void) => void;
    exportCsv: () => void;
    stageEdit: (
        sheetKey: string,
        rowLabel: string,
        fieldKey: string,
        oldVal: string,
        newVal: string,
        noteVal?: string
    ) => boolean;
    savePersisted: () => Promise<void>;
    playAudio: (audioId: string) => void;
    syncAudioButtons: (playingId?: string | null) => void;
    notify: (msg: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
    openAuthModal: () => void;
    refreshAppData: (
        scope: 'dictionary' | 'quiz' | 'chat' | 'all',
        options?: {
            skipPendingCount?: boolean;
            lightweight?: boolean;
            audioCountDelta?: number;
            dictTotalDelta?: number;
        }
    ) => void;
    setPendingCount: (count: number | null) => void;
    setCloudSyncStatus: (status: CloudSyncStatus, detail?: string) => void;
    setP0TotalCount: (count: number) => void;
    registerViewCleanup: (fn: () => void) => () => void;
    registerOverlayCleanup: (fn: () => void) => () => void;
}
