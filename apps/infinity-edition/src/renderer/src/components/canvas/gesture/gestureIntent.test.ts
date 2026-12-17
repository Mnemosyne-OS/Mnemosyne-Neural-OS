// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * gestureIntent.test.ts — the rules that decide what a camera signal MEANS.
 *
 * Every case here is a way the feature reads as broken to a human holding
 * their hand up: a plane that jumps when they commit, a window dropped by one
 * occluded frame, a grab left hanging when the tracker dies, or a coordinate
 * the tracker never actually measured being acted on.
 */
import { describe, it, expect } from 'vitest';
import {
  stepGesture,
  initialGestureState,
  DEFAULT_GESTURE_CONFIG,
  type GestureConfig,
  type GestureState,
  type HandSample,
  type GestureIntent,
} from './gestureIntent';

const CFG: GestureConfig = { ...DEFAULT_GESTURE_CONFIG, viewportW: 1000, viewportH: 1000 };

const hand = (over: Partial<HandSample> = {}): HandSample => ({
  x: 0.5,
  y: 0.5,
  confidence: 0.9,
  pinch: 0.2,
  ...over,
});

/** Feed a sequence of frames, returning every intent in order. */
function run(
  frames: Array<{ t: number; hands: HandSample[] }>,
  start: GestureState = initialGestureState(),
): { intents: GestureIntent[]; state: GestureState } {
  let state = start;
  const intents: GestureIntent[] = [];
  for (const f of frames) {
    const r = stepGesture(state, { t: f.t, hands: f.hands }, CFG);
    state = r.state;
    intents.push(r.intent);
  }
  return { intents, state };
}

/** Assert an intent is a move, and hand back its deltas narrowed. */
function expectMove(i: GestureIntent | undefined): { dx: number; dy: number } {
  expect(i?.kind).toBe('grab-move');
  if (!i || i.kind !== 'grab-move') throw new Error('not a move');
  return { dx: i.dx, dy: i.dy };
}

/** Drive the machine into a live grab at (x, y), discarding the intents. */
function grabbingAt(x: number, y: number, t = 100): GestureState {
  const { state } = run([{ t, hands: [hand({ x, y, pinch: 0.01 })] }]);
  expect(state.grabbing).toBe(true);
  return state;
}

describe('what the tracker did not measure', () => {
  it('reports idle — never the last known position — when confidence is below the floor', () => {
    const { intents } = run([
      { t: 0, hands: [hand({ x: 0.4, y: 0.4 })] },
      { t: 33, hands: [hand({ x: 0.4, y: 0.4, confidence: 0.2 })] },
    ]);
    expect(intents[0]).toEqual({ kind: 'tracking', x: 0.4, y: 0.4 });
    expect(intents[1]).toEqual({ kind: 'idle' });
  });

  it('a hand classified with hesitation (handedness 0.55) is still read (the right hand failed to validate)', () => {
    const { intents } = run([{ t: 0, hands: [hand({ x: 0.4, y: 0.4, confidence: 0.55 })] }]);
    expect(intents[0]).toEqual({ kind: 'tracking', x: 0.4, y: 0.4 });
  });

  it('ends a live grab as LOST, not released, when the hand leaves the frame', () => {
    const { intents } = run([{ t: 133, hands: [] }, { t: 133 + CFG.releaseHoldMs, hands: [] }], grabbingAt(0.5, 0.5));
    expect(intents[0]).toEqual({ kind: 'idle' });
    expect(intents[1]).toEqual({ kind: 'grab-end', reason: 'lost' });
  });

  it('never starts a grab from an unmeasurable pinch', () => {
    const { intents, state } = run([{ t: 0, hands: [hand({ pinch: null })] }]);
    expect(intents[0]).toEqual({ kind: 'tracking', x: 0.5, y: 0.5 });
    expect(state.grabbing).toBe(false);
  });

  it('holds a live grab through a brief occlusion, then gives up NAMED', () => {
    const held = run(
      [{ t: 120, hands: [hand({ pinch: null })] }],
      grabbingAt(0.5, 0.5, 100),
    );
    expect(held.intents[0]).toEqual({ kind: 'idle' });
    expect(held.state.grabbing).toBe(true);

    // Past the grace window, but still inside staleMs of the last frame — so
    // it is the occlusion rule firing here, not the no-frames-at-all one.
    const gone = run([{ t: 330, hands: [hand({ pinch: null })] }], held.state);
    expect(gone.intents[0]).toEqual({ kind: 'grab-end', reason: 'stale' });
  });
});

