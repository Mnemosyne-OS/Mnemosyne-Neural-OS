// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webglSyncState — recomputes WHAT the 3D graph shows and WHERE it sits,
 * every time the filters or the topology change.
 *
 * The order matters and is the whole subtlety:
 *  1. every node returns to its canonical surface position, so re-enabling a
 *     hidden spine can never leave old nodes at the cluster centre while new
 *     ones sit on the surface (that mismatch is the starburst artifact);
 *  2. links are filtered, then nodes, then the cascade — a node whose every
 *     connection went through a hidden spine would otherwise float alone;
 *  3. with spines hidden, the largest-connected-component filter is SKIPPED on
 *     purpose: it would discard most of what is left and leave a wire-frame.
 *     Group gravity in the pre-warm clusters them instead;
 *  4. in topology-preserving mode the visible nodes are re-parameterized onto a
 *     fresh surface sized for their count, and physics is HARD-gated off
 *     (topologyFrozen) so a stale alpha cannot overwrite those positions.
 *
 * Extracted verbatim from NeuralGraphWebGL, which kept the WebGL mount, the
 * animation loop and the React surface.
 */
import * as THREE from 'three';
import { normalizeSpineType } from '../../lib/spineColors';
import type { GraphNode, GraphLink } from './neuralTypes';
import type { MountContext } from './neuralGraphWebGLUtils';
import { largestComponentIds } from './neuralGraphUtils';
import { calculateTopologyPosition } from './neuralMath';
import { computePhysicsStep } from './neuralPhysics';

type Ref<T> = { current: T };

export interface SyncWebGLStateParams {
  initialNodes: GraphNode[];
  initialLinks: GraphLink[];
  threshold: number;
  interVaultOnly: boolean;
  hiddenSpines: Set<string>;
  hiddenVaults: Set<string>;
  vaultWeights: Record<string, number>;
  groupByType: boolean;
  topology: string;
  mountRef: Ref<MountContext | null>;
  containerRef: Ref<HTMLDivElement | null>;
  nodesRef: Ref<GraphNode[]>;
  linksRef: Ref<GraphLink[]>;
  nodeMapRef: Ref<Map<number, GraphNode>>;
  alphaRef: Ref<number>;
  topologyFrozenRef: Ref<boolean>;
  matricesUpdatedRef: Ref<boolean>;
  frameCountRef: Ref<number>;
}

export function syncWebGLState(p: SyncWebGLStateParams): void {
  const { initialNodes, mountRef, nodesRef, nodeMapRef, matricesUpdatedRef, frameCountRef } = p;

  resetToCanonical(initialNodes);
  const { anyHidden, activeNodes, candidateLinks } = selectActive(p);
  const finalNodes = keepFinal(p, anyHidden, activeNodes, candidateLinks);

  nodesRef.current = finalNodes;
  nodeMapRef.current = new Map(finalNodes.map(n => [n.id, n]));

  if (anyHidden) {
    placeOnSurface(p, finalNodes);
  } else {
    prewarm(p, finalNodes);
  }

  frameCountRef.current = 0;
  matricesUpdatedRef.current = false;

  if (mountRef.current) {
    remount(mountRef.current, finalNodes);
  }
}

/**
 * Reset every node to its canonical Enneper position before filtering
 * and pre-warm so that re-enabling a hidden spine doesn't leave
 * previously-warmed nodes at the cluster center while new nodes sit at
 * the Enneper surface (which would create a starburst artifact).
 */
function resetToCanonical(initialNodes: GraphNode[]): void {
  // Guard with ?? n.x to stay safe if a node was created before initX existed.
  for (const n of initialNodes) {
    n.x = n.initX ?? n.x; n.y = n.initY ?? n.y; n.z = n.initZ ?? n.z;
    n.vx = 0; n.vy = 0; n.vz = 0;
  }
}

