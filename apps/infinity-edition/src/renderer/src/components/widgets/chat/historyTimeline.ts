// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * historyTimeline — the chat history split in three: the written list, the
 * voice timeline and the command history, the last two grouped by day.
 *
 * The kind is main's to decide (`conversationKind` in conversationStore):
 * this module only sorts what the list says. Out of ChatSidebar.tsx so that
 * file exports only a component (Fast Refresh).
 *
 * @module components/widgets/chat/historyTimeline
 */

/** Which half of the history is on screen. */
export type HistoryView = 'text' | 'voice' | 'commands';

/** Where the chosen half is remembered (a per-viewer convenience). */
export const HISTORY_VIEW_KEY = 'mnemo:chat_history_view';

/**
 * The three halves, each in the order main sent them (pinned first, then most
 * recent). Absent kind = a main older than this renderer, which never split
 * anything: it stays in the written list, where everything was before.
 *
 * @param list - Every conversation from `conversation:list`
 * @returns The written conversations, the spoken ones, and the command sessions
 */
export function splitHistory(list: readonly ConversationMeta[]): {
  written: ConversationMeta[]; voice: ConversationMeta[]; commands: ConversationMeta[];
} {
  const written: ConversationMeta[] = [];
  const voice: ConversationMeta[] = [];
  const commands: ConversationMeta[] = [];
  for (const c of list) (c.kind === 'voice' ? voice : c.kind === 'commands' ? commands : written).push(c);
  return { written, voice, commands };
}

/** One entry of the timeline: the conversation and when it started (null = unreadable date). */
export interface VoiceEntry { conv: ConversationMeta; at: number | null }

/** One day of the timeline. `dayStart` is local midnight; null for the unreadable-date group. */
export interface VoiceDay { key: string; dayStart: number | null; entries: VoiceEntry[] }

/**
 * When a spoken exchange happened: when it STARTED. `createdAt` belongs to the
 * file (main keeps the first one), so an exchange never moves to another day
 * because a line was added after midnight or because it was renamed.
 * `updatedAt` stands in only when the birth date cannot be read.
 */
function startedAt(c: ConversationMeta): number | null {
  for (const iso of [c.createdAt, c.updatedAt]) {
    const ms = typeof iso === 'string' ? Date.parse(iso) : NaN;
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

/** Local calendar day of an instant, as `YYYY-MM-DD`. */
function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Local midnight of an instant. */
function midnight(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Key of the group that holds exchanges whose date could not be read. */
export const UNKNOWN_DAY = 'unknown';

/**
 * A spoken timeline (voice or commands): one group per local day, the latest
 * day first, the latest exchange first inside a day. Pure time — a pin does not lift an
 * exchange out of its day. An exchange whose dates are both unreadable goes
 * to a last group of its own: it is never given a day it did not happen on.
 *
 * @param spoken - The voice conversations, or the command sessions
 * @returns Days in reverse chronological order
 */
export function groupByDay(spoken: readonly ConversationMeta[]): VoiceDay[] {
  const entries: VoiceEntry[] = spoken.map(conv => ({ conv, at: startedAt(conv) }));
  entries.sort((a, b) => {
    if (a.at === null || b.at === null) return a.at === null ? (b.at === null ? 0 : 1) : -1;
    return b.at - a.at;
  });
  const days: VoiceDay[] = [];
  for (const e of entries) {
    const key = e.at === null ? UNKNOWN_DAY : dayKey(e.at);
    const last = days[days.length - 1];
    if (last && last.key === key) last.entries.push(e);
    else days.push({ key, dayStart: e.at === null ? null : midnight(e.at), entries: [e] });
  }
  return days;
}

/**
 * The header of one day: « aujourd’hui », « hier », else the date in the
 * reader's language (with the year only when it is not this one). The words
 * come from Intl, so every locale gets them without a key.
 *
 * @param dayStart - Local midnight of the day
 * @param now - The reader's current instant
 * @param lang - BCP-47 language of the interface
 */
export function dayLabel(dayStart: number, now: number, lang: string): string {
  const days = Math.round((midnight(now) - dayStart) / 86_400_000);
  if (days === 0 || days === 1) {
    return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-days, 'day');
  }
  const sameYear = new Date(dayStart).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(lang, {
    weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }),
  }).format(dayStart);
}

/**
 * The time an exchange started, for its row in the timeline (the day is
 * already the header above it). An unreadable date shows a dash, never a
 * made-up hour.
 */
export function timeLabel(at: number | null, lang: string): string {
  if (at === null) return '—';
  return new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(at);
}

/** The remembered half, `text` when nothing (or nothing readable) was stored. */
export function readHistoryView(): HistoryView {
  try {
    const stored = localStorage.getItem(HISTORY_VIEW_KEY);
    return stored === 'voice' || stored === 'commands' ? stored : 'text';
  } catch (err) {
    console.warn('[chat-history] could not read the remembered view:', err);
    return 'text';
  }
}

/** Remembers the chosen half. A refusal costs only the memory of the choice. */
export function writeHistoryView(view: HistoryView): void {
  try {
    localStorage.setItem(HISTORY_VIEW_KEY, view);
  } catch (err) {
    console.warn('[chat-history] could not remember the view:', err);
  }
}
