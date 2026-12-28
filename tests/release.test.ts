import { copyFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { inspectRelease, verifyDeployment } from '../scripts/check-release.mjs';

const env = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://planner.example.invalid',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_ci_fixture',
};
const origin = 'https://deploy.example.invalid';
const entry = '/_expo/static/js/web/entry-test.js';
const lazy = '/_expo/static/js/web/[section]-test.js';
const css = '/_expo/static/css/global.css';
const index =
  '<link rel="stylesheet" href="' + css + '"><script src="' + entry + '" defer></script>';
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'forma-release-'));
  mkdirSync(join(directory, '_expo/static/js/web'), { recursive: true });
  mkdirSync(join(directory, '_expo/static/css'), { recursive: true });
  writeFileSync(join(directory, 'index.html'), index);
  writeFileSync(join(directory, css), 'body {}');
  writeFileSync(join(directory, entry), 'main(' + JSON.stringify(lazy) + ')');
  writeFileSync(join(directory, lazy), 'client(' + JSON.stringify(Object.values(env)) + ')');
  for (const name of ['_headers', '_redirects'])
    copyFileSync(join('public', name), join(directory, name));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

it('checks the compiled release including lazy scripts, with no credentials sent to the host', async () => {
  const release = inspectRelease(directory, env);
  expect(release.assets.size).toBe(3);
  const request = vi.fn(async (url: string, options: RequestInit) => {
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error' });
    expect(options.headers).toBeUndefined();
    expect(new URL(url).origin).toBe(origin);
    const path = new URL(url).pathname;
    const text = release.assets.get(path);
    if (text)
      return new Response(text, {
        headers: { 'content-type': path.endsWith('.css') ? 'text/css' : 'text/javascript' },
      });
    return new Response(index, { headers });
  });
  await verifyDeployment(release, origin + '/', request);
  expect(request.mock.calls.map(([url]) => url)).toEqual(
    expect.arrayContaining([origin + '/forecast', origin + '/settings', origin + lazy]),
  );
});

it.each([
  ['index.html', '<script src="/missing.js"></script>', 'entry asset'],
  [
    lazy,
    'client("https://wrong.example.invalid","sb_publishable_ci_fixture")',
    'backend configuration',
  ],
  [
    lazy,
    'client("https://planner.example.invalid","sb_publishable_ci_fixture_EXTRA")',
    'backend configuration',
  ],
  [entry, '', 'Empty release asset'],
  ['_redirects', '/* /index.html 301', 'fallback'],
  ['_headers', '/*\n  X-Frame-Options: DENY', 'header policy'],
])('rejects a broken release asset or hosting rule in %s (%#)', (path, contents, message) => {
  writeFileSync(join(directory, path), contents);
  expect(() => inspectRelease(directory, env)).toThrow(message);
});

it.each([
  '',
  'https://localhost',
  'https://host.invalid/subpath',
  'http://host.invalid',
  'https://user:pass@host.invalid',
  'invalid',
])('refuses invalid deployment origins before making requests (%#)', async (url) => {
  const request = vi.fn();
  await expect(verifyDeployment(inspectRelease(directory, env), url, request)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it.each([
  ['/teams', 404, headers, index, 'status'],
  ['/forecast', 200, headers, 'older release', 'differs'],
  ['/settings', 200, { ...headers, 'X-Frame-Options': 'SAMEORIGIN' }, index, 'x-frame-options'],
  [lazy, 200, headers, index, 'response type'],
  [entry, 200, { 'content-type': 'application/javascript' }, 'stale()', 'differs'],
] as const)(
  'detects a broken deployed response on %s without external requests',
  async (path, status, brokenHeaders, body, reason) => {
    const release = inspectRelease(directory, env);
    const request = async (url: string) => {
      const target = new URL(url).pathname;
      if (path === target) return new Response(body, { status, headers: brokenHeaders });
      if (release.assets.has(target))
        return new Response(release.assets.get(target), {
          headers: {
            'content-type': target.endsWith('.css') ? 'text/css' : 'application/javascript',
          },
        });
      return new Response(index, { headers });
    };
    await expect(verifyDeployment(release, origin, request)).rejects.toThrow(reason);
  },
);

it('follows deferred worker references and rejects a partially published bundle', () => {
  const worker = '/_expo/static/js/web/forecast-test.js';
  writeFileSync(
    join(directory, lazy),
    'client(' + JSON.stringify(Object.values(env)) + ');worker(' + JSON.stringify(worker) + ')',
  );
  expect(() => inspectRelease(directory, env)).toThrow('worker asset');
  writeFileSync(join(directory, worker), 'runWorker()');
  expect(inspectRelease(directory, env).assets.has(worker)).toBe(true);
});

it('cannot use public settings left over in an unreachable script', () => {
  writeFileSync(join(directory, entry), 'main()');
  expect(() => inspectRelease(directory, env)).toThrow('backend configuration');
});
