/**
 * faceEyes — how a face's eyes MOVE, and the lids with them (doc 180 §45).
 *
 * Real eyes never glide on their own. They jump (saccades), then hold still
 * (fixations); only a thing that moves outside can be followed smoothly
 * (pursuit), and only while it is slow. That is what makes a gaze read as
 * alive, where an eased glide reads as a camera. This module is the eyes'
 * muscles; the animator decides where they want to go.
 *
 *  - A SACCADE takes its time from its size, the « main sequence »: about
 *    21 ms plus 2.2 ms per degree (Carpenter 1988). It is quick to start and
 *    slower to land, the more so the larger it is (Collewijn et al. 1988). A
 *    large one falls a little short and a small corrective saccade follows.
 *  - A REACTION: a thing that moves outside (the pointer) is seen after a
 *    moment, the saccade's latency; her own targets (a thought, a glance, the
 *    person she speaks to) go at once.
 *  - PURSUIT: a slowly moving pointer is followed smoothly, a little behind,
 *    with a catch-up saccade when it gets ahead; a fast one only by saccades.
 *  - Never two saccades closer than REFRACTORY_S.
 *  - Her mood shows in them: lively, they are a little quicker; drowsy, slower
 *    (peak velocity falls with sleepiness).
 *
 * The lids, here too because they move with the eyes:
 *  - a blink shuts fast and opens about twice as slowly, the lid easing up to
 *    rest at the end (Evinger et al. 1991; an asymmetric blink built that way
 *    reads as more natural, Trutoiu et al. 2011);
 *  - the upper lids follow the eyes down, by about nine tenths of their turn
 *    (Wouters et al. 2001): looking down, they lower; looking up, they stay;
 *  - drowsy, they are heavier and a blink opens slower.
 *
 * Pure apart from `random`, which the animator hands it (its own, so the older
 * draws keep theirs).
 *
 * @module avatar/faceEyes
 */
import { pick, type Random } from './faceGesture';
import { settle } from './motion';

/**
 * About how many degrees a full look turns the eye: an iris travels 12 px of the
 * aligned photo sideways (5 px up and down) on an eye 80 px wide, a real eye 30 mm
 * wide turning on a 12 mm radius. Up and down counts more than its few pixels: the
 * drawing keeps it short, the eye still turns. An estimate, not a measure.
 */
export const DEG_X = 22, DEG_Y = 14;
/** The main sequence: a saccade's duration, in seconds, from its size in degrees. */
const SACCADE_BASE_S = 0.021, SACCADE_PER_DEG_S = 0.0022;
/** Under this distance from where the eyes are asked to look (look units), they hold: no saccade for less. */
export const SACCADE_MIN = 0.03;
/** While following a pointer smoothly, it must get this far ahead before a catch-up saccade. */
const CATCH_UP = 0.08;
/** Seconds after a saccade before another may start. */
export const REFRACTORY_S = 0.1;
/**
 * How long before the eyes go to a thing that moved outside (the pointer). A new target in the lab
 * takes 212 ms on average (Goossens & Van Opstal 1997); the pointer is a thing she already follows,
 * so quicker here, tuned by eye. Her own targets go at once.
 */
export const REACT_S: readonly [number, number] = [0.1, 0.17];
const SELF_S: readonly [number, number] = [0, 0.04];
/** Over this many degrees a saccade falls short, by this share of its size; a corrective one follows. */
const UNDERSHOOT_OVER_DEG = 8, UNDERSHOOT: readonly [number, number] = [0.02, 0.06];
/**
 * Pursuit: followed only between these speeds (look units a second; the top is tuned by eye, a quick
 * pointer is caught by saccades), starting over this long. Its gain stays close to 1 (Meyer et al. 1985):
 * PURSUIT_GAIN when slow, less PURSUIT_GAIN_DROP at the top.
 */
