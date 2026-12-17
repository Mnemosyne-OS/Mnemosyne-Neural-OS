// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralBrain — the "brain" topology: two hemispheres on an ellipsoid carved by
 * the longitudinal fissure, a cerebellum tucked under the back, a brainstem
 * below, and one LOBE per vault.
 *
 * Every other figure in `neuralMath` positions a node from its index alone.
 * This one is the first to read WHERE a node comes from: when the graph spans
 * two vaults or more, each vault is a region of the surface (frontal, parietal,
 * temporal, occipital, left and right, then the cerebellum halves and the
 * stem), sized by its share of the nodes and mirrored across the midline. With
 * a single vault, or none known, the whole brain is covered by index order.
 *
 * Frame: the maths below run in an ANATOMICAL frame — x lateral (+ right),
 * y up, z antero-posterior (+ front). `brainPoint` turns that into the graph's
 * frame at the end so that the PROFILE faces the camera, frontal lobe on the
 * left, the way a brain is drawn in a textbook.
 *
 * Not to be confused with the particle brain of the plane background
 * (`packages/avatar/src/brainCloud.ts`, doc 173): that one is the website's
 * decoration, its regions are the five engines, and no vault is in it. The
 * two shapes do not line up — a node placed here would not sit on its cortex.
 *
 * Pure functions only, no React: the surface is exercised by tests that would
 * be blind to a `.tsx` (and a `.tsx` exporting values would break Fast Refresh
 * for every importer, the trap `vaultFarModel` was split for).
 */

/** Golden angle — the azimuth step that spreads points evenly on a sphere. */
const GOLDEN = 2.399963229728653;

/** Which part of the brain a region lives on. */
export type BrainPart = 'cortex' | 'cerebellum' | 'stem';

/**
 * Where a node's group sits among all groups. Produced by `regionsByVault`,
 * read by the brain figure; every other topology ignores it.
 */
export interface LayoutRegion {
  /** Rank of this node's group among all groups (0 = the most populated). */
  index: number;
  /** How many groups there are. */
  count: number;
  /** Position of this node inside its group, 0-based. */
  localIndex: number;
  /** Size of the group. */
  localTotal: number;
}

/**
 * One region per vault, ranked by population (largest first, ties broken by
 * id so the answer never depends on the order the nodes arrived in).
 *
 * Returns `undefined` for every node when there is fewer than two vaults: a
 * single vault is not a partition, and the figure then covers the whole brain.
 */
