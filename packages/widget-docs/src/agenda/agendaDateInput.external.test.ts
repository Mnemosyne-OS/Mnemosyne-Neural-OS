// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaDateInput.external.test.ts — the agent door's date reader.
 *
 * Its whole promise is that a date with no offset means "this machine's own
 * wall clock", because an agent's timezone is not the user's. The ECMAScript
 * spec breaks that promise for exactly one form — a bare `YYYY-MM-DD`, which
 * it reads as midnight UTC — and that is the most ordinary thing an agent can
 * write. These pin both halves in a way that fails in any zone off UTC.
 */
import { describe, it, expect } from 'vitest';
import { parseExternalDate } from './agendaDateInput';
import { dayKey } from './agendaShared';

describe('parseExternalDate — a date with no time', () => {
  it('is local midnight, so the appointment lands on the day that was written', () => {
    const at = parseExternalDate('2026-09-10');
    expect(at).not.toBeNull();
    const d = new Date(at!);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(8);
    expect(d.getDate()).toBe(10);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
    // The reading that matters downstream: the grid and the alarm keys group
    // by local day, and this must be that day.
    expect(dayKey(at!)).toBe('2026-09-10');
  });

  it('equals what the same day means everywhere else in this widget', () => {
    expect(parseExternalDate('2026-01-01')).toBe(new Date(2026, 0, 1, 0, 0, 0, 0).getTime());
    expect(parseExternalDate('2026-12-31')).toBe(new Date(2026, 11, 31, 0, 0, 0, 0).getTime());
  });

  it('refuses a day that does not exist rather than rolling it into the next month', () => {
    expect(parseExternalDate('2026-02-31')).toBeNull();
    expect(parseExternalDate('2026-13-01')).toBeNull();
    expect(parseExternalDate('2026-00-10')).toBeNull();
  });

  it('29 February is read on a leap year and refused on a common one', () => {
    expect(dayKey(parseExternalDate('2024-02-29')!)).toBe('2024-02-29');
    expect(parseExternalDate('2026-02-29')).toBeNull();
  });
});

describe('parseExternalDate — the forms that already worked', () => {
  it('a local wall-clock time keeps its hour', () => {
    const at = parseExternalDate('2026-09-10T14:00:00');
    expect(new Date(at!).getHours()).toBe(14);
    expect(at).toBe(new Date(2026, 8, 10, 14, 0, 0, 0).getTime());
  });

  it('an explicit offset is honoured, not reinterpreted', () => {
    expect(parseExternalDate('2026-09-10T14:00:00Z')).toBe(Date.UTC(2026, 8, 10, 14, 0, 0));
  });

  it('an epoch number passes through, and an unreadable value is null', () => {
    expect(parseExternalDate(1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(parseExternalDate(Number.NaN)).toBeNull();
    expect(parseExternalDate('next tuesday')).toBeNull();
    expect(parseExternalDate('')).toBeNull();
    expect(parseExternalDate(null)).toBeNull();
    expect(parseExternalDate(undefined)).toBeNull();
  });
});
