// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralGraphFrame — ONE frame of the 2D cognitive hologram, drawn from top to
 * bottom: decide who is visible, cool and step the physics, project to 2D, then
 * paint (sweep → hulls → synapses → nodes → labels → sparks → tooltip → HUD).
 *
 * It was the body of a 170-line rAF closure inside NeuralGraph. Moving it out
 * leaves the component owning the SCHEDULING (when a frame runs, at what rate,
 * and when the loop is cancelled) and gives the drawing itself a name, a single
 * argument, and a place where its cost can be read.
 *
 * Everything mutable arrives through the refs the component already keeps, so
 * the frame reads live values without the loop being re-created — the reason
 * those refs exist in the first place.
 */
import type { GraphNode, GraphLink, SparkParticle } from './neuralTypes';
import { computePhysicsStep } from './neuralPhysics';
import {
  projectNodes,
  calculateInitialAutofit,
  handleCenteringTransition,
} from './neuralGraphUtils';
import { memoVisibleSet, type VisibleSetCache } from './neuralVisibleSet';
import {
  ProjectedNode,
  type ThemePalette,
  drawGroupHulls,
  drawVaultHulls,
  drawSynapses,
  drawHighlightedLink,
  drawNodes,
  drawHubLabels,
  drawSparks,
  drawTooltip,
  drawHudOverlays,
} from './canvasGraphRenderer';
import { getSpineColor } from '../../lib/spineColors';
import { GROUPING_MAX_NODES } from './graphView';
import type { GLFrameBuilder } from './glFrameBuffers';
import type { GL2dLayer } from './neuralGL2d';
import type { ReliefLayer } from './useConstellation';
import {
  drawShip, toView, ISO, MAX_ISLAND_KEYS, CHASE, chaseProjector, flatProjector, altitudeOf,
  type MinimapPainter, type PilotState, type Projector, type ViewMode,
} from './starPilot';
import { drawArcadeFx, drawArcadeHud, type ArcadeState, type ArcadeLabels } from './arcadeGame';
import { drawShip3d } from './shipModel';
import { vortexProgress, vortexWarp, drawVortex } from './arcadeVortex';
import { drawShipAura } from './arcadePowerFx';
import { colourIn } from './arcadeColours';
import { weaponAt, WEAPON_MS } from './arcadeCombat';
import { drawCombat, shipDown, HURT_GUARD_MS, HIT_FLASH_MS, BOSS_SCALE, ENEMY_LOOK, type Enemy } from './arcadeCombat';
import { BOSS_LOOK } from './arcadeBosses';
import { addonPositions, drawAddons } from './arcadeAddons';

/** How each kind of enemy looks: a model and a colour of its own. */


/** The GPU layer the 2D view draws its nodes, synapses and comets with. */
export interface GL2dTarget {
  layer: GL2dLayer;
  builder: GLFrameBuilder;
}

/** Frames of full-strength physics before the layout starts cooling down. */
export const SETTLE_FRAMES = 500;

type Ref<T> = { current: T };

/**
 * Everything one frame needs. Refs are the component's own — read live, never
 * copied — so this object is built once per loop and stays valid across frames.
 */
