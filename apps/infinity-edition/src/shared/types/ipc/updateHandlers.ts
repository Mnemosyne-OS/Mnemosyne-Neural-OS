// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/updateHandlers.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { UpdateChannel } from '../update/updateChannel';

/** What the Settings card reads. */
export interface UpdateChannelStatus {
  channel: UpdateChannel;
  /**
   * False when this build never checks for updates (dev, a Linux deb install,
   * MNEMO_AUTOUPDATE=0). The choice is kept all the same; the card says that
   * nothing here will act on it.
   */
  active: boolean;
}
