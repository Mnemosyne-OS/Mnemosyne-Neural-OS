// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoChime — the sound an alarm makes, synthesised rather than shipped.
 *
 * Short figures through a gain envelope. No asset: a WAV in the bundle would
 * have to be packaged, unpacked from the asar and found at runtime on three
 * platforms, for a sound the browser can just make.
 *
 * 🚨 IT CAN ALWAYS FAIL, AND THAT IS NOT AN ERROR. Autoplay policy keeps an
 * AudioContext suspended until the page has seen a gesture, a machine can have
 * no output device, and a test environment has no Web Audio at all. So every
 * entry point returns a boolean the caller may ignore, and NOTHING here throws:
 * the visual alert is the alert, and the chime is the part that is allowed to be
 * missing. An alarm that crashed the canvas because the speakers were muted
 * would be worse than a silent one.
 *
 * 🚨 THE PLAN IS PURE, THE PLAYBACK IS NOT. {@link ringPlan} turns a choice of
 * sound, a volume and a length into a list of notes with no clock and no audio
 * hardware involved — which is the only part a test can hold, since jsdom has
 * no Web Audio at all. Everything below it just hands that list to oscillators.
 *
 * 🚨 A RING CAN NOW OUTLIVE THE MOMENT IT ANSWERS. At half a second nobody
 * needed to stop a chime; at twenty they do — a sound that keeps going after
 * you have snoozed the thing is the hostage situation doc 96 refuses. Hence
 * {@link stopRing}, and hence every scheduled node being kept until it ends.
 */
import {
  RING_SECONDS_MAX, RING_SECONDS_MIN, isRingId, DEFAULT_VOLUME,
  type RingId, type RingTone,
} from './todoShared';
import { isQuietNow } from '../../../lib/notificationPrefs';

/**
 * How a sound was asked for.
 *
 * `gesture`: the person pressed something to HEAR this sound (a preview in
 * Settings, the editor's play button). It plays even while the app keeps quiet
 * (doc 154 lot 4): a preview that stays silent during a meeting reads as a
 * broken sound. Every other sound — a reminder ringing, an agent's arrival, a
 * cheer — is the app speaking on its own, and is silenced.
 */
export interface PlayOpts {
  gesture?: boolean;
}

/** Whether a sound asked this way must stay silent right now. */
function silenced(opts?: PlayOpts): boolean {
  if (opts?.gesture === true || !isQuietNow()) return false;
  console.info('[TodoChime] sound skipped: do not disturb');
  return true;
}

type Ctx = AudioContext & { resume?: () => Promise<void> };

let ctx: Ctx | null = null;
/** Everything currently scheduled, so it can be cut short. */
let live: Array<{ osc: OscillatorNode; gain: GainNode }> = [];

function context(): Ctx | null {
  if (ctx) return ctx;
  try {
    const Ctor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor() as Ctx;
    return ctx;
  } catch (err) {
    console.warn('[TodoChime] no audio context:', err);
    return null;
  }
}

// ── The patterns ─────────────────────────────────────────────────────────────

/** One note of a figure: when it starts inside the figure, and what it is. */
interface PatternNote {
  /** Seconds from the start of the figure. */
  at: number;
  freq: number;
  dur: number;
  type: OscillatorType;
  /**
   * How loud this note is relative to the figure, 0…1.
   *
   * ⚖️ Not decoration: a square wave carries far more energy than a sine at the
   * same amplitude, so the harsh rings are written quieter on purpose. Without
   * this, picking "klaxon" at the same volume would be a jump in loudness the
   * slider never promised.
   */
  gain: number;
}

interface Pattern {
  /** Seconds before the figure starts again. */
  period: number;
  notes: PatternNote[];
}

/**
 * The five sounds.
 *
 * They exist to be told apart across a room, not to be pretty: a bell you
 * recognise, a soft one, a short insistent one, a melodic one, and one nobody
 * sleeps through.
 */
