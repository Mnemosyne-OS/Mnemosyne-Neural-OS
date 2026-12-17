// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNavSide — which edge the global menu rail is docked to.
 *
 * Same idiom as useCanvasUnlock: a localStorage preference plus a custom event,
 * so every mounted consumer (the rail itself, the shell that lays it out) flips
 * together without a provider.
 *
 * 'left' | 'right' are a COLUMN of icons; 'top' | 'bottom' are a ROW. The two
 * orientations differ by more than a flex direction — the collapse slides
 * towards its own edge, the border sits on the inner side, and the hover strip
 * that brings a collapsed rail back lives on the docked edge.
 */
import { useState, useEffect, useCallback } from 'react';

export type NavSide = 'left' | 'right' | 'top' | 'bottom';

const LS_KEY = 'mnemo_nav_side';
const CHANGE_EVENT = 'mnemo:nav-side-changed';

const SIDES: NavSide[] = ['left', 'right', 'top', 'bottom'];

export function readNavSide(): NavSide {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return SIDES.includes(raw as NavSide) ? (raw as NavSide) : 'left';
  } catch (err) {
    // localStorage unavailable (a sandboxed context): the rail still has a home.
    console.warn('[useNavSide] failed to read nav-side preference:', err);
    return 'left';
  }
}

/** True when the rail is a column of icons rather than a row. */
export function isVerticalNav(side: NavSide): boolean {
  return side === 'left' || side === 'right';
}

/** How the shell must stack the rail and the canvas for this side. */
export function shellDirection(side: NavSide): 'row' | 'row-reverse' | 'column' | 'column-reverse' {
  switch (side) {
    case 'right': return 'row-reverse';
    case 'top': return 'column';
    case 'bottom': return 'column-reverse';
    default: return 'row';
  }
}

/**
 * Whether a fullscreen window folds the rail away (NavBar `forceCollapse`).
 *
 * A folded rail is not gone: a 12px strip on its docked edge brings it back,
 * sliding OVER whatever is there. Beside a column rail that edge is the side of
 * the window, and the window gains 52px of width. Above a ROW rail it is the
 * window's own title bar: reaching for the exit button or the app's tabs
 * crossed the strip, the rail slid out over them, and the top of the window
 * could not be reached (field 2026-12-08, top dock). So a row rail stays
 * docked and the window fills the area under it (or above it, docked at the
 * bottom). A chat keeps the rail on every side: its history runs along it.
 */
export function railFoldsUnderFullscreen(
  side: NavSide,
  maximizedId: string | null,
  isChat: (id: string) => boolean,
): boolean {
  if (!maximizedId) return false;
  if (!isVerticalNav(side)) return false;
  return !isChat(maximizedId);
}

/** The window's title bar (TitleBar) and the rail's thickness (NavBar). */
const TITLE_BAR_PX = 36;
const NAV_RAIL_PX = 52;
const SCREEN_GAP_PX = 12;

/**
 * Where a screen-anchored alert (the Todo and Agenda rails) must start so it
 * clears the title bar and the rail. Those alerts sit under the rail's z-index,
 * so at `top: 16` the rail's icons were drawn THROUGH the alert card.
 */
export function alertRailInsets(side: NavSide): { top: number; right: number } {
  return {
    top: TITLE_BAR_PX + (side === 'top' ? NAV_RAIL_PX : 0) + SCREEN_GAP_PX,
    right: SCREEN_GAP_PX + (side === 'right' ? NAV_RAIL_PX : 0),
  };
}

/** Distance between a bottom-corner card and the window's edge. */
const CORNER_GAP_PX = 24;

/**
 * Where a card anchored to a BOTTOM corner (the shell's toasts, the watcher
 * error) must sit so it clears the rail. The rail is part of the window these
 * cards are positioned in, so at a flat `bottom: 24` a rail docked at the
 * bottom drew its icons under the card, and the same on the left or right.
 */
export function cornerRailInsets(side: NavSide): { bottom: number; left: number; right: number } {
  return {
    bottom: CORNER_GAP_PX + (side === 'bottom' ? NAV_RAIL_PX : 0),
    left: CORNER_GAP_PX + (side === 'left' ? NAV_RAIL_PX : 0),
    right: CORNER_GAP_PX + (side === 'right' ? NAV_RAIL_PX : 0),
  };
}

export function useNavSide() {
  const [side, setSide] = useState<NavSide>(readNavSide);

  useEffect(() => {
    const sync = () => setSide(readNavSide());
    const onStorage = (e: StorageEvent) => { if (e.key === LS_KEY) sync(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const change = useCallback((next: NavSide) => {
    if (!SIDES.includes(next)) return;
    try {
      localStorage.setItem(LS_KEY, next);
    } catch (err) {
      console.warn('[useNavSide] failed to persist nav-side preference:', err);
    }
    // Same-window listeners never see a `storage` event: dispatch our own.
    window.dispatchEvent(new Event(CHANGE_EVENT));
    setSide(next);
  }, []);

  return { side, setSide: change, vertical: isVerticalNav(side) };
}
