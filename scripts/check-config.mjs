import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function assertLocalSettings(text, path) {
  for (const line of text.split(/\r?\n/)) {
    const setting = line.match(/^\s*(?:export\s+)?EXPO_PUBLIC_SUPABASE_URL\s*=\s*(.*)$/);
    if (!setting) continue;
    const value = setting[1]
      .trim()
      .replace(/\s*#.*$/, '')
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2');
    if (!value) continue;
    let address;
    try {
      address = new URL(value);
    } catch {
      // Preserve unrecognized or partially written settings as well.
    }
    if (!address || !['127.0.0.1', 'localhost'].includes(address.hostname))
      throw new Error(
        `Preserve the existing ${path} configuration before using local development.`,
      );
  }
}

export function validateOrigin(url, production) {
  let address;
  try {
    address = new URL(url);
  } catch {
    throw new Error('Expected a valid origin.');
  }
  if (url !== address.origin && url !== address.origin + '/')
    throw new Error('Use the origin only, without credentials, path, query or fragment.');
  const host = address.hostname.replace(/\.$/, '');
  const local =
    ['localhost', '[::1]', '[::]', '0.0.0.0'].includes(host) ||
    host.endsWith('.localhost') ||
    /^127\.\d+\.\d+\.\d+$/.test(host) ||
    /^\[::ffff:7f[\da-f]{2}:/.test(host);
  if (address.protocol !== 'https:' && !(local && address.protocol === 'http:' && !production))
    throw new Error(
      'The origin must use HTTPS; local HTTP is allowed only for development builds.',
    );
  if (production && local) throw new Error('Production builds cannot point to a local origin.');
  return address.origin;
}

export function loadBuildEnvironment() {
  if (process.env.EXPO_NO_DOTENV !== '1')
    for (const path of ['.env.production.local', '.env.local', '.env.production', '.env'])
      if (existsSync(path)) process.loadEnvFile(path);
  return process.env;
}

export function validatePublicConfig(env, production = false) {
  const url = env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url && !key && !production) return 'demo';
  if (!url || !key)
    throw new Error('Set both public Supabase variables. A release requires a shared backend.');
  validateOrigin(url, production);
  if (key.startsWith('sb_secret_'))
    throw new Error('A privileged key must never be included in the browser build.');
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    let role;
    try {
      if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key))
        role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role;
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
    const mode = validatePublicConfig(
      loadBuildEnvironment(),
      process.argv.includes('--production'),
    );
    console.log(
      `Build configuration: ${mode === 'demo' ? 'local demo' : 'shared Supabase workspace'}.`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
