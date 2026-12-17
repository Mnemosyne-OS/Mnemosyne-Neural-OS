// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationReviewModel — the words the enlarged view and its page say to each other (doc 283 §12).
 * Kept out of CreationReview.tsx so that file exports a component only (Fast Refresh).
 *
 * @module components/creation/creationReviewModel
 */

/** parent → page: the « point » mode on or off (main: creationEnvelope.PICK_MESSAGE). */
export const PICK_MESSAGE = 'MNEMO_PICK';
/** page → parent: what a click in « point » mode designated (main: creationEnvelope.PICKED_MESSAGE). */
export const PICKED_MESSAGE = 'MNEMO_PICKED';

/** What a click designated: the section's name, the element's tag and its text (120 characters at most). */
export interface Picked { section: string; tag: string; text: string }

/** Reads a page's message as a pick, or null: the page runs the app's own code, nothing it sends is trusted. */
export function readPicked(data: unknown): Picked | null {
  const d = data as { type?: unknown; section?: unknown; tag?: unknown; text?: unknown } | null;
  if (!d || d.type !== PICKED_MESSAGE || typeof d.section !== 'string' || !d.section.trim()) return null;
  return {
    section: d.section.trim().slice(0, 80),
    tag: typeof d.tag === 'string' ? d.tag.slice(0, 20) : '',
    text: typeof d.text === 'string' ? d.text.replace(/\s+/g, ' ').trim().slice(0, 120) : '',
  };
}

/** What was touched, as the phase sentence names it: the tag, and its text when it has one. */
export function elementOf(p: Picked): string {
  return p.text ? `${p.tag} « ${p.text} »` : p.tag;
}
