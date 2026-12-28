import { expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createSharedBrowserFixture, success } from '../support/sharedBrowserFixture';
import { benchmarkFixture } from '../../scripts/benchmark-fixture';
import { calculateForecast } from '../../src/domain/forecast';
import { validateInputs } from '../../src/domain/validation';

it('round-trips a large portfolio and serializes competing revisions under concurrent reads', async () => {
  const fixture = await createSharedBrowserFixture();
  try {
    const inputs = benchmarkFixture({ teams: 36, complex: true });
    expect(validateInputs(inputs)).toEqual([]);
    const workspace = await success(
      fixture.client.rpc('create_workspace', {
        workspace_name: 'Large portfolio audit',
        initial_inputs: inputs,
      }),
    );
    const scenario = await success(
      fixture.client.from('scenarios').select('*').eq('workspace_id', workspace).single(),
    );
    expect(scenario!.inputs).toEqual(inputs);
    const timings: number[] = [];
    for (let batch = 0; batch < 3; batch++) {
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          const started = performance.now();
          const row = await success(
            fixture.client
              .from('scenarios')
              .select('revision,inputs')
              .eq('id', scenario!.id)
              .single(),
          );
          timings.push(performance.now() - started);
          expect(row!.revision).toBe(scenario!.revision);
          expect(row!.inputs).toEqual(inputs);
        }),
      );
    }
    const started = performance.now();
    const saves = await Promise.all(
      ['A', 'B'].map((suffix) =>
        fixture.client.rpc('save_scenario', {
          scenario_id: scenario!.id,
          expected_revision: scenario!.revision,
          scenario_name: `Concurrent large plan ${suffix}`,
          scenario_inputs: inputs,
        }),
      ),
    );
    const competingSavesMs = Math.round(performance.now() - started);
    expect(saves.filter((result) => !result.error)).toHaveLength(1);
    expect(saves.find((result) => result.error)?.error?.message).toContain('REVISION_CONFLICT');
    const latest = await success(
      fixture.client.from('scenarios').select('revision,inputs').eq('id', scenario!.id).single(),
    );
    expect(latest!.revision).toBe(scenario!.revision + 1);
    expect(calculateForecast(latest!.inputs)).toEqual(calculateForecast(inputs));
    timings.sort((a, b) => a - b);
    const measurements = {
      teams: 36,
      positions: inputs.positions.length,
      projects: inputs.projects.length,
      inputBytes: Buffer.byteLength(JSON.stringify(inputs)),
      concurrentReaders: 4,
      readSamples: timings.length,
      readP50Ms: Math.round(timings[5]!),
      readP95Ms: Math.round(timings[11]!),
      competingSavesMs,
      note: 'Twelve local reads at concurrency four, one pair of revision-checked writes. Not a sustained load test or hosted SLA.',
    };
    mkdirSync('test-results', { recursive: true });
    writeFileSync(
      'test-results/large-portfolio-api.json',
      JSON.stringify(measurements, null, 2) + '\n',
    );
  } finally {
    await fixture.dispose();
  }
}, 60000);
