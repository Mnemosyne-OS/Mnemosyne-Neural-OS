/**
 * MnemoMascots — Public API for Canvas 2D rendering, standalone SVG generation, and YouTube timeline actors.
 *
 * @module mascot-lib
 */

import {
  MASCOTS,
  STYLES,
  EXPRESSIONS,
  PROPS,
  STAGE_PROPS,
  ENTRANCES,
  EXITS,
  PRESETS,
  MASCOT_IDS,
  STYLE_IDS,
  EXPRESSION_IDS,
  PROP_IDS,
  STAGE_PROP_IDS,
  STAGE_WORD_MAX,
  ENTRANCE_IDS,
  EXIT_IDS,
} from './catalog.mjs';
import { drawSignboard, drawStageProp, stagePropPose } from './props.mjs';
import { THEMES, THEME_IDS, resolvePalette } from './palettes.mjs';
import { computePose, computeBlink, computeAutoTalk, computeEntrance, computeExit, motionSpan } from './motion.mjs';
import { CanvasTarget, SvgTarget } from './gfx.mjs';
import { drawMascotBody } from './bodies.mjs';
import { drawFace, drawEmotionBadges } from './face.mjs';
import { drawArmsAndProp } from './props.mjs';
import { drawCliBlockCharacter } from './blockEngine.mjs';
import { HUMAN_IDS, drawHumanCharacter } from './humanEngine.mjs';
import {
  BACKGROUNDS,
  BACKGROUND_IDS,
  FX_EFFECTS,
  FX_IDS,
  drawSceneBackground,
  drawSceneBackgroundCropped,
  decorCoverBox,
  DECOR_ASPECT,
  drawSceneFxClip,
} from './backgrounds.mjs';
import {
  VIDEO_FORMATS,
  VIDEO_FORMAT_IDS,
  getVideoFormatMeta,
  SCENARIO_PRESETS,
  MOVE_STYLE_IDS,
  defaultStyleForMascot,
  normalizeBeat,
  normalizeFxClip,
  normalizeStageClip,
  normalizeTimeline,
  splitTimelineBeatAt,
  evaluateScene,
  evaluateTimeline,
  drawSpeechBubble,
  renderScenarioCanvas,
  serializeTimelineJson,
  parseTimelineJson,
  serializeScenarioSnippet,
} from './timeline.mjs';
import {
  SFX_ASSET_IDS,
  synthesizeFxPcm,
  getFxAudioBuffer,
  preloadFxSamples,
  scheduleExportFxAudio,
  createFxAudioPlayer,
} from './fxAudio.mjs';
import {
  MUSIC_TRACKS,
  MUSIC_TRACK_IDS,
  normalizeMusicTrack,
  normalizeMix,
  createSpeakerGuard,
  DEFAULT_MIX,
  extractAudioPeaks,
  preloadMusicTrack,
  scheduleExportMusicAudio,
  createMusicPlayer,
} from './musicAudio.mjs';

export {
  MASCOTS,
  STYLES,
  EXPRESSIONS,
  PROPS,
  STAGE_PROPS,
  ENTRANCES,
  EXITS,
  PRESETS,
  MASCOT_IDS,
  STYLE_IDS,
  EXPRESSION_IDS,
  PROP_IDS,
  STAGE_PROP_IDS,
  STAGE_WORD_MAX,
  ENTRANCE_IDS,
  EXIT_IDS,
  drawStageProp,
  stagePropPose,
  drawSignboard,
  THEMES,
  THEME_IDS,
  resolvePalette,
  computePose,
  computeBlink,
  computeAutoTalk,
  computeEntrance,
  computeExit,
  motionSpan,
  BACKGROUNDS,
  BACKGROUND_IDS,
  FX_EFFECTS,
  FX_IDS,
  drawSceneBackground,
  drawSceneBackgroundCropped,
  decorCoverBox,
  DECOR_ASPECT,
  drawSceneFxClip,
  SCENARIO_PRESETS,
  VIDEO_FORMATS,
  VIDEO_FORMAT_IDS,
  getVideoFormatMeta,
  MOVE_STYLE_IDS,
  defaultStyleForMascot,
  normalizeBeat,
  normalizeFxClip,
  normalizeStageClip,
  normalizeTimeline,
  splitTimelineBeatAt,
  evaluateScene,
  evaluateTimeline,
  drawSpeechBubble,
  serializeTimelineJson,
  parseTimelineJson,
  serializeScenarioSnippet,
  SFX_ASSET_IDS,
  synthesizeFxPcm,
  getFxAudioBuffer,
  preloadFxSamples,
  scheduleExportFxAudio,
  createFxAudioPlayer,
  MUSIC_TRACKS,
  MUSIC_TRACK_IDS,
  normalizeMusicTrack,
  normalizeMix,
  createSpeakerGuard,
  DEFAULT_MIX,
  extractAudioPeaks,
  preloadMusicTrack,
  scheduleExportMusicAudio,
  createMusicPlayer,
};

