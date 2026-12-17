// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * p2pChatModel — the pure half of the P2P chat view (doc 107, « Lot 8 — the chat view »).
 *
 * The transport did not change: a message is still written on THIS computer
 * first and leaves when the contact's tunnel is proven. What changed is how
 * the records are SHOWN: one thread per contact, bubbles oldest at the top,
 * the state of each of mine beside it. Everything here is a function of the
 * records main hands over, so it can be pinned by table tests; the component
 * stays a view (and a module exporting both a component and functions is the
 * pair React Fast Refresh refuses).
 *
 * @module widgets/p2p/p2pChatModel
 */

import { shortId } from '../../settings/pages/synapticP2PModel';
import { deliveryState } from './p2pMessagesModel';

/** The fields of a record this model reads (a `P2PMessage` fits). */
export interface ChatRecord {
  id: string;
  direction: 'in' | 'out';
  peerId: string;
  subject: string;
  body: string;
  createdAt: string;
  deliveredAt: string | null;
  readAt: string | null;
  attempts: number;
  lastError: string | null;
}

/**
 * A message the person just sent, shown at once while `sendMessage` runs.
 * Main mints the real id, so this one has its own and is matched back to the
 * record by content (see `threadItems`).
 */
export interface LocalSend {
  localId: string;
  peerId: string;
  subject: string;
  body: string;
  /** This machine's clock when Enter was pressed (renderer and main share it). */
  startedAt: string;
}

export interface ChatThread {
  peerId: string;
  name: string;
  /** False for a contact removed from the trust list whose messages the box still holds. */
  trusted: boolean;
  /** The newest message's first line, or null when the thread is empty. */
  last: { text: string; mine: boolean; at: string } | null;
  unread: number;
  /** Mine, not delivered yet. */
  pending: number;
}

const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** The first non-empty line of a body, trimmed: what a list line shows. */
export function firstLine(body: string): string {
  return body.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? '';
}

/**
 * One thread per contact. Every trusted contact has one (empty or not); a
 * peer the box still holds messages with but who left the trust list keeps
 * theirs, marked `trusted: false` (Tony, 2026-09-28: trust decides who may
 * send, never what may be read or archived).
 *
 * Order: the newest activity first (this install's clock, `createdAt`, never
 * the sender's claimed `sentAt`), then the contacts with no message yet, by name.
 */
export function buildThreads(
  peers: readonly { peerId: string; label: string }[],
  messages: readonly ChatRecord[],
): ChatThread[] {
  const byPeer = new Map<string, ChatThread>();
  for (const p of peers) {
    byPeer.set(p.peerId, { peerId: p.peerId, name: p.label.trim() || shortId(p.peerId), trusted: true, last: null, unread: 0, pending: 0 });
  }
  for (const m of messages) {
    let th = byPeer.get(m.peerId);
    if (!th) {
      th = { peerId: m.peerId, name: shortId(m.peerId), trusted: false, last: null, unread: 0, pending: 0 };
      byPeer.set(m.peerId, th);
    }
    if (m.direction === 'in' && m.readAt === null) th.unread += 1;
    if (m.direction === 'out' && m.deliveredAt === null) th.pending += 1;
    if (!th.last || time(m.createdAt) > time(th.last.at)) {
      th.last = { text: firstLine(m.body) || m.subject.trim(), mine: m.direction === 'out', at: m.createdAt };
    }
  }
  return [...byPeer.values()].sort((a, b) => {
    if (a.last && b.last) return time(b.last.at) - time(a.last.at);
    if (a.last) return -1;
    if (b.last) return 1;
    return a.name.localeCompare(b.name);
  });
}

export type ChatItem =
  | { kind: 'record'; key: string; at: string; record: ChatRecord }
  | { kind: 'local'; key: string; at: string; local: LocalSend };

/** A main clock reading may land a few ms before the renderer's: tolerated, never more. */
const LOCAL_MATCH_SKEW_MS = 2_000;

/**
 * The thread with one contact, oldest first (`createdAt`, this install's
 * clock), with the messages still being sent at the bottom.
 *
 * 🚨 A push can bring the real record back BEFORE `sendMessage` answers, while
 * the local bubble still exists: shown twice, the person would believe it went
 * twice. Each local send is consumed by ONE outbound record with the same
 * contact, subject and body, written at or after it was started — one record
 * per local, so the same words sent twice stay two bubbles.
 */
