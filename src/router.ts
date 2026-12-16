export type RouteChangeCallback = (route: string) => void | Promise<void>;
export type QuizSubView = 'practice' | 'grammar';

const GRAMMAR_HASH_ALIASES = new Set<string>(['grammar', 'ngu-phap']);
let pendingQuizSubView: QuizSubView | null = null;

function extractNormalizedHashKey(rawHash: string): string {
    return rawHash.replace(/^#\/?/, '').split('?')[0].trim().toLowerCase();
}

export function isGrammarHash(rawHash: string): boolean {
    return GRAMMAR_HASH_ALIASES.has(extractNormalizedHashKey(rawHash));
}

export function consumePendingQuizSubView(): QuizSubView | null {
    const next = pendingQuizSubView;
    pendingQuizSubView = null;
    return next;
}

export class HashRouter {
    private routes = new Set<string>();
    private aliases = new Map<string, string>();
    private defaultRoute: string;
    private listener?: RouteChangeCallback;

    constructor(routes: string[], defaultRoute: string = 'home', aliases: Record<string, string> = {}) {
        this.routes = new Set(routes.map((route) => route.trim().toLowerCase()));
        this.defaultRoute = defaultRoute.trim().toLowerCase();
        Object.entries(aliases).forEach(([alias, target]) => {
            this.aliases.set(alias.trim().toLowerCase(), target.trim().toLowerCase());
        });
    }

    init(callback: RouteChangeCallback): void {
        this.listener = callback;
        window.addEventListener('hashchange', () => this.handleRoute());
        this.handleRoute();
    }

    navigate(route: string): void {
        const normalized = this.resolveRoute(route);
        if (isGrammarHash(route)) {
            pendingQuizSubView = 'grammar';
        }
        const targetHash = `#${normalized}`;
        if (window.location.hash.toLowerCase() === targetHash) {
            this.handleRoute();
        } else {
            window.location.hash = targetHash;
        }
    }

    private resolveRoute(rawRoute: string): string {
        const cleaned = extractNormalizedHashKey(rawRoute);
        const mapped = this.aliases.get(cleaned) || cleaned;
        return this.routes.has(mapped) ? mapped : this.defaultRoute;
    }

    private handleRoute(): void {
        if (isGrammarHash(window.location.hash)) {
            pendingQuizSubView = 'grammar';
        }
        const activeRoute = this.resolveRoute(window.location.hash);
        this.listener?.(activeRoute);
    }
}

export const router = new HashRouter(['home', 'contribute', 'quiz', 'game', 'profile', 'dashboard'], 'home', {
    admin: 'dashboard',
    account: 'profile',
    grammar: 'quiz',
    'ngu-phap': 'quiz'
});
