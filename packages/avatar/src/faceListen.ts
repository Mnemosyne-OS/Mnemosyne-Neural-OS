/**
 * faceListen — she listens to the person who speaks to her (doc 180 §46).
 *
 * A face spoken to used to do one thing: not yawn. A listener does much more,
 * and none of it is decided:
 *  - SHE LOOKS AT THEM. A listener looks at the speaker most of the time (about
 *    75 %, Argyle & Cook 1976; the face 90 % of the time in live talk, Rogers et
 *    al. 2018), with a brief look away now and then.
 *  - AS THEY START, her attention lifts her brows a little (an animal's ears go
 *    forward).
 *  - AT THEIR PAUSES she gives a backchannel now and then: a nod (pitch only,
 *    about half a second, as in Hömke et al. 2018), sometimes two quick ones,
 *    sometimes with a long blink at that feedback point (listener blinks there
 *    run long). Only after a stretch of speech, and never twice too close
 *    (Ward & Tsukahara 2000 time theirs on 0.7 s of speech and 0.8 s apart;
 *    slower here, tuned by eye: a nod at every pause reads as a machine). An
 *    animal pricks its ears instead.
 *  - THEIR WORDS: once she has them (what they said, or wrote), she mirrors
 *    their tone faintly, a third of a second later, as faces do without
 *    deciding (Dimberg et al. 2000: 300 to 400 ms): a smile for glad words,
 *    concern for sad ones, lifted brows for a question or an exclamation. And
 *    their tone moves her mood a little.
 *
 * Never the mouth: she may answer right after, and the voice owns the mouth.
 * Draws from its own random (the animator hands it one).
 *
 * @module avatar/faceListen
 */
import { FS, type AnimalSpecies, type FaceShapeId } from './faceShapes';
import { envelope, G, pick, side, type Gesture, type Random } from './faceGesture';
import { toneOf } from './speechTone';
import { speciesTone, type AnimalContext } from './faceSpecies';

/**
 * A pause in their voice this long is a pause (seconds); the speech before it must have lasted this
 * long. The microphone marks a voice once a frame of 256 ms on its streaming path: a pause has to be
 * longer than two of them, or a frame that comes a little late would read as a pause mid-sentence.
 * Their voice counts as there while it was heard within LISTEN_VOICED_S.
 */
export const LISTEN_PAUSE_S = 0.55, LISTEN_RUN_MIN_S = 0.7, LISTEN_VOICED_S = 0.3;
/** At a pause, a backchannel this often; never two closer than this (seconds): tuned by eye, more reads as a machine. */
export const BACKCHANNEL_P = 0.45, BACKCHANNEL_REST_S = 3;
/** One backchannel in this many is two quick nods; one in this many comes with a long blink, this much slower to open. */
const DOUBLE_NOD = 0.3, NOD_BLINK = 0.25, LONG_BLINK = 1.8;
/**
 * A nod: how far the head dips at most (a share of the full nod), and the ranges each nod draws its own
 * size, rise, hold and fall from (about half a second in all): never twice the same nod.
 */
const NOD_PITCH = -0.55, NOD_AMP: readonly [number, number] = [0.5, 1];
const NOD_RISE: readonly [number, number] = [0.1, 0.2], NOD_HOLD: readonly [number, number] = [0.03, 0.1], NOD_FALL: readonly [number, number] = [0.25, 0.4];
/** As they start, her brows lift this often, this far. */
const START_BROWS_P = 0.6, START_BROWS: readonly [number, number] = [0.12, 0.25];
/** A question of theirs is mirrored this often (every time, it would be a reflex of a machine). */
const QUESTION_MIRROR_P = 0.5;
/**
 * Words that say no (a complaint, a refusal): glad words among them (« non merci, ça ne marche pas »)
 * are no reason to smile. Whole words in the seven languages of the tone reader (speechTone), Chinese
 * as plain characters, as it reads them.
 */
