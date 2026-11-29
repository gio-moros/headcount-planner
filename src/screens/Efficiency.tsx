import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { usePlanner } from '../data/PlannerContext';
import { efficiencyMonths, efficiencyReport, efficiencyRows } from '../domain/efficiency';
import { teamLabel } from '../domain/teams';
import { projectClassification } from '../domain/projectClassification';
import { csvString, download } from '../domain/transfers';
import { Banner, Button, Chip, DataTable, Empty, PageHeading, T } from '../ui/primitives';
import { Select } from '../ui/Select';
import { colors, money, monthLabel, number, styles } from '../ui/theme';

export default function Efficiency() {
  const { scenario, forecast } = usePlanner();
  if (!scenario || !forecast) return null;
  return <EfficiencyView key={scenario.id} />;
}
function EfficiencyView() {
  const { scenario, forecast } = usePlanner();
  const s = scenario!.inputs;
  const f = forecast!;
  const months = efficiencyMonths(s, f);
  const [start, setStart] = useState('');
  const [finish, setFinish] = useState('');
  const [team, setTeam] = useState('');
  const [dimension, setDimension] = useState('theme');
  const [error, setError] = useState('');
  const from = months.includes(start) ? start : (months[0] ?? '');
  const to =
    months.includes(finish) && finish >= from
      ? finish
      : (months[Math.min(months.indexOf(from) + 2, months.length - 1)] ?? '');
  const teamId = s.teams.some((row) => row.id === team) ? team : '';
  const report = useMemo(
    () => (from && to ? efficiencyReport(s, f, from, to, teamId) : null),
    [s, f, from, to, teamId],
  );
  const preview = (teamId = '', projectId = '') =>
    router.push({ pathname: '/planning', params: { tab: 'whatif', teamId, projectId } });
  if (!report)
    return (
      <Empty
        title="Choose a future planning period"
        description="Efficiency analysis compares full forecast months after the review date. Extend the horizon in Settings to review the next period."
        action={<Button onPress={() => router.push('/settings')}>Review horizon</Button>}
      />
    );
  const investment = dimension === 'theme' ? report.themes : report.businessUnits;
  const riskProjects = new Set(report.risks.map((row) => row.projectId)).size;
  const exportReport = () => {
    try {
      download(
        csvString(efficiencyRows(s, f, from, to, teamId)),
        `${scenario!.name}-efficiency-${from}-${to}.csv`,
        'text/csv',
      );
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <View style={{ gap: 22 }}>
      <PageHeading
        eyebrow="Efficiency & tradeoffs"
        title="Find room to deliver more."
        description="See where capacity matches the work, where it is left open, and which constraints need attention."
        actions={
          <Button variant="secondary" onPress={exportReport}>
            Export team analysis
          </Button>
        }
      />
      {!!error && <Banner error>{error}</Banner>}
      <View style={[styles.card, { gap: 12 }]}>
        <View style={styles.wrap}>
          <View style={{ flex: 1, minWidth: 180 }}>
            <Select
              label="From month"
              value={from}
              onChange={setStart}
              options={months.map((month) => ({ label: monthLabel(month), value: month }))}
            />
          </View>
          <View style={{ flex: 1, minWidth: 180 }}>
            <Select
              label="Through month"
              value={to}
              onChange={setFinish}
              options={months
                .filter((month) => month >= from)
                .map((month) => ({ label: monthLabel(month), value: month }))}
            />
          </View>
          <View style={{ flex: 1.5, minWidth: 220 }}>
            <Select
              label="Efficiency team"
              value={teamId}
              onChange={setTeam}
              options={[
                { label: 'All teams and shared costs', value: '' },
                ...s.teams.map((row) => ({ label: teamLabel(row), value: row.id })),
              ]}
            />
          </View>
        </View>
        <T style={styles.caption}>
          Planning estimates, not measured employee productivity. Only full months after the review
          date are compared; unentered work can appear as spare capacity.
        </T>
      </View>
      {!report.costs.complete && (
        <Banner error>
          Costs are incomplete. All amounts below are known costs only; enter missing compensation
          and monthly FX before comparing financial options.
        </Banner>
      )}
      {!s.assumptions.confirmed && (
        <Banner>
          Review and confirm capacity, hiring and cost assumptions in Settings before using these
          findings.
        </Banner>
      )}
      {!!report.unsizedProjects.length && (
        <Banner>
          {report.unsizedProjects.length} active project(s) in this period have no team estimates
          across the workspace. Add the missing work before interpreting spare capacity.
        </Banner>
      )}
      {f.warnings.some((warning) => warning.code === 'STALE_PROGRESS') && (
        <Banner>
          Some remaining-work estimates have not been reviewed at the scenario review date. Refresh
          them in Planning workspace before acting on capacity signals.
        </Banner>
      )}
      <View style={styles.wrap}>
        {[
          [
            'Project capacity used',
            report.capacity.usePercent === null ? '—' : `${number(report.capacity.usePercent)}%`,
            `${number(report.capacity.scheduled)} of ${number(report.capacity.available)} available person-weeks scheduled`,
          ],
          [
            'Spare project capacity',
            `${number(report.capacity.unused)} PW`,
            `${money(report.costs.unused)} known allocated cost; not a savings estimate`,
          ],
          [
            'Projects needing attention',
            String(riskProjects),
            'Missed or blocked targets in this period, including overdue work carried into it',
          ],
          [
            'Constraints to investigate',
            String(report.constraintsWithSpare),
            'Teams with spare capacity and at-risk work in the same calendar month',
          ],
        ].map(([label, value, note]) => (
          <View key={label} style={[styles.card, { flex: 1, minWidth: 210, gap: 12 }]}>
            <T style={styles.label}>{label}</T>
            <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 30 }}>{value}</T>
            <T style={styles.caption}>{note}</T>
          </View>
        ))}
      </View>
      <View style={[styles.card, { gap: 14 }]}>
        <T style={styles.sectionTitle}>Where the capacity goes</T>
        <T style={styles.subtitle}>
          Scheduled work, spare project capacity, and time reserved by availability, ramp-up or
          leave. Reserved time is a planning commitment, not an inefficiency finding.
        </T>
        <View style={styles.wrap}>
          {[
            ['Scheduled', colors.accent],
            ['Spare project capacity', colors.amber],
            ['Reserved / ramp / leave', colors.faint],
          ].map(([label, color]) => (
            <View key={label} style={styles.row}>
              <View style={{ width: 10, height: 10, backgroundColor: color }} />
              <T style={styles.caption}>{label}</T>
            </View>
          ))}
        </View>
        {report.trend.map((row) => {
          const total = row.scheduled + row.unused + row.reserved;
          return (
            <View key={row.month} style={{ gap: 5 }}>
              <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                <T>{monthLabel(row.month)}</T>
                <T style={styles.caption}>
                  {number(row.scheduled)} scheduled · {number(row.unused)} spare ·{' '}
                  {number(row.reserved)} reserved PW
                </T>
              </View>
              <View
                accessible
                accessibilityLabel={`${row.month}: ${number(row.scheduled)} scheduled, ${number(row.unused)} spare, ${number(row.reserved)} reserved person-weeks`}
                style={{
                  height: 16,
                  flexDirection: 'row',
                  backgroundColor: colors.light,
                  borderRadius: 4,
                  overflow: 'hidden',
                }}
              >
                {total > 0 &&
                  [
                    [row.scheduled, colors.accent],
                    [row.unused, colors.amber],
                    [row.reserved, colors.faint],
                  ].map(([value, color], index) => (
                    <View
                      key={index}
                      style={{
                        width: `${(Number(value) / total) * 100}%`,
                        backgroundColor: String(color),
                      }}
                    />
                  ))}
              </View>
            </View>
          );
        })}
        <DataTable
          minWidth={620}
          columns={[
            { label: 'Month' },
            { label: 'Scheduled PW' },
            { label: 'Spare project PW' },
            { label: 'Reserved PW' },
          ]}
          rows={report.trend.map((row) => [
            monthLabel(row.month),
            number(row.scheduled),
            number(row.unused),
            number(row.reserved),
          ])}
        />
      </View>
      <View style={[styles.card, { gap: 14 }]}>
        <T style={styles.sectionTitle}>Team opportunities and constraints</T>
        <T style={styles.subtitle}>
          Investigate timing, handoffs, required roles and assignments before adding headcount.
          Spare capacity in one team does not imply it can perform another team’s work.
        </T>
        <DataTable
          minWidth={1120}
          columns={[
            { label: 'Team / signal', flex: 2 },
            { label: 'Capacity use' },
            { label: 'Scheduled / spare PW', flex: 1.3 },
            { label: 'Known spare-capacity cost', flex: 1.3 },
            { label: 'Projects at risk' },
            { label: 'Investigate', flex: 1.6 },
          ]}
          rows={report.teams.map((row) => [
            <View style={{ gap: 7 }}>
              <T style={{ fontFamily: 'DMSans_600SemiBold' }}>{teamLabel(row.team)}</T>
              <Chip
                tone={
                  row.risks.length
                    ? 'amber'
                    : row.signal === 'Capacity matched to plan'
                      ? 'green'
                      : 'neutral'
                }
              >
                {row.signal}
              </Chip>
            </View>,
            row.usePercent === null ? '—' : `${number(row.usePercent)}%`,
            `${number(row.scheduled)} / ${number(row.unused)}`,
            `${money(row.costs.unused)}${row.costs.complete ? '' : ' · incomplete'}`,
            new Set(row.risks.map((risk) => risk.projectId)).size,
            <View style={{ gap: 6, alignItems: 'flex-start' }}>
              <Button small variant="secondary" onPress={() => preview(row.team.id)}>
                Test team change
              </Button>
              <Button
                small
                variant="ghost"
                onPress={() =>
                  router.push({
                    pathname: '/resources',
                    params: { teamId: row.team.id, month: from },
                  })
                }
              >
                Review allocations
              </Button>
            </View>,
          ])}
        />
        {!report.teams.length && (
          <T>Add teams and positions to compare the work with available capacity.</T>
        )}
        <T style={styles.caption}>
          A risk and spare capacity in the same month is a review signal; exact dates and role
          constraints may prevent using that capacity before the target. High capacity use alone
          does not establish business value.
        </T>
      </View>
      <View style={[styles.card, { gap: 14 }]}>
        <T style={styles.sectionTitle}>Follow the delivery risk</T>
        {report.risks.length ? (
          <DataTable
            minWidth={950}
            columns={[
              { label: 'Project / target', flex: 2 },
              { label: 'Team' },
              { label: 'Target' },
              { label: 'Forecast' },
              { label: 'Next step', flex: 1.6 },
            ]}
            rows={report.risks.map((row) => {
              const project = s.projects.find((p) => p.id === row.projectId)!;
              const classification = projectClassification(s, project);
              return [
                <View style={{ gap: 4 }}>
                  <T>
                    {project.name} · {row.target}
                  </T>
                  <T style={styles.caption}>
                    {classification.businessUnit} · {classification.theme}
                  </T>
                </View>,
                s.teams.find((team) => team.id === row.teamId)?.name ?? '',
                `${row.deadline}${row.deadline < `${from}-01` ? ' · overdue' : ''}`,
                row.completionDate ?? 'Beyond horizon',
                <View style={{ alignItems: 'flex-start', gap: 6 }}>
                  <Button
                    small
                    variant="secondary"
                    onPress={() =>
                      router.push({
                        pathname: '/planning',
                        params: { tab: 'review', projectId: row.projectId },
                      })
                    }
                  >
                    Explain constraint
                  </Button>
                  <Button small variant="ghost" onPress={() => preview(row.teamId, row.projectId)}>
                    Test project change
                  </Button>
                </View>,
              ];
            })}
          />
        ) : (
          <T>
            No missed forecast targets or blocked milestones in the selected period. This does not
            validate the completeness of the project backlog.
          </T>
        )}
      </View>
      <View style={[styles.card, { gap: 14 }]}>
        <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <T style={styles.sectionTitle}>What the investment supports</T>
          <Select
            label="Investment grouping"
            value={dimension}
            onChange={setDimension}
            options={[
              { label: 'Strategic theme', value: 'theme' },
              { label: 'Business unit', value: 'businessUnit' },
            ]}
          />
        </View>
        <T style={styles.subtitle}>
          Compare project investment in protecting revenue, generating revenue, growth and other
          themes. Business outcomes and realized revenue are not measured by this forecast.
        </T>
        <DataTable
          minWidth={700}
          columns={[
            { label: dimension === 'theme' ? 'Theme' : 'Business unit', flex: 2 },
            { label: 'Projects' },
            { label: 'Scheduled PW' },
            { label: 'Known allocated USD' },
            { label: 'Projects at risk' },
          ]}
          rows={investment.map((row) => [
            row.name,
            row.projects,
            number(row.scheduled),
            `${money(row.cost)}${row.complete ? '' : ' · incomplete'}`,
            row.riskProjects,
          ])}
        />
        {!investment.length && <T>No project work or allocated expense in this period.</T>}
        <DataTable
          minWidth={640}
          columns={[{ label: 'Expense allocation', flex: 2 }, { label: 'Known USD' }]}
          rows={[
            ['Projects (including direct expenses)', money(report.costs.project)],
            ['Spare project capacity', money(report.costs.unused)],
            ['Reserved capacity / ramp-up / leave', money(report.costs.reserved)],
            ['Other team and shared overhead', money(report.costs.overhead)],
            ['Total selected expense', money(report.costs.total)],
          ]}
        />
        <T style={styles.caption}>
          These categories reconcile to the selected expense forecast. Spare-capacity cost is
          already committed payroll allocation. Reassigning work may improve delivery without
          reducing spend; compare actual staffing or timing changes in What-if to estimate their
          expense effect.
        </T>
      </View>
    </View>
  );
}
