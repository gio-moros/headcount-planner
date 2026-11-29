import { describe, expect, it } from 'vitest';
import { calculateForecast } from '../src/domain/forecast';
import { resourceBreakdown } from '../src/domain/resourceBreakdown';
import { buildForecastWorkbook, resourceExportRows } from '../src/domain/transfers';
import ExcelJS from 'exceljs';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { assertInputs, validateInputs } from '../src/domain/validation';
import type { ResourceAllocation, ScenarioInputs } from '../src/domain/types';
import { allocationForm, projectForm, teamEstimateForm } from '../src/ui/forms';
import { LocalRepository } from '../src/data/repository';

function fixture() {
  const s = emptyInputs('2027-01-01');
  Object.assign(s.assumptions, {
    horizonMonths: 2,
    hiringLeadDays: 0,
    rampDays: 0,
    confirmed: true,
  });
  s.teams = [
    {
      id: 'team',
      name: 'Platform',
      description: '',
      color: '#123456',
      availability: 1,
      archived: false,
    },
  ];
  s.positions = [
    {
      ...newPosition('team', '2026-01-01'),
      id: 'person',
      name: 'Alex',
      status: 'current',
      annualSalary: 120000,
      employerPercent: 20,
      rampDays: 0,
    },
  ];
  s.projects = ['a', 'b'].map((id, index) => ({
    id,
    name: `Project ${id}`,
    description: '',
    startDate: '2027-01-04',
    deadline: '2027-02-26',
    priority: index + 1,
    archived: false,
  }));
  s.estimates = s.projects.map((p) => ({
    id: `estimate-${p.id}`,
    projectId: p.id,
    teamId: 'team',
    size: 'custom' as const,
    personWeeks: 1,
  }));
  return s;
}
function assign(
  s: ScenarioInputs,
  projectId: string,
  fraction: number,
  options: Partial<ResourceAllocation> = {},
) {
  const item = {
    id: `allocation-${(s.allocations ?? []).length}`,
    projectId,
    teamId: 'team',
    positionId: 'person',
    fraction,
    startDate: '2027-01-04',
    endDate: null,
    ...options,
  };
  s.allocations = [...(s.allocations ?? []), item];
  s.estimates.find((e) => e.projectId === projectId && e.teamId === item.teamId)!.allocationMode =
    'manual';
  return item;
}
const updateFor = (inputs: ScenarioInputs) => async (mutate: (next: ScenarioInputs) => void) => {
  const next = structuredClone(inputs);
  mutate(next);
  assertInputs(next);
  Object.assign(inputs, next);
};

