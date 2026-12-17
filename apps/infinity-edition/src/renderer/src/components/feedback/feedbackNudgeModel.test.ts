// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * feedbackNudgeModel.test.ts — when the app may ask, and when it must not.
 *
 * Every assertion here is about a person who did not ask to be interrupted.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  decideNudge, isRetired, retire, recordLaunch,
  NUDGE_RETIRED_KEY, NUDGE_FIRST_SEEN_KEY, NUDGE_LAUNCHES_KEY,
  MIN_LAUNCHES, MIN_AGE_MS, type NudgeState,
} from './feedbackNudgeModel';

const NOW = Date.parse('2026-09-10T10:00:00Z');
const OLD_ENOUGH = new Date(NOW - MIN_AGE_MS - 1).toISOString();

function state(overrides: Partial<NudgeState> = {}): NudgeState {
  return {
    retired: false,
    verdict: 'unknown',
    firstSeenAt: OLD_ENOUGH,
    launches: MIN_LAUNCHES,
    nowMs: NOW,
    ...overrides,
  };
}

describe('decideNudge', () => {
  it('asks someone who has been using it for a few days', () => {
    expect(decideNudge(state())).toEqual({ show: true, retire: false, reason: 'show' });
  });

  it('never asks again once it is retired', () => {
    expect(decideNudge(state({ retired: true }))).toMatchObject({ show: false, reason: 'retired' });
  });

  it('never asks a licence holder, and ends the ask for good', () => {
    // The one condition that RETIRES rather than postpones: they already voted
    // with money, and the ask must not come back if the verdict later goes quiet.
    expect(decideNudge(state({ verdict: 'active' })))
      .toEqual({ show: false, retire: true, reason: 'licensed' });
  });

  it('retires a licence holder even before the conditions are met', () => {
    expect(decideNudge(state({ verdict: 'active', launches: 1, firstSeenAt: null })).retire).toBe(true);
  });

  it('still asks when nobody has checked the licence', () => {
    // ⚠️ The verdict is only written once the wallet widget resolves one, and
    // most people never open it. Reading 'unknown' as "wait" would mean the
    // nudge never appears at all.
    expect(decideNudge(state({ verdict: 'unknown' })).show).toBe(true);
    expect(decideNudge(state({ verdict: 'inactive' })).show).toBe(true);
  });

  it('waits for enough launches', () => {
    expect(decideNudge(state({ launches: MIN_LAUNCHES - 1 })))
      .toMatchObject({ show: false, retire: false, reason: 'too-few-launches' });
  });

  it('waits for enough days, so three launches in an afternoon are not enough', () => {
    const sameDay = new Date(NOW - 3 * 60 * 60 * 1000).toISOString();
    expect(decideNudge(state({ firstSeenAt: sameDay, launches: 9 })))
      .toMatchObject({ show: false, reason: 'too-new' });
  });

  it('treats an unreadable or absent first-seen stamp as today', () => {
    // Fabricating an age for an install nobody dated is how a fresh install
    // gets asked for its opinion on day one.
    expect(decideNudge(state({ firstSeenAt: null })).reason).toBe('too-new');
    expect(decideNudge(state({ firstSeenAt: 'not a date' })).reason).toBe('too-new');
  });

  it('treats a clock that went backwards as too new, never as ready', () => {
    const future = new Date(NOW + 10 * MIN_AGE_MS).toISOString();
    expect(decideNudge(state({ firstSeenAt: future })).reason).toBe('too-new');
  });

  it('shows exactly on the boundary day', () => {
    const exact = new Date(NOW - MIN_AGE_MS).toISOString();
    expect(decideNudge(state({ firstSeenAt: exact })).show).toBe(true);
  });
});

describe('the stored side', () => {
  beforeEach(() => {
    localStorage.removeItem(NUDGE_RETIRED_KEY);
    localStorage.removeItem(NUDGE_FIRST_SEEN_KEY);
    localStorage.removeItem(NUDGE_LAUNCHES_KEY);
  });

  it('remembers a retirement', () => {
    expect(isRetired()).toBe(false);
    retire();
    expect(isRetired()).toBe(true);
  });

  it('counts the install itself as the first launch, and keeps the first date', () => {
    const first = recordLaunch('2026-09-01T10:00:00Z');
    expect(first).toEqual({ firstSeenAt: '2026-09-01T10:00:00Z', launches: 1 });

    const second = recordLaunch('2026-09-05T10:00:00Z');
    expect(second).toEqual({ firstSeenAt: '2026-09-01T10:00:00Z', launches: 2 });
  });

  it('repairs a corrupt stamp and a corrupt counter instead of throwing', () => {
    localStorage.setItem(NUDGE_FIRST_SEEN_KEY, 'garbage');
    localStorage.setItem(NUDGE_LAUNCHES_KEY, 'garbage');
    expect(recordLaunch('2026-09-01T10:00:00Z')).toEqual({
      firstSeenAt: '2026-09-01T10:00:00Z', launches: 1,
    });
  });

  it('never counts backwards from a negative counter', () => {
    localStorage.setItem(NUDGE_LAUNCHES_KEY, '-5');
    expect(recordLaunch('2026-09-01T10:00:00Z').launches).toBe(1);
  });

  it('survives storage that throws on every call', () => {
    const dead = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    // Unreadable is not a retirement: a storage hiccup must not silently make
    // the ask disappear forever.
    expect(isRetired(dead)).toBe(false);
    expect(() => retire(dead)).not.toThrow();
    expect(recordLaunch('2026-09-01T10:00:00Z', dead).launches).toBe(1);
  });

  it('does nothing at all when there is no storage', () => {
    expect(isRetired(null)).toBe(false);
    expect(() => retire(null)).not.toThrow();
    expect(recordLaunch('2026-09-01T10:00:00Z', null)).toEqual({
      firstSeenAt: '2026-09-01T10:00:00Z', launches: 1,
    });
  });
});
