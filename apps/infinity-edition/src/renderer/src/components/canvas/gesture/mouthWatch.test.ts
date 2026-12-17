// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  feedMouthFrame, handAtMouth, initialContactState, MAX_CONTACT_MS, MIN_CONTACT_MS, mouthDistance,
  registerMouthObserver, stepContact, type HandPoint3,
} from './mouthWatch';
import type { FaceBox } from './handObservation';

const face: FaceBox = { x: 0.4, y: 0.2, w: 0.2, h: 0.3, mouth: { x: 0.5, y: 0.43 } };

/** A hand whose 21 points all sit at (x, y). */
const handAt = (x: number, y: number): HandPoint3[] => Array.from({ length: 21 }, () => ({ x, y }));

describe('mouthWatch: at the mouth', () => {
  it('measures in face sizes from the mouth keypoint', () => {
    expect(mouthDistance(handAt(0.5, 0.43), face)).toBe(0);
    // One face width to the side: one unit away.
    expect(mouthDistance(handAt(0.7, 0.43), face)).toBeCloseTo(1);
  });

  it('a hand on the mouth counts, one beside the face does not, no face means no contact', () => {
    expect(handAtMouth([handAt(0.52, 0.45)], [face])).toBe(true);
    expect(handAtMouth([handAt(0.8, 0.43)], [face])).toBe(false);
    expect(handAtMouth([handAt(0.5, 0.43)], [])).toBe(false);
  });

  it('estimates the mouth from the box when the detector gave no keypoint', () => {
    const noKey: FaceBox = { x: 0.4, y: 0.2, w: 0.2, h: 0.3 };
    expect(handAtMouth([handAt(0.5, 0.2 + 0.3 * 0.78)], [noKey])).toBe(true);
  });
});

describe('mouthWatch: contacts', () => {
  const run = (frames: [number, boolean][]) => {
    let s = initialContactState();
    const out: { since: number; ms: number }[] = [];
    for (const [t, near] of frames) {
      const r = stepContact(s, t, near);
      s = r.state;
      if (r.ended) out.push(r.ended);
    }
    return out;
  };

  it('a 1.5 s hold is one contact, reported once the hand has left', () => {
    const frames: [number, boolean][] = [];
    for (let t = 0; t <= 1500; t += 50) frames.push([t, true]);
    for (let t = 1550; t <= 2200; t += 50) frames.push([t, false]);
    expect(run(frames)).toEqual([{ since: 0, ms: 1500 }]);
  });

  it('one missed frame does not cut a contact in two', () => {
    const frames: [number, boolean][] = [[0, true], [100, true], [150, false], [200, true], [1000, true], [1500, false]];
    expect(run(frames)).toEqual([{ since: 0, ms: 1000 }]);
  });

  it('a hand passing by and a chin resting on a hand are not contacts', () => {
    expect(run([[0, true], [MIN_CONTACT_MS - 100, true], [MIN_CONTACT_MS + 400, false]])).toEqual([]);
    expect(run([[0, true], [MAX_CONTACT_MS + 1000, true], [MAX_CONTACT_MS + 2000, false]])).toEqual([]);
  });
});

describe('mouthWatch: observers', () => {
  afterEach(() => vi.useRealTimers());

  it('nobody listening: nothing computed, nothing sent; a listener gets the contact in wall time', () => {
    const got: { at: number; ms: number }[] = [];
    const near = [handAt(0.5, 0.43)];
    feedMouthFrame(0, near, [face]);
    const off = registerMouthObserver('w:1', (c) => got.push(c));
    feedMouthFrame(1000, near, [face]);
    feedMouthFrame(2000, near, [face]);
    feedMouthFrame(2500, [], [face]);
    off();
    expect(got).toHaveLength(1);
    expect(got[0]!.ms).toBe(1000);
    expect(Number.isFinite(got[0]!.at)).toBe(true);
  });
});
