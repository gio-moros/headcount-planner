import { it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from '../../scripts/local-supabase.mjs';
import { emptyInputs } from '../../src/domain/sample';
import { createSharedBrowserFixture, success } from '../support/sharedBrowserFixture';

it('creates and cleans only disposable shared-browser identities and their workspace', async () => {
  const shared = await createSharedBrowserFixture();
  const config = localSupabase();
  const admin = createClient(config.url, config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let workspaceId: string | undefined;
  try {
    expect(shared.owner.email).toMatch(/^browser-owner-.*@example\.test$/);
    expect(shared.viewer.email).toMatch(/^browser-viewer-.*@example\.test$/);
    workspaceId = await success(
      shared.client.rpc('create_workspace', {
        workspace_name: 'Browser fixture verification',
        initial_inputs: emptyInputs('2027-01-01'),
      }),
    );
    expect(await success(admin.from('workspaces').select('id').eq('id', workspaceId))).toHaveLength(
      1,
    );
  } finally {
    await shared.dispose();
  }
  expect(await success(admin.from('workspaces').select('id').eq('id', workspaceId))).toEqual([]);
  expect((await admin.auth.admin.getUserById(shared.owner.id)).error).toBeTruthy();
  expect((await admin.auth.admin.getUserById(shared.viewer.id)).error).toBeTruthy();
});
