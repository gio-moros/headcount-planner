import Papa from 'papaparse';
import Decimal from 'decimal.js';
import { attributeCosts, planningExportRows, projectEconomics } from './planning';
import type { Expense, Forecast, Position, Scenario, ScenarioInputs } from './types';
import { newPosition, uid } from './sample';
import { validateInputs } from './validation';
import { milestoneOutlook, projectPlanSummary } from './projectPlanning';
import { projectClassification, projectThemes } from './projectClassification';
import { summarizeInvestment } from './strategyRollups';
import {
  financialBreakdown,
  financialPeriodFields,
  financialPeriods,
  withCumulativeStatus,
} from './financialPeriods';
import { compareScenarios, monthlyComparison, type CalculatedScenario } from './comparison';
export type ImportKind = 'positions' | 'estimates' | 'expenses';
export const templates: Record<ImportKind, string> = {
  positions:
    'team,name,role,level,kind,annualSalary,currency,fte,startDate,endDate,status,hiringStage,bonusPercent,employerPercent,annualBenefits,contractorMode,hourlyRate,paidHoursPerWeek,monthlyFee,recruitingCost,equipmentCost,rampDays\n',
  estimates: 'project,team,personWeeks,optimistic,pessimistic,requiredRole\n',
  expenses: 'name,team,category,amount,currency,cadence,startDate,endDate,project\n',
};

// A single template supports several contracts. A populated amount must affect the chosen one.
function checkPayFields(position: Position) {
  const employee = position.kind === 'employee';
  const ignored: (keyof Position)[] = employee
    ? ['hourlyRate', 'monthlyFee']
    : [
        'annualSalary',
        'annualBenefits',
        'bonusPercent',
        'employerPercent',
        position.contractorMode === 'hourly' ? 'monthlyFee' : 'hourlyRate',
      ];
  const conflicts = ignored.filter((key) => position[key]);
  if (conflicts.length) {
    const contract = employee ? 'employee' : `${position.contractorMode} contractor`;
    throw new Error(
      `Unused pay fields for this ${contract}: ${conflicts.join(', ')}. Correct kind or contractorMode, or clear these fields.`,
    );
  }
}
export function previewImport(
  csv: string,
  kind: ImportKind,
  inputs: ScenarioInputs,
): { next?: ScenarioInputs; errors: string[]; rows: number } {
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });
  const errors = parsed.errors.map((e) => `Row ${(e.row ?? 0) + 2}: ${e.message}`);
  const columns = new Set(templates[kind].trim().split(','));
  for (const original of Object.values(parsed.meta.renamedHeaders ?? {}))
    errors.push(`Duplicate column: ${original}`);
  for (const column of parsed.meta.fields ?? [])
    if (!columns.has(column) && !parsed.meta.renamedHeaders?.[column])
      errors.push(`Unsupported column: ${column}. Use the column names in the template.`);
  const required =
    kind === 'positions'
      ? ['team', 'role', 'currency', 'startDate']
      : kind === 'estimates'
        ? ['project', 'team', 'personWeeks']
        : ['name', 'category', 'amount', 'currency', 'cadence', 'startDate'];
  required.forEach((h) => {
    if (!parsed.meta.fields?.includes(h)) errors.push(`Missing column: ${h}`);
  });
  if (parsed.data.length > 5000) errors.push('Import at most 5,000 rows at a time.');
  if (!parsed.data.length) errors.push('The file has no data rows.');
  if (errors.length) return { errors, rows: parsed.data.length };
  const next = structuredClone(inputs);
  parsed.data.forEach((raw, i) => {
    const r = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v?.trim() ?? '']));
    try {
      const findTeam = () => {
        const matches = next.teams.filter(
          (t) =>
            t.name === r.team || t.id === r.team || (!!t.code && t.code === r.team?.toUpperCase()),
        );
        if (matches.length !== 1) throw new Error(`Unknown or ambiguous team: ${r.team}`);
        return matches[0]!.id;
      };
      const findProject = () => {
        const matches = next.projects.filter((p) => p.name === r.project || p.id === r.project);
        if (matches.length !== 1) throw new Error(`Unknown or ambiguous project: ${r.project}`);
        return matches[0]!.id;
      };
      const num = (key: string, fallback?: number) => {
        if (!r[key]) {
          if (fallback !== undefined) return fallback;
          throw new Error(`${key} is required`);
        }
        const value = r[key];
        const n = Number(value);
        if (
          !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
          !Number.isFinite(n) ||
          !new Decimal(value).eq(n)
        )
          throw new Error(`${key} must be a decimal number within supported precision`);
        return n;
      };
      if (kind === 'positions') {
        const position: Position = {
          ...newPosition(findTeam(), r.startDate!),
          name: r.name ?? '',
          role: r.role!,
          level: r.level ?? '',
          kind: (r.kind || 'employee') as Position['kind'],
          annualSalary: r.annualSalary ? num('annualSalary') : null,
          currency: r.currency!,
          fte: num('fte', 1),
          endDate: r.endDate || null,
          status: (r.status || 'planned') as Position['status'],
          hiringStage: (r.hiringStage || undefined) as Position['hiringStage'],
          bonusPercent: num('bonusPercent', 0),
          employerPercent: num('employerPercent', 0),
          annualBenefits: num('annualBenefits', 0),
          contractorMode: (r.contractorMode || 'hourly') as Position['contractorMode'],
          hourlyRate: r.hourlyRate ? num('hourlyRate') : null,
          paidHoursPerWeek: num('paidHoursPerWeek', 40),
          monthlyFee: r.monthlyFee ? num('monthlyFee') : null,
          recruitingCost: num('recruitingCost', 0),
          equipmentCost: num('equipmentCost', 0),
          rampDays: num('rampDays', inputs.assumptions.rampDays),
        };
        checkPayFields(position);
        next.positions.push(position);
      }
      if (kind === 'estimates') {
        next.estimates.push({
          id: uid(),
          projectId: findProject(),
          teamId: findTeam(),
          size: 'custom',
          personWeeks: num('personWeeks'),
          optimistic: r.optimistic ? num('optimistic') : undefined,
          pessimistic: r.pessimistic ? num('pessimistic') : undefined,
          requiredRole: r.requiredRole || undefined,
        });
      }
      if (kind === 'expenses')
        next.expenses.push({
          id: uid(),
          name: r.name!,
          projectId: r.project ? findProject() : null,
          teamId: r.team ? findTeam() : null,
          category: r.category as Expense['category'],
          amount: num('amount'),
          currency: r.currency!,
          cadence: r.cadence as Expense['cadence'],
          startDate: r.startDate!,
          endDate: r.endDate || null,
        });
    } catch (e) {
      errors.push(`Row ${i + 2}: ${(e as Error).message}`);
    }
  });
  if (!errors.length) {
    const path = new RegExp(`^${kind}\\.(\\d+)\\.`);
    for (const message of validateInputs(next)) {
      // Schema paths index the complete plan, including records before the import.
      errors.push(
        message.replace(path, (prefix, index) => {
          const offset = Number(index) - inputs[kind].length;
          return offset < 0 ? prefix : `Row ${offset + 2}: `;
        }),
      );
    }
  }
  return { next: errors.length ? undefined : next, errors, rows: parsed.data.length };
}

