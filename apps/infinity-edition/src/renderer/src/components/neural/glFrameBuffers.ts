// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * glFrameBuffers — one 2D frame, packed for the GPU.
 *
 * The 2D map's canvas painter pays per path: six per node, seven per link. Past
 * ~1 500 nodes that is the whole frame budget (measured 2026-09-29: 54 ms at
 * 1 500, 216 ms at 5 000, and batching the paths into big ones made it WORSE —
 * the cost is the canvas rasterising paths, not the number of calls). The GL
 * layer (neuralGL2d) draws the same nodes, synapses and comets in three calls;
 * this module is its pure half — screen positions in, flat arrays out — so the
 * rules that decide WHAT is drawn are tested without a GPU.
 *
 * Those rules are the canvas painter's, kept on purpose (canvasGraphRenderer):
 *  - a link is COUNTED when both ends are projected, before any cull (the HUD's
 *    E), then culled when the graph is dense, zoomed out and the link is weak;
 *  - the highlighted link, and the hovered / selected / pinged nodes, are left
 *    to the canvas above: they animate, and they must sit on top;
 *  - colours, alphas and the curve bend are the painter's own arithmetic.
 *
 * ⚠️ What differs from the canvas: a synapse is a 1 px line whose alpha carries
 * its width (a GL line has no width), a comet is a trail of round points and
 * not five tapered strokes, and the glow under a sparse graph's cables is not
 * drawn. Everything a node is (bloom, disc, highlight, outline) is kept.
 */
import type { GraphLink } from './neuralTypes';
import type { ProjectedNode } from './canvasGraphTypes';
import type { OwnedFloats } from '../../../../shared/lib/ownedBuffer';

/** Floats per node instance: x, y, radius, depth, r, g, b. */
export const NODE_STRIDE = 7;
/** Floats per line vertex: x, y, r, g, b, a, dash distance (−1 = solid). */
export const LINE_STRIDE = 7;
/** Floats per comet point: x, y, size, r, g, b, a. */
export const POINT_STRIDE = 7;
/** Straight pieces a curved synapse is cut into. */
export const CURVE_SEGMENTS = 8;
/** Pieces of a BUNDLED synapse: it bends twice as much, so it is cut finer. */
export const BUNDLE_SEGMENTS = 14;
/**
 * Bundling (constellation only). A synapse between two vaults leaves its
 * memory toward an ANCHOR just outside its own cluster, on the line to the
 * other cluster, and arrives the same way: every synapse between the same two
 * vaults shares the middle of its path, so hundreds of threads fanning out of
 * one knot become one cord between two islands (terrain, 2026-09-29).
 * The anchor sits at the cluster's EDGE on that line — its RMS radius, times
 * BUNDLE_EDGE — so the cord runs between the islands and not across the
 * memories of the bigger one (an anchor at a fixed fraction of the distance
 * landed inside a large cluster). It never goes past BUNDLE_MAX_REACH of the
 * distance, or two close clusters would swap sides. BUNDLE_STRENGTH is how
 * hard the control point is pulled from the memory to the anchor (0 = a
 * straight synapse).
 */
export const BUNDLE_EDGE = 1.1;
export const BUNDLE_MAX_REACH = 0.45;
export const BUNDLE_STRENGTH = 0.85;
/** Round points per comet tail. */
export const COMET_POINTS = 10;

/** `#rrggbb` or `rgb(a)(…)` → [r, g, b] in 0..1, and the alpha it carried (1 for hex). */
export function parseColor(color: string): [number, number, number, number] {
  if (color.startsWith('#') && (color.length === 7 || color.length === 9)) {
    const n = (i: number) => parseInt(color.slice(i, i + 2), 16) / 255;
    return [n(1), n(3), n(5), color.length === 9 ? n(7) : 1];
  }
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (m?.[1]) {
    const parts = m[1].split(',').map((p) => parseFloat(p));
    const [r = 0, g = 0, b = 0, a = 1] = parts;
    return [r / 255, g / 255, b / 255, Number.isFinite(a) ? a : 1];
  }
  // An unreadable colour draws grey rather than black-on-black or nothing.
  return [0.33, 0.43, 0.48, 1];
}