export interface NeuralFrameEnv {
  ctx: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;
  nodesRef: Ref<GraphNode[]>;
  linksRef: Ref<GraphLink[]>;
  nodeMapRef: Ref<Map<number, GraphNode>>;
  hiddenSpinesRef: Ref<Set<string>>;
  hiddenVaultsRef: Ref<Set<string>>;
  vaultWeightsRef: Ref<Record<string, number>>;
  groupByTypeRef: Ref<boolean>;
  groupByVaultRef: Ref<boolean>;
  alphaRef: Ref<number>;
  frameCountRef: Ref<number>;
  autoFitDoneRef: Ref<boolean>;
  transformRef: Ref<{ x: number; y: number; scale: number }>;
  rotXRef: Ref<number>;
  rotYRef: Ref<number>;
  autoOrbitRef: Ref<boolean>;
  cometSpeedRef: Ref<number>;
  primeTumbleRef: Ref<{ x: number; y: number }>;
  sweepAngleRef: Ref<number>;
  pingMapRef: Ref<Map<number, { age: number; color: string }>>;
  projMapRef: Ref<Map<number, { sx: number; sy: number }>>;
  sparksRef: Ref<SparkParticle[]>;
  hoveredRef: Ref<number | null>;
  highlightedLinkRef: Ref<{ sourceId: number; targetId: number; age: number } | null>;
  targetCenterRef: Ref<{ sourceId: number; targetId: number; active: boolean; duration: number; elapsed: number } | null>;
  nodeRadiusFnRef: Ref<(n: GraphNode) => number>;
  isDarkRef: Ref<boolean>;
  TCRef: Ref<ThemePalette>;
  hudCountRef: Ref<HTMLSpanElement | null>;
  /** Currently selected node — a value, so the loop is re-created when it changes. */
  selectedNodeId: number | null;
  /** Three-letter badge for a spine type (hub labels). */
  getAbbr: (s: string) => string;
  /** Per-instance memo of the visible set — the backdrop and the widget each
   *  render their own graph and must not share one. */
  visibleSetCache: VisibleSetCache;
  /** "Graph only": the corner marks and the rotation readout are not painted. */
  chromeHiddenRef?: Ref<boolean>;
  /**
   * When set, nodes, synapses and comets go to the GPU layer under this
   * canvas, and this canvas keeps what is rare, animated or text (see
   * glFrameBuffers). Null = the canvas painter draws everything, as before.
   */
  glRef?: Ref<GL2dTarget | null>;
  /**
   * The constellation (useConstellation): the arrangement is flat, so the
   * tumble and the rotation are not applied, the relief is drawn under the
   * nodes, and each vault's name sits on its cluster.
   */
  flatRef?: Ref<boolean>;
  reliefRef?: Ref<ReliefLayer | null>;
  /** The frame writes what it DREW here, in a constellation: the relief is built from it. */
  drawnRef?: Ref<ReadonlyArray<ProjectedNode> | null>;
  /** The canvas under the GPU layer, and its context: background and relief go there. */
  backRef?: Ref<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null>;
  /**
   * The keyboard pilot of a constellation (useStarPilot): the ship, the lock on
   * the nearest star, the island numbers, and the minimap. Null outside one.
   */
  pilotRef?: Ref<PilotOverlay | null>;
}

/** What the pilot hands the frame: the ship, the minimap, and the arcade mode. */
export interface PilotOverlay {
  state: PilotState;
  minimap: MinimapPainter;
  /** The arcade mode (arcadeGame); absent = no arcade. */
  arcade?: ArcadeState;
  arcadeLabels?: ArcadeLabels;
}

/** Ship and minimap colour: the map's accent, as the "show interface" pill uses. */
function pilotAccent(isDark: boolean): string {
  return isDark ? '#00e5ff' : '#0064D2';
}

/** Vault names drawn on a constellation, largest first. */
export const MAX_VAULT_LABELS = 24;
/** A vault with fewer nodes on screen than this gets no name (a label on three dots is noise). */
export const MIN_VAULT_LABEL_NODES = 8;
/** Synapse and comet alpha in a constellation (see GLFrameInput.linkAlpha). */
export const CONSTELLATION_LINK_ALPHA = 0.35;
/** Synapse alpha under the third-person camera, where every cord runs across the screen. */
export const CHASE_LINK_ALPHA = 0.12;

/**
 * Draws the relief at the camera's pan and zoom (the constellation is flat, so
 * world → screen is ox + x·s): the soft tint of the bands as one image, then
 * the contour lines as vectors, one path per level, higher levels brighter.
 */
