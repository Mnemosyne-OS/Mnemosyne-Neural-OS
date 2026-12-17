// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarStage — the Avatar Studio's live scene (doc 181 §5): the avatar's face
 * in particles, large, alive, following the pointer over the stage. A scene of
 * its own over createBrainScene and createFaceAnimator, never a second board
 * backdrop: that one registers with the board (its zone, its windows, its
 * comets).
 *
 * Its colours are the board's (`--brain-ground`, `--brain-base`, `--brain-glow`),
 * read from where the stage sits: in the Studio, the app's theme (doc 181 §14);
 * on the Sentinel screen, its own night (`.sn-stage`). They follow a theme
 * change while the stage is open. The rings around it are drawn by the Studio;
 * the stage only says what the face is doing.
 *
 * @module widgets/avatarStudio/AvatarStage
 */
import { useEffect, useRef, useState } from 'react';
import { createBrainScene } from '@mnemosyne_os/avatar/brainScene';
import { formation, resolveTier, tourView, AMBIENT_ALL, FORM_SECONDS } from '@mnemosyne_os/avatar/brainBackdropModel';
import { readBrainColors } from '../../canvas/brain/brainColors';
import { gazeTarget, settle, GAZE_FOLLOW_S, GAZE_RX, GAZE_RY } from '../../canvas/brain/brainCues';
import { SHAPE_VIEWS } from '@mnemosyne_os/avatar/brainShapes';
import { createFaceAnimator, type MoveId } from '@mnemosyne_os/avatar/faceAnimator';
import { createNearTracker } from '@mnemosyne_os/avatar/pointerNear';
import { isPortraitShape } from '@mnemosyne_os/avatar/portraitIds';
import { usePortraitMap } from '../../canvas/brain/usePortraitMap';
import type { PortraitFigure } from '@mnemosyne_os/avatar/portraitFigure';
import { getSpokenSentence, getTtsLevel, getTtsSpectrum } from '../chat/ttsAudio';
import { faceHearingInput } from '../../../lib/userVoice';
import { assistantThought } from '../../../lib/assistantThinking';
import type { AiFaceConfig } from '../../../theme/aiFaceConfig';
import { useI18n } from '../../../i18n/useI18n';
import InfinityLoader from '../../shell/InfinityLoader';

/** What the Studio asks the face to do. */
export type StageAsk = { kind: 'move'; id: MoveId } | { kind: 'wake' };
/** An ask, numbered: `n` grows with each one, so the same move twice plays twice. */
export type StageCue = StageAsk & { n: number };

/** What the face is doing, for the HUD. */
export interface StageState {
  talking: boolean;
  /** The last move it played, its own or asked. */
  move: MoveId | null;
  /** No WebGL: the stage cannot draw. */
  noWebgl: boolean;
}

interface AvatarStageProps {
  face: AiFaceConfig;
  /** A face of one's own; null for a built-in one. */
  figure: PortraitFigure | null;
  cue: StageCue | null;
  onState?: (s: StageState) => void;
  /**
   * Where the face looks, set from outside (Sentinel: the motion the camera
   * saw, doc 152 §21.5): -1..1 each, x towards the stage's right, y up. Read
   * every frame; while it holds a value it wins over the pointer.
   */
  lookRef?: { readonly current: { x: number; y: number } | null };
}

/** The stage frames the head whole, with a margin: the board's framing, drawn back this much. */
const STAGE_CAM = 1.25;
/** A sentence older than this (ms) is not being said any more. */
const SENTENCE_FRESH_MS = 8000;
/**
 * A look from outside (the guard's camera) arrives in steps, one sample every 200 ms across
 * windows: smoothed over this long (seconds) before the eyes, which would otherwise jump at each
 * step (doc 180 §45: a slow thing outside is followed smoothly, measured at 0.4 units a second).
 */
const OUTER_LOOK_S = 0.15;

