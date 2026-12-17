// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Velvet design of VideoNote (doc 245 §10): the shared chrome of Tony's
 * "Argon Velvet" films of 2026-11-16 (velvet backdrop, editorial bar, kinetic
 * subtitle dock, obsidian squircles, pills, kinetic lines, anamorphic flare,
 * the Moebius mark) and one generic renderer per scene type of doc 245 §5.2.
 *
 * Every frame is a pure function of `t`: no clock, no randomness, no free
 * running animation. Text comes from a person's note and from a model: it is
 * only ever drawn with `fillText`, never parsed as markup.
 *
 * Velvet is a fixed film look, not the app's theme: its palette lives here.
 *
 * @module noteFilmRender/velvet
 */
import type { NoteFilm, NoteFilmScene, NoteFilmVoice } from './noteFilmFormat';
import {
  activeScenes,
  activeWordIndex,
  chunkWords,
  clamp,
  countUpText,
  countsUp,
  dominantScene,
  ellipsize,
  fitText,
  kenBurnsRect,
  linkPositions,
  normalizeSpaces,
  revealTimes,
  sceneCounter,
  splitLongWords,
  splitTimelineItem,
  subtitleAt,
  visibleLinks,
  voiceLevelAt,
  wrapWords,
  type Fit,
  type FitOptions,
  type Measure,
  type Rect,
  type SubtitleWord,
} from './velvetLayout';

type G = CanvasRenderingContext2D;

/** A fit with nothing to draw, for an index a list does not have. */
const EMPTY_FIT: Fit = { size: 1, lines: [], truncated: false };

/** The film's palette (Argon Velvet, 2026-11-16). */
const C = {
  bgDeep: '#05040A',
  obsTop: '#1D1B28',
  obsMid: '#0D0C14',
  obsBot: '#07060B',
  violetCore: '#7C4DFF',
  violetMid: '#9B7BFF',
  lavender: '#D6C6FF',
  gold: '#E8BA5A',
  goldBright: '#FFE08A',
  textPrimary: '#F7F5FF',
  textSecondary: '#B5AFCC',
  textMuted: '#6E6888',
  ink: '#07060B',
};

/** Local fonts only: the page has no network (doc 245 §9.1). */
const FONT_DISPLAY = 'Georgia, "Times New Roman", serif';
const FONT_SANS = '"Segoe UI", Inter, system-ui, -apple-system, sans-serif';
const FONT_MONO = '"Cascadia Code", Consolas, "SF Mono", Menlo, monospace';

/** The brand name in the editorial bar: a proper noun, the same in every language. */
const BRAND = 'MNEMOSYNE OS';

// ---------------------------------------------------------------------------
// Easing
// ---------------------------------------------------------------------------

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp(t), 3);
}
function easeOutQuint(t: number): number {
  return 1 - Math.pow(1 - clamp(t), 5);
}
function easeOutBack(t: number, overshoot = 1.35): number {
  const x = clamp(t);
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + overshoot * Math.pow(x - 1, 2);
}

// ---------------------------------------------------------------------------
// Shared chrome (from the 2026-11-16 films)
// ---------------------------------------------------------------------------

function bernoulliPoint(t: number, a: number, aspect = 1.08): { x: number; y: number } {
  const s = Math.sin(t);
  const c = Math.cos(t);
  const d = 1 + s * s;
  return { x: (a * c) / d, y: (a * s * c * aspect) / d };
}

function bernoulliFrame(t: number, a: number): { x: number; y: number; nx: number; ny: number } {
  const eps = 0.004;
  const p0 = bernoulliPoint(t - eps, a);
  const p1 = bernoulliPoint(t + eps, a);
  const p = bernoulliPoint(t, a);
  const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
  const tx = (p1.x - p0.x) / len;
  const ty = (p1.y - p0.y) / len;
  return { x: p.x, y: p.y, nx: -ty, ny: tx };
}

/** Dust motes: a fixed set, positions a function of t only. */
const DUST = Array.from({ length: 110 }, (_, i) => ({
  seed: i * 1.6180339,
  x: ((i * 1973) % 1000) / 1000,
  y: ((i * 7919) % 1000) / 1000,
  r: 1.0 + (i % 4) * 0.6,
  speed: 0.011 + (i % 7) * 0.0035,
  isGold: i % 5 === 0,
}));

interface SquircleOpts {
  alpha?: number;
  glowColor?: string;
  glowIntensity?: number;
  borderHighlight?: string;
  borderAlpha?: number;
  shadowBlur?: number;
}

/** The obsidian card: dark gradient, inner violet glow, lavender-to-gold rim. */
function drawObsidianSquircle(g: G, x: number, y: number, w: number, h: number, r: number, opts: SquircleOpts = {}): void {
  const { alpha = 1, glowColor = C.violetCore, glowIntensity = 0.35, borderHighlight = C.lavender, borderAlpha = 0.45, shadowBlur = 32 } = opts;
  if (alpha <= 0.002 || w <= 0 || h <= 0) return;
  const rr = Math.min(r, w / 2, h / 2);
  g.save();
  g.globalAlpha *= alpha;
  g.save();
  g.beginPath();
  g.roundRect(x, y, w, h, rr);
  g.shadowColor = glowColor;
  g.shadowBlur = shadowBlur * glowIntensity * 2;
  g.shadowOffsetY = 12;
  g.fillStyle = 'rgba(0,0,0,0.72)';
  g.fill();
  g.restore();

  g.beginPath();
  g.roundRect(x, y, w, h, rr);
  const grad = g.createLinearGradient(x, y, x + w * 0.6, y + h);
  grad.addColorStop(0, C.obsTop);
  grad.addColorStop(0.45, C.obsMid);
  grad.addColorStop(1, C.obsBot);
  g.fillStyle = grad;
  g.fill();

  const glow = g.createRadialGradient(x + w * 0.25, y + h * 0.2, 0, x + w * 0.4, y + h * 0.4, Math.max(w, h) * 0.85);
  glow.addColorStop(0, `rgba(124, 77, 255, ${0.14 * glowIntensity})`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fill();

  g.beginPath();
  g.roundRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5, Math.max(2, rr - 0.75));
  const rim = g.createLinearGradient(x, y, x, y + h);
  rim.addColorStop(0, borderHighlight);
  rim.addColorStop(0.5, 'rgba(169, 139, 255, 0.16)');
  rim.addColorStop(1, 'rgba(232, 186, 90, 0.26)');
  g.strokeStyle = rim;
  g.globalAlpha *= borderAlpha;
  g.lineWidth = 1.5;
  g.stroke();
  g.restore();
}

interface PillOpts {
  bg?: string;
  border?: string;
  color?: string;
  px?: number;
  h?: number;
  alpha?: number;
  maxWidth?: number;
}

/** A rounded label in mono capitals. Cut with an ellipsis if wider than `maxWidth`. Returns its width. */
function drawPill(g: G, x: number, y: number, text: string, opts: PillOpts = {}): number {
  const { bg = 'rgba(124, 77, 255, 0.16)', border = 'rgba(169, 139, 255, 0.5)', color = C.lavender, px = 13, h = 30, alpha = 1, maxWidth = Infinity } = opts;
  const padX = h * 0.47;
  g.save();
  g.globalAlpha *= alpha;
  g.font = `700 ${px}px ${FONT_MONO}`;
  const label = ellipsize(text, Math.max(10, maxWidth - padX * 2), (s) => g.measureText(s).width);
  const w = g.measureText(label).width + padX * 2;
  g.beginPath();
  g.roundRect(x, y, w, h, h / 2);
  g.fillStyle = bg;
  g.fill();
  g.strokeStyle = border;
  g.lineWidth = 1.2;
  g.stroke();
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, x + w / 2, y + h / 2 + 0.5);
  g.restore();
  return w;
}

