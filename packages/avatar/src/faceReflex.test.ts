/**
 * faceReflex.test.ts — what her face does without her (doc 180 §47): a new
 * thing draws her eyes a moment later and less each time; after speaking, a
 * swallow or her lips; a swallow now and then at rest; a sigh now and then; a
 * breath of relief after a start; a resting face that drifts a little with
 * her mood; a posture that shifts; eye contact held a few seconds, then a look
 * away. Never her mouth while she speaks, nothing of hers with her gestures off.
 */
import { describe, it, expect } from 'vitest';
import { CONTACT_S, createReflexes, ORIENT_DWELL, ORIENT_LATENCY, POSTURE, type ReflexInput } from './faceReflex';
import { createFaceAnimator, type FaceInput } from './faceAnimator';
import { FACE_SHAPE_COUNT, FS } from './faceShapes';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const DT = 1 / 60;
/** Seeds spread over the generator's range: consecutive small seeds give it nearly the same first draw (faceListen.test). */
const mixed = (k: number) => (k * 2654435761) >>> 0;
const REST: ReflexInput = { motion: true, gestures: true, gaze: true, awake: true, talking: false, busy: false, facing: false, orient: null, startled: false, low: 0, person: true };
const MOUTH = ['lipPress', 'chinRaise', 'mouthSide', 'jawOpen', 'lipsWide', 'lipsRound', 'mouthFrown'] as const;

function run(seconds: number, input: (time: number) => Partial<ReflexInput>, seed = 1) {
  const r = createReflexes(seeded(seed));
  const frames: Array<{ time: number; orient: { x: number; y: number } | null; away: boolean; yaw: number; pitch: number; play: string | null; w: Float32Array }> = [];
  for (let f = 0; f < seconds * 60; f++) {
    const time = f * DT;
    const w = new Float32Array(FACE_SHAPE_COUNT);
    const o = r.step(DT, { ...REST, ...input(time) }, w);
    frames.push({ time, orient: o.orient && { ...o.orient }, away: o.away !== null, yaw: o.yaw, pitch: o.pitch, play: o.play, w });
  }
  return frames;
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const spread = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
/** How much two series move together (Pearson). */
const corr = (a: number[], b: number[]) => {
  const ma = mean(a), mb = mean(b);
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) { n += (a[i]! - ma) * (b[i]! - mb); da += (a[i]! - ma) ** 2; db += (b[i]! - mb) ** 2; }
  return n / Math.sqrt(da * db);
};
/** Rising edges of a weight over a threshold. */
const edges = (xs: number[], on: number) => { let n = 0, was = false; for (const v of xs) { const o = v > on; if (o && !was) n++; was = o; } return n; };

