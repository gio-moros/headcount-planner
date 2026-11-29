import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { localSupabase } from '../../scripts/local-supabase-status.mjs';

export async function success<T extends { data: unknown; error: { message: string } | null }>(
  request: PromiseLike<T>,
): Promise<T['data']> {
  const result = await request;
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function createSharedBrowserFixture() {
  const config = localSupabase();
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(config.url, config.serviceKey, options);
  const client = createClient(config.url, config.anonKey, options);
  const users: { id: string; email: string }[] = [];
  const dispose = async () => {
    const failures: unknown[] = [];
    if (users[0]) {
      try {
        const memberships = await success(
          admin.from('workspace_members').select('workspace_id').eq('user_id', users[0].id),
        );
        for (const membership of memberships ?? [])
          await success(admin.from('workspaces').delete().eq('id', membership.workspace_id));
      } catch (error) {
        failures.push(error);
      }
    }
    for (const user of users) {
      try {
        await success(admin.auth.admin.deleteUser(user.id));
      } catch (error) {
        failures.push(error);
      }
    }
    client.auth.stopAutoRefresh();
    admin.auth.stopAutoRefresh();
    if (failures.length)
      throw new AggregateError(failures, 'Disposable browser fixture cleanup failed.');
  };
  try {
    for (const role of ['owner', 'viewer']) {
      const email = `browser-${role}-${randomUUID()}@example.test`;
      const password = randomUUID();
      const created = await success(
        admin.auth.admin.createUser({ email, password, email_confirm: true }),
      );
      users.push({ id: created.user!.id, email });
      if (role === 'owner') await success(client.auth.signInWithPassword({ email, password }));
    }
    return {
      config: { url: config.url, mailUrl: config.mailUrl },
      owner: users[0]!,
      viewer: users[1]!,
      client,
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}
