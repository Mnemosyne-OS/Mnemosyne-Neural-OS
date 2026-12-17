// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * twoHandZoom.test.ts — the second gesture's rules, exercised with no camera.
 *
 * Every case here is a way "pinch both hands and spread them" reads as broken
 * to a human doing it: a zoom that starts from thin air on the first frame
 * two hands happen to be visible, a spread measured against noise instead of
 * a real change, a zoom left running when a hand vanishes, or two hands whose
 * detection ORDER flipped between frames producing a spurious jump.
 */
import { describe, it, expect } from 'vitest';
import {
  stepTwoHandZoom,
  initialTwoHandZoomState,
  type TwoHandZoomState,
  type TwoHandZoomIntent,
  ZOOM_RELEASE_GRACE_MS,
} from './twoHandZoom';
import { DEFAULT_GESTURE_CONFIG, type GestureConfig, type HandSample } from './gestureIntent';

const CFG: GestureConfig = { ...DEFAULT_GESTURE_CONFIG, viewportW: 1000, viewportH: 1000 };

const hand = (over: Partial<HandSample> = {}): HandSample => ({
  x: 0.5,
  y: 0.5,
  confidence: 0.9,
  pinch: 0.01,
  ...over,
});

function run(
  frames: Array<{ t: number; hands: HandSample[] }>,
  start: TwoHandZoomState = initialTwoHandZoomState(),
): { intents: TwoHandZoomIntent[]; state: TwoHandZoomState } {
  let state = start;
  const intents: TwoHandZoomIntent[] = [];
  for (const f of frames) {
    const r = stepTwoHandZoom(state, { t: f.t, hands: f.hands }, CFG);
    state = r.state;
    intents.push(r.intent);
  }
  return { intents, state };
}

/** Two pinched hands 0.2 apart on x, engaged at t=0. */
function engaged(t = 0): TwoHandZoomState {
  const { state } = run([
    { t, hands: [hand({ x: 0.4 }), hand({ x: 0.6 })] },
  ]);
  expect(state.engaged).toBe(true);
  return state;
}

describe('engaging', () => {
  it('does nothing with fewer than two confident hands', () => {
    const { intents, state } = run([{ t: 0, hands: [hand({ pinch: 0.01 })] }]);
    expect(intents[0]).toEqual({ kind: 'idle' });
    expect(state.engaged).toBe(false);
  });

  it('does not engage unless BOTH hands are pinched', () => {
    const { intents, state } = run([
      { t: 0, hands: [hand({ x: 0.4, pinch: 0.01 }), hand({ x: 0.6, pinch: 0.2 })] },
    ]);
    expect(intents[0]).toEqual({ kind: 'idle' });
    expect(state.engaged).toBe(false);
  });

  it('a hand below the confidence floor does not count as the second hand', () => {
    const { state } = run([
      { t: 0, hands: [hand({ x: 0.4 }), hand({ x: 0.6, confidence: 0.1 })] },
    ]);
    expect(state.engaged).toBe(false);
  });

  it('zoom-start carries no factor — the first frame is the reference span, not a change', () => {
    const { intents, state } = run([
      { t: 0, hands: [hand({ x: 0.4 }), hand({ x: 0.6 })] },
    ]);
    expect(intents[0]).toEqual({ kind: 'zoom-start' });
    expect(state.lastSpan).toBeCloseTo(0.2);
  });
});

