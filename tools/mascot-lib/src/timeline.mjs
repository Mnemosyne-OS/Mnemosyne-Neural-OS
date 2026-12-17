/**
 * Deterministic multi-track timeline & scenario sequencer for MnemoMascots.
 * Supports simultaneous character tracks (V1, V2, V+...), timed FX overlay/weather clips,
 * procedural animated backdrops, continuous placement tweening, per-clip lip-sync speech bubbles,
 * JSON save/load, and JS snippet generation.
 *
 * @module mascot-lib/timeline
 */

import { MASCOTS, STAGE_WORD_MAX } from './catalog.mjs';
import { clamp, easeOutBack, easeOutCubic, lerp } from './motion.mjs';
import { resolvePalette } from './palettes.mjs';
import { computeSceneShake, drawSceneBackgroundCropped, drawSceneFxClip } from './backgrounds.mjs';
import { drawStageProp } from './props.mjs';
import { normalizeMix, normalizeMusicTrack } from './musicAudio.mjs';

const CLI_IDS = new Set(MASCOTS.filter((m) => m.family === 'cli').map((m) => m.id));
const HUMAN_IDS = new Set(MASCOTS.filter((m) => m.family === 'human').map((m) => m.id));

export const VIDEO_FORMATS = [
  { id: '16:9', label: '16:9 Paysage', previewW: 960, previewH: 540, exportW: 1280, exportH: 720 },
  { id: '9:16', label: '9:16 Short', previewW: 540, previewH: 960, exportW: 720, exportH: 1280 },
  { id: '1:1', label: '1:1 Carré', previewW: 720, previewH: 720, exportW: 1080, exportH: 1080 },
];

export const VIDEO_FORMAT_IDS = VIDEO_FORMATS.map((f) => f.id);

export function getVideoFormatMeta(formatId = '16:9') {
  return VIDEO_FORMATS.find((f) => f.id === formatId) ?? VIDEO_FORMATS[0];
}

export const SCENARIO_PRESETS = [
  {
    id: 'crash-to-ship',
    title: '🐛 Bug en Prod → Ship!',
    loop: true,
    background: 'terminal',
    tracks: [
      {
        id: 'v1',
        name: 'V1 · Krabo',
        clips: [
          {
            id: 'b1',
            start: 0,
            duration: 2.4,
            mascot: 'krab',
            style: 'cli-block',
            expression: 'panicked',
            prop: 'laptopFire',
            theme: 'kawaii',
            entrance: 'drop',
            signText: '500!',
            caption: 'npm run prod… OUPS !',
            autoTalk: true,
            stickerOutline: false,
            flipX: false,
            shadow: true,
            scale: 1,
            offsetX: 0,
            offsetY: 0,
          },
          {
            id: 'b2',
            start: 2.4,
            duration: 2.3,
            mascot: 'krab',
            style: 'cli-block',
            expression: 'confused',
            prop: 'coffee',
            theme: 'kawaii',
            entrance: 'none',
            signText: 'TRACE',
            caption: 'Respire. Lis le stacktrace.',
            autoTalk: false,
            stickerOutline: false,
            flipX: true,
            shadow: true,
            scale: 1,
            offsetX: -0.06,
            offsetY: 0,
          },
          {
            id: 'b3',
            start: 4.7,
            duration: 2.3,
            mascot: 'krab',
            style: 'cli-block',
            expression: 'eureka',
            prop: 'bulb',
            theme: 'kawaii',
            entrance: 'pop',
            signText: 'FIX!',
            caption: 'Trouvé ! Une virgule manquante.',
            autoTalk: true,
            stickerOutline: false,
            flipX: false,
            shadow: true,
            scale: 1.04,
            offsetX: 0.05,
            offsetY: 0,
          },
          {
            id: 'b4',
            start: 7.0,
            duration: 2.6,
            mascot: 'krab',
            style: 'cli-block',
            expression: 'excited',
            prop: 'none',
            theme: 'kawaii',
            entrance: 'pop',
            signText: 'SHIP!',
            caption: 'SHIPPED ! Zéro bug en prod !',
            autoTalk: true,
            stickerOutline: false,
            flipX: false,
            shadow: true,
            scale: 1.06,
            offsetX: 0,
            offsetY: 0,
          },
        ],
      },
    ],
    fxClips: [
      { id: 'fx1', start: 0, duration: 2.3, fx: 'fire' },
      { id: 'fx2', start: 7.0, duration: 2.5, fx: 'sparkles' },
    ],
    music: { trackId: 'arcade-loop', volume: 0.34, duckUnderVoice: true, muted: false },
  },
];

export function defaultStyleForMascot(mascotId) {
  if (CLI_IDS.has(mascotId)) return 'cli-block';
  if (HUMAN_IDS.has(mascotId)) return 'cinema';
  return 'cartoon';
}

/** How a clip's character travels from (offsetX, offsetY) to (toX, toY); anything else is read as 'smooth'. */
export const MOVE_STYLE_IDS = ['smooth', 'waddle', 'hop', 'dash'];
const MOVE_STYLES = new Set(MOVE_STYLE_IDS);

