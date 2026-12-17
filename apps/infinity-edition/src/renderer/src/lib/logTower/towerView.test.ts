// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * towerView.test.ts — the Log viewer shows as many panels as its width holds,
 * the ones asked for last, and remembers the choice.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  capacityFor, railIsColumn, visiblePanels, togglePanel, whenBuckets, loadTowerPrefs, saveTowerPrefs,
  DEFAULT_PREFS, type TowerPrefs,
} from './towerView';

describe('capacityFor', () => {
  it('goes from one panel to four as the window widens', () => {
    expect(capacityFor(500)).toBe(1);
    expect(capacityFor(820)).toBe(2);
    expect(capacityFor(1500)).toBe(3);
    expect(capacityFor(1920)).toBe(4);
  });

  it('shows one panel for a box nobody has measured yet', () => {
    expect(capacityFor(0)).toBe(1);
    expect(capacityFor(Number.NaN)).toBe(1);
  });

  it('gives the apps their own column from three panels up', () => {
    expect(railIsColumn(2)).toBe(false);
    expect(railIsColumn(3)).toBe(true);
  });
});

describe('visiblePanels', () => {
  it('opens a narrow window on the problems when there are some, on the stream otherwise', () => {
    expect(visiblePanels(DEFAULT_PREFS, 1, true)).toEqual(['problems']);
    expect(visiblePanels(DEFAULT_PREFS, 1, false)).toEqual(['stream']);
  });

  it('adds the stream, then the map, then the processes, always left to right', () => {
    expect(visiblePanels(DEFAULT_PREFS, 2, true)).toEqual(['problems', 'stream']);
    expect(visiblePanels(DEFAULT_PREFS, 3, true)).toEqual(['map', 'problems', 'stream']);
    expect(visiblePanels(DEFAULT_PREFS, 4, true)).toEqual(['map', 'problems', 'stream', 'processes']);
  });

  it('never comes back empty, even with every panel turned off', () => {
    const allOff: TowerPrefs = { ...DEFAULT_PREFS, off: ['map', 'problems', 'stream', 'processes'] };
    expect(visiblePanels(allOff, 2, true).length).toBeGreaterThan(0);
  });

  it('still shows a panel that a stored list predates', () => {
    const old: TowerPrefs = { ...DEFAULT_PREFS, order: ['stream', 'problems'] };
    expect(visiblePanels(old, 4, true)).toEqual(['map', 'problems', 'stream', 'processes']);
  });
});

describe('togglePanel', () => {
  it('is a tab in a one-panel window', () => {
    const next = togglePanel(DEFAULT_PREFS, 'processes', 1, true);
    expect(visiblePanels(next, 1, true)).toEqual(['processes']);
  });

  it('turns a visible panel off without another one taking its place', () => {
    const next = togglePanel(DEFAULT_PREFS, 'stream', 4, true);
    expect(visiblePanels(next, 4, true)).toEqual(['map', 'problems', 'processes']);
  });

  it('brings a hidden panel back as the most recent', () => {
    const off = togglePanel(DEFAULT_PREFS, 'stream', 4, true);
    const back = togglePanel(off, 'stream', 4, true);
    expect(visiblePanels(back, 4, true)).toEqual(['map', 'problems', 'stream', 'processes']);
    // And in a window with room for two, the one just asked for is one of them.
    const asked = togglePanel(DEFAULT_PREFS, 'processes', 2, true);
    expect(visiblePanels(asked, 2, true)).toEqual(['problems', 'processes']);
  });

  it('keeps the last panel on screen', () => {
    const one: TowerPrefs = { ...DEFAULT_PREFS, off: ['map', 'stream', 'processes'] };
    expect(visiblePanels(one, 4, true)).toEqual(['problems']);
    expect(togglePanel(one, 'problems', 4, true)).toBe(one);
  });
});

/** The network journal (doc 284 §12.4): a panel the log journal does not feed. */
describe('the network panel, on request', () => {
  it('is on no screen until it is asked for, whatever the width and whatever was turned off', () => {
    expect(visiblePanels(DEFAULT_PREFS, 4, true)).not.toContain('egress');
    // A freed column stays free: the network panel does not take it.
    const freed = togglePanel(DEFAULT_PREFS, 'stream', 4, true);
    expect(visiblePanels(freed, 4, true)).toEqual(['map', 'problems', 'processes']);
    // Every panel off: what comes back is a panel of the log journal.
    const allOff: TowerPrefs = { ...DEFAULT_PREFS, off: ['map', 'problems', 'stream', 'processes'] };
    expect(visiblePanels(allOff, 4, true)).not.toContain('egress');
    // A stored list that predates it does not bring it either.
    const old: TowerPrefs = { ...DEFAULT_PREFS, order: ['stream', 'problems'] };
    expect(visiblePanels(old, 4, true)).not.toContain('egress');
  });

  it('comes as the most recent when asked for, rightmost, and leaves when turned off', () => {
    const tab = togglePanel(DEFAULT_PREFS, 'egress', 1, true);
    expect(visiblePanels(tab, 1, true)).toEqual(['egress']);

    const asked = togglePanel(DEFAULT_PREFS, 'egress', 4, true);
    expect(visiblePanels(asked, 4, true)).toEqual(['map', 'problems', 'stream', 'egress']);
    const left = togglePanel(asked, 'egress', 4, true);
    expect(visiblePanels(left, 4, true)).toEqual(['map', 'problems', 'stream', 'processes']);
  });

  it('is remembered once asked for', () => {
    localStorage.clear();
    const asked = togglePanel(DEFAULT_PREFS, 'egress', 1, false);
    saveTowerPrefs(asked);
    expect(visiblePanels(loadTowerPrefs(), 1, false)).toEqual(['egress']);
  });
});

describe('whenBuckets', () => {
  it('puts the tallest slice at full height and shows the silence after', () => {
    const bars = whenBuckets([0, 1, 2, 3, 500], 1000, 10);
    expect(bars).toHaveLength(10);
    expect(bars[0]).toBe(1);
    expect(bars[5]).toBeCloseTo(0.25);
    expect(bars.slice(6)).toEqual([0, 0, 0, 0]);
  });

  it('is flat for a problem with no occurrence kept', () => {
    expect(whenBuckets([], 1000, 4)).toEqual([0, 0, 0, 0]);
  });
});

describe('the remembered layout', () => {
  beforeEach(() => localStorage.clear());

  it('comes back as it was saved', () => {
    const prefs: TowerPrefs = { order: ['map', 'stream'], off: ['processes'], lanes: true, font: 2 };
    saveTowerPrefs(prefs);
    expect(loadTowerPrefs()).toEqual(prefs);
  });

  it('is the default when nothing was saved', () => {
    expect(loadTowerPrefs()).toEqual(DEFAULT_PREFS);
  });

  it('falls back to the default on unreadable storage, and says so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('mnemo:log-tower:prefs', '{not json');
    expect(loadTowerPrefs()).toEqual(DEFAULT_PREFS);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('drops what is not a panel or a size instead of trusting it', () => {
    localStorage.setItem('mnemo:log-tower:prefs', JSON.stringify({ order: ['stream', 'nope'], off: [7], lanes: 'yes', font: 9 }));
    expect(loadTowerPrefs()).toEqual({ order: ['stream'], off: [], lanes: false, font: 1 });
  });
});
