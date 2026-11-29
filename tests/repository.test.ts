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
