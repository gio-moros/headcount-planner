import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { Check, Download, Plus } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { supabase } from '../data/supabase';
import {
  SIZES,
  type AuditEntry,
  type Invitation,
  type Position,
  type WorkspaceMember,
} from '../domain/types';
import { uid } from '../domain/sample';
import { monthsFor } from '../domain/dates';
import { download, previewImport, templates, type ImportKind } from '../domain/transfers';
import { colors, styles } from '../ui/theme';
import {
  Banner,
  Button,
  Chip,
  DataTable,
  FormDialog,
  PageHeading,
  T,
  type FormConfig,
} from '../ui/primitives';
import { Select } from '../ui/Select';
import { FilePicker } from '../ui/FilePicker';

function positionImportDetails(position: Position) {
  const compensation =
    position.kind === 'employee'
      ? `Employee · annual full-time salary ${position.annualSalary ?? 'missing'} ${position.currency} · bonus ${position.bonusPercent}% · employer contributions ${position.employerPercent}% · annual full-time benefits ${position.annualBenefits} ${position.currency}`
      : position.contractorMode === 'hourly'
        ? `Contractor · hourly rate ${position.hourlyRate ?? 'missing'} ${position.currency} · ${position.paidHoursPerWeek} paid hours/week`
        : `Contractor · monthly fee ${position.monthlyFee ?? 'missing'} ${position.currency}`;
  return `${compensation} · recruiting ${position.recruitingCost} ${position.currency} · equipment ${position.equipmentCost} ${position.currency} · ${position.fte} FTE · ${position.status}${position.hiringStage ? ` (${position.hiringStage})` : ''} · ${position.startDate} to ${position.endDate ?? 'no end date'} · ${position.rampDays}-day ramp-up`;
}

