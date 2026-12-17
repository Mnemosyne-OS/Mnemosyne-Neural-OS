// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaFar.test.tsx — the distance view says two things, asked for verbatim:
 * what day it is, and how long until the next thing on the calendar.
 *
 * The date needs no store (a fresh `now` is enough); the countdown does, and
 * `ready: false` must never be confused with "nothing scheduled" — the same
 * discipline TodoFar keeps for `open: null`. The countdown string itself is
 * the caller's job (formatDelay + its unit labels, computed in AgendaWidget,
 * the same split as TodoFar's `nextIn`) — this component only draws it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AgendaFar from './AgendaFar';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

// Wednesday 3 September 2026, 10:00 local.
const NOW = new Date(2026, 8, 3, 10, 0, 0).getTime();

const base = {
  now: NOW,
  lang: 'en',
  ready: true,
  next: null as null | { id: string; title: string; at: number; color?: string; allDay?: boolean },
  inLabel: null as string | null,
  t,
};

describe('AgendaFar', () => {
  it("shows today's day of month, needing no store at all", () => {
    render(<AgendaFar {...base} ready={false} next={null} />);
    expect(screen.getByTestId('agenda-far-day').textContent).toBe('3');
  });

  it('waits rather than claiming an empty calendar while the file is unread', () => {
    render(<AgendaFar {...base} ready={false} />);
    expect(screen.queryByTestId('agenda-far-empty')).toBeNull();
    expect(screen.queryByTestId('agenda-far-next-title')).toBeNull();
    expect(screen.getByTestId('agenda-far').textContent).toContain('agenda.loading');
  });

  it('says nothing scheduled once it has actually checked', () => {
    render(<AgendaFar {...base} ready next={null} />);
    expect(screen.getByTestId('agenda-far-empty').textContent).toBe('agenda.far.empty');
  });

  it('names the next appointment and shows the countdown it was given', () => {
    const next = { id: 'e1', title: 'Dentiste', at: NOW + 8_100_000 };
    render(<AgendaFar {...base} next={next} inLabel="2h 15m" />);
    expect(screen.getByTestId('agenda-far-next-title').textContent).toBe('Dentiste');
    expect(screen.getByTestId('agenda-far-next-in').textContent).toContain('2h 15m');
  });

  it('flags an all-day event', () => {
    const next = { id: 'e1', title: 'Trip', at: NOW + 3_600_000, allDay: true };
    render(<AgendaFar {...base} next={next} inLabel="1h" />);
    expect(screen.getByTestId('agenda-far').textContent).toContain('agenda.allDay');
  });

  it('says when the appointment is, in the words of that language', () => {
    // Friday 16 October 2026, 09:00 — a different day, so a dated line.
    const at = new Date(2026, 9, 16, 9, 0, 0).getTime();
    render(<AgendaFar {...base} lang="fr" next={{ id: 'e1', title: 'Marque', at }} inLabel="43j 23h" />);
    const when = screen.getByTestId('agenda-far-next-when').textContent ?? '';
    expect(when).toMatch(/16/);
    expect(when).toMatch(/oct/i);
    expect(when).toMatch(/09:00/);
  });

  it('says "today" and "tomorrow" through Intl rather than a key of its own', () => {
    const later = NOW + 4 * 3_600_000;
    const { unmount } = render(<AgendaFar {...base} lang="en" next={{ id: 'e1', title: 'A', at: later }} inLabel="4h" />);
    expect(screen.getByTestId('agenda-far-next-when').textContent).toMatch(/^today · /);
    unmount();
    const tomorrow = new Date(2026, 8, 4, 9, 0, 0).getTime();
    render(<AgendaFar {...base} lang="en" next={{ id: 'e1', title: 'A', at: tomorrow }} inLabel="23h" />);
    expect(screen.getByTestId('agenda-far-next-when').textContent).toMatch(/^tomorrow · /);
  });

  it('leaves the time off an all-day appointment', () => {
    const at = new Date(2026, 9, 16, 0, 0, 0).getTime();
    render(<AgendaFar {...base} next={{ id: 'e1', title: 'Trip', at, allDay: true }} inLabel="43j" />);
    const when = screen.getByTestId('agenda-far-next-when').textContent ?? '';
    expect(when).not.toMatch(/\d\d:\d\d/);
  });

  it('never folds the countdown: it is one line, and a long label is drawn smaller', () => {
    // The stub `t` above echoes its params as JSON, which is itself a long
    // label — this test needs the real shape, "in <time>", to tell short from long.
    const tIn = (key: string, params?: Record<string, string | number>) =>
      key === 'agenda.far.in' ? `in ${params?.time}` : t(key, params);
    const next = { id: 'e1', title: 'A', at: NOW + 3_600_000 };
    const { unmount } = render(<AgendaFar {...base} t={tIn} next={next} inLabel="1h" />);
    const short = screen.getByTestId('agenda-far-next-in');
    expect(short.style.whiteSpace).toBe('nowrap');
    const shortPx = parseFloat(short.style.fontSize);
    unmount();
    render(<AgendaFar {...base} t={tIn} next={next} inLabel="1234j 23h 59m 59s" />);
    const long = screen.getByTestId('agenda-far-next-in');
    expect(long.style.whiteSpace).toBe('nowrap');
    expect(parseFloat(long.style.fontSize)).toBeLessThan(shortPx);
  });

  it("draws the day larger than a caption, before and after the box is measured", () => {
    render(<AgendaFar {...base} />);
    const day = screen.getByTestId('agenda-far-day');
    const weekday = screen.getByTestId('agenda-far-weekday');
    // jsdom never measures, so this is the fallback unit — and it must still
    // produce a legible size, never the zero an unmeasured box would give.
    const dayPx = parseFloat(day.style.fontSize);
    const weekdayPx = parseFloat(weekday.style.fontSize);
    expect(dayPx).toBeGreaterThan(40);
    expect(dayPx).toBeGreaterThan(weekdayPx * 2);
  });
});

