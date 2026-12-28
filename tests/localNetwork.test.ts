import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const network = 'headcount-planner-local';
const ports = [55421, 55422, 55423, 55424].map((port) => '127.0.0.1 ' + port).join('\n');
function start(options: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'forma-test-net-'));
  const log = join(dir, 'calls');
  try {
    writeFileSync(log, '');
    const stub = (name: string, body: string) =>
      writeFileSync(join(dir, name), '#!/bin/sh\necho "' + name + ' $*" >> "$CALLS"\n' + body, {
        mode: 0o700,
      });
    stub(
      'docker',
      `
case "$1 $2" in
 "network inspect")
  if [ "$3" = "--format" ]; then
    printf '%s\\n' "$POLICY"
  else
    test "$EXISTS" = yes
  fi ;;
 "network create") exit 0 ;;
 "ps "*) if [ -f "$CALLS.started" ] || [ "$RUNNING" = yes ]; then echo aabbcc; fi ;;
 "inspect "*) printf '%s\\n' "$BINDINGS" ;;
 *) exit 91 ;;
esac`,
    );
    stub(
      'supabase',
      `
echo 'synthetic-privileged-value'
echo 'synthetic-privileged-value' >&2
if [ "$1" = "start" ]; then
  : > "$CALLS.started"
  exit "$START_RESULT"
fi
if [ "$1" = "db" ]; then exit "$DB_RESULT"; fi
exit 0`,
    );
    const run = spawnSync('sh', ['scripts/start-local-supabase.sh'], {
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: dir + ':/usr/bin:/bin',
        CALLS: log,
        EXISTS: 'yes',
        POLICY: 'bridge 127.0.0.1 ' + network,
        BINDINGS: ports,
        RUNNING: 'no',
        START_RESULT: '0',
        DB_RESULT: '0',
        ...options,
      },
    });
    expect(run.stdout + run.stderr).not.toContain('synthetic-privileged-value');
    return { status: run.status, error: run.stderr, log: readFileSync(log, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
it('creates a local bridge, verifies published ports and applies only pending migrations', () => {
  const r = start({ EXISTS: 'no' });
  expect(r.status).toBe(0);
  expect(r.log).toContain('com.docker.network.bridge.host_binding_ipv4=127.0.0.1');
  expect(r.log).toContain('supabase start --network-id ' + network);
  expect(r.log).toContain('label=com.supabase.cli.project=headcount-planner');
  expect(r.log.indexOf('docker inspect ')).toBeGreaterThan(r.log.indexOf('supabase start'));
  expect(r.log.indexOf('supabase db push --local --yes')).toBeGreaterThan(
    r.log.indexOf('docker inspect '),
  );
});
it('reuses an existing local bridge without changing active services', () => {
  const r = start({ RUNNING: 'yes', BINDINGS: ports.split('\n').reverse().join('\n') });
  expect(r.status).toBe(0);
  expect(r.log).not.toMatch(/network create|supabase stop|reset/);
});
it.each(['bridge 0.0.0.0 ' + network, 'bridge 127.0.0.1 unrelated', 'host 127.0.0.1 ' + network])(
  'rejects a conflicting network before startup (%s)',
  (POLICY) => {
    const r = start({ POLICY });
    expect(r.status).not.toBe(0);
    expect(r.error).toContain('network');
    expect(r.log).not.toContain('supabase ');
  },
);
it('leaves an older running stack intact and reports the scoped restart command', () => {
  const r = start({ RUNNING: 'yes', BINDINGS: ports.replace('127.0.0.1', '0.0.0.0') });
  expect(r.status).not.toBe(0);
  expect(r.error).toContain('supabase stop --project-id headcount-planner');
  expect(r.log).not.toContain('supabase ');
});
it.each([ports + '\n:: 55422', ports.replace('127.0.0.1 55424', ''), ''])(
  'stops a newly started stack if actual port checks fail (%#)',
  (BINDINGS) => {
    const r = start({ BINDINGS });
    expect(r.status).not.toBe(0);
    expect(r.log).toContain('supabase stop --project-id headcount-planner');
    expect(r.log).not.toMatch(/--no-backup|supabase db push|--all/);
  },
);
it.each(['START_RESULT', 'DB_RESULT'])(
  'fails on CLI errors without exposing credentials (%s)',
  (key) => {
    const r = start({ [key]: '1' });
    expect(r.status).not.toBe(0);
    expect(r.error).toContain('Supabase');
    if (key === 'START_RESULT') expect(r.log).not.toContain('supabase db push');
  },
);
