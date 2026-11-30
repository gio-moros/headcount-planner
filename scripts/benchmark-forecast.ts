import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { calculateForecast } from '../src/domain/forecast';
import { benchmarkFixture } from './benchmark-fixture';
import { validateInputs } from '../src/domain/validation';

const pressure = process.argv.includes('--deadline-pressure');
const complex = process.argv.includes('--complex');
const teams = Number(process.argv.find((arg) => arg.startsWith('--teams='))?.split('=')[1] ?? 36);
if (!Number.isInteger(teams) || teams < 3 || teams > 300) throw new Error('Use --teams=3..300.');
const inputs = benchmarkFixture({ teams, pressure, complex });
const errors = validateInputs(inputs);
if (errors.length) throw new Error(`Invalid benchmark fixture: ${errors.join('; ')}`);
const samples: number[] = [];
let forecast;
for (let run = 0; run < (process.argv.includes('--once') ? 1 : 3); run++) {
  const start = performance.now();
  forecast = calculateForecast(inputs);
  samples.push(Math.round(performance.now() - start));
}
console.log(
  JSON.stringify(
    {
      workload: {
        deadlinePressure: pressure,
        complex,
        effectiveChanges: inputs.changes.length,
        availabilityOverrides: inputs.teamAvailability?.length ?? 0,
        capacityExceptions: inputs.capacityExceptions?.length ?? 0,
        teams: inputs.teams.length,
        positions: inputs.positions.length,
        projects: inputs.projects.length,
        teamEstimates: inputs.estimates.length,
        dependencies: inputs.dependencies?.length ?? 0,
        horizonMonths: inputs.assumptions.horizonMonths,
      },
      elapsedMs: samples,
      maximumMs: Math.max(...samples),
      forecastHash: createHash('sha256').update(JSON.stringify(forecast)).digest('hex'),
      recommendedAdditionalFte: forecast!.staffingGaps.reduce(
        (n, gap) => n + (gap.additionalFte ?? 0),
        0,
      ),
      note: 'Node calculation timing only; browser rendering and interactive responsiveness require separate measurements.',
    },
    null,
    2,
  ),
);
