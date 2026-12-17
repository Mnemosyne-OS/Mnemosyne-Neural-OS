// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbHelpPlacement — where the called orb and her help card may sit, and where
 * the card goes (doc 159 §12).
 *
 * Field 2026-10-15 (Tony's capture): the card sat at the bottom centre, on the
 * rail's buttons, and « tout est bloqué ». Two causes, one rule:
 *
 * - The card went below her when she had no room above, down to the window's
 *   edge, over a rail docked at the bottom.
 * - Her own live box (440 × 560) is pushed back inside the WINDOW: at the bottom
 *   centre its lower edge IS the window's, so her answer sat on the rail too.
 *
 * The rule: both live in the FREE area, the window minus the title bar (a drag
 * region, a press there moves the window) and minus the rail's band on its edge
 * (counted collapsed too, it slides back over that band on hover). Geometry
 * and not a z-index: the orb is portaled to <body>, the rail lives in the
 * shell, and nothing promises the rail's 11000 is compared with her 9200.
 *
 * The card sits BESIDE her box (left first: a window she opens lands in the
 * right half on an empty desktop, doc 159 §7), above or below only when no side
 * has its width. Dragged, it keeps the place the person left it; drawn, that
 * place is pushed off her box, so her answer is never under it. The push is
 * never saved: she moves, the person's choice does not.
 *
 * Pure, kept out of SummonedOrb.tsx (Fast Refresh: a component file exports a
 * component and nothing else).
 *
 * @module shell/floatingOrb/orbHelpPlacement
 */
import { stackTopPx } from '../shellCardStackTop';
import { railInset } from '../../canvas/gesture/gestureOverlayPlacement';
import type { NavSide } from '../../../theme/useNavSide';

export interface PlaceBox { x: number; y: number; width: number; height: number }

/** The help card's width: narrower than her live box (440). */
export const HELP_CARD_W = 320;
/**
 * The card's height when it is not measured (always: nothing here reads the
 * DOM). Its tallest content is about 390 px; a shorter card simply ends
 * earlier, a taller one scrolls inside the room it was given.
 */
export const HELP_CARD_EST_H = 400;
/** Under this much room, a place above or below her is no place for the card. */
export const HELP_CARD_MIN_H = 120;
/** Between the card and the free area's edges. */
export const HELP_CARD_MARGIN = 12;
/** Between the card and her box. */
export const HELP_CARD_GAP = 12;
/** Pointer travel before a press on the card's header is a drag (a click moves nothing). */
export const HELP_CARD_DRAG_PX = 4;

/** Where the card is drawn: its top-left, and the most it may grow downwards. */
export interface HelpCardPlace { x: number; y: number; maxHeight: number }

/**
 * The window minus the chrome the orb and her card must never sit on: the
 * title bar with its breathing room on top (stackTopPx, which also counts a
 * rail docked at the top), and the rail's band on whichever edge it is docked.
 *
 * @param view - The window's inner size
 * @param navSide - The edge the rail is docked to
 */
export function orbFreeArea(view: { w: number; h: number }, navSide: NavSide): PlaceBox {
  const x = railInset(navSide, 'left');
  const y = stackTopPx(navSide);
  return {
    x,
    y,
    width: Math.max(0, view.w - x - railInset(navSide, 'right')),
    height: Math.max(0, view.h - y - railInset(navSide, 'bottom')),
  };
}

function overlaps(a: PlaceBox, b: PlaceBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The inner bounds a card's top-left may take in the free area. */
function bounds(free: PlaceBox) {
  const tall = Math.min(HELP_CARD_EST_H, Math.max(0, free.height - HELP_CARD_MARGIN * 2));
  const left = free.x + HELP_CARD_MARGIN;
  const top = free.y + HELP_CARD_MARGIN;
  return {
    left,
    top,
    right: Math.max(left, free.x + free.width - HELP_CARD_MARGIN - HELP_CARD_W),
    bottom: Math.max(top, free.y + free.height - HELP_CARD_MARGIN - tall),
    floor: free.y + free.height - HELP_CARD_MARGIN,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * A top-left kept inside the free area: the whole card's width, and its usual
 * height when the area has it. What a drag shows, and what a release saves.
 */
export function clampHelpCard(p: { x: number; y: number }, free: PlaceBox): { x: number; y: number } {
  const b = bounds(free);
  return { x: Math.round(clamp(p.x, b.left, b.right)), y: Math.round(clamp(p.y, b.top, b.bottom)) };
}

/** The card never grows past the free area's floor: under it is the rail. */
function toPlace(p: { x: number; y: number }, free: PlaceBox, maxHeight?: number): HelpCardPlace {
  const room = bounds(free).floor - p.y;
  return { x: p.x, y: p.y, maxHeight: Math.max(0, Math.round(maxHeight === undefined ? room : Math.min(maxHeight, room))) };
}

/**
 * Beside her box, left then right, its top on hers; then above, then below,
 * when the card has at least {@link HELP_CARD_MIN_H} there. null when none of
 * the four is clear of her (a window too small for both).
 */
function besideOrb(orb: PlaceBox, free: PlaceBox): HelpCardPlace | null {
  const b = bounds(free);
  const y = Math.round(clamp(orb.y, b.top, b.bottom));
  const leftX = orb.x - HELP_CARD_GAP - HELP_CARD_W;
  if (leftX >= b.left) return toPlace({ x: Math.round(leftX), y }, free);
  const rightX = orb.x + orb.width + HELP_CARD_GAP;
  if (rightX <= free.x + free.width - HELP_CARD_MARGIN - HELP_CARD_W) return toPlace({ x: Math.round(rightX), y }, free);
  const x = Math.round(clamp(orb.x + orb.width / 2 - HELP_CARD_W / 2, b.left, b.right));
  const above = orb.y - HELP_CARD_GAP - b.top;
  if (above >= HELP_CARD_MIN_H) {
    const h = Math.min(HELP_CARD_EST_H, above);
    return toPlace({ x, y: Math.round(orb.y - HELP_CARD_GAP - h) }, free, h);
  }
  const belowY = orb.y + orb.height + HELP_CARD_GAP;
  if (b.floor - belowY >= HELP_CARD_MIN_H) return toPlace({ x, y: Math.round(belowY) }, free);
  return null;
}

/**
 * A saved place that lands on her box, moved the shortest way off it: to her
 * left or right at its height, or above or below her at its column. Each move
 * stays in the free area; one that would still touch her is not offered.
 */
function pushedOff(p: { x: number; y: number }, orb: PlaceBox, free: PlaceBox): HelpCardPlace | null {
  const b = bounds(free);
  const tall = Math.min(HELP_CARD_EST_H, b.floor - b.top);
  const candidates = [
    { x: orb.x - HELP_CARD_GAP - HELP_CARD_W, y: p.y },
    { x: orb.x + orb.width + HELP_CARD_GAP, y: p.y },
    { x: p.x, y: orb.y - HELP_CARD_GAP - tall },
    { x: p.x, y: orb.y + orb.height + HELP_CARD_GAP },
  ]
    .map(c => clampHelpCard(c, free))
    .filter(c => !overlaps({ x: c.x, y: c.y, width: HELP_CARD_W, height: Math.min(tall, b.floor - c.y) }, orb))
    .sort((a, c) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(c.x - p.x, c.y - p.y));
  return candidates[0] ? toPlace(candidates[0], free) : null;
}

/**
 * Where the help card is drawn.
 *
 * - No saved place: beside her box (see {@link besideOrb}).
 * - A saved place: kept, inside the free area, and pushed off her box when she
 *   now covers it (she was moved, or she grew from rest to a conversation).
 * - Neither clear of her (a window too small for both): her column, at the top
 *   of the free area, and the card scrolls in what is left above her (never
 *   less than {@link HELP_CARD_MIN_H}, so on such a window it may touch her).
 *
 * @param orb - Her box, in window pixels, as drawn
 * @param saved - The top-left the person left the card at, or null
 */
export function placeHelpCard(free: PlaceBox, orb: PlaceBox, saved: { x: number; y: number } | null): HelpCardPlace {
  if (saved) {
    const kept = clampHelpCard(saved, free);
    const b = bounds(free);
    const card = { x: kept.x, y: kept.y, width: HELP_CARD_W, height: Math.min(HELP_CARD_EST_H, b.floor - kept.y) };
    if (!overlaps(card, orb)) return toPlace(kept, free);
    const moved = pushedOff(kept, orb, free);
    if (moved) return moved;
  }
  const beside = besideOrb(orb, free);
  if (beside) return beside;
  const b = bounds(free);
  const x = Math.round(clamp(orb.x + orb.width / 2 - HELP_CARD_W / 2, b.left, b.right));
  return toPlace({ x, y: b.top }, free, Math.max(HELP_CARD_MIN_H, orb.y - HELP_CARD_GAP - b.top));
}
