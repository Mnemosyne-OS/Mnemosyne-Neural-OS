// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/review/reviewBotStore.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { KeystoreSeal } from '../security/keystoreBackend';

/** What the screen may know. 🚨 Never the token. */
export interface ReviewBotState {
  present: boolean;
  botName: string | null;
  paired: boolean;
  chatName: string | null;
  /** Shown while no chat is paired: the person sends it to the bot. */
  pairCode: string | null;
  seal: KeystoreSeal;
}
