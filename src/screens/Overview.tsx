import Decimal from 'decimal.js';
import React, { useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import {
  ArrowDownToLine,
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  CircleDollarSign,
  Plus,
  Users,
  Zap,
} from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { colors, money, formatFte, number, styles } from '../ui/theme';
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
import { SpendChart } from '../ui/charts';
import { TeamSpendBreakdown } from '../ui/TeamSpendBreakdown';
import { teamLabel } from '../domain/teams';
import { projectForm } from '../ui/forms';
import { exportWorkbook } from '../domain/transfers';
import { projectsAtRisk } from '../domain/projectPlanning';
export default function Overview() {
  const { scenario, forecast, canEdit, update } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [cumulative, setCumulative] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const { width } = useWindowDimensions();
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const f = forecast;
  const year = f.monthlyCosts.slice(0, 12);
  const annual = year.at(-1)?.cumulative ?? 0;
  const activeProjects = s.projects.filter((p) => !p.archived);
  const riskProjects = projectsAtRisk(f);
  const atRisk = riskProjects.size;
  const unknown = f.delivery.some((d) => d.onTime === null);
  const gaps = f.staffingGaps.reduce((n, g) => n + (g.additionalFte ?? 0), 0);
  const infeasible = f.staffingGaps.some((g) => !g.feasible);
  const spend = new Map<string | null, Decimal>();
  const unpriced = new Set<string | null>();
  for (const line of f.costLines) {
    if (line.usd === null) unpriced.add(line.teamId);
    spend.set(line.teamId, (spend.get(line.teamId) ?? new Decimal(0)).add(line.usd ?? 0));
  }
  const byTeam = s.teams.map((t) => ({
    ...t,
    name: teamLabel(t),
    value: spend.get(t.id)?.toNumber() ?? 0,
    incomplete: unpriced.has(t.id),
  }));
  const shared = spend.get(null)?.toNumber() ?? 0;
  const exportFile = async () => {
    setExporting(true);
    setExportError('');
    try {
      await exportWorkbook(scenario, f);
    } catch (e) {
      setExportError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };
  const metrics = [
    {
      label: 'Engineering spend',
      value: money(annual, true),
      note: `Next ${year.length} months · USD${year.some((m) => !m.complete) ? ' · incomplete' : ''}`,
      icon: CircleDollarSign,
    },
    {
      label: 'Current headcount',
      value: String(f.monthlyCosts[0]?.headcount ?? 0),
      note: `${formatFte(f.monthlyCosts[0]?.fte ?? 0)} FTE at first month-end`,
      icon: Users,
    },
    {
      label: 'Additional capacity',
      value: `${number(gaps)} FTE`,
      note: infeasible ? 'Some deadlines need replanning' : 'To meet in-horizon deadlines',
      icon: Zap,
    },
    {
      label: 'Projects in the plan',
      value: String(activeProjects.length),
      note: atRisk
        ? `${atRisk} need attention`
        : unknown
          ? 'Some dates extend beyond horizon'
          : 'All sized projects on track',
      icon: BriefcaseBusiness,
    },
  ];
  return (
    <>
      <PageHeading
        eyebrow="The big picture"
        title="Plan with confidence."
        description="Connect the work ahead with the people and budget to get there."
        actions={
          <>
            <Button
              variant="secondary"
              icon={ArrowDownToLine}
              onPress={exportFile}
              disabled={exporting}
            >
              {exporting ? 'Exporting…' : 'Export forecast'}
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
      {!!exportError && <Banner error>{exportError}</Banner>}
      <View
        style={[
          styles.card,
          styles.wrap,
          { justifyContent: 'space-between', alignItems: 'center', marginBottom: 22 },
        ]}
      >
        <View style={{ flex: 1, minWidth: 230, gap: 5 }}>
          <T style={styles.sectionTitle}>Find efficiencies in the plan.</T>
          <T style={styles.subtitle}>
            Review spare capacity, delivery constraints, and investment by business unit or theme.
          </T>
        </View>
        <Button onPress={() => router.push('/efficiency')}>Explore efficiency</Button>
      </View>
      {f.monthlyCosts.some((m) => !m.complete) && (
        <Banner error>
          Some compensation or exchange rates are missing. Spending charts and totals show known
          costs only. Review the warnings in Financial forecast.
        </Banner>
      )}
      {!s.assumptions.confirmed && (
        <Pressable
          onPress={() => router.push('/settings')}
          accessibilityRole="button"
          accessibilityLabel="Review planning assumptions"
          style={[
            styles.row,
            {
              backgroundColor: '#EDF1E5',
              borderRadius: 9,
              padding: 14,
              marginBottom: 22,
              justifyContent: 'space-between',
            },
          ]}
        >
          <View style={styles.row}>
            <CalendarDays size={17} color={colors.accent} />
            <T style={{ fontSize: 12, color: colors.accent }}>
              A good plan starts with good assumptions. Review capacity, hiring, costs, and exchange
              rates.
            </T>
          </View>
          <ArrowRight size={16} color={colors.accent} />
        </Pressable>
      )}
      <View style={[styles.wrap, { marginBottom: 24 }]}>
        {metrics.map((m, i) => (
          <View key={m.label} style={[styles.card, { flex: 1, minWidth: 180, padding: 21 }]}>
            <View style={[styles.row, { justifyContent: 'space-between' }]}>
              <T style={{ fontSize: 12, color: colors.muted }}>{m.label}</T>
              <m.icon size={16} color={colors.muted} strokeWidth={1.5} />
            </View>
            <T
              style={{
                fontFamily: 'Manrope_700Bold',
                fontSize: 32,
                letterSpacing: -1.3,
                marginTop: 17,
                marginBottom: 8,
                color: colors.ink,
              }}
            >
              {m.value}
            </T>
            <T style={{ fontSize: 11, color: i === 3 && atRisk ? colors.amber : colors.muted }}>
              {m.note}
            </T>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: width > 1150 ? 'row' : 'column', gap: 22, marginBottom: 24 }}>
        <View style={[styles.card, { flex: 2.2, padding: 24 }]}>
          <View
            style={[
              styles.row,
              { justifyContent: 'space-between', marginBottom: 5, flexWrap: 'wrap' },
            ]}
          >
            <T style={styles.sectionTitle}>Engineering spend</T>
            <View
              style={[
                styles.row,
                { gap: 2, backgroundColor: '#F2F5EF', padding: 3, borderRadius: 7 },
              ]}
            >
              {['Monthly', 'Cumulative'].map((label, i) => (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: cumulative === (i === 1) }}
                  onPress={() => setCumulative(i === 1)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    backgroundColor: cumulative === (i === 1) ? '#FFF' : 'transparent',
                    borderRadius: 5,
                  }}
                >
                  <T
                    style={{
                      fontSize: 11,
                      color: cumulative === (i === 1) ? colors.accent : colors.muted,
                    }}
                  >
                    {label}
                  </T>
                </Pressable>
              ))}
            </View>
          </View>
          <T style={[styles.caption, { marginBottom: 25 }]}>
            Known engineering expenses across your {s.assumptions.horizonMonths}-month forecast.
          </T>
          <SpendChart forecast={f} cumulative={cumulative} />
          <View style={[styles.row, { justifyContent: 'space-between', marginTop: 14 }]}>
            <View style={styles.row}>
              <View
                style={{ width: 7, height: 7, borderRadius: 5, backgroundColor: colors.accent }}
              />
              <T style={{ fontSize: 11, color: colors.muted }}>
                Forecast expense · USD
                {f.monthlyCosts.some((m) => !m.complete) ? ' · known costs only' : ''}
              </T>
            </View>
            <Button
              variant="ghost"
              small
              icon={ArrowRight}
              onPress={() => router.push('/forecast')}
            >
              View financial table
            </Button>
          </View>
        </View>
        <View style={[styles.card, { flex: 1, minWidth: 270 }]}>
          <T style={styles.sectionTitle}>Where the budget goes</T>
          <T style={[styles.caption, { marginTop: 6 }]}>Full-horizon spend by team</T>
          <TeamSpendBreakdown
            teams={byTeam}
            shared={shared}
            sharedIncomplete={unpriced.has(null)}
          />
        </View>
      </View>
      <View style={[styles.card, { padding: 0, overflow: 'hidden', marginBottom: 24 }]}>
        <View style={[styles.row, { padding: 22, justifyContent: 'space-between' }]}>
          <View style={styles.row}>
            <T style={styles.sectionTitle}>Projects on the horizon</T>
            <Chip tone="neutral">{`${activeProjects.length} active`}</Chip>
          </View>
          <Button variant="ghost" small icon={ArrowRight} onPress={() => router.push('/roadmap')}>
            View roadmap
          </Button>
        </View>
        {activeProjects.length ? (
          <DataTable
            columns={[
              { label: 'Project', flex: 2.1 },
              { label: 'Teams', flex: 1.4 },
              { label: 'Target date' },
              { label: 'Remaining effort' },
              { label: 'Delivery outlook' },
            ]}
            rows={activeProjects.slice(0, 5).map((p) => {
              const ds = f.delivery.filter((d) => d.projectId === p.id);
              const late = riskProjects.has(p.id);
              const pending = ds.some((d) => d.onTime === null);
              return [
                <View style={{ gap: 4 }}>
                  <Button
                    small
                    variant="ghost"
                    onPress={() =>
                      router.push({ pathname: '/projects', params: { projectId: p.id } })
                    }
                  >
                    {p.name}
                  </Button>
                  <T style={{ fontSize: 11, color: colors.muted }}>Priority {p.priority}</T>
                </View>,
                s.teams
                  .filter((t) => ds.some((d) => d.teamId === t.id))
                  .map((t) => t.name)
                  .join(', ') || 'Not sized',
                p.deadline,
                `${number(ds.reduce((n, d) => n + d.effort, 0))} person-wks`,
                <Chip
                  tone={!ds.length || (pending && !late) ? 'neutral' : late ? 'amber' : 'green'}
                >
                  {!ds.length
                    ? 'Needs sizing'
                    : late
                      ? 'Needs attention'
                      : pending
                        ? 'Beyond horizon'
                        : 'On track'}
                </Chip>,
              ];
            })}
          />
        ) : (
          <Empty
            title="Start with the work ahead"
            description="Create your teams, then add a project and estimate each team’s contribution."
          />
        )}
      </View>
      <View
        style={[
          styles.row,
          { justifyContent: 'space-between', paddingBottom: 5, flexWrap: 'wrap' },
        ]}
      >
        <T style={styles.caption}>
          Every forecast is a planning estimate. Capacity scales linearly with available FTE.
        </T>
        <T style={styles.caption}>
          Model {f.version} · Revision {scenario.revision}
        </T>
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
