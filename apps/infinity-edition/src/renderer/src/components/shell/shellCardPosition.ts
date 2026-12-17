// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shellCardPosition.ts — where the human put the card, and how it stays reachable.
 *
 * Tony: "cette modale on la pose où l'on veut". Which introduces the one way a
 * movable panel is lost forever: dropped near an edge, then the window is
 * resized smaller, and it is off-screen with no way to grab it back. Every
 * rule here exists to make that impossible, and they are pure so a test holds
 * them rather than a careful reviewer.
 */

/** Persisted separately from the card's other prefs: this one is a geometry. */
export const CARD_POSITION_KEY = 'mnemo.workCard.position';

export interface CardPosition {
  /** Left edge, in px from the viewport's left. */
  x: number;
  /** Top edge, in px from the viewport's top. */
  y: number;
}

export interface Viewport { width: number; height: number }

export interface CardBox { width: number; height: number }

/**
 * How much of the card must stay on screen, in px.
 *
 * Not the whole card: dragging it mostly off the side is a legitimate way to
 * tuck it away. But its drag handle lives in the header strip, so enough of
 * that strip has to remain grabbable.
 */
export const MIN_VISIBLE_PX = 120;

/** The header strip's height, which must never go under the title bar. */
export const HANDLE_HEIGHT_PX = 34;

/**
 * Pull a position back inside the window.
 *
 * Applied on drop AND on every resize: a position that was fine in a maximised
 * window is off-screen in a restored one, and the card would be unreachable
 * with no gesture left to fix it.
 */
export function clampPosition(pos: CardPosition, view: Viewport, box: CardBox, topLimit = 0): CardPosition {
  const maxX = Math.max(0, view.width - MIN_VISIBLE_PX);
  const minX = Math.min(0, MIN_VISIBLE_PX - box.width);
  // The card may hang off either side, but never so far that the handle is gone.
  const x = Math.max(minX, Math.min(maxX, pos.x));
  // Vertically it stays fully reachable: the handle is at the TOP of the card,
  // so letting it go above the chrome puts the only grabbable strip under a bar
  // that swallows the pointer.
  const maxY = Math.max(topLimit, view.height - HANDLE_HEIGHT_PX);
  const y = Math.max(topLimit, Math.min(maxY, pos.y));
  return { x, y };
}

/** Read a stored position, refusing anything that is not two finite numbers. */
export function readCardPosition(store: Pick<Storage, 'getItem'> | null): CardPosition | null {
  try {
    const raw = store?.getItem(CARD_POSITION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CardPosition>;
    if (typeof parsed.x !== 'number' || typeof parsed.y !== 'number') return null;
    if (!Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null;
    return { x: parsed.x, y: parsed.y };
  } catch {
    // A corrupt geometry falls back to the default placement, which is always
    // on screen. Never a thrown render.
    return null;
  }
}

export function writeCardPosition(store: Pick<Storage, 'setItem' | 'removeItem'> | null, pos: CardPosition | null): void {
  try {
    if (pos === null) store?.removeItem(CARD_POSITION_KEY);
    else store?.setItem(CARD_POSITION_KEY, JSON.stringify(pos));
  } catch {
    // Storage can throw outright. A remembered position is a convenience.
  }
}
