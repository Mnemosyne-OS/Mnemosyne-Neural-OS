// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { RewindRecorder, STATS_EVERY, type Grab } from './rewindRecorder';

function setup(grab: () => Promise<Grab | null>) {
  let t = 0;
  const replies: Array<[number, unknown]> = [];
  const stats = vi.fn();
  const rec = new RewindRecorder({ grab, now: () => (t += 50), stats, reply: (id, d) => replies.push([id, d]) });
  return { rec, replies, stats };
}
const grabOf = (n: number): Grab => ({ width: 100, height: 50, jpeg: async () => new Uint8Array([n]), close: vi.fn() });

describe('RewindRecorder', () => {
  it('keeps one frame per tick, answers freeze and frame, and stops taking frames while frozen', async () => {
    let n = 0;
    const { rec, replies } = setup(async () => grabOf(++n));
    await rec.tick();
    await rec.tick();
    rec.answer({ id: 1, kind: 'freeze' });
    expect(replies[0]?.[1]).toEqual([
      { index: 0, at: 50, width: 100, height: 50 },
      { index: 1, at: 150, width: 100, height: 50 },
    ]);
    await rec.tick();
    expect(rec.ring.stats().frames).toBe(2);
    rec.answer({ id: 2, kind: 'frame', index: 1 });
    expect(replies[1]).toEqual([2, new Uint8Array([2])]);
    rec.answer({ id: 3, kind: 'frame', index: 7 });
    expect(replies[2]).toEqual([3, null]);
    rec.answer({ id: 4, kind: 'resume' });
    await rec.tick();
    expect(rec.ring.stats().frames).toBe(3);
  });

  it('a tick that comes during an encode is skipped, never piled up', async () => {
    let release: () => void = () => {};
    const slow: Grab = { width: 1, height: 1, jpeg: () => new Promise<Uint8Array>((r) => { release = () => r(new Uint8Array([1])); }) };
    const grab = vi.fn(async () => slow);
    const { rec } = setup(grab);
    const first = rec.tick();
    await Promise.resolve();
    await rec.tick();
    expect(grab).toHaveBeenCalledTimes(1);
    release();
    await first;
    expect(rec.ring.stats().frames).toBe(1);
  });

  it('a failed grab keeps the loop alive; the grabbed frame is always released', async () => {
    const g = grabOf(1);
    let fail = true;
    const { rec } = setup(async () => { if (fail) throw new Error('no frame'); return g; });
    await rec.tick();
    fail = false;
    await rec.tick();
    expect(rec.ring.stats().frames).toBe(1);
    expect(g.close).toHaveBeenCalled();
  });

  it('reports its readout every few ticks', async () => {
    const { rec, stats } = setup(async () => null);
    for (let i = 0; i < STATS_EVERY; i += 1) await rec.tick();
    expect(stats).toHaveBeenCalledTimes(1);
  });
});
