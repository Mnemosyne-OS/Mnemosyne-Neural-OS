// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createOrbPacer, STRAINED_FPS, LITE_FPS } from './orbPacing';

const signals = (s: { interacting?: boolean; lite?: boolean } = {}) => ({
  interacting: () => !!s.interacting,
  lite: () => !!s.lite,
});

/** Runs `frames` rAF ticks `every` ms apart and counts the painted ones. */
function run(pacer: ReturnType<typeof createOrbPacer>, frames: number, every: number, start = 0): number {
  let painted = 0;
  for (let i = 0; i < frames; i++) if (pacer.shouldPaint(start + i * every)) painted++;
  return painted;
}

describe('orb pacing', () => {
  it('paints every frame on a healthy board', () => {
    const p = createOrbPacer(signals());
    expect(run(p, 120, 16.7)).toBe(120);
    expect(p.strained).toBe(false);
  });

  it('paints nothing while something is being dragged', () => {
    expect(run(createOrbPacer(signals({ interacting: true })), 60, 16.7)).toBe(0);
  });

  it('caps at 20 fps once the board struggles, and lets go when it recovers', () => {
    const p = createOrbPacer(signals());
    run(p, 120, 33); // two seconds at 30 fps: struggling
    expect(p.strained).toBe(true);
    // One second at 60 rAF/s while strained: about STRAINED_FPS paints, not 60.
    const capped = run(p, 30, 33, 120 * 33);
    expect(capped).toBeLessThanOrEqual(30);
    const p2 = createOrbPacer(signals());
    run(p2, 120, 33);
    run(p2, 200, 16.7, 120 * 33); // recovered
    expect(p2.strained).toBe(false);
    expect(STRAINED_FPS).toBe(20);
  });

  it('a strained board never paints more than 20 frames a second', () => {
    const p = createOrbPacer(signals());
    run(p, 120, 33);
    expect(p.strained).toBe(true);
    // rAF ticks every 30 ms, still above the recovery line: one frame in two
    // clears the 20 fps gap, so 50 paints in 3 s (the board's 100, halved).
    const painted = run(p, 100, 30, 120 * 33);
    expect(painted).toBe(50);
  });

  it('Light mode caps at 30 fps on a healthy board', () => {
    const painted = run(createOrbPacer(signals({ lite: true })), 120, 16.7); // 2 s
    expect(painted).toBeGreaterThanOrEqual(58);
    expect(painted).toBeLessThanOrEqual(62);
  });

  it('a long gap (hidden window) is not read as a slow board', () => {
    const p = createOrbPacer(signals());
    run(p, 60, 16.7);
    p.shouldPaint(60 * 16.7 + 5000);
    run(p, 10, 16.7, 60 * 16.7 + 5000 + 16.7);
    expect(p.strained).toBe(false);
  });

  it('between the two lines (20 ms) it keeps the state it was in: no flicker on the line', () => {
    const was = createOrbPacer(signals());
    run(was, 120, 33); // strained
    run(was, 200, 20, 120 * 33);
    expect(was.strained).toBe(true);
    const fresh = createOrbPacer(signals());
    run(fresh, 200, 20);
    expect(fresh.strained).toBe(false);
  });

  it('a loop with its own cap: observe every rAF, allow past its gate, and the caps do not compound', () => {
    const p = createOrbPacer(signals({ lite: true }));
    let painted = 0, last = -Infinity;
    // A loop capped at 30 fps itself, on a healthy 60 Hz board in Light mode (30 fps): 60 paints in 2 s, not fewer.
    for (let i = 0; i < 120; i++) {
      const t = i * 16.7;
      p.observe(t);
      if (t - last < (1000 / 30) * 0.9) continue;
      last = t;
      if (p.allow(t)) painted++;
    }
    expect(painted).toBeGreaterThanOrEqual(58);
    expect(LITE_FPS).toBe(30);
  });
});
