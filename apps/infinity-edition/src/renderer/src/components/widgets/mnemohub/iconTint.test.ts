// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The card band's colour is MEASURED from the icon's pixels: grey, transparent
 * or unreadable icons get no band rather than a colour they do not have.
 */
import { describe, it, expect } from 'vitest';
import { tintFromPixels } from './iconTint';

const px = (...rgba: number[][]) => rgba.flat();

describe('tintFromPixels', () => {
  it('reads the colour of the opaque, colourful pixels', () => {
    expect(tintFromPixels(px([255, 120, 0, 255], [255, 120, 0, 255]))).toBe('rgb(255, 120, 0)');
  });

  it('ignores transparent pixels, whatever their colour', () => {
    expect(tintFromPixels(px([0, 0, 255, 0], [255, 0, 0, 255]))).toBe('rgb(255, 0, 0)');
  });

  it('ignores grey pixels, which say nothing about hue', () => {
    expect(tintFromPixels(px([128, 128, 128, 255], [20, 20, 20, 255], [0, 200, 0, 255]))).toBe('rgb(0, 200, 0)');
  });

  it('a grey or empty icon has no tint (null, never a made-up colour)', () => {
    expect(tintFromPixels(px([128, 128, 128, 255], [255, 255, 255, 255]))).toBeNull();
    expect(tintFromPixels([])).toBeNull();
  });

  it('weights each pixel by its saturation', () => {
    // A vivid red and a faint pink: the mean leans to the vivid one.
    const out = tintFromPixels(px([255, 0, 0, 255], [255, 180, 180, 255]))!;
    const g = Number(out.match(/rgb\(\d+, (\d+)/)![1]);
    expect(g).toBeLessThan(90); // the unweighted mean would be 90
  });
});
