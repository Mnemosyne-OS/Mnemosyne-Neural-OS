// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * oneHandSwipe.test.ts — this file only needs to prove the WRAPPING is
 * correct (which hand feeds the tracker); the travel math itself is
 * swipeTracking.test.ts's job, already covered there and in twoHandSwipe's
 * own tests via the same shared core.
 */
import { describe, it, expect } from 'vitest';
import { stepOneHandSwipe, initialOneHandSwipeState } from './oneHandSwipe';
import { DEFAULT_GESTURE_CONFIG, type GestureConfig, type HandSample } from './gestureIntent';

const CFG: GestureConfig = { ...DEFAULT_GESTURE_CONFIG, viewportW: 1000, viewportH: 1000 };

const openHand = (over: Partial<HandSample> = {}): HandSample => ({
  x: 0.5, y: 0.5, confidence: 0.9, pinch: 0.2, ...over,
});

describe('stepOneHandSwipe', () => {
  it('does nothing with no open hand', () => {
    const r = stepOneHandSwipe(initialOneHandSwipeState(), { t: 0, hands: [] }, CFG);
    expect(r.intent).toEqual({ kind: 'idle' });
  });

  it('a pinched hand does not count — swipe needs an OPEN hand', () => {
    const r = stepOneHandSwipe(initialOneHandSwipeState(), { t: 0, hands: [openHand({ pinch: 0.01 })] }, CFG);
    expect(r.state.tracking).toBe(false);
  });

  it('tracks the single open hand and confirms a decisive swipe', () => {
    const started = stepOneHandSwipe(initialOneHandSwipeState(), { t: 0, hands: [openHand({ x: 0.3 })] }, CFG).state;
    const r = stepOneHandSwipe(started, { t: 100, hands: [openHand({ x: 0.6 })] }, CFG); // travel 0.3
    expect(r.intent).toEqual({ kind: 'swipe', direction: 1 });
  });

  it('picks the MOST CONFIDENT open hand when two are visible', () => {
    const r = stepOneHandSwipe(
      initialOneHandSwipeState(),
      { t: 0, hands: [openHand({ x: 0.2, confidence: 0.5 }), openHand({ x: 0.8, confidence: 0.95 })] },
      CFG,
    );
    expect(r.state.originX).toBeCloseTo(0.8);
  });
});