export interface GLFrameInput {
  projected: ProjectedNode[];
  projMap: Map<number, ProjectedNode>;
  /** The VISIBLE links (neuralVisibleSet), as the canvas painter receives them. */
  links: GraphLink[];
  scale: number;
  colorOf: (spineType: string) => string;
  linkInter: string;
  linkFlow: string;
  hovered: number | null;
  selected: number | null;
  pinged: ReadonlySet<number>;
  highlightedLink: { sourceId: number; targetId: number } | null;
  /** Bundle the synapses between two vaults into cords (see BUNDLE_REACH). */
  bundle?: boolean;
  /**
   * Multiplies every synapse's and comet's alpha. 1 = the painter's own. The
   * constellation passes less: there the POSITION already says which memories
   * resemble each other, and ten thousand full-strength lines are a veil over it.
   */
  linkAlpha?: number;
}

export interface GLFrameBuffers {
  nodes: Float32Array;
  nodeCount: number;
  lines: Float32Array;
  lineVertexCount: number;
  points: Float32Array;
  pointCount: number;
  /** Links with both ends on screen, counted before the zoom cull — the HUD's E. */
  onScreenLinks: number;
  /** The nodes the canvas above must draw itself (hovered, selected, pinged). */
  onTop: ProjectedNode[];
}

/** Grows a Float32Array to hold `need` floats, keeping it when it already does. */
function room(buf: OwnedFloats, need: number): OwnedFloats {
  if (buf.length >= need) return buf;
  let size = Math.max(1024, buf.length);
  while (size < need) size *= 2;
  return new Float32Array(size);
}

/**
 * Reused across frames by one layer: packing 10 000 nodes a frame must not
 * allocate 10 000 nodes' worth of garbage sixty times a second.
 */
export class GLFrameBuilder {
  private nodes = new Float32Array(0);
  private lines = new Float32Array(0);
  private points = new Float32Array(0);
  private readonly colorCache = new Map<string, [number, number, number, number]>();

  private rgb(color: string): [number, number, number, number] {
    let c = this.colorCache.get(color);
    if (!c) {
      c = parseColor(color);
      this.colorCache.set(color, c);
    }
    return c;
  }

  build(input: GLFrameInput): GLFrameBuffers {
    const { projected, links } = input;

    // ── Nodes ──
    const onTop: ProjectedNode[] = [];
    this.nodes = room(this.nodes, projected.length * NODE_STRIDE);
    const nodes = this.nodes;
    const nodeCount = this.packNodes(input, nodes, onTop);

    // ── Synapses and comets ──
    const bundle = input.bundle === true;
    // Each vault's centre on screen, from every projected node: where its cords leave from.
    const centres = bundle ? vaultCentres(projected) : new Map<string, VaultCentre>();
    this.lines = room(this.lines, links.length * BUNDLE_SEGMENTS * 2 * LINE_STRIDE);
    this.points = room(this.points, links.length * COMET_POINTS * POINT_STRIDE);
    const run: LinkRun = {
      lines: this.lines,
      points: this.points,
      inter: this.rgb(input.linkInter),
      flow: this.rgb(input.linkFlow),
      linkAlpha: input.linkAlpha ?? 1,
      bundle,
      centres,
      lv: 0,
      pc: 0,
    };
    const onScreenLinks = this.packLinks(input, run);

    return {
      nodes, nodeCount,
      lines: run.lines, lineVertexCount: run.lv,
      points: run.points, pointCount: run.pc,
      onScreenLinks, onTop,
    };
  }

  /** Packs every resting node; the hovered, selected and pinged ones go to `onTop`. Returns the count packed. */
  private packNodes(input: GLFrameInput, nodes: Float32Array, onTop: ProjectedNode[]): number {
    const { projected, colorOf, hovered, selected, pinged } = input;
    let nodeCount = 0;
    for (const p of projected) {
      const id = p.n.id;
      if (id === hovered || id === selected || pinged.has(id)) {
        onTop.push(p);
        continue;
      }
      const [r, g, b] = this.rgb(colorOf(p.n.spineType));
      const o = nodeCount * NODE_STRIDE;
      nodes[o] = p.sx;
      nodes[o + 1] = p.sy;
      nodes[o + 2] = p.r3;
      nodes[o + 3] = Math.max(0.3, p.scale3);
      nodes[o + 4] = r;
      nodes[o + 5] = g;
      nodes[o + 6] = b;
      nodeCount++;
    }
    return nodeCount;
  }

