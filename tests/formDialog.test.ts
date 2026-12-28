// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', () => vi.importActual<Record<string, unknown>>('react-native-web'));
vi.mock('lucide-react-native', () => ({
  ArrowRight: () => null,
  Check: () => null,
  X: () => null,
}));
vi.mock('../src/ui/Select', () => import('../src/ui/Select.web'));
import { FormDialog, type FormConfig } from '../src/ui/primitives';

afterEach(cleanup);

function mount(save: FormConfig['save'] = vi.fn(async () => {}), fields?: FormConfig['fields']) {
  function Harness() {
    const [config, setConfig] = useState<FormConfig | null>(null);
    return React.createElement(
      React.Fragment,
      null,
      React.createElement('button', {
        children: 'Edit assumptions',
        onClick: () =>
          setConfig({
            title: 'Planning assumptions',
            initial: { name: 'Baseline', amount: '120000', confirmed: false, kind: 'employee' },
            fields: fields ?? [
              { key: 'name', label: 'Plan name', required: true },
              { key: 'amount', label: 'Salary', type: 'number', required: true },
              {
                key: 'kind',
                label: 'Kind',
                type: 'select',
                options: [
                  { value: 'employee', label: 'Employee' },
                  { value: 'contractor', label: 'Contractor' },
                ],
              },
              { key: 'confirmed', label: 'Reviewed assumptions', type: 'checkbox' },
            ],
            save,
          }),
      }),
      React.createElement(FormDialog, { config, onClose: () => setConfig(null) }),
    );
  }
  render(React.createElement(Harness));
  const trigger = screen.getByRole('button', { name: 'Edit assumptions' });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

it('exposes one named modal, contains focus and returns it to the opener after Escape', async () => {
  const trigger = mount();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(
    screen.getByRole('dialog', { name: 'Planning assumptions' }).getAttribute('aria-modal'),
  ).toBe('true');
  const dialog = screen.getByRole('dialog', { name: 'Planning assumptions' });
  expect(dialog.contains(document.activeElement)).toBe(true);
  act(() => trigger.focus());
  expect(dialog.contains(document.activeElement)).toBe(true);
  fireEvent.keyUp(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(trigger);
});

it.each(['select', 'checkbox'] as const)(
  'keeps a form starting with a %s keyboard reachable and returns focus after cancel',
  async (type) => {
    const trigger = mount(undefined, [
      {
        key: 'confirmed',
        label: 'First control',
        type,
        options: [
          { value: 'false', label: 'Not reviewed' },
          { value: 'true', label: 'Reviewed' },
        ],
      },
    ]);
    const dialog = screen.getByRole('dialog', { name: 'Planning assumptions' });
    const control = screen.getByRole(type === 'select' ? 'combobox' : 'checkbox', {
      name: 'First control',
    });
    act(() => control.focus());
    expect(document.activeElement).toBe(control);
    act(() => trigger.focus());
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  },
);

it.each(['   ', '0x100', '10000000000000000.01', '1e-500'])(
  'rejects numeric input that would silently change value (%s)',
  (value) => {
    const save = vi.fn(async () => {});
    mount(save);
    fireEvent.change(screen.getByLabelText('Salary'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Salary');
  },
);

it('announces validation failures, retains entered values and allows correction', async () => {
  const save = vi.fn(async () => {});
  const trigger = mount(save);
  fireEvent.change(screen.getByRole('textbox', { name: 'Plan name' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.getByRole('alert').textContent).toContain('Plan name is required.');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Plan name' }), {
    target: { value: 'Revised baseline' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Salary' }), {
    target: { value: 'unknown' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.getByRole('alert').textContent).toContain('Salary must be a number.');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Salary' }), {
    target: { value: '144000' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(save).toHaveBeenCalledExactlyOnceWith({
    name: 'Revised baseline',
    amount: '144000',
    confirmed: false,
    kind: 'employee',
  });
  expect(document.activeElement).toBe(trigger);
});

it('locks every field and dismissal during a save, suppresses duplicates, and recovers after failure', async () => {
  let reject!: (reason: Error) => void;
  const pending = new Promise<void>((_resolve, fail) => {
    reject = fail;
  });
  const save = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(undefined);
  mount(save);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(
    screen.getByRole('textbox', { name: 'Plan name' }).getAttribute('readonly'),
  ).not.toBeNull();
  expect((screen.getByRole('combobox', { name: 'Kind' }) as HTMLSelectElement).disabled).toBe(true);
  const checkbox = screen.getByRole('checkbox', {
    name: 'Reviewed assumptions',
  }) as HTMLInputElement;
  expect(checkbox.type).toBe('checkbox');
  expect(checkbox.disabled).toBe(true);
  act(() => checkbox.click());
  expect(checkbox.checked).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.keyUp(document, { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: 'Planning assumptions' })).toBeTruthy();
  expect(save).toHaveBeenCalledOnce();
  await act(async () => reject(new Error('Save failed. Please retry.')));
  expect(screen.getByRole('alert').textContent).toContain('Save failed. Please retry.');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Reviewed assumptions' }));
  expect(
    (screen.getByRole('checkbox', { name: 'Reviewed assumptions' }) as HTMLInputElement).checked,
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1]![0].confirmed).toBe(true);
});
