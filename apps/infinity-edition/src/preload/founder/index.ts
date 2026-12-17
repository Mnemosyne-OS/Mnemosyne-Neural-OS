// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The public interface's founder preload (docs/OPEN_INTERFACE_PREP.md, lots 4-5).
 *
 * The private app exposes the Founders Console's methods on
 * `window.mnemoFounder` from this folder. The public interface has no such
 * console: scripts/export-open-interface.mjs writes this file in its place, and
 * the bridge simply does not exist.
 *
 * @module preload/founder
 */

/** Called once by the preload. Exposes nothing. */
export function exposeFounderBridge(): void {
  // No founder module in the public interface.
}