function drawPopPuff(g, cx, cy, puff, color) {
  if (puff <= 0.02) return;
  const r = 45 + (1 - puff) * 40;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.circle(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7, 7 * puff, {
      fill: color,
      opacity: puff * 0.7,
    });
  }
}

function drawCharacterLayer(g, pose, themeData) {
  drawPopPuff(g, 200 + pose.dx, 230 + pose.dy, pose.puff, themeData.colors.accent ?? '#FFD166');
  g.push({
    tx: 200 + pose.dx,
    ty: 326 + pose.dy,
    rot: pose.rot,
    sx: (pose.flipX ? -1 : 1) * pose.squashX,
    sy: pose.squashY,
    alpha: pose.alpha,
  });
  g.push({ tx: -200, ty: -326 });
  if (pose.style === 'cli-block' || ['krab', 'octo', 'daemon', 'bitbot'].includes(pose.mascot)) {
    drawCliBlockCharacter(g, pose, themeData);
  } else if (HUMAN_IDS.has(pose.mascot)) {
    drawHumanCharacter(g, pose, themeData);
  } else {
    const anchor = drawMascotBody(g, pose, themeData);
    drawFace(g, anchor, pose, themeData);
    drawArmsAndProp(g, anchor, pose, themeData);
    drawEmotionBadges(g, anchor, pose, themeData);
  }
  g.pop();
  g.pop();
}

function drawGroundShadow(g, pose) {
  if (pose.alpha <= 0.05) return;
  g.ellipse(200 + pose.dx, 338, 56 * pose.squashX * pose.alpha, 10.5, 0, {
    fill: 'rgba(18, 12, 34, 0.22)',
    opacity: pose.alpha,
  });
}

// Reusable offscreen scratch buffers for Canvas sticker outline and pixel art mode
let scratchA = null;
let scratchB = null;

function getScratchBuffer(slot, pxSize) {
  let buf = slot === 'a' ? scratchA : scratchB;
  if (!buf) {
    if (typeof OffscreenCanvas !== 'undefined') {
      buf = new OffscreenCanvas(pxSize, pxSize);
    } else if (typeof document !== 'undefined') {
      buf = document.createElement('canvas');
      buf.width = pxSize;
      buf.height = pxSize;
    } else {
      return null;
    }
    if (slot === 'a') scratchA = buf;
    else scratchB = buf;
  }
  if (buf.width !== pxSize || buf.height !== pxSize) {
    buf.width = pxSize;
    buf.height = pxSize;
  }
  return buf;
}

/**
 * Draws a mascot onto any CanvasRenderingContext2D.
 */