  /** Every link with both ends on screen is counted; the ones not culled are packed. Returns the count. */
  private packLinks(input: GLFrameInput, run: LinkRun): number {
    const { projMap, links, scale, highlightedLink } = input;
    const isHighDensity = links.length > 400;
    let onScreenLinks = 0;

    for (const l of links) {
      const pa = projMap.get(l.source);
      const pb = projMap.get(l.target);
      if (!pa || !pb) continue;
      onScreenLinks++;
      if (isHighDensity && scale < 0.6 && l.weight < 0.85) continue;
      if (highlightedLink
        && ((highlightedLink.sourceId === l.source && highlightedLink.targetId === l.target)
          || (highlightedLink.sourceId === l.target && highlightedLink.targetId === l.source))) continue;
      this.packLink(input.colorOf, run, l, pa, pb);
    }
    return onScreenLinks;
  }

  /** One synapse (its curve as line pieces) and its comet (round points). */
  private packLink(colorOf: GLFrameInput['colorOf'], run: LinkRun, l: GraphLink, pa: ProjectedNode, pb: ProjectedNode): void {
    const { linkAlpha } = run;
    const [ir, ig, ib, ia] = run.inter;
    const [fr, fg, fb, fa] = run.flow;
    const depthAlpha = (pa.scale3 + pb.scale3) * 0.5;
    const isCross = pa.n.spineType !== pb.n.spineType;
    const lineW = ((isCross ? 0.6 : 0.4) + l.weight * 0.8) * depthAlpha;
    const baseAlpha = (isCross ? 0.28 : 0.18) + l.weight * 0.55;
    // A GL line is one pixel: the cable's width is carried by its alpha,
    // fainter under a pixel and brighter above it (up to 1.5×, then opaque).
    const alpha = Math.min(1, Math.min(1, baseAlpha * depthAlpha) * Math.min(1.5, Math.max(0.4, lineW))) * linkAlpha;

    const { cubic, bundled } = linkCurve(run, l, pa, pb);
    const segments = bundled ? BUNDLE_SEGMENTS : CURVE_SEGMENTS;
    // A cord is many threads laid on each other: dashes there would read as noise.
    const dashed = l.interVault && !bundled;

    const [cr, cg, cb] = l.interVault ? [ir, ig, ib] : this.rgb(colorOf(pa.n.spineType));
    packPieces(run, cubic, pa, segments, dashed, [cr, cg, cb, alpha]);

    // The comet: the painter's head and tail length, as round points.
    const [kr, kg, kb, ka] = l.interVault ? [ir, ig, ib, ia] : [fr, fg, fb, fa];
    packComet(run, cubic, l.flowOffset, lineW, [kr, kg, kb, ka], depthAlpha);
  }
}

/** A vault's centre on screen, how many nodes it averages, and its RMS radius. */
interface VaultCentre { x: number; y: number; n: number; r: number }

/** What the links of one frame share while they are packed. */
interface LinkRun {
  lines: Float32Array;
  points: Float32Array;
  /** The inter-vault colour, and the flow colour, with their alphas. */
  inter: [number, number, number, number];
  flow: [number, number, number, number];
  linkAlpha: number;
  bundle: boolean;
  centres: Map<string, VaultCentre>;
  /** Line vertices and comet points written so far. */
  lv: number;
  pc: number;
}

/** Each vault's centre on screen, from every projected node, and its RMS radius: where its cords leave from. */
function vaultCentres(projected: ProjectedNode[]): Map<string, VaultCentre> {
  const centres = new Map<string, VaultCentre>();
  for (const p of projected) {
    const c = centres.get(p.n.vaultId);
    if (c) { c.x += p.sx; c.y += p.sy; c.n++; }
    else centres.set(p.n.vaultId, { x: p.sx, y: p.sy, n: 1, r: 0 });
  }
  for (const c of centres.values()) { c.x /= c.n; c.y /= c.n; }
  // Second pass: each cluster's RMS radius, where its cords leave from.
  for (const p of projected) {
    const c = centres.get(p.n.vaultId);
    if (c) c.r += (p.sx - c.x) ** 2 + (p.sy - c.y) ** 2;
  }
  for (const c of centres.values()) c.r = Math.sqrt(c.r / c.n);
  return centres;
}