const PATTERNS: Record<RingId, Pattern> = {
  // The original two-tone descent, kept so an existing reminder still sounds
  // like itself — only louder and repeated to fill the ring.
  chime: {
    period: 0.9,
    notes: [
      { at: 0, freq: 880, dur: 0.18, type: 'sine', gain: 1 },
      { at: 0.16, freq: 660, dur: 0.30, type: 'sine', gain: 1 },
    ],
  },
  // A struck bell: a fundamental with its fifth ringing on above it.
  bell: {
    period: 1.6,
    notes: [
      { at: 0, freq: 587.33, dur: 1.10, type: 'triangle', gain: 0.9 },
      { at: 0, freq: 880, dur: 0.70, type: 'sine', gain: 0.5 },
      { at: 0.5, freq: 1174.66, dur: 0.60, type: 'sine', gain: 0.28 },
    ],
  },
  // Three short high ones. The "look at me" of the set without being unpleasant.
  blip: {
    period: 0.85,
    notes: [
      { at: 0, freq: 1046.5, dur: 0.09, type: 'square', gain: 0.45 },
      { at: 0.13, freq: 1046.5, dur: 0.09, type: 'square', gain: 0.45 },
      { at: 0.26, freq: 1318.5, dur: 0.12, type: 'square', gain: 0.45 },
    ],
  },
  // A rising figure — the friendly one, for reminders that are not urgent.
  arpeggio: {
    period: 1.3,
    notes: [
      { at: 0, freq: 523.25, dur: 0.20, type: 'triangle', gain: 0.85 },
      { at: 0.13, freq: 659.25, dur: 0.20, type: 'triangle', gain: 0.85 },
      { at: 0.26, freq: 783.99, dur: 0.22, type: 'triangle', gain: 0.85 },
      { at: 0.39, freq: 1046.5, dur: 0.40, type: 'triangle', gain: 0.9 },
    ],
  },
  // Two-tone alternation on a saw: this is the one you set when missing it is
  // not an option.
  klaxon: {
    period: 1.1,
    notes: [
      { at: 0, freq: 740, dur: 0.34, type: 'sawtooth', gain: 0.38 },
      { at: 0.36, freq: 554, dur: 0.34, type: 'sawtooth', gain: 0.38 },
    ],
  },
};

/** Full-scale headroom. The loudest a note may be asked for, so a slider at
 *  100% is loud and still not clipping the master bus. */
const PEAK_CEILING = 0.85;
/** What 0…1 on the slider spans. Never starts at 0: a ring at the bottom of the
 *  scale is a ring you can hear in a quiet room, and `sound: false` is how a
 *  reminder is actually silenced. */
const PEAK_FLOOR = 0.06;

/** A scheduled note, in seconds from the start of the ring. */
export interface PlannedNote {
  at: number;
  freq: number;
  dur: number;
  type: OscillatorType;
  peak: number;
}

/**
 * How many notes one ring may schedule.
 *
 * 🚨 A guard, not a tuning knob: the longest offered ring (20s) of the densest
 * figure is about 70 notes, so this is only ever reached by a hand-edited file
 * asking for something absurd. Reaching it truncates the SOUND, never the app.
 */
const MAX_NOTES = 400;

/**
 * Turns a choice of sound into the notes that make it, repeating the figure
 * until the asked-for length is filled.
 *
 * @param urgency 0…1 — how many unanswered repeats have gone by. It lifts the
 * volume a little, so the fifth ring is not the first. It can never take it
 * past the ceiling, and it can never take a ring the person turned DOWN back up
 * past what they chose plus a quarter.
 */
