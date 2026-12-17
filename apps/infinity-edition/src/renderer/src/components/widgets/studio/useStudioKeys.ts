// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStudioKeys — the board's keyboard (doc 92 §17.6).
 *
 * Suppr/Backspace removes the picked planes, Ctrl+D duplicates them, the
 * arrows nudge them (Shift: ten points), Ctrl+A picks every plane on the
 * board, Escape picks none, Ctrl+G puts the picked planes in a new folder.
 * Every change goes through the same undoable paths as the mouse.
 *
 * Same rule as the clipboard: only while the studio is where the human last
 * pressed, never from a text field. A key whose handler did nothing (nothing
 * picked) is left to the rest of the app.
 *
 * @module studio/useStudioKeys
 */
import { useEffect } from 'react';
import { typing } from './useStudioClipboard';

/** Board points an arrow moves a plane; with Shift, ten times that. */
export const NUDGE = 1;
export const NUDGE_BIG = 10;

export interface StudioKeysDeps {
  isActive: () => boolean;
  onDelete: () => boolean;
  onDuplicate: () => boolean;
  onNudge: (dx: number, dy: number) => boolean;
  onSelectAll: () => boolean;
  onDeselect: () => boolean;
  onGroup: () => boolean;
}

/**
 * The gesture a key press asks for, run. @returns whether a handler acted
 * (the press is then kept from the rest of the app).
 */
function runStudioKey(e: KeyboardEvent, deps: Omit<StudioKeysDeps, 'isActive'>): boolean {
  const { onDelete, onDuplicate, onNudge, onSelectAll, onDeselect, onGroup } = deps;
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key;
  let done = false;
  if (!ctrl && (key === 'Delete' || key === 'Backspace')) done = onDelete();
  else if (ctrl && !e.shiftKey && key.toLowerCase() === 'd') done = onDuplicate();
  else if (ctrl && !e.shiftKey && key.toLowerCase() === 'a') done = onSelectAll();
  else if (ctrl && !e.shiftKey && key.toLowerCase() === 'g') done = onGroup();
  else if (!ctrl && key === 'Escape') done = onDeselect();
  else if (!ctrl && key.startsWith('Arrow')) done = nudgeByArrow(e, key, onNudge);
  return done;
}

/** An arrow nudges the picked planes (Shift: ten points); a key that names no direction does nothing. */
function nudgeByArrow(e: KeyboardEvent, key: string, onNudge: StudioKeysDeps['onNudge']): boolean {
  let done = false;
  const step = e.shiftKey ? NUDGE_BIG : NUDGE;
  const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
  const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
  if (dx || dy) done = onNudge(dx, dy);
  return done;
}

export function useStudioKeys(deps: StudioKeysDeps): void {
  const { isActive, onDelete, onDuplicate, onNudge, onSelectAll, onDeselect, onGroup } = deps;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.altKey || typing(e.target) || !isActive()) return;
      const done = runStudioKey(e, { onDelete, onDuplicate, onNudge, onSelectAll, onDeselect, onGroup });
      if (done) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, onDelete, onDuplicate, onNudge, onSelectAll, onDeselect, onGroup]);
}
