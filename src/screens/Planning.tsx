import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { usePlanner } from '../data/PlannerContext';
import {
  baselineDrift,
  bottlenecks,
  captureBaseline,
  planningExportRows,
} from '../domain/planning';
import { uid } from '../domain/sample';
import { teamLabel } from '../domain/teams';
import { csvString, download } from '../domain/transfers';
import { progressForm, dependencyForm } from '../ui/planningForms';
import { teamEstimateForm } from '../ui/forms';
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
import { number, styles } from '../ui/theme';
import Portfolio from './Portfolio';
import WhatIf from './WhatIf';
import CapacityPlanning from './CapacityPlanning';
export default function Planning() {
  const params = useLocalSearchParams<{ tab?: string; projectId?: string; teamId?: string }>();
  const { scenario } = usePlanner();
  const tab = params.tab ?? 'review';
  return (
    <>
      <PageHeading
        eyebrow="Planning workspace"
        title="Turn the forecast into a plan."
        description="Review progress, explain delivery risks, organize the portfolio, and test alternatives."
      />
      <View style={[styles.wrap, { marginBottom: 24 }]}>
        {[
          ['review', 'Planning review'],
          ['portfolio', 'Portfolio & budgets'],
          ['whatif', 'What-if & ranges'],
          ['capacity', 'Availability & hiring'],
        ].map(([id, label]) => (
          <Button
            key={id}
            variant={tab === id ? 'primary' : 'secondary'}
            onPress={() => router.setParams({ tab: id, projectId: '', teamId: '' })}
          >
            {label!}
          </Button>
        ))}
      </View>
      {tab === 'portfolio' ? (
        <Portfolio key={scenario?.id} />
      ) : tab === 'whatif' ? (
        <WhatIf key={`${scenario?.id}:${params.teamId ?? ''}:${params.projectId ?? ''}`} />
      ) : tab === 'capacity' ? (
        <CapacityPlanning key={scenario?.id} />
      ) : (
        <PlanningReview key={scenario?.id} projectId={params.projectId} />
      )}
    </>
  );
}
function PlanningReview({ projectId }: { projectId?: string }) {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [selected, setSelected] = useState(projectId ?? '');
  const [baselineId, setBaselineId] = useState('');
  const [error, setError] = useState('');
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const editable = canEdit && !saving;
  const baseline = s.baselines?.find((b) => b.id === baselineId) ?? s.baselines?.at(-1);
  const rows = baselineDrift(s, forecast, baseline).filter(
    (r) => !selected || r.project.id === selected,
  );
  const issues = bottlenecks(s, forecast).filter((b) => !selected || b.projectId === selected);
  const estimates = s.estimates.filter(
    (e) =>
      (!selected || e.projectId === selected) &&
      !s.projects.find((p) => p.id === e.projectId)?.archived,
  );
  const dependencies = (s.dependencies ?? []).filter((d) => !selected || d.projectId === selected);
  const run = async (action: () => Promise<void>) => {
    setError('');
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <View style={{ gap: 24 }}>
      {!!error && <Banner error>{error}</Banner>}
      <View style={[styles.card, { gap: 16 }]}>
        <T style={styles.sectionTitle}>Weekly planning review</T>
        <T style={styles.subtitle}>
          Review date: {s.assumptions.statusDate ?? s.assumptions.startDate}. Remaining work starts
          on or after this date. Financial projections still include the full horizon; they are not
          actual spend.
        </T>
        <View style={styles.wrap}>
          <View style={{ minWidth: 240, flex: 1 }}>
            <Select
              label="Review project"
              value={selected}
              onChange={setSelected}
              options={[
                { label: 'All active projects', value: '' },
                ...s.projects
                  .filter((p) => !p.archived)
                  .map((p) => ({ label: p.name, value: p.id })),
              ]}
            />
          </View>
          <View style={{ minWidth: 240, flex: 1 }}>
            <Select
              label="Comparison baseline"
              value={baseline?.id ?? ''}
              onChange={setBaselineId}
              options={
                s.baselines?.length
                  ? s.baselines.map((b) => ({
                      label: `${b.name} · ${b.capturedDate}`,
                      value: b.id,
                    }))
                  : [{ label: 'No captured baseline', value: '' }]
              }
            />
          </View>
          <Button
            disabled={!editable}
            onPress={() =>
              setForm({
                title: 'Capture approved baseline',
                subtitle:
                  'Freezes today’s forecast dates and remaining effort for future comparison. Existing baselines cannot be edited.',
                initial: {
                  name: 'Approved baseline',
                  date: s.assumptions.statusDate ?? s.assumptions.startDate,
                  approved: false,
                },
                fields: [
                  { key: 'name', label: 'Baseline name', required: true },
                  { key: 'date', label: 'Baseline date', type: 'date', required: true },
                  {
                    key: 'approved',
                    label: 'This plan has been reviewed and approved',
                    type: 'checkbox',
                  },
                ],
                save: async (v) => {
                  if (!v.approved)
                    throw new Error('Confirm approval before capturing the baseline.');
                  await update((d) => {
                    d.baselines = [
                      ...(d.baselines ?? []),
                      captureBaseline(d, forecast, uid(), v.name, v.date),
                    ];
                  });
                },
              })
            }
          >
            Capture baseline
          </Button>
          <Button
            variant="secondary"
            onPress={() =>
              download(
                csvString(planningExportRows(s, forecast).review),
                'planning-review.csv',
                'text/csv',
              )
            }
          >
            Export review
          </Button>
        </View>
        {!baseline && (
          <T style={styles.caption}>
            Capture a baseline before the next round of changes to measure delivery drift.
          </T>
        )}
        <DataTable
          minWidth={1000}
          columns={[
            { label: 'Project', flex: 1.5 },
            { label: 'Baseline completion' },
            { label: 'Current completion' },
            { label: 'Drift (calendar days)' },
            { label: 'Remaining PW' },
            { label: 'Review status' },
            { label: 'Plan' },
          ]}
          rows={rows.map((r) => [
            r.project.name,
            r.baseline ?? (r.newSinceBaseline ? 'New project' : 'Not captured / unresolved'),
            r.current ?? 'Unresolved',
            r.days === null ? '—' : `${r.days > 0 ? '+' : ''}${r.days}`,
            number(r.effort),
            <Chip tone={r.reviewed ? 'green' : 'amber'}>
              {r.reviewed ? 'Reviewed' : 'Needs check-in'}
            </Chip>,
            <Button
              small
              variant="ghost"
              onPress={() =>
                router.push({ pathname: '/projects', params: { projectId: r.project.id } })
              }
            >
              Open plan
            </Button>,
          ])}
        />
      </View>
      <View style={[styles.card, { gap: 14 }]}>
        <T style={styles.sectionTitle}>Remaining work by team</T>
        <T style={styles.caption}>
          Check in each team when advancing the review date. A reduced estimate represents work
          already done; completing a milestone alone does not reduce remaining effort.
        </T>
        <DataTable
          minWidth={1000}
          columns={[
            { label: 'Project', flex: 1.4 },
            { label: 'Team' },
            { label: 'Expected / range PW' },
            { label: 'Required role' },
            { label: 'Last reviewed' },
            { label: 'Actions', flex: 1.5 },
          ]}
          rows={estimates.map((e) => [
            s.projects.find((p) => p.id === e.projectId)!.name,
            teamLabel(s.teams.find((t) => t.id === e.teamId)!),
            `${number(e.personWeeks)} · ${e.optimistic ?? '—'}–${e.pessimistic ?? '—'}`,
            e.requiredRole || 'Any role',
            e.reviewedDate ?? 'Never',
            <View style={styles.wrap}>
              <Button
                small
                disabled={!editable}
                onPress={() => setForm(progressForm(s, update, e))}
              >
                Check in
              </Button>
              <Button
                small
                variant="ghost"
                disabled={!editable}
                onPress={() =>
                  setForm(
                    teamEstimateForm(
                      s,
                      update,
                      s.projects.find((p) => p.id === e.projectId)!,
                      s.teams.find((t) => t.id === e.teamId)!,
                    ),
                  )
                }
              >
                Effort & role
              </Button>
            </View>,
          ])}
        />
      </View>
      <View style={[styles.card, { gap: 14 }]}>
        <T style={styles.sectionTitle}>Bottlenecks and next actions</T>
        <T style={styles.caption}>
          These explanations identify relevant constraints. A what-if calculation measures the
          effect of changing them; shared commitments alone do not prove a cause.
        </T>
        {!issues.length ? (
          <Empty
            title="No current delivery issues"
            description="Add team estimates and keep progress current to maintain a useful forecast."
          />
        ) : (
          <DataTable
            minWidth={1050}
            columns={[
              { label: 'Project / team' },
              { label: 'Constraint' },
              { label: 'Evidence', flex: 2.5 },
              { label: 'Next action', flex: 1.2 },
            ]}
            rows={issues.map((b) => [
              `${s.projects.find((p) => p.id === b.projectId)!.name}${b.teamId ? ` · ${s.teams.find((t) => t.id === b.teamId)!.name}` : ''}`,
              b.kind,
              b.detail,
              <Button
                small
                variant="ghost"
                onPress={() =>
                  b.action === 'Try a priority change'
                    ? router.setParams({ tab: 'whatif' })
                    : b.action === 'Adjust assignments' || b.action === 'Review matching positions'
                      ? router.push({
                          pathname: '/resources',
                          params: { projectId: b.projectId, teamId: b.teamId ?? '' },
                        })
                      : b.action === 'Review availability' || b.action === 'Review hiring dates'
                        ? router.setParams({ tab: 'capacity' })
                        : router.push({ pathname: '/projects', params: { projectId: b.projectId } })
                }
              >
                {b.action}
              </Button>,
            ])}
          />
        )}
      </View>
      <View style={[styles.card, { gap: 14 }]}>
        <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <T style={styles.sectionTitle}>Dependency handoffs</T>
          <Button
            disabled={!editable || !s.estimates.length}
            onPress={() => setForm(dependencyForm(s, update, selected || undefined))}
          >
            Add handoff
          </Button>
        </View>
        <DataTable
          minWidth={950}
          columns={[
            { label: 'Waiting project / team', flex: 1.5 },
            { label: 'Predecessor', flex: 2 },
            { label: 'Lag' },
            { label: 'Actions' },
          ]}
          rows={dependencies.map((d) => [
            `${s.projects.find((p) => p.id === d.projectId)!.name} · ${s.teams.find((t) => t.id === d.teamId)!.name}`,
            `${s.projects.find((p) => p.id === d.predecessorProjectId)!.name} · ${d.predecessorMilestoneId ? s.milestones?.find((m) => m.id === d.predecessorMilestoneId)?.name : d.predecessorTeamId ? s.teams.find((t) => t.id === d.predecessorTeamId)?.name : 'all teams complete'}`,
            `${d.lagDays} days`,
            <View style={styles.wrap}>
              <Button
                small
                variant="ghost"
                disabled={!editable}
                onPress={() => setForm(dependencyForm(s, update, undefined, d))}
              >
                Edit
              </Button>
              <Button
                small
                variant="ghost"
                disabled={!editable}
                onPress={() =>
                  void run(() =>
                    update((x) => {
                      x.dependencies = x.dependencies?.filter((a) => a.id !== d.id);
                    }),
                  )
                }
              >
                Remove
              </Button>
            </View>,
          ])}
        />
        <T style={styles.caption}>
          Handoffs release work on the day after completion plus the lag, then use the next working
          day. Archived or unfinished predecessors can block delivery. Milestone blockers remain
          visible risks until resolved.
        </T>
      </View>
      {!!s.progressUpdates?.length && (
        <View style={[styles.card, { gap: 12 }]}>
          <T style={styles.sectionTitle}>Recent check-ins</T>
          <DataTable
            minWidth={750}
            columns={[
              { label: 'Date' },
              { label: 'Project / team' },
              { label: 'Previous → remaining PW' },
              { label: 'Notes', flex: 2 },
            ]}
            rows={[...s.progressUpdates]
              .reverse()
              .filter(
                (u) =>
                  !selected ||
                  s.estimates.find((e) => e.id === u.estimateId)?.projectId === selected,
              )
              .slice(0, 30)
              .map((u) => {
                const e = s.estimates.find((e) => e.id === u.estimateId);
                return [
                  u.date,
                  e
                    ? `${s.projects.find((p) => p.id === e.projectId)?.name} · ${s.teams.find((t) => t.id === e.teamId)?.name}`
                    : 'Removed estimate',
                  `${number(u.previous)} → ${number(u.remaining)}`,
                  u.note,
                ];
              })}
          />
        </View>
      )}
      <FormDialog config={form} onClose={() => setForm(null)} />
    </View>
  );
}