export function ringPlan(tone: RingTone, urgency = 0): PlannedNote[] {
  const pattern = PATTERNS[isRingId(tone.ring) ? tone.ring : 'chime'];
  const vol = Number.isFinite(tone.volume) ? Math.max(0, Math.min(1, tone.volume)) : 0.7;
  const seconds = Number.isFinite(tone.ringSeconds)
    ? Math.max(RING_SECONDS_MIN, Math.min(RING_SECONDS_MAX, tone.ringSeconds))
    : 4;
  const u = Math.max(0, Math.min(1, urgency));
  const level = Math.min(1, vol * (1 + 0.25 * u));
  // 🪤 Clamped, not merely computed: 0.06 + 0.79 × 1 lands on 0.8500000000000001
  // in binary floating point, so the ceiling would be a number the code passes
  // by a hair and the comment lies about.
  const peak = Math.min(PEAK_CEILING, PEAK_FLOOR + (PEAK_CEILING - PEAK_FLOOR) * level);

  const out: PlannedNote[] = [];
  for (let start = 0; start < seconds && out.length < MAX_NOTES; start += pattern.period) {
    for (const n of pattern.notes) {
      const at = start + n.at;
      // A figure is never cut mid-note: the last one to START inside the window
      // is allowed to finish, which is what makes a 1s ring sound like a ring
      // rather than like something that broke.
      if (at >= seconds) continue;
      if (out.length >= MAX_NOTES) break;
      out.push({ at, freq: n.freq, dur: n.dur, type: n.type, peak: peak * n.gain });
    }
  }
  return out;
}

/** How long a plan actually sounds for, including the tail of its last note. */
export function planSeconds(plan: PlannedNote[]): number {
  return plan.reduce((max, n) => Math.max(max, n.at + n.dur), 0);
}

// ── Playing it ───────────────────────────────────────────────────────────────

function schedule(c: Ctx, n: PlannedNote, t0: number): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = n.type;
  osc.frequency.setValueAtTime(n.freq, t0 + n.at);
  // A square-edged tone clicks; the ramp is what makes it read as a bell.
  gain.gain.setValueAtTime(0.0001, t0 + n.at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, n.peak), t0 + n.at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.dur);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(t0 + n.at);
  osc.stop(t0 + n.at + n.dur + 0.05);
  const entry = { osc, gain };
  live.push(entry);
  // Let go of a note that has finished on its own — `live` is what stopRing
  // walks, and a ring left to run to its end must not leave it growing.
  osc.onended = () => { live = live.filter(e => e !== entry); };
}

/**
 * Rings once, with the sound the person chose.
 *
 * @param opts `gesture` when the person pressed something to hear it.
 * @returns true when the sound was actually scheduled; false when it could not,
 *   or when the app keeps quiet (doc 154 lot 4).
 */
export function playRing(tone: RingTone, urgency = 0, opts?: PlayOpts): boolean {
  if (silenced(opts)) return false;
  const c = context();
  if (!c) return false;
  try {
    // Suspended contexts resume once the page has had any user gesture. Fire and
    // forget — a rejected resume just means this ring is silent.
    void c.resume?.().catch(() => { /* stays suspended; visual alert still runs */ });
    const t0 = c.currentTime + 0.01;
    for (const n of ringPlan(tone, urgency)) schedule(c, n, t0);
    return true;
  } catch (err) {
    console.warn('[TodoChime] ring failed:', err);
    return false;
  }
}

/**
 * Cuts the current ring short.
 *
 * Called when the ring has been answered. Fades over 50ms rather than stopping
 * dead, because an oscillator killed mid-cycle is a click — which sounds like a
 * bug at the exact moment the person did the right thing.
 */
export function stopRing(): void {
  const c = ctx;
  const nodes = live;
  live = [];
  if (!c) return;
  const now = c.currentTime;
  for (const { osc, gain } of nodes) {
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      osc.stop(now + 0.06);
    } catch {
      // Already stopped, or the node outlived its context. Nothing to undo:
      // this is the path that makes a ring stop, not one that can fail loudly.
    }
  }
}

/** True while a ring is still sounding — what the editor's play/stop button
 *  reads so it never offers to stop silence. */
export function isRinging(): boolean {
  return live.length > 0;
}

