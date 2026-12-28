import React, { useState } from 'react';
import { View } from 'react-native';
import { monthlyComparison, type compareScenarios } from '../domain/comparison';
import { Button, DataTable, T } from './primitives';
import { financialMoney, number, styles } from './theme';

const fteFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
export const formatFte = (value: number) => fteFormat.format(value);
const delta = (amount: number | null) => (amount === null ? '—' : financialMoney(amount));

type Props = {
  view: string;
  comparison: ReturnType<typeof compareScenarios>;
  names: Map<string, string>;
};

export function ScenarioComparisonTable({ view, comparison, names }: Props) {
  const [page, setPage] = useState(0);
  const { rows, active, months } = comparison;
  const label = (id: string) => names.get(id) + (id === active.scenario.id ? ' · active' : '');
  const pager = (count: number, size: number) => {
    const start = page * size;
    if (count <= size) return null;
    return (
      <View
        style={[
          styles.wrap,
          { alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
        ]}
      >
        <T style={styles.caption} accessibilityLiveRegion="polite">
          Rows {start + 1}–{Math.min(count, start + size)} of {count} · CSV includes every row
        </T>
        <View style={styles.row}>
          <Button small variant="secondary" disabled={!page} onPress={() => setPage(page - 1)}>
            Previous rows
          </Button>
          <Button
            small
            variant="secondary"
            disabled={start + size >= count}
            onPress={() => setPage(page + 1)}
          >
            Next rows
          </Button>
        </View>
      </View>
    );
  };
  const card = [styles.card, { padding: 0, overflow: 'hidden' as const }];
  if (view === 'delivery') {
    const items = rows.flatMap(({ scenario, forecast }) =>
      forecast.delivery.map((delivery) => ({ scenario, delivery })),
    );
    if (!items.length)
      return <T style={styles.caption}>Add team estimates to compare delivery dates.</T>;
    const size = 24;
    return (
      <>
        <View style={card}>
          <DataTable
            minWidth={900}
            columns={[
              { label: 'Scenario', flex: 1.5 },
              { label: 'Project', flex: 1.6 },
              { label: 'Team' },
              { label: 'Effort (PW)' },
              { label: 'Target' },
              { label: 'Completion' },
            ]}
            rows={items
              .slice(page * size, (page + 1) * size)
              .map(({ scenario, delivery: d }) => [
                label(scenario.id),
                scenario.inputs.projects.find((p) => p.id === d.projectId)?.name ?? '',
                scenario.inputs.teams.find((t) => t.id === d.teamId)?.name ?? '',
                d.effort,
                d.deadline,
                d.completionDate ?? 'Beyond horizon',
              ])}
          />
        </View>
        {pager(items.length, size)}
        <T style={[styles.caption, { marginTop: 14 }]}>
          Delivery uses each plan’s own horizon. Effort is in person-weeks.
        </T>
      </>
    );
  }
  if (view === 'monthly') {
    if (!months.length)
      return (
        <T style={styles.caption}>
          Monthly spending and staffing require at least one shared month.
        </T>
      );
    const items = monthlyComparison(comparison);
    // Keep every scenario for a month on the same page.
    const size = rows.length * Math.max(1, Math.floor(12 / rows.length));
    return (
      <>
        <View style={card}>
          <DataTable
            minWidth={1080}
            fitColumns
            columns={[
              { label: 'Month', width: 78 },
              { label: 'Scenario', flex: 1.5 },
              { label: 'Known USD', flex: 1.25 },
              { label: 'Δ USD', flex: 1.1 },
              { label: 'Running Δ USD', flex: 1.3 },
              { label: 'People', width: 60 },
              { label: 'Δ people', width: 62 },
              { label: 'FTE', width: 68 },
              { label: 'Δ FTE', width: 68 },
              { label: 'Comparison', flex: 1.4 },
            ]}
            rows={items
              .slice(page * size, (page + 1) * size)
              .map((row) => [
                row.month,
                label(row.scenario.id),
                financialMoney(row.current.total) + (row.current.complete ? '' : ' · partial'),
                delta(row.difference.comparableDelta),
                delta(row.cumulative.comparableDelta),
                row.current.headcount,
                row.headcountDelta,
                formatFte(row.current.fte),
                formatFte(row.fteDelta),
                row.difference.comparableDelta !== null && row.cumulative.comparableDelta === null
                  ? 'Earlier costs missing'
                  : row.difference.comparisonStatus,
              ])}
          />
        </View>
        {pager(items.length, size)}
        <T style={[styles.caption, { marginTop: 14 }]}>
          Each change is relative to the active plan in that month. People and FTE are month-end
          balances. The running difference starts in the first shared month and stays unavailable
          after any missing price. Dashes indicate unavailable comparisons.
        </T>
      </>
    );
  }
  return (
    <>
      <View style={card}>
        <DataTable
          minWidth={1170}
          fitColumns
          columns={[
            { label: 'Scenario', flex: 1.8 },
            { label: 'Known shared spend', flex: 1.25 },
            { label: 'Δ vs active plan', flex: 1.25 },
            { label: 'Comparison status', flex: 1.4 },
            { label: 'Shared end people' },
            { label: 'Shared end FTE' },
            { label: 'Projects at risk' },
            { label: 'Capacity gap' },
            { label: 'Whole hires' },
          ]}
          rows={rows.map((row) => [
            label(row.scenario.id),
            row.knownCost === null
              ? 'No overlap'
              : financialMoney(row.knownCost) + (row.complete ? '' : ' · partial'),
            delta(row.comparableDelta),
            row.comparisonStatus,
            row.sharedEndHeadcount ?? '—',
            row.sharedEndFte === null ? '—' : formatFte(row.sharedEndFte),
            row.projectsAtRisk,
            number(row.additionalFte) + ' FTE' + (row.infeasibleTeams ? ' + infeasible dates' : ''),
            String(row.roundedHires) + (row.infeasibleTeams ? ' + unresolved' : ''),
          ])}
        />
      </View>
      <T style={[styles.caption, { marginTop: 14 }]}>
        Spending differences require complete costs in the shared months, confirmed assumptions and
        the same calculation version. People and FTE close at the last shared month. Delivery and
        hiring gaps use each plan’s own horizon. Whole hires round up per team and exclude
        unresolved dates.
      </T>
    </>
  );
}
