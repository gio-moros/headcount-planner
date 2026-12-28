// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { download, exportWorkbook } from '../src/domain/transfers';
import { emptyInputs } from '../src/domain/sample';
import { calculateForecast } from '../src/domain/forecast';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function observeDownload() {
  const revoke = vi.fn();
  const create = vi.fn((_file: Blob) => 'blob:fixture');
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
  return { click, create, revoke };
}

it('downloads the generated workbook once and releases its temporary link and data', async () => {
  const inputs = emptyInputs('2027-01-01');
  const { click, create, revoke } = observeDownload();
  click.mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.isConnected).toBe(true);
    expect(this.download).toBe('Board-review-forecast.xlsx');
    expect(this.getAttribute('href')).toBe('blob:fixture');
  });
  await exportWorkbook(
    {
      id: 'plan',
      name: 'Board review',
      kind: 'plan',
      workspaceId: 'org',
      revision: 2,
      createdAt: '',
      updatedAt: '',
      inputs,
    },
    calculateForecast(inputs),
  );
  expect(create).toHaveBeenCalledTimes(1);
  const file = create.mock.calls[0]![0];
  expect(file.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  expect(file.size).toBeGreaterThan(1000);
  expect(click).toHaveBeenCalledTimes(1);
  expect(document.querySelector('a')).toBeNull();
  await vi.waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:fixture'), { timeout: 3000 });
});

it('cleans up a failed browser download and preserves the error for the caller', () => {
  vi.useFakeTimers();
  const { click, revoke } = observeDownload();
  click.mockImplementation(() => {
    throw new Error('Download unavailable');
  });
  expect(() => download('a,b', 'costs.csv', 'text/csv')).toThrow('Download unavailable');
  expect(document.querySelector('a')).toBeNull();
  vi.advanceTimersByTime(1000);
  expect(revoke).toHaveBeenCalledWith('blob:fixture');
});
