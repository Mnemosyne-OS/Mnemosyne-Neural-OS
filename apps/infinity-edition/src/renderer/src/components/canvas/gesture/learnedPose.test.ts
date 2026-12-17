// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * learnedPose.test.ts — a taught pose is refused when its repetitions
 * disagree, when the engine already reads it as one of its own poses, or
 * when it sits too close to another taught pose (doc 106 §31.5-§31.6).
 */
import { describe, it, expect } from 'vitest';
import { reservedPoseOf, judgeLearned, matchLearned, MATCH_MARGIN, RADIUS_FLOOR, SEPARATION_MARGIN, SPREAD_MAX } from './learnedPose';
import { SHAPE_SPACE, SHAPE_LENGTH } from './shapeVector';
import {
  learnedFromSamples, LEARNED_SHAPE_SPACE, LEARNED_SHAPE_LENGTH, type LearnedGesture,
} from '../../../../../shared/gesture/gestureSettingsModel';

const PINCH_OPEN = 0.075;

/** A shape: four finger extensions, then thumb extension, thumb gaps, spreads. */
function pose(fingers: [number, number, number, number], thumbIndex = 0.8, offset = 0): number[] {
  return [...fingers, 0.5, thumbIndex, 0.8, 0.8, 0.8, 0.2, 0.2, 0.2].map((v, i) => (i >= 9 ? v + offset : v));
}
/** The pinky raised alone, thumb clear of the index. Reserved by nothing. */
const FREE = pose([0.9, 0.9, 0.9, 1.5]);
/** A fist: every finger folded. The engine closes the window with it. */
const FIST = pose([0.9, 0.9, 0.9, 0.9]);

function taught(vec: number[], jitter = 0): LearnedGesture {
  const g = learnedFromSamples([vec, vec.map(v => v + jitter), vec.map(v => v - jitter)], '2026-10-01T00:00:00.000Z');
  if (!g) throw new Error('fixture');
  return g;
}

describe('the model mirrors the shape space', () => {
  it('stores in the space and length the renderer measures', () => {
    expect(LEARNED_SHAPE_SPACE).toBe(SHAPE_SPACE);
    expect(LEARNED_SHAPE_LENGTH).toBe(SHAPE_LENGTH);
  });
});

describe('reservedPoseOf', () => {
  it('the raised pinky is free', () => {
    expect(reservedPoseOf(FREE, 'recenter', PINCH_OPEN)).toBeNull();
  });

  it('the fist is the close gesture: reserved for every other action', () => {
    expect(reservedPoseOf(FIST, 'recenter', PINCH_OPEN)).toBe('fist');
    expect(reservedPoseOf(FIST, 'close', PINCH_OPEN)).toBeNull();
  });

  it('thumb on the index is the pinch, at the threshold in force', () => {
    // 0.4 palms × 0.16 = 0.064, under 0.075.
    expect(reservedPoseOf(pose([0.9, 0.9, 0.9, 0.9], 0.4), 'close', PINCH_OPEN)).toBe('pinch');
    // The same pose under a calibration that pinches tighter is free.
    expect(reservedPoseOf(pose([0.9, 0.9, 0.9, 0.9], 0.4), 'close', 0.05)).toBeNull();
  });

  it('four fingers out is the open hand', () => {
    expect(reservedPoseOf(pose([1.5, 1.5, 1.5, 1.5]), 'close', PINCH_OPEN)).toBe('openHand');
  });

  it('the V and the three fingers, the latter left free for the pad', () => {
    expect(reservedPoseOf(pose([1.5, 1.5, 0.9, 0.9]), 'close', PINCH_OPEN)).toBe('twoFingers');
    expect(reservedPoseOf(pose([1.5, 1.5, 1.5, 0.9]), 'close', PINCH_OPEN)).toBe('threeFingers');
    expect(reservedPoseOf(pose([1.5, 1.5, 1.5, 0.9]), 'pad', PINCH_OPEN)).toBeNull();
  });

  it('a finger the engine could not tell counts as « could be »', () => {
    // Ring between the thresholds: the engine might read a V.
    expect(reservedPoseOf(pose([1.5, 1.5, 1.15, 0.9]), 'close', PINCH_OPEN)).not.toBeNull();
    // Index folded for certain rules every reserved pose out.
    expect(reservedPoseOf(pose([0.9, 1.15, 1.15, 1.15]), 'close', PINCH_OPEN)).toBeNull();
  });
});

