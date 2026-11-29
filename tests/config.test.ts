import { describe, expect, it } from 'vitest';
import { validatePublicConfig } from '../scripts/check-config.mjs';
const config = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture',
};
describe('release configuration', () => {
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