export const PURSUIT_MIN = 0.04, PURSUIT_MAX = 1.4;
const PURSUIT_GAIN = 0.98, PURSUIT_GAIN_DROP = 0.06, PURSUIT_ONSET_S = 0.1, PURSUIT_STOP_S = 0.05;
/** The pointer's speed is read over this window, so a jump never reads as a slow drift as it fades. */
const SPEED_WINDOW_S = 0.1;

/** A saccade's size in degrees, from its size in look units. */
export const saccadeDegrees = (dx: number, dy: number): number => Math.hypot(dx * DEG_X, dy * DEG_Y);
/** A saccade's duration, in seconds, for its size in look units: the main sequence. */
export const saccadeSeconds = (dx: number, dy: number): number => SACCADE_BASE_S + SACCADE_PER_DEG_S * saccadeDegrees(dx, dy);

/**
 * How far along a saccade is, 0..1, at `u` (0..1) of its time. Minimum jerk on a
 * warped clock: a small saccade is nearly symmetric, a large one peaks early and
 * lands softly (it spends 0.45 of its time accelerating under 10°, 0.2 past 50°:
 * Collewijn et al. 1988).
 */
export function saccadeProgress(u: number, degrees = 10): number {
  const warp = Math.max(0.55, Math.min(1, 1 - 0.011 * (degrees - 10)));
  const x = Math.max(0, Math.min(1, u)) ** warp;
  return x * x * x * (10 - 15 * x + 6 * x * x);
}

/** What the eyes read each frame. */
export interface EyesInput {
  /** False under reduced motion: the eyes are exactly where they are asked, no jumps of their own. */
  motion: boolean;
  /** Where they are asked to look, -1..1 each (x right, y up), eye-in-head. */
  target: { x: number; y: number };
  /** The target is a thing outside that moves (the pointer): seen after a moment, followed smoothly when slow. */
  reactive: boolean;
  /**
   * Where that outside thing is, when the target is it plus her own offsets (her small saccades, a
   * gesture's look): only ITS moves are pursued and reacted to, the offsets are places the eyes jump
   * to. Absent: the whole target is the outside thing.
   */
  track?: { x: number; y: number } | null;
  /** How lively (faceMood arousal, 0..1; 0.45 at rest) and how drowsy (0..1): quicker, or slower, saccades. */
  arousal?: number;
  drowsy?: number;
}

/** Where the eyes are this frame. */
export interface EyesFrame {
  x: number;
  y: number;
  /** A saccade began this frame: its size in look units (0 when none). A large one may bring a blink. */
  onset: number;
}

/** A face's eyes: where they are, moved the way eyes move. */
export interface Eyes {
  /** Advance by dt seconds. The frame returned is the same object every call: read it before the next step. */
  step(dt: number, input: EyesInput): EyesFrame;
}

/**
 * A face's eyes: one per face, never shared (they carry their saccade in flight). `random` is the
 * module's own (the animator hands it a seeded one when its own is pinned), so the animator's older
 * draws keep theirs.
 */
