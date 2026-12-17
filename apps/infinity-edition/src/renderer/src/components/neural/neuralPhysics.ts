// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { GraphNode, GraphLink } from './neuralTypes';
import { normalizeSpineType } from '../../lib/spineColors';

// ── Physics Constants (Layout Parity) ────────────────────────────────────────
const REPULSION = 3200;
const ATTRACTION = 0.026;
const GRAVITY = 0.007;
const DAMPING = 0.76;
const GROUP_GRAVITY = 0.35;
const SETTLE_FRAMES = 500;
const Z_MAX = 320;

// ── Z-axis Physics Constants ─────────────────────────────────────────────────
const Z_REPULSION = 2200;
const Z_PROXIMITY = 70;
const Z_GRAVITY = 0.010;
const Z_DAMPING = 0.80;

/**
 * Interface for group and vault centroids used to pull nodes into clusters.
 */
export interface CentroidMap {
  /** Map of group/type or vault ID to centroid coordinates */
  centroids: Map<string, { cx: number; cy: number }>;
}

/**
 * Computes layout centroids for groupings by node spine type or vault ID.
 *
 * @param nodes - The array of active nodes in the graph
 * @param width - The width of the graph container
 * @param height - The height of the graph container
 * @param groupByType - Flag to group nodes by spine type
 * @param groupByVault - Flag to group nodes by vault ID
 * @returns An object containing map centroids for types and vaults
 */
export function computeCentroids(
  nodes: GraphNode[],
  width: number,
  height: number,
  groupByType: boolean,
  groupByVault: boolean
): {
  typeCentroids: Map<string, { cx: number; cy: number }>;
  vaultCentroids: Map<string, { cx: number; cy: number }>;
} {
  const typeCentroids = new Map<string, { cx: number; cy: number }>();
  const vaultCentroids = new Map<string, { cx: number; cy: number }>();

  if (groupByType) {
    const spineTypeList = [...new Set(nodes.map(n => normalizeSpineType(n.spineType)))];
    const radius = Math.min(width, height) * 0.30;
    spineTypeList.forEach((st, idx) => {
      const angle = (idx / spineTypeList.length) * Math.PI * 2;
      typeCentroids.set(st, {
        cx: Math.cos(angle) * radius,
        cy: Math.sin(angle) * radius,
      });
    });
  }

  if (groupByVault) {
    const vaultIdList = [...new Set(nodes.map(n => n.vaultId))];
    const radius = vaultIdList.length > 1 ? Math.min(width, height) * 0.33 : 0;
    vaultIdList.forEach((vId, idx) => {
      const angle = (idx / vaultIdList.length) * Math.PI * 2;
      vaultCentroids.set(vId, {
        cx: Math.cos(angle) * radius,
        cy: Math.sin(angle) * radius,
      });
    });
  }

  return { typeCentroids, vaultCentroids };
}

/**
 * Computes pairwise repulsion forces between all active nodes in 2D space,
 * and adds Z-repulsion velocity when nodes overlap in the 2D plane.
 *
 * @param n - The target node to calculate forces for
 * @param nodes - Array of all active nodes
 * @param groupByType - Whether spine type grouping is active
 * @param groupByVault - Whether vault grouping is active
 * @param nType - Normalized spine type of the target node
 * @returns Accumulated 2D force vector and Z velocity delta
 */
