// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { toLocalInputValue, fromLocalInputValue, defaultStartValue } from './agendaDateInput';

describe('toLocalInputValue / fromLocalInputValue', () => {
  it('round-trips an epoch through the input string', () => {
    const at = new Date(2026, 2, 15, 9, 30, 0, 0).getTime();
    const value = toLocalInputValue(at);
    expect(value).toBe('2026-03-15T09:30');
    expect(fromLocalInputValue(value)).toBe(at);
  });

  it('pads single-digit month/day/hour/minute', () => {
    const at = new Date(2026, 0, 5, 3, 4, 0, 0).getTime();
    expect(toLocalInputValue(at)).toBe('2026-01-05T03:04');
  });

  it('reads an empty or unreadable value as null, never NaN or 0', () => {
    expect(fromLocalInputValue('')).toBeNull();
    expect(fromLocalInputValue('not a date')).toBeNull();
  });
});

describe('defaultStartValue', () => {
  it('rounds up to the next 5-minute mark, at least half an hour out', () => {
    const now = new Date(2026, 2, 15, 9, 1, 0, 0).getTime();
    const value = defaultStartValue(now);
    const parsed = fromLocalInputValue(value)!;
    expect(parsed).toBeGreaterThanOrEqual(now + 29 * 60_000);
    expect(new Date(parsed).getMinutes() % 5).toBe(0);
  });
});
