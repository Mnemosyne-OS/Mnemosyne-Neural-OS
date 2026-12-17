// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planeFilters — light, contrast, colour, as the browser already knows how.
 *
 * Every adjustment here is a CSS filter, which means the whole module costs
 * ZERO bytes in the build: no image library, no shader, no worker. The browser
 * applies them on the compositor, so a slider moves at sixty frames a second on
 * a 4K picture.
 *
 * ⚠️ Like the rotation, this is how the plane LOOKS on the board, not what the
 * file IS. The saved picture is the picture that was made. Baking an adjustment
 * into a new file is a separate, deliberate act (a canvas re-encode, the way
 * the manual crop already works) and it is not what these sliders do.
 *
 * @module studio/planeFilters
 */

/** One adjustment, and everything the UI needs to render its slider. */
export interface Adjustment {
  key: AdjustKey;
  labelKey: string;
  /** Percent for the first four, degrees for the hue. */
  min: number;
  max: number;
  /** The value that means "untouched". */
  neutral: number;
  unit: '%' | 'deg';
  /** The CSS function it feeds. */
  css: string;
}

export type AdjustKey = 'brightness' | 'contrast' | 'saturation' | 'hue' | 'blackPoint' | 'opacity';

/**
 * The five knobs, in the order a photographer reaches for them.
 *
 * `blackPoint` is the odd one: there is no CSS "black point", so it is done as
 * a second contrast pass anchored below one. It darkens the shadows without
 * touching the highlights, which is what the control is for.
 */
export const ADJUSTMENTS: readonly Adjustment[] = [
  { key: 'brightness', labelKey: 'imageStudio.adjBrightness', min: 20, max: 200, neutral: 100, unit: '%', css: 'brightness' },
  { key: 'contrast', labelKey: 'imageStudio.adjContrast', min: 20, max: 200, neutral: 100, unit: '%', css: 'contrast' },
  { key: 'saturation', labelKey: 'imageStudio.adjSaturation', min: 0, max: 200, neutral: 100, unit: '%', css: 'saturate' },
  { key: 'hue', labelKey: 'imageStudio.adjHue', min: -180, max: 180, neutral: 0, unit: 'deg', css: 'hue-rotate' },
  { key: 'blackPoint', labelKey: 'imageStudio.adjBlackPoint', min: 0, max: 60, neutral: 0, unit: '%', css: 'brightness' },
  // Opacity (doc 92 §23), for pictures and words alike, through the same one
  // filter string the board, the exports and « flatten » already share. Down
  // to 5 %, not 0: a plane at 0 is a plane nobody can find again, and hiding
  // one is what the layer's eye is for.
  { key: 'opacity', labelKey: 'imageStudio.adjOpacity', min: 5, max: 100, neutral: 100, unit: '%', css: 'opacity' },
];

/** What a plane carries. Absent keys mean untouched. */
export type PlaneAdjust = Partial<Record<AdjustKey, number>>;

/** Whether anything has been moved off its neutral. */
export function isAdjusted(adjust: PlaneAdjust | undefined): boolean {
  if (!adjust) return false;
  return ADJUSTMENTS.some(a => {
    const v = adjust[a.key];
    return typeof v === 'number' && v !== a.neutral;
  });
}

/** One value, clamped to its own range and rounded. */
export function clampAdjust(key: AdjustKey, value: number): number {
  const spec = ADJUSTMENTS.find(a => a.key === key);
  if (!spec) return 0;
  if (!Number.isFinite(value)) return spec.neutral;
  return Math.round(Math.max(spec.min, Math.min(spec.max, value)));
}

/** Everything a stored plane hands over, cleaned. */
export function cleanAdjust(raw: unknown): PlaneAdjust {
  if (!raw || typeof raw !== 'object') return {};
  const out: PlaneAdjust = {};
  for (const spec of ADJUSTMENTS) {
    const v = (raw as Record<string, unknown>)[spec.key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const clean = clampAdjust(spec.key, v);
    // A value equal to its neutral is not stored: an untouched knob should not
    // make a plane look adjusted, on the board or in the saved board.
    if (clean !== spec.neutral) out[spec.key] = clean;
  }
  return out;
}

/**
 * The CSS `filter` value for a plane, or an empty string when nothing was
 * touched — an empty string is what removes the property entirely, and a
 * filter of "none" would still put the element on its own compositor layer.
 */
export function filterCss(adjust: PlaneAdjust | undefined): string {
  if (!adjust) return '';
  const parts: string[] = [];
  for (const spec of ADJUSTMENTS) {
    const v = adjust[spec.key];
    if (typeof v !== 'number' || v === spec.neutral) continue;
    if (spec.key === 'blackPoint') {
      // Shadows down, highlights kept: a brightness below one paired with the
      // matching contrast above one.
      const amount = v / 100;
      parts.push(`brightness(${(1 - amount).toFixed(3)})`, `contrast(${(1 + amount).toFixed(3)})`);
      continue;
    }
    parts.push(spec.unit === 'deg' ? `${spec.css}(${v}deg)` : `${spec.css}(${v}%)`);
  }
  return parts.join(' ');
}
