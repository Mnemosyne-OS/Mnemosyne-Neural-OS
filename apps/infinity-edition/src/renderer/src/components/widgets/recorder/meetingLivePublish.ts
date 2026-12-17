// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * meetingLivePublish — puts the live card on the board and takes it off
 * (doc 154 lot 9). Loaded on demand by `useMeetingLiveCard`, so the cockpit
 * store stays out of the canvas's boot graph (doc 110).
 *
 * One module per recording (`host:meeting-live:<sessionId>`): the card is
 * PUBLISHED at every push of the live view (its lines change) and PINNED once,
 * by the module, unless the person removed it (`unlessDismissed`) — a card the
 * person closed stays closed for that recording.
 *
 * @module widgets/recorder/meetingLivePublish
 */
import { getCockpitState, publishCards, pinCard } from '../../canvas/cockpit/cockpitStore';
import { retireCard } from '../../canvas/cockpit/cockpitRetire';
import { LIVE_SOURCE_PREFIX, liveCardFrom, liveCardId, liveSourceId } from './meetingLiveCard';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Recordings whose card was pinned (or kept off by the person) already. */
const pinned = new Set<string>();

/** What became of a publish: on the board, kept off by the person, or refused by the store. */
export type LiveOutcome = 'placed' | 'dismissed' | 'refused';

/** Publish (and the first time, pin) the live card of this state. */
export function publishLive(state: MeetingLiveState, t: T, now = Date.now()): LiveOutcome {
  const source = liveSourceId(state.sessionId);
  const card = liveCardFrom(state, t, now);
  const pub = publishCards(source, [card], now);
  if (pub.accepted !== 1) {
    console.warn(`[MEETING-LIVE] card refused by the store (dropped ${pub.dropped})`);
    return 'refused';
  }
  if (pinned.has(state.sessionId)) return 'placed';
  pinned.add(state.sessionId);
  const pin = pinCard(source, liveCardId(state.sessionId), { level: 'plane', byModule: true, unlessDismissed: true });
  if (!pin) console.info('[MEETING-LIVE] card kept off the board (removed by the person)');
  return pin ? 'placed' : 'dismissed';
}

/** The live view ended: the card plays its exit and its module is forgotten. */
export function retireLive(sessionId: string): void {
  pinned.delete(sessionId);
  retireCard(liveSourceId(sessionId), liveCardId(sessionId));
}

/**
 * Retire every live card except the one of `keep`. The cockpit restores its
 * cards after a reload; a live card whose recording is no longer running is
 * a card about nothing, and it leaves rather than going quiet on the board.
 */
export function retireStaleLive(keep: string | null): number {
  let n = 0;
  for (const source of Object.keys(getCockpitState().sources)) {
    if (!source.startsWith(LIVE_SOURCE_PREFIX)) continue;
    const sessionId = source.slice(LIVE_SOURCE_PREFIX.length);
    if (sessionId === keep) continue;
    retireLive(sessionId);
    n += 1;
  }
  return n;
}

/** Tests only. */
export function __resetLivePublish(): void {
  pinned.clear();
}