export function drawMascot(ctx, spec = {}, t = 0) {
  const pose = computePose(spec, t);
  const themeData = resolvePalette(pose.theme, pose.mascot, pose.style);
  const styleOpts = { style: pose.style, ink: themeData.theme.ink };
  const x = spec.x ?? 200;
  const y = spec.y ?? 200;
  const size = spec.size ?? 320;
  const scale = size / 400;
  const showShadow = spec.shadow !== false;
  const isPixel = pose.style === 'pixel';

  if (pose.stickerOutline || isPixel) {
    const pxSize = isPixel ? 72 : Math.max(256, Math.min(1200, Math.round(size * 1.4)));
    const bufA = getScratchBuffer('a', pxSize);
    const bufB = getScratchBuffer('b', pxSize);
    if (bufA && bufB) {
      const sScale = pxSize / 400;
      const ctxA = bufA.getContext('2d');
      ctxA.setTransform(1, 0, 0, 1, 0, 0);
      ctxA.clearRect(0, 0, pxSize, pxSize);
      ctxA.imageSmoothingEnabled = !isPixel;
      ctxA.scale(sScale, sScale);
      drawCharacterLayer(new CanvasTarget(ctxA, styleOpts), pose, themeData);

      ctx.save();
      ctx.translate(x - size / 2, y - size / 2);
      ctx.imageSmoothingEnabled = !isPixel;

      if (showShadow) {
        ctx.save();
        ctx.scale(scale, scale);
        drawGroundShadow(new CanvasTarget(ctx, styleOpts), pose);
        ctx.restore();
      }

      if (pose.stickerOutline) {
        const ctxB = bufB.getContext('2d');
        ctxB.setTransform(1, 0, 0, 1, 0, 0);
        ctxB.clearRect(0, 0, pxSize, pxSize);
        ctxB.imageSmoothingEnabled = !isPixel;
        ctxB.drawImage(bufA, 0, 0);
        ctxB.globalCompositeOperation = 'source-in';
        ctxB.fillStyle = themeData.theme.stickerBorder;
        ctxB.fillRect(0, 0, pxSize, pxSize);
        ctxB.globalCompositeOperation = 'source-over';

        const borderRadius = (size * 8.5) / 400;
        const steps = isPixel ? 8 : 16;
        ctx.save();
        ctx.shadowColor = themeData.theme.stickerShadow;
        ctx.shadowBlur = Math.max(4, size * 0.03);
        ctx.shadowOffsetY = Math.max(2, size * 0.015);
        for (let i = 0; i < steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          ctx.drawImage(bufB, Math.cos(a) * borderRadius, Math.sin(a) * borderRadius, size, size);
          if (i > 0) ctx.shadowColor = 'transparent';
        }
        ctx.restore();
      }

      ctx.drawImage(bufA, 0, 0, size, size);
      ctx.restore();
      return pose;
    }
  }

  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(scale, scale);
  const g = new CanvasTarget(ctx, styleOpts);
  if (showShadow) drawGroundShadow(g, pose);
  drawCharacterLayer(g, pose, themeData);
  ctx.restore();
  return pose;
}

let svgFilterCounter = 0;

/**
 * Renders a self-contained standalone SVG string for the given mascot pose.
 */
