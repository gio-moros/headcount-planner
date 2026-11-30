import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function validatePublicConfig(env, production = false) {
  const url = env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url && !key && !production) return 'demo';
  if (!url || !key)
    throw new Error('Set both public Supabase variables. A release requires a shared backend.');
  const address = new URL(url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname);
  if (address.protocol !== 'https:' && !(local && address.protocol === 'http:' && !production))
    throw new Error('Supabase must use HTTPS; local HTTP is allowed only for development builds.');
  if (production && local)
    throw new Error('Production builds cannot point to a local Supabase stack.');
  if (key.startsWith('sb_secret_'))
    throw new Error('A privileged key must never be included in the browser build.');
  if (!key.startsWith('sb_publishable_')) {
    let role;
    try {
      role = JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString()).role;
    } catch {
      /* Invalid public key is reported below. */
    }
    if (role !== 'anon')
      throw new Error('Use a Supabase publishable or legacy anon key, never a service-role key.');
  }
  return 'cloud';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.env.EXPO_NO_DOTENV !== '1')
      for (const path of ['.env.production.local', '.env.local', '.env.production', '.env'])
        if (existsSync(path)) process.loadEnvFile(path);
    const mode = validatePublicConfig(process.env, process.argv.includes('--production'));
    console.log(
      `Build configuration: ${mode === 'demo' ? 'local demo' : 'shared Supabase workspace'}.`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
