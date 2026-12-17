// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * floatBox — where a detached panel sits over the board, and how big it is.
 *
 * Out of the component so it can be tested, and because a .tsx exporting a
 * component AND values is the shape React Fast Refresh cannot reload.
 *
 * @module studio/floatBox
 */

export interface FloatBox { x: number; y: number; w: number; h: number }

/** Narrowest the panel stays readable at: a row keeps its eye, name and arrows. */
export const FLOAT_MIN_W = 220;
/** Shortest: the title bar plus a few rows, so it never collapses to a strip. */
export const FLOAT_MIN_H = 200;
/** Where a first detach lands: the top-left corner of the board, palette-sized. */
export const FLOAT_DEFAULT: FloatBox = { x: 16, y: 16, w: 300, h: 460 };
/** Per machine, like the palette's own folds: where the window was left. */
export const FLOAT_BOX_KEY = 'mnemo_studio_layers_float_box';
/** Per machine: whether the layers were detached when the studio closed. */
export const FLOAT_ON_KEY = 'mnemo_studio_layers_floating';
/** The brand kit's own window (doc 92 §30): beside the layers', never on top of it. */
export const KIT_FLOAT_DEFAULT: FloatBox = { x: 332, y: 16, w: 360, h: 520 };
export const KIT_FLOAT_BOX_KEY = 'mnemo_studio_kit_float_box';
export const KIT_FLOAT_ON_KEY = 'mnemo_studio_kit_floating';

/**
 * A box brought back inside its room: never smaller than readable, never wider
 * than the room, and always with its title bar reachable — a panel dragged off
 * the edge and saved there would come back unreachable after a reload.
 *
 * A room of zero size (not laid out yet) leaves the box as it is: clamping to
 * nothing would shrink a good box to the minimum and save that.
 */
export function clampBox(box: FloatBox, roomW: number, roomH: number): FloatBox {
  const w = Math.max(FLOAT_MIN_W, box.w);
  const h = Math.max(FLOAT_MIN_H, box.h);
  if (!(roomW > 0) || !(roomH > 0)) return { ...box, w, h };
  const cw = Math.min(w, roomW);
  const ch = Math.min(h, roomH);
  return {
    w: cw,
    h: ch,
    x: Math.min(Math.max(0, box.x), roomW - cw),
    y: Math.min(Math.max(0, box.y), roomH - ch),
  };
}

/** A stored box, or the default. Four finite numbers or nothing. */
export function parseFloatBox(raw: string | null, fallback: FloatBox = FLOAT_DEFAULT): FloatBox {
  if (!raw) return fallback;
  try {
    const b = JSON.parse(raw) as Partial<FloatBox>;
    const ok = [b.x, b.y, b.w, b.h].every(v => typeof v === 'number' && Number.isFinite(v));
    return ok ? { x: b.x as number, y: b.y as number, w: b.w as number, h: b.h as number } : fallback;
  } catch (err) {
    console.warn('[floatBox] stored box is not JSON — using the default:', err);
    return fallback;
  }
}
