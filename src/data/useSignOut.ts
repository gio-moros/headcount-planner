import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabase';

/** Keep an old account's sign-out response out of the current account's UI. */
export function useSignOut(scope: string) {
  const token = useMemo(() => ({}), [scope]);
  const active = useRef(token);
  active.current = token;
  const live = useRef(true);
  const pending = useRef<object | null>(null);
  const [state, setState] = useState<{ token: object | null; busy: boolean; error: string }>({
    token: null,
    busy: false,
    error: '',
  });
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const signOut = async () => {
    if (!supabase || pending.current === token) return;
    pending.current = token;
    setState({ token, busy: true, error: '' });
    let error = '';
    try {
      const result = await supabase.auth.signOut();
      if (result.error) throw result.error;
    } catch {
      error = 'We couldn’t sign you out. Check your connection and try again.';
    } finally {
      if (pending.current === token) pending.current = null;
      if (live.current && active.current === token) setState({ token, busy: false, error });
    }
  };
  return {
    signOut,
    signingOut: state.token === token && state.busy,
    signOutError: state.token === token ? state.error : '',
    clearSignOutError: () =>
      setState((previous) => (previous.token === token ? { ...previous, error: '' } : previous)),
  };
}
