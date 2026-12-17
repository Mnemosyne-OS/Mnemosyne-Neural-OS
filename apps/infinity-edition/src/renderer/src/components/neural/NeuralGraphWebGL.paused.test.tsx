// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraphWebGL `paused` — the 3D map seen from across the board (doc 59
 * §6.14): no loop at all while paused, the scene kept, the loop back on return.
 *
 * Same stand-ins as the tick golden: jsdom has no WebGL, so the scene three
 * would build is a mount of three's own math objects around a renderer that
 * only records, and frames run by hand.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import * as THREE from 'three';
import type { GraphNode, GraphLink } from './neuralTypes';

const renders: number[] = [];
let mounts = 0;

const mount = () => {
  mounts++;
  const camera = new THREE.PerspectiveCamera(60, 1.5, 1, 10_000);
  camera.position.set(0, 0, 500);
  return {
    scene: { traverse: () => {} },
    camera,
    renderer: {
      domElement: document.createElement('canvas'),
      render: () => { renders.push(1); },
      getSize: (v: THREE.Vector2) => v.set(0, 0),
      setSize: () => {},
    },
    controls: { target: new THREE.Vector3(), update: () => {}, minDistance: 100, maxDistance: 1500 },
    pivot: new THREE.Group(),
    instancedMesh: {},
    nucleusMesh: { userData: {} },
    haloMesh: { userData: {} },
    lines: {},
    cometsGroup: { userData: {} },
    sparksGroup: { userData: {} },
    raycaster: { setFromCamera: () => {}, intersectObject: () => [] },
    mouse: new THREE.Vector2(),
  };
};

vi.mock('./neuralGraphWebGLUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./neuralGraphWebGLUtils')>()),
  initializeThreeScene: (_c: HTMLElement, _d: boolean, _i: boolean, onMount: (m: unknown) => void) => {
    onMount(mount());
    return { ambientLight: { color: { set: () => {} }, intensity: 1 }, cleanup: () => {} };
  },
}));
vi.mock('./neuralGraphWebGLDraw', () => ({
  drawWebGLNodes: () => {}, drawWebGLSynapses: () => {}, drawWebGLComets: () => {},
  updateWebGLSparks: () => {}, spawnWebGLSparks: () => {},
}));
vi.mock('./neuralPhysics', () => ({ computePhysicsStep: () => {} }));
vi.mock('./webglSyncState', () => ({
  syncWebGLState: (p: {
    initialNodes: GraphNode[]; initialLinks: GraphLink[];
    nodesRef: { current: GraphNode[] }; linksRef: { current: GraphLink[] }; nodeMapRef: { current: Map<number, GraphNode> };
    alphaRef: { current: number }; frameCountRef: { current: number }; topologyFrozenRef: { current: boolean };
  }) => {
    // Its "largest component": every memory but #2, so what it reports is
    // visibly the pass's own population and not the one it was handed.
    p.nodesRef.current = p.initialNodes.filter((n) => n.id !== 2);
    p.linksRef.current = p.initialLinks;
    p.nodeMapRef.current = new Map(p.nodesRef.current.map((n) => [n.id, n]));
    p.alphaRef.current = 1;
    p.frameCountRef.current = 0;
    p.topologyFrozenRef.current = false;
  },
}));

import NeuralGraphWebGL from './NeuralGraphWebGL';

function node(id: number): GraphNode {
  return { id, label: `n${id}`, spineType: 'insight', vectorDim: 'local', vaultId: 'a', vaultName: 'V', degree: 1, x: id, y: -id, z: 0, vx: 0, vy: 0, vz: 0 } as GraphNode;
}
const NODES = [node(1), node(2)];
const LINKS: GraphLink[] = [{ source: 1, target: 2, weight: 0.5, flowOffset: 0.1, interVault: false }];

const BASE = {
  nodes: NODES, links: LINKS,
  isDark: true, threshold: 0.7, groupByType: false, groupByVault: false, interVaultOnly: false,
  hiddenSpines: new Set<string>(), hiddenVaults: new Set<string>(), vaultColors: {}, legendLens: 'spine' as const,
  vaultWeights: {}, autoOrbit: false, autoOrbitSpeed: 1, infiniteDepth: false, isFocused: true, cometSpeed: 1,
  pulseRate: 1, topology: 'cylindrical', primeSeed: 3, primeFamily: 'twin', disablePrimes: false,
};

let queue = new Map<number, FrameRequestCallback>();
let nextId = 1;
let now = 1_000;
/** One frame for everything asked so far. */
function tick() {
  now += 16;
  const due = queue;
  queue = new Map();
  act(() => { due.forEach((cb) => cb(now)); });
}

describe('NeuralGraphWebGL — paused while the board is far', () => {
  beforeEach(() => {
    renders.length = 0;
    mounts = 0;
    queue = new Map();
    nextId = 1;
    now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextId++; queue.set(id, cb); return id; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('asks for no frame and renders nothing while paused, the scene built all the same', () => {
    render(<NeuralGraphWebGL {...BASE} paused />);
    expect(mounts).toBe(1);
    expect(queue.size).toBe(0);
    tick();
    tick();
    expect(renders).toHaveLength(0);
  });

  it('starts the loop on return, on the same scene', () => {
    const { rerender } = render(<NeuralGraphWebGL {...BASE} paused />);
    rerender(<NeuralGraphWebGL {...BASE} paused={false} />);
    expect(queue.size).toBe(1);
    tick();
    tick();
    expect(renders.length).toBeGreaterThan(0);
    expect(mounts).toBe(1);
  });

  it('says what it draws after each filter pass, paused or not: the pass\'s own nodes, the same objects', () => {
    const onShown = vi.fn();
    const { rerender } = render(<NeuralGraphWebGL {...BASE} paused onShown={onShown} />);
    expect(onShown).toHaveBeenCalled();
    const first = onShown.mock.calls.at(-1)![0] as GraphNode[];
    expect(first).toEqual([NODES[0]]);
    expect(first[0]).toBe(NODES[0]);
    const before = onShown.mock.calls.length;
    rerender(<NeuralGraphWebGL {...BASE} paused onShown={onShown} hiddenSpines={new Set(['DECISION'])} />);
    expect(onShown.mock.calls.length).toBeGreaterThan(before);
  });

  it('stops a running loop the moment it is paused: the frame it had asked for is taken back', () => {
    const { rerender } = render(<NeuralGraphWebGL {...BASE} />);
    tick();
    const before = renders.length;
    expect(before).toBeGreaterThan(0);
    expect(queue.size).toBe(1);
    rerender(<NeuralGraphWebGL {...BASE} paused />);
    expect(queue.size).toBe(0);
    tick();
    expect(renders).toHaveLength(before);
    expect(mounts).toBe(1);
  });
});
