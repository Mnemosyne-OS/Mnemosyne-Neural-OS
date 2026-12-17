// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbNotebookDeepLink — "open the orb notebook" from outside the canvas
 * (doc 207 §11.6): Settings › Voice › Orb carries the cross-check's engine and
 * a button to the notebook, and Settings cannot reach the board's widgets.
 *
 * A constant rather than a string typed twice: a mistyped event name is a
 * button that silently does nothing (the reason `hubDeepLink` gives).
 *
 * @module lib/orbNotebookDeepLink
 */

export const OPEN_ORB_NOTEBOOK_EVENT = 'mnemo:open-orb-notebook';

/** Ask the canvas to open (or front) the orb notebook window. */
export function openOrbNotebook(): void {
  window.dispatchEvent(new CustomEvent(OPEN_ORB_NOTEBOOK_EVENT));
}
