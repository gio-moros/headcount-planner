import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Archive, ArrowRight, Plus } from 'lucide-react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { usePlanner } from '../data/PlannerContext';
import { projectForm, teamEstimateForm } from '../ui/forms';
import { Select } from '../ui/Select';
import { groupProjectsByTeam } from '../domain/projectGroups';
import TeamProjects from './TeamProjects';
import ProjectPlan from './ProjectPlan';
import { projectPlanSummary } from '../domain/projectPlanning';
import {
  filterPortfolioProjects,
  projectThemes,
  projectClassification,
} from '../domain/projectClassification';
import { colors, number, styles } from '../ui/theme';
import {
  Button,
  Chip,
  DataTable,
  Empty,
  FormDialog,
  PageHeading,
  T,
  type FormConfig,
} from '../ui/primitives';
export default function Projects() {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [archived, setArchived] = useState(false);
  const [groupBy, setGroupBy] = useState('project');
  const [businessUnit, setBusinessUnit] = useState('all');
  const [theme, setTheme] = useState('all');
  useEffect(() => {
    setBusinessUnit('all');
    setTheme('all');
  }, [scenario?.id]);
  const { projectId } = useLocalSearchParams<{ projectId?: string }>();
  if (!scenario || !forecast) return null;
  if (projectId) return <ProjectPlan key={`${scenario.id}:${projectId}`} projectId={projectId} />;
  const s = scenario.inputs;
  const projects = filterPortfolioProjects(s, {
    businessUnitId: businessUnit === 'all' ? null : businessUnit,
    themeId: theme === 'all' ? null : theme,
  })
    .filter((p) => archived || !p.archived)
    .sort((a, b) => a.priority - b.priority || a.deadline.localeCompare(b.deadline));
  const teamGroups = groupProjectsByTeam({ ...s, projects }, forecast.delivery, archived);
  return (
    <>
      <PageHeading
        eyebrow="Work & delivery"
        title="Turn ambition into a plan."
        description="Plan owners, team contributions, and delivery milestones. See when the work can realistically land."
        actions={
          <>
            <Button variant="secondary" onPress={() => router.push('/roadmap')}>
              View roadmap
            </Button>
            <Button
              icon={Plus}
              disabled={!canEdit || !s.teams.length}
              onPress={() => setForm(projectForm(s, update))}
            >
              New project
            </Button>
          </>
        }
      />
      <View
        style={[
          styles.row,
          { justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap' },
        ]}
      >
        <View style={[styles.row, { flexWrap: 'wrap' }]}>
          <T style={styles.caption}>Group by</T>
          <Select
            label="Group projects by"
            value={groupBy}
            onChange={setGroupBy}
            options={[
              { label: 'Project', value: 'project' },
              { label: 'Team', value: 'team' },
            ]}
          />
        </View>
        <Button small variant="ghost" onPress={() => setArchived(!archived)}>
          {archived ? 'Hide archived' : 'Show archived'}
        </Button>
      </View>
      <View style={[styles.wrap, { marginBottom: 16 }]}>
        <Select
          label="Project business unit"
          value={businessUnit}
          onChange={setBusinessUnit}
          options={[
            { label: 'All business units', value: 'all' },
            { label: 'Unassigned business unit', value: '' },
            ...(s.businessUnits ?? []).map((b) => ({ label: b.name, value: b.id })),
          ]}
        />
        <Select
          label="Project theme filter"
          value={theme}
          onChange={setTheme}
          options={[
            { label: 'All project themes', value: 'all' },
            { label: 'Unassigned theme', value: '' },
            ...projectThemes(s).map((t) => ({ label: t.name, value: t.id })),
          ]}
        />
        <Button
          small
          variant="ghost"
          onPress={() => router.push({ pathname: '/planning', params: { tab: 'portfolio' } })}
        >
          Manage business units & themes
        </Button>
      </View>
      <T style={[styles.caption, { marginBottom: 20 }]}>
        {groupBy === 'team'
          ? 'A project appears under every participating team. Each row and team total includes only that team’s effort.'
          : 'Scheduled by priority, then deadline. Each project can carry a separate effort estimate for every participating team.'}
      </T>
      {groupBy === 'team' && projects.length > 0 ? (
        <TeamProjects
          {...teamGroups}
          canEdit={canEdit && !saving}
          onEditEffort={(project, team) => setForm(teamEstimateForm(s, update, project, team))}
          onEditProject={(project) => setForm(projectForm(s, update, project))}
          onOpenProject={(project) =>
            router.push({ pathname: '/projects', params: { projectId: project.id } })
          }
          onResources={(project, team) =>
            router.push({
              pathname: '/resources',
              params: { projectId: project.id, teamId: team.id },
            })
          }
        />
      ) : (
        <View style={{ gap: 22 }}>
          {projects.map((p) => {
            const plan = projectPlanSummary(s, forecast, p);
            const delivery = forecast.delivery.filter((d) => d.projectId === p.id);
            const atRisk = delivery.some((d) => d.onTime === false) || plan.risks.length > 0;
            const pending = delivery.some((d) => d.onTime === null);
            const effort = s.estimates
              .filter((e) => e.projectId === p.id)
              .reduce((n, e) => n + e.personWeeks, 0);
            return (
              <View key={p.id} style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
                <View style={{ padding: 24, gap: 12 }}>
                  <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                    <View
                      style={[
                        styles.row,
                        {
                          flexWrap: 'wrap',
                          flexBasis: 340,
                          flexGrow: 1,
                          flexShrink: 1,
                          minWidth: 0,
                        },
                      ]}
                    >
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          backgroundColor: colors.sidebar,
                          borderRadius: 9,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <T style={{ fontFamily: 'Manrope_700Bold' }}>
                          {String(p.priority).padStart(2, '0')}
                        </T>
                      </View>
                      <T
                        accessibilityRole="header"
                        style={[styles.sectionTitle, { flexShrink: 1, minWidth: 0 }]}
                      >
                        {p.name}
                      </T>
                      <Chip
                        tone={
                          p.archived
                            ? 'neutral'
                            : !delivery.length
                              ? 'neutral'
                              : pending && !atRisk
                                ? 'neutral'
                                : atRisk
                                  ? 'amber'
                                  : 'green'
                        }
                      >
                        {p.archived
                          ? 'Archived'
                          : !delivery.length
                            ? 'Needs sizing'
                            : pending && !atRisk
                              ? 'Beyond horizon'
                              : atRisk
                                ? plan.risks.length
                                  ? 'Needs attention'
                                  : 'Needs capacity'
                                : 'On track'}
                      </Chip>
                    </View>
                    <View
                      style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap', maxWidth: '100%' }}
                    >
                      <Button
                        small
                        onPress={() =>
                          router.push({ pathname: '/projects', params: { projectId: p.id } })
                        }
                      >
                        Open plan
                      </Button>
                      <Button
                        variant="secondary"
                        small
                        disabled={!canEdit}
                        onPress={() => setForm(projectForm(s, update, p))}
                      >
                        Edit project
                      </Button>
                      <Button
                        variant="ghost"
                        small
                        icon={Archive}
                        disabled={!canEdit || saving}
                        onPress={() =>
                          void update((d) => {
                            d.projects = d.projects.map((x) =>
                              x.id === p.id ? { ...x, archived: !x.archived } : x,
                            );
                          }).catch(() => {})
                        }
                      >
                        {p.archived ? 'Restore' : 'Archive'}
                      </Button>
                    </View>
                  </View>
                  <T style={styles.subtitle}>
                    {p.description || 'Add a description to give the team more context.'}
                  </T>
                  <View style={styles.wrap}>
                    <Chip tone="neutral">{projectClassification(s, p).businessUnit}</Chip>
                    <Chip tone="neutral">{projectClassification(s, p).theme}</Chip>
                  </View>
                  <View style={[styles.row, { flexWrap: 'wrap', gap: 22 }]}>
                    <T style={styles.caption}>
                      Primary team ·{' '}
                      {s.teams.find((t) => t.id === p.primaryTeamId)?.name ?? 'Not assigned'}
                    </T>
                    <T style={styles.caption}>
                      Engineering · {p.engineeringOwner || 'Not assigned'}
                    </T>
                    <T style={styles.caption}>Product · {p.productOwner || 'Not assigned'}</T>
                  </View>
                  <View style={[styles.row, { gap: 26, flexWrap: 'wrap' }]}>
                    <T style={styles.caption}>
                      Starts <T style={{ fontSize: 12 }}>{p.startDate}</T>
                    </T>
                    <T style={styles.caption}>
                      Target <T style={{ fontSize: 12 }}>{p.deadline}</T>
                    </T>
                    <T style={styles.caption}>
                      Effort <T style={{ fontSize: 12 }}>{number(effort)} person-weeks</T>
                    </T>
                  </View>
                  <T style={styles.caption}>
                    {plan.milestones.filter((m) => m.status === 'complete').length}/
                    {plan.milestones.length} milestones complete
                    {plan.nextMilestone
                      ? ` · Next: ${plan.nextMilestone.name} · ${plan.nextMilestone.targetDate}`
                      : ''}
                  </T>
                </View>
                <DataTable
                  minWidth={1000}
                  columns={[
                    { label: 'Team', flex: 1.4 },
                    { label: 'Size', width: 100 },
                    { label: 'Remaining effort' },
                    { label: 'Forecast completion', flex: 1.3 },
                    { label: 'Outlook', width: 155 },
                    { label: 'Actions', width: 110 },
                  ]}
                  rows={s.estimates
                    .filter((e) => e.projectId === p.id)
                    .map((e) => {
                      const d = delivery.find((d) => d.teamId === e.teamId);
                      return [
                        <View style={{ gap: 5 }}>
                          <T style={{ fontSize: 13 }}>
                            {s.teams.find((t) => t.id === e.teamId)?.name ?? ''}
                          </T>
                          <T style={styles.caption}>
                            {e.teamId === p.primaryTeamId
                              ? 'Primary team'
                              : p.primaryTeamId
                                ? 'Dependency team'
                                : 'Participating team'}
                          </T>
                        </View>,
                        e.size,
                        `${number(e.personWeeks)} person-wks`,
                        d?.completionDate ?? (p.archived ? 'Not scheduled' : 'Beyond horizon'),
                        <Chip
                          tone={!d || d.onTime === null ? 'neutral' : d.onTime ? 'green' : 'amber'}
                        >
                          {!d
                            ? 'Not scheduled'
                            : d.onTime === null
                              ? 'Beyond horizon'
                              : d.onTime
                                ? 'On track'
                                : d.completionDate
                                  ? 'After target'
                                  : 'Unfinished'}
                        </Chip>,
                        <Button
                          small
                          variant="secondary"
                          onPress={() =>
                            router.push({
                              pathname: '/resources',
                              params: { projectId: p.id, teamId: e.teamId },
                            })
                          }
                        >
                          Resources
                        </Button>,
                      ];
                    })}
                />
                {atRisk && (
                  <View
                    style={[
                      styles.row,
                      { padding: 16, justifyContent: 'space-between', backgroundColor: '#FBFAF3' },
                    ]}
                  >
                    <T style={{ fontSize: 12, color: colors.amber }}>
                      Review at-risk team estimates and milestones in the project plan.
                    </T>
                    <Button
                      small
                      variant="ghost"
                      icon={ArrowRight}
                      onPress={() =>
                        router.push({ pathname: '/projects', params: { projectId: p.id } })
                      }
                    >
                      Review plan
                    </Button>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
      {!projects.length && (
        <View style={styles.card}>
          <Empty
            title={
              s.projects.length ? 'No projects match these filters' : 'What’s on your roadmap?'
            }
            description={
              s.projects.length
                ? 'Try another business unit or theme, or include archived projects.'
                : s.teams.length
                  ? 'Add your first project and size the remaining work for each team.'
                  : 'Create a team first, then add your first project.'
            }
            action={
              !s.teams.length ? (
                <Button onPress={() => router.push('/teams')}>Create a team</Button>
              ) : undefined
            }
          />
        </View>
      )}
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
