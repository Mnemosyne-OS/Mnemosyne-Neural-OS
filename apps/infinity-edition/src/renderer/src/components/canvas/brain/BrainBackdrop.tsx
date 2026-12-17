// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BrainBackdrop — the site's particle brain as a background layer of the plane.
 *
 * The brain turns to face one engine region after another (memory, vision,
 * voice, hands, agents) and lights the one it holds on. It is a decoration:
 * no vault is in it, that is the Neural Map's brain (doc 37).
 *
 * What it costs, and when it stops:
 *  - the tier (full = 36 000 points + bloom, lite = 14 000, no bloom) comes
 *    from the GPU's name, and auto steps down to lite when
 *    {@link STEP_DOWN_WINDOWS} measured windows of {@link FPS_WINDOW_S} seconds
 *    in a row are under {@link STEP_DOWN_FPS} (one freeze is not a slow GPU);
 *  - the loop stops while the window is hidden, while a window is fullscreen
 *    or the board is covered (the plane is not on screen; a scene `offPlane`
 *    ignores both), while the WebGL context is lost, and skips
 *    frames while a window is dragged;
 *  - with reduced motion it draws ONE still picture, and draws it again only
 *    when something changes what it shows (a resize, a theme change, coming
 *    back to still, a cue lighting a region for STILL_CUE_S) — never on each
 *    frame of a pan;
 *  - unmount cancels the loop, disposes every GPU object and drops the WebGL
 *    context.
 *
 * It answers two gestures (doc 173 §8, brainCues): a window opened on the
 * board swings the brain to that window's engine region, and comets fly from
 * the region to the window; an answer given memory sends one comet per source
 * from the memory region to the chat. With reduced motion the region only
 * lights up on the still picture, for a few seconds. Nobody hears a cue while
 * the loop is stopped (hidden, fullscreen, lost context).
 *
 * Lazy (BackgroundLayer), never in the boot graph: three and the bloom passes
 * are fetched only when the layer is on.
 *
 * @module components/canvas/brain/BrainBackdrop
 */
import { spinOffset, type BrainSpin } from './brainSpin';
import { useEffect, useRef, useState } from 'react';
import { createBrainScene } from '@mnemosyne_os/avatar/brainScene';
import {
  resolveTier, shouldStepDown, tourView, stillView, formation,
  FORM_SECONDS, FPS_WINDOW_S, STEP_DOWN_FPS, STEP_DOWN_WINDOWS, AMBIENT_ALL, STILL_ALL,
  type BrainQuality, type TierReason, type TourView,
} from '@mnemosyne_os/avatar/brainBackdropModel';
import { setBrainBackdropStatus } from './brainBackdropStatus';
import { readBrainColors, wallpaperShowsThrough, THROUGH_GROUND, BOARD_IMAGE_ATTR } from './brainColors';
import {
  STILL_CUE_S, startTurn, turnFrame, pulseLight, livePulses, withLight,
  planOpenCue, planMemoryCue, stillLight, type CuePlan, type Pulse, type Turn,
  TURN_S, holdLight, liveHolds, waveHolds, planeClickCue, gazeTarget, follow, CUE_HOLD_S, CLICK_MAX_PX, CLICK_MAX_MS,
  FRONT, FRONT_RETURN_S, COMETS_AFTER_TURN, CONNECTED_LIGHT, frontNear, settle, GAZE_FOLLOW_S, GAZE_RY, GAZE_RX, lookGoalAt, createOrientReader,
  type Hold,
} from './brainCues';
import { makeVolley, stepVolleys, type Rect, type Volley } from './brainComets';
import { createCometLayer } from './cometLayer';
import { engineOfBoardId, regionOfEngine } from './brainEngines';
import { SHAPE_VIEWS, type BrainShape } from '@mnemosyne_os/avatar/brainShapes';
import type { PortraitFigure } from '@mnemosyne_os/avatar/portraitFigure';
import { REGION_VIEWS } from '@mnemosyne_os/avatar/brainCloud';
import { getSpokenSentence, getTtsLevel, getTtsSpectrum } from '../../widgets/chat/ttsAudio';
import { assistantThought } from '../../../lib/assistantThinking';
import { faceHearingInput } from '../../../lib/userVoice';
import { musicPlaying } from '../../../lib/musicListening';
import { createBeatTracker } from '@mnemosyne_os/avatar/musicBeat';
import type { MusicHeard } from '@mnemosyne_os/avatar/faceMusic';
import { createFaceAnimator } from '@mnemosyne_os/avatar/faceAnimator';
import { createNearTracker } from '@mnemosyne_os/avatar/pointerNear';

/** How often the regions of the windows open on the board are read again. */
const CONNECTED_EVERY_S = 0.5;
import {
  isPlaneOnScreen, subscribePlaneLookable, BOARD_WINDOWS_OPENED_EVENT, MEMORY_SERVED_EVENT, setBrainZone, setFaceOnPlane,
  type BoardWindowOpened,
  isDoubleClick, type CanvasClick,
} from '../canvasPan';

