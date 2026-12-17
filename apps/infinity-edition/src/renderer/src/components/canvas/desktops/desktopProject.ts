// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * desktopProject.ts — which desktop a session's card belongs to.
 *
 * Tony, 2026-09-11: « un dashboard un projet ». He keeps one desktop for the OS
 * he is building and another for a second project, and an agent's card should
 * land on the right one without being told twice.
 *
 * 🚨 The match is EXACT, never a guess. A card carries `tree`, an absolute path
 * (`C:\…\_MNEMOSYNE OS`); a desktop carries `name`, free text a human typed
 * (« dev OS »). Trying to recognise one in the other is how a card lands on the
 * wrong project and nobody can say why. So a desktop stores the project KEY it
 * is bound to, and the binding is LEARNED from the first card put on it — after
 * which every other card of that project routes silently.
 *
 * ⛔ The worktree is deliberately not part of the identity. What matters is
 * the project itself, not the worktree — two agents in two worktrees of one project are two agents on
 * ONE project, and they belong on the same desktop.
 *
 * @module components/canvas/desktops/desktopProject
 */

/**
 * Where this repo puts the worktrees its agents run in. A path under it belongs
 * to the project ABOVE it, not to a project of its own.
 *
 * ⚠️ One convention, not a general rule: git can put a linked worktree
 * anywhere, and nothing here can see a `.git` file to find out. A worktree
 * parked somewhere else keeps its own identity and simply has to be bound by
 * hand, which is a wrong answer nobody is forced to accept silently — the
 * desktop shows what it is bound to.
 */
const WORKTREE_SEGMENT = '/.claude/worktrees/';

/**
 * The project a working tree belongs to, as a comparable key.
 *
 * Returns null when there is nothing to compare — which is a real case, not a
 * defensive one: a session with no cwd publishes no tree at all (doc 93: 91 of
 * 288 sessions carry neither project nor branch), and a card with no project
 * must route nowhere rather than route wrongly.
 */
export function projectKeyOf(tree: string | null | undefined): string | null {
  if (typeof tree !== 'string') return null;
  // One separator, so Windows and POSIX paths compare as the same thing.
  let p = tree.trim().split('\\').join('/');
  while (p.endsWith('/')) p = p.slice(0, -1);
  if (!p) return null;

  // A worktree resolves to the project that owns it.
  const i = p.toLowerCase().indexOf(WORKTREE_SEGMENT);
  if (i > 0) p = p.slice(0, i);

  // Case-insensitive: Windows hands the same folder back in either case, and a
  // desktop bound from one card must recognise the next.
  return p.toLowerCase();
}

/** A desktop, reduced to what routing needs. */
export interface RoutableDesktop {
  id: string;
  name: string;
  /** The project this desktop answers for. Null = never bound, routes nothing. */
  project?: string | null;
  /**
   * Whether this desktop draws the cards no desktop answers for.
   *
   * 🎭 THREE states, and absent is not false. Absent = nobody has decided, and
   * the answer is then YES ({@link showsUnroutedCards}) — this is an opt-OUT, so
   * only an explicit `false` ever hides anything.
   */
  showsUnrouted?: boolean | null;
}

/**
 * The desktop a card belongs on, or null when nobody has claimed its project.
 *
 * 🎭 Null is an ANSWER, not a failure: it is what makes the card ask instead of
 * landing somewhere arbitrary. Everything downstream must treat "no desktop
 * yet" as a state of its own.
 */
export function desktopForProject<T extends RoutableDesktop>(
  desktops: readonly T[],
  projectKey: string | null,
): T | null {
  if (!projectKey) return null;
  return desktops.find(d => d.project === projectKey) ?? null;
}

/**
 * Whether `desktopId` draws the cards no desktop answers for.
 *
 * Tony, 2026-09-11, asked to choose between hiding them by rule and a switch,
 * and took the switch. The rule cannot be derived: a desktop kept for a trade
 * or a client (« client Dupont », « compta ») has no git root, so
 * {@link learnProject} can never bind it — it stays `project: null` forever,
 * which is EXACTLY what a dev desktop nobody has bound yet looks like. The
 * model cannot tell those two apart, so the human is the one who says.
 *
 * 🚨 **Nothing is hidden until a human says so.** The default is YES for every
 * desktop, bound to a project or not, so this is purely an opt-OUT: « compta »
 * and « client Dupont » each cost one gesture, and no card can become invisible
 * except on a board where somebody chose that.
 *
 * ⛔ It deliberately does NOT read `project`. Deriving "a bound desktop has its
 * own column, so hide them there" was the first cut, and Tony turned it down on
 * a measurement: 91 sessions of 288 carry no working tree at all (doc 93), so
 * that default took a THIRD of agent cards off the desktop he works on, and an
 * arriving card was pinned, reported `ok: true` by `agentDoor`, and drawn
 * nowhere — the very failure `cockpitBridge` carries a comment about having
 * fixed. A default that hides is a default that lies about arrivals.
 *
 * 🎭 A desktop nobody can find SHOWS them too, by the same rule: an unknown has
 * expressed nothing, and only an expressed `false` hides anything.
 */
export function showsUnroutedCards<T extends RoutableDesktop>(
  desktops: readonly T[],
  desktopId: string | null | undefined,
): boolean {
  const here = desktopId ? desktops.find(d => d.id === desktopId) : undefined;
  return typeof here?.showsUnrouted === 'boolean' ? here.showsUnrouted : true;
}

