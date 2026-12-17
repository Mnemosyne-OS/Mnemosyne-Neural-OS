/**
 * faceListen.test.ts — she listens to the person who speaks to her (doc 180
 * §46): she looks at them, her brows lift as they start, she nods now and then
 * at their pauses (pitch only, never twice too close, never after a few words
 * only), a long blink comes with some nods, a brief look away now and then;
 * their words' tone shows faintly on her face a third of a second later and
 * moves her mood; never the mouth; an animal listens with its ears; nothing of
 * her own with her gestures off, nothing at all under reduced motion.
 */
import { describe, it, expect } from 'vitest';
import { BACKCHANNEL_REST_S, createListening, LISTEN_PAUSE_S, type ListenInput } from './faceListen';
import { createFaceAnimator, type FaceInput, type MoveId } from './faceAnimator';
import { FACE_SHAPE_COUNT, FS } from './faceShapes';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
/** Seeds spread over the generator's range: consecutive small seeds give it nearly the same first draw (0.236 + 0.0004 per seed). */
const mixed = (k: number) => (k * 2654435761) >>> 0;
const DT = 1 / 60;
const BASE: ListenInput = { motion: true, gestures: true, addressed: null, talking: false, glad: 0, ctx: { tilt: 1 } };
const MOUTH = ['jawOpen', 'lipsWide', 'lipsRound', 'lipPress', 'mouthFrown', 'chinRaise', 'mouthSide'] as const;

/**
 * Someone speaking in runs of `run` seconds with `pause`-second pauses, for `seconds`: the quiet
 * since their voice, as the microphone gives it (0 while they speak).
 */
const speech = (run: number, pause: number) => (time: number) => {
  const p = time % (run + pause);
  return p < run ? 0 : p - run;
};

function listen(seconds: number, input: (time: number) => Partial<ListenInput>, seed = 1) {
  const l = createListening(seeded(seed));
  const frames: Array<{ time: number; attend: boolean; away: boolean; pitch: number; blink: number; nudge: readonly [number, number] | null; w: Float32Array }> = [];
  for (let f = 0; f < seconds * 60; f++) {
    const time = f * DT;
    const w = new Float32Array(FACE_SHAPE_COUNT);
    const r = l.step(DT, { ...BASE, ...input(time) }, w);
    frames.push({ time, attend: r.attend, away: r.away !== null, pitch: r.pitch, blink: r.blink, nudge: r.nudge, w });
  }
  return frames;
}
/** The nods: each time the head dipped past `deep`, when. */
const nodsOf = (frames: ReturnType<typeof listen>, deep = -0.25) => {
  const at: number[] = [];
  let was = false;
  for (const f of frames) { const on = f.pitch < deep; if (on && !was) at.push(f.time); was = on; }
  return at;
};

