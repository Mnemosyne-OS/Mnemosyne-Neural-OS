// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockAddRoom — when the dock's ⊕ « Add widgets » may show.
 *
 * The ⊕ is offered only where it fits: the dock's free room along its axis must
 * hold one more button. A full dock (it scrolls) never grows it, because a
 * button that pushes the last icon out of sight is a button that hides an app.
 *
 * Measured on the LAYOUT box (`offsetWidth`/`offsetHeight`): the lens swells
 * icons with a transform, which a layout box ignores, so a swollen icon under
 * the pointer does not count as taken room.
 */

/** The room one more dock button takes: 36 px button + the 4 px drop zone beside it. */
export const DOCK_ADD_SLOT_PX = 40;

/** The ⊕'s own id, also its `data-nav-item`. */
export const DOCK_ADD_ID = 'dock-add-widgets';

/**
 * The free room inside the dock along its axis, in px: its content box minus
 * every child but the alignment spacers (they only fill free room) and the ⊕
 * itself (the question is whether it fits, so it must not count against itself).
 */
export function dockFreeRoom(dock: HTMLElement, vertical: boolean): number {
  const cs = getComputedStyle(dock);
  const px = (v: string): number => Number.parseFloat(v) || 0;
  const inner = vertical
    ? dock.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom)
    : dock.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight);
  let used = 0;
  for (const child of Array.from(dock.children) as HTMLElement[]) {
    if (child.hasAttribute('data-dock-spacer')) continue;
    if (child.getAttribute('data-nav-item') === DOCK_ADD_ID) continue;
    used += vertical ? child.offsetHeight : child.offsetWidth;
  }
  return inner - used;
}

/** True when the dock can hold the ⊕ without scrolling. */
export function dockHasRoomForAdd(dock: HTMLElement, vertical: boolean): boolean {
  return dockFreeRoom(dock, vertical) >= DOCK_ADD_SLOT_PX;
}

/**
 * The span the icons occupy along the dock's axis, from the start of the first
 * entry to the end of the last one, gaps between icons included. Spacers and
 * the ⊕ are not icons. `null` when the dock holds no icon.
 */
export function dockIconsSpan(dock: Element, vertical: boolean): { start: number; end: number } | null {
  let start = Infinity;
  let end = -Infinity;
  for (const child of Array.from(dock.children)) {
    if (child.hasAttribute('data-dock-spacer')) continue;
    if (child.getAttribute('data-nav-item') === DOCK_ADD_ID) continue;
    const r = child.getBoundingClientRect();
    const a = vertical ? r.top : r.left;
    const b = vertical ? r.bottom : r.right;
    if (b <= a) continue; // a zone with no size (a drop zone at rest) is no icon
    start = Math.min(start, a);
    end = Math.max(end, b);
  }
  return start < end ? { start, end } : null;
}

/**
 * True when the pointer is over an EMPTY spot of the dock: OUTSIDE the whole
 * zone of the icons. The zone is one block, gaps between icons included, so
 * the ⊕ never pops up while the pointer travels along the icons. The ⊕ itself
 * counts as empty, so moving onto it keeps it.
 */
export function isEmptyDockSpot(
  target: EventTarget | null,
  pointer: { x: number; y: number },
  dock: Element,
  vertical: boolean,
): boolean {
  if (target instanceof Element && target.closest(`[data-nav-item="${DOCK_ADD_ID}"]`)) return true;
  const span = dockIconsSpan(dock, vertical);
  if (!span) return true;
  const at = vertical ? pointer.y : pointer.x;
  return at < span.start || at > span.end;
}
