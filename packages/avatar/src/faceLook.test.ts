/**
 * faceLook.test.ts — the eyes in the whole face (doc 180 §45): a pointer that
 * jumps is seen after a moment, then the eyes jump and hold; a gesture's look
 * is a place they jump to; the upper lids follow them down; while the head
 * moves on its own the gaze holds still; a small shift of the gaze moves the
 * head little; a large one brings a blink; she blinks more as she speaks; a
 * blink shuts faster than it opens; and a wink waits for a blink to end.
 */
import { describe, it, expect } from 'vitest';
import { createFaceAnimator, HEAD_FOLLOW, HEAD_YAW, type FaceInput } from './faceAnimator';
import { DEG_X, lidFromLook, REACT_S, saccadeSeconds } from './faceEyes';
import { WOMAN } from './womanFigure';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const DT = 1 / 60;
const still: FaceInput = { voice: 0, spectrum: null, lookGoal: { x: 0, y: 0 }, motion: true };
const quiet: FaceInput = { ...still, gestures: false };
const copy = (fr: ReturnType<ReturnType<typeof createFaceAnimator>['step']>) => ({ look: { ...fr.look }, head: { ...fr.head }, blink: fr.blink, lid: fr.lid ?? 0, wink: [...fr.wink] });

describe('faceLook: the eyes in the face', () => {
  it('a pointer that jumps: a moment, then one quick jump of the eyes, never a long glide', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const a = createFaceAnimator(seeded(seed));
      for (let f = 0; f < 60; f++) a.step(DT, quiet);
      const before = a.step(DT, quiet).look.x;
      const seen: number[] = [];
      for (let f = 0; f < 45; f++) seen.push(a.step(DT, { ...quiet, lookGoal: { x: 0.9, y: 0 } }).look.x);
      // Nothing towards it before the reaction time (the head's share only starts to pull them back).
      for (let f = 0; f < Math.floor(REACT_S[0] / DT) - 1; f++) expect(seen[f]!).toBeLessThan(before + 0.05);
      // Then most of the way in a few frames: the biggest step of one frame carries a large part of it.
      const steps = seen.map((x, i) => (i ? x - seen[i - 1]! : 0));
      expect(Math.max(...steps)).toBeGreaterThan(0.2);
      expect(seen[seen.length - 1]!).toBeGreaterThan(0.6);
    }
  });

  it('a gesture’s look is a place the eyes jump to, not a path they glide along', () => {
    const a = createFaceAnimator(seeded(3));
    for (let f = 0; f < 60; f++) a.step(DT, quiet);
    a.express('glance');
    const xs: number[] = [];
    for (let f = 0; f < 60 * 3; f++) xs.push(a.step(DT, quiet).look.x);
    const steps = xs.map((x, i) => (i ? Math.abs(x - xs[i - 1]!) : 0));
    // Out in one jump, back in one jump.
    expect(steps.filter(d => d > 0.1).length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...xs.map(Math.abs))).toBeGreaterThan(0.35);
  });

  it('looking down, the upper lids come down with the eyes (drawn from her own eye); at rest they do not move', () => {
    const a = createFaceAnimator(seeded(4));
    const lidOf = (r: ReturnType<typeof a.step>) => Math.max(r.lid ?? 0, lidFromLook(r.look.y, WOMAN.face));
    let lidAtRest = 0;
    for (let f = 0; f < 120; f++) lidAtRest = Math.max(lidAtRest, lidOf(a.step(DT, quiet)));
    expect(lidAtRest).toBeLessThan(0.01);
    a.express('shame');
    let lowest = 0, lidThen = 0;
    for (let f = 0; f < 60 * 3; f++) {
      const r = a.step(DT, quiet);
      if (r.look.y < lowest) { lowest = r.look.y; lidThen = lidOf(r); }
    }
    expect(lowest).toBeLessThan(-0.5);
    expect(lidThen).toBeGreaterThan(0.06);
  });

  it('a face left to wait keeps her eyes; only dozing off makes the lids heavy', () => {
    const a = createFaceAnimator(seeded(4));
    let waitingLid = 0, dozingLid = 0;
    // A minute and a half with the pointer still: she waits from 20 s on, wide awake.
    for (let f = 0; f < 60 * 90; f++) waitingLid = Math.max(waitingLid, a.step(DT, still).lid ?? 0);
    expect(waitingLid).toBeLessThan(0.005);
    // Past five minutes she falls asleep: on the way, the lids grow heavy.
    for (let f = 0; f < 60 * 240; f++) dozingLid = Math.max(dozingLid, a.step(DT, still).lid ?? 0);
    expect(dozingLid).toBeGreaterThan(0.05);
    // Under reduced motion, none of her own: the lids are where the eyes put them, however sleepy she is.
    expect(a.step(DT, { ...still, motion: false }).lid ?? 0).toBe(0);
  });

  it('lively, her saccades are quicker in the face too: her mood reaches her eyes', () => {
    // A fine step: the difference is a few milliseconds on a saccade of about sixty.
    const FINE = 1 / 600;
    /** The first saccade's length over the one its size calls for (the main sequence): its pace. */
    const pace = (lively: boolean) => {
      const a = createFaceAnimator(seeded(9));
      if (lively) for (const id of ['fear', 'anger', 'fear'] as const) a.express(id);
      // Her gestures play out; the mood they bring lingers.
      for (let f = 0; f < 600 * 6; f++) a.step(FINE, quiet);
      if (lively) expect(a.mood().arousal).toBeGreaterThan(0.8);
      const xs: number[] = [a.step(FINE, quiet).look.x];
      for (let f = 0; f < 600; f++) xs.push(a.step(FINE, { ...quiet, lookGoal: { x: 0.9, y: 0 } }).look.x);
      // Where it lands is drawn (a large one falls short by its own amount): the size is read, not assumed.
      const v = (i: number) => (xs[i]! - xs[i - 1]!) / FINE;
      let from = 1;
      while (from < xs.length && v(from) < 2) from++;
      let to = from;
      while (to < xs.length && v(to) >= 1) to++;
      return ((to - from) * FINE) / saccadeSeconds(xs[to - 1]! - xs[from - 1]!, 0);
    };
    expect(pace(true)).toBeLessThan(pace(false) * 0.94);
  });

  it('while she speaks her head moves on its own, and her eyes turn back against it, nearly as far: her gaze holds', () => {
    const a = createFaceAnimator(seeded(5));
    // Frame to frame, in degrees: how far the head turned, how far the eyes turned in it.
    const dHead: number[] = [], dEye: number[] = [];
    let prev: { head: number; eye: number } | null = null;
    for (let f = 0; f < 60 * 12; f++) {
      // A voice in syllables and phrases; her own gestures off, so no gesture of hers turns the
      // head or sends the eyes: only the head's beats and drift with the voice move it.
      const voice = f % 150 < 110 ? (f % 12 < 6 ? 0.6 : 0.1) : 0;
      const r = a.step(DT, { ...still, voice, gestures: f < 60 ? false : true });
      const now = { head: r.head.yaw * 180 / Math.PI, eye: r.look.x * DEG_X };
      // Frames inside a saccade (the eyes jumping on their own) say nothing about the reflex.
      if (prev && f > 60 * 3 && r.talking && Math.abs(now.eye - prev.eye) < 0.3) { dHead.push(now.head - prev.head); dEye.push(now.eye - prev.eye); }
      prev = now;
    }
    expect(dHead.length).toBeGreaterThan(200);
    // The slope of the eyes' turn on the head's: about -0.9 (they take back nine tenths of it).
    const slope = dHead.reduce((s, h, i) => s + h * dEye[i]!, 0) / dHead.reduce((s, h) => s + h * h, 0);
    expect(slope).toBeLessThan(-0.6);
    expect(slope).toBeGreaterThan(-1.1);
  });

  it('a small shift of the gaze is the eyes’ alone; at the edge the head still takes its whole share', () => {
    const headFor = (x: number) => {
      const a = createFaceAnimator(seeded(6));
      let fr = a.step(DT, quiet);
      for (let f = 0; f < 60 * 3; f++) fr = a.step(DT, { ...quiet, lookGoal: { x, y: 0 } });
      return { head: fr.head.yaw, look: fr.look.x };
    };
    const small = headFor(0.3), edge = headFor(1);
    expect(small.head).toBeLessThan(0.3 * HEAD_FOLLOW * HEAD_YAW * 0.5);
    expect(small.look).toBeGreaterThan(0.25);
    expect(edge.head).toBeGreaterThan(HEAD_FOLLOW * HEAD_YAW * 0.95);
  });

  it('a large jump of the gaze brings a blink with the saccade', () => {
    let blinked = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const a = createFaceAnimator(seeded(seed));
      // Settle on one edge long enough that no recent blink holds the next one back.
      for (let f = 0; f < 60 * 4; f++) a.step(DT, { ...quiet, lookGoal: { x: -1, y: 0 } });
      let shut = 0;
      for (let f = 0; f < 30; f++) shut = Math.max(shut, a.step(DT, { ...quiet, lookGoal: { x: 1, y: 0 } }).blink);
      if (shut > 0.9) blinked++;
    }
    expect(blinked).toBeGreaterThanOrEqual(6);
  });

  it('a blink shuts in a few frames and opens over more of them', () => {
    const a = createFaceAnimator(seeded(7));
    let prev = 0, closing = 0, opening = 0, seenOne = false;
    for (let f = 0; f < 60 * 30 && !seenOne; f++) {
      const b = a.step(DT, quiet).blink;
      if (b > prev && b > 0) closing++;
      if (b < prev && prev > 0) opening++;
      if (opening > 0 && b === 0) seenOne = true;
      prev = b;
    }
    expect(seenOne).toBe(true);
    expect(opening).toBeGreaterThan(closing);
  });

  it('thinking hard she blinks less often than in silence; speaking, about as often (her phrase ends bring the extra blinks)', () => {
    const count = (mode: 'quiet' | 'talk' | 'think') => {
      let n = 0;
      for (let seed = 1; seed <= 4; seed++) {
        const a = createFaceAnimator(seeded(seed));
        let was = false;
        for (let f = 0; f < 60 * 90; f++) {
          // Speech without pauses long enough to end a phrase: only the blink rate differs, not the phrase-end blinks.
          // Her gestures on in all three: a thought is one of them (off, her face shows none).
          const r = a.step(DT, { ...still, voice: mode === 'talk' ? (f % 12 < 6 ? 0.6 : 0.2) : 0, thinking: mode === 'think', lookGoal: { x: 0.1 * Math.sin(f / 300), y: 0 } });
          const shut = r.blink > 0.5;
          if (shut && !was) n++;
          was = shut;
        }
      }
      return n;
    };
    const rest = count('quiet'), talk = count('talk');
    expect(count('think')).toBeLessThan(rest * 0.75);
    expect(talk).toBeGreaterThan(rest * 0.7);
    expect(talk).toBeLessThan(rest * 1.3);
  });

  it('a gesture’s look is a place her eyes jump to and back, never a path they creep along its rise', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const a = createFaceAnimator(seeded(seed));
      for (let f = 0; f < 60; f++) a.step(DT, quiet);
      a.express('glance');
      const xs: number[] = [];
      for (let f = 0; f < 60 * 4; f++) xs.push(a.step(DT, quiet).look.x);
      expect(Math.max(...xs.map(Math.abs))).toBeGreaterThan(0.3);
      // The glance's rise lasts 0.6 s: crept along, the eyes would take a dozen small steps on the way.
      const steps = xs.map((x, i) => (i ? Math.abs(x - xs[i - 1]!) : 0));
      let moves = 0, moving = false;
      for (const d of steps) { const on = d > 0.004; if (on && !moving) moves++; moving = on; }
      expect(moves).toBeLessThanOrEqual(6);
    }
  });

  it('facing the person, her glances away of eye contact reach her eyes; watching through the guard’s camera, none', () => {
    /** Share of two minutes with her eyes off `x` by more than a quarter of their reach (presence kept: she never waits). */
    const off = (input: Partial<FaceInput>, x: number) => {
      const a = createFaceAnimator(seeded(5));
      let n = 0, away = 0;
      for (let f = 0; f < 60 * 120; f++) {
        const r = a.step(DT, { ...still, ...input, active: f % 300 === 0 });
        if (f > 120) { n++; if (Math.abs(r.look.x - x) > 0.25) away++; }
      }
      return away / n;
    };
    // The pointer resting in the middle: her own gestures look around too; the glances of eye contact add
    // about as much again (measured 0.27, against 0.10 without them).
    expect(off({}, 0)).toBeGreaterThan(0.18);
    // Watching: the same face keeps to what the camera sees (measured 0.10, against 0.25 with the glances).
    expect(off({ lookGoal: { x: 0.05, y: 0 }, watching: true }, 0.05)).toBeLessThan(0.17);
  });

  it('the blink drawn as a large saccade starts comes about one time in three, never every time (a tic); a pointer’s jump keeps its older blink, a moment later', () => {
    const a = createFaceAnimator(seeded(7));
    let jumps = 0, blinked = 0, since = -1;
    // The pointer across the whole stage every three seconds, four minutes long.
    for (let f = 0; f < 60 * 240; f++) {
      if (f % 180 === 0 && f > 0) { jumps++; since = f; }
      const r = a.step(DT, { ...quiet, lookGoal: { x: Math.floor(f / 180) % 2 ? 0.9 : -0.9, y: 0 }, active: f % 300 === 0 });
      if (since >= 0 && f - since <= 18 && r.blink > 0.3) { blinked++; since = -1; }
      if (since >= 0 && f - since > 18) since = -1;
    }
    // Within 0.3 s: the blink drawn as the saccade starts. The pointer's own jump blink (doc 180 §13, nearly
    // every jump, one per 2.5 s at most) comes 0.3 to 0.5 s after it and is not counted here.
    expect(blinked / jumps).toBeGreaterThan(0.15);
    expect(blinked / jumps).toBeLessThan(0.6);
  });

  it('a wink asked during a blink waits for it to end: never both eyes shut by the two at once', () => {
    let waited = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const a = createFaceAnimator(seeded(seed));
      // Until a blink starts.
      let fr = copy(a.step(DT, quiet));
      for (let f = 0; f < 60 * 20 && fr.blink === 0; f++) fr = copy(a.step(DT, quiet));
      if (fr.blink === 0) continue;
      a.express('wink');
      waited++;
      for (let f = 0; f < 60; f++) {
        const r = a.step(DT, quiet);
        if (Math.max(r.wink[0], r.wink[1]) > 0.3) expect(r.blink).toBeLessThan(0.1);
      }
    }
    expect(waited).toBeGreaterThan(10);
  });
});
