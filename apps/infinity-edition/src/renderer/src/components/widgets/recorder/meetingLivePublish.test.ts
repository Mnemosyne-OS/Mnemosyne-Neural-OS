// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The live card on the real cockpit store (doc 154 lot 9): pinned ONCE by its
 * module, kept off when the person removed it, and the cards restored for
 * recordings no longer live are retired — never another module's.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getCockpitState, pinnedIds, publishCards, resetCockpitForTests, unpinCard } from '../../canvas/cockpit/cockpitStore';
import { __resetLivePublish, publishLive, retireStaleLive } from './meetingLivePublish';
import { liveCardId, liveSourceId } from './meetingLiveCard';

const t = (k: string) => k;
function state(sessionId: string): MeetingLiveState {
  return {
    sessionId, phase: 'live', pause: null, reason: null, error: null, modelId: 'm', device: 'cpu',
    startedAt: '2026-10-14T10:00:00.000Z', lines: [], pending: [], lagMs: 0, behind: false, skippedMs: 0,
    topics: [{ text: 'AWS', count: 2, kind: 'acronym' }],
  };
}

beforeEach(() => {
  resetCockpitForTests();
  __resetLivePublish();
  vi.useRealTimers();
});

describe('publishLive', () => {
  it('pins once, then only republishes, and the pills survive the store', () => {
    expect(publishLive(state('s1'), t, 1_000)).toBe('placed');
    expect(publishLive(state('s1'), t, 2_000)).toBe('placed');
    expect(pinnedIds(liveSourceId('s1'))).toEqual([liveCardId('s1')]);
    const card = getCockpitState().sources[liveSourceId('s1')]!.cards[0]!;
    expect(card.live).toEqual({ sessionId: 's1', topics: ['AWS'] });
  });

  it('a card the person removed stays off for that recording', () => {
    publishLive(state('s1'), t);
    unpinCard(liveSourceId('s1'), liveCardId('s1'));
    __resetLivePublish();
    expect(publishLive(state('s1'), t)).toBe('dismissed');
    expect(pinnedIds(liveSourceId('s1'))).toEqual([]);
  });
});

describe('retireStaleLive', () => {
  it('retires the live cards of other recordings only, and never another module', async () => {
    vi.useFakeTimers();
    publishLive(state('old'), t);
    publishLive(state('now'), t);
    publishCards('host:meeting-prep:ev@1', [{ id: 'x', title: 'Prep' }]);
    expect(retireStaleLive('now')).toBe(1);
    await vi.runAllTimersAsync();
    const sources = Object.keys(getCockpitState().sources);
    expect(sources).toContain(liveSourceId('now'));
    expect(sources).toContain('host:meeting-prep:ev@1');
    expect(sources).not.toContain(liveSourceId('old'));
    vi.useRealTimers();
  });
});
