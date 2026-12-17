// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaWidget.clock.test.tsx — two things the widget has to keep noticing
 * after it is mounted, and used to notice only once.
 *
 *  1. Its own HEIGHT. The expanded month grid is decided by a ResizeObserver
 *     on the near view's root div — which is unmounted while the far view
 *     shows. Observed once from a `[]`-keyed effect on a ref, the observer was
 *     bound to whatever the first render held: nothing when the widget opened
 *     far, a dead div after one far/near round-trip. `expanded` never moved.
 *     The observer itself is tested in useExpandedHeight.test.ts; what is
 *     tested HERE is the seam — that the widget hands the hook the element
 *     that is actually mounted, every time it changes.
 *
 *  2. The TIME. "Upcoming" was computed from a `Date.now()` captured inside a
 *     memo keyed on the file, so an appointment that had started stayed listed
 *     under TODAY until something in the file changed.
 *
 * ⚠️ Dates are derived from the clock, never written out (the sibling file
 * explains why a test that expires is worse than none).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));

const farState = vi.hoisted(() => ({ value: false }));
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => farState.value }));

/** What the widget asked the height hook to watch, render after render. */
const heightHook = vi.hoisted(() => ({ seen: [] as Array<HTMLElement | null>, expanded: false }));
vi.mock('./agenda/useExpandedHeight', () => ({
  useExpandedHeight: (el: HTMLElement | null) => {
    if (heightHook.seen[heightHook.seen.length - 1] !== el) heightHook.seen.push(el);
    return heightHook.expanded;
  },
}));

import AgendaWidget from './AgendaWidget';
import { resetAgendaStore } from './agenda/agendaStore';
import { resetTodoStore } from './todo/todoStore';
import { emptyAgendaData, type AgendaEvent } from './agenda/agendaShared';
import { emptyTodoData } from './todo/todoShared';

const shell = {
  id: 'agenda', x: 0, y: 0, width: 360, height: 480, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof AgendaWidget>;

function fileOnDisk(events: AgendaEvent[]): void {
  const agenda = emptyAgendaData();
  agenda.events = events;
  const todo = emptyTodoData();
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (path: unknown) => {
    const p = String(path);
    if (p.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify(agenda) };
    if (p.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(todo) };
    return { success: false, error: 'File does not exist' };
  });
  vi.mocked(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true } as never);
}

/** A day of THIS month, so the grid draws it whatever month this runs in. */
function thisMonthAt(dayOffset: number): number {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), 1 + dayOffset, 14, 0, 0, 0).getTime();
}

beforeEach(() => {
  resetAgendaStore();
  resetTodoStore();
  vi.clearAllMocks();
  heightHook.seen.length = 0;
  heightHook.expanded = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AgendaWidget — the height hook is handed the view that is actually mounted', () => {
  it('opened far, then brought near: the near root div reaches the hook', async () => {
    fileOnDisk([{ id: 'ev1', title: 'Dentist', startAt: thisMonthAt(9) }]);
    farState.value = true;
    const { rerender } = render(<AgendaWidget {...shell} />);
    expect(screen.queryByTestId('agenda-month-cells')).toBeNull();
    // Far: there is no near view to measure.
    expect(heightHook.seen).toEqual([null]);

    farState.value = false;
    rerender(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('agenda-month-cells')).toBeTruthy());
    const el = heightHook.seen[heightHook.seen.length - 1];
    expect(el).toBeInstanceOf(HTMLElement);
    expect(el?.isConnected).toBe(true);
    expect(el?.contains(screen.getByTestId('agenda-month-cells'))).toBe(true);
  });

  it('after one far/near round-trip the NEW near root is the one handed over', async () => {
    fileOnDisk([{ id: 'ev1', title: 'Dentist', startAt: thisMonthAt(9) }]);
    farState.value = false;
    const { rerender } = render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('agenda-month-cells')).toBeTruthy());
    const first = heightHook.seen[heightHook.seen.length - 1];
    expect(first?.isConnected).toBe(true);

    farState.value = true;
    rerender(<AgendaWidget {...shell} />);
    expect(screen.queryByTestId('agenda-month-cells')).toBeNull();
    // The unmounted div is withdrawn, not left for the hook to keep watching.
    expect(heightHook.seen[heightHook.seen.length - 1]).toBeNull();
    expect(first?.isConnected).toBe(false);

    farState.value = false;
    rerender(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getByTestId('agenda-month-cells')).toBeTruthy());
    const second = heightHook.seen[heightHook.seen.length - 1];
    expect(second).toBeInstanceOf(HTMLElement);
    expect(second).not.toBe(first);
    expect(second?.isConnected).toBe(true);
  });

  it('what the hook answers is what the grid draws (expanded = chips in the cells)', async () => {
    fileOnDisk([{ id: 'ev1', title: 'Dentist', startAt: thisMonthAt(9) }]);
    farState.value = false;
    heightHook.expanded = true;
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getAllByTestId('agenda-month-entry').length).toBeGreaterThan(0));
  });
});

describe('AgendaWidget — "upcoming" follows the clock, not the last edit', () => {
  it('an appointment that has started leaves the upcoming list within a minute, with no edit', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const start = Date.now() + 20_000;
    fileOnDisk([{ id: 'ev1', title: 'Soon', startAt: start }]);
    farState.value = false;
    render(<AgendaWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Soon')).toBeTruthy());

    // Sixty-one seconds later the appointment is forty seconds in the past.
    // The file has not changed; only the clock has.
    act(() => { vi.advanceTimersByTime(61_000); });
    await waitFor(() => expect(screen.queryByText('Soon')).toBeNull());
  });
});
