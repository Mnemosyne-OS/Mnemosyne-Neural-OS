// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { RewindRing, type RewindFrame } from './rewindRing';

const frame = (at: number, size = 10): RewindFrame => ({ at, width: 100, height: 50, bytes: new Uint8Array(size) });

describe('RewindRing', () => {
  it('keeps the last frames only, by count', () => {
    const r = new RewindRing(3, 1000);
    for (let i = 0; i < 5; i += 1) r.push(frame(i * 200));
    expect(r.freeze().map((f) => f.at)).toEqual([400, 600, 800]);
  });

  it('keeps under the byte cap, never emptying itself for one big frame', () => {
    const r = new RewindRing(10, 25);
    r.push(frame(0, 10));
    r.push(frame(1, 10));
    r.push(frame(2, 10));
    expect(r.stats()).toMatchObject({ frames: 2, bytes: 20 });
    r.push(frame(3, 100));
    expect(r.stats()).toMatchObject({ frames: 1, bytes: 100 });
  });

  it('frozen at the hotkey: no frame enters, the indexes the veil holds stay true', () => {
    const r = new RewindRing(5, 1000);
    r.push(frame(0));
    r.push(frame(200));
    const listed = r.freeze();
    expect(r.push(frame(400))).toBe(false);
    expect(r.frame(listed[1]!.index)?.at).toBe(200);
    expect(r.frame(2)).toBeNull();
    expect(r.frame(-1)).toBeNull();
    r.resume();
    expect(r.push(frame(600))).toBe(true);
  });

  it('measures what it gets: frames per second and the cost of a frame', () => {
    const r = new RewindRing(10, 1000);
    expect(r.stats()).toMatchObject({ fps: null, msPerFrame: null, width: null });
    for (let i = 0; i < 5; i += 1) r.push(frame(i * 250), 30 + i);
    expect(r.stats()).toMatchObject({ frames: 5, fps: 4, msPerFrame: 32, width: 100, height: 50 });
  });

  it('switched off, it forgets everything', () => {
    const r = new RewindRing(10, 1000);
    r.push(frame(0));
    r.freeze();
    r.clear();
    expect(r.stats()).toMatchObject({ frames: 0, bytes: 0, frozen: false });
    expect(r.push(frame(1))).toBe(true);
  });

  it('an empty frame is refused', () => {
    const r = new RewindRing(10, 1000);
    expect(r.push({ at: 0, width: 1, height: 1, bytes: new Uint8Array(0) })).toBe(false);
  });
});
