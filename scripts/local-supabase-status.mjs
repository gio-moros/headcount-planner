import { execFileSync } from 'node:child_process';

export function localSupabase() {
  const raw = JSON.parse(
    execFileSync('supabase', ['status', '-o', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
  const env = raw.env ?? raw;
  const url = env.API_URL;
  if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
    throw new Error('Expected a running local Supabase stack. Run npm run backend:start.');
  if (!env.ANON_KEY || !env.SERVICE_ROLE_KEY)
    throw new Error('Supabase status did not return the local API keys.');
  return {
    url,
    anonKey: env.ANON_KEY,
    serviceKey: env.SERVICE_ROLE_KEY,
    mailUrl: env.MAILPIT_URL ?? env.INBUCKET_URL ?? 'http://127.0.0.1:55424',
  };
}