function drawRelief(ctx: CanvasRenderingContext2D, relief: ReliefLayer, ox: number, oy: number, sc: number): void {
  ctx.drawImage(relief.image, ox + relief.x * sc, oy + relief.y * sc, relief.w * sc, relief.h * sc);
  if (relief.contours.length === 0 || typeof ctx.stroke !== 'function') return;
  const top = relief.contours[relief.contours.length - 1]?.level ?? 1;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = relief.color;
  for (const c of relief.contours) {
    const s = c.segments;
    ctx.globalAlpha = 0.14 + 0.36 * (c.level / top);
    ctx.beginPath();
    for (let i = 0; i + 3 < s.length; i += 4) {
      ctx.moveTo(ox + (s[i] ?? 0) * sc, oy + (s[i + 1] ?? 0) * sc);
      ctx.lineTo(ox + (s[i + 2] ?? 0) * sc, oy + (s[i + 3] ?? 0) * sc);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** One vault's cluster on screen: where its name goes, and how far its stars spread. */
export interface VaultSpot {
  vaultId: string;
  name: string;
  x: number;
  y: number;
  count: number;
  /** Root-mean-square distance of the vault's stars from its centre, in screen px. */
  spread: number;
}

/** The relief, turned like the stars when the isometric view is on. */
function drawReliefIn(
  ctx: CanvasRenderingContext2D, relief: ReliefLayer, ox: number, oy: number, sc: number, iso: boolean,
): void {
  if (!iso) {
    drawRelief(ctx, relief, ox, oy, sc);
    return;
  }
  ctx.save();
  // screen = offset + ISO · (world × scale), as a canvas transform.
  ctx.transform(ISO.c, ISO.s, -ISO.c, ISO.s, ox, oy);
  drawRelief(ctx, relief, 0, 0, sc);
  ctx.restore();
}

/**
 * Each vault's name at the centre of its nodes on screen. Only the larger
 * vaults, and never a name for a vault that is a handful of dots. Largest
 * first: the star pilot numbers the islands in this same order (starPilot).
 */
export function vaultLabelSpots(projected: ReadonlyArray<ProjectedNode>): VaultSpot[] {
  const acc = new Map<string, { name: string; x: number; y: number; xx: number; yy: number; count: number }>();
  for (const p of projected) {
    const key = p.n.vaultId;
    const a = acc.get(key);
    if (a) { a.x += p.sx; a.y += p.sy; a.xx += p.sx * p.sx; a.yy += p.sy * p.sy; a.count++; }
    else acc.set(key, { name: p.n.vaultName || key, x: p.sx, y: p.sy, xx: p.sx * p.sx, yy: p.sy * p.sy, count: 1 });
  }
  return [...acc.entries()]
    .filter(([, a]) => a.count >= MIN_VAULT_LABEL_NODES)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, MAX_VAULT_LABELS)
    .map(([vaultId, a]) => {
      const x = a.x / a.count, y = a.y / a.count;
      const spread = Math.sqrt(Math.max(0, a.xx / a.count - x * x + a.yy / a.count - y * y));
      return { vaultId, name: a.name, x, y, count: a.count, spread };
    });
}

/**
 * Keeps the labels that do not collide, largest vault first (the input order).
 * A label that would touch one already placed tries one line above, then one
 * below, and is otherwise dropped: small vaults near the centre wrote their
 * names over each other into one unreadable line (terrain, 2026-09-29).
 */
export function placeLabels<T extends { name: string; x: number; y: number }>(
  spots: T[], measure: (text: string) => number, lineHeight = 16,
): T[] {
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const out: T[] = [];
  const pad = 6;
  for (const s of spots) {
    const w = measure(s.name) + pad;
    for (const dy of [0, -lineHeight, lineHeight]) {
      const y = s.y + dy;
      const box = { x0: s.x - w / 2, y0: y - lineHeight / 2, x1: s.x + w / 2, y1: y + lineHeight / 2 };
      const hits = placed.some((p) => box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0);
      if (!hits) {
        placed.push(box);
        out.push({ ...s, y });
        break;
      }
    }
  }
  return out;
}

/** What the first steps of a frame read and decide, shared by the steps after them. */
interface FrameBase {
  flat: boolean;
  W: number;
  H: number;
  frame: number;
  nodes: GraphNode[];
  nodeMap: Map<number, GraphNode>;
  /** The cooling factor as the frame found it (physics runs on this value, not the cooled one). */
  alpha: number;
  hidden: Set<string>;
  visible: { nodes: GraphNode[]; links: GraphLink[] };
  groupingAllowed: boolean;
}

/** Where the frame is seen from, and what it projected: read by every painter after it. */
interface FrameView {
  sc: number;
  ox: number;
  oy: number;
  projected: ProjectedNode[];
  pilot: PilotOverlay | null;
  arcade: ArcadeState | null;
  mode: ViewMode;
  iso: boolean;
  chase: boolean;
  project: Projector;
  vortex: number | null;
  projMap: Map<number, ProjectedNode>;
}

export function drawNeuralFrame(env: NeuralFrameEnv): void {
  const base = readFrame(env);
  stepLayout(env, base);
  const view = projectFrame(env, base);
  const gl = env.glRef?.current ?? null;
  const back = paintBackground(env, base, view, gl);
  const { colorOf, drawnLinks } = paintGraph(env, base, view, gl, back);
  const piloting = view.pilot?.state.active === true;
  if (base.flat) paintVaultNames(env, view, piloting);
  drawSparks(env.ctx, env.sparksRef.current);
  if (view.pilot && piloting) paintPilot(env, base, view, view.pilot);
  // The game's own readout: part of the game, so drawn even in "graph only".
  if (view.arcade && view.pilot?.arcadeLabels) {
    drawArcadeHud(env.ctx, view.arcade, view.pilot.arcadeLabels, base.W, base.H, performance.now(), env.TCRef.current.nodeLabel, env.TCRef.current.bg);
  }
  drawTooltip(env.ctx, base.W, base.H, env.hoveredRef.current, view.projMap, base.nodeMap, env.TCRef.current);
  if (!env.chromeHiddenRef?.current) paintChrome(env, base, view, colorOf);

  if (env.hudCountRef.current) {
    // Both halves now count the same population — what is on screen. `links` is
    // every link the graph loaded, so printing its length here meant hiding a
    // spine dropped the N and left the E exactly where it was.
    env.hudCountRef.current.textContent = `${view.projected.length}N · ${drawnLinks}E`;
  }
}

/** The frame's size and number, the cooling, and who is visible. */
function readFrame(env: NeuralFrameEnv): FrameBase {
  const {
    canvas, nodesRef, linksRef, nodeMapRef, hiddenSpinesRef, hiddenVaultsRef,
    groupByTypeRef, groupByVaultRef, alphaRef, frameCountRef, visibleSetCache, flatRef,
  } = env;
  const flat = flatRef?.current ?? false;

  const W = canvas.width;
  const H = canvas.height;
  const frame = frameCountRef.current++;

  const nodes = nodesRef.current;
  const links = linksRef.current;
  const nodeMap = nodeMapRef.current;

  const alpha = alphaRef.current;
  if (frame > SETTLE_FRAMES) {
    const isGrouping = groupByTypeRef.current || groupByVaultRef.current;
    const coolRate = isGrouping ? 0.0003 : 0.0008;
    alphaRef.current = Math.max(0, alpha - coolRate);
  }

  // Who is visible (hidden spine / hidden vault / cascade / largest component)
  // — and which links hold them together. The answer depends only on the
  // topology and the two filter sets, so it is reused until one of them is
  // replaced instead of being rebuilt sixty times a second.
  const hidden = hiddenSpinesRef.current;
  const hiddenV = hiddenVaultsRef.current;
  // A constellation keeps every component: its layout places them all.
  const visible = memoVisibleSet(visibleSetCache, nodes, links, nodeMap, hidden, hiddenV, flat);

  // 🚨 The figure IS the layout — the same contract the WebGL renderer holds
  // (doc 37, "topology layout contract"). Physics ran here on every frame for
  // ~20 s after any change, and repulsion + gravity mashed the brain, the
  // Klein bottle and every other surface into the same force-directed blob;
  // that blob was what "2D" looked like. Forces now run only while GROUPING,
  // which is the one case that asks for clusters the maths do not provide.
  // Counted on the loaded population, the number the drawer shows beside the
  // switches, so the two never disagree about whether grouping is running.
  // Never in a constellation: it already groups by resemblance, and forces on
  // top of it pulled nodes out of their islands (terrain, 2026-09-29).
  const groupingAllowed = !flat && nodes.length <= GROUPING_MAX_NODES;
  return { flat, W, H, frame, nodes, nodeMap, alpha, hidden, visible, groupingAllowed };
}

/** The forces while grouping, the comets along the links, the tumble, and the first fit. */
function stepLayout(env: NeuralFrameEnv, base: FrameBase): void {
  const {
    linksRef, groupByTypeRef, groupByVaultRef, autoFitDoneRef, transformRef, rotXRef, rotYRef,
    autoOrbitRef, cometSpeedRef, primeTumbleRef,
  } = env;
  const { flat, W, H, frame, nodes, nodeMap, alpha, visible, groupingAllowed } = base;
  const projectableNodes = visible.nodes;
  const isGrouping = groupingAllowed && (groupByTypeRef.current || groupByVaultRef.current);
  if (alpha > 0.001 && isGrouping) {
    computePhysicsStep({
      nodes: projectableNodes,
      links: visible.links,
      nodeMap,
      groupByType: groupByTypeRef.current,
      groupByVault: groupByVaultRef.current,
      width: W,
      height: H,
      alpha,
      frame,
    });
  }

  for (const link of linksRef.current) {
    link.flowOffset = (link.flowOffset + 0.003 * (0.6 + link.weight * 0.8) * cometSpeedRef.current) % 1;
  }

  if (autoOrbitRef.current && !flat) {
    const s = primeTumbleRef.current;
    rotYRef.current = (rotYRef.current + s.y) % (Math.PI * 2);
    rotXRef.current = (rotXRef.current + s.x) % (Math.PI * 2);
  }

  if (!autoFitDoneRef.current && nodes.length > 0) {
    autoFitDoneRef.current = true;
    const autofit = calculateInitialAutofit(
      projectableNodes.length > 0 ? projectableNodes : nodes,
      W, H
    );
    transformRef.current = autofit;
  }
}

/**
 * Every visible node on screen: projected, turned for the isometric view,
 * recorded for the relief, thinned of the arcade's shots, placed by the chase
 * camera, warped by the vortex; and the hit-test map of what is left.
 */
function projectFrame(env: NeuralFrameEnv, base: FrameBase): FrameView {
  const { transformRef, projMapRef, drawnRef } = env;
  const { flat, W, H } = base;
  const sc = transformRef.current.scale;
  const ox = transformRef.current.x;
  const oy = transformRef.current.y;

  let projected = projectVisible(env, base, sc, ox, oy);

  const pilot = flat ? (env.pilotRef?.current ?? null) : null;
  const arcade = pilot?.arcade?.on ? pilot.arcade : null;
  // The arcade's isometric view: every drawn position is turned into view
  // space once, here, and everything downstream (GPU layer, labels, hit test,
  // the pilot) reads screen positions. Only the relief, drawn from WORLD
  // coordinates, needs the same turn as a canvas transform (below).
  const mode = arcade?.camera ?? 'top';
  const iso = mode === 'iso';
  const chase = mode === 'chase' && pilot !== null;
  if (iso) turnIso(projected, projMapRef.current, ox, oy);

  // The relief is built from what is drawn BEFORE the arcade's shots: a
  // destroyed star must not reshape the land under it.
  if (flat && drawnRef) drawnRef.current = projected;
  // 🚨 Fictional destruction: a star shot down in the arcade is only not
  // drawn, not hoverable and not hit again. Nothing is deleted.
  if (arcade && arcade.destroyed.size > 0) {
    projected = projected.filter((p) => !arcade.destroyed.has(p.n.id));
    for (const id of arcade.destroyed) projMapRef.current.delete(id);
  }
  // Where the ship, its missiles and the sparks go on screen.
  let project: Projector = flatProjector(transformRef.current);
  // Third person: every star is placed by the chase camera behind the ship,
  // from its WORLD position. What is behind the camera is not drawn and cannot
  // be hovered; the far stars are drawn first so the near ones cover them.
  if (chase && pilot) {
    project = chaseProjector(pilot.state, W, H);
    projected = placeByChase(projected, project, projMapRef.current);
  }
  // A new round: every star spirals out of a vortex at the centre to its place
  // (arcadeVortex). A screen warp on what is already projected, in every view.
  const vortex = arcade ? vortexProgress(arcade.vortexAt, performance.now()) : null;
  if (vortex !== null) warpByVortex(projected, projMapRef.current, W, H, vortex);

  const projMap = new Map<number, ProjectedNode>();
  for (const p of projected) projMap.set(p.n.id, p);
  return { sc, ox, oy, projected, pilot, arcade, mode, iso, chase, project, vortex, projMap };
}

/** The visible nodes through the camera (a constellation is flat: no rotation). */
function projectVisible(env: NeuralFrameEnv, base: FrameBase, sc: number, ox: number, oy: number): ProjectedNode[] {
  const { rotXRef, rotYRef, vaultWeightsRef, nodeRadiusFnRef, projMapRef } = env;
  const { flat } = base;
  // A constellation is flat: no rotation (the arrangement IS the picture).
  const cosX = flat ? 1 : Math.cos(rotXRef.current);
  const sinX = flat ? 0 : Math.sin(rotXRef.current);
  const cosY = flat ? 1 : Math.cos(rotYRef.current);
  const sinY = flat ? 0 : Math.sin(rotYRef.current);

  return projectNodes(
    base.visible.nodes,
    base.hidden,
    vaultWeightsRef.current,
    0,
    0,
    cosX,
    sinX,
    cosY,
    sinY,
    sc,
    ox,
    oy,
    nodeRadiusFnRef.current,
    projMapRef
  );
}

/** The isometric turn, applied to the projected positions and the hit-test map. */
function turnIso(
  projected: ProjectedNode[], hits: Map<number, { sx: number; sy: number }>, ox: number, oy: number,
): void {
  for (const p of projected) {
    const v = toView(p.sx - ox, p.sy - oy, true);
    p.sx = ox + v.x;
    p.sy = oy + v.y;
    hits.set(p.n.id, { sx: p.sx, sy: p.sy });
  }
}

/** The stars the chase camera sees, placed by it, farthest first; the hit-test map holds only them. */
function placeByChase(
  projected: ProjectedNode[], project: Projector, hits: Map<number, { sx: number; sy: number }>,
): ProjectedNode[] {
  const ahead: ProjectedNode[] = [];
  hits.clear();
  for (const p of projected) {
    const at = project(p.n.x, p.n.y, altitudeOf(p.n));
    if (!at) continue;
    p.sx = at.sx;
    p.sy = at.sy;
    p.r3 *= at.k;
    p.sz = at.depth;
    ahead.push(p);
    hits.set(p.n.id, { sx: p.sx, sy: p.sy });
  }
  ahead.sort((a, b) => b.sz - a.sz);
  return ahead;
}

/** The vortex's warp on every projected star, and on the hit-test map. */
function warpByVortex(
  projected: ProjectedNode[], hits: Map<number, { sx: number; sy: number }>, W: number, H: number, vortex: number,
): void {
  const reach = Math.hypot(W, H) / 2;
  for (const p of projected) {
    const w = vortexWarp(p.sx, p.sy, W / 2, H / 2, vortex, reach);
    p.sx = w.sx;
    p.sy = w.sy;
    p.r3 *= w.k;
    hits.set(p.n.id, { sx: p.sx, sy: p.sy });
  }
}

/** The background and the relief, on this canvas or on the one under the GPU layer. Returns that back canvas. */
function paintBackground(
  env: NeuralFrameEnv, base: FrameBase, view: FrameView, gl: GL2dTarget | null,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const { ctx, TCRef } = env;
  const { flat, W, H } = base;
  const { chase, vortex, ox, oy, sc, iso } = view;
  // No relief under the chase camera: it is flat land seen at an angle, which
  // an image cannot be turned into.
  // (Nor while the vortex turns the stars: the land would stay put under them.)
  const relief = flat && !chase && vortex === null ? (env.reliefRef?.current ?? null) : null;
  const back = gl ? (env.backRef?.current ?? null) : null;
  if (gl) {
    // This canvas is above the GPU layer: transparent. The background (and the
    // relief) go on the canvas under it when there is one; otherwise the GPU
    // layer clears to the background colour itself.
    ctx.clearRect(0, 0, W, H);
    if (back) {
      if (back.canvas.width !== W) back.canvas.width = W;
      if (back.canvas.height !== H) back.canvas.height = H;
      back.ctx.fillStyle = TCRef.current.bg;
      back.ctx.fillRect(0, 0, W, H);
      if (relief) drawReliefIn(back.ctx, relief, ox, oy, sc, iso);
    }
  } else {
    ctx.fillStyle = TCRef.current.bg;
    ctx.fillRect(0, 0, W, H);
    if (relief) drawReliefIn(ctx, relief, ox, oy, sc, iso);
  }
  return back;
}

/**
 * The graph itself: the grouping hulls, the centring, then the synapses and
 * the nodes (by the GPU layer, or on this canvas), then the hub labels.
 * Returns the colour lookup the minimap reuses and the links drawn (the HUD's E).
 */
function paintGraph(
  env: NeuralFrameEnv, base: FrameBase, view: FrameView, gl: GL2dTarget | null,
  back: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null,
): { colorOf: (spine: string) => string; drawnLinks: number } {
  const { ctx, groupByTypeRef, groupByVaultRef, isDarkRef, hiddenSpinesRef, vaultWeightsRef, targetCenterRef, transformRef, TCRef, getAbbr } = env;
  const { W, H, groupingAllowed, visible, nodes } = base;
  const { projMap } = view;
  const projectableNodes = visible.nodes;

  // No radar sweep any more: a wedge turning over the graph every few seconds
  // and pinging every node it crossed was motion that meant nothing, on top
  // of a picture that already moves. `sweepAngleRef` / `pingMapRef` stay in
  // the env (pings are still drawn by `drawNodes` when something sets one).

  if (groupingAllowed && groupByTypeRef.current) {
    drawGroupHulls(ctx, projectableNodes, projMap, getAbbr);
  }
  if (groupingAllowed && groupByVaultRef.current) {
    drawVaultHulls(ctx, projectableNodes, projMap, isDarkRef.current, hiddenSpinesRef.current, vaultWeightsRef.current);
  }

  if (targetCenterRef.current?.active) {
    handleCenteringTransition(W, H, targetCenterRef.current, projMap, transformRef);
  }

  // The VISIBLE links, not every loaded one: the density heuristic inside decides
  // whether thin synapses survive a zoom-out, and it must weigh the population it
  // is culling. The return value is the only honest source for the HUD's E.
  const colorOf = spineColours(view.arcade);
  const drawnLinks = gl
    ? paintOnGpu(env, base, view, gl, back, colorOf)
    : paintOnCanvas(env, base, view, colorOf);
  drawHubLabels(ctx, view.projected, nodes, view.sc, TCRef.current.nodeLabel);
  return { colorOf, drawnLinks };
}

/**
 * One colour lookup per spine per frame: getSpineColor parses the stored
 * overrides on every call, and at 10 000 nodes that is the frame.
 */
function spineColours(arcade: ArcadeState | null): (spine: string) => string {
  const colours = new Map<string, string>();
  return (spine: string): string => {
    let c = colours.get(spine);
    // In the arcade a grey spine is drawn in the colour it plays (arcadeColours).
    if (c === undefined) { c = colourIn(arcade?.palette, spine, getSpineColor); colours.set(spine, c); }
    return c;
  };
}

/** Synapses, comets and nodes by the GPU layer; what must sit on top of it, on this canvas. Returns the links drawn. */
function paintOnGpu(
  env: NeuralFrameEnv, base: FrameBase, view: FrameView, gl: GL2dTarget,
  back: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null, colorOf: (spine: string) => string,
): number {
  const { ctx, TCRef, hoveredRef, selectedNodeId, pingMapRef, highlightedLinkRef, isDarkRef, sparksRef } = env;
  const { flat, W, H, frame } = base;
  const { projected, projMap, sc, chase } = view;
  const buffers = gl.builder.build({
    projected, projMap, links: base.visible.links, scale: sc, colorOf,
    linkInter: TCRef.current.linkInter, linkFlow: TCRef.current.linkFlow,
    hovered: hoveredRef.current, selected: selectedNodeId,
    pinged: new Set(pingMapRef.current.keys()),
    highlightedLink: highlightedLinkRef.current,
    // In the third person the cords cross the whole view: much fainter.
    linkAlpha: chase ? CHASE_LINK_ALPHA : flat ? CONSTELLATION_LINK_ALPHA : 1,
    bundle: flat && !chase,
  });
  gl.layer.draw(buffers, W, H, isDarkRef.current, back ? null : TCRef.current.bg);
  if (highlightedLinkRef.current) {
    drawHighlightedLink(ctx, frame, projMap, highlightedLinkRef.current, sparksRef.current);
  }
  // The hovered, selected and pinged nodes, on top of everything the GPU drew.
  drawNodes(ctx, buffers.onTop, hoveredRef.current, selectedNodeId, isDarkRef.current, pingMapRef.current, frame, colorOf);
  return buffers.onScreenLinks;
}

/** Synapses and nodes on this canvas. Returns the links drawn. */
function paintOnCanvas(env: NeuralFrameEnv, base: FrameBase, view: FrameView, colorOf: (spine: string) => string): number {
  const { ctx, TCRef, hoveredRef, selectedNodeId, pingMapRef, highlightedLinkRef, isDarkRef, sparksRef } = env;
  const { projMap } = view;
  const drawnLinks = drawSynapses(ctx, base.visible.links, projMap, view.sc, TCRef.current, highlightedLinkRef.current);
  if (highlightedLinkRef.current) {
    drawHighlightedLink(ctx, base.frame, projMap, highlightedLinkRef.current, sparksRef.current);
  }
  drawNodes(ctx, view.projected, hoveredRef.current, selectedNodeId, isDarkRef.current, pingMapRef.current, base.frame, colorOf);
  return drawnLinks;
}

/** Each vault's name on its island, numbered while piloting, placed so no two collide. */
function paintVaultNames(env: NeuralFrameEnv, view: FrameView, piloting: boolean): void {
  const { ctx, TCRef, drawnRef } = env;
  const { projected } = view;
  ctx.save();
  ctx.font = '600 14px monospace';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  // A dark rim under the name: it sits on a field of stars and must read on it.
  ctx.strokeStyle = TCRef.current.bg;
  ctx.fillStyle = TCRef.current.nodeLabel;
  // While piloting, the islands a digit key reaches carry their number, in
  // the order the pilot flies them: ranked on EVERYTHING drawn (drawnRef),
  // not on what survived the shots or the chase camera's cut.
  const rank = new Map<string, number>();
  if (piloting) {
    vaultLabelSpots(drawnRef?.current ?? projected)
      .slice(0, MAX_ISLAND_KEYS)
      .forEach((v, i) => rank.set(v.vaultId, i));
  }
  const spots = vaultLabelSpots(projected).map((v) => {
    const i = rank.get(v.vaultId);
    return i !== undefined ? { ...v, name: `${i + 1} · ${v.name}` } : v;
  });
  for (const v of placeLabels(spots, (text) => ctx.measureText(text).width)) {
    ctx.globalAlpha = 0.85;
    ctx.strokeText(v.name, v.x, v.y);
    ctx.globalAlpha = 0.9;
    ctx.fillText(v.name, v.x, v.y);
  }
  ctx.restore();
}

/** The flying pilot: the arcade's fight around it (when on), then the ship itself. */
function paintPilot(env: NeuralFrameEnv, base: FrameBase, view: FrameView, pilot: PilotOverlay): void {
  const { ctx, isDarkRef } = env;
  const { arcade, project, chase } = view;
  const locked = pilot.state.lockedId !== null ? (view.projMap.get(pilot.state.lockedId) ?? null) : null;
  if (arcade) paintFight(env, base, view, pilot, arcade);
  const at = project(pilot.state.x, pilot.state.y, pilot.state.z);
  // Blinking while the hit guard lasts: the human sees it cannot be hit.
  const nowFx = performance.now();
  const guard = arcade ? arcade.combat.invulnerableUntil - nowFx : 0;
  // The violet shield shows as a bubble, not as the hit guard's blinking.
  const shielded = arcade !== null && arcade.combat.shieldUntil > nowFx;
  // A ship blown up is not drawn at all: its debris is what is left of it.
  const hidden = (arcade !== null && shipDown(arcade))
    || (!shielded && guard > 0 && guard < HURT_GUARD_MS && Math.floor(guard / 90) % 2 === 0);
  // Its power-ups around it: the weapon's aura and time left, the shield's bubble.
  if (arcade && at && !shipDown(arcade)) {
    const cb = arcade.combat;
    const weapon = weaponAt(cb, nowFx);
    drawShipAura(ctx, at.sx, at.sy, nowFx, weapon, weapon === 'base' ? 0 : (cb.weaponUntil - nowFx) / WEAPON_MS,
      cb.shieldUntil - nowFx, chase ? at.k * 1.6 : 1);
  }
  if (hidden) {
    // Not drawn this blink.
  } else if (chase && arcade) {
    // Third person: the ship is a 3D model seen from behind, leaning into
    // its turns, its engine lit while it moves (shipModel).
    const st = pilot.state;
    drawShip3d(ctx, project, st, arcade.ship, pilotAccent(isDarkRef.current),
      Math.hypot(st.vx, st.vy, st.vz) > 0.01);
  } else if (at) {
    drawShip(ctx, at.sx, at.sy, pilot.state.heading, locked,
      pilotAccent(isDarkRef.current), arcade?.ship);
  }
}

/** The arcade around the ship: the vortex, missiles and blasts, the enemies and their fire, the modules. */
function paintFight(env: NeuralFrameEnv, base: FrameBase, view: FrameView, pilot: PilotOverlay, arcade: ArcadeState): void {
  const { ctx, isDarkRef, transformRef } = env;
  const { W, H } = base;
  const { vortex, project, chase } = view;
  if (vortex !== null) drawVortex(ctx, W / 2, H / 2, vortex, Math.hypot(W, H) / 2, pilotAccent(isDarkRef.current));
  drawArcadeFx(ctx, arcade, project, pilotAccent(isDarkRef.current));
  const ship = pilot.state;
  const nowMs = performance.now();
  // View units per screen px, as the fight measures its distances.
  const fxUnit = 1 / (chase ? CHASE.scale : transformRef.current.scale || 1);
  drawCombat(ctx, arcade, project, nowMs, W, H, enemyPainter(ctx, project, ship, nowMs, chase),
    pilot.arcadeLabels?.boss, { ship, bossNames: pilot.arcadeLabels?.bossNames, unit: fxUnit });
  // The modules flying with the ship (arcadeAddons).
  if (!shipDown(arcade) && arcade.combat.addons.length > 0) {
    drawAddons(ctx, addonPositions(arcade.combat.addons, ship, nowMs, fxUnit), project, ship.heading, nowMs);
  }
}

/** How the fight draws one enemy: where it flies, in its kind's colour, white when hit. */
function enemyPainter(
  ctx: CanvasRenderingContext2D, project: Projector, ship: PilotState, nowMs: number, chase: boolean,
): (e: Enemy) => void {
  return (e) => {
    // An enemy looks where it flies, in its kind's colour, and flashes white when hit.
    // A boss wears its design's look (arcadeBosses), the others their kind's.
    const look = e.kind === 'boss' && e.design ? BOSS_LOOK[e.design] : ENEMY_LOOK[e.kind];
    const color = nowMs - e.hitAt < HIT_FLASH_MS ? '#ffffff' : look.color;
    const moving = Math.hypot(e.vx, e.vy) > 1e-6;
    const heading = moving ? Math.atan2(e.vy, e.vx) : Math.atan2(ship.y - e.y, ship.x - e.x);
    const size = e.kind === 'boss' ? BOSS_SCALE : ENEMY_LOOK[e.kind].size;
    if (chase) {
      drawShip3d(ctx, project, { x: e.x, y: e.y, z: e.z, heading, pitch: 0, bank: 0 }, look.shape, color, true, size);
      return;
    }
    const p = project(e.x, e.y, e.z);
    if (p) drawShip(ctx, p.sx, p.sy, heading, null, color, look.shape, size);
  };
}

/** The corner marks and the rotation readout, and the pilot's minimap. */
function paintChrome(env: NeuralFrameEnv, base: FrameBase, view: FrameView, colorOf: (spine: string) => string): void {
  const { ctx, isDarkRef, rotXRef, rotYRef, alphaRef, transformRef, TCRef } = env;
  const { W, H } = base;
  const { pilot } = view;
  drawHudOverlays(ctx, W, H, isDarkRef.current, rotXRef.current, rotYRef.current, alphaRef.current);
  if (pilot) {
    pilot.minimap.draw(ctx, view.projected, transformRef.current, W, H, pilot.state, colorOf, {
      bg: TCRef.current.bg, frame: TCRef.current.nodeLabel, view: TCRef.current.nodeLabel,
      ship: pilotAccent(isDarkRef.current),
    }, performance.now(), view.mode);
  }
}
