// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * frameOwner.test.ts — the arbitration, exercised with no camera.
 *
 * The cases that matter are the field report's: a pan must survive a hand
 * wandering into frame, and must still be interruptible on purpose.
 */
import { describe, it, expect } from 'vitest';
import {
  stepFrameOwner, initialFrameOwnerState, pinchStateOf, pairPoseOf,
  COMMIT_FRAMES, INTERRUPT_FRAMES,
  type FrameOwnerObservation, type FrameOwnerState, type FrameOwner,
} from './frameOwner';

const IDLE: FrameOwnerObservation = {
  panLive: false, twoHandLive: false, pair: null, twoHandOpenUseful: true,
};

/** Run n identical frames, returning the last owner and the carried state. */
function run(
  obs: FrameOwnerObservation,
  n: number,
  from: FrameOwnerState = initialFrameOwnerState(),
): { owner: FrameOwner; state: FrameOwnerState } {
  let state = from;
  let owner: FrameOwner = 'single';
  for (let i = 0; i < n; i++) {
    const r = stepFrameOwner(state, obs);
    state = r.state;
    owner = r.owner;
  }
  return { owner, state };
}

describe('pinchStateOf', () => {
  it('names all four readings against the thresholds in force', () => {
    expect(pinchStateOf(0.02, 0.045, 0.075)).toBe('closed');
    expect(pinchStateOf(0.045, 0.045, 0.075)).toBe('closed');   // inclusive
    expect(pinchStateOf(0.06, 0.045, 0.075)).toBe('between');
    expect(pinchStateOf(0.075, 0.045, 0.075)).toBe('open');     // inclusive
    expect(pinchStateOf(0.2, 0.045, 0.075)).toBe('open');
  });

  it('reads an unmeasurable pinch as unknown, never as open or closed', () => {
    expect(pinchStateOf(null, 0.045, 0.075)).toBe('unknown');
    expect(pinchStateOf(undefined, 0.045, 0.075)).toBe('unknown');
    expect(pinchStateOf(NaN, 0.045, 0.075)).toBe('unknown');
  });

  it('honours CALIBRATED thresholds, not the built-in ones', () => {
    // A wide personal pinch: 0.06 is closed for this human.
    expect(pinchStateOf(0.06, 0.07, 0.12)).toBe('closed');
  });
});

describe('pairPoseOf', () => {
  it('names the two poses the cluster can act on', () => {
    expect(pairPoseOf('closed', 'closed')).toBe('bothClosed');
    expect(pairPoseOf('open', 'open')).toBe('bothOpen');
  });

  it('reads anything with an unknown in it as mixed, never as a guess', () => {
    expect(pairPoseOf('unknown', 'closed')).toBe('mixed');
    expect(pairPoseOf('closed', 'unknown')).toBe('mixed');
    expect(pairPoseOf('unknown', 'unknown')).toBe('mixed');
  });

  it('reads a half-formed pose as mixed', () => {
    expect(pairPoseOf('between', 'closed')).toBe('mixed');
    expect(pairPoseOf('open', 'closed')).toBe('mixed');
  });
});

describe('stepFrameOwner', () => {
  it('gives an idle frame to the single hand', () => {
    expect(stepFrameOwner(initialFrameOwnerState(), IDLE).owner).toBe('single');
  });

  it('gives a frame to a two-hand gesture already in flight, pose or no pose', () => {
    // The DISENGAGE frame: the zoom just let go, no pair readable any more.
    const r = stepFrameOwner(initialFrameOwnerState(), { ...IDLE, twoHandLive: true });
    expect(r.owner).toBe('twoHand');
  });

  it('hands a free frame over once an actionable pose has held long enough', () => {
    const obs = { ...IDLE, pair: 'bothClosed' as const };
    expect(run(obs, COMMIT_FRAMES - 1).owner).toBe('single');
    expect(run(obs, COMMIT_FRAMES).owner).toBe('twoHand');
  });

  it('never hands over on a mixed pose, however long it lasts', () => {
    expect(run({ ...IDLE, pair: 'mixed' }, INTERRUPT_FRAMES * 3).owner).toBe('single');
  });

  // ── The field report ─────────────────────────────────────────────────────

  it('🚨 keeps a live pan when a second hand merely appears', () => {
    // A hand wandering into frame: two hands visible, but not a pose.
    const obs: FrameOwnerObservation = { ...IDLE, panLive: true, pair: 'mixed' };
    expect(run(obs, 60).owner).toBe('single');
  });

  it('🚨 keeps a live pan through a BRIEF actionable pose (a misread frame)', () => {
    const obs: FrameOwnerObservation = { ...IDLE, panLive: true, pair: 'bothClosed' };
    expect(run(obs, INTERRUPT_FRAMES - 1).owner).toBe('single');
  });

  it('still lets a deliberate two-hand pinch take over a pan', () => {
    const obs: FrameOwnerObservation = { ...IDLE, panLive: true, pair: 'bothClosed' };
    expect(run(obs, INTERRUPT_FRAMES).owner).toBe('twoHand');
  });

  it('costs strictly more to interrupt a pan than to take a free frame', () => {
    // Not a tautology about the constants: the two paths are separate
    // branches, and a refactor that folded them would pass every test above.
    const free = { ...IDLE, pair: 'bothClosed' as const };
    const busy = { ...free, panLive: true };
    expect(run(free, COMMIT_FRAMES).owner).toBe('twoHand');
    expect(run(busy, COMMIT_FRAMES).owner).toBe('single');
  });

  it('restarts the price from zero when the pose breaks', () => {
    const busy: FrameOwnerObservation = { ...IDLE, panLive: true, pair: 'bothClosed' };
    const { state } = run(busy, INTERRUPT_FRAMES - 1);
    // One frame where the pose is not held resets it...
    const broken = stepFrameOwner(state, { ...busy, pair: 'mixed' });
    expect(broken.state.streak).toBe(0);
    // ...so the next held frame is the first, not the last.
    expect(stepFrameOwner(broken.state, busy).owner).toBe('single');
  });

  // ── The remap interaction ────────────────────────────────────────────────

  it('🚨 leaves two OPEN hands alone when the remap gave both actions to one hand', () => {
    const obs: FrameOwnerObservation = { ...IDLE, pair: 'bothOpen', twoHandOpenUseful: false };
    expect(run(obs, 60).owner).toBe('single');
    expect(stepFrameOwner(initialFrameOwnerState(), obs).pairActionable).toBe(false);
  });

  it('takes two open hands when at least one two-hand action is still assigned', () => {
    const obs: FrameOwnerObservation = { ...IDLE, pair: 'bothOpen', twoHandOpenUseful: true };
    expect(run(obs, COMMIT_FRAMES).owner).toBe('twoHand');
  });

  it('takes two CLOSED hands whatever the remap says — zoom has no alternative', () => {
    const obs: FrameOwnerObservation = { ...IDLE, pair: 'bothClosed', twoHandOpenUseful: false };
    expect(run(obs, COMMIT_FRAMES).owner).toBe('twoHand');
  });

  // ── pairActionable, the grab-start suppression the engine needs ──────────

  it('reports an actionable pose from its FIRST frame, before it wins', () => {
    const r = stepFrameOwner(initialFrameOwnerState(), { ...IDLE, pair: 'bothClosed' });
    expect(r.owner).toBe('single');        // not yet held long enough
    expect(r.pairActionable).toBe(true);   // but the engine must not start a pan
  });

  it('reports no actionable pose when there is no pair at all', () => {
    expect(stepFrameOwner(initialFrameOwnerState(), IDLE).pairActionable).toBe(false);
  });
});
