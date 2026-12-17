// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Founder actions: whether this install is the founder's, as ONE boolean.
 *
 * MnemoCRM shows a client's wallet, and a button that opens the Founders
 * Console, to the founder only. The cartridge needs that one fact and nothing
 * else: never the wallet address, never the license source.
 *
 * ⚠️ What a cartridge hides with it is COSMETIC: the cartridge's code is
 * public. The real gate stays in main (`plugins:launchWindow` refuses the
 * Founders Console with FOUNDERS_REQUIRED to anyone else).
 *
 * Ungated on purpose, like `license.status`: a cartridge asks at boot to draw
 * its screen, and a permission dialog there would fire on nobody's gesture.
 * Anything unreadable answers `false`: hiding is the safe side.
 *
 * 🪤 NEVER LISTED: this file is in PRIVATE_REGISTRY_FILES of
 * scripts/generate-cartridge-actions.mjs, so the action reaches neither doc
 * 52, llms.txt nor the boilerplate's AGENTS.md.
 */
import type { ActionConfig } from './pluginBridgeTypes';
import { withIpcTimeout } from '../../lib/ipcTimeout';

/** Merged into the bridge's registry (`pluginCartridgeActions.ts`). */
export const founderActions: Record<string, ActionConfig> = {
  'founder.is': {
    handler: async () => {
      try {
        const res = await withIpcTimeout(window.mnemo.license.getStatus(), 'founder.is');
        return { founder: res?.success === true && res.data?.isFounder === true };
      } catch (err) {
        console.warn('[founder.is] license status unreadable, answering false:', err);
        return { founder: false };
      }
    },
  },
};
