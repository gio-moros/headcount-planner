import { describe, expect, it } from 'vitest';
import { calculateForecast } from '../src/domain/forecast';
import { roadmapFixture as fixture } from './support/roadmapFixture';
import {
  buildProjectionMonths,
  buildRoadmap,
  clipTimelineSpan,
  roadmapExportRows,
  roadmapWindow,
  timelineBuckets,
  timelinePoint,
} from '../src/domain/roadmap';

describe('portfolio roadmap', () => {
  it('keeps every active project including unsized and out-of-horizon work, with honest completion states', () => {
    const s = fixture();
    const f = calculateForecast(s);
    const roadmap = buildRoadmap(s, f);
    expect(roadmap.projects.map((r) => [r.project.id, r.status, r.forecastDate])).toEqual([
      ['Alpha', 'at_risk', '2027-01-29'],
      ['Beta', 'on_track', '2027-01-29'],
      ['Future', 'beyond_horizon', null],
      ['Idea', 'needs_sizing', null],
    ]);
    expect(roadmap.groups[0]!.rows).toHaveLength(4);
    expect(roadmapWindow(s, '', 1).months).toEqual(['2027-01']);
    // Viewport selection must not remove the future project or fabricate its finish date.
    expect(roadmap.projects.find((r) => r.project.id === 'Future')).toMatchObject({
      forecastDate: null,
      remaining: 2,
    });
  });

  it('groups shared projects by team using separate effort, team completion, and team milestone checkpoints', () => {
    const s = fixture();
    const r = buildRoadmap(s, calculateForecast(s), { groupBy: 'team' });
    const primary = r.groups.find((g) => g.id === 'platform')!.rows[0]!;
    const support = r.groups.find((g) => g.id === 'support')!.rows[0]!;
    expect(primary).toMatchObject({ effort: 2, forecastDate: '2027-01-15', status: 'on_track' });
    expect(support).toMatchObject({ effort: 4, forecastDate: '2027-01-29', status: 'at_risk' });
    expect(primary.markers.map((m) => [m.milestone.id, m.forecastDate])).toEqual([
      ['half', '2027-01-08'],
    ]);
    expect(support.markers.map((m) => [m.milestone.id, m.forecastDate])).toEqual([
      ['half', '2027-01-15'],
      ['api', '2027-01-29'],
    ]);
    expect(r.projects).toHaveLength(4);
    expect(r.groups.flatMap((g) => g.rows)).toHaveLength(5);
    expect(r.groups.find((g) => g.id === 'unsized')!.rows[0]!.project.id).toBe('Idea');
  });

  it('filters supporting teams, owners, codes, milestones, and whole-project outlook', () => {
    const s = fixture();
    const f = calculateForecast(s);
    for (const options of [
      { teamId: 'support' },
      { query: 'Alex' },
      { query: 'CORE Alpha' },
      { query: 'API ready' },
      { status: 'at_risk' as const },
    ]) {
      expect(buildRoadmap(s, f, options).projects.map((r) => r.project.id)).toEqual(['Alpha']);
    }
    const riskyTeams = buildRoadmap(s, f, { status: 'at_risk', groupBy: 'team' });
    expect(riskyTeams.groups).toHaveLength(2);
    expect(riskyTeams.groups[0]!.rows[0]!.status).toBe('on_track');
    expect(buildRoadmap(s, f, { query: 'no match' }).projects).toEqual([]);
  });

  it('retains archived rows only on request, without inventing forecast completion or remaining calculations', () => {
    const s = fixture();
    const f = calculateForecast(s);
    const r = buildRoadmap(s, f, { includeArchived: true, status: 'archived' });
    expect(r.projects).toHaveLength(1);
    expect(r.projects[0]).toMatchObject({ status: 'archived', forecastDate: null, effort: 2 });
    expect(roadmapExportRows(r.groups)[0]!['Unfinished at horizon person-weeks']).toBe('');
  });

  it('surfaces blockers but treats completed milestones as history rather than open risk', () => {
    const s = fixture();
    s.milestones!.push({
      ...s.milestones![0]!,
      id: 'beta-blocker',
      projectId: 'Beta',
      name: 'Approval',
      teamId: 'platform',
      targetDate: '2027-02-26',
      status: 'blocked',
    });
    expect(
      buildRoadmap(s, calculateForecast(s)).projects.find((r) => r.project.id === 'Beta')!.status,
    ).toBe('at_risk');
    Object.assign(s.milestones![2]!, { status: 'complete', completedDate: '2027-03-01' });
    const beta = buildRoadmap(s, calculateForecast(s)).projects.find(
      (r) => r.project.id === 'Beta',
    )!;
    expect(beta.status).toBe('on_track');
    expect(beta.markers[0]).toMatchObject({
      state: 'complete',
      forecastDate: '2027-03-01',
      onTime: false,
    });
  });

  it('exports the exact team/project data without mutating plans or forecasts', () => {
    const s = fixture();
    const f = calculateForecast(s);
    const before = JSON.stringify({ s, f });
    const grouped = buildRoadmap(s, f, { groupBy: 'team' });
    const rows = roadmapExportRows(grouped.groups).filter((r) => r.Project === 'Alpha');
    expect(
      rows.map((r) => [r.Team, r['Remaining estimate person-weeks'], r['Forecast completion']]),
    ).toEqual([
      ['CORE · Platform', 2, '2027-01-15'],
      ['SUP · Support', 4, '2027-01-29'],
    ]);
    buildProjectionMonths(
      s,
      f,
      grouped.projects.map((r) => r.project),
    );
    expect(JSON.stringify({ s, f })).toBe(before);
  });
});

