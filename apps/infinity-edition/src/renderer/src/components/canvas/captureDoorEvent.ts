// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * captureDoorEvent — the fourth door of the capture flow (doc 87), opened by
 * CODE rather than by a gesture: a batch of files something PRODUCED for the
 * person (a Hermes run, doc 123 lot 5, 2026-09-23: « tout passe par ce genre
 * et ensuite l'humain fait le tri »).
 *
 * The producer dispatches one event with the bytes; CanvasCapture picks it up
 * and runs the SAME review → vault picker → standing choice as a paste or a
 * drop. Nothing enters memory without the human's sort, and the door has its
 * own remembered destination (`mnemo:capture-vault:hermes`).
 *
 * No imports but a type: this module is what a far-away producer (the orb)
 * imports, and it must not drag the capture flow into its graph.
 * @module captureDoorEvent
 */
import type { CaptureItem } from './dropItems';

export const CAPTURE_ITEMS_EVENT = 'mnemo:capture-items';

/** The doors code can open. A gesture door (paste/drop/browser) is never sent here.
 *  `studio` = « Enregistrer dans un coffre… » on a studio plane (doc 92 §27).
 *  `screen` = « Garder la capture » of « qu'est-ce que je regarde ? » (doc 154 lot 7).
 *  `splat` = « Garder en mémoire » on a 3D object of Objets 3D (doc 163 §10). */
export type CaptureDoor = 'hermes' | 'studio' | 'screen' | 'splat';

export interface CaptureDoorDetail {
  items: CaptureItem[];
  door: CaptureDoor;
  /** Items the producer left behind at its own cap, so the banner can say so. */
  dropped?: number;
  /**
   * Set to true by the capture flow when it takes the batch. A window without
   * the board (a cartridge in its own window) has no flow listening, and the
   * producer can say so instead of reporting a hand-over nobody received.
   */
  claimed?: boolean;
}

/** Hand a batch to the capture flow. Returns false when no items were given. */
export function requestCaptureFlow(detail: CaptureDoorDetail): boolean {
  if (!detail.items.length) return false;
  window.dispatchEvent(new CustomEvent<CaptureDoorDetail>(CAPTURE_ITEMS_EVENT, { detail }));
  return true;
}