export function createEyes(random: Random): Eyes {
  let t = 0;
  const pos = { x: 0, y: 0 }, vel = { x: 0, y: 0 };
  let flight: { fx: number; fy: number; tx: number; ty: number; t0: number; dur: number; deg: number } | null = null;
  // When the last saccade landed; since when the target has been off, and the latency drawn for it.
  // Whether the saccade being readied is a reaction to the outside thing (it waits longer) or her own.
  let landed = -10, offSince = -1, latency = 0, readyingReaction = false;
  // The outside thing over the last SPEED_WINDOW_S, to read its speed; where it was when the eyes last
  // landed (it moved since: they react to it; it did not: the jump is their own).
  let trail: Array<{ t: number; x: number; y: number }> = [];
  const seenAt = { x: 0, y: 0 };
  const out: EyesFrame = { x: 0, y: 0, onset: 0 };

  return {
    step(dt, input) {
      t += dt;
      out.onset = 0;
      const goal = input.target;
      if (!input.motion) {
        pos.x = goal.x; pos.y = goal.y; vel.x = 0; vel.y = 0;
        flight = null; offSince = -1; trail = [];
        const held = input.track ?? goal;
        seenAt.x = held.x; seenAt.y = held.y;
        out.x = pos.x; out.y = pos.y;
        return out;
      }
      // The outside thing: the pointer alone when the animator says so, else the whole target.
      const thing = input.track ?? goal;
      trail.push({ t, x: thing.x, y: thing.y });
      while (trail.length > 2 && (trail[0]?.t ?? t) < t - SPEED_WINDOW_S) trail.shift();
      const first = trail[0]!;
      const span = t - first.t;
      const speedX = span > 0 ? (thing.x - first.x) / span : 0, speedY = span > 0 ? (thing.y - first.y) / span : 0;
      const speed = Math.hypot(speedX, speedY);

      if (flight) {
        const u = (t - flight.t0) / flight.dur;
        const s = saccadeProgress(u, flight.deg);
        pos.x = flight.fx + (flight.tx - flight.fx) * s;
        pos.y = flight.fy + (flight.ty - flight.fy) * s;
        if (u >= 1) { flight = null; landed = t; seenAt.x = thing.x; seenAt.y = thing.y; }
      } else {
        // Pursuit: only a thing outside that moves, and only while it is slow.
        const pursue = input.reactive && speed > PURSUIT_MIN && speed < PURSUIT_MAX;
        const gain = PURSUIT_GAIN - PURSUIT_GAIN_DROP * (speed / PURSUIT_MAX);
        vel.x = settle(vel.x, pursue ? speedX * gain : 0, dt, pursue ? PURSUIT_ONSET_S : PURSUIT_STOP_S);
        vel.y = settle(vel.y, pursue ? speedY * gain : 0, dt, pursue ? PURSUIT_ONSET_S : PURSUIT_STOP_S);
        pos.x += vel.x * dt;
        pos.y += vel.y * dt;
        const dx = goal.x - pos.x, dy = goal.y - pos.y;
        const off = Math.hypot(dx, dy);
        if (off > (pursue ? CATCH_UP : SACCADE_MIN)) {
          // A moment to react when the outside thing moved since they last landed; at once when the
          // jump is their own (a small saccade, a gesture's look, on a pointer at rest).
          const moved = Math.hypot(thing.x - seenAt.x, thing.y - seenAt.y) > SACCADE_MIN;
          // The outside thing moving while one of her own saccades is being readied starts it over, as a
          // reaction: a new thing out there is seen after a moment, never caught by a jump already planned.
          const reacting = input.reactive && moved;
          if (offSince < 0 || (reacting && !readyingReaction)) { offSince = t; readyingReaction = reacting; latency = pick(random, ...(reacting ? REACT_S : SELF_S)); }
          if (t - offSince >= latency && t - landed >= REFRACTORY_S) {
            const deg = saccadeDegrees(dx, dy);
            const gain = deg > UNDERSHOOT_OVER_DEG ? 1 - pick(random, ...UNDERSHOOT) : 1;
            const lively = (input.arousal ?? 0.45) - 0.45, drowsy = input.drowsy ?? 0;
            const pace = Math.max(0.75, Math.min(1.5, 1 - 0.3 * Math.max(0, lively) + 0.4 * drowsy));
            const dur = saccadeSeconds(dx, dy) * pace;
            // A catch-up saccade during pursuit aims where the thing will be when it lands, and the
            // pursuit goes on through it: thrown away, it ramped up again behind and fired another one.
            const lead = pursue ? dur : 0;
            flight = { fx: pos.x, fy: pos.y, tx: pos.x + dx * gain + speedX * lead, ty: pos.y + dy * gain + speedY * lead, t0: t, dur, deg };
            if (!pursue) { vel.x = 0; vel.y = 0; }
            offSince = -1; readyingReaction = false;
            out.onset = off;
          }
        } else { offSince = -1; readyingReaction = false; }
      }
      // Not clamped here: the animator adds the head's share back and clamps the sum.
      out.x = pos.x;
      out.y = pos.y;
      return out;
    },
  };
}