describe('position resource scheduling', () => {
  it('retains legacy automatic priority scheduling and attributes work proportionally', () => {
    const s = fixture();
    const legacy = calculateForecast(s);
    expect(legacy.delivery.map((d) => d.completionDate)).toEqual(['2027-01-08', '2027-01-15']);
    s.positions.push({ ...s.positions[0]!, id: 'part-time', fte: 0.5 });
    const f = calculateForecast(s);
    for (const projectId of ['a', 'b']) {
      expect(
        f.resourceUsage.find((r) => r.projectId === projectId && r.positionId === 'person')!
          .personWeeks,
      ).toBeCloseTo(2 / 3, 7);
      expect(
        f.resourceUsage.find((r) => r.projectId === projectId && r.positionId === 'part-time')!
          .personWeeks,
      ).toBeCloseTo(1 / 3, 7);
    }
    expect(f.delivery.map((d) => d.completionDate)).toEqual(['2027-01-07', '2027-01-12']);
    s.allocations = [];
    s.estimates.forEach((e) => {
      e.allocationMode = 'automatic';
    });
    expect(calculateForecast(s)).toEqual(f);
  });

  it('splits one position between projects without double capacity or payroll changes', () => {
    const s = fixture();
    const original = calculateForecast(s);
    assign(s, 'a', 0.5);
    assign(s, 'b', 0.5);
    const before = JSON.stringify(s);
    const f = calculateForecast(s);
    expect(f.delivery.map((d) => d.completionDate)).toEqual(['2027-01-15', '2027-01-15']);
    expect(f.resourceUsage.map((r) => r.personWeeks)).toEqual([1, 1]);
    expect(f.monthlyCosts).toEqual(original.monthlyCosts);
    expect(f.costLines).toEqual(original.costLines);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('applies allocation shares after FTE, availability, ramp-up, and effective FTE changes', () => {
    const s = fixture();
    s.projects.splice(1);
    s.estimates.splice(1);
    s.estimates[0]!.personWeeks = 100;
    s.teams[0]!.availability = 0.5;
    Object.assign(s.positions[0]!, { fte: 0.5, startDate: '2027-01-04', rampDays: 10 });
    s.changes.push({ id: 'fte', positionId: 'person', effectiveDate: '2027-01-11', fte: 1 });
    assign(s, 'a', 0.5);
    const f = calculateForecast(s);
    for (const cap of f.resourceCapacity) {
      expect(f.resourceUsage.find((r) => r.month === cap.month)!.personWeeks).toBeCloseTo(
        cap.personWeeks * 0.5,
        7,
      );
    }
    // Jan 4–8: sum of ramps .1–.5 × .5 FTE × .5 availability / 5.
    // Jan 11–13: .8 + .9 + 1 at full FTE, then twelve full weekdays.
    expect(f.resourceCapacity[0]!.personWeeks).toBeCloseTo(0.075 + 0.27 + 1.2, 7);
  });

  it('honors assignment windows and inclusive employment end dates', () => {
    const s = fixture();
    s.positions[0]!.startDate = '2027-01-06';
    s.positions[0]!.endDate = '2027-01-13';
    assign(s, 'a', 1, { startDate: '2027-01-05', endDate: '2027-01-08' });
    assign(s, 'b', 1, { startDate: '2027-01-11', endDate: null });
    const f = calculateForecast(s);
    expect(f.resourceUsage.map((r) => r.personWeeks)).toEqual([0.6, 0.6]);
    expect(f.delivery.map((d) => d.remaining)).toEqual([0.4, 0.4]);
  });

  it('releases capacity to automatic projects before a manual project starts and after it completes', () => {
    const s = fixture();
    s.projects[0]!.startDate = '2027-01-11';
    s.estimates[0]!.personWeeks = 0.1;
    s.estimates[1]!.personWeeks = 2;
    assign(s, 'a', 1);
    const f = calculateForecast(s);
    expect(f.delivery.map((d) => d.completionDate)).toEqual(['2027-01-11', '2027-01-18']);
    expect(f.resourceUsage.map((r) => r.personWeeks).sort((a, b) => a - b)).toEqual([0.1, 2]);
  });

  it('reserves explicit shares before higher-priority automatic work', () => {
    const s = fixture();
    s.estimates[0]!.personWeeks = 3;
    assign(s, 'b', 0.5);
    const f = calculateForecast(s);
    expect(f.delivery.find((d) => d.projectId === 'b')!.completionDate).toBe('2027-01-15');
    expect(f.delivery.find((d) => d.projectId === 'a')!.completionDate).toBe('2027-01-29');
  });

  it('tracks transfers separately for each team on the same shared project', () => {
    const s = fixture();
    s.teams.push({ ...s.teams[0]!, id: 'product', name: 'Product' });
    s.projects.splice(1);
    s.estimates = [
      s.estimates[0]!,
      { ...s.estimates[0]!, id: 'product-effort', teamId: 'product' },
    ];
    s.changes.push({
      id: 'transfer',
      positionId: 'person',
      effectiveDate: '2027-01-11',
      teamId: 'product',
    });
    assign(s, 'a', 1);
    assign(s, 'a', 1, { teamId: 'product' });
    const f = calculateForecast(s);
    expect(f.delivery.map((d) => d.completionDate)).toEqual(['2027-01-08', '2027-01-15']);
    expect(f.resourceUsage.map((r) => [r.teamId, r.personWeeks])).toEqual([
      ['team', 1],
      ['product', 1],
    ]);
    expect(f.monthlyCosts[0]!.total).toBe(12000);
  });

  it('does not silently staff explicit assignments with unassigned hires or proposals', () => {
    const s = fixture();
    assign(s, 'a', 0.25);
    s.projects[0]!.deadline = '2027-01-08';
    s.positions.push({ ...s.positions[0]!, id: 'new-hire', status: 'planned' });
    let f = calculateForecast(s);
    expect(f.delivery.find((d) => d.projectId === 'a')!.completionDate).toBe('2027-01-29');
    expect(f.staffingGaps[0]).toMatchObject({ additionalFte: null, feasible: false });
    expect(f.staffingGaps[0]!.reason).toContain('explicitly assigned');
    s.positions[0]!.status = 'proposal';
    f = calculateForecast(s);
    expect(f.delivery.find((d) => d.projectId === 'a')!.remaining).toBe(1);
    expect(f.resourceUsage.every((r) => r.positionId === 'new-hire')).toBe(true);
  });

  it('returns staffing gaps for automatic work using capacity left after reservations', () => {
    const s = fixture();
    assign(s, 'a', 0.5);
    s.estimates[1]!.personWeeks = 2;
    s.projects[1]!.deadline = '2027-01-15';
    expect(calculateForecast(s).staffingGaps[0]).toMatchObject({
      additionalFte: 0.5,
      roundedHires: 1,
      feasible: true,
    });
  });

  it('keeps per-position and team totals consistent across months and mixed scheduling modes', () => {
    const s = fixture();
    s.estimates.forEach((e) => {
      e.personWeeks = 20;
    });
    s.positions.push({ ...s.positions[0]!, id: 'part-time', fte: 0.3 });
    assign(s, 'a', 0.6);
    const f = calculateForecast(s);
    for (const cap of f.resourceCapacity) {
      const used = f.resourceUsage
        .filter(
          (r) =>
            r.positionId === cap.positionId && r.teamId === cap.teamId && r.month === cap.month,
        )
        .reduce((n, r) => n + r.personWeeks, 0);
      expect(used).toBeLessThanOrEqual(cap.personWeeks + 1e-7);
    }
    for (const cap of f.capacity) {
      const used = f.resourceUsage
        .filter((r) => r.teamId === cap.teamId && r.month === cap.month)
        .reduce((n, r) => n + r.personWeeks, 0);
      expect(used).toBeCloseTo(cap.usedPersonWeeks, 4);
    }
  });
});

describe('allocation validation', () => {
  it('rejects cumulative overlapping reservations above 100%, without discarding an edit', async () => {
    const s = fixture();
    assign(s, 'a', 0.6);
    assign(s, 'b', 0.4);
    const form = allocationForm(s, updateFor(s), s.projects[1]!, s.teams[0]!, s.allocations![1]);
    await expect(form.save({ ...form.initial, percent: '50' })).rejects.toThrow(
      'Alex is reserved at 110% on 2027-01-04',
    );
    expect(s.allocations![1]!.fraction).toBe(0.4);
    assign(s, 'b', 0.01);
    expect(validateInputs(s).join(' ')).toContain('101%');
  });

  it('permits adjacent date windows but rejects an inclusive overlap', () => {
    const s = fixture();
    assign(s, 'a', 1, { endDate: '2027-01-08' });
    const b = assign(s, 'b', 1, { startDate: '2027-01-09' });
    expect(validateInputs(s)).toEqual([]);
    b.startDate = '2027-01-08';
    expect(validateInputs(s).join(' ')).toContain('200% on 2027-01-08');
  });

  it('ignores inactive automatic or archived reservations and checks them on reactivation', () => {
    const s = fixture();
    assign(s, 'a', 1);
    assign(s, 'b', 1);
    s.estimates[1]!.allocationMode = 'automatic';
    expect(validateInputs(s)).toEqual([]);
    s.estimates[1]!.allocationMode = 'manual';
    s.projects[1]!.archived = true;
    expect(validateInputs(s)).toEqual([]);
    expect(calculateForecast(s).resourceUsage.every((r) => r.projectId === 'a')).toBe(true);
    s.projects[1]!.archived = false;
    expect(validateInputs(s).join(' ')).toContain('200%');
  });

  it('respects employment and project start boundaries when checking overlap', () => {
    const s = fixture();
    s.positions[0]!.startDate = '2027-01-11';
    assign(s, 'a', 1, { endDate: '2027-01-08' });
    assign(s, 'b', 1);
    expect(validateInputs(s)).toEqual([]);
    s.allocations![0]!.endDate = null;
    s.projects[1]!.startDate = '2027-01-18';
    expect(validateInputs(s).join(' ')).toContain('200% on 2027-01-18');
  });

  it('rejects invalid fractions, references, dates, and assignments without team estimates', () => {
    const s = fixture();
    assign(s, 'a', 1);
    const invalid: Partial<ResourceAllocation>[] = [
      { fraction: 0 },
      { fraction: 1.01 },
      { fraction: NaN },
      { positionId: 'missing' },
      { projectId: 'missing' },
      { teamId: 'missing' },
      { endDate: '2027-01-01' },
      { startDate: '2027-02-30' },
    ];
    for (const values of invalid) {
      const copy = structuredClone(s);
      Object.assign(copy.allocations![0]!, values);
      expect(validateInputs(copy).length).toBeGreaterThan(0);
    }
    s.estimates.splice(0, 1);
    expect(validateInputs(s).join(' ')).toContain('team effort estimate');
  });
});

describe('resource editing, breakdown, and persistence', () => {
  it('creates assignments and preserves other team effort and allocations when editing', async () => {
    const s = fixture();
    s.teams.push({ ...s.teams[0]!, id: 'product', name: 'Product' });
    s.positions.push({ ...s.positions[0]!, id: 'product-person', teamId: 'product' });
    s.estimates.push({
      ...s.estimates[0]!,
      id: 'product-effort',
      teamId: 'product',
      personWeeks: 8,
    });
    assign(s, 'a', 0.8, { teamId: 'product', positionId: 'product-person' });
    const create = allocationForm(
      s,
      updateFor(s),
      s.projects[0]!,
      s.teams[0]!,
      undefined,
      'person',
    );
    await create.save({ ...create.initial, percent: '40' });
    expect(s.estimates[0]!.allocationMode).toBe('manual');
    expect(s.allocations![1]!.fraction).toBe(0.4);
    const before = structuredClone(s.allocations);
    const project = projectForm(s, updateFor(s), s.projects[0]!);
    await project.save({ ...project.initial, name: 'Renamed' });
    expect(s.allocations).toEqual(before);
    expect(
      s.estimates.filter((e) => e.projectId === 'a').every((e) => e.allocationMode === 'manual'),
    ).toBe(true);
    await teamEstimateForm(s, updateFor(s), s.projects[0]!, s.teams[0]!).save({
      size: 'custom',
      personWeeks: '3',
    });
    expect(s.estimates.find((e) => e.id === 'estimate-a')).toMatchObject({
      personWeeks: 3,
      allocationMode: 'manual',
    });
    await teamEstimateForm(s, updateFor(s), s.projects[0]!, s.teams[0]!).save({ size: 'none' });
    expect(s.allocations).toEqual([before![0]]);
    const removeProduct = projectForm(s, updateFor(s), s.projects[0]!);
    await removeProduct.save({ ...removeProduct.initial, size_product: 'none' });
    expect(s.allocations).toEqual([]);
  });

  it('reports this project, other projects, unused capacity, and known full position cost', () => {
    const s = fixture();
    assign(s, 'a', 0.5);
    const f = calculateForecast(s);
    const rows = resourceBreakdown(s, f, 'a', 'team', '2027-01');
    expect(rows[0]).toMatchObject({
      available: 4.2,
      projectWork: 1,
      otherWork: 1,
      costUsd: 12000,
      costComplete: true,
    });
    expect(rows[0]!.unallocated).toBeCloseTo(2.2);
    expect(rows[0]!.otherProjects[0]!.projectId).toBe('b');
    const exported = resourceExportRows(s, f);
    expect(exported.assignments[0]).toMatchObject({
      Project: 'Project a',
      Team: 'Platform',
      Position: 'Alex',
      'Share of project capacity': 0.5,
      Mode: 'manual',
    });
    expect(exported.contributions.reduce((n, r) => n + r['Scheduled person-weeks'], 0)).toBe(2);
    s.positions[0]!.annualSalary = null;
    expect(
      resourceBreakdown(s, calculateForecast(s), 'a', 'team', '2027-01')[0]!.costComplete,
    ).toBe(false);
  });

  it('saves and reloads allocations independently in scenarios and immutable snapshots', async () => {
    const data = new Map<string, string>();
    const repo = new LocalRepository({
      getItem: async (key) => data.get(key) ?? null,
      setItem: async (key, value) => {
        data.set(key, value);
      },
    });
    const workspace = (await repo.list()).workspaces[0]!;
    const s = fixture();
    assign(s, 'a', 0.5);
    const baseline = await repo.create(workspace.id, 'Allocation baseline', s);
    const copy = await repo.clone(baseline, 'Alternate assignments', false);
    const snapshot = await repo.clone(baseline, 'Review', true);
    copy.inputs.allocations![0]!.fraction = 0.75;
    await repo.save(copy, copy.inputs);
    const reloaded = (await repo.list()).scenarios;
    expect(reloaded.find((x) => x.id === baseline.id)!.inputs.allocations![0]!.fraction).toBe(0.5);
    expect(reloaded.find((x) => x.id === copy.id)!.inputs.allocations![0]!.fraction).toBe(0.75);
    expect(reloaded.find((x) => x.id === snapshot.id)!.inputs.allocations![0]!.fraction).toBe(0.5);
    await expect(repo.save(snapshot, copy.inputs)).rejects.toThrow('read-only');
  });

  it('exports assignment inputs and the same computed contributions in a readable XLSX workbook', async () => {
    const s = fixture();
    assign(s, 'a', 0.5);
    const forecast = calculateForecast(s);
    const workbook = new ExcelJS.Workbook();
    const bytes = await buildForecastWorkbook(
      {
        id: 'scenario',
        workspaceId: 'workspace',
        name: 'Resource plan',
        kind: 'plan',
        revision: 1,
        createdAt: '2027-01-01T00:00:00Z',
        updatedAt: '2027-01-01T00:00:00Z',
        inputs: s,
      },
      forecast,
    );
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    expect(workbook.getWorksheet('Resource assignments')!.getRow(2).values).toEqual([
      undefined,
      'Project a',
      'Platform',
      'Alex',
      'person',
      0.5,
      '2027-01-04',
      'No fixed end',
      'manual',
      'No',
    ]);
    const contributions = workbook.getWorksheet('Resource contributions')!;
    expect(contributions.rowCount).toBe(forecast.resourceUsage.length + 1);
    expect(contributions.getCell('F2').value).toBe(forecast.resourceUsage[0]!.personWeeks);
    expect(workbook.getWorksheet('Position capacity')!.getCell('E2').value).toBe(4.2);
    expect(workbook.getWorksheet('Monthly forecast')!.getCell('D2').value).toBe(12000);
  });
});
