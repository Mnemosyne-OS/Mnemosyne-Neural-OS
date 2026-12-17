// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * syncWebGLState, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario builds its graph by hand, a fake mount (old meshes whose
 * removal and disposal are journaled, a pivot, controls and a camera that
 * journal every call) and refs, then calls the function once. The surface
 * maths and the physics step are replaced by journaling stand-ins, so the
 * order of every call is part of the reference: the surface placements, the
 * pre-warm frames, the disposal of each old mesh, the camera move and the
 * three new meshes added to the pivot.
 *
 * What is recorded: the journal, every input node after the call (x, y, z and
 * velocities: the function mutates them), the refs it writes and the meshes
 * left on the mount. Big populations are recorded as sums.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import * as THREE from 'three';
import type { GraphNode, GraphLink } from './neuralTypes';
import type { MountContext } from './neuralGraphWebGLUtils';
import { checkGolden, playTwice, plain } from '../../testing/goldenKit';

const shared = vi.hoisted(() => ({ journal: [] as unknown[][] }));

vi.mock('./neuralMath', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./neuralMath')>();
  return {
    ...actual,
    calculateTopologyPosition: (o: { i: number; total: number; spiralAngle: number; radius: number; topology: string }) => {
      shared.journal.push(['surface', o.i, o.total, Math.round(o.spiralAngle * 1e6) / 1e6, Math.round(o.radius * 1e6) / 1e6, o.topology]);
      return { x: o.i * 10 + o.radius * 0.01, y: -o.i * 3, z: o.i };
    },
  };
});

vi.mock('./neuralPhysics', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./neuralPhysics')>();
  return {
    ...actual,
    computePhysicsStep: (o: {
      nodes: GraphNode[]; links: GraphLink[]; nodeMap: Map<number, GraphNode>;
      groupByType: boolean; groupByVault: boolean; width: number; height: number; alpha: number; frame: number;
    }) => {
      shared.journal.push(['physics', o.nodes.length, o.links.length, o.nodeMap.size, o.groupByType, o.groupByVault, o.width, o.height, o.alpha, o.frame]);
      // A deterministic nudge, so a step run out of order moves the camera.
      for (const n of o.nodes) { n.x += 1 + o.frame * 0.5; n.y -= 0.25; }
    },
  };
});

import { syncWebGLState, type SyncWebGLStateParams } from './webglSyncState';

const J = (...e: unknown[]): void => { shared.journal.push(e); };

function node(id: number, vaultId: string, spineType = 'concept', extra: Partial<GraphNode> = {}): GraphNode {
  return {
    id, label: `memory ${id}`, spineType, vectorDim: 'local',
    vaultId, vaultName: `Vault ${vaultId}`, degree: 0,
    x: id * 7, y: id * -5, z: id * 2, vx: 3, vy: 3, vz: 3,
    initX: id * 11, initY: id * -13, initZ: id * 0.5,
    ...extra,
  } as GraphNode;
}
const link = (source: number, target: number, weight = 0.9, interVault = false): GraphLink =>
  ({ source, target, weight, flowOffset: 0, interVault });

type Material = { dispose: () => void };
function oldMesh(name: string, opts: { parent?: boolean; materials?: number } = {}): unknown {
  const mat = (k: number): Material => ({ dispose: () => J(`${name}.material${k}.dispose`) });
  return {
    parent: opts.parent === false ? null : { remove: (m: { __name?: string }) => J(`${name}.parent.remove`, m.__name) },
    __name: name,
    geometry: { dispose: () => J(`${name}.geometry.dispose`) },
    material: opts.materials ? Array.from({ length: opts.materials }, (_, k) => mat(k)) : mat(0),
  };
}

/** A new mesh, described by what the function chose for it. */
function describeMesh(m: unknown): unknown {
  if (!(m instanceof THREE.InstancedMesh)) return (m as { __name?: string } | null)?.__name ?? null;
  const mat = m.material as THREE.Material & { color?: THREE.Color; shininess?: number; specular?: THREE.Color };
  const geo = m.geometry as THREE.SphereGeometry;
  return {
    count: m.count,
    segments: [geo.parameters.widthSegments, geo.parameters.heightSegments, geo.parameters.radius],
    material: mat.type,
    color: mat.color?.getHex() ?? null,
    specular: mat.specular?.getHex() ?? null,
    shininess: mat.shininess ?? null,
    transparent: mat.transparent,
    opacity: mat.opacity,
    blending: mat.blending,
    usage: m.instanceMatrix.usage,
  };
}

