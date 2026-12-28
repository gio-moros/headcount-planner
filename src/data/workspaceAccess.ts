import type { MemberRole } from '../domain/types';

const REFRESH_MS = 30_000;
const TIMEOUT_MS = 10_000;

// PostgreSQL authorizes every request. This check also removes previously loaded
// workspace data from the open page when the account's membership changes.
export function watchWorkspaceAccess(
  role: MemberRole,
  read: (signal: AbortSignal) => Promise<MemberRole | null>,
  onChange: (reason: 'changed' | 'unavailable') => void,
) {
  let stopped = false;
  let failures = 0;
  let pending: AbortController | undefined;
  let timeout: ReturnType<typeof setTimeout>;
  const check = () => {
    if (stopped || pending || document.hidden) return;
    const request = new AbortController();
    pending = request;
    const finish = (current?: MemberRole | null) => {
      if (stopped || pending !== request) return;
      clearTimeout(timeout);
      pending = undefined;
      if (current === undefined) {
        // One transient failure must not discard a draft.
        if (++failures < 2) return;
      } else {
        failures = 0;
        if (current === role) return;
      }
      stop();
      onChange(current === undefined ? 'unavailable' : 'changed');
    };
    timeout = setTimeout(() => {
      request.abort();
      finish();
    }, TIMEOUT_MS);
    void read(request.signal).then(finish, () => finish());
  };
  const interval = setInterval(check, REFRESH_MS);
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', check);
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
  function stop() {
    stopped = true;
    clearInterval(interval);
    clearTimeout(timeout);
    pending?.abort();
    window.removeEventListener('focus', check);
    window.removeEventListener('pageshow', check);
    window.removeEventListener('online', check);
    document.removeEventListener('visibilitychange', check);
  }
  return stop;
}