export default function Settings() {
  const { scenario, update, canEdit, mode, workspace, repo, session, reload, saving } =
    usePlanner();
  const [tab, setTab] = useState('assumptions');
  const [form, setForm] = useState<FormConfig | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [storedMembers, setMembers] = useState<WorkspaceMember[]>([]);
  const [storedInvites, setInvites] = useState<Invitation[]>([]);
  const [storedAudit, setAudit] = useState<AuditEntry[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const adminRequest = useRef(0);
  const adminScope = `${mode}:${session?.user.id ?? ''}:${workspace?.id ?? ''}:${workspace?.role ?? ''}`;
  const activeAdminScope = useRef(adminScope);
  activeAdminScope.current = adminScope;
  const [loadedAdminScope, setLoadedAdminScope] = useState('');
  const [storedIncoming, setIncoming] = useState<
    { id: string; workspace_name: string; role: string }[]
  >([]);
  const [csv, setCsv] = useState('');
  const [kind, setKind] = useState<ImportKind>('positions');
  const [preview, setPreview] = useState<
    (ReturnType<typeof previewImport> & { revision: number; scenarioId: string }) | null
  >(null);
  const members = loadedAdminScope === adminScope ? storedMembers : [];
  const invites = loadedAdminScope === adminScope ? storedInvites : [];
  const audit = loadedAdminScope === adminScope ? storedAudit : [];
  const incoming = loadedAdminScope === adminScope ? storedIncoming : [];
  const loadAdmin = useCallback(async () => {
    const request = ++adminRequest.current;
    const current = () =>
      request === adminRequest.current && activeAdminScope.current === adminScope;
    setMembers([]);
    setInvites([]);
    setIncoming([]);
    setAudit([]);
    setLoadedAdminScope('');
    if (!workspace) return;
    setAdminLoading(true);
    setError('');
    try {
      const history = repo.audit(workspace.id);
      if (mode === 'cloud' && supabase) {
        const [entries, result, invitations, incomingResult] = await Promise.all([
          history,
          supabase.from('workspace_members').select('*').eq('workspace_id', workspace.id),
          workspace.role === 'owner'
            ? supabase.from('workspace_invitations').select('*').eq('workspace_id', workspace.id)
            : Promise.resolve({ data: [], error: null }),
          supabase.rpc('my_invitations'),
        ]);
        if (!current()) return;
        const failure = result.error ?? invitations.error ?? incomingResult.error;
        if (failure) throw failure;
        setAudit(entries);
        setMembers(
          (result.data ?? []).map((r) => ({ userId: r.user_id, email: r.email, role: r.role })),
        );
        setInvites(
          (invitations.data ?? []).map((r) => ({
            id: r.id,
            email: r.email,
            role: r.role,
            createdAt: r.created_at,
          })),
        );
        setIncoming(incomingResult.data ?? []);
        setLoadedAdminScope(adminScope);
      } else {
        const entries = await history;
        if (current()) {
          setAudit(entries);
          setLoadedAdminScope(adminScope);
        }
      }
    } catch (e) {
      if (current()) setError((e as Error).message);
    } finally {
      if (current()) setAdminLoading(false);
    }
  }, [adminScope, mode, repo, workspace]);
  useEffect(() => {
    if (tab === 'members' || tab === 'history') void loadAdmin();
    return () => {
      adminRequest.current += 1;
    };
  }, [loadAdmin, scenario?.revision, tab]);
  useEffect(() => {
    setPreview(null);
    setForm(null);
    setError('');
    setMessage('');
  }, [scenario?.id, adminScope]);
  if (!scenario || !workspace) return null;
  const s = scenario.inputs,
    a = s.assumptions;
  const previewStale =
    preview?.scenarioId !== scenario.id || preview?.revision !== scenario.revision;
  const months = monthsFor(a.startDate, a.horizonMonths);
  const currencies = [...new Set(Object.values(a.fx).flatMap((r) => Object.keys(r)))].filter(
    (c) => c !== 'USD',
  );
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const r = await supabase!.rpc(name, args);
    if (r.error) throw r.error;
    await loadAdmin();
  };
  const assumptionsForm = () =>
    setForm({
      title: 'Planning assumptions',
      subtitle:
        'These assumptions belong to this scenario. Existing stored effort and position ramp-up values do not change.',
      initial: { ...a, ...a.sizing },
      fields: [
        {
          key: 'startDate',
          label: 'Forecast start date',
          type: 'date',
          required: true,
          hint: 'First day of a month (YYYY-MM-01).',
        },
        {
          key: 'statusDate',
          label: 'Review date (optional)',
          type: 'date',
          hint: 'Remaining work starts on this date. Leave blank to use forecast start. Must not precede existing estimate check-ins.',
        },
        {
          key: 'horizonMonths',
          label: 'Forecast horizon (months)',
          type: 'number',
          required: true,
          hint: '1–60 months.',
        },
        {
          key: 'hiringLeadDays',
          label: 'Hiring lead time (calendar days)',
          type: 'number',
          required: true,
        },
        {
          key: 'rampDays',
          label: 'Default new-hire ramp-up (calendar days)',
          type: 'number',
          required: true,
        },
        ...SIZES.map((size) => ({
          key: size,
          label: `${size} person-weeks`,
          type: 'number' as const,
          required: true,
          section: size === 'XS' ? 'Sizing defaults' : undefined,
        })),
        {
          key: 'confirmed',
          label: 'I have reviewed capacity, compensation, hiring timing, and exchange rates',
          type: 'checkbox',
        },
      ],
      save: async (v) =>
        update((d) => {
          d.assumptions = {
            ...d.assumptions,
            startDate: v.startDate,
            statusDate: v.statusDate || undefined,
            horizonMonths: Number(v.horizonMonths),
            hiringLeadDays: Number(v.hiringLeadDays),
            rampDays: Number(v.rampDays),
            sizing: Object.fromEntries(
              SIZES.map((size) => [size, Number(v[size])]),
            ) as typeof a.sizing,
            confirmed: !!v.confirmed,
          };
        }),
    });
  const fxForm = (currency?: string) => {
    const initial: Record<string, any> = { currency: currency ?? '', defaultRate: '' };
    months.forEach((m) => {
      initial[m] = currency ? (a.fx[m]?.[currency] ?? '') : '';
    });
    setForm({
      title: currency ? `Edit ${currency} → USD` : 'Add an exchange-rate assumption',
      subtitle:
        'Rates mean USD per one unit of the source currency. Blank monthly values use the optional default; otherwise they remain missing.',
      initial,
      fields: [
        { key: 'currency', label: 'Source currency', required: true },
        { key: 'defaultRate', label: 'Default rate for blank months', type: 'number' },
        ...months.map((m) => ({ key: m, label: `${m} rate`, type: 'number' as const })),
      ],
      save: async (v) => {
        const code = v.currency.toUpperCase().trim();
        if (!/^[A-Z]{3}$/.test(code) || code === 'USD')
          throw new Error('Enter a three-letter non-USD currency.');
        await update((d) => {
          months.forEach((m) => {
            const value = v[m] !== '' ? v[m] : v.defaultRate;
            d.assumptions.fx[m] = { ...d.assumptions.fx[m] };
            if (currency && currency !== code) delete d.assumptions.fx[m]![currency];
            if (value === '') delete d.assumptions.fx[m]![code];
            else d.assumptions.fx[m]![code] = Number(value);
          });
        });
      },
    });
  };
  const roleForm = (id?: string) => {
    const role = a.roleDefaults.find((r) => r.id === id);
    setForm({
      title: role ? 'Edit role default' : 'Add a role default',
      initial: role ?? { name: '', level: '', annualSalary: '', currency: 'USD' },
      fields: [
        { key: 'name', label: 'Role name', required: true },
        { key: 'level', label: 'Level' },
        {
          key: 'annualSalary',
          label: 'Annual full-time salary',
          type: 'number',
          hint: 'Use your planning assumption. No market salary is supplied.',
        },
        { key: 'currency', label: 'Currency', required: true },
      ],
      save: async (v) =>
        update((d) => {
          const item = {
            id: role?.id ?? uid(),
            name: v.name,
            level: v.level,
            annualSalary: v.annualSalary === '' ? null : Number(v.annualSalary),
            currency: v.currency.toUpperCase(),
          };
          d.assumptions.roleDefaults = role
            ? d.assumptions.roleDefaults.map((r) => (r.id === role.id ? item : r))
            : [...d.assumptions.roleDefaults, item];
        }),
    });
  };
  return (
    <>
      <PageHeading
        eyebrow="The foundation of the plan"
        title="Make the assumptions yours."
        description="Keep planning inputs, workspace access, and data in good shape."
      />
      <View
        style={[
          styles.row,
          {
            gap: 5,
            borderBottomWidth: 1,
            borderColor: colors.line,
            marginBottom: 25,
            paddingBottom: 12,
            flexWrap: 'wrap',
          },
        ]}
      >
        {[
          { id: 'assumptions', name: 'Assumptions' },
          { id: 'exchange', name: 'Exchange rates' },
          { id: 'roles', name: 'Role defaults' },
          { id: 'data', name: 'Import & export' },
          { id: 'members', name: 'Members' },
          { id: 'history', name: 'Activity' },
        ].map((t) => (
          <Button
            key={t.id}
            variant={tab === t.id ? 'primary' : 'ghost'}
            onPress={() => {
              setTab(t.id);
              setError('');
              setMessage('');
            }}
          >
            {t.name}
          </Button>
        ))}
      </View>
      {!!error && <Banner error>{error}</Banner>}
      {(tab === 'members' || tab === 'history') && (
        <View style={{ alignItems: 'flex-start', marginBottom: 14 }}>
          {adminLoading ? (
            <T accessibilityLiveRegion="polite">Loading workspace details…</T>
          ) : (
            <Button small variant="secondary" onPress={() => void loadAdmin()}>
              Reload workspace details
            </Button>
          )}
        </View>
      )}
      {!!message && <Banner>{message}</Banner>}
      {tab === 'assumptions' && (
        <View style={[styles.card, { gap: 20 }]}>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <T style={styles.sectionTitle}>Scenario assumptions</T>
            <Chip tone={a.confirmed ? 'green' : 'amber'}>
              {a.confirmed ? 'Reviewed' : 'Review required'}
            </Chip>
          </View>
          <DataTable
            minWidth={450}
            columns={[{ label: 'Assumption' }, { label: 'Value' }]}
            rows={[
              ['Forecast starts', a.startDate],
              ['Horizon', `${a.horizonMonths} months`],
              ['Reporting currency', 'USD'],
              ['Working week', 'Monday–Friday'],
              ['Hiring lead time', `${a.hiringLeadDays} calendar days`],
              ['New-hire ramp-up', `${a.rampDays} calendar days`],
              ['Sizing', SIZES.map((size) => `${size}: ${a.sizing[size]} pw`).join(' · ')],
              ['Financial basis', 'Expense accrual'],
              ['Staffing model', 'Linear capacity; priority then deadline'],
            ]}
          />
          <T style={styles.subtitle}>
            Team project availability is set in Teams. Compensation and benefits are set per
            position. Employer contributions and bonus percentages apply to base salary. Benefits
            scale with FTE. This model does not calculate statutory taxes or payroll payment dates.
          </T>
          <View style={{ alignSelf: 'flex-start' }}>
            <Button icon={Check} disabled={!canEdit} onPress={assumptionsForm}>
              Review and edit assumptions
            </Button>
          </View>
        </View>
      )}
      {tab === 'exchange' && (
        <>
          <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 16 }]}>
            <View>
              <T style={styles.sectionTitle}>Planning exchange rates</T>
              <T style={[styles.caption, { marginTop: 6 }]}>
                USD per unit of source currency · manually maintained, not live market rates
              </T>
            </View>
            <Button icon={Plus} disabled={!canEdit} onPress={() => fxForm()}>
              Add currency
            </Button>
          </View>
          <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
            <DataTable
              minWidth={600}
              columns={[{ label: 'Month' }, ...currencies.map((c) => ({ label: `${c} → USD` }))]}
              rows={months.map((m) => [
                m,
                ...currencies.map((c) => a.fx[m]?.[c]?.toString() ?? 'Missing'),
              ])}
            />
          </View>
          <View style={[styles.wrap, { marginTop: 16 }]}>
            {currencies.map((c) => (
              <Button
                key={c}
                variant="secondary"
                disabled={!canEdit}
                onPress={() => fxForm(c)}
              >{`Edit ${c}`}</Button>
            ))}
          </View>
        </>
      )}
      {tab === 'roles' && (
        <>
          <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 16 }]}>
            <T style={styles.sectionTitle}>Defaults for hiring proposals</T>
            <Button icon={Plus} disabled={!canEdit} onPress={() => roleForm()}>
              Add role default
            </Button>
          </View>
          <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
            <DataTable
              columns={[
                { label: 'Role' },
                { label: 'Level' },
                { label: 'Annual full-time salary' },
                { label: 'Actions', width: 150 },
              ]}
              rows={a.roleDefaults.map((r) => [
                r.name,
                r.level,
                r.annualSalary === null
                  ? 'Not entered'
                  : `${r.annualSalary.toLocaleString()} ${r.currency}`,
                <View style={[styles.row, { gap: 2 }]}>
                  <Button small variant="ghost" disabled={!canEdit} onPress={() => roleForm(r.id)}>
                    Edit
                  </Button>
                  <Button
                    small
                    variant="ghost"
                    disabled={!canEdit}
                    onPress={() =>
                      setForm({
                        title: 'Remove role default?',
                        subtitle: 'Existing positions will keep their compensation.',
                        fields: [],
                        initial: {},
                        submitLabel: 'Remove',
                        save: async () =>
                          update((d) => {
                            d.assumptions.roleDefaults = d.assumptions.roleDefaults.filter(
                              (x) => x.id !== r.id,
                            );
                          }),
                      })
                    }
                  >
                    Remove
                  </Button>
                </View>,
              ])}
            />
          </View>
          <T style={[styles.caption, { marginTop: 14 }]}>
            Changing a role default does not modify existing positions or proposals.
          </T>
        </>
      )}
      {tab === 'data' && (
        <View style={{ gap: 24 }}>
          <View style={[styles.card, { gap: 16 }]}>
            <T style={styles.sectionTitle}>Import a CSV</T>
            <T style={styles.subtitle}>
              Imports add records to this scenario. Use exact team and project names or IDs.
              Estimates require existing projects; all rows are checked before anything is saved.
              Unsupported or duplicate columns must be corrected before importing.
            </T>
            {kind === 'positions' && (
              <T style={styles.caption}>
                Blank optional fields default to employee, planned, 1 FTE, no end date and the
                scenario’s {s.assumptions.rampDays}-day ramp-up. Bonus, employer contributions,
                benefits, recruiting and equipment default to zero; enter your own assumptions.
                Contractors default to hourly billing and 40 paid hours/week. Blank salary and rate
                fields remain missing. A missing salary for an employee or billing rate for a
                contractor makes the forecast incomplete; enter 0 only for an explicit zero cost.
                All cost amounts use the row’s currency. Proposals contribute no cost or capacity
                until converted to planned positions.
              </T>
            )}
            <View style={[styles.row, { flexWrap: 'wrap' }]}>
              <Select
                label="Import type"
                value={kind}
                onChange={(v) => {
                  setKind(v as ImportKind);
                  setPreview(null);
                }}
                options={[
                  { label: 'Positions', value: 'positions' },
                  { label: 'Project team estimates', value: 'estimates' },
                  { label: 'Expenses', value: 'expenses' },
                ]}
              />
              <Button
                variant="secondary"
                icon={Download}
                onPress={() => download(templates[kind], `${kind}-template.csv`, 'text/csv')}
              >
                Download template
              </Button>
              <FilePicker
                onRead={(text) => {
                  setCsv(text);
                  setPreview(null);
                }}
                onError={setError}
              />
            </View>
            <TextInput
              accessibilityLabel="CSV content"
              placeholder={templates[kind]}
              value={csv}
              onChangeText={(v) => {
                setCsv(v);
                setPreview(null);
              }}
              multiline
              style={[
                styles.input,
                { height: 150, textAlignVertical: 'top', fontFamily: 'monospace', fontSize: 12 },
              ]}
            />
            <View style={{ alignSelf: 'flex-start' }}>
              <Button
                variant="secondary"
                disabled={!csv.trim()}
                onPress={() =>
                  setPreview({
                    ...previewImport(csv, kind, s),
                    revision: scenario.revision,
                    scenarioId: scenario.id,
                  })
                }
              >
                Validate and preview
              </Button>
            </View>
            {preview && preview.scenarioId === scenario.id && (
              <View style={{ gap: 12 }}>
                <Chip tone={preview.errors.length ? 'red' : 'green'}>
                  {preview.errors.length
                    ? `${preview.errors.length} validation errors`
                    : `${preview.rows} rows ready to import`}
                </Chip>
                {preview.errors.map((e, i) => (
                  <T key={i} style={{ color: colors.red, fontSize: 12 }}>
                    {e}
                  </T>
                ))}
                {preview.next && (
                  <>
                    <T style={styles.caption}>Preview of the first 5 new records:</T>
                    <DataTable
                      minWidth={700}
                      columns={[
                        { label: 'Record', flex: 2 },
                        { label: 'Details', flex: 3 },
                      ]}
                      rows={preview.next[kind]
                        .slice(s[kind].length, s[kind].length + 5)
                        .map((item) =>
                          'role' in item
                            ? [
                                item.name || item.role,
                                `${s.teams.find((t) => t.id === item.teamId)?.name} · ${item.role} · ${positionImportDetails(item)}`,
                              ]
                            : 'personWeeks' in item
                              ? [
                                  s.projects.find((p) => p.id === item.projectId)?.name ||
                                    'Estimate',
                                  `${s.teams.find((t) => t.id === item.teamId)?.name} · ${item.personWeeks} person-weeks`,
                                ]
                              : [item.name, `${item.amount} ${item.currency} · ${item.cadence}`],
                        )}
                    />
                    <Button
                      disabled={!canEdit || saving || previewStale}
                      onPress={async () => {
                        try {
                          if (previewStale)
                            throw new Error('Plan changed. Validate again before importing.');
                          await update(
                            (d) => Object.assign(d, preview.next),
                            'Import saved. Forecast updated.',
                          );
                          setCsv('');
                          setPreview(null);
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      Import validated rows
                    </Button>
                    {previewStale && (
                      <T style={{ color: colors.amber }}>
                        The plan changed. Validate again before importing.
                      </T>
                    )}
                  </>
                )}
              </View>
            )}
          </View>
          <View style={[styles.card, { gap: 14 }]}>
            <T style={styles.sectionTitle}>Keep a complete copy</T>
            <T style={styles.subtitle}>
              Download this scenario’s inputs and assumptions as JSON. Financial workbooks and
              comparison exports are available from their respective screens.
            </T>
            <View style={{ alignSelf: 'flex-start' }}>
              <Button
                variant="secondary"
                icon={Download}
                onPress={() =>
                  download(
                    JSON.stringify(scenario, null, 2),
                    `${scenario.name}-backup.json`,
                    'application/json',
                  )
                }
              >
                Download scenario backup
              </Button>
            </View>
          </View>
        </View>
      )}
      {tab === 'members' && (
        <>
          {mode === 'local' ? (
            <Banner>
              This local demo is private to this browser. Shared workspace invitations and access
              controls are available when signed in to a connected workspace.
            </Banner>
          ) : (
            <>
              <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 16 }]}>
                <T style={styles.sectionTitle}>{workspace.name}</T>
                <Button
                  icon={Plus}
                  disabled={workspace.role !== 'owner'}
                  onPress={() =>
                    setForm({
                      title: 'Invite a workspace member',
                      subtitle:
                        'The recipient can sign in with this email and accept the invitation. All members can see position-level compensation.',
                      initial: { email: '', role: 'editor' },
                      fields: [
                        { key: 'email', label: 'Email address', required: true },
                        {
                          key: 'role',
                          label: 'Access',
                          type: 'select',
                          options: [
                            { label: 'Editor — edit plans and create snapshots', value: 'editor' },
                            { label: 'Viewer — read and export', value: 'viewer' },
                          ],
                        },
                      ],
                      submitLabel: 'Create invitation',
                      save: async (v) => {
                        await rpc('invite_member', {
                          target_workspace: workspace.id,
                          invited_email: v.email,
                          invited_role: v.role,
                        });
                        setMessage(
                          `Invitation created for ${v.email}. Ask them to open this app and sign in with that address. Invitation emails are not sent automatically.`,
                        );
                      },
                    })
                  }
                >
                  Invite member
                </Button>
              </View>
              <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
                <DataTable
                  columns={[
                    { label: 'Member', flex: 2 },
                    { label: 'Role' },
                    { label: 'Actions', width: 170 },
                  ]}
                  rows={members.map((m) => [
                    `${m.email}${m.userId === session?.user.id ? ' (you)' : ''}`,
                    m.role,
                    <Button
                      variant="ghost"
                      small
                      disabled={workspace.role !== 'owner'}
                      onPress={() =>
                        setForm({
                          title: 'Manage member access',
                          subtitle: m.email,
                          initial: { role: m.role },
                          fields: [
                            {
                              key: 'role',
                              label: 'Workspace access',
                              type: 'select',
                              options: [
                                { label: 'Owner', value: 'owner' },
                                { label: 'Editor', value: 'editor' },
                                { label: 'Viewer', value: 'viewer' },
                                { label: 'Remove access', value: 'remove' },
                              ],
                            },
                          ],
                          save: async (v) => {
                            await rpc('set_member_role', {
                              target_workspace: workspace.id,
                              target_user: m.userId,
                              new_role: v.role === 'remove' ? null : v.role,
                            });
                            await reload();
                          },
                        })
                      }
                    >
                      Manage access
                    </Button>,
                  ])}
                />
              </View>
              {!!invites.length && (
                <View style={[styles.card, { marginTop: 20, padding: 0 }]}>
                  <T style={[styles.sectionTitle, { padding: 20 }]}>Pending invitations</T>
                  <DataTable
                    columns={[
                      { label: 'Email', flex: 2 },
                      { label: 'Role' },
                      { label: '', width: 90 },
                    ]}
                    rows={invites.map((i) => [
                      i.email,
                      i.role,
                      <Button
                        variant="ghost"
                        small
                        onPress={() =>
                          setForm({
                            title: 'Revoke invitation?',
                            subtitle: i.email,
                            initial: {},
                            fields: [],
                            submitLabel: 'Revoke',
                            save: async () => rpc('revoke_invitation', { invitation_id: i.id }),
                          })
                        }
                      >
                        Revoke
                      </Button>,
                    ])}
                  />
                </View>
              )}
            </>
          )}
          {!!incoming.length && (
            <View style={[styles.card, { gap: 15, marginTop: 20 }]}>
              <T style={styles.sectionTitle}>Your workspace invitations</T>
              {incoming.map((i) => (
                <View key={i.id} style={[styles.row, { justifyContent: 'space-between' }]}>
                  <T>
                    {i.workspace_name} · {i.role}
                  </T>
                  <Button
                    onPress={async () => {
                      try {
                        await rpc('accept_invitation', { invitation_id: i.id });
                        await reload();
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    }}
                  >
                    Accept invitation
                  </Button>
                </View>
              ))}
            </View>
          )}
        </>
      )}
      {tab === 'history' && (
        <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
          <DataTable
            columns={[
              { label: 'When', flex: 1.2 },
              { label: 'Action' },
              { label: 'Actor', flex: 1.7 },
              { label: 'Revision', width: 85 },
            ]}
            rows={audit.map((a) => [
              new Date(a.at).toLocaleString(),
              a.action,
              members.find((m) => m.userId === a.actor)?.email ?? a.actor ?? 'Former member',
              a.revision ?? '—',
            ])}
          />
          {!audit.length && (
            <T style={{ padding: 24, color: colors.muted }}>
              Changes will appear here as the plan evolves.
            </T>
          )}
        </View>
      )}
      <FormDialog config={form} onClose={() => setForm(null)} />
    </>
  );
}