describe('projection totals and scopes', () => {
  it('matches the financial forecast including shared expenses and cumulative values', () => {
    const s = fixture();
    const f = calculateForecast(s);
    const rows = buildProjectionMonths(s, f, s.projects);
    expect(rows.map((r) => r.cost)).toEqual(f.monthlyCosts.map((m) => m.total));
    expect(rows.map((r) => r.cumulative)).toEqual(f.monthlyCosts.map((m) => m.cumulative));
    expect(rows.map((r) => r.headcount)).toEqual([2, 2, 2]);
    expect(rows[0]).toMatchObject({ cost: 21000, cumulative: 21000, complete: true });
    expect(rows[2]!.cumulative).toBe(63000);
  });

  it('isolates a selected team and preserves cumulative costs before the visible window', () => {
    const s = fixture();
    const f = calculateForecast(s);
    const rows = buildProjectionMonths(s, f, s.projects, 'platform');
    expect(rows.map((r) => r.cost)).toEqual([10000, 10000, 10000]);
    expect(rows.map((r) => r.headcount)).toEqual([1, 1, 1]);
    const window = roadmapWindow(s, '2027-02', 1);
    const visible = rows.filter((r) => window.months.includes(r.month));
    expect(visible[0]!.cumulative).toBe(20000);
    expect(visible[0]!.available).toBe(
      f.capacity.find((c) => c.month === '2027-02' && c.teamId === 'platform')!.personWeeks,
    );
  });

  it('counts unique whole-project completions, waiting for every team and excluding archived/unknown finishes', () => {
    const s = fixture();
    const f = calculateForecast(s);
    const projects = [s.projects[0]!, s.projects[0]!, ...s.projects.slice(1)];
    const rows = buildProjectionMonths(s, f, projects);
    expect(rows.map((r) => r.targetCompletions)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.forecastCompletions)).toEqual([2, 2, 2]);
    s.estimates[1]!.personWeeks = 8;
    const delayed = buildProjectionMonths(s, calculateForecast(s), s.projects, 'platform');
    expect(delayed.map((r) => r.forecastCompletions)).toEqual([1, 2, 2]);
  });

  it('project search and empty delivery scopes do not filter payroll or shared team commitments', () => {
    const s = fixture();
    const f = calculateForecast(s);
    const full = buildProjectionMonths(s, f, s.projects);
    const empty = buildProjectionMonths(s, f, []);
    expect(empty.map((r) => [r.cost, r.headcount, r.available, r.scheduled])).toEqual(
      full.map((r) => [r.cost, r.headcount, r.available, r.scheduled]),
    );
    expect(empty.every((r) => r.forecastCompletions === 0 && r.targetCompletions === 0)).toBe(true);
  });

  it('keeps missing FX and compensation incomplete within the affected scope', () => {
    const s = fixture();
    s.positions[1]!.currency = 'CAD';
    s.assumptions.fx['2027-01'] = { CAD: 0.75 };
    let f = calculateForecast(s);
    expect(buildProjectionMonths(s, f, s.projects).map((r) => r.complete)).toEqual([
      true,
      false,
      false,
    ]);
    expect(buildProjectionMonths(s, f, s.projects, 'platform').every((r) => r.complete)).toBe(true);
    s.positions[0]!.annualSalary = null;
    f = calculateForecast(s);
    expect(buildProjectionMonths(s, f, s.projects, 'platform').every((r) => !r.complete)).toBe(
      true,
    );
  });

  it('carries missing prices through later projections only for scopes containing the charge', () => {
    const s = fixture();
    Object.assign(s.expenses[0]!, { currency: 'CAD', teamId: 'platform', cadence: 'once' });
    const f = calculateForecast(s);
    for (const team of [undefined, 'platform', 'support']) {
      const [january, february, march] = buildProjectionMonths(s, f, s.projects, team);
      const priced = team === 'support';
      expect(january!.complete).toBe(priced);
      expect(february).toMatchObject({ complete: true, cumulativeComplete: priced });
      expect(march).toMatchObject({
        complete: true,
        cumulativeComplete: priced,
        cumulative: team ? 30000 : 60000,
      });
    }
    s.assumptions.fx['2027-01'] = { CAD: 0.75 };
    const corrected = buildProjectionMonths(s, calculateForecast(s), s.projects);
    expect(corrected.every((r) => r.complete && r.cumulativeComplete)).toBe(true);
    expect(corrected.at(-1)!.cumulative).toBe(60750);
  });

  it('reflects planned hires, part-time FTE, and proposal exclusions without adding hypothetical staffing gaps', () => {
    const s = fixture();
    s.positions[0]!.fte = 0.5;
    s.positions.push({
      ...s.positions[1]!,
      id: 'hire',
      teamId: 'platform',
      status: 'planned',
      startDate: '2027-02-01',
    });
    s.positions.push({
      ...s.positions[1]!,
      id: 'proposal',
      teamId: 'platform',
      status: 'proposal',
      annualSalary: 999999,
    });
    const rows = buildProjectionMonths(s, calculateForecast(s), s.projects, 'platform');
    expect(rows.map((r) => [r.headcount, r.fte, r.cost])).toEqual([
      [1, 0.5, 5000],
      [2, 1.5, 15000],
      [2, 1.5, 15000],
    ]);
  });

  it('distinguishes idle capacity from no available capacity', () => {
    const s = fixture();
    s.teams.push({ ...s.teams[0]!, id: 'empty', name: 'Empty', code: 'EMPTY' });
    const f = calculateForecast(s);
    const empty = buildProjectionMonths(s, f, s.projects, 'empty');
    expect(empty.every((r) => r.available === 0 && r.utilization === null)).toBe(true);
    const idle = buildProjectionMonths(s, f, s.projects, 'support')[2]!;
    expect(idle.available).toBeGreaterThan(0);
    expect(idle.scheduled).toBe(0);
    expect(idle.utilization).toBe(0);
    expect(idle.unscheduled).toBe(idle.available);
  });
});

