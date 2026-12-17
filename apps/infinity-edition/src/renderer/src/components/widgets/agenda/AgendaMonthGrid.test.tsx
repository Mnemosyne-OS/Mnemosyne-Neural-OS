// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaMonthGrid.test.tsx — a drag that never moves is a click; a drag
 * across cells is a range, sorted regardless of drag direction. Expanded
 * mode shows entries inline.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import AgendaMonthGrid from './AgendaMonthGrid';
import { expandedType, visibleEntries } from './agendaMonthModel';
import { setLang } from '../../../i18n/useI18n';

function mount(over: Partial<React.ComponentProps<typeof AgendaMonthGrid>> = {}) {
  const onSelectDay = vi.fn();
  const onSelectRange = vi.fn();
  render(
    <AgendaMonthGrid
      year={2026} month0={8} todayKey="2026-09-19"
      markedDays={new Set()} selectedDay={null}
      onSelectDay={onSelectDay} onSelectRange={onSelectRange}
      onPrevMonth={vi.fn()} onNextMonth={vi.fn()} onToday={vi.fn()}
      lang="en"
      {...over}
    />,
  );
  return { onSelectDay, onSelectRange };
}

function cellByDate(dateKey: string): HTMLElement {
  const el = document.querySelector(`[data-testid="agenda-month-cell"][data-date="${dateKey}"]`);
  if (!el) throw new Error(`cell ${dateKey} not found`);
  return el as HTMLElement;
}

describe('AgendaMonthGrid — click vs drag', () => {
  it('a pointer down+up on the SAME cell calls onSelectDay, not onSelectRange', () => {
    const { onSelectDay, onSelectRange } = mount();
    const c = cellByDate('2026-09-10');
    fireEvent.pointerDown(c);
    fireEvent.pointerUp(window);
    expect(onSelectDay).toHaveBeenCalledWith('2026-09-10');
    expect(onSelectRange).not.toHaveBeenCalled();
  });

  it('a drag across cells calls onSelectRange with the sorted bounds', () => {
    const { onSelectDay, onSelectRange } = mount();
    fireEvent.pointerDown(cellByDate('2026-09-10'));
    fireEvent.pointerEnter(cellByDate('2026-09-12'));
    fireEvent.pointerUp(window);
    expect(onSelectRange).toHaveBeenCalledWith('2026-09-10', '2026-09-12');
    expect(onSelectDay).not.toHaveBeenCalled();
  });

  it('dragging backwards still reports start before end', () => {
    const { onSelectRange } = mount();
    fireEvent.pointerDown(cellByDate('2026-09-15'));
    fireEvent.pointerEnter(cellByDate('2026-09-12'));
    fireEvent.pointerUp(window);
    expect(onSelectRange).toHaveBeenCalledWith('2026-09-12', '2026-09-15');
  });

  it('pointerEnter without an active drag does nothing', () => {
    const { onSelectDay, onSelectRange } = mount();
    fireEvent.pointerEnter(cellByDate('2026-09-12'));
    fireEvent.pointerUp(window);
    expect(onSelectDay).not.toHaveBeenCalled();
    expect(onSelectRange).not.toHaveBeenCalled();
  });
});

describe('AgendaMonthGrid — the month arrows', () => {
  // Their only accessible name is their aria-label: they hold an icon and no
  // text. Both were hard-coded English, so a screen reader in any of the
  // other six languages read the calendar's own navigation in English
  // (CLAUDE.md rule 2).
  it('are named through t(), not in hard-coded English', () => {
    mount();
    const buttons = Array.from(document.querySelectorAll('button[aria-label]'));
    const labels = buttons.map(b => b.getAttribute('aria-label'));
    expect(labels).toContain('Previous month');
    expect(labels).toContain('Next month');
    // The proof that it is a lookup and not a literal that happens to match:
    // switch language and the same two buttons answer in it.
    setLang('fr');
    document.body.innerHTML = '';
    mount();
    const fr = Array.from(document.querySelectorAll('button[aria-label]'))
      .map(b => b.getAttribute('aria-label'));
    expect(fr).toContain('Mois précédent');
    expect(fr).toContain('Mois suivant');
    setLang('en');
  });
});

