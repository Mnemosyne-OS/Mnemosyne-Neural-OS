// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationOpen — opens the Création screen (doc 270 §5) over the board.
 *
 * Raised from the empty board's ask line (its Create "…" button: the request
 * goes with it and the creation starts at once) and from the command palette
 * (the screen opens on its own prompt, or on the job that runs). App listens,
 * in the primary shell window only, as for the onboarding tour.
 *
 * @module lib/creationOpen
 */

/** Raised to open the Création screen; App listens. */
export const CREATION_OPEN_EVENT = 'mnemo:creation-open';

export interface CreationOpenDetail {
  /** What the person asked for: the creation starts with it at once. Absent: the screen opens on its prompt. */
  request?: string;
}

/** Opens the Création screen, with the person's request when there is one. */
export function requestCreation(request?: string): void {
  const text = request?.trim();
  window.dispatchEvent(new CustomEvent<CreationOpenDetail>(CREATION_OPEN_EVENT, { detail: text ? { request: text } : {} }));
}