/** The share of the layer the brain keeps in view, centred (doc 173 §8.2). */
const BRAIN_ZONE_W = 0.4;
const BRAIN_ZONE_H = 0.7;

/** At most this many volleys in flight; an older one gives way. */
const MAX_VOLLEYS = 8;

/** A window on the board by its id, or null. */
function findWindow(id: string): HTMLElement | null {
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
  return document.querySelector<HTMLElement>(`[data-widget-id="${escaped}"]`);
}

/** The entries of a cue's payload that are windows, the rest dropped. */
function readOpened(detail: unknown): BoardWindowOpened[] {
  const list = (detail as { opened?: unknown } | null)?.opened;
  if (!Array.isArray(list)) return [];
  return list.flatMap((w: unknown) => {
    const o = w as { id?: unknown; pluginId?: unknown } | null;
    if (!o || typeof o.id !== 'string') return [];
    return [typeof o.pluginId === 'string' ? { id: o.id, pluginId: o.pluginId } : { id: o.id }];
  });
}

interface BrainBackdropProps {
  /** Auto picks from the GPU and may step down; full and reduced are obeyed as chosen. */
  quality?: BrainQuality;
  /** Multiplies the pace of the breathing regions and of the pulses along the links. */
  speed?: number;
  /** The figure the points form: the site's brain, a butterfly, a skull. */
  shape?: BrainShape;
  /** The effects' light, 0..1: lit regions, flashes, comets. The points stay whole. */
  intensity?: number;
  /** A portrait in its photo's colours (true) or the theme's. */
  trueColor?: boolean;
  /** A face of one's own (doc 180 §11), drawn with `shape`'s framing. */
  portrait?: PortraitFigure;
  /** Which of a face's movements live (Settings › Profile); all of them when absent. */
  life?: { expressions: boolean; gaze: boolean; voice: boolean; arcs: boolean };
  /** The brain turning on its own axis from its first frame (the onboarding's arrival, brainSpin). */
  spin?: BrainSpin;
  /**
   * Start already formed: no gathering of the points. For a scene that REPLACES
   * one on screen (a face picked): the gathering saturates to a white field
   * for half a second, a flash every click (filmed 29/10).
   */
  formed?: boolean;
  /**
   * A second scene on the same screen (the onboarding's face over its brain,
   * doc 192 §17): it leaves the shared status, the brain zone and the face
   * flag to the first one, or each would overwrite the other's.
   */
  secondary?: boolean;
  /**
   * Doc 192 §15: journals, under this label, the theme and the ground behind
   * the canvas at each build, then the centre pixel of the first frames, to
   * find where a white flash comes from. Absent everywhere but the onboarding.
   */
  probe?: string;
  /**
   * A scene that is not on the plane (the onboarding's stage): a window
   * fullscreen on the board, or the board covered, does not stop it.
   */
  offPlane?: boolean;
  /**
   * The scene sits over the board's wallpaper (BackgroundLayer). When the theme
   * has one to show and the ground is dark (`wallpaperShowsThrough`), the scene
   * clears to black, paints no ground of its own and marks its host
   * (`data-through-wallpaper`), which globals.css reads to blend the layer over
   * the board. Absent for a scene on its own stage.
   */
  overWallpaper?: boolean;
}

const ALL_LIFE = { expressions: true, gaze: true, voice: true, arcs: true };
/** A sentence older than this (ms) is not being said any more: the face does not play its tone. */
const SENTENCE_FRESH_MS = 8000;
const freshSentence = (s: { text: string; at: number } | null, now: number) => (s && now - s.at < SENTENCE_FRESH_MS ? s : null);
/** A frame later than this, the backdrop visibly froze; journaled at most this often. */
const FREEZE_MS = 200, FREEZE_NOTE_EVERY_MS = 10_000;
/** The app hidden this long, the face wakes again when it comes back. */
const REWAKE_AFTER_MS = 60_000;
/** How many first frames a probe reads. */
const PROBE_FRAMES = 12;

