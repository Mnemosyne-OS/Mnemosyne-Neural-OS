// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * meetingPrepPublish — gathers what a meeting card says and puts the card on
 * the board (doc 154 lot 1). Loaded on demand by `useMeetingPrep`, so the
 * cockpit store stays out of the canvas's boot graph (doc 110).
 *
 * Three local reads, each bounded at 15 s and each allowed to fail on its own:
 * the agenda (already in memory), the recordings list (`recorder.list`), and
 * the memory on the subject (`memory.recallLocal`, retrieval only — no model,
 * no web). A failed read is a LINE that says so, never a card that waits.
 *
 * The subject is searched on its own only when it CAN be (a content word in
 * the title, main says `UNSEARCHABLE` otherwise) and only by an embedder on
 * this machine: main refuses an `auto` request otherwise, and the card then
 * offers the search as a button.
 *
 * One module per card (`host:meeting-prep:<eventId>@<start>`): a card that
 * leaves takes its module with it (`retireCard` forgets the source), and the
 * silence line is per module.
 *
 * The taskbar flashes while a card waits, under the same preference as the
 * agenda's alarms (`alarmTaskbarFlash`), held under the card's own module id
 * (lib/windowAttention) and let go at the first click on the card, when the
 * human removes it, or when it retires.
 *
 * @module widgets/agenda/meetingPrepPublish
 */
import { publishCards, pinCard, pinnedIds, subscribeCockpit } from '../../canvas/cockpit/cockpitStore';
import { retireCard } from '../../canvas/cockpit/cockpitRetire';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { holdWindowAttention } from '../../../lib/windowAttention';
import { readNotificationPrefs } from '../../../lib/notificationPrefs';
import { readDraft } from '../recorder/summaryStore';
import { readAgenda } from './agendaStore';
import {
  lastMeetingFor, prepCardFrom, prepSourceId,
  type DuePrep, type RecordingRef, type TopicRecall,
} from './meetingPrep';

type T = (key: string, params?: Record<string, string | number>) => string;

/** The recordings, or an empty list when they cannot be read (said in the log, the card still goes up). */
export async function readRecordings(): Promise<RecordingRef[]> {
  try {
    const res = await withIpcTimeout(window.mnemo.recorder.list(), 'recorder.list');
    if (!res?.success || !res.data) {
      console.warn('[MEETING-PREP] recordings unreadable:', res?.error ?? 'NO_DATA');
      return [];
    }
    // A music take (doc 249 §6) is never the record of a meeting: left out.
    return res.data.sessions.filter((s) => s.kind !== 'music').map((s) => ({
      id: s.id,
      startedAt: s.startedAt,
      ...(s.meeting ? { meeting: { eventId: s.meeting.eventId, title: s.meeting.title } } : {}),
    }));
  } catch (err) {
    console.warn('[MEETING-PREP] recordings unreadable:', err instanceof Error ? err.message : err);
    return [];
  }
}

/**
 * What the memory holds on the subject.
 *
 * @param auto True when the CARD asks on its own (no click): main then refuses
 *   an embedder off this machine, and the answer is `ask` (a button).
 */
export async function recallTopic(text: string, limit = 3, auto = true): Promise<TopicRecall> {
  try {
    const res = await withIpcTimeout(
      window.mnemo.memory.recallLocal({ kind: 'topic', text, limit, ...(auto ? { auto: true } : {}) }),
      'memory.recallLocal',
    );
    if (res?.success && res.data) return { status: 'lines', lines: res.data.lines };
    if (res?.error === 'REMOTE_EMBEDDER') return { status: 'ask' };
    // 🎭 Nothing to search is not a failure: no line. Main decides it (it holds
    // the stopword lists), before any embedder sees the title.
    if (res?.error === 'UNSEARCHABLE') return { status: 'unsearchable' };
    return { status: 'error', error: res?.error ?? 'NO_DATA' };
  } catch (err) {
    return { status: 'error', error: err instanceof Error ? err.message : 'RECALL_FAILED' };
  }
}

// ── Taskbar attention ─────────────────────────────────────────────────────

/** Cards holding the taskbar flash: module id → card id. */
const holding = new Map<string, string>();
let watching = false;

function releaseRemoved(): void {
  for (const [source, cardId] of Array.from(holding)) {
    if (!pinnedIds(source).includes(cardId)) releasePrepAttention(cardId);
  }
}

/** Let go of the flash for this card (a click on it, its removal, its end). */
export function releasePrepAttention(cardId: string): void {
  const source = prepSourceId(cardId);
  if (!holding.has(source)) return;
  holding.delete(source);
  holdWindowAttention(source, false);
}

function holdPrepAttention(cardId: string): void {
  if (!readNotificationPrefs().alarmTaskbarFlash) return;
  const source = prepSourceId(cardId);
  holding.set(source, cardId);
  holdWindowAttention(source, true);
  // The store says nothing about an unpin; watch it while anything is held.
  if (!watching) {
    watching = true;
    subscribeCockpit(releaseRemoved);
  }
}

/** What became of a publish. Only `refused` is tried again (useMeetingPrep). */
export type PrepOutcome = 'placed' | 'dismissed' | 'refused';

/**
 * Builds the card for one occurrence and pins it on the board.
 *
 * The pin is the module's (`byModule`), and refused when the human removed
 * this card already (`unlessDismissed`): a card the person closed stays closed.
 */
export async function publishMeetingPrep(due: DuePrep, t: T, lang: string): Promise<PrepOutcome> {
  const [recordings, topic] = await Promise.all([readRecordings(), recallTopic(due.event.title)]);
  const last = lastMeetingFor(due.event, due.start, readAgenda().events, recordings);
  const newest = last?.recordingIds[0];
  const lastNote = newest ? readDraft(newest)?.note ?? null : null;
  const card = prepCardFrom(due, { last, lastNote, topic }, t, lang, Date.now());
  const source = prepSourceId(due.key);
  const pub = publishCards(source, [card]);
  if (pub.accepted !== 1) {
    console.warn(`[MEETING-PREP] card refused by the store (dropped ${pub.dropped})`);
    return 'refused';
  }
  const pinned = pinCard(source, due.key, { level: 'plane', byModule: true, unlessDismissed: true }) !== null;
  console.info(`[MEETING-PREP] card ${pinned ? 'placed' : 'kept off the board (removed by the human)'} for an appointment at ${new Date(due.start).toISOString()}`);
  if (!pinned) return 'dismissed';
  holdPrepAttention(due.key);
  return 'placed';
}

/** The meeting has ended: the card plays its exit and its module is forgotten. */
export function retireMeetingPrep(key: string): void {
  releasePrepAttention(key);
  retireCard(prepSourceId(key), key);
}

/** Tests only. */
export function __resetPrepAttention(): void {
  for (const source of holding.keys()) holdWindowAttention(source, false);
  holding.clear();
}