export function regionsByVault(nodes: ReadonlyArray<{ vaultId: string }>): Array<LayoutRegion | undefined> {
  const counts = new Map<string, number>();
  for (const n of nodes) counts.set(n.vaultId, (counts.get(n.vaultId) ?? 0) + 1);
  if (counts.size < 2) return nodes.map(() => undefined);

  const ranked = [...counts.entries()]
    .sort((a, b) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const indexOf = new Map(ranked.map(([id], k) => [id, k]));
  const seen = new Map<string, number>();

  return nodes.map(n => {
    const localIndex = seen.get(n.vaultId) ?? 0;
    seen.set(n.vaultId, localIndex + 1);
    return {
      index: indexOf.get(n.vaultId) ?? 0,
      count: ranked.length,
      localIndex,
      localTotal: counts.get(n.vaultId) ?? 1,
    };
  });
}

/**
 * The cortical surface, as a map from a unit direction to a point.
 *
 * Starts from an ellipsoid (wider than tall, longer than wide), then:
 *  - sinks the crown along the midline — the longitudinal fissure;
 *  - lifts the front and lowers the back — frontal lobe tall, occipital pole low;
 *  - bulges the temporal lobes, low and lateral;
 *  - flattens the underside, which sits on the cerebellum and the base;
 *  - opens a hairline gap between the hemispheres;
 *  - ripples the whole thing with shallow gyri.
 *
 * Mirror-symmetric in x by construction (every asymmetric term reads |x|), so
 * a left lobe and its right twin are the same shape.
 */
export function brainSurface(nx: number, ny: number, nz: number): { x: number; y: number; z: number } {
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  const side = nx < 0 ? -1 : 1;
  const ax = Math.abs(nx);

  let x = nx * 0.78;
  let y = ny * 0.66;
  const z = nz * 1.0;

  // Longitudinal fissure: the crown dips toward the midline (σ = 0.1).
  const mid = Math.exp(-(nx * nx) / 0.02);
  if (ny > 0) y -= 0.18 * mid * ny;

  // Frontal lobe higher, occipital pole lower.
  y += 0.08 * nz * (ny > 0 ? 1 : 0.3);

  // Temporal lobes: a bulge centred low (y ≈ -0.45) and slightly forward.
  const temporal = Math.exp(-((ny + 0.45) ** 2) / 0.125) * Math.exp(-((nz - 0.1) ** 2) / 0.4) * ax;
  x += side * 0.12 * temporal;
  y -= 0.06 * temporal;

  // Flat underside.
  if (ny < 0) y *= 0.78;

  // Hemispheric gap.
  x += side * 0.035;

  // Gyri: shallow ridges, symmetric because the phase reads |x|.
  const g = 1 + 0.03 * Math.sin(10 * Math.atan2(nz, ax) + 3 * ny) * Math.cos(6 * ny - 2 * nz);
  return { x: x * g, y: y * g, z: z * g };
}

/** The cerebellum: a small ellipsoid under the occipital pole, grooved at the midline. */
function cerebellumSurface(nx: number, ny: number, nz: number): { x: number; y: number; z: number } {
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  const folia = 1 + 0.03 * Math.sin(14 * ny) * Math.cos(5 * Math.atan2(nz, Math.abs(nx)));
  const groove = ny > 0 ? 0.05 * Math.exp(-(nx * nx) / 0.01) : 0;
  return {
    x: nx * 0.44 * folia,
    y: -0.52 + (ny * 0.24 - groove) * folia,
    z: -0.72 + nz * 0.30 * folia,
  };
}

/** The brainstem: a short cylinder from under the cerebrum down and back. */
function stemPoint(s: number, theta: number): { x: number; y: number; z: number } {
  const r = 0.11;
  return {
    x: r * Math.cos(theta),
    y: -0.42 - 0.63 * s,
    z: -0.35 - 0.20 * s + r * Math.sin(theta),
  };
}

/** Unit vector. */
type V3 = { x: number; y: number; z: number };

function normalize(v: V3): V3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/**
 * A direction inside the cap of angular radius `rho` around `pole`, spread
 * evenly (sunflower over the cap: offset grows with √j, azimuth by the given
 * angle). `j` and `m` are the node's rank and the cap's population.
 */
function capDirection(pole: V3, rho: number, j: number, m: number, azimuth: number): V3 {
  const p = normalize(pole);
  // An orthonormal basis around the pole.
  const helper = Math.abs(p.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const u = normalize({
    x: helper.y * p.z - helper.z * p.y,
    y: helper.z * p.x - helper.x * p.z,
    z: helper.x * p.y - helper.y * p.x,
  });
  const v = { x: p.y * u.z - p.z * u.y, y: p.z * u.x - p.x * u.z, z: p.x * u.y - p.y * u.x };
  const alpha = rho * Math.sqrt((j + 0.5) / Math.max(1, m));
  const ca = Math.cos(alpha), sa = Math.sin(alpha);
  const cb = Math.cos(azimuth), sb = Math.sin(azimuth);
  return {
    x: ca * p.x + sa * (cb * u.x + sb * v.x),
    y: ca * p.y + sa * (cb * u.y + sb * v.y),
    z: ca * p.z + sa * (cb * u.z + sb * v.z),
  };
}

/** A direction on the whole sphere, evenly spread (ordered polar angle, given azimuth). */
function sphereDirection(j: number, m: number, azimuth: number): V3 {
  const cosPhi = 1 - (2 * (j + 0.5)) / Math.max(1, m);
  const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
  return { x: sinPhi * Math.cos(azimuth), y: cosPhi, z: sinPhi * Math.sin(azimuth) };
}

/**
 * The lobes, in the order regions are handed out: the largest vault takes the
 * left frontal lobe, its runner-up the right one, and so on down to the stem.
 * Past eleven vaults the sites are shared, each extra layer turned a little.
 */
const FRONTAL_LEFT = { part: 'cortex' as BrainPart, pole: { x: -0.55, y: 0.45, z: 0.70 } };
export const LOBE_SITES: ReadonlyArray<{ part: BrainPart; pole: V3 }> = [
  FRONTAL_LEFT,
  { part: 'cortex', pole: { x: 0.55, y: 0.45, z: 0.70 } },    // frontal, right
  { part: 'cortex', pole: { x: -0.55, y: 0.70, z: -0.25 } },  // parietal, left
  { part: 'cortex', pole: { x: 0.55, y: 0.70, z: -0.25 } },   // parietal, right
  { part: 'cortex', pole: { x: -0.95, y: -0.35, z: 0.15 } },  // temporal, left
  { part: 'cortex', pole: { x: 0.95, y: -0.35, z: 0.15 } },   // temporal, right
  { part: 'cortex', pole: { x: -0.40, y: 0.10, z: -0.95 } },  // occipital, left
  { part: 'cortex', pole: { x: 0.40, y: 0.10, z: -0.95 } },   // occipital, right
  { part: 'cerebellum', pole: { x: -1, y: 0.2, z: 0 } },
  { part: 'cerebellum', pole: { x: 1, y: 0.2, z: 0 } },
  { part: 'stem', pole: { x: 0, y: -1, z: 0 } },
];

/** Share of index-ordered nodes on each part when no regions are known. */
const CORTEX_SHARE = 0.84;
const CEREBELLUM_SHARE = 0.13;

/**
 * Anatomical → graph frame: the profile faces the camera (which looks down
 * -z), frontal lobe on the left.
 */
function toGraphFrame(p: V3, scale: number): V3 {
  return { x: -p.z * scale, y: p.y * scale, z: p.x * scale };
}

/**
 * Position of node `i` of `total` on the brain, in graph coordinates.
 *
 * @param azimuth the prime-driven angle every figure receives (`spiralAngle`):
 *   it spreads the nodes around their pole, so the prime family still shapes
 *   the picture, without ever driving a structural sweep (doc 37's rule).
 * @param region the node's vault region, or undefined for whole-brain coverage.
 */
export function brainPoint(options: {
  i: number;
  total: number;
  azimuth: number;
  radius: number;
  region?: LayoutRegion;
}): V3 {
  const { i, total, azimuth, radius, region } = options;
  const scale = radius * 1.5;
  const m = Math.max(1, total);

  if (!region) {
    // Whole brain, by index order: cortex first, then cerebellum, then stem.
    const cortexN = Math.max(1, Math.round(m * CORTEX_SHARE));
    const cerebellumN = Math.max(1, Math.round(m * CEREBELLUM_SHARE));
    if (i < cortexN || m < 8) {
      const d = sphereDirection(i, Math.min(m, cortexN), azimuth);
      return toGraphFrame(brainSurface(d.x, d.y, d.z), scale);
    }
    if (i < cortexN + cerebellumN) {
      const d = sphereDirection(i - cortexN, cerebellumN, azimuth);
      return toGraphFrame(cerebellumSurface(d.x, d.y, d.z), scale);
    }
    const stemN = Math.max(1, m - cortexN - cerebellumN);
    return toGraphFrame(stemPoint((i - cortexN - cerebellumN + 0.5) / stemN, azimuth), scale);
  }

  const site = LOBE_SITES[region.index % LOBE_SITES.length] ?? FRONTAL_LEFT;
  const layer = Math.floor(region.index / LOBE_SITES.length);
  // A lobe's reach grows with its share of the graph, and shrinks when it is
  // shared with a later layer.
  const share = region.localTotal / m;
  const rho = Math.min(0.85, 0.28 + 0.6 * Math.sqrt(share)) / (1 + 0.5 * layer);
  const twist = layer * 0.35;

  if (site.part === 'stem') {
    const s = (region.localIndex + 0.5) / Math.max(1, region.localTotal);
    return toGraphFrame(stemPoint(s, azimuth + twist), scale);
  }

  const pole = twist === 0 ? site.pole : {
    x: site.pole.x * Math.cos(twist) - site.pole.z * Math.sin(twist),
    y: site.pole.y,
    z: site.pole.x * Math.sin(twist) + site.pole.z * Math.cos(twist),
  };
  const d = capDirection(pole, site.part === 'cerebellum' ? 1.2 : rho, region.localIndex, region.localTotal, azimuth + GOLDEN * region.localIndex);

  // 🚨 A lobe never crosses the midline: a cap wide enough to reach the fissure
  // is folded back onto its own hemisphere, so "this vault is the left frontal
  // lobe" stays true for every one of its nodes, not most of them.
  const hemi = site.pole.x < 0 ? -1 : 1;
  if (d.x * hemi < 0.02) d.x = hemi * (0.02 + Math.abs(d.x));

  const p = site.part === 'cerebellum' ? cerebellumSurface(d.x, d.y, d.z) : brainSurface(d.x, d.y, d.z);
  return toGraphFrame(p, scale);
}