export function renderMascotSvg(spec = {}, t = 0, opts = {}) {
  const pose = computePose(spec, t);
  const themeData = resolvePalette(pose.theme, pose.mascot, pose.style);
  const styleOpts = { style: pose.style, ink: themeData.theme.ink };
  const width = opts.width ?? 400;
  const height = opts.height ?? 400;
  const showShadow = spec.shadow !== false;

  const shadowTarget = new SvgTarget(styleOpts);
  if (showShadow) drawGroundShadow(shadowTarget, pose);

  const charTarget = new SvgTarget(styleOpts);
  drawCharacterLayer(charTarget, pose, themeData);

  const defsParts = [];
  const filters = [];

  if (pose.style === 'sketch') {
    const skId = `mnemo-sketch-${++svgFilterCounter}`;
    defsParts.push(`<filter id="${skId}" x="-6%" y="-6%" width="112%" height="112%">
    <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="3" result="NOISE"/>
    <feDisplacementMap in="SourceGraphic" in2="NOISE" scale="2.6" xChannelSelector="R" yChannelSelector="G"/>
  </filter>`);
    filters.push(`url(#${skId})`);
  }

  if (pose.stickerOutline) {
    const fid = `mnemo-sticker-${++svgFilterCounter}`;
    defsParts.push(`<filter id="${fid}" x="-18%" y="-18%" width="136%" height="136%">
    <feMorphology in="SourceAlpha" operator="dilate" radius="8" result="DILATED"/>
    <feFlood flood-color="${themeData.theme.stickerBorder}" flood-opacity="1" result="BORDER_COLOR"/>
    <feComposite in="BORDER_COLOR" in2="DILATED" operator="in" result="OUTLINE"/>
    <feGaussianBlur in="OUTLINE" stdDeviation="4" result="BLUR"/>
    <feOffset in="BLUR" dx="0" dy="5" result="SHIFT"/>
    <feFlood flood-color="#120C22" flood-opacity="0.30" result="SHADOW_COLOR"/>
    <feComposite in="SHADOW_COLOR" in2="SHIFT" operator="in" result="SHADOW"/>
    <feMerge>
      <feMergeNode in="SHADOW"/>
      <feMergeNode in="OUTLINE"/>
      <feMergeNode in="SourceGraphic"/>
    </feMerge>
  </filter>`);
    filters.push(`url(#${fid})`);
  }

  const defs = defsParts.length ? `<defs>\n  ${defsParts.join('\n  ')}\n</defs>` : '';

  let innerSvg = charTarget.toContent();
  for (const fUrl of filters) {
    innerSvg = `<g filter="${fUrl}">\n${innerSvg}\n</g>`;
  }

  const bgRect =
    opts.background && opts.background !== 'transparent'
      ? `<rect width="400" height="400" fill="${opts.background}"/>\n`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="${width}" height="${height}">
${defs}
${bgRect}${shadowTarget.toContent()}
${innerSvg}
</svg>`;
}

/**
 * Helper for YouTube scene timelines (`scene-yt.js`).
 * Automatically resolves cue changes and triggers entrance animations on each cue start.
 */
export function createMascotActor(config = {}) {
  const cues = Array.isArray(config.cues) ? [...config.cues].sort((a, b) => a.at - b.at) : [];

  return {
    getStateAt(t = 0) {
      let active = null;
      for (const cue of cues) {
        if (t >= cue.at && (cue.until === undefined || t <= cue.until)) {
          active = cue;
        }
      }
      if (!active && cues.length > 0) {
        return null;
      }
      const isFirstCue = Boolean(active && active === cues[0]);
      const merged = {
        ...config,
        ...(active ?? {}),
        entrance:
          active?.entrance !== undefined
            ? active.entrance
            : isFirstCue
              ? (config.entrance ?? 'none')
              : 'none',
      };
      const localT = active ? t - active.at : t;
      const rms = typeof config.voiceRmsAt === 'function' ? config.voiceRmsAt(t) : merged.speechRms;
      return {
        spec: { ...merged, speechRms: rms },
        localT,
      };
    },
    draw(ctx, t = 0, overrides = {}) {
      const resolved = this.getStateAt(t);
      if (!resolved) return null;
      return drawMascot(ctx, { ...resolved.spec, ...overrides }, resolved.localT);
    },
  };
}

/**
 * Renders one frame of a multi-beat mascot scenario timeline (including placement tweening
 * and optional speech/terminal bubble) onto a Canvas 2D context.
 * `opts.drawActor(ctx, spec, localT)`, `opts.drawBackdrop(ctx, width, height, t)` and
 * `opts.drawStageProp(ctx, stageClip, width, height)` let an app draw an actor, the backdrop (an
 * imported video) or a stage object (a sprite sheet) itself; each returns true when it drew.
 */
export function drawScenarioFrame(ctx, timeline, t = 0, opts = {}) {
  // An app may draw some actors itself (a character the library does not know):
  // `drawActor` returns true when it drew the actor, false to let the library draw it
  const custom = opts.drawActor;
  const draw = typeof custom === 'function' ? (c, spec, lt) => (custom(c, spec, lt) ? null : drawMascot(c, spec, lt)) : drawMascot;
  return renderScenarioCanvas(ctx, draw, timeline, t, opts);
}
