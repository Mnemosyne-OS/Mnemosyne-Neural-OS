// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureHandOverlay.test.tsx — the hands drawn over the board appear only
 * when asked for and while the engine reads, ask the engine for skeletons
 * only then, and draw at the opacity chosen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, cleanup } from '@testing-library/react';
import GestureHandOverlay from './GestureHandOverlay';
import { setGestureEngineStatus } from './gestureEngineStatus';
import { gestureLandmarksWanted } from './gestureDebugStatus';
import { drawHands, scaleAroundWrist } from './handDraw';

const BASE = {
  enabled: true, cameraId: null, sensitivity: 1, calibration: null, quickButton: false, hud: true,
  assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' },
  padHoldMs: 1400, padHidden: [], handOverlay: true, handOverlayOpacity: 0.35, handOverlayScale: 1, learned: {},
} as GestureSettings;

beforeEach(() => {
  cleanup();
  setGestureEngineStatus({ kind: 'idle' });
  vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...BASE } });
});
afterEach(() => { cleanup(); setGestureEngineStatus({ kind: 'idle' }); });

describe('GestureHandOverlay', () => {
  it('draws while the option is on and the engine reads hands', async () => {
    render(<GestureHandOverlay />);
    await waitFor(() => expect(window.mnemo.gesture.get).toHaveBeenCalled());
    expect(screen.queryByTestId('gesture-hand-overlay')).toBeNull();
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    expect(await screen.findByTestId('gesture-hand-overlay')).toBeTruthy();
    expect(gestureLandmarksWanted()).toBe(true);
  });

  it('nothing, and no skeleton asked of the engine, when the option is off', async () => {
    vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...BASE, handOverlay: false } });
    render(<GestureHandOverlay />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    await waitFor(() => expect(window.mnemo.gesture.get).toHaveBeenCalled());
    expect(screen.queryByTestId('gesture-hand-overlay')).toBeNull();
    expect(gestureLandmarksWanted()).toBe(false);
  });

  it('gives the skeleton request back when the camera stops', async () => {
    render(<GestureHandOverlay />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    await screen.findByTestId('gesture-hand-overlay');
    act(() => setGestureEngineStatus({ kind: 'camera-error', message: 'x' } as never));
    expect(screen.queryByTestId('gesture-hand-overlay')).toBeNull();
    expect(gestureLandmarksWanted()).toBe(false);
  });
});

describe('drawHands', () => {
  it('scales every stroke and dot by the opacity chosen', () => {
    const alphas: number[] = [];
    const ctx = new Proxy({}, {
      get: (_t, prop) => (prop === 'setLineDash' || typeof prop !== 'string' ? () => {} : () => {}),
      set: (_t, prop, value) => { if (prop === 'globalAlpha') alphas.push(value as number); return true; },
    }) as unknown as CanvasRenderingContext2D;
    const landmarks = Array.from({ length: 21 }, (_, i) => ({ x: 0.3 + i * 0.01, y: 0.5 }));
    drawHands(ctx, {
      t: 0, pinchClose: 0.045, pinchOpen: 0.075,
      hands: [{ x: 0.5, y: 0.5, confidence: 0.9, pinch: 0.2, landmarks }],
    }, { width: 800, height: 600, aspect: 800 / 600, fit: 1 }, 0.3);
    const drawn = alphas.filter(a => a !== 1);
    expect(drawn.length).toBeGreaterThan(0);
    expect(Math.max(...drawn)).toBeCloseTo(0.9 * 0.3, 5);
  });
});

describe('scaleAroundWrist', () => {
  it('grows the hand around the wrist, which stays where the aim is', () => {
    const pts = [{ x: 100, y: 200 }, { x: 110, y: 180 }, { x: 90, y: 150 }];
    const big = scaleAroundWrist(pts, 2);
    expect(big[0]).toEqual({ x: 100, y: 200 });
    expect(big[1]).toEqual({ x: 120, y: 160 });
    expect(big[2]).toEqual({ x: 80, y: 100 });
  });

  it('leaves the points as they are without a drawable wrist', () => {
    const pts = [{ x: NaN, y: NaN }, { x: 110, y: 180 }];
    expect(scaleAroundWrist(pts, 2)[1]).toEqual({ x: 110, y: 180 });
  });
});