/** A short rising figure — what a completed task sounds like. */
export function playCheerChime(opts?: PlayOpts): boolean {
  if (silenced(opts)) return false;
  const c = context();
  if (!c) return false;
  try {
    void c.resume?.().catch(() => { /* stays suspended; the confetti still runs */ });
    const t0 = c.currentTime + 0.01;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      schedule(c, { at: i * 0.075, freq: f, dur: 0.22, type: 'sine', peak: 0.22 }, t0);
    });
    return true;
  } catch (err) {
    console.warn('[TodoChime] cheer chime failed:', err);
    return false;
  }
}

/**
 * The stage-clear fanfare — what an EMPTIED list sounds like (doc 96 §15).
 *
 * The cheer's four rising notes, then the chord held: the same figure any
 * cabinet plays when the level ends, short enough not to outstay the banner.
 */
export function playStageChime(opts?: PlayOpts): boolean {
  if (silenced(opts)) return false;
  const c = context();
  if (!c) return false;
  try {
    void c.resume?.().catch(() => { /* stays suspended; the fireworks still run */ });
    const t0 = c.currentTime + 0.01;
    // The run up…
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      schedule(c, { at: i * 0.09, freq: f, dur: 0.2, type: 'square', peak: 0.12 }, t0);
    });
    // …and the chord that says "done", held.
    [1046.5, 1318.5, 1568.0].forEach((f) => {
      schedule(c, { at: 0.42, freq: f, dur: 0.9, type: 'triangle', peak: 0.16 }, t0);
    });
    return true;
  } catch (err) {
    console.warn('[TodoChime] stage chime failed:', err);
    return false;
  }
}

/**
 * How long an arrival sounds for.
 *
 * ⚖️ Short on purpose, and NOT the human's to lengthen. An arrival answers
 * "something landed while you were elsewhere", not "stop what you are doing":
 * a reminder is allowed to insist for twenty seconds because a person asked it
 * to, an agent's filing was never asked for at all. One figure of whichever
 * pattern was chosen, and done.
 */
export const ARRIVAL_SECONDS = 0.6;

/**
 * The sound an AGENT filing tasks makes (doc 96, arrival card).
 *
 * 🚨 It plays from the SAME five patterns the reminders use, through the same
 * {@link ringPlan}. An arrival chime with its own private notes would be a
 * second sound palette to maintain, a second thing to translate, and a second
 * preview to write — for a figure that is a reminder's figure, briefly.
 *
 * It falls under the same rule as every sound in this module: it may fail, and
 * that is not an error. The card is the alert.
 */
export function playArrival(ring: RingId, opts?: PlayOpts): boolean {
  return playRing({ ring, volume: DEFAULT_VOLUME, ringSeconds: ARRIVAL_SECONDS }, 0, opts);
}

/** Shortest gap between two ticks: a fast wheel spin stays a rattle, never a buzz. */
export const TICK_GAP_MS = 28;
let lastTickAt = 0;

/**
 * The detent of a wheel — one very short, quiet click per notch, a hair higher
 * going up than going down, so a turn is felt as much as seen. Always a
 * gesture: the person is turning the wheel, so it plays in quiet mode too.
 *
 * Kept out of `live` on purpose: {@link stopRing} silences an alarm, and a
 * 30 ms click is over before anyone could want it cut.
 */
export function playTick(dir: number, now = Date.now()): boolean {
  if (now - lastTickAt < TICK_GAP_MS) return false;
  lastTickAt = now;
  const c = context();
  if (!c) return false;
  try {
    void c.resume?.().catch(() => { /* stays suspended; the number still moves */ });
    const t0 = c.currentTime + 0.005;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(dir > 0 ? 1900 : 1600, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.07, t0 + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.03);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + 0.035);
    return true;
  } catch (err) {
    console.warn('[TodoChime] tick failed:', err);
    return false;
  }
}

/** Test seam — drops the cached context between cases. */
export function resetChime(): void {
  live = [];
  lastTickAt = 0;
  try { void ctx?.close?.(); } catch { /* already closed */ }
  ctx = null;
}