export function AvatarStage({ face, figure, cue, onState, lookRef }: AvatarStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const outerLook = useRef(lookRef);
  outerLook.current = lookRef;
  const cueRef = useRef<StageCue | null>(null);
  const handleRef = useRef<{ cue: (c: StageCue) => void } | null>(null);
  const onStateRef = useRef(onState);
  onStateRef.current = onState;
  const [noWebgl, setNoWebgl] = useState(false);
  // The scene has drawn its first frame: until then the stage says it is loading.
  const [drawn, setDrawn] = useState(false);
  const { t } = useI18n();

  // The figure the scene is built for: a new face builds a new scene (its points gather again).
  const shape = isPortraitShape(face.face) ? face.face : 'woman';
  const sceneKey = `${figure ? `custom:${face.face}` : shape}|${face.colors}|${face.arcs}`;
  const lifeRef = useRef(face);
  lifeRef.current = face;
  // A free face's map is fetched before its scene is built (doc 180 §27); a face of one's own carries its own.
  const mapState = usePortraitMap(!figure && isPortraitShape(face.face) ? face.face : null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || face.face === 'none' || mapState !== 'ready') return;
    setDrawn(false);
    const build = (): (() => void) => {
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
      host.appendChild(canvas);
      const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const scene = createBrainScene(canvas, {
        pickTier: gpu => resolveTier('auto', gpu).tier,
        colors: readBrainColors(host),
        shape,
        ...(figure ? { portrait: figure } : {}),
        trueColor: face.colors === 'photo',
        arcs: face.arcs,
        motion: !reduce,
        width: host.clientWidth,
        height: host.clientHeight,
        pixelRatio: window.devicePixelRatio || 1,
      });
      if (!scene) {
        setNoWebgl(true);
        onStateRef.current?.({ talking: false, move: null, noWebgl: true });
        return () => { canvas.remove(); };
      }
      setNoWebgl(false);

      const views = SHAPE_VIEWS[shape];
      const rig = figure?.face ?? views.face;
      let move: MoveId | null = null, talking = false;
      const report = () => onStateRef.current?.({ talking, move, noWebgl: false });
      const animator = rig ? createFaceAnimator(Math.random, { ears: rig.ears === true, ...(rig.species ? { species: rig.species } : {}), ...(rig.earRange ? { earRange: rig.earRange } : {}), onMove: id => { move = id; report(); } }) : null;
      animator?.wake(FORM_SECONDS);
      const act = tourView(0).act.map(() => 0);
      const gaze = { ry: 0, rx: 0 };
      let gazeGoal = { ry: 0, rx: 0 }, lookGoal = { x: 0, y: 0 };
      // The look from outside, smoothed (OUTER_LOOK_S); whether one was there last frame.
      let watchedX = 0, watchedY = 0, watched = false;
      // The last raw sample of that look: a new one that moved is someone there (presence).
      let rawX = 0, rawY = 0;
      let pointerAt: { x: number; y: number } | null = null;
      const near = createNearTracker();
      const spectrum = new Uint8Array(128);
      const headTurn = views.turn ?? 1;
      let life = 0, last = 0, raf = 0, drawnOnce = false;

      handleRef.current = {
        cue: c => {
          if (c.kind === 'wake') { animator?.wake(0); move = null; }
          else { animator?.express(c.id); move = c.id; }
          report();
        },
      };

      /** The look from outside this frame, followed; true when its new sample moved. */
      const followOuterLook = (outer: { x: number; y: number } | null, dt: number): boolean => {
        // A new sample that moved: the person is there, as a moving pointer says it (the smoothed look moves
        // too little a frame to count, OUTER_LOOK_S).
        const moved = outer !== null && watched && (Math.abs(outer.x - rawX) > 0.002 || Math.abs(outer.y - rawY) > 0.002);
        if (outer) { rawX = outer.x; rawY = outer.y; }
        if (outer) {
          // Smoothed from its first sample on (OUTER_LOOK_S); a new watch starts where the camera looks.
          if (!watched) { watchedX = outer.x; watchedY = outer.y; }
          watchedX = settle(watchedX, outer.x, dt, OUTER_LOOK_S);
          watchedY = settle(watchedY, outer.y, dt, OUTER_LOOK_S);
          // The same mapping as a pointer at that spot of the stage: x right, y up.
          gazeGoal = gazeTarget((watchedX + 1) / 2, (1 - watchedY) / 2);
          lookGoal = { x: gazeGoal.ry / GAZE_RY, y: -gazeGoal.rx / GAZE_RX };
        }
        watched = outer !== null;
        return moved;
      };

      /** What the face is handed this frame: what she hears, sees, says, and how alive she may be. */
      const faceInput = (
        lv: AiFaceConfig, now: number, said: ReturnType<typeof getSpokenSentence>, outer: { x: number; y: number } | null,
        moved: boolean, between: ReturnType<typeof near.step>['between'], closeBy: ReturnType<typeof near.step>['near'],
      ) => ({
        voice: lv.voice ? getTtsLevel() : 0,
        spectrum: lv.voice && getTtsSpectrum(spectrum) ? spectrum : null,
        lookGoal: lv.gaze ? lookGoal : { x: 0, y: 0 },
        motion: !reduce,
        gestures: lv.expressions,
        gaze: lv.gaze,
        between,
        ...(closeBy ? { near: closeBy } : {}),
        sentence: lv.voice && said && now - said.at < SENTENCE_FRESH_MS ? said : null,
        // An answer awaited: until she speaks it, she thinks (doc 180 §44).
        thinking: assistantThought(),
        // Someone's voice: she listens, and does not yawn; the person speaking TO her: she listens as a
        // listener does (doc 180 §46); their fresh words: she mirrors their tone.
        ...faceHearingInput(),
        // A look from outside (the guard's camera, doc 152): she watches it, no look away, no voice pulls her eyes.
        watching: outer !== null,
        ...(moved ? { active: true } : {}),
      });

      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
        last = now;
        life += dt;
        const lv = lifeRef.current;
        const outer = outerLook.current?.current ?? null;
        const moved = followOuterLook(outer, dt);
        gaze.ry = settle(gaze.ry, (talking || !lv.gaze ? 0 : gazeGoal.ry) * headTurn, dt, GAZE_FOLLOW_S / headTurn);
        gaze.rx = settle(gaze.rx, (talking || !lv.gaze ? 0 : gazeGoal.rx) * headTurn, dt, GAZE_FOLLOW_S / headTurn);
        const eyes = animator && lv.gaze && pointerAt ? scene.projectEyes() : null;
        const { between, near: closeBy } = near.step(pointerAt, eyes, dt);
        const said = getSpokenSentence();
        const f = animator?.step(dt, faceInput(lv, now, said, outer, moved, between, closeBy));
        if (f && f.talking !== talking) { talking = f.talking; report(); }
        scene.render({ ...views.front, cam: views.front.cam * STAGE_CAM, act, ry: views.front.ry + gaze.ry, rx: views.front.rx + gaze.rx, form: formation(life), all: AMBIENT_ALL, ...(f ? { face: f } : {}) }, life);
        if (!drawnOnce) { drawnOnce = true; setDrawn(true); }
      };
      raf = requestAnimationFrame(frame);

      const onMove = (e: PointerEvent) => {
        const box = host.getBoundingClientRect();
        if (box.width <= 0 || box.height <= 0) return;
        gazeGoal = gazeTarget((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
        lookGoal = { x: gazeGoal.ry / GAZE_RY, y: -gazeGoal.rx / GAZE_RX };
        pointerAt = { x: e.clientX - box.left, y: e.clientY - box.top };
      };
      const onLeave = () => { gazeGoal = { ry: 0, rx: 0 }; lookGoal = { x: 0, y: 0 }; pointerAt = null; };
      // A double click on her face: a grimace, as on the board (doc 180 §36).
      const onDouble = () => {
        const pulled = animator?.grimace();
        if (!pulled) return;
        move = pulled;
        report();
      };
      host.addEventListener('pointermove', onMove, { passive: true });
      host.addEventListener('pointerleave', onLeave);
      host.addEventListener('dblclick', onDouble);
      const ro = new ResizeObserver(() => scene.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1));
      ro.observe(host);
      // The theme changed while the stage is open: its colours follow, as the board's do
      // (BrainBackdrop), applied only when one really changed.
      let colorsKey = JSON.stringify(readBrainColors(host));
      const themeObserver = new MutationObserver(() => {
        const next = readBrainColors(host);
        const key = JSON.stringify(next);
        if (key === colorsKey) return;
        colorsKey = key;
        scene.setColors(next);
      });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
      report();

      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        themeObserver.disconnect();
        host.removeEventListener('pointermove', onMove);
        host.removeEventListener('pointerleave', onLeave);
        host.removeEventListener('dblclick', onDouble);
        handleRef.current = null;
        scene.dispose();
        canvas.remove();
      };
    };
    // Built once the stage has painted its loading line: compiling the scene's shader holds the
    // main thread ~300 ms (measured 2026-10-28, doc 181 §11.7), and a line painted after that
    // block is never seen. A frame, then a task: the build runs after that frame's paint.
    let stop: (() => void) | null = null;
    let wait = 0;
    const painted = requestAnimationFrame(() => { wait = window.setTimeout(() => { stop = build(); }, 0); });
    return () => {
      cancelAnimationFrame(painted);
      clearTimeout(wait);
      stop?.();
    };
    // The scene is rebuilt only when what it is built from changes; the life switches are read live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneKey, figure, mapState]);

  // A cue from the Studio, played once.
  useEffect(() => {
    if (!cue || cue === cueRef.current) return;
    cueRef.current = cue;
    handleRef.current?.cue(cue);
  }, [cue]);

  // Its map on its way, or its scene not drawn yet: the stage says so (doc 181 §11.7).
  const waiting = !noWebgl && face.face !== 'none' && (mapState === 'loading' || (mapState === 'ready' && !drawn));
  return (
    <>
      <div
        ref={hostRef}
        data-testid="avatar-stage"
        data-state={noWebgl ? 'no-webgl' : face.face === 'none' ? 'empty' : mapState !== 'ready' ? mapState : drawn ? 'live' : 'loading'}
        style={{ position: 'absolute', inset: 0 }}
      />
      {waiting && (
        <div className="as-empty as-wait" role="status">
          <span aria-hidden><InfinityLoader size={56} /></span>
          <span>{t('avatarStudio.stageLoading')}</span>
        </div>
      )}
      {!noWebgl && face.face !== 'none' && mapState === 'error' && <div className="as-empty" role="alert">{t('avatarStudio.stageError')}</div>}
    </>
  );
}
