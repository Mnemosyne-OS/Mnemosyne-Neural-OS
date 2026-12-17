// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeColumn.ts — the two moments a plane card gets a place: its first paint,
 * and "tidy everything".
 *
 * Pure but for one DOM read (the measure), so both are testable with a fake
 * root and neither knows React. The plane layer owns the WHEN (a card with no
 * place drawn for the first time, the arrange event) and the camera it hands
 * over; this file owns the arithmetic, on top of {@link planeColumnLayout}.
 *
 * 🚨 A card's height is READ from the DOM once it is painted, never guessed
 * twice. An agent card carries a title, a state chip, up to nine lines and a
 * row of buttons; a folded one is one line. The constant the arrival rule
 * used to step by was a third of the first and twice the second, and both
 * errors showed on the board: cards on top of each other, or a hole between
 * them. What is not painted yet keeps the estimate — for exactly one paint.
 *
 * @module components/canvas/cockpit/planeColumn
 */
import type { PinnedCard } from './cockpitStore';
import { planeColumnLayout, type PlacedCard } from './cockpitModel';
import { ORNAMENT_ROOT_ATTR } from '../ornaments/ornamentSelection';

/** The ornament id the plane layer gives a card — one place, read by both. */
export function cardOrnamentId(key: string): string {
  return `cockpit-${key}`;
}

/** What the measure needs from the DOM, so a test can hand it a fake root. */
export interface MeasureRoot {
  querySelectorAll(selector: string): ArrayLike<{
    getAttribute(name: string): string | null;
    getBoundingClientRect(): { height: number };
  }>;
}

/**
 * The painted height of every card the root holds, in WORLD units, by key.
 *
 * Screen height over the zoom: the card is painted inside the world transform
 * and its own `scale`, and the rect carries both. A card that is not in the
 * DOM, or whose rect reads 0 (not laid out — jsdom, a hidden board), is
 * simply not in the map: 🎭 absent, never 0, so the caller falls back to the
 * estimate instead of stacking on nothing.
 */
export function measureCardHeights(
  root: MeasureRoot,
  zoom: number,
): Map<string, number> {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const out = new Map<string, number>();
  const nodes = root.querySelectorAll(`[${ORNAMENT_ROOT_ATTR}^="cockpit-"]`);
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (!node) continue;
    const id = node.getAttribute(ORNAMENT_ROOT_ATTR);
    if (!id || !id.startsWith('cockpit-')) continue;
    const h = node.getBoundingClientRect().height / z;
    if (!Number.isFinite(h) || h <= 0) continue;
    out.set(id.slice('cockpit-'.length), h);
  }
  return out;
}

function asPlaced(card: PinnedCard, heights: ReadonlyMap<string, number>): PlacedCard {
  const h = heights.get(card.key);
  return h === undefined ? { x: card.pin.x, y: card.pin.y } : { x: card.pin.x, y: card.pin.y, h };
}

/**
 * Where the cards that have no place yet go: below the cards already on the
 * board, in the order given, against the camera given.
 *
 * The placed cards are OBSTACLES — an arrival never moves what is there. The
 * arrivals themselves are not painted yet, so they carry no height and the
 * rule steps by its estimate; the next arrival after their paint measures
 * them.
 */
export function placeArrivals(
  pending: ReadonlyArray<PinnedCard>,
  placed: ReadonlyArray<PinnedCard>,
  heights: ReadonlyMap<string, number>,
  pan: { x: number; y: number },
  zoom: number,
  viewport: { w: number; h: number },
): Record<string, { x: number; y: number }> {
  if (pending.length === 0) return {};
  return planeColumnLayout(
    pending.map(c => ({ key: c.key, h: heights.get(c.key) })),
    placed.map(c => asPlaced(c, heights)),
    pan, zoom, viewport,
  );
}

/**
 * Where "tidy everything" puts the board's cards: the column, from the top of
 * the current view, in the order given (the stack's own order — a session's
 * cards by start time).
 *
 * 🚨 A FROZEN card does not move (the freeze is the geometry, doc 119) and the
 * column flows around it. Everything else is laid out from scratch: a tidy
 * that respected the old places would not be a tidy.
 */
export function tidyBoard(
  cards: ReadonlyArray<PinnedCard>,
  heights: ReadonlyMap<string, number>,
  pan: { x: number; y: number },
  zoom: number,
  viewport: { w: number; h: number },
): Record<string, { x: number; y: number }> {
  const frozen = cards.filter(c => c.pin.locked);
  const loose = cards.filter(c => !c.pin.locked);
  if (loose.length === 0) return {};
  return planeColumnLayout(
    loose.map(c => ({ key: c.key, h: heights.get(c.key) })),
    frozen.map(c => asPlaced(c, heights)),
    pan, zoom, viewport,
  );
}
