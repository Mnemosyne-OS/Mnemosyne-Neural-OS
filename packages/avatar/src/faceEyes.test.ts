/**
 * faceEyes.test.ts — eyes that jump and hold, not a camera that glides (doc 180
 * §45): saccades timed by their size, a moment before reacting to the pointer,
 * none before her own targets, a large one landing short and corrected,
 * pursuit only of a slow pointer, never two saccades too close, nothing of
 * their own under reduced motion; and the lids: a blink that shuts fast and
 * opens slower, lids that follow the eyes down by each face's own geometry,
 * blinks more often as she speaks; her own small saccades on a pointer at rest
 * are jumps, never glides.
 */
import { describe, it, expect } from 'vitest';
import {
  BLINK_CLOSE_S, BLINK_OPEN_S, blinkGapScale, blinkLength, createEyes, eyeBlink, LID_FOLLOW_MAX, lidFromLook,
  PURSUIT_MAX, REACT_S, REFRACTORY_S, SACCADE_MIN, saccadeProgress, saccadeSeconds, type EyesInput,
} from './faceEyes';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const DT = 1 / 60;
const at = (x: number, y = 0, reactive = true): EyesInput => ({ motion: true, target: { x, y }, reactive });

/** Runs the eyes on a target that changes over time; reports each frame. */
function trace(seconds: number, input: (t: number) => EyesInput, seed = 1) {
  const eyes = createEyes(seeded(seed));
  const frames: Array<{ t: number; x: number; y: number; onset: number }> = [];
  for (let f = 0; f < seconds * 60; f++) {
    const t = (f + 1) * DT;
    const r = eyes.step(DT, input(t));
    frames.push({ t, x: r.x, y: r.y, onset: r.onset });
  }
  return frames;
}