describe('faceReflex', () => {
  it('a new thing: a moment later her eyes go to it and her brows flash, then she comes back; the same thing once', () => {
    const fr = run(3, time => ({ orient: time >= 0.5 ? { x: 0.7, y: 0.2, at: 1 } : null }));
    const first = fr.find(f => f.orient)!;
    expect(first.time - 0.5).toBeGreaterThanOrEqual(ORIENT_LATENCY[0] - DT);
    expect(first.time - 0.5).toBeLessThanOrEqual(ORIENT_LATENCY[1] + DT);
    expect(first.orient).toEqual({ x: 0.7, y: 0.2 });
    const held = fr.filter(f => f.orient).length * DT;
    expect(held).toBeGreaterThanOrEqual(ORIENT_DWELL[0] - 0.05);
    expect(held).toBeLessThanOrEqual(ORIENT_DWELL[1] + 0.05);
    expect(Math.max(...fr.map(f => f.w[FS.browUpL] ?? 0))).toBeGreaterThan(0.2);
    // The same thing (same `at`) does not draw her again.
    expect(fr.filter((f, i) => f.orient && !fr[i - 1]?.orient).length).toBe(1);
  });

  it('new things one after another draw her less and less, then she lets them pass', () => {
    const at = [1, 3, 5, 7, 9, 11];
    const fr = run(13, time => { const k = at.filter(s => time >= s).length; return { orient: k ? { x: 0.6, y: 0, at: k } : null }; });
    const looks = at.map(s => fr.filter(f => f.time >= s && f.time < s + 2 && f.orient).length);
    expect(looks[0]!).toBeGreaterThan(looks[3]!);
    expect(looks[5]).toBe(0);
    // After a quiet while, a new one draws her fully again.
    const later = run(40, time => ({ orient: time >= 1 ? { x: 0.6, y: 0, at: time >= 35 ? 99 : Math.min(5, Math.floor(time)) } : null }));
    expect(later.filter(f => f.time >= 35 && f.orient).length * DT).toBeGreaterThan(ORIENT_DWELL[0] - 0.05);
  });

  it('no orienting while she speaks, with her gaze off, or asleep', () => {
    for (const more of [{ talking: true }, { gaze: false }, { awake: false }]) {
      expect(run(3, () => ({ ...more, orient: { x: 0.7, y: 0, at: 1 } })).some(f => f.orient)).toBe(false);
    }
  });

  it('after she spoke a while, now and then a swallow or her lips moistened; never while she speaks; never after a few words', () => {
    let after = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const fr = run(8, time => ({ talking: time < 4 }), seed);
      for (const f of fr.filter(f => f.time < 4)) for (const m of MOUTH) expect(f.w[FS[m]] ?? 0).toBe(0);
      if (fr.some(f => f.time >= 4 && f.time < 7 && (f.w[FS.lipPress] ?? 0) > 0.2)) after++;
    }
    expect(after).toBeGreaterThanOrEqual(4);
    expect(after).toBeLessThanOrEqual(16);
    let short = 0;
    for (let seed = 1; seed <= 20; seed++) if (run(5, time => ({ talking: time < 1 }), seed).some(f => f.time > 1 && (f.w[FS.lipPress] ?? 0) > 0.2)) short++;
    expect(short).toBe(0);
  });

  it('never her lips or her chin over her own voice: a swallow coming due while she speaks waits, one she resumes speaking over is dropped', () => {
    // Speaking for minutes: swallows at rest come due all along, none shows.
    for (const f of run(200, () => ({ talking: true }))) expect(MOUTH.every(m => (f.w[FS[m]] ?? 0) === 0)).toBe(true);
    // She stops, a swallow or her lips come due, and she is speaking again by then.
    for (let seed = 1; seed <= 20; seed++) {
      for (const f of run(10, time => ({ talking: time < 4 || time > 4.5 }), seed).filter(f => f.time > 4.5 + DT)) expect(MOUTH.every(m => (f.w[FS[m]] ?? 0) === 0)).toBe(true);
    }
  });

  it('her gestures switched off in the middle of a swallow: it stops at once', () => {
    let seen = 0;
    for (let k = 1; k <= 6; k++) {
      const seed = mixed(k);
      const fr = run(150, () => ({}), seed);
      const start = fr.find(f => (f.w[FS.chinRaise] ?? 0) > 0.05);
      if (!start) continue;
      seen++;
      const cut = run(150, time => ({ gestures: time < start.time + DT }), seed).filter(f => f.time > start.time + DT);
      for (const f of cut) expect(MOUTH.every(m => (f.w[FS[m]] ?? 0) === 0)).toBe(true);
    }
    expect(seen).toBeGreaterThan(2);
  });

  it('a swallow under way when her voice starts gives her mouth back at once', () => {
    let seen = 0;
    for (let k = 1; k <= 6; k++) {
      const seed = mixed(k);
      const start = run(150, () => ({}), seed).find(f => (f.w[FS.chinRaise] ?? 0) > 0.05);
      if (!start) continue;
      seen++;
      // She starts speaking a tenth of a second into it: from that frame on, nothing of it shows.
      const spoke = run(150, time => ({ talking: time >= start.time + 0.1 }), seed).filter(f => f.time >= start.time + 0.1);
      for (const f of spoke) expect(MOUTH.every(m => (f.w[FS[m]] ?? 0) === 0)).toBe(true);
    }
    expect(seen).toBeGreaterThan(2);
  });

  it('after speaking, the swallow is let go if the person is already answering her by then (§46: nothing of hers while spoken to)', () => {
    let control = 0;
    for (let seed = 1; seed <= 20; seed++) {
      // Spoken to from just after she stops: nothing of the after-talk gesture shows.
      for (const f of run(8, time => ({ talking: time < 4, busy: time > 4.1 }), seed).filter(f => f.time > 4.1)) expect(MOUTH.every(m => (f.w[FS[m]] ?? 0) === 0)).toBe(true);
      // The same without anyone answering: it shows on some seeds (the gesture is there to be let go).
      if (run(8, time => ({ talking: time < 4 }), seed).some(f => f.time > 4 && (f.w[FS.lipPress] ?? 0) > 0.2)) control++;
    }
    expect(control).toBeGreaterThan(3);
  });

  it('back from reduced motion, nothing comes due at once, and a window opened meanwhile is not looked at', () => {
    for (let seed = 1; seed <= 10; seed++) {
      // Ten minutes still (a window arrives during them), then motion back.
      const fr = run(605, time => ({ motion: time > 600, orient: time > 300 ? { x: 0.7, y: 0, at: 7 } : null }), seed).filter(f => f.time > 600);
      expect(fr.some(f => f.orient)).toBe(false);
      for (const f of fr.filter(f => f.time < 602)) { expect(f.play).toBeNull(); expect(MOUTH.every(m => (f.w[FS[m]] ?? 0) === 0)).toBe(true); }
    }
    // Four windows just before a ten-minute pause draw her less and less; a new one after it, fully again.
    const windowAt = (time: number) => (time < 16 ? Math.floor(time / 4) + 1 : time > 618 ? 9 : 4);
    const fr = run(622, time => ({ motion: time < 16 || time > 616, orient: time >= 1 ? { x: 0.6, y: 0, at: windowAt(time) } : null }));
    expect(fr.some(f => f.time > 618 && f.orient)).toBe(true);
  });

  it('at rest a swallow comes every minute or two, the head dipping a hair with it', () => {
    const fr = run(600, () => ({}));
    const n = edges(fr.map(f => f.w[FS.chinRaise] ?? 0), 0.15);
    expect(n).toBeGreaterThanOrEqual(4);
    expect(n).toBeLessThanOrEqual(13);
    expect(Math.min(...fr.map(f => f.pitch))).toBeLessThan(-0.08);
  });

  it('a sigh now and then at rest, never while she speaks or is busy; relief after a start, now and then', () => {
    const fr = run(1800, () => ({}));
    const sighs = fr.filter(f => f.play === 'sigh').length;
    expect(sighs).toBeGreaterThanOrEqual(3);
    expect(sighs).toBeLessThanOrEqual(8);
    expect(run(1800, () => ({ busy: true })).some(f => f.play === 'sigh')).toBe(false);
    let relief = 0;
    for (let seed = 1; seed <= 40; seed++) if (run(6, time => ({ startled: time > 0.5 && time < 0.5 + DT }), seed).some(f => f.play === 'relief')) relief++;
    // About one start in four (a breath at every start reads as a machine).
    expect(relief).toBeGreaterThanOrEqual(4);
    expect(relief).toBeLessThanOrEqual(18);
  });

  it('relief: never twice within two minutes; let go while something holds her or with her gestures off', () => {
    // A start every ten seconds for ten minutes: at most one breath in any two minutes.
    for (let seed = 1; seed <= 5; seed++) {
      const fr = run(600, time => ({ startled: time % 10 < DT }), seed);
      const at = fr.filter(f => f.play === 'relief').map(f => f.time);
      expect(at.length).toBeGreaterThan(0);
      for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(120);
    }
    for (const more of [{ busy: true }, { gestures: false }, { talking: true }]) {
      for (let seed = 1; seed <= 20; seed++) expect(run(6, time => ({ ...more, startled: time > 0.5 && time < 0.5 + DT }), seed).some(f => f.play === 'relief')).toBe(false);
    }
  });

  it('at rest her face drifts a little, slowly, leaning with her mood; still with her gestures off, gone while something holds her face', () => {
    const fr = run(120, () => ({}));
    const brow = fr.map(f => f.w[FS.browUpL] ?? 0);
    // Far enough to show past a particle's own shimmer (at half of it, the probe's frames showed nothing).
    expect(spread(brow.slice(60 * 7))).toBeGreaterThan(0.035);
    expect(Math.max(...brow.map(Math.abs))).toBeLessThanOrEqual(0.2001);
    // Never past its cap, on any face (on some, the wander reaches it).
    for (let seed = 2; seed <= 5; seed++) expect(Math.max(...run(120, () => ({}), seed).map(f => Math.abs(f.w[FS.browUpL] ?? 0)))).toBeLessThanOrEqual(0.2001);
    // Nothing in the first five seconds at rest: right after a thought or a sentence her face is still at rest from them.
    expect(fr.filter(f => f.time < 5).every(f => (f.w[FS.browUpL] ?? 0) === 0 && (f.w[FS.lipPress] ?? 0) === 0)).toBe(true);
    // Slow: never a jump from one frame to the next.
    expect(Math.max(...brow.map((v, i) => (i ? Math.abs(v - brow[i - 1]!) : 0)))).toBeLessThan(0.005);
    // Low, the inner brows lean up.
    const low = run(120, () => ({ low: 0.5 })).slice(60 * 10).map(f => f.w[FS.browInnerUp] ?? 0);
    expect(low.reduce((a, b) => a + b, 0) / low.length).toBeGreaterThan(0.01);
    expect(run(300, () => ({ gestures: false })).every(f => (f.w[FS.browUpL] ?? 0) === 0 && (f.w[FS.headTilt] ?? 0) === 0 && f.yaw === 0 && f.play === null && MOUTH.every(m => (f.w[FS[m]] ?? 0) === 0))).toBe(true);
    // Something holds her face (a thought, a voice): the drift goes within a second.
    const held = run(40, time => ({ busy: time > 30 }));
    expect(Math.max(...held.filter(f => f.time > 31.5).map(f => Math.abs(f.w[FS.browUpL] ?? 0)))).toBeLessThan(0.005);
    for (const f of run(40, time => ({ talking: time > 30 })).filter(f => f.time > 30.02)) expect(f.w[FS.lipPress] ?? 0).toBe(0);
  });

  it('her two outer brows wander together, mostly, never as a mirror', () => {
    // Over a couple of minutes a slow wander gives few independent samples: the mean of five faces says it.
    const r = [1, 2, 3, 4, 5].map(seed => {
      const fr = run(120, () => ({}), seed).slice(60 * 7);
      return corr(fr.map(f => f.w[FS.browUpL] ?? 0), fr.map(f => f.w[FS.browUpR] ?? 0));
    });
    expect(mean(r)).toBeGreaterThan(0.35);
  });

  it('her posture shifts every minute or two, about a degree, slowly; never in the first forty seconds', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const fr = run(400, () => ({}), seed);
      // Forty seconds, the doc says (§47), written here as a number: read off the constant, the test would follow it.
      expect(fr.filter(f => f.time < 40 - DT).every(f => (f.w[FS.headTilt] ?? 0) === 0 && f.yaw === 0 && f.pitch === 0)).toBe(true);
      const tilts = fr.map(f => f.w[FS.headTilt] ?? 0);
      // Far enough to be seen (a tenth of this weight was under a pixel), never past its reach.
      expect(Math.max(...tilts.map(Math.abs))).toBeGreaterThan(0.15);
      expect(Math.max(...tilts.map(Math.abs))).toBeLessThanOrEqual(POSTURE.tilt + 1e-6);
      expect(Math.max(...fr.map(f => Math.abs(f.yaw)))).toBeLessThanOrEqual(POSTURE.yaw + 1e-6);
      // Slowly: never a jump from one frame to the next.
      expect(Math.max(...tilts.map((v, i) => (i ? Math.abs(v - tilts[i - 1]!) : 0)))).toBeLessThan(0.005);
    }
  });

  it('facing the person, she holds their gaze a few seconds, looks away briefly, comes back', () => {
    const fr = run(60, () => ({ facing: true }));
    const share = fr.filter(f => f.away).length / fr.length;
    expect(share).toBeGreaterThan(0.08);
    expect(share).toBeLessThan(0.4);
    const firstAway = fr.find(f => f.away)!.time;
    expect(firstAway).toBeGreaterThanOrEqual(CONTACT_S[0] - DT);
    for (const more of [{ busy: true }, { talking: true }, { facing: false }, { gestures: false }, { waiting: true }]) expect(run(30, () => ({ facing: true, ...more })).some(f => f.away)).toBe(false);
  });

  it('while she waits for the person, a swallow and her resting face go on; the sighs and the eye contact are her waiting life’s', () => {
    const fr = run(600, () => ({ waiting: true }));
    expect(edges(fr.map(f => f.w[FS.chinRaise] ?? 0), 0.15)).toBeGreaterThanOrEqual(4);
    expect(spread(fr.slice(60 * 10).map(f => f.w[FS.browUpL] ?? 0))).toBeGreaterThan(0.01);
    expect(fr.some(f => f.play === 'sigh')).toBe(false);
  });

  it('under reduced motion nothing at all', () => {
    const fr = run(130, time => ({ motion: false, facing: true, orient: { x: 0.5, y: 0, at: 1 }, talking: time < 3 }));
    for (const f of fr) { expect(f.orient).toBeNull(); expect(f.away).toBe(false); expect(f.w.every(v => v === 0)).toBe(true); expect(f.yaw).toBe(0); }
  });
});

