// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  planner: {} as any,
  signInWithOtp: vi.fn(),
}));
vi.mock('react-native', () => vi.importActual<Record<string, unknown>>('react-native-web'));
vi.mock('lucide-react-native', () => ({
  ArrowRight: () => null,
  Layers3: () => null,
  X: () => null,
}));
vi.mock('../src/data/PlannerContext', () => ({ usePlanner: () => mocks.planner }));
vi.mock('../src/data/supabase', () => ({
  supabase: { auth: { signInWithOtp: mocks.signInWithOtp } },
}));
import { PlannerErrorBoundary } from '../src/ui/PlannerErrorBoundary';
import { AuthScreen } from '../src/ui/AuthScreen';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.planner = {
    error: null,
    setDemo: vi.fn(),
    retryAuth: vi.fn(),
    clearError: vi.fn(),
  };
  mocks.signInWithOtp.mockResolvedValue({ error: null });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('unexpected view errors', () => {
  it('offers recovery without exposing error details or deleting stored plans', () => {
    let fail = true;
    function View() {
      if (fail) throw new Error('private compensation payload');
      return React.createElement('p', null, 'Workspace restored');
    }
    localStorage.setItem('saved-plan', 'original');
    render(React.createElement(PlannerErrorBoundary, { children: React.createElement(View) }), {
      onCaughtError: () => {},
    });
    expect(screen.getByRole('alert').textContent).toContain('We couldn’t open this view.');
    expect(screen.queryByText(/private compensation/)).toBeNull();
    expect(localStorage.getItem('saved-plan')).toBe('original');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Workspace restored')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(localStorage.getItem('saved-plan')).toBe('original');
  });
  it('keeps recovery available if retrying fails again', () => {
    function View(): never {
      throw new Error('render failure');
    }
    render(React.createElement(PlannerErrorBoundary, { children: React.createElement(View) }), {
      onCaughtError: () => {},
    });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('sign-in recovery', () => {
  it('shows the session recovery message and exposes a retry action', () => {
    mocks.planner.error = 'We couldn’t restore your sign-in. Try again.';
    render(React.createElement(AuthScreen));
    expect(screen.getByText(mocks.planner.error)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry sign-in' }));
    expect(mocks.planner.retryAuth).toHaveBeenCalledOnce();
  });
  it('lets the user request a new link after session recovery fails', async () => {
    mocks.planner.error = 'We couldn’t restore your sign-in. Try again.';
    render(React.createElement(AuthScreen));
    fireEvent.change(screen.getByRole('textbox', { name: 'Work email' }), {
      target: { value: 'planner@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Email sign-in link' }));
    await waitFor(() =>
      expect(screen.getByText('Check your email for a sign-in link.')).toBeTruthy(),
    );
    expect(mocks.planner.clearError).toHaveBeenCalledOnce();
    expect(mocks.signInWithOtp).toHaveBeenCalledWith({
      email: 'planner@example.test',
      options: { emailRedirectTo: window.location.origin },
    });
  });
});
