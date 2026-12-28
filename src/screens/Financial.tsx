import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import {
  categoryAmount,
  financialPeriodFields,
  financialPeriods,
  withCumulativeStatus,
  type FinancialPeriod,
} from '../domain/financialPeriods';
import { ArrowDownToLine, Plus } from 'lucide-react-native';
import { AssumptionsNotice } from '../ui/AssumptionsNotice';
import { usePlanner } from '../data/PlannerContext';
import { sortedTeams, teamLabel } from '../domain/teams';
import { COST_CATEGORIES } from '../domain/types';
import {
  costDetailRows,
  csvString,
  download,
  exportWorkbook,
  scenarioExportContext,
} from '../domain/transfers';
import { FinancialTable } from '../ui/FinancialTable';
import { financialMoney, formatFte, styles } from '../ui/theme';
import {
  Banner,
  Button,
  Chip,
  DataTable,
  Empty,
  FormDialog,
  PageHeading,
  T,
  type FormConfig,
} from '../ui/primitives';
import { Select } from '../ui/Select';
import { expenseForm } from '../ui/forms';
export default function Financial() {
  const { scenario } = usePlanner();
  return scenario ? <ScenarioFinancial key={scenario.id} /> : null;
}
function ScenarioFinancial() {
  const { scenario, forecast, canEdit, update } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [period, setPeriod] = useState('month');
  const [selectedTeam, setTeam] = useState('all');
  const [view, setView] = useState('summary');
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  if (!scenario || !forecast) return null;
  const s = scenario.inputs,
    f = forecast;
  const team =
    selectedTeam === 'shared' || s.teams.some((t) => t.id === selectedTeam) ? selectedTeam : 'all';
  const scope =
    team === 'all'
      ? 'All teams'
      : team === 'shared'
        ? 'Shared costs'
        : teamLabel(s.teams.find((t) => t.id === team)!);
  const frequency = period === 'month' ? 'Monthly' : period === 'quarter' ? 'Quarterly' : 'Annual';
  const rows = withCumulativeStatus(financialPeriods(f, period, team));
  const periodLabel = (row: FinancialPeriod) => {
    const { from, through, months, expectedMonths, fullPeriod } = row.coverage;
    if (period === 'month') return row.label;
    return (
      <View style={{ gap: 3 }}>
        <T style={styles.label}>{row.label}</T>
        <T style={styles.caption}>{from === through ? from : `${from} – ${through}`}</T>
        {!fullPeriod && <Chip tone="amber">{`${months} of ${expectedMonths} months`}</Chip>}
      </View>
    );
  };
  const unpriced = f.costLines.filter(
    (line) =>
      line.usd === null &&
      (team === 'all' || (team === 'shared' ? line.teamId === null : line.teamId === team)),
  );
  const issues = new Set<string>();
  for (const line of unpriced) {
    if (line.sourceAmount === null) {
      const position = s.positions.find((item) => item.id === line.sourceId);
      issues.add(`Missing compensation for ${position?.name || position?.role || line.sourceId}.`);
    }
    if (line.currency !== 'USD' && s.assumptions.fx[line.month]?.[line.currency] === undefined)
      issues.add(`Missing ${line.currency} → USD rate for ${line.month}.`);
  }
  const exportFile = async () => {
    setExporting(true);
    setError('');
    try {
      await exportWorkbook(scenario, f);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };
  const exportFiltered = () => {
    setError('');
    try {
      download(
        csvString(
          rows.map((r) => ({
            Period: r.label,
            ...financialPeriodFields(r, f.version),
            ...scenarioExportContext(scenario, f),
            'Team scope ID': team,
            'Team scope':
              team === 'all'
                ? 'All teams'
                : team === 'shared'
                  ? 'Shared costs'
                  : s.teams.find((t) => t.id === team)!.name,
            'Period aggregation': period,
          })),
        ),
        `${scenario.name}-financial-forecast.csv`,
        'text/csv',
      );
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <>
      <PageHeading
        eyebrow="Financial outlook"
        title="Every seat. Every dollar."
        description="Review engineering expenses by team, period, and cost category."
        actions={
          <>
            <Button variant="secondary" onPress={exportFiltered}>
              Export table CSV
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                try {
                  const detail = costDetailRows(scenario, f, team);
                  if (!detail.length) {
                    setError('No monthly cost lines are available for the selected team scope.');
                    return;
                  }
                  setError('');
                  download(
                    csvString(detail),
                    `${scenario.name.replace(/[^a-z0-9-]/gi, '-')}-monthly-cost-detail.csv`,
                    'text/csv',
                  );
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Export monthly detail CSV
            </Button>
            <Button icon={ArrowDownToLine} disabled={exporting} onPress={exportFile}>
              {exporting ? 'Exporting…' : 'Export full workbook'}
            </Button>
          </>
        }
      />
      {!!error && <Banner error>{error}</Banner>}
      <AssumptionsNotice scenario={scenario} />
      {rows.some((row) => !row.complete) && (
        <Banner error>
          Forecast incomplete. The table shows known costs only. Check the monthly detail for
          missing compensation or exchange rates. Cumulative amounts stay incomplete after the first
          unpriced period. {[...issues].slice(0, 3).join(' ')}
          {issues.size > 3
            ? ` Plus ${issues.size - 3} more. Export monthly detail to review all missing costs.`
            : ''}
        </Banner>
      )}
      <View
        style={[
          styles.row,
          { justifyContent: 'space-between', marginBottom: 18, flexWrap: 'wrap' },
        ]}
      >
        <View style={[styles.row, { flexWrap: 'wrap', flexShrink: 1 }]}>
          <Select
            label="Financial period"
            value={period}
            onChange={setPeriod}
            options={[
              { label: 'Monthly', value: 'month' },
              { label: 'Quarterly', value: 'quarter' },
              { label: 'Annual', value: 'year' },
            ]}
          />
          <Select
            label="Financial team filter"
            value={team}
            onChange={setTeam}
            options={[
              { label: 'All teams', value: 'all' },
              { label: 'Shared costs', value: 'shared' },
              ...sortedTeams(s.teams).map((t) => ({ label: teamLabel(t), value: t.id })),
            ]}
          />
          <Select
            label="Financial table view"
            value={view}
            onChange={setView}
            options={[
              { label: 'Summary', value: 'summary' },
              { label: 'Cost categories', value: 'categories' },
            ]}
          />
        </View>
        <T style={styles.caption}>
          USD · Accrual basis · Headcount & FTE at last covered month-end
        </T>
      </View>
      <T style={[styles.caption, { marginBottom: 12 }]}>
        Table CSV follows the selected period and team. Monthly detail CSV lists individual position
        and expense charges for that team across the forecast horizon.
      </T>
      {Platform.OS === 'web' && view === 'categories' && (
        <T style={[styles.caption, { marginBottom: 12 }]}>
          Focus the table and use ← or → to scroll. Home and End jump to the first and last columns.
        </T>
      )}
      {rows.some((row) => !row.coverage.fullPeriod) && (
        <Banner>
          The forecast covers only part of a calendar {period === 'year' ? 'year' : 'quarter'}.
          Totals include only the months shown. Pricing status applies to those months.
        </Banner>
      )}
      <View style={[styles.card, { padding: 0, overflow: 'hidden', marginBottom: 28 }]}>
        <FinancialTable
          key={JSON.stringify([period, team, view])}
          label={`${frequency} ${view === 'summary' ? 'summary' : 'cost categories'} · ${scope} · USD`}
          minWidth={view === 'summary' ? 950 : 1850}
          columns={
            view === 'summary'
              ? [
                  { label: 'Period', width: period === 'month' ? 110 : 162 },
                  { label: 'Headcount' },
                  { label: 'FTE' },
                  { label: 'Expense USD', flex: 1.3 },
                  { label: 'Cumulative USD', flex: 1.3 },
                  { label: 'Pricing', width: 150 },
                ]
              : [
                  { label: 'Period', width: period === 'month' ? 110 : 162 },
                  ...COST_CATEGORIES.map((c) => ({ label: c, width: 135 })),
                  { label: 'Total', width: 145 },
                  { label: 'Pricing', width: 150 },
                ]
          }
          rows={rows.map((r) =>
            view === 'summary'
              ? [
                  periodLabel(r),
                  r.headcount,
                  formatFte(r.fte),
                  financialMoney(r.total),
                  r.cumulativeComplete
                    ? financialMoney(r.cumulative)
                    : financialMoney(r.cumulative) + ' · partial',
                  <Chip tone={r.complete ? 'green' : 'amber'}>
                    {r.complete ? 'Complete' : 'Known costs only'}
                  </Chip>,
                ]
              : [
                  periodLabel(r),
                  ...COST_CATEGORIES.map((c) => {
                    const amount = categoryAmount(r, c);
                    if (amount === null) return 'Unpriced';
                    return (
                      financialMoney(amount) + (r.coverage.missing.includes(c) ? ' · partial' : '')
                    );
                  }),
                  financialMoney(r.total),
                  <Chip tone={r.complete ? 'green' : 'amber'}>
                    {r.complete ? 'Complete' : 'Known costs only'}
                  </Chip>,
                ],
          )}
        />
      </View>
      <View
        style={[
          styles.row,
          { justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap' },
        ]}
      >
        <View style={{ flex: 1, minWidth: 230 }}>
          <T style={styles.sectionTitle}>Additional expenses</T>
          <T style={[styles.caption, { marginTop: 5 }]}>
            Monthly expenses are prorated. One-time expenses are charged on their start date.
          </T>
        </View>
        <Button icon={Plus} disabled={!canEdit} onPress={() => setForm(expenseForm(s, update))}>
          Add expense
        </Button>
      </View>
      <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
        {s.expenses.length ? (
          <DataTable
            label="Additional expenses"
            minWidth={850}
            columns={[
              { label: 'Expense', flex: 1.4 },
              { label: 'Team' },
              { label: 'Category' },
              { label: 'Amount' },
              { label: 'Frequency' },
              { label: 'Actions', width: 135 },
            ]}
            rows={s.expenses.map((e) => [
              e.name,
              s.teams.find((t) => t.id === e.teamId)?.name ?? 'Shared',
              e.category,
              `${e.amount.toLocaleString()} ${e.currency}`,
              e.cadence,
              <View style={[styles.row, { gap: 2 }]}>
                <Button
                  variant="ghost"
                  small
                  disabled={!canEdit}
                  onPress={() => setForm(expenseForm(s, update, e))}
                >
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  small
                  disabled={!canEdit}
                  onPress={() =>
                    setForm({
                      title: 'Remove expense?',
                      subtitle: `${e.name} will be removed from this scenario.`,
                      initial: {},
                      fields: [],
                      submitLabel: 'Remove expense',
                      save: async () =>
                        update((d) => {
                          d.expenses = d.expenses.filter((x) => x.id !== e.id);
                        }),
                    })
                  }
                >
                  Remove
                </Button>
              </View>,
            ])}
          />
        ) : (
          <Empty
            title="Account for the rest"
            description="Add recruiting, software, equipment, cloud infrastructure, and other engineering expenses."
          />
        )}
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
