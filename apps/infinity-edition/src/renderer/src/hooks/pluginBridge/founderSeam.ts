// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Where the founder module joins the cartridge bridge (docs/OPEN_INTERFACE_PREP.md, lot 4).
 *
 * The Founders Console's actions live in src/renderer/src/founder/, which the
 * public interface does not ship. A glob finds them: with the folder, the map
 * holds them; without it, the map is empty and the bridge simply has no such
 * actions. Nothing else in the public code names that folder.
 *
 * @module hooks/pluginBridge/founderSeam
 */
import type { ActionConfig } from './pluginBridgeTypes';

const found = import.meta.glob<{ founderConsoleActions: Record<string, ActionConfig> }>(
  '../../founder/founderConsoleActions.ts',
  { eager: true },
);

/** The Founders Console's actions, or none in a build without the founder module. */
export const founderConsoleActions: Record<string, ActionConfig> =
  Object.values(found)[0]?.founderConsoleActions ?? {};
