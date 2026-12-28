import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import type { Forecast, Scenario, ScenarioInputs, Workspace } from '../domain/types';
import { scenarioTask } from './forecastTask';
import { watchWorkspaceAccess } from './workspaceAccess';
import { useForecastBatch } from './useForecastBatch';
import { emptyInputs } from '../domain/sample';
import { LocalRepository, type Repository } from './repository';
import { CloudRepository, supabase } from './supabase';
type SaveIssue = { id: string; access: 'edit' | 'create'; message: string | null };
type Context = {
  mode: 'local' | 'cloud';
  setDemo: (value: boolean) => void;
  session: Session | null;
  loading: boolean;
  error: string | null;
  clearError: () => void;
  retryAuth: () => void;
  workspaces: Workspace[];
  workspace?: Workspace;
  switchWorkspace: (id: string) => Promise<void>;
  scenarios: Scenario[];
  scenario?: Scenario;
  selectScenario: (id: string) => void;
  forecast?: Forecast;
  forecastError?: string;
  retryForecast?: () => void;
  canEdit: boolean;
  canCreate: boolean;
  saving: boolean;
  savingScenarioId?: string;
  unconfirmedScenarioIds: ReadonlySet<string>;
  saveUnconfirmed: boolean;
  notice: string | null;
  repo: Repository;
  update: (mutate: (inputs: ScenarioInputs) => void, message?: string) => Promise<void>;
  rename: (name: string) => Promise<void>;
  clone: (name: string, snapshot: boolean) => Promise<void>;
  reload: () => Promise<void>;
  create: (name: string, assumptions: ScenarioInputs['assumptions']) => Promise<void>;
  createAlternative: (
    name: string,
    inputs: ScenarioInputs,
    sourceId: string,
    sourceRevision: number,
  ) => Promise<void>;
};
const PlannerContext = createContext<Context | null>(null);
export function PlannerProvider({ children }: { children: React.ReactNode }) {
  const [demo, setDemoState] = useState(!supabase);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [authAttempt, setAuthAttempt] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState('');
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [selected, setSelected] = useState('');
  const [savingScenarioId, setSavingScenarioId] = useState<string>();
  // Dismissal hides the message. The related write still needs confirmation or a reload.
  const [saveIssues, setSaveIssues] = useState<SaveIssue[]>([]);
  const unconfirmedScenarioIds = useMemo(
    () => new Set(saveIssues.map((issue) => issue.id)),
    [saveIssues],
  );
  const busy = useRef(false);
  const pendingSave = useRef<Promise<Scenario> | null>(null);
  const epoch = useRef(0);
  const loadSequence = useRef(0);
  const [loadedScope, setLoadedScope] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const selectionKey = `forma.selection.${demo ? 'local' : (session?.user.id ?? 'signed-out')}`;
  const activeScope = useRef(selectionKey);
  activeScope.current = selectionKey;
  const invalidate = useCallback(() => {
    epoch.current += 1;
    loadSequence.current += 1;
    busy.current = false;
    pendingSave.current = null;
    setSavingScenarioId(undefined);
    setSaveIssues([]);
    setLoadedScope('');
    setError(null);
    setNotice(null);
  }, []);
  const setDemo = (value: boolean) => {
    invalidate();
    setDemoState(value);
  };
  const repo = useMemo<Repository>(
    () => (demo ? new LocalRepository(AsyncStorage) : new CloudRepository()),
    [demo],
  );
  const visibleScenarios = loadedScope === selectionKey ? scenarios : [];
  const visibleWorkspaces = loadedScope === selectionKey ? workspaces : [];
  const scenario = visibleScenarios.find((s) => s.id === selected) ?? visibleScenarios[0];
  const selectedId = scenario?.id ?? '';
  const activeScenario = useRef(scenario?.id);
  activeScenario.current = scenario?.id;
  const workspace = visibleWorkspaces.find((w) => w.id === workspaceId) ?? visibleWorkspaces[0];
  const canCreate = !loading && (workspace?.role === 'owner' || workspace?.role === 'editor');
  const canEdit = canCreate && scenario?.kind !== 'snapshot';
  const actionEpoch = epoch.current;
  const actionLoad = loadSequence.current;
  const latestTarget = useRef({
    workspaceId: workspace?.id,
    revision: scenario?.revision,
    canEdit,
    canCreate,
  });
  latestTarget.current = {
    workspaceId: workspace?.id,
    revision: scenario?.revision,
    canEdit,
    canCreate,
  };
  const assertCurrentTarget = (access: 'edit' | 'create') => {
    if (
      activeScope.current !== selectionKey ||
      epoch.current !== actionEpoch ||
      loadSequence.current !== actionLoad ||
      activeScenario.current !== scenario?.id ||
      latestTarget.current.workspaceId !== workspace?.id
    )
      throw new Error('The active planning context changed. Reopen the form before saving.');
    if (latestTarget.current.revision !== scenario?.revision)
      throw new Error(
        'REVISION_CONFLICT: the plan changed. Reload and reopen the form before saving.',
      );
    if (access === 'edit' ? !latestTarget.current.canEdit : !latestTarget.current.canCreate)
      throw new Error(access === 'edit' ? 'This plan is read-only.' : 'Editor access required.');
  };
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    let receivedEvent = false;
    const failed = () => {
      if (!live || receivedEvent) return;
      invalidate();
      setSession(null);
      setAuthError('We couldn’t restore your sign-in. Try again or request a new sign-in link.');
      setAuthReady(true);
    };
    void supabase.auth
      .getSession()
      .then(({ data, error: e }) => {
        if (!live || receivedEvent) return;
        if (e) {
          failed();
          return;
        }
        invalidate();
        setAuthError(null);
        setSession(data.session);
        setAuthReady(true);
      })
      .catch(failed);
    const { data } = supabase.auth.onAuthStateChange((_event, value) => {
      if (!live) return;
      receivedEvent = true;
      // Token refreshes keep the same account; identity changes invalidate all in-flight work.
      const nextScope = `forma.selection.${value?.user.id ?? 'signed-out'}`;
      if (activeScope.current !== nextScope && activeScope.current !== 'forma.selection.local')
        invalidate();
      setSession(value);
      setAuthError(null);
      setAuthReady(true);
    });
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, [invalidate, authAttempt]);
  const fetchData = useCallback(
    async (id?: string) => {
      const request = ++loadSequence.current;
      const requestEpoch = epoch.current;
      const current = () =>
        request === loadSequence.current &&
        requestEpoch === epoch.current &&
        activeScope.current === selectionKey;
      setLoading(true);
      setNotice(null);
      setSaveIssues([]);
      setLoadedScope('');
      setError(null);
      try {
        let preferred: { workspaceId?: string; scenarioId?: string } = {};
        try {
          const stored: unknown = JSON.parse((await AsyncStorage.getItem(selectionKey)) ?? '{}');
          if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
            const value = stored as Record<string, unknown>;
            if (typeof value.workspaceId === 'string' && value.workspaceId.trim())
              preferred.workspaceId = value.workspaceId;
            if (typeof value.scenarioId === 'string' && value.scenarioId.trim())
              preferred.scenarioId = value.scenarioId;
          }
        } catch {
          /* A lost preference must not prevent loading saved plans. */
        }
        const target = id ?? preferred.workspaceId;
        const result = await repo.list(target);
        if (!current()) return;
        setWorkspaces(result.workspaces);
        setScenarios(result.scenarios);
        setWorkspaceId(
          result.workspaces.find((w) => w.id === target)?.id ?? result.workspaces[0]?.id ?? '',
        );
        setSelected((current) =>
          result.scenarios.some((s) => s.id === current)
            ? current
            : (result.scenarios.find((s) => s.id === preferred.scenarioId)?.id ??
              result.scenarios[0]?.id ??
              ''),
        );
        setLoadedScope(selectionKey);
      } catch (e) {
        if (current()) setError((e as Error).message);
      } finally {
        if (current()) setLoading(false);
      }
    },
    [repo, selectionKey],
  );
  useEffect(() => {
    invalidate();
    setScenarios([]);
    setWorkspaces([]);
    setSelected('');
    if (!authReady) return;
    if (demo || session) void fetchData();
    else setLoading(false);
    return () => {
      epoch.current += 1;
      loadSequence.current += 1;
    };
  }, [demo, session?.user.id, authReady, fetchData, invalidate]);
  const refreshAccess = useCallback(
    (reason: 'changed' | 'unavailable') => {
      invalidate();
      setScenarios([]);
      setWorkspaces([]);
      setSelected('');
      if (reason === 'changed') {
        void fetchData(workspaceId);
      } else {
        setLoading(false);
        setError('We couldn’t verify your workspace access. Check your connection and try again.');
      }
    },
    [invalidate, fetchData, workspaceId],
  );
  useEffect(() => {
    const userId = session?.user.id;
    if (demo || !userId || !workspace || !repo.memberRole || typeof document === 'undefined')
      return;
    const started = epoch.current;
    const load = loadSequence.current;
    return watchWorkspaceAccess(
      workspace.role,
      (signal) => repo.memberRole!(workspace.id, userId, signal),
      (reason) => {
        if (
          started === epoch.current &&
          load === loadSequence.current &&
          activeScope.current === selectionKey
        )
          refreshAccess(reason);
      },
    );
  }, [demo, session?.user.id, repo, workspace, refreshAccess, selectionKey]);
  useEffect(() => {
    if (!loading && scenario && workspace)
      void AsyncStorage.setItem(
        selectionKey,
        JSON.stringify({ workspaceId: workspace.id, scenarioId: scenario.id }),
      ).catch(() => {});
  }, [selectionKey, loading, workspace?.id, scenario?.id]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const tasks = useMemo(() => (scenario ? [scenarioTask(scenario)] : []), [scenario]);
  const { forecasts, error: forecastError, retry: retryForecast } = useForecastBatch(tasks);
  const perform = async (
    operation: () => Promise<Scenario>,
    message: string,
    access: 'edit' | 'create' = 'edit',
  ) => {
    assertCurrentTarget(access);
    if (busy.current) throw new Error('A save is already in progress.');
    const requestEpoch = epoch.current;
    const sourceId = activeScenario.current;
    const otherSave = (issue: SaveIssue) => issue.id !== selectedId || issue.access !== access;
    const current = () => requestEpoch === epoch.current && activeScope.current === selectionKey;
    busy.current = true;
    setSavingScenarioId(selectedId);
    setNotice(null);
    setError(null);
    let request: Promise<Scenario> | null = null;
    try {
      request = operation();
      pendingSave.current = request;
      const result = await request;
      if (!current()) return;
      setScenarios((previous) =>
        previous.some((s) => s.id === result.id)
          ? previous.map((s) => (s.id === result.id ? result : s))
          : [...previous, result],
      );
      // A new copy cannot confirm a prior edit to its source.
      setSaveIssues((previous) => previous.filter(otherSave));
      if (activeScenario.current === sourceId) {
        setSelected(result.id);
        setNotice(message);
      }
    } catch (e) {
      if (current()) {
        const failure = e as { message?: string; code?: string };
        if (!demo && (failure?.code === '42501' || failure?.message === 'Not authorized')) {
          refreshAccess('changed');
        } else {
          const reason =
            failure?.message || 'Save not confirmed. Reload the plan to check the latest revision.';
          setSaveIssues((previous) => [
            { id: selectedId, access, message: reason },
            ...previous.filter(otherSave),
          ]);
        }
      }
      throw e;
    } finally {
      if (pendingSave.current === request) pendingSave.current = null;
      if (current()) {
        busy.current = false;
        setSavingScenarioId(undefined);
      }
    }
  };
  const update = async (mutate: (inputs: ScenarioInputs) => void, message = 'Plan saved.') => {
    if (!scenario) throw new Error('This plan is read-only.');
    assertCurrentTarget('edit');
    const next = structuredClone(scenario.inputs);
    mutate(next);
    await perform(() => repo.save(scenario, next), message);
  };
  return (
    <PlannerContext.Provider
      value={{
        mode: demo ? 'local' : 'cloud',
        setDemo,
        session,
        loading: loading || !authReady,
        error:
          (!demo && authError) ||
          error ||
          saveIssues.find((issue) => issue.id === selectedId)?.message ||
          null,
        clearError: () => {
          setSaveIssues((previous) =>
            previous.map((issue) =>
              issue.id === selectedId ? { ...issue, message: null } : issue,
            ),
          );
          setError(null);
          setAuthError(null);
        },
        retryAuth: () => {
          setAuthReady(false);
          setAuthError(null);
          setAuthAttempt((attempt) => attempt + 1);
        },
        workspaces: visibleWorkspaces,
        workspace,
        switchWorkspace: async (id) => {
          invalidate();
          setSelected('');
          await fetchData(id);
        },
        scenarios: visibleScenarios,
        scenario,
        selectScenario: (id) => {
          if (id !== activeScenario.current) setNotice(null);
          activeScenario.current = id;
          setSelected(id);
        },
        forecast: forecasts?.[0],
        forecastError,
        retryForecast,
        canEdit,
        canCreate,
        saving: savingScenarioId !== undefined,
        savingScenarioId,
        unconfirmedScenarioIds,
        saveUnconfirmed: unconfirmedScenarioIds.has(selectedId),
        notice,
        repo,
        update,
        rename: async (name) => {
          if (!scenario) throw new Error('This plan is read-only.');
          await perform(() => repo.save(scenario, scenario.inputs, name), 'Scenario renamed.');
        },
        clone: async (name, snapshot) => {
          if (!scenario) throw new Error('Editor access required.');
          await perform(
            () => repo.clone(scenario, name, snapshot),
            snapshot ? 'Read-only snapshot created.' : 'Independent scenario created.',
            'create',
          );
        },
        createAlternative: async (name, inputs, sourceId, sourceRevision) => {
          if (!workspace) throw new Error('Editor access required.');
          assertCurrentTarget('create');
          if (!scenario || scenario.id !== sourceId || scenario.revision !== sourceRevision)
            throw new Error('Source plan changed. Recalculate the preview before saving.');
          await perform(
            () => repo.createAlternative(scenario, name, inputs),
            'Independent alternative saved.',
            'create',
          );
        },
        create: async (name, assumptions) => {
          if (!workspace) throw new Error('Editor access required.');
          await perform(
            () => repo.create(workspace.id, name, { ...emptyInputs(), assumptions }),
            'Blank plan created. Start by adding a team.',
            'create',
          );
        },
        reload: async () => {
          const requestEpoch = epoch.current;
          // Refresh after the write settles; reading earlier could restore a stale revision.
          await pendingSave.current?.catch(() => {});
          if (requestEpoch === epoch.current && activeScope.current === selectionKey)
            await fetchData(workspaceId);
        },
      }}
    >
      {children}
    </PlannerContext.Provider>
  );
}
export function usePlanner() {
  const value = useContext(PlannerContext);
  if (!value) throw new Error('PlannerProvider is required');
  return value;
}
