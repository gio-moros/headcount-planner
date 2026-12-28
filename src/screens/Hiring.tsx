import React, { useState } from 'react';
import { View } from 'react-native';
import { ArrowRight, Check, Plus, UserPlus } from 'lucide-react-native';
import { PositionCompensation } from '../ui/PositionCompensation';
import { usePlanner } from '../data/PlannerContext';
import { sortedTeams, teamLabel } from '../domain/teams';
import { newPosition } from '../domain/sample';
import { addDays } from '../domain/dates';
import { colors, number, styles } from '../ui/theme';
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
import { positionForm } from '../ui/forms';
export default function Hiring() {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const f = forecast;
  const proposals = s.positions.filter((p) => p.status === 'proposal');
  const planned = s.positions.filter((p) => p.status === 'planned');
  const propose = (teamId: string, quantity: number, start: string) =>
    setForm({
      title: 'Build a hiring proposal',
      subtitle:
        'Proposals stay outside capacity and spending until you convert them into planned hires.',
      initial: {
        teamId,
        quantity: quantity || 1,
        template: s.assumptions.roleDefaults[0]?.id ?? '',
        role: '',
        level: '',
        salary: '',
        currency: 'USD',
        startDate: start,
        rampDays: s.assumptions.rampDays,
      },
      fields: [
        {
          key: 'teamId',
          label: 'Team',
          type: 'select',
          options: sortedTeams(s.teams.filter((t) => !t.archived)).map((t) => ({
            label: teamLabel(t),
            value: t.id,
          })),
          required: true,
        },
        { key: 'quantity', label: 'Number of full-time positions', type: 'number', required: true },
        {
          key: 'template',
          label: 'Role default',
          type: 'select',
          options: [
            { label: 'Custom role and compensation', value: '' },
            ...s.assumptions.roleDefaults.map((r) => ({
              label: `${r.name} · ${r.level} · ${r.annualSalary ?? 'Not costed'} ${r.currency}`,
              value: r.id,
            })),
          ],
        },
        { key: 'role', label: 'Role', required: true, hide: (v) => !!v.template },
        { key: 'level', label: 'Level', hide: (v) => !!v.template },
        {
          key: 'salary',
          label: 'Annual full-time salary',
          type: 'number',
          hide: (v) => !!v.template,
          hint: 'Blank means compensation is not yet known.',
        },
        { key: 'currency', label: 'Currency', required: true, hide: (v) => !!v.template },
        { key: 'startDate', label: 'Expected start date', type: 'date', required: true },
        { key: 'rampDays', label: 'Ramp-up days', type: 'number', required: true },
      ],
      submitLabel: 'Create proposals',
      save: async (v) => {
        const count = Number(v.quantity);
        if (!Number.isInteger(count) || count < 1 || count > 1024)
          throw new Error('Enter between 1 and 1,024 whole positions.');
        const template = s.assumptions.roleDefaults.find((r) => r.id === v.template);
        await update((d) => {
          for (let i = 0; i < count; i++)
            d.positions.push({
              ...newPosition(v.teamId, v.startDate),
              status: 'proposal',
              role: template?.name ?? v.role,
              level: template?.level ?? v.level,
              annualSalary: template
                ? template.annualSalary
                : v.salary === ''
                  ? null
                  : Number(v.salary),
              currency: template?.currency ?? v.currency.toUpperCase(),
              rampDays: Number(v.rampDays),
            });
        }, 'Proposals created. Review costs, then convert them to planned hires.');
      },
    });
  return (
    <>
      <PageHeading
        eyebrow="Capacity into action"
        title="Close the gap. Know the cost."
        description="Explore staffing needs, then build the hiring plan that works for you."
        actions={
          <Button
            icon={Plus}
            disabled={!canEdit || !s.teams.some((t) => !t.archived)}
            onPress={() =>
              propose(
                s.teams.find((t) => !t.archived)!.id,
                1,
                addDays(
                  s.assumptions.statusDate ?? s.assumptions.startDate,
                  s.assumptions.hiringLeadDays,
                ),
              )
            }
          >
            Propose hires
          </Button>
        }
      />
      <Banner>
        These are team-level capacity estimates, not role recommendations. They assume work scales
        linearly with FTE and use your hiring lead time of {s.assumptions.hiringLeadDays} days and{' '}
        {s.assumptions.rampDays}-day ramp-up. Only deadlines within the forecast horizon are
        included.
      </Banner>
      <View style={[styles.wrap, { marginBottom: 30 }]}>
        {f.staffingGaps
          .filter((g) => !s.teams.find((t) => t.id === g.teamId)?.archived)
          .map((g) => (
            <View key={g.teamId} style={[styles.card, { flex: 1, minWidth: 265, gap: 15 }]}>
              <View style={[styles.row, { justifyContent: 'space-between' }]}>
                <T style={styles.sectionTitle}>{s.teams.find((t) => t.id === g.teamId)?.name}</T>
                <UserPlus size={18} color={colors.muted} />
              </View>
              <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 34, letterSpacing: -1 }}>
                {g.feasible ? `${number(g.additionalFte ?? 0)} FTE` : 'Replan'}
              </T>
              <T style={[styles.caption, { minHeight: 35 }]}>
                {g.feasible
                  ? g.additionalFte
                    ? `${g.roundedHires} full-time hires would cover the mathematical gap.`
                    : 'Current capacity covers all in-horizon deadlines.'
                  : g.reason}
              </T>
              <T style={styles.caption}>Earliest start: {g.earliestStart}</T>
              <Button
                variant="secondary"
                icon={ArrowRight}
                disabled={!canEdit || !g.feasible || !g.roundedHires}
                onPress={() => propose(g.teamId, g.roundedHires ?? 1, g.earliestStart)}
              >
                Build proposal
              </Button>
            </View>
          ))}
      </View>
      <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 15 }]}>
        <T style={styles.sectionTitle}>Hiring proposals</T>
        <Chip tone="amber">{`${proposals.length} not yet in forecast`}</Chip>
      </View>
      <View style={[styles.card, { padding: 0, overflow: 'hidden', marginBottom: 28 }]}>
        {proposals.length ? (
          <DataTable
            minWidth={900}
            columns={[
              { label: 'Role', flex: 1.5 },
              { label: 'Team' },
              { label: 'Compensation', flex: 1.3 },
              { label: 'Start date' },
              { label: 'Actions', width: 225 },
            ]}
            rows={proposals.map((p) => [
              <View>
                <T style={{ fontFamily: 'DMSans_600SemiBold' }}>{p.role}</T>
                <T style={styles.caption}>
                  {p.level || 'Level not set'} · {p.fte} FTE
                </T>
              </View>,
              s.teams.find((t) => t.id === p.teamId)?.name ?? '',
              <PositionCompensation position={p} />,
              p.startDate,
              <View style={[styles.row, { gap: 3 }]}>
                <Button
                  small
                  variant="ghost"
                  disabled={!canEdit}
                  onPress={() => setForm(positionForm(s, update, p))}
                >
                  Edit
                </Button>
                <Button
                  small
                  icon={Check}
                  disabled={!canEdit || saving}
                  onPress={() =>
                    void update((d) => {
                      d.positions = d.positions.map((x) =>
                        x.id === p.id ? { ...x, status: 'planned' } : x,
                      );
                    }, 'Hire added to delivery capacity and financial forecast.').catch(() => {})
                  }
                >
                  Plan hire
                </Button>
                <Button
                  small
                  variant="ghost"
                  disabled={!canEdit || saving}
                  onPress={() =>
                    setForm({
                      title: 'Remove proposal?',
                      subtitle: p.role,
                      initial: {},
                      fields: [],
                      submitLabel: 'Remove',
                      save: async () =>
                        update((d) => {
                          d.positions = d.positions.filter((x) => x.id !== p.id);
                          if (d.allocations)
                            d.allocations = d.allocations.filter((a) => a.positionId !== p.id);
                          d.changes = d.changes.filter((c) => c.positionId !== p.id);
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
            title="A proposal is a place to start"
            description="Choose a team above to explore hires. You control the role mix, compensation, and timing."
          />
        )}
      </View>
      <T style={[styles.sectionTitle, { marginBottom: 15 }]}>
        Planned hires · included in forecast
      </T>
      <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
        {planned.length ? (
          <DataTable
            minWidth={900}
            columns={[
              { label: 'Position', flex: 1.5 },
              { label: 'Team' },
              { label: 'Start date' },
              { label: 'FTE', width: 66 },
              { label: 'Compensation', flex: 1.3 },
              { label: 'Ramp-up' },
              { label: '', width: 80 },
            ]}
            rows={planned.map((p) => [
              p.name || p.role,
              s.teams.find((t) => t.id === p.teamId)?.name ?? '',
              p.startDate,
              `${p.fte} FTE`,
              <PositionCompensation position={p} />,
              `${p.rampDays} days`,
              <Button
                small
                variant="ghost"
                disabled={!canEdit}
                onPress={() => setForm(positionForm(s, update, p))}
              >
                Edit
              </Button>,
            ])}
          />
        ) : (
          <Empty
            title="No planned hires yet"
            description="Convert a proposal when you’re ready to include it in the forecast."
          />
        )}
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
