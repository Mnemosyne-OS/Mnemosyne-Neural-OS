/**
 * faceReflex — what her face does without her (doc 180 §47): reflexes, and the
 * body's own small needs. None of it is an expression she chooses.
 *
 *  - ORIENTING: a new thing appears (a window opens on the board): a moment
 *    later her eyes go to it, her brows flash, and she comes back (the orienting
 *    reflex). Each new one soon after the last draws her less (habituation),
 *    until she lets them pass.
 *  - AFTER SPEAKING: once she stops she swallows now and then, or moistens her
 *    lips; at rest a swallow comes every minute or two (about one a minute
 *    awake, with a wide spread between people: a 2021 meta-analysis).
 *  - A SIGH now and then at rest (about ten an hour in relaxed adults), and
 *    now and then a breath of relief a few seconds after a start.
 *  - HER RESTING FACE drifts: at rest, the brows and the lips are never quite
 *    still, a slow wander far under any expression, leaning the way her mood
 *    leans (the corners of her mouth are her mood's own, faceMood).
 *  - HER POSTURE shifts: every minute or two her head settles at a slightly
 *    different rest.
 *  - EYE CONTACT has a rhythm: facing the person with nothing else to do, she
 *    holds their gaze a few seconds (people prefer about 3.3 s: Binetti et al.
 *    2016), looks away briefly, and comes back.
 *
 * A face without a throat cannot show a swallow's larynx: here it is the lips
 * pressing, the chin rising and the head dipping a hair, which is what shows.
 * Draws from its own random (the animator hands it one).
 *
 * @module avatar/faceReflex
 */
import { FS, type FaceShapeId } from './faceShapes';
import { envelope, G, pick, side, type Gesture, type Random } from './faceGesture';
import { settle } from './motion';

/** An orienting: how long after the thing appears her eyes go (seconds), how long they stay at most. */
export const ORIENT_LATENCY: readonly [number, number] = [0.12, 0.22], ORIENT_DWELL: readonly [number, number] = [0.6, 1.2];
/** Habituation: each orienting this soon after the last draws her this much less; under ORIENT_FLOOR she lets it pass. */
export const ORIENT_WINDOW_S = 20, ORIENT_HABIT = 0.6, ORIENT_FLOOR = 0.2;
/** After she spoke at least this long, a swallow or her lips moistened, this often, this soon after. */
const AFTER_TALK_S = 2, AFTER_TALK_P = 0.45, AFTER_TALK_DELAY: readonly [number, number] = [0.8, 2];
/** At rest, a swallow every so often (seconds). */
export const SWALLOW_GAP: readonly [number, number] = [50, 120];
/** A sigh every so often at rest (seconds); after a start, a breath of relief this often, this much later. */
export const SIGH_GAP: readonly [number, number] = [240, 540];
/** Relief: one start in this many, never two within RELIEF_REST_S (a breath at every start reads as a machine). */
const RELIEF_P = 0.25, RELIEF_DELAY: readonly [number, number] = [2, 4], RELIEF_REST_S = 120;
/**
 * Her resting face's drift, per channel: how slow (seconds), how far (a weight; at most TONUS_MAX),
 * smoothed over TONUS_SMOOTH_S so it never jumps; it fades in over TONUS_IN_S once nothing holds her
 * face, and out at once. The corners of her mouth are her mood's (faceMood), not the drift's. Sized
 * on the probe's frames: at half these it moved less than a particle's own shimmer.
 */
const TONUS_S = 6, TONUS_SIGMA = 0.09, TONUS_MAX = 0.2, TONUS_SMOOTH_S = 0.6, TONUS_IN_S = 2, TONUS_OUT_S = 0.3;
/** Her two outer brows share this much of their drift (a correlation): they wander together, as brows do, never as a mirror. */
const TONUS_BROWS_SHARED = 0.7;
/** Only after her face has been free this long: right after a thought or a sentence, it is still at rest from them. */
const TONUS_AFTER_S = 5;
const TONUS: readonly FaceShapeId[] = ['browUpL', 'browUpR', 'browInnerUp', 'lipPress'];
/**
 * Her posture: a new rest every so often, this far at most (a tilt weight; shares of the turn and nod:
 * about a degree each way), settling over this long.
 */
export const POSTURE_GAP: readonly [number, number] = [40, 120];
export const POSTURE = { tilt: 0.35, pitch: 0.12, yaw: 0.04 } as const;
const POSTURE_S = 2;
/** Eye contact: held this long, then a look away for this long. */
export const CONTACT_S: readonly [number, number] = [2.5, 5], CONTACT_AWAY_S: readonly [number, number] = [0.5, 1.3];

