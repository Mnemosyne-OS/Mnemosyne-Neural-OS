// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraphWebGL's `tick`, pinned before it is split (CONVENTIONS §4.3).
 *
 * jsdom has no WebGL, so the scene three would build is replaced by a mount
 * made of three's own math objects (a real pivot group and camera, a target
 * vector) around a renderer, controls and raycaster that only record. The
 * painters, the physics step and the filter pass are recorders too. Frames run
 * by hand (requestAnimationFrame queued, the clock stepped). Recorded per tick:
 * what the tick called and with what, the pivot's rotation, the cooling, the
 * comets' offsets, the orbit target, the cursor, and whether another tick was asked.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { render, act, cleanup } from '@testing-library/react';
import * as THREE from 'three';
import { checkGolden, playTwice } from '../../testing/goldenKit';
import type { GraphNode, GraphLink } from './neuralTypes';

const journal: unknown[][] = [];
/** What the filter pass hands the loop: set per scenario. */
const sync = { alpha: 1, frame: 0, frozenTopology: false };
let hitIndex: number | null = null;
/** The mount the component was handed last. */
let last: ReturnType<typeof mount> | null = null;

const mount = () => {
  const pivot = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(60, 1.5, 1, 10_000);
  camera.position.set(0, 0, 500);
  camera.updateMatrixWorld();
  pivot.updateMatrixWorld = ((force?: boolean) => { journal.push(['pivot.updateMatrixWorld']); THREE.Group.prototype.updateMatrixWorld.call(pivot, force); }) as THREE.Group['updateMatrixWorld'];
  const m = {
    scene: { traverse: () => {} },
    camera,
    renderer: {
      domElement: document.createElement('canvas'),
      render: () => { journal.push(['render']); },
      getSize: (v: THREE.Vector2) => v.set(0, 0),
      setSize: () => {},
    },
    controls: { target: new THREE.Vector3(), update: () => { journal.push(['controls.update']); }, minDistance: 100, maxDistance: 1500 },
    pivot,
    instancedMesh: {},
    nucleusMesh: { userData: {} },
    haloMesh: { userData: {} },
    lines: {},
    cometsGroup: { userData: {} },
    sparksGroup: { userData: {} },
    raycaster: {
      setFromCamera: () => { journal.push(['raycaster.setFromCamera']); },
      intersectObject: () => (hitIndex === null ? [] : [{ instanceId: hitIndex }]),
    },
    mouse: new THREE.Vector2(),
  };
  last = m;
  return m;
};

vi.mock('./neuralGraphWebGLUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./neuralGraphWebGLUtils')>()),
  initializeThreeScene: (_c: HTMLElement, _d: boolean, _i: boolean, onMount: (m: unknown) => void) => {
    onMount(mount());
    return { ambientLight: { color: { set: () => {} }, intensity: 1 }, cleanup: () => {} };
  },
}));

vi.mock('./neuralGraphWebGLDraw', () => ({
  drawWebGLNodes: (_m: unknown, nodes: GraphNode[], update: boolean, frame: number, physics: boolean, pulse: number, colorOf: (n: GraphNode) => string) => {
    journal.push(['nodes', nodes.length, update, frame, physics, pulse, nodes[0] ? colorOf(nodes[0]) : null]);
  },
  drawWebGLSynapses: (_m: unknown, links: GraphLink[], _map: unknown, update: boolean) => { journal.push(['synapses', links.length, update]); },
  drawWebGLComets: (_m: unknown, links: GraphLink[], _map: unknown, dark: boolean) => { journal.push(['comets', links.length, dark]); },
  updateWebGLSparks: () => { journal.push(['sparks']); },
  spawnWebGLSparks: () => {},
}));

vi.mock('./neuralPhysics', () => ({
  computePhysicsStep: (p: { nodes: GraphNode[]; groupByType: boolean; groupByVault: boolean; width: number; height: number; alpha: number; frame: number }) => {
    journal.push(['physics', p.groupByType, p.groupByVault, p.width, p.height, p.alpha, p.frame]);
    for (const n of p.nodes) { n.x += 0.5 * p.alpha; n.y -= 0.25 * p.alpha; }
  },
}));

vi.mock('./webglSyncState', () => ({
  syncWebGLState: (p: {
    initialNodes: GraphNode[]; initialLinks: GraphLink[];
    nodesRef: { current: GraphNode[] }; linksRef: { current: GraphLink[] }; nodeMapRef: { current: Map<number, GraphNode> };
    alphaRef: { current: number }; frameCountRef: { current: number }; topologyFrozenRef: { current: boolean };
  }) => {
    p.nodesRef.current = p.initialNodes;
    p.linksRef.current = p.initialLinks;
    p.nodeMapRef.current = new Map(p.initialNodes.map((n) => [n.id, n]));
    p.alphaRef.current = sync.alpha;
    p.frameCountRef.current = sync.frame;
    p.topologyFrozenRef.current = sync.frozenTopology;
  },
}));

