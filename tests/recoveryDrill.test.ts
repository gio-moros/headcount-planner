import { describe, expect, it } from 'vitest';
import { assertLocalRecoveryTarget, assertScratchDatabase } from '../scripts/recovery-drill';

const labels = {
  'com.supabase.cli.project': 'headcount-planner',
  'com.supabase.cli.workdir': '/workspace/planner',
};
describe('recovery drill isolation', () => {
  it('accepts only the local container belonging to this workspace', () => {
    expect(() =>
      assertLocalRecoveryTarget(
        'unix:///var/run/docker.sock',
        'headcount-planner',
        labels,
        '/workspace/planner',
      ),
    ).not.toThrow();
    expect(() =>
      assertLocalRecoveryTarget(
        'unix:///var/run/docker.sock',
        'headcount-planner',
        labels,
        '/another/workspace',
      ),
    ).toThrow('workspace');
    expect(() =>
      assertLocalRecoveryTarget(
        'unix:///var/run/docker.sock',
        'another-project',
        labels,
        '/workspace/planner',
      ),
    ).toThrow('workspace');
  });
  it.each(['ssh://production', 'tcp://127.0.0.1:2375', 'https://docker.example.test'])(
    'refuses a nonlocal Docker endpoint: %s',
    (endpoint) => {
      expect(() =>
        assertLocalRecoveryTarget(endpoint, 'headcount-planner', labels, '/workspace/planner'),
      ).toThrow('local Docker');
    },
  );
  it.each([
    'postgres',
    'template0',
    'template1',
    'planner_restore_existing',
    'planner_restore_";drop database postgres;--',
  ])('refuses to restore into or remove protected/arbitrary databases: %s', (database) => {
    expect(() => assertScratchDatabase(database)).toThrow('scratch');
  });
  it('allows generated scratch names', () => {
    expect(() =>
      assertScratchDatabase('planner_restore_0123456789abcdef0123456789abcdef'),
    ).not.toThrow();
  });
});
