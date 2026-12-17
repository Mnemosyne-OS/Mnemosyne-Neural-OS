/**
 * faceReflexMoves.test.ts — what the face does with what its reflexes ask (doc 180 §47): a sigh or a
 * relief waits for a free moment, never over her voice, 10 s at most; a start under half its strength
 * no longer blinks; only a start near full strength may bring relief.
 *
 * The reflexes are the real ones, wrapped: what the face hands them is recorded, and a move can be
 * asked on a chosen frame. Their own guards are tested in faceReflex.test.ts; here, the face's.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReflexInput } from './faceReflex';

const spy = vi.hoisted(() => ({ startled: [] as boolean[], frame: 0, askAt: -1, ask: null as 'sigh' | 'relief' | null }));

vi.mock('./faceReflex', async (orig) => {
  const mod = await orig<typeof import('./faceReflex')>();
  return {
    ...mod,
    createReflexes: (random: () => number) => {
      const reflexes = mod.createReflexes(random);
      return {
        step(dt: number, input: ReflexInput, w: Float32Array) {
          spy.startled.push(input.startled);
          const out = reflexes.step(dt, input, w);
          if (spy.frame++ === spy.askAt && spy.ask) out.play = spy.ask;
          return out;
        },
      };
    },
  };
});

import { createFaceAnimator, type FaceInput } from './faceAnimator';
import { FS } from './faceShapes';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const DT = 1 / 60;
const still: FaceInput = { voice: 0, spectrum: null, lookGoal: { x: 0, y: 0 }, motion: true };

beforeEach(() => { spy.startled = []; spy.frame = 0; spy.askAt = -1; spy.ask = null; });

describe('faceReflexMoves: the face and what its reflexes ask', () => {
  it('a relief asked while she speaks waits for her silence, then plays; one kept waiting past 10 s is let go', () => {
    // Her gestures off: nothing of her own life plays, only the move asked (a relief ends on a smile).
    const quiet: FaceInput = { ...still, gestures: false };
    const smiles = (talkUntil: number) => {
      const a = createFaceAnimator(seeded(3));
      spy.frame = 0; spy.askAt = 60; spy.ask = 'relief';
      let during = 0, after = 0;
      for (let f = 0; f < 60 * (talkUntil + 8); f++) {
        const t = f * DT;
        const voiced = t >= 0.5 && t < talkUntil;
        const r = a.step(DT, { ...quiet, voice: voiced ? (f % 12 < 6 ? 0.6 : 0.2) : 0 });
        const smile = r.weights[FS.smileL] ?? 0;
        if (voiced) during = Math.max(during, smile); else if (t > talkUntil) after = Math.max(after, smile);
      }
      return { during, after };
    };
    // Asked at 1 s, it may wait until 11 s; she is free 1.5 s after her voice stops (the breath after it).
    // Her voice until 8 s (free near 9.5 s): never over it, then it plays once she is silent.
    const short = smiles(8);
    expect(short.during).toBeLessThan(0.1);
    expect(short.after).toBeGreaterThan(0.3);
    // Until 11 s (free near 12.5 s): past its ten seconds of waiting, it is let go.
    expect(smiles(11).after).toBeLessThan(0.1);
  });

  it('rushed at again and again: the first starts blink, the habituated ones (under half) no longer do', () => {
    // Spoken to, so none of her own gestures plays meanwhile (a blink of her own would read as the start's);
    // the pointer resting where the rushes come from, so her gaze does not jump (a jump blinks too).
    for (const seed of [1, 2, 3]) {
      const a = createFaceAnimator(seeded(seed));
      const calm: FaceInput = { ...still, lookGoal: { x: 0.9, y: 0 }, hearing: true, addressed: { quiet: 0 } };
      const rush: FaceInput = { ...calm, near: { dist: 1.2, speed: 6, approach: 5, dx: 0.9, dy: 0 } };
      for (let f = 0; f < 120; f++) a.step(DT, calm);
      const blinked: boolean[] = [];
      // A rush every 2.1 s: the start is 1, then about 0.67, 0.47, 0.36, 0.28, 0.23 of a full one.
      for (let k = 0; k < 6; k++) {
        let b = false;
        for (let f = 0; f < 126; f++) { const r = a.step(DT, f === 0 ? rush : calm); if (f < 8 && r.blink > 0.05) b = true; }
        blinked.push(b);
      }
      expect(blinked).toEqual([true, true, false, false, false, false]);
    }
  });

  it('only a start near full strength may bring relief: the habituated ones tell the reflexes nothing', () => {
    const a = createFaceAnimator(seeded(1));
    const calm: FaceInput = { ...still, lookGoal: { x: 0.9, y: 0 }, hearing: true, addressed: { quiet: 0 } };
    const rush: FaceInput = { ...calm, near: { dist: 1.2, speed: 6, approach: 5, dx: 0.9, dy: 0 } };
    for (let f = 0; f < 120; f++) a.step(DT, calm);
    const startled: boolean[] = [];
    for (let k = 0; k < 6; k++) {
      spy.startled = [];
      for (let f = 0; f < 126; f++) a.step(DT, f === 0 ? rush : calm);
      startled.push(spy.startled.some(Boolean));
    }
    expect(startled).toEqual([true, false, false, false, false, false]);
  });
});