/** The anamorphic flare: a wide, thin ellipse of light. */
function drawAnamorphicFlare(g: G, x: number, y: number, width: number, height: number, color: string, alpha: number): void {
  if (alpha <= 0.01) return;
  g.save();
  g.globalAlpha *= alpha;
  g.globalCompositeOperation = 'screen';
  const grad = g.createRadialGradient(x, y, 0, x, y, width * 0.5);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.2, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(x, y, width * 0.5, height, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

interface RibbonOpts {
  thickness?: number;
  progress?: number;
  time?: number;
  voicePulse?: number;
  goldMix?: number;
  comets?: number;
  alpha?: number;
}

/** The Moebius ribbon (a lemniscate with depth), the films' mark. */
function drawMobiusRibbon(g: G, cx: number, cy: number, a: number, opts: RibbonOpts = {}): void {
  const { thickness = 22, progress = 1, time = 0, voicePulse = 0, goldMix = 0, comets = 2, alpha = 1 } = opts;
  if (progress <= 0.005 || alpha <= 0.005) return;
  g.save();
  g.translate(cx, cy);
  g.globalAlpha *= alpha;

  const bloomR = a * 1.45;
  const bloom = g.createRadialGradient(0, 0, 0, 0, 0, bloomR);
  bloom.addColorStop(0, goldMix > 0.35 ? 'rgba(232, 186, 90, 0.28)' : 'rgba(124, 77, 255, 0.30)');
  bloom.addColorStop(0.55, 'rgba(123, 94, 167, 0.10)');
  bloom.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = bloom;
  g.beginPath();
  g.arc(0, 0, bloomR, 0, Math.PI * 2);
  g.fill();

  const N = 220;
  const maxStep = Math.floor(N * clamp(progress));
  const pulseW = thickness * (1 + voicePulse * 0.14);
  const segs: Array<{ t0: number; t1: number; tm: number; z: number }> = [];
  for (let i = 0; i < maxStep; i++) {
    const t0 = (i / N) * Math.PI * 2;
    const t1 = ((i + 1.35) / N) * Math.PI * 2;
    const tm = (t0 + t1) * 0.5;
    segs.push({ t0, t1, tm, z: Math.sin(tm) });
  }
  segs.sort((s1, s2) => s1.z - s2.z);
  for (const { t0, t1, tm, z } of segs) {
    const f0 = bernoulliFrame(t0, a);
    const f1 = bernoulliFrame(t1, a);
    const w0 = pulseW * 0.5 * (0.86 + 0.18 * (0.5 + 0.5 * z));
    const w1 = pulseW * 0.5 * (0.86 + 0.18 * (0.5 + 0.5 * Math.sin(t1)));
    const distUnder = Math.min(Math.abs(tm - 1.5 * Math.PI), Math.abs(tm + 0.5 * Math.PI));
    const occ = Math.exp(-Math.pow(distUnder / 0.34, 2)) * 0.68;
    const wave = 0.5 + 0.5 * Math.sin(tm * 2 - time * 2.4);
    const spec = Math.pow(Math.max(0, Math.sin(tm + 0.45 + time * 0.7)), 3);
    let r = lerp(115, 224, wave * 0.65 + spec * 0.35);
    let gg = lerp(84, 210, wave * 0.6 + spec * 0.4);
    let b = lerp(175, 255, 0.55 + wave * 0.3 + spec * 0.15);
    if (goldMix > 0) {
      r = lerp(r, 238, goldMix * 0.65);
      gg = lerp(gg, 192, goldMix * 0.65);
      b = lerp(b, 102, goldMix * 0.55);
    }
    const shade = 1 - occ;
    const col = `rgb(${Math.round(r * shade)},${Math.round(gg * shade)},${Math.round(b * shade)})`;
    g.beginPath();
    g.moveTo(f0.x + f0.nx * w0, f0.y + f0.ny * w0);
    g.lineTo(f1.x + f1.nx * w1, f1.y + f1.ny * w1);
    g.lineTo(f1.x - f1.nx * w1, f1.y - f1.ny * w1);
    g.lineTo(f0.x - f0.nx * w0, f0.y - f0.ny * w0);
    g.closePath();
    g.fillStyle = col;
    g.fill();
    g.strokeStyle = col;
    g.lineWidth = 1.2;
    g.stroke();
  }
  for (let c = 0; c < comets; c++) {
    const tc = (time * 1.35 + c * Math.PI) % (Math.PI * 2);
    if (tc / (Math.PI * 2) > progress) continue;
    const fc = bernoulliFrame(tc, a);
    const cometR = Math.max(10, pulseW * 0.55);
    const gc = g.createRadialGradient(fc.x, fc.y, 0, fc.x, fc.y, cometR);
    gc.addColorStop(0, '#FFFFFF');
    gc.addColorStop(0.35, c % 2 === 0 ? C.goldBright : C.lavender);
    gc.addColorStop(1, 'rgba(0,0,0,0)');
    g.save();
    g.globalCompositeOperation = 'screen';
    g.fillStyle = gc;
    g.beginPath();
    g.arc(fc.x, fc.y, cometR, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  g.restore();
}

interface KineticOpts {
  font: string;
  size: number;
  color?: string;
  align?: CanvasTextAlign;
  pillColor?: string | null;
  pillTextColor?: string;
  flare?: boolean;
}

/** One line of text rising into place through a mask, optionally on a gold pill, optionally with a flare. */
function drawKineticLine(g: G, text: string, x: number, y: number, progress: number, opts: KineticOpts): void {
  const { font, size, color = C.textPrimary, align = 'left', pillColor = null, pillTextColor = C.ink, flare = false } = opts;
  const p = clamp(progress);
  if (p <= 0.005 || !text) return;
  const slide = 1 - easeOutBack(p, 1.15);
  const alpha = easeOutCubic(Math.min(1, p * 1.6));
  g.save();
  g.font = font;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  const w = g.measureText(text).width;
  const h = size * 1.24;
  let leftX = x;
  if (align === 'center') leftX = x - w / 2;
  else if (align === 'right') leftX = x - w;
  g.beginPath();
  g.rect(leftX - 36, y - size * 1.15, w + 72, h * 1.28);
  g.clip();
  const drawY = y + slide * (size * 0.92);
  g.globalAlpha *= alpha;
  if (pillColor) {
    const pillP = easeOutQuint(clamp((p - 0.08) / 0.75));
    const padX = size * 0.32;
    g.save();
    g.beginPath();
    g.roundRect(leftX - padX, drawY - size * 0.84, (w + padX * 2) * pillP, size * 1.06, size * 0.22);
    g.fillStyle = pillColor;
    g.shadowColor = pillColor;
    g.shadowBlur = 24;
    g.fill();
    g.restore();
  }
  g.fillStyle = pillColor ? pillTextColor : color;
  g.fillText(text, x, drawY);
  g.restore();
  if (flare && p > 0.05 && p < 0.75) {
    const env = Math.sin(((p - 0.05) / 0.7) * Math.PI);
    drawAnamorphicFlare(g, leftX + w * p, y - size * 0.35, 340, 4, C.goldBright, env * 0.75);
  }
}

// ---------------------------------------------------------------------------
// The renderer
// ---------------------------------------------------------------------------

/** An image the page decoded before the film starts. */
export type VelvetImage = HTMLImageElement;

/** What main's capture calls for every frame. */
export interface VelvetRenderer {
  /** Draws the frame at `t` seconds, synchronously, on the page's canvas. */
  draw(t: number): void;
}

/** What both layouts of a timeline scene share: its items, where they go, and when each appears. */
interface TimelineRun {
  items: { date: string; text: string }[];
  n: number;
  area: Rect;
  /** Each item's reveal, 0..1. */
  reveal: number[];
  /** The item the voice is on, -1 before the first. */
  current: number;
  node: (cxN: number, cyN: number, p: number, current: boolean) => void;
  lineReach: (pos: (i: number) => number) => number;
}

/** The frame's fixed geometry, from its size alone. */
interface Frame {
  W: number;
  H: number;
  /** Scale against a 1080 px short side. */
  s: number;
  portrait: boolean;
  /** Side margin. */
  mx: number;
  /** Where scene content may go (below the bar, above the dock). */
  content: Rect;
  dock: Rect;
  dockFont: number;
  /** Lines the subtitle dock shows at once: two on a narrow portrait frame. */
  dockLines: number;
}

function frameOf(film: NoteFilm): Frame {
  const W = film.width;
  const H = film.height;
  const s = Math.min(W, H) / 1080;
  const portrait = H > W;
  const mx = (portrait ? 72 : 96) * s;
  const dockFont = (portrait ? 32 : 25) * s;
  const dockLines = portrait ? 2 : 1;
  const dockH = portrait ? dockFont * 1.3 * dockLines + 34 * s : 68 * s;
  const dockW = portrait ? W - mx * 2 : Math.min(1320 * s, W - mx * 2);
  // Portrait keeps the dock above the zone a phone's video UI covers.
  const dockY = portrait ? H - 250 * s - dockH : H - 96 * s;
  const dock = { x: (W - dockW) / 2, y: dockY, w: dockW, h: dockH };
  const top = 118 * s;
  const bottom = film.subtitles ? dockY - 40 * s : H - (portrait ? 250 : 72) * s;
  return { W, H, s, portrait, mx, content: { x: mx, y: top, w: W - mx * 2, h: bottom - top }, dock, dockFont, dockLines };
}

/** Builds a `Measure` for one font face on `g`. */
function measurer(g: G, weight: number, family: string, style = ''): Measure {
  return (text, px) => {
    g.font = `${style} ${weight} ${px}px ${family}`;
    return g.measureText(text).width;
  };
}

/**
 * Creates the Velvet renderer for `film` on `canvas`. Images are the decoded
 * images of the `image` scenes, by scene id. Text fits are computed once per
 * scene and cached: they do not depend on `t`.
 */
export function createVelvetRenderer(canvas: HTMLCanvasElement, film: NoteFilm, voice: NoteFilmVoice | null, images: ReadonlyMap<string, VelvetImage>): VelvetRenderer {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_2D_UNAVAILABLE');
  const main: G = ctx;
  const F = frameOf(film);
  const { W, H, s } = F;
  const scenes = [...film.scenes].sort((a, b) => a.at - b.at || a.index - b.index);
  const first = scenes[0];
  if (!first) throw new Error('NO_SCENES');
  const position = new Map(scenes.map((sc, i) => [sc.id, i]));

  // A second layer for crossfades: the chrome helpers set their own alpha, so
  // a scene that fades is drawn whole on the layer, then laid on at its alpha.
  const layerCanvas = document.createElement('canvas');
  layerCanvas.width = W;
  layerCanvas.height = H;
  const layerCtx = layerCanvas.getContext('2d');
  if (!layerCtx) throw new Error('CANVAS_2D_UNAVAILABLE');
  const layer: G = layerCtx;

  // Text is measured on a context of its own, so fitting never touches a drawing context's state.
  const measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) throw new Error('CANVAS_2D_UNAVAILABLE');
  const mDisplay = measurer(measureCtx, 700, FONT_DISPLAY);
  const mDisplayItalic = measurer(measureCtx, 600, FONT_DISPLAY, 'italic');
  const mSans = measurer(measureCtx, 600, FONT_SANS);
  const mSansBold = measurer(measureCtx, 700, FONT_SANS);
  const mSansMedium = measurer(measureCtx, 500, FONT_SANS);
  const mMono = measurer(measureCtx, 700, FONT_MONO);

  const fits = new Map<string, Fit>();
  /** A fit, computed once per scene and role. */
  function fit(key: string, text: string, opts: FitOptions, m: Measure): Fit {
    let f = fits.get(key);
    if (!f) {
      f = fitText(text, opts, m);
      fits.set(key, f);
    }
    return f;
  }
  /** Several texts fitted at one shared size (the smallest of their own fits), so a list reads evenly. */
  function fitAll(key: string, texts: string[], opts: FitOptions, m: Measure): Fit[] {
    const own = texts.map((tx, i) => fit(`${key}#own${i}`, tx, opts, m));
    const size = own.reduce((acc, f) => Math.min(acc, f.size), opts.maxSize);
    return texts.map((tx, i) => fit(`${key}#${i}`, tx, { ...opts, maxSize: size, minSize: Math.min(size, opts.minSize) }, m));
  }

  const chunkCache = new Map<string, { words: string[]; chunks: SubtitleWord[][] }>();

  // -------------------------------------------------------------------------
  // Chrome
  // -------------------------------------------------------------------------

  function drawBackdrop(g: G, t: number, sceneIndex: number, pulse: number): void {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#070510');
    bg.addColorStop(0.55, C.bgDeep);
    bg.addColorStop(1, '#030207');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    const big = Math.max(W, H);
    const x1 = W * (0.5 + 0.22 * Math.sin(t * 0.18 + sceneIndex * 0.8));
    const y1 = H * (0.44 + 0.12 * Math.cos(t * 0.15));
    const g1 = g.createRadialGradient(x1, y1, 0, x1, y1, big * 0.41);
    g1.addColorStop(0, `rgba(124, 77, 255, ${0.13 + pulse * 0.05})`);
    g1.addColorStop(0.55, 'rgba(91, 62, 150, 0.05)');
    g1.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = g1;
    g.fillRect(0, 0, W, H);

    const x2 = W * (0.5 - 0.26 * Math.cos(t * 0.16 + sceneIndex));
    const y2 = H * (0.58 + 0.1 * Math.sin(t * 0.21));
    const g2 = g.createRadialGradient(x2, y2, 0, x2, y2, big * 0.32);
    g2.addColorStop(0, 'rgba(232, 186, 90, 0.075)');
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = g2;
    g.fillRect(0, 0, W, H);

    g.save();
    g.strokeStyle = 'rgba(169, 139, 255, 0.032)';
    g.lineWidth = 1;
    const step = 120 * s;
    g.beginPath();
    for (let gx = (W % step) / 2; gx < W; gx += step) {
      g.moveTo(gx, 0);
      g.lineTo(gx, H);
    }
    for (let gy = (H % step) / 2; gy < H; gy += step) {
      g.moveTo(0, gy);
      g.lineTo(W, gy);
    }
    g.stroke();
    g.restore();

    g.save();
    for (const d of DUST) {
      const px = ((d.x + t * d.speed * 0.25) % 1) * W;
      const py = ((((d.y - t * d.speed) % 1) + 1) % 1) * H;
      g.globalAlpha = (0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.2 + d.seed))) * 0.55;
      g.fillStyle = d.isGold ? C.goldBright : C.lavender;
      g.beginPath();
      g.arc(px, py, d.r * s, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  function drawTopBar(g: G, t: number, sc: NoteFilmScene): void {
    const y = 30 * s;
    const box = 44 * s;
    const x = F.mx;
    drawObsidianSquircle(g, x, y, box, box, 11 * s, { glowIntensity: 0.45, borderAlpha: 0.55, shadowBlur: 16 });
    drawMobiusRibbon(g, x + box / 2, y + box / 2, 13.5 * s, { thickness: 3.6 * s, time: t, comets: 0 });

    // The counter pill, right.
    const count = scenes.length;
    const pos = (position.get(sc.id) ?? 0) + 1;
    const counter = sceneCounter(pos, count);
    g.save();
    g.font = `700 ${15 * s}px ${FONT_MONO}`;
    const counterW = g.measureText(counter).width;
    g.restore();
    const showDots = count <= 12;
    const dotStep = 14 * s;
    const dotsW = showDots ? (count - 1) * dotStep + 10 * s : 0;
    const pad = 18 * s;
    const pillW = pad + counterW + (showDots ? 20 * s + dotsW : 0) + pad;
    const pillX = F.W - F.mx - pillW;
    drawObsidianSquircle(g, pillX, y, pillW, box, 12 * s, { glowIntensity: 0.2, borderAlpha: 0.3, shadowBlur: 14 });
    g.save();
    g.font = `700 ${15 * s}px ${FONT_MONO}`;
    g.fillStyle = C.goldBright;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(counter, pillX + pad, y + box / 2 + 1);
    if (showDots) {
      const dx0 = pillX + pad + counterW + 20 * s + 5 * s;
      for (let i = 0; i < count; i++) {
        g.beginPath();
        g.arc(dx0 + i * dotStep, y + box / 2, (i === pos - 1 ? 4.2 : 2.5) * s, 0, Math.PI * 2);
        g.fillStyle = i === pos - 1 ? C.goldBright : i < pos - 1 ? C.violetMid : 'rgba(181,175,204,0.28)';
        g.fill();
      }
    }
    g.restore();

    // Brand and the note's title, left, cut to the room left by the pill.
    const textX = x + box + 16 * s;
    const room = Math.max(40 * s, pillX - 24 * s - textX);
    g.save();
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = `700 ${16 * s}px ${FONT_SANS}`;
    g.fillStyle = C.textPrimary;
    g.fillText(ellipsize(BRAND, room, (q) => g.measureText(q).width), textX, y + 14 * s);
    g.font = `500 ${13 * s}px ${FONT_MONO}`;
    g.fillStyle = C.gold;
    const title = normalizeSpaces(film.title).toLocaleUpperCase();
    if (title) g.fillText(ellipsize(title, room, (q) => g.measureText(q).width), textX, y + 33 * s);
    g.restore();
  }

  function drawSubtitleDock(g: G, t: number, pulse: number): void {
    const heard = subtitleAt(scenes, t);
    if (!heard) return;
    const { dock, dockFont, dockLines } = F;
    const fontAt = (px: number): string => `600 ${px}px ${FONT_SANS}`;
    const avail = dock.w - 56 * s;
    const mDock = (q: string, px = dockFont): number => mSans(q, px);
    let cached = chunkCache.get(heard.scene.id);
    if (!cached) {
      // Words wider than the dock (a language without spaces, a URL) are cut into pieces that fit.
      const pieces = splitLongWords(normalizeSpaces(heard.scene.say).split(' '), avail, (q) => mDock(q));
      cached = { words: pieces, chunks: chunkWords(pieces, (q) => mDock(q), avail, dockLines > 1 ? 18 : 12, dockLines) };
      chunkCache.set(heard.scene.id, cached);
    }
    const { words, chunks } = cached;
    const activeIdx = activeWordIndex(words, heard.progress);
    const chunk = chunks.find((ch) => activeIdx >= (ch[0]?.idx ?? 0) && activeIdx <= (ch[ch.length - 1]?.idx ?? -1)) ?? chunks[0];
    if (!chunk) return;
    // A word still wider than the dock (rounding): shrink it, the clip holds the rest.
    const widest = Math.max(...chunk.map((w) => mDock(w.word)));
    const size = widest > avail ? Math.max(dockFont * 0.5, (dockFont * avail) / widest) : dockFont;
    const lines = wrapWords(chunk, (q) => mDock(q, size), avail);

    drawObsidianSquircle(g, dock.x, dock.y, dock.w, dock.h, 16 * s, { alpha: 0.9, glowIntensity: 0.25 + pulse * 0.2, borderAlpha: 0.35, shadowBlur: 20 });
    g.save();
    g.beginPath();
    g.rect(dock.x, dock.y, dock.w, dock.h);
    g.clip();
    g.font = fontAt(size);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    const lineH = size * 1.3;
    const firstY = dock.y + (dock.h - 6 * s) / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((line, li) => {
      const total = mDock(line.map((w) => w.word).join(' '), size);
      const x0 = Math.max(dock.x + 28 * s, (W - total) / 2);
      const wy = firstY + li * lineH;
      let prefix = '';
      for (const item of line) {
        // Each word sits where it falls in the measured line, so spacing matches the wrap.
        const wx = x0 + (prefix ? mDock(`${prefix} `, size) : 0);
        const ww = mDock(item.word, size);
        if (item.idx === activeIdx) {
          g.beginPath();
          g.roundRect(wx - 7 * s, wy - size * 0.72, ww + 14 * s, size * 1.44, 8 * s);
          g.fillStyle = 'rgba(232, 186, 90, 0.20)';
          g.fill();
          g.fillStyle = C.goldBright;
        } else {
          g.fillStyle = item.idx < activeIdx ? C.textPrimary : 'rgba(181, 175, 204, 0.56)';
        }
        g.fillText(item.word, wx, wy + 1);
        prefix = prefix ? `${prefix} ${item.word}` : item.word;
      }
    });
    const barX = dock.x + 24 * s;
    const barW = dock.w - 48 * s;
    const barY = dock.y + dock.h - 6 * s;
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(barX, barY, barW, 2 * s);
    g.fillStyle = C.gold;
    g.fillRect(barX, barY, barW * heard.progress, 2 * s);
    g.restore();
  }

  /** The kicker pill at the top of the content area. Returns the y where the scene's own content starts. */
  function drawKicker(g: G, sc: NoteFilmScene, local: number, x = F.content.x, y = F.content.y): number {
    const h = 40 * s;
    const kicker = normalizeSpaces(sc.kicker ?? '');
    if (kicker) {
      drawPill(g, x, y, kicker.toLocaleUpperCase(), {
        px: 16 * s,
        h,
        border: C.violetMid,
        alpha: easeOutCubic(local / 0.5),
        maxWidth: F.content.w,
      });
    }
    return y + h + 30 * s;
  }

  /** Draws a fitted block of lines, each rising in turn. Returns the block's height. */
  function drawLines(g: G, f: Fit, x: number, y: number, local: number, start: number, o: { font: (px: number) => string; color?: string; align?: CanvasTextAlign; lh: number; stagger?: number; flareLast?: boolean; pillLast?: boolean }): number {
    const lh = f.size * o.lh;
    f.lines.forEach((line, i) => {
      const last = i === f.lines.length - 1;
      drawKineticLine(g, line, x, y + f.size * 0.92 + i * lh, (local - start - i * (o.stagger ?? 0.16)) / 0.8, {
        font: o.font(f.size),
        size: f.size,
        color: o.color,
        align: o.align,
        flare: !!o.flareLast && last,
        pillColor: o.pillLast && last ? C.goldBright : null,
      });
    });
    return f.lines.length * lh;
  }

  const displayFont = (px: number): string => `700 ${px}px ${FONT_DISPLAY}`;

  /** A scene headline at the top of the content, left aligned. Returns the y below it. */
  function drawHeadline(g: G, sc: NoteFilmScene, local: number, top: number, maxSize: number, maxLines: number, maxFrac: number): number {
    const c = F.content;
    const f = fit(`${sc.id}:headline`, sc.headline, {
      maxWidth: c.w, maxHeight: c.h * maxFrac, maxLines, maxSize: maxSize * s, minSize: 34 * s, lineHeight: 1.18,
    }, mDisplay);
    const h = drawLines(g, f, c.x, top, local, 0.15, { font: displayFont, lh: 1.18, flareLast: true });
    return top + h + 34 * s;
  }

  // -------------------------------------------------------------------------
  // Scenes, one generic renderer per type (doc 245 §5.2)
  // -------------------------------------------------------------------------

  function sceneTitle(g: G, sc: NoteFilmScene, t: number, pulse: number): void {
    const local = t - sc.at;
    const c = F.content;
    const top = drawKicker(g, sc, local);
    const area = { x: c.x, y: top, w: c.w, h: c.y + c.h - top };
    const a = Math.min(area.w, area.h) * (F.portrait ? 0.2 : 0.17);
    const ribbonH = a * 1.9;
    const gapRT = 40 * s;
    const ruleRoom = 40 * s;
    const f = fit(`${sc.id}:title`, sc.headline, {
      maxWidth: area.w * (F.portrait ? 1 : 0.88), maxHeight: area.h - ribbonH - gapRT - ruleRoom,
      maxLines: F.portrait ? 5 : 3, maxSize: (F.portrait ? 104 : 112) * s, minSize: 44 * s, lineHeight: 1.14,
    }, mDisplay);
    const blockH = f.lines.length * f.size * 1.14;
    // Ribbon and headline as one group, centred in the room under the kicker.
    const groupTop = area.y + Math.max(0, (area.h - ribbonH - gapRT - blockH - ruleRoom) / 2);
    const ribbonY = groupTop + ribbonH / 2;
    drawMobiusRibbon(g, W / 2, ribbonY, a, {
      thickness: a * 0.16, progress: easeOutCubic(local / 1.6), time: t, voicePulse: pulse, goldMix: 0.25, alpha: 0.95,
    });
    const y0 = groupTop + ribbonH + gapRT;
    drawLines(g, f, W / 2, y0, local, 0.5, { font: displayFont, align: 'center', lh: 1.14, stagger: 0.2, flareLast: true });
    const ruleP = easeOutQuint((local - 1.1) / 1.0);
    if (ruleP > 0) {
      const rw = 220 * s * ruleP;
      g.save();
      g.fillStyle = C.gold;
      g.globalAlpha *= 0.85;
      g.fillRect(W / 2 - rw / 2, y0 + blockH + 18 * s, rw, 3 * s);
      g.restore();
    }
  }

  function scenePoints(g: G, sc: NoteFilmScene, t: number, pulse: number): void {
    const local = t - sc.at;
    const c = F.content;
    let y = drawKicker(g, sc, local);
    y = drawHeadline(g, sc, local, y, F.portrait ? 64 : 66, F.portrait ? 3 : 2, 0.26);
    const items = (sc.items ?? []).map(normalizeSpaces).filter(Boolean);
    const n = items.length;
    if (n === 0) return;
    const areaH = c.y + c.h - y;
    const gap = 18 * s;
    const rowH = Math.min((areaH - gap * (n - 1)) / n, (F.portrait ? 200 : 150) * s);
    const pad = 22 * s;
    const badge = Math.min(rowH - pad * 2, 58 * s);
    const textX = c.x + pad + badge + 26 * s;
    const textW = c.x + c.w - pad - textX;
    const fitsList = fitAll(`${sc.id}:items`, items, {
      maxWidth: textW, maxHeight: rowH - pad * 1.4, maxLines: F.portrait ? 4 : 2, maxSize: (F.portrait ? 44 : 36) * s, minSize: 20 * s, lineHeight: 1.22,
    }, mSans);
    const times = revealTimes(n, sc.voAt, sc.voEnd);
    const blockH = n * rowH + (n - 1) * gap;
    let ry = y + Math.max(0, (areaH - blockH) / 2) * 0.5;
    const current = times.reduce((acc, at, i) => (t >= at ? i : acc), -1);
    for (let i = 0; i < n; i++) {
      const p = easeOutCubic((t - (times[i] ?? sc.voAt)) / 0.55);
      if (p > 0.005) {
        const shift = (1 - p) * 60 * s;
        const isCurrent = i === current;
        drawObsidianSquircle(g, c.x + shift, ry, c.w, rowH, 18 * s, {
          alpha: p,
          glowColor: isCurrent ? C.gold : C.violetCore,
          glowIntensity: isCurrent ? 0.35 + pulse * 0.2 : 0.16,
          borderHighlight: isCurrent ? C.goldBright : C.lavender,
          borderAlpha: isCurrent ? 0.7 : 0.4,
          shadowBlur: 20,
        });
        g.save();
        g.globalAlpha *= p;
        const bx = c.x + shift + pad;
        const by = ry + (rowH - badge) / 2;
        g.beginPath();
        g.roundRect(bx, by, badge, badge, badge * 0.3);
        g.fillStyle = isCurrent ? 'rgba(232, 186, 90, 0.22)' : 'rgba(124, 77, 255, 0.18)';
        g.fill();
        g.strokeStyle = isCurrent ? C.goldBright : C.violetMid;
        g.lineWidth = 1.2 * s;
        g.stroke();
        g.font = `700 ${badge * 0.4}px ${FONT_MONO}`;
        g.fillStyle = isCurrent ? C.goldBright : C.lavender;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(i + 1).padStart(2, '0'), bx + badge / 2, by + badge / 2 + 1);
        const f = fitsList[i] ?? EMPTY_FIT;
        const lh = f.size * 1.22;
        const ty = ry + (rowH - f.lines.length * lh) / 2;
        g.font = `600 ${f.size}px ${FONT_SANS}`;
        g.fillStyle = isCurrent ? C.textPrimary : C.textSecondary;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        f.lines.forEach((line, li) => g.fillText(line, textX + shift, ty + lh * (li + 0.5)));
        g.restore();
      }
      ry += rowH + gap;
    }
  }

  function sceneQuote(g: G, sc: NoteFilmScene, t: number): void {
    const local = t - sc.at;
    const c = F.content;
    const top = drawKicker(g, sc, local);
    const area = { x: c.x, y: top, w: c.w, h: c.y + c.h - top };
    const maxW = area.w * (F.portrait ? 1 : 0.84);
    const f = fit(`${sc.id}:quote`, sc.headline, {
      maxWidth: maxW, maxHeight: area.h * 0.72, maxLines: F.portrait ? 9 : 5, maxSize: (F.portrait ? 80 : 84) * s, minSize: 34 * s, lineHeight: 1.26,
    }, mDisplayItalic);
    const blockH = f.lines.length * f.size * 1.26;
    const markSize = Math.min(220 * s, area.h * 0.3);
    const attributionH = 60 * s;
    const y0 = area.y + Math.max(markSize * 0.55, (area.h - blockH - attributionH) / 2);
    // The opening quotation mark, large and quiet, above the first line.
    const markP = easeOutCubic(local / 0.8);
    g.save();
    g.globalAlpha *= 0.4 * markP;
    g.font = `700 ${markSize}px ${FONT_DISPLAY}`;
    g.fillStyle = C.gold;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText('\u201c', W / 2, y0 + markSize * 0.42);
    g.restore();
    drawLines(g, f, W / 2, y0, local, 0.4, {
      font: (px) => `italic 600 ${px}px ${FONT_DISPLAY}`, align: 'center', lh: 1.26, stagger: 0.22,
    });
    // Attribution: the note it comes from.
    const title = normalizeSpaces(film.title);
    const aP = easeOutCubic((local - 0.6 - f.lines.length * 0.22) / 0.7);
    if (title && aP > 0) {
      const ay = y0 + blockH + 34 * s;
      g.save();
      g.globalAlpha *= aP;
      g.fillStyle = C.gold;
      g.fillRect(W / 2 - 30 * s, ay, 60 * s, 2 * s);
      g.font = `500 ${18 * s}px ${FONT_MONO}`;
      g.fillStyle = C.textSecondary;
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillText(ellipsize(title.toLocaleUpperCase(), maxW, (q) => g.measureText(q).width), W / 2, ay + 16 * s);
      g.restore();
    }
  }

  function sceneFigure(g: G, sc: NoteFilmScene, t: number, pulse: number): void {
    const local = t - sc.at;
    const c = F.content;
    let y = drawKicker(g, sc, local);
    y = drawHeadline(g, sc, local, y, F.portrait ? 56 : 52, 2, 0.2);
    const figure = sc.figure ?? { value: '', label: '' };
    const value = normalizeSpaces(figure.value);
    const area = { x: c.x, y, w: c.w, h: c.y + c.h - y };
    const vf = fit(`${sc.id}:value`, value, {
      maxWidth: area.w * 0.92, maxHeight: area.h * 0.55, maxLines: 2, maxSize: (F.portrait ? 240 : 250) * s, minSize: 60 * s, lineHeight: 1.0,
    }, mSansBold);
    const lf = fit(`${sc.id}:label`, figure.label, {
      maxWidth: area.w * 0.8, maxHeight: area.h * 0.3, maxLines: F.portrait ? 4 : 3, maxSize: 44 * s, minSize: 22 * s, lineHeight: 1.25,
    }, mSansMedium);
    const valueH = vf.lines.length * vf.size;
    const labelH = lf.lines.length * lf.size * 1.25;
    const gapVL = 44 * s;
    const y0 = area.y + Math.max(0, (area.h - valueH - gapVL - labelH) / 2);
    const cx = W / 2;
    const cy = y0 + valueH / 2;

    const appear = easeOutCubic((local - 0.2) / 0.8);
    const halo = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(area.w, valueH) * 0.45);
    halo.addColorStop(0, `rgba(232, 186, 90, ${(0.16 + pulse * 0.08) * appear})`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, W, H);

    // The count runs while the voice starts, then holds the exact value.
    const countStart = Math.max(sc.at + 0.3, sc.voAt - 0.2);
    const countP = easeOutCubic((t - countStart) / 1.6);
    const lines = vf.lines.length === 1 && countsUp(value) ? [countUpText(vf.lines[0] ?? value, countP)] : vf.lines;
    g.save();
    g.globalAlpha *= appear;
    // Sans for the figure: its digits line up, the serif's old-style digits do not.
    g.font = `700 ${vf.size}px ${FONT_SANS}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const grad = g.createLinearGradient(0, y0, 0, y0 + valueH);
    grad.addColorStop(0, C.goldBright);
    grad.addColorStop(1, C.gold);
    g.fillStyle = grad;
    g.shadowColor = 'rgba(232, 186, 90, 0.45)';
    g.shadowBlur = 40 * s;
    lines.forEach((line, i) => g.fillText(line, cx, y0 + vf.size * (i + 0.86)));
    g.restore();

    const ruleP = easeOutQuint((local - 0.6) / 0.9);
    const ly = y0 + valueH + gapVL;
    if (ruleP > 0) {
      g.save();
      g.fillStyle = C.violetMid;
      g.fillRect(cx - 90 * s * ruleP, ly - gapVL * 0.5, 180 * s * ruleP, 2 * s);
      g.restore();
    }
    drawLines(g, lf, cx, ly, local, 0.8, { font: (px) => `500 ${px}px ${FONT_SANS}`, color: C.textSecondary, align: 'center', lh: 1.25 });
  }

  function sceneTimeline(g: G, sc: NoteFilmScene, t: number, pulse: number): void {
    const local = t - sc.at;
    const c = F.content;
    let y = drawKicker(g, sc, local);
    y = drawHeadline(g, sc, local, y, F.portrait ? 60 : 60, 2, 0.22);
    const items = (sc.items ?? []).map(splitTimelineItem).filter((it) => it.date || it.text);
    const n = items.length;
    if (n === 0) return;
    const area = { x: c.x, y, w: c.w, h: c.y + c.h - y };
    const times = revealTimes(n, sc.voAt, sc.voEnd);
    const reveal = times.map((at) => easeOutCubic((t - at) / 0.6));
    const node = (cxN: number, cyN: number, p: number, current: boolean): void => {
      if (p <= 0.005) return;
      const r = 12 * s * easeOutBack(p);
      g.save();
      if (current) {
        const glow = g.createRadialGradient(cxN, cyN, 0, cxN, cyN, 46 * s);
        glow.addColorStop(0, `rgba(255, 224, 138, ${0.45 + pulse * 0.2})`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = glow;
        g.beginPath();
        g.arc(cxN, cyN, 46 * s, 0, Math.PI * 2);
        g.fill();
      }
      g.beginPath();
      g.arc(cxN, cyN, Math.max(0, r), 0, Math.PI * 2);
      g.fillStyle = current ? C.goldBright : C.violetMid;
      g.fill();
      g.lineWidth = 3 * s;
      g.strokeStyle = C.bgDeep;
      g.stroke();
      g.restore();
    };
    const current = times.reduce((acc, at, i) => (t >= at ? i : acc), -1);
    // How far the frieze is drawn: up to the last node revealed, easing to it.
    const lineReach = (pos: (i: number) => number): number => {
      let reach = pos(0);
      for (let i = 1; i < n; i++) reach = lerp(reach, pos(i), reveal[i] ?? 0);
      return reach;
    };

    const run: TimelineRun = { items, n, area, reveal, current, node, lineReach };
    if (!F.portrait) {
      timelineAcross(g, sc, run);
    } else {
      timelineDown(g, sc, run);
    }
  }

  /** The landscape frieze: one column per item, dates above the line, texts below. */
  function timelineAcross(g: G, sc: NoteFilmScene, run: TimelineRun): void {
    const { items, n, area, reveal, current, node, lineReach } = run;
    const colW = area.w / n;
    const dateBand = 80 * s;
    const textGap = 44 * s;
    const xs = (i: number): number => area.x + colW * (i + 0.5);
    const dateFits = fitAll(`${sc.id}:dates`, items.map((it) => it.date), {
      maxWidth: colW * 0.9, maxHeight: 60 * s, maxLines: 1, maxSize: 40 * s, minSize: 20 * s, lineHeight: 1.1,
    }, mMono);
    const textFits = fitAll(`${sc.id}:texts`, items.map((it) => it.text), {
      maxWidth: colW * 0.86, maxHeight: area.h - dateBand - textGap, maxLines: 5, maxSize: 34 * s, minSize: 17 * s, lineHeight: 1.28,
    }, mSansMedium);
    // Dates, frieze and texts as one block, centred in the room under the headline.
    const textH = textFits.reduce((m, tf) => Math.max(m, tf.lines.length * tf.size * 1.28), 0);
    const lineY = area.y + dateBand + Math.max(0, (area.h - dateBand - textGap - textH) / 2);
    const textTop = lineY + textGap;
    g.save();
    g.strokeStyle = 'rgba(169, 139, 255, 0.18)';
    g.lineWidth = 2 * s;
    g.beginPath();
    g.moveTo(xs(0), lineY);
    g.lineTo(xs(n - 1), lineY);
    g.stroke();
    const reach = (reveal[0] ?? 0) > 0 ? lineReach(xs) : xs(0);
    const lg = g.createLinearGradient(xs(0), 0, xs(n - 1), 0);
    lg.addColorStop(0, C.violetMid);
    lg.addColorStop(1, C.goldBright);
    g.strokeStyle = lg;
    g.lineWidth = 3 * s;
    g.beginPath();
    g.moveTo(xs(0), lineY);
    g.lineTo(reach, lineY);
    g.stroke();
    g.restore();
    items.forEach((_, i) => {
      const p = reveal[i] ?? 0;
      node(xs(i), lineY, p, i === current);
      if (p <= 0.005) return;
      g.save();
      g.globalAlpha *= p;
      const lift = (1 - p) * 24 * s;
      const df = dateFits[i] ?? EMPTY_FIT;
      if (df.lines.length) {
        g.font = `700 ${df.size}px ${FONT_MONO}`;
        g.fillStyle = i === current ? C.goldBright : C.gold;
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        g.fillText(df.lines[0] ?? '', xs(i), lineY - 30 * s + lift);
      }
      const tf = textFits[i] ?? EMPTY_FIT;
      g.font = `500 ${tf.size}px ${FONT_SANS}`;
      g.fillStyle = i === current ? C.textPrimary : C.textSecondary;
      g.textAlign = 'center';
      g.textBaseline = 'top';
      tf.lines.forEach((line, li) => g.fillText(line, xs(i), textTop + li * tf.size * 1.28 + lift));
      g.restore();
    });
  }

  /** The portrait frieze: one row per item down a vertical line, date then text beside it. */
  function timelineDown(g: G, sc: NoteFilmScene, run: TimelineRun): void {
    const { items, n, area, reveal, current, node, lineReach } = run;
    const rowH = Math.min(area.h / n, 300 * s);
    const lineX = area.x + 22 * s;
    const top = area.y + Math.max(0, (area.h - rowH * n) / 2);
    const ys = (i: number): number => top + rowH * i + 26 * s;
    const textX = lineX + 48 * s;
    const textW = area.x + area.w - textX;
    const dateFits = fitAll(`${sc.id}:dates`, items.map((it) => it.date), {
      maxWidth: textW, maxHeight: 50 * s, maxLines: 1, maxSize: 38 * s, minSize: 20 * s, lineHeight: 1.1,
    }, mMono);
    const textFits = fitAll(`${sc.id}:texts`, items.map((it) => it.text), {
      maxWidth: textW, maxHeight: rowH - (dateFits.some((df) => df.lines.length > 0) ? 70 : 20) * s, maxLines: 4, maxSize: 40 * s, minSize: 18 * s, lineHeight: 1.26,
    }, mSansMedium);
    g.save();
    g.strokeStyle = 'rgba(169, 139, 255, 0.18)';
    g.lineWidth = 2 * s;
    g.beginPath();
    g.moveTo(lineX, ys(0));
    g.lineTo(lineX, ys(n - 1));
    g.stroke();
    const reach = (reveal[0] ?? 0) > 0 ? lineReach(ys) : ys(0);
    const lg = g.createLinearGradient(0, ys(0), 0, ys(n - 1));
    lg.addColorStop(0, C.violetMid);
    lg.addColorStop(1, C.goldBright);
    g.strokeStyle = lg;
    g.lineWidth = 3 * s;
    g.beginPath();
    g.moveTo(lineX, ys(0));
    g.lineTo(lineX, reach);
    g.stroke();
    g.restore();
    items.forEach((it, i) => {
      const p = reveal[i] ?? 0;
      node(lineX, ys(i), p, i === current);
      if (p <= 0.005) return;
      g.save();
      g.globalAlpha *= p;
      const shift = (1 - p) * 30 * s;
      let ty = ys(i);
      const df = dateFits[i] ?? EMPTY_FIT;
      if (df.lines.length && it.date) {
        g.font = `700 ${df.size}px ${FONT_MONO}`;
        g.fillStyle = i === current ? C.goldBright : C.gold;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillText(df.lines[0] ?? '', textX + shift, ty);
        ty += df.size * 0.7 + 12 * s;
      } else {
        ty -= (textFits[i] ?? EMPTY_FIT).size * 0.6;
      }
      const tf = textFits[i] ?? EMPTY_FIT;
      g.font = `500 ${tf.size}px ${FONT_SANS}`;
      g.fillStyle = i === current ? C.textPrimary : C.textSecondary;
      g.textBaseline = 'top';
      g.textAlign = 'left';
      tf.lines.forEach((line, li) => g.fillText(line, textX + shift, ty + li * tf.size * 1.26));
      g.restore();
    });
  }

  function sceneLinks(g: G, sc: NoteFilmScene, t: number, pulse: number): void {
    const local = t - sc.at;
    const c = F.content;
    let y = drawKicker(g, sc, local);
    y = drawHeadline(g, sc, local, y, F.portrait ? 56 : 54, 2, 0.2);
    const area = { x: c.x, y, w: c.w, h: c.y + c.h - y };
    const { shown, more } = visibleLinks(sc.links ?? [], 8);
    const labels = more > 0 ? [...shown, `+${more}`] : shown;
    const n = labels.length;
    const nodeW = Math.min((F.portrait ? 300 : 330) * s, area.w * 0.42);
    const nodeH = 92 * s;
    const cx = area.x + area.w / 2;
    const cy = area.y + area.h / 2;
    const centerText = normalizeSpaces(sc.center ?? '') || normalizeSpaces(film.title) || normalizeSpaces(sc.headline);
    const centerW = Math.min((F.portrait ? 440 : 460) * s, area.w * 0.6);
    const centerH = Math.min(150 * s, Math.max(nodeH, area.h * 0.3));
    const inset = 6 * s;
    const pts = linkPositions(n, { x: area.x + inset, y: area.y + inset, w: area.w - inset * 2, h: area.h - inset * 2 }, nodeW, nodeH,
      { x: cx - centerW / 2, y: cy - centerH / 2, w: centerW, h: centerH }, 24 * s);
    // Every line is out by 80 % of the take, so the last note is seen while the voice still speaks.
    const times = revealTimes(n, sc.voAt, sc.voAt + Math.max(0, sc.voEnd - sc.voAt) * 0.8);
    const cf = fit(`${sc.id}:center`, centerText, {
      maxWidth: centerW - 44 * s, maxHeight: centerH - 30 * s, maxLines: 2, maxSize: 42 * s, minSize: 20 * s, lineHeight: 1.16,
    }, mDisplay);
    const nodeFits = fitAll(`${sc.id}:nodes`, labels, {
      maxWidth: nodeW - 36 * s, maxHeight: nodeH - 22 * s, maxLines: 2, maxSize: 28 * s, minSize: 16 * s, lineHeight: 1.18,
    }, mSans);

    // The lines draw out from the centre, one per linked note, in voice order.
    g.save();
    g.lineCap = 'round';
    pts.forEach((p, i) => {
      const lp = easeOutCubic((t - (times[i] ?? sc.voAt)) / 0.5);
      if (lp <= 0.005) return;
      const ex = lerp(cx, p.x, lp);
      const ey = lerp(cy, p.y, lp);
      const lg = g.createLinearGradient(cx, cy, p.x, p.y);
      lg.addColorStop(0, 'rgba(255, 224, 138, 0.85)');
      lg.addColorStop(1, 'rgba(155, 123, 255, 0.55)');
      g.strokeStyle = lg;
      g.lineWidth = 2.2 * s;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(ex, ey);
      g.stroke();
    });
    g.restore();

    const cp = easeOutBack(local / 0.8, 1.2);
    if (cp > 0.005) {
      g.save();
      g.translate(cx, cy);
      g.scale(Math.max(0.01, cp), Math.max(0.01, cp));
      drawObsidianSquircle(g, -centerW / 2, -centerH / 2, centerW, centerH, 26 * s, {
        glowColor: C.gold, glowIntensity: 0.4 + pulse * 0.25, borderHighlight: C.goldBright, borderAlpha: 0.75,
      });
      g.font = `700 ${cf.size}px ${FONT_DISPLAY}`;
      g.fillStyle = C.textPrimary;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const lh = cf.size * 1.16;
      cf.lines.forEach((line, i) => g.fillText(line, 0, (i - (cf.lines.length - 1) / 2) * lh));
      g.restore();
    }

    pts.forEach((p, i) => {
      const np = easeOutBack((t - (times[i] ?? sc.voAt) - 0.3) / 0.55, 1.3);
      if (np <= 0.005) return;
      const isMore = more > 0 && i === n - 1;
      g.save();
      g.translate(p.x, p.y);
      g.scale(Math.max(0.01, np), Math.max(0.01, np));
      drawObsidianSquircle(g, -nodeW / 2, -nodeH / 2, nodeW, nodeH, 20 * s, { glowIntensity: 0.3, borderAlpha: 0.5, shadowBlur: 18 });
      const f = nodeFits[i] ?? EMPTY_FIT;
      g.font = isMore ? `700 ${30 * s}px ${FONT_MONO}` : `600 ${f.size}px ${FONT_SANS}`;
      g.fillStyle = isMore ? C.goldBright : C.lavender;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const lh = f.size * 1.18;
      f.lines.forEach((line, li) => g.fillText(line, 0, (li - (f.lines.length - 1) / 2) * lh));
      g.restore();
    });
  }

  function sceneImage(g: G, sc: NoteFilmScene, t: number): void {
    const local = t - sc.at;
    const img = images.get(sc.id);
    if (img) {
      const k = (t - sc.at) / Math.max(0.1, sc.until - sc.at);
      const r = kenBurnsRect(img.naturalWidth, img.naturalHeight, W, H, k, sc.index % 2 === 0 ? 1 : -1);
      g.save();
      g.globalAlpha *= easeOutCubic(local / 0.6);
      g.drawImage(img, r.x, r.y, r.w, r.h);
      g.restore();
    }
    // Shade for the bar on top and the band at the bottom.
    const topShade = g.createLinearGradient(0, 0, 0, 170 * s);
    topShade.addColorStop(0, 'rgba(5, 4, 10, 0.78)');
    topShade.addColorStop(1, 'rgba(5, 4, 10, 0)');
    g.fillStyle = topShade;
    g.fillRect(0, 0, W, 170 * s);
    const c = F.content;
    const f = fit(`${sc.id}:band`, sc.headline, {
      maxWidth: c.w, maxHeight: c.h * 0.32, maxLines: F.portrait ? 4 : 2, maxSize: (F.portrait ? 70 : 72) * s, minSize: 34 * s, lineHeight: 1.16,
    }, mDisplay);
    const blockH = f.lines.length * f.size * 1.16;
    const bandTop = c.y + c.h - blockH;
    const shadeTop = Math.max(0, bandTop - 220 * s);
    const bottomShade = g.createLinearGradient(0, shadeTop, 0, H);
    bottomShade.addColorStop(0, 'rgba(5, 4, 10, 0)');
    bottomShade.addColorStop(0.35, 'rgba(5, 4, 10, 0.72)');
    bottomShade.addColorStop(1, 'rgba(5, 4, 10, 0.94)');
    g.fillStyle = bottomShade;
    g.fillRect(0, shadeTop, W, H - shadeTop);
    drawKicker(g, sc, local, c.x, bandTop - 40 * s - 26 * s);
    drawLines(g, f, c.x, bandTop, local, 0.35, { font: displayFont, lh: 1.16, flareLast: true });
  }

  function drawScene(g: G, sc: NoteFilmScene, t: number, pulse: number): void {
    switch (sc.type) {
      case 'title': return sceneTitle(g, sc, t, pulse);
      case 'points': return scenePoints(g, sc, t, pulse);
      case 'quote': return sceneQuote(g, sc, t);
      case 'figure': return sceneFigure(g, sc, t, pulse);
      case 'timeline': return sceneTimeline(g, sc, t, pulse);
      case 'links': return sceneLinks(g, sc, t, pulse);
      case 'image': return sceneImage(g, sc, t);
      default: {
        const never: never = sc.type;
        throw new Error(`UNKNOWN_SCENE_TYPE: ${String(never)}`);
      }
    }
  }

  /** Puts a context back to a known state, so no frame inherits anything from the one before. */
  function resetContext(g: G): void {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.shadowBlur = 0;
    g.shadowOffsetX = 0;
    g.shadowOffsetY = 0;
    g.shadowColor = 'rgba(0,0,0,0)';
    g.filter = 'none';
    g.lineCap = 'butt';
  }

  return {
    draw(tIn: number): void {
      const t = clamp(Number.isFinite(tIn) ? tIn : 0, 0, film.total);
      resetContext(main);
      const pulse = voiceLevelAt(voice, t);
      const active = activeScenes(scenes, t);
      const lead = dominantScene(active) ?? first;
      drawBackdrop(main, t, position.get(lead.id) ?? 0, pulse);
      const only = active.length === 1 ? active[0] : undefined;
      if (only) {
        drawScene(main, only.scene, t, pulse);
      } else {
        for (const { scene: sc, alpha } of active) {
          resetContext(layer);
          layer.clearRect(0, 0, W, H);
          drawScene(layer, sc, t, pulse);
          main.save();
          main.globalAlpha = alpha;
          main.drawImage(layerCanvas, 0, 0);
          main.restore();
        }
      }
      drawTopBar(main, t, lead);
      if (film.subtitles) drawSubtitleDock(main, t, pulse);
    },
  };
}
