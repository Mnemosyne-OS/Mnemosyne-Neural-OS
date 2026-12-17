// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * atlasFrame — ONE frame of the ATLAS view: plots, dots, cables, nothing that
 * moves on its own.
 *
 * It is a sibling of `neuralGraphFrame`, not a branch inside it, because almost
 * every line of that frame is about something the atlas does not have: a physics
 * step, a 3D projection, a tumble, comet phases, convex hulls, a radar. What is
 * left in common is "decide who is visible, then paint", and the two answers to
 * that are different enough to be read separately:
 *
 * - the atlas keeps UNLINKED nodes. The 2D/3D views drop them (`neuralVisibleSet`
 *   keeps the largest component), which is right for a picture of the structure
 *   and wrong for a map you browse — a memory with no neighbour above the
 *   threshold still exists, and hiding it makes the map lie about what is there.
 * - it paints flat batched dots — one path per colour, no bloom, no halo, no
 *   comet. `drawNodes` costs five arcs and three strokes per node, which is what
 *   caps the 2D view at 1 500; the atlas is the view whose point is breadth.
 * - it does not repaint a picture that has not changed (see `frameKey`): a static
 *   map redrawn sixty times a second is the boot-stall campaign's mistake in
 *   another costume.
 */
import type { GraphNode, GraphLink } from './neuralTypes';
import { getSpineColor, normalizeSpineType, SPINE_DEFAULT_COLOR } from '../../lib/spineColors';
import type { ProjectedNode, ThemePalette } from './canvasGraphTypes';
import { getAlphaColor } from './canvasGraphTypes';
import { drawTooltip } from './canvasGraphOverlays';
import type { AtlasLayout, AtlasPlot } from './neuralAtlas';

type Ref<T> = { current: T };

/** Everything the atlas needs that the layout pass produced. */
export interface AtlasState {
  layout: AtlasLayout;
  /** Link count per node id, measured on the links we have (neuralAtlas.degreesOf). */
  degrees: Map<number, number>;
  /** Every node of the population by id — NOT `nodeMapRef`, which holds only linked ones. */
  nodeById: Map<number, GraphNode>;
  /** Bumped whenever the layout is rebuilt; part of the frame key. */
  revision: number;
}

export interface AtlasFrameEnv {
  ctx: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;
  /** The WHOLE population, unlinked nodes included. */
  allNodesRef: Ref<GraphNode[]>;
  /** The links already filtered by threshold and the cross-vault switch. */
  linksRef: Ref<GraphLink[]>;
  atlasRef: Ref<AtlasState | null>;
  hiddenSpinesRef: Ref<Set<string>>;
  hiddenVaultsRef: Ref<Set<string>>;
  vaultWeightsRef: Ref<Record<string, number>>;
  transformRef: Ref<{ x: number; y: number; scale: number }>;
  /** Hit-test map, shared with `useGraphInteraction`. Only on-screen nodes. */
  projMapRef: Ref<Map<number, { sx: number; sy: number }>>;
  hoveredRef: Ref<number | null>;
  /** The vault whose plot the pointer is over, on no dot (its tooltip). */
  hoveredPlotRef?: Ref<string | null>;
  /** Whether a press there would frame the vault (the tooltip says so). */
  hoveredPlotClickableRef?: Ref<boolean>;
  plotLabelsRef?: Ref<AtlasPlotLabels>;
  legendLensRef: Ref<'spine' | 'vault'>;
  vaultColorsRef: Ref<Record<string, string>>;
  isDarkRef: Ref<boolean>;
  TCRef: Ref<ThemePalette>;
  hudCountRef: Ref<HTMLSpanElement | null>;
  /** The key of the last painted frame — the function owns it. */
  frameKeyRef: Ref<string>;
  selectedNodeId: number | null;
  chromeHiddenRef?: Ref<boolean>;
}

/** Off-screen margin, in px: a dot just outside still paints its cables. */
const CULL_MARGIN = 60;
/** Dot radius bounds, in screen px. */
const DOT_MIN = 1.2;
const DOT_MAX = 9;
/** Advance of one character of the title font (bold 11px monospace), in px. */
const TITLE_CHAR_PX = 6.7;
/** Advance of one character of the count font (9px monospace), in px. */
const COUNT_CHAR_PX = 5.5;
/** Left and right padding of the title strip, in screen px. */
const TITLE_PAD_PX = 7;
/** Fewest letters an abbreviated title keeps: one letter names nothing. */
const TITLE_MIN_LETTERS = 2;

