// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mnemoImagesDrag.ts — the drag payload of a selection of vault images (and
 * the review library's film card, which the board refuses, doc 196 §19).
 *
 * The gallery (near and far views) and the Explorer put it on a drag; the chat
 * composer and the board's capture flow (CanvasCapture) read it on a drop. It
 * lived in the chat's `useChatAttachments` until 2026-11-10, which put the
 * whole attachment hook into the shell's boot graph for one constant, because
 * CanvasCapture is eager. One MIME and one type, no imports: a string mirrored
 * on each side is a drop that silently carries nothing.
 *
 * @module lib/mnemoImagesDrag
 */

/** The gallery's drag payload: a SELECTION of vault images (paths + thumbs). */
export const MNEMO_IMAGES_MIME = 'application/x-mnemo-images';

/** One image of that selection. */
export interface MnemoImageRef {
  filePath: string;
  fileName: string;
  thumbDataUrl?: string | null;
}

/**
 * A film card of the review library (doc 196 §19), moved between its shelves:
 * the payload is the id of the film's first version. The board reads it only
 * to REFUSE it (a card dropped on the empty plane is not a file to capture).
 * It lives here, beside the other drag payload the board reads, so the boot
 * graph gains a string and no file.
 */
export const REVIEW_FILM_MIME = 'application/x-mnemo-review-film';

/** Whether a drag carries `mime`. Tests and older engines hand a `types` that is missing or a DOMStringList. */
export function dragCarries(dt: { types?: ArrayLike<string> | null } | null | undefined, mime: string): boolean {
  return Array.from(dt?.types ?? []).includes(mime);
}