/**
 * Say whether a desktop draws the cards nobody claims.
 *
 * 🚨 Writes the answer EXPLICITLY, even when it matches what was being derived.
 * The gesture records a DECISION, and a write skipped because "it was already
 * showing them" would come undone the moment that desktop is bound to a
 * project — the human would have to say it twice, having seen nothing to
 * suggest the first time did not count.
 *
 * Returns the same array when that is already the stored answer, so a store can
 * skip its write.
 */
export function setUnroutedVisibility<T extends RoutableDesktop>(
  desktops: readonly T[],
  desktopId: string,
  show: boolean,
): readonly T[] {
  const target = desktops.find(d => d.id === desktopId);
  if (!target || target.showsUnrouted === show) return desktops;
  return desktops.map(d => (d.id === desktopId ? { ...d, showsUnrouted: show } : d));
}

/**
 * Bind a desktop to a project, if it is free.
 *
 * 🚨 Never re-binds. « un dashboard un projet » — a desktop that already
 * answers for one project does not quietly start answering for another because
 * a card from elsewhere was dropped on it. The caller is told nothing happened
 * by getting the same list back, and can say so.
 *
 * Returns the same array when nothing changed, so a store can skip its write.
 */
export function learnProject<T extends RoutableDesktop>(
  desktops: readonly T[],
  desktopId: string,
  projectKey: string | null,
): readonly T[] {
  if (!projectKey) return desktops;
  const target = desktops.find(d => d.id === desktopId);
  if (!target || target.project) return desktops;
  // Two desktops answering for one project would make routing a coin toss.
  if (desktops.some(d => d.project === projectKey)) return desktops;
  return desktops.map(d => (d.id === desktopId ? { ...d, project: projectKey } : d));
}

/**
 * What to show a human about a binding: the tail of the path, not the path.
 *
 * A desktop badge is a few characters wide and `C:\Users\ada\Documents\
 * Projects\_MNEMOSYNE OS` read from the left says `C:\Users\ada…`, which
 * identifies nothing.
 */
export function projectLabel(projectKey: string | null | undefined): string | null {
  if (!projectKey) return null;
  const tail = projectKey.split('/').filter(Boolean).pop();
  return tail ? tail : null;
}

/**
 * Why a name could not be turned into a board.
 *
 * 🎭 THREE outcomes, and the difference is the whole point. "No board is
 * called that" sends someone to check their spelling; "two boards are called
 * that" sends them to rename one; and neither may ever be said when the
 * boards could not be read at all, which is a fourth state that belongs to
 * the caller ({@link desktopByName} is never asked in that case).
 */
export type DesktopLookupFailure = 'UNKNOWN' | 'AMBIGUOUS';

export type DesktopLookup<T> =
  | { ok: true; desktop: T }
  | { ok: false; reason: DesktopLookupFailure; names: string[] };

/**
 * The desktop a human named, or why not.
 *
 * 🚨 EXACT, case aside. §14 forbids recognising a project path inside a board
 * name, and the reason was that a wrong match is unexplainable after the
 * fact. The same reason forbids a fuzzy match here: « dev » must not pick
 * « dev OS » while « DEV OS » is sitting next to it. Trimmed and lowercased,
 * nothing more, because those two differences are typing and not intent.
 *
 * 🚨 An UNNAMED board can never be picked, and an empty request matches
 * nothing rather than matching them all. Four of the nine boards measured on
 * 2026-09-21 had no name, so this is the common case and not an edge.
 *
 * 🎭 A refusal carries the names that DO exist, so the answer an agent reads
 * can say them. A list written anywhere else would go stale the day a board
 * is renamed, which is the failure this whole module exists to avoid.
 */
export function desktopByName<T extends RoutableDesktop>(
  desktops: readonly T[],
  name: string | null | undefined,
): DesktopLookup<T> {
  const named = desktops.filter(d => typeof d.name === 'string' && d.name.trim());
  const names = named.map(d => d.name.trim());

  const want = typeof name === 'string' ? name.trim().toLowerCase() : '';
  if (!want) return { ok: false, reason: 'UNKNOWN', names };

  const hits = named.filter(d => d.name.trim().toLowerCase() === want);
  const [only] = hits;
  if (hits.length === 1 && only) return { ok: true, desktop: only };
  // Two boards of one name is a coin toss, which §14 already refuses for the
  // other direction. Saying so is what lets a person fix it.
  return { ok: false, reason: hits.length > 1 ? 'AMBIGUOUS' : 'UNKNOWN', names };
}

/**
 * What « Open the Dev desktop » (doc 131) will do, read from the same lookup
 * the press uses. 🚨 Two boards of that name is `ambiguous`, never `create`:
 * read as « none », every press added one more « Dev ».
 */
export function namedDesktopAction<T extends RoutableDesktop>(
  desktops: readonly T[],
  name: string,
  canAdd: boolean,
): 'open' | 'ambiguous' | 'create' | 'full' {
  const found = desktopByName(desktops, name);
  if (found.ok) return 'open';
  if (found.reason === 'AMBIGUOUS') return 'ambiguous';
  return canAdd ? 'create' : 'full';
}
