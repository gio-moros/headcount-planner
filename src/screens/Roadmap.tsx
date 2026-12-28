import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Platform, ScrollView, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowRight, Download } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { addDays, addMonths, monthsFor } from '../domain/dates';
import { milestoneOutlook } from '../domain/projectPlanning';
import {
  buildProjectionMonths,
  buildRoadmap,
  roadmapExportRows,
  roadmapStatusLabels,
  roadmapWindow,
  type RoadmapFilters,
  type RoadmapRow,
} from '../domain/roadmap';
import { sortedTeams, teamLabel } from '../domain/teams';
import { projectThemes } from '../domain/projectClassification';
import { csvString, download } from '../domain/transfers';
import { Banner, Button, Chip, DataTable, Empty, PageHeading, T } from '../ui/primitives';
import { Select } from '../ui/Select';
import { RoadmapChart } from '../ui/RoadmapChart';
import { ProjectionChart } from '../ui/ProjectionChart';
import { CapacityHeatmap } from '../ui/CapacityHeatmap';
import { colors, financialMoney, money, monthLabel, formatFte, number, styles } from '../ui/theme';

export default function Roadmap() {
  const { scenario, forecast } = usePlanner();
  const [query, setQuery] = useState('');
  const [team, setTeam] = useState('all');
  const [businessUnit, setBusinessUnit] = useState('all');
  const [theme, setTheme] = useState('all');
  const [status, setStatus] = useState<RoadmapFilters['status']>('all');
  const [archived, setArchived] = useState(false);
  const [groupBy, setGroupBy] = useState<'project' | 'team'>('project');
  const [view, setView] = useState('timeline');
  const [scale, setScale] = useState<'month' | 'quarter'>('month');
  const [fromMonth, setFromMonth] = useState('');
  const [windowLength, setWindowLength] = useState('12');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectMonth, setInspectMonth] = useState('');
  const [costView, setCostView] = useState('monthly');
  const [tables, setTables] = useState(false);
  useEffect(() => {
    setTeam('all');
    setBusinessUnit('all');
    setTheme('all');
    setQuery('');
    setStatus('all');
    setFromMonth('');
    setSelectedId(null);
    setInspectMonth('');
  }, [scenario?.id]);
  const s = scenario?.inputs;
  const teamId = team !== 'all' && s?.teams.some((t) => t.id === team) ? team : undefined;
  // Changes to chart selection or the visible window do not change the underlying forecast.
  const roadmap = useMemo(
    () =>
      s && forecast
        ? buildRoadmap(s, forecast, {
            query,
            businessUnitId: businessUnit === 'all' ? null : businessUnit,
            themeId: theme === 'all' ? null : theme,
            teamId,
            status,
            includeArchived: archived,
            groupBy,
          })
        : null,
    [s, forecast, query, businessUnit, theme, teamId, status, archived, groupBy],
  );
  const months = useMemo(
    () =>
      s && forecast && roadmap
        ? buildProjectionMonths(
            s,
            forecast,
            roadmap.projects.map((row) => row.project),
            teamId,
          )
        : [],
    [s, forecast, roadmap, teamId],
  );
  if (!scenario || !s || !forecast || !roadmap) return null;
  const scope = teamId
    ? teamLabel(s.teams.find((t) => t.id === teamId)!)
    : 'All teams, including shared costs';
  const window = roadmapWindow(s, fromMonth, windowLength === 'all' ? 'all' : Number(windowLength));
  const allMonths = monthsFor(s.assumptions.startDate, s.assumptions.horizonMonths);
  const flat = roadmap.groups.flatMap((g) => g.rows);
  const selected = flat.find((row) => row.id === selectedId);
  const projection = months.filter((row) => window.months.includes(row.month));
  const inspected = projection.find((row) => row.month === inspectMonth) ?? projection[0]!;
  const unfinished = roadmap.projects.filter(
    (row) => !row.project.archived && row.status !== 'needs_sizing' && !row.forecastDate,
  ).length;
  const milestoneRisks = roadmap.projects
    .flatMap((row) => row.markers)
    .filter(
      (marker) =>
        marker.state !== 'complete' &&
        marker.state !== 'archived' &&
        (marker.state === 'blocked' || marker.onTime === false),
    ).length;
  const horizonEnd = addMonths(s.assumptions.startDate, s.assumptions.horizonMonths);
  const select = (row: RoadmapRow) => setSelectedId(row.id);
  const projectionCSV = projection.map((row) => ({
    Month: row.month,
    Scope: scope,
    'Project business unit filter':
      businessUnit === 'all'
        ? 'All'
        : (s.businessUnits?.find((b) => b.id === businessUnit)?.name ?? 'Unassigned'),
    'Project theme filter':
      theme === 'all'
        ? 'All'
        : (projectThemes(s).find((t) => t.id === theme)?.name ?? 'Unassigned'),
    Headcount: row.headcount,
    FTE: row.fte,
    'Available person-weeks': row.available,
    'Scheduled person-weeks': row.scheduled,
    'Unscheduled person-weeks': row.unscheduled,
    'Known cost USD': row.cost,
    'Cumulative known USD since forecast start': row.cumulative,
    Complete: row.complete ? 'Yes' : 'No',
    'Cumulative complete': row.cumulativeComplete ? 'Yes' : 'No',
    'Cumulative project targets': row.targetCompletions,
    'Cumulative forecast project completions': row.forecastCompletions,
  }));
  return (
    <>
      <PageHeading
        eyebrow="Portfolio outlook"
        title="See the path to delivery."
        description="Explore the full roadmap, upcoming milestones, and the people and budget behind the plan."
        actions={
          <>
            <Button variant="ghost" onPress={() => router.push('/planning')}>
              Review progress & risks
            </Button>
            <Button
              variant="secondary"
              icon={Download}
              disabled={Platform.OS !== 'web' || !flat.length}
              onPress={() =>
                download(csvString(roadmapExportRows(roadmap.groups)), 'roadmap.csv', 'text/csv')
              }
            >
              Export roadmap CSV
            </Button>
            <Button icon={ArrowRight} onPress={() => router.push('/projects')}>
              Manage projects
            </Button>
          </>
        }
      />
      <View style={[styles.card, { marginBottom: 22, gap: 16 }]}>
        <View style={styles.wrap}>
          <View style={{ minWidth: 220, flex: 1 }}>
            <T style={styles.label}>Business unit</T>
            <Select
              label="Roadmap business unit"
              value={businessUnit}
              onChange={setBusinessUnit}
              options={[
                { label: 'All business units', value: 'all' },
                { label: 'Unassigned business unit', value: '' },
                ...(s.businessUnits ?? []).map((b) => ({ label: b.name, value: b.id })),
              ]}
            />
          </View>
          <View style={{ minWidth: 220, flex: 1 }}>
            <T style={styles.label}>Primary theme</T>
            <Select
              label="Roadmap theme"
              value={theme}
              onChange={setTheme}
              options={[
                { label: 'All themes', value: 'all' },
                { label: 'Unassigned theme', value: '' },
                ...projectThemes(s).map((t) => ({ label: t.name, value: t.id })),
              ]}
            />
          </View>
        </View>
        <View style={[styles.wrap, { alignItems: 'flex-end' }]}>
          <View style={{ flex: 2, minWidth: 230 }}>
            <T style={styles.label}>Find projects</T>
            <TextInput
              accessibilityLabel="Search roadmap"
              value={query}
              onChangeText={setQuery}
              placeholder="Project, owner, team, or milestone"
              style={styles.input}
            />
          </View>
          <View style={{ flex: 1, minWidth: 180 }}>
            <T style={styles.label}>Team scope</T>
            <Select
              label="Roadmap team"
              value={teamId ?? 'all'}
              onChange={setTeam}
              options={[
                { label: 'All teams', value: 'all' },
                ...sortedTeams(s.teams).map((t) => ({
                  label: teamLabel(t) + (t.archived ? ' (archived)' : ''),
                  value: t.id,
                })),
              ]}
            />
          </View>
          <View style={{ minWidth: 170 }}>
            <T style={styles.label}>Project outlook</T>
            <Select
              label="Roadmap project outlook"
              value={status ?? 'all'}
              onChange={(value) => {
                setStatus(value as RoadmapFilters['status']);
                if (value === 'archived') setArchived(true);
              }}
              options={[
                { label: 'All outlooks', value: 'all' },
                ...Object.entries(roadmapStatusLabels).map(([value, label]) => ({ value, label })),
              ]}
            />
          </View>
        </View>
        <View style={[styles.wrap, { alignItems: 'flex-end' }]}>
          <View>
            <T style={styles.label}>Start month</T>
            <Select
              label="Roadmap start month"
              value={window.months[0]!}
              onChange={setFromMonth}
              options={allMonths.map((month) => ({ label: monthLabel(month), value: month }))}
            />
          </View>
          <View>
            <T style={styles.label}>Visible window</T>
            <Select
              label="Roadmap visible window"
              value={windowLength}
              onChange={setWindowLength}
              options={[
                { label: '3 months', value: '3' },
                { label: '6 months', value: '6' },
                { label: '12 months', value: '12' },
                { label: 'Remaining horizon', value: 'all' },
              ]}
            />
          </View>
          <View>
            <T style={styles.label}>Group roadmap</T>
            <Select
              label="Roadmap grouping"
              value={groupBy}
              onChange={(value) => {
                setGroupBy(value as 'project' | 'team');
                setSelectedId(null);
              }}
              options={[
                { label: 'By project', value: 'project' },
                { label: 'By contributing team', value: 'team' },
              ]}
            />
          </View>
          <View>
            <T style={styles.label}>Display</T>
            <Select
              label="Roadmap display"
              value={view}
              onChange={setView}
              options={[
                { label: 'Timeline', value: 'timeline' },
                { label: 'Accessible table', value: 'table' },
              ]}
            />
          </View>
          {view === 'timeline' && (
            <View>
              <T style={styles.label}>Timeline scale</T>
              <Select
                label="Roadmap timeline scale"
                value={scale}
                onChange={(value) => setScale(value as 'month' | 'quarter')}
                options={[
                  { label: 'Months', value: 'month' },
                  { label: 'Quarters', value: 'quarter' },
                ]}
              />
            </View>
          )}
          <Button
            variant="ghost"
            onPress={() => {
              setArchived(!archived);
              if (archived && status === 'archived') setStatus('all');
            }}
          >
            {archived ? 'Hide archived projects' : 'Include archived projects'}
          </Button>
        </View>
        <T style={styles.caption}>
          The date window changes the view; projects outside it stay listed. Project search,
          business unit, theme, and outlook filters affect the roadmap and delivery counts.
          Staffing, workload, and costs show the selected team’s full commitments across every
          project.
        </T>
      </View>
      <View style={[styles.wrap, { marginBottom: 22 }]}>
        {[
          ['Projects shown', String(roadmap.projects.length)],
          [
            'Projects needing attention',
            String(roadmap.projects.filter((row) => row.status === 'at_risk').length),
          ],
          ['Unfinished at horizon', String(unfinished)],
          ['Open milestones at risk', String(milestoneRisks)],
        ].map(([label, value]) => (
          <View key={label} style={[styles.card, { flex: 1, minWidth: 190, gap: 10 }]}>
            <T style={styles.caption}>{label}</T>
            <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 28 }}>{value}</T>
          </View>
        ))}
      </View>
      <View
        style={[
          styles.row,
          { justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap' },
        ]}
      >
        <T accessibilityRole="header" style={styles.sectionTitle}>
          Project roadmap
        </T>
        <T style={styles.caption}>
          {monthLabel(window.months[0]!)} – {monthLabel(window.months.at(-1)!)} · Model ends{' '}
          {addDays(horizonEnd, -1)}
        </T>
      </View>
      {groupBy === 'team' && (
        <T style={[styles.caption, { marginBottom: 14 }]}>
          Shared projects appear under each contributing team with that team’s effort and completion
          date. Milestones show that team’s checkpoint forecast, or the recorded completion date.
          Outlook filtering uses the whole project; project counts remain unique.
        </T>
      )}
      {!flat.length ? (
        <View style={styles.card}>
          <Empty
            title={
              s.projects.length ? 'No projects match these filters' : 'Build your first roadmap'
            }
            description={
              s.projects.length
                ? 'Try another team, project, outlook, or include archived projects.'
                : 'Create projects and size the participating teams to see delivery projections.'
            }
            action={
              <Button
                variant="secondary"
                onPress={() => {
                  if (!s.projects.length) router.push('/projects');
                  else {
                    setQuery('');
                    setBusinessUnit('all');
                    setTheme('all');
                    setTeam('all');
                    setStatus('all');
                    setArchived(false);
                  }
                }}
              >
                {s.projects.length ? 'Clear project filters' : 'Create projects'}
              </Button>
            }
          />
        </View>
      ) : view === 'timeline' ? (
        <RoadmapChart
          groups={roadmap.groups}
          months={window.months}
          start={window.start}
          end={window.end}
          horizonStart={s.assumptions.statusDate ?? s.assumptions.startDate}
          horizonEnd={horizonEnd}
          scale={scale}
          selectedId={selected?.id}
          onSelect={select}
        />
      ) : (
        <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
          <DataTable
            minWidth={1100}
            columns={[
              { label: 'Project', flex: 1.8 },
              { label: 'Team / scope', flex: 1.4 },
              { label: 'Starts' },
              { label: 'Target' },
              { label: 'Forecast' },
              { label: 'Person-weeks' },
              { label: 'Outlook', width: 145 },
            ]}
            rows={flat.map((row) => [
              <Button small variant="ghost" onPress={() => select(row)}>
                {row.project.name}
              </Button>,
              row.teamId ? row.teamLabel : 'All contributing teams',
              row.project.startDate,
              row.project.deadline,
              row.forecastDate ??
                (row.status === 'archived'
                  ? 'Not scheduled'
                  : row.status === 'needs_sizing'
                    ? 'Needs sizing'
                    : 'Beyond horizon'),
              number(row.effort),
              <Chip
                tone={
                  row.status === 'at_risk'
                    ? 'amber'
                    : row.status === 'on_track'
                      ? 'green'
                      : 'neutral'
                }
              >
                {roadmapStatusLabels[row.status]}
              </Chip>,
            ])}
          />
        </View>
      )}
      {selected && <RoadmapDetail row={selected} onClose={() => setSelectedId(null)} />}
      <View style={{ marginTop: 32, gap: 20 }}>
        <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <View style={{ gap: 6, flex: 1, minWidth: 220 }}>
            <T accessibilityRole="header" style={styles.sectionTitle}>
              Staffing, capacity & delivery projections
            </T>
            <T style={styles.caption}>
              {scope} · Current saved staffing plan. Proposals are excluded until converted.
            </T>
          </View>
          <View>
            <T style={styles.label}>Inspect month</T>
            <Select
              label="Inspect projection month"
              value={inspected.month}
              onChange={setInspectMonth}
              options={projection.map((row) => ({
                label: monthLabel(row.month),
                value: row.month,
              }))}
            />
          </View>
        </View>
        {projection.some((row) => !row.cumulativeComplete) && (
          <Banner>
            Cumulative spend is incomplete. A month since forecast start is missing compensation or
            exchange rates. Running totals include known costs only, even when the missing month is
            outside this view.
          </Banner>
        )}
        <View style={styles.wrap}>
          <ProjectionChart
            title="Headcount & FTE"
            description="Month-end positions and contracted full-time equivalents."
            rows={projection}
            series={[
              { label: 'Headcount', key: 'headcount', color: colors.accent },
              { label: 'FTE', key: 'fte', color: '#686A94', dashed: true },
            ]}
            selectedMonth={inspected.month}
            onMonth={setInspectMonth}
            format={number}
          />
          <ProjectionChart
            title="Available & scheduled capacity"
            description="Person-weeks of project work per month. Availability includes FTE and ramp-up."
            rows={projection}
            series={[
              { label: 'Available', key: 'available', color: '#686A94', dashed: true },
              { label: 'Scheduled', key: 'scheduled', color: colors.accent },
            ]}
            selectedMonth={inspected.month}
            onMonth={setInspectMonth}
            format={number}
          />
        </View>
        <View style={styles.wrap}>
          <View style={{ flex: 1, minWidth: 300, gap: 10 }}>
            <Select
              label="Roadmap spending chart"
              value={costView}
              onChange={setCostView}
              options={[
                { label: 'Monthly expense', value: 'monthly' },
                { label: 'Cumulative expense', value: 'cumulative' },
              ]}
            />
            <ProjectionChart
              title="Engineering spend"
              description={
                costView === 'monthly'
                  ? 'Monthly accrued expense in USD; known costs only.'
                  : `Cumulative known expense since ${s.assumptions.startDate}, including months before the visible window.`
              }
              rows={projection}
              series={[
                {
                  label: costView === 'monthly' ? 'Known expense USD' : 'Cumulative known USD',
                  key: costView === 'monthly' ? 'cost' : 'cumulative',
                  color: colors.accent,
                },
              ]}
              selectedMonth={inspected.month}
              onMonth={setInspectMonth}
              format={(value) => money(value, true)}
            />
          </View>
          <ProjectionChart
            title="Project delivery outlook"
            description="Cumulative targets vs forecast completions for the filtered active projects. Each project waits for all its teams and counts once."
            rows={projection}
            series={[
              {
                label: 'Target completions',
                key: 'targetCompletions',
                color: '#686A94',
                dashed: true,
              },
              { label: 'Forecast completions', key: 'forecastCompletions', color: colors.accent },
            ]}
            selectedMonth={inspected.month}
            onMonth={setInspectMonth}
            format={number}
          />
        </View>
        <View style={[styles.card, { gap: 14 }]}>
          <T style={styles.sectionTitle}>{monthLabel(inspected.month)} at a glance</T>
          <View style={styles.wrap}>
            {[
              ['Headcount / FTE', `${inspected.headcount} / ${formatFte(inspected.fte)}`],
              [
                'Scheduled / available',
                `${number(inspected.scheduled)} / ${number(inspected.available)} person-wks`,
              ],
              ['Unscheduled capacity', `${number(inspected.unscheduled)} person-wks`],
              [
                'Known expense',
                `${financialMoney(inspected.cost)}${inspected.complete ? '' : ' · incomplete'}`,
              ],
              [
                'Cumulative known expense',
                financialMoney(inspected.cumulative) +
                  (inspected.cumulativeComplete ? '' : ' · partial'),
              ],
            ].map(([label, value]) => (
              <View key={label} style={{ flex: 1, minWidth: 190, gap: 5 }}>
                <T style={styles.caption}>{label}</T>
                <T style={{ fontFamily: 'DMSans_600SemiBold' }}>{value}</T>
              </View>
            ))}
          </View>
        </View>
        <CapacityHeatmap
          key={scenario.id}
          teams={s.teams.filter((t) => !teamId || t.id === teamId)}
          forecast={forecast}
          months={window.months}
        />
        <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Button variant="secondary" onPress={() => setTables(!tables)}>
            {tables ? 'Hide monthly projection table' : 'Show monthly projection table'}
          </Button>
          <Button
            variant="ghost"
            icon={Download}
            disabled={Platform.OS !== 'web'}
            onPress={() =>
              download(csvString(projectionCSV), 'monthly-projections.csv', 'text/csv')
            }
          >
            Export projections CSV
          </Button>
        </View>
        {tables && (
          <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
            <DataTable
              minWidth={1450}
              columns={[
                { label: 'Month' },
                { label: 'Headcount' },
                { label: 'FTE' },
                { label: 'Available PW' },
                { label: 'Scheduled PW' },
                { label: 'Unscheduled PW' },
                { label: 'Known cost USD' },
                { label: 'Cumulative known USD' },
                { label: 'Month priced' },
                { label: 'Cumulative priced' },
                { label: 'Target / forecast projects' },
              ]}
              rows={projection.map((row) => [
                row.month,
                row.headcount,
                formatFte(row.fte),
                number(row.available),
                number(row.scheduled),
                number(row.unscheduled),
                financialMoney(row.cost),
                financialMoney(row.cumulative),
                row.complete ? 'Yes' : 'Incomplete',
                row.cumulativeComplete ? 'Yes' : 'Incomplete',
                `${row.targetCompletions} / ${row.forecastCompletions}`,
              ])}
            />
          </View>
        )}
        <T style={styles.caption}>
          The linear capacity model assumes parallelizable work within eligible teams. Explicit
          handoffs are scheduled; the duration of unresolved blockers is not estimated. Unfinished
          and unsized projects are not counted as forecast completions; archived projects are
          excluded from delivery counts, while their teams’ financial obligations remain included.
        </T>
      </View>
    </>
  );
}

