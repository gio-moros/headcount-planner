import { describe, expect, it } from 'vitest';
import { localDockerEnvironment, assertLocalDockerFile } from '../scripts/docker-env.mjs';
const key = 'sb_publishable_test_fixture';
describe('Docker public configuration boundary', () => {
  it('copies only public local configuration, never administrative status credentials', () => {
    expect(
      localDockerEnvironment({
        env: {
          API_URL: 'http://127.0.0.1:55421',
          ANON_KEY: key,
          SERVICE_ROLE_KEY: 'private-fixture',
          DB_URL: 'private-database',
        },
      }),
    ).toEqual({
      EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55421',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: key,
    });
  });
  it('accepts the legacy CLI status shape', () => {
    expect(
      localDockerEnvironment({ API_URL: 'http://localhost:55421', ANON_KEY: key })
        .EXPO_PUBLIC_SUPABASE_URL,
    ).toBe('http://localhost:55421');
  });
  it('refuses hosted URLs, privileged keys and environment-line injection', () => {
    expect(() =>
      localDockerEnvironment({ API_URL: 'https://hosted.supabase.co', ANON_KEY: key }),
    ).toThrow();
    expect(() =>
      localDockerEnvironment({ API_URL: 'http://localhost:55421', ANON_KEY: 'sb_secret_fixture' }),
    ).toThrow();
    expect(() =>
      localDockerEnvironment({
        API_URL: 'http://localhost:55421',
        ANON_KEY: key + '\nSECRET=value',
      }),
    ).toThrow();
    expect(() =>
      localDockerEnvironment({ API_URL: 'http://localhost:55421\n', ANON_KEY: key }),
    ).toThrow();
  });
  it('preserves hosted Docker settings instead of overwriting them', () => {
    expect(() =>
      assertLocalDockerFile('EXPO_PUBLIC_SUPABASE_URL=https://hosted.supabase.co\n'),
    ).toThrow('Preserve');
    expect(() =>
      assertLocalDockerFile('EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55421\n'),
    ).not.toThrow();
    expect(() => assertLocalDockerFile('')).not.toThrow();
  });
  it('can restart demo mode or switch from an empty demo file to local Supabase', () => {
    expect(() =>
      assertLocalDockerFile('EXPO_PUBLIC_SUPABASE_URL=\nEXPO_PUBLIC_SUPABASE_ANON_KEY=\n'),
    ).not.toThrow();
  });
  it('inspects every URL setting, including quoted and exported duplicates', () => {
    expect(() =>
      assertLocalDockerFile(
        'EXPO_PUBLIC_SUPABASE_URL=http://localhost:55421\r\n  export EXPO_PUBLIC_SUPABASE_URL = "https://remote.example"\r\n',
      ),
    ).toThrow('Preserve');
  });
});
