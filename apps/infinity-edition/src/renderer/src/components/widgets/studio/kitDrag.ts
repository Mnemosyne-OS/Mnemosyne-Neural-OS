// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * kitDrag — a brand-kit picture dragged onto the board becomes a plane
 * (doc 92 §28).
 *
 * The drag carries only the file's PATH, under a MIME of our own. Not a file,
 * not a URL: the canvas capture flow (doc 87) takes files and URLs dropped on
 * the plateau, so a payload it recognises would open the vault picker on top
 * of a gesture that only meant « put this here ».
 * @module kitDrag
 */

export const KIT_DRAG_MIME = 'application/x-mnemo-kit-image';

/** Starts a kit drag from a thumbnail. */
export function startKitDrag(e: { dataTransfer: DataTransfer | null }, filePath: string): void {
  if (!e.dataTransfer) return;
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData(KIT_DRAG_MIME, filePath);
}

/** True while a kit picture is being dragged (the path itself is only readable on drop). */
export function isKitDrag(dt: DataTransfer | null): boolean {
  return !!dt && Array.from(dt.types ?? []).includes(KIT_DRAG_MIME);
}

/** The dragged path on drop, or null when the drag is not ours. */
export function kitPathOf(dt: DataTransfer | null): string | null {
  if (!isKitDrag(dt)) return null;
  const path = dt?.getData(KIT_DRAG_MIME)?.trim() ?? '';
  return path || null;
}

/**
 * The board point under a screen point. The studio lives on the plateau,
 * which is itself zoomed, so the element's screen size and layout size differ
 * by the plateau's scale: that ratio comes first, then the board's own view.
 */
export function boardPointAt(
  client: { x: number; y: number },
  rect: { left: number; top: number; width: number },
  layoutWidth: number,
  view: { x: number; y: number; zoom: number },
): { x: number; y: number } {
  const plateau = layoutWidth > 0 && rect.width > 0 ? rect.width / layoutWidth : 1;
  const lx = (client.x - rect.left) / plateau;
  const ly = (client.y - rect.top) / plateau;
  return { x: (lx - view.x) / view.zoom, y: (ly - view.y) / view.zoom };
}
