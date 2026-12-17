// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The launch counter behind the store's « most launched » row.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { recordLaunch, topLaunchedIds, LAUNCH_COUNTS_EVENT } from './launchApp';

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('launch counts', () => {
  it('ranks by count, most first', () => {
    recordLaunch('a', 1); recordLaunch('b', 2); recordLaunch('b', 3);
    expect(topLaunchedIds(5)).toEqual(['b', 'a']);
  });

  it('breaks a tie with the latest launch', () => {
    recordLaunch('old', 1); recordLaunch('new', 5);
    expect(topLaunchedIds(5)).toEqual(['new', 'old']);
  });

  it('honours the limit', () => {
    ['a', 'b', 'c'].forEach((id, i) => recordLaunch(id, i));
    expect(topLaunchedIds(2)).toHaveLength(2);
  });

  it('announces each count so an open store refreshes', () => {
    const seen = vi.fn();
    window.addEventListener(LAUNCH_COUNTS_EVENT, seen);
    recordLaunch('a');
    window.removeEventListener(LAUNCH_COUNTS_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('drops an unreadable entry instead of inventing a count', () => {
    localStorage.setItem('mnemo:hub_launch_counts', JSON.stringify({ bad: { n: 'x', at: 1 }, ok: { n: 2, at: 1 } }));
    expect(topLaunchedIds(5)).toEqual(['ok']);
    recordLaunch('bad', 2);
    expect(topLaunchedIds(5)).toEqual(['ok', 'bad']);
  });

  it('a corrupt store reads as empty, never throws', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('mnemo:hub_launch_counts', '{not json');
    expect(topLaunchedIds(5)).toEqual([]);
  });
});
