import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, loadEnv } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOOPBACK_HOSTS = new Set<string>(['localhost', '127.0.0.1', '[::1]']);
const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';

const SECURITY_HEADERS: Record<string, string> = {
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
};

export default defineConfig(({ command, mode }) => {
    const loadedEnv = loadEnv(mode, __dirname, '');
    const getEnvValue = (key: string): string | undefined => process.env[key] || loadedEnv[key];

    return {
        base: './',
        root: '.',
        publicDir: 'public',
        plugins: [
            {
                name: 'html-transform-csp',
                enforce: 'pre',
                transform(source, id) {
                    if (command !== 'build' || id !== path.resolve(__dirname, 'src/service-worker.ts').replace(/\\/g, '/')) {
                        return;
                    }
                    const offlinePage = "'./offline.html',";
                    if (!source.includes(offlinePage)) this.error('Missing offline page in the service worker precache');
                    return source.replace(offlinePage, `${offlinePage}\n    './offline.js',`);
                },
                transformIndexHtml(html, ctx) {
                    const htmlBasename = ctx.filename ? path.basename(ctx.filename) : '';
                    if (command === 'build' && (htmlBasename === 'index.html' || htmlBasename === 'games.html')) {
                        const appendEnvOrigin = (sources: string[], rawUrl: string | undefined) => {
                            if (!rawUrl) return;
                            try {
                                const parsed = new URL(rawUrl.trim());
                                const isAllowed = !parsed.username && !parsed.password
                                    && (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname)));
                                if (!isAllowed) return;
                                if (sources.indexOf(parsed.origin) === -1) {
                                    sources.push(parsed.origin);
                                }
                            } catch {
                            }
                        };
                        const connectSources = [
                            "'self'",
                            'https://cdn.jsdelivr.net',
                            'https://huggingface.co',
                            'https://cdn-lfs.hf.co',
                            'https://cdn-lfs-us-1.hf.co',
                            'https://cdn-lfs-eu-1.hf.co'
                        ];
                        if ((getEnvValue('VITE_GOOGLE_API_KEY') || '').trim()) {
                            connectSources.push('https://sheets.googleapis.com');
                        }
                        const mediaSources = ["'self'", 'blob:', 'data:'];
                        appendEnvOrigin(connectSources, getEnvValue('VITE_CONTRIBUTE_URL'));
                        appendEnvOrigin(connectSources, getEnvValue('VITE_CONTRIBUTE_API_URL'));
                        appendEnvOrigin(connectSources, getEnvValue('VITE_DATA_BASE_URL'));
                        appendEnvOrigin(connectSources, getEnvValue('VITE_AUDIO_BASE_URL'));
                        appendEnvOrigin(mediaSources, getEnvValue('VITE_AUDIO_BASE_URL'));
                        if (connectSources.includes('https://script.google.com')) {
                            connectSources.push('https://script.googleusercontent.com');
                        }
                        appendEnvOrigin(connectSources, getEnvValue('VITE_SUPABASE_URL'));
                        appendEnvOrigin(mediaSources, getEnvValue('VITE_SUPABASE_URL'));
                        appendEnvOrigin(connectSources, getEnvValue('VITE_AI_TRANSLATE_URL'));
                        const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${TRANSFORMERS_CDN} ${TRANSFORMERS_CDN}/; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; media-src ${mediaSources.join(' ')}; connect-src ${connectSources.join(' ')}; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; img-src 'self' data:;">`;
                        return html.replace(/<head(\s[^>]*)?>/i, (match) => `${match}\n    ${cspMeta}`);
                    }
                    return html;
                }
            }
        ],
        worker: {
            format: 'es'
        },
        resolve: {
            alias: {
                '@': path.resolve(__dirname, 'src'),
                '@shared': path.resolve(__dirname, 'src/shared'),
                '@snapshot/data': path.resolve(__dirname, 'src/shared/data/snapshot-fallback.ts'),
                '@snapshot': path.resolve(__dirname, 'src/shared/data/snapshot-fallback.ts')
            }
        },
        build: {
            outDir: 'dist',
            emptyOutDir: true,
            rollupOptions: {
                input: {
                    main: path.resolve(__dirname, 'index.html'),
                    games: path.resolve(__dirname, 'games.html'),
                    sw: path.resolve(__dirname, 'src/service-worker.ts')
                },
                output: {
                    entryFileNames: (chunkInfo) => {
                        if (chunkInfo.name === 'sw') {
                            return 'service-worker.js';
                        }
                        return 'assets/[name]-[hash].js';
                    }
                }
            }
        },
        server: {
            port: 3000,
            open: false,
            headers: SECURITY_HEADERS
        },
        preview: {
            headers: SECURITY_HEADERS
        }
    };
});
