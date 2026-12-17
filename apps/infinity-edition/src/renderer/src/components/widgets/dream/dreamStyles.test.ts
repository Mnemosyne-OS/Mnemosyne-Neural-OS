// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dreamStyles.test.ts — the pure pieces shared across the Dream Lab: the spine
 * name humanizer and the deterministic star field.
 *
 * `humanizeSpine` is the only real logic in this file (the rest is style
 * objects), and `WAKE_STARS` earns a pin because its own TSDoc promises "no
 * Math.random — stable render": a future edit that slips randomness back in
 * would still look right on one screenshot and only show up as flaky
 * animation across renders.
 */
import { describe, it, expect } from 'vitest';
import { humanizeSpine, WAKE_STARS, STATUS_COLOR, WAKE_ACK_KEY } from './dreamStyles';

describe('humanizeSpine', () => {
  it('turns a SCREAMING_SNAKE spine id into a capitalized phrase', () => {
    expect(humanizeSpine('FITNESS_TRAINING')).toBe('Fitness training');
  });

  it('collapses hyphens the same way as underscores', () => {
    expect(humanizeSpine('dream-state')).toBe('Dream state');
  });

  it('collapses runs of separators into a single space', () => {
    expect(humanizeSpine('A__B--C')).toBe('A b c');
  });

  it('handles a single-word id', () => {
    expect(humanizeSpine('NOTE')).toBe('Note');
  });

  it('handles an empty string without throwing', () => {
    expect(humanizeSpine('')).toBe('');
  });
});

describe('WAKE_STARS — deterministic star field', () => {
  it('produces the documented count', () => {
    expect(WAKE_STARS).toHaveLength(14);
  });

  it('is the same array shape on every import (no Math.random)', () => {
    // Re-deriving with the exact same formula the module uses catches a
    // regression to Math.random-based positions, which would still "look"
    // fine on a single render but drift between renders.
    const expected = Array.from({ length: 14 }, (_, i) => ({
      left: `${(i * 37 + 11) % 95}%`,
      top: `${(i * 53 + 7) % 60}%`,
      delay: `${(i % 5) * 0.6}s`,
      size: 1 + (i % 3),
    }));
    expect(WAKE_STARS).toEqual(expected);
  });

  it('keeps every star within its declared bounds', () => {
    for (const s of WAKE_STARS) {
      const left = parseFloat(s.left);
      const top = parseFloat(s.top);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left).toBeLessThan(95);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top).toBeLessThan(60);
    }
  });
});

describe('STATUS_COLOR', () => {
  it('names a color for each ledger status the row renders', () => {
    expect(STATUS_COLOR.sealed).toBeTruthy();
    expect(STATUS_COLOR.draft).toBeTruthy();
    expect(STATUS_COLOR.revoked).toBeTruthy();
  });
});

describe('WAKE_ACK_KEY', () => {
  it('is a stable localStorage key', () => {
    expect(WAKE_ACK_KEY).toBe('mnemo:dream-wake-ack');
  });
});