function calculateRepulsionForces(
  n: GraphNode,
  nodes: GraphNode[],
  groupByType: boolean,
  groupByVault: boolean,
  nType: string
): { fx: number; fy: number; dvz: number } {
  let fx = 0;
  let fy = 0;
  let dvz = 0;

  for (const other of nodes) {
    if (other.id === n.id) continue;
    const dx = n.x - other.x;
    const dy = n.y - other.y;
    const d2 = dx * dx + dy * dy + 1;
    const d = Math.sqrt(d2);

    const sameType =
      (groupByType && normalizeSpineType(other.spineType) === nType) ||
      (groupByVault && other.vaultId === n.vaultId);
    const repMult = sameType ? 0.15 : 1.0;
    const force = (REPULSION * repMult) / d2;

    fx += (dx / d) * force;
    fy += (dy / d) * force;

    // Apply Z-axis repulsion if nodes are close in 2D projection space
    if (d < Z_PROXIMITY) {
      const dz = n.z - other.z;
      const dzAbs = Math.abs(dz) + 1;
      const zMag = (Z_REPULSION * (1 - d / Z_PROXIMITY)) / (dzAbs * dzAbs);
      dvz += (dz >= 0 ? 1 : -1) * zMag;
    }
  }

  return { fx, fy, dvz };
}

/**
 * Files each link under both of the nodes it touches, in the order the links
 * array holds them.
 *
 * Attraction used to be gathered by scanning the WHOLE link array once per
 * node, which made the step O(nodes × links) every frame — the same shape as
 * the `nodes.indexOf(n)` scan already removed from the drift section below, one
 * level further out. Each node now reads only its own links.
 *
 * 🚨 Links are pushed in ARRAY ORDER, so each node's bucket preserves the order
 * the old scan visited them in and the additions accumulate identically. That
 * is the detail that keeps the simulation bit-identical, which is the only kind
 * of "unchanged" that means anything for accumulated floating point: reversing
 * the buckets moves the result by about one unit in the last place, and the
 * golden test is written at full precision so that it shows.
 *
 * The self-link guard below is NOT part of that. It reads like it protects the
 * result and it was written believing it did, but filing a self-link under both
 * endpoints was measured to change nothing at all — `other` resolves to the node
 * itself, so its displacement term is exactly zero however many times it is
 * visited. The guard saves an iteration and says what a self-link means; it does
 * not defend the numbers, and claiming it did would leave a false reason behind
 * for the next person to trust.
 */
function buildAdjacency(links: GraphLink[]): Map<number, GraphLink[]> {
  const adjacency = new Map<number, GraphLink[]>();
  const file = (id: number, link: GraphLink): void => {
    const bucket = adjacency.get(id);
    if (bucket) bucket.push(link);
    else adjacency.set(id, [link]);
  };
  for (const link of links) {
    file(link.source, link);
    if (link.target !== link.source) file(link.target, link);
  }
  return adjacency;
}

/**
 * Computes attractive forces along links connecting to the node in 2D space.
 *
 * @param n - The target node
 * @param links - The links touching THIS node (see `buildAdjacency`), not the
 *   whole graph's
 * @param nodeMap - Map of node IDs to GraphNode objects
 * @param groupByType - Whether spine type grouping is active
 * @param groupByVault - Whether vault grouping is active
 * @param nType - Normalized spine type of the target node
 * @returns Accumulated 2D force vector from attraction
 */
function calculateAttractionForces(
  n: GraphNode,
  links: GraphLink[],
  nodeMap: Map<number, GraphNode>,
  groupByType: boolean,
  groupByVault: boolean,
  nType: string
): { fx: number; fy: number } {
  let fx = 0;
  let fy = 0;

  for (const link of links) {
    const other =
      link.source === n.id
        ? nodeMap.get(link.target)
        : link.target === n.id
        ? nodeMap.get(link.source)
        : null;
    if (!other) continue;

    const strength = 1.6 / Math.max(1, Math.min(n.degree, other.degree) * 0.5);
    const isCrossSpine = normalizeSpineType(other.spineType) !== nType;
    let linkMult = 1.0;

    if (groupByVault && link.interVault) {
      linkMult = 0.4;
    } else if (groupByType && isCrossSpine) {
      linkMult = 0.35;
    } else if (link.interVault) {
      linkMult = 3.0;
    }

    const attr = ATTRACTION * link.weight * strength * linkMult;
    fx += (other.x - n.x) * attr;
    fy += (other.y - n.y) * attr;
  }

  return { fx, fy };
}