/**
 * The title a plot can show at this width on screen: the whole name, the name
 * cut with an ellipsis, or nothing when not even two letters fit.
 *
 * A third of the plots on a real 37-vault board were too narrow for the whole
 * name at the default fit, and they used to show nothing. Cut, the name still
 * says whose plot it is; the hover tooltip says the rest.
 *
 * Computed on the monospace advance rather than measured, so the painter and
 * the click (which has no canvas) get the same answer.
 */
export function fitPlotTitle(label: string, plotScreenW: number): string | null {
  const chars = Math.floor((plotScreenW - 2 * TITLE_PAD_PX) / TITLE_CHAR_PX);
  if ([...label].length <= chars) return label;
  if (chars < TITLE_MIN_LETTERS + 1) return null;
  return `${[...label].slice(0, chars - 1).join('').trimEnd()}…`;
}

/**
 * Whether a plot paints a title at this camera scale.
 *
 * One answer for the painter and for the click: a title strip that paints no
 * name must not answer a click either, or it is a button nobody can see.
 */
export function plotTitleShown(plot: { label: string; w: number }, scale: number): boolean {
  return fitPlotTitle(plot.label, plot.w * scale) !== null;
}

/** The words of the plot tooltip, translated by the caller. */
export interface AtlasPlotLabels {
  /** "{n} memories on the map" — what this plot holds, never the whole vault. */
  memories: (count: number) => string;
  /** The hint shown when a press on the title would frame the vault. */
  frame: string;
}
/** Node labels appear when a dot is at least this far apart on screen. */
const NODE_LABEL_SCALE = 1.9;
const NODE_LABEL_MAX = 180;

/**
 * The colour a dot is painted in, under the legend lens the human picked.
 * Exported for the far view (NeuralFar): the same memory keeps its colour when
 * the board pulls away.
 */
export function dotColor(
  n: GraphNode,
  lens: 'spine' | 'vault',
  vaultColors: Record<string, string>,
): string {
  if (lens === 'vault') return vaultColors[n.vaultId] ?? SPINE_DEFAULT_COLOR;
  return getSpineColor(n.spineType);
}