/** The links over the threshold, then the nodes the filters and the cascade keep, then the links between them. */
function selectActive(p: SyncWebGLStateParams): { anyHidden: boolean; activeNodes: GraphNode[]; candidateLinks: GraphLink[] } {
  const { initialNodes, initialLinks, threshold, interVaultOnly, hiddenSpines, hiddenVaults, vaultWeights } = p;
  const activeLinks = initialLinks.filter(
    l => l.weight >= threshold && (!interVaultOnly || l.interVault)
  );

  const activeNodeIds = new Set<number>();
  activeLinks.forEach(l => {
    activeNodeIds.add(l.source);
    activeNodeIds.add(l.target);
  });

  // [VAULT-LENS] One hidden-predicate covering BOTH legend lenses: a node is
  // hidden when its spine type OR its origin vault is toggled off.
  const anyHidden = hiddenSpines.size > 0 || hiddenVaults.size > 0;
  const isHiddenNode = (n: GraphNode): boolean =>
    (hiddenSpines.size > 0 && hiddenSpines.has(normalizeSpineType(n.spineType))) ||
    (hiddenVaults.size > 0 && hiddenVaults.has(n.vaultId));

  const visibleConnected = cascadeVisible(initialNodes, activeLinks, anyHidden, isHiddenNode);

  const hasVaultFilter = Object.keys(vaultWeights).length > 0;
  const activeNodes = initialNodes.filter(n => {
    if (activeNodeIds.size > 0 && !activeNodeIds.has(n.id)) return false;
    if (anyHidden && isHiddenNode(n)) return false;
    if (hasVaultFilter && (vaultWeights[n.vaultName] ?? 100) === 0) return false;
    if (visibleConnected && !visibleConnected.has(n.id)) return false;
    return true;
  });

  const activeNodeSet = new Set(activeNodes.map(n => n.id));
  const candidateLinks = activeLinks.filter(l => activeNodeSet.has(l.source) && activeNodeSet.has(l.target));
  return { anyHidden, activeNodes, candidateLinks };
}

/**
 * Cascade hide: nodes whose ALL connections go to hidden nodes
 * must be excluded to avoid isolated floating dots.
 */
function cascadeVisible(
  initialNodes: GraphNode[],
  activeLinks: GraphLink[],
  anyHidden: boolean,
  isHiddenNode: (n: GraphNode) => boolean,
): Set<number> | null {
  let visibleConnected: Set<number> | null = null;
  if (anyHidden && activeLinks.length > 0) {
    const hiddenById = new Map<number, boolean>();
    for (const n of initialNodes) hiddenById.set(n.id, isHiddenNode(n));
    const connected = new Set<number>();
    for (const l of activeLinks) {
      if (!hiddenById.get(l.source) && !hiddenById.get(l.target)) {
        connected.add(l.source);
        connected.add(l.target);
      }
    }
    if (connected.size > 0) visibleConnected = connected;
  }
  return visibleConnected;
}

/** The nodes that stay on screen, and the links between them (written to `linksRef`). */
function keepFinal(p: SyncWebGLStateParams, anyHidden: boolean, activeNodes: GraphNode[], candidateLinks: GraphLink[]): GraphNode[] {
  const { linksRef } = p;
  // When spines are hidden, show ALL nodes of visible spine types — even those
  // whose connections went exclusively through the hidden spines. The LCC filter
  // would discard most of them, leaving an empty / wire-frame graph. Instead we
  // keep all visible nodes and rely on group-gravity in the pre-warm to cluster
  // them by type even without direct connections.
  // When nothing is hidden we still apply the LCC filter: satellite nodes at
  // equilibrium (~675 u) look bad against the dense Enneper surface.
  let finalNodes: typeof activeNodes;
  if (anyHidden) {
    finalNodes = activeNodes;
    linksRef.current = candidateLinks;
  } else {
    const mainIds = largestComponentIds(activeNodes, candidateLinks);
    finalNodes = mainIds.size < activeNodes.length
      ? activeNodes.filter(n => mainIds.has(n.id))
      : activeNodes;
    linksRef.current = candidateLinks.filter(l => mainIds.has(l.source) && mainIds.has(l.target));
  }
  return finalNodes;
}

/**
 * Topology-preserving mode: re-parameterize visible nodes onto a fresh
 * surface sized for finalNodes.length so the selected mathematical shape
 * is maintained at the correct density — not force-directed blobs.
 */
function placeOnSurface(p: SyncWebGLStateParams, finalNodes: GraphNode[]): void {
  const { initialNodes, topology, alphaRef, topologyFrozenRef } = p;
  // topologyFrozenRef is a hard RAF gate: even a stale alpha > 0 cannot
  // trigger physics and destroy the surface positions.
  topologyFrozenRef.current = true;
  alphaRef.current = 0;

  let maxDist = 0;
  let centX = 0, centY = 0;
  for (const n of initialNodes) {
    const ix = n.initX ?? n.x, iy = n.initY ?? n.y, iz = n.initZ ?? n.z;
    centX += ix; centY += iy;
    const d = Math.sqrt(ix * ix + iy * iy + iz * iz);
    if (d > maxDist) maxDist = d;
  }
  centX /= initialNodes.length || 1;
  centY /= initialNodes.length || 1;
  // Enneper clamps to radius * 0.85; invert to estimate the original radius.
  const approxRadius = maxDist / 0.85;
  const total = finalNodes.length || 1;
  for (let i = 0; i < finalNodes.length; i++) {
    const n = finalNodes[i];
    if (!n) continue;
    // Golden angle as spiralAngle — exact for Enneper (ignores it) and a
    // reasonable approximation for every other prime family.
    const pos = calculateTopologyPosition({
      i, total, spiralAngle: i * 2.399963, radius: approxRadius, topology,
    });
    n.x = centX + pos.x;
    n.y = centY + pos.y;
    n.z = pos.z;
    n.vx = 0; n.vy = 0; n.vz = 0;
  }
}

