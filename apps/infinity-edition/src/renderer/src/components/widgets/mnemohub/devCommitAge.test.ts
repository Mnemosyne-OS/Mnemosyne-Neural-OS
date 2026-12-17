// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * devCommitAge.test.ts — the age of an app's last commit, in a few characters.
 */
import { describe, it, expect } from 'vitest';
import { commitAge } from './devCommitAge';

const NOW = new Date('2026-11-07T20:00:00Z');

describe('commitAge', () => {
  it('picks the unit by size: minutes, hours, days, months, years', () => {
    const fmt = (n: number, u: Intl.RelativeTimeFormatUnit) =>
      new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' }).format(n, u);
    expect(commitAge('2026-11-07T19:55:00Z', NOW, 'en')).toBe(fmt(-5, 'minute'));
    expect(commitAge('2026-11-07T17:00:00Z', NOW, 'en')).toBe(fmt(-3, 'hour'));
    expect(commitAge('2026-11-04T20:00:00Z', NOW, 'en')).toBe(fmt(-3, 'day'));
    expect(commitAge('2026-08-07T20:00:00Z', NOW, 'en')).toBe(fmt(-3, 'month'));
    expect(commitAge('2024-11-01T20:00:00Z', NOW, 'en')).toBe(fmt(-2, 'year'));
  });

  it('reads a commit dated ahead (clock skew) as now', () => {
    const now = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' }).format(0, 'minute');
    expect(commitAge('2026-11-07T20:03:00Z', NOW, 'en')).toBe(now);
  });

  it('🎭 an unreadable date is null, never an invented « now »', () => {
    expect(commitAge('not a date', NOW, 'en')).toBeNull();
  });

  it('🎭 says « il y a » in French, never a bare minus sign', () => {
    // Intl puts a no-break space between the number and its unit.
    const plain = (s: string | null) => s?.replace(/\s/g, ' ');
    expect(plain(commitAge('2026-11-04T20:00:00Z', NOW, 'fr'))).toBe('il y a 3 j');
    expect(plain(commitAge('2026-11-07T01:00:00Z', NOW, 'fr'))).toBe('il y a 19 h');
  });

  it('speaks the reader language', () => {
    expect(commitAge('2026-11-04T20:00:00Z', NOW, 'fr')).toBe(
      new Intl.RelativeTimeFormat('fr', { numeric: 'auto', style: 'short' }).format(-3, 'day'));
  });
});
