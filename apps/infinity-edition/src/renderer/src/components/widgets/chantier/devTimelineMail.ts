// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devTimelineMail — the agent mailbox on the IDE Timeline (doc 158 §20).
 *
 * The mailbox is the one agents and the human use to talk to the sessions
 * sharing a working tree (doc 99 §5c, doc 110 §9): one file per message,
 * `from` a free label, `to` a session id, a label or `*`, and `deliveredTo`
 * the sessions it was put in front of. It expires after 72 h. This module
 * reads it against the robots on the frise:
 *
 * - **Who sent it.** `from` is a LABEL, never an id the sender proves (the
 *   cockpit writes « the human, from the cockpit »). The sender robot is the
 *   one whose id or title equals it, when exactly ONE does; two robots of the
 *   same title (a forked conversation) is shown, never decided (§10).
 * - **Who it is for.** A concrete `to` names one robot by id or title, as the
 *   package's `addressesReader` does (main's `addressed()` reads the id only;
 *   not copied). `*` is for everyone in the tree and puts no envelope on any
 *   robot: thirty quiet robots each wearing one is the mess the window exists
 *   to clear. A broadcast lives in the list, with how many sessions got it.
 * - **Still there.** Addressed to a robot and not delivered to it.
 * - **What moved.** Two reads compared: a new message was SENT, a session id
 *   that appeared in `deliveredTo` RECEIVED it. The first read moves nothing,
 *   or opening the window would replay 72 h of mail.
 *
 * Pure, no imports: the widget and its tests read it.
 *
 * @module widgets/chantier/devTimelineMail
 */

/** One message, as main read it. */
export interface MailItem {
  id: string;
  tree: string;
  from: string;
  to: string;
  at: number;
  subject: string;
  body: string;
  deliveredTo: string[];
}

/** A robot as the mailbox can name it. */
export interface MailRobot {
  session: string;
  title: string;
}

export type MailEvent =
  | { kind: 'sent'; id: string }
  | { kind: 'received'; id: string; session: string };

const norm = (v: string) => v.trim().toLowerCase();

/** The messages main sent, checked field by field. Null = not read (an older main). */
export function mailFrom(raw: unknown): MailItem[] | null {
  if (!Array.isArray(raw)) return null;
  const out: MailItem[] = [];
  for (const item of raw) {
    const m = item as Partial<MailItem> | null;
    if (!m || typeof m.id !== 'string' || typeof m.subject !== 'string' || typeof m.at !== 'number' || !Number.isFinite(m.at)) continue;
    out.push({
      id: m.id,
      tree: typeof m.tree === 'string' ? m.tree : '',
      from: typeof m.from === 'string' ? m.from : '',
      to: typeof m.to === 'string' && m.to.trim() ? m.to : '*',
      at: m.at,
      subject: m.subject,
      body: typeof m.body === 'string' ? m.body : '',
      deliveredTo: Array.isArray(m.deliveredTo) ? m.deliveredTo.filter((d): d is string => typeof d === 'string') : [],
    });
  }
  return out;
}

/** For everyone in the tree. */
export function isBroadcast(m: MailItem): boolean {
  const to = norm(m.to);
  return to === '' || to === '*';
}

/** The robot that sent it, when exactly one robot carries its label; null otherwise. */
export function senderOf(m: MailItem, robots: readonly MailRobot[]): string | null {
  const from = norm(m.from);
  if (!from) return null;
  const hits = robots.filter(r => norm(r.session) === from || (r.title && norm(r.title) === from));
  return hits.length === 1 ? (hits[0] as MailRobot).session : null;
}

/** Addressed BY NAME to this robot (its id or its title). A broadcast is not. */
export function addressedTo(m: MailItem, robot: MailRobot): boolean {
  if (isBroadcast(m)) return false;
  const to = norm(m.to);
  return to === norm(robot.session) || (!!robot.title && to === norm(robot.title));
}

/** Put in front of this session already. */
export function deliveredTo(m: MailItem, session: string): boolean {
  return m.deliveredTo.some(d => norm(d) === norm(session));
}

/** The messages addressed to this robot that it has not been shown yet, oldest first. */
export function pendingFor(mail: readonly MailItem[], robot: MailRobot): MailItem[] {
  return mail.filter(m => addressedTo(m, robot) && !deliveredTo(m, robot.session)).sort((a, b) => a.at - b.at);
}

/** What happened between two reads. `prev` null = the first read: nothing moved. */
export function mailEvents(prev: readonly MailItem[] | null, next: readonly MailItem[]): MailEvent[] {
  if (prev === null) return [];
  const before = new Map(prev.map(m => [m.id, m]));
  const out: MailEvent[] = [];
  for (const m of next) {
    const held = before.get(m.id);
    if (!held) { out.push({ kind: 'sent', id: m.id }); continue; }
    for (const d of m.deliveredTo) {
      if (!deliveredTo(held, d)) out.push({ kind: 'received', id: m.id, session: d });
    }
  }
  return out;
}

/** The motion a robot plays: its envelope leaves, one lands, one is opened. */
export type MailFx = 'out' | 'in' | 'read';

/**
 * Which robot plays what for these events. A sent message moves its sender
 * (when known) and lands on the robot it names; a received one is opened by
 * the session that got it. A robot with two motions keeps the last.
 */
export function mailFx(events: readonly MailEvent[], mail: readonly MailItem[], robots: readonly MailRobot[]): Map<string, MailFx> {
  const out = new Map<string, MailFx>();
  const byId = new Map(mail.map(m => [m.id, m]));
  const onBoard = new Set(robots.map(r => r.session));
  for (const e of events) {
    const m = byId.get(e.id);
    if (!m) continue;
    if (e.kind === 'received') {
      if (onBoard.has(e.session)) out.set(e.session, 'read');
      continue;
    }
    const from = senderOf(m, robots);
    if (from !== null) out.set(from, 'out');
    for (const r of robots) if (addressedTo(m, r) && !deliveredTo(m, r.session)) out.set(r.session, 'in');
  }
  return out;
}
