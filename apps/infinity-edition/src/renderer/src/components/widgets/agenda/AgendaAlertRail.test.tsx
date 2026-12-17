// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaAlertRail.test.tsx — the alert an appointment's reminder puts on the
 * screen (sweep A1): the real count, the countdown, and the two answers.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import AgendaAlertRail from './AgendaAlertRail';
import { OPEN_AGENDA_EVENT } from '../../../lib/plannerDeepLink';
import type { RingingEvent } from './useAgendaAlarms';
import { defaultAlarm, type AgendaEvent } from './agendaShared';

const MIN = 60_000;
const NOW = new Date(2026, 7, 31, 9, 0, 0, 0).getTime();

function ringing(n: number, startIn = 10 * MIN): RingingEvent[] {
  return Array.from({ length: n }, (_, i) => {
    const event: AgendaEvent = {
      id: `e${i}`, title: `Appointment ${i}`, startAt: NOW + startIn, createdAt: NOW, updatedAt: NOW,
      alarm: defaultAlarm(15), ...(i === 0 ? { location: 'Room 4' } : {}),
    };
    return { event, key: `e${i}:2026-08-31`, start: NOW + startIn, since: NOW };
  });
}

beforeEach(() => {
  cleanup();
  localStorage.setItem('mnemo_lang', 'en');
});

