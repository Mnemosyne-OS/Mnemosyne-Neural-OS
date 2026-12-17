// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { MotionDetector, SENSITIVITY, WARMUP_FRAMES, MOTION_W, MOTION_H, gazeFromImage, toGray } from './guardMotion';
import { pickClipType } from './guardVideo';

const N = MOTION_W * MOTION_H;

/** A room: a grey wall with a little sensor noise. */
function room(level = 90, seed = 1): Uint8Array {
  const f = new Uint8Array(N);
  let s = seed;
  for (let i = 0; i < N; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    f[i] = level + ((s >> 16) % 5) - 2;
  }
  return f;
}

/** The room with a bright block (a person) whose left edge is at column `x0`. */
function withPerson(x0: number, w = 24, level = 90, seed = 1): Uint8Array {
  const f = room(level, seed);
  for (let y = 20; y < 80; y++) for (let x = x0; x < Math.min(MOTION_W, x0 + w); x++) f[y * MOTION_W + x] = 200;
  return f;
}

function settled(d: MotionDetector): void {
  for (let i = 0; i <= WARMUP_FRAMES; i++) d.feed(room(90, i + 1));
}

describe('motion', () => {
  it('a still room never triggers, its sensor noise included', () => {
    const d = new MotionDetector(SENSITIVITY.high);
    for (let i = 0; i < 200; i++) expect(d.feed(room(90, i + 1)).triggered).toBe(false);
  });

  it('a person walking in triggers once, on the second frame in a row', () => {
    const d = new MotionDetector(SENSITIVITY.medium);
    settled(d);
    expect(d.feed(withPerson(20)).triggered).toBe(false);
    expect(d.feed(withPerson(24)).triggered).toBe(true);
    expect(d.feed(withPerson(28)).triggered).toBe(false); // the same movement, not a second trigger
  });

  it('nothing is judged while it learns the room', () => {
    const d = new MotionDetector(SENSITIVITY.high);
    d.feed(room());
    for (let i = 0; i < WARMUP_FRAMES - 1; i++) expect(d.feed(withPerson(10 + i)).triggered).toBe(false);
  });

  it('a lamp switched on shifts every pixel: it is light, not a person', () => {
    const d = new MotionDetector(SENSITIVITY.high);
    settled(d);
    expect(d.feed(room(140, 77)).triggered).toBe(false);
    expect(d.feed(room(140, 78)).triggered).toBe(false);
  });

  it('🪤 the gaze is mirrored: a person on the image\'s right is at the screen\'s left', () => {
    expect(gazeFromImage(0.9, 0.5).x).toBeLessThan(0);
    expect(gazeFromImage(0.1, 0.5).x).toBeGreaterThan(0);
    expect(gazeFromImage(0.5, 0.1).y).toBeGreaterThan(0);
    const d = new MotionDetector(SENSITIVITY.medium);
    settled(d);
    const v = d.feed(withPerson(130));
    expect(v.look?.x).toBeLessThan(-0.5);
  });

  it('low sensitivity needs more of the frame than high', () => {
    const small = (d: MotionDetector) => { settled(d); d.feed(withPerson(70, 6)); return d.feed(withPerson(72, 6)).triggered; };
    expect(small(new MotionDetector(SENSITIVITY.high))).toBe(true);
    expect(small(new MotionDetector(SENSITIVITY.low))).toBe(false);
  });

  it('grey levels from RGBA, and a frame of the wrong size is refused loudly', () => {
    expect([...toGray(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]))]).toEqual([255, 0]);
    expect(() => new MotionDetector(SENSITIVITY.medium).feed(new Uint8Array(10))).toThrow(/MOTION_FRAME_SIZE/);
  });
});

describe('the clip type', () => {
  it('MP4 when Chromium records it (it plays in a Telegram bubble), WebM otherwise, none when neither', () => {
    expect(pickClipType(() => true)).toBe('video/mp4;codecs=avc1');
    expect(pickClipType(t => t.startsWith('video/webm'))).toBe('video/webm;codecs=vp9');
    expect(pickClipType(() => false)).toBeNull();
  });
});