function RoadmapDetail({ row, onClose }: { row: RoadmapRow; onClose: () => void }) {
  const { scenario, forecast } = usePlanner();
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const estimates = s.estimates.filter((e) => e.projectId === row.project.id);
  const teamId = row.teamId ?? row.project.primaryTeamId ?? estimates[0]?.teamId;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: '#14261E70',
          justifyContent: 'center',
          alignItems: 'center',
          padding: 24,
        }}
      >
        <View
          role="dialog"
          aria-modal={true}
          accessibilityViewIsModal
          accessibilityLabel={`${row.project.name} roadmap details`}
          style={[styles.card, { padding: 0, width: '100%', maxWidth: 1100, maxHeight: '92%' }]}
        >
          <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
            <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <View style={{ flex: 1, minWidth: 240, gap: 6 }}>
                <T accessibilityRole="header" style={styles.sectionTitle}>
                  {row.project.name}
                </T>
                <T style={styles.caption}>
                  {row.teamId ? row.teamLabel : 'Whole project'} · {number(row.effort)} person-weeks
                  · {roadmapStatusLabels[row.status]}
                </T>
              </View>
              <Button small variant="ghost" onPress={onClose}>
                Close details
              </Button>
            </View>
            <T style={styles.subtitle}>
              {row.project.description || 'Add a project description in the delivery plan.'}
            </T>
            <View style={styles.wrap}>
              {[
                ['Business unit', row.businessUnitLabel],
                ['Primary theme', row.themeLabel],
                ['Planned window', `${row.project.startDate} → ${row.project.deadline}`],
                ['Forecast completion', row.forecastDate ?? 'Not available'],
                ['Engineering owner', row.project.engineeringOwner || 'Not assigned'],
                ['Product owner', row.project.productOwner || 'Not assigned'],
              ].map(([label, value]) => (
                <View key={label} style={{ flex: 1, minWidth: 190, gap: 5 }}>
                  <T style={styles.caption}>{label}</T>
                  <T style={{ fontSize: 13 }}>{value}</T>
                </View>
              ))}
            </View>
            <View style={styles.wrap}>
              <Button
                onPress={() => {
                  onClose();
                  router.push({ pathname: '/projects', params: { projectId: row.project.id } });
                }}
              >
                Open project plan
              </Button>
              <Button
                variant="secondary"
                disabled={!teamId}
                onPress={() => {
                  onClose();
                  router.push({
                    pathname: '/resources',
                    params: { projectId: row.project.id, teamId: teamId! },
                  });
                }}
              >
                Adjust resource allocation
              </Button>
            </View>
            <DataTable
              minWidth={700}
              columns={[
                { label: 'Team' },
                { label: 'Role' },
                { label: 'Effort' },
                { label: 'Completion' },
              ]}
              rows={estimates.map((e) => [
                teamLabel(s.teams.find((t) => t.id === e.teamId)!),
                e.teamId === row.project.primaryTeamId
                  ? 'Primary'
                  : row.project.primaryTeamId
                    ? 'Supporting'
                    : 'Participating',
                `${number(e.personWeeks)} person-wks`,
                forecast.delivery.find((d) => d.projectId === e.projectId && d.teamId === e.teamId)
                  ?.completionDate ?? 'Not available',
              ])}
            />
            {!!row.markers.length && (
              <DataTable
                minWidth={850}
                columns={[
                  { label: 'Milestone', flex: 1.6 },
                  { label: 'Owner' },
                  { label: 'Target' },
                  { label: 'Forecast / actual' },
                  { label: 'Outlook' },
                ]}
                rows={row.markers.map((marker) => [
                  marker.milestone.name,
                  marker.milestone.owner || 'Not assigned',
                  marker.milestone.targetDate,
                  marker.forecastDate ?? 'Not available',
                  milestoneOutlook({
                    milestoneId: marker.milestone.id,
                    projectId: row.project.id,
                    targetDate: marker.milestone.targetDate,
                    forecastDate: marker.forecastDate,
                    state: marker.state,
                    onTime: marker.onTime,
                    teams: [],
                  }),
                ])}
              />
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