describe('AgendaAlertRail', () => {
  it('renders nothing when nothing rings', () => {
    const { container } = render(<AgendaAlertRail ringing={[]} now={NOW} onSnooze={vi.fn()} onDismiss={vi.fn()} onComplete={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the appointment, where it is, and how long until it starts', () => {
    render(<AgendaAlertRail ringing={ringing(1)} now={NOW} onSnooze={vi.fn()} onDismiss={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.getByText('Appointment 0')).toBeTruthy();
    expect(screen.getByText('Room 4')).toBeTruthy();
    const header = screen.getByTestId('agenda-alert-card').textContent ?? '';
    expect(header).toContain('Appointment');
    expect(header).toContain('in 10m 00s');
  });

  it('says "now" once the appointment has started', () => {
    render(<AgendaAlertRail ringing={ringing(1, -2 * MIN)} now={NOW} onSnooze={vi.fn()} onDismiss={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.getByTestId('agenda-alert-card').textContent).toContain('now');
  });

  // 🪤 The count is the REAL count: three cards, the rest in words — never a
  // list quietly cut under a correct total.
  it('shows three cards and counts the rest', () => {
    render(<AgendaAlertRail ringing={ringing(5)} now={NOW} onSnooze={vi.fn()} onDismiss={vi.fn()} onComplete={vi.fn()} />);
    expect(screen.getAllByTestId('agenda-alert-card')).toHaveLength(3);
    expect(screen.getByTestId('agenda-alert-more').textContent).toBe('and 2 more');
  });

  it('snooze and dismiss carry the event AND the occurrence they answer', () => {
    const onSnooze = vi.fn();
    const onDismiss = vi.fn();
    const onComplete = vi.fn();
    render(<AgendaAlertRail ringing={ringing(1)} now={NOW} onSnooze={onSnooze} onDismiss={onDismiss} onComplete={onComplete} />);
    fireEvent.click(screen.getByRole('button', { name: '+15m' }));
    expect(onSnooze).toHaveBeenCalledWith('e0', 'e0:2026-08-31', 15);
    fireEvent.click(screen.getByRole('button', { name: 'GOT IT' }));
    expect(onDismiss).toHaveBeenCalledWith('e0', 'e0:2026-08-31');
    expect(onComplete).not.toHaveBeenCalled();
  });

  // "Done" is its own answer: it must not go out as a plain dismissal, which
  // would silence the ring and leave no mark.
  it('"done" carries the event and the occurrence, and is not a dismissal', () => {
    const onDismiss = vi.fn();
    const onComplete = vi.fn();
    render(<AgendaAlertRail ringing={ringing(1)} now={NOW} onSnooze={vi.fn()} onDismiss={onDismiss} onComplete={onComplete} />);
    fireEvent.click(screen.getByTestId('agenda-alert-done'));
    expect(onComplete).toHaveBeenCalledWith('e0', 'e0:2026-08-31');
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('has no close button — "got it" and "done" are the only ways out', () => {
    render(<AgendaAlertRail ringing={ringing(1)} now={NOW} onSnooze={vi.fn()} onDismiss={vi.fn()} onComplete={vi.fn()} />);
    const names = screen.getAllByRole('button').map(b => b.textContent);
    expect(names).toEqual(['+5m', '+15m', '+1h▾', 'GOT IT', 'DONE']);
  });

  // The wheel chip: a notch up lengthens it, a click snoozes by what it SHOWS.
  it('the wheel sets the snooze length, the click opens the picker on it, confirm applies it', () => {
    const onSnooze = vi.fn();
    render(<AgendaAlertRail ringing={ringing(1)} now={NOW} onSnooze={onSnooze} onDismiss={vi.fn()} onComplete={vi.fn()} />);
    const wheel = screen.getByTestId('snooze-wheel');
    fireEvent.wheel(wheel, { deltaY: -100 });
    fireEvent.wheel(wheel, { deltaY: -100 });
    expect(wheel.getAttribute('aria-label')).toBe('+1h30');
    fireEvent.keyDown(wheel, { key: 'ArrowDown' });
    expect(wheel.getAttribute('aria-label')).toBe('+1h15');
    fireEvent.click(wheel);
    expect(onSnooze).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('snooze-pick-confirm'));
    expect(onSnooze).toHaveBeenCalledWith('e0', 'e0:2026-08-31', 75);
  });
});

// A card dragged towards the Agenda: the rail only knows what lies under the
// pointer (alertDrag), so the page is stood in for by `elementsFromPoint`.
describe('AgendaAlertRail — dragging a card onto a day', () => {
  const realFromPoint = document.elementsFromPoint;
  let under: Element[] = [];

  function slotColumn(date: string): HTMLElement {
    const el = document.createElement('div');
    el.setAttribute('data-agenda-drop', 'slot');
    el.setAttribute('data-date', date);
    // 1 px a minute, the column starting at y = 100.
    el.getBoundingClientRect = () => ({ top: 100, height: 1440, left: 0, width: 100, right: 100, bottom: 1540, x: 0, y: 100, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(el);
    return el;
  }

  function rail(onReschedule: ReturnType<typeof vi.fn>) {
    return render(
      <AgendaAlertRail ringing={ringing(1)} now={NOW} onSnooze={vi.fn()} onDismiss={vi.fn()} onComplete={vi.fn()} onReschedule={onReschedule} />,
    );
  }

  beforeEach(() => {
    under = [];
    document.elementsFromPoint = () => under;
  });
  afterEach(() => {
    document.elementsFromPoint = realFromPoint;
    document.body.querySelectorAll('[data-agenda-drop]').forEach(el => el.remove());
  });

  // The ghost is lazy (a gesture surface, kept out of the boot graph), so it is
  // awaited; a "no ghost" check alone could pass on a chunk not yet loaded, and
  // the open-Agenda event is what proves no drag started.
  it('opens the Agenda on its week, and a release over a slot puts the appointment off to it', async () => {
    const onReschedule = vi.fn();
    const opened = vi.fn();
    window.addEventListener(OPEN_AGENDA_EVENT, opened);
    rail(onReschedule);
    under = [slotColumn('2026-09-02')];

    fireEvent.pointerDown(screen.getByTestId('agenda-alert-card'), { clientX: 10, clientY: 10, button: 0 });
    expect(opened).not.toHaveBeenCalled();
    fireEvent.pointerMove(window, { clientX: 40, clientY: 100 + 10 * 60 });
    expect(opened).toHaveBeenCalledTimes(1);
    expect((opened.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({ view: 'week' });
    expect((await screen.findByTestId('alert-drag-ghost')).getAttribute('data-over')).toBe('true');

    fireEvent.pointerUp(window, { clientX: 40, clientY: 100 + 10 * 60 });
    expect(onReschedule).toHaveBeenCalledWith('e0', NOW + 10 * MIN, new Date(2026, 8, 2, 10, 0, 0, 0).getTime());
    expect(screen.queryByTestId('alert-drag-ghost')).toBeNull();
    window.removeEventListener(OPEN_AGENDA_EVENT, opened);
  });

  it('a release anywhere else writes nothing', async () => {
    const onReschedule = vi.fn();
    rail(onReschedule);
    fireEvent.pointerDown(screen.getByTestId('agenda-alert-card'), { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    expect((await screen.findByTestId('alert-drag-ghost')).getAttribute('data-over')).toBe('false');
    fireEvent.pointerUp(window, { clientX: 300, clientY: 300 });
    expect(onReschedule).not.toHaveBeenCalled();
  });

  it('a press on one of the card\'s buttons is a click, never a drag', () => {
    const onReschedule = vi.fn();
    const opened = vi.fn();
    window.addEventListener(OPEN_AGENDA_EVENT, opened);
    rail(onReschedule);
    under = [slotColumn('2026-09-02')];
    fireEvent.pointerDown(screen.getByRole('button', { name: 'GOT IT' }), { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerMove(window, { clientX: 40, clientY: 700 });
    expect(opened).not.toHaveBeenCalled();
    fireEvent.pointerUp(window, { clientX: 40, clientY: 700 });
    expect(screen.queryByTestId('alert-drag-ghost')).toBeNull();
    expect(onReschedule).not.toHaveBeenCalled();
    window.removeEventListener(OPEN_AGENDA_EVENT, opened);
  });

  it('a press that does not travel is not a drag', () => {
    const onReschedule = vi.fn();
    rail(onReschedule);
    under = [slotColumn('2026-09-02')];
    fireEvent.pointerDown(screen.getByTestId('agenda-alert-card'), { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerUp(window, { clientX: 11, clientY: 11 });
    expect(onReschedule).not.toHaveBeenCalled();
  });
});
