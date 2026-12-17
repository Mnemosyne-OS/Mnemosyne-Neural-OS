// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralGestureCamera.test.ts — the map's camera moved by a hand moves like
 * the mouse moves it, within the same bounds.
 */
import { describe, it, expect } from 'vitest';
import { panView, zoomView, orbitRotateOffset, orbitZoomDistance, ORBIT_GESTURE_SPEED, VIEW_SCALE_MAX, VIEW_SCALE_MIN } from './neuralGestureCamera';

describe('2D and atlas', () => {
  it('a pan adds to the translation, like a drag', () => {
    expect(panView({ x: 10, y: 20, scale: 2 }, 5, -3)).toEqual({ x: 15, y: 17, scale: 2 });
  });

  it('an unreadable pan moves nothing', () => {
    const t = { x: 1, y: 2, scale: 1 };
    expect(panView(t, NaN, 3)).toBe(t);
  });

  it('a zoom keeps the centre point where it is', () => {
    const t = { x: 100, y: 50, scale: 1 };
    const z = zoomView(t, 2, 400, 300);
    // The world point under (400, 300) is (300, 250); after the zoom it maps back there.
    expect(300 * z.scale + z.x).toBeCloseTo(400);
    expect(250 * z.scale + z.y).toBeCloseTo(300);
    expect(z.scale).toBe(2);
  });

  it('is clamped like the wheel, and the centre still holds at the clamp', () => {
    const z = zoomView({ x: 0, y: 0, scale: 6 }, 10, 200, 200);
    expect(z.scale).toBe(VIEW_SCALE_MAX);
    expect((200 / 6) * z.scale + z.x).toBeCloseTo(200);
    expect(zoomView({ x: 0, y: 0, scale: 0.2 }, 0.01, 0, 0).scale).toBe(VIEW_SCALE_MIN);
  });

  it('a factor that is not a scale does nothing', () => {
    const t = { x: 1, y: 2, scale: 1 };
    expect(zoomView(t, 0, 0, 0)).toBe(t);
    expect(zoomView(t, -2, 0, 0)).toBe(t);
  });
});

describe('3D orbit', () => {
  // A quarter turn: the drag that turns the view by pi/2 at this height.
  const H = 1000;
  const quarter = (Math.PI / 2) / ((2 * Math.PI * ORBIT_GESTURE_SPEED) / H);

  it('a sideways drag turns the camera around the target, at the same distance (« il pivote pas »)', () => {
    const m = orbitRotateOffset({ x: 0, y: 0, z: 100 }, H, quarter, 0);
    expect(m?.x).toBeCloseTo(-100);
    expect(m?.y).toBeCloseTo(0);
    expect(m?.z).toBeCloseTo(0, 6);
    expect(Math.hypot(m!.x, m!.y, m!.z)).toBeCloseTo(100);
  });

  it('an upward drag tilts it, and never past the pole', () => {
    // Hand up: the camera goes under, so the map tilts up with the hand.
    const m = orbitRotateOffset({ x: 0, y: 0, z: 100 }, H, 0, -quarter / 2);
    expect(m?.y).toBeCloseTo(-100 * Math.SQRT1_2);
    const over = orbitRotateOffset({ x: 0, y: 0, z: 100 }, H, 0, quarter * 3);
    expect(over!.y).toBeGreaterThan(99.9);
    expect(over!.y).toBeLessThan(100);
  });

  it('refuses a view it cannot measure', () => {
    expect(orbitRotateOffset({ x: 0, y: 0, z: 100 }, 0, 1, 1)).toBeNull();
    expect(orbitRotateOffset({ x: 0, y: 0, z: 0 }, H, 1, 1)).toBeNull();
    expect(orbitRotateOffset({ x: NaN, y: 0, z: 100 }, H, 1, 1)).toBeNull();
  });

  it('a zoom divides the distance, within the controls limits', () => {
    expect(orbitZoomDistance(500, 2, 100, 1500)).toBe(250);
    expect(orbitZoomDistance(500, 100, 100, 1500)).toBe(100);
    expect(orbitZoomDistance(500, 0.1, 100, 1500)).toBe(1500);
    expect(orbitZoomDistance(500, 0, 100, 1500)).toBeNull();
  });
});
