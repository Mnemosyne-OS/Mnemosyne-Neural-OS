// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * clearMark — when the Log viewer was last emptied, for every view of it.
 *
 * Emptying a view used to last as long as that view: main keeps its ring of
 * 2 000 lines (the bug report reads it, so it is never emptied from here), and
 * a window closed and opened again read the ring back, the cleared errors with
 * it. The mark is the line between what was cleared and what came after: a
 * view opened later leaves out every line written before it.
 *
 * It lives as long as the renderer does, like the ring it filters lives as
 * long as main: a new session starts with both empty.
 *
 * @module lib/logTower/clearMark
 */

let clearedAt = 0;
const listeners = new Set<() => void>();

/** Lines stamped at or before this were cleared. 0 while nothing was. */
export function clearedBefore(): number {
  return clearedAt;
}

/** Empties every view that is open, and the ones opened after it. */
export function markCleared(now: number): void {
  clearedAt = now;
  for (const listener of [...listeners]) listener();
}

/** Tells an open view it was emptied, from itself or from another one. Returns the unsubscribe. */
export function onCleared(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Back to "nothing was cleared". The mark outlives a test otherwise. */
export function forgetClearMark(): void {
  clearedAt = 0;
}