/** Reconcile only the appended rows, including partially priced rows and zero-cost proposals. */
export function importExpenseSummary(
  forecast: Forecast,
  kind: 'positions' | 'expenses',
  rows: { id: string }[],
) {
  const sourceType = kind === 'positions' ? 'position' : 'expense';
  const totals = new Map(
    rows.map(({ id }) => [id, { known: new Decimal(0), missingPay: false, missingFx: false }]),
  );
  let known = new Decimal(0);
  for (const line of forecast.costLines) {
    if (line.sourceType !== sourceType) continue;
    const row = totals.get(line.sourceId);
    if (!row) continue;
    if (line.usd === null) {
      if (line.sourceAmount === null) row.missingPay = true;
      else row.missingFx = true;
    } else {
      row.known = row.known.add(line.usd);
      known = known.add(line.usd);
    }
  }
  const incomplete = [...totals.values()].filter((r) => r.missingPay || r.missingFx).length;
  return { known: known.toNumber(), incomplete, totals };
}
export function forecastRows(forecast: Forecast) {
  return withCumulativeStatus(financialPeriods(forecast)).map((row) => ({
    Month: row.label,
    ...financialPeriodFields(row, forecast.version),
  }));
}

export function scenarioExportContext(scenario: Scenario, forecast: Forecast) {
  const a = scenario.inputs.assumptions;
  return {
    'Scenario ID': scenario.id,
    Scenario: scenario.name,
    Revision: scenario.revision,
    'Scenario kind': scenario.kind,
    'Engine version': forecast.version,
    'Reporting currency': 'USD',
    'Financial basis': 'Accrual; known costs only when incomplete',
    'Forecast start': a.startDate,
    'Forecast months': a.horizonMonths,
    'Review date': a.statusDate ?? a.startDate,
    'Assumptions confirmed': a.confirmed ? 'Yes' : 'No',
    'Hiring lead days': a.hiringLeadDays,
    'Default ramp days': a.rampDays,
    'Capacity model': 'Linear; Monday–Friday; availability and ramp-up affect capacity, not pay',
    'Assumptions JSON': JSON.stringify(a),
  };
}

