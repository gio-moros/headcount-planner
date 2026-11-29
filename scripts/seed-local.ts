import { createClient, type EmailOtpType } from '@supabase/supabase-js';
import { localSupabase } from './local-supabase.mjs';
import { sampleInputs } from '../src/domain/sample';

async function seed() {
  const config = localSupabase();
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(config.url, config.serviceKey, options);
  const email = 'planner@example.test';
  const generated = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (generated.error) throw new Error(generated.error.message);
  const client = createClient(config.url, config.anonKey, options);
  const signedIn = await client.auth.verifyOtp({
    token_hash: generated.data.properties.hashed_token,
    type: generated.data.properties.verification_type as EmailOtpType,
  });
  if (signedIn.error) throw new Error(signedIn.error.message);
  const existing = await client
    .from('workspaces')
    .select('id')
    .eq('name', 'Local planning sandbox');
  if (existing.error) throw new Error(existing.error.message);
  if (!existing.data.length) {
    const created = await client.rpc('create_workspace', {
      workspace_name: 'Local planning sandbox',
      initial_inputs: sampleInputs('2027-01-01'),
    });
    if (created.error) throw new Error(created.error.message);
    console.log('Created the local sample workspace with fictional planning data.');
  } else console.log('The local sample workspace already exists; its plans were preserved.');
  console.log(
    `Open http://127.0.0.1:4173 and request a sign-in link for ${email}.\nRead the message at ${config.mailUrl}. No email leaves the local stack.`,
  );
}
seed().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