/**
 * Full graph: unfreeze physics and run a brief pre-warm for counts where
 * the RAF physics loop is active (≤ 2000 nodes).
 */
function prewarm(p: SyncWebGLStateParams, finalNodes: GraphNode[]): void {
  const { groupByType, containerRef, linksRef, nodeMapRef, alphaRef, topologyFrozenRef } = p;
  topologyFrozenRef.current = false;
  alphaRef.current = 1.0;

  if (finalNodes.length > 0 && finalNodes.length <= 2000) {
    // Compact + pre-warm: budget ≈ 2 M node-pair ops (≈ 30 ms in V8).
    // No minimum — at large n PRE_FRAMES drops to 0 and RAF settles.
    for (const n of finalNodes) {
      n.x *= 0.15; n.y *= 0.15; n.z *= 0.15;
    }
    const W = containerRef.current?.clientWidth || 900;
    const H = containerRef.current?.clientHeight || 700;
    const n2 = finalNodes.length * finalNodes.length;
    const PRE_FRAMES = Math.min(60, Math.floor(2_000_000 / n2));
    for (let f = 0; f < PRE_FRAMES; f++) {
      computePhysicsStep({
        nodes: finalNodes, links: linksRef.current, nodeMap: nodeMapRef.current,
        groupByType, groupByVault: false,
        width: W, height: H, alpha: 1.0, frame: f,
      });
    }
  }
}

/** Takes an old mesh off the scene and frees its GPU buffers. */
function disposeMesh(mesh: THREE.InstancedMesh | null | undefined): void {
  if (mesh) {
    mesh.parent?.remove(mesh);
    mesh.geometry.dispose();
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach(m => m.dispose());
    } else {
      mesh.material.dispose();
    }
  }
}

/** Drops the old meshes, aims the camera at the graph, and mounts three meshes sized for it. */
function remount(mount: MountContext, finalNodes: GraphNode[]): void {
  const { instancedMesh, haloMesh, nucleusMesh } = mount;

  disposeMesh(instancedMesh);
  disposeMesh(haloMesh);
  disposeMesh(nucleusMesh);

  aimCamera(mount, finalNodes);
  mountMeshes(mount, finalNodes.length);
}

/**
 * Use finalNodes (post-warm, post-filter) so camera targets the
 * already-converged cluster, not the raw scattered Enneper centroid.
 */
function aimCamera(mount: MountContext, finalNodes: GraphNode[]): void {
  const { controls, camera } = mount;
  let avgX = 0;
  let avgY = 0;
  if (finalNodes.length > 0) {
    for (const n of finalNodes) {
      avgX += n.x;
      avgY += n.y;
    }
    avgX /= finalNodes.length;
    avgY /= finalNodes.length;
  }
  controls.target.set(avgX, avgY, 0);
  camera.position.set(avgX, avgY, camera.position.z);
  controls.update();
}

/**
 * Size meshes to finalNodes (post-LCC), not activeNodes.
 * Using activeNodes.length left the LCC-filtered instances at their
 * identity-matrix positions (origin / Enneper seed), which rendered
 * as ghost nodes and created the wire-frame artifact.
 */
function mountMeshes(mount: MountContext, n: number): void {
  const { pivot } = mount;
  const segments = n > 5000 ? 6 : (n > 1500 ? 8 : 16);
  const geometry = new THREE.SphereGeometry(1, segments, segments);
  const material = new THREE.MeshPhongMaterial({
    shininess: 120, specular: 0xffffff, transparent: true, opacity: 0.8,
  });
  const newMesh = new THREE.InstancedMesh(geometry, material, n);
  newMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(newMesh);
  mount.instancedMesh = newMesh;

  const nucleusMaterial = new THREE.MeshBasicMaterial({ color: 0x050508 });
  const newNucleus = new THREE.InstancedMesh(geometry, nucleusMaterial, n);
  newNucleus.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(newNucleus);
  mount.nucleusMesh = newNucleus;

  const haloMaterial = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending,
  });
  const newHalo = new THREE.InstancedMesh(geometry, haloMaterial, n);
  newHalo.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pivot.add(newHalo);
  mount.haloMesh = newHalo;
}
