import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { ArrowDownToLine, Check, Copy, LockKeyhole, Plus } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { ENGINE_VERSION } from '../domain/versions';
import { scenarioTask } from '../data/forecastTask';
import { useForecastBatch } from '../data/useForecastBatch';
import { ForecastProgress } from '../ui/ForecastProgress';
import { compareScenarios } from '../domain/comparison';
import { ScenarioComparisonTable } from '../ui/ScenarioComparisonTable';
import {
  comparisonDeliveryRows,
  comparisonMonthlyRows,
  comparisonSummaryRows,
  csvString,
  download,
  exportWorkbook,
} from '../domain/transfers';
import { colors, financialMoney, formatFte, styles } from '../ui/theme';
import {
  Banner,
  Button,
  Chip,
  FormDialog,
  PageHeading,
  T,
  type FormConfig,
} from '../ui/primitives';
import { planningAssumptionsForm } from '../ui/assumptionsForm';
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
    unconfirmedScenarioIds,
    reload,
  } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [view, setView] = useState('summary');
  const [target, setTarget] = useState('');
  const selected = scenarios.find((s) => s.id === target && s.id !== scenario?.id);
  const included = useMemo(
    () =>
      selected ? scenarios.filter((s) => s.id === scenario?.id || s.id === selected.id) : scenarios,
    [selected, scenario, scenarios],
  );
  const alternativeTasks = useMemo(
    () => (forecast ? included.filter((s) => s.id !== scenario?.id).map(scenarioTask) : []),
    [included, scenario, forecast],
  );
  const alternatives = useForecastBatch(alternativeTasks);
  const names = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of scenarios) counts.set(s.name, (counts.get(s.name) ?? 0) + 1);
    return new Map(
      scenarios.map((s, index) => [
        s.id,
        counts.get(s.name)! > 1 ? s.name + ' · #' + (index + 1) : s.name,
      ]),
    );
  }, [scenarios]);
  if (!scenario || !forecast) return null;
  const unconfirmed = included.filter((s) => unconfirmedScenarioIds?.has(s.id));
  const scope = scenarios.length > 1 && (
    <View style={[styles.wrap, { alignItems: 'center', marginBottom: 20 }]}>
      <T style={styles.label}>Compare {names.get(scenario.id)} with</T>
      <Select
        label="Compare with"
        value={selected?.id ?? ''}
        disabled={exporting}
        options={[
          { label: 'All other scenarios', value: '' },
          ...scenarios
            .filter((s) => s.id !== scenario.id)
            .map((s) => ({
              label:
                names.get(s.id) +
                ' · ' +
                s.inputs.assumptions.startDate.slice(0, 7) +
                ' · ' +
                s.inputs.assumptions.horizonMonths +
                ' mo',
              value: s.id,
            })),
        ]}
        onChange={(id) => {
          setError('');
          setTarget(id);
        }}
      />
    </View>
  );
  if (!alternatives.forecasts)
    return (
      <>
        {scope}
        <ForecastProgress label="Calculating scenario comparisons…" {...alternatives} />
      </>
    );
  const otherForecasts = alternatives.forecasts;
  let index = 0;
  const calculations = included.map((s) => ({
    scenario: s,
    forecast: s.id === scenario.id ? forecast : otherForecasts[index++]!,
  }));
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
              onPress={() => setForm(planningAssumptionsForm({ mode: 'plan', save: create }))}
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
      {scope}
      {unconfirmed.length > 0 && (
        <View style={{ marginBottom: 16, alignItems: 'flex-start' }}>
          <Banner>
            A save is unconfirmed. Comparisons and downloads still use the last loaded revisions of{' '}
            {unconfirmed.map((s) => names.get(s.id)).join(', ')}. Reload before making a spending
            decision.
          </Banner>
          {!unconfirmedScenarioIds.has(scenario.id) && (
            <Button small variant="secondary" onPress={() => void reload()}>
              Reload comparisons
            </Button>
          )}
        </View>
      )}
      <View style={[styles.wrap, { marginBottom: 28 }]}>
        {comparison.rows.map(({ scenario: s, forecast: f, totalCost, endHeadcount, endFte }) => (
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
            <T style={styles.sectionTitle}>{names.get(s.id)}</T>
            <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 24, letterSpacing: -0.5 }}>
              {financialMoney(totalCost)}
            </T>
            <T style={styles.caption}>
              Full plan · {s.inputs.assumptions.startDate.slice(0, 7)} to{' '}
              {f.monthlyCosts.at(-1)!.month} · USD
              {!s.inputs.assumptions.confirmed ? ' · draft assumptions' : ''}
              {f.monthlyCosts.some((m) => !m.complete) ? ' · incomplete' : ''}
            </T>
            <T style={styles.caption}>
              At plan end · Headcount {endHeadcount} · {formatFte(endFte)} FTE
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
              ? `Comparing ${commonMonths[0]} to ${commonMonths[commonMonths.length - 1]} · ${commonMonths.length} shared month${commonMonths.length === 1 ? '' : 's'}`
              : 'No shared months. Choose a plan with overlapping dates to compare spending.'}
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
            label="Comparison view"
            value={view}
            onChange={(value) => {
              setView(value);
              setError('');
            }}
            options={[
              { value: 'summary', label: 'Financial summary' },
              { value: 'monthly', label: 'Monthly spend and staffing' },
              { value: 'delivery', label: 'Delivery by team' },
            ]}
          />
          <Button
            variant="secondary"
            onPress={() => {
              try {
                const records =
                  view === 'delivery'
                    ? comparisonDeliveryRows(calculations)
                    : view === 'monthly'
                      ? comparisonMonthlyRows(scenario.id, calculations)
                      : comparisonSummaryRows(scenario.id, calculations);
                if (!records.length) {
                  setError(
                    view === 'monthly'
                      ? 'Choose scenarios with shared months before exporting a monthly comparison.'
                      : 'No team delivery estimates are available to export. Add project estimates first.',
                  );
                  return;
                }
                setError('');
                download(
                  csvString(records),
                  `${scenario.name.replace(/[^a-z0-9-]/gi, '-')}-comparison-${view}.csv`,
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
      <ScenarioComparisonTable
        key={JSON.stringify([scenario.id, selected?.id, view])}
        view={view}
        comparison={comparison}
        names={names}
      />
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