describe('faceEyes: the saccades', () => {
  it('a jump of the pointer: the eyes hold a moment, cross in one quick saccade, then hold still', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const fr = trace(1, t => at(t < 0.1 ? 0 : 0.8), seed);
      const jumpAt = 0.1;
      // Not before the reaction: the eyes stay where they were.
      for (const f of fr.filter(f => f.t < jumpAt + REACT_S[0] - DT / 2)) expect(f.x).toBe(0);
      // From a tenth to nine tenths of the way: well under a tenth of a second.
      const from = fr.find(f => f.x > 0.08)!, to = fr.find(f => f.x > 0.72)!;
      expect(to.t - from.t).toBeLessThan(0.09);
      // Then still: half a second later, the eyes have stopped moving.
      const late = fr.filter(f => f.t > 0.7);
      for (let i = 1; i < late.length; i++) expect(Math.abs(late[i]!.x - late[i - 1]!.x)).toBeLessThan(1e-9);
      expect(Math.abs(late[late.length - 1]!.x - 0.8)).toBeLessThan(SACCADE_MIN);
    }
  });

  it('a saccade lasts what its size says (the main sequence): a few hundredths for a flick, under 0.13 s for the widest', () => {
    expect(saccadeSeconds(0.1, 0)).toBeLessThan(0.03);
    expect(saccadeSeconds(1, 0)).toBeGreaterThan(0.06);
    expect(saccadeSeconds(1, 0)).toBeLessThan(0.08);
    expect(saccadeSeconds(2, 0.5)).toBeLessThan(0.13);
    expect(saccadeSeconds(0.5, 0)).toBeGreaterThan(saccadeSeconds(0.25, 0));
    // Its profile starts at 0, ends at 1 and never goes back; a large one is further along early on
    // (it peaks early and lands softly), a small one is nearly symmetric.
    for (const deg of [3, 20, 45]) {
      expect(saccadeProgress(0, deg)).toBe(0);
      expect(saccadeProgress(1, deg)).toBe(1);
      for (let u = 0.05; u <= 1; u += 0.05) expect(saccadeProgress(u, deg)).toBeGreaterThanOrEqual(saccadeProgress(u - 0.05, deg));
    }
    expect(saccadeProgress(0.4, 45)).toBeGreaterThan(saccadeProgress(0.4, 3) + 0.1);
    expect(Math.abs(saccadeProgress(0.5, 3) - 0.5)).toBeLessThan(0.05);
  });

  it('a large saccade lands a little short, and a small corrective one follows', () => {
    let short = 0, corrected = 0;
    for (let seed = 1; seed <= 10; seed++) {
      // The eyes settle on -0.9 first, then the pointer jumps across.
      const fr = trace(1.8, t => at(t < 0.6 ? -0.9 : 0.9), seed);
      const onsets = fr.filter(f => f.onset > 0);
      const big = onsets.find(f => f.onset > 1.2);
      expect(big).toBeDefined();
      const afterBig = fr.filter(f => f.t > big!.t);
      const landing = afterBig.find((f, i) => i > 0 && f.x === afterBig[i - 1]!.x);
      if (landing && landing.x < 0.9 - 0.01) short++;
      if (onsets.some(f => f.t > big!.t && f.onset < 0.2)) corrected++;
      expect(Math.abs(fr[fr.length - 1]!.x - 0.9)).toBeLessThan(SACCADE_MIN);
    }
    expect(short).toBeGreaterThanOrEqual(8);
    expect(corrected).toBeGreaterThanOrEqual(5);
  });

  it('her own targets go at once; a thing outside is seen after a moment', () => {
    const firstMove = (reactive: boolean) => trace(0.5, t => at(t < 0.05 ? 0 : 0.6, 0, reactive)).find(f => f.x > 0.01)!.t - 0.05;
    expect(firstMove(false)).toBeLessThan(0.07);
    expect(firstMove(true)).toBeGreaterThanOrEqual(REACT_S[0]);
  });

  it('never two saccades closer than the refractory time, even chasing a pointer that jumps every frame; her own targets neither', () => {
    // Her own targets go with almost no latency: there, only the refractory time spaces them.
    for (const reactive of [true, false]) {
      const fr = trace(4, t => at(Math.sin(t * 37) * 0.9, Math.cos(t * 23) * 0.5, reactive));
      const onsets = fr.filter(f => f.onset > 0).map(f => f.t);
      expect(onsets.length).toBeGreaterThan(4);
      for (let i = 1; i < onsets.length; i++) expect(onsets[i]! - onsets[i - 1]!).toBeGreaterThanOrEqual(REFRACTORY_S);
    }
  });

  it('a slow pointer is followed smoothly, a little behind; a fast one only by saccades', () => {
    // Slow: 0.5 look units a second at most, back and forth.
    const slow = trace(6, t => at(0.8 * Math.sin(0.6 * t)));
    const steps = slow.slice(60).map((f, i, a) => (i ? Math.abs(f.x - a[i - 1]!.x) : 0));
    // Smooth: almost every frame glides (a catch-up saccade now and then is what real pursuit does)…
    expect(steps.filter(d => d < 0.03).length / steps.length).toBeGreaterThan(0.97);
    expect(slow.slice(60).filter(f => f.onset > 0).length).toBeLessThanOrEqual(5);
    // …and it stays close behind.
    for (const f of slow.slice(60)) expect(Math.abs(f.x - 0.8 * Math.sin(0.6 * f.t))).toBeLessThan(0.12);
    // Fast (a steady 3.6 a second, well over PURSUIT_MAX): the eyes get there by jumps. Nearly all
    // of their travel is in saccades (frames moving 0.03 or more); slowly, nearly none of it is.
    const tri = (t: number) => 0.9 * (1 - 4 * Math.abs((t % 1) - 0.5));
    const fast = trace(3, t => at(tri(t)));
    expect(3.6).toBeGreaterThan(PURSUIT_MAX);
    const jumpShare = (fr: typeof fast) => {
      const d = fr.slice(30).map((f, i, a) => (i ? Math.abs(f.x - a[i - 1]!.x) : 0));
      return d.filter(v => v >= 0.03).reduce((a, b) => a + b, 0) / d.reduce((a, b) => a + b, 0);
    };
    expect(jumpShare(fast)).toBeGreaterThan(0.85);
    expect(jumpShare(slow)).toBeLessThan(0.3);
    expect(fast.filter(f => f.onset > 0).length).toBeGreaterThan(6);
  });

  it('her own targets are never pursued: one that moves slowly is reached by jumps, a place to look at', () => {
    // The same slow path as the pointer above, but hers (a thought's spot, a glance): only a thing
    // moving outside is followed smoothly.
    const own = trace(6, t => at(0.8 * Math.sin(0.6 * t), 0, false));
    const d = own.slice(60).map((f, i, a) => (i ? Math.abs(f.x - a[i - 1]!.x) : 0));
    const travel = d.reduce((a, b) => a + b, 0);
    expect(travel).toBeGreaterThan(1);
    // A pursuit frame moves 0.008 at most on this path; a saccade's, more.
    expect(d.filter(v => v > 0.01).reduce((a, b) => a + b, 0) / travel).toBeGreaterThan(0.85);
  });

  it('a jump never reads as a slow drift as its speed fades: between landing and the next saccade the eyes do not creep', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const fr = trace(1.5, t => at(t < 0.1 ? 0 : 0.7), seed);
      const done = fr.filter(f => f.t > 0.6);
      const creep = Math.max(...done.map((f, i) => (i ? Math.abs(f.x - done[i - 1]!.x) : 0)));
      expect(creep).toBeLessThan(1e-9);
    }
  });

  it('drowsy, the same saccade is slower; lively, quicker', () => {
    const span = (more: Partial<EyesInput>) => {
      const fr = trace(1, t => ({ ...at(t < 0.05 ? 0 : 0.9, 0, false), ...more }));
      const a = fr.find(f => f.x > 0.05)!, b = fr.find(f => f.x > 0.8)!;
      return b.t - a.t;
    };
    expect(span({ drowsy: 1 })).toBeGreaterThan(span({}));
    expect(span({ arousal: 1 })).toBeLessThanOrEqual(span({}));
  });

  it('under reduced motion the eyes are exactly where they are asked, and never jump on their own', () => {
    const fr = trace(1, t => ({ motion: false, target: { x: t < 0.5 ? 0.3 : -0.4, y: 0.2 }, reactive: true }));
    for (const f of fr) { expect(f.x).toBe(f.t < 0.5 ? 0.3 : -0.4); expect(f.y).toBe(0.2); expect(f.onset).toBe(0); }
  });
});

