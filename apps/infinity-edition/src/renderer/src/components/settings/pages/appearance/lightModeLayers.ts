// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lightModeLayers — the background layers the light mode takes off the board,
 * as Settings › Appearance › Background must say (2026-11-14,
 * bg-light-mode-silent).
 *
 * The board's own list is HEAVY_LAYERS in components/canvas/BackgroundLayer,
 * private to that file. The page used to say « light mode cuts this layer »
 * for Physics and Brain only, so Neural, Neural map, Infinity and Animated lit
 * their tile on a board that did not change, with no word why.
 *
 * WHY a copy and not an import: the Settings page must not load the board's
 * renderer, and the board's file is not this page's to move. The copy is held
 * to the original by BackgroundSection.test.tsx, which reads HEAVY_LAYERS from
 * the BackgroundLayer source: a layer added on one side only fails there. The
 * clean home is one export in theme/useBackground, read by both.
 *
 * Values only, no component ([[fast-refresh-mixed-exports]]).
 *
 * @module settings/pages/appearance/lightModeLayers
 */
import type { BackgroundId } from '../../../../theme/useBackground';

/** Layers BackgroundLayer drops when the light mode is on. */
export const LIGHT_MODE_CUT_LAYERS: ReadonlySet<BackgroundId> = new Set<BackgroundId>([
  'module', 'neural', 'neuralmap', 'infinity', 'physics', 'brain',
]);
