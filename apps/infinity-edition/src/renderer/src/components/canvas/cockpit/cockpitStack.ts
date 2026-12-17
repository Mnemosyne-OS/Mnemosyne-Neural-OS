// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitStack.ts — which cards belong on THIS desktop, and in what order.
 *
 * Tony, 2026-09-11, looking at a plane of overlapping cards: « les autres
 * taches conv je veux pas les voir tout le temps, si 50 agents ya plus de place
 * sur l'ecran ». Scattered cards do not scale past a handful, and a cockpit
 * that has to be tidied by hand is not a cockpit.
 *
 * So a card that is PINNED belongs to the desktop bound to its project
 * (`desktopProject`), and the desktop shows those in one ordered column. A card
 * the human UNPINNED is loose: it keeps its own position, follows across every
 * desktop, and is how one important task stays in sight.
 *
 * 🚨 This module decides membership and ORDER only. It computes no geometry:
 * cards have wildly different heights — folded to one line, or carrying six
 * documents — and a column of stacked boxes is something CSS measures and
 * arithmetic guesses.
 *
 * @module components/canvas/cockpit/cockpitStack
 */
import type { PinnedCard } from './cockpitStore';
import {
  projectKeyOf, desktopForProject, projectLabel, showsUnroutedCards, type RoutableDesktop,
} from '../desktops/desktopProject';

/**
 * When this card's session began, as a sortable number.
 *
 * 🎭 A card with no readable start sorts LAST rather than first. `Date.parse`
 * of nothing is NaN, and NaN in a comparator silently scrambles the whole list
 * — the column would reorder itself between renders with nothing to blame.
 */
function startedMs(entry: PinnedCard): number {
  const raw = entry.card.stats?.startedAt;
  if (typeof raw !== 'string') return Number.POSITIVE_INFINITY;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
}

/**
 * The desktop this card lives on: what the session ASKED for, else what its
 * project is bound to, else nowhere.
 *
 * 🚨 Two facts, not one, and the order matters. A session says « put your
 * cards on Dev » for this conversation; a board LEARNS a project from the
 * first card dropped on it and answers for every future session of that repo.
 * Merging them would let one throwaway instruction re-marry a board to
 * something else for good (field, 2026-09-21: a board named « SEO » already
 * answers for the whole monorepo, learned exactly that way).
 *
 * 🎭 A requested board that no longer exists falls back to the project
 * binding rather than sending the card nowhere. A board can be deleted while
 * a session runs, and a card that vanishes for that reason is a card nobody
 * can explain — the same failure {@link unrouted} exists to prevent.
 */
export function homeDesktopIdOf<T extends RoutableDesktop>(
  entry: PinnedCard,
  desktops: readonly T[],
): string | null {
  const asked = entry.pin.desktopId;
  if (asked && desktops.some(d => d.id === asked)) return asked;
  return desktopForProject(desktops, projectKeyOf(entry.card.tree))?.id ?? null;
}

/**
 * The cards anchored to `desktopId`, oldest first — the order they arrived in.
 *
 * A card whose project no desktop answers for is in NOBODY's column. That is
 * deliberate: it is the state that will make it ask where it belongs, and
 * dropping it into the desktop the human happens to be looking at would answer
 * that question wrongly and silently.
 */
export function anchoredHere<T extends RoutableDesktop>(
  entries: readonly PinnedCard[],
  desktops: readonly T[],
  desktopId: string | null,
): PinnedCard[] {
  if (!desktopId) return [];
  return entries
    .filter(e => homeDesktopIdOf(e, desktops) === desktopId)
    // Stable on equal timestamps: two sessions can start in the same
    // millisecond, and a column that shuffles on every publish is worse than a
    // column in an arbitrary but steady order.
    .sort((a, b) => startedMs(a) - startedMs(b) || a.key.localeCompare(b.key));
}

