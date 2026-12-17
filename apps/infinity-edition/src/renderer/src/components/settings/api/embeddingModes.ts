// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The embedding mode vocabulary shared by the selector, the onboarding step
 * and the settings page.
 *
 * Lives outside EmbeddingModeSelector.tsx on purpose: a module that exports
 * both a component and a plain value is refused by React Fast Refresh, and
 * this one sits high enough in the import tree that its invalidation reloads
 * the whole app on every save.
 */

export type EmbeddingModeId = 'local' | 'cloud' | 'hybrid';

/** Mappe EmbeddingModeId → EmbeddingStrategy du kernel */
export const MODE_TO_KERNEL_STRATEGY: Record<EmbeddingModeId, string> = {
  local:  'local-first',
  cloud:  'cloud-only',
  hybrid: 'hybrid',
};
