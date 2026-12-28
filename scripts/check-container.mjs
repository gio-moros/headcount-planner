import assert from 'node:assert/strict';
import { inspectRelease, verifyDeployment } from './check-release.mjs';

// This name only resolves inside the disposable Compose network.
const origin = 'https://release.test:8443';
const release = inspectRelease('dist', process.env);
const paths = new Set();
await verifyDeployment(release, origin, async (url, options) => {
  const response = await fetch(url, options);
  const path = new URL(url).pathname;
  paths.add(path);
  const cache = response.headers.get('cache-control') ?? '';
  if (release.assets.has(path) || release.media.has(path)) {
    if (/[.-][a-f0-9]{32}(@\d+x)?\./.test(path)) assert.match(cache, /immutable/, path);
  } else {
    assert.match(cache, /no-store/, path);
  }
  return response;
});

const required = ['/_expo/static/js/web/forecast-', '/assets/node_modules/@expo-google-fonts/'];
for (const prefix of required)
  assert.ok(
    [...paths].some((path) => path.startsWith(prefix)),
    prefix,
  );
const absent = [
  '/_expo/static/js/web/missing.js',
  '/assets/missing.ttf',
  '/metadata.json',
  '/_headers',
];
for (const path of absent) {
  const response = await fetch(origin + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 404, path);
  assert.equal(response.headers.get('cache-control'), 'no-store', path);
  await response.body?.cancel();
}
console.log(
  JSON.stringify(
    {
      scope: 'Isolated TLS rehearsal with synthetic public settings',
      routes: paths.size - release.assets.size - release.media.size,
      scriptsAndStyles: release.assets.size,
      imagesAndFonts: release.media.size,
      expected404s: absent.length,
      verifiedPaths: [...paths].sort(),
    },
    null,
    2,
  ),
);
