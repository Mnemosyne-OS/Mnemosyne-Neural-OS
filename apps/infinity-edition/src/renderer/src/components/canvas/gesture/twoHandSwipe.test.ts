// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * twoHandSwipe.test.ts — decisive travel within a window counts, a slow
 * drift or a lingering stillness does not (that is `twoHandZoom`'s recenter
 * pose, and this module has no opinion about it).
 */
import { describe, it, expect } from 'vitest';
import { stepTwoHandSwipe, initialTwoHandSwipeState, type TwoHandSwipeState } from './twoHandSwipe';
import { DEFAULT_GESTURE_CONFIG, type GestureConfig, type HandSample } from './gestureIntent';

const CFG: GestureConfig = { ...DEFAULT_GESTURE_CONFIG, viewportW: 1000, viewportH: 1000 };

const openHand = (over: Partial<HandSample> = {}): HandSample => ({
  x: 0.5,
  y: 0.5,
  confidence: 0.9,
  pinch: 0.2, // above pinchOpen (0.075) — "open"
  ...over,
});

function run(
  frames: Array<{ t: number; hands: HandSample[] }>,
  start: TwoHandSwipeState = initialTwoHandSwipeState(),
) {
  let state = start;
  const intents = [];
  for (const f of frames) {
    const r = stepTwoHandSwipe(state, { t: f.t, hands: f.hands }, CFG);
    state = r.state;
    intents.push(r.intent);
  }
  return { intents, state };
}

describe('tracking', () => {
  it('does nothing with fewer than two open hands', () => {
    const { intents, state } = run([{ t: 0, hands: [openHand()] }]);
    expect(intents[0]).toEqual({ kind: 'idle' });
    expect(state.tracking).toBe(false);
  });

  it('a pinched hand does not count as open', () => {
    const { state } = run([
      { t: 0, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6, pinch: 0.01 })] },
    ]);
    expect(state.tracking).toBe(false);
  });

  it('an unmeasurable pinch does not count as open (unknown, not open)', () => {
    const { state } = run([
      { t: 0, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6, pinch: null })] },
    ]);
    expect(state.tracking).toBe(false);
  });

  it('starts tracking from the midpoint on the first qualifying frame', () => {
    const { state } = run([
      { t: 0, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6 })] },
    ]);
    expect(state.tracking).toBe(true);
    expect(state.originX).toBeCloseTo(0.5);
  });
});

describe('confirming a swipe', () => {
  it('decisive rightward travel within the window confirms direction 1', () => {
    const started = run([{ t: 0, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6 })] }]).state;
    // midpoint moves from 0.5 to 0.7 — travel 0.2, above the 0.18 default threshold
    const { intents } = run(
      [{ t: 100, hands: [openHand({ x: 0.6 }), openHand({ x: 0.8 })] }],
      started,
    );
    expect(intents[0]).toEqual({ kind: 'swipe', direction: 1 });
  });

  it('decisive leftward travel confirms direction -1', () => {
    const started = run([{ t: 0, hands: [openHand({ x: 0.6 }), openHand({ x: 0.8 })] }]).state;
    const { intents } = run(
      [{ t: 100, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6 })] }],
      started,
    );
    expect(intents[0]).toEqual({ kind: 'swipe', direction: -1 });
  });

  it('a swipe resets tracking so the next one needs its own decisive travel', () => {
    const started = run([{ t: 0, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6 })] }]).state;
    const { state } = run(
      [{ t: 100, hands: [openHand({ x: 0.6 }), openHand({ x: 0.8 })] }],
      started,
    );
    expect(state).toEqual(initialTwoHandSwipeState());
  });
});

describe('what does NOT confirm', () => {
  it('travel below the threshold stays idle', () => {
    const started = run([{ t: 0, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6 })] }]).state;
    const { intents } = run(
      [{ t: 100, hands: [openHand({ x: 0.45 }), openHand({ x: 0.65 })] }], // travel 0.05
      started,
    );
    expect(intents[0]).toEqual({ kind: 'idle' });
  });

  it('the SAME decisive travel spread past maxMs does not confirm — a drift, not a swipe', () => {
    const started = run([{ t: 0, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6 })] }]).state;
    const { intents } = run(
      [{ t: 700, hands: [openHand({ x: 0.6 }), openHand({ x: 0.8 })] }], // past the 600ms default window
      started,
    );
    expect(intents[0]).toEqual({ kind: 'idle' });
  });

  it('two hands held stationary never confirms, however long — that is recenter, not a swipe', () => {
    let state = run([{ t: 0, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6 })] }]).state;
    for (let i = 1; i <= 20; i++) {
      const r = stepTwoHandSwipe(state, { t: i * 50, hands: [openHand({ x: 0.4 }), openHand({ x: 0.6 })] }, CFG);
      state = r.state;
      expect(r.intent).toEqual({ kind: 'idle' });
    }
  });
});
