// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbPhaseTime — the phases of a turn as the orb skins see them, and how fast
 * a skin's clock runs in each.
 *
 * Shared by the SVG skins (OrbSkin) and the shader skins (OrbShaderSkin), so a
 * phase change paces every skin the same way.
 */

export type OrbPhase = 'greeting' | 'listening' | 'thinking' | 'speaking' | 'idle' | 'loading';

/** Skin-time multiplier per phase: thinking races, loading barely stirs. */
export const ORB_PHASE_SPEED: Record<OrbPhase, number> = {
  greeting: 1, listening: 1.3, thinking: 2.4, speaking: 1.6, idle: 0.7, loading: 0.45,
};
