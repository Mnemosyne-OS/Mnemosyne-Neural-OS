// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it } from 'vitest';
import { cssColorToHex } from './themeColorHex';

describe('cssColorToHex — every form the themes write a role in', () => {
  it('reads hex in its four lengths, alpha dropped', () => {
    expect(cssColorToHex('#7C4DFF')).toBe('#7c4dff');
    expect(cssColorToHex('#abc')).toBe('#aabbcc');
    expect(cssColorToHex('#abcd')).toBe('#aabbcc');
    expect(cssColorToHex('#3fd68a80')).toBe('#3fd68a');
  });

  it('reads rgb()/rgba() in comma and space syntax', () => {
    expect(cssColorToHex('rgba(140, 190, 255, 0.85)')).toBe('#8cbeff');
    expect(cssColorToHex('rgb(20 20 22)')).toBe('#141416');
  });

  it('reads the color(srgb …) a color-mix computes to', () => {
    expect(cssColorToHex('color(srgb 0.486275 0.301961 1 / 0.14)')).toBe('#7c4dff');
  });

  it('returns null for what it cannot read, so the caller falls back', () => {
    expect(cssColorToHex('')).toBeNull();
    expect(cssColorToHex('var(--accent)')).toBeNull();
    expect(cssColorToHex('color-mix(in srgb, red 50%, blue)')).toBeNull();
    expect(cssColorToHex('#12345')).toBeNull();
  });
});