describe('faceListen', () => {
  it('she looks at the person who speaks to her; not when nobody does, nor while she speaks herself', () => {
    const talkTo = listen(3, () => ({ addressed: { quiet: 0 } }));
    expect(talkTo.every(f => f.attend)).toBe(true);
    expect(listen(1, () => ({})).some(f => f.attend)).toBe(false);
    expect(listen(1, () => ({ addressed: { quiet: 0 }, talking: true })).some(f => f.attend)).toBe(false);
  });

  it('as they start, her brows lift a little; a word right after does not lift them again', () => {
    const say = speech(1, 0.5);
    const fr = listen(3, time => ({ addressed: { quiet: say(time) } }));
    const brows = fr.map(f => f.w[FS.browUpL] ?? 0);
    expect(Math.max(...brows.slice(0, 30))).toBeGreaterThan(0.15);
    // After the first lift has gone, the next run (0.5 s later) lifts nothing.
    expect(Math.max(...brows.slice(110))).toBeLessThan(0.02);
  });

  it('at their pauses she nods now and then: some pauses, not all, never two backchannels too close, pitch only', () => {
    const say = speech(1.6, 0.7);
    const fr = listen(60, time => ({ addressed: { quiet: say(time) } }));
    const pauses = Math.floor(60 / 2.3);
    const nods = nodsOf(fr);
    expect(nods.length).toBeGreaterThan(pauses * 0.2);
    expect(nods.length).toBeLessThan(pauses * 0.95);
    // Each nod comes once a pause is long enough to be one, and soon after (it may overlap their next
    // words, as a listener's does), never in the middle of a run of speech.
    for (const n of nods) {
      const sincePause = (((n - 1.6) % 2.3) + 2.3) % 2.3;
      expect(sincePause).toBeGreaterThanOrEqual(LISTEN_PAUSE_S);
      expect(sincePause).toBeLessThan(LISTEN_PAUSE_S + 0.5);
    }
    // Never two backchannels closer than the rest (a double nod counts as one).
    const starts = nods.filter((n, i) => i === 0 || n - nods[i - 1]! > 0.5);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(BACKCHANNEL_REST_S);
    // A nod is the head dipping: no weight of the face moves with it at a neutral mood.
    for (const f of fr.filter(f => f.pitch < -0.3)) expect(f.w[FS.headTilt] ?? 0).toBe(0);
    // Some come with a long blink.
    expect(fr.some(f => f.blink > 1)).toBe(true);
  });

  it('no nod after a few words only, nor while she speaks, nor with her gestures off', () => {
    const short = speech(0.4, 0.8);
    expect(nodsOf(listen(30, time => ({ addressed: { quiet: short(time) } }))).length).toBe(0);
    const say = speech(1.6, 0.7);
    expect(nodsOf(listen(30, time => ({ addressed: { quiet: say(time) }, talking: true }))).length).toBe(0);
    const off = listen(120, time => ({ addressed: { quiet: say(time) }, gestures: false }));
    expect(nodsOf(off).length).toBe(0);
    // Nor the long blink that comes with some nods: her gestures off, nothing of hers is asked of the face.
    expect(off.some(f => f.blink > 0)).toBe(false);
  });

  it('the microphone marks a voice once a 256 ms frame, some late: continuous speech never reads as pauses', () => {
    // Speech with no pause at all, heard the way the streaming path hears it: a frame every 256 ms,
    // each up to 90 ms late (the quiet saws up to ~0.35 s).
    for (let seed = 1; seed <= 6; seed++) {
      const late = seeded(seed + 40);
      const marks: number[] = [];
      for (let at = 0; at < 30; at += 0.256) marks.push(at + 0.09 * late());
      const quietAt = (time: number) => { let last = -1; for (const m of marks) if (m <= time) last = m; return last < 0 ? 0 : time - last; };
      const fr = listen(30, time => ({ addressed: { quiet: quietAt(time) } }), seed);
      expect(nodsOf(fr).length).toBe(0);
      // Her brows lift once, at the start, not again with every late frame.
      expect(fr.filter(f => (f.w[FS.browUpL] ?? 0) > 0.15 && f.time > 2).length).toBe(0);
    }
  });

  it('with her gestures off, their words neither show on her face nor move her mood', () => {
    const fr = listen(3, () => ({ gestures: false, words: { text: 'Merci, c’est génial', at: 5 } }));
    expect(fr.some(f => f.nudge)).toBe(false);
    expect(fr.every(f => f.w.every(v => v === 0))).toBe(true);
  });

  it('glad, a nod comes with a small smile', () => {
    const say = speech(1.6, 0.7);
    const fr = listen(40, time => ({ addressed: { quiet: say(time) }, glad: 0.3 }));
    expect(Math.max(...fr.map(f => f.w[FS.smileL] ?? 0))).toBeGreaterThan(0.12);
  });

  it('while she attends, now and then a brief look away, a small share of the time', () => {
    const fr = listen(90, () => ({ addressed: { quiet: 0 } }));
    const away = fr.filter(f => f.away).length / fr.length;
    expect(away).toBeGreaterThan(0.03);
    expect(away).toBeLessThan(0.25);
    expect(listen(30, () => ({ addressed: { quiet: 0 }, gestures: false })).some(f => f.away)).toBe(false);
  });

  it('their words: glad ones bring a faint smile a third of a second later, and lift her mood; the same words once', () => {
    const words = { text: 'Merci, c’est génial', at: 1 };
    const fr = listen(3, () => ({ words }));
    const smile = fr.map(f => f.w[FS.smileL] ?? 0);
    // Not before 0.3 s, then a faint one.
    expect(Math.max(...smile.slice(0, 17))).toBe(0);
    expect(Math.max(...smile)).toBeGreaterThan(0.25);
    expect(Math.max(...smile)).toBeLessThan(0.5);
    expect(fr.filter(f => f.nudge).length).toBe(1);
    expect(fr.find(f => f.nudge)!.nudge![0]).toBeGreaterThan(0);
  });

  it('a question tilts her head and lifts a brow; sad words bring concern; never the mouth', () => {
    const q = listen(3, () => ({ words: { text: 'Tu peux m’aider ?', at: 2 } }));
    expect(Math.max(...q.map(f => Math.abs(f.w[FS.headTilt] ?? 0)))).toBeGreaterThan(0.2);
    const sad = listen(3, () => ({ words: { text: 'Je suis désolé, c’est triste', at: 3 } }));
    expect(Math.max(...sad.map(f => f.w[FS.browInnerUp] ?? 0))).toBeGreaterThan(0.3);
    for (const fr of [q, sad]) for (const f of fr) for (const m of MOUTH) expect(f.w[FS[m]] ?? 0).toBe(0);
  });

  it('her brows lift at some of their starts, not at every one, never twice the same height', () => {
    const lifts: number[] = [];
    for (let seed = 1; seed <= 24; seed++) {
      const fr = listen(1.5, () => ({ addressed: { quiet: 0 } }), mixed(seed));
      const most = Math.max(...fr.map(f => f.w[FS.browUpL] ?? 0));
      if (most > 0.05) lifts.push(most);
    }
    expect(lifts.length).toBeGreaterThanOrEqual(8);
    expect(lifts.length).toBeLessThanOrEqual(21);
    expect(Math.max(...lifts) - Math.min(...lifts)).toBeGreaterThan(0.04);
    expect(Math.max(...lifts)).toBeLessThanOrEqual(0.25);
  });

  it('no two nods alike: each one dips its own depth', () => {
    const depths: number[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const say = speech(1.6, 0.7);
      const fr = listen(40, time => ({ addressed: { quiet: say(time) } }), seed);
      // The first nod of each backchannel only, up to its peak (a second quick nod starts 0.3 s after
      // the first, and the two overlapping would vary the depth on their own).
      const nods = nodsOf(fr);
      for (const at of nods.filter((n, i) => i === 0 || n - nods[i - 1]! > 0.6)) {
        depths.push(Math.min(...fr.filter(f => f.time >= at && f.time < at + 0.12).map(f => f.pitch)));
      }
    }
    expect(depths.length).toBeGreaterThan(6);
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(0.08);
  });

  it('her gestures switched off mid-nod: the nod stops at once', () => {
    const say = speech(1.6, 0.7);
    const nodAt = nodsOf(listen(40, time => ({ addressed: { quiet: say(time) } })))[0]!;
    expect(nodAt).toBeDefined();
    const fr = listen(nodAt + 2, time => ({ addressed: { quiet: say(time) }, gestures: time < nodAt + DT }));
    expect(fr.some(f => f.time <= nodAt + DT && f.pitch < -0.25)).toBe(true);
    for (const f of fr.filter(f => f.time > nodAt + DT)) { expect(f.pitch).toBe(0); expect(f.w.every(v => v === 0)).toBe(true); }
  });

  it('a question is mirrored about one time in two (every time, it would be a machine’s reflex)', () => {
    let tilted = 0;
    for (let seed = 1; seed <= 24; seed++) if (listen(2.5, () => ({ words: { text: 'Tu peux m’aider ?', at: 2 } }), mixed(seed)).some(f => Math.abs(f.w[FS.headTilt] ?? 0) > 0.1)) tilted++;
    expect(tilted).toBeGreaterThanOrEqual(5);
    expect(tilted).toBeLessThanOrEqual(19);
  });

  it('glad words inside a « no » bring no smile and do not gladden her: « non merci, ça ne marche pas »', () => {
    for (const text of ['Non merci, ça ne marche pas', 'Thanks, but it does not work', 'I don’t think that’s great', 'No, gracias', 'Danke, aber das geht nicht', '谢谢，不用了']) {
      const fr = listen(3, () => ({ words: { text, at: 1 } }));
      expect(Math.max(...fr.map(f => f.w[FS.smileL] ?? 0))).toBe(0);
      expect(fr.some(f => f.nudge && f.nudge[0] > 0)).toBe(false);
    }
    // A word that only contains one (« pastèque », « nonchalant », « notable ») is not a no.
    for (const text of ['Merci pour la pastèque', 'Great, a notable result']) {
      expect(Math.max(...listen(3, () => ({ words: { text, at: 1 } })).map(f => f.w[FS.smileL] ?? 0))).toBeGreaterThan(0.25);
    }
  });

  it('thinking, her mirror keeps off her brows (her thought owns them); the rest of it shows', () => {
    const exclaim = (thinking: boolean) => listen(2, () => ({ thinking, words: { text: 'Incroyable !', at: 1 } }));
    expect(Math.max(...exclaim(false).map(f => f.w[FS.browUpL] ?? 0))).toBeGreaterThan(0.2);
    expect(exclaim(true).every(f => (f.w[FS.browUpL] ?? 0) === 0 && (f.w[FS.browUpR] ?? 0) === 0)).toBe(true);
    // A question while she thinks: her head still tilts, her brows do not move.
    const q = listen(3, () => ({ thinking: true, words: { text: 'Tu peux m’aider ?', at: 2 } }));
    expect(Math.max(...q.map(f => Math.abs(f.w[FS.headTilt] ?? 0)))).toBeGreaterThan(0.2);
    for (const f of q) for (const b of ['browUpL', 'browUpR', 'browInnerUp', 'browFrown'] as const) expect(f.w[FS[b]] ?? 0).toBe(0);
  });

  it('a long blink comes with about one backchannel in four, never with every one', () => {
    const say = speech(1.6, 0.7);
    const fr = listen(900, time => ({ addressed: { quiet: say(time) } }));
    const nods = nodsOf(fr);
    const backchannels = nods.filter((n, i) => i === 0 || n - nods[i - 1]! > 0.6).length;
    const long = fr.filter(f => f.blink > 1).length;
    expect(backchannels).toBeGreaterThan(40);
    expect(long / backchannels).toBeGreaterThan(0.1);
    expect(long / backchannels).toBeLessThan(0.45);
  });

  it('words that came while motion was reduced are already heard: motion back on, no late mirror', () => {
    const fr = listen(4, time => ({ motion: time > 1, reduced: time <= 1, words: { text: 'Merci, c’est génial', at: 3 } }));
    expect(fr.every(f => (f.w[FS.smileL] ?? 0) === 0 && !f.nudge)).toBe(true);
  });

  it('a warning word in their message (« jamais », « important ») brings no frown and no darker mood', () => {
    for (const text of ['Attention, c’est important', 'Parfait, je n’ai jamais vu ça', 'Super, merci. Attention au fichier de config.', 'Never mind, it works']) {
      const fr = listen(3, () => ({ words: { text, at: 1 } }));
      expect(Math.max(...fr.map(f => f.w[FS.browFrown] ?? 0)), text).toBe(0);
      expect(fr.some(f => f.nudge !== null), text).toBe(false);
    }
    // An animal's way of a warning (its ears back) is not mirrored either.
    const dog = listen(3, () => ({ species: 'dog', words: { text: 'Attention, c’est important', at: 1 } }));
    // Its plain variation may still move one ear or tilt its head: never both ears laid back.
    expect(dog.some(f => (f.w[FS.earL] ?? 0) > 0.35 && (f.w[FS.earR] ?? 0) > 0.35)).toBe(false);
  });

  it('an animal listens with its ears: forward as they start, at some pauses; it never nods', () => {
    const say = speech(1.6, 0.7);
    const fr = listen(40, time => ({ addressed: { quiet: say(time) }, species: 'dog' }));
    expect(Math.min(...fr.map(f => f.w[FS.earL] ?? 0))).toBeLessThan(-0.4);
    expect(nodsOf(fr).length).toBe(0);
  });

  it('under reduced motion nothing at all', () => {
    const say = speech(1.6, 0.7);
    const fr = listen(20, time => ({ motion: false, addressed: { quiet: say(time) }, words: { text: 'Super !', at: 1 } }));
    for (const f of fr) { expect(f.attend).toBe(false); expect(f.pitch).toBe(0); expect(f.w.every(v => v === 0)).toBe(true); }
  });
});

