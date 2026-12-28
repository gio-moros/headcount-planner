import Decimal from 'decimal.js';
import {
  addDays,
  addMonths,
  daysInMonth,
  eachDay,
  isWorkingDay,
  monthOf,
  monthsFor,
} from './dates';
import type {
  CapacityMonth,
  CostCategory,
  CostLine,
  Delivery,
  Forecast,
  ForecastWarning,
  ResourceCapacityMonth,
  ResourceUsageMonth,
  MilestoneTeamForecast,
  ScenarioInputs,
  Scenario,
  StaffingGap,
} from './types';
import { activeOn, createPositionResolver, rampOn } from './positions';
import {
  ACCRUAL_ENGINE_VERSION,
  CLOSING_BALANCE_ENGINE_VERSION,
  ENGINE_VERSION,
  LEGACY_ENGINE_VERSION,
  inputsForEngine,
  scenarioEngineVersion,
} from './versions';
import { simulatePortfolio, createCapacityCalendar, type DailyResource } from './scheduling';
import { dependencySources } from './planningValidation';
import { summarizeMilestones } from './projectPlanning';
export { activeOn, positionOnDay, rampOn } from './positions';

export { LEGACY_ENGINE_VERSION, PREVIOUS_ENGINE_VERSION, ENGINE_VERSION } from './versions';
const epsilon = 1e-8;
// Isolate precision from the decimal settings used by previously pinned forecasts.
const Accrual = Decimal.clone({ precision: 80, rounding: Decimal.ROUND_HALF_UP });
const rounded = (n: number, places = 4) => new Decimal(n).toDecimalPlaces(places).toNumber();
/** Pure, deterministic calculation. A person-week is five full-capacity working days. */
export function calculateForecast(
  inputs: ScenarioInputs,
  options: { staffing?: boolean; version?: string } = {},
): Forecast {
  const version = options.version ?? ENGINE_VERSION;
  inputs = inputsForEngine(inputs, version);
  const exactClosing = version === CLOSING_BALANCE_ENGINE_VERSION;
  const correctedAccruals = exactClosing || version === ACCRUAL_ENGINE_VERSION;
  const Money = correctedAccruals ? Accrual : Decimal;
  const { assumptions: a } = inputs;
  const positionAt = createPositionResolver(inputs);
  const calendar = createCapacityCalendar(inputs);
  const end = addMonths(a.startDate, a.horizonMonths);
  const days = [...eachDay(a.startDate, end)];
  const months = monthsFor(a.startDate, a.horizonMonths);
  const warnings: ForecastWarning[] = [];
  const warningKeys = new Set<string>();
  const warn = (code: string, message: string, sourceId?: string) => {
    const key = `${code}:${sourceId ?? message}`;
    if (!warningKeys.has(key)) {
      warningKeys.add(key);
      warnings.push({ code, message, sourceId });
    }
  };
  if (!a.confirmed)
    warn('UNCONFIRMED', 'Review and confirm the planning assumptions before using this forecast.');
  if (a.statusDate) {
    const stale = inputs.estimates.filter(
      (e) =>
        !inputs.projects.find((p) => p.id === e.projectId)?.archived &&
        (!e.reviewedDate || e.reviewedDate < a.statusDate!),
    );
    if (stale.length)
      warn(
        'STALE_PROGRESS',
        `${stale.length} team estimate(s) have not been reviewed at the scenario review date. Reforecast assumes all entered effort is still remaining.`,
      );
  }
  for (const d of inputs.dependencies ?? [])
    if (
      inputs.projects.find((p) => p.id === d.predecessorProjectId)?.archived &&
      !inputs.milestones?.some((m) => m.id === d.predecessorMilestoneId && m.status === 'complete')
    )
      warn(
        'ARCHIVED_PREDECESSOR',
        'A dependency waits for archived work without a completed checkpoint. Review the handoff.',
        d.id,
      );
  const teamMap = new Map(inputs.teams.map((t) => [t.id, t]));
  const capacityMap = new Map<string, CapacityMonth>();
  // Accumulate both scopes directly from the effective contracts. Converting a team
  // balance to a number before consolidation can change the organization result.
  const teamFte = new Map<CapacityMonth, Decimal>();
  const organizationFte = new Map<string, Decimal>();
  for (const month of months)
    for (const team of inputs.teams)
      capacityMap.set(`${month}:${team.id}`, {
        month,
        teamId: team.id,
        headcount: 0,
        fte: 0,
        personWeeks: 0,
        usedPersonWeeks: 0,
      });
  const dailyResources = new Map(
    inputs.teams.map((t) => [t.id, days.map((): DailyResource[] => [])]),
  );
  const resourceCapacityMap = new Map<string, ResourceCapacityMonth>();
  const resourceUsage: ResourceUsageMonth[] = [];
  const costAccumulator = new Map<
    string,
    { line: Omit<CostLine, 'sourceAmount' | 'usd'>; amount: Decimal | null }
  >();
  const addCost = (
    day: string,
    teamId: string | null,
    sourceId: string,
    category: CostCategory,
    currency: string,
    amount: Decimal | null,
    sourceType: CostLine['sourceType'] = 'position',
  ) => {
    if (amount?.isZero()) return;
    const month = monthOf(day);
    const key = JSON.stringify([
      month,
      teamId,
      sourceType,
      sourceId,
      category,
      currency,
      // Keep unknown obligations visible without erasing separately known accrual.
      ...(version === LEGACY_ENGINE_VERSION ? [] : [amount === null]),
    ]);
    const existing = costAccumulator.get(key);
    costAccumulator.set(key, {
      line: { month, teamId, sourceType, sourceId, category, currency },
      amount: existing
        ? existing.amount === null || amount === null
          ? null
          : existing.amount.add(amount)
        : amount,
    });
  };
  days.forEach((day, dayIndex) => {
    const working = isWorkingDay(day);
    const month = monthOf(day);
    const monthEnd = monthOf(addDays(day, 1)) !== month;
    // Current accruals share a month-specific denominator. Sum the numerators
    // before division so repeating daily rates cannot move a half-cent tie.
    const monthDays = daysInMonth(day);
    const scale = correctedAccruals ? monthDays * 12 : 1;
    const annualDaily = (value: number, fte: number) => {
      const full = new Money(value).mul(fte);
      return correctedAccruals ? full : full.div(12 * monthDays);
    };
    const monthlyDaily = (value: number) =>
      correctedAccruals ? new Money(value).mul(12) : new Money(value).div(monthDays);
    const singleCharge = (value: number) => new Money(value).mul(scale);
    for (const original of inputs.positions) {
      if (!activeOn(original, day)) continue;
      const p = positionAt(original, day);
      const team = teamMap.get(p.teamId)!;
      const cap = capacityMap.get(`${month}:${p.teamId}`)!;
      if (monthEnd) {
        cap.headcount++;
        if (exactClosing) {
          teamFte.set(cap, (teamFte.get(cap) ?? new Accrual(0)).add(p.fte));
          organizationFte.set(month, (organizationFte.get(month) ?? new Accrual(0)).add(p.fte));
        } else cap.fte += p.fte;
      }
      if (working) {
        const contribution =
          (p.fte *
            calendar.availability(team.id, day) *
            calendar.factor(p.id, day) *
            rampOn(p.startDate, day, p.rampDays)) /
          5;
        dailyResources
          .get(p.teamId)!
          [dayIndex]!.push({ positionId: p.id, personWeeks: contribution, role: p.role });
        const key = JSON.stringify([month, p.teamId, p.id]);
        const previous = resourceCapacityMap.get(key);
        resourceCapacityMap.set(key, {
          month,
          teamId: p.teamId,
          positionId: p.id,
          personWeeks: (previous?.personWeeks ?? 0) + contribution,
          paidPersonWeeks: (previous?.paidPersonWeeks ?? 0) + p.fte / 5,
        });
        cap.personWeeks += contribution;
      }
      if (p.kind === 'employee') {
        const salary = p.annualSalary === null ? null : annualDaily(p.annualSalary, p.fte);
        if (salary === null)
          warn(
            'MISSING_COMPENSATION',
            `Enter annual compensation for ${p.name || p.role}. Totals are incomplete.`,
            p.id,
          );
        addCost(day, p.teamId, p.id, 'Salary', p.currency, salary);
        if (p.bonusPercent)
          addCost(
            day,
            p.teamId,
            p.id,
            'Bonus',
            p.currency,
            salary?.mul(p.bonusPercent).div(100) ?? null,
          );
        if (p.employerPercent)
          addCost(
            day,
            p.teamId,
            p.id,
            'Employer contributions',
            p.currency,
            salary?.mul(p.employerPercent).div(100) ?? null,
          );
        addCost(day, p.teamId, p.id, 'Benefits', p.currency, annualDaily(p.annualBenefits, p.fte));
      } else {
        const rate = p.contractorMode === 'hourly' ? p.hourlyRate : p.monthlyFee;
        if (rate === null)
          warn(
            'MISSING_COMPENSATION',
            `Enter the contractor rate for ${p.name || p.role}. Totals are incomplete.`,
            p.id,
          );
        if (p.contractorMode === 'monthly')
          addCost(
            day,
            p.teamId,
            p.id,
            'Contractors',
            p.currency,
            rate === null ? null : monthlyDaily(rate),
          );
        else if (working)
          addCost(
            day,
            p.teamId,
            p.id,
            'Contractors',
            p.currency,
            rate === null ? null : singleCharge(rate).mul(p.paidHoursPerWeek).div(5),
          );
      }
      if (day === p.startDate) {
        addCost(day, p.teamId, p.id, 'Recruiting', p.currency, singleCharge(p.recruitingCost));
        addCost(day, p.teamId, p.id, 'Equipment', p.currency, singleCharge(p.equipmentCost));
      }
    }
    for (const expense of inputs.expenses) {
      if (day < expense.startDate || (expense.endDate && day > expense.endDate)) continue;
      if (expense.cadence === 'once' && day !== expense.startDate) continue;
      addCost(
        day,
        expense.teamId,
        expense.id,
        expense.category,
        expense.currency,
        expense.cadence === 'once' ? singleCharge(expense.amount) : monthlyDaily(expense.amount),
        'expense',
      );
    }
  });
  const projects = new Map(inputs.projects.filter((p) => !p.archived).map((p) => [p.id, p]));
  for (const p of projects.values())
    if (!inputs.estimates.some((e) => e.projectId === p.id))
      warn(
        'UNSIZED_PROJECT',
        `${p.name} has no team estimates and is excluded from delivery calculations.`,
        p.id,
      );
  const delivery: Delivery[] = [];
  const staffingGaps: StaffingGap[] = [];
  const checkpoints: MilestoneTeamForecast[] = [];
  const earliestStart = addDays(a.statusDate ?? a.startDate, a.hiringLeadDays);
  const portfolio = simulatePortfolio(inputs, days, dailyResources, {}, true, calendar);
  for (const team of inputs.teams) {
    const simulation = portfolio.get(team.id)!;
    const base = simulation.delivery;
    checkpoints.push(...simulation.checkpoints);
    const targets = (
      result: ReturnType<typeof simulatePortfolio> extends Map<string, infer T> ? T : never,
    ) => [
      ...result.delivery.map((r) => ({
        projectId: r.projectId,
        deadline: r.deadline,
        onTime: r.onTime,
      })),
      ...result.checkpoints.map((c) => ({
        projectId: c.projectId,
        deadline: c.targetDate,
        onTime: c.onTime,
      })),
    ];
    const baseTargets = targets(simulation);
    const simulate = (fte: number) =>
      targets(
        simulatePortfolio(
          inputs.dependencies?.length
            ? inputs
            : {
                ...inputs,
                teams: [team],
                estimates: inputs.estimates.filter((e) => e.teamId === team.id),
              },
          days,
          dailyResources,
          { [team.id]: fte },
          false,
          calendar,
          team.id,
        ).get(team.id)!,
      );
    for (const [month, used] of simulation.usedByMonth)
      capacityMap.get(`${month}:${team.id}`)!.usedPersonWeeks = used;
    resourceUsage.push(...simulation.usage);
    delivery.push(...base.map((r) => ({ ...r, remaining: rounded(r.remaining) })));
    const due = (rows: typeof baseTargets) => rows.filter((r) => r.deadline < end);
    if (options.staffing === false || due(baseTargets).every((r) => r.onTime)) {
      staffingGaps.push({
        teamId: team.id,
        additionalFte: 0,
        roundedHires: 0,
        earliestStart,
        feasible: true,
      });
      continue;
    }
    const blockedManual = due(baseTargets).find(
      (row) =>
        !row.onTime &&
        inputs.estimates.some(
          (e) =>
            e.projectId === row.projectId && e.teamId === team.id && e.allocationMode === 'manual',
        ),
    );
    const blockedRole = due(baseTargets).find(
      (row) =>
        !row.onTime &&
        inputs.estimates.some(
          (e) => e.projectId === row.projectId && e.teamId === team.id && e.requiredRole?.trim(),
        ),
    );
    if (blockedRole) {
      staffingGaps.push({
        teamId: team.id,
        additionalFte: null,
        roundedHires: null,
        earliestStart,
        feasible: false,
        reason:
          'Role-constrained work needs matching positions. Choose the role in What-if or Hiring; generic FTE cannot fill a specific role.',
      });
      continue;
    }
    if (blockedManual) {
      staffingGaps.push({
        teamId: team.id,
        additionalFte: null,
        roundedHires: null,
        earliestStart,
        feasible: false,
        reason: `Review assigned resources and dates for ${projects.get(blockedManual.projectId)!.name}. New hires must be explicitly assigned to this work.`,
      });
      continue;
    }
    if (
      !days.some((day) => day >= earliestStart && calendar.availability(team.id, day) > 0) ||
      due(baseTargets).some((r) => !r.onTime && r.deadline < earliestStart)
    ) {
      staffingGaps.push({
        teamId: team.id,
        additionalFte: null,
        roundedHires: null,
        earliestStart,
        feasible: false,
        reason: !days.some((day) => day >= earliestStart && calendar.availability(team.id, day) > 0)
          ? 'Team has no project availability.'
          : 'A missed deadline falls before new hires can start.',
      });
      continue;
    }
    // Extra hires here cannot increase another team's capacity. Give each external
    // predecessor its entire calendar, ignoring competing work, roles and reservations.
    // Only rule out a trial when even this optimistic bound misses a full handoff.
    const blockedHandoff = inputs.dependencies?.some((d) => {
      if (d.teamId !== team.id || d.predecessorMilestoneId) return false;
      const target = base.find((r) => r.projectId === d.projectId);
      if (!target || target.onTime || target.deadline >= end) return false;
      const latest = addDays(target.deadline, -1 - d.lagDays);
      const start = projects.get(d.predecessorProjectId)?.startDate;
      return dependencySources(inputs, d).some((source) => {
        if (source.teamId === team.id || !start) return false;
        const resources = dailyResources.get(source.teamId)!;
        let available = 0;
        for (let index = 0; index < days.length && days[index]! <= latest; index++) {
          if (days[index]! < start) continue;
          for (const r of resources[index]!) available += r.personWeeks;
        }
        return source.personWeeks - available > epsilon * Math.max(1, source.personWeeks);
      });
    });
    let high = 1;
    const succeeds = (fte: number) => due(simulate(fte)).every((r) => r.onTime);
    while (!blockedHandoff && high <= 1024 && !succeeds(high)) high *= 2;
    if (blockedHandoff || high > 1024) {
      staffingGaps.push({
        teamId: team.id,
        additionalFte: null,
        roundedHires: null,
        earliestStart,
        feasible: false,
        reason:
          'No feasible result from adding capacity to this team alone. Review predecessor handoffs, effort, dates, and hiring assumptions (search limit: 1,024 FTE).',
      });
      continue;
    }
    let low = 0;
    let fte: number;
    if (correctedAccruals) {
      // Search the actual proposal grid. A continuous approximation just above
      // a tenth would otherwise round up to an unnecessary additional tenth.
      let upperTenths = high * 10;
      while (upperTenths - low > 1) {
        const mid = Math.floor((low + upperTenths) / 2);
        if (succeeds(mid / 10)) upperTenths = mid;
        else low = mid;
      }
      fte = upperTenths / 10;
    } else {
      for (let i = 0; i < 20; i++) {
        const mid = (low + high) / 2;
        if (succeeds(mid)) high = mid;
        else low = mid;
      }
      fte = Math.ceil(high * 10 - epsilon) / 10;
    }
    staffingGaps.push({
      teamId: team.id,
      additionalFte: fte,
      roundedHires: Math.ceil(fte),
      earliestStart,
      feasible: true,
    });
  }
  const costLines: CostLine[] = [...costAccumulator.values()].map(({ line, amount }) => {
    const rate = line.currency === 'USD' ? 1 : a.fx[line.month]?.[line.currency];
    if (rate === undefined)
      warn(
        'MISSING_FX',
        `Missing ${line.currency} → USD rate for ${line.month}. Totals are incomplete.`,
      );
    const divisor = correctedAccruals ? 12 * daysInMonth(line.month + '-01') : 1;
    return {
      ...line,
      sourceAmount: amount?.div(divisor).toDecimalPlaces(6).toNumber() ?? null,
      usd:
        amount === null || rate === undefined
          ? null
          : amount.mul(rate).div(divisor).toDecimalPlaces(2).toNumber(),
    };
  });
  let cumulative = new Decimal(0);
  const capacity = [...capacityMap.values()].map((c) => ({
    ...c,
    fte: exactClosing ? (teamFte.get(c)?.toNumber() ?? 0) : rounded(c.fte),
    personWeeks: rounded(c.personWeeks),
    usedPersonWeeks: rounded(c.usedPersonWeeks),
  }));
  const monthlyCosts = months.map((month) => {
    const lines = costLines.filter((c) => c.month === month);
    let total = new Decimal(0);
    const categories: Partial<Record<CostCategory, number>> = {};
    for (const line of lines)
      if (line.usd !== null) {
        total = total.add(line.usd);
        categories[line.category] = new Decimal(categories[line.category] ?? 0)
          .add(line.usd)
          .toNumber();
      }
    cumulative = cumulative.add(total);
    const caps = capacity.filter((c) => c.month === month);
    return {
      month,
      total: total.toNumber(),
      cumulative: cumulative.toNumber(),
      complete: lines.every((l) => l.usd !== null),
      headcount: caps.reduce((n, c) => n + c.headcount, 0),
      fte: exactClosing
        ? (organizationFte.get(month)?.toNumber() ?? 0)
        : rounded(caps.reduce((n, c) => n + c.fte, 0)),
      categories,
    };
  });
  return {
    version,
    capacity,
    delivery,
    staffingGaps,
    monthlyCosts,
    costLines,
    warnings,
    resourceCapacity: [...resourceCapacityMap.values()].map((r) => ({
      ...r,
      personWeeks: rounded(r.personWeeks, 8),
    })),
    resourceUsage: resourceUsage.map((r) => ({ ...r, personWeeks: rounded(r.personWeeks, 8) })),
    milestones: summarizeMilestones(inputs, checkpoints),
  };
}

/** Read-only reviews retain their calculation version; editable plans use the current model. */
export function calculateScenarioForecast(scenario: Scenario): Forecast {
  return calculateForecast(scenario.inputs, {
    version: scenarioEngineVersion(scenario),
  });
}
