/**
 * faceSenses — what her eyes, her listening and her reflexes read from her face, frame by frame
 * (doc 180 §45 to §47).
 *
 * The animator decides what she does (faceAnimator). Three lives answer it without her deciding:
 * her eyes' muscles (faceEyes), her listening to the person who speaks to her (faceListen), and
 * what her face does on its own (faceReflex). This is the wiring between them. Each frame the
 * animator writes what she is doing into one object (`SensesNow`); here it becomes what each of the
 * three reads, and where her eyes want to be.
 *
 * The three steps come at the animator's three moments, in its order, once each per frame:
 * `listen` early (her own gestures and the music give way to the person speaking to her),
 * `reflexes` after her small life, `look` once every weight is in. Each reads what the steps
 * before it found this frame.
 *
 * Each of the three draws on its own random: a pinned animator pins them from fixed seeds, so the
 * animator's own pinned draws keep theirs. Her eyes draw on the animator's `eyesRandom`, which the
 * blink a big look brings draws on too. Nothing here draws.
 *
 * @module avatar/faceSenses
 */
import { createRng } from './brainCloud';
import { createEyes, type EyesFrame, type EyesInput } from './faceEyes';
import type { FaceInput } from './faceAnimator';
import type { Random } from './faceGesture';
import { createListening, type ListenFrame, type ListenInput } from './faceListen';
import { gladness, sleepiness, type Mood } from './faceMood';
import type { MusicLifeOut } from './faceMusic';
import { createReflexes, type ReflexFrame, type ReflexInput } from './faceReflex';
import type { AnimalSpecies } from './faceShapes';
import type { AnimalContext } from './faceSpecies';

/** Eye contact with the person waits for the pointer to be still this long (seconds). */
const POINTER_STILL_S = 1;
const CENTRE = { x: 0, y: 0 };

/**
 * What she is doing this frame, as the animator found it. One object, rewritten in place: the
 * animator writes each field before the first step that reads it, and none changes after that
 * within the frame.
 */
export interface SensesNow {
  /** Seconds since the face began. */
  t: number;
  /** Her waking is under way: it is all she does then. */
  waking: boolean;
  /** She is dozing off, or asleep: nothing from the person for a long while. */
  dozing: boolean;
  /** She is speaking (a breath after included). */
  talking: boolean;
  /** An answer is being written: she thinks. */
  thinking: boolean;
  /** How she feels (faceMood). */
  feel: Readonly<Mood>;
  /** For `reflexes`: how deep asleep she is (0..1), and when her small life starts again after a waking (faceMicro). */
  sleep: number;
  smallFrom: number;
  /** For `reflexes` and `look`: she listens to music (faceMusic); she waits for the person (the pointer still a while). */
  listening: boolean;
  waiting: boolean;
  /** For `reflexes`: the pointer near her face as her own life reads it (none while she wakes or speaks, or with her gestures off). */
  near: FaceInput['near'];
  /** For `reflexes`: when the pointer last moved; whether a start near full strength came this frame; how low she is (faceMood lowness). */
  pointerMovedAt: number;
  startledNow: boolean;
  low: number;
  /** For `look`: where a thought sends her eyes, where her gaze wanders while she waits, what her listening to music looks at. */
  thinkSpot: { x: number; y: number };
  wanderGoal: { x: number; y: number };
  heard: Pick<MusicLifeOut, 'look'>;
  /** For `look`: where the gestures send her eyes, and where her small saccades aim; both go on top of where she looks. */
  lookX: number;
  lookY: number;
  saccadeGoal: { x: number; y: number };
}

/** Where her eyes want to be this frame, and where they are. The same object every call: read it before the next step. */
export interface SensesLook {
  /** Where her eyes want to be; the head follows it too. */
  goal: { x: number; y: number };
  /** Her eyes, stepped towards it (faceEyes). */
  seen: EyesFrame;
}

/** Her eyes, her listening and her reflexes, fed from her face. One per face, never shared (it carries their timers). */
export interface Senses {
  /** Steps her listening (faceListen) and adds its brows and smiles to `w`. */
  listen(dt: number, input: FaceInput, now: SensesNow, w: Float32Array): ListenFrame;
  /** Steps what her face does without her (faceReflex) and adds its weights to `w`. After `listen`: it reads what her listening found. */
  reflexes(dt: number, input: FaceInput, now: SensesNow, w: Float32Array): ReflexFrame;
  /** Says where her eyes want to be and steps them there (faceEyes). Last: it reads what her listening and her reflexes found. */
  look(dt: number, input: FaceInput, now: SensesNow): SensesLook;
}

/**
 * A face's senses. `random` is the animator's (pinned in a test, `Math.random` in the app): when
 * it is pinned, her listening and her reflexes take their own fixed seeds. `eyesRandom` is her eyes'.
 */
