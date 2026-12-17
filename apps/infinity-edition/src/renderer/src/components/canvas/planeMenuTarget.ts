// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeMenuTarget — did that right-click land on the EMPTY plane, or on
 * something that owns its own menu?
 *
 * Its own module so it can be exercised: the handler that uses it sits in
 * SpatialCanvas, which nothing mounts, and this one line decides whether every
 * widget in the app keeps its right-click.
 *
 * 🚨 A WHITELIST, deliberately. The alternative — "not a widget, not an
 * ornament, not an input, not an iframe…" — is a list that has to be right about
 * everything that exists now AND everything added later, and the cost of missing
 * an entry is the board's menu opening on top of a text field. With a whitelist,
 * an unrecognized target simply keeps its own behaviour, which is the safe way to
 * be wrong.
 *
 * The plane is three things and no more: the canvas box itself, the pan surface
 * laid over it while the canvas is unlocked, and the space-held pan surface that
 * covers everything for as long as the key is down.
 */

/**
 * Where the menu was opened.
 *
 * It lives HERE and not in CanvasPlaneMenu because the menu sits behind a lazy
 * boundary (it mounts on a gesture and nothing else), and a `import type` from
 * SpatialCanvas would be erased at compile time but is still an edge the boot
 * drift test walks. The predicate's module is eager and weighs nothing.
 */
export interface PlaneMenuAt {
  /** Screen px — the menu portals out of the scaled plane. */
  screen: { x: number; y: number };
  /** World px — where whatever is added goes. */
  world: { x: number; y: number };
}

/** Marks the two pan surfaces in SpatialCanvas (kept in sync with the JSX). */
export const PLANE_SURFACE_SELECTOR = '[data-canvas-pan-surface], [data-canvas-space-pan]';

export function isPlaneTarget(target: unknown, canvasEl: Element | null): boolean {
  if (!(target instanceof Element)) return false;
  if (canvasEl && target === canvasEl) return true;
  return Boolean(target.closest(PLANE_SURFACE_SELECTOR));
}
