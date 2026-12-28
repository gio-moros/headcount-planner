import { describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import ExcelJS from 'exceljs';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';
import { findTeams, sortedTeams, summarizeTeamSpend, teamLabel } from '../src/domain/teams';
import { assertInputs, validateInputs } from '../src/domain/validation';
import { buildForecastWorkbook, previewImport } from '../src/domain/transfers';
import { teamForm } from '../src/ui/forms';
import { filterSelectOptions } from '../src/ui/selectOptions';
import type { ScenarioInputs } from '../src/domain/types';

function fixture() {
  const s = emptyInputs('2027-01-01');
  s.assumptions.horizonMonths = 1;
  s.teams = Array.from({ length: 36 }, (_, i) => ({
    id: `team-${i + 1}`,
    name: `Engineering ${i + 1}`,
    code: `ENG${i + 1}`,
    description: i === 34 ? 'Payments and billing' : 'Product delivery',
    color: '#347968',
    availability: 0.7,
    archived: i === 35,
  }));
  s.positions = s.teams.map((t) => ({
    ...newPosition(t.id, '2026-01-01'),
    annualSalary: 120000,
    rampDays: 0,
  }));
  return s;
}
const updateFor = (s: ScenarioInputs) => async (mutate: (next: ScenarioInputs) => void) => {
  const next = structuredClone(s);
  mutate(next);
  assertInputs(next);
  Object.assign(s, next);
};

describe('large team directories', () => {
  it('supports 36 teams with the same color without merging capacity or financial totals', () => {
    const s = fixture();
    expect(validateInputs(s)).toEqual([]);
    const f = calculateForecast(s);
    expect(f.capacity).toHaveLength(36);
    expect(f.capacity.every((c) => c.headcount === 1 && c.personWeeks === 2.94)).toBe(true);
    expect(f.monthlyCosts[0]).toMatchObject({ total: 360000, headcount: 36, fte: 36 });
    expect(new Set(f.capacity.map((c) => c.teamId)).size).toBe(36);
  });

  it('searches names, codes, and descriptions while respecting archived visibility and natural sorting', () => {
    const s = fixture();
    const before = JSON.stringify(s.teams);
    expect(findTeams(s.teams, '')).toHaveLength(35);
    expect(findTeams(s.teams, '', true)).toHaveLength(36);
    expect(findTeams(s.teams, ' eng35 billing ').map((t) => t.id)).toEqual(['team-35']);
    expect(findTeams(s.teams, 'engineering 36')).toEqual([]);
    expect(findTeams(s.teams, 'ENG36', true).map((t) => t.id)).toEqual(['team-36']);
    expect(
      sortedTeams([...s.teams].reverse())
        .slice(0, 3)
        .map((t) => t.name),
    ).toEqual(['Engineering 1', 'Engineering 2', 'Engineering 3']);
    expect(JSON.stringify(s.teams)).toBe(before);
  });

  it('allows optional codes but rejects duplicate codes, including on archived teams', () => {
    const s = fixture();
    delete s.teams[0]!.code;
    delete s.teams[1]!.code;
    expect(teamLabel(s.teams[0]!)).toBe('Engineering 1');
    expect(teamLabel(s.teams[2]!)).toBe('ENG3 · Engineering 3');
    expect(validateInputs(s)).toEqual([]);
    s.teams[35]!.code = s.teams[2]!.code;
    expect(validateInputs(s).join(' ')).toContain('Team codes must be unique');
  });

  it('preserves custom accents on edits and normalizes codes without changing existing team relationships', async () => {
    const s = fixture();
    s.teams[0]!.color = '#123abc';
    const positions = structuredClone(s.positions);
    const form = teamForm(s, updateFor(s), s.teams[0]);
    expect(form.initial.accent).toBe('custom');
    await form.save({ ...form.initial, code: ' plat ', name: 'Platform' });
    expect(s.teams[0]).toMatchObject({
      id: 'team-1',
      code: 'PLAT',
      name: 'Platform',
      color: '#123abc',
    });
    expect(s.positions).toEqual(positions);
    const edit = teamForm(s, updateFor(s), s.teams[0]);
    await expect(edit.save({ ...edit.initial, code: 'eng2' })).rejects.toThrow('unique');
    expect(s.teams[0]!.code).toBe('PLAT');
    await expect(edit.save({ ...edit.initial, color: '#bad' })).rejects.toThrow();
    await edit.save({ ...edit.initial, accent: '#6E7E71' });
    expect(s.teams[0]!.color).toBe('#6E7E71');
  });

  it('creates teams with a neutral accent and no required code', async () => {
    const s = fixture();
    const create = teamForm(s, updateFor(s));
    await create.save({ ...create.initial, name: 'Another team' });
    expect(s.teams.at(-1)).toMatchObject({
      name: 'Another team',
      code: '',
      color: '#6E7E71',
      availability: 0.7,
    });
  });

  it('keeps a selected team available when narrowing a long selector or finding no matches', () => {
    const options = fixture().teams.map((t) => ({ label: teamLabel(t), value: t.id }));
    const result = filterSelectOptions(options, 'eng35', 'team-2');
    expect(result.matches).toBe(1);
    expect(result.options.map((o) => o.value)).toEqual(['team-2', 'team-35']);
    const noMatch = filterSelectOptions(options, 'missing', 'team-2');
    expect(noMatch.matches).toBe(0);
    expect(noMatch.options.map((o) => o.value)).toEqual(['team-2']);
    expect(filterSelectOptions(options, '', 'team-2').options).toEqual(options);
    expect(filterSelectOptions(options, 'eng35', 'team-35').options).toHaveLength(1);
  });
});

describe('large team budget and import/export', () => {
  it('aggregates the remainder exactly once and preserves all 36 named team amounts', () => {
    const items = fixture().teams.map((t, i) => ({
      id: t.id,
      name: teamLabel(t),
      value: 100.01 + i,
    }));
    const before = JSON.stringify(items);
    const result = summarizeTeamSpend(items);
    expect(result.leading).toHaveLength(5);
    expect(result.remainingCount).toBe(31);
    expect(result.ordered).toHaveLength(36);
    expect(result.leading[0]!.id).toBe('team-36');
    const visibleTotal = result.leading.reduce(
      (sum, t) => sum.add(t.value),
      new Decimal(result.remainingTotal),
    );
    expect(visibleTotal.toNumber()).toBe(result.total);
    expect(result.total).toBe(
      items.reduce((sum, t) => sum.add(t.value), new Decimal(0)).toNumber(),
    );
    expect(JSON.stringify(items)).toBe(before);
    expect(summarizeTeamSpend([{ id: 'empty', name: 'No costs', value: 0 }])).toMatchObject({
      ordered: [],
      remainingTotal: 0,
      total: 0,
    });
  });

  it('imports by team code and rejects ambiguous names/codes without guessing', () => {
    const s = fixture();
    const imported = previewImport(
      'team,role,currency,startDate\neng35,Engineer,USD,2027-01-01',
      'positions',
      s,
    );
    expect(imported.errors).toEqual([]);
    expect(imported.next!.positions.at(-1)!.teamId).toBe('team-35');
    s.teams[0]!.name = 'ENG35';
    expect(
      previewImport('team,role,currency,startDate\nENG35,Engineer,USD,2027-01-01', 'positions', s)
        .errors[0],
    ).toContain('ambiguous');
  });

  it('exports team codes alongside stable IDs and names without changing financial totals', async () => {
    const s = fixture();
    const f = calculateForecast(s);
    const bytes = await buildForecastWorkbook(
      {
        id: 's',
        workspaceId: 'w',
        name: '36 teams',
        kind: 'plan',
        revision: 1,
        createdAt: '',
        updatedAt: '',
        inputs: s,
      },
      f,
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    const sheet = workbook.getWorksheet('Teams')!;
    expect(sheet.rowCount).toBe(37);
    expect(sheet.getCell('A36').value).toBe('team-35');
    expect(sheet.getCell('C36').value).toBe('ENG35');
    expect(workbook.getWorksheet('Monthly forecast')!.getCell('D2').value).toBe(360000);
  });
});

it('keeps entirely unpriced teams visible without charging them or showing known zero rows', () => {
  const items = [
    { id: 'full', name: 'Full', value: 5.52 },
    { id: 'some', name: 'Some', value: 2.1, incomplete: true },
    { id: 'missing', name: 'Missing', value: 0, incomplete: true },
    { id: 'empty', name: 'Empty', value: 0 },
  ];
  expect(summarizeTeamSpend(items, 1)).toEqual({
    ordered: items.slice(0, 3),
    leading: items.slice(0, 1),
    remainingCount: 2,
    remainingTotal: 2.1,
    total: 7.62,
  });
});
