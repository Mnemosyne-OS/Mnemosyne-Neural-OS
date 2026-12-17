// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeClipboard — Ctrl+C / Ctrl+X / Ctrl+V on the studio's planes (doc 92 §17.5).
 *
 * The clipboard lives in THIS module, not in the system clipboard: a plane is a
 * path in staging plus its layout, and nothing outside the studio could use
 * that. Module scope rather than component state, so it survives switching
 * plan (that is what Ctrl+X from one plan to another is for) and a studio
 * closed and reopened.
 *
 * @module studio/planeClipboard
 */
import { makeBoard, newBoardId, type Artboard } from './studioBoardStore';

export interface PlaneClip {
  /** The planes as they were copied, back first (stacking order). */
  planes: Artboard[];
  /** The plan they came from. */
  fromDoc: string;
}

let clip: PlaneClip | null = null;
let serial = 0;

/** What Ctrl+V would paste, or null. */
export function readClip(): PlaneClip | null {
  return clip;
}

export function writeClip(next: PlaneClip | null): void {
  clip = next && next.planes.length > 0 ? next : null;
  serial += 1;
}

/**
 * The words a copy leaves in the SYSTEM clipboard, so a paste can tell whose
 * turn it is: still these words = the planes were the last thing copied; an
 * image or anything else = something newer was copied since, and it wins,
 * like in every other app (doc 92 §17.6). Null when there is nothing copied.
 */
export function clipMarker(): string | null {
  return clip ? `mnemosyne-studio-planes:${serial}` : null;
}

/** How far a paste on top of its originals is shifted, in board points: enough to see it is a copy. */
export const PASTE_OFFSET = 24;

/**
 * The new planes a paste puts on the board.
 *
 * - Fresh ids, never saved anywhere of their own (they point at the same
 *   staged file, like a duplicate).
 * - Out of any folder and visible: the folders of another plan do not exist
 *   here, and a pasted plane that arrives hidden reads as a paste that failed.
 * - A parent is kept only if it is on this board: the lineage line would
 *   otherwise point at nothing.
 * - Where: shifted by PASTE_OFFSET when the originals are still on this board
 *   (a copy on top of its source), otherwise the group keeps its own layout,
 *   centred where the eye is.
 */
export function pastePlanes(
  from: PlaneClip, boards: Artboard[], docId: string, center: { x: number; y: number }, now: number,
): Artboard[] {
  const here = new Set(boards.map(b => b.id));
  const onTop = from.fromDoc === docId && from.planes.some(p => here.has(p.id));
  let dx = PASTE_OFFSET;
  let dy = PASTE_OFFSET;
  if (!onTop) {
    const left = Math.min(...from.planes.map(p => p.x));
    const top = Math.min(...from.planes.map(p => p.y));
    const right = Math.max(...from.planes.map(p => p.x + p.w));
    const bottom = Math.max(...from.planes.map(p => p.y + p.w));
    dx = Math.round(center.x - (left + right) / 2);
    dy = Math.round(center.y - (top + bottom) / 2);
  }
  return from.planes.map((p, i) => makeBoard({
    ...p,
    id: newBoardId(now + i),
    x: p.x + dx,
    y: p.y + dy,
    parentId: p.parentId && here.has(p.parentId) ? p.parentId : null,
    groupId: null,
    hidden: false,
    savedTo: null,
    at: now,
  }));
}