export function threadItems(peerId: string, messages: readonly ChatRecord[], locals: readonly LocalSend[]): ChatItem[] {
  const records = messages.filter((m) => m.peerId === peerId);
  const consumed = new Set<string>();
  const items: ChatItem[] = records.map((m) => ({ kind: 'record', key: `${m.direction}:${m.id}`, at: m.createdAt, record: m }));
  const mine = [...locals].filter((l) => l.peerId === peerId).sort((a, b) => time(a.startedAt) - time(b.startedAt));
  const outs = records.filter((m) => m.direction === 'out').sort((a, b) => time(a.createdAt) - time(b.createdAt));
  for (const l of mine) {
    const match = outs.find((m) => !consumed.has(m.id) && m.body === l.body && m.subject === l.subject && time(m.createdAt) >= time(l.startedAt) - LOCAL_MATCH_SKEW_MS);
    if (match) { consumed.add(match.id); continue; }
    items.push({ kind: 'local', key: `local:${l.localId}`, at: l.startedAt, local: l });
  }
  // Stable: equal clocks keep main's order (records), and a local after its records.
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => time(a.it.at) - time(b.it.at) || a.i - b.i)
    .map(({ it }) => it);
}

/** What a bubble says about itself. */
export type BubbleState = 'received' | 'sending' | 'pending' | 'sent' | 'held' | 'failed';

/**
 * 🎭 « pending » is not « failed »: a message waiting for a contact who is
 * away is fine, it leaves on the next proven tunnel. « held » is its own
 * state: the never-leaves list stops it HERE, whatever the tunnel does.
 */
export function bubbleState(m: Pick<ChatRecord, 'direction' | 'deliveredAt' | 'attempts' | 'lastError'>): BubbleState {
  if (m.direction === 'in') return 'received';
  switch (deliveryState(m)) {
    case 'delivered': return 'sent';
    case 'waiting':
    case 'waitingUnreachable': return 'pending';
    case 'held': return 'held';
    default: return 'failed';
  }
}

export function bubbleStateKey(state: Exclude<BubbleState, 'received'>): string {
  return `p2p.chat.state.${state}`;
}

/**
 * What the composer does with a key. Enter sends, Shift+Enter is a new line,
 * and an Enter that CLOSES an input-method composition (Chinese, Japanese…)
 * is the composition's, never a send.
 */
export function composerAction(e: { key: string; shiftKey: boolean; isComposing?: boolean; keyCode?: number }): 'send' | null {
  if (e.key !== 'Enter') return null;
  // keyCode 229 is how Chromium flags a key the IME still owns.
  if (e.isComposing || e.keyCode === 229) return null;
  if (e.shiftKey) return null;
  return 'send';
}

/** Is the contact reachable now — said plainly above the thread. */
export type Presence = 'unknown' | 'reachable' | 'away' | 'nodeOffline' | 'formerContact';

export function presence(
  status: { status: string; authenticatedPeers: readonly string[] } | null,
  peerId: string,
  trusted: boolean,
): Presence {
  if (!trusted) return 'formerContact';
  if (!status) return 'unknown';
  if (status.status !== 'ONLINE') return 'nodeOffline';
  return status.authenticatedPeers.includes(peerId) ? 'reachable' : 'away';
}

/** Subject cap of the wire (MESSAGE_SUBJECT_MAX in main). */
const SUBJECT_MAX = 200;
const REPLY_EXCERPT = 60;

/**
 * The subject a reply carries. A chat line has none of its own; a reply names
 * what it answers so the other side (a chat or an older mail view) can tell:
 * « Re: <their subject> », never « Re: Re: », else « Re: <their first line> ».
 */
export function replySubject(m: { subject: string; body: string }): string {
  const s = m.subject.trim();
  if (s) return (/^re:/i.test(s) ? s : `Re: ${s}`).slice(0, SUBJECT_MAX);
  const line = firstLine(m.body);
  const excerpt = line.length > REPLY_EXCERPT ? `${line.slice(0, REPLY_EXCERPT - 1)}…` : line;
  return `Re: ${excerpt}`.slice(0, SUBJECT_MAX);
}

/** The unread messages of one thread, oldest first: what opening it marks read. */
export function unreadIds(peerId: string, inbox: readonly ChatRecord[]): string[] {
  return inbox
    .filter((m) => m.direction === 'in' && m.peerId === peerId && m.readAt === null)
    .sort((a, b) => time(a.createdAt) - time(b.createdAt))
    .map((m) => m.id);
}

/**
 * The time beside a bubble or a list line: the hour for today, the date and
 * the hour before. An unparseable clock is a dash, never « Invalid Date ».
 */
export function chatTime(iso: string | null, locale: string, now: Date): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '—';
  const d = new Date(t);
  const today = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  const opts: Intl.DateTimeFormatOptions = today ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' };
  try {
    return d.toLocaleString(locale, opts);
  } catch {
    // An unknown locale tag throws RangeError; the machine's default is better than nothing.
    return d.toLocaleString(undefined, opts);
  }
}
