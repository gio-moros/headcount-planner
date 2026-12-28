import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { ArrowRight, Layers3 } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { supabase } from '../data/supabase';
import { useSignOut } from '../data/useSignOut';
import { emptyInputs } from '../domain/sample';
import { colors, styles } from './theme';
import { planningAssumptionsForm } from './assumptionsForm';
import { Banner, Button, FormDialog, T, type FormConfig } from './primitives';
export function AuthScreen() {
  const { setDemo, error: sessionError, clearError, retryAuth } = usePlanner();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.sidebar,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 24,
      }}
    >
      <View style={[styles.card, { maxWidth: 470, width: '100%', padding: 38, gap: 20 }]}>
        <Layers3 size={32} color={colors.accent} />
        <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 35, letterSpacing: -1.3 }}>
          A clearer plan starts here.
        </T>
        <T style={styles.subtitle}>
          Sign in to your shared engineering workspace. We’ll email you a secure sign-in link.
        </T>
        {!!error && <Banner error>{error}</Banner>}
        {!!sessionError && (
          <View style={{ gap: 12 }}>
            <Banner error>{sessionError}</Banner>
            <Button variant="secondary" onPress={retryAuth}>
              Retry sign-in
            </Button>
          </View>
        )}
        {!!message && <Banner>{message}</Banner>}
        <View>
          <T style={styles.label}>Work email</T>
          <TextInput
            accessibilityLabel="Work email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            placeholder="you@company.com"
            style={styles.input}
          />
        </View>
        <Button
          disabled={busy}
          icon={ArrowRight}
          onPress={async () => {
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
              setError('Enter a valid email address.');
              return;
            }
            setBusy(true);
            setError('');
            clearError();
            try {
              const r = await supabase!.auth.signInWithOtp({
                email,
                options: {
                  emailRedirectTo:
                    typeof window !== 'undefined' ? window.location.origin : undefined,
                },
              });
              if (r.error) throw r.error;
              setMessage('Check your email for a sign-in link.');
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Sending…' : 'Email sign-in link'}
        </Button>
        <Button variant="ghost" onPress={() => setDemo(true)}>
          Explore the local demo
        </Button>
      </View>
    </View>
  );
}
export function WorkspaceSetup() {
  const { session, mode } = usePlanner();
  return <AccountWorkspaceSetup key={`${mode}:${session?.user.id ?? ''}`} />;
}
function AccountWorkspaceSetup() {
  const { reload, setDemo, session, mode } = usePlanner();
  const { signOut, signingOut, signOutError } = useSignOut(`${mode}:${session?.user.id ?? ''}`);
  const [form, setForm] = useState<FormConfig | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'create' | 'accept' | null>(null);
  const [invitationError, setInvitationError] = useState('');
  const [loadingInvitations, setLoadingInvitations] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const [invitations, setInvitations] = useState<
    { id: string; workspace_name: string; role: string }[]
  >([]);
  useEffect(() => {
    let current = true;
    setLoadingInvitations(true);
    setInvitationError('');
    setInvitations([]);
    const load = async () => {
      try {
        if (!supabase) return;
        const { data, error } = await supabase.rpc('my_invitations');
        if (error) throw error;
        if (current) setInvitations(data ?? []);
      } catch (e) {
        if (current)
          setInvitationError((e as Error).message || 'Could not load invitations. Try again.');
      } finally {
        if (current) setLoadingInvitations(false);
      }
    };
    void load();
    return () => {
      current = false;
    };
  }, [refresh]);
  return (
    <ScrollView
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 30,
        backgroundColor: colors.bg,
      }}
    >
      <View style={[styles.card, { maxWidth: 550, width: '100%', gap: 22 }]}>
        <T style={styles.title}>Your planning workspace.</T>
        <T style={styles.subtitle}>
          Create a workspace for your organization, or accept an invitation. New workspaces start
          with an empty baseline. All workspace members can see compensation.
        </T>
        {!!error && <Banner error>{error}</Banner>}
        {!!signOutError && <Banner error>{signOutError}</Banner>}
        {!!invitationError && <Banner error>{invitationError}</Banner>}
        {loadingInvitations ? (
          <T>Loading invitations…</T>
        ) : !invitationError && !invitations.length ? (
          <T>No pending invitations.</T>
        ) : null}
        <Button
          variant="secondary"
          disabled={loadingInvitations || busy !== null || signingOut}
          onPress={() => setRefresh((value) => value + 1)}
        >
          Reload invitations
        </Button>
        {invitations.map((i) => (
          <View key={i.id} style={[styles.row, { justifyContent: 'space-between' }]}>
            <T>
              {i.workspace_name} · {i.role}
            </T>
            <Button
              disabled={busy !== null || signingOut}
              onPress={async () => {
                setBusy('accept');
                setError('');
                try {
                  const r = await supabase!.rpc('accept_invitation', { invitation_id: i.id });
                  if (r.error) throw r.error;
                  if (live.current) await reload();
                } catch (e) {
                  if (live.current) setError((e as Error).message);
                } finally {
                  if (live.current) setBusy(null);
                }
              }}
            >
              {busy === 'accept' ? 'Accepting…' : 'Accept invitation'}
            </Button>
          </View>
        ))}
        <View>
          <T style={styles.label}>Workspace name</T>
          <TextInput
            accessibilityLabel="Workspace name"
            value={name}
            onChangeText={setName}
            placeholder="Your company · Engineering"
            style={styles.input}
          />
        </View>
        <Button
          disabled={busy !== null || signingOut || !name.trim()}
          onPress={() =>
            setForm(
              planningAssumptionsForm({
                mode: 'workspace',
                save: async (assumptions) => {
                  setBusy('create');
                  setError('');
                  try {
                    const r = await supabase!.rpc('create_workspace', {
                      workspace_name: name.trim(),
                      initial_inputs: { ...emptyInputs(), assumptions },
                    });
                    if (r.error) throw r.error;
                    if (live.current) await reload();
                  } finally {
                    if (live.current) setBusy(null);
                  }
                },
              }),
            )
          }
        >
          {busy === 'create' ? 'Creating…' : 'Create workspace'}
        </Button>
        <Button variant="ghost" onPress={() => setDemo(true)}>
          Open the local demo
        </Button>
        <Button
          variant="ghost"
          disabled={busy !== null || signingOut}
          onPress={() => void signOut()}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </Button>
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </ScrollView>
  );
}
