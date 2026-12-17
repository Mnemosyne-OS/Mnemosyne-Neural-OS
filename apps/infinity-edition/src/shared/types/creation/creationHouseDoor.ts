// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/creation/creationHouseDoor.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { CreationRole } from './creationEngine';

/**
 * Where one role's calls go. A cloud route's `cloudModelId` is a model of the active provider; `provider` names the one it was
 * chosen on, so a later build refuses instead of sending the id elsewhere (creationCloudChoice).
 */
export type RoleRoute = { route: 'local'; localModelId: string } | { route: 'cloud'; cloudModelId?: string; provider?: string };

export type CreationRoutes = Record<CreationRole, RoleRoute>;
