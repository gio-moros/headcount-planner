import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import Decimal from 'decimal.js';
import { AssumptionsNotice } from '../ui/AssumptionsNotice';
import { usePlanner } from '../data/PlannerContext';
import {
  attributeCosts,
  portfolioRollups,
  projectEconomics,
  planningExportRows,
} from '../domain/planning';
import { uid } from '../domain/sample';
import {
  filterPortfolioProjects,
  projectThemes,
  projectClassification,
} from '../domain/projectClassification';
import ProjectStrategy from './ProjectStrategy';
import { teamLabel } from '../domain/teams';
import { csvString, download } from '../domain/transfers';
import { projectForm, teamForm } from '../ui/forms';
import { Banner, Button, Chip, DataTable, FormDialog, T, type FormConfig } from '../ui/primitives';
import { Select } from '../ui/Select';
import { financialMoney, formatFte, number, styles } from '../ui/theme';
export default function Portfolio() {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [department, setDepartment] = useState('all');
  const [initiative, setInitiative] = useState('all');
  const [businessUnit, setBusinessUnit] = useState('all');
  const [theme, setTheme] = useState('all');
  const [month, setMonth] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!scenario) return;
    if (
      businessUnit &&
      businessUnit !== 'all' &&
      !scenario.inputs.businessUnits?.some((b) => b.id === businessUnit)
    )
      setBusinessUnit('all');
    if (theme && theme !== 'all' && !projectThemes(scenario.inputs).some((t) => t.id === theme))
      setTheme('all');
  }, [scenario, businessUnit, theme]);
  const allLines = useMemo(
    () => (scenario && forecast ? attributeCosts(scenario.inputs, forecast) : []),
    [scenario, forecast],
  );
  const allEconomics = useMemo(
    () => (scenario && forecast ? projectEconomics(scenario.inputs, forecast, allLines) : []),
    [scenario, forecast, allLines],
  );
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const f = forecast;
  const editable = canEdit && !saving;
  const selectedMonth = month || f.monthlyCosts[0]?.month || '';
  const groups = portfolioRollups(s, f).filter(
    (r) => department === 'all' || r.department.id === department,
  );
  const projects = filterPortfolioProjects(s, {
    departmentId: department === 'all' ? null : department,
    initiativeId: initiative === 'all' ? null : initiative,
    businessUnitId: businessUnit === 'all' ? null : businessUnit,
    themeId: theme === 'all' ? null : theme,
  });
  const projectIds = new Set(projects.map((p) => p.id));
  const economics = allEconomics.filter((r) => projectIds.has(r.project.id));
  const sum = (values: number[]) => values.reduce((n, v) => n.add(v), new Decimal(0)).toNumber();
  const nameForm = (
    kind: 'departments' | 'initiatives',
    item?: { id: string; name: string; owner: string },
  ) =>
    setForm({
      title: `${item ? 'Edit' : 'Create'} ${kind === 'departments' ? 'department' : 'initiative'}`,
      initial: item ?? { name: '', owner: '' },
      fields: [
        { key: 'name', label: 'Name', required: true },
        { key: 'owner', label: 'Accountable owner' },
      ],
      save: async (v) =>
        update((d) => {
          const value = { id: item?.id ?? uid(), name: v.name.trim(), owner: v.owner ?? '' };
          d[kind] = [...(d[kind] ?? []).filter((x) => x.id !== value.id), value];
        }),
    });
  return (
    <View style={{ gap: 24 }}>
      {!!error && <Banner error>{error}</Banner>}
      <AssumptionsNotice scenario={scenario} />
      <View style={[styles.card, { gap: 16 }]}>
        <T style={styles.sectionTitle}>Portfolio views</T>
        <View style={styles.wrap}>
          <View style={{ minWidth: 200, flex: 1 }}>
            <Select
              label="Department"
              value={department}
              onChange={setDepartment}
              options={[
                { label: 'All departments', value: 'all' },
                { label: 'Unassigned department', value: '' },
                ...(s.departments ?? []).map((d) => ({ label: d.name, value: d.id })),
              ]}
            />
          </View>
          <View style={{ minWidth: 200, flex: 1 }}>
            <Select
              label="Initiative"
              value={initiative}
              onChange={setInitiative}
              options={[
                { label: 'All initiatives', value: 'all' },
                { label: 'Unassigned initiative', value: '' },
                ...(s.initiatives ?? []).map((i) => ({ label: i.name, value: i.id })),
              ]}
            />
          </View>
          <View style={{ minWidth: 200, flex: 1 }}>
            <Select
              label="Business unit"
              value={businessUnit}
              onChange={setBusinessUnit}
              options={[
                { label: 'All business units', value: 'all' },
                { label: 'Unassigned business unit', value: '' },
                ...(s.businessUnits ?? []).map((b) => ({ label: b.name, value: b.id })),
              ]}
            />
          </View>
          <View style={{ minWidth: 200, flex: 1 }}>
            <Select
              label="Project theme"
              value={theme}
              onChange={setTheme}
              options={[
                { label: 'All themes', value: 'all' },
                { label: 'Unassigned theme', value: '' },
                ...projectThemes(s).map((t) => ({ label: t.name, value: t.id })),
              ]}
            />
          </View>
          <View style={{ minWidth: 180, flex: 1 }}>
            <Select
              label="Capacity month"
              value={selectedMonth}
              onChange={setMonth}
              options={f.monthlyCosts.map((m) => ({ label: m.month, value: m.month }))}
            />
          </View>
          <Button disabled={!editable} variant="secondary" onPress={() => nameForm('departments')}>
            New department
          </Button>
          <Button disabled={!editable} variant="secondary" onPress={() => nameForm('initiatives')}>
            New initiative
          </Button>
          <Button
            disabled={!editable}
            onPress={() =>
              setForm({
                title: 'Save portfolio view',
                initial: { name: '' },
                fields: [{ key: 'name', label: 'View name', required: true }],
                save: async (v) =>
                  update((d) => {
                    if (theme !== 'all' && theme && !d.projectThemes)
                      d.projectThemes = projectThemes(d);
                    d.portfolioViews = [
                      ...(d.portfolioViews ?? []),
                      {
                        id: uid(),
                        name: v.name,
                        departmentId: department === 'all' ? null : department,
                        initiativeId: initiative === 'all' ? null : initiative,
                        businessUnitId: businessUnit === 'all' ? null : businessUnit,
                        themeId: theme === 'all' ? null : theme,
                      },
                    ];
                  }),
              })
            }
          >
            Save this view
          </Button>
        </View>
        {!!s.portfolioViews?.length && (
          <View style={styles.wrap}>
            {s.portfolioViews.map((v) => (
              <View key={v.id} style={styles.row}>
                <Button
                  small
                  variant="secondary"
                  onPress={() => {
                    setDepartment(v.departmentId ?? 'all');
                    setInitiative(v.initiativeId ?? 'all');
                    setBusinessUnit(v.businessUnitId ?? 'all');
                    setTheme(v.themeId ?? 'all');
                  }}
                >
                  {v.name}
                </Button>
                <Button
                  small
                  variant="ghost"
                  disabled={!editable}
                  onPress={() =>
                    void update((d) => {
                      d.portfolioViews = d.portfolioViews?.filter((x) => x.id !== v.id);
                    }).catch((e) => setError(e.message))
                  }
                >
                  Remove view
                </Button>
              </View>
            ))}
          </View>
        )}
        <T style={styles.caption}>
          Saved views are shared within this scenario. Department staffing and costs include all
          team commitments; initiative, business unit, and theme filters narrow the project list. A
          project spanning departments appears in each relevant department and is counted once in
          the project list.
        </T>
      </View>
      <ProjectStrategy projects={projects} />
      {groups.map((g) => {
        const caps = g.capacity.filter((c) => c.month === selectedMonth);
        const closed = collapsed.includes(g.department.id);
        return (
          <View key={g.department.id} style={[styles.card, { gap: 14 }]}>
            <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <View style={{ gap: 5 }}>
                <T style={styles.sectionTitle}>{g.department.name}</T>
                <T style={styles.caption}>
                  {g.department.owner || 'Owner unassigned'} · {g.teams.length} teams ·{' '}
                  {g.projects.length} participating projects
                </T>
              </View>
              <View style={styles.wrap}>
                {!!g.department.id && (
                  <Button
                    small
                    variant="ghost"
                    disabled={!editable}
                    onPress={() => nameForm('departments', g.department)}
                  >
                    Edit department
                  </Button>
                )}
                <Button
                  small
                  variant="secondary"
                  onPress={() =>
                    setCollapsed((old) =>
                      closed ? old.filter((x) => x !== g.department.id) : [...old, g.department.id],
                    )
                  }
                >
                  {closed ? 'Expand teams' : 'Collapse teams'}
                </Button>
              </View>
            </View>
            <T>
              {caps.reduce((n, c) => n + c.headcount, 0)} people ·{' '}
              {formatFte(caps.reduce((n, c) => n.add(c.fte), new Decimal(0)).toNumber())} FTE ·{' '}
              {number(caps.reduce((n, c) => n + c.personWeeks, 0))} available PW in {selectedMonth}{' '}
              · {financialMoney(g.cost)} known horizon cost{g.complete ? '' : ' · INCOMPLETE'}
            </T>
            {!closed && (
              <DataTable
                minWidth={900}
                columns={[
                  { label: 'Team' },
                  { label: 'People / FTE' },
                  { label: 'Available / scheduled PW' },
                  { label: 'Actions', flex: 1.5 },
                ]}
                rows={g.teams.map((t) => {
                  const c = caps.find((c) => c.teamId === t.id);
                  return [
                    teamLabel(t),
                    `${c?.headcount ?? 0} / ${formatFte(c?.fte ?? 0)}`,
                    `${number(c?.personWeeks ?? 0)} / ${number(c?.usedPersonWeeks ?? 0)}`,
                    <View style={styles.wrap}>
                      <Button
                        small
                        variant="ghost"
                        disabled={!editable}
                        onPress={() => setForm(teamForm(s, update, t))}
                      >
                        Edit team
                      </Button>
                      <Button
                        small
                        variant="ghost"
                        onPress={() =>
                          router.push({
                            pathname: '/resources',
                            params: { teamId: t.id, month: selectedMonth },
                          })
                        }
                      >
                        Resources
                      </Button>
                    </View>,
                  ];
                })}
              />
            )}
          </View>
        );
      })}
      <View style={[styles.card, { gap: 16 }]}>
        <T style={styles.sectionTitle}>Initiatives and project budgets</T>
        <T style={styles.caption}>
          Budget is for the current forecast horizon. Allocated payroll uses scheduled work divided
          by paid FTE working weeks; direct project expenses are added once. These are forecast
          allocations, not actual project charges. Unfinished work beyond the horizon has no
          invented future cost. Remaining budget is unavailable when an allocated cost is missing.
        </T>
        {(s.initiatives ?? [])
          .filter((i) => initiative === 'all' || i.id === initiative)
          .map((i) => {
            const rows = economics.filter((e) => e.project.initiativeId === i.id);
            return (
              <View
                key={i.id}
                style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}
              >
                <T>
                  {i.name} · {i.owner || 'Owner unassigned'} · {rows.length} projects ·{' '}
                  {financialMoney(sum(rows.map((r) => r.cost)))} known allocated cost
                </T>
                <Button
                  small
                  variant="ghost"
                  disabled={!editable}
                  onPress={() => nameForm('initiatives', i)}
                >
                  Edit initiative
                </Button>
              </View>
            );
          })}
        <DataTable
          minWidth={1350}
          columns={[
            { label: 'Project / initiative', flex: 1.5 },
            { label: 'Business unit / theme', flex: 1.5 },
            { label: 'Allocated cost' },
            { label: 'Budget USD' },
            { label: 'Budget remaining' },
            { label: 'Completeness' },
            { label: 'Actions' },
          ]}
          rows={economics.map((r) => [
            `${r.project.name}${r.project.archived ? ' (archived)' : ''} · ${s.initiatives?.find((i) => i.id === r.project.initiativeId)?.name ?? 'Unassigned'}`,
            `${projectClassification(s, r.project).businessUnit} · ${projectClassification(s, r.project).theme}`,
            financialMoney(r.cost),
            r.budget === null ? 'Not set' : financialMoney(r.budget),
            r.variance === null ? '—' : financialMoney(r.variance),
            <Chip tone={r.complete ? 'green' : 'amber'}>
              {r.complete ? 'Known costs complete' : 'Incomplete'}
            </Chip>,
            <Button
              small
              variant="ghost"
              disabled={!editable}
              onPress={() => setForm(projectForm(s, update, r.project))}
            >
              Edit project
            </Button>,
          ])}
        />
        <Button
          variant="secondary"
          onPress={() =>
            download(
              csvString(planningExportRows(s, f).attribution),
              'cost-attribution.csv',
              'text/csv',
            )
          }
        >
          Export all cost allocations
        </Button>
      </View>
      <View style={[styles.card, { gap: 12 }]}>
        <T style={styles.sectionTitle}>Organization cost reconciliation</T>
        <T style={styles.caption}>
          Full scenario, unaffected by filters. Reserved capacity includes maintenance, leave,
          ramp-up, and other non-project time. Overhead includes onboarding, unassigned expenses,
          and months without a working-week denominator. Shared expenses are included here and
          excluded from department totals.
        </T>
        <DataTable
          minWidth={600}
          columns={[{ label: 'Allocation' }, { label: 'Known horizon cost USD' }]}
          rows={(['project', 'unused capacity', 'reserved capacity', 'overhead'] as const).map(
            (bucket) => [
              bucket,
              financialMoney(sum(allLines.filter((l) => l.bucket === bucket).map((l) => l.usd))),
            ],
          )}
        />
        <T style={styles.sectionTitle}>
          Total: {financialMoney(f.monthlyCosts.at(-1)?.cumulative ?? 0)}
          {f.monthlyCosts.some((m) => !m.complete) ? ' · incomplete' : ''}
        </T>
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </View>
  );
}
