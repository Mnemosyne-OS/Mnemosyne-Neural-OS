// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DataWidget.test.tsx — the window draws what main returns and never blurs
 * the three kinds of nothing (doc 130 lot 1).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => (
    <div data-testid="shell" data-title={title}>{children}</div>
  ),
}));

import DataWidget from './DataWidget';
import type { DataWidgetReadData } from '../../../../shared/types/widgets/dataWidget/dataWidgetRead';
import type { DataWidgetModel } from '../../../../shared/types/widgets/dataWidget/dataWidgetView';

const shell = {
  id: 'dataw-1', initialX: 0, initialY: 0, zIndex: 1, canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};
const SPEC = { version: 1, title: 'Ventes du marché', source: { root: 'C:\\V' }, view: 'table' };
const read = () => window.mnemo.dataWidget.read as unknown as ReturnType<typeof vi.fn>;

function data(model: Partial<DataWidgetModel> & { view: DataWidgetModel['view'] }, extra: Partial<DataWidgetReadData> = {}) {
  const m = { total: 0, shown: 0, readable: 0, skipped: [], warnings: [], rowsNotRead: 0, ...model } as DataWidgetModel;
  return { success: true, data: { model: m, dir: 'C:\\V', filesNotRead: 0, outside: 0, readAt: '2026-09-27T12:00:00Z', ...extra } };
}

beforeEach(() => { read().mockReset(); });

