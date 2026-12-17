// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ornamentSelection — which ornament is currently selected on the canvas.
 *
 * Selection is single: clicking a sticker shows ITS actions, and only its own.
 * The value lives in a module singleton with the same subscribe idiom as
 * canvasPan and useOrnaments (custom event + hook), because the ornaments are
 * siblings under CanvasOrnaments with no shared parent state — and because the
 * canvas root needs to clear the selection from a window listener, outside any
 * React tree.
 *
 * Nothing here is persisted: a selection is a moment, not a preference.
 */
import { useState, useEffect } from 'react';

/** Marks an ornament's root element, so a click can be told inside from outside. */
export const ORNAMENT_ROOT_ATTR = 'data-ornament-id';

const EVENT = 'mnemo:ornament-selected';

let selectedId: string | null = null;

export function getSelectedOrnament(): string | null {
  return selectedId;
}

export function setSelectedOrnament(id: string | null): void {
  if (selectedId === id) return; // No event, no re-render storm on repeat clicks.
  selectedId = id;
  window.dispatchEvent(new Event(EVENT));
}

/** True when the click landed on an ornament (or on its portalled menu). */
export function isInsideOrnament(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  return Boolean(el.closest(`[${ORNAMENT_ROOT_ATTR}]`) || el.closest('[role="menu"]'));
}

/**
 * True when the event landed on an ornament ITSELF (not on its portalled menu).
 *
 * The stricter half of {@link isInsideOrnament}: the canvas asks this to know
 * whether a wheel belongs to the plane — an ornament is scenery with nothing to
 * scroll — and a menu, which does scroll, must not answer yes to that.
 */
export function isInsideOrnamentNode(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  return Boolean(el?.closest(`[${ORNAMENT_ROOT_ATTR}]`));
}

export function useOrnamentSelection(): string | null {
  const [id, setId] = useState<string | null>(getSelectedOrnament);
  useEffect(() => {
    const sync = () => setId(getSelectedOrnament());
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return id;
}
