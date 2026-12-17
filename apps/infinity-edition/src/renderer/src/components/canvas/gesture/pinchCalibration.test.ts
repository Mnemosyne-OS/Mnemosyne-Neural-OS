// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { median, deriveThresholds } from './pinchCalibration';

describe('median', () => {
  it('is null for an empty sample set', () => {
    expect(median([])).toBeNull();
  });

  it('is the middle value for an odd count', () => {
    expect(median([0.3, 0.1, 0.2])).toBe(0.2);
  });

  it('averages the two middle values for an even count', () => {
    expect(median([0.1, 0.2, 0.3, 0.4])).toBeCloseTo(0.25);
  });

  it('is robust to one outlier frame', () => {
    expect(median([0.05, 0.06, 0.05, 0.9, 0.05])).toBeCloseTo(0.05);
  });

  it('does not mutate the input array', () => {
    const samples = [0.3, 0.1, 0.2];
    median(samples);
    expect(samples).toEqual([0.3, 0.1, 0.2]);
  });
});

describe('deriveThresholds', () => {
  it('places pinchClose and pinchOpen inside the measured span, in order', () => {
    const r = deriveThresholds(0.02, 0.18);
    expect(r).not.toBeNull();
    expect(r!.pinchClose).toBeGreaterThan(0.02);
    expect(r!.pinchOpen).toBeGreaterThan(r!.pinchClose);
    expect(r!.pinchOpen).toBeLessThan(0.18);
  });

  it('keeps a hysteresis gap between close and open, never a single shared threshold', () => {
    const r = deriveThresholds(0.02, 0.18);
    expect(r!.pinchOpen - r!.pinchClose).toBeGreaterThan(0);
  });

  it('refuses an inverted pair (open measured smaller than closed)', () => {
    expect(deriveThresholds(0.18, 0.02)).toBeNull();
  });

  it('refuses two samples too close together to mean two different gestures', () => {
    expect(deriveThresholds(0.05, 0.055)).toBeNull();
  });

  it('refuses a non-finite sample rather than propagating NaN thresholds', () => {
    expect(deriveThresholds(NaN, 0.18)).toBeNull();
    expect(deriveThresholds(0.02, Infinity)).toBeNull();
  });

  it('refuses a negative sample', () => {
    expect(deriveThresholds(-0.1, 0.18)).toBeNull();
  });
});

describe('the saved pair carries its unit', () => {
  it('is stamped palm-normalised, the stamp main requires to keep it', async () => {
    // main drops a pair without `space: 'palm'` (gestureSettingsModel): an
    // unstamped pair would make every « Save » vanish on the next read.
    const r = deriveThresholds(0.02, 0.18);
    expect(r?.space).toBe('palm');
    const { normaliseGestureSettings } = await import('../../../../../shared/gesture/gestureSettingsModel');
    expect(normaliseGestureSettings({ enabled: true, calibration: r }).calibration).toEqual(r);
  });
});
