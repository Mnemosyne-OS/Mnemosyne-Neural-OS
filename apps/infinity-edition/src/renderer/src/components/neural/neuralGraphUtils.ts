// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { GraphNode } from './neuralTypes';
import { ProjectedNode } from './canvasGraphRenderer';
import { normalizeSpineType } from '../../lib/spineColors';

/**
 * Returns the node IDs belonging to the largest connected component.
 * At high thresholds the graph splits: isolated satellite nodes get
 * blasted to 400+ unit equilibrium positions by cluster repulsion.
 * Keeping only the main component gives a clean layout automatically.
 */
export function largestComponentIds(
  nodes: { id: number }[],
  links: { source: number; target: number }[]
): Set<number> {
  const adj = new Map<number, number[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const l of links) {
    adj.get(l.source)?.push(l.target);
    adj.get(l.target)?.push(l.source);
  }

  const visited = new Set<number>();
  let best = new Set<number>();

  for (const n of nodes) {
    if (visited.has(n.id)) continue;
    const comp = new Set<number>();
    const stack = [n.id];
    while (stack.length > 0) {
      const curr = stack.pop();
      if (curr === undefined) continue;
      if (visited.has(curr)) continue;
      visited.add(curr);
      comp.add(curr);
      for (const nb of (adj.get(curr) ?? [])) {
        if (!visited.has(nb)) stack.push(nb);
      }
    }
    if (comp.size > best.size) best = comp;
  }

  return best;
}

const FOCAL = 450;

/**
 * Projects 3D node coordinates to 2D screen positions.
 */
export function projectNodes(
  nodes: GraphNode[],
  hiddenSpines: Set<string>,
  vaultWeights: Record<string, number>,
  avgX: number,
  avgY: number,
  cosX: number,
  sinX: number,
  cosY: number,
  sinY: number,
  scale: number,
  offsetX: number,
  offsetY: number,
  nodeRadiusFn: (n: GraphNode) => number,
  projMapRef: React.MutableRefObject<Map<number, { sx: number; sy: number }>>
): ProjectedNode[] {
  const projected: ProjectedNode[] = [];
  const hasVaultFilter = Object.keys(vaultWeights).length > 0;
  projMapRef.current.clear();

  for (const n of nodes) {
    if (hiddenSpines.size > 0 && hiddenSpines.has(normalizeSpineType(n.spineType))) continue;
    if (hasVaultFilter && (vaultWeights[n.vaultName] ?? 100) === 0) continue;

    const dx = n.x - avgX;
    const dy = n.y - avgY;
    const dz = n.z;

    const rx1 = dx * cosY - dz * sinY;
    const rz1 = dx * sinY + dz * cosY;

    const ry2 = dy * cosX - rz1 * sinX;
    const rz2 = dy * sinX + rz1 * cosX;

    const depth = Math.max(-FOCAL * 0.85, rz2 * scale);
    const scale3 = FOCAL / (FOCAL + depth);
    const r0 = nodeRadiusFn(n);
    const r3 = r0 * scale * scale3;

    const sx = offsetX + (avgX + rx1 * scale3) * scale;
    const sy = offsetY + (avgY + ry2 * scale3) * scale;

    projected.push({ n, sx, sy, sz: depth, scale3, r3 });
    projMapRef.current.set(n.id, { sx, sy });
  }

  return projected.sort((a, b) => b.sz - a.sz);
}

/**
 * Computes initial auto-fit parameters to scale and center nodes inside canvas.
 */
export function calculateInitialAutofit(nodes: GraphNode[], width: number, height: number) {
  const xs = nodes.map(n => n.x).sort((a, b) => a - b);
  const ys = nodes.map(n => n.y).sort((a, b) => a - b);
  const clip = Math.max(1, Math.floor(xs.length * 0.05));
  const minX = xs[clip] ?? 0;
  const maxX = xs[xs.length - 1 - clip] ?? 0;
  const minY = ys[clip] ?? 0;
  const maxY = ys[ys.length - 1 - clip] ?? 0;
  const gw = maxX - minX || 1;
  const gh = maxY - minY || 1;
  const pad = 80;
  const s = Math.min((width - pad * 2) / gw, (height - pad * 2) / gh, 1.4);
  return {
    scale: s,
    x: width / 2 - s * (minX + gw / 2),
    y: height / 2 - s * (minY + gh / 2),
  };
}

/**
 * Centering camera simulation when clicking or focusing on a specific link.
 */
export function handleCenteringTransition(
  width: number,
  height: number,
  targetCenter: { sourceId: number; targetId: number; active: boolean; duration: number; elapsed: number },
  projMap: Map<number, ProjectedNode>,
  transformRef: React.MutableRefObject<{ x: number; y: number; scale: number }>
) {
  const pa = projMap.get(targetCenter.sourceId);
  const pb = projMap.get(targetCenter.targetId);
  if (pa && pb) {
    const curMidX = (pa.sx + pb.sx) / 2;
    const curMidY = (pa.sy + pb.sy) / 2;
    const targetX = width / 2;
    const targetY = height / 2;
    const dx = targetX - curMidX;
    const dy = targetY - curMidY;

    const currentDistance = Math.sqrt((pa.sx - pb.sx) ** 2 + (pa.sy - pb.sy) ** 2);
    const targetDistance = 220;
    let scaleFactor = 1.0;
    if (currentDistance > 0) {
      scaleFactor = targetDistance / currentDistance;
      scaleFactor = Math.max(0.9, Math.min(1.1, scaleFactor));
    }

    const lerpFactor = 0.08;
    transformRef.current.x += dx * lerpFactor;
    transformRef.current.y += dy * lerpFactor;
    transformRef.current.scale = Math.max(
      0.3,
      Math.min(3.5, transformRef.current.scale * (1 + (scaleFactor - 1) * lerpFactor))
    );

    targetCenter.elapsed++;
    if (targetCenter.elapsed >= targetCenter.duration) {
      targetCenter.active = false;
    }
  }
}