export function comparisonSummaryRows(activeId: string, comparisons: CalculatedScenario[]) {
  const comparison = compareScenarios(activeId, comparisons);
  return comparison.rows.map((row) => ({
    ...scenarioExportContext(row.scenario, row.forecast),
    'Active scenario ID': comparison.active.scenario.id,
    'Active scenario': comparison.active.scenario.name,
    'Active engine version': comparison.active.forecast.version,
    'Shared period start': comparison.months[0] ?? '',
    'Shared period end': comparison.months.at(-1) ?? '',
    'Shared months': comparison.months.length,
    'Shared-period known expense USD': row.knownCost,
    'Comparable expense delta vs active USD': row.comparableDelta,
    'Comparison status': row.comparisonStatus,
    'Both assumptions confirmed': row.bothConfirmed ? 'Yes' : 'No',
    'Known cost delta vs active USD': row.knownCostDelta,
    'Shared-period complete': row.complete === null ? 'No overlap' : row.complete ? 'Yes' : 'No',
    'Both shared periods complete':
      row.deltaComplete === null ? 'No overlap' : row.deltaComplete ? 'Yes' : 'No',
    'Same calculation version': row.sameVersion ? 'Yes' : 'No',
    'Full-horizon known expense USD': row.totalCost,
    'Full-horizon complete': row.fullHorizonComplete ? 'Yes' : 'No',
    'Shared end headcount': row.sharedEndHeadcount,
    'Shared end FTE': row.sharedEndFte,
    'End headcount': row.endHeadcount,
    'End FTE': row.endFte,
    'Projects at risk': row.projectsAtRisk,
    'Additional FTE for feasible teams': row.additionalFte,
    'Rounded hires for feasible teams': row.roundedHires,
    'Teams with infeasible dates': row.infeasibleTeams,
    'Workforce and delivery scope':
      'Shared end uses the last common month. End headcount, End FTE and delivery use each plan’s own horizon.',
  }));
}

export function comparisonMonthlyRows(activeId: string, comparisons: CalculatedScenario[]) {
  const comparison = compareScenarios(activeId, comparisons);
  const context = new Map(
    comparisons.map(({ scenario, forecast }) => [
      scenario.id,
      scenarioExportContext(scenario, forecast),
    ]),
  );
  return monthlyComparison(comparison).map((row) => {
    const { Scenario, 'Assumptions JSON': assumptions, ...details } = context.get(row.scenario.id)!;
    return {
      Month: row.month,
      Scenario,
      'Known expense USD': row.current.total,
      'Active known expense USD': row.active.total,
      'Comparable expense delta vs active USD': row.difference.comparableDelta,
      'Cumulative comparable delta vs active USD': row.cumulative.comparableDelta,
      'Comparison status': row.difference.comparisonStatus,
      'Cumulative comparison status': row.cumulative.comparisonStatus,
      Complete: row.current.complete ? 'Yes' : 'No',
      'Active complete': row.active.complete ? 'Yes' : 'No',
      'Month-end headcount': row.current.headcount,
      'Headcount delta vs active': row.headcountDelta,
      'Month-end FTE': row.current.fte,
      'FTE delta vs active': row.fteDelta,
      'Active scenario ID': activeId,
      'Active scenario': comparison.active.scenario.name,
      'Active revision': comparison.active.scenario.revision,
      'Active engine version': comparison.active.forecast.version,
      'Shared period start': comparison.months[0],
      'Shared period end': comparison.months.at(-1),
      ...details,
      'Assumptions scope': 'Full JSON on the first shared month for each scenario',
      'Assumptions JSON': row.month === comparison.months[0] ? assumptions : '',
    };
  });
}

