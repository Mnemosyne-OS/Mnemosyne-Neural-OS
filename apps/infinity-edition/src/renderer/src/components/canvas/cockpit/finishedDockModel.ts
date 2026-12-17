// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * finishedDockModel — the pure half of the "finished cards" control (doc 110).
 *
 * Tony, 2026-09-26: « je cherche plus à les retrouver car elles sont
 * généralement éparpillées ». The old pill only knew how to close them. This
 * control is a NAVIGATOR first: a small square that says how many are done,
 * a list that says WHERE each one is, and a press that takes the camera there
 * — switching desktop when the card lives on another board.
 *
 * ⚠️ Imports nothing that draws: the dock, the layer and their tests all read
 * this, and a module that exports values AND a component is the Fast Refresh
 * mixed-export trap.
 */
import type { PinnedCard } from './cockpitStore';
import { stackFor, homeDesktopIdOf } from './cockpitStack';
import type { RoutableDesktop } from '../desktops/desktopProject';

/** Where the control sits on screen. Six spots: the three of each edge. */
export type DockPosition =
  | 'top-left' | 'top-center' | 'top-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right';

/** Row-major, top edge first: the order the picker draws them in. */
export const DOCK_POSITIONS: readonly DockPosition[] = [
  'top-left', 'top-center', 'top-right',
  'bottom-left', 'bottom-center', 'bottom-right',
];

/** Where the pill always was, so nobody finds it moved after an update. */
export const DEFAULT_DOCK_POSITION: DockPosition = 'top-center';
export const DOCK_POSITION_KEY = 'mnemo:cockpit-finished-dock-position';
export const DOCK_POSITION_EVENT = 'mnemo:cockpit-finished-dock-position';

/** Anything unreadable is the default, never a position nobody chose. */
export function parseDockPosition(raw: unknown): DockPosition {
  return DOCK_POSITIONS.includes(raw as DockPosition) ? raw as DockPosition : DEFAULT_DOCK_POSITION;
}

/**
 * A spot the person DRAGGED the dock to: the folded square's top-left corner,
 * in pixels of the canvas. Tony, 2026-09-26: « on peut la déplacer où l'on
 * veut non ? » — the six spots stay as one-press shortcuts.
 */
export interface DockFree { x: number; y: number }
export type DockPlacement = DockPosition | DockFree;

export function isFreePlacement(p: DockPlacement): p is DockFree {
  return typeof p !== 'string';
}

/**
 * A stored placement: a preset name, or `{"x":…,"y":…}` for a dragged one.
 * 🎭 A dragged spot with a non-finite coordinate is not a spot — it falls back
 * to the default rather than painting the dock at NaN, i.e. nowhere.
 */
export function parseDockPlacement(raw: unknown): DockPlacement {
  if (typeof raw === 'string' && raw.startsWith('{')) {
    try {
      const v = JSON.parse(raw) as { x?: unknown; y?: unknown };
      if (typeof v.x === 'number' && typeof v.y === 'number' && Number.isFinite(v.x) && Number.isFinite(v.y)) {
        return { x: v.x, y: v.y };
      }
    } catch (err) {
      console.warn('[cockpit] unreadable dock position, back to the default:', err);
    }
    return DEFAULT_DOCK_POSITION;
  }
  return parseDockPosition(raw);
}

export function serializeDockPlacement(p: DockPlacement): string {
  return isFreePlacement(p) ? JSON.stringify({ x: Math.round(p.x), y: Math.round(p.y) }) : p;
}

/**
 * Keeps the whole square on screen — a window made smaller since the drag
 * must not leave the only way to the finished cards past its edge.
 * 🎭 An unmeasured viewport (0 × 0) is not a tiny screen: the spot is kept.
 */
export function clampDock(p: DockFree, size: number, viewport: { w: number; h: number }): DockFree {
  if (viewport.w <= 0 || viewport.h <= 0) return p;
  return {
    x: Math.min(Math.max(p.x, 0), Math.max(0, viewport.w - size)),
    y: Math.min(Math.max(p.y, 0), Math.max(0, viewport.h - size)),
  };
}

/**
 * Which way the unfolded list grows from the square: away from the nearest
 * edges, so a dock dropped in a corner opens INTO the screen and never off it.
 */
export interface DockOrientation { v: 'down' | 'up'; h: 'left' | 'center' | 'right' }

export function orientationOf(p: DockPlacement, size: number, viewport: { w: number; h: number }): DockOrientation {
  if (!isFreePlacement(p)) {
    const [v, h] = p.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
    return { v: v === 'top' ? 'down' : 'up', h };
  }
  if (viewport.w <= 0 || viewport.h <= 0) return { v: 'down', h: 'left' };
  const cx = p.x + size / 2;
  const cy = p.y + size / 2;
  return {
    v: cy > viewport.h / 2 ? 'up' : 'down',
    h: cx < viewport.w / 3 ? 'left' : cx > (viewport.w * 2) / 3 ? 'right' : 'center',
  };
}