const LIGHT_KEY = /^l[123][xybcp]$/;

/**
 * A clip's own lights for a fur character (the stage's `l<n>x/y/b/c/p` keys), laid over the ones
 * of its sheet while the clip plays. Anything else is dropped; no light key at all gives null.
 */
export function normalizeClipLights(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!LIGHT_KEY.test(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = clamp(v, -2, 2);
    else if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

export function normalizeBeat(raw = {}, idx = 0, fallbackStart = 0) {
  const mascot = typeof raw.mascot === 'string' && raw.mascot.trim() ? raw.mascot.trim() : 'bip';
  const style =
    typeof raw.style === 'string' && raw.style.trim() ? raw.style.trim() : defaultStyleForMascot(mascot);
  const rawDur = Number(raw.duration);
  const duration = Number.isFinite(rawDur) ? clamp(Math.round(rawDur * 10) / 10, 0.3, 30) : 2.5;
  const rawStart = Number(raw.start);
  const start = Number.isFinite(rawStart) && rawStart >= 0 ? Math.round(rawStart * 100) / 100 : Math.round(fallbackStart * 100) / 100;
  const rawScale = Number(raw.scale);
  const scale = Number.isFinite(rawScale) ? clamp(rawScale, 0.45, 1.65) : 1;
  const rawOx = Number(raw.offsetX);
  const offsetX = Number.isFinite(rawOx) ? clamp(rawOx, -0.75, 0.75) : 0;
  const rawOy = Number(raw.offsetY);
  const offsetY = Number.isFinite(rawOy) ? clamp(rawOy, -0.38, 0.46) : 0;
  const rawToX = Number(raw.toX);
  const toX = raw.toX !== undefined && Number.isFinite(rawToX) ? clamp(rawToX, -0.75, 0.75) : offsetX;
  const rawToY = Number(raw.toY);
  const toY = raw.toY !== undefined && Number.isFinite(rawToY) ? clamp(rawToY, -0.38, 0.46) : offsetY;
  const rawToScale = Number(raw.toScale);
  const toScale = raw.toScale !== undefined && Number.isFinite(rawToScale) ? clamp(rawToScale, 0.45, 1.65) : scale;
  const moveStyle = typeof raw.moveStyle === 'string' && MOVE_STYLES.has(raw.moveStyle) ? raw.moveStyle : 'smooth';
  // A one-shot move of the character's own body (a 3D actor's jump, spin, dance…), started
  // `gestureAt` seconds into the clip; the app that draws the actor knows the names it plays.
  // Below 0 it started before the clip: the second half of a cut goes on with it (a clip lasts
  // 30 s at most, so does the shift)
  const gesture = typeof raw.gesture === 'string' && raw.gesture.trim() && raw.gesture.trim() !== 'none' ? raw.gesture.trim().slice(0, 24) : null;
  const rawGestureAt = Number(raw.gestureAt);
  const gestureAt = Number.isFinite(rawGestureAt) ? clamp(Math.round(rawGestureAt * 100) / 100, -30, 30) : 0;
  const lights = normalizeClipLights(raw.lights);

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `beat-${idx + 1}`,
    start,
    duration,
    end: Math.round((start + duration) * 1000) / 1000,
    mascot,
    style,
    expression: typeof raw.expression === 'string' && raw.expression.trim() ? raw.expression.trim() : 'happy',
    prop: typeof raw.prop === 'string' && raw.prop.trim() ? raw.prop.trim() : 'none',
    theme: typeof raw.theme === 'string' && raw.theme.trim() ? raw.theme.trim() : 'kawaii',
    entrance: typeof raw.entrance === 'string' && raw.entrance.trim() ? raw.entrance.trim() : 'pop',
    exit: typeof raw.exit === 'string' && raw.exit.trim() ? raw.exit.trim() : 'none',
    signText: typeof raw.signText === 'string' ? raw.signText.slice(0, 14) : 'LOCAL',
    caption: typeof raw.caption === 'string' ? raw.caption.trim().slice(0, 110) : '',
    stickerOutline:
      raw.stickerOutline === undefined
        ? !CLI_IDS.has(mascot) && !HUMAN_IDS.has(mascot) && style !== 'cli-block' && style !== 'cinema'
        : Boolean(raw.stickerOutline),
    flipX: Boolean(raw.flipX),
    shadow: raw.shadow !== false,
    autoTalk: Boolean(raw.autoTalk),
    scale,
    offsetX,
    offsetY,
    toX,
    toY,
    toScale,
    moveStyle,
    ...(gesture ? { gesture, gestureAt } : {}),
    ...(lights ? { lights } : {}),
    ...(typeof raw.voiceAudioUrl === 'string' && raw.voiceAudioUrl ? { voiceAudioUrl: raw.voiceAudioUrl } : {}),
    ...(Array.isArray(raw.voiceEnvelope) ? { voiceEnvelope: raw.voiceEnvelope } : {}),
    ...(typeof raw.voiceDuration === 'number' ? { voiceDuration: raw.voiceDuration } : {}),
  };
}

export function normalizeStageClip(raw = {}, idx = 0) {
  const duration = Number.isFinite(Number(raw.duration)) ? clamp(Math.round(Number(raw.duration) * 10) / 10, 0.3, 45) : 4.0;
  const start = Number.isFinite(Number(raw.start)) && Number(raw.start) >= 0 ? Math.round(Number(raw.start) * 100) / 100 : 0;
  const rawX = Number(raw.x);
  const x = Number.isFinite(rawX) ? clamp(rawX, -0.75, 0.75) : 0;
  const rawY = Number(raw.y);
  const y = Number.isFinite(rawY) ? clamp(rawY, -0.42, 0.46) : 0.25;
  const rawToX = Number(raw.toX);
  const toX = raw.toX !== undefined && Number.isFinite(rawToX) ? clamp(rawToX, -0.75, 0.75) : x;
  const rawToY = Number(raw.toY);
  const toY = raw.toY !== undefined && Number.isFinite(rawToY) ? clamp(rawToY, -0.42, 0.46) : y;
  const rawScale = Number(raw.scale);
  const scale = Number.isFinite(rawScale) ? clamp(Math.round(rawScale * 100) / 100, 0.35, 3.6) : 1;
  // The word written on an object that shows one (the human cursor's badge): each montage carries
  // its own, in its own language. Absent, the object shows its default word
  // Only leading spaces go: a space typed at the end of the field is the start of a second word
  const word = typeof raw.word === 'string' && raw.word.trim() ? raw.word.replace(/^\s+/, '').slice(0, STAGE_WORD_MAX) : '';
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `stage-${idx + 1}`,
    prop: typeof raw.prop === 'string' && raw.prop.trim() ? raw.prop.trim() : 'mac',
    start,
    duration,
    end: Math.round((start + duration) * 1000) / 1000,
    x,
    y,
    toX,
    toY,
    scale,
    entrance: typeof raw.entrance === 'string' && raw.entrance.trim() ? raw.entrance.trim() : 'pop',
    flipX: Boolean(raw.flipX),
    behindActors: Boolean(raw.behindActors),
    shadow: raw.shadow !== false,
    ...(word ? { word } : {}),
  };
}

