import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validatePublicConfig } from '../scripts/check-config.mjs';
const config = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture',
};
describe('release configuration', () => {
  it.each([
    'https://me:secret@example.com',
    'https://example.com/path',
    'https://example.com?secret=unsafe',
    'https://example.com/#test',
    'https://127.1',
    'https://[::1]',
    'https://dev.localhost',
    'https://localhost.',
    'https://0.0.0.0',
  ])('refuses %s as a release origin', (url) => {
    expect(() =>
      validatePublicConfig({ ...config, EXPO_PUBLIC_SUPABASE_URL: url }, true),
    ).toThrow();
  });
  it.each([
    'sb_publishable_',
    'sb_publishable_bad key',
    'sb_publishable_bad\nkey',
    'a.eyJyb2xlIjoiYW5vbiJ9',
  ])('rejects malformed public credentials (%#)', (key) => {
    expect(() =>
      validatePublicConfig({ ...config, EXPO_PUBLIC_SUPABASE_ANON_KEY: key }, true),
    ).toThrow();
  });
  it('supports an explicit local demo but rejects it as a production build', () => {
    expect(validatePublicConfig({})).toBe('demo');
    expect(() => validatePublicConfig({}, true)).toThrow('both');
  });
  it('rejects partial configuration instead of silently selecting demo mode', () => {
    expect(() =>
      validatePublicConfig({ EXPO_PUBLIC_SUPABASE_URL: config.EXPO_PUBLIC_SUPABASE_URL }),
    ).toThrow('both');
  });
  it('allows local development and rejects a local backend in a release', () => {
    const local = { ...config, EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55421' };
    expect(validatePublicConfig(local)).toBe('cloud');
    expect(() => validatePublicConfig(local, true)).toThrow();
    expect(validatePublicConfig(config, true)).toBe('cloud');
  });
  it('rejects secret keys and insecure remote URLs', () => {
    expect(() =>
      validatePublicConfig({ ...config, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_fixture' }),
    ).toThrow('privileged');
    const service = `header.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.signature`;
    expect(() =>
      validatePublicConfig({ ...config, EXPO_PUBLIC_SUPABASE_ANON_KEY: service }),
    ).toThrow('service-role');
    expect(() =>
      validatePublicConfig({ ...config, EXPO_PUBLIC_SUPABASE_URL: 'http://example.com' }),
    ).toThrow('HTTPS');
  });
});

it.each([
  { skip: '1', injected: false, expected: 'local demo', code: 0 },
  { skip: '1', injected: true, expected: 'shared Supabase workspace', code: 0 },
  { skip: '', injected: false, expected: 'privileged key', code: 1 },
])(
  'build config respects explicit container environment: %j',
  ({ skip, injected, expected, code }) => {
    const cwd = mkdtempSync(join(tmpdir(), 'planner-config-'));
    try {
      writeFileSync(
        join(cwd, '.env.local'),
        'EXPO_PUBLIC_SUPABASE_URL=https://example.supabase.co\nEXPO_PUBLIC_SUPABASE_ANON_KEY=sb_secret_fixture\n',
      );
      const env = { ...process.env };
      delete env.EXPO_PUBLIC_SUPABASE_URL;
      delete env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
      env.EXPO_NO_DOTENV = skip;
      if (injected) {
        env.EXPO_PUBLIC_SUPABASE_URL = 'http://localhost:55421';
        env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_fixture';
      }
      const result = spawnSync(process.execPath, [resolve('scripts/check-config.mjs')], {
        cwd,
        env,
        encoding: 'utf8',
      });
      expect(result.status).toBe(code);
      expect(result.stdout + result.stderr).toContain(expected);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  },
);
