import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { localSupabase } from '../../scripts/local-supabase.mjs';
import { localSignInLink } from '../support/localMail';
import { emptyInputs, sampleInputs, newPosition } from '../../src/domain/sample';
import { validateInputs } from '../../src/domain/validation';
import type { ScenarioInputs } from '../../src/domain/types';

// Read credentials from the running local stack; never accept a hosted URL here.
const config = localSupabase();
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(config.url, config.serviceKey, options);
const anonymous = createClient(config.url, config.anonKey, options);
const users: Record<string, { id: string; email: string; client: SupabaseClient }> = {};
const workspaces: string[] = [];
let workspace: string;
let scenario: any;
function contractFixture() {
  const s = emptyInputs('2028-01-01');
  s.teams = ['t1', 't2'].map((id) => ({
    id,
    name: id,
    description: '',
    color: '#123456',
    availability: 0.5,
    archived: false,
  }));
  s.positions = [
    {
      ...newPosition('t1', '2028-01-01'),
      id: 'pos',
      status: 'current',
      annualSalary: 120000,
      rampDays: 0,
    },
  ];
  s.projects = ['p1', 'p2'].map((id) => ({
    id,
    name: id,
    description: '',
    startDate: '2028-01-01',
    deadline: '2028-12-31',
    priority: 1,
    archived: false,
  }));
  s.estimates = ['p1', 'p2'].map((projectId) => ({
    id: `e-${projectId}`,
    projectId,
    teamId: 't1',
    size: 'custom',
    personWeeks: 8,
  }));
  return s;
}
const invalidCases: [string, (s: ScenarioInputs) => void][] = [
  ...[
    { hourlyRate: -1 },
    { paidHoursPerWeek: 169 },
    { employerPercent: 1001 },
    { contractorMode: 'weekly' },
    { monthlyFee: '5000' },
  ].map((terms): [string, (s: ScenarioInputs) => void] => [
    `invalid scheduled compensation ${JSON.stringify(terms)}`,
    (s) => {
      s.changes = [
        { id: 'change', positionId: 'pos', effectiveDate: '2028-02-01', ...terms } as any,
      ];
    },
  ]),
  [
    'negative salary',
    (s) => {
      s.positions[0]!.annualSalary = -1;
    },
  ],
  [
    'FTE above one',
    (s) => {
      s.positions[0]!.fte = 2;
    },
  ],
  [
    'numeric string salary',
    (s) => {
      (s.positions[0] as any).annualSalary = '120000';
    },
  ],
  [
    'impossible calendar date',
    (s) => {
      s.positions[0]!.startDate = '2028-02-30';
    },
  ],
  [
    'partial start month',
    (s) => {
      s.assumptions.startDate = '2028-01-02';
    },
  ],
  [
    'review beyond horizon',
    (s) => {
      s.assumptions.statusDate = '2031-01-01';
    },
  ],
  [
    'negative exchange rate',
    (s) => {
      s.assumptions.fx = { '2028-01': { CAD: -1 } };
    },
  ],
  [
    'horizon above limit',
    (s) => {
      s.assumptions.horizonMonths = 61;
    },
  ],
  [
    'unknown position team',
    (s) => {
      s.positions[0]!.teamId = 'missing';
    },
  ],
  [
    'duplicate IDs',
    (s) => {
      s.positions.push(structuredClone(s.positions[0]!));
    },
  ],
  [
    'duplicate team codes',
    (s) => {
      s.teams.forEach((t) => {
        t.code = 'SAME';
      });
    },
  ],
  [
    'blank team name',
    (s) => {
      s.teams[0]!.name = ' ';
    },
  ],
  [
    'unknown business unit',
    (s) => {
      s.projects[0]!.businessUnitId = 'missing';
    },
  ],
  [
    'unknown theme',
    (s) => {
      s.projects[0]!.themeId = 'missing';
    },
  ],
  [
    'duplicate theme names',
    (s) => {
      s.projectThemes![1]!.name = s.projectThemes![0]!.name.toUpperCase();
    },
  ],
  [
    'duplicate team estimates',
    (s) => {
      s.estimates.push({ ...s.estimates[0]!, id: 'other' });
    },
  ],
  [
    'primary team without estimate',
    (s) => {
      s.projects[0]!.primaryTeamId = 't2';
    },
  ],
  [
    'employment dates reversed',
    (s) => {
      s.positions[0]!.endDate = '2027-12-31';
    },
  ],
  [
    'project dates reversed',
    (s) => {
      s.projects[0]!.deadline = '2027-12-31';
    },
  ],
  [
    'inverted estimate range',
    (s) => {
      s.estimates[0]!.optimistic = 20;
    },
  ],
  [
    'review after status date',
    (s) => {
      s.estimates[0]!.reviewedDate = '2028-02-01';
    },
  ],
  [
    'duplicate compensation dates',
    (s) => {
      s.changes = ['c1', 'c2'].map((id) => ({
        id,
        positionId: 'pos',
        effectiveDate: '2028-02-01',
        annualSalary: 130000,
      }));
    },
  ],
  [
    'overlapping leave',
    (s) => {
      s.capacityExceptions = ['x1', 'x2'].map((id) => ({
        id,
        positionId: 'pos',
        startDate: '2028-02-01',
        endDate: '2028-02-05',
        factor: 0,
        reason: 'Leave',
      }));
    },
  ],
  [
    'resource overbooking',
    (s) => {
      s.estimates.forEach((e) => {
        e.allocationMode = 'manual';
      });
      s.allocations = ['p1', 'p2'].map((projectId) => ({
        id: `a-${projectId}`,
        positionId: 'pos',
        teamId: 't1',
        projectId,
        fraction: 0.6,
        startDate: '2028-01-01',
        endDate: null,
      }));
    },
  ],
  [
    'dependency cycle',
    (s) => {
      s.dependencies = ['p1', 'p2'].map((projectId) => ({
        id: `d-${projectId}`,
        projectId,
        teamId: 't1',
        predecessorProjectId: projectId === 'p1' ? 'p2' : 'p1',
        predecessorTeamId: 't1',
        predecessorMilestoneId: null,
        lagDays: 0,
      }));
    },
  ],
  [
    'expense missing project',
    (s) => {
      s.expenses = [
        {
          id: 'x',
          name: 'Cost',
          teamId: null,
          projectId: 'missing',
          category: 'Software',
          amount: 100,
          currency: 'USD',
          cadence: 'once',
          startDate: '2028-01-01',
          endDate: null,
        },
      ];
    },
  ],
];
async function success(request: PromiseLike<{ data: any; error: any }>) {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data;
}
beforeAll(async () => {
  for (const role of ['owner', 'editor', 'viewer', 'outsider']) {
    const email = `planner-${role}-${randomUUID()}@example.test`;
    const password = randomUUID() + randomUUID();
    const created = await success(
      admin.auth.admin.createUser({ email, password, email_confirm: true }),
    );
    const client = createClient(config.url, config.anonKey, options);
    users[role] = { id: created.user.id, email, client };
    await success(client.auth.signInWithPassword({ email, password }));
  }
  workspace = await success(
    users.owner!.client.rpc('create_workspace', {
      workspace_name: 'Integration fixture',
      initial_inputs: sampleInputs('2027-01-01'),
    }),
  );
  workspaces.push(workspace);
  scenario = await success(
    users.owner!.client.from('scenarios').select('*').eq('workspace_id', workspace).single(),
  );
});
afterAll(async () => {
  for (const id of workspaces) await success(admin.from('workspaces').delete().eq('id', id));
  for (const user of Object.values(users)) await success(admin.auth.admin.deleteUser(user.id));
});
describe('real local Supabase Auth, PostgREST and PostgreSQL', () => {
  it('delivers a local sign-in email and verifies its single-use link through Auth', async () => {
    const email = `planner-email-${randomUUID()}@example.test`;
    const client = createClient(config.url, config.anonKey, options);
    await success(
      client.auth.signInWithOtp({ email, options: { emailRedirectTo: 'http://127.0.0.1:4173' } }),
    );
    const link = await localSignInLink(config, email, 'http://127.0.0.1:4173');
    const verified = await fetch(link, { redirect: 'manual' });
    expect(verified.status).toBe(303);
    const redirect = new URL(verified.headers.get('location')!);
    expect(redirect.origin).toBe('http://127.0.0.1:4173');
    const token = new URLSearchParams(redirect.hash.slice(1)).get('access_token');
    expect(Boolean(token)).toBe(true);
    const signedIn = await success(client.auth.getUser(token!));
    users.email = { id: signedIn.user.id, email, client };
    expect(signedIn.user.email).toBe(email);
    const usedAgain = await fetch(link, { redirect: 'manual' });
    const rejected = new URL(usedAgain.headers.get('location')!);
    expect(new URLSearchParams(rejected.hash.slice(1)).has('access_token')).toBe(false);
  });
  it.each(invalidCases)('rejects direct API input: %s', async (_name, change) => {
    const inputs = contractFixture();
    change(inputs);
    expect(validateInputs(inputs).length).toBeGreaterThan(0);
    const denied = await users.owner!.client.rpc('create_scenario', {
      target_workspace: workspace,
      scenario_name: 'Rejected contract fixture',
      scenario_inputs: inputs,
    });
    expect(denied.error?.message).toMatch(/INVALID_SCENARIO|scenario_input_contract/);
    expect(denied.data).toBeNull();
  });
  it('accepts incomplete costs and valid sequential resource reservations', async () => {
    const inputs = contractFixture();
    inputs.positions[0]!.annualSalary = null;
    inputs.positions[0]!.currency = 'CAD';
    inputs.estimates.forEach((e) => {
      e.allocationMode = 'manual';
    });
    inputs.allocations = [
      {
        id: 'a1',
        positionId: 'pos',
        teamId: 't1',
        projectId: 'p1',
        fraction: 1,
        startDate: '2028-01-01',
        endDate: '2028-02-01',
      },
      {
        id: 'a2',
        positionId: 'pos',
        teamId: 't1',
        projectId: 'p2',
        fraction: 1,
        startDate: '2028-02-02',
        endDate: null,
      },
    ];
    expect(validateInputs(inputs)).toEqual([]);
    const created = await success(
      users
        .owner!.client.rpc('create_scenario', {
          target_workspace: workspace,
          scenario_name: 'Valid incomplete forecast',
          scenario_inputs: inputs,
        })
        .single(),
    );
    const invalid = structuredClone(inputs);
    invalid.positions[0]!.annualSalary = -1;
    expect(
      (
        await users.owner!.client.rpc('save_scenario', {
          scenario_id: created.id,
          expected_revision: 1,
          scenario_name: created.name,
          scenario_inputs: invalid,
        })
      ).error?.message,
    ).toContain('INVALID_SCENARIO');
    expect(
      (
        await users.owner!.client.rpc('create_alternative', {
          source_id: created.id,
          expected_revision: 1,
          new_name: 'Invalid alternative',
          scenario_inputs: invalid,
        })
      ).error?.message,
    ).toContain('INVALID_SCENARIO');
    const saved = await success(
      users.owner!.client.from('scenarios').select('revision,inputs').eq('id', created.id).single(),
    );
    expect(saved.revision).toBe(1);
    expect(saved.inputs).toEqual(inputs);
  });
  it('rejects anonymous reads and isolates a different authenticated workspace', async () => {
    expect((await anonymous.from('scenarios').select('*')).error).not.toBeNull();
    expect(await success(users.outsider!.client.from('scenarios').select('*'))).toEqual([]);
    const other = await success(
      users.outsider!.client.rpc('create_workspace', {
        workspace_name: 'Other organization',
        initial_inputs: emptyInputs(),
      }),
    );
    workspaces.push(other);
    expect(
      await success(users.owner!.client.from('workspaces').select('id').eq('id', other)),
    ).toEqual([]);
    const denied = await users.outsider!.client.rpc('save_scenario', {
      scenario_id: scenario.id,
      expected_revision: 1,
      scenario_name: 'Attack',
      scenario_inputs: scenario.inputs,
    });
    expect(denied.error?.message).toContain('Not authorized');
  });
  it('rolls back invalid workspace creation completely', async () => {
    const invalid = await users.owner!.client.rpc('create_workspace', {
      workspace_name: 'Invalid fixture',
      initial_inputs: {},
    });
    expect(invalid.error).not.toBeNull();
    expect(
      await success(
        users.owner!.client.from('workspaces').select('id').eq('name', 'Invalid fixture'),
      ),
    ).toEqual([]);
  });
  it('binds invitation acceptance to authenticated email and enforces owner membership controls', async () => {
    for (const role of ['editor', 'viewer']) {
      const invitation = await success(
        users.owner!.client.rpc('invite_member', {
          target_workspace: workspace,
          invited_email: users[role]!.email,
          invited_role: role,
        }),
      );
      expect(
        (await users.outsider!.client.rpc('accept_invitation', { invitation_id: invitation })).error
          ?.message,
      ).toContain('Invitation not found');
      expect(
        await success(users[role]!.client.rpc('accept_invitation', { invitation_id: invitation })),
      ).toBe(workspace);
      expect(
        (await users[role]!.client.rpc('accept_invitation', { invitation_id: invitation })).error,
      ).not.toBeNull();
    }
    expect(
      (
        await users.editor!.client.rpc('invite_member', {
          target_workspace: workspace,
          invited_email: 'attack@example.test',
          invited_role: 'owner',
        })
      ).error?.message,
    ).toContain('Only owners');
    expect(
      (
        await users
          .editor!.client.from('workspace_members')
          .update({ role: 'owner' })
          .eq('user_id', users.editor!.id)
      ).error,
    ).not.toBeNull();
  });
  it('allows viewers to see compensation while denying mutation and copies', async () => {
    const row = await success(
      users.viewer!.client.from('scenarios').select('*').eq('id', scenario.id).single(),
    );
    expect(row.inputs.positions[0].annualSalary).toBe(scenario.inputs.positions[0].annualSalary);
    expect(
      (
        await users.viewer!.client.rpc('save_scenario', {
          scenario_id: scenario.id,
          expected_revision: 1,
          scenario_name: 'Attack',
          scenario_inputs: row.inputs,
        })
      ).error?.message,
    ).toContain('Not authorized');
    expect(
      (
        await users.viewer!.client.rpc('clone_scenario', {
          source_id: scenario.id,
          expected_revision: 1,
          new_name: 'Attack',
          as_snapshot: false,
        })
      ).error?.message,
    ).toContain('Not authorized');
    expect(
      (await users.viewer!.client.from('scenarios').delete().eq('id', scenario.id)).error,
    ).not.toBeNull();
  });
  it('serializes simultaneous editor saves and records exactly one successful revision', async () => {
    const before = await success(
      users.owner!.client.from('audit_log').select('id').eq('scenario_id', scenario.id),
    );
    const attempts = await Promise.all(
      ['owner', 'editor'].map((role) =>
        users[role]!.client.rpc('save_scenario', {
          scenario_id: scenario.id,
          expected_revision: scenario.revision,
          scenario_name: `Saved by ${role}`,
          scenario_inputs: scenario.inputs,
        }).single(),
      ),
    );
    expect(attempts.filter((x) => !x.error)).toHaveLength(1);
    expect(attempts.find((x) => x.error)?.error?.message).toContain('REVISION_CONFLICT');
    scenario = attempts.find((x) => !x.error)!.data;
    expect(scenario.revision).toBe(2);
    const after = await success(
      users.owner!.client.from('audit_log').select('id').eq('scenario_id', scenario.id),
    );
    expect(after.length - before.length).toBe(1);
  });
  it('preserves snapshots and independent alternatives using transactional revision checks', async () => {
    const snapshot = await success(
      users
        .editor!.client.rpc('clone_scenario', {
          source_id: scenario.id,
          expected_revision: 2,
          new_name: 'Review snapshot',
          as_snapshot: true,
        })
        .single(),
    );
    const alternative = await success(
      users
        .editor!.client.rpc('create_alternative', {
          source_id: scenario.id,
          expected_revision: 2,
          new_name: 'Alternative',
          scenario_inputs: scenario.inputs,
        })
        .single(),
    );
    const changed = structuredClone(scenario.inputs);
    changed.teams[0].name = 'Changed only in alternative';
    await success(
      users.editor!.client.rpc('save_scenario', {
        scenario_id: alternative.id,
        expected_revision: 1,
        scenario_name: 'Alternative',
        scenario_inputs: changed,
      }),
    );
    const source = await success(
      users.owner!.client.from('scenarios').select('inputs').eq('id', scenario.id).single(),
    );
    expect(source.inputs.teams[0].name).toBe(scenario.inputs.teams[0].name);
    expect(
      (
        await users.owner!.client.rpc('save_scenario', {
          scenario_id: snapshot.id,
          expected_revision: 1,
          scenario_name: 'Attack',
          scenario_inputs: changed,
        })
      ).error?.message,
    ).toContain('immutable');
    expect(
      (
        await users.owner!.client.rpc('create_alternative', {
          source_id: scenario.id,
          expected_revision: 1,
          new_name: 'Stale',
          scenario_inputs: changed,
        })
      ).error?.message,
    ).toContain('REVISION_CONFLICT');
    expect(
      (await users.owner!.client.from('audit_log').delete().eq('workspace_id', workspace)).error,
    ).not.toBeNull();
  });
  it.each(['save_scenario', 'create_alternative', 'clone_scenario', 'clone_scenario_versioned'])(
    'rejects a null revision in %s without writing data or audit history',
    async (rpc) => {
      const client = users.owner!.client;
      const source = await success(
        client
          .rpc('create_scenario', {
            target_workspace: workspace,
            scenario_name: 'Revision guard fixture',
            scenario_inputs: emptyInputs('2027-01-01'),
          })
          .single(),
      );
      const before = await success(
        client.from('scenarios').select('id').eq('workspace_id', workspace),
      );
      const auditBefore = await success(
        client.from('audit_log').select('id').eq('workspace_id', workspace),
      );
      const args =
        rpc === 'save_scenario'
          ? {
              scenario_id: source.id,
              expected_revision: null,
              scenario_name: 'Unconditional overwrite',
              scenario_inputs: source.inputs,
            }
          : {
              source_id: source.id,
              expected_revision: null,
              new_name: 'Unconditional copy',
              ...(rpc === 'create_alternative'
                ? { scenario_inputs: source.inputs }
                : { as_snapshot: true }),
              ...(rpc === 'clone_scenario_versioned' ? { engine_version: '2.0.1' } : {}),
            };
      const result = await client.rpc(rpc, args);
      expect(result.error?.message).toContain('REVISION_CONFLICT');
      const stored = await success(
        client.from('scenarios').select('revision,name,inputs').eq('id', source.id).single(),
      );
      expect(stored).toEqual({ revision: 1, name: source.name, inputs: source.inputs });
      expect(
        await success(client.from('scenarios').select('id').eq('workspace_id', workspace)),
      ).toHaveLength(before.length);
      expect(
        await success(client.from('audit_log').select('id').eq('workspace_id', workspace)),
      ).toHaveLength(auditBefore.length);
    },
  );
  it('retains an owner under simultaneous demotions', async () => {
    await success(
      users.owner!.client.rpc('set_member_role', {
        target_workspace: workspace,
        target_user: users.editor!.id,
        new_role: 'owner',
      }),
    );
    const attempts = await Promise.all(
      ['owner', 'editor'].map((role) =>
        users[role]!.client.rpc('set_member_role', {
          target_workspace: workspace,
          target_user: users[role]!.id,
          new_role: 'editor',
        }),
      ),
    );
    expect(attempts.filter((x) => !x.error)).toHaveLength(1);
    expect(attempts.find((x) => x.error)?.error?.message).toContain('retain an owner');
    const members = await success(
      admin.from('workspace_members').select('*').eq('workspace_id', workspace).eq('role', 'owner'),
    );
    expect(members).toHaveLength(1);
    // Restore a stable fixture owner using the remaining owner’s authorized API.
    const remaining = Object.values(users).find((u) => u.id === members[0].user_id)!;
    await success(
      remaining.client.rpc('set_member_role', {
        target_workspace: workspace,
        target_user: users.owner!.id,
        new_role: 'owner',
      }),
    );
  });
  it('revokes data access even with an unexpired authenticated session', async () => {
    await success(
      users.owner!.client.rpc('set_member_role', {
        target_workspace: workspace,
        target_user: users.viewer!.id,
        new_role: null,
      }),
    );
    expect(
      await success(
        users.viewer!.client.from('scenarios').select('*').eq('workspace_id', workspace),
      ),
    ).toEqual([]);
  });
});