export function normalizeFxClip(raw = {}, idx = 0) {
  const duration = Number.isFinite(Number(raw.duration)) ? clamp(Math.round(Number(raw.duration) * 10) / 10, 0.3, 30) : 2.0;
  const start = Number.isFinite(Number(raw.start)) && Number(raw.start) >= 0 ? Math.round(Number(raw.start) * 100) / 100 : 0;
  const volume = Number.isFinite(Number(raw.volume)) ? clamp(Math.round(Number(raw.volume) * 100) / 100, 0, 1.5) : 0.85;
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `fx-${idx + 1}`,
    fx: typeof raw.fx === 'string' && raw.fx.trim() ? raw.fx.trim() : 'explosion',
    start,
    duration,
    end: Math.round((start + duration) * 1000) / 1000,
    muted: Boolean(raw.muted),
    volume,
  };
}

function normalizeClipList(rawClips, forceSequential = false) {
  let cursor = 0;
  const out = [];
  for (let i = 0; i < rawClips.length; i++) {
    const raw = rawClips[i] ?? {};
    const c = normalizeBeat(
      forceSequential ? { ...raw, start: cursor } : raw,
      i,
      cursor
    );
    const fixedStart = forceSequential ? cursor : Math.max(0, c.start);
    const clip = {
      ...c,
      start: Math.round(fixedStart * 1000) / 1000,
      end: Math.round((fixedStart + c.duration) * 1000) / 1000,
    };
    out.push(clip);
    cursor = Math.max(cursor, clip.end);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Normalizes both single-track `beats` inputs and multi-track `{ tracks, fxClips, background }` scenarios.
 */
export function normalizeTimeline(input = {}) {
  let rawTracks = [];
  if (Array.isArray(input)) {
    rawTracks = [{ id: 'v1', name: 'V1', clips: input.length ? input : [{ mascot: 'bip' }] }];
  } else if (Array.isArray(input?.tracks) && input.tracks.length > 0) {
    rawTracks = input.tracks.map((tr, i) => ({
      id: typeof tr?.id === 'string' && tr.id.trim() ? tr.id.trim() : `v${i + 1}`,
      name: typeof tr?.name === 'string' && tr.name.trim() ? tr.name.trim() : `V${i + 1}`,
      voiceEngine: typeof tr?.voiceEngine === 'string' ? tr.voiceEngine : undefined,
      voiceId: typeof tr?.voiceId === 'string' ? tr.voiceId : undefined,
      clips: Array.isArray(tr?.clips) ? tr.clips : [],
    }));
  } else {
    const legacy = Array.isArray(input?.beats) && input.beats.length ? input.beats : [{ mascot: 'bip' }];
    rawTracks = [{ id: 'v1', name: 'V1', clips: normalizeClipList(legacy, true) }];
  }

  const tracks = rawTracks.map((tr, i) => {
    const clips = normalizeClipList(tr.clips, false);
    return {
      id: tr.id || `v${i + 1}`,
      name: tr.name || `V${i + 1}`,
      ...(tr.voiceEngine ? { voiceEngine: tr.voiceEngine } : {}),
      ...(tr.voiceId ? { voiceId: tr.voiceId } : {}),
      clips,
    };
  });

  const fxClips = (Array.isArray(input?.fxClips) ? input.fxClips : []).map(normalizeFxClip).sort((a, b) => a.start - b.start);
  const stageClips = (Array.isArray(input?.stageClips) ? input.stageClips : []).map(normalizeStageClip).sort((a, b) => a.start - b.start);

  let maxEnd = 0;
  for (const tr of tracks) {
    for (const c of tr.clips) maxEnd = Math.max(maxEnd, c.end);
  }
  for (const fx of fxClips) maxEnd = Math.max(maxEnd, fx.end);
  for (const sp of stageClips) maxEnd = Math.max(maxEnd, sp.end);

  const totalDuration = Math.max(0.4, Math.round(maxEnd * 1000) / 1000);
  const v1Clips = tracks[0]?.clips ?? [];
  const rawFmt = !Array.isArray(input) && typeof input?.format === 'string' ? input.format.trim() : '';
  const format = VIDEO_FORMAT_IDS.includes(rawFmt) ? rawFmt : '16:9';

  return {
    version: 2,
    title: typeof input?.title === 'string' && input.title.trim() ? input.title.trim().slice(0, 80) : 'Mon Scénario',
    loop: Array.isArray(input) ? true : input?.loop !== false,
    format,
    background: typeof input?.background === 'string' && input.background.trim() ? input.background.trim() : 'transparent',
    tracks,
    fxClips,
    stageClips,
    music: Array.isArray(input) ? normalizeMusicTrack() : normalizeMusicTrack(input?.music),
    mix: normalizeMix(Array.isArray(input) ? {} : input?.mix),
    // Keep `beats` alias on primary track V1 for clean backwards compatibility
    beats: v1Clips,
    totalDuration,
  };
}

/**
 * Splits a clip on the given track at timestamp `t` (keeping both halves >= 0.3s).
 */
export function splitTimelineBeatAt(timelineInput, t = 0, trackIdx = 0) {
  const norm = normalizeTimeline(timelineInput);
  const loopT = norm.totalDuration > 0 ? clamp(t, 0, norm.totalDuration) : 0;
  const track = norm.tracks[trackIdx] ?? norm.tracks[0];
  if (!track) return null;

  let hitIdx = -1;
  for (let i = 0; i < track.clips.length; i++) {
    const c = track.clips[i];
    if (loopT >= c.start && loopT <= c.end) {
      hitIdx = i;
      break;
    }
  }
  if (hitIdx < 0) return null;
  const target = track.clips[hitIdx];
  const leftDur = Math.round((loopT - target.start) * 10) / 10;
  const rightDur = Math.round((target.duration - leftDur) * 10) / 10;
  if (leftDur < 0.3 || rightDur < 0.3) return null;

  // A cut shows nothing new: the gesture plays once, as before it. The first half keeps it when
  // it starts there; the second half carries it shifted by the cut, so a gesture under way (or a
  // held one, a proud stance) goes on where it was, and one still to come starts on time. Once a
  // gesture is over the app draws nothing for it (the library does not know how long one lasts).
  // The exit plays once, at the end of the second half
  const gestureAt = target.gestureAt ?? 0;
  const firstGesture = target.gesture && gestureAt < leftDur ? {} : { gesture: undefined, gestureAt: undefined };
  const secondGesture = target.gesture ? { gestureAt: Math.round((gestureAt - leftDur) * 100) / 100 } : {};
  const firstHalf = normalizeBeat({ ...target, duration: leftDur, exit: 'none', ...firstGesture }, hitIdx, target.start);
  const secondHalf = normalizeBeat(
    {
      ...target,
      id: `${target.id}-cut-${Date.now().toString(36)}`,
      start: Math.round((target.start + leftDur) * 100) / 100,
      duration: rightDur,
      entrance: 'none',
      voiceAudioUrl: undefined,
      voiceEnvelope: undefined,
      ...secondGesture,
    },
    hitIdx + 1,
    target.start + leftDur
  );

  const nextTracks = norm.tracks.map((tr, i) => {
    if (i !== (trackIdx < norm.tracks.length ? trackIdx : 0)) return tr;
    const nextClips = [...tr.clips];
    nextClips.splice(hitIdx, 1, firstHalf, secondHalf);
    return { ...tr, clips: nextClips };
  });

  return {
    timeline: normalizeTimeline({ ...norm, tracks: nextTracks }),
    splitBeatIndex: hitIdx + 1,
  };
}

function envelopeRmsAt(envelope, localT) {
  if (!Array.isArray(envelope) || envelope.length === 0) return null;
  const idx = Math.floor(localT * 30);
  if (idx < 0 || idx >= envelope.length) return 0;
  return clamp(Number(envelope[idx]) || 0, 0, 1);
}

/**
 * Evaluates every active actor track and active FX clip at timestamp `t`.
 */
export function evaluateScene(timelineInput, t = 0, opts = {}) {
  const norm = normalizeTimeline(timelineInput);
  const loop = opts.loop !== undefined ? Boolean(opts.loop) : norm.loop;
  const total = norm.totalDuration;

  let evalT = Number.isFinite(t) ? Math.max(0, t) : 0;
  if (loop && total > 0) {
    evalT = ((evalT % total) + total) % total;
  } else {
    evalT = Math.min(evalT, total);
  }

  const activeActors = [];
  for (let ti = 0; ti < norm.tracks.length; ti++) {
    const tr = norm.tracks[ti];
    let hitIdx = -1;
    for (let ci = 0; ci < tr.clips.length; ci++) {
      const c = tr.clips[ci];
      const isLast = ci === tr.clips.length - 1;
      if (evalT >= c.start && (evalT < c.end || (isLast && Math.abs(evalT - c.end) < 0.001))) {
        hitIdx = ci;
        break;
      }
    }
    if (hitIdx < 0) continue;

    const clip = tr.clips[hitIdx];
    const prevClip = hitIdx > 0 ? tr.clips[hitIdx - 1] : null;
    const localT = clamp(evalT - clip.start, 0, clip.duration);

    const contiguousPrev = Boolean(prevClip && Math.abs(prevClip.end - clip.start) < 0.06 && prevClip.mascot === clip.mascot);
    const canTween = contiguousPrev && (clip.entrance === 'none' || clip.entrance === 'pop');
    const tweenU = canTween ? easeOutCubic(localT / 0.36) : 1;
    const baseX = canTween ? lerp(prevClip.toX ?? prevClip.offsetX, clip.offsetX, tweenU) : clip.offsetX;
    const baseY = canTween ? lerp(prevClip.toY ?? prevClip.offsetY, clip.offsetY, tweenU) : clip.offsetY;
    const baseScale = canTween ? lerp(prevClip.toScale ?? prevClip.scale, clip.scale, tweenU) : clip.scale;

    const progress = clip.duration > 0 ? clamp(localT / clip.duration, 0, 1) : 1;
    const hasPath =
      Math.abs((clip.toX ?? clip.offsetX) - clip.offsetX) > 0.005 ||
      Math.abs((clip.toY ?? clip.offsetY) - clip.offsetY) > 0.005 ||
      Math.abs((clip.toScale ?? clip.scale) - clip.scale) > 0.005;
    const moveStyle = clip.moveStyle ?? 'smooth';
    const pathU = hasPath
      ? moveStyle === 'dash'
        ? easeOutCubic(clamp(progress * 1.25))
        : moveStyle === 'smooth'
          ? easeOutCubic(progress)
          : progress
      : 0;
    const offsetX = hasPath ? lerp(baseX, clip.toX ?? clip.offsetX, pathU) : baseX;
    const offsetY = hasPath ? lerp(baseY, clip.toY ?? clip.offsetY, pathU) : baseY;
    const scale = hasPath ? lerp(baseScale, clip.toScale ?? clip.scale, pathU) : baseScale;

    let walkBobY = 0;
    let walkRot = 0;
    let travelFlipX = clip.flipX;
    const dxTravel = (clip.toX ?? clip.offsetX) - clip.offsetX;
    // A sideways path: a 3D actor turns its body toward where it goes (travelU = path done, 0 -> 1)
    const travelDir = hasPath && Math.abs(dxTravel) > 0.12 ? Math.sign(dxTravel) : 0;
    if (hasPath) {
      if (moveStyle === 'waddle') {
        walkBobY = -Math.abs(Math.sin(localT * 13)) * 11;
        walkRot = Math.sin(localT * 13) * 0.12;
        if (Math.abs(dxTravel) > 0.12) travelFlipX = dxTravel < 0;
      } else if (moveStyle === 'hop') {
        walkBobY = -Math.abs(Math.sin(localT * 7.5)) * 28;
        walkRot = Math.cos(localT * 7.5) * 0.09;
        if (Math.abs(dxTravel) > 0.12) travelFlipX = dxTravel < 0;
      } else if (moveStyle === 'dash') {
        walkBobY = -Math.abs(Math.sin(localT * 18)) * 9;
        walkRot = dxTravel >= 0 ? 0.13 : -0.13;
        if (Math.abs(dxTravel) > 0.12) travelFlipX = dxTravel < 0;
      }
    }

    const bubbleScale = clip.caption ? Math.max(0.01, easeOutBack(clamp(localT / 0.24, 0, 1), 1.35)) : 0;

    // Prefer per-clip voice envelope (TTS), then global microphone/audio RMS for V1; inner thoughts (💭) keep lips closed
    const isInnerThought = Boolean(clip.caption && clip.caption.trim().startsWith('💭'));
    const clipEnv = envelopeRmsAt(clip.voiceEnvelope, localT);
    const rms = isInnerThought
      ? 0
      : clipEnv !== null
        ? clipEnv
        : ti === 0 && opts.speechRms != null
          ? opts.speechRms
          : undefined;

    activeActors.push({
      trackIndex: ti,
      trackId: tr.id,
      clipIndex: hitIdx,
      beatIndex: hitIdx,
      beat: clip,
      clip,
      localT,
      progress,
      offsetX,
      offsetY,
      scale,
      bubbleScale,
      spec: {
        mascot: clip.mascot,
        style: clip.style,
        expression: clip.expression,
        prop: clip.prop,
        theme: clip.theme,
        entrance: clip.entrance,
        exit: clip.exit,
        exitIn: clip.duration - localT,
        signText: clip.signText,
        stickerOutline: clip.stickerOutline,
        flipX: travelFlipX,
        // The way the clip itself faces, when a walk mirrored a flat mascot toward its path: a 3D
        // actor turns back to it as its path ends, and holds its sign on that side all along
        ...(travelFlipX !== clip.flipX ? { restFlipX: clip.flipX } : {}),
        shadow: clip.shadow,
        autoTalk: isInnerThought || clipEnv !== null ? false : clip.autoTalk,
        ...(walkBobY !== 0 ? { walkBobY } : {}),
        ...(walkRot !== 0 ? { walkRot } : {}),
        ...(travelDir !== 0 ? { travelDir, travelU: pathU } : {}),
        ...(clip.gesture ? { gesture: clip.gesture, gestureAt: clip.gestureAt ?? 0 } : {}),
        ...(clip.lights ? { lights: clip.lights } : {}),
        ...(opts.lookX !== undefined ? { lookX: opts.lookX } : {}),
        ...(opts.lookY !== undefined ? { lookY: opts.lookY } : {}),
        ...(rms !== undefined ? { speechRms: rms } : {}),
      },
    });
  }

  const activeFx = norm.fxClips
    .filter((fx) => evalT >= fx.start && evalT <= fx.end)
    .map((fx) => ({
      ...fx,
      localT: clamp(evalT - fx.start, 0, fx.duration),
    }));

  const activeStageProps = norm.stageClips
    .filter((sp) => evalT >= sp.start && evalT <= sp.end)
    .map((sp) => ({
      ...sp,
      localT: clamp(evalT - sp.start, 0, sp.duration),
    }));

  const primary = activeActors[0] ?? null;

  return {
    timeline: norm,
    time: evalT,
    totalDuration: total,
    activeActors,
    activeFx,
    activeStageProps,
    beatIndex: primary?.clipIndex ?? 0,
    beat: primary?.clip ?? norm.tracks[0]?.clips[0] ?? normalizeBeat(),
    localT: primary?.localT ?? 0,
    progress: primary?.progress ?? 0,
    offsetX: primary?.offsetX ?? 0,
    offsetY: primary?.offsetY ?? 0,
    scale: primary?.scale ?? 1,
    bubbleScale: primary?.bubbleScale ?? 0,
    spec: primary?.spec ?? {},
  };
}

// Keep `evaluateTimeline` exported cleanly as alias to `evaluateScene`
export const evaluateTimeline = evaluateScene;

function wrapLines(text, maxCharsPerLine = 26, maxLines = 2) {
  const words = text.trim().split(/\s+/);
  const lines = [];
  let current = '';
  for (const w of words) {
    const next = current ? `${current} ${w}` : w;
    if (next.length > maxCharsPerLine && current) {
      lines.push(current);
      current = w;
      if (lines.length >= maxLines) break;
    } else {
      current = next;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, maxCharsPerLine - 1)}…`;
  }
  return lines;
}

function fillRoundedPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
  }
  ctx.closePath();
}

export function drawSpeechBubble(ctx, actorEval, layout = {}) {
  const caption = actorEval?.beat?.caption;
  if (!caption) return;

  const width = layout.width ?? ctx.canvas?.width ?? 680;
  const height = layout.height ?? ctx.canvas?.height ?? 680;
  const cx = layout.cx ?? width / 2;
  const charTop = layout.charTop ?? height * 0.22;
  const themeData = resolvePalette(actorEval.beat.theme, actorEval.beat.mascot, actorEval.beat.style);
  const isCli = actorEval.beat.style === 'cli-block';
  const isCinema = actorEval.beat.style === 'cinema' || HUMAN_IDS.has(actorEval.beat.mascot);
  const isThought = caption.startsWith('💭');
  const cleanCaption = isThought ? caption.replace(/^💭\s*/, '') : caption;

  const multiActor = Boolean(layout.compact);
  const portrait = Boolean(layout.portrait);
  const fontSize = Math.max(
    12,
    Math.round(
      Math.min(width, height) *
        (isCinema
          ? portrait
            ? 0.028
            : 0.025
          : portrait
            ? multiActor
              ? 0.028
              : 0.036
            : multiActor
              ? 0.025
              : 0.031)
    )
  );
  const lineHeight = Math.round(fontSize * 1.28);
  const displayPrefix = isCli ? '> ' : '';
  const maxChars = isCinema ? (multiActor ? 34 : 44) : multiActor ? 22 : portrait ? 25 : isCli ? 34 : 30;
  const maxLines = isCinema || portrait ? 3 : 2;
  const lines = wrapLines(`${displayPrefix}${cleanCaption}`, maxChars, maxLines);

  ctx.save();
  ctx.font = isCli
    ? `700 ${fontSize}px "Cascadia Code", Consolas, monospace`
    : isThought
      ? `italic 600 ${fontSize}px "Segoe UI", system-ui, sans-serif`
      : `${isCinema ? 600 : 800} ${fontSize}px "Segoe UI", system-ui, sans-serif`;

  const measure = (str) =>
    typeof ctx.measureText === 'function' ? ctx.measureText(str).width : str.length * fontSize * 0.56;
  const maxTextW = Math.max(...lines.map(measure), fontSize * 3);
  const padX = Math.round(fontSize * 0.85);
  const padY = Math.round(fontSize * 0.5);
  const boxW = Math.min(multiActor ? width * 0.52 : width - 32, maxTextW + padX * 2);
  const boxH = lines.length * lineHeight + padY * 2;
  const tailH = Math.round(fontSize * 0.45);

  const boxX = clamp(cx - boxW / 2, 12, width - boxW - 12);
  const rawBottom = Math.max(boxH + 12, charTop - tailH - 4);
  const boxY = clamp(rawBottom - boxH, 10, height - boxH - tailH - 20);
  const tailTipX = clamp(cx, boxX + 16, boxX + boxW - 16);
  const radius = isCli ? 6 : isThought ? 20 : isCinema ? 10 : 15;

  const bubbleBg = isCli
    ? 'rgba(13, 10, 24, 0.94)'
    : isCinema
      ? isThought
        ? 'rgba(17, 24, 39, 0.90)'
        : 'rgba(11, 15, 28, 0.94)'
      : 'rgba(255, 255, 255, 0.97)';
  const bubbleBorder = isCli
    ? themeData.colors.primary
    : isCinema
      ? actorEval.beat.mascot === 'nova'
        ? '#38BDF8'
        : isThought
          ? '#94A3B8'
          : '#F59E0B'
      : themeData.theme.ink;
  const bubbleText = isCli || isCinema ? '#F8FAFC' : themeData.theme.ink;

  ctx.translate(tailTipX, boxY + boxH + tailH);
  ctx.scale(actorEval.bubbleScale, actorEval.bubbleScale);
  ctx.translate(-tailTipX, -(boxY + boxH + tailH));

  ctx.shadowColor = 'rgba(8, 5, 18, 0.34)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;

  ctx.fillStyle = bubbleBg;
  fillRoundedPath(ctx, boxX, boxY, boxW, boxH, radius);
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.lineWidth = isCli || isCinema ? 1.8 : 2.4;
  ctx.strokeStyle = bubbleBorder;
  if (isThought) ctx.setLineDash([5, 3]);
  fillRoundedPath(ctx, boxX, boxY, boxW, boxH, radius);
  ctx.stroke();
  if (isThought) ctx.setLineDash([]);

  if (isThought) {
    // Floating thought droplets leading down toward the character's head
    for (const [dy, r] of [
      [tailH * 0.35, 4.2],
      [tailH * 0.95, 2.7],
    ]) {
      ctx.beginPath();
      ctx.arc(tailTipX, boxY + boxH + dy, r, 0, Math.PI * 2);
      ctx.fillStyle = bubbleBg;
      ctx.fill();
      ctx.strokeStyle = bubbleBorder;
      ctx.stroke();
    }
  } else {
    const tailBaseY = boxY + boxH - 1.5;
    ctx.beginPath();
    ctx.moveTo(tailTipX - 7, tailBaseY);
    ctx.lineTo(tailTipX, boxY + boxH + tailH);
    ctx.lineTo(tailTipX + 7, tailBaseY);
    ctx.closePath();
    ctx.fillStyle = bubbleBg;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(tailTipX - 7, tailBaseY + 1);
    ctx.lineTo(tailTipX, boxY + boxH + tailH);
    ctx.lineTo(tailTipX + 7, tailBaseY + 1);
    ctx.strokeStyle = bubbleBorder;
    ctx.stroke();
  }

  ctx.fillStyle = bubbleText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textStartY = boxY + padY + lineHeight / 2;
  const textCx = boxX + boxW / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], textCx, textStartY + i * lineHeight);
  }
  ctx.restore();
}

/**
 * Draws the entire composed frame: designed backdrop, back FX, all active character tracks,
 * per-actor speech bubbles, and foreground FX (explosion, rain, sparkles, fire).
 */
export function renderScenarioCanvas(ctx, drawMascotFn, timelineInput, t = 0, opts = {}) {
  const width = opts.width ?? ctx.canvas?.width ?? 680;
  const height = opts.height ?? ctx.canvas?.height ?? 680;
  const evalState = evaluateScene(timelineInput, t, opts);

  const { sx, sy } = computeSceneShake(evalState.activeFx, width, height);
  ctx.save();
  if (sx !== 0 || sy !== 0) ctx.translate(sx, sy);

  // 1. The app's own backdrop (an imported video) when it has one, else the designed
  // background, cropped to the format (never stretched)
  const ownBackdrop = typeof opts.drawBackdrop === 'function' && opts.drawBackdrop(ctx, width, height, evalState.time);
  if (!ownBackdrop) drawSceneBackgroundCropped(ctx, evalState.timeline.background, evalState.time, width, height);

  // 2. Background FX layer & behind-actors independent props
  for (const fxClip of evalState.activeFx) {
    drawSceneFxClip(ctx, fxClip, 'back', width, height);
  }
  // An app may draw some stage objects itself (a sprite sheet the library does not know):
  // `drawStageProp` returns true when it drew the object, false to let the library draw it
  const customProp = opts.drawStageProp;
  const drawProp =
    typeof customProp === 'function'
      ? (c, sp, w, h) => {
          if (!customProp(c, sp, w, h)) drawStageProp(c, sp, w, h);
        }
      : drawStageProp;
  for (const stageProp of evalState.activeStageProps ?? []) {
    if (stageProp.behindActors) drawProp(ctx, stageProp, width, height);
  }

  // 3. Actors sorted back-to-front by vertical floor position (so bottom runners scurry cleanly in front)
  const multi = evalState.activeActors.length > 1;
  const portrait = height > width * 1.15;
  const simultaneousCaptions = evalState.activeActors.filter((a) => Boolean(a.beat.caption)).length;
  const hasCaptions = simultaneousCaptions > 0;
  const actorPositions = [];

  for (const actor of evalState.activeActors) {
    const scaleFactor = portrait && multi ? 0.56 : hasCaptions ? 0.68 : 0.8;
    const baseSize = Math.min(width, height) * scaleFactor * actor.scale;
    const rawCx = width * 0.5 + actor.offsetX * width;
    const isTravelRunner =
      Math.abs((actor.clip.toX ?? actor.clip.offsetX) - actor.clip.offsetX) > 0.25 ||
      Math.abs(actor.offsetX) > 0.45;
    const cx = portrait && !isTravelRunner ? clamp(rawCx, baseSize * 0.34, width - baseSize * 0.34) : rawCx;
    const cy = portrait
      ? height * (hasCaptions ? 0.62 : 0.56) + actor.offsetY * height * 0.65
      : height * (hasCaptions ? 0.58 : 0.52) + actor.offsetY * height;

    actorPositions.push({ actor, cx, cy, baseSize, charTop: cy - baseSize * 0.4 });
  }

  const drawSorted = [...actorPositions].sort((a, b) => a.cy - b.cy);
  for (const item of drawSorted) {
    drawMascotFn(
      ctx,
      {
        ...item.actor.spec,
        x: item.cx,
        y: item.cy,
        size: item.baseSize,
      },
      item.actor.localT
    );
  }

  for (const stageProp of evalState.activeStageProps ?? []) {
    if (!stageProp.behindActors) drawProp(ctx, stageProp, width, height);
  }

  for (const item of actorPositions) {
    if (item.actor.beat.caption) {
      drawSpeechBubble(ctx, item.actor, {
        width,
        height,
        cx: item.cx,
        charTop: item.charTop,
        compact: simultaneousCaptions > 1,
        portrait,
      });
    }
  }

  // 4. Foreground FX layer (explosion bomb & blast, raindrops, snow, fire, sparkles)
  for (const fxClip of evalState.activeFx) {
    drawSceneFxClip(ctx, fxClip, 'front', width, height);
  }

  ctx.restore();
  return evalState;
}

export function serializeTimelineJson(timelineInput) {
  const norm = normalizeTimeline(timelineInput);
  return JSON.stringify(
    {
      version: 2,
      title: norm.title,
      loop: norm.loop,
      ...(norm.format !== '16:9' ? { format: norm.format } : {}),
      background: norm.background,
      tracks: norm.tracks.map((tr) => ({
        id: tr.id,
        name: tr.name,
        ...(tr.voiceEngine ? { voiceEngine: tr.voiceEngine } : {}),
        ...(tr.voiceId ? { voiceId: tr.voiceId } : {}),
        clips: tr.clips.map(({ end: _e, voiceAudioUrl: _u, ...rest }) => rest),
      })),
      fxClips: norm.fxClips.map(({ end: _e, ...rest }) => rest),
      ...(norm.stageClips.length > 0 ? { stageClips: norm.stageClips.map(({ end: _e, ...rest }) => rest) } : {}),
      ...(norm.music.trackId !== 'none' ? { music: norm.music } : {}),
      mix: norm.mix,
    },
    null,
    2
  );
}

export function parseTimelineJson(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(String(rawText ?? ''));
  } catch {
    throw new Error('INVALID_TIMELINE_JSON');
  }
  const hasTracks = Array.isArray(parsed?.tracks) && parsed.tracks.some((tr) => Array.isArray(tr?.clips) && tr.clips.length > 0);
  const hasBeats = Array.isArray(parsed) ? parsed.length > 0 : Array.isArray(parsed?.beats) && parsed.beats.length > 0;
  if (!hasTracks && !hasBeats) {
    throw new Error('TIMELINE_EMPTY_BEATS');
  }
  return normalizeTimeline(parsed);
}

export function serializeScenarioSnippet(timelineInput) {
  const norm = normalizeTimeline(timelineInput);
  return `import { drawScenarioFrame } from './tools/mascot-lib/src/index.mjs';

const scenario = ${serializeTimelineJson(norm)};

// Render any timestamp t (supports multiple actor tracks, FX clips, and backgrounds):
drawScenarioFrame(ctx, scenario, t, { width: canvas.width, height: canvas.height });`;
}