describe('AgendaMonthGrid — expanded mode', () => {
  it('renders entries inline, capped, with an overflow count', () => {
    const entries = [
      { key: 'e1', title: 'Standup', onClick: vi.fn() },
      { key: 'e2', title: 'Review', onClick: vi.fn() },
      { key: 'e3', title: 'Lunch', onClick: vi.fn() },
      { key: 'e4', title: 'Retro', onClick: vi.fn() },
    ];
    mount({ expanded: true, entriesByDay: new Map([['2026-09-10', entries]]) });
    const chips = document.querySelectorAll('[data-date="2026-09-10"] [data-testid="agenda-month-entry"]');
    expect(chips).toHaveLength(3);
    expect(document.querySelector('[data-date="2026-09-10"]')!.textContent).toContain('+1');
  });

  it('marks the entry that was done, and only that one', () => {
    const entries = [
      { key: 'e1', title: 'Standup', done: true, onClick: vi.fn() },
      { key: 'e2', title: 'Review', onClick: vi.fn() },
    ];
    mount({ expanded: true, entriesByDay: new Map([['2026-09-10', entries]]) });
    const chips = document.querySelectorAll('[data-testid="agenda-month-entry"]');
    expect(Array.from(chips).map(c => c.getAttribute('data-done'))).toEqual(['true', null]);
  });

  it('a chip click calls its own handler and never the day selection', () => {
    const entryClick = vi.fn();
    const { onSelectDay } = mount({
      expanded: true,
      entriesByDay: new Map([['2026-09-10', [{ key: 'e1', title: 'Standup', onClick: entryClick }]]]),
    });
    const chip = document.querySelector('[data-testid="agenda-month-entry"]')!;
    fireEvent.click(chip);
    expect(entryClick).toHaveBeenCalledTimes(1);
    // With the chip's own screen rect, so a card can sit beside it.
    expect(entryClick.mock.calls[0]?.[0]).toHaveProperty('left');
    expect(entryClick.mock.calls[0]?.[0]).toHaveProperty('bottom');
    expect(onSelectDay).not.toHaveBeenCalled();
  });
});

describe('AgendaMonthGrid — expanded mode reads at the size of its cells', () => {
  it('draws chips at least 10 px, in the app face, with the time in its own element', () => {
    mount({
      expanded: true,
      entriesByDay: new Map([['2026-09-10', [{ key: 'e1', title: 'Standup', time: '09:00', onClick: vi.fn() }]]]),
    });
    const chip = document.querySelector('[data-testid="agenda-month-entry"]') as HTMLElement;
    expect(parseFloat(chip.style.fontSize)).toBeGreaterThanOrEqual(10);
    expect(chip.style.fontFamily).not.toContain('mono');
    expect(chip.querySelector('[data-testid="agenda-month-entry-time"]')?.textContent).toBe('09:00');
    expect(chip.textContent).toContain('Standup');
  });

  it('marks today with its disc and no other day', () => {
    mount({ expanded: true });
    const today = document.querySelectorAll('[data-testid="agenda-month-daynum"][data-today="true"]');
    expect(today).toHaveLength(1);
    expect(today[0]?.textContent).toBe('19');
  });

  it('scales the type with the cell, clamped at both ends', () => {
    expect(expandedType(48).chip).toBe(10);
    expect(expandedType(120).chip).toBe(10);
    expect(expandedType(140).chip).toBe(12);
    expect(expandedType(400).chip).toBe(13);
    expect(expandedType(400).num).toBe(16);
    expect(expandedType(48).num).toBe(11);
  });

  it('derives the chip count from the measured row, and keeps the constant until measured', () => {
    const { num, chipRow } = expandedType(200);
    expect(visibleEntries(null, num, chipRow)).toBe(3);
    expect(visibleEntries(0, num, chipRow)).toBe(3);
    // A 58 px row (the floor) still shows ONE chip rather than none.
    expect(visibleEntries(58, num, chipRow)).toBe(1);
    // A tall row shows more than the old constant ever allowed.
    expect(visibleEntries(220, num, chipRow)).toBeGreaterThan(3);
  });
});
