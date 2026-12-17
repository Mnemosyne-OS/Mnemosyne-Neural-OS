// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Shared types and color helpers for the 2D Neural Graph canvas renderer.
 */
import { GraphNode } from './neuralTypes';


/**
 * Interface representing a node projected in 3D perspective space.
 */
export interface ProjectedNode {
  /** Reference to the original graph node */
  n: GraphNode;
  /** Projected X coordinate on the screen */
  sx: number;
  /** Projected Y coordinate on the screen */
  sy: number;
  /** Projected Z depth coordinate in 3D model space */
  sz: number;
  /** Scale factor derived from depth perspective */
  scale3: number;
  /** Radius after applying scale and perspective factor */
  r3: number;
}

/**
 * Interface representing theme color configurations.
 */
export interface ThemePalette {
  bg: string;
  bgAlt: string;
  grid: string;
  radar: string;
  radarRing: string;
  link: string;
  linkInter: string;
  linkFlow: string;
  hudText: string;
  hudVault: string;
  nodeLabel: string;
  tooltipBg: string;
  tooltipText: string;
  tooltipSub: string;
  legendBg: string;
  legendBorder: string;
  legendTitle: string;
  legendItem: string;
  legendCount: string;
  ctrlBg: string;
  ctrlBorder: string;
  ctrlText: string;
  sweepColor: string;
  pingRing: string;
  /** The drawer's accent: a pressed choice's text, the main sliders. */
  ctrlAccent: string;
  /** A pressed choice in the drawer (shape pair, lens pair, tool buttons): border, fill. */
  ctrlActiveBorder: string;
  ctrlActiveBg: string;
  /** The atlas's size-floor slider. */
  ctrlFloorAccent: string;
  /** Rings the atlas draws around a hub and around the selected dot. */
  hubRing: string | null;
  selectRing: string;
}

/**
 * Helper to update a color's alpha parameter.
 * Support hex and rgba formats.
 */
export function getAlphaColor(color: string, alphaVal: number): string {
  if (color.startsWith('rgba')) {
    return color.replace(/[\d\.]+\)$/, `${alphaVal.toFixed(3)})`);
  }
  const hexAlpha = Math.round(alphaVal * 255).toString(16).padStart(2, '0');
  return color + hexAlpha;
}