describe('AgendaFar — the 24-hour dial', () => {
  const at = (h: number, m = 0) => new Date(2026, 8, 3, h, m).getTime();
  const events = [
    { id: 'a', title: 'Dentiste', startAt: at(9), endAt: at(10) },
    { id: 'b', title: 'Appel', startAt: at(16), endAt: at(17), color: '#ff9f43' },
  ];
  const arcsOf = () => [...screen.getByTestId('agenda-far-dial').querySelectorAll<SVGPathElement>('[data-arc]')];

  it("draws today's appointments as arcs, and marks the one the card names", () => {
    render(<AgendaFar {...base} events={events} next={{ id: 'b', title: 'Appel', at: at(16), color: '#ff9f43' }} inLabel="6h" />);
    expect(arcsOf().map(a => a.getAttribute('data-arc'))).toEqual(['a', 'b']);
    expect(arcsOf().filter(a => a.getAttribute('data-next') === 'true').map(a => a.getAttribute('data-arc'))).toEqual(['b']);
  });

  it('draws no arc from a file it has not read', () => {
    render(<AgendaFar {...base} ready={false} events={events} />);
    expect(arcsOf()).toHaveLength(0);
  });

  it('dims an appointment that is already over (NOW is 10:00, the dentist ended at 10:00)', () => {
    render(<AgendaFar {...base} events={events} />);
    const [dentist, call] = arcsOf();
    expect(dentist?.style.opacity).toBe('0.38');
    expect(call?.style.opacity).toBe('1');
  });
});

describe('AgendaFar — the card', () => {
  const tIn = (key: string, params?: Record<string, string | number>) =>
    key === 'agenda.far.in' ? `in ${params?.time}` : t(key, params);

  it('draws the time large and the words of the sentence around it small', () => {
    render(<AgendaFar {...base} t={tIn} next={{ id: 'e1', title: 'A', at: NOW + 3_600_000 }} inLabel="1h" />);
    const line = screen.getByTestId('agenda-far-next-in');
    expect(line.textContent).toBe('in 1h');
    const small = line.querySelector('span');
    expect(small?.textContent).toBe('in ');
    expect(small?.style.fontSize).toBe('0.42em');
  });

  it('names the card for a screen reader, with the caption it no longer draws', () => {
    render(<AgendaFar {...base} />);
    expect(screen.getByRole('group', { name: 'agenda.far.next' })).toBeTruthy();
  });
});

describe('AgendaFar — the two targets', () => {
  it('offers the add button and the day as a button once the file is read, and calls back', () => {
    const onAdd = vi.fn();
    const onOpenDay = vi.fn();
    render(<AgendaFar {...base} ready onAdd={onAdd} onOpenDay={onOpenDay} />);
    fireEvent.click(screen.getByTestId('agenda-far-add'));
    expect(onAdd).toHaveBeenCalledTimes(1);
    const day = screen.getByTestId('agenda-far-day');
    expect(day.tagName).toBe('BUTTON');
    fireEvent.click(day);
    expect(onOpenDay).toHaveBeenCalledTimes(1);
  });

  it('draws neither while the file is unread — a dead control and a live one look the same from afar', () => {
    render(<AgendaFar {...base} ready={false} onAdd={() => {}} onOpenDay={() => {}} />);
    expect(screen.queryByTestId('agenda-far-add')).toBeNull();
    expect(screen.getByTestId('agenda-far-day').tagName).toBe('SPAN');
  });

  it('draws neither when nobody is listening', () => {
    render(<AgendaFar {...base} ready />);
    expect(screen.queryByTestId('agenda-far-add')).toBeNull();
    expect(screen.getByTestId('agenda-far-day').tagName).toBe('SPAN');
  });
});
