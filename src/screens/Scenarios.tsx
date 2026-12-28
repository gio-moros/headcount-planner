import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { ArrowDownToLine, Check, Copy, LockKeyhole, Plus } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { calculateScenarioForecast, ENGINE_VERSION } from '../domain/forecast';
import { compareScenarios } from '../domain/comparison';
import {
  comparisonDeliveryRows,
  comparisonSummaryRows,
  csvString,
  download,
  exportWorkbook,
} from '../domain/transfers';
import { colors, money, number, styles } from '../ui/theme';
import {
  Banner,
  Button,
  Chip,
  DataTable,
  FormDialog,
  PageHeading,
  T,
  type FormConfig,
} from '../ui/primitives';
import { Select } from '../ui/Select';
export default function Scenarios() {
  const {
    scenario,
    scenarios,
    forecast,
    clone,
    create,
    rename,
    canCreate,
    canEdit,
    selectScenario,
  } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [csvView, setCsvView] = useState('summary');
  const calculations = useMemo(
    () =>
      scenarios.map((s) => ({
        scenario: s,
        forecast: s === scenario && forecast ? forecast : calculateScenarioForecast(s),
      })),
    [scenarios, scenario, forecast],
  );
  if (!scenario || !forecast) return null;
  const comparison = compareScenarios(scenario.id, calculations);
  const commonMonths = comparison.months;
  const copy = (snapshot: boolean) =>
    setForm({
      title: snapshot ? 'Create a review snapshot' : 'Create an independent scenario',
      subtitle: snapshot
        ? 'This copy is read-only. Duplicate it later to create an editable plan.'
        : `The copy includes all inputs and assumptions and uses calculation engine ${ENGINE_VERSION}. Changes never flow back to the source.`,
      fields: [{ key: 'name', label: 'Scenario name', required: true }],
      initial: { name: `${scenario.name} ${snapshot ? 'review' : 'alternative'}` },
      submitLabel: snapshot ? 'Create snapshot' : 'Duplicate scenario',
      save: async (v) => clone(v.name, snapshot),
    });
  return (
    <>
      <PageHeading
        eyebrow="Explore the alternatives"
        title="Different paths. Clear tradeoffs."
        description="Compare plans without changing your baseline. Capture a snapshot when it’s time to review."
        actions={
          <>
            <Button
              variant="secondary"
              icon={Plus}
              disabled={!canCreate}
              onPress={() =>
                setForm({
                  title: 'Create a blank plan',
                  subtitle:
                    'Start with empty teams, projects, and costs. No sample compensation or exchange rates are included.',
                  initial: { name: 'New plan' },
                  fields: [{ key: 'name', label: 'Scenario name', required: true }],
                  submitLabel: 'Create blank plan',
                  save: async (v) => create(v.name),
                })
              }
            >
              Blank plan
            </Button>
            <Button
              variant="secondary"
              icon={LockKeyhole}
              disabled={!canCreate}
              onPress={() => copy(true)}
            >
              Create snapshot
            </Button>
            <Button icon={Copy} disabled={!canCreate} onPress={() => copy(false)}>
              Duplicate scenario
            </Button>
          </>
        }
      />
      <View style={[styles.wrap, { marginBottom: 28 }]}>
        {comparison.rows.map(({ scenario: s, forecast: f, totalCost }) => (
          <View
            key={s.id}
            style={[
              styles.card,
              {
                flex: 1,
                minWidth: 270,
                maxWidth: 410,
                borderColor: s.id === scenario.id ? colors.accent : colors.line,
                gap: 16,
              },
            ]}
          >
            <View style={[styles.row, { justifyContent: 'space-between' }]}>
              <Chip tone={s.kind === 'snapshot' ? 'neutral' : 'green'}>
                {s.kind === 'snapshot' ? 'Read-only snapshot' : 'Editable plan'}
              </Chip>
              {s.id === scenario.id && <Check size={17} color={colors.accent} />}
            </View>
            <T style={styles.sectionTitle}>{s.name}</T>
            <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 30, letterSpacing: -1 }}>
              {money(totalCost, true)}
            </T>
            <T style={styles.caption}>
              {s.inputs.assumptions.horizonMonths} months · {s.inputs.assumptions.startDate} · USD
              {f.monthlyCosts.some((m) => !m.complete) ? ' · incomplete' : ''}
            </T>
            <View style={[styles.row, { justifyContent: 'space-between' }]}>
              <T style={styles.caption}>
                Revision {s.revision} · Engine {f.version}
              </T>
              <Button variant="secondary" small onPress={() => selectScenario(s.id)}>
                {s.id === scenario.id ? 'Selected' : 'Open scenario'}
              </Button>
            </View>
          </View>
        ))}
      </View>
      <View
        style={[
          styles.row,
          { justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap' },
        ]}
      >
        <View>
          <T style={styles.sectionTitle}>Scenario comparison</T>
          <T style={[styles.caption, { marginTop: 6 }]}>
            {commonMonths.length
              ? `Comparable spend: ${commonMonths[0]} to ${commonMonths[commonMonths.length - 1]} · ${commonMonths.length} shared months`
              : 'No overlapping forecast months. Adjust the horizons to compare spend.'}
          </T>
        </View>
        <View style={[styles.row, { flexWrap: 'wrap' }]}>
          <Button
            variant="ghost"
            small
            disabled={!canEdit}
            onPress={() =>
              setForm({
                title: 'Rename current scenario',
                initial: { name: scenario.name },
                fields: [{ key: 'name', label: 'Scenario name', required: true }],
                save: async (v) => rename(v.name),
              })
            }
          >
            Rename current plan
          </Button>
          <Select
            label="Comparison CSV contents"
            value={csvView}
            onChange={setCsvView}
            options={[
              { value: 'summary', label: 'Financial summary' },
              { value: 'delivery', label: 'Delivery by team' },
            ]}
          />
          <Button
            variant="secondary"
            onPress={() => {
              try {
                const records =
                  csvView === 'delivery'
                    ? comparisonDeliveryRows(calculations)
                    : comparisonSummaryRows(scenario.id, calculations);
                if (!records.length) {
                  setError(
                    'No team delivery estimates are available to export. Add project estimates first.',
                  );
                  return;
                }
                setError('');
                download(
                  csvString(records),
                  `${scenario.name.replace(/[^a-z0-9-]/gi, '-')}-comparison-${csvView}.csv`,
                  'text/csv',
                );
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Export comparison CSV
          </Button>
          <Button
            variant="secondary"
            icon={ArrowDownToLine}
            disabled={exporting}
            onPress={async () => {
              setExporting(true);
              setError('');
              try {
                await exportWorkbook(scenario, forecast, calculations);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting ? 'Exporting…' : 'Export comparison XLSX'}
          </Button>
        </View>
      </View>
      {!!error && <Banner error>{error}</Banner>}
      {new Set(calculations.map((c) => c.forecast.version)).size > 1 && (
        <Banner>
          These scenarios use different calculation versions. Expense differences may include model
          corrections. Duplicate earlier snapshots to compare editable plans on the current version.
        </Banner>
      )}
      <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
        <DataTable
          minWidth={1000}
          columns={[
            { label: 'Scenario', flex: 1.8 },
            { label: 'Shared-period spend' },
            { label: 'Δ vs active plan' },
            { label: 'End headcount' },
            { label: 'Projects at risk' },
            { label: 'Capacity gap' },
            { label: 'Cost completeness' },
          ]}
          rows={comparison.rows.map((row) => [
            row.scenario.name,
            row.knownCost === null ? 'No overlap' : money(row.knownCost),
            row.knownCostDelta === null ? '—' : money(row.knownCostDelta),
            row.endHeadcount,
            row.projectsAtRisk,
            `${number(row.additionalFte)} FTE${row.infeasibleTeams ? ' + infeasible dates' : ''}`,
            row.deltaComplete === null
              ? 'No overlap'
              : row.deltaComplete
                ? 'Both plans complete'
                : 'Known costs only',
          ])}
        />
      </View>
      <T style={[styles.caption, { marginTop: 14 }]}>
        Headcount, delivery, and gaps use each scenario’s own horizon. Spend compares the common
        period. Incomplete forecasts show known costs only. CSV exports include scenario IDs,
        versions and assumptions; choose delivery for individual project/team dates. The Excel
        workbook includes both comparisons and monthly detail.
      </T>
      <View style={[styles.card, { padding: 0, marginTop: 24, overflow: 'hidden' }]}>
        <T style={[styles.sectionTitle, { padding: 22 }]}>Delivery comparison</T>
        <DataTable
          minWidth={850}
          columns={[
            { label: 'Scenario' },
            { label: 'Project', flex: 1.6 },
            { label: 'Team' },
            { label: 'Target' },
            { label: 'Completion' },
          ]}
          rows={calculations.flatMap(({ scenario: s, forecast: f }) =>
            f.delivery.map((d) => [
              s.name,
              s.inputs.projects.find((p) => p.id === d.projectId)?.name ?? '',
              s.inputs.teams.find((t) => t.id === d.teamId)?.name ?? '',
              d.deadline,
              d.completionDate ?? 'Beyond horizon',
            ]),
          )}
        />
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
