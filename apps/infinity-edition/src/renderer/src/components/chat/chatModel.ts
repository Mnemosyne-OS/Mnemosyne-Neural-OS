// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatModel — the decisions of the chat module, pure (doc 101 §18.4): the
 * order of the list, what a search keeps, and where a day starts.
 *
 * @module components/chat/chatModel
 */
import type { ChatConversation, ChatMessage } from './chatTypes';

/** Fold case and accents, so "élise" finds "Elise". */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/**
 * Pinned first, then the most recent activity first. Stable for equal times,
 * so two conversations do not swap places at every render.
 */
export function sortConversations(list: readonly ChatConversation[]): ChatConversation[] {
  return list
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      if (!!a.c.pinned !== !!b.c.pinned) return a.c.pinned ? -1 : 1;
      if (a.c.at !== b.c.at) return a.c.at < b.c.at ? 1 : -1;
      return a.i - b.i;
    })
    .map(({ c }) => c);
}

/**
 * What a search keeps: every word of the query found in the title, the tag,
 * the subtitle, the extra search text or any message. An empty query keeps all.
 * A pinned entry is a place, not a result: it stays only when it matches too.
 */
export function filterConversations(list: readonly ChatConversation[], query: string): ChatConversation[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...list];
  return list.filter((c) => {
    const hay = fold([c.title, c.tag ?? '', c.subtitle ?? '', c.searchText ?? '', ...c.messages.map((m) => m.text)].join('\n'));
    return words.every((w) => hay.includes(w));
  });
}

/** The local calendar day of an ISO time, `YYYY-MM-DD`; '' when unreadable. */
export function dayOf(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Messages cut into days, in order. A message with no readable time joins the day before it. */
export function byDay(messages: readonly ChatMessage[]): Array<{ day: string; messages: ChatMessage[] }> {
  const out: Array<{ day: string; messages: ChatMessage[] }> = [];
  for (const m of messages) {
    const day = dayOf(m.at);
    const last = out[out.length - 1];
    if (last && (day === '' || day === last.day)) last.messages.push(m);
    else out.push({ day, messages: [m] });
  }
  return out;
}
