import { expect, it } from 'vitest';
import Excel from 'exceljs';
import {
  calculateForecast,
  calculateScenarioForecast,
  ENGINE_VERSION,
  LEGACY_ENGINE_VERSION,
  PREVIOUS_ENGINE_VERSION,
} from '../src/domain/forecast';
import { emptyInputs, newPosition, sampleInputs } from '../src/domain/sample';
import { LocalRepository, LOCAL_KEY } from '../src/data/repository';
import { buildForecastWorkbook } from '../src/domain/transfers';
import type { Scenario } from '../src/domain/types';

function legacySnapshot(): Scenario {
  const inputs = emptyInputs('2028-01-01');
  inputs.assumptions.horizonMonths = 3;
  inputs.teams = [
    {
      id: 't',
      name: 'Team',
      description: '',
      color: '#123456',
      availability: 0.5,
      archived: false,
    },
  ];
  inputs.positions = [
    {
      ...newPosition('t', '2028-01-01'),
      id: 'p',
      status: 'current',
      annualSalary: null,
      employerPercent: 20,
      rampDays: 0,
    },
  ];
  inputs.changes = [
    { id: 'c', positionId: 'p', effectiveDate: '2028-01-16', annualSalary: 120000 },
  ];
  return {
    id: 's',
    workspaceId: 'w',
    name: 'Historical review',
    kind: 'snapshot',
    revision: 1,
    createdAt: '',
    updatedAt: '',
    inputs,
  };
}

it('preserves the previous interpretation for snapshots created before version metadata', () => {
  const legacy = calculateScenarioForecast(legacySnapshot());
  expect(legacy.version).toBe(LEGACY_ENGINE_VERSION);
  expect(legacy.monthlyCosts[0]).toMatchObject({ total: 0, complete: false });
  const corrected = calculateScenarioForecast({
    ...legacySnapshot(),
    snapshotEngineVersion: ENGINE_VERSION,
  });
  expect(corrected.monthlyCosts[0]).toMatchObject({ total: 6193.55, complete: false });
});

it('does not silently reinterpret a snapshot using an unknown calculation version', () => {
  expect(() =>
    calculateScenarioForecast({ ...legacySnapshot(), snapshotEngineVersion: 'future' }),
  ).toThrow('Update the application');
});

it.each([LEGACY_ENGINE_VERSION, PREVIOUS_ENGINE_VERSION])(
  'keeps fully costed %s forecasts identical to 2.1.0 except for the version label',
  (version) => {
    const inputs = sampleInputs('2027-01-01');
    const { version: oldVersion, ...previous } = calculateForecast(inputs, {
      version,
    });
    const { version: newVersion, ...current } = calculateForecast(inputs, { version: '2.1.0' });
    expect(oldVersion).not.toBe(newVersion);
    expect(current).toEqual(previous);
  },
);

it('pins new local snapshots, preserves snapshot copies and upgrades editable alternatives', async () => {
  const original = legacySnapshot();
  const values = new Map([
    [
      LOCAL_KEY,
      JSON.stringify({
        workspace: { id: 'w', name: 'Workspace', role: 'owner' },
        scenarios: [original],
        audit: [],
      }),
    ],
  ]);
  const repo = new LocalRepository({
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => {
      values.set(key, value);
    },
  });
  const reviewCopy = await repo.clone(original, 'Historical review copy', true);
  expect(reviewCopy.snapshotEngineVersion).toBe(LEGACY_ENGINE_VERSION);
  expect(calculateScenarioForecast(reviewCopy).monthlyCosts[0]!.total).toBe(0);
  const editable = await repo.clone(original, 'Recalculated plan', false);
  expect(editable.snapshotEngineVersion).toBeNull();
  expect(calculateScenarioForecast(editable).monthlyCosts[0]!.total).toBe(6193.55);
  const currentReview = await repo.clone(editable, 'Current review', true);
  expect(currentReview.snapshotEngineVersion).toBe(ENGINE_VERSION);
  const currentCopy = await repo.clone(currentReview, 'Current review copy', true);
  expect(currentCopy.snapshotEngineVersion).toBe(ENGINE_VERSION);
  const alternative = await repo.createAlternative(original, 'Alternative', original.inputs);
  expect(alternative.snapshotEngineVersion).toBeNull();
  expect(calculateScenarioForecast(alternative).version).toBe(ENGINE_VERSION);
  expect((await repo.list()).scenarios.find((scenario) => scenario.id === original.id)).toEqual(
    original,
  );
});

