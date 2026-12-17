// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { monthGrid, weekdayLabels, addMonthsToView, weekStartsMondayFor } from './agendaMonthModel';

describe('monthGrid', () => {
  it('always returns 42 cells', () => {
    expect(monthGrid(2026, 1, '2026-02-01')).toHaveLength(42); // Feb: 28 days, short month
    expect(monthGrid(2026, 0, '2026-01-01')).toHaveLength(42); // Jan: 31 days, starts on a Thursday
  });

  it('pads the leading days from the previous month, Monday-start', () => {
    // 2026-03-01 is a Sunday, so a Monday-start grid pads 6 days from February.
    const grid = monthGrid(2026, 2, '2026-03-15');
    expect(grid[0]).toMatchObject({ day: 23, inMonth: false }); // Mon Feb 23
    expect(grid[6]).toMatchObject({ day: 1, inMonth: true }); // Sun Mar 1
  });

  it('marks exactly one cell as today, when today falls in the grid', () => {
    const grid = monthGrid(2026, 2, '2026-03-15');
    const todays = grid.filter(c => c.isToday);
    expect(todays).toHaveLength(1);
    expect(todays[0]).toMatchObject({ day: 15, inMonth: true });
  });

  it('marks nothing as today when the viewed month does not contain it', () => {
    const grid = monthGrid(2026, 5, '2026-03-15');
    expect(grid.some(c => c.isToday)).toBe(false);
  });

  it('Sunday-start needs no padding when the month itself opens on a Sunday', () => {
    // 2026-03-01 is a Sunday, so a Sunday-start grid's first cell IS March 1.
    const grid = monthGrid(2026, 2, '2026-03-15', false);
    expect(grid[0]).toMatchObject({ day: 1, inMonth: true });
  });

  it('Sunday-start pads from the previous month when the 1st is not a Sunday', () => {
    // 2026-02-01 is a Sunday too, so use April instead: 2026-04-01 is a Wednesday.
    const grid = monthGrid(2026, 3, '2026-04-15', false);
    expect(grid[0]).toMatchObject({ day: 29, inMonth: false }); // Sun Mar 29
    expect(grid[3]).toMatchObject({ day: 1, inMonth: true }); // Wed Apr 1
  });
});

describe('weekdayLabels', () => {
  it('returns 7 labels', () => {
    expect(weekdayLabels('en')).toHaveLength(7);
    expect(weekdayLabels('fr', false)).toHaveLength(7);
  });
});

describe('weekStartsMondayFor', () => {
  // G1: the locale decides. en-US and pt-BR open on Sunday, most of Europe
  // on Monday — asked of Intl, so the table is ICU's, not ours.
  it('follows the locale: English Sunday, French/German/Spanish/Russian Monday', () => {
    expect(weekStartsMondayFor('en')).toBe(false);
    for (const lang of ['fr', 'de', 'es', 'ru']) expect(weekStartsMondayFor(lang), lang).toBe(true);
  });

  it('is the locale table, not a rule about English: Brazilian Portuguese opens on Sunday too', () => {
    expect(weekStartsMondayFor('pt')).toBe(false);
  });

  it('lets a platform tag of the SAME language refine the answer, and ignores one of another language', () => {
    expect(weekStartsMondayFor('en', 'en-GB')).toBe(true);
    expect(weekStartsMondayFor('en', 'en-US')).toBe(false);
    expect(weekStartsMondayFor('fr', 'en-US')).toBe(true);
  });
});

describe('addMonthsToView', () => {
  it('wraps December forward into January of the next year', () => {
    expect(addMonthsToView(2026, 11, 1)).toEqual({ year: 2027, month0: 0 });
  });

  it('wraps January backward into December of the previous year', () => {
    expect(addMonthsToView(2026, 0, -1)).toEqual({ year: 2025, month0: 11 });
  });
});
