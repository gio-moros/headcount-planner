import { describe, it, expect } from 'vitest';
import Excel from 'exceljs';
import { sampleInputs } from '../src/domain/sample';
import {
  projectThemes,
  filterPortfolioProjects,
  projectClassification,
} from '../src/domain/projectClassification';
import { strategyRollups } from '../src/domain/strategyRollups';
import { projectEconomics } from '../src/domain/planning';
import { calculateForecast } from '../src/domain/forecast';
import { assertInputs, validateInputs } from '../src/domain/validation';
import { projectForm } from '../src/ui/forms';
import { buildRoadmap, roadmapExportRows } from '../src/domain/roadmap';
import { projectPlanRows, buildForecastWorkbook } from '../src/domain/transfers';
import { LocalRepository } from '../src/data/repository';
import type { ScenarioInputs } from '../src/domain/types';
const legacy = () => {
  const s = sampleInputs('2027-01-01');
  delete s.businessUnits;
  delete s.projectThemes;
  s.projects.forEach((p) => {
    delete p.businessUnitId;
    delete p.themeId;
  });
  return s;
};
describe('business units and project themes', () => {
  it('offers starter themes for old plans without silently assigning or modifying projects', () => {
    const s = legacy();
    const before = JSON.stringify(s);
    expect(validateInputs(s)).toEqual([]);
    expect(projectThemes(s).map((t) => t.name)).toEqual(
      expect.arrayContaining(['Protect revenue', 'Revenue generator', 'Growth']),
    );
    expect(projectClassification(s, s.projects[0]!)).toEqual({
      businessUnit: 'Unassigned',
      theme: 'Unassigned',
    });
    expect(JSON.stringify(s)).toBe(before);
    s.projectThemes = [];
    expect(projectThemes(s)).toEqual([]);
  });
  it('saves business unit and primary theme from the project editor without changing effort or staffing', async () => {
    let s = legacy();
    s.businessUnits = [{ id: 'bu', name: 'Payments', owner: 'Sam' }];
    const before = calculateForecast(s);
    const originalEstimates = structuredClone(s.estimates);
    const update = async (fn: (d: ScenarioInputs) => void) => {
      const next = structuredClone(s);
      fn(next);
      assertInputs(next);
      s = next;
    };
    const form = projectForm(s, update, s.projects[0]);
    expect(
      form.fields
        .find((f) => f.key === 'themeId')
        ?.options?.some((o) => o.label === 'Protect revenue'),
    ).toBe(true);
    await form.save({ ...form.initial, businessUnitId: 'bu', themeId: 'theme-protect-revenue' });
    expect(s.projects[0]).toMatchObject({ businessUnitId: 'bu', themeId: 'theme-protect-revenue' });
    expect(s.projectThemes?.length).toBeGreaterThan(0);
    expect([...s.estimates].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [...originalEstimates].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(calculateForecast(s)).toEqual(before);
    const clear = projectForm(s, update, s.projects[0]);
    await clear.save({ ...clear.initial, businessUnitId: '', themeId: '' });
    expect(s.projects[0]).toMatchObject({ businessUnitId: null, themeId: null });
  });
  it('validates duplicate names, unknown classification IDs and saved-view references', () => {
    const s = legacy();
    s.projects[0]!.businessUnitId = 'missing';
    s.projects[1]!.themeId = 'missing';
    expect(validateInputs(s).join(' ')).toContain('unknown business unit');
    expect(validateInputs(s).join(' ')).toContain('unknown project theme');
    delete s.projects[0]!.businessUnitId;
    delete s.projects[1]!.themeId;
    s.businessUnits = [
      { id: 'a', name: 'Payments', owner: '' },
      { id: 'b', name: ' payments ', owner: '' },
    ];
    expect(validateInputs(s).join(' ')).toContain('Business unit names must be unique');
    s.businessUnits = [];
    s.portfolioViews = [
      {
        id: 'v',
        name: 'View',
        departmentId: null,
        initiativeId: null,
        businessUnitId: 'a',
        themeId: 'bad',
      },
    ];
    expect(validateInputs(s).join(' ')).toContain('Saved view references an unknown business unit');
    s.portfolioViews[0]!.businessUnitId = '';
    s.portfolioViews[0]!.themeId = '';
    expect(validateInputs(s)).toEqual([]);
  });
  it('combines filters and includes unassigned and shared-team projects only once', () => {
    const s = sampleInputs('2027-01-01');
    const project = s.projects[1]!;
    const filtered = filterPortfolioProjects(s, {
      businessUnitId: project.businessUnitId,
      themeId: project.themeId,
      initiativeId: project.initiativeId,
      departmentId: s.teams[0]!.departmentId,
    });
    expect(filtered.map((p) => p.id)).toEqual([project.id]);
    expect(filterPortfolioProjects(s, { themeId: '' })).toEqual([]);
    s.projects[2]!.themeId = null;
    expect(filterPortfolioProjects(s, { themeId: '' }).map((p) => p.id)).toEqual([
      s.projects[2]!.id,
    ]);
    expect(filterPortfolioProjects(s, { businessUnitId: null, themeId: null })).toHaveLength(3);
  });
  it('reconciles cost rollups without duplicate shared-project costs or missing-budget assumptions', () => {
    const s = sampleInputs('2027-01-01');
    s.projects[2]!.themeId = null;
    s.projects[2]!.budgetUSD = null;
    const f = calculateForecast(s);
    const expected = projectEconomics(s, f).reduce((n, r) => n + r.cost, 0);
    for (const dimension of ['businessUnit', 'theme'] as const) {
      const rows = strategyRollups(s, f, dimension);
      expect(rows.reduce((n, r) => n + r.projectCount, 0)).toBe(3);
      expect(rows.reduce((n, r) => n + r.cost, 0)).toBeCloseTo(expected, 2);
      expect(rows.reduce((n, r) => n + r.unbudgeted, 0)).toBe(1);
    }
    const filtered = [s.projects[1]!];
    expect(strategyRollups(s, f, 'theme', filtered).reduce((n, r) => n + r.projectCount, 0)).toBe(
      1,
    );
    s.projects[2]!.archived = true;
    const unassigned = strategyRollups(s, calculateForecast(s), 'theme').find((r) => r.id === '')!;
    expect(unassigned.archivedCount).toBe(1);
    expect(unassigned.effort).toBe(0);
  });
  it('filters/searches the roadmap by classification while preserving team-specific effort', () => {
    const s = sampleInputs('2027-01-01');
    const f = calculateForecast(s);
    const p = s.projects[1]!;
    const roadmap = buildRoadmap(s, f, {
      businessUnitId: p.businessUnitId,
      themeId: p.themeId,
      groupBy: 'team',
    });
    expect(roadmap.projects.map((r) => r.project.id)).toEqual([p.id]);
    expect(roadmap.groups).toHaveLength(2);
    expect(roadmap.groups.flatMap((g) => g.rows).reduce((n, r) => n + r.effort, 0)).toBe(72);
    expect(
      buildRoadmap(s, f, { query: 'Revenue generator' }).projects.map((r) => r.project.id),
    ).toEqual([p.id]);
    expect(
      roadmapExportRows(roadmap.groups).every((r) => r['Primary theme'] === 'Revenue generator'),
    ).toBe(true);
  });
  it('preserves classification and saved filters across copies without linking future edits', async () => {
    const store = new Map<string, string>();
    const repo = new LocalRepository({
      getItem: async (k) => store.get(k) ?? null,
      setItem: async (k, v) => {
        store.set(k, v);
      },
    });
    let source = (await repo.list()).scenarios[0]!;
    const next = structuredClone(source.inputs);
    next.portfolioViews = [
      {
        id: 'v',
        name: 'Revenue',
        departmentId: null,
        initiativeId: null,
        businessUnitId: next.projects[0]!.businessUnitId,
        themeId: 'theme-protect-revenue',
      },
    ];
    source = await repo.save(source, next);
    const copy = await repo.clone(source, 'Copy', false);
    const edited = structuredClone(copy.inputs);
    edited.projectThemes!.find((t) => t.id === 'theme-protect-revenue')!.name = 'Retention';
    await repo.save(copy, edited);
    const stored = (await repo.list()).scenarios.find((s) => s.id === source.id)!;
    expect(projectThemes(stored.inputs).find((t) => t.id === 'theme-protect-revenue')!.name).toBe(
      'Protect revenue',
    );
    expect(copy.inputs.portfolioViews).toEqual(next.portfolioViews);
  });
  it('exports named classifications, directories and additive investment sheets', async () => {
    const s = sampleInputs('2027-01-01');
    const f = calculateForecast(s);
    const rows = projectPlanRows(s, f).projects;
    expect(rows[0]!['Primary theme']).toBe('Protect revenue');
    expect(rows[0]!['Business unit']).toBe('Core business');
    const bytes = await buildForecastWorkbook(
      {
        id: 's',
        workspaceId: 'w',
        name: 'Plan',
        kind: 'plan',
        revision: 1,
        createdAt: '2027-01-01',
        updatedAt: '2027-01-01',
        inputs: s,
      },
      f,
    );
    const book = new Excel.Workbook();
    await book.xlsx.load(bytes as any);
    expect(book.getWorksheet('Business units')!.rowCount).toBe(3);
    expect(book.getWorksheet('Project themes')!.rowCount).toBe(projectThemes(s).length + 1);
    expect(book.getWorksheet('Investment by theme')!.rowCount).toBe(projectThemes(s).length + 2);
  });
});
