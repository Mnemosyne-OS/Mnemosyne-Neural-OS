// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureQuickButtonPosition — where the quick button sits, and the rule that
 * tells a drag from a click.
 *
 * Kept out of GestureQuickButton.tsx: a .tsx exporting both a component and
 * functions is the pair React Fast Refresh refuses.
 *
 * The position is a per-viewer convenience, so it lives in localStorage (each
 * read and write guarded: the accessor itself can throw).
 *
 * @module components/canvas/gesture/gestureQuickButtonPosition
 */

/** Diameter of the button, in CSS px. */
export const QUICK_BUTTON_SIZE = 64;
/** Space kept between the button and the window edge. */
export const QUICK_BUTTON_MARGIN = 8;
/** A press that travels less than this is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 5;

/** localStorage key of the spot the button was dropped on, per viewer. */
export const QUICK_BUTTON_POS_KEY = 'mnemo:gesture-quick-button-pos';

/** Top-left corner of the button, in viewport px. */
export interface QuickButtonPos {
  x: number;
  y: number;
}

/**
 * Where the button sits when nobody has moved it: right edge, mid-height,
 * stepping over the rail when it is docked on the right.
 */
export function defaultQuickButtonPos(viewW: number, viewH: number, rightInset = 0): QuickButtonPos {
  return { x: viewW - QUICK_BUTTON_SIZE - 20 - rightInset, y: (viewH - QUICK_BUTTON_SIZE) / 2 };
}

/**
 * Keeps the whole button inside the window. A window made smaller than where
 * the button was put must not leave it out of reach — the button is the way
 * back in to the gestures.
 */
export function clampQuickButtonPos(pos: QuickButtonPos, viewW: number, viewH: number): QuickButtonPos {
  const maxX = Math.max(QUICK_BUTTON_MARGIN, viewW - QUICK_BUTTON_SIZE - QUICK_BUTTON_MARGIN);
  const maxY = Math.max(QUICK_BUTTON_MARGIN, viewH - QUICK_BUTTON_SIZE - QUICK_BUTTON_MARGIN);
  return {
    x: Math.min(maxX, Math.max(QUICK_BUTTON_MARGIN, pos.x)),
    y: Math.min(maxY, Math.max(QUICK_BUTTON_MARGIN, pos.y)),
  };
}

/**
 * The stored position, or null when there is none or it cannot be read.
 * 🎭 An unreadable value is absent, never a made-up corner.
 */
export function parseQuickButtonPos(raw: string | null): QuickButtonPos | null {
  if (raw === null) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (typeof o?.x !== 'number' || typeof o?.y !== 'number') return null;
    if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) return null;
    return { x: o.x, y: o.y };
  } catch {
    // A hand-edited or truncated value: treated as "never moved", said in the log.
    console.warn('[GESTURE QUICK] stored button position is unreadable, using the default.');
    return null;
  }
}

/** The stored spot, or null when there is none or storage cannot be read. */
export function loadQuickButtonPos(): QuickButtonPos | null {
  try {
    return parseQuickButtonPos(window.localStorage.getItem(QUICK_BUTTON_POS_KEY));
  } catch (err) {
    console.warn('[GESTURE QUICK] could not read the button position:', err);
    return null;
  }
}

/** Keeps the spot for the next session. A failed write only logs. */
export function saveQuickButtonPos(pos: QuickButtonPos): void {
  try {
    window.localStorage.setItem(QUICK_BUTTON_POS_KEY, JSON.stringify(pos));
  } catch (err) {
    // Not fatal: the button stays where it was dropped for this session.
    console.warn('[GESTURE QUICK] could not save the button position:', err);
  }
}

/** True once a press has travelled far enough to be a drag. */
export function isDrag(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;
}
