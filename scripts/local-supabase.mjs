import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { localSupabase } from './local-supabase-status.mjs';
export { localSupabase } from './local-supabase-status.mjs';

function setup() {
  const path = '.env.local';
  const previous = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const configured = previous.match(/^EXPO_PUBLIC_SUPABASE_URL\s*=\s*["']?([^\s"']+)/m)?.[1];
  if (configured && !['127.0.0.1', 'localhost'].includes(new URL(configured).hostname))
    throw new Error(
      '.env.local points to a hosted project. Preserve that file before configuring local development.',
    );
  console.log(
    'Starting the project’s local Supabase services. The first start downloads container images.',
  );
  execFileSync('supabase', ['start'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 20 * 1024 * 1024,
  });
  console.log('Applying pending local migrations without resetting existing data.');
  execFileSync('supabase', ['db', 'push', '--local', '--yes'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const config = localSupabase();
  const preserved = previous
    .split('\n')
    .filter((line) => !/^EXPO_PUBLIC_SUPABASE_(URL|ANON_KEY)=/.test(line))
    .join('\n')
    .trim();
  writeFileSync(
    path,
    `${preserved ? preserved + '\n' : ''}EXPO_PUBLIC_SUPABASE_URL=${config.url}\nEXPO_PUBLIC_SUPABASE_ANON_KEY=${config.anonKey}\n`,
    { mode: 0o600 },
  );
  console.log(
    `Configured .env.local with public settings only.\nAPI: ${config.url}\nStudio: http://127.0.0.1:55423\nLocal email inbox: ${config.mailUrl}\nNext: npm run build && npm run preview`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    setup();
  } catch (error) {
    // CLI output can contain privileged local keys; do not forward it into logs.
    console.error(
      error.status !== undefined
        ? `Local Supabase command failed (exit ${error.status}). Check Docker and run supabase start directly for diagnostics.`
        : error.message,
    );
    process.exitCode = 1;
  }
}
