// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * What the active model can interpret, for the chat composer's attach menu.
 *
 * The roster of multimodal providers used to live HERE, which was fine while
 * the composer was its only reader. It is not any more: `model:infer` now
 * refuses images the active route cannot see, and a second copy of the rule in
 * the renderer would be a UI that greys out what the host accepts, or offers
 * what the host will refuse. The rule lives in the main process
 * (`main/models/visionCapability.ts`), next to the enforcement; this file only
 * carries the shape and a safe default.
 */

export interface ModelCapabilities {
  canImage: boolean;
  canVideo: boolean;
}

/** What to assume before `model:getStatus` has answered: nothing is offered. */
export const NO_CAPABILITIES: ModelCapabilities = { canImage: false, canVideo: false };

/**
 * Read the host's verdict off a `model:getStatus` payload.
 * A status without a `vision` block is an OLDER host — it is reported as no
 * capability rather than assumed, because assuming yes is what puts an image
 * in front of a model that cannot read it.
 */
export function capabilitiesOf(status: unknown): ModelCapabilities {
  const vision = (status as { vision?: { images?: unknown; video?: unknown } } | null)?.vision;
  return {
    canImage: vision?.images === true,
    canVideo: vision?.video === true,
  };
}
