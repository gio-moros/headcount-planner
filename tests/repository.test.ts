import { expect, it } from 'vitest';
import { LocalRepository } from '../src/data/repository';
function repo() {
  const map = new Map<string, string>();
  return new LocalRepository({
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => {
      map.set(k, v);
    },
  });
}
it('persists edits and rejects stale revisions', async () => {
  const r = repo();
  const s = (await r.list()).scenarios[0]!;
  const saved = await r.save(s, s.inputs, 'Updated');
  expect(saved.revision).toBe(2);
  await expect(r.save(s, s.inputs)).rejects.toThrow('REVISION_CONFLICT');
  expect((await r.list()).scenarios[0]!.name).toBe('Updated');
});
it('clones independently and makes snapshots immutable', async () => {
  const r = repo();
  const s = (await r.list()).scenarios[0]!;
  const clone = await r.clone(s, 'Alternative', false);
  clone.inputs.positions[0]!.annualSalary = 1;
  await r.save(clone, clone.inputs);
  expect((await r.list()).scenarios[0]!.inputs.positions[0]!.annualSalary).not.toBe(1);
  const snapshot = await r.clone(s, 'Board review', true);
  await expect(r.save(snapshot, snapshot.inputs)).rejects.toThrow('read-only');
  expect((await r.audit()).length).toBe(3);
});

it('preserves planning inputs in independent copies and prevents rewriting approval history', async () => {
  const r = repo();
  const original = (await r.list()).scenarios[0]!;
  const inputs = structuredClone(original.inputs);
  inputs.baselines = [
    {
      id: 'b',
      name: 'Approved',
      capturedDate: inputs.assumptions.startDate,
      engineVersion: '2.0.0',
      projects: [],
    },
  ];
  inputs.portfolioViews = [{ id: 'v', name: 'Unassigned', departmentId: '', initiativeId: null }];
  const saved = await r.save(original, inputs);
  const clone = await r.clone(saved, 'Independent planning copy', false);
  expect(clone.inputs).toEqual(inputs);
  const changed = structuredClone(saved.inputs);
  changed.baselines![0]!.name = 'Rewrite';
  await expect(r.save(saved, changed)).rejects.toThrow('immutable');
  const append = structuredClone(saved.inputs);
  append.baselines!.push({ ...append.baselines![0]!, id: 'b2', name: 'Next' });
  await r.save(saved, append);
  expect((await r.list()).scenarios.find((s) => s.id === clone.id)!.inputs.baselines).toHaveLength(
    1,
  );
});
it('checks the stored source revision when saving a what-if alternative', async () => {
  const r = repo();
  const source = (await r.list()).scenarios[0]!;
  const preview = structuredClone(source.inputs);
  preview.positions[0]!.annualSalary = 1;
  const revised = await r.save(source, source.inputs, 'Changed by another session');
  await expect(r.createAlternative(source, 'Stale preview', preview)).rejects.toThrow(
    'REVISION_CONFLICT',
  );
  const alternative = await r.createAlternative(revised, 'Fresh preview', preview);
  expect(alternative.id).not.toBe(revised.id);
  expect(alternative.inputs.positions[0]!.annualSalary).toBe(1);
  expect(
    (await r.list()).scenarios.find((s) => s.id === revised.id)!.inputs.positions[0]!.annualSalary,
  ).not.toBe(1);
});

function sharedDemo() {
  const values = new Map<string, string>();
  let writable = true;
  const storage = {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      if (!writable) throw new Error('Storage full');
      values.set(key, value);
    },
  };
  return {
    a: new LocalRepository(storage),
    b: new LocalRepository(storage),
    setWritable(value: boolean) {
      writable = value;
    },
  };
}

it('initializes the demo once when two views open simultaneously', async () => {
  const { a, b } = sharedDemo();
  const [first, second] = await Promise.all([a.list(), b.list()]);
  expect(second).toEqual(first);
  expect(await a.list()).toEqual(first);
});

it('accepts exactly one of two simultaneous edits and preserves the winning payroll and revision', async () => {
  const { a, b } = sharedDemo();
  const source = (await a.list()).scenarios[0]!;
  const changes = [120000, 180000].map((annualSalary) => {
    const inputs = structuredClone(source.inputs);
    inputs.positions[0]!.annualSalary = annualSalary;
    return inputs;
  });
  const saves = await Promise.allSettled([
    a.save(source, changes[0]!),
    b.save(source, changes[1]!),
  ]);
  const successful = saves.filter((r) => r.status === 'fulfilled');
  expect(successful).toHaveLength(1);
  expect(saves.find((r) => r.status === 'rejected')?.reason.message).toContain('REVISION_CONFLICT');
  const stored = (await b.list()).scenarios[0]!;
  expect(stored).toEqual(successful[0]!.value);
  expect(stored.revision).toBe(source.revision + 1);
  expect(await a.audit()).toHaveLength(1);
});

it('retains concurrent snapshots, alternatives and blank plans together with their audit history', async () => {
  const { a, b } = sharedDemo();
  const source = (await a.list()).scenarios[0]!;
  const cases = await Promise.all([
    a.clone(source, 'Budget review', true),
    b.createAlternative(source, 'Hiring alternative', source.inputs),
    a.create(source.workspaceId, 'Separate plan', source.inputs),
    b.clone(source, 'Baseline backup', false),
  ]);
  const saved = (await a.list()).scenarios;
  expect(saved).toHaveLength(5);
  expect(saved).toEqual(expect.arrayContaining([source, ...cases]));
  const history = await b.audit();
  expect(history).toHaveLength(cases.length);
  expect(history.map((h) => h.scenarioId).sort()).toEqual(cases.map((s) => s.id).sort());
});

it('releases the write queue after a storage failure without recording a phantom update', async () => {
  const { a, b, setWritable } = sharedDemo();
  const source = (await a.list()).scenarios[0]!;
  setWritable(false);
  await expect(a.save(source, source.inputs, 'Failed')).rejects.toThrow('Storage full');
  expect(await b.audit()).toEqual([]);
  expect((await b.list()).scenarios[0]).toEqual(source);
  setWritable(true);
  const retry = await b.save(source, source.inputs, 'Retry');
  expect(retry.revision).toBe(source.revision + 1);
  expect(await a.audit()).toHaveLength(1);
});
