// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralFarPicture — the Neural Map read from across the board (doc 59
 * §6.14): its memories as dots, a bounded number of them, and nothing else.
 *
 * Pure: which memories, where in the box, how big, what colour. The scene
 * (farScene) is built once per change; a frame (frameDots) places it in the
 * box, a 3D figure turned by an angle. NeuralFar turns the 3D figure ten
 * times a second and paints a flat map once.
 *
 * @module neural/neuralFarPicture
 */
import type { GraphNode } from './neuralTypes';
import { isShownOnMap, type MapFilters } from './neuralVisibleSet';

/**
 * The most dots the far view paints.
 *
 * From across the board the window is a few hundred screen pixels wide: past
 * this many, the dots merge into a smear that says nothing more, and each one
 * is a paint nobody sees. The near view holds up to 100 000 (3D).
 */
export const FAR_MAX_DOTS = 500;

/** A step of the far view's 3D turn: ten a second (style-cartouche §7, a lasting motion). */
export const FAR_FRAME_MS = 100;
/** One whole turn of the far view's 3D figure. */
export const FAR_TURN_MS = 40_000;

/** The smallest radius of a dot, in the window's own pixels. */
export const FAR_DOT_R_MIN = 3;
/** The largest radius of a dot, in the window's own pixels. */
export const FAR_DOT_R_MAX = 10;

/**
 * The share of the box the dots cover together, overlap not counted. It sets
 * the radius: fewer dots, bigger dots. 500 dots in the default window
 * (820 × 564) get a radius of ~7 px, ~2 px on screen at 30 % zoom.
 */
const FAR_DOT_COVER = 0.18;

/** The empty band kept around the cloud, as a share of the box's shorter side. */
const FAR_MARGIN = 0.08;

/** A memory as the far view paints it: a disc, in box pixels. */
export interface FarDot {
  x: number;
  y: number;
  r: number;
  /** 0..1. Dims the back of a 3D figure; the same for every dot of a flat map. */
  alpha: number;
  color: string;
}

export interface FarPicture {
  /** What to paint, back to front. */
  dots: FarDot[];
  /** How many memories the map shows. The far view paints `dots.length` of them. */
  total: number;
}

/** Where a memory sits in the view being drawn, or undefined when that view did not place it. */
export type FarPosition = (n: GraphNode) => { x: number; y: number; z: number } | undefined;

export interface FarSceneInput {
  /** The population of the view: every memory for the atlas, the linked ones for the figures. */
  nodes: readonly GraphNode[];
  positionOf: FarPosition;
  /** What the human took off the map: the far view paints none of it. */
  filters: MapFilters;
  colorOf: (n: GraphNode) => string;
  /**
   * A 3D figure: its y points up (three's frame; the canvas's points down), it
   * turns about its vertical axis, and its front is painted over its back,
   * larger and brighter.
   */
  depth: boolean;
  /** Defaults to FAR_MAX_DOTS. */
  max?: number;
}

export interface FarInput extends FarSceneInput {
  /** The box, in the window's own pixels. */
  width: number;
  height: number;
}

/** A memory of the scene: centred on the cloud, y pointing down, in the view's own units. */
export interface FarScenePoint {
  x: number;
  y: number;
  z: number;
  color: string;
}

export interface FarScene {
  points: FarScenePoint[];
  /** How many memories the map shows. The far view paints `points.length` of them. */
  total: number;
  depth: boolean;
  /** How far the cloud reaches from its centre, across and down: for a 3D figure, at every angle of its turn. */
  halfW: number;
  halfH: number;
}

/** A memory with its position, y already pointing down. */
interface Placed {
  n: GraphNode;
  x: number;
  y: number;
  z: number;
}

/**
 * At most `max` items, spread evenly over the whole list.
 *
 * Evenly, because the population arrives vault after vault: the first `max`
 * would be the first vaults and nothing else. Never random: the same list
 * gives the same dots, so a resize or a lens change does not paint another cloud.
 *
 * @param items - The list to sample
 * @param max - How many to keep; a value that is not a finite number keeps none
 * @returns A new array: the whole list when it is short enough
 */
export function sampleEvenly<T>(items: readonly T[], max: number): T[] {
  const cap = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
  if (items.length <= cap) return items.slice();
  const out: T[] = [];
  for (let i = 0; i < cap; i++) out.push(items[Math.floor((i * items.length) / cap)] as T);
  return out;
}

/**
 * The radius at which `count` dots cover FAR_DOT_COVER of the box, kept within
 * [FAR_DOT_R_MIN, FAR_DOT_R_MAX]. From afar a small cloud must still read, and
 * a large one must not turn into a blot.
 *
 * @returns FAR_DOT_R_MAX for no dot or a box not measured
 */
export function farDotRadius(count: number, width: number, height: number): number {
  if (!(count > 0) || !(width > 0) || !(height > 0)) return FAR_DOT_R_MAX;
  const r = Math.sqrt((width * height * FAR_DOT_COVER) / (count * Math.PI));
  return Math.min(FAR_DOT_R_MAX, Math.max(FAR_DOT_R_MIN, r));
}

