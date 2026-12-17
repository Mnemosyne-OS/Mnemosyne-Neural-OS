// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * spreadGesture.test.ts — the fingertip gaps doubling fast, the four fingers
 * out, once: the front window full screen. Relative to the hand's own
 * smallest recent gap, so the angle to the camera does not matter. An open
 * hand that stays open, or a fist that opens, never fires.
 */
import { describe, it, expect } from 'vitest';
import {
  stepSpread, initialSpreadState, fingerGaps, SPREAD_WINDOW_MS, SPREAD_COOLDOWN_MS, SPREAD_MIN_WIDE,
} from './spreadGesture';
import type { HandObservation } from './gestureIntent';

/** A shape: four extensions, thumb, four thumb gaps, then the three fingertip gaps. */
const shape = (ext: number, gap: number) => [ext, ext, ext, ext, 0.6, 1, 1, 1, 1, gap, gap, gap];
const frame = (t: number, s: number[]): HandObservation => ({ t, hands: [{ x: 0.5, y: 0.5, confidence: 0.9, pinch: 0.2, shape: s }] });

function spreads(frames: HandObservation[]): number {
  let state = initialSpreadState();
  let n = 0;
  for (const f of frames) {
    const r = stepSpread(state, f, 0.5);
    state = r.state;
    if (r.intent.kind === 'spread') n++;
  }
  return n;
}
/** Fingers out at `from` per gap, then `to`. */
const move = (t0: number, from: number, to: number) => [frame(t0, shape(1.5, from)), frame(t0 + 33, shape(1.5, from)), frame(t0 + 100, shape(1.5, to))];

describe('fingerGaps', () => {
  it('adds the three fingertip gaps, only with the four fingers out', () => {
    expect(fingerGaps(shape(1.5, 0.2))).toBeCloseTo(0.6, 6);
    expect(fingerGaps(shape(0.9, 0.2))).toBeNull();
    expect(fingerGaps(null)).toBeNull();
  });
});

describe('stepSpread', () => {
  it('gaps that double fast are one full screen', () => {
    expect(spreads(move(0, 0.2, 0.45))).toBe(1);
  });
  it('relative: a hand turned so that « together » reads wide still fires', () => {
    // Together reads 0.4 per gap here (1.2 in all), the spread 0.8 (2.4).
    expect(spreads(move(0, 0.4, 0.8))).toBe(1);
  });
  it('an open hand that stays open never fires', () => {
    expect(spreads(Array.from({ length: 30 }, (_, i) => frame(i * 33, shape(1.5, 0.5))))).toBe(0);
  });
  it('a fist that opens never fires: its fingers were not out', () => {
    expect(spreads([frame(0, shape(0.9, 0.1)), frame(33, shape(0.9, 0.1)), frame(100, shape(1.5, 0.5))])).toBe(0);
  });
  it('fingers folded for a real moment break the move: together, fist, open is not a spread', () => {
    expect(spreads([
      frame(0, shape(1.5, 0.2)), frame(33, shape(1.5, 0.2)),
      frame(100, shape(0.9, 0.1)), frame(300, shape(0.9, 0.1)),
      frame(450, shape(1.5, 0.5)),
    ])).toBe(0);
  });

  it('a blurred frame mid-move does not forget the fingers together (field report)', () => {
    expect(spreads([
      frame(0, shape(1.5, 0.2)), frame(33, shape(1.5, 0.2)),
      frame(66, shape(0.9, 0.1)),
      frame(100, shape(1.5, 0.5)),
    ])).toBe(1);
  });

  it('a small growth is not a spread', () => {
    // 1.2 to 1.5 in all: wide enough, but grown by under SPREAD_RATIO.
    expect(spreads(move(0, 0.4, 0.5))).toBe(0);
  });

  it('fingers that read fairly wide together still fire when they spread (field report)', () => {
    // Together 0.7 in all, spread 1.0: grown by 1.43.
    expect(spreads(move(0, 0.7 / 3, 1.0 / 3))).toBe(1);
  });
  it('a tremble that doubles a tiny gap but stays narrow is not a spread', () => {
    expect(spreads(move(0, 0.05, SPREAD_MIN_WIDE / 3 - 0.05))).toBe(0);
  });
  it('a slow spread, past the window, does not fire', () => {
    expect(spreads([frame(0, shape(1.5, 0.2)), frame(33, shape(1.5, 0.2)), frame(33 + SPREAD_WINDOW_MS + 50, shape(1.5, 0.5))])).toBe(0);
  });
  it('one frame at the low is a blink', () => {
    expect(spreads([frame(0, shape(1.5, 0.2)), frame(33, shape(1.5, 0.5))])).toBe(0);
  });
  it('one spread, one window: a second inside the cooldown is ignored', () => {
    expect(spreads([...move(0, 0.2, 0.5), ...move(400, 0.2, 0.5)])).toBe(1);
    expect(spreads([...move(0, 0.2, 0.5), ...move(SPREAD_COOLDOWN_MS + 200, 0.2, 0.5)])).toBe(2);
  });
});