interface Mount { ctx: MountContext; pivotAdds: THREE.InstancedMesh[] }
function mount(opts: { meshes?: 'single' | 'array' | 'none' | 'noHalo' } = {}): Mount {
  const kind = opts.meshes ?? 'single';
  const pivotAdds: THREE.InstancedMesh[] = [];
  const ctx = {
    pivot: { add: (m: THREE.InstancedMesh) => { pivotAdds.push(m); J('pivot.add', describeMesh(m)); } },
    instancedMesh: kind === 'none' ? null : oldMesh('instanced', { materials: kind === 'array' ? 2 : 0 }),
    haloMesh: kind === 'none' || kind === 'noHalo' ? null : oldMesh('halo', { materials: kind === 'array' ? 3 : 0, parent: kind !== 'array' }),
    nucleusMesh: kind === 'none' ? null : oldMesh('nucleus', { parent: kind !== 'single' }),
    controls: {
      target: { set: (...a: number[]) => J('controls.target.set', ...a) },
      update: () => J('controls.update'),
    },
    camera: { position: { z: 640, set: (...a: number[]) => J('camera.position.set', ...a) } },
  } as unknown as MountContext;
  return { ctx, pivotAdds };
}

interface Scenario {
  name: string;
  nodes: () => GraphNode[];
  links: () => GraphLink[];
  threshold?: number;
  interVaultOnly?: boolean;
  hiddenSpines?: string[];
  hiddenVaults?: string[];
  vaultWeights?: Record<string, number>;
  groupByType?: boolean;
  topology?: string;
  mount?: Parameters<typeof mount>[0] | null;
  container?: { clientWidth: number; clientHeight: number } | null;
  /** Record sums instead of every node (big populations). */
  summary?: boolean;
}

const BASE_NODES = (): GraphNode[] => [
  node(1, 'a'), node(2, 'a', 'decision'), node(3, 'a'), node(4, 'b', 'emotion'), node(5, 'b'),
  node(6, 'c', 'decision'), node(7, 'c'), node(8, 'a', 'concept', { initX: undefined, initY: undefined, initZ: undefined }),
  node(9, 'd'), node(10, 'd'), node(11, 'a'),
];
/** Main component 1-2-3-4-5-8, a satellite 9-10, a weak link 6-7, 11 alone. */
const BASE_LINKS = (): GraphLink[] => [
  link(1, 2), link(2, 3, 0.8), link(3, 4, 0.95, true), link(4, 5), link(5, 8, 0.7, true), link(1, 8),
  link(9, 10, 0.85), link(6, 7, 0.2), link(2, 6, 0.6, true),
];

function chain(n: number): { nodes: () => GraphNode[]; links: () => GraphLink[] } {
  return {
    nodes: () => Array.from({ length: n }, (_, i) => node(i + 1, i % 3 === 0 ? 'a' : 'b', i % 2 ? 'concept' : 'decision')),
    links: () => Array.from({ length: n - 1 }, (_, i) => link(i + 1, i + 2, 0.9, i % 4 === 0)),
  };
}

const SCENARIOS: Scenario[] = [
  { name: 'nothing hidden, no mount, no container: largest component, pre-warm', nodes: BASE_NODES, links: BASE_LINKS, threshold: 0.5, mount: null, container: null },
  {
    name: 'nothing hidden, inter-vault only, mount with single materials',
    nodes: BASE_NODES, links: BASE_LINKS, threshold: 0.5, interVaultOnly: true, groupByType: true,
    container: { clientWidth: 1200, clientHeight: 800 },
  },
  {
    name: 'a hidden spine: cascade, topology mode, array materials',
    nodes: BASE_NODES, links: BASE_LINKS, threshold: 0.5, hiddenSpines: ['DECISION'], topology: 'helix', mount: { meshes: 'array' },
  },
  {
    name: 'a hidden vault and a muted vault, no halo on the mount',
    nodes: BASE_NODES, links: BASE_LINKS, threshold: 0.5, hiddenVaults: ['c'], vaultWeights: { 'Vault d': 0, 'Vault a': 40 },
    topology: 'enneper', mount: { meshes: 'noHalo' }, container: { clientWidth: 0, clientHeight: 0 },
  },
  {
    name: 'hidden spine that cuts every link: no cascade set',
    nodes: () => [node(1, 'a', 'decision'), node(2, 'a'), node(3, 'b', 'decision'), node(4, 'b')],
    links: () => [link(1, 2), link(3, 4), link(1, 3)],
    hiddenSpines: ['DECISION'], topology: 'spherical', mount: { meshes: 'none' },
  },
  {
    name: 'a muted vault with nothing hidden',
    nodes: BASE_NODES, links: BASE_LINKS, threshold: 0.5, vaultWeights: { 'Vault b': 0 }, mount: { meshes: 'none' },
  },
  { name: 'no link passes the threshold: every node active', nodes: BASE_NODES, links: BASE_LINKS, threshold: 2, mount: { meshes: 'single' } },
  { name: 'hidden spine and no active links', nodes: BASE_NODES, links: BASE_LINKS, threshold: 2, hiddenSpines: ['EMOTION'], topology: 'mobius' },
  { name: 'no nodes at all', nodes: () => [], links: () => [], mount: { meshes: 'single' } },
  { name: 'no nodes at all, a hidden spine', nodes: () => [], links: () => [], hiddenSpines: ['X'], topology: 'helix' },
  { name: '200 nodes: a shorter pre-warm', ...chain(200), summary: true, mount: { meshes: 'none' } },
  { name: '1 600 nodes: no pre-warm frame, medium spheres', ...chain(1600), summary: true, mount: { meshes: 'none' } },
  { name: '2 001 nodes: physics skipped', ...chain(2001), summary: true, mount: null },
  { name: '5 001 nodes: coarse spheres', ...chain(5001), summary: true, mount: { meshes: 'none' } },
  { name: '5 001 nodes, a hidden spine', ...chain(5001), summary: true, hiddenSpines: ['CONCEPT'], topology: 'toroidal', mount: { meshes: 'none' } },
];