/**
 * `colorOf`, asked once per kind of memory (or per vault, under the vault
 * lens): getSpineColor reads the stored palette on every call.
 */
export function colourPerKind(lens: 'spine' | 'vault', colorOf: (n: GraphNode) => string): (n: GraphNode) => string {
  const memo = new Map<string, string>();
  return (n) => {
    const key = lens === 'vault' ? n.vaultId : n.spineType;
    const known = memo.get(key);
    if (known !== undefined) return known;
    const colour = colorOf(n);
    memo.set(key, colour);
    return colour;
  };
}

/**
 * The far view's scene: the memories the map shows, sampled, centred, and
 * coloured. Built once per change; each frame of the 3D turn reads it again
 * (frameDots). The near view's camera is ignored on purpose: from across the
 * board the window shows the whole map, not the corner it was left on.
 */
export function farScene(input: FarSceneInput): FarScene {
  const placed = placedOnMap(input);
  const chosen = sampleEvenly(placed, input.max ?? FAR_MAX_DOTS);
  if (chosen.length === 0) return { points: [], total: placed.length, depth: input.depth, halfW: 0, halfH: 0 };
  const b = boundsOf(chosen);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const points = chosen.map((p) => ({ x: p.x - cx, y: p.y - cy, z: p.z - cz, color: input.colorOf(p.n) }));
  const { halfW, halfH } = input.depth ? turningExtent(points) : { halfW: (b.maxX - b.minX) / 2, halfH: (b.maxY - b.minY) / 2 };
  return { points, total: placed.length, depth: input.depth, halfW, halfH };
}

/**
 * How far a 3D figure reaches while it turns about its vertical axis: the
 * widest radius in the ground plane, and its height. The same at every angle,
 * so the fit does not zoom in and out as the figure turns.
 */
function turningExtent(points: readonly FarScenePoint[]): { halfW: number; halfH: number } {
  let halfW = 0;
  let halfH = 0;
  for (const p of points) {
    halfW = Math.max(halfW, Math.hypot(p.x, p.z));
    halfH = Math.max(halfH, Math.abs(p.y));
  }
  return { halfW, halfH };
}

/**
 * The scale that fits the scene in the box, margin kept, its proportions
 * untouched. 0 when the scene has no extent: one dot, or all on one point,
 * which then sits at the centre.
 */
function fitScale(scene: FarScene, width: number, height: number): number {
  const margin = Math.min(width, height) * FAR_MARGIN;
  const sx = scene.halfW > 0 ? (width - 2 * margin) / (2 * scene.halfW) : Infinity;
  const sy = scene.halfH > 0 ? (height - 2 * margin) / (2 * scene.halfH) : Infinity;
  const s = Math.min(sx, sy);
  return Number.isFinite(s) ? s : 0;
}

/**
 * The scene as discs in the box, back to front. A 3D figure is turned by
 * `angle` (radians) about its vertical axis first; a flat map ignores it.
 *
 * @returns No dots for a box not measured yet: a fit computed on a box of 0
 *   would put every dot on the same point
 */
export function frameDots(scene: FarScene, width: number, height: number, angle: number): FarDot[] {
  if (!(width > 0) || !(height > 0) || scene.points.length === 0) return [];
  const k = fitScale(scene, width, height);
  const r = farDotRadius(scene.points.length, width, height);
  if (!scene.depth) {
    return scene.points.map((p) => ({ x: width / 2 + p.x * k, y: height / 2 + p.y * k, r, alpha: 0.9, color: p.color }));
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const reach = scene.halfW > 0 ? scene.halfW : 1;
  const turned = scene.points.map((p) => ({ x: p.x * cos + p.z * sin, y: p.y, z: p.z * cos - p.x * sin, color: p.color }));
  // Back first, so the front of the figure is painted over it.
  turned.sort((a, c) => a.z - c.z);
  return turned.map((p) => {
    const front = (p.z + reach) / (2 * reach);
    return {
      x: width / 2 + p.x * k, y: height / 2 + p.y * k,
      r: r * (0.65 + 0.5 * front), alpha: 0.35 + 0.65 * front, color: p.color,
    };
  });
}

/** The far view's picture, still: the scene and its frame at angle 0. */
export function farPicture(input: FarInput): FarPicture {
  const scene = farScene(input);
  return { dots: frameDots(scene, input.width, input.height, 0), total: scene.total };
}

/** The memories the map shows and that have a place in the view being drawn. */
function placedOnMap(input: FarSceneInput): Placed[] {
  const out: Placed[] = [];
  for (const n of input.nodes) {
    if (!isShownOnMap(n, input.filters)) continue;
    const p = input.positionOf(n);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    out.push({ n, x: p.x, y: input.depth ? -p.y : p.y, z: Number.isFinite(p.z) ? p.z : 0 });
  }
  return out;
}

/** The smallest box holding every position. */
function boundsOf(ps: readonly Placed[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of ps) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}