import NeuralGraphWebGL from './NeuralGraphWebGL';

function node(id: number, x: number, y: number, z: number): GraphNode {
  return { id, label: `n${id}`, spineType: id % 2 ? 'insight' : 'decision', vectorDim: 'local', vaultId: id % 2 ? 'a' : 'b', vaultName: 'V', degree: 1, x, y, z, vx: 0, vy: 0, vz: 0 } as unknown as GraphNode;
}
function graph() {
  const nodes = [node(1, 0.3, 0.2, 0.1), node(2, -0.2, 0.4, 0), node(3, 0.5, -0.1, 0.2)];
  const links: GraphLink[] = [
    { source: 1, target: 2, weight: 0.5, flowOffset: 0.1, interVault: true },
    { source: 2, target: 3, weight: 0.9, flowOffset: 0.7, interVault: false },
  ];
  return { nodes, links };
}

type Props = Partial<Parameters<typeof NeuralGraphWebGL>[0]>;
interface Scenario {
  name: string; props: Props; ticks: number; step: number;
  alpha?: number; frame?: number; frozenTopology?: boolean; hit?: number;
  /** Something the tick will meet: dispatched after this many ticks. */
  event?: { after: number; type: string; detail?: unknown };
}

const SCENARIOS: Scenario[] = [
  { name: 'focused, tumbling, physics running', props: { isFocused: true, autoOrbit: true, autoOrbitSpeed: 2 }, ticks: 6, step: 16 },
  { name: 'not focused: one tick in 200 ms', props: { isFocused: false, autoOrbit: true }, ticks: 12, step: 50 },
  { name: 'settled past the forming frames, grouped: cooling slowly', props: { isFocused: true, groupByVault: true, legendLens: 'vault', vaultColors: { a: '#123456' } }, ticks: 5, step: 16, alpha: 0.0015, frame: 498 },
  { name: 'cooled, no pulse: matrices updated once, then left', props: { isFocused: true, pulseRate: 0, frozen: true, autoOrbit: true }, ticks: 4, step: 16, alpha: 0.0005 },
  { name: 'topology frozen, a node under the pointer', props: { isFocused: true, groupByType: true, isDark: false }, ticks: 3, step: 16, frozenTopology: true, hit: 1 },
  { name: 'recentred: the target eases there, then stops', props: { isFocused: true, cometSpeed: 2 }, ticks: 24, step: 16, alpha: 0.0005, event: { after: 2, type: 'mnemo:neural-recenter' } },
  { name: 'a node searched: flown to', props: { isFocused: true }, ticks: 8, step: 16, event: { after: 1, type: 'mnemo:neural-focus-node', detail: { nodeId: 3 } } },
];

const BASE = {
  isDark: true, threshold: 0.7, groupByType: false, groupByVault: false, interVaultOnly: false,
  hiddenSpines: new Set<string>(), hiddenVaults: new Set<string>(), vaultColors: {}, legendLens: 'spine' as const,
  vaultWeights: {}, autoOrbit: false, autoOrbitSpeed: 1, infiniteDepth: false, isFocused: true, cometSpeed: 1,
  pulseRate: 1, topology: 'cylindrical', primeSeed: 3, primeFamily: 'twin', disablePrimes: false,
};

async function play(s: Scenario) {
  journal.length = 0;
  sync.alpha = s.alpha ?? 1;
  sync.frame = s.frame ?? 0;
  sync.frozenTopology = s.frozenTopology ?? false;
  hitIndex = s.hit ?? null;
  let queue = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  let now = 1_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextId++; queue.set(id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  const { nodes, links } = graph();
  last = null;
  const { container } = render(<NeuralGraphWebGL {...BASE} {...s.props} nodes={nodes} links={links} />);
  const host = container.firstChild as HTMLDivElement;
  const ticks: unknown[] = [];
  for (let i = 0; i < s.ticks; i++) {
    if (s.event && s.event.after === i) {
      const ev = s.event;
      act(() => { window.dispatchEvent(new CustomEvent(ev.type, { detail: ev.detail })); });
    }
    now += s.step;
    journal.length = 0;
    const due = queue;
    queue = new Map();
    act(() => { due.forEach((cb) => cb(now)); });
    const m = last as ReturnType<typeof mount> | null;
    ticks.push({
      calls: journal.map((c) => JSON.stringify(c)),
      rotation: m ? [m.pivot.rotation.x, m.pivot.rotation.y, m.pivot.rotation.z] : null,
      target: m ? m.controls.target.toArray() : null,
      flows: links.map((l) => l.flowOffset),
      xs: nodes.map((n) => [n.x, n.y]),
      cursor: host.style.cursor,
      asked: queue.size,
    });
  }
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  return ticks;
}

describe('NeuralGraphWebGL tick — golden before the split', () => {
  it('ticks every scenario as the reference', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(join(__dirname, 'NeuralGraphWebGL.tick.golden.json'), record);
  });
});