describe('faceEyes: the lids', () => {
  it('a blink shuts fast, holds a moment and opens about twice as slowly, easing into rest; 0 on its first instant and after it', () => {
    expect(eyeBlink(0)).toBe(0);
    expect(eyeBlink(-0.1)).toBe(0);
    expect(eyeBlink(blinkLength() + 0.001)).toBe(0);
    expect(eyeBlink(BLINK_CLOSE_S + 0.01)).toBe(1);
    // Down about twice as fast as up, and a whole blink about a quarter to a third of a second.
    expect(BLINK_OPEN_S / BLINK_CLOSE_S).toBeGreaterThanOrEqual(1.8);
    expect(blinkLength()).toBeGreaterThan(0.23);
    expect(blinkLength()).toBeLessThan(0.34);
    expect(eyeBlink(BLINK_CLOSE_S * 0.5)).toBeCloseTo(0.5, 5);
    // Opening: quick at first (a quarter of the way in, more than a quarter open), easing into rest.
    const openStart = blinkLength() - BLINK_OPEN_S;
    expect(eyeBlink(openStart + BLINK_OPEN_S * 0.25)).toBeLessThan(0.75);
    expect(eyeBlink(openStart + BLINK_OPEN_S * 0.9)).toBeLessThan(0.02);
    expect(eyeBlink(openStart + BLINK_OPEN_S * 0.9)).toBeGreaterThan(0);
    // A shallower one stops short; a slow one (drowsy) opens later.
    expect(Math.max(...Array.from({ length: 40 }, (_, i) => eyeBlink(i * 0.01, 0.7)))).toBeCloseTo(0.7, 5);
    expect(blinkLength(1.8)).toBeGreaterThan(blinkLength());
    expect(eyeBlink(blinkLength() - 0.01, 1, 1.8)).toBeGreaterThan(eyeBlink(blinkLength() - 0.01));
  });

  it('the upper lids follow the eyes down by nine tenths of the iris’s travel on each face’s own eye, never up', () => {
    // The woman's eye (photo px × k): the iris travels 5 down, the eye is 17 high each side of its middle.
    const k = 2.9 / 740;
    const woman = { look: [12 * k, 5 * k] as const, eyes: [{ half: 17 * k }] };
    // A robot's: its iris travels 0.12 of the half height (robotSpec); a kitten's 3.5 on a smaller eye.
    const robot = { look: [0.16, 0.12 * 0.5] as const, eyes: [{ half: 0.5 }] };
    expect(lidFromLook(0, woman)).toBe(0);
    expect(lidFromLook(0.8, woman)).toBe(0);
    // The small saccades around the middle leave the lids alone.
    expect(lidFromLook(-0.04, woman)).toBe(0);
    expect(lidFromLook(-0.08, woman)).toBeLessThan(0.01);
    // At a full look down the lid edge moves nine tenths of the iris: 0.9 × 5 / (1.95 × 17) of a blink.
    expect(lidFromLook(-1, woman)).toBeCloseTo((0.9 * 5) / (1.95 * 17), 5);
    expect(lidFromLook(-0.6, woman)).toBeGreaterThan(lidFromLook(-0.3, woman));
    // The same look moves a robot's lid by ITS geometry (far less), never one number for all faces.
    expect(lidFromLook(-1, robot)).toBeCloseTo((0.9 * 0.12) / 1.95, 5);
    expect(lidFromLook(-1, robot)).toBeLessThan(lidFromLook(-1, woman) * 0.5);
    // Never more than LID_FOLLOW_MAX, whatever the rig; a rig without an eye height moves nothing.
    expect(lidFromLook(-1, { look: [1, 10], eyes: [{ half: 1 }] })).toBe(LID_FOLLOW_MAX);
    expect(lidFromLook(-1, { look: [1, 1], eyes: [] })).toBe(0);
  });

  it('her own small saccades on a pointer at rest are jumps made at once, never glides; the pointer moving is still pursued', () => {
    // The pointer still at 0.3; her own offset jumps by 0.08 every second (a small saccade).
    const offset = (t: number) => (Math.floor(t) % 2 === 0 ? 0 : 0.08);
    const still = trace(6, t => ({ motion: true, target: { x: 0.3 + offset(t), y: 0 }, reactive: true, track: { x: 0.3, y: 0 } }));
    const later = still.filter(f => f.t > 1.5);
    const steps = later.map((f, i) => (i ? Math.abs(f.x - later[i - 1]!.x) : 0));
    // No creeping frame: every move is part of a saccade (a frame of 0.01 or more), the rest is still.
    expect(steps.filter(d => d > 1e-6 && d < 0.01).length).toBe(0);
    // Each offset change brings one saccade, at once (her own: no reaction time).
    const onsets = later.filter(f => f.onset > 0).map(f => f.t);
    expect(onsets.length).toBeGreaterThanOrEqual(4);
    for (const at of onsets) expect(at - Math.floor(at)).toBeLessThan(0.08);
    // Without telling the eyes what the pointer is, the same offset jumps glide (what the first take did).
    const blind = trace(6, t => ({ motion: true, target: { x: 0.3 + offset(t), y: 0 }, reactive: true }));
    const blindSteps = blind.filter(f => f.t > 1.5).map((f, i, a) => (i ? Math.abs(f.x - a[i - 1]!.x) : 0));
    expect(blindSteps.filter(d => d > 1e-6 && d < 0.01).length).toBeGreaterThan(3);
    // The pointer moving slowly is still pursued (smooth frames) when it is the tracked thing.
    const slow = trace(4, t => ({ motion: true, target: { x: 0.5 * Math.sin(0.6 * t), y: 0 }, reactive: true, track: { x: 0.5 * Math.sin(0.6 * t), y: 0 } }));
    const glide = slow.slice(60).map((f, i, a) => (i ? Math.abs(f.x - a[i - 1]!.x) : 0)).filter(d => d > 1e-6 && d < 0.01).length;
    expect(glide).toBeGreaterThan(100);
  });

  it('she blinks as she did at rest and while she speaks; a little more often listening, less thinking hard; always within bounds', () => {
    expect(blinkGapScale({})).toBe(1);
    // Speaking, her phrase ends bring the extra blinks (faceMicro): the gap itself stays as tuned.
    expect(blinkGapScale({ talking: true })).toBe(1);
    expect(blinkGapScale({ hearing: true })).toBeLessThan(1);
    expect(blinkGapScale({ hearing: true, talking: true })).toBe(1);
    expect(blinkGapScale({ arousal: 1 })).toBeLessThan(blinkGapScale({ arousal: 0.45 }));
    expect(blinkGapScale({ thinking: 1 })).toBeGreaterThan(1.2);
    expect(blinkGapScale({ drowsy: 1 })).toBeLessThan(1);
    for (const s of [{ talking: true, arousal: 1, drowsy: 1 }, { thinking: 1, arousal: 0 }]) {
      expect(blinkGapScale(s)).toBeGreaterThanOrEqual(0.5);
      expect(blinkGapScale(s)).toBeLessThanOrEqual(1.6);
    }
  });
});