describe('faceListen in the face', () => {
  const still: FaceInput = { voice: 0, spectrum: null, lookGoal: { x: 0, y: 0 }, motion: true };
  const say = speech(1.6, 0.7);

  it('spoken to, her eyes and her head leave the pointer for the person; nobody speaking, they follow it', () => {
    const run = (addressed: boolean) => {
      const a = createFaceAnimator(seeded(3));
      let fr = a.step(DT, still);
      for (let f = 0; f < 60 * 3; f++) fr = a.step(DT, { ...still, gestures: false, lookGoal: { x: 1, y: 0.5 }, hearing: addressed, ...(addressed ? { addressed: { quiet: 0 } } : {}) });
      return { look: fr.look.x, yaw: fr.head.yaw };
    };
    const spoken = run(true), alone = run(false);
    expect(Math.abs(spoken.look)).toBeLessThan(0.25);
    expect(Math.abs(spoken.yaw)).toBeLessThan(0.02);
    expect(alone.look).toBeGreaterThan(0.5);
  });

  it('her brief looks away while she listens reach her eyes, then come back to the person', () => {
    const a = createFaceAnimator(seeded(6));
    let most = 0, back = 0;
    for (let f = 0; f < 60 * 30; f++) {
      const x = Math.abs(a.step(DT, { ...still, hearing: true, addressed: { quiet: 0 } }).look.x);
      most = Math.max(most, x);
      // On the person: within her small own movements of the eyes (her resting gaze is never quite still).
      if (f > 60 * 2 && x < 0.15) back++;
    }
    expect(most).toBeGreaterThan(0.2);
    // Most of the time on the person.
    expect(back / (60 * 28)).toBeGreaterThan(0.6);
  });

  it('the long blink of a backchannel reaches her lids: now and then a blink that opens slower', () => {
    // The listening's own random is fixed in a pinned face: its first long blink comes after two minutes of talk.
    const a = createFaceAnimator(seeded(4));
    const say = speech(1.6, 0.7);
    const lengths: number[] = [];
    let run = 0;
    for (let f = 0; f < 60 * 200; f++) {
      const r = a.step(DT, { ...still, hearing: true, addressed: { quiet: say(f * DT) } });
      if (r.blink > 0.05) run++; else { if (run) lengths.push(run * DT); run = 0; }
    }
    expect(lengths.length).toBeGreaterThan(5);
    // A plain blink is about 0.23 s on this measure; a long one opens 1.8 times slower.
    expect(lengths.some(l => l > 0.33)).toBe(true);
    expect(lengths.filter(l => l > 0.33).length).toBeLessThan(lengths.length / 2);
  });

  it('words that come under reduced motion are let go: motion back on, no late smile (the Studio steps her still)', () => {
    const a = createFaceAnimator(seeded(4));
    for (let f = 0; f < 60 * 2; f++) a.step(DT, still);
    let smile = 0;
    for (let f = 0; f < 60 * 6; f++) {
      const r = a.step(DT, { ...still, motion: f >= 60, words: { text: 'Merci, c’est génial', at: 3 } });
      smile = Math.max(smile, r.weights[FS.smileL] ?? 0);
    }
    expect(smile).toBeLessThan(0.1);
  });

  it('words that come while she wakes wait for her: once awake, she mirrors them', () => {
    const a = createFaceAnimator(seeded(4));
    a.wake(0);
    let smile = 0;
    for (let f = 0; f < 60 * 8; f++) {
      // Glad words a second and a half into her waking (it lasts 3.65 s).
      const r = a.step(DT, { ...still, words: f >= 90 ? { text: 'Merci, c’est génial', at: 9 } : null });
      if (f > 60 * 3.7) smile = Math.max(smile, r.weights[FS.smileL] ?? 0);
    }
    expect(smile).toBeGreaterThan(0.25);
  });

  it('watching through the guard’s camera, a voice speaking to her does not pull her eyes off what she watches', () => {
    const a = createFaceAnimator(seeded(6));
    let x = 0;
    for (let f = 0; f < 60 * 4; f++) x = a.step(DT, { ...still, lookGoal: { x: 0.6, y: 0 }, watching: true, hearing: true, addressed: { quiet: 0 } }).look.x;
    expect(x).toBeGreaterThan(0.3);
  });

  it('her gaze off, spoken to: no glance away of the listener (her eyes never go anywhere on their own)', () => {
    const a = createFaceAnimator(seeded(6));
    let most = 0;
    for (let f = 0; f < 60 * 30; f++) most = Math.max(most, Math.abs(a.step(DT, { ...still, gaze: false, hearing: true, addressed: { quiet: 0 } }).look.x));
    expect(most).toBeLessThan(0.15);
  });

  it('while she wakes she does not listen yet: her eyes stay where the pointer is', () => {
    const a = createFaceAnimator(seeded(7));
    a.wake(0);
    // The pointer on her right, someone speaking to her: listening, her eyes would go to the person.
    let late = 0;
    for (let f = 0; f < 60 * 3; f++) {
      const r = a.step(DT, { ...still, gestures: false, lookGoal: { x: 0.9, y: 0 }, hearing: true, addressed: { quiet: 0 } });
      if (f >= 60 * 2.5) late = r.look.x;
    }
    expect(late).toBeGreaterThan(0.3);
  });

  it('spoken to, the music gives way: no nod on its beats while someone speaks to her', () => {
    const a = createFaceAnimator(seeded(8));
    // A beat every half second (120 bpm), the window that plays on her right.
    const music = (f: number) => ({ onset: f % 30 === 0, energy: 0.5, bpm: 120, at: { x: 0.6, y: 0.1 } });
    const range = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    // The music alone, long enough for her to listen and nod on it.
    const alone: number[] = [];
    for (let f = 0; f < 60 * 20; f++) { const p = a.step(DT, { ...still, music: music(f) }).head.pitch; if (f > 60 * 10) alone.push(p); }
    // Then someone speaks to her over it, without a pause (so no nod of a listener either).
    const spoken: number[] = [];
    for (let f = 0; f < 60 * 10; f++) { const p = a.step(DT, { ...still, music: music(f), hearing: true, addressed: { quiet: 0 } }).head.pitch; if (f > 60 * 3) spoken.push(p); }
    expect(range(alone)).toBeGreaterThan(0.03);
    expect(range(spoken)).toBeLessThan(range(alone) * 0.4);
  });

  it('her nods at their pauses reach her head, and none of her own gestures plays meanwhile', () => {
    const moves: MoveId[] = [];
    const a = createFaceAnimator(seeded(4), { onMove: id => moves.push(id) });
    let lowest = 0;
    for (let f = 0; f < 60 * 40; f++) {
      const r = a.step(DT, { ...still, hearing: true, addressed: { quiet: say(f * DT) } });
      if (f > 60 * 5) lowest = Math.min(lowest, r.head.pitch);
    }
    expect(lowest).toBeLessThan(-0.05);
    expect(moves).toEqual([]);
    // Nobody speaking to her: her own gestures come as before.
    const b = createFaceAnimator(seeded(4), { onMove: id => moves.push(id) });
    for (let f = 0; f < 60 * 40; f++) b.step(DT, still);
    expect(moves.length).toBeGreaterThan(2);
  });

  it('their glad words bring a faint smile to her face, and lift her mood', () => {
    const a = createFaceAnimator(seeded(5));
    for (let f = 0; f < 60; f++) a.step(DT, { ...still, gestures: true });
    const before = a.mood().valence;
    let smile = 0;
    for (let f = 0; f < 60 * 2; f++) smile = Math.max(smile, a.step(DT, { ...still, words: { text: 'Merci, c’est parfait', at: 7 } }).weights[FS.smileL] ?? 0);
    expect(smile).toBeGreaterThan(0.25);
    for (let f = 0; f < 60 * 5; f++) a.step(DT, still);
    expect(a.mood().valence).toBeGreaterThan(before + 0.03);
  });
});
