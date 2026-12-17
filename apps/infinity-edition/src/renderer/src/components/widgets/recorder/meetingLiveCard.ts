// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * meetingLiveCard — the card « Pendant la réunion » drawn from the live view
 * of the recording in flight (doc 154 lot 9). Pure: a state in, a card out.
 *
 * What the card says, and in which order:
 *  - the STATUS is what the live view is doing: live, behind by N s (never
 *    « live » when it is not following), paused because the orb listens or
 *    another transcription holds the engine, no engine, no model, stopped;
 *  - the LINES are the newest settled lines, then what is still being said.
 *    Each line STARTS with its speaker and, when it is not a whole utterance,
 *    with « en cours » or « coupé », so the 80-character cut never takes the
 *    mark away (the same rule as the source of the lot 1 lines);
 *  - audio the view had to skip is a line of its own;
 *  - the pills (`live.topics`) are the subjects that came back. The card
 *    carries their words only; the searches belong to the row (a click each).
 *
 * The card is a live feed (no `snapshot`): if the live view stops publishing,
 * the board's silence line says so.
 *
 * @module widgets/recorder/meetingLiveCard
 */

type T = (key: string, params?: Record<string, string | number>) => string;

/** Mirrors `MEETING_LIVE_SOURCE_PREFIX` in cockpitModel (pinned by a test). */
export const LIVE_SOURCE_PREFIX = 'host:meeting-live:';

/** The module that owns one recording's live card. */
export function liveSourceId(sessionId: string): string {
  return `${LIVE_SOURCE_PREFIX}${sessionId}`;
}

/** The card's id inside its module. */
export function liveCardId(sessionId: string): string {
  return `live:${sessionId}`;
}

/** How many lines a card shows (cockpitModel MAX_LINES). */
const CARD_LINES = 4;

/** The status line: what the live view is doing, said as it is. */
export function liveStatus(s: MeetingLiveState, t: T): string {
  if (s.phase === 'unavailable') return t(s.reason === 'NO_MODEL' ? 'meetingLive.status.noModel' : 'meetingLive.status.noEngine');
  if (s.phase === 'failed') return t('meetingLive.status.failed', { error: s.error ?? '?' });
  if (s.phase === 'paused') return t(s.pause === 'busy' ? 'meetingLive.status.pausedBusy' : 'meetingLive.status.pausedVoice');
  // 🚨 Behind is said before « live » and before « starting »: a view that is
  // not keeping up must never be called live (doc 154 §9).
  if (s.behind && s.lagMs !== null) return t('meetingLive.status.behind', { s: Math.round(s.lagMs / 1000) });
  if (s.phase === 'starting') return t('meetingLive.status.starting');
  return t('meetingLive.status.live');
}

function speaker(track: MeetingLiveLine['track'], t: T): string {
  if (track === 'me') return t('recorder.trackMe');
  if (track === 'them') return t('recorder.trackThem');
  return t('recorder.trackSolo');
}

/** One line, its marks FIRST so the cut at 80 characters never takes them. */
export function liveLine(l: MeetingLiveLine, t: T, pending: boolean): string {
  const marks = [speaker(l.track, t)];
  if (pending) marks.push(t('meetingLive.pending'));
  else if (l.cut) marks.push(t('meetingLive.cut'));
  return `${marks.join(' · ')} — ${l.text}`;
}

/** The lines of the card: skipped audio, then the newest settled lines, then what is still being said. */
export function liveLines(s: MeetingLiveState, t: T): string[] {
  const head = s.skippedMs > 0 ? [t('meetingLive.skipped', { s: Math.round(s.skippedMs / 1000) })] : [];
  const pending = s.pending.map((l) => liveLine(l, t, true));
  const room = Math.max(0, CARD_LINES - head.length - pending.length);
  const settled = room > 0 ? s.lines.slice(-room).map((l) => liveLine(l, t, false)) : [];
  return [...head, ...settled, ...pending].slice(0, CARD_LINES);
}

/** The card, as the cockpit store takes it. */
export function liveCardFrom(s: MeetingLiveState, t: T, now: number): Record<string, unknown> {
  const tone = s.phase === 'failed' || s.phase === 'unavailable' || s.behind ? 'alert'
    : s.phase === 'paused' ? 'idle' : 'live';
  return {
    id: liveCardId(s.sessionId),
    title: t('meetingLive.title'),
    mark: {
      label: 'LIVE',
      tint: null,
      svg: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
    },
    status: liveStatus(s, t),
    seenAt: new Date(now).toISOString(),
    lines: liveLines(s, t),
    tone,
    live: { sessionId: s.sessionId, topics: s.topics.map((x) => x.text) },
  };
}