describe('the commit itself', () => {
  it('emits no delta on the frame the pinch closes', () => {
    // The hand has MOVED between the two frames: closing a pinch drags the
    // centroid with it. Acting on that movement throws the plane exactly when
    // the human commits.
    const { intents } = run([
      { t: 0, hands: [hand({ x: 0.40, y: 0.40, pinch: 0.2 })] },
      { t: 33, hands: [hand({ x: 0.46, y: 0.44, pinch: 0.01 })] },
    ]);
    expect(intents[1]).toEqual({ kind: 'grab-start', x: 0.46, y: 0.44 });
    expect(intents.some(i => i.kind === 'grab-move')).toBe(false);
  });

  it('measures the first move from where the grab started, not from before it', () => {
    const state = grabbingAt(0.5, 0.5);
    const { intents } = run([{ t: 133, hands: [hand({ x: 0.6, y: 0.5, pinch: 0.01 })] }], state);
    const move = expectMove(intents[0]);
    expect(move.dx).toBeCloseTo(100, 6);
    expect(move.dy).toBeCloseTo(0, 6);
  });

  it('only a released pinch is a deliberate end', () => {
    const state = grabbingAt(0.5, 0.5);
    const { intents } = run([{ t: 133, hands: [hand({ pinch: 0.2 })] }, { t: 133 + CFG.releaseHoldMs, hands: [hand({ pinch: 0.2 })] }], state);
    expect(intents[1]).toEqual({ kind: 'grab-end', reason: 'released' });
  });
});

describe('a hand that turns mid-move keeps its grab (field report 2026-10-01: « ça décroche »)', () => {
  it('a pinch that reads open for one frame, then closed again, never lets go', () => {
    const { intents, state } = run([
      { t: 133, hands: [hand({ pinch: 0.2 })] },
      { t: 166, hands: [hand({ x: 0.55, pinch: 0.01 })] },
    ], grabbingAt(0.5, 0.5));
    expect(intents[0]).toEqual({ kind: 'idle' });
    expect(intents.some(i => i.kind === 'grab-end')).toBe(false);
    expect(intents[1]?.kind).toBe('grab-move');
    expect(state.grabbing).toBe(true);
  });
  it('a hand missing for one frame keeps the grab', () => {
    const { intents, state } = run([
      { t: 133, hands: [] },
      { t: 166, hands: [hand({ x: 0.55, pinch: 0.01 })] },
    ], grabbingAt(0.5, 0.5));
    expect(intents.some(i => i.kind === 'grab-end')).toBe(false);
    expect(state.grabbing).toBe(true);
  });
  it('the open time is counted from the FIRST open frame, not reset by each one', () => {
    const { intents } = run([
      { t: 133, hands: [hand({ pinch: 0.2 })] },
      { t: 133 + CFG.releaseHoldMs - 1, hands: [hand({ pinch: 0.2 })] },
      { t: 133 + CFG.releaseHoldMs, hands: [hand({ pinch: 0.2 })] },
    ], grabbingAt(0.5, 0.5));
    expect(intents[1]).toEqual({ kind: 'idle' });
    expect(intents[2]).toEqual({ kind: 'grab-end', reason: 'released' });
  });
});

describe('hysteresis', () => {
  it('a pinch between the two thresholds neither starts nor ends a grab', () => {
    const between = (CFG.pinchClose + CFG.pinchOpen) / 2;

    // Not grabbing: stays not grabbing.
    const open = run([{ t: 0, hands: [hand({ pinch: between })] }]);
    expect(open.state.grabbing).toBe(false);

    // Grabbing: stays grabbing. With a single threshold this would release,
    // and the plane would stutter while the fingers sit at the boundary.
    const closed = run(
      [{ t: 133, hands: [hand({ x: 0.5, y: 0.5, pinch: between })] }],
      grabbingAt(0.5, 0.5),
    );
    expect(closed.state.grabbing).toBe(true);
    expect(closed.intents[0]?.kind).not.toBe('grab-end');
  });
});

