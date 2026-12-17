// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  readWorkPrefs, writeWorkPrefs, etaDisplay, shouldRing,
  DEFAULT_WORK_PREFS, WORK_PREFS_KEY, meanPercent,
} from './workCardModel';
import type { WorkTask } from './shellWorkModel';

const store = (value: string | null) => ({ getItem: vi.fn(() => value) });

describe('readWorkPrefs', () => {
  it('starts with every switch off', () => {
    expect(readWorkPrefs(store(null)))
      .toEqual({ pinned: false, notify: false, mini: false, anchored: false });
  });

  it('reads what was written', () => {
    expect(readWorkPrefs(store('{"pinned":true,"notify":true,"mini":true,"anchored":true}')))
      .toEqual({ pinned: true, notify: true, mini: true, anchored: true });
  });

  /**
   * A value stored before the readout had two more forms. Reading an absent
   * field as `false` is what leaves that install exactly where it was — the
   * opposite would move somebody's readout into the window header on the
   * strength of a field nobody ever wrote.
   */
  it('leaves an older stored value where it was', () => {
    expect(readWorkPrefs(store('{"pinned":true,"notify":true}')))
      .toEqual({ pinned: true, notify: true, mini: false, anchored: false });
  });

  it('survives a corrupt value instead of failing the render', () => {
    expect(readWorkPrefs(store('not json'))).toEqual(DEFAULT_WORK_PREFS);
    expect(readWorkPrefs(store('{"pinned":"yes"}'))).toEqual(DEFAULT_WORK_PREFS);
  });

  it('survives storage being unavailable at all', () => {
    // Private window, blocked site data, a thumbnail context: the accessor
    // itself throws in some of them.
    const throwing = { getItem: () => { throw new Error('blocked'); } };
    expect(readWorkPrefs(throwing)).toEqual(DEFAULT_WORK_PREFS);
    expect(readWorkPrefs(null)).toEqual(DEFAULT_WORK_PREFS);
  });
});

describe('writeWorkPrefs', () => {
  it('writes under one key', () => {
    const setItem = vi.fn();
    writeWorkPrefs({ setItem }, { pinned: true, notify: false, mini: false, anchored: false });

    expect(setItem).toHaveBeenCalledWith(
      WORK_PREFS_KEY, '{"pinned":true,"notify":false,"mini":false,"anchored":false}',
    );
  });

  it('swallows a storage that throws, because a preference is a convenience', () => {
    const setItem = () => { throw new Error('blocked'); };
    expect(() => writeWorkPrefs({ setItem }, DEFAULT_WORK_PREFS)).not.toThrow();
  });
});

describe('etaDisplay', () => {
  it('says nothing when nothing is running', () => {
    expect(etaDisplay({ count: 0, etaSeconds: null, partial: false })).toEqual({ kind: 'none' });
  });

  /**
   * The reason this function exists. A card printing "0 min" while nothing has
   * been measured announces an imminent end nobody observed.
   */
  it('says it is still estimating rather than printing a zero', () => {
    expect(etaDisplay({ count: 2, etaSeconds: null, partial: true })).toEqual({ kind: 'estimating' });
  });

  it('gives the measured time when everything running has one', () => {
    expect(etaDisplay({ count: 2, etaSeconds: 900, partial: false }))
      .toEqual({ kind: 'eta', seconds: 900, atLeast: false });
  });

  it('marks the time as a floor when something is running unmeasured', () => {
    expect(etaDisplay({ count: 3, etaSeconds: 900, partial: true }))
      .toEqual({ kind: 'eta', seconds: 900, atLeast: true });
  });

  it('keeps a measured zero, which means about to finish', () => {
    expect(etaDisplay({ count: 1, etaSeconds: 0, partial: false }))
      .toEqual({ kind: 'eta', seconds: 0, atLeast: false });
  });
});

describe('shouldRing', () => {
  it('rings on the edge from working to idle, when asked', () => {
    expect(shouldRing({ notify: true, wasWorking: true, isWorking: false })).toBe(true);
  });

  it('stays silent when the human never asked', () => {
    expect(shouldRing({ notify: false, wasWorking: true, isWorking: false })).toBe(false);
  });

  it('does not ring for an app that simply opened with nothing to do', () => {
    expect(shouldRing({ notify: true, wasWorking: false, isWorking: false })).toBe(false);
  });

  it('does not ring while the work is still running', () => {
    expect(shouldRing({ notify: true, wasWorking: true, isWorking: true })).toBe(false);
  });
});

/**
 * The one bar the compact forms draw. What is pinned here is the REFUSAL: the
 * mean exists so that a set of jobs that were not all measured cannot be given
 * a single confident number.
 */
describe('meanPercent', () => {
  const task = (over: Partial<WorkTask> = {}): WorkTask => ({
    id: 't', kind: 'ingest', subject: 'Cours',
    done: 40, total: 100, etaSeconds: null, ...over,
  });

  it('says nothing when nothing is running', () => {
    expect(meanPercent([])).toBeNull();
  });

  it('is the mean of what each job reports, not a sum of their units', () => {
    // 900 files and a download's 100 are not the same unit: summing them would
    // quietly make the biggest census the whole bar.
    expect(meanPercent([
      task({ id: 'a', done: 90, total: 900 }),
      task({ id: 'b', done: 90, total: 100 }),
    ])).toBeCloseTo(50);
  });

  it('refuses to draw at all as soon as one job has no census', () => {
    expect(meanPercent([
      task({ id: 'a' }),
      task({ id: 'b', done: 3, total: null }),
    ])).toBeNull();
  });

  it('treats a census of zero as unmeasured, never as 0%', () => {
    // The Theia pass drains until dry — `total: 0` is "I do not know", and a
    // bar parked at 0% is a very convincing way to show a number nobody took.
    expect(meanPercent([task({ done: 0, total: 0 })])).toBeNull();
  });
});

describe('etaDisplay — the pause', () => {
  it('says paused, never estimating, when every task is held', () => {
    expect(etaDisplay({ count: 1, etaSeconds: null, partial: true, paused: true })).toEqual({ kind: 'paused' });
    expect(etaDisplay({ count: 1, etaSeconds: null, partial: true })).toEqual({ kind: 'estimating' });
  });
});
