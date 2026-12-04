import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { APP_CONFIG, isAllowedContributionUrl, isAllowedHttpsOrigin } from '@/shared/constants/config';

const ROOT = path.resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
    return fs.readFileSync(path.resolve(ROOT, relPath), 'utf-8');
}

describe('Security Remediation Verification Suite', () => {
    it('hardens supabase/schema.sql across SEC-02, SEC-03, SEC-06, SEC-07, and SEC-20', () => {
        const schema = readRepoFile('supabase/schema.sql');

        expect(schema).toContain("allowed_mime_types");
        expect(schema).toContain("'audio/webm'");
        expect(schema).toContain("'audio/flac'");
        expect(schema).toContain("position('..' in name) = 0");
        expect(schema).toMatch(/name ~ '\^uploads\/\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\/\[a-zA-Z0-9\._-\]\+\\\.\(webm\|ogg\|mp3\|m4a\|wav\|flac\)\$'/);

        expect(schema).toContain('check (length(pronunciation) <= 240)');
        expect(schema).toContain('check (length(contributor_name) <= 120)');
        expect(schema).toContain('check (length(review_note) <= 500)');
        expect(schema).toContain('check (length(audio_path) <= 500)');
        expect(schema).toContain('check (length(audio_url) <= 1000)');
        expect(schema).toContain("check (type <> 'vocab' or trim(vietnamese) <> '')");
        expect(schema).toContain('before insert on public.contributions');
        expect(schema).toContain('new.created_at := now();');
        expect(schema).toContain('new.reviewed_at := null;');
        expect(schema).toContain("new.status := 'pending';");

        expect(schema).toContain('user_id uuid primary key references auth.users(id) on delete cascade');
        expect(schema).toContain('auth.uid() is not null');
        expect(schema).toContain('u.email_confirmed_at is not null');
        expect(schema).toContain('revoke all on function public.is_admin() from public, anon;');
        expect(schema).toContain('grant execute on function public.is_admin() to authenticated;');

        expect(schema).toContain("if v_status <> 'pending' or v_approved_entry_id is not null then");
        expect(schema).toContain("if v_viet = '' or v_ethnic = '' then");
        expect(schema).toContain('create or replace function public.reject_contribution(');
        expect(schema).toContain('revoke all on function public.approve_contribution(');
        expect(schema).toContain('revoke all on function public.reject_contribution(uuid, text) from public, anon;');
        expect(schema).toContain('grant execute on function public.reject_contribution(uuid, text) to authenticated;');

        expect(schema).toContain('using (not is_hidden)');
        expect(schema).toContain('create policy dictionary_entries_admin_select');
    });

    it('removes hardcoded Apps Script URL and enforces HTTPS/loopback URL allowlist in config.ts (SEC-05, SEC-11)', () => {
        const configSource = readRepoFile('src/shared/constants/config.ts');
        expect(configSource).not.toContain('AKfycbz9');
        expect(APP_CONFIG.CONTRIBUTE_URL).not.toContain('AKfycbz9');
        expect(APP_CONFIG.CONTRIBUTE_API_URL).not.toContain('AKfycbz9');
        expect(APP_CONFIG.DASHBOARD_SYNC_URL).toBe('');

        expect(isAllowedHttpsOrigin('https://demo.supabase.co')).toBe(true);
        expect(isAllowedHttpsOrigin('http://localhost:8787')).toBe(true);
        expect(isAllowedHttpsOrigin('http://127.0.0.1:8787')).toBe(true);
        expect(isAllowedHttpsOrigin('http://evil.example.com')).toBe(false);
        expect(isAllowedHttpsOrigin('javascript:alert(1)')).toBe(false);
        expect(isAllowedHttpsOrigin('data:text/html,<h1>x</h1>')).toBe(false);
        expect(isAllowedHttpsOrigin('')).toBe(false);
        expect(isAllowedContributionUrl('https://api.xodang.edu.vn/contribute')).toBe(true);
        expect(isAllowedContributionUrl('http://insecure.example.com/contribute')).toBe(false);
    });

    it('hardens vite.config.ts CSP connect-src and server/preview anti-clickjacking headers (SEC-09, SEC-10)', () => {
        const viteConfig = readRepoFile('vite.config.ts');
        expect(viteConfig).toContain("'X-Frame-Options': 'DENY'");
        expect(viteConfig).toContain("'X-Content-Type-Options': 'nosniff'");
        expect(viteConfig).toContain("'Referrer-Policy': 'strict-origin-when-cross-origin'");
        expect(viteConfig).toContain("frame-ancestors 'none'");
        expect(viteConfig).toMatch(/if\s*\(\(getEnvValue\('VITE_GOOGLE_API_KEY'\)/);

        const metaCspMatch = viteConfig.match(/<meta http-equiv="Content-Security-Policy"[^>]+>/);
        expect(metaCspMatch).not.toBeNull();
        expect(metaCspMatch![0]).not.toContain('frame-ancestors');
        expect(metaCspMatch![0]).toContain("base-uri 'self'");
        expect(metaCspMatch![0]).toContain("form-action 'self'");
        expect(metaCspMatch![0]).toContain("object-src 'none'");
    });

    it('removes inline executable scripts and enforces meta CSP in public/offline.html (SEC-19)', () => {
        const offlineHtml = readRepoFile('public/offline.html');
        const offlineJs = readRepoFile('public/offline.js');

        expect(offlineHtml).toContain('<meta http-equiv="Content-Security-Policy"');
        expect(offlineHtml).toContain("script-src 'self'");
        expect(offlineHtml).toContain('<script src="./offline.js" defer></script>');
        expect(offlineJs.length).toBeGreaterThan(100);

        const scriptTags = Array.from(offlineHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi));
        expect(scriptTags.length).toBeGreaterThan(0);
        for (const [, attrs, body] of scriptTags) {
            expect(attrs).toMatch(/\bsrc=/i);
            expect(body.trim()).toBe('');
        }
    });

    it('pins GitHub Actions to 40-char SHAs with least-privilege permissions and no client API key leak (SEC-13, SEC-14)', () => {
        const deployYml = readRepoFile('.github/workflows/deploy.yml');
        const ciYml = readRepoFile('.github/workflows/ci.yml');

        for (const [name, content] of [
            ['deploy.yml', deployYml],
            ['ci.yml', ciYml]
        ] as const) {
            const usesMatches = Array.from(content.matchAll(/uses:\s*([^\s#]+)/g));
            expect(usesMatches.length, `${name} should use actions`).toBeGreaterThan(0);
            for (const [, ref] of usesMatches) {
                expect(ref, `${name} action ${ref} must pin a 40-char SHA`).toMatch(/^[^@]+@[0-9a-f]{40}$/);
            }
            const checkoutCount = (content.match(/uses:\s*actions\/checkout@[0-9a-f]{40}/g) || []).length;
            const persistFalseCount = (content.match(/persist-credentials:\s*false/g) || []).length;
            expect(persistFalseCount, `${name} must set persist-credentials: false for every checkout`).toBe(checkoutCount);
        }

        expect(deployYml).toContain('permissions: {}');
        expect(deployYml).not.toContain('VITE_GOOGLE_API_KEY');
        expect(deployYml).not.toContain('VITE_DASHBOARD_SYNC_URL');
        expect(ciYml).toContain('pull_request:');
        expect(ciYml).toContain('npm audit --audit-level=high');
        expect(ciYml).toContain('cargo test --locked');
    });
});
