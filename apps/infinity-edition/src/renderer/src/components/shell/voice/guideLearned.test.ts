// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * guideLearned — the closed list of what a path may learn (doc 183 §4), and
 * the store's failures read on the side that hides nothing.
 */
import { describe, it, expect } from 'vitest';
import { forget, isAppKey, learn, readLearned, shownEntries, OFFER_KEY, PREFERRED_AFTER, type LearnedStore } from './guideLearned';

function memStore(): LearnedStore {
  const data = new Map<string, string>();
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}

describe('guideLearned', () => {
  it('never writes a kind the path does not declare', () => {
    const s = memStore();
    expect(learn('g', ['option.preferred'], 'door.refused', '@mnemosyne-plugins/muse', 1, s)).toBe(false);
    expect(readLearned('g', s)).toEqual([]);
  });

  it('counts a preferred option, and shows it only once it changes the order', () => {
    const s = memStore();
    for (let i = 0; i < PREFERRED_AFTER - 1; i++) learn('g', ['option.preferred'], 'option.preferred', 'choose:3d', i, s);
    expect(shownEntries(readLearned('g', s))).toEqual([]);
    learn('g', ['option.preferred'], 'option.preferred', 'choose:3d', 9, s);
    expect(shownEntries(readLearned('g', s))).toEqual([{ kind: 'option.preferred', key: 'choose:3d', at: 9, count: PREFERRED_AFTER }]);
  });

  it('forgets one entry and leaves the others', () => {
    const s = memStore();
    learn('g', ['door.refused'], 'door.refused', 'a', 1, s);
    learn('g', ['door.refused'], 'door.refused', 'b', 2, s);
    expect(forget('g', 'door.refused', 'a', s)).toBe(true);
    expect(readLearned('g', s).map(e => e.key)).toEqual(['b']);
    expect(forget('g', 'door.refused', 'a', s)).toBe(false);
  });

  it('reads an unreadable store as nothing learned, and a refused write as not written', () => {
    const broken: LearnedStore = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    expect(readLearned('g', broken)).toEqual([]);
    expect(learn('g', ['door.refused'], 'door.refused', 'a', 1, broken)).toBe(false);
    expect(readLearned('g', { getItem: () => '{not json', setItem: () => {} })).toEqual([]);
  });

  it('tells an app key from a declined offer, though both start with @', () => {
    expect(isAppKey('@mnemosyne-plugins/muse')).toBe(true);
    expect(isAppKey(OFFER_KEY)).toBe(false);
    expect(isAppKey('@open:@mnemosyne-plugins/muse')).toBe(false);
  });
});
