// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchWorkspaceAccess } from '../src/data/workspaceAccess';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('polls only visible workspaces and checks when a page returns or reconnects', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const read = vi.fn().mockResolvedValue('owner');
  const change = vi.fn();
  const stop = watchWorkspaceAccess('owner', read, change);
  try {
    await vi.advanceTimersByTimeAsync(60000);
    expect(read).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30000);
    expect(read).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    read.mockResolvedValueOnce(null);
    window.dispatchEvent(new Event('pageshow'));
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(4);
    expect(change).toHaveBeenCalledExactlyOnceWith('changed');
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(read).toHaveBeenCalledTimes(4);
  } finally {
    stop();
  }
});

it('bounds slow checks, ignores stale results and allows only one pending request', async () => {
  let resolve!: (v: null) => void;
  const never = new Promise<null>(() => {});
  const read = vi
    .fn()
    .mockReturnValueOnce(
      new Promise<null>((done) => {
        resolve = done;
      }),
    )
    .mockReturnValue(never);
  const change = vi.fn();
  const stop = watchWorkspaceAccess('editor', read, change);
  try {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(10000);
    expect(read).toHaveBeenCalledOnce();
    expect(read.mock.calls[0]![0].aborted).toBe(true);
    expect(change).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20000);
    resolve(null);
    await vi.advanceTimersByTimeAsync(1);
    expect(change).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10000);
    expect(change).toHaveBeenCalledExactlyOnceWith('unavailable');
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    stop();
  }
});