/**
 * The cards no desktop has claimed that THIS desktop shows, oldest first.
 *
 * These are not an error state — a project nobody bound yet, and a session with
 * no working tree at all (doc 93 counted 91 of 288 carrying neither project nor
 * branch), both land here. Somewhere has to show them, or a card can arrive and
 * be invisible with nothing saying why.
 *
 * 🚨 Somewhere, not EVERYWHERE. Drawing them on every board is what this used to
 * do, and it stops being right the moment the boards are kept by trade or by
 * client rather than by repo: those desktops can never be bound to a project
 * (no git root), so every homeless card was drawn on all of them at once —
 * « si 50 agents y a plus de place sur l'écran ». `desktopId` is what makes the
 * answer per-desktop, and {@link showsUnroutedCards} is the one place that
 * decides it — an opt-OUT, so this returns them until a human says otherwise
 * about THAT board.
 *
 * 🪤 The gate lives HERE and not only in {@link stackFor} on purpose: a second
 * surface calling this directly (a far-view count, a badge) would otherwise
 * disagree with the plane about how many cards there are, on the same board at
 * the same second.
 */
export function unrouted<T extends RoutableDesktop>(
  entries: readonly PinnedCard[],
  desktops: readonly T[],
  desktopId: string | null,
): PinnedCard[] {
  if (!showsUnroutedCards(desktops, desktopId)) return [];
  return entries
    .filter(e => !homeDesktopIdOf(e, desktops))
    .sort((a, b) => startedMs(a) - startedMs(b) || a.key.localeCompare(b.key));
}

/** Where a card belongs, in the two words a human needs. */
export interface CardBelonging {
  /** The desktop that answers for its project, or null when none does yet. */
  desktop: string | null;
  /** The project itself, as a label — the tail of the path, never the path. */
  project: string;
}

/**
 * Which desktop this card belongs to.
 *
 * 🚨 Asked of the FLOATING card, not of the anchored one. A card on a board is
 * already standing on its answer; a card that follows the human across every
 * desktop is the one that cannot say where it came from — Tony, 2026-09-11:
 * « faudra juste intégrer son placement dans quel dashboard dans la tuile ».
 *
 * 🎭 Three answers, not two. A card with no project at all returns null and
 * prints nothing (there is no question to answer). A card whose project no
 * desktop claims returns the PROJECT with a null desktop, which is a state of
 * its own and the thing worth seeing: it is what can still be anchored.
 */
export function belongingOf<T extends RoutableDesktop>(
  entry: PinnedCard,
  desktops: readonly T[] | undefined,
): CardBelonging | null {
  const key = projectKeyOf(entry.card.tree);
  const project = projectLabel(key);
  if (!project) return null;
  const home = (desktops ?? []).find(d => d.id === homeDesktopIdOf(entry, desktops ?? [])) ?? null;
  // An unnamed desktop answers for the project but names nothing, so it is not
  // a label — reporting an empty chip would read as a rendering fault.
  const name = home?.name.trim() ? home.name.trim() : null;
  return { desktop: name, project };
}

/**
 * The project this card could teach the board, or null when the offer would be
 * a lie.
 *
 * 🚨 Asked BEFORE the item is drawn, not after the click. `learnProject`
 * refuses a desktop that already answers for a project and a project another
 * desktop already answers for — so offering anyway would put a control on a
 * card that does nothing, and a control that does nothing reads as broken. This
 * one decides where every future card of the project lands, which is not a
 * place to be approximate.
 */
export function bindableProject<T extends RoutableDesktop>(
  entry: PinnedCard,
  desktops: readonly T[] | undefined,
  desktopId: string | null | undefined,
): string | null {
  if (!desktops || !desktopId) return null;
  const key = projectKeyOf(entry.card.tree);
  if (!key) return null;
  const here = desktops.find(d => d.id === desktopId);
  // A board that already answers for something does not change allegiance, and
  // a board that does not exist answers for nothing.
  if (!here || here.project) return null;
  // Two desktops on one project would make routing a coin toss.
  if (desktopForProject(desktops, key)) return null;
  return key;
}

/**
 * Everything an anchored column needs, in one pass.
 *
 * Returned together because the two lists answer one question between them, and
 * computing them separately is how they drift into overlapping.
 *
 * ⚠️ They are DISJOINT but no longer exhaustive: a card is in at most one of
 * them. A homeless card on a desktop that hides them is in NEITHER, which is
 * the point of the switch — so nothing downstream may treat
 * `anchored.length + unrouted.length` as the number of pinned cards.
 */
export function stackFor<T extends RoutableDesktop>(
  entries: readonly PinnedCard[],
  desktops: readonly T[],
  desktopId: string | null,
): { anchored: PinnedCard[]; unrouted: PinnedCard[] } {
  return {
    anchored: anchoredHere(entries, desktops, desktopId),
    unrouted: unrouted(entries, desktops, desktopId),
  };
}