const NEGATION = /(?<!\p{L})(?:non|pas|jamais|rien|aucune?|no|not|never|nothing|nada|nunca|nein|nicht|kein(?:e|en|em|er|es)?|nie|niemals|não|nem|нет|не|никогда|ничего)(?!\p{L})|n['’]t(?!\p{L})|不|没|别/iu;
/** After their voice has been away this long, the next time they speak is a new start (her brows lift). */
const NEW_START_S = 2;
/** While she attends, a brief look away every so often, for this long. */
const AWAY_GAP: readonly [number, number] = [4, 9], AWAY_S: readonly [number, number] = [0.4, 0.9];
/** Her mirror of their words comes this late, at this share of a full expression. */
const MIRROR_DELAY: readonly [number, number] = [0.3, 0.4];
/** The brows: what a thought of hers owns. */
const BROWS: ReadonlySet<FaceShapeId> = new Set<FaceShapeId>(['browUpL', 'browUpR', 'browInnerUp', 'browFrown']);
/** How far their tone moves her mood (valence, arousal), at most. */
const WORDS_MOOD: Partial<Record<ReturnType<typeof toneOf>, readonly [number, number]>> = {
  happy: [0.12, 0.05], sorry: [-0.12, 0], exclaim: [0.05, 0.12], question: [0, 0.05],
};

/** What the listening reads each frame. */
export interface ListenInput {
  motion: boolean;
  /** Her own life on: the nods, the brows, the looks away, the mirror and the mood their words bring are hers. Looking at them is not. */
  gestures: boolean;
  /** The person is speaking to her: seconds since their voice was last heard (it grows through a pause). Null: nobody. */
  addressed: { quiet: number } | null;
  /** She is speaking herself: no nods at her own pauses, no looking away from the one she answers. */
  talking: boolean;
  /** What the person last said or wrote to her; a new `at` is new words. */
  words?: { text: string; at: number } | null;
  /** How glad she is (faceMood gladness): a nod comes with a small smile then. */
  glad: number;
  /** An animal listens with its ears; its mirror of their words is its own way (faceSpecies: a dog tilts its head at a question). */
  species?: AnimalSpecies;
  ctx: AnimalContext;
  /** She is thinking (her own brows are busy searching her memory, doc 180 §44): a mirror then keeps off her brows. */
  thinking?: boolean;
  /**
   * Reduced motion (not merely her waking or dozing, which also turn `motion` off here): words that come
   * meanwhile are let go, not mirrored later. Words that come while she wakes wait for her. Absent: false.
   */
  reduced?: boolean;
}

/** What it hands back; its brows and smiles are already in the weights. */
export interface ListenFrame {
  /** She looks at the person who speaks to her. */
  attend: boolean;
  /** Where her eyes go during a brief look away, or null. */
  away: { x: number; y: number } | null;
  /** A nod, straight onto the head: a share of its full nod (down is negative). */
  pitch: number;
  /** A blink asked: 0 for none, else how much slower than usual it opens. */
  blink: number;
  /** Their words' tone, to move her mood by (once per new words), or null. */
  nudge: readonly [number, number] | null;
}

/** A face's listening: one per face, never shared (it carries the person's pauses and its own timers). */
export interface Listening {
  /** Advance by dt seconds; adds its brows and smiles to `w`. The frame returned is the same object every call: read it before the next step. */
  step(dt: number, input: ListenInput, w: Float32Array): ListenFrame;
}

/**
 * A new face's listening. `random` is the module's own (the animator hands it a seeded one when
 * its own is pinned), so the animator's older draws keep theirs. Never the mouth.
 */
export function createListening(random: Random): Listening {
  let t = 0;
  // Their voice: since when it has run without a pause, the quiet seen last frame, when it was last there.
  let runSince = -1, lastQuiet = Infinity, lastHeard = -10;
  let lastBackchannel = -10;
  // While she attends: the next look away and how long it lasts.
  let attendSince = -1, nextAway = 0, awayUntil = -1;
  let awaySpot = { x: 0, y: 0 };
  // The words she has already mirrored.
  let lastWordsAt: number | null = null;
  // What plays: a mirror is marked, its brows give way to a thought.
  let playing: Array<{ at: number; g: Gesture; mirror?: true }> = [];
  let nods: Array<{ at: number; amp: number; rise: number; hold: number; fall: number }> = [];
  /** A nod of its own shape. */
  const nod = (at: number, scale = 1) => nods.push({ at, amp: pick(random, ...NOD_AMP) * scale, rise: pick(random, ...NOD_RISE), hold: pick(random, ...NOD_HOLD), fall: pick(random, ...NOD_FALL) });
  const out: ListenFrame = { attend: false, away: null, pitch: 0, blink: 0, nudge: null };
  const add = (w: Float32Array, id: FaceShapeId, v: number) => { w[FS[id]] = (w[FS[id]] ?? 0) + v; };

  /** Her faint mirror of their tone (never the mouth); an animal's own way, fainter. */
  const mirror = (tone: ReturnType<typeof toneOf>, input: ListenInput): Gesture | null => {
    if (input.species) {
      const g = speciesTone(input.species, tone, random, input.ctx);
      if (!g || g.mouth) return null;
      const weights = Object.fromEntries(Object.entries(g.weights).map(([k, v]) => [k, (v as number) * 0.6])) as Gesture['weights'];
      return G(weights, g.rise, g.hold, g.fall);
    }
    const s = side(random);
    switch (tone) {
      case 'happy': return G({ smileL: 0.35, smileR: 0.32, cheekRaise: 0.15 }, 0.3, pick(random, 0.8, 1.4), 0.8);
      case 'sorry': return G({ browInnerUp: 0.45, headTilt: 0.15 * s }, 0.45, pick(random, 1, 1.6), 0.9);
      case 'exclaim': return G({ browUpL: 0.35, browUpR: 0.35 }, 0.15, pick(random, 0.3, 0.5), 0.6);
      case 'question': return G({ browUpL: s > 0 ? 0.3 : 0.08, browUpR: s > 0 ? 0.08 : 0.3, headTilt: 0.3 * s }, 0.35, pick(random, 0.6, 1), 0.7);
      case 'doubt': return G(s > 0 ? { browUpL: 0.25 } : { browUpR: 0.25 }, 0.3, pick(random, 0.5, 0.9), 0.6);
      default: return null;
    }
  };

  return {
    step(dt, input, w) {
      t += dt;
      out.pitch = 0; out.blink = 0; out.nudge = null; out.away = null;
      if (!input.motion) {
        playing = []; nods = []; out.attend = false; attendSince = -1; runSince = -1; lastQuiet = Infinity;
        // Under reduced motion, words that came meanwhile are already heard: motion back on, she does not
        // mirror them late. While she wakes or dozes, they wait for her.
        if (input.reduced && input.words) lastWordsAt = input.words.at;
        return out;
      }
      const a = input.addressed;
      const mine = input.gestures;
      out.attend = a !== null && !input.talking;
      // Her gestures off: whatever of hers was under way stops (a mirror, a brow, a nod).
      if (!mine) { playing = []; nods = []; }

      if (a) {
        const voiced = a.quiet < LISTEN_VOICED_S;
        // As they start (after a while without them): her brows lift a little, an animal's ears go forward.
        if (voiced && t - lastHeard > NEW_START_S && mine && random() < START_BROWS_P) {
          const b = pick(random, ...START_BROWS);
          playing.push({ at: t, g: input.species ? G({ earL: -0.5, earR: -0.5 }, 0.15, 0.6, 0.6) : G({ browUpL: b, browUpR: b, browInnerUp: 0.4 * b }, 0.2, 0.5, 0.7) });
        }
        if (voiced) { if (runSince < 0) runSince = t; lastHeard = t; }
        // A pause, after a stretch of speech: now and then a backchannel.
        if (a.quiet >= LISTEN_PAUSE_S && lastQuiet < LISTEN_PAUSE_S && runSince >= 0) {
          const ran = t - a.quiet - runSince;
          if (ran >= LISTEN_RUN_MIN_S && t - lastBackchannel >= BACKCHANNEL_REST_S && !input.talking && mine && random() < BACKCHANNEL_P) {
            lastBackchannel = t;
            const at = t + pick(random, 0.05, 0.25);
            if (input.species) playing.push({ at, g: G({ earL: -0.45, earR: -0.45 }, 0.1, 0.15, 0.3) });
            else {
              nod(at);
              if (random() < DOUBLE_NOD) nod(at + 0.3, 0.7);
              if (input.glad > 0) playing.push({ at, g: G({ smileL: 0.2, smileR: 0.18 }, 0.2, 0.4, 0.6) });
              if (random() < NOD_BLINK) out.blink = LONG_BLINK;
            }
          }
          runSince = -1;
        }
        lastQuiet = a.quiet;
      } else { runSince = -1; lastQuiet = Infinity; }

      // While she attends, a brief look away now and then; never while she speaks.
      if (out.attend && mine) {
        if (attendSince < 0) { attendSince = t; nextAway = t + pick(random, ...AWAY_GAP); }
        if (t >= nextAway) {
          const s = side(random);
          awaySpot = { x: s * pick(random, 0.25, 0.45), y: pick(random, -0.2, 0.05) };
          awayUntil = t + pick(random, ...AWAY_S);
          nextAway = awayUntil + pick(random, ...AWAY_GAP);
        }
        if (t < awayUntil) out.away = awaySpot;
      } else { attendSince = -1; awayUntil = -1; }

      // Their words: a faint mirror of their tone, a third of a second later; their tone moves her mood.
      const words = input.words;
      if (words && words.at !== lastWordsAt) {
        lastWordsAt = words.at;
        // A glad word inside a « no » is not glad: no smile at a complaint. And a warning word in a
        // message (« jamais », « important ») is no reason to frown at the person: the tone reader was
        // made for her own sentences, and a missed expression is never seen, a wrong one is.
        const read = toneOf(words.text);
        const tone = (read === 'happy' && NEGATION.test(words.text)) || read === 'warn' ? 'plain' : read;
        const nudge = WORDS_MOOD[tone];
        // Her mood is moved only with her own life on: her gestures off, nothing of her shows (her mood face neither).
        if (nudge && mine) out.nudge = nudge;
        const g = mine && (tone !== 'question' || random() < QUESTION_MIRROR_P) ? mirror(tone, input) : null;
        if (g) playing.push({ at: t + pick(random, ...MIRROR_DELAY), g, mirror: true });
      }

      if (playing.length) playing = playing.filter(p => {
        const age = t - p.at, g = p.g;
        if (age > g.rise + g.hold + g.fall) return false;
        const e = envelope(age, g.rise, g.hold, g.fall);
        // A thought of hers owns her brows (§44): a mirror then shows only the rest (a smile, a tilt).
        for (const [id, v] of Object.entries(g.weights) as Array<[FaceShapeId, number]>) if (!(p.mirror && input.thinking && BROWS.has(id))) add(w, id, v * e);
        return true;
      });
      if (nods.length) nods = nods.filter(n => {
        const age = t - n.at;
        if (age > n.rise + n.hold + n.fall) return false;
        out.pitch += NOD_PITCH * n.amp * envelope(age, n.rise, n.hold, n.fall);
        return true;
      });
      return out;
    },
  };
}