/** A blink: shut in BLINK_CLOSE_S, held BLINK_SHUT_S, open again over BLINK_OPEN_S, about twice as slow as it shut. */
export const BLINK_CLOSE_S = 0.08, BLINK_SHUT_S = 0.03, BLINK_OPEN_S = 0.16;

/** A blink's whole length, its opening `slow` times slower than usual. */
export const blinkLength = (slow = 1): number => BLINK_CLOSE_S + (BLINK_SHUT_S + BLINK_OPEN_S) * slow;

/**
 * How far the lids are closed `s` seconds into a blink, 0..1: down fast, a moment
 * shut, then up, quick at first and easing into rest; `depth` how far it closes
 * (1 shut), `slow` how much slower it opens (drowsy, a long blink). 0 before it,
 * after it, and on its first instant.
 */
export function eyeBlink(s: number, depth = 1, slow = 1): number {
  if (s <= 0) return 0;
  if (s < BLINK_CLOSE_S) { const x = s / BLINK_CLOSE_S; return depth * x * x * (3 - 2 * x); }
  const open = s - BLINK_CLOSE_S - BLINK_SHUT_S * slow;
  if (open < 0) return depth;
  const u = open / (BLINK_OPEN_S * slow);
  return u >= 1 ? 0 : depth * (1 - u) * (1 - u);
}

/**
 * Looking down, the upper lids come down with the eyes, by this share of the iris's own travel
 * (Wouters et al. 2001: about nine tenths); nothing in the first twentieth of the look, so the small
 * saccades around the middle leave them alone; never more than LID_FOLLOW_MAX of a blink.
 */
export const LID_TRACK = 0.9, LID_FOLLOW_FREE = 0.05, LID_FOLLOW_MAX = 0.5;
/** Sleepy, the lids sit this much lower (as a blink). */
export const LID_DROWSY = 0.12;
/**
 * How far an upper lid travels, at the eye's middle, from open to shut, in units of the eye's half
 * height: from the top of its arc down to 95 % of the lower one (the scene's lids, brainScene).
 */
const LID_TRAVEL = 1.95;

/**
 * How far the upper lids follow the eyes down (0..1, as a blink), on THIS face: the iris travels
 * `rig.look[1]` at a full look down, the lid `LID_TRAVEL` half heights shut, so the share depends on
 * each face's eye (a person's, a kitten's, a robot's), never one number for all.
 */
export function lidFromLook(lookY: number, rig: { look: readonly [number, number]; eyes: ReadonlyArray<{ half: number }> }): number {
  const down = Math.min(1, Math.max(0, -lookY - LID_FOLLOW_FREE) / (1 - LID_FOLLOW_FREE));
  const half = rig.eyes[0]?.half ?? 0;
  if (down === 0 || half <= 0) return 0;
  return Math.min(LID_FOLLOW_MAX, (LID_TRACK * down * rig.look[1]) / (LID_TRAVEL * half));
}

/**
 * How much longer than her usual gap until the next blink. People blink more in
 * conversation (about 26 a minute against 17 at rest, Bentivoglio et al. 1997);
 * speaking, her phrase ends already bring that (faceMicro), so the gap itself
 * stays. Listening, a little shorter; thinking hard, longer (attention holds a
 * blink back: 4.5 a minute reading); lively a little shorter, sleepy shorter.
 * Exactly 1 at rest and while she speaks, so the rate tuned by eye (60 % fewer
 * than a first take) holds.
 */
export function blinkGapScale(s: { talking?: boolean; hearing?: boolean; thinking?: number; arousal?: number; drowsy?: number }): number {
  let k = s.hearing && !s.talking ? 0.9 : 1;
  k *= 1 + 0.5 * Math.max(0, Math.min(1, s.thinking ?? 0));
  k *= 1 - 0.2 * Math.max(0, (s.arousal ?? 0.45) - 0.45);
  k *= 1 - 0.3 * Math.max(0, Math.min(1, s.drowsy ?? 0));
  return Math.max(0.5, Math.min(1.6, k));
}