describe('noise', () => {
  it('swallows movement below the jitter floor', () => {
    const state = grabbingAt(0.5, 0.5);
    // 0.001 of a 1000px viewport = 1px, under the 2px floor.
    const { intents } = run([{ t: 133, hands: [hand({ x: 0.501, y: 0.5, pinch: 0.01 })] }], state);
    expect(intents[0]).toEqual({ kind: 'idle' });
  });

  it('accumulates sub-floor movement instead of losing it', () => {
    // Four 0.5px steps in a row must eventually move the plane: holding the
    // anchor means the fourth frame sees 2px of travel, not 0.5px forever.
    // Drop the anchor on every idle and a slow hand can never pan at all.
    let state = grabbingAt(0.5, 0.5);
    const seen: GestureIntent[] = [];
    for (let i = 1; i <= 4; i++) {
      const r = stepGesture(
        state,
        { t: 100 + i * 33, hands: [hand({ x: 0.5 + i * 0.0005, y: 0.5, pinch: 0.01 })] },
        CFG,
      );
      state = r.state;
      seen.push(r.intent);
    }
    expect(seen.map(i => i.kind)).toEqual(['idle', 'idle', 'idle', 'grab-move']);
    expect(expectMove(seen[3]).dx).toBeCloseTo(2, 6);
  });

  it('treats an impossible jump as a different hand and drops the grab', () => {
    const state = grabbingAt(0.2, 0.2);
    const { intents } = run([{ t: 133, hands: [hand({ x: 0.9, y: 0.9, pinch: 0.01 })] }], state);
    expect(intents[0]).toEqual({ kind: 'grab-end', reason: 'lost' });
  });

  it('follows the most confident hand, not the first one reported', () => {
    const a = hand({ x: 0.2, y: 0.2, confidence: 0.65 });
    const b = hand({ x: 0.8, y: 0.8, confidence: 0.95 });
    const first = run([{ t: 0, hands: [a, b] }]);
    const swapped = run([{ t: 0, hands: [b, a] }]);
    expect(first.intents[0]).toEqual({ kind: 'tracking', x: 0.8, y: 0.8 });
    expect(swapped.intents[0]).toEqual(first.intents[0]);
  });

  // ── Continuity: a LIVE grab follows the hand it is holding ──────────────
  //
  // 🚨 Confidence here is MediaPipe's handedness score, near 1.0 for every
  // hand it sees at all, and its ordering can flip between frames. Since
  // frameOwner.ts lets a live pan keep its frames whatever the other hand is
  // doing, "most confident this frame" would hand the grab to the OTHER hand
  // mid-pan — and maxJumpPerStep, doing exactly its job, would end it as
  // `lost`. A pan that drops itself because a second hand was in the room.

  it('🚨 keeps panning with the hand it is holding when a MORE confident one appears', () => {
    const held = hand({ x: 0.22, y: 0.2, pinch: 0.01, confidence: 0.7 });
    const intruder = hand({ x: 0.8, y: 0.8, pinch: 0.01, confidence: 0.99 });
    const { intents } = run([{ t: 33, hands: [intruder, held] }], grabbingAt(0.2, 0.2));
    // It moved by the HELD hand's 0.02, not jumped to the intruder.
    const moved = intents[0] as { kind: string; dx: number; dy: number };
    expect(moved.kind).toBe('grab-move');
    expect(moved.dx).toBeCloseTo(20);   // 0.02 of a 1000px viewport
    expect(moved.dy).toBeCloseTo(0);
  });

  it('does not end the grab as lost just because another hand is across the frame', () => {
    const held = hand({ x: 0.21, y: 0.2, pinch: 0.01, confidence: 0.7 });
    const intruder = hand({ x: 0.9, y: 0.9, pinch: 0.01, confidence: 0.99 });
    const { intents } = run([{ t: 33, hands: [intruder, held] }], grabbingAt(0.2, 0.2));
    expect(intents[0]).not.toEqual({ kind: 'grab-end', reason: 'lost' });
  });

  it('still ends the grab as lost when the hand it was holding really teleports', () => {
    // Continuity picks the nearest, but nearest is not "any distance at all":
    // one hand, far from where it was, is still the tracker losing it.
    const { intents } = run(
      [{ t: 33, hands: [hand({ x: 0.9, y: 0.9, pinch: 0.01 })] }],
      grabbingAt(0.2, 0.2),
    );
    expect(intents[0]).toEqual({ kind: 'grab-end', reason: 'lost' });
  });

  it('picks by confidence again once nothing is held', () => {
    // ⚖️ Continuity is for a LIVE grab only. With nothing held, switching to
    // the more confident hand is the right answer and costs nothing.
    const near = hand({ x: 0.21, y: 0.2, confidence: 0.65 });
    const far = hand({ x: 0.8, y: 0.8, confidence: 0.95 });
    const { intents } = run([{ t: 0, hands: [near, far] }]);
    expect(intents[0]).toEqual({ kind: 'tracking', x: 0.8, y: 0.8 });
  });

  it('reports WHICH hand it chose, so the engine reads the same one', () => {
    // The engine drives the cursor and the grab-arming gate off this. Before
    // it existed it used "the only hand in frame", which is null the instant
    // a second hand appears — blanking the cursor mid-pan.
    const held = hand({ x: 0.21, y: 0.2, pinch: 0.01, confidence: 0.7 });
    const intruder = hand({ x: 0.9, y: 0.2, pinch: 0.5, confidence: 0.99 });
    const r = stepGesture(grabbingAt(0.2, 0.2), { t: 33, hands: [intruder, held] }, CFG);
    expect(r.hand?.x).toBeCloseTo(0.21);
  });

  it('reports no hand when there was none to choose', () => {
    expect(stepGesture(initialGestureState(), { t: 0, hands: [] }, CFG).hand).toBeNull();
  });
});

describe('the tracker dying', () => {
  it('lets go of a grab that has heard nothing for too long', () => {
    const state = grabbingAt(0.5, 0.5, 100);
    // Same position, same closed pinch — the only thing wrong is the gap.
    const { intents } = run([{ t: 100 + CFG.staleMs + 1, hands: [hand({ pinch: 0.01 })] }], state);
    expect(intents[0]).toEqual({ kind: 'grab-end', reason: 'stale' });
  });

  it('does not let go while frames keep arriving', () => {
    let state = grabbingAt(0.5, 0.5, 0);
    for (let t = 33; t <= 2000; t += 33) {
      const r = stepGesture(state, { t, hands: [hand({ pinch: 0.01 })] }, CFG);
      expect(r.intent.kind).not.toBe('grab-end');
      state = r.state;
    }
    expect(state.grabbing).toBe(true);
  });
});
