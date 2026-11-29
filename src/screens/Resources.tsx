import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Plus, UserPlus } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { sortedTeams, teamLabel } from '../domain/teams';
import { isManual } from '../domain/allocations';
import { resourceBreakdown } from '../domain/resourceBreakdown';
import { positionCanJoinTeam } from '../domain/positions';
import { csvString, download, resourceExportRows } from '../domain/transfers';
import { allocationForm, positionForm, teamEstimateForm } from '../ui/forms';
import { money, monthLabel, number, styles } from '../ui/theme';
import { Select } from '../ui/Select';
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

export default function Resources() {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const params = useLocalSearchParams<{ projectId?: string; teamId?: string; month?: string }>();
  const [form, setForm] = useState<FormConfig | null>(null);
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const project =
    s.projects.find((p) => p.id === params.projectId) ??
    s.projects.find(
      (p) =>
        !p.archived &&
        (!params.teamId ||
          s.estimates.some((e) => e.projectId === p.id && e.teamId === params.teamId)),
    ) ??
    (!params.teamId ? s.projects[0] : undefined);
  const teams = s.teams.filter((t) =>
    s.estimates.some((e) => e.projectId === project?.id && e.teamId === t.id),
  );
  const team = teams.find((t) => t.id === params.teamId) ?? teams[0];
  const month =
    forecast.monthlyCosts.find((m) => m.month === params.month)?.month ??
    forecast.monthlyCosts[0]!.month;
  const estimate = s.estimates.find((e) => e.projectId === project?.id && e.teamId === team?.id);
  const manual = estimate?.allocationMode === 'manual';
  const rows = project && team ? resourceBreakdown(s, forecast, project.id, team.id, month) : [];
  const allocations = (s.allocations ?? []).filter(
    (a) => a.projectId === project?.id && a.teamId === team?.id,
  );
  const otherAllocations = (s.allocations ?? []).filter(
    (a) => a.projectId !== project?.id && a.teamId === team?.id,
  );
  const delivery = forecast.delivery.find(
    (d) => d.projectId === project?.id && d.teamId === team?.id,
  );
  const editable = canEdit && !saving;
  const eligible = team
    ? s.positions.filter((p) => p.status !== 'proposal' && positionCanJoinTeam(p, team.id, s))
    : [];

  return (
    <>
      <PageHeading
        eyebrow="Project → Team → Position"
        title="See who’s doing the work."
        description="Explore each position’s contribution, adjust its allocation, and see the delivery impact."
        actions={
          <>
            <Button
              variant="ghost"
              disabled={Platform.OS !== 'web'}
              onPress={() => {
                download(
                  csvString(resourceExportRows(s, forecast).contributions),
                  'resource-contributions.csv',
                  'text/csv',
                );
              }}
            >
              Export resource CSV
            </Button>
            <Button
              variant="secondary"
              icon={ArrowLeft}
              onPress={() =>
                router.push(
                  project
                    ? { pathname: '/projects', params: { projectId: project.id } }
                    : '/projects',
                )
              }
            >
              {project ? 'Project plan' : 'Back to projects'}
            </Button>
          </>
        }
      />
      <View style={[styles.wrap, { marginBottom: 24 }]}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <T style={styles.label}>Project</T>
          <Select
            label="Resource project"
            value={project?.id ?? ''}
            options={s.projects.map((p) => ({
              label: p.name + (p.archived ? ' (archived)' : ''),
              value: p.id,
            }))}
            onChange={(projectId) => router.setParams({ projectId })}
          />
        </View>
        <View style={{ flex: 1, minWidth: 180 }}>
          <T style={styles.label}>Contributing team</T>
          <Select
            label="Resource team"
            value={team?.id ?? ''}
            options={sortedTeams(teams).map((t) => ({
              label: teamLabel(t) + (t.archived ? ' (archived)' : ''),
              value: t.id,
            }))}
            onChange={(teamId) => router.setParams({ teamId })}
          />
        </View>
        <View style={{ minWidth: 160 }}>
          <T style={styles.label}>Capacity and costs for</T>
          <Select
            label="Resource month"
            value={month}
            options={forecast.monthlyCosts.map((m) => ({
              label: monthLabel(m.month),
              value: m.month,
            }))}
            onChange={(month) => router.setParams({ month })}
          />
        </View>
      </View>
      {project && team && estimate ? (
        <>
          {project.archived && (
            <Banner>
              This project is archived. Its saved assignments are excluded from delivery forecasts
              and reservation checks until the project is restored.
            </Banner>
          )}
          <View style={[styles.wrap, { marginBottom: 24 }]}>
            {[
              {
                label: 'This team’s project effort',
                value: `${number(estimate.personWeeks)} person-weeks`,
              },
              {
                label: 'Project work this month',
                value: `${number(rows.reduce((n, r) => n + r.projectWork, 0))} person-weeks`,
              },
              {
                label: 'Team completion forecast',
                value:
                  delivery?.completionDate ??
                  (project.archived ? 'Not scheduled' : 'Beyond horizon'),
              },
            ].map((metric) => (
              <View key={metric.label} style={[styles.card, { flex: 1, minWidth: 220, gap: 12 }]}>
                <T style={styles.caption}>{metric.label}</T>
                <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 21 }}>{metric.value}</T>
              </View>
            ))}
          </View>
          <View style={[styles.card, { marginBottom: 24, gap: 14 }]}>
            <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <T style={styles.sectionTitle}>How this team is staffed</T>
              <Select
                label="Resource allocation mode"
                value={manual ? 'manual' : 'automatic'}
                disabled={!editable}
                options={[
                  { label: 'Automatic team capacity', value: 'automatic' },
                  { label: 'Assigned positions', value: 'manual' },
                ]}
                onChange={(mode) =>
                  void update((d) => {
                    d.estimates = d.estimates.map((e) =>
                      e.id === estimate.id
                        ? { ...e, allocationMode: mode as 'automatic' | 'manual' }
                        : e,
                    );
                  }, 'Allocation mode updated. Delivery forecast recalculated.').catch(() => {})
                }
              />
            </View>
            <T style={styles.subtitle}>
              {manual
                ? 'Only explicitly assigned shares deliver this team’s work on this project. Unused capacity remains available to automatically scheduled projects. Adding an unassigned hire will not speed up this work.'
                : 'Available team capacity follows project priority. The forecast splits each project’s work proportionally across available positions. Switch to assigned positions to control who contributes and when.'}
            </T>
            <View style={[styles.row, { flexWrap: 'wrap' }]}>
              <Button
                icon={UserPlus}
                disabled={!editable || !eligible.length}
                onPress={() => setForm(allocationForm(s, update, project, team))}
              >
                Assign resource
              </Button>
              <Button
                variant="secondary"
                disabled={!editable}
                onPress={() => setForm(teamEstimateForm(s, update, project, team))}
              >
                Edit team effort
              </Button>
              <Button
                variant="ghost"
                icon={Plus}
                disabled={!editable}
                onPress={() => setForm(positionForm(s, update, undefined, team.id))}
              >
                Add position
              </Button>
            </View>
            {manual && !allocations.length && (
              <Banner>
                No resources are assigned. This team’s project work has no delivery capacity until
                you assign a position or return to automatic mode.
              </Banner>
            )}
          </View>
          <View
            style={[
              styles.row,
              { justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap' },
            ]}
          >
            <T style={styles.sectionTitle}>Position contributions · {monthLabel(month)}</T>
            <T style={styles.caption}>Effort in person-weeks</T>
          </View>
          <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
            {rows.length ? (
              <DataTable
                minWidth={1150}
                columns={[
                  { label: 'Position', flex: 1.8 },
                  { label: 'Available' },
                  { label: 'This project' },
                  { label: 'Other projects', flex: 1.5 },
                  { label: 'Unscheduled' },
                  { label: 'Position cost USD', flex: 1.3 },
                  { label: 'Actions', width: 175 },
                ]}
                rows={rows.map((r) => [
                  <View style={{ gap: 5 }}>
                    <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 13 }}>
                      {r.position.name || r.position.role}
                    </T>
                    <T style={styles.caption}>
                      {r.position.role} · {r.position.level || 'No level'} · {r.position.status}
                    </T>
                  </View>,
                  number(r.available),
                  number(r.projectWork),
                  <View style={{ gap: 4 }}>
                    <T>{number(r.otherWork)}</T>
                    {r.otherProjects.map((p) => (
                      <T key={p.projectId} style={styles.caption}>
                        {s.projects.find((x) => x.id === p.projectId)?.name}:{' '}
                        {number(p.personWeeks)}
                      </T>
                    ))}
                  </View>,
                  number(r.unallocated),
                  <View>
                    <T>{money(r.costUsd)}</T>
                    {!r.costComplete && <Chip tone="amber">Incomplete</Chip>}
                  </View>,
                  <View style={[styles.row, { gap: 2 }]}>
                    <Button
                      small
                      variant="secondary"
                      disabled={!editable || r.position.status === 'proposal'}
                      onPress={() =>
                        setForm(allocationForm(s, update, project, team, undefined, r.position.id))
                      }
                    >
                      Assign
                    </Button>
                    <Button
                      small
                      variant="ghost"
                      disabled={!editable}
                      onPress={() => setForm(positionForm(s, update, r.position))}
                    >
                      Edit position
                    </Button>
                  </View>,
                ])}
              />
            ) : (
              <Empty
                title="No positions in this team"
                description="Add a position or schedule a transfer to give this team delivery capacity."
              />
            )}
          </View>
          <T style={[styles.caption, { marginTop: 12, marginBottom: 26 }]}>
            Available effort includes FTE, monthly team availability, capacity exceptions, ramp-up,
            employment dates, and transfers. Position cost is the full cost in this team for the
            month, not an additional charge to this project. Editing a position affects every
            project it supports.
          </T>
          <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 14 }]}>
            <T style={styles.sectionTitle}>Saved assignments for this project</T>
            <Chip tone={manual && !project.archived ? 'green' : 'neutral'}>
              {project.archived
                ? 'Inactive for archived project'
                : manual
                  ? 'Assigned positions'
                  : 'Inactive in automatic mode'}
            </Chip>
          </View>
          <View style={[styles.card, { padding: 0, overflow: 'hidden', marginBottom: 26 }]}>
            {allocations.length ? (
              <DataTable
                minWidth={800}
                columns={[
                  { label: 'Position', flex: 1.5 },
                  { label: 'Project capacity' },
                  { label: 'From' },
                  { label: 'Through' },
                  { label: 'Actions', width: 155 },
                ]}
                rows={allocations.map((a) => {
                  const p = s.positions.find((p) => p.id === a.positionId);
                  return [
                    p?.name || p?.role || '',
                    `${number(a.fraction * 100)}%`,
                    a.startDate,
                    a.endDate ?? 'No fixed end',
                    <View style={[styles.row, { gap: 2 }]}>
                      <Button
                        small
                        variant="ghost"
                        disabled={!editable}
                        onPress={() => setForm(allocationForm(s, update, project, team, a))}
                      >
                        Edit
                      </Button>
                      <Button
                        small
                        variant="ghost"
                        disabled={!editable}
                        onPress={() =>
                          setForm({
                            title: 'Remove resource assignment?',
                            subtitle: `${p?.name || p?.role} · ${project.name}. Assigned-position mode will remain active.`,
                            initial: {},
                            fields: [],
                            submitLabel: 'Remove assignment',
                            save: async () =>
                              update((d) => {
                                d.allocations = (d.allocations ?? []).filter((x) => x.id !== a.id);
                              }),
                          })
                        }
                      >
                        Remove
                      </Button>
                    </View>,
                  ];
                })}
              />
            ) : (
              <Empty
                title="No explicit assignments"
                description={
                  manual
                    ? 'Assign positions and shares to give this project capacity.'
                    : 'The automatic scheduler currently chooses contributions from the team’s available capacity.'
                }
              />
            )}
          </View>
          {!!otherAllocations.length && (
            <View style={[styles.card, { padding: 0, overflow: 'hidden', marginBottom: 26 }]}>
              <T style={[styles.sectionTitle, { padding: 22 }]}>
                Other project reservations in this team
              </T>
              <DataTable
                minWidth={850}
                columns={[
                  { label: 'Project', flex: 1.5 },
                  { label: 'Position', flex: 1.3 },
                  { label: 'Share' },
                  { label: 'Dates', flex: 1.5 },
                  { label: 'Mode' },
                  { label: 'Actions', width: 100 },
                ]}
                rows={otherAllocations.map((a) => {
                  const p = s.positions.find((p) => p.id === a.positionId);
                  const other = s.projects.find((p) => p.id === a.projectId);
                  const active = isManual(s, a.projectId, a.teamId) && !other?.archived;
                  return [
                    other?.name ?? '',
                    p?.name || p?.role || '',
                    `${number(a.fraction * 100)}%`,
                    `${a.startDate} → ${a.endDate ?? 'ongoing'}`,
                    active ? 'Assigned' : 'Inactive',
                    <Button
                      small
                      variant="ghost"
                      onPress={() => router.setParams({ projectId: a.projectId, teamId: a.teamId })}
                    >
                      Open
                    </Button>,
                  ];
                })}
              />
            </View>
          )}
          <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
            <T style={[styles.sectionTitle, { padding: 22 }]}>Monthly project contribution</T>
            <DataTable
              columns={[
                { label: 'Month' },
                { label: 'Contributing positions' },
                { label: 'Project effort delivered' },
                { label: 'Available team effort' },
              ]}
              rows={forecast.monthlyCosts.map((m) => {
                const contributions = forecast.resourceUsage.filter(
                  (r) => r.teamId === team.id && r.projectId === project.id && r.month === m.month,
                );
                return [
                  m.month,
                  new Set(contributions.map((r) => r.positionId)).size,
                  `${number(contributions.reduce((n, r) => n + r.personWeeks, 0))} person-wks`,
                  `${number(forecast.capacity.find((c) => c.teamId === team.id && c.month === m.month)?.personWeeks ?? 0)} person-wks`,
                ];
              })}
            />
          </View>
        </>
      ) : (
        <View style={styles.card}>
          <Empty
            title="Start with a team estimate"
            description="Create a project and size a team’s contribution before drilling into its resources."
            action={<Button onPress={() => router.push('/projects')}>Open projects</Button>}
          />
        </View>
      )}
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
