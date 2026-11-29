import React, { useState } from 'react';
import { View } from 'react-native';
import { financialPeriods } from '../domain/financialPeriods';
import { ArrowDownToLine, Plus } from 'lucide-react-native';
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
import { money, number, styles } from '../ui/theme';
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
  const rows = financialPeriods(f, period, team);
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
            'Month-end headcount': r.headcount,
            'Month-end FTE': r.fte,
            'Known expense USD': r.total,
            'Cumulative known USD': r.cumulative,
            Complete: r.complete ? 'Yes' : 'No',
            ...r.categories,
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
        description="A complete engineering expense forecast, from compensation to cloud costs."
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
      {f.warnings.filter((w) => w.code === 'MISSING_FX' || w.code === 'MISSING_COMPENSATION')
        .length > 0 && (
        <Banner error>
          Forecast incomplete. The table shows known costs only.{' '}
          {f.warnings
            .filter((w) => w.code === 'MISSING_FX' || w.code === 'MISSING_COMPENSATION')
            .slice(0, 3)
            .map((w) => w.message)
            .join(' ')}
        </Banner>
      )}
      <View
        style={[
          styles.row,
          { justifyContent: 'space-between', marginBottom: 18, flexWrap: 'wrap' },
        ]}
      >
        <View style={styles.row}>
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
        <T style={styles.caption}>USD · Accrual basis · Headcount & FTE at period-end</T>
      </View>
      <T style={[styles.caption, { marginBottom: 12 }]}>
        Table CSV follows the selected period and team. Monthly detail CSV lists individual position
        and expense charges for that team across the forecast horizon.
      </T>
      <View style={[styles.card, { padding: 0, overflow: 'hidden', marginBottom: 28 }]}>
        <DataTable
          minWidth={view === 'summary' ? 800 : 1550}
          columns={
            view === 'summary'
              ? [
                  { label: 'Period' },
                  { label: 'Headcount' },
                  { label: 'FTE' },
                  { label: 'Expense USD', flex: 1.3 },
                  { label: 'Cumulative USD', flex: 1.3 },
                  { label: 'Completeness' },
                ]
              : [
                  { label: 'Period', width: 110 },
                  ...COST_CATEGORIES.map((c) => ({ label: c, width: 135 })),
                  { label: 'Total', width: 130 },
                ]
          }
          rows={rows.map((r) =>
            view === 'summary'
              ? [
                  r.label,
                  r.headcount,
                  number(r.fte),
                  money(r.total),
                  money(r.cumulative),
                  <Chip tone={r.complete ? 'green' : 'amber'}>
                    {r.complete ? 'Complete' : 'Known costs only'}
                  </Chip>,
                ]
              : [
                  r.label,
                  ...COST_CATEGORIES.map((c) => money(r.categories[c] ?? 0)),
                  money(r.total),
                ],
          )}
        />
      </View>
      <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 16 }]}>
        <View>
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