function nodeState(n: GraphNode): unknown[] {
  return [n.id, n.x, n.y, n.z, n.vx, n.vy, n.vz];
}
function sums(nodes: GraphNode[]): unknown {
  let x = 0, y = 0, z = 0, v = 0;
  for (const n of nodes) { x += n.x; y += n.y; z += n.z; v += Math.abs(n.vx) + Math.abs(n.vy) + Math.abs(n.vz); }
  return { count: nodes.length, x, y, z, v };
}

function play(s: Scenario): unknown {
  shared.journal.length = 0;
  const nodes = s.nodes();
  const m = s.mount === null ? null : mount(s.mount ?? {});
  const anyHidden = (s.hiddenSpines?.length ?? 0) + (s.hiddenVaults?.length ?? 0) > 0;
  const refs = {
    mountRef: { current: m?.ctx ?? null },
    containerRef: { current: (s.container === undefined ? { clientWidth: 1000, clientHeight: 600 } : s.container) as HTMLDivElement | null },
    nodesRef: { current: [] as GraphNode[] },
    linksRef: { current: [] as GraphLink[] },
    nodeMapRef: { current: new Map<number, GraphNode>() },
    alphaRef: { current: 0.42 },
    // The opposite of what the call should leave, so a write that went missing shows.
    topologyFrozenRef: { current: !anyHidden },
    matricesUpdatedRef: { current: true },
    frameCountRef: { current: 99 },
  };
  const params: SyncWebGLStateParams = {
    initialNodes: nodes,
    initialLinks: s.links(),
    threshold: s.threshold ?? 0,
    interVaultOnly: s.interVaultOnly ?? false,
    hiddenSpines: new Set(s.hiddenSpines ?? []),
    hiddenVaults: new Set(s.hiddenVaults ?? []),
    vaultWeights: s.vaultWeights ?? {},
    groupByType: s.groupByType ?? false,
    topology: s.topology ?? 'enneper',
    ...refs,
  };
  syncWebGLState(params);
  const journal = s.summary ? shared.journal.filter((e) => e[0] !== 'surface') : [...shared.journal];
  const surfaceCalls = shared.journal.filter((e) => e[0] === 'surface').length;
  return plain({
    journal,
    surfaceCalls,
    nodes: s.summary ? sums(nodes) : nodes.map(nodeState),
    nodesRef: s.summary ? sums(refs.nodesRef.current) : refs.nodesRef.current.map((n) => n.id),
    nodesRefIsInput: refs.nodesRef.current === nodes,
    links: s.summary ? refs.linksRef.current.length : refs.linksRef.current.map((l) => `${l.source}-${l.target}`),
    nodeMap: s.summary ? refs.nodeMapRef.current.size : [...refs.nodeMapRef.current.keys()],
    alpha: refs.alphaRef.current,
    frozen: refs.topologyFrozenRef.current,
    matricesUpdated: refs.matricesUpdatedRef.current,
    frameCount: refs.frameCountRef.current,
    mount: m ? {
      instanced: describeMesh(m.ctx.instancedMesh),
      nucleus: describeMesh(m.ctx.nucleusMesh),
      halo: describeMesh(m.ctx.haloMesh),
      sharedGeometry: m.pivotAdds.length === 3 && m.pivotAdds.every((x) => x.geometry === m.pivotAdds[0]?.geometry),
      mountedAreAdded: m.ctx.instancedMesh === m.pivotAdds[0] && m.ctx.nucleusMesh === m.pivotAdds[1] && m.ctx.haloMesh === m.pivotAdds[2],
    } : null,
  });
}

const GOLDEN = join(__dirname, 'webglSyncState.syncWebGLState.golden.json');

describe('syncWebGLState, pinned (golden)', () => {
  it('every scripted sync filters, places and remounts exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