describe('measuring the spread', () => {
  it('spreading the hands apart reports a factor above 1', () => {
    const state = engaged(0);
    const { intents } = run(
      [{ t: 33, hands: [hand({ x: 0.3 }), hand({ x: 0.7 })] }], // span 0.4, was 0.2
      state,
    );
    expect(intents[0]?.kind).toBe('zoom-move');
    if (intents[0]?.kind === 'zoom-move') expect(intents[0].factor).toBeGreaterThan(1);
  });

  it('bringing the hands together reports a factor below 1', () => {
    const state = engaged(0);
    const { intents } = run(
      [{ t: 33, hands: [hand({ x: 0.45 }), hand({ x: 0.55 })] }], // span 0.1, was 0.2
      state,
    );
    expect(intents[0]?.kind).toBe('zoom-move');
    if (intents[0]?.kind === 'zoom-move') expect(intents[0].factor).toBeLessThan(1);
  });

  it('applies gain as an exponent on the ratio, never a linear multiply', () => {
    const state = engaged(0); // span 0.2
    const cfg2: GestureConfig = { ...CFG, gain: 2 };
    // span 0.6 (hands at 0.2 and 0.8) — ratio 3. Exponent gives 3^2 = 9;
    // a linear "gain × ratio" would give a different, wrong number (6),
    // which is the failure this test exists to catch.
    const r = stepTwoHandZoom(state, { t: 33, hands: [hand({ x: 0.2 }), hand({ x: 0.8 })] }, cfg2);
    expect(r.intent.kind).toBe('zoom-move');
    if (r.intent.kind === 'zoom-move') expect(r.intent.factor).toBeCloseTo(9);
  });

  it('a change below the jitter floor holds the anchor instead of reporting it', () => {
    const state = engaged(0);
    const { intents, state: next } = run(
      [{ t: 33, hands: [hand({ x: 0.4005 }), hand({ x: 0.5995 })] }], // span 0.199, ratio 0.995
      state,
    );
    expect(intents[0]).toEqual({ kind: 'idle' });
    expect(next.lastSpan).toBeCloseTo(0.2); // unchanged — held, not lost
  });

  it('does not care which hand is reported first — the metric is symmetric', () => {
    const state = engaged(0);
    const a = stepTwoHandZoom(state, { t: 33, hands: [hand({ x: 0.3 }), hand({ x: 0.7 })] }, CFG);
    const b = stepTwoHandZoom(state, { t: 33, hands: [hand({ x: 0.7 }), hand({ x: 0.3 })] }, CFG);
    expect(a.intent).toEqual(b.intent);
  });
});

describe('ending', () => {
  it('either hand opening, longer than a blink, ends it as released', () => {
    const state = engaged(0);
    const open = (t: number) => ({ t, hands: [hand({ x: 0.4, pinch: 0.2 }), hand({ x: 0.6, pinch: 0.01 })] });
    const { intents } = run([open(33), open(33 + ZOOM_RELEASE_GRACE_MS + 30)], state);
    expect(intents[0]).toEqual({ kind: 'idle' });
    expect(intents[1]).toEqual({ kind: 'zoom-end', reason: 'released' });
  });

  it('a pinch that loosens for one frame keeps the zoom alive (« zoom saccadé »)', () => {
    const state = engaged(0);
    const { intents } = run([
      { t: 33, hands: [hand({ x: 0.4, pinch: 0.2 }), hand({ x: 0.6, pinch: 0.01 })] },
      { t: 66, hands: [hand({ x: 0.35 }), hand({ x: 0.65 })] },
    ], state);
    expect(intents.map(i => i.kind)).not.toContain('zoom-end');
    expect(intents[1]?.kind).toBe('zoom-move');
  });

  it('one hand leaving the frame ends it as lost, never released', () => {
    const state = engaged(0);
    const { intents } = run([{ t: 33, hands: [hand({ x: 0.4 })] }], state);
    expect(intents[0]).toEqual({ kind: 'zoom-end', reason: 'lost' });
  });

  it('an unmeasurable pinch is tolerated briefly, then ends as stale', () => {
    const state = engaged(0);
    const holding = run(
      [{ t: 60, hands: [hand({ x: 0.4, pinch: null }), hand({ x: 0.6 })] }],
      state,
    );
    expect(holding.intents[0]).toEqual({ kind: 'idle' });
    expect(holding.state.engaged).toBe(true);

    const gone = run(
      [{ t: 60 + CFG.unknownPinchGraceMs + 1, hands: [hand({ x: 0.4, pinch: null }), hand({ x: 0.6 })] }],
      holding.state,
    );
    expect(gone.intents[0]).toEqual({ kind: 'zoom-end', reason: 'stale' });
  });

  it('no observation for staleMs ends a live zoom as stale', () => {
    const state = engaged(0);
    const { intents } = run(
      [{ t: CFG.staleMs + 1, hands: [hand({ x: 0.4 }), hand({ x: 0.6 })] }],
      state,
    );
    expect(intents[0]).toEqual({ kind: 'zoom-end', reason: 'stale' });
  });

  it('an unknown pinch never STARTS a zoom', () => {
    const { intents, state } = run([
      { t: 0, hands: [hand({ x: 0.4, pinch: null }), hand({ x: 0.6 })] },
    ]);
    expect(intents[0]).toEqual({ kind: 'idle' });
    expect(state.engaged).toBe(false);
  });
});
