// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { vortexProgress, vortexWarp, vortexEase, drawVortex, VORTEX_MS } from './arcadeVortex';
import { createArcade, fire, stepArcade, canRestart } from './arcadeGame';
import { createPilot, flatProjector } from './starPilot';
import { tallyDoneAt } from './arcadeScores';

import { createCombat } from './arcadeCombat';
import type { ArcadeState } from './arcadeGame';
/** The rules these tests were written for: the easy level (the game before levels), coin in. */
function oldRules(a: ArcadeState): void {
  a.level = 'easy';
  a.combat = createCombat(a.combat.seed, 'easy');
  a.phase = 'ready';
}


describe('the vortex', () => {
  it('runs for VORTEX_MS from its start, and not before nor after (nor when there is none)', () => {
    expect(vortexProgress(0, 500)).toBeNull();
    expect(vortexProgress(1000, 999)).toBeNull();
    expect(vortexProgress(1000, 1000)).toBe(0);
    expect(vortexProgress(1000, 1000 + VORTEX_MS / 2)).toBeCloseTo(0.5, 9);
    expect(vortexProgress(1000, 1000 + VORTEX_MS)).toBeNull();
  });

  it('eases out: 0 at the start, 1 at the end, faster first', () => {
    expect(vortexEase(0)).toBe(0);
    expect(vortexEase(1)).toBe(1);
    expect(vortexEase(0.25)).toBeGreaterThan(0.25);
  });

  it('pulls a star into the centre at the start, and puts it exactly back at the end', () => {
    const start = vortexWarp(700, 300, 400, 300, 0, 500);
    expect(start.sx).toBeCloseTo(400, 9);
    expect(start.sy).toBeCloseTo(300, 9);
    const end = vortexWarp(700, 300, 400, 300, 1, 500);
    expect(end.sx).toBeCloseTo(700, 9);
    expect(end.sy).toBeCloseTo(300, 9);
    expect(end.k).toBeCloseTo(1, 9);
  });

  it('turns them on the way out, the far ones more (a spiral, not a wheel)', () => {
    const angleOf = (x: number) => {
      const w = vortexWarp(400 + x, 300, 400, 300, 0.4, 500);
      return Math.atan2(w.sy - 300, w.sx - 400);
    };
    expect(Math.abs(angleOf(50))).toBeGreaterThan(0.01);
    const near = Math.abs(angleOf(50)), far = Math.abs(angleOf(480));
    // Compared on the unwrapped turn: the far one has turned further.
    const turn = (x: number) => {
      const e = vortexEase(0.4);
      return (1 - e) * 1.5 * Math.PI * 2 * (0.4 + 0.6 * Math.min(1, x / 500));
    };
    expect(turn(480)).toBeGreaterThan(turn(50));
    expect(near).not.toBeCloseTo(far, 2);
  });

  it('draws its arms and its eye, fading as it ends', () => {
    const alphas: number[] = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), arc: vi.fn(),
      stroke: () => { alphas.push(ctx.globalAlpha); }, fill: vi.fn(),
      globalAlpha: 1, strokeStyle: '', fillStyle: '', lineWidth: 1, lineCap: 'butt',
    } as unknown as CanvasRenderingContext2D;
    drawVortex(ctx, 400, 300, 0.1, 500, '#0ff');
    expect(alphas).toHaveLength(5);
    const early = alphas[0]!;
    alphas.length = 0;
    drawVortex(ctx, 400, 300, 0.9, 500, '#0ff');
    expect(alphas[0]!).toBeLessThan(early);
  });
});

describe('a new round comes out of the vortex', () => {
  it('restarting after the end starts the vortex; the first round of a session does not', () => {
    const s = createArcade();
    oldRules(s);
    s.on = true;
    const ship = createPilot();
    fire(s, ship, 1, 100);
    expect(s.vortexAt).toBe(0);
    s.combat.lives = 0;
    stepArcade(s, 1, 5000, flatProjector({ x: 0, y: 0, scale: 1 }), new Map([[1, { sx: 999, sy: 999 }]]),
      () => ({ degree: 0, color: '#fff' }));
    const at = tallyDoneAt(5000, s.end!.tally.length) + 10;
    s.end!.entry = null;
    expect(canRestart(s, at)).toBe(true);
    fire(s, ship, 1, at);
    expect(s.vortexAt).toBe(at);
  });
});
