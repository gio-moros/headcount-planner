// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useForecastBatch } from '../src/data/useForecastBatch';
import {
  runForecastTask,
  scenarioTask,
  type ForecastReply,
  type ForecastTask,
} from '../src/data/forecastTask';
import {
  calculateForecast,
  calculateScenarioForecast,
  ENGINE_VERSION,
  LEGACY_ENGINE_VERSION,
} from '../src/domain/forecast';
import { emptyInputs, newPosition } from '../src/domain/sample';
import type { Scenario } from '../src/domain/types';

class TestWorker {
  static workers: TestWorker[] = [];
  constructor() {
    TestWorker.workers.push(this);
  }
  onerror?: (event: ErrorEvent) => void;
  onmessageerror?: () => void;
  onmessage?: (event: { data: ForecastReply }) => void;
  terminate = vi.fn();
  postMessage = vi.fn((_task: ForecastTask) => {});
  respond(data: ForecastReply) {
    this.onmessage!({ data });
  }
}
beforeEach(() => {
  TestWorker.workers = [];
  vi.stubGlobal('Worker', TestWorker);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function plan(salary = 120000): Scenario {
  const inputs = emptyInputs('2028-01-01');
  inputs.assumptions.confirmed = true;
  inputs.teams = [
    {
      id: 't',
      name: 'Core',
      description: '',
      color: '#333333',
      availability: 0.5,
      archived: false,
    },
  ];
  inputs.positions = Array.from({ length: 50 }, (_, i) => ({
    ...newPosition('t', '2027-01-01'),
    id: 'p' + i,
    status: 'current',
    annualSalary: salary,
    employerPercent: 20,
    rampDays: 0,
  }));
  return {
    id: 'same-id',
    revision: 1,
    workspaceId: 'finance',
    name: 'Scenario',
    kind: 'plan',
    inputs,
    createdAt: '',
    updatedAt: '',
  };
}

it('keeps small inputs on the calling thread and uses the identical engine without Worker support', () => {
  const inputs = emptyInputs('2028-02-01');
  const tiny = [{ inputs, version: ENGINE_VERSION }];
  const { result, rerender } = renderHook(useForecastBatch, { initialProps: tiny });
  expect(result.current.forecasts).toEqual([calculateForecast(inputs)]);
  vi.stubGlobal('Worker', undefined);
  const large = plan();
  rerender([scenarioTask(large)]);
  expect(result.current.forecasts).toEqual([calculateScenarioForecast(large)]);
  expect(TestWorker.workers).toHaveLength(0);
});

it('runs a comparison sequentially and publishes only the full batch in order with pinned versions', () => {
  const active = plan();
  const snapshot = {
    ...plan(84000),
    kind: 'snapshot' as const,
    snapshotEngineVersion: LEGACY_ENGINE_VERSION,
  };
  const tasks = [scenarioTask(active), scenarioTask(snapshot)];
  const { result, rerender } = renderHook(useForecastBatch, { initialProps: tasks });
  const worker = TestWorker.workers[0]!;
  expect(worker.postMessage.mock.calls).toEqual([[tasks[0]]]);
  expect(result.current.forecasts).toBeUndefined();
  act(() => worker.respond(runForecastTask(tasks[0]!)));
  expect(worker.postMessage.mock.calls).toEqual([[tasks[0]], [tasks[1]]]);
  expect(result.current.forecasts).toBeUndefined();
  act(() => worker.respond(runForecastTask(tasks[1]!)));
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(result.current.forecasts).toEqual([
    calculateScenarioForecast(active),
    calculateScenarioForecast(snapshot),
  ]);
  expect(result.current.forecasts![0]!.monthlyCosts[0]!.total).toBe(600000);
  expect(result.current.forecasts![1]!.monthlyCosts[0]!.total).toBe(420000);
  rerender(tasks);
  expect(TestWorker.workers).toHaveLength(1);
});

it('drops completed figures immediately on a new request and ignores late results after switching twice', () => {
  const first = [scenarioTask(plan())];
  const other = [scenarioTask(plan(50000))];
  const last = [scenarioTask(plan(80000))];
  const { result, rerender } = renderHook(useForecastBatch, { initialProps: first });
  act(() => TestWorker.workers[0]!.respond(runForecastTask(first[0]!)));
  expect(result.current.forecasts).toBeDefined();
  rerender(other);
  expect(result.current.forecasts).toBeUndefined();
  const old = TestWorker.workers[1]!;
  rerender(last);
  expect(old.terminate).toHaveBeenCalledOnce();
  act(() => TestWorker.workers[2]!.respond(runForecastTask(last[0]!)));
  act(() => old.respond(runForecastTask(other[0]!)));
  expect(result.current.forecasts![0]!.monthlyCosts[0]!.total).toBe(400000);
});

it('stops a queued range on unmount and rejects replies after cancellation', () => {
  const tasks = [{ ...scenarioTask(plan()), staffing: false }, scenarioTask(plan())];
  const { unmount } = renderHook(useForecastBatch, { initialProps: tasks });
  const worker = TestWorker.workers[0]!;
  expect(worker.postMessage.mock.calls[0]![0].staffing).toBe(false);
  unmount();
  act(() => worker.respond({ error: 'canceled' }));
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledOnce();
});

it.each(['blocked', 'crash', 'message', 'timeout', 'wrong version'])(
  'offers a one-request foreground retry after %s',
  (failure) => {
    vi.useFakeTimers();
    if (failure === 'blocked')
      vi.stubGlobal(
        'Worker',
        class {
          constructor() {
            throw new Error('blocked');
          }
        },
      );
    const tasks = [scenarioTask(plan())];
    const { result, rerender } = renderHook(useForecastBatch, { initialProps: tasks });
    const worker = TestWorker.workers[0];
    act(() => {
      if (failure === 'crash') worker!.onerror!(new ErrorEvent('error'));
      if (failure === 'message') worker!.onmessageerror!();
      if (failure === 'timeout') vi.advanceTimersByTime(120001);
      if (failure === 'wrong version')
        worker!.respond({
          forecast: calculateForecast(emptyInputs(), { version: LEGACY_ENGINE_VERSION }),
        });
    });
    expect(result.current.error).toContain('stopped');
    expect(result.current.forecasts).toBeUndefined();
    if (worker) expect(worker.terminate).toHaveBeenCalledOnce();
    act(() => result.current.retry!());
    expect(result.current.forecasts![0]!.monthlyCosts[0]!.total).toBe(600000);
    expect(result.current.error).toBeUndefined();
    vi.stubGlobal('Worker', TestWorker);
    const before = TestWorker.workers.length;
    rerender([scenarioTask(plan())]);
    expect(TestWorker.workers).toHaveLength(before + 1);
    expect(result.current.forecasts).toBeUndefined();
  },
);

it('does not silently calculate an unsupported snapshot on the current engine', () => {
  const tasks = [{ ...scenarioTask(plan()), version: 'future' }];
  const { result } = renderHook(useForecastBatch, { initialProps: tasks });
  const worker = TestWorker.workers[0]!;
  act(() => worker.respond(runForecastTask(tasks[0]!)));
  expect(result.current.error).toContain('not supported');
  expect(result.current.forecasts).toBeUndefined();
  act(() => result.current.retry!());
  expect(result.current.error).toContain('not supported');
  expect(result.current.forecasts).toBeUndefined();
});
