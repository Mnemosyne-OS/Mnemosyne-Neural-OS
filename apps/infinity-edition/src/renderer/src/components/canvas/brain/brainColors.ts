// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * brainColors — the brain's colours, read from the CSS variables of the page.
 *
 * The shaders need numbers, so the colours are read once at mount and again
 * on a theme change. Values only, no component ([[fast-refresh-mixed-exports]]).
 *
 * @module components/canvas/brain/brainColors
 */
import type { BrainColors } from '@mnemosyne_os/avatar/brainScene';
import { ENGINE_SLUGS } from '@mnemosyne_os/avatar/brainCloud';
import { groundMode } from '@mnemosyne_os/avatar/brainBackdropModel';

/** What the scene clears to when the theme's wallpaper shows through it: no light at all. */
export const THROUGH_GROUND = '#000000';

/**
 * Set on the root while the board shows the person's own picture (the
 * 'custom' layer, loaded). The particle scene then lets it through whatever
 * the theme, and globals.css blends the scene's layer as light over it.
 */
export const BOARD_IMAGE_ATTR = 'data-board-image';

/** An sRGB hex (`#rgb` or `#rrggbb`) as LINEAR rgb, or null for any other notation. */
function hexToLinear(colour: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim());
  if (!m?.[1]) return null;
  const hex = m[1].length === 3 ? m[1].replace(/./g, c => c + c) : m[1];
  const linear = (at: number): number => {
    const v = parseInt(hex.slice(at, at + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [linear(0), linear(2), linear(4)];
}

/**
 * Whether the board's particle scene lets the theme's wallpaper through.
 *
 * The scene clears its picture to an opaque ground, so on the board it covered
 * the wallpaper a theme paints there (Glass's coloured night, field
 * 2026-11-11). A theme that has one says so with `--board-particles-blend`;
 * the scene then clears to black and its layer is blended over the board
 * (BackgroundLayer), which adds the points as light and leaves the wallpaper
 * as it is.
 *
 * Only by night. On a light ground the points are ink, laid with normal
 * blending on that ground: blended as light they would wash out. The ground
 * is judged by `groundMode`, the scene's own rule, so the two cannot disagree.
 * A ground this cannot read (not a hex) keeps the opaque ground it always had.
 */
export function wallpaperShowsThrough(ground: string, root: HTMLElement = document.documentElement): boolean {
  // The person's own picture under the board (BackgroundLayer's 'custom' layer
  // marks the root) shows through in every theme: the night ground painted
  // over it hid it whole (field 2026-11-17, a sticker set as wallpaper).
  const imageBelow = root.hasAttribute(BOARD_IMAGE_ATTR);
  const blend = getComputedStyle(root).getPropertyValue('--board-particles-blend').trim();
  if (!imageBelow && (!blend || blend === 'normal')) return false;
  const linear = hexToLinear(ground);
  return linear !== null && groundMode(...linear) === 'night';
}

/**
 * The tokens' own values (globals.css), used only when the stylesheet did not
 * define one — a missing token must not paint the brain black.
 */
const TOKEN_DEFAULTS: Record<string, string> = {
  '--brain-ground': '#0e0f13',
  '--brain-base': '#8592b0',
  '--brain-glow': '#cfe8ea',
  '--brain-engine-memory': '#56b6a9',
  '--brain-engine-vision': '#e5b567',
  '--brain-engine-voice': '#e88a95',
  '--brain-engine-hands': '#7bc96f',
  '--brain-engine-agents': '#b58ff7',
};

const warned = new Set<string>();

export function readBrainColors(root: HTMLElement = document.documentElement): BrainColors {
  const cs = getComputedStyle(root);
  const read = (name: string): string => {
    const v = cs.getPropertyValue(name).trim();
    if (v) return v;
    if (!warned.has(name)) {
      warned.add(name);
      console.warn(`[brain] CSS variable ${name} is not defined, using its default`);
    }
    return TOKEN_DEFAULTS[name] ?? '#000000';
  };
  return {
    ground: read('--brain-ground'),
    base: read('--brain-base'),
    glow: read('--brain-glow'),
    engines: ENGINE_SLUGS.map(slug => read(`--brain-engine-${slug}`)),
  };
}
