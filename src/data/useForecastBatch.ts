import { useEffect, useMemo, useState } from 'react';
import type { Forecast } from '../domain/types';
import { runForecastTask, type ForecastTask, type ForecastReply } from './forecastTask';

type Outcome = { forecasts: Forecast[]; error?: never } | { error: string; forecasts?: never };
type Result = { tasks: readonly ForecastTask[]; outcome: Outcome };

function inlineBatch(tasks: readonly ForecastTask[]): Outcome {
  const forecasts: Forecast[] = [];
  for (const task of tasks) {
    const reply = runForecastTask(task);
    if ('error' in reply) return reply;
    forecasts.push(reply.forecast);
  }
  return { forecasts };
}

// A short plan is cheaper to calculate directly than to start a thread and copy the inputs.
function needsWorker(tasks: readonly ForecastTask[]) {
  if (typeof window === 'undefined' || typeof Worker !== 'function') return false;
  const rowMonths = tasks.reduce(
    (total, { inputs: s }) =>
      total +
      s.assumptions.horizonMonths *
        (s.positions.length + s.teams.length + s.estimates.length + s.expenses.length),
    0,
  );
  return rowMonths >= 1200;
}

/** One worker per batch. Only one request is in flight to bound peak memory. */
function backgroundBatch(tasks: readonly ForecastTask[], publish: (outcome: Outcome) => void) {
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const results: Forecast[] = [];
  let active = true;
  const cancel = () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    worker?.terminate();
  };
  const finish = (outcome: Outcome) => {
    if (!active) return;
    cancel();
    publish(outcome);
  };
  const fail = () => finish({ error: 'The background calculation stopped before it finished.' });
  const next = () => {
    try {
      clearTimeout(timer);
      timer = setTimeout(fail, 120000);
      worker!.postMessage(tasks[results.length]);
    } catch {
      fail();
    }
  };
  try {
    worker = new Worker(new URL('./forecast.worker', window.location.href));
    worker.onerror = (event) => {
      event.preventDefault();
      fail();
    };
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<ForecastReply>) => {
      if (!active) return;
      if (data && 'error' in data) {
        finish({ error: data.error });
        return;
      }
      if (data?.forecast?.version !== tasks[results.length]!.version) {
        fail();
        return;
      }
      results.push(data.forecast);
      if (results.length === tasks.length) finish({ forecasts: results });
      else next();
    };
    next();
  } catch {
    fail();
  }
  return cancel;
}

/** Pass a memoized batch tied to the exact account, scenario and revision being displayed. */
export function useForecastBatch(tasks: readonly ForecastTask[]) {
  const [completed, setCompleted] = useState<Result>();
  const [foreground, setForeground] = useState<readonly ForecastTask[]>();
  const background = foreground !== tasks && needsWorker(tasks);
  const immediate = useMemo(
    () => (background ? undefined : inlineBatch(tasks)),
    [tasks, background],
  );
  useEffect(() => {
    setCompleted(undefined);
    setForeground((previous) => (previous === tasks ? previous : undefined));
    if (!background) return;
    return backgroundBatch(tasks, (outcome) => setCompleted({ tasks, outcome }));
  }, [tasks, background]);
  // Never expose an old result, even in the render before effect cleanup.
  const result = immediate ?? (completed?.tasks === tasks ? completed.outcome : undefined);
  return {
    forecasts: result?.forecasts,
    error: result?.error,
    retry: background ? () => setForeground(tasks) : undefined,
  };
}
