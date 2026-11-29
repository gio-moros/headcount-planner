import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowLeft, Plus } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { milestoneOutlook, projectPlanSummary } from '../domain/projectPlanning';
import { milestoneForm, projectForm, teamEstimateForm } from '../ui/forms';
import { csvString, download, projectPlanRows } from '../domain/transfers';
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
import { colors, number, styles } from '../ui/theme';
import ProjectTimeline from './ProjectTimeline';
import { projectClassification } from '../domain/projectClassification';

export default function ProjectPlan({ projectId }: { projectId: string }) {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const project = s.projects.find((p) => p.id === projectId);
  if (!project)
    return (
      <Empty
        title="Project not found"
        description="Choose a project in this scenario."
        action={<Button onPress={() => router.push('/projects')}>Back to projects</Button>}
      />
    );
  const plan = projectPlanSummary(s, forecast, project);
  const editable = canEdit && !saving;
  const primary = s.teams.find((t) => t.id === project.primaryTeamId);
  const milestones = forecast.milestones.filter((m) => m.projectId === project.id);
  const teamGroups = [
    {
      title: 'Primary team estimate',
      estimates: plan.estimates.filter((e) => e.teamId === project.primaryTeamId),
    },
    {
      title: primary ? 'Dependency team estimates' : 'Participating team estimates',
      estimates: plan.estimates.filter((e) => e.teamId !== project.primaryTeamId),
    },
  ];
  return (
    <>
      <PageHeading
        eyebrow="Project delivery plan"
        title={project.name}
        description={project.description || 'Describe the outcome this project needs to deliver.'}
        actions={
          <>
            <Button
              variant="secondary"
              onPress={() =>
                router.push({ pathname: '/planning', params: { projectId, tab: 'review' } })
              }
            >
              Progress & dependencies
            </Button>
            <Button variant="ghost" icon={ArrowLeft} onPress={() => router.push('/projects')}>
              All projects
            </Button>
            <Button
              variant="secondary"
              disabled={Platform.OS !== 'web'}
              onPress={() =>
                download(
                  csvString(
                    projectPlanRows(s, forecast).milestones.filter(
                      (m) => m['Project ID'] === project.id,
                    ),
                  ),
                  'project-milestones.csv',
                  'text/csv',
                )
              }
            >
              Export milestones
            </Button>
            <Button disabled={!editable} onPress={() => setForm(projectForm(s, update, project))}>
              Edit project plan
            </Button>
          </>
        }
      />
      {project.archived && (
        <Banner>
          This project is archived. Open milestones and team work are excluded from the delivery
          forecast.
        </Banner>
      )}
      <View style={[styles.wrap, { marginBottom: 24 }]}>
        {[
          ['Business unit', projectClassification(s, project).businessUnit],
          ['Primary theme', projectClassification(s, project).theme],
          ['Primary team', primary?.name || 'Not assigned'],
          ['Engineering owner', project.engineeringOwner || 'Not assigned'],
          ['Product owner', project.productOwner || 'Not assigned'],
        ].map(([label, value]) => (
          <View key={label} style={[styles.card, { flex: 1, minWidth: 210, gap: 10 }]}>
            <T style={styles.caption}>{label}</T>
            <T style={styles.sectionTitle}>{value}</T>
          </View>
        ))}
      </View>
      <View style={[styles.card, { marginBottom: 24, gap: 18 }]}>
        <View style={[styles.wrap, { gap: 30 }]}>
          {[
            ['Planned delivery', `${project.startDate} → ${project.deadline}`],
            [
              'Forecast delivery',
              project.archived
                ? 'Not scheduled'
                : (plan.completionDate ??
                  (plan.estimates.length ? 'Beyond horizon' : 'Needs sizing')),
            ],
            ['Total remaining effort', `${number(plan.personWeeks)} person-weeks`],
            [
              'Next open milestone',
              plan.nextMilestone
                ? `${plan.nextMilestone.name} · ${plan.nextMilestone.targetDate}`
                : 'No open milestones',
            ],
          ].map(([label, value]) => (
            <View key={label} style={{ flex: 1, minWidth: 190, gap: 8 }}>
              <T style={styles.caption}>{label}</T>
              <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 15 }}>{value}</T>
            </View>
          ))}
        </View>
        {!!plan.risks.length && (
          <Banner>
            {plan.risks.length} open milestone{plan.risks.length === 1 ? '' : 's'} need attention.
            Review the team contribution, resource allocation, target date, or blocker below.
          </Banner>
        )}
        {!!plan.missing.length && (
          <View style={{ gap: 6 }}>
            <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 13 }}>Complete the plan</T>
            {plan.missing.map((item) => (
              <T key={item} style={styles.caption}>
                • {item}
              </T>
            ))}
          </View>
        )}
      </View>
      <View style={{ marginBottom: 26 }}>
        <ProjectTimeline
          start={project.startDate}
          entries={[
            ...plan.milestones.map((m) => ({
              id: m.id,
              label: m.name,
              target: m.targetDate,
              forecast: milestones.find((x) => x.milestoneId === m.id)?.forecastDate ?? null,
              actual: m.status === 'complete',
            })),
            {
              id: 'project-delivery',
              label: 'Full project delivery',
              target: project.deadline,
              forecast: plan.completionDate,
            },
          ]}
        />
      </View>
      <View style={{ gap: 24, marginBottom: 26 }}>
        {teamGroups.map((group) => (
          <View key={group.title} style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
            <View
              style={[
                styles.row,
                { justifyContent: 'space-between', padding: 22, flexWrap: 'wrap' },
              ]}
            >
              <T style={styles.sectionTitle}>{group.title}</T>
              <Button
                small
                variant="ghost"
                disabled={!editable}
                onPress={() => setForm(projectForm(s, update, project))}
              >
                Manage teams
              </Button>
            </View>
            {group.estimates.length ? (
              <DataTable
                minWidth={1000}
                columns={[
                  { label: 'Team & deliverable', flex: 2.4 },
                  { label: 'Estimate' },
                  { label: 'Forecast' },
                  { label: 'Unfinished at horizon' },
                  { label: 'Actions', width: 205 },
                ]}
                rows={group.estimates.map((e) => {
                  const team = s.teams.find((t) => t.id === e.teamId)!;
                  const delivery = plan.delivery.find((d) => d.teamId === e.teamId);
                  return [
                    <View style={{ gap: 6 }}>
                      <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 14 }}>{team.name}</T>
                      <T style={styles.caption}>
                        {e.deliverable || 'Describe what this team needs to deliver.'}
                      </T>
                      <T style={styles.caption}>
                        {e.allocationMode === 'manual'
                          ? 'Assigned positions'
                          : 'Automatic team capacity'}
                      </T>
                    </View>,
                    `${e.size} · ${number(e.personWeeks)} person-wks`,
                    <View style={{ gap: 6 }}>
                      <T style={{ fontSize: 13 }}>
                        {delivery?.completionDate ??
                          (project.archived ? 'Not scheduled' : 'Beyond horizon')}
                      </T>
                      {delivery && (
                        <Chip
                          tone={
                            delivery.onTime === null
                              ? 'neutral'
                              : delivery.onTime
                                ? 'green'
                                : 'amber'
                          }
                        >
                          {delivery.onTime === null
                            ? 'Beyond horizon'
                            : delivery.onTime
                              ? 'On track'
                              : 'Needs capacity'}
                        </Chip>
                      )}
                    </View>,
                    delivery ? `${number(delivery.remaining)} person-wks` : 'Not scheduled',
                    <View style={[styles.row, { gap: 4 }]}>
                      <Button
                        small
                        variant="secondary"
                        disabled={!editable}
                        onPress={() => setForm(teamEstimateForm(s, update, project, team))}
                      >
                        Edit effort
                      </Button>
                      <Button
                        small
                        variant="ghost"
                        onPress={() =>
                          router.push({
                            pathname: '/resources',
                            params: { projectId: project.id, teamId: team.id },
                          })
                        }
                      >
                        Resources
                      </Button>
                    </View>,
                  ];
                })}
              />
            ) : (
              <Empty
                title={
                  group.title === 'Primary team estimate'
                    ? 'Choose a primary team'
                    : 'No dependency teams'
                }
                description={
                  group.title === 'Primary team estimate'
                    ? 'Edit the project plan to select a primary team and size its work.'
                    : 'Add another team’s estimate when this project needs a supporting contribution.'
                }
              />
            )}
          </View>
        ))}
      </View>
      <T style={[styles.caption, { marginBottom: 26 }]}>
        Each team contributes its own remaining effort. All participating teams must finish for the
        project to complete. Dependency labels describe team contributions; the scheduler does not
        sequence handoffs or blockers automatically.
      </T>
      <View
        style={[
          styles.row,
          { justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 15 },
        ]}
      >
        <T style={styles.sectionTitle}>Delivery milestones</T>
        <Button
          icon={Plus}
          disabled={!editable}
          onPress={() => setForm(milestoneForm(s, update, project))}
        >
          Add milestone
        </Button>
      </View>
      <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
        {plan.milestones.length ? (
          <DataTable
            minWidth={1200}
            columns={[
              { label: 'Milestone & deliverable', flex: 2 },
              { label: 'Owner / status', flex: 1.2 },
              { label: 'Effort checkpoint', flex: 1.5 },
              { label: 'Target' },
              { label: 'Forecast / actual', flex: 1.2 },
              { label: 'Outlook', width: 140 },
              { label: 'Actions', width: 150 },
            ]}
            rows={plan.milestones.map((m) => {
              const result = milestones.find((x) => x.milestoneId === m.id);
              const scope =
                s.teams.find((t) => t.id === m.teamId)?.name ?? 'All participating teams';
              return [
                <View style={{ gap: 6 }}>
                  <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 13 }}>{m.name}</T>
                  <T style={styles.caption}>{m.description || 'Add acceptance criteria.'}</T>
                </View>,
                <View style={{ gap: 6 }}>
                  <T style={{ fontSize: 13 }}>{m.owner || 'Not assigned'}</T>
                  <T style={styles.caption}>{m.status.replace('_', ' ')}</T>
                </View>,
                <View style={{ gap: 6 }}>
                  <T style={{ fontSize: 13 }}>
                    {number(m.effortPercent)}% · {scope}
                  </T>
                  {result?.teams.map((t) => (
                    <T key={t.teamId} style={styles.caption}>
                      {s.teams.find((x) => x.id === t.teamId)?.name}:{' '}
                      {number(t.requiredPersonWeeks)} person-wks
                    </T>
                  ))}
                </View>,
                m.targetDate,
                <View>
                  <T style={{ fontSize: 13 }}>{result?.forecastDate ?? 'Not available'}</T>
                  <T style={styles.caption}>
                    {m.status === 'complete' ? 'Recorded completion' : 'Capacity forecast'}
                  </T>
                </View>,
                <Chip
                  tone={
                    result?.state === 'blocked' || result?.onTime === false
                      ? 'amber'
                      : result?.onTime
                        ? 'green'
                        : 'neutral'
                  }
                >
                  {milestoneOutlook(result)}
                </Chip>,
                <View style={[styles.row, { gap: 2 }]}>
                  <Button
                    small
                    variant="ghost"
                    disabled={!editable}
                    onPress={() => setForm(milestoneForm(s, update, project, m))}
                  >
                    Edit
                  </Button>
                  <Button
                    small
                    variant="ghost"
                    disabled={!editable}
                    onPress={() =>
                      setForm({
                        title: 'Remove milestone?',
                        subtitle: m.name,
                        initial: {},
                        fields: [],
                        submitLabel: 'Remove milestone',
                        save: async () =>
                          update((d) => {
                            d.milestones = (d.milestones ?? []).filter((x) => x.id !== m.id);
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
            title="Define the steps to delivery"
            description="Add checkpoints such as design approval, API readiness, beta, and launch. Set an owner, acceptance criteria, and a target date for each."
          />
        )}
      </View>
      <T style={[styles.caption, { marginTop: 12, color: colors.muted }]}>
        Milestone forecasts use cumulative percentages of the current remaining team estimates and
        the same daily capacity allocation as delivery. They add no extra effort or cost. Completed
        milestones use the recorded date; update remaining estimates separately as work is
        completed. Open milestone dates also inform hiring gaps.
      </T>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