describe('faceReflex in the face', () => {
  const still: FaceInput = { voice: 0, spectrum: null, lookGoal: { x: 0, y: 0 }, motion: true };

  it('a window appearing draws her eyes to it a moment later, and her head a little, then she comes back', () => {
    const a = createFaceAnimator(seeded(3));
    for (let f = 0; f < 60; f++) a.step(DT, { ...still, lookGoal: { x: -0.2, y: 0 } });
    let most = -1, yaw = 0;
    for (let f = 0; f < 60 * 1.2; f++) {
      const r = a.step(DT, { ...still, lookGoal: { x: -0.2, y: 0 }, orient: { x: 0.9, y: 0.3, at: 42 } });
      most = Math.max(most, r.look.x); yaw = Math.max(yaw, r.head.yaw);
    }
    expect(most).toBeGreaterThan(0.5);
    expect(yaw).toBeGreaterThan(0.01);
    let back = 1;
    for (let f = 0; f < 60 * 2; f++) back = a.step(DT, { ...still, lookGoal: { x: -0.2, y: 0 }, orient: { x: 0.9, y: 0.3, at: 42 } }).look.x;
    expect(back).toBeLessThan(0.1);
  });

  it('the pointer resting off to one side is not the person in front of her: no eye-contact glances away from it', () => {
    // Her gestures on, so her own looks still come now and then: the share of time her eyes leave the
    // pointer stays small (glances of eye contact, pulled in, would take her away about a fifth of it).
    let left = 0, all = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const a = createFaceAnimator(seeded(seed));
      for (let f = 0; f < 60 * 18; f++) {
        const r = a.step(DT, { ...still, lookGoal: { x: 0.8, y: 0 } });
        if (f > 60 * 2) { all++; if (r.look.x < 0.35) left++; }
      }
    }
    expect(left / all).toBeLessThan(0.12);
  });

  it('rushed at again and again, she starts less each time; after a quiet couple of minutes, fully again', () => {
    for (const seed of [21, 22, 23]) {
    const a = createFaceAnimator(seeded(seed));
    // Someone speaking to her: none of her own gestures turns her head meanwhile, so the swings are the starts'.
    const calm: FaceInput = { ...still, hearing: true, addressed: { quiet: 0 } };
    const rush = { ...calm, near: { dist: 1.2, speed: 6, approach: 5, dx: 0.9, dy: 0 } };
    // The pointer gone again at once (staying slow and near, it would be a caress, and no start comes then).
    const after = calm;
    /** One rush, then three seconds for the head to settle back: how far it swung away from where it was. */
    const start = () => {
      const before = a.step(DT, calm).head.yaw;
      let minYaw = before;
      for (let f = 0; f < 60 * 3; f++) minYaw = Math.min(minYaw, a.step(DT, f < 3 ? rush : after).head.yaw);
      return before - minYaw;
    };
    for (let f = 0; f < 60 * 2; f++) a.step(DT, calm);
    const swing = [start(), start(), start(), start()];
    // The first start reaches the head's whole reach; each next one less (the first repeat is still near
    // that reach, so it shows little), the fourth well under it.
    expect(swing[0]!).toBeGreaterThan(0.05);
    expect(swing[1]!).toBeLessThan(swing[0]!);
    expect(swing[2]!).toBeLessThan(swing[1]!);
    expect(swing[3]!).toBeLessThan(swing[0]! * 0.6);
    // Two quiet minutes later (her startle recovers over about thirty seconds), a rush startles her nearly as much as the first did.
    for (let f = 0; f < 60 * 120; f++) a.step(DT, calm);
    expect(start()).toBeGreaterThan(swing[0]! * 0.85);
    }
  });
});
