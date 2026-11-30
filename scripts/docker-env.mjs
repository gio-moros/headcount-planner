import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validatePublicConfig } from './check-config.mjs';

export function localDockerEnvironment(status) {
  const values = status.env ?? status;
  const url = values.API_URL;
  if (
    !url ||
    !['127.0.0.1', 'localhost'].includes(new URL(url).hostname) ||
    new URL(url).origin !== url
  )
    throw new Error('Docker development requires a local Supabase API URL.');
  const env = {
    EXPO_PUBLIC_SUPABASE_URL: url,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: values.ANON_KEY,
  };
  if (
    typeof env.EXPO_PUBLIC_SUPABASE_ANON_KEY !== 'string' ||
    /[\r\n]/.test(env.EXPO_PUBLIC_SUPABASE_ANON_KEY)
  )
    throw new Error('Expected a single-line public key.');
  validatePublicConfig(env);
  return env;
}
export function assertLocalDockerFile(text) {
  const configured = text.match(/^EXPO_PUBLIC_SUPABASE_URL\s*=\s*["']?([^\s"']+)/m)?.[1];
  if (configured && !['127.0.0.1', 'localhost'].includes(new URL(configured).hostname))
    throw new Error(
      'Preserve the hosted .env.docker.local configuration before using local development.',
    );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const path = '.env.docker.local';
    assertLocalDockerFile(existsSync(path) ? readFileSync(path, 'utf8') : '');
    if (!process.argv.includes('--check')) {
      const env = process.argv.includes('--demo')
        ? { EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_ANON_KEY: '' }
        : localDockerEnvironment(JSON.parse(readFileSync(0, 'utf8')));
      writeFileSync(
        path,
        Object.entries(env)
          .map(([key, value]) => `${key}=${value}\n`)
          .join(''),
        { mode: 0o600 },
      );
      console.log('Wrote public Docker development settings only.');
    }
  } catch {
    console.error(
      'Could not configure local Docker settings. Check the local stack and preserve any hosted .env.docker.local file. Raw credentials are not logged.',
    );
    process.exitCode = 1;
  }
}
