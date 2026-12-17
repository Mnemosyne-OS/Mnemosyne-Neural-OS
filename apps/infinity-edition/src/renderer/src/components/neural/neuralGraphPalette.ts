// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralGraphPalette — the two colour tables the hologram paints with, dark and
 * light.
 *
 * Constants, not state: they were two useMemo(() => ({...}), []) inside the
 * component, i.e. a memo of something that never changed. Out here the values
 * are just values, and the only thing left in the component is CHOOSING between
 * them when the theme flips.
 *
 * Every canvas surface is named here rather than read from CSS variables at
 * draw time — a getComputedStyle per frame would be the one lookup nobody
 * notices until the map stutters.
 */
import type { ThemePalette } from './canvasGraphTypes';

export const NEURAL_PALETTE_DARK: ThemePalette = {
  bg: '#141416', bgAlt: 'rgba(100,150,255,0.04)',
  grid: 'rgba(0,204,106,0.04)', radar: 'rgba(0,229,255,0.04)', radarRing: 'rgba(0,229,255,0.03)',
  link: 'rgba(100,140,255,0.18)', linkInter: '#ffd740', linkFlow: 'rgba(0,229,255,0.55)',
  hudText: '#00e676', hudVault: '#40c4ff', nodeLabel: '#94a3b8',
  tooltipBg: 'rgba(8,10,20,0.92)', tooltipText: '#e2e8f0', tooltipSub: '#64748b',
  legendBg: 'rgba(5,8,16,0.88)', legendBorder: 'rgba(255,255,255,0.08)',
  // The settings chrome's type. Field 2026-09-08: « toute la typo couleur gris
  // c'est pas visible » — the previous slate greys (#475569 / #64748b) sat at
  // ~3:1 on the panel and read as disabled. These are the same hues, lifted to
  // the readable range; only the drawer, toolbar and legend read them.
  legendTitle: '#a3b3c9', legendItem: '#e2e8f0', legendCount: '#8b9bb1',
  ctrlBg: 'rgba(8,12,24,0.92)', ctrlBorder: 'rgba(255,255,255,0.12)', ctrlText: '#c3cddc',
  sweepColor: 'rgba(0,229,255,0.06)', pingRing: 'rgba(0,229,255,0.7)',
  ctrlAccent: '#00e5ff',
  ctrlActiveBorder: 'rgba(0,229,255,0.45)', ctrlActiveBg: 'rgba(0,229,255,0.10)',
  ctrlFloorAccent: '#f59e0b',
  hubRing: '#ffffff', selectRing: 'rgba(255,255,255,0.7)',
};

export const NEURAL_PALETTE_LIGHT: ThemePalette = {
  bg: '#EBEBF0', bgAlt: 'rgba(0,100,220,0.03)',
  grid: 'rgba(60,60,67,0.06)', radar: 'rgba(0,100,220,0.06)', radarRing: 'rgba(0,100,220,0.05)',
  link: 'rgba(60,80,180,0.18)', linkInter: '#FF9500', linkFlow: 'rgba(0,122,255,0.55)',
  hudText: '#145A24', hudVault: '#003D99', nodeLabel: '#3A3A3C',
  tooltipBg: 'rgba(255,255,255,0.96)', tooltipText: '#1C1C1E', tooltipSub: '#636366',
  legendBg: 'rgba(255,255,255,0.92)', legendBorder: 'rgba(60,60,67,0.18)',
  legendTitle: '#48484A', legendItem: '#1C1C1E', legendCount: '#5A5A5E',
  ctrlBg: 'rgba(255,255,255,0.95)', ctrlBorder: 'rgba(60,60,67,0.22)', ctrlText: '#2C2C2E',
  sweepColor: 'rgba(0,122,255,0.05)', pingRing: 'rgba(0,122,255,0.7)',
  ctrlAccent: '#0064D2',
  ctrlActiveBorder: 'rgba(0,100,210,0.5)', ctrlActiveBg: 'rgba(0,100,210,0.08)',
  ctrlFloorAccent: '#b45309',
  // null = the hub's own vault colour: white on a light board is invisible.
  hubRing: null, selectRing: 'rgba(0,0,0,0.55)',
};