/**
 * The CSS for a dock whose square sits at `p` — folded (the square itself) or
 * unfolded (the list, anchored on the square's corner that faces the screen).
 */
export function freeAnchorStyle(
  p: DockFree, size: number, viewport: { w: number; h: number }, o: DockOrientation, unfolded: boolean,
): { left?: number; right?: number; top?: number; bottom?: number; transform?: string } {
  if (!unfolded) return { left: p.x, top: p.y };
  const out: ReturnType<typeof freeAnchorStyle> = o.v === 'down'
    ? { top: p.y }
    : { bottom: viewport.h - (p.y + size) };
  if (o.h === 'left') out.left = p.x;
  else if (o.h === 'right') out.right = viewport.w - (p.x + size);
  else { out.left = p.x + size / 2; out.transform = 'translateX(-50%)'; }
  return out;
}

/**
 * Where the square is, read back from a box on screen — the square itself, or
 * the list anchored on it. The inverse of {@link freeAnchorStyle}, so a drag
 * can start from whatever is drawn, preset or not.
 */
export function squareFromBox(
  box: { left: number; top: number; right: number; bottom: number }, size: number, o: DockOrientation, unfolded: boolean,
): DockFree {
  if (!unfolded) return { x: box.left, y: box.top };
  const y = o.v === 'down' ? box.top : box.bottom - size;
  const x = o.h === 'left' ? box.left : o.h === 'right' ? box.right - size : (box.left + box.right) / 2 - size / 2;
  return { x, y };
}

/**
 * The CSS that pins the control to its spot. The margin grows from the
 * distance, like the control itself: at 40 % the person is looking at the
 * whole board, and a control glued to the edge reads as part of the frame.
 */
export function dockAnchorStyle(pos: DockPosition, far: boolean): {
  left?: string | number; right?: number; top?: number; bottom?: number; transform?: string;
} {
  const edge = far ? 18 : 10;
  const [v, h] = pos.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
  const out: ReturnType<typeof dockAnchorStyle> = v === 'top' ? { top: edge } : { bottom: edge };
  if (h === 'left') out.left = edge + 6;
  else if (h === 'right') out.right = edge + 6;
  else { out.left = '50%'; out.transform = 'translateX(-50%)'; }
  return out;
}

/**
 * The next card to go to. No cursor yet = the first one forward, the last one
 * backward; the ends wrap, because stepping through a board is a loop — the
 * person is looking for one card, not walking a line.
 */
export function stepIndex(current: number | null, count: number, dir: 1 | -1): number | null {
  if (count <= 0) return null;
  if (current === null || current < 0 || current >= count) return dir === 1 ? 0 : count - 1;
  return (current + dir + count) % count;
}

/**
 * Where one finished card can be seen.
 *
 * 🎭 Four answers, and `nowhere` is the one that matters: a card pinned to the
 * plane whose project no desktop claims, on a set of desktops that all hide
 * unclaimed cards, is in the store and on NO board. Saying "on this desktop"
 * for it would send the camera to empty space.
 */
export type CardWhere =
  | { kind: 'screen' }
  | { kind: 'here' }
  | { kind: 'desktop'; desktopId: string; name: string }
  | { kind: 'nowhere' };

export function whereOf<T extends RoutableDesktop>(
  entry: PinnedCard,
  desktops: readonly T[] | undefined,
  activeDesktopId: string | null | undefined,
): CardWhere {
  if (entry.pin.level === 'hud') return { kind: 'screen' };
  // No desktops or an unknown active one: the plane layer draws every card
  // (CockpitPlaneLayer's own rule), so this board is where it is.
  if (!desktops || desktops.length === 0 || !activeDesktopId) return { kind: 'here' };
  if (drawnOn(entry, desktops, activeDesktopId)) return { kind: 'here' };

  // Its home first — the board that answers for its project — then any board
  // that happens to draw it (one showing unclaimed cards).
  const home = homeDesktopIdOf(entry, desktops);
  const order = home ? [home, ...desktops.map(d => d.id).filter(id => id !== home)] : desktops.map(d => d.id);
  for (const id of order) {
    if (id === activeDesktopId) continue;
    if (!drawnOn(entry, desktops, id)) continue;
    const d = desktops.find(x => x.id === id);
    return { kind: 'desktop', desktopId: id, name: d?.name.trim() ?? '' };
  }
  return { kind: 'nowhere' };
}

function drawnOn<T extends RoutableDesktop>(entry: PinnedCard, desktops: readonly T[], desktopId: string): boolean {
  const { anchored, unrouted } = stackFor([entry], desktops, desktopId);
  return anchored.length > 0 || unrouted.length > 0;
}

/** The selector that finds a card's box on screen, whichever level it is on. */
export function cardSelector(entry: PinnedCard): string {
  const key = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(entry.key) : entry.key;
  return entry.pin.level === 'hud'
    ? `[data-cockpit-hud-card="${key}"]`
    : `[data-ornament-id="cockpit-${key}"]`;
}
