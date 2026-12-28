import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadBuildEnvironment, validateOrigin, validatePublicConfig } from './check-config.mjs';

const routes = [
  '/',
  '/teams',
  '/projects',
  '/resources',
  '/forecast',
  '/scenarios',
  '/roadmap',
  '/settings',
  '/efficiency',
  '/planning',
  '/hiring',
];
const headers = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'deny',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
const contentTypes = new Map([
  ['.js', ['application/javascript', 'text/javascript']],
  ['.css', ['text/css']],
  ['.png', ['image/png']],
  ['.ttf', ['font/ttf', 'application/x-font-ttf']],
]);

// Scaled images can be loaded at runtime without a literal path in the JS bundle.
function collectMedia(directory, path, media) {
  const local = join(directory, path);
  const stat = lstatSync(local);
  if (stat.isSymbolicLink()) throw new Error('Unexpected symbolic link in exported media.');
  if (stat.isDirectory()) {
    for (const name of readdirSync(local)) {
      if (!/^[a-zA-Z0-9_.@-]+$/.test(name)) throw new Error('Unexpected media filename.');
      collectMedia(directory, path + '/' + name, media);
    }
    return;
  }
  if (!stat.isFile() || !/\.(ttf|png)$/.test(path)) throw new Error('Unexpected media type.');
  if (!stat.size) throw new Error('Empty release asset.');
  media.set(path, readFileSync(local));
}

// Inspect the files that will ship. An environment check alone cannot detect a stale export.
export function inspectRelease(directory, env) {
  validatePublicConfig(env, true);
  const index = readFileSync(join(directory, 'index.html'), 'utf8');
  const assets = new Map();
  for (const [folder, suffix] of [
    ['_expo/static/js/web', '.js'],
    ['_expo/static/css', '.css'],
  ]) {
    for (const name of readdirSync(join(directory, folder))) {
      if (!name.endsWith(suffix)) continue;
      const text = readFileSync(join(directory, folder, name), 'utf8');
      if (!text.trim()) throw new Error('Empty release asset.');
      assets.set('/' + folder + '/' + name, text);
    }
  }
  const entries = [...index.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)]
    .map((m) => m[1])
    .filter((path) => /\.(js|css)$/.test(path));
  if (!entries.some((path) => path.endsWith('.js')) || entries.some((path) => !assets.has(path)))
    throw new Error('Missing or unexpected Expo entry asset in index.html.');
  // Metro references lazy routes and worker scripts from its JavaScript module maps.
  // Walk only paths reached from this entry page so an orphaned old file cannot satisfy the check.
  const scripts = new Set(entries.filter((path) => path.endsWith('.js')));
  const media = new Map();
  collectMedia(directory, '/assets', media);
  for (const path of scripts) {
    const text = assets.get(path);
    if (!text) throw new Error('Missing deferred JavaScript or worker asset in release.');
    for (const match of text.matchAll(/"(\/_expo\/static\/js\/web\/[^"\s]+\.js)"/g))
      scripts.add(match[1]);
    for (const match of text.matchAll(/"(\/assets\/[^"\s]+\.(?:ttf|png))"/g))
      if (!media.has(match[1])) throw new Error('Missing media referenced by the app.');
  }
  const values = [env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_ANON_KEY];
  const matchesConfig = [...scripts].some((path) =>
    values.every((value) => assets.get(path).includes(JSON.stringify(value.trim()))),
  );
  if (!matchesConfig)
    throw new Error('The exported app does not match the requested public backend configuration.');
  if (!/^\/\*\s+\/index\.html\s+200\s*$/.test(readFileSync(join(directory, '_redirects'), 'utf8')))
    throw new Error('Missing SPA deep-link fallback in release.');
  const policies = readFileSync(join(directory, '_headers'), 'utf8')
    .trim()
    .toLowerCase()
    .split(/\r?\n/)
    .map((line) => line.trim());
  if (
    policies[0] !== '/*' ||
    Object.entries(headers).some(([key, value]) => !policies.includes(key + ': ' + value))
  )
    throw new Error('Missing response header policy in release.');
  return { index, assets, media };
}

/**
 * Only follow the local artifact inventory. No authentication, redirects or remote-provided URLs.
 * @param {ReturnType<typeof inspectRelease>} release
 * @param {string | undefined} webOrigin
 * @param {(url: string, options: RequestInit) => Promise<Response>} request
 */
export async function verifyDeployment(release, webOrigin, request = fetch) {
  if (!webOrigin) throw new Error('Set PLANNER_WEB_ORIGIN to the published HTTPS origin.');
  const origin = validateOrigin(webOrigin, true);
  for (const [path, expected] of [
    ...routes.map((route) => [route, release.index]),
    ...release.assets,
    ...release.media,
  ]) {
    const response = await request(origin + path, {
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(15000),
    });
    if (response.status !== 200)
      throw new Error('Unexpected HTTP status for ' + path + ': ' + response.status);
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const allowed = contentTypes.get(extname(path)) ?? ['text/html'];
    if (!allowed.includes(type)) throw new Error('Unexpected response type for ' + path);
    if (routes.includes(path)) {
      for (const [name, value] of Object.entries(headers)) {
        if (response.headers.get(name)?.toLowerCase().replace(/,\s*/g, ', ') !== value)
          throw new Error('Unexpected ' + name + ' policy for ' + path);
      }
    }
    const bytes = Buffer.isBuffer(expected) ? expected : Buffer.from(expected);
    if (!bytes.equals(new Uint8Array(await response.arrayBuffer())))
      throw new Error('Published response differs from this release for ' + path);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const env = loadBuildEnvironment();
    const release = inspectRelease('dist', env);
    console.log('Verified release entry files, public backend settings and hosting rules.');
    if (process.argv.includes('--hosted')) {
      await verifyDeployment(release, env.PLANNER_WEB_ORIGIN);
      console.log(
        'Verified deployed responses for ' +
          routes.length +
          ' routes and ' +
          release.assets.size +
          ' scripts/styles and ' +
          release.media.size +
          ' fonts/images.',
      );
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
