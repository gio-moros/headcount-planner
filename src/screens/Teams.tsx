import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { CalendarClock, Plus } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { teamForm, positionForm, changeForm } from '../ui/forms';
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
import { Select } from '../ui/Select';
import { sortedTeams, teamLabel } from '../domain/teams';
import TeamDirectory from './TeamDirectory';
export default function Teams() {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [filter, setFilter] = useState('all');
  const [showDirectory, setShowDirectory] = useState(true);
  const [capacityMonth, setCapacityMonth] = useState('');
  useEffect(() => {
    setFilter('all');
    setShowDirectory(true);
    setCapacityMonth('');
    setForm(null);
  }, [scenario?.id]);
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const month =
    forecast.monthlyCosts.find((m) => m.month === capacityMonth)?.month ??
    forecast.monthlyCosts[0]!.month;
  const teamName = (id: string) => {
    const team = s.teams.find((t) => t.id === id);
    return team ? teamLabel(team) : '';
  };
  const positions = s.positions.filter((p) => filter === 'all' || p.teamId === filter);
  return (
    <>
      <PageHeading
        eyebrow="People & capacity"
        title="Build the team for what’s next."
        description="Manage every seat, from today’s team to tomorrow’s hires."
        actions={
          <>
            <Button
              variant="ghost"
              onPress={() => router.push({ pathname: '/planning', params: { tab: 'portfolio' } })}
            >
              Department rollups
            </Button>
            <Button
              variant="ghost"
              onPress={() => router.push({ pathname: '/planning', params: { tab: 'capacity' } })}
            >
              Availability & hiring
            </Button>
            <Button
              variant="secondary"
              icon={Plus}
              disabled={!canEdit}
              onPress={() => setForm(teamForm(s, update))}
            >
              New team
            </Button>
            <Button
              icon={Plus}
              disabled={!canEdit || !s.teams.length}
              onPress={() =>
                setForm(positionForm(s, update, undefined, filter === 'all' ? undefined : filter))
              }
            >
              Add position
            </Button>
          </>
        }
      />
      <View style={!showDirectory ? { display: 'none' } : undefined}>
        <TeamDirectory
          key={scenario.id}
          onEdit={(team) => setForm(teamForm(s, update, team))}
          onAdd={() => setForm(teamForm(s, update))}
          onPositions={(team) => {
            setFilter(team.id);
            setShowDirectory(false);
          }}
        />
      </View>
      {!showDirectory && (
        <View
          style={[
            styles.row,
            { justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap' },
          ]}
        >
          <T style={styles.sectionTitle}>{teamName(filter) || 'All teams'}</T>
          <Button
            variant="secondary"
            onPress={() => {
              setShowDirectory(true);
              setFilter('all');
            }}
          >
            Back to team directory
          </Button>
        </View>
      )}
      <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 16 }]}>
        <T style={styles.sectionTitle}>Positions</T>
        <View style={styles.row}>
          <Select
            label="Filter positions by team"
            value={filter}
            options={[
              { label: 'All teams', value: 'all' },
              ...sortedTeams(s.teams).map((t) => ({
                label: teamLabel(t) + (t.archived ? ' (archived)' : ''),
                value: t.id,
              })),
            ]}
            onChange={setFilter}
          />
        </View>
      </View>
      <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
        {positions.length ? (
          <DataTable
            minWidth={1000}
            columns={[
              { label: 'Position', flex: 1.6 },
              { label: 'Team', flex: 1.2 },
              { label: 'Status', width: 95 },
              { label: 'FTE', width: 48 },
              { label: 'Compensation', flex: 1.2 },
              { label: 'Dates', flex: 1.2 },
              { label: 'Actions', width: 154 },
            ]}
            rows={positions.map((p) => [
              <View style={{ gap: 4 }}>
                <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 13 }}>{p.name || p.role}</T>
                <T style={styles.caption}>
                  {p.name ? `${p.role} · ` : ''}
                  {p.level || 'No level'} · {p.kind}
                </T>
              </View>,
              teamName(p.teamId),
              <Chip
                tone={
                  p.status === 'proposal' ? 'amber' : p.status === 'planned' ? 'neutral' : 'green'
                }
              >
                {p.status}
              </Chip>,
              number(p.fte),
              <View>
                <T style={{ fontSize: 12 }}>
                  {p.kind === 'employee'
                    ? p.annualSalary === null
                      ? 'Not entered'
                      : `${p.annualSalary.toLocaleString()} ${p.currency}`
                    : p.contractorMode === 'hourly'
                      ? `${p.hourlyRate ?? '—'} ${p.currency}/hr`
                      : `${p.monthlyFee ?? '—'} ${p.currency}/mo`}
                </T>
                <T style={styles.caption}>
                  {p.kind === 'employee' ? 'Annual full-time base' : 'Committed contract'}
                </T>
              </View>,
              <View>
                <T style={{ fontSize: 12 }}>{p.startDate}</T>
                <T style={styles.caption}>{p.endDate ? `Until ${p.endDate}` : 'Ongoing'}</T>
              </View>,
              <View style={[styles.row, { gap: 2 }]}>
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
                  variant="ghost"
                  icon={CalendarClock}
                  disabled={!canEdit}
                  onPress={() => setForm(changeForm(s, update, p))}
                >
                  Change
                </Button>
              </View>,
            ])}
          />
        ) : (
          <Empty
            title="No positions yet"
            description="Add current staff, planned hires, or proposals to build your workforce forecast."
          />
        )}
      </View>
      {!!s.changes.length && (
        <View style={[styles.card, { marginTop: 24, padding: 0 }]}>
          <T style={[styles.sectionTitle, { padding: 22 }]}>Scheduled changes</T>
          <DataTable
            columns={[
              { label: 'Position' },
              { label: 'Effective date' },
              { label: 'Changes', flex: 2 },
              { label: '', width: 90 },
            ]}
            rows={s.changes.map((c) => {
              const p = s.positions.find((p) => p.id === c.positionId);
              return [
                p?.name || p?.role || '',
                c.effectiveDate,
                [
                  c.teamId ? `Team: ${s.teams.find((t) => t.id === c.teamId)?.name}` : '',
                  c.annualSalary !== undefined ? `Salary: ${c.annualSalary.toLocaleString()}` : '',
                  c.bonusPercent !== undefined ? `Bonus: ${c.bonusPercent}%` : '',
                  c.employerPercent !== undefined ? `Employer costs: ${c.employerPercent}%` : '',
                  c.annualBenefits !== undefined
                    ? `Annual benefits: ${c.annualBenefits.toLocaleString()}`
                    : '',
                  c.contractorMode ? `Billing: ${c.contractorMode}` : '',
                  c.hourlyRate !== undefined ? `Hourly rate: ${c.hourlyRate.toLocaleString()}` : '',
                  c.paidHoursPerWeek !== undefined ? `Paid hours/week: ${c.paidHoursPerWeek}` : '',
                  c.monthlyFee !== undefined ? `Monthly fee: ${c.monthlyFee.toLocaleString()}` : '',
                  c.currency ? `Currency: ${c.currency}` : '',
                  c.fte !== undefined ? `FTE: ${c.fte}` : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
                <Button
                  small
                  variant="danger"
                  disabled={!canEdit || saving}
                  onPress={() =>
                    setForm({
                      title: 'Cancel scheduled change?',
                      subtitle: 'The current position remains unchanged.',
                      fields: [],
                      initial: {},
                      submitLabel: 'Cancel change',
                      save: async () =>
                        update((d) => {
                          d.changes = d.changes.filter((x) => x.id !== c.id);
                        }),
                    })
                  }
                >
                  Cancel
                </Button>,
              ];
            })}
          />
        </View>
      )}
      <T style={[styles.caption, { marginTop: 15 }]}>
        Archived teams retain financial obligations. Headcount is measured at month-end; scheduled
        changes apply on their effective dates.
      </T>
      <View style={[styles.card, { padding: 0, marginTop: 24, overflow: 'hidden' }]}>
        <View
          style={[styles.row, { padding: 22, justifyContent: 'space-between', flexWrap: 'wrap' }]}
        >
          <T style={styles.sectionTitle}>Monthly delivery capacity</T>
          <Select
            label="Capacity month"
            value={month}
            onChange={setCapacityMonth}
            options={forecast.monthlyCosts.map((m) => ({ label: m.month, value: m.month }))}
          />
        </View>
        <DataTable
          minWidth={850}
          columns={[
            { label: 'Month' },
            { label: 'Team', flex: 1.4 },
            { label: 'Headcount' },
            { label: 'FTE' },
            { label: 'Available person-weeks', flex: 1.4 },
            { label: 'Scheduled person-weeks', flex: 1.4 },
          ]}
          rows={forecast.capacity
            .filter((c) => c.month === month && (filter === 'all' || c.teamId === filter))
            .map((c) => [
              c.month,
              teamName(c.teamId),
              c.headcount,
              number(c.fte),
              number(c.personWeeks),
              number(c.usedPersonWeeks),
            ])}
        />
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
