// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { chromeLensScale, LENS_MAX, LENS_ZOOM_THRESHOLD } from './chromeLens';

describe('chromeLensScale', () => {
  it('does not magnify at or above the threshold', () => {
    expect(chromeLensScale(1)).toBe(1);
    expect(chromeLensScale(LENS_ZOOM_THRESHOLD)).toBe(1);
    expect(chromeLensScale(2)).toBe(1);
  });

  it('brings the buttons back toward their real size when zoomed out', () => {
    expect(chromeLensScale(0.5)).toBe(2);
    expect(chromeLensScale(0.4)).toBeCloseTo(2.5);
  });

  it('is capped far away', () => {
    expect(chromeLensScale(0.1)).toBe(LENS_MAX);
    expect(chromeLensScale(0.2)).toBe(LENS_MAX);
  });

  it('gives no lens for a zoom nobody measured', () => {
    expect(chromeLensScale(0)).toBe(1);
    expect(chromeLensScale(-1)).toBe(1);
    expect(chromeLensScale(Number.NaN)).toBe(1);
  });
});