/**
 * Performs a single step of the force-directed simulation, updating positions and velocities.
 *
 * @param options - Configuration options for the step calculations
 */
export function computePhysicsStep(options: {
  nodes: GraphNode[];
  links: GraphLink[];
  nodeMap: Map<number, GraphNode>;
  groupByType: boolean;
  groupByVault: boolean;
  width: number;
  height: number;
  alpha: number;
  frame: number;
}) {
  const { nodes, links, nodeMap, groupByType, groupByVault, width, height, alpha, frame } = options;

  const { typeCentroids, vaultCentroids } = computeCentroids(
    nodes,
    width,
    height,
    groupByType,
    groupByVault
  );

  const isGrouping = groupByType || groupByVault;

  // Built once per step rather than re-scanned per node — see `buildAdjacency`.
  const adjacency = buildAdjacency(links);
  const NO_LINKS: GraphLink[] = [];

  for (let nodeIdx = 0; nodeIdx < nodes.length; nodeIdx++) {
    const n = nodes[nodeIdx];
    if (!n) continue;
    const nType = normalizeSpineType(n.spineType);

    // 1. Calculate 2D repulsion forces + Z velocity additions
    const rep = calculateRepulsionForces(n, nodes, groupByType, groupByVault, nType);
    let fx = rep.fx;
    let fy = rep.fy;
    n.vz += rep.dvz;

    // 2. Gravities pulling towards center (2D only, Z has its own gravity)
    fx += -n.x * GRAVITY;
    fy += -n.y * GRAVITY;

    // 3. Gravity pulling towards cluster centroids
    if (groupByType) {
      const home = typeCentroids.get(nType);
      if (home) {
        fx += (home.cx - n.x) * GROUP_GRAVITY;
        fy += (home.cy - n.y) * GROUP_GRAVITY;
      }
    }

    if (groupByVault) {
      const home = vaultCentroids.get(n.vaultId);
      if (home) {
        fx += (home.cx - n.x) * GROUP_GRAVITY;
        fy += (home.cy - n.y) * GROUP_GRAVITY;
      }
    }

    // 4. Calculate synaptic attractions (2D only)
    const attr = calculateAttractionForces(
      n, adjacency.get(n.id) ?? NO_LINKS, nodeMap, groupByType, groupByVault, nType
    );
    fx += attr.fx;
    fy += attr.fy;

    // 5. Add drift/jitter to prevent dynamic traps (2D only)
    // (nodeIdx comes from the loop — the previous nodes.indexOf(n) was an
    // O(n) scan per node, i.e. a hidden O(n²) per frame)
    const phase = nodeIdx * 1.6180339887;
    const settleRatio = Math.max(0.012, 1 - frame / (SETTLE_FRAMES * 4));

    const driftX = Math.sin(frame * 0.018 + phase) * 0.18 * settleRatio;
    const driftY = Math.cos(frame * 0.013 + phase) * 0.18 * settleRatio;

    // 6. Integrate forces into velocity and apply damping
    const damp = isGrouping ? 0.55 : DAMPING;
    n.vx = (n.vx + fx) * damp * alpha + driftX;
    n.vy = (n.vy + fy) * damp * alpha + driftY;

    // 7. Z physics integration (separate from 2D alpha cooling/damping)
    n.vz += -Z_GRAVITY * n.z;
    n.vz *= Z_DAMPING;

    // 8. Clamp velocity to safe ceilings
    const maxV = isGrouping ? 18 : 40;
    n.vx = Math.max(-maxV, Math.min(maxV, n.vx));
    n.vy = Math.max(-maxV, Math.min(maxV, n.vy));

    // 9. Update positions
    n.x += n.vx;
    n.y += n.vy;
    n.z = Math.max(-Z_MAX, Math.min(Z_MAX, n.z + n.vz));
  }
}