describe('judgeLearned', () => {
  it('a free pose with matching repetitions is kept', () => {
    expect(judgeLearned(taught(FREE, 0.01), 'close', {}, PINCH_OPEN)).toEqual({ ok: true });
  });

  it('three repetitions too far apart are refused', () => {
    const g = taught(FREE, 0.3);
    expect(g.radius).toBeGreaterThan(SPREAD_MAX);
    expect(judgeLearned(g, 'close', {}, PINCH_OPEN)).toEqual({ ok: false, reason: 'spread' });
  });

  it('a reserved pose is refused, naming it', () => {
    expect(judgeLearned(taught(pose([1.5, 1.5, 0.9, 0.9])), 'close', {}, PINCH_OPEN))
      .toEqual({ ok: false, reason: 'reserved', pose: 'twoFingers' });
  });

  it('one repetition on a reserved pose is enough to refuse', () => {
    const g = learnedFromSamples([FREE, FREE, pose([0.9, 0.9, 0.9, 1.5], 0.4)], null);
    if (!g) throw new Error('fixture');
    expect(judgeLearned(g, 'close', {}, PINCH_OPEN)).toMatchObject({ reason: 'reserved', pose: 'pinch' });
  });

  it('too close to a pose taught for another action is refused, naming the action', () => {
    const other = taught(FREE);
    const near = taught(pose([0.9, 0.9, 0.9, 1.5], 0.8, 0.1));
    expect(judgeLearned(near, 'recenter', { close: other }, PINCH_OPEN))
      .toEqual({ ok: false, reason: 'near', action: 'close' });
  });

  it('the separation counts both radii, floored, plus the margin', () => {
    const other = taught(FREE);
    const gap = 2 * RADIUS_FLOOR + SEPARATION_MARGIN;
    // Shift the three spread numbers so the centres sit just past, then just short of, the gap.
    const shift = (d: number) => d / Math.sqrt(3);
    const far = taught(pose([0.9, 0.9, 0.9, 1.5], 0.8, shift(gap + 0.01)));
    const close = taught(pose([0.9, 0.9, 0.9, 1.5], 0.8, shift(gap - 0.01)));
    expect(judgeLearned(far, 'recenter', { close: other }, PINCH_OPEN)).toEqual({ ok: true });
    expect(judgeLearned(close, 'recenter', { close: other }, PINCH_OPEN)).toMatchObject({ reason: 'near' });
  });

  it('re-teaching an action is never in conflict with its own old pose', () => {
    expect(judgeLearned(taught(FREE), 'close', { close: taught(FREE) }, PINCH_OPEN)).toEqual({ ok: true });
  });
});

describe('matchLearned (doc 106 §32, lot 2)', () => {
  const OTHER = pose([1.5, 0.9, 0.9, 1.5]);
  const learned = { 'app:atlas#explode': taught(FREE), 'app:atlas#peel': taught(OTHER) } as const;
  const keys = ['app:atlas#explode', 'app:atlas#peel'] as const;
  it('the taught pose is matched, the nearest one wins', () => {
    expect(matchLearned(FREE, learned, keys)).toBe('app:atlas#explode');
    expect(matchLearned(OTHER, learned, keys)).toBe('app:atlas#peel');
  });
  it('only within the radius floor plus the margin', () => {
    const near = FREE.map((x, i) => (i === 9 ? x + RADIUS_FLOOR + MATCH_MARGIN - 0.01 : x));
    const far = FREE.map((x, i) => (i === 9 ? x + RADIUS_FLOOR + MATCH_MARGIN + 0.05 : x));
    expect(matchLearned(near, learned, ['app:atlas#explode'])).toBe('app:atlas#explode');
    expect(matchLearned(far, learned, ['app:atlas#explode'])).toBeNull();
  });
  it('only among the keys asked, and nothing for an unreadable hand', () => {
    expect(matchLearned(FREE, learned, ['app:atlas#peel'])).toBeNull();
    expect(matchLearned(null, learned, keys)).toBeNull();
    expect(matchLearned(FREE.slice(0, 5), learned, keys)).toBeNull();
  });
});