export function createSenses(random: Random, eyesRandom: Random, opts: { species?: AnimalSpecies; ctx: AnimalContext }): Senses {
  const eyes = createEyes(eyesRandom);
  // Her listening to the person who speaks to her (faceListen), on its own random too.
  const listener = createListening(random === Math.random ? Math.random : createRng(0x115e).rand);
  // What her face does without her (faceReflex): orienting, swallowing, sighs, her resting face, her posture, eye contact.
  const reflexes = createReflexes(random === Math.random ? Math.random : createRng(0x4ef1).rand);
  // What the three read each frame: one object each, rewritten in place (no garbage at 60 frames a second).
  const listenIn: ListenInput = { motion: false, gestures: true, addressed: null, talking: false, words: null, glad: 0, ctx: opts.ctx, ...(opts.species ? { species: opts.species } : {}) };
  const reflexIn: ReflexInput = { motion: false, gestures: true, gaze: true, awake: false, talking: false, busy: false, waiting: false, facing: false, orient: null, startled: false, low: 0, person: !opts.species };
  const eyesIn: EyesInput = { motion: false, target: { x: 0, y: 0 }, reactive: false, track: null, arousal: 0.45, drowsy: 0 };
  // What this frame's listening and reflexes found, for the steps after them.
  let heardYou: ListenFrame = { attend: false, away: null, pitch: 0, blink: 0, nudge: null };
  let reflex: ReflexFrame = { orient: null, away: null, yaw: 0, pitch: 0, play: null };
  const looked: SensesLook = { goal: CENTRE, seen: { x: 0, y: 0, onset: 0 } };

  return {
    listen(dt, input, now, w) {
      const { waking, dozing, talking, thinking, feel } = now;
      listenIn.motion = input.motion && !waking && !dozing;
      listenIn.gestures = input.gestures !== false;
      listenIn.addressed = input.addressed ?? null;
      listenIn.talking = talking;
      listenIn.words = input.words ?? null;
      listenIn.glad = gladness(feel);
      listenIn.thinking = thinking;
      listenIn.reduced = !input.motion;
      heardYou = listener.step(dt, listenIn, w);
      return heardYou;
    },
    reflexes(dt, input, now, w) {
      const { t, waking, dozing, talking, thinking, sleep, smallFrom, listening, waiting, near, pointerMovedAt, startledNow, low } = now;
      // Her eyes held elsewhere (a thought, the person speaking, the music); waiting, she has her own
      // wandering gaze and sighs, but a swallow and her resting face's drift go on.
      const busy = thinking || heardYou.attend || listening;
      const watching = input.watching === true;
      reflexIn.motion = input.motion;
      reflexIn.gestures = input.gestures !== false;
      reflexIn.gaze = input.gaze !== false;
      // Like the small life, a moment after a waking: the waking is all she does then.
      reflexIn.awake = !waking && !dozing && sleep < 0.3 && t >= smallFrom;
      reflexIn.talking = talking;
      reflexIn.busy = busy;
      reflexIn.waiting = waiting;
      // Facing the person with nothing else to do; not while her eyes watch a thing outside (a guard's camera).
      // Not while the pointer rests between her eyes (they cross on it) or near her face (a caress, a start),
      // and only once it has been still a moment.
      reflexIn.facing = !talking && !busy && !waiting && !watching && !input.between && !near && t - pointerMovedAt > POINTER_STILL_S && Math.hypot(input.lookGoal.x, input.lookGoal.y) < 0.15;
      reflexIn.orient = input.orient ?? null;
      reflexIn.startled = startledNow;
      reflexIn.low = low;
      reflex = reflexes.step(dt, reflexIn, w);
      return reflex;
    },
    look(dt, input, now) {
      const { talking, thinking, feel, listening, waiting, thinkSpot, wanderGoal, heard, lookX, lookY, saccadeGoal } = now;
      // Watching a thing outside (a guard's camera), the person's voice does not pull her eyes away from it.
      const watching = input.watching === true;
      const attending = heardYou.attend && input.gaze !== false && !watching;
      // Where her eyes want to be. Waiting, her gaze goes where it wanders; otherwise where the pointer is.
      // Listening, now and then her eyes go to the window that plays.
      // In the music the pointer does not pull her gaze: ahead, or the window that plays.
      // Spoken to, she looks at the person (the middle), but for a brief look away now and then.
      // A new thing on the board draws her eyes over anything but her own voice; facing the person
      // with nothing else to do, she looks away now and then (faceReflex).
      const goal = talking ? CENTRE
        : reflex.orient ?? (thinking ? thinkSpot : attending ? heardYou.away ?? CENTRE : listening ? heard.look ?? CENTRE : waiting ? wanderGoal : reflex.away ?? input.lookGoal);
      // Her eyes get there the way eyes do (faceEyes): a jump and a hold, a moment to react to the
      // pointer (the only thing outside she follows, smoothly when it is slow), at once for her own
      // targets; the gestures' looks and the small saccades are places they jump to as well.
      eyesIn.motion = input.motion;
      eyesIn.target.x = goal.x + lookX + saccadeGoal.x;
      eyesIn.target.y = goal.y + lookY + saccadeGoal.y;
      eyesIn.reactive = goal === input.lookGoal;
      // The pointer alone is the thing outside: her small saccades and a gesture's look are jumps of her own.
      eyesIn.track = eyesIn.reactive ? input.lookGoal : null;
      eyesIn.arousal = feel.arousal;
      eyesIn.drowsy = sleepiness(feel);
      looked.goal = goal;
      looked.seen = eyes.step(dt, eyesIn);
      return looked;
    },
  };
}