export function comparisonDeliveryRows(comparisons: CalculatedScenario[]) {
  return comparisons.flatMap(({ scenario, forecast }) =>
    forecast.delivery.map((delivery) => ({
      ...scenarioExportContext(scenario, forecast),
      'Project ID': delivery.projectId,
      Project:
        scenario.inputs.projects.find((p) => p.id === delivery.projectId)?.name ??
        delivery.projectId,
      'Team ID': delivery.teamId,
      Team: scenario.inputs.teams.find((t) => t.id === delivery.teamId)?.name ?? delivery.teamId,
      'Effort person-weeks': delivery.effort,
      'Remaining person-weeks': delivery.remaining,
      Target: delivery.deadline,
      Completion: delivery.completionDate ?? 'Beyond horizon',
      'On time':
        delivery.onTime === null ? 'Not evaluated beyond horizon' : delivery.onTime ? 'Yes' : 'No',
    })),
  );
}

export function costDetailRows(scenario: Scenario, forecast: Forecast, team = 'all') {
  const context = scenarioExportContext(scenario, forecast);
  const teams = new Map(scenario.inputs.teams.map((item) => [item.id, item.name]));
  const positions = new Map(
    scenario.inputs.positions.map((item) => [item.id, item.name || item.role]),
  );
  const expenses = new Map(scenario.inputs.expenses.map((item) => [item.id, item.name]));
  return forecast.costLines
    .filter(
      (line) => team === 'all' || (team === 'shared' ? line.teamId === null : line.teamId === team),
    )
    .map((line, index) => ({
      Month: line.month,
      'Team ID': line.teamId ?? '',
      Team: line.teamId === null ? 'Shared' : (teams.get(line.teamId) ?? line.teamId),
      Category: line.category,
      'Source type': line.sourceType,
      'Source ID': line.sourceId,
      Source:
        (line.sourceType === 'expense' ? expenses : positions).get(line.sourceId) ?? line.sourceId,
      'Source amount': line.sourceAmount,
      Currency: line.currency,
      'Known expense USD': line.usd,
      Complete: line.usd === null ? 'No' : 'Yes',
      ...context,
      'Team scope ID': team,
      'Assumptions scope': 'Scenario; full JSON on the first cost row',
      'Assumptions JSON': index === 0 ? context['Assumptions JSON'] : '',
    }));
}
export function projectPlanRows(inputs: ScenarioInputs, forecast: Forecast) {
  const team = (id: string | null | undefined) => inputs.teams.find((t) => t.id === id)?.name ?? '';
  return {
    projects: inputs.projects.map((p) => ({
      'Project ID': p.id,
      Project: p.name,
      Description: p.description,
      'Primary team': team(p.primaryTeamId),
      'Engineering owner': p.engineeringOwner ?? '',
      'Product owner': p.productOwner ?? '',
      Initiative: inputs.initiatives?.find((i) => i.id === p.initiativeId)?.name ?? '',
      'Business unit ID': p.businessUnitId ?? '',
      'Business unit': projectClassification(inputs, p).businessUnit,
      'Theme ID': p.themeId ?? '',
      'Primary theme': projectClassification(inputs, p).theme,
      'Budget USD': p.budgetUSD ?? null,
      Start: p.startDate,
      Target: p.deadline,
      Forecast:
        projectPlanSummary(inputs, forecast, p).completionDate ??
        (p.archived ? 'Not scheduled' : 'Not available'),
      Priority: p.priority,
      Archived: p.archived ? 'Yes' : 'No',
    })),
    estimates: inputs.estimates.map((e) => {
      const project = inputs.projects.find((p) => p.id === e.projectId)!;
      return {
        'Project ID': e.projectId,
        Project: project.name,
        Team: team(e.teamId),
        Contribution:
          e.teamId === project.primaryTeamId
            ? 'Primary'
            : project.primaryTeamId
              ? 'Dependency'
              : 'Participating',
        Deliverable: e.deliverable ?? '',
        Size: e.size,
        'Remaining person-weeks': e.personWeeks,
        Allocation: e.allocationMode ?? 'automatic',
      };
    }),
    milestones: (inputs.milestones ?? []).map((m) => {
      const result = forecast.milestones.find((f) => f.milestoneId === m.id);
      return {
        'Project ID': m.projectId,
        Project: inputs.projects.find((p) => p.id === m.projectId)?.name ?? '',
        Milestone: m.name,
        Deliverable: m.description,
        Owner: m.owner,
        Scope: m.teamId ? team(m.teamId) : 'All participating teams',
        'Cumulative remaining effort %': m.effortPercent,
        Target: m.targetDate,
        Status: m.status,
        'Forecast date': m.status === 'complete' ? '' : (result?.forecastDate ?? ''),
        'Completed on': m.completedDate ?? '',
        Outlook: milestoneOutlook(result),
      };
    }),
  };
}
export function resourceExportRows(inputs: ScenarioInputs, forecast: Forecast) {
  const teams = new Map(inputs.teams.map((t) => [t.id, t.name]));
  const projects = new Map(inputs.projects.map((p) => [p.id, p.name]));
  const positions = new Map(inputs.positions.map((p) => [p.id, p.name || p.role]));
  const team = (id: string) => teams.get(id) ?? id;
  const project = (id: string) => projects.get(id) ?? id;
  const position = (id: string) => positions.get(id) ?? id;
  return {
    assignments: (inputs.allocations ?? []).map((a) => ({
      Project: project(a.projectId),
      Team: team(a.teamId),
      Position: position(a.positionId),
      'Position ID': a.positionId,
      'Share of project capacity': a.fraction,
      'Start date': a.startDate,
      'End date': a.endDate ?? 'No fixed end',
      Mode:
        inputs.estimates.find((e) => e.projectId === a.projectId && e.teamId === a.teamId)
          ?.allocationMode ?? 'automatic',
      'Project archived': inputs.projects.find((p) => p.id === a.projectId)?.archived
        ? 'Yes'
        : 'No',
    })),
    contributions: forecast.resourceUsage.map((r) => ({
      Month: r.month,
      Project: project(r.projectId),
      Team: team(r.teamId),
      Position: position(r.positionId),
      'Position ID': r.positionId,
      'Scheduled person-weeks': r.personWeeks,
    })),
    capacity: forecast.resourceCapacity.map((r) => ({
      Month: r.month,
      Team: team(r.teamId),
      Position: position(r.positionId),
      'Position ID': r.positionId,
      'Available person-weeks': r.personWeeks,
    })),
  };
}
export function csvString(rows: Record<string, unknown>[]): string {
  return Papa.unparse(rows, { escapeFormulae: true });
}
export function download(content: string | Uint8Array, name: string, type: string) {
  if (typeof document === 'undefined')
    throw new Error('File downloads are available in the web app.');
  const blob = new Blob([content as BlobPart], { type });
  const anchor = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Give a successful browser download time to claim the Blob before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
export async function buildForecastWorkbook(
  scenario: Scenario,
  forecast: Forecast,
  comparisons: { scenario: Scenario; forecast: Forecast }[] = [],
) {
  const Excel = await import('exceljs');
  // Metro exposes the named constructor. Native Node imports the CommonJS default.
  const Workbook = Excel.Workbook ?? Excel.default.Workbook;
  const workbook = new Workbook();
  workbook.creator = 'Forma';
  workbook.created = new Date();
  const sheet = (name: string, rows: Record<string, unknown>[]) => {
    const ws = workbook.addWorksheet(name);
    if (!rows.length) {
      ws.addRow(['No records']);
      return;
    }
    ws.columns = Object.keys(rows[0]!).map((key) => ({
      header: key,
      key,
      width: Math.min(48, Math.max(18, key.length + 2)),
    }));
    rows.forEach((row) => ws.addRow(row));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF254D42' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: rows.length + 1, column: Object.keys(rows[0]!).length },
    };
  };
  const teamNames = new Map(scenario.inputs.teams.map((t) => [t.id, t.name]));
  const team = (id: string | null) => (id === null ? 'Shared' : teamNames.get(id)!);
  const breakdown = financialBreakdown(forecast);
  for (const [period, title] of [
    ['month', 'Monthly'],
    ['quarter', 'Quarterly'],
    ['year', 'Annual'],
  ] as const) {
    const label = period === 'month' ? 'Month' : 'Period';
    sheet(
      `${title} forecast`,
      breakdown.organization[period].map((row) => ({
        [label]: row.label,
        ...financialPeriodFields(row, forecast.version),
      })),
    );
    sheet(
      `${title} by team`,
      breakdown.teams.flatMap(({ teamId, periods }) =>
        periods[period].map((row) => ({
          [label]: row.label,
          'Team ID': teamId ?? '',
          Team: team(teamId),
          Scope: teamId === null ? 'Shared costs' : 'Team',
          ...financialPeriodFields(row, forecast.version),
        })),
      ),
    );
  }
  sheet(
    'Teams',
    scenario.inputs.teams.map((t) => ({
      'Team ID': t.id,
      Team: t.name,
      Code: t.code ?? '',
      Department:
        scenario.inputs.departments?.find((d) => d.id === t.departmentId)?.name ?? 'Unassigned',
      Description: t.description,
      'Project availability': t.availability,
      Archived: t.archived ? 'Yes' : 'No',
      'Accent color': t.color,
    })),
  );
  const plan = projectPlanRows(scenario.inputs, forecast);
  sheet('Project plans', plan.projects);
  sheet('Team estimates', plan.estimates);
  sheet('Delivery milestones', plan.milestones);
  sheet(
    'Business units',
    (scenario.inputs.businessUnits ?? []).map((b) => ({ ...b })),
  );
  sheet(
    'Project themes',
    projectThemes(scenario.inputs).map((t) => ({ ...t })),
  );
  // Use the same allocation ledger for both investment views, budgets and attribution.
  const allocation = attributeCosts(scenario.inputs, forecast);
  const economics = projectEconomics(scenario.inputs, forecast, allocation);
  sheet(
    'Investment by business unit',
    summarizeInvestment(scenario.inputs, 'businessUnit', economics),
  );
  sheet('Investment by theme', summarizeInvestment(scenario.inputs, 'theme', economics));
  const planning = planningExportRows(scenario.inputs, forecast, allocation);
  sheet('Planning review', planning.review);
  sheet('Bottlenecks', planning.bottlenecks);
  sheet('Cost attribution', planning.attribution);
  sheet(
    'Project budgets',
    economics.map((r) => ({
      Project: r.project.name,
      'Business unit': projectClassification(scenario.inputs, r.project).businessUnit,
      'Primary theme': projectClassification(scenario.inputs, r.project).theme,
      'Allocated known USD': r.cost,
      'Budget USD': r.budget,
      'Budget remaining USD': r.variance,
      Complete: r.complete,
    })),
  );
  for (const key of [
    'departments',
    'initiatives',
    'portfolioViews',
    'dependencies',
    'teamAvailability',
    'capacityExceptions',
    'progressUpdates',
  ] as const)
    sheet(
      key,
      (scenario.inputs[key] ?? []).map((row) => ({ ...row })),
    );
  sheet(
    'Captured baselines',
    (scenario.inputs.baselines ?? []).flatMap((b) =>
      b.projects.map((p) => ({
        Baseline: b.name,
        'Captured date': b.capturedDate,
        Engine: b.engineVersion,
        ...p,
      })),
    ),
  );
  sheet(
    'Estimate assumptions',
    scenario.inputs.estimates.map((e) => ({
      'Project ID': e.projectId,
      'Team ID': e.teamId,
      'Expected PW': e.personWeeks,
      'Optimistic PW': e.optimistic ?? null,
      'Pessimistic PW': e.pessimistic ?? null,
      'Required role': e.requiredRole ?? '',
      'Reviewed date': e.reviewedDate ?? '',
    })),
  );

  const expenseNames = new Map(scenario.inputs.expenses.map((e) => [e.id, e.name]));
  const positionNames = new Map(scenario.inputs.positions.map((p) => [p.id, p.name || p.role]));
  sheet(
    'Cost detail',
    forecast.costLines.map((c) => ({
      Month: c.month,
      Team: team(c.teamId),
      Category: c.category,
      'Source type': c.sourceType,
      Source:
        (c.sourceType === 'expense' ? expenseNames : positionNames).get(c.sourceId) ?? c.sourceId,
      'Source amount': c.sourceAmount,
      Currency: c.currency,
      USD: c.usd,
      Complete: c.usd !== null ? 'Yes' : 'No',
      'Team ID': c.teamId ?? '',
      'Source ID': c.sourceId,
    })),
  );
  sheet(
    'Team capacity',
    forecast.capacity.map((c) => ({
      Month: c.month,
      Team: team(c.teamId),
      Headcount: c.headcount,
      FTE: c.fte,
      'Available person-weeks': c.personWeeks,
      'Scheduled person-weeks': c.usedPersonWeeks,
      'Team ID': c.teamId,
    })),
  );
  sheet(
    'Delivery',
    forecast.delivery.map((d) => ({
      Project: scenario.inputs.projects.find((p) => p.id === d.projectId)?.name,
      Team: team(d.teamId),
      Effort: d.effort,
      Remaining: d.remaining,
      Deadline: d.deadline,
      Completion: d.completionDate ?? 'Beyond horizon',
      'On time': d.onTime === null ? 'Not evaluated beyond horizon' : d.onTime ? 'Yes' : 'No',
    })),
  );
  const resources = resourceExportRows(scenario.inputs, forecast);
  sheet('Resource assignments', resources.assignments);
  sheet('Resource contributions', resources.contributions);
  sheet('Position capacity', resources.capacity);
  sheet(
    'Staffing gaps',
    forecast.staffingGaps.map((g) => ({
      Team: team(g.teamId),
      'Additional FTE': g.additionalFte,
      'Rounded hires': g.roundedHires,
      'Earliest start': g.earliestStart,
      Feasible: g.feasible ? 'Yes' : 'No',
      Note: g.reason ?? '',
    })),
  );
  const assumptions: Record<string, unknown>[] = [
    { Setting: 'Scenario', Value: scenario.name },
    { Setting: 'Revision', Value: scenario.revision },
    { Setting: 'Engine', Value: forecast.version },
    { Setting: 'Reporting currency', Value: 'USD' },
    { Setting: 'Financial basis', Value: 'Accrual. Totals include priced charges only.' },
    {
      Setting: 'Period coverage',
      Value:
        'Calendar months only. Full calendar period measures time coverage. Complete measures pricing for those months. Headcount and FTE close at the last covered month.',
    },
    {
      Setting: 'Cost categories',
      Value:
        'Incomplete categories list missing prices. A blank cost has no known amount. A number in an incomplete category is the known subtotal.',
    },
    {
      Setting: 'Team reconciliation',
      Value:
        'Each by-team sheet includes shared costs once. Sum a single period across teams and shared costs to reconcile to the corresponding organization forecast.',
    },
    {
      Setting: 'Capacity model',
      Value:
        'Linear; Monday–Friday; explicit position shares first, then automatic work by priority and deadline',
    },
    {
      Setting: 'Resource assignments',
      Value:
        'Shares apply after FTE, monthly team availability, position capacity exceptions and ramp-up; required roles must match. Unused capacity returns to automatic work. Assignments do not change compensation.',
    },
    {
      Setting: 'Milestones',
      Value:
        'Cumulative percentages of remaining team effort, with no added work or cost. All-team milestones wait for each team. Open targets inform staffing gaps. Explicit dependency handoffs release work the next day plus calendar lag. Unresolved blocker delays are not estimated.',
    },
  ];
  const flatten = (value: unknown, prefix: string) => {
    if (value !== null && typeof value === 'object')
      Object.entries(value).forEach(([key, child]) => flatten(child, `${prefix}.${key}`));
    else assumptions.push({ Setting: prefix, Value: String(value) });
  };
  flatten(scenario.inputs.assumptions, 'Assumptions');
  for (const item of comparisons)
    flatten(
      item.scenario.inputs.assumptions,
      `Comparison.${item.scenario.name} [${item.scenario.id}].assumptions`,
    );
  sheet('Assumptions', assumptions);
  sheet(
    'Warnings',
    forecast.warnings.map((w) => ({ Code: w.code, Message: w.message })),
  );
  if (comparisons.length) {
    sheet('Comparison summary', comparisonSummaryRows(scenario.id, comparisons));
    sheet('Monthly comparison', comparisonMonthlyRows(scenario.id, comparisons));
    sheet('Comparison delivery', comparisonDeliveryRows(comparisons));
    sheet(
      'Comparison milestones',
      comparisons.flatMap(({ scenario: s, forecast: f }) =>
        projectPlanRows(s.inputs, f).milestones.map((m) => ({
          Scenario: s.name,
          Revision: s.revision,
          ...m,
        })),
      ),
    );
    sheet(
      'Comparison',
      comparisons.flatMap(({ scenario: s, forecast: f }) =>
        forecastRows(f).map((row) => ({
          Scenario: s.name,
          'Scenario ID': s.id,
          Revision: s.revision,
          ...row,
        })),
      ),
    );
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}
export async function exportWorkbook(
  scenario: Scenario,
  forecast: Forecast,
  comparisons: { scenario: Scenario; forecast: Forecast }[] = [],
) {
  download(
    await buildForecastWorkbook(scenario, forecast, comparisons),
    `${scenario.name.replace(/[^a-z0-9-]/gi, '-')}-forecast.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
}