export default function BrainBackdrop({ quality = 'auto', speed = 1, shape = 'brain', portrait, intensity = 1, trueColor = true, life = ALL_LIFE, spin, formed = false, secondary = false, probe, offPlane = false, overWallpaper = false }: BrainBackdropProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  // The wallpaper shows through: the host paints no ground of its own and says so.
  // Read for the FIRST commit, not left to the effect that builds the scene: the
  // host would paint the opaque ground for the frames the build takes, a flash
  // of the old dark board each time the scene is mounted.
  const [through, setThrough] = useState(() => overWallpaper && wallpaperShowsThrough(readBrainColors().ground));
  // Read by the frame loop: switching a movement on or off never rebuilds the scene.
  const lifeRef = useRef(life);
  lifeRef.current = life;
  const arcsOn = life.arcs;
  const speedRef = useRef(speed);
  // Read by the frame loop, like the life switches: never a rebuild.
  const spinRef = useRef(spin);
  spinRef.current = spin;
  const intensityRef = useRef(intensity);
  // A measured step-down holds while the quality stays the same. Any change of
  // quality forgets it, so coming back to Auto starts again from the GPU's
  // name. Reset during render (React's "state from the previous render"), so
  // the build effect never sees the stale value and builds twice.
  const [steppedDown, setSteppedDown] = useState(false);
  const [builtFor, setBuiltFor] = useState(quality);
  if (builtFor !== quality) {
    setBuiltFor(quality);
    setSteppedDown(false);
  }
  // Bumped when a lost WebGL context comes back: the scene is built again.
  const [generation, setGeneration] = useState(0);
  // Without WebGL the night ground would be an empty black rectangle: the
  // plane shows what is under the layer instead, and the settings say why.
  const [noWebgl, setNoWebgl] = useState(false);

  useEffect(() => { speedRef.current = speed; }, [speed]);
  useEffect(() => { intensityRef.current = intensity; }, [intensity]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // A fresh canvas per build: a canvas whose context was lost is never reused.
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.appendChild(canvas);
    // The shared writes, silent on a second scene of the same screen.
    // The plane's state stops a scene ON the plane only.
    const onScreen = () => offPlane || isPlaneOnScreen();
    const putStatus: typeof setBrainBackdropStatus = secondary ? () => {} : setBrainBackdropStatus;
    const putZone: typeof setBrainZone = secondary ? () => {} : setBrainZone;
    const putFaceOnPlane: typeof setFaceOnPlane = secondary ? () => {} : setFaceOnPlane;
    const builtAt = performance.now();
    let probeLeft = probe ? PROBE_FRAMES : 0;
    if (probe) {
      const cs = getComputedStyle(host);
      window.mnemo?.logs?.note?.(`[brain-probe] ${probe} build shape=${shape} theme=${document.documentElement.getAttribute('data-theme') ?? 'none'} hostBg=${cs.backgroundColor} ground=${cs.getPropertyValue('--brain-ground').trim() || 'unset'}`);
    }
    /** The centre pixel of the frame just drawn, read in the same task (no preserved buffer needed). */
    const notePixel = () => {
      const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
      if (!gl) { window.mnemo?.logs?.note?.(`[brain-probe] ${probe} no context to read`); return; }
      const px = new Uint8Array(4);
      gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const [r = 0, g = 0, bl = 0] = px;
      const lum = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * bl);
      window.mnemo?.logs?.note?.(`[brain-probe] ${probe} frame ${PROBE_FRAMES - probeLeft} at ${Math.round(performance.now() - builtAt)} ms: rgb ${r},${g},${bl} lum ${lum}`);
    };

    const reduceMq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    let still = reduceMq?.matches ?? false;
    let reason: TierReason = 'unknown';
    /** The theme's colours; over a wallpaper that shows through, the ground is black (no light). */
    const readColors = () => {
      const read = readBrainColors();
      const shows = overWallpaper && wallpaperShowsThrough(read.ground);
      return { shows, colors: shows ? { ...read, ground: THROUGH_GROUND } : read };
    };
    const putThrough = (shows: boolean) => setThrough(shows);
    let { shows: showsThrough, colors } = readColors();
    const scene = createBrainScene(canvas, {
      pickTier: gpu => {
        if (steppedDown) { reason = 'measured'; return 'lite'; }
        const r = resolveTier(quality, gpu);
        reason = r.reason;
        return r.tier;
      },
      colors,
      shape,
      portrait,
      trueColor,
      arcs: arcsOn,
      motion: !still,
      width: host.clientWidth,
      height: host.clientHeight,
      pixelRatio: window.devicePixelRatio || 1,
    });
    if (!scene) {
      setNoWebgl(true);
      putStatus({ state: 'no-webgl' });
      return () => { canvas.remove(); putStatus({ state: 'off' }); };
    }
    setNoWebgl(false);
    putThrough(showsThrough);

    let raf = 0;
    let running = false;
    let disposed = false;
    let contextLost = false;
    let last = 0;
    // A brain rebuilt after a step-down, or asked formed, is already formed.
    let life = steppedDown || formed ? FORM_SECONDS : 0;
    // The shader's clock (breathing regions, pulses along the links): the speed
    // setting runs it faster or slower. Swings, flashes and comets keep `life`.
    let clock = life;
    // At rest the brain drifts, unlit, and looks at the pointer (brainCues).
    // `heading` is where it faces before the gaze; a swing moves it.
    const start0 = tourView(0);
    // The figure's framings: the swing's targets and the pose at rest.
    const views = shape === 'brain' ? { regions: REGION_VIEWS, front: FRONT } : SHAPE_VIEWS[shape];
    let heading = { ...views.front };
    // A face turns only part of the way towards the pointer, slowly; its eyes do the rest.
    const headTurn = shape === 'brain' ? 1 : SHAPE_VIEWS[shape].turn ?? 1;
    let lookGoal = { x: 0, y: 0 };
    // A face lives on its own (faceAnimator, doc 180): her voice, the pointer, her gestures.
    const rig = shape === 'brain' ? undefined : portrait?.face ?? SHAPE_VIEWS[shape].face;
    // An animal's ears flick on their own (faceAnimator); a person's stay still; each animal lives its own way.
    const animator = rig ? createFaceAnimator(Math.random, { ears: rig.ears === true, ...(rig.species ? { species: rig.species } : {}), ...(rig.earRange ? { earRange: rig.earRange } : {}) }) : null;
    // She wakes once her points have gathered; a scene rebuilt after a step-down is already awake.
    if (!steppedDown && !formed) animator?.wake(FORM_SECONDS);
    let pausedForWindow = false, lastFreezeNote = -Infinity;
    // Whether the face was speaking at the last frame (the body's lean reads it before this frame's step).
    let faceTalking = false;
    // The pointer against the face: between its eyes, or near it (pointerNear).
    const nearTracker = createNearTracker();
    // Where the pointer is on the layer, CSS pixels; null when it left.
    let pointerAt: { x: number; y: number } | null = null;
    // A key, a click or a wheel since the last frame: the person is there, she does not fall asleep.
    let active = false;
    // Away this long (the app hidden), she wakes again when it comes back.
    let hiddenAt = -1;
    const spectrum = new Uint8Array(128);
    // The music on the board (doc 180 §39): its rhythm, and where the window that plays it is.
    const beats = createBeatTracker();
    let musicBins = new Uint8Array(1024);
    let playsAt: { x: number; y: number } | null = null, playsAtRead = -Infinity;
    // A window arrived since the last frame.
    let roused = false;
    // A window that just arrived, read where it is once it is laid out (the canvas measures a new window two
    // frames on): her eyes go to it a moment later (doc 180 §47). The last one read, by its arrival time.
    // The window that arrived last, read where it is once laid out (brainCues createOrientReader).
    const orientReader = createOrientReader();
    // The words there when the loop last (re)started: said or written while she was not drawn (reduced
    // motion, the window hidden), they are no new words when she comes back. Held by their identity, not
    // compared in time: a note and a restart can fall on the same clock reading.
    let staleWordsAt: number | null = null;
    let orient: { x: number; y: number; at: number } | null = null;
    /** What she hears of the music this frame; null when none plays. */
    const hearMusic = (dt: number, now: number): MusicHeard | null => {
      const src = musicPlaying();
      if (!src) return null;
      let onset = false, energy = 0, bpm: number | null = null;
      if (src.analyser) {
        if (musicBins.length !== src.analyser.frequencyBinCount) musicBins = new Uint8Array(src.analyser.frequencyBinCount);
        src.analyser.getByteFrequencyData(musicBins);
        ({ onset, energy, bpm } = beats.step(dt, musicBins, src.analyser.context.sampleRate / src.analyser.fftSize));
      }
      // The window's place, read twice a second: a layout read per frame for a glance is too much.
      if (now - playsAtRead > 500) {
        playsAtRead = now;
        const r = src.widgetId ? findWindow(src.widgetId)?.getBoundingClientRect() : null;
        const box = host.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0 && box.width > 0 && box.height > 0) {
          const g = gazeTarget((r.left + r.width / 2 - box.left) / box.width, (r.top + r.height / 2 - box.top) / box.height);
          playsAt = { x: g.ry / GAZE_RY, y: -g.rx / GAZE_RX };
        } else playsAt = null;
      }
      return { onset, energy, bpm, at: playsAt };
    };
    // Regions whose windows are open on the board: lit steady, read twice a second.
    let connected = new Array<number>(start0.act.length).fill(0);
    let connectedAt = -1;
    const gaze = { ry: 0, rx: 0 };
    let gazeGoal = { ry: 0, rx: 0 };
    let holds: Hold[] = [];
    // The cues (brainCues): the picture shown last, before the gaze and any
    // light (where a swing starts from), the swing in progress, the regions
    // flashing, the comets in flight.
    let lastView: TourView = { ...heading, act: new Array<number>(start0.act.length).fill(0) };
    let turn: Turn | null = null;
    let pulses: Pulse[] = [];
    let volleys: Volley[] = [];
    let volleySeed = 1;
    let cometsDrawn = false;
    // With reduced motion: the regions a cue lit on the still picture, and the
    // timer that puts them out.
    let stillLit: number[] | null = null;
    let stillTimer: ReturnType<typeof setTimeout> | null = null;
    const comets = createCometLayer(host);
    comets?.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1);
    let fps: number | null = null;
    let windowStart = -1;
    let windowFrames = 0;
    const windows: number[] = [];
    let logged = false;
    // What the still picture and the status line last showed: neither is
    // redone when a notification changes nothing (a pan fires one per frame).
    let drawnStill = false;
    let publishedKey = '';

    const publish = () => {
      const paused = !still && !running;
      const key = `${fps}|${still}|${paused}`;
      if (key === publishedKey) return;
      publishedKey = key;
      putStatus({ state: 'running', tier: scene.tier, reason, gpu: scene.gpu, fps, still, paused });
    };
    const drawStill = () => {
      const view = stillView();
      scene.render({ ...view, act: stillLit ?? view.act, form: 1, all: STILL_ALL }, 0);
      drawnStill = true;
    };

    /** Comets: each window's box read once per frame, in this layer's pixels. */
    const flyComets = () => {
      if (!comets) return;
      if (volleys.length === 0) {
        if (cometsDrawn) { comets.clear(); cometsDrawn = false; }
        return;
      }
      const hostBox = host.getBoundingClientRect();
      const boxes = new Map<string, Rect | null>();
      const rectOf = (target: string): Rect | null => {
        const known = boxes.get(target);
        if (known !== undefined) return known;
        const r = findWindow(target)?.getBoundingClientRect();
        const rect = r && r.width > 0 && r.height > 0
          ? { left: r.left - hostBox.left, top: r.top - hostBox.top, width: r.width, height: r.height }
          : null;
        boxes.set(target, rect);
        return rect;
      };
      volleys = stepVolleys(volleys, life, target => rectOf(target) !== null);
      comets.draw(volleys, life, { colors: colors.engines, glow: colors.glow, day: scene.mode === 'day', strength: intensityRef.current }, region => scene.project(region), rectOf);
      cometsDrawn = true;
    };

    /** A cue on the still picture: its regions lit, for a few seconds. */
    const lightStill = (regions: number[]) => {
      // Hidden or behind a fullscreen window: nobody sees it, as in motion.
      if (regions.length === 0 || contextLost || document.hidden || !onScreen()) return;
      stillLit = stillLight(regions);
      drawStill();
      if (stillTimer) clearTimeout(stillTimer);
      stillTimer = setTimeout(() => {
        stillTimer = null;
        stillLit = null;
        if (still && !contextLost && !disposed) drawStill();
      }, STILL_CUE_S * 1000);
    };

    // One line per cue in the main log (`logs.note`: the renderer's console
    // reaches no file): what arrived and what the brain did with it.
    const applyCue = (plan: CuePlan, what: string) => {
      const verdict = plan.turnTo === null && plan.pulse.length === 0 && plan.volleys.length === 0 ? 'no engine'
        : still ? 'still picture' : !running ? 'loop stopped' : 'played';
      window.mnemo?.logs?.note?.(`[brain] cue ${what}: ${verdict} (turn ${plan.turnTo ?? '-'}, pulse [${plan.pulse.join(',')}], comets ${plan.volleys.map(v => `${v.count}→${v.target}`).join(' ') || '-'})`);
      if (plan.turnTo === null && plan.pulse.length === 0 && plan.volleys.length === 0) return;
      if (still) { lightStill(plan.pulse); return; }
      // Hidden, behind a fullscreen window, or without a context: nobody sees it.
      if (!running) return;
      if (plan.turnTo !== null) turn = startTurn(lastView, plan.turnTo, life, views.regions);
      for (const region of plan.pulse) { pulses.push({ region, start: life }); holds.push({ region, start: life, hold: CUE_HOLD_S }); }
      // Turn first, then light, then comets: the window's own loading fills the turn.
      const leave = plan.turnTo !== null ? life + TURN_S * COMETS_AFTER_TURN : life;
      for (const v of plan.volleys) volleys.push(makeVolley(v.region, v.target, v.count, leave, volleySeed++));
      if (volleys.length > MAX_VOLLEYS) volleys = volleys.slice(-MAX_VOLLEYS);
    };

    const measure = (now: number) => {
      if (windowStart < 0) { windowStart = now; windowFrames = 0; return; }
      windowFrames++;
      const elapsed = (now - windowStart) / 1000;
      if (elapsed < FPS_WINDOW_S) return;
      fps = windowFrames / elapsed;
      windowStart = now;
      windowFrames = 0;
      windows.push(fps);
      if (windows.length > STEP_DOWN_WINDOWS) windows.shift();
      publish();
      if (!logged) {
        logged = true;
        window.mnemo?.logs?.note?.(`[brain] tier=${scene.tier} (${reason}) fps=${Math.round(fps)} gpu=${scene.gpu ?? 'unknown'}`);
      }
      if (shouldStepDown(quality, scene.tier, windows)) {
        console.info(`[brain] ${STEP_DOWN_WINDOWS} windows under ${STEP_DOWN_FPS} fps (last ${Math.round(fps)}): stepping down to lite`);
        setSteppedDown(true);
      }
    };

    /** A window being dragged gets the frame (true while one is); a skipped frame is not a slow one. */
    const yieldToDrag = (now: number): boolean => {
      if (document.body.classList.contains('mnemo-widget-interacting')) {
        if (!pausedForWindow) { pausedForWindow = true; window.mnemo?.logs?.note?.('[brain] paused while a window moves'); }
        last = now;
        windowStart = -1;
        return true;
      }
      pausedForWindow = false;
      return false;
    };

    /** A frame that came this late is a freeze someone saw: journaled (a few per minute at most), so it can be traced. */
    const noteFreeze = (now: number) => {
      const gap = now - last;
      if (running && gap > FREEZE_MS && !document.hidden && now - lastFreezeNote > FREEZE_NOTE_EVERY_MS) {
        lastFreezeNote = now;
        window.mnemo?.logs?.note?.(`[brain] frame gap ${Math.round(gap)} ms (shape=${shape}, life=${life.toFixed(1)} s)`);
      }
    };

    /** Where the brain faces before the gaze: a swing in progress, or back to the person once nothing is lit. */
    const steerHeading = (dt: number) => {
      if (turn) {
        // A swing moves the heading to the region, then the brain rests there.
        const t = turnFrame(turn, life).view;
        heading = { ry: t.ry, rx: t.rx, cam: t.cam };
        if (life - turn.start >= TURN_S) turn = null;
      } else if (holds.length === 0) {
        // Nothing lit by a cue any more: back to facing the person.
        heading.ry = settle(heading.ry, frontNear(heading.ry), dt, FRONT_RETURN_S);
        heading.rx = settle(heading.rx, views.front.rx, dt, FRONT_RETURN_S);
        heading.cam = settle(heading.cam, views.front.cam, dt, FRONT_RETURN_S);
      }
      if (holds.length > 0) holds = liveHolds(holds, life);
    };

    /** The regions whose windows are open on the board, read again twice a second. */
    const readConnected = () => {
      if (life - connectedAt >= CONNECTED_EVERY_S) {
        connectedAt = life;
        connected = connected.map(() => 0);
        document.querySelectorAll<HTMLElement>('[data-widget-id]').forEach(el => {
          const engine = engineOfBoardId(el.dataset.widgetId ?? '');
          if (engine) connected[regionOfEngine(engine)] = CONNECTED_LIGHT;
        });
      }
    };

    /** The body's lean towards the pointer, settled this frame. */
    const followGaze = (dt: number) => {
      // A face whose gaze is off stays facing: its body no longer leans towards the pointer either.
      // Her gaze off, or speaking (she faces the person): the body no longer leans to the pointer either.
      const goal = animator && (!lifeRef.current.gaze || faceTalking) ? { ry: 0, rx: 0 } : gazeGoal;
      gaze.ry = headTurn < 1 ? settle(gaze.ry, goal.ry * headTurn, dt, GAZE_FOLLOW_S / headTurn) : follow(gaze.ry, goal.ry, dt);
      gaze.rx = headTurn < 1 ? settle(gaze.rx, goal.rx * headTurn, dt, GAZE_FOLLOW_S / headTurn) : follow(gaze.rx, goal.rx, dt);
    };

    /** The face's own life this frame (her voice, the pointer, a window that arrived, the music); none on a brain. */
    const stepFace = (now: number, dt: number) => {
      const lv = lifeRef.current;
      // The pointer between her eyes, or near her face, as last drawn.
      const eyes = animator && lv.gaze && pointerAt ? scene.projectEyes() : null;
      const { between, near } = nearTracker.step(pointerAt, eyes, dt);
      // The window that arrived, once laid out: where it is, in the face's look units.
      if (animator) orient = orientReader.step(now, id => {
        // The window first: while it is not there, the layer's box is not read either.
        const r = findWindow(id)?.getBoundingClientRect();
        if (!r || r.width <= 0 || r.height <= 0) return null;
        const box = host.getBoundingClientRect();
        return box.width > 0 && box.height > 0
          ? lookGoalAt((r.left + r.width / 2 - box.left) / box.width, (r.top + r.height / 2 - box.top) / box.height)
          : null;
      });
      const hearingIn = faceHearingInput();
      const face = animator?.step(dt, {
        voice: lv.voice ? getTtsLevel() : 0,
        spectrum: lv.voice && getTtsSpectrum(spectrum) ? spectrum : null,
        lookGoal: lv.gaze ? lookGoal : { x: 0, y: 0 },
        motion: !still,
        gestures: lv.expressions,
        gaze: lv.gaze,
        between,
        active,
        ...(near ? { near } : {}),
        // A sentence said now, not one left from before the face appeared.
        sentence: lv.voice ? freshSentence(getSpokenSentence(), now) : null,
        // An answer being written: until she speaks it, she thinks (searching her memory for the orb's).
        thinking: assistantThought(),
        // Someone's voice: she listens, and does not yawn; the person speaking TO her: she listens as a
        // listener does (doc 180 §46); their fresh words: she mirrors their tone.
        ...hearingIn,
        words: hearingIn.words && hearingIn.words.at !== staleWordsAt ? hearingIn.words : null,
        // Music on the board: she listens to it too.
        music: animator ? hearMusic(dt, now) : null,
        roused,
        orient,
      });
      roused = false;
      faceTalking = face?.talking ?? false;
      active = false;
      return face;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (yieldToDrag(now)) return;
      noteFreeze(now);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      life += dt;
      clock += dt * speedRef.current;
      steerHeading(dt);
      readConnected();
      const cued = holdLight(holds, life);
      const view: TourView = { ...heading, act: cued.map((a, i) => Math.max(a, connected[i] ?? 0)) };
      lastView = view;
      followGaze(dt);
      const face = stepFace(now, dt);
      if (pulses.length > 0) pulses = livePulses(pulses, life);
      const lit = pulses.length > 0 ? withLight(view, pulseLight(pulses, life)) : view;
      const k = intensityRef.current;
      // The brain's own turn, on top of the heading and the gaze (the onboarding's gyro).
      const turnOwn = spinRef.current ? spinOffset(spinRef.current, life) : null;
      const shown = { ...lit, act: lit.act.map(a => a * k), ry: lit.ry + gaze.ry + (turnOwn?.ry ?? 0), rx: lit.rx + gaze.rx + (turnOwn?.rx ?? 0) };
      scene.render({ ...shown, form: formation(life), all: AMBIENT_ALL, ...(face ? { face } : {}) }, clock);
      if (probeLeft > 0) { probeLeft--; notePixel(); }
      flyComets();
      // The forming frames pay the shader compile and the buffer upload: they
      // never count towards the frame rate.
      if (life >= FORM_SECONDS) measure(now);
    };

    const stop = () => {
      if (!running) return;
      running = false;
      cancelAnimationFrame(raf);
      raf = 0;
      // A comet resumed a minute later would land on a board that moved on.
      volleys = [];
      if (cometsDrawn) { comets?.clear(); cometsDrawn = false; }
    };

    const sync = () => {
      if (disposed || contextLost) return;
      const want = !still && !document.hidden && onScreen();
      if (want && !running) {
        running = true;
        last = performance.now();
        staleWordsAt = faceHearingInput(last).words?.at ?? null;
        windowStart = -1;
        raf = requestAnimationFrame(frame);
      } else if (!want) {
        stop();
      }
      if (still && !drawnStill) drawStill();
      if (!still) drawnStill = false;
      publish();
    };

    const ro = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          // The pixel ratio is read again: a window moved to another screen changes it.
          scene.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1);
          comets?.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1);
          publishZone();
          if (still && !contextLost) drawStill();
        })
      : null;
    ro?.observe(host);
    // The middle the brain occupies: windows the camera flies to are framed
    // beside it (canvasPan, doc 173 §8.2). Read again on each resize.
    const publishZone = () => {
      const b = host.getBoundingClientRect();
      if (b.width <= 0 || b.height <= 0) { putZone(null); return; }
      const w = b.width * BRAIN_ZONE_W, h = b.height * BRAIN_ZONE_H;
      putZone({ x: b.left + (b.width - w) / 2, y: b.top + (b.height - h) / 2, w, h });
    };
    publishZone();
    // A face takes the plane's double click for its grimace: the board does not travel on it.
    putFaceOnPlane(animator !== null);
    const onVisibility = () => {
      if (document.hidden) hiddenAt = performance.now();
      else if (hiddenAt >= 0 && performance.now() - hiddenAt >= REWAKE_AFTER_MS) animator?.wake(0);
      if (!document.hidden) hiddenAt = -1;
      sync();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const unsubscribePlane = subscribePlaneLookable(sync);
    const onReduce = (e: MediaQueryListEvent) => {
      still = e.matches;
      // A region a cue lit on the still picture belongs to that picture only.
      if (stillTimer) { clearTimeout(stillTimer); stillTimer = null; }
      stillLit = null;
      scene.setMotion(!still);
      sync();
    };
    reduceMq?.addEventListener?.('change', onReduce);
    // The theme, and the board's own ground colour (Appearance › Colours, set on the root's style):
    // re-read on either, applied only when a colour really changed.
    let colorsKey = JSON.stringify(colors);
    const themeObserver = new MutationObserver(() => {
      const next = readColors();
      const key = JSON.stringify(next.colors);
      if (key === colorsKey && next.shows === showsThrough) return;
      colorsKey = key;
      colors = next.colors;
      if (next.shows !== showsThrough) { showsThrough = next.shows; putThrough(showsThrough); }
      scene.setColors(colors);
      if (still && !contextLost) drawStill();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', BOARD_IMAGE_ATTR] });

    // The GPU can take the context back (driver reset, too many contexts).
    // preventDefault() asks for it to be restored; until then nothing is drawn
    // and the settings say WebGL is unavailable instead of "running".
    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      stop();
      console.warn('[brain] WebGL context lost, waiting for it to come back');
      setNoWebgl(true);
      putStatus({ state: 'no-webgl' });
    };
    const onContextRestored = () => {
      console.info('[brain] WebGL context restored, building the brain again');
      setGeneration(g => g + 1);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const onWindowsOpened = (e: Event) => {
      const opened = readOpened((e as CustomEvent).detail);
      // A window arriving pulls her out of the music, if she was in it (doc 180 §40).
      if (opened.length > 0) roused = true;
      const first = opened[0];
      if (first) orientReader.arrived(first.id, performance.now());
      applyCue(planOpenCue(opened), `opened ${opened.map(w => w.pluginId ?? w.id).join(',')}`);
    };
    const onMemoryServed = (e: Event) => {
      const d = (e as CustomEvent<{ widgetId?: unknown; memory?: unknown; images?: unknown }>).detail;
      if (!d || typeof d.widgetId !== 'string') return;
      const served = { widgetId: d.widgetId, memory: Number(d.memory) || 0, images: Number(d.images) || 0 };
      applyCue(planMemoryCue(served), `memory ${served.memory}+${served.images} in ${served.widgetId}`);
    };
    window.addEventListener(BOARD_WINDOWS_OPENED_EVENT, onWindowsOpened);
    window.addEventListener(MEMORY_SERVED_EVENT, onMemoryServed);

    // The gaze: where the pointer is over the layer. Left alone, it comes back to the middle.
    const onPointerMove = (e: PointerEvent) => {
      const box = host.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return;
      gazeGoal = gazeTarget((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
      lookGoal = { x: gazeGoal.ry / GAZE_RY, y: -gazeGoal.rx / GAZE_RX };
      pointerAt = { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const onPointerLeave = () => { gazeGoal = { ry: 0, rx: 0 }; lookGoal = { x: 0, y: 0 }; pointerAt = null; };
    // A click on the empty plane (not a pan, not a window, not the chrome): a wave on a figure;
    // on a face, a grimace on a double click (planeClickCue).
    let press: { x: number; y: number; t: number } | null = null;
    let lastClick: CanvasClick | null = null;
    const onPlane = (e: PointerEvent): boolean => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el || el.closest('[data-widget-id], button, a, input, textarea, select, [role="menu"], [role="dialog"], nav')) return false;
      const box = host.getBoundingClientRect();
      return e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    };
    const onPointerDown = (e: PointerEvent) => {
      active = true;
      press = e.button === 0 && onPlane(e) ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    };
    const onPresence = () => { active = true; };
    const onPointerUp = (e: PointerEvent) => {
      const p = press;
      press = null;
      if (!p || still || !running) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_MAX_PX || performance.now() - p.t > CLICK_MAX_MS) return;
      const click: CanvasClick = { t: performance.now(), x: e.clientX, y: e.clientY };
      const double = lastClick !== null && isDoubleClick(lastClick, click);
      lastClick = double ? null : click;
      const cue = planeClickCue(animator !== null, double);
      if (cue === 'wave') {
        holds.push(...waveHolds(life));
        window.mnemo?.logs?.note?.('[brain] cue click on the plane: wave');
      } else if (cue === 'grimace' && animator) {
        const pulled = animator.grimace();
        window.mnemo?.logs?.note?.(pulled ? `[brain] cue double click on the face: ${pulled}` : '[brain] cue double click on the face: ignored, still pulling one');
      }
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    window.addEventListener('keydown', onPresence, { capture: true, passive: true });
    window.addEventListener('wheel', onPresence, { capture: true, passive: true });
    window.addEventListener('pointerup', onPointerUp, { capture: true, passive: true });
    // A press the browser cancelled (a touch turned into a scroll) is no click.
    const onPointerCancel = () => { press = null; };
    window.addEventListener('pointercancel', onPointerCancel, { capture: true, passive: true });

    sync();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      themeObserver.disconnect();
      unsubscribePlane();
      document.removeEventListener('visibilitychange', onVisibility);
      reduceMq?.removeEventListener?.('change', onReduce);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener(BOARD_WINDOWS_OPENED_EVENT, onWindowsOpened);
      window.removeEventListener(MEMORY_SERVED_EVENT, onMemoryServed);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('keydown', onPresence, { capture: true });
      window.removeEventListener('wheel', onPresence, { capture: true });
      window.removeEventListener('pointerup', onPointerUp, { capture: true });
      window.removeEventListener('pointercancel', onPointerCancel, { capture: true });
      if (stillTimer) clearTimeout(stillTimer);
      putZone(null);
      putFaceOnPlane(false);
      comets?.dispose();
      scene.dispose();
      canvas.remove();
      putStatus({ state: 'off' });
    };
  }, [quality, steppedDown, generation, shape, portrait, trueColor, arcsOn, formed, secondary, probe, offPlane, overWallpaper]);

  return (
    <div
      ref={hostRef}
      aria-hidden
      // The mark globals.css reads on the layer around this host to blend it over the board.
      data-through-wallpaper={through && !noWebgl ? '' : undefined}
      // No ground of its own without WebGL (an empty rectangle), nor when the
      // board's wallpaper shows through: the layer is blended over it.
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: noWebgl || through ? 'transparent' : 'var(--brain-ground)' }}
    />
  );
}