describe('roadmap date geometry', () => {
  it('clips month windows to the configured horizon without changing scenario inputs', () => {
    const s = fixture();
    expect(roadmapWindow(s, '2027-02', 12)).toEqual({
      months: ['2027-02', '2027-03'],
      start: '2027-02-01',
      end: '2027-04-01',
    });
    expect(roadmapWindow(s, 'missing', 'all').months).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(roadmapWindow(s, '2027-03', 'all').months).toEqual(['2027-03']);
    expect(roadmapWindow(s, '', 0).months).toEqual(['2027-01']);
    expect(s.assumptions.horizonMonths).toBe(3);
  });

  it('clips inclusive task spans and explicitly rejects spans entirely outside the window', () => {
    expect(clipTimelineSpan('2026-12-10', '2027-02-10', '2027-01-01', '2027-02-01')).toEqual({
      left: 0,
      width: 1,
      clippedStart: true,
      clippedEnd: true,
    });
    expect(clipTimelineSpan('2027-02-01', '2027-03-01', '2027-01-01', '2027-02-01')).toBeNull();
    expect(clipTimelineSpan('2026-12-01', '2026-12-31', '2027-01-01', '2027-02-01')).toBeNull();
    expect(clipTimelineSpan('2027-01-02', '2027-01-01', '2027-01-01', '2027-02-01')).toBeNull();
  });

  it('handles leap-day markers and one-day work without off-by-one clipping', () => {
    const span = clipTimelineSpan('2028-02-29', '2028-02-29', '2028-02-01', '2028-03-01')!;
    expect(span.left).toBeCloseTo(28 / 29);
    expect(span.width).toBeCloseTo(1 / 29);
    expect(span.clippedEnd).toBe(false);
    expect(timelinePoint('2028-02-29', '2028-02-01', '2028-03-01')).toBeCloseTo(28.5 / 29);
    expect(timelinePoint('2028-03-01', '2028-02-01', '2028-03-01')).toBeNull();
  });

  it('groups partial quarters across years and keeps exact date boundaries', () => {
    const months = ['2026-11', '2026-12', '2027-01', '2027-02'];
    expect(timelineBuckets(months, 'quarter')).toEqual([
      { key: '2026-Q4', label: 'Q4 2026', start: '2026-11-01', end: '2027-01-01' },
      { key: '2027-Q1', label: 'Q1 2027', start: '2027-01-01', end: '2027-03-01' },
    ]);
    expect(timelineBuckets(months, 'month')).toHaveLength(4);
  });
});