/** FNV-1a over one name. Allocation-free: this runs on every animation frame. */
function hashName(v: string): number {
  let h = 2166136261;
  for (let i = 0; i < v.length; i++) {
    h ^= v.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * An order-independent fingerprint of a set of names.
 *
 * 🚨 A SIZE is not enough, and the difference is not theoretical: this key is
 * the only thing standing between a changed picture and a stale one, and a
 * gesture that swaps one hidden name for another leaves the size exactly where
 * it was — the frame would then refuse to repaint a board that no longer holds
 * the same vaults.
 */
function setFingerprint(values: ReadonlySet<string>): number {
  let acc = 0;
  for (const v of values) acc = (acc + hashName(v)) >>> 0;
  return acc;
}

/**
 * The vaults the attention broadcast has MUTED — the only thing the weights
 * change about this picture (both loops below branch on `=== 0` and on nothing
 * else, so a vault moved from 100 to 50 is honestly not a repaint).
 *
 * 🚨 It was missing from the key entirely: the frame read `vaultWeightsRef` live
 * and dropped the muted vaults, but nothing in the key moved when the Vault pad
 * or the attention bridge changed them — so the atlas answered a real change by
 * refusing to repaint, and the board kept showing a vault the human had just
 * silenced (and kept hiding one they had just brought back).
 */
function mutedFingerprint(weights: Record<string, number>): number {
  let acc = 0;
  for (const name in weights) {
    if (weights[name] === 0) acc = (acc + hashName(name)) >>> 0;
  }
  return acc;
}

/**
 * Everything that can change what this frame LOOKS like, as one string.
 *
 * Streaming (nodes/links length), the camera, the filters, the hover, the
 * selection, the theme, the canvas size, and the layout revision. Anything that
 * moves the picture is in here; nothing that does not is.
 */
function frameKey(env: AtlasFrameEnv, state: AtlasState): string {
  const t = env.transformRef.current;
  return [
    state.revision,
    env.canvas.width, env.canvas.height,
    t.scale.toFixed(4), Math.round(t.x), Math.round(t.y),
    env.allNodesRef.current.length, env.linksRef.current.length,
    env.hiddenSpinesRef.current.size, setFingerprint(env.hiddenSpinesRef.current),
    env.hiddenVaultsRef.current.size, setFingerprint(env.hiddenVaultsRef.current),
    mutedFingerprint(env.vaultWeightsRef.current),
    env.hoveredRef.current ?? '-', env.selectedNodeId ?? '-',
    env.hoveredPlotRef?.current ?? '-', env.hoveredPlotClickableRef?.current ? 'c' : '-',
    env.legendLensRef.current, env.isDarkRef.current ? 'd' : 'l',
    env.chromeHiddenRef?.current ? 'bare' : 'chrome',
  ].join('|');
}

/** What every step of one atlas frame reads: the env's refs, read once at the top. */
interface AtlasPaint {
  env: AtlasFrameEnv;
  ctx: CanvasRenderingContext2D;
  state: AtlasState;
  W: number;
  H: number;
  TC: ThemePalette;
  isDark: boolean;
  sc: number;
  hidden: Set<string>;
  hiddenV: Set<string>;
  weights: Record<string, number>;
  hasWeights: boolean;
  lens: 'spine' | 'vault';
  vaultColors: Record<string, string>;
  toScreenX: (wx: number) => number;
  toScreenY: (wy: number) => number;
}

/** The plot under the pointer, where it landed on screen (its tooltip's anchor). */
type HoveredPlotBox = { plot: AtlasPlot; sx: number; sy: number; sw: number; accent: string };

/** The dots placed this frame: the hit-test map, the colour batches, the on-screen list. */
interface PlacedDots {
  projMap: Map<number, { sx: number; sy: number }>;
  buckets: Map<string, Array<{ x: number; y: number; r: number }>>;
  onScreen: Array<{ n: GraphNode; sx: number; sy: number; r: number }>;
}

/**
 * Paints one atlas frame, or nothing at all when the picture is unchanged.
 *
 * @returns true when it painted.
 */
export function drawAtlasFrame(env: AtlasFrameEnv): boolean {
  const state = env.atlasRef.current;
  const { ctx, canvas } = env;
  const W = canvas.width;
  const H = canvas.height;
  if (!state || W === 0 || H === 0) return false;

  const key = frameKey(env, state);
  if (key === env.frameKeyRef.current) return false;
  env.frameKeyRef.current = key;

  const f = readAtlasPaint(env, state, W, H);
  ctx.fillStyle = f.TC.bg;
  ctx.fillRect(0, 0, W, H);

  const plots = paintPlots(f);
  const dots = placeDots(f);
  const links = env.linksRef.current;
  const drawnLinks = paintCables(f, dots.projMap, links);
  paintDotBuckets(ctx, dots.buckets);
  paintHoveredNode(f, dots.projMap, links);
  paintSelectedNode(f, dots.projMap);
  paintNodeLabels(f, dots.onScreen);
  paintTooltips(f, dots.projMap, plots.hoveredPlotBox);

  if (env.hudCountRef.current) {
    // The population ON SCREEN, like the 2D HUD: three numbers measured on the
    // same picture, never one of them counting something else.
    env.hudCountRef.current.textContent = `${dots.projMap.size}N · ${drawnLinks}E · ${plots.plotsDrawn}V`;
  }

  return true;
}

/** Reads the env's refs once, in the order the frame always read them. */
function readAtlasPaint(env: AtlasFrameEnv, state: AtlasState, W: number, H: number): AtlasPaint {
  const TC = env.TCRef.current;
  const isDark = env.isDarkRef.current;
  const { scale: sc, x: ox, y: oy } = env.transformRef.current;
  const hidden = env.hiddenSpinesRef.current;
  const hiddenV = env.hiddenVaultsRef.current;
  const weights = env.vaultWeightsRef.current;
  const hasWeights = Object.keys(weights).length > 0;
  const lens = env.legendLensRef.current;
  const vaultColors = env.vaultColorsRef.current;

  const toScreenX = (wx: number) => ox + wx * sc;
  const toScreenY = (wy: number) => oy + wy * sc;
  return {
    env, ctx: env.ctx, state, W, H, TC, isDark, sc, hidden, hiddenV, weights, hasWeights, lens, vaultColors,
    toScreenX, toScreenY,
  };
}

// ── plots ──────────────────────────────────────────────────────────────────
function paintPlots(f: AtlasPaint): { plotsDrawn: number; hoveredPlotBox: HoveredPlotBox | null } {
  let plotsDrawn = 0;
  const hoveredPlot = f.env.hoveredPlotRef?.current ?? null;
  let hoveredPlotBox: HoveredPlotBox | null = null;
  f.ctx.lineWidth = 1;
  for (const p of f.state.layout.plots) {
    const box = paintPlot(f, p, hoveredPlot);
    if (!box) continue;
    plotsDrawn++;
    if (p.vaultId === hoveredPlot) hoveredPlotBox = box;
  }
  return { plotsDrawn, hoveredPlotBox };
}

/** Paints one plot and its title; null when it is hidden or off screen. */
function paintPlot(f: AtlasPaint, p: AtlasPlot, hoveredPlot: string | null): HoveredPlotBox | null {
  const { ctx, sc, W, H } = f;
  // A muted or hidden vault is not in the layout at all (filterMutedVaults,
  // filterHiddenVaults); this guard only covers the frame painted between a
  // switch and the rebuild it triggers.
  if (f.hiddenV.has(p.vaultId)) return null;
  const sx = f.toScreenX(p.x);
  const sy = f.toScreenY(p.y);
  const sw = p.w * sc;
  const sh = p.h * sc;
  if (sx + sw < -CULL_MARGIN || sy + sh < -CULL_MARGIN || sx > W + CULL_MARGIN || sy > H + CULL_MARGIN) return null;

  const accent = f.vaultColors[p.vaultId] ?? SPINE_DEFAULT_COLOR;
  ctx.fillStyle = getAlphaColor(accent, f.isDark ? 0.05 : 0.045);
  // The plot under the pointer lights its outline: it is what the tooltip names.
  ctx.strokeStyle = getAlphaColor(accent, p.vaultId === hoveredPlot ? 0.85 : 0.42);
  if (p.shape === 'disc') {
    // x/y/w/h stay the bounding box in both shapes (the shelf packs boxes),
    // so the circle is derived from it: the title strip is above the disc.
    const radius = (p.h - p.headerH) * sc * 0.5;
    const ccx = f.toScreenX(p.x + p.w / 2);
    const ccy = f.toScreenY(p.y + p.headerH) + radius;
    ctx.beginPath();
    ctx.arc(ccx, ccy, Math.max(1, radius), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(sx, sy, sw, sh);
    ctx.strokeRect(sx, sy, sw, sh);
  }
  paintPlotTitle(f, p, sx, sy, sw, accent);
  return { plot: p, sx, sy, sw, accent };
}

/**
 * The title is drawn in SCREEN px, never scaled with the board: a plot seen
 * from far away must still say whose it is (doc 59 §6.7 — a line that ten of
 * fit in a window is 3 px of screen at 40 %). A narrow plot gets its name
 * cut with an ellipsis (fitPlotTitle); only a plot with no room for two
 * letters shows nothing, and its hover tooltip names it.
 */
function paintPlotTitle(f: AtlasPaint, p: AtlasPlot, sx: number, sy: number, sw: number, accent: string): void {
  const { ctx } = f;
  const title = fitPlotTitle(p.label, sw);
  if (title === null) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(sx, sy, sw, p.headerH * f.sc + 2);
  ctx.clip();
  ctx.font = 'bold 11px monospace';
  ctx.fillStyle = accent;
  ctx.fillText(title, sx + TITLE_PAD_PX, sy + 14);
  const count = String(p.count);
  if (count.length * COUNT_CHAR_PX + 2 * TITLE_PAD_PX <= sw) {
    ctx.font = '9px monospace';
    ctx.fillStyle = f.TC.legendCount;
    ctx.fillText(count, sx + TITLE_PAD_PX, sy + 25);
  }
  ctx.restore();
}

// ── dots (batched by colour) ───────────────────────────────────────────────
function placeDots(f: AtlasPaint): PlacedDots {
  const projMap = f.env.projMapRef.current;
  projMap.clear();
  const placed: PlacedDots = { projMap, buckets: new Map(), onScreen: [] };
  for (const n of f.env.allNodesRef.current) placeDot(f, n, placed);
  return placed;
}

/** Places one node when it is shown and on screen: hit-test map, on-screen list, colour batch. */
function placeDot(f: AtlasPaint, n: GraphNode, placed: PlacedDots): void {
  const { hidden, weights, W, H } = f;
  const { layout, degrees } = f.state;
  if (hidden.size > 0 && hidden.has(normalizeSpineType(n.spineType))) return;
  if (f.hiddenV.has(n.vaultId)) return;
  // Same key as everywhere else in the graph: the attention broadcast is keyed
  // on the vault NAME (projectNodes does the same).
  if (f.hasWeights && (weights[n.vaultName] ?? 100) === 0) return;
  const pos = layout.positions.get(n.id);
  if (!pos) return;
  const sx = f.toScreenX(pos.x);
  const sy = f.toScreenY(pos.y);
  if (sx < -CULL_MARGIN || sy < -CULL_MARGIN || sx > W + CULL_MARGIN || sy > H + CULL_MARGIN) return;

  const deg = degrees.get(n.id) ?? 0;
  const bump = 1 + Math.min(1, Math.sqrt(deg) / 4) * 0.9;
  const r = Math.max(DOT_MIN, Math.min(DOT_MAX, layout.cell * 0.24 * f.sc * bump));

  placed.projMap.set(n.id, { sx, sy });
  placed.onScreen.push({ n, sx, sy, r });
  const col = dotColor(n, f.lens, f.vaultColors);
  let bucket = placed.buckets.get(col);
  if (!bucket) {
    bucket = [];
    placed.buckets.set(col, bucket);
  }
  bucket.push({ x: sx, y: sy, r });
}

// ── cables ─────────────────────────────────────────────────────────────────
// Same density rule as the 2D renderer, so the two views cull alike: on a busy
// graph, zoomed out, only the strong links survive.
/** @returns how many links had both ends on screen (the HUD's E). */
function paintCables(f: AtlasPaint, projMap: PlacedDots['projMap'], links: GraphLink[]): number {
  const { ctx } = f;
  const isHighDensity = links.length > 400;
  const counter = { drawnLinks: 0 };

  ctx.beginPath();
  const intra = traceCables(f, projMap, links, false, isHighDensity, counter);
  if (intra > 0) {
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = getAlphaColor(f.TC.link, f.isDark ? 0.3 : 0.26);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.setLineDash([2, 3]);
  const inter = traceCables(f, projMap, links, true, isHighDensity, counter);
  if (inter > 0) {
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = getAlphaColor(f.TC.linkInter, 0.55);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  return counter.drawnLinks;
}

/** Traces the links of one kind (inside a vault, or across vaults) into the current path. */
function traceCables(
  f: AtlasPaint,
  projMap: PlacedDots['projMap'],
  links: GraphLink[],
  interVault: boolean,
  isHighDensity: boolean,
  counter: { drawnLinks: number },
): number {
  const { ctx, sc } = f;
  let traced = 0;
  for (const l of links) {
    if (interVault ? !l.interVault : l.interVault) continue;
    const a = projMap.get(l.source);
    const b = projMap.get(l.target);
    if (!a || !b) continue;
    counter.drawnLinks++;
    if (isHighDensity && sc < 0.6 && l.weight < 0.85) continue;
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    traced++;
  }
  return traced;
}

function paintDotBuckets(ctx: CanvasRenderingContext2D, buckets: PlacedDots['buckets']): void {
  for (const [col, pts] of buckets) {
    ctx.beginPath();
    for (const p of pts) {
      ctx.moveTo(p.x + p.r, p.y);
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    }
    ctx.fillStyle = col;
    ctx.fill();
  }
}

// ── the one node under the pointer, and the one the human opened ───────────
function paintHoveredNode(f: AtlasPaint, projMap: PlacedDots['projMap'], links: GraphLink[]): void {
  const { ctx } = f;
  const hovered = f.env.hoveredRef.current;
  if (hovered === null) return;
  const h = projMap.get(hovered);
  const hn = f.state.nodeById.get(hovered);
  if (!h || !hn) return;
  // Its neighbours light up. This is the atlas's whole browsing gesture:
  // point at a memory, see what it is attached to, across plots included.
  const col = dotColor(hn, f.lens, f.vaultColors);
  ctx.beginPath();
  for (const l of links) {
    const other = l.source === hovered ? l.target : l.target === hovered ? l.source : null;
    if (other === null) continue;
    const o = projMap.get(other);
    if (!o) continue;
    ctx.moveTo(h.sx, h.sy);
    ctx.lineTo(o.sx, o.sy);
  }
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = getAlphaColor(col, 0.85);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(h.sx, h.sy, 6.5, 0, Math.PI * 2);
  ctx.strokeStyle = f.TC.hubRing ?? col;
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function paintSelectedNode(f: AtlasPaint, projMap: PlacedDots['projMap']): void {
  const { ctx } = f;
  if (f.env.selectedNodeId === null) return;
  const s = projMap.get(f.env.selectedNodeId);
  if (!s) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(s.sx, s.sy, 9, 0, Math.PI * 2);
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = f.TC.selectRing;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

// ── labels, close up ───────────────────────────────────────────────────────
function paintNodeLabels(f: AtlasPaint, onScreen: PlacedDots['onScreen']): void {
  const { ctx } = f;
  if (!(f.sc >= NODE_LABEL_SCALE && onScreen.length <= NODE_LABEL_MAX)) return;
  ctx.font = '9px monospace';
  ctx.fillStyle = f.TC.nodeLabel;
  for (const { n, sx, sy, r } of onScreen) {
    const label = n.label?.slice(0, 24);
    if (!label) continue;
    ctx.fillText(label, sx + r + 3, sy + 3);
  }
}

/** The dot tooltip when a node is hovered, else the plot tooltip. */
function paintTooltips(f: AtlasPaint, projMap: PlacedDots['projMap'], hoveredPlotBox: HoveredPlotBox | null): void {
  const { ctx, env, W, H, TC, state } = f;
  const hovered = env.hoveredRef.current;
  if (hovered !== null) {
    const h = projMap.get(hovered);
    const hn = state.nodeById.get(hovered);
    if (h && hn) {
      const one = new Map<number, ProjectedNode>([
        [hovered, { n: hn, sx: h.sx, sy: h.sy, sz: 0, scale3: 1, r3: 4 }],
      ]);
      drawTooltip(ctx, W, H, hovered, one, state.nodeById, TC);
    }
  } else if (hoveredPlotBox && env.plotLabelsRef) {
    drawPlotTooltip(ctx, W, H, hoveredPlotBox, TC, env.plotLabelsRef.current,
      env.hoveredPlotClickableRef?.current ?? false);
  }
}

/**
 * The plot tooltip: the vault's whole name, what the plot holds, and — only
 * when a press there would do it — that a click frames the vault.
 *
 * Same box as the dot tooltip (drawTooltip), anchored under the plot's title
 * strip and kept inside the canvas.
 */
function drawPlotTooltip(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  box: { plot: AtlasPlot; sx: number; sy: number; sw: number; accent: string },
  palette: ThemePalette,
  labels: AtlasPlotLabels,
  clickable: boolean,
): void {
  const lines = [box.plot.label, labels.memories(box.plot.count)];
  if (clickable) lines.push(labels.frame);
  ctx.save();
  ctx.font = 'bold 11px monospace';
  const tw = Math.max(...lines.map(l => ctx.measureText(l).width)) + 18;
  const th = 12 + lines.length * 14;
  const bx = Math.max(4, Math.min(box.sx, width - tw - 4));
  const by = Math.max(4, Math.min(box.sy + 30, height - th - 4));

  ctx.fillStyle = palette.tooltipBg;
  ctx.strokeStyle = getAlphaColor(box.accent, 0.6);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, tw, th, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = box.accent;
  ctx.fillText(lines[0] ?? '', bx + 9, by + 16);
  ctx.font = '10px monospace';
  ctx.fillStyle = palette.tooltipSub;
  for (let i = 1; i < lines.length; i++) ctx.fillText(lines[i] ?? '', bx + 9, by + 16 + i * 14);
  ctx.restore();
}
