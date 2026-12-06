const viteEnv = (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env) || {};
const nodeEnv = (typeof process !== 'undefined' && process.env) ? process.env : {};
const stripTrailingSlashes = (value: string): string => value.replace(/\/+$/, '');
const LOOPBACK_HOSTS = new Set<string>(['localhost', '127.0.0.1', '[::1]']);

export function isAllowedHttpsOrigin(rawUrl: string): boolean {
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(trimmed);
        if (parsed.username || parsed.password) return false;
        if (parsed.protocol === 'https:') return true;
        if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname)) return true;
        return false;
    } catch {
        return false;
    }
}

export function isAllowedContributionUrl(rawUrl: string): boolean {
    return isAllowedHttpsOrigin(rawUrl);
}

function resolveAllowedEndpoint(rawUrl: string | undefined): string {
    const trimmed = (rawUrl || '').trim();
    return isAllowedContributionUrl(trimmed) ? trimmed : '';
}

function resolveAllowedBaseUrl(rawUrl: string | undefined): string {
    const trimmed = (rawUrl || '').trim();
    return isAllowedHttpsOrigin(trimmed) ? stripTrailingSlashes(trimmed) : '';
}

const configuredContributeUrl = resolveAllowedEndpoint(
    viteEnv.VITE_CONTRIBUTE_URL || nodeEnv.VITE_CONTRIBUTE_URL
);
const configuredContributeApiUrl = resolveAllowedEndpoint(
    viteEnv.VITE_CONTRIBUTE_API_URL || nodeEnv.VITE_CONTRIBUTE_API_URL || configuredContributeUrl
);

export const APP_CONFIG = {
    GOOGLE_API_KEY: viteEnv.VITE_GOOGLE_API_KEY || nodeEnv.VITE_GOOGLE_API_KEY || nodeEnv.GOOGLE_SHEETS_API_KEY || '',
    SHEET_ID: viteEnv.VITE_SHEET_ID || nodeEnv.VITE_SHEET_ID || '1Z59pDBu_tGwlYqUeS1-VJLpcHozp7LbxnC_-qhT3iHs',
    DICTIONARY_RANGE: 'Tu_Dien!A2:F',
    CHAT_RANGE: 'Data_Chat!A2:B',
    QUIZ_RANGE: 'Data_Tracnghiem!A2:H',
    CONTRIBUTE_URL: configuredContributeUrl,
    CONTRIBUTE_API_URL: configuredContributeApiUrl,
    AI_TRANSLATE_URL: resolveAllowedEndpoint(viteEnv.VITE_AI_TRANSLATE_URL || nodeEnv.VITE_AI_TRANSLATE_URL),
    DATA_BASE_URL: stripTrailingSlashes(viteEnv.VITE_DATA_BASE_URL || nodeEnv.VITE_DATA_BASE_URL || './data'),
    AUDIO_BASE_URL: stripTrailingSlashes(viteEnv.VITE_AUDIO_BASE_URL || nodeEnv.VITE_AUDIO_BASE_URL || './audio'),
    AUDIO_CACHE_NAME: 'tudien-audio',
    APP_CACHE_NAME: 'tudien-modular-v10.0.5',
    REQUEST_TIMEOUT_MS: 8000,
    UPLOAD_TIMEOUT_MS: 45000,
    DASHBOARD_SYNC_URL: '',
    SUPABASE_URL: resolveAllowedBaseUrl(viteEnv.VITE_SUPABASE_URL || nodeEnv.VITE_SUPABASE_URL || ''),
    SUPABASE_ANON_KEY: (viteEnv.VITE_SUPABASE_ANON_KEY || nodeEnv.VITE_SUPABASE_ANON_KEY || '').trim()
} as const;

export const GOOGLE_CONFIG = {
    API_KEY: APP_CONFIG.GOOGLE_API_KEY,
    SHEET_ID: APP_CONFIG.SHEET_ID
} as const;

export const ALLOWED_SHEET_RANGES = new Set<string>([
    APP_CONFIG.DICTIONARY_RANGE,
    APP_CONFIG.CHAT_RANGE,
    APP_CONFIG.QUIZ_RANGE,
    'Tudien!A2:E',
    'Tracnghiem!A2:G',
    'Chat!A2:D'
]);
