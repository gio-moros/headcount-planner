import Decimal from 'decimal.js';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { AssumptionsNotice } from '../ui/AssumptionsNotice';
import { usePlanner } from '../data/PlannerContext';
import { spendingDifference } from '../domain/comparison';
import { ENGINE_VERSION } from '../domain/versions';
import { useForecastBatch } from '../data/useForecastBatch';
import { ForecastProgress } from '../ui/ForecastProgress';
import { applyWhatIf, estimateCase, projectEconomics, type WhatIfChange } from '../domain/planning';
import { projectPlanSummary, projectsAtRisk } from '../domain/projectPlanning';
import { addDays, daysBetween } from '../domain/dates';
import type { ScenarioInputs } from '../domain/types';
import { exportWorkbook } from '../domain/transfers';
import { Banner, Button, DataTable, FormDialog, T, type FormConfig } from '../ui/primitives';
import { financialMoney, styles } from '../ui/theme';
type Preview = {
  sourceId: string;
  revision: number;
  inputs: ScenarioInputs;
  change: WhatIfChange;
};
export default function WhatIf() {
  const { scenario } = usePlanner();
  return scenario ? <ScenarioWhatIf key={scenario.id} /> : null;
}
function ScenarioWhatIf() {
  const params = useLocalSearchParams<{ teamId?: string; projectId?: string }>();
  const { scenario, forecast, canCreate, saving, createAlternative } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [estimates, setEstimates] = useState<{
    revision: number;
    rows: { name: string; inputs: ScenarioInputs }[];
  } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const stale = preview?.sourceId !== scenario?.id || preview?.revision !== scenario?.revision;
  const baselineTasks = useMemo(
    () =>
      scenario && forecast && forecast.version !== ENGINE_VERSION
        ? [{ inputs: scenario.inputs, version: ENGINE_VERSION }]
        : [],
    [scenario, forecast],
  );
  const current = useForecastBatch(baselineTasks);
  const previewTasks = useMemo(
    () => (preview && !stale ? [{ inputs: preview.inputs, version: ENGINE_VERSION }] : []),
    [preview, stale],
  );
  const projection = useForecastBatch(previewTasks);
  const projected = projection.forecasts?.[0];
  const rangeTasks = useMemo(
    () =>
      estimates && estimates.revision === scenario?.revision
        ? estimates.rows.map(({ inputs }) => ({ inputs, version: ENGINE_VERSION, staffing: false }))
        : [],
    [estimates, scenario?.revision],
  );
  const ranges = useForecastBatch(rangeTasks);
  const cases =
    estimates && rangeTasks.length && ranges.forecasts
      ? estimates.rows.map((row, i) => ({ ...row, forecast: ranges.forecasts![i]! }))
      : null;
  const previewCosts = useMemo(
    () =>
      new Map(
        preview && projected
          ? projectEconomics(preview.inputs, projected).map((row) => [row.project.id, row] as const)
          : [],
      ),
    [preview, projected],
  );
  if (!scenario || !forecast) return null;
  if (!current.forecasts)
    return <ForecastProgress label="Recalculating on the current model…" {...current} />;
  const s = scenario.inputs;
  const f = current.forecasts[0] ?? forecast;
  const defaults: WhatIfChange = {
    teamId: s.teams.some((team) => team.id === params.teamId) ? params.teamId : '',
    projectId: s.projects.some((project) => project.id === params.projectId && !project.archived)
      ? params.projectId
      : '',
    hires: 0,
    role: 'Software engineer',
    salary: null,
    currency: 'USD',
    hireDate: addDays(
      s.assumptions.statusDate ?? s.assumptions.startDate,
      s.assumptions.hiringLeadDays,
    ),
    rampDays: s.assumptions.rampDays,
    scopePercent: 100,
    deadlineShift: 0,
    hireDelay: 0,
    priority: null,
  };
  const configure = () =>
    setForm({
      title: 'Preview a planning change',
      subtitle:
        'Uses an independent copy of this scenario. Team filters scope effort and hiring; project filters scope effort, priority, and target changes. Date shifts use calendar days.',
      initial: {
        ...(preview?.change ?? defaults),
        salary: preview?.change.salary ?? '',
        priority: preview?.change.priority ?? '',
        employerPercent: preview?.change.employerPercent ?? 0,
        bonusPercent: preview?.change.bonusPercent ?? 0,
        annualBenefits: preview?.change.annualBenefits ?? 0,
        recruitingCost: preview?.change.recruitingCost ?? 0,
        equipmentCost: preview?.change.equipmentCost ?? 0,
      },
      fields: [
        {
          key: 'teamId',
          label: 'Team',
          type: 'select',
          options: [
            { label: 'All teams (select one to add hires)', value: '' },
            ...s.teams.map((t) => ({ label: t.name, value: t.id })),
          ],
        },
        {
          key: 'projectId',
          label: 'Project',
          type: 'select',
          options: [
            { label: 'All active projects', value: '' },
            ...s.projects.filter((p) => !p.archived).map((p) => ({ label: p.name, value: p.id })),
          ],
        },
        {
          key: 'scopePercent',
          label: 'Remaining effort (% of current)',
          type: 'number',
          required: true,
          hint: '100 keeps effort; 80 reduces it by 20%.',
          section: 'Scope and priorities',
        },
        { key: 'priority', label: 'New priority (blank keeps current)', type: 'number' },
        {
          key: 'deadlineShift',
          label: 'Shift target dates by days',
          type: 'number',
          required: true,
          hint: 'Positive delays the project target and its open milestones; negative brings them forward.',
        },
        {
          key: 'hireDelay',
          label: 'Shift existing planned hires by days',
          type: 'number',
          required: true,
          section: 'Hiring timing',
          hint: 'Fixed assignment dates, leave and compensation change dates stay as entered; review them after a timing change.',
        },
        { key: 'hires', label: 'Additional full-time positions', type: 'number', required: true },
        { key: 'role', label: 'New position role', required: true, hide: (v) => !Number(v.hires) },
        {
          key: 'hireDate',
          label: 'New hires start',
          type: 'date',
          required: true,
          hide: (v) => !Number(v.hires),
        },
        {
          key: 'rampDays',
          label: 'New hire ramp-up days',
          type: 'number',
          required: true,
          hide: (v) => !Number(v.hires),
        },
        {
          key: 'currency',
          label: 'New hire compensation currency',
          required: true,
          hide: (v) => !Number(v.hires),
        },
        {
          key: 'salary',
          label: 'Annual salary per full-time hire',
          type: 'number',
          hide: (v) => !Number(v.hires),
          hint: 'Blank produces an incomplete-cost warning.',
        },
        {
          key: 'employerPercent',
          label: 'Employer contributions (%)',
          type: 'number',
          hide: (v) => !Number(v.hires),
          hint: 'User assumption; zero means no additional employer cost is included.',
        },
        { key: 'bonusPercent', label: 'Bonus (%)', type: 'number', hide: (v) => !Number(v.hires) },
        {
          key: 'annualBenefits',
          label: 'Annual benefits per hire',
          type: 'number',
          hide: (v) => !Number(v.hires),
        },
        {
          key: 'recruitingCost',
          label: 'One-time recruiting cost per hire',
          type: 'number',
          hide: (v) => !Number(v.hires),
        },
        {
          key: 'equipmentCost',
          label: 'One-time equipment cost per hire',
          type: 'number',
          hide: (v) => !Number(v.hires),
        },
      ],
      submitLabel: 'Calculate preview',
      save: async (v) => {
        const change: WhatIfChange = {
          teamId: v.teamId || undefined,
          projectId: v.projectId || undefined,
          hires: Number(v.hires),
          role: v.role,
          currency: v.currency.trim().toUpperCase(),
          salary: v.salary === '' || v.salary == null ? null : Number(v.salary),
          hireDate: v.hireDate,
          rampDays: Number(v.rampDays),
          scopePercent: Number(v.scopePercent),
          deadlineShift: Number(v.deadlineShift),
          hireDelay: Number(v.hireDelay),
          priority: v.priority === '' || v.priority == null ? null : Number(v.priority),
          employerPercent: Number(v.employerPercent ?? 0),
          bonusPercent: Number(v.bonusPercent ?? 0),
          annualBenefits: Number(v.annualBenefits ?? 0),
          recruitingCost: Number(v.recruitingCost ?? 0),
          equipmentCost: Number(v.equipmentCost ?? 0),
        };
        const inputs = applyWhatIf(s, change);
        setPreview({
          sourceId: scenario.id,
          revision: scenario.revision,
          inputs,
          change,
        });
        setError('');
      },
    });
  const evaluateRanges = () => {
    setEstimates({
      revision: scenario.revision,
      rows: (['optimistic', 'expected', 'pessimistic'] as const).map((name) => ({
        name,
        inputs: estimateCase(s, name),
      })),
    });
  };
  const difference =
    projected && preview
      ? spendingDifference(
          f.monthlyCosts.at(-1)?.cumulative ?? 0,
          projected.monthlyCosts.at(-1)?.cumulative ?? 0,
          {
            complete:
              f.monthlyCosts.every((m) => m.complete) &&
              projected.monthlyCosts.every((m) => m.complete),
            sameVersion: f.version === projected.version,
            confirmed: s.assumptions.confirmed && preview.inputs.assumptions.confirmed,
          },
        )
      : null;
  return (
    <View style={{ gap: 24 }}>
      {!!error && <Banner error>{error}</Banner>}
      <AssumptionsNotice scenario={scenario} />
      {forecast.version !== f.version && (
        <Banner>
          For this what-if comparison, both the current inputs and the preview use calculation
          version {f.version}. The saved review retains version {forecast.version} and stays
          unchanged.
        </Banner>
      )}
      <View style={[styles.card, { gap: 16 }]}>
        <T style={styles.sectionTitle}>Compare a change before committing</T>
        <T style={styles.subtitle}>
          Test scope, priorities, dates, and hiring together. The preview uses the same scheduling
          and financial engine as the saved plan, including dependencies and role constraints.
        </T>
        <View style={styles.wrap}>
          <Button onPress={configure}>{preview ? 'Adjust preview' : 'Configure what-if'}</Button>
          {preview && (
            <Button variant="ghost" onPress={() => setPreview(null)}>
              Discard preview
            </Button>
          )}
        </View>
        {preview && !stale && !projected && (
          <ForecastProgress label="Calculating preview…" {...projection} />
        )}
        {preview && stale && (
          <Banner>
            The source plan changed. Recalculate this preview before saving or exporting.
          </Banner>
        )}
        {preview && projected && difference && !stale && (
          <>
            <T style={styles.caption}>
              {preview.change.hires} additional positions · {preview.change.scopePercent}% remaining
              scope · targets {preview.change.deadlineShift >= 0 ? '+' : ''}
              {preview.change.deadlineShift} days · existing planned hires{' '}
              {preview.change.hireDelay >= 0 ? '+' : ''}
              {preview.change.hireDelay} days. Priority: {preview.change.priority ?? 'unchanged'}.
            </T>
            <DataTable
              minWidth={790}
              columns={[
                { label: 'Measure' },
                { label: 'Current plan' },
                { label: 'Preview' },
                { label: 'Difference' },
              ]}
              rows={[
                [
                  'Known horizon expense',
                  financialMoney(f.monthlyCosts.at(-1)?.cumulative ?? 0),
                  financialMoney(projected.monthlyCosts.at(-1)?.cumulative ?? 0),
                  difference.comparableDelta === null
                    ? difference.comparisonStatus
                    : financialMoney(difference.comparableDelta),
                ],
                [
                  'Month-end headcount (last month)',
                  f.monthlyCosts.at(-1)?.headcount ?? 0,
                  projected.monthlyCosts.at(-1)?.headcount ?? 0,
                  (projected.monthlyCosts.at(-1)?.headcount ?? 0) -
                    (f.monthlyCosts.at(-1)?.headcount ?? 0),
                ],
                [
                  'Projects at risk',
                  projectsAtRisk(f).size,
                  projectsAtRisk(projected).size,
                  projectsAtRisk(projected).size - projectsAtRisk(f).size,
                ],
              ]}
            />
            {difference.comparisonStatus === 'Missing costs' && (
              <Banner>
                Current or preview costs are incomplete. Set missing compensation or monthly
                exchange rates to calculate the expense difference.
              </Banner>
            )}
            <DataTable
              minWidth={950}
              columns={[
                { label: 'Project', flex: 1.5 },
                { label: 'Current completion' },
                { label: 'Preview completion' },
                { label: 'Calendar-day change' },
                { label: 'Preview allocated cost' },
              ]}
              rows={preview.inputs.projects
                .filter((p) => !p.archived)
                .map((p) => {
                  const before = s.projects.find((x) => x.id === p.id)!;
                  const a = projectPlanSummary(s, f, before).completionDate;
                  const b = projectPlanSummary(preview.inputs, projected, p).completionDate;
                  const allocation = previewCosts.get(p.id)!;
                  return [
                    p.name,
                    a ?? 'Unresolved',
                    b ?? 'Unresolved',
                    a && b ? daysBetween(a, b) : '—',
                    allocation.complete
                      ? financialMoney(allocation.cost)
                      : allocation.cost
                        ? financialMoney(allocation.cost) + ' · partial'
                        : 'Unpriced',
                  ];
                })}
            />
            <View style={styles.wrap}>
              <Button
                disabled={!canCreate || saving || stale}
                onPress={() =>
                  setForm({
                    title: 'Save independent alternative',
                    initial: { name: `${scenario.name} — alternative` },
                    fields: [{ key: 'name', label: 'Scenario name', required: true }],
                    save: async (v) =>
                      createAlternative(v.name, preview.inputs, preview.sourceId, preview.revision),
                  })
                }
              >
                Save as new scenario
              </Button>
              <Button
                variant="secondary"
                disabled={busy || stale}
                onPress={() => {
                  setBusy(true);
                  void exportWorkbook(
                    {
                      ...scenario,
                      kind: 'plan',
                      snapshotEngineVersion: null,
                      inputs: preview.inputs,
                      name: `${scenario.name} what-if preview`,
                    },
                    projected,
                  )
                    .catch((e) => setError(e.message))
                    .finally(() => setBusy(false));
                }}
              >
                Export preview workbook
              </Button>
            </View>
            {!!projected.warnings.length && (
              <View style={{ gap: 6 }}>
                {projected.warnings.slice(0, 12).map((w, i) => (
                  <T key={i} style={styles.caption}>
                    {w.message}
                  </T>
                ))}
              </View>
            )}
          </>
        )}
      </View>
      <View style={[styles.card, { gap: 16 }]}>
        <T style={styles.sectionTitle}>Effort sensitivity ranges</T>
        <T style={styles.subtitle}>
          Compare optimistic, expected, and pessimistic remaining effort. Set ranges under Planning
          review → Effort & role. An estimate with no range uses its expected effort in every case.
          These are scenarios, not probability or confidence intervals.
        </T>
        {rangeTasks.length > 0 && !ranges.forecasts ? (
          <>
            <ForecastProgress label="Calculating estimate cases…" {...ranges} />
            <Button variant="secondary" onPress={() => setEstimates(null)}>
              Cancel comparison
            </Button>
          </>
        ) : (
          <Button variant="secondary" onPress={evaluateRanges}>
            Compare estimate cases
          </Button>
        )}
        {estimates && estimates.revision !== scenario.revision && (
          <Banner>The plan changed. Recalculate the effort cases.</Banner>
        )}
        {cases && (
          <>
            <DataTable
              minWidth={900}
              columns={[
                { label: 'Project', flex: 1.5 },
                ...cases.map((r) => ({ label: `${r.name} completion` })),
              ]}
              rows={s.projects
                .filter((p) => !p.archived)
                .map((p) => [
                  p.name,
                  ...cases.map(
                    (r) =>
                      projectPlanSummary(r.inputs, r.forecast, p).completionDate ?? 'Unresolved',
                  ),
                ])}
            />
            <DataTable
              minWidth={750}
              columns={[
                { label: 'Case' },
                { label: 'Known horizon expense' },
                { label: 'Project-allocated cost' },
                { label: 'Cost completeness' },
              ]}
              rows={cases.map((r) => [
                r.name,
                financialMoney(r.forecast.monthlyCosts.at(-1)?.cumulative ?? 0),
                financialMoney(
                  projectEconomics(r.inputs, r.forecast)
                    .reduce((n, e) => n.add(e.cost), new Decimal(0))
                    .toNumber(),
                ),
                r.forecast.monthlyCosts.every((m) => m.complete) ? 'Complete' : 'Incomplete',
              ])}
            />
            <T style={styles.caption}>
              Staffing stays fixed across these cases, so total payroll may be identical while
              delivery and project cost allocations change. Beyond-horizon work is not assigned a
              speculative completion date or cost.
            </T>
          </>
        )}
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </View>
  );
}