describe('DataWidget', () => {
  it('titles the window from the spec and sends the SPEC, never a path', async () => {
    read().mockResolvedValue(data({ view: 'table', fields: ['a'], rows: [], readable: 0 }));
    render(<DataWidget {...shell} spec={SPEC} />);
    expect(screen.getByTestId('shell').dataset['title']).toBe('Ventes du marché');
    await waitFor(() => expect(read()).toHaveBeenCalledWith(SPEC));
  });

  it('table: an absent value is "—", and a cut list says N of M', async () => {
    read().mockResolvedValue(data({
      view: 'table', fields: ['produit', 'prix'], total: 3, shown: 2, readable: 3,
      rows: [{ file: 'a.json', values: { produit: 'bol', prix: 12 } }, { file: 'b.json', values: { produit: 'tasse' } }],
    }));
    render(<DataWidget {...shell} spec={SPEC} />);
    expect(await screen.findByText('bol')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText('2 shown out of 3')).toBeTruthy();
  });

  it('a root with no record of its own names its sub-folders instead of saying "empty"', async () => {
    read().mockResolvedValue(data({ view: 'table', fields: [], rows: [], readable: 0 }, { subfolders: ['1.5.0', '1.6.0'], subfolderCount: 6 } as never));
    const { container } = render(<DataWidget {...shell} spec={SPEC} />);
    await waitFor(() => expect(container.textContent).toContain('1.5.0, 1.6.0'));
    expect(container.textContent).toContain('6 sub-folder');
  });

  it('names the keys its view does not use, under the widget', async () => {
    read().mockResolvedValue(data({ view: 'counter', count: 1, total: 1, shown: 1, readable: 1 }, { ignoredKeys: ['sortBy'] } as never));
    const { container } = render(<DataWidget {...shell} spec={{ ...SPEC, view: 'counter' }} />);
    await waitFor(() => expect(container.textContent).toContain('sortBy'));
    expect(container.textContent).toContain('counter');
  });

  it('the three kinds of nothing are three sentences', async () => {
    read().mockResolvedValueOnce(data({ view: 'table', fields: [], rows: [], readable: 0 }));
    const a = render(<DataWidget {...shell} spec={SPEC} />);
    expect(await screen.findByText(/holds no record yet/)).toBeTruthy();
    a.unmount();

    read().mockResolvedValueOnce(data({ view: 'table', fields: [], rows: [], readable: 0, skipped: [{ file: 'x.json', reason: 'not-json' }] }));
    const b = render(<DataWidget {...shell} spec={SPEC} />);
    expect(await screen.findByText(/No file in this folder could be read/)).toBeTruthy();
    expect(screen.getByText('Files not read: 1').getAttribute('title')).toMatch(/x\.json: not valid JSON/);
    b.unmount();

    read().mockResolvedValueOnce(data({ view: 'table', fields: ['a'], rows: [], readable: 4, total: 0 }));
    render(<DataWidget {...shell} spec={SPEC} />);
    expect(await screen.findByText(/No record matches/)).toBeTruthy();
  });

  it('counter shows the count and what it counts out of', async () => {
    read().mockResolvedValue(data({ view: 'counter', count: 7, total: 7, shown: 7, readable: 9 }));
    render(<DataWidget {...shell} spec={{ ...SPEC, view: 'counter' }} />);
    expect((await screen.findByTestId('data-widget-count')).textContent).toBe('7');
    expect(screen.getByText('out of 9 records')).toBeTruthy();
  });

  it('says a total line left out and a date order lent by the folder, with the file (Tony, 05/10)', async () => {
    read().mockResolvedValue(data({
      view: 'counter', count: 2, total: 2, shown: 2, readable: 2,
      warnings: [
        { file: 'caisse.csv', reason: 'total-row', line: 4 },
        { file: '2026-10-03.csv', reason: 'dates-from-folder', column: 'Date', order: 'dmy', from: '2026-09-27.csv' },
      ],
    } as never));
    const { container } = render(<DataWidget {...shell} spec={{ ...SPEC, view: 'counter' }} />);
    await waitFor(() => expect(container.textContent).toContain('caisse.csv'));
    expect(container.textContent).toMatch(/caisse\.csv[^]*4/);
    expect(container.textContent).toContain('2026-09-27.csv');
  });

  it('counts the files whose real path leaves the folder (M31)', async () => {
    read().mockResolvedValue(data({ view: 'counter', count: 1, total: 1, shown: 1, readable: 1 }, { outside: 2 }));
    const { container } = render(<DataWidget {...shell} spec={{ ...SPEC, view: 'counter' }} />);
    await waitFor(() => expect(container.querySelector('[data-testid="data-widget-count"]')).not.toBeNull());
    expect(container.textContent).toContain('Files leading outside the folder, not read: 2');
  });

  it('bars: the group with no value is labelled, never "0" or blank', async () => {
    read().mockResolvedValue(data({ view: 'bars', field: 'p', total: 3, shown: 3, readable: 3, groups: [{ key: 'bol', count: 2, value: 2 }, { key: null, count: 1, value: 1 }], measure: { op: 'count' }, unit: null, unmeasured: 0 }));
    render(<DataWidget {...shell} spec={{ ...SPEC, view: 'bars', groupBy: 'p' }} />);
    expect(await screen.findByText('(no value)')).toBeTruthy();
    expect(screen.getByText('bol')).toBeTruthy();
  });

  it('a known error shows its sentence AND its raw code; an unknown one its raw code alone', async () => {
    read().mockResolvedValueOnce({ success: false, error: 'SOURCE_NOT_DECLARED: "C:\\V" is not a watched folder.' });
    const a = render(<DataWidget {...shell} spec={SPEC} />);
    expect(await screen.findByText(/not one of your watched folders/)).toBeTruthy();
    expect(screen.getByText(/^SOURCE_NOT_DECLARED:/)).toBeTruthy();
    a.unmount();

    read().mockResolvedValueOnce({ success: false, error: 'UNKNOWN_KEY: "colour" is not a key of the spec' });
    render(<DataWidget {...shell} spec={SPEC} />);
    expect(await screen.findByText(/^UNKNOWN_KEY:/)).toBeTruthy();
    // Title, raw code, retry: nothing else. A sentence invented for an unknown code is worse than none.
    expect(screen.getByRole('alert').textContent).toBe('This widget cannot be read' + 'UNKNOWN_KEY: "colour" is not a key of the spec' + 'Try again');
  });

  it('retry reads again', async () => {
    read().mockResolvedValueOnce({ success: false, error: 'WATCH_NOT_READY: starting' });
    read().mockResolvedValueOnce(data({ view: 'counter', count: 1, total: 1, shown: 1, readable: 1 }));
    render(<DataWidget {...shell} spec={SPEC} />);
    fireEvent.click(await screen.findByText('Try again'));
    expect((await screen.findByTestId('data-widget-count')).textContent).toBe('1');
    expect(read()).toHaveBeenCalledTimes(2);
  });

  it('a bridge that never answers ends on its own deadline', async () => {
    vi.useFakeTimers();
    try {
      read().mockReturnValue(new Promise(() => undefined));
      render(<DataWidget {...shell} spec={SPEC} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(20_001); });
      expect(screen.getByText(/^BRIDGE_TIMEOUT/)).toBeTruthy();
      expect(screen.getByText('The app did not answer in time.')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('kpi: the value, the same span before, and the change in % — none when there is nothing to compare', async () => {
    read().mockResolvedValueOnce(data({
      view: 'kpi', value: 1250.5, rows: 12, undated: 0, total: 12, shown: 12, readable: 12, measure: { op: 'sum', field: 'total' }, unit: '€', unmeasured: 0,
      compare: { period: 'month', current: { from: '2026-09-01', to: '2026-09-27' }, previous: { from: '2026-08-01', to: '2026-08-27', value: 1000, rows: 9 } },
    }));
    const a = render(<DataWidget {...shell} spec={SPEC} />);
    expect((await screen.findByTestId('data-widget-kpi')).textContent).toMatch(/1,250.5 €/);
    expect(screen.getByTestId('data-widget-delta').textContent).toMatch(/▲ 25 %/);
    expect(screen.getByText('Sum · total')).toBeTruthy();
    a.unmount();

    read().mockResolvedValueOnce(data({
      view: 'kpi', value: 80, rows: 2, undated: 1, total: 3, shown: 3, readable: 3, measure: { op: 'sum', field: 'total' }, unit: null, unmeasured: 2,
      compare: { period: 'month', current: { from: '2026-09-01', to: '2026-09-27' }, previous: { from: '2026-08-01', to: '2026-08-27', value: null, rows: 0 } },
    }));
    render(<DataWidget {...shell} spec={SPEC} />);
    await screen.findByTestId('data-widget-kpi');
    expect(screen.queryByTestId('data-widget-delta')).toBeNull();
    expect(screen.getByText(/nothing recorded from/)).toBeTruthy();
    expect(screen.getByText('Values that are not numbers, left out: 2')).toBeTruthy();
    expect(screen.getByText('Lines without a readable date: 1')).toBeTruthy();
  });

  it('kpi: a period before that sums to exactly 0 draws no percentage (never ∞ %)', async () => {
    read().mockResolvedValueOnce(data({
      view: 'kpi', value: 40, rows: 2, undated: 0, total: 3, shown: 3, readable: 3, measure: { op: 'sum', field: 'total' }, unit: null, unmeasured: 0,
      compare: { period: 'month', current: { from: '2026-09-01', to: '2026-09-27' }, previous: { from: '2026-08-01', to: '2026-08-27', value: 0, rows: 1 } },
    }));
    render(<DataWidget {...shell} spec={SPEC} />);
    await screen.findByTestId('data-widget-kpi');
    expect(screen.queryByTestId('data-widget-delta')).toBeNull();
    expect(screen.getByText(/vs 0 from/)).toBeTruthy();
  });

  it('timeseries: the current bucket is marked partial, an empty bucket draws no bar, the table opens', async () => {
    read().mockResolvedValueOnce(data({
      view: 'timeseries', bucket: 'month', undated: 0, outOfRange: 3, total: 5, shown: 5, readable: 5, measure: { op: 'count' }, unit: null, unmeasured: 0,
      buckets: [{ start: '2026-07-01', value: 2, rows: 2, partial: false }, { start: '2026-08-01', value: null, rows: 0, partial: false }, { start: '2026-09-01', value: 3, rows: 3, partial: true }],
    }));
    const { container } = render(<DataWidget {...shell} spec={SPEC} />);
    await screen.findByText('Show the table');
    expect(container.querySelectorAll('[data-partial="true"]')).toHaveLength(1);
    expect(screen.getByText('Outside the period shown: 3')).toBeTruthy();
    fireEvent.click(screen.getByText('Show the table'));
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('a CSV warning is said under the widget', async () => {
    read().mockResolvedValueOnce(data({ view: 'counter', count: 1, total: 1, shown: 1, readable: 1, warnings: [{ file: 'v.csv', reason: 'ambiguous-numbers', column: 'Total', count: 2 }] }));
    render(<DataWidget {...shell} spec={SPEC} />);
    expect(await screen.findByText('Numbers in "Total" (v.csv) could be read two ways: 2 left out')).toBeTruthy();
  });

  it('the quiet re-read keeps the numbers on screen and SAYS when it fails', async () => {
    vi.useFakeTimers();
    try {
      read().mockResolvedValueOnce(data({ view: 'counter', count: 4, total: 4, shown: 4, readable: 4 }));
      read().mockResolvedValueOnce({ success: false, error: 'FOLDER_MISSING: x' });
      render(<DataWidget {...shell} spec={SPEC} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(screen.getByTestId('data-widget-count').textContent).toBe('4');
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(read()).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('data-widget-count').textContent).toBe('4');
      expect(screen.getByText('Last re-read failed: FOLDER_MISSING: x')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('an error screen shows the NEWEST cause after a quiet re-read fails differently', async () => {
    vi.useFakeTimers();
    try {
      read().mockResolvedValueOnce({ success: false, error: 'WATCH_NOT_READY: starting' });
      read().mockResolvedValueOnce({ success: false, error: 'FOLDER_MISSING: x' });
      const { container } = render(<DataWidget {...shell} spec={SPEC} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(container.textContent).toContain('WATCH_NOT_READY');
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(read()).toHaveBeenCalledTimes(2);
      expect(container.textContent).toContain('FOLDER_MISSING');
    } finally {
      vi.useRealTimers();
    }
  });
});