it('identifies each calculation version in comparison workbooks alongside its own totals', async () => {
  const legacy = legacySnapshot();
  const current: Scenario = {
    ...legacy,
    id: 'current',
    name: 'Current review',
    snapshotEngineVersion: ENGINE_VERSION,
  };
  const comparisons = [legacy, current].map((scenario) => ({
    scenario,
    forecast: calculateScenarioForecast(scenario),
  }));
  const bytes = await buildForecastWorkbook(current, comparisons[1]!.forecast, comparisons);
  const book = new Excel.Workbook();
  await book.xlsx.load(bytes as any);
  const sheet = book.getWorksheet('Comparison')!;
  const headers = sheet.getRow(1).values as string[];
  const column = (name: string) => headers.indexOf(name);
  expect(sheet.getCell(2, column('Engine version')).value).toBe(LEGACY_ENGINE_VERSION);
  expect(sheet.getCell(2, column('Known expense USD')).value).toBe(0);
  expect(sheet.getCell(5, column('Engine version')).value).toBe(ENGINE_VERSION);
  expect(sheet.getCell(5, column('Known expense USD')).value).toBe(6193.55);
});

it.each([undefined, LEGACY_ENGINE_VERSION, PREVIOUS_ENGINE_VERSION])(
  'loads and copies historical local reviews with formerly ignored fields under version %s',
  async (version) => {
    const original = { ...legacySnapshot(), snapshotEngineVersion: version };
    (original.inputs.changes[0] as any).monthlyFee = 'previously unrecognized';
    const initial = JSON.stringify({
      workspace: { id: 'w', name: 'Workspace', role: 'owner' },
      scenarios: [original],
      audit: [],
    });
    const values = new Map([[LOCAL_KEY, initial]]);
    const repo = new LocalRepository({
      getItem: async (key) => values.get(key) ?? null,
      setItem: async (key, value) => {
        values.set(key, value);
      },
    });
    const loaded = (await repo.list()).scenarios[0]!;
    expect(loaded.inputs).toEqual(original.inputs);
    expect(values.get(LOCAL_KEY)).toBe(initial);
    const copied = await repo.clone(loaded, 'Unchanged historical review', true);
    expect(copied.inputs).toEqual(original.inputs);
    expect(copied.snapshotEngineVersion).toBe(version ?? LEGACY_ENGINE_VERSION);
    expect(calculateScenarioForecast(copied)).toEqual(calculateScenarioForecast(original));
    const saved = values.get(LOCAL_KEY);
    await expect(repo.clone(loaded, 'Invalid editable copy', false)).rejects.toThrow('monthlyFee');
    await expect(
      repo.createAlternative(loaded, 'Invalid alternative', loaded.inputs),
    ).rejects.toThrow('monthlyFee');
    expect(values.get(LOCAL_KEY)).toBe(saved);
    const repaired = structuredClone(loaded.inputs);
    delete repaired.changes[0]!.monthlyFee;
    const alternative = await repo.createAlternative(
      loaded,
      'Explicitly corrected alternative',
      repaired,
    );
    expect(calculateScenarioForecast(alternative).version).toBe(ENGINE_VERSION);
    expect((await repo.list()).scenarios.find((row) => row.id === original.id)!.inputs).toEqual(
      original.inputs,
    );
  },
);

it('rejects invalid current inputs and historically recognized invalid fields on local read', async () => {
  const original = legacySnapshot();
  const load = (row: Scenario) =>
    new LocalRepository({
      getItem: async () =>
        JSON.stringify({
          workspace: { id: 'w', name: 'Workspace', role: 'owner' },
          scenarios: [row],
          audit: [],
        }),
      setItem: async () => {
        throw new Error('A failed read must not write');
      },
    }).list();
  (original.inputs.changes[0] as any).monthlyFee = 'invalid now';
  await expect(load({ ...original, kind: 'plan' })).rejects.toThrow('monthlyFee');
  await expect(load({ ...original, snapshotEngineVersion: ENGINE_VERSION })).rejects.toThrow(
    'monthlyFee',
  );
  original.inputs.changes[0]!.annualSalary = -1;
  await expect(load(original)).rejects.toThrow('annualSalary');
});

it('corrects CAD half-cent ties in editable plans without repricing a saved review', () => {
  const inputs = sampleInputs('2027-01-01');
  const pinned = calculateForecast(inputs, { version: '2.1.0' });
  const current = calculateForecast(inputs);
  // CAD 2,062.50 at USD 0.73 is exactly USD 1,505.625.
  const cadLine = (forecast: typeof current) =>
    forecast.costLines.find(
      (row) => row.currency === 'CAD' && row.month === '2027-01' && row.sourceAmount === 2062.5,
    );
  expect(cadLine(pinned)?.usd).toBe(1505.62);
  expect(cadLine(current)?.usd).toBe(1505.63);
  expect(pinned.monthlyCosts[0]!.total).toBe(179241.27);
  expect(current.monthlyCosts[0]!.total).toBe(179241.28);
  expect(current.delivery).toEqual(pinned.delivery);
  expect(current.capacity).toEqual(pinned.capacity);
});
