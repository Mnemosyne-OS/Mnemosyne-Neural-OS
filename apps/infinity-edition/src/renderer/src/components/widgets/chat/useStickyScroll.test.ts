// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * useStickyScroll.test.ts — following the stream without stealing the reader's place.
 *
 * The chat used to scroll to the bottom on every `messages` change, i.e. once per token
 * while streaming, so a long answer could not be read as it was written. What is pinned
 * here is the geometry decision: the tolerance must be wide enough that ordinary layout
 * jitter does not read as "the reader scrolled away", and narrow enough that actually
 * scrolling up releases the follow immediately.
 */
import { describe, it, expect } from 'vitest';
import { distanceFromBottom, isAtBottom } from './useStickyScroll';

/** A scroll container of `clientHeight` showing `scrollHeight` of content. */
const at = (scrollTop: number, scrollHeight = 1000, clientHeight = 400) =>
  ({ scrollTop, scrollHeight, clientHeight });

describe('distanceFromBottom', () => {
  it('is zero when pinned to the bottom', () => {
    expect(distanceFromBottom(at(600))).toBe(0);   // 1000 - 600 - 400
  });

  it('grows as the reader scrolls up', () => {
    expect(distanceFromBottom(at(500))).toBe(100);
    expect(distanceFromBottom(at(0))).toBe(600);
  });

  it('never goes negative — overscroll and sub-pixel rounding both produce it', () => {
    expect(distanceFromBottom(at(650))).toBe(0);
  });

  it('is zero when the content does not fill the viewport', () => {
    expect(distanceFromBottom(at(0, 200, 400))).toBe(0);
  });
});

describe('isAtBottom', () => {
  it('follows while at the bottom', () => {
    expect(isAtBottom(at(600))).toBe(true);
  });

  it('tolerates the last line growing under the reader', () => {
    // A streaming answer adds height between two frames; that is not a decision to
    // stop following, and treating it as one would silently unstick a reader who
    // never moved.
    expect(isAtBottom(at(560))).toBe(true);   // 40px behind
  });

  it('releases as soon as the reader genuinely scrolls up', () => {
    expect(isAtBottom(at(400))).toBe(false);  // 200px behind
  });

  it('honours an explicit threshold at its exact boundary', () => {
    expect(isAtBottom(at(500), 100)).toBe(true);   // exactly 100 behind
    expect(isAtBottom(at(499), 100)).toBe(false);  // 101 behind
  });

  it('counts a short conversation as being at the bottom, so the first answer follows', () => {
    expect(isAtBottom(at(0, 200, 400))).toBe(true);
  });
});
