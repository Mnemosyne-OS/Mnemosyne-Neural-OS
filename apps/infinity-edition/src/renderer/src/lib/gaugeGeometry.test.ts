// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { angleForPct, pointOnDial, dialArcPath, dialTicks, GAUGE_SWEEP_START, GAUGE_SWEEP_END } from './gaugeGeometry';

describe('angleForPct', () => {
  it('maps 0% to the sweep start and 100% to the sweep end', () => {
    expect(angleForPct(0)).toBe(GAUGE_SWEEP_START);
    expect(angleForPct(100)).toBe(GAUGE_SWEEP_END);
  });

  it('maps 50% to straight up (0°) — the top of the dial', () => {
    expect(angleForPct(50)).toBe(0);
  });

  it('clamps out-of-range percentages instead of pointing past either end', () => {
    expect(angleForPct(-20)).toBe(GAUGE_SWEEP_START);
    expect(angleForPct(150)).toBe(GAUGE_SWEEP_END);
  });
});

describe('pointOnDial', () => {
  it('places 0° (straight up) directly above the center', () => {
    const p = pointOnDial(80, 72, 48, 0);
    expect(p.x).toBeCloseTo(80);
    expect(p.y).toBeCloseTo(72 - 48);
  });

  it('places 90° (clockwise from up) directly right of the center', () => {
    const p = pointOnDial(80, 72, 48, 90);
    expect(p.x).toBeCloseTo(80 + 48);
    expect(p.y).toBeCloseTo(72);
  });

  it('places -90° (counter-clockwise from up) directly left of the center', () => {
    const p = pointOnDial(80, 72, 48, -90);
    expect(p.x).toBeCloseTo(80 - 48);
    expect(p.y).toBeCloseTo(72);
  });
});

describe('dialArcPath', () => {
  it('starts and ends at the same points pointOnDial would compute', () => {
    const d = dialArcPath(80, 72, 48, 0, 100);
    const start = pointOnDial(80, 72, 48, GAUGE_SWEEP_START);
    const end = pointOnDial(80, 72, 48, GAUGE_SWEEP_END);
    expect(d).toContain(`M ${start.x} ${start.y}`);
    expect(d).toContain(`${end.x} ${end.y}`);
  });

  it('sets the large-arc flag for the full 0→100 track (240° > 180°)', () => {
    const d = dialArcPath(80, 72, 48, 0, 100);
    // "A r r 0 <large-arc-flag> <sweep-flag> x y"
    expect(d).toMatch(/A 48 48 0 1 1/);
  });

  it('clears the large-arc flag for a narrow zone', () => {
    const d = dialArcPath(80, 72, 48, 0, 20);
    expect(d).toMatch(/A 48 48 0 0 1/);
  });
});

describe('dialTicks', () => {
  it('produces one tick per step, inclusive of both ends', () => {
    const ticks = dialTicks(80, 72, 54, 46, 25);
    expect(ticks).toHaveLength(5); // 0, 25, 50, 75, 100
  });

  it('each tick pairs an inner and an outer point on the same ray', () => {
    const ticks = dialTicks(80, 72, 54, 46, 100);
    const [inner, outer] = ticks[0]!;
    // Both at angle -120° from a shared center — same direction, different radius.
    // toBeCloseTo(2) tolerates the 2-decimal rounding pointOnDial applies to each
    // coordinate independently, which nudges the resulting angle by a few
    // thousandths of a radian even on a perfectly shared ray.
    const dirInner = Math.atan2(inner.x - 80, -(inner.y - 72));
    const dirOuter = Math.atan2(outer.x - 80, -(outer.y - 72));
    expect(dirInner).toBeCloseTo(dirOuter, 2);
  });
});
