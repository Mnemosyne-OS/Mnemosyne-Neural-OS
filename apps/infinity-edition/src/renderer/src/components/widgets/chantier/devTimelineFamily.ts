// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devTimelineFamily — the sessions that started one another (doc 158 §16).
 *
 * The Claude desktop app records which session started which; main sends
 * that record as `lineage`. A FAMILY is a session and everything it started,
 * named by the session at the top of the chain. Two rules read it:
 *
 * - On a lane, a family's robots stand together, each child after its
 *   parent, as the app's sidebar lists them.
 * - A family on one zone is not a crowd. The red of a lane warns about
 *   strangers working on the same files; a session and the sub-sessions it
 *   started coordinate by construction.
 *
 * 🎭 A session missing from the lineage has an UNKNOWN lineage, never « no
 * parent »: it is its own family, and nothing is said about who started it.
 *
 * @module widgets/chantier/devTimelineFamily
 */

/** What main read of one session's lineage. */
export interface SessionLineage {
  /** The session that started it; null = its record names none. */
  parent: string | null;
  /** Its record names a parent whose own record could not be read. */
  parentUnread: boolean;
  /** The title the desktop app shows, null when none. */
  title: string | null;
}

export type LineageMap = ReadonlyMap<string, SessionLineage>;

/** Chains measured 4 deep; a loop in the records stops here. */
const MAX_CHAIN = 16;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * The lineage main sent, checked field by field. Null = main did not send it
 * (an older main, or the read failed): every lineage is then unknown.
 */
export function lineageFrom(raw: unknown): Map<string, SessionLineage> | null {
  if (!Array.isArray(raw)) return null;
  const out = new Map<string, SessionLineage>();
  for (const item of raw) {
    const e = item as { session?: unknown; parent?: unknown; parentUnread?: unknown; title?: unknown } | null;
    if (!e || typeof e.session !== 'string' || !ID.test(e.session)) continue;
    out.set(e.session, {
      parent: typeof e.parent === 'string' && ID.test(e.parent) ? e.parent : null,
      parentUnread: e.parentUnread === true,
      title: typeof e.title === 'string' && e.title.trim() ? e.title : null,
    });
  }
  return out;
}

/** The session at the top of `session`'s chain: itself when its lineage is unknown or names no parent. */
export function familyOf(session: string, lineage: LineageMap | null): string {
  if (!lineage) return session;
  let cur = session;
  const seen = new Set([cur]);
  for (let i = 0; i < MAX_CHAIN; i++) {
    const parent = lineage.get(cur)?.parent ?? null;
    if (parent === null || seen.has(parent)) break;
    seen.add(parent);
    cur = parent;
  }
  return cur;
}

/** The sessions `session` started, as the lineage names them. */
export function childrenOf(session: string, lineage: LineageMap | null): string[] {
  if (!lineage) return [];
  return [...lineage].filter(([, l]) => l.parent === session).map(([id]) => id);
}

interface Member {
  input: { session: string };
  family: string;
  parent: string | null;
}

/**
 * A lane's robots with each family together: the family of the first robot in
 * `sorted` comes first, and inside a family each session is followed by the
 * ones it started (depth first, as a sidebar lists them). A session whose
 * parent is on another lane heads its own branch. Nothing is dropped.
 */
export function familyOrder<T extends Member>(sorted: readonly T[]): T[] {
  const out: T[] = [];
  const placed = new Set<string>();
  const families = new Set<string>();
  for (const s of sorted) {
    if (families.has(s.family)) continue;
    families.add(s.family);
    const members = sorted.filter(m => m.family === s.family);
    const here = new Set(members.map(m => m.input.session));
    const kids = new Map<string, T[]>();
    const tops: T[] = [];
    for (const m of members) {
      if (m.parent !== null && here.has(m.parent) && m.parent !== m.input.session) {
        kids.set(m.parent, [...(kids.get(m.parent) ?? []), m]);
      } else {
        tops.push(m);
      }
    }
    const visit = (m: T) => {
      if (placed.has(m.input.session)) return;
      placed.add(m.input.session);
      out.push(m);
      for (const k of kids.get(m.input.session) ?? []) visit(k);
    };
    for (const m of tops) visit(m);
    for (const m of members) visit(m); // a loop in the records has no top: its members still stand
  }
  return out;
}
