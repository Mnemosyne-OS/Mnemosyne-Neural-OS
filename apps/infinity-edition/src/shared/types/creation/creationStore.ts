// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/creation/creationStore.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { CreationStatus } from './creationEngine';

/**
 * One line of the list of creations. `pinned` ones come first.
 * `cloud`: the provider of the creation's cloud routes when one of its roles bills the person
 * ('' for a route kept before the provider was recorded), null when every role is local. The
 * screen says « paid » on its Resume and Change from it (doc 270 §12.8).
 */
export interface CreationListing { slug: string; name: string; status: CreationStatus; updatedAt: number; appDir: string | null; cloud: string | null; pinned: boolean }