/** What the reflexes read each frame. */
export interface ReflexInput {
  motion: boolean;
  /** Her own life on: the drift, the posture, the sigh, the swallow, the brows' flash and the looks away are hers. */
  gestures: boolean;
  /** Her gaze on: an orienting and a look away move her eyes. */
  gaze: boolean;
  /** Awake and not waking. */
  awake: boolean;
  /** She is speaking (a breath after included). */
  talking: boolean;
  /** Her eyes and face are held elsewhere: thinking, listening to someone or to music. */
  busy: boolean;
  /**
   * She waits for the person (the pointer still a while): her gaze wanders and she sighs on her own
   * (the animator's waiting life), so no sigh and no eye contact from here; a swallow and her resting
   * face's drift go on. Absent: false.
   */
  waiting?: boolean;
  /** She faces the person with nothing else to do (the pointer gone, or resting in the middle). */
  facing: boolean;
  /** A new thing appeared, where (look units, -1..1), and an identity (a new `at` is a new thing); or null. */
  orient: { x: number; y: number; at: number } | null;
  /** She was startled this frame (a dodge). */
  startled: boolean;
  /** How low she is (faceMood lowness): her resting face leans that way (the inner brows); gladness is her mood's own smile. */
  low: number;
  /** A person's face: the swallow, the lips and the drift are a person's; an animal pricks its ears to a new thing. */
  person: boolean;
}

/** What the reflexes hand back; their weights are already added. */
export interface ReflexFrame {
  /** Where an orienting sends her eyes now, or null. */
  orient: { x: number; y: number } | null;
  /** A look away from the person she faces, or null. */
  away: { x: number; y: number } | null;
  /** Straight onto the head: her posture and a swallow's dip (shares of the full turn and nod). */
  yaw: number;
  pitch: number;
  /** A move she makes now if nothing else plays (a sigh, relief), or null. */
  play: 'sigh' | 'relief' | null;
}

/** A face's reflexes: one per face, never shared (they carry their own timers). */
export interface Reflexes {
  /** Advance by dt seconds; adds their weights to `w`. The frame returned is the same object every call: read it before the next step. */
  step(dt: number, input: ReflexInput, w: Float32Array): ReflexFrame;
}

/**
 * A new face's reflexes. `random` is the module's own (the animator hands it a seeded one when
 * its own is pinned), so the animator's older draws keep theirs. Never the mouth while she speaks.
 */