/** The synapse's curve as a cubic, and whether it was bent into a cord. */
function linkCurve(run: LinkRun, l: GraphLink, pa: ProjectedNode, pb: ProjectedNode): { cubic: (t: number) => [number, number]; bundled: boolean } {
  const { bundle, centres } = run;
  // The painter's curve: same bend, same seed — a quadratic through
  // (cx, cy), written as the cubic it is exactly (controls at 2/3).
  const mx = (pa.sx + pb.sx) / 2;
  const my = (pa.sy + pb.sy) / 2;
  const dx = pb.sx - pa.sx;
  const dy = pb.sy - pa.sy;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const seed = (l.source * 17 + l.target * 31) % 100;
  const bend = ((seed - 50) / 50) * Math.min(len * 0.16, 25);
  const cx = mx + (-dy / len) * bend;
  const cy = my + (dx / len) * bend;
  let c1x = pa.sx + (2 / 3) * (cx - pa.sx), c1y = pa.sy + (2 / 3) * (cy - pa.sy);
  let c2x = pb.sx + (2 / 3) * (cx - pb.sx), c2y = pb.sy + (2 / 3) * (cy - pb.sy);
  const ca = bundle && l.interVault ? centres.get(pa.n.vaultId) : undefined;
  const cbv = bundle && l.interVault ? centres.get(pb.n.vaultId) : undefined;
  const bundled = ca !== undefined && cbv !== undefined && ca !== cbv;
  if (bundled) {
    const D = Math.hypot(cbv.x - ca.x, cbv.y - ca.y) || 1;
    const reachA = Math.min(ca.r * BUNDLE_EDGE, D * BUNDLE_MAX_REACH) / D;
    const reachB = Math.min(cbv.r * BUNDLE_EDGE, D * BUNDLE_MAX_REACH) / D;
    const ax = ca.x + (cbv.x - ca.x) * reachA, ay = ca.y + (cbv.y - ca.y) * reachA;
    const bx = cbv.x + (ca.x - cbv.x) * reachB, by = cbv.y + (ca.y - cbv.y) * reachB;
    c1x = pa.sx + (ax - pa.sx) * BUNDLE_STRENGTH; c1y = pa.sy + (ay - pa.sy) * BUNDLE_STRENGTH;
    c2x = pb.sx + (bx - pb.sx) * BUNDLE_STRENGTH; c2y = pb.sy + (by - pb.sy) * BUNDLE_STRENGTH;
  }
  const cubic = (t: number): [number, number] => {
    const u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [a * pa.sx + b * c1x + c * c2x + d * pb.sx, a * pa.sy + b * c1y + c * c2y + d * pb.sy];
  };
  return { cubic, bundled };
}

/** The curve cut into `segments` straight pieces, two vertices each, from `pa` on. `rgba` = colour and alpha. */
function packPieces(run: LinkRun, cubic: (t: number) => [number, number], pa: ProjectedNode, segments: number, dashed: boolean, rgba: [number, number, number, number]): void {
  const { lines } = run;
  const [cr, cg, cb, alpha] = rgba;
  let px = pa.sx;
  let py = pa.sy;
  let dist = 0;
  for (let s = 1; s <= segments; s++) {
    const [qx, qy] = cubic(s / segments);
    const seg = Math.hypot(qx - px, qy - py);
    // Two vertices per piece; the dash distance only matters when dashed.
    const d0 = dashed ? dist : -1;
    const d1 = dashed ? dist + seg : -1;
    let o = run.lv * LINE_STRIDE;
    lines[o] = px; lines[o + 1] = py; lines[o + 2] = cr; lines[o + 3] = cg; lines[o + 4] = cb; lines[o + 5] = alpha; lines[o + 6] = d0;
    o += LINE_STRIDE;
    lines[o] = qx; lines[o + 1] = qy; lines[o + 2] = cr; lines[o + 3] = cg; lines[o + 4] = cb; lines[o + 5] = alpha; lines[o + 6] = d1;
    run.lv += 2;
    dist += seg;
    px = qx;
    py = qy;
  }
}

/** The comet's round points along the curve, in its colour `rgba` (a transparent colour hides it). */
function packComet(run: LinkRun, cubic: (t: number) => [number, number], flowOffset: number, lineW: number, rgba: [number, number, number, number], depthAlpha: number): void {
  const { points, linkAlpha } = run;
  const [kr, kg, kb, ka] = rgba;
  const tailLen = 0.12;
  for (let i = 0; i < COMET_POINTS; i++) {
    const t = (((flowOffset - (i / COMET_POINTS) * tailLen) % 1) + 1) % 1;
    const o = run.pc * POINT_STRIDE;
    const [hx, hy] = cubic(t);
    points[o] = hx;
    points[o + 1] = hy;
    points[o + 2] = Math.max(1.5, lineW * (1.8 - (i / COMET_POINTS) * 0.9) * 2);
    points[o + 3] = kr; points[o + 4] = kg; points[o + 5] = kb;
    points[o + 6] = (1 - i / COMET_POINTS) * 0.85 * depthAlpha * (ka > 0 ? 1 : 0) * linkAlpha;
    run.pc++;
  }
}
