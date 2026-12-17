// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Main's quiet window (doc 154 lot 4): set, lifted, and over at its end even
 * when nobody lifts it (a closed window cannot).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { isQuietNow, setQuietUntil, spanMayQuiet, quietUntilAllowed, MAX_QUIET_MS } from './quietHours';

afterEach(() => setQuietUntil(null));

describe('quietHours', () => {
  it('quiet until its end, then not, without anyone lifting it', () => {
    setQuietUntil(1_000);
    expect(isQuietNow(999)).toBe(true);
    expect(isQuietNow(1_000)).toBe(false);
  });

  it('null and a non-number lift it', () => {
    setQuietUntil(1_000);
    setQuietUntil(null);
    expect(isQuietNow(0)).toBe(false);
    setQuietUntil(Number.NaN);
    expect(isQuietNow(0)).toBe(false);
  });
});

describe('the bound, one rule for main and the renderer', () => {
  it('an appointment longer than a day silences nothing; a day exactly still does', () => {
    expect(spanMayQuiet(0, MAX_QUIET_MS)).toBe(true);
    expect(spanMayQuiet(0, MAX_QUIET_MS + 1)).toBe(false);
    expect(spanMayQuiet(10, 10)).toBe(false);
  });

  it('no window more than a day ahead', () => {
    expect(quietUntilAllowed(MAX_QUIET_MS, 0)).toBe(true);
    expect(quietUntilAllowed(MAX_QUIET_MS + 1, 0)).toBe(false);
    expect(quietUntilAllowed(Number.NaN, 0)).toBe(false);
  });
});