export function createReflexes(random: Random): Reflexes {
  let t = 0;
  // Orienting: what is under way, the recent ones (habituation), the last thing seen.
  let orienting: { x: number; y: number; from: number; until: number } | null = null;
  let recent: number[] = [];
  let lastThing: number | null = null;
  // Her mouth's small needs.
  let talkSince = -1, wasTalking = false, nextSwallow = pick(random, ...SWALLOW_GAP), afterTalk: { at: number; kind: 'swallow' | 'moisten' } | null = null;
  let nextSigh = pick(random, ...SIGH_GAP), reliefAt = -1, lastRelief = -Infinity;
  // Her resting face's drift, one value per channel (raw, and smoothed); how far it shows (at rest only);
  // her posture's goal and where it is.
  const tonus = TONUS.map(() => 0), tonusShown = TONUS.map(() => 0);
  let tonusBrows = 0, restFade = 0, restSince = -1;
  let nextPosture = pick(random, ...POSTURE_GAP);
  const posture = { tilt: 0, pitch: 0, yaw: 0 }, postureGoal = { tilt: 0, pitch: 0, yaw: 0 };
  // Eye contact: since when she has held it, and the look away under way.
  let contactSince = -1, contactFor = pick(random, ...CONTACT_S), awayUntil = -1;
  let awaySpot = { x: 0, y: 0 };
  let playing: Array<{ at: number; g: Gesture; dip?: number }> = [];
  const out: ReflexFrame = { orient: null, away: null, yaw: 0, pitch: 0, play: null };
  const add = (w: Float32Array, id: FaceShapeId, v: number) => { w[FS[id]] = (w[FS[id]] ?? 0) + v; };
  /** One draw of a normal law (Box-Muller). */
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, random()))) * Math.cos(2 * Math.PI * random());

  return {
    step(dt, input, w) {
      out.orient = null; out.away = null; out.yaw = 0; out.pitch = 0; out.play = null;
      if (!input.motion) {
        playing = []; orienting = null; contactSince = -1; awayUntil = -1; afterTalk = null;
        for (let i = 0; i < tonus.length; i++) { tonus[i] = 0; tonusShown[i] = 0; }
        tonusBrows = 0; restFade = 0;
        posture.tilt = 0; posture.pitch = 0; posture.yaw = 0;
        // Her clock stops with her (motion back on, nothing comes due all at once), and a thing that
        // appeared meanwhile is already seen: she does not turn to a window opened minutes ago.
        if (input.orient) lastThing = input.orient.at;
        // Habituation is counted on her clock, which stood still: after a pause, it starts over.
        recent = [];
        return out;
      }
      t += dt;
      const mine = input.gestures && input.awake;
      // Her gestures off, or asleep: whatever of hers was under way stops (the brows' flash, a swallow).
      if (!mine) playing = [];

      // ORIENTING: a new thing, a moment later her eyes go to it; less and less for each new one soon after.
      const thing = input.orient;
      if (thing && thing.at !== lastThing) {
        lastThing = thing.at;
        recent = recent.filter(at => t - at < ORIENT_WINDOW_S);
        const strength = ORIENT_HABIT ** recent.length;
        recent.push(t);
        if (strength >= ORIENT_FLOOR && input.gaze && input.awake && !input.talking) {
          const from = t + pick(random, ...ORIENT_LATENCY);
          orienting = { x: Math.max(-1, Math.min(1, thing.x)), y: Math.max(-1, Math.min(1, thing.y)), from, until: from + pick(random, ...ORIENT_DWELL) * (0.5 + 0.5 * strength) };
          if (mine) playing.push({ at: from, g: input.person ? G({ browUpL: 0.3 * strength, browUpR: 0.3 * strength }, 0.12, 0.15, 0.4) : G({ earL: -0.5 * strength, earR: -0.5 * strength }, 0.1, 0.3, 0.4) });
        }
      }
      if (orienting && (t >= orienting.until || input.talking || !input.awake || !input.gaze)) orienting = null;
      if (orienting && t >= orienting.from) out.orient = { x: orienting.x, y: orienting.y };

      // AFTER SPEAKING: a swallow, or her lips moistened; at rest, a swallow now and then.
      if (input.talking && !wasTalking) talkSince = t;
      if (!input.talking && wasTalking && t - talkSince >= AFTER_TALK_S && random() < AFTER_TALK_P) {
        afterTalk = { at: t + pick(random, ...AFTER_TALK_DELAY), kind: random() < 0.6 ? 'swallow' : 'moisten' };
      }
      wasTalking = input.talking;
      const free = mine && input.person && !input.talking;
      if (afterTalk && t >= afterTalk.at) {
        // Held elsewhere by then (the person already answering her, a thought): let go, as the
        // swallow at rest is; spoken to, nothing of hers plays (§46).
        if (free && !input.busy) {
          playing.push(afterTalk.kind === 'swallow'
            ? { at: t, g: G({ lipPress: 0.32, chinRaise: 0.22, breath: -0.12 }, 0.12, 0.22, 0.3), dip: -0.12 }
            : { at: t, g: G({ lipPress: 0.28, mouthSide: 0.04 * side(random) }, 0.1, 0.18, 0.25) });
          nextSwallow = t + pick(random, ...SWALLOW_GAP);
        }
        afterTalk = null;
      }
      if (t >= nextSwallow) {
        if (free && !input.busy) playing.push({ at: t, g: G({ lipPress: 0.32, chinRaise: 0.22, breath: -0.12 }, 0.12, 0.22, 0.3), dip: -0.12 });
        nextSwallow = t + pick(random, ...SWALLOW_GAP);
      }

      // A SIGH now and then, and relief after a start.
      if (input.startled && reliefAt < 0 && t - lastRelief >= RELIEF_REST_S && random() < RELIEF_P) reliefAt = t + pick(random, ...RELIEF_DELAY);
      if (reliefAt >= 0 && t >= reliefAt) {
        // Held elsewhere (a thought, someone speaking to her), the breath is let go.
        if (mine && !input.talking && !input.busy) { out.play = 'relief'; lastRelief = t; }
        reliefAt = -1;
      }
      if (t >= nextSigh) {
        if (mine && !input.talking && !input.busy && !input.waiting && !out.play) out.play = 'sigh';
        nextSigh = t + pick(random, ...SIGH_GAP);
      }

      // HER RESTING FACE drifts (a person's, at rest only): slow, small, smooth, leaning with her mood.
      // Nothing has held her face (no voice, no thought, no listening) for a while: it fades in; anything
      // does, it goes. Her gestures off (or asleep), nothing of it at all.
      const resting = mine && input.person && !input.talking && !input.busy;
      if (!resting) restSince = -1; else if (restSince < 0) restSince = t;
      const settled = resting && t - restSince >= TONUS_AFTER_S;
      restFade = !mine || input.talking ? 0 : settle(restFade, settled ? 1 : 0, dt, settled ? TONUS_IN_S : TONUS_OUT_S);
      // Drawn only while it shows or is about to (a face at work spends nothing on it).
      const kick = resting || restFade > 0 ? TONUS_SIGMA * Math.sqrt((2 * dt) / TONUS_S) : 0;
      if (kick > 0) tonusBrows += -(tonusBrows * dt) / TONUS_S + kick * gauss();
      for (let i = 0; kick > 0 && i < tonus.length; i++) {
        const v = tonus[i] ?? 0;
        tonus[i] = v - (v * dt) / TONUS_S + kick * gauss();
        const id = TONUS[i]!;
        // The outer brows: mostly their shared wander, a little their own (the same spread either way).
        const raw = id === 'browUpL' || id === 'browUpR'
          ? Math.sqrt(TONUS_BROWS_SHARED) * tonusBrows + Math.sqrt(1 - TONUS_BROWS_SHARED) * (tonus[i] ?? 0)
          : tonus[i] ?? 0;
        tonusShown[i] = settle(tonusShown[i] ?? 0, Math.max(-TONUS_MAX, Math.min(TONUS_MAX, raw)), dt, TONUS_SMOOTH_S);
        const lean = id === 'browInnerUp' ? 0.05 * input.low : 0;
        if (restFade > 0) add(w, id, ((tonusShown[i] ?? 0) + lean) * restFade);
      }

      // HER POSTURE: a new rest now and then, settled slowly; straight onto the head.
      if (t >= nextPosture) {
        postureGoal.tilt = pick(random, -1, 1) * POSTURE.tilt;
        postureGoal.pitch = pick(random, -1, 1) * POSTURE.pitch;
        postureGoal.yaw = pick(random, -1, 1) * POSTURE.yaw;
        nextPosture = t + pick(random, ...POSTURE_GAP);
      }
      posture.tilt = settle(posture.tilt, mine ? postureGoal.tilt : 0, dt, POSTURE_S);
      posture.pitch = settle(posture.pitch, mine ? postureGoal.pitch : 0, dt, POSTURE_S);
      posture.yaw = settle(posture.yaw, mine ? postureGoal.yaw : 0, dt, POSTURE_S);
      add(w, 'headTilt', posture.tilt);
      out.yaw += posture.yaw;
      out.pitch += posture.pitch;

      // EYE CONTACT: held a few seconds, then a brief look away, then back.
      if (input.facing && mine && input.gaze && !input.busy && !input.waiting && !input.talking && !out.orient) {
        if (contactSince < 0) { contactSince = t; contactFor = pick(random, ...CONTACT_S); }
        if (awayUntil < 0 && t - contactSince >= contactFor) {
          const s = side(random);
          awaySpot = { x: s * pick(random, 0.3, 0.5), y: pick(random, -0.25, 0.05) };
          awayUntil = t + pick(random, ...CONTACT_AWAY_S);
        }
        if (awayUntil >= 0) {
          if (t < awayUntil) out.away = awaySpot;
          else { awayUntil = -1; contactSince = t; contactFor = pick(random, ...CONTACT_S); }
        }
      } else { contactSince = -1; awayUntil = -1; }

      if (playing.length) playing = playing.filter(p => {
        const age = t - p.at, g = p.g;
        if (age > g.rise + g.hold + g.fall) return false;
        // A swallow or a lip under way gives the mouth back to her voice at once.
        const touchesMouth = 'lipPress' in g.weights || 'chinRaise' in g.weights || 'mouthSide' in g.weights;
        if (input.talking && touchesMouth) return false;
        const e = envelope(age, g.rise, g.hold, g.fall);
        for (const [id, v] of Object.entries(g.weights) as Array<[FaceShapeId, number]>) add(w, id, v * e);
        // The head dips a hair a moment into a swallow, and is back before the lips let go.
        if (p.dip) out.pitch += p.dip * envelope(age - 0.05, 0.12, 0.1, 0.3);
        return true;
      });
      return out;
    },
  };
}
