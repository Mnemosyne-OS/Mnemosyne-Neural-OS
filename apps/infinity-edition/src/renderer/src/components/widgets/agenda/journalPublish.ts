// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * journalPublish — what the evening journal reads beyond the two stores, and
 * how its card goes on the board (doc 154 lot 6).
 *
 * Loaded on demand (the trigger and the editor), so the cockpit store and the
 * recorder stay out of the canvas's boot graph.
 *
 * One module per day (`host:journal:<YYYY-MM-DD>`), yesterday's retired when
 * today's goes up. The card carries the DAY only: the editor recomposes the
 * proposal when it opens, so what is filed is the evening's, not the hour's.
 *
 * ⛔ Nothing here calls a model, and nothing here writes into a vault: the
 * editor's « Écrire » does, on the person's click.
 *
 * @module widgets/agenda/journalPublish
 */
import { getCockpitState, pinCard, publishCards } from '../../canvas/cockpit/cockpitStore';
import { retireCard } from '../../canvas/cockpit/cockpitRetire';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { readDraft } from '../recorder/summaryStore';
import { dayKey } from '@mnemosyne-workspace/widget-docs/todo/todoShared';
import { purgeJournalDraftsBefore } from './journalDraft';
import { firstLine, journalSourceId, JOURNAL_SOURCE_PREFIX, type Journal, type JournalRecording } from './journalModel';
import type { StoreRead } from './briefingModel';

/** The agent cards that finished TODAY, as the host measured them (its publish time, never the agent's word for the date). */
export function readFinishedAgents(now: number = Date.now()): string[] {
  const s = getCockpitState();
  const today = dayKey(now);
  const out: string[] = [];
  for (const src of Object.values(s.sources)) {
    if (!Number.isFinite(src.publishedAt) || src.publishedAt <= 0 || dayKey(src.publishedAt) !== today) continue;
    for (const card of src.cards) if (card.state === 'done') out.push(card.title);
  }
  return out;
}

/** The recordings, with the title and the first line of their note. `unread` when the list could not be had. */
export async function listRecordings(): Promise<StoreRead<readonly JournalRecording[]>> {
  try {
    const res = await withIpcTimeout(window.mnemo.recorder.list(), 'recorder.list');
    if (!res?.success || !res.data) {
      console.warn('[JOURNAL] recordings unreadable:', res?.error ?? 'no data');
      return { status: 'unread' };
    }
    return {
      status: 'ready',
      // A music take (doc 249 §6) is not a conversation of the day: left out.
      data: res.data.sessions.filter((s) => s.kind !== 'music').map((s) => {
        const title = s.label?.trim() || s.meeting?.title?.trim() || s.imported?.name?.trim() || undefined;
        const summary = firstLine(readDraft(s.id)?.note);
        return { id: s.id, startedAt: s.startedAt, ...(title ? { title } : {}), ...(summary ? { summary } : {}) };
      }),
    };
  } catch (err) {
    console.warn('[JOURNAL] recordings unreadable:', err instanceof Error ? err.message : err);
    return { status: 'unread' };
  }
}

/** The card payload the cockpit store sanitizes. Pure. */
export function journalCard(j: Journal, lines: string[], status: string, now: number): Record<string, unknown> {
  return {
    id: j.day,
    title: j.title,
    mark: {
      label: 'EVE',
      tint: null,
      // A pen on a page: the evening's notes.
      svg: 'M4 20h16M14.5 4.5l5 5L9 20H4v-5L14.5 4.5z',
    },
    status,
    seenAt: new Date(now).toISOString(),
    snapshot: true,
    lines,
    tone: 'neutral',
    journal: { day: j.day },
  };
}

/** What became of a publish. Only `refused` is tried again. */
export type JournalOutcome = 'placed' | 'dismissed' | 'refused';

/** Publishes and pins, unless the person removed today's card already. */
export function publishJournal(day: string, card: Record<string, unknown>): JournalOutcome {
  const source = journalSourceId(day);
  const pub = publishCards(source, [card]);
  if (pub.accepted !== 1) {
    console.warn(`[JOURNAL] card refused by the store (dropped ${pub.dropped})`);
    return 'refused';
  }
  const pinned = pinCard(source, day, { level: 'plane', byModule: true, unlessDismissed: true }) !== null;
  console.info(`[JOURNAL] card ${pinned ? 'placed' : 'kept off the board (removed by the human)'} for ${day}`);
  return pinned ? 'placed' : 'dismissed';
}

/** Re-publishes a day's card with a new status line (« Écrit dans NOTES à 21:40 »). */
export function restatusJournal(day: string, status: string): void {
  const src = getCockpitState().sources[journalSourceId(day)];
  const card = src?.cards.find((c) => c.id === day);
  if (!card) return;
  const res = publishCards(journalSourceId(day), [{ ...card, status }]);
  if (res.accepted !== 1) console.warn('[JOURNAL] status not updated: card refused by the store');
}

/** Retires every journal card that is not `today`'s, and the drafts of the days before. */
export function retireOldJournals(today: string): void {
  purgeJournalDraftsBefore(today);
  for (const sourceId of Object.keys(getCockpitState().sources)) {
    if (!sourceId.startsWith(JOURNAL_SOURCE_PREFIX)) continue;
    const day = sourceId.slice(JOURNAL_SOURCE_PREFIX.length);
    if (day !== today) retireCard(sourceId, day);
  }
}
