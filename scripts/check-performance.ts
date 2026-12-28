import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { cpus } from 'node:os';
import { calculateForecast } from '../src/domain/forecast';
import {
  ACCRUAL_ENGINE_VERSION,
  ENGINE_VERSION,
  COMPENSATION_ENGINE_VERSION,
  SUPPORTED_ENGINES,
} from '../src/domain/versions';
import { attributeCosts, projectEconomics } from '../src/domain/planning';
import { efficiencyReport } from '../src/domain/efficiency';
import { financialPeriods } from '../src/domain/financialPeriods';
import { validateInputs } from '../src/domain/validation';
import { benchmarkFixture, handoffPressureFixture } from './benchmark-fixture';
import baselines from './benchmark-baselines.json';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const cases = {
  standard: { options: {}, budgetMs: 6000 },
  pressure: { options: { pressure: true }, budgetMs: 12000 },
  complex: { options: { complex: true }, budgetMs: 8000 },
  large: { options: { complex: true, teams: 100 }, budgetMs: 25000 },
};
const records: Record<string, unknown>[] = [];
const failures: string[] = [];
for (const [name, spec] of Object.entries(cases)) {
  const inputs = benchmarkFixture(spec.options);
  const invalid = validateInputs(inputs);
  if (invalid.length) throw new Error(`Invalid benchmark fixture: ${invalid.join('; ')}`);
  for (const version of SUPPORTED_ENGINES) {
    const started = performance.now();
    const forecast = calculateForecast(inputs, { version });
    const elapsedMs = Math.round(performance.now() - started);
    // These fixtures have no half-cent ties, exact-tenth gaps or high-precision FTE.
    // Compare all fields against the pre-optimization fixture except the engine label.
    const reference =
      version === ENGINE_VERSION || version === ACCRUAL_ENGINE_VERSION
        ? COMPENSATION_ENGINE_VERSION
        : version;
    const forecastHash = hash({ ...forecast, version: reference });
    const expected = baselines.forecasts[name as keyof typeof baselines.forecasts][reference];
    if (forecastHash !== expected)
      failures.push(`${name}/${version}: forecast differs from the pre-optimization contract`);
    if (elapsedMs > spec.budgetMs)
      failures.push(
        `${name}/${version}: ${elapsedMs}ms exceeds the ${spec.budgetMs}ms regression ceiling`,
      );
    records.push({
      case: name,
      version,
      teams: inputs.teams.length,
      positions: inputs.positions.length,
      elapsedMs,
      budgetMs: spec.budgetMs,
      reference,
      forecastHash,
      contractMatches: forecastHash === expected,
    });
    if (version === ENGINE_VERSION && (name === 'complex' || name === 'large')) {
      const size = name === 'large' ? '100' : '36';
      for (const [report, calculate] of [
        ['attribution', () => attributeCosts(inputs, forecast)],
        ['economics', () => projectEconomics(inputs, forecast)],
        ['efficiency', () => efficiencyReport(inputs, forecast, '2027-01', '2028-12')],
        ['periods', () => financialPeriods(forecast, 'quarter')],
      ] as const) {
        const began = performance.now();
        const result = calculate();
        const duration = Math.round(performance.now() - began);
        const reportHash = hash(result);
        let comparableHash = reportHash;
        let closingFteMatches = true;
        if (report === 'periods') {
          // The old report summed FTE with binary floats (639.9999999999987 for 640).
          // Check the exact closing FTE separately, then replay only that field to
          // keep the original hash protecting every other quarterly value.
          const rows = result as ReturnType<typeof financialPeriods>;
          comparableHash = hash(
            rows.map((row, index) => {
              const closing = forecast.monthlyCosts[index * 3 + 2]!;
              if (row.fte !== closing.fte) {
                closingFteMatches = false;
                failures.push(`${size}/${row.label}: FTE differs from the closing month`);
              }
              const fte = forecast.capacity
                .filter((cap) => cap.month === closing.month)
                .reduce((total, cap) => total + cap.fte, 0);
              // The historical contract predates coverage fields. Verify them independently
              // against these fully priced, complete calendar quarters before projection.
              const { coverage, ...original } = row;
              if (
                coverage.from !== forecast.monthlyCosts[index * 3]!.month ||
                coverage.through !== closing.month ||
                coverage.months !== 3 ||
                coverage.expectedMonths !== 3 ||
                !coverage.fullPeriod ||
                coverage.missing.length
              ) {
                failures.push(
                  `${size}/${row.label}: incorrect quarterly coverage or missing prices`,
                );
              }
              return { ...original, fte };
            }),
          );
        }
        const expectedReport = baselines.reports[size][report];
        if (comparableHash !== expectedReport)
          failures.push(`${size}/${report}: report differs from the pre-optimization contract`);
        const budgetMs = 5000;
        if (duration > budgetMs)
          failures.push(
            `${size}/${report}: ${duration}ms exceeds the ${budgetMs}ms regression ceiling`,
          );
        records.push({
          case: name,
          report,
          elapsedMs: duration,
          budgetMs,
          contractMatches: closingFteMatches && comparableHash === expectedReport,
          hash: reportHash,
          comparableHash,
        });
      }
    }
  }
}
for (const [teams, budgetMs] of [
  [36, 7000],
  [100, 20000],
] as const) {
  const inputs = handoffPressureFixture(teams);
  const start = performance.now();
  const forecast = calculateForecast(inputs);
  const elapsedMs = Math.round(performance.now() - start);
  // Handoff baselines were recorded with 2.1.1. Only the version label changes.
  const forecastHash = hash({ ...forecast, version: ACCRUAL_ENGINE_VERSION });
  const blocked = forecast.staffingGaps.filter((gap) => !gap.feasible).length;
  const contractMatches = forecastHash === baselines.handoffPressure[teams] && blocked === teams;
  if (!contractMatches) failures.push(`Handoff pressure (${teams} teams): forecast changed`);
  if (elapsedMs > budgetMs)
    failures.push(`Handoff pressure (${teams} teams): ${elapsedMs}ms exceeds ${budgetMs}ms`);
  records.push({
    case: 'handoff-pressure',
    teams,
    version: forecast.version,
    reference: ACCRUAL_ENGINE_VERSION,
    blocked,
    elapsedMs,
    budgetMs,
    forecastHash,
    contractMatches,
  });
}
const evidence = {
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  cpu: cpus()[0]?.model,
  records,
  failures,
  note: 'Node calculations and report derivation only. Ceilings detect regressions; they are not browser latency or hosted service guarantees.',
};
mkdirSync('test-results', { recursive: true });
writeFileSync('test-results/performance.json', JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence, null, 2));
if (failures.length) process.exitCode = 1;
