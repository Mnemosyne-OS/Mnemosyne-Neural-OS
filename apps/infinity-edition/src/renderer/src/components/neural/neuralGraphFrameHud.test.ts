// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralGraphFrame — the HUD readout, exercised through a real frame.
 *
 * `drawSynapses.test.ts` proves the painter returns an honest count. This file
 * proves the FRAME asks it for one, because that is where the defect lived: the
 * painter was fine, the caller handed it the wrong array and then printed that
 * array's length. Every piece was individually defensible; only the wiring was
 * wrong, which is exactly the shape a green suite does not catch.
 *
 * One frame is driven end to end over a stub 2D context — no canvas backend is
 * needed, the frame only calls drawing methods and reads `measureText().width`.
 */
import { describe, it, expect, vi } from 'vitest';
import { drawNeuralFrame, type NeuralFrameEnv } from './neuralGraphFrame';
import { createVisibleSetCache } from './neuralVisibleSet';
import { GLFrameBuilder, BUNDLE_SEGMENTS, CURVE_SEGMENTS, type GLFrameBuffers } from './glFrameBuffers';
import { GROUPING_MAX_NODES } from './graphView';
import { vaultLabelSpots, placeLabels, MIN_VAULT_LABEL_NODES } from './neuralGraphFrame';
import { createPilot, MinimapPainter, toView, chaseProjector, altitudeOf } from './starPilot';
import { createArcade } from './arcadeGame';
import type { GraphNode, GraphLink } from './neuralTypes';
import type { ThemePalette } from './canvasGraphTypes';

import { createCombat } from './arcadeCombat';
import type { ArcadeState } from './arcadeGame';
/** The rules these tests were written for: the easy level (the game before levels), coin in. */
function oldRules(a: ArcadeState): void {
  a.level = 'easy';
  a.combat = createCombat(a.combat.seed, 'easy');
  a.phase = 'ready';
}


function stubCtx(): CanvasRenderingContext2D {
  const noop = (): void => {};
  return {
    arc: noop, beginPath: noop, closePath: noop, fill: noop, fillRect: noop,
    fillText: noop, lineTo: noop, moveTo: noop, quadraticCurveTo: noop,
    restore: noop, roundRect: noop, save: noop, setLineDash: noop, stroke: noop,
    measureText: () => ({ width: 10 }),
    fillStyle: '', strokeStyle: '', font: '', lineWidth: 0, textAlign: 'left',
  } as unknown as CanvasRenderingContext2D;
}

/** Every colour is the same string — the frame only ever passes them through. */
const PALETTE = new Proxy({}, { get: () => '#888888' }) as ThemePalette;

function node(id: number, vaultId: string, spineType = 'NOTE'): GraphNode {
  return {
    id, label: `n${id}`, spineType, vectorDim: 'local',
    vaultId, vaultName: vaultId, degree: 2,
    x: id * 25, y: id * 5, z: 0, vx: 0, vy: 0, vz: 0,
  };
}

function link(source: number, target: number): GraphLink {
  return { source, target, weight: 0.9, flowOffset: 0.2, interVault: false };
}

function ref<T>(current: T): { current: T } { return { current }; }

/**
 * A frame environment over the given graph. `hidden` is the hidden-spine set,
 * the legend toggle a person actually clicks.
 */
function env(nodes: GraphNode[], links: GraphLink[], hidden: Set<string> = new Set()) {
  const hud = { textContent: '' } as HTMLSpanElement;
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const e: NeuralFrameEnv = {
    ctx: stubCtx(),
    canvas: { width: 800, height: 600 } as HTMLCanvasElement,
    nodesRef: ref(nodes),
    linksRef: ref(links),
    nodeMapRef: ref(nodeMap),
    hiddenSpinesRef: ref(hidden),
    hiddenVaultsRef: ref(new Set<string>()),
    vaultWeightsRef: ref({} as Record<string, number>),
    groupByTypeRef: ref(false),
    groupByVaultRef: ref(false),
    // Physics off: this frame is about what gets COUNTED, and a settling layout
    // would move nodes between the assertion and the next run for no reason.
    alphaRef: ref(0),
    frameCountRef: ref(0),
    autoFitDoneRef: ref(true),
    transformRef: ref({ x: 400, y: 300, scale: 1 }),
    rotXRef: ref(0),
    rotYRef: ref(0),
    autoOrbitRef: ref(false),
    cometSpeedRef: ref(1),
    primeTumbleRef: ref({ x: 0, y: 0 }),
    sweepAngleRef: ref(0),
    pingMapRef: ref(new Map()),
    projMapRef: ref(new Map()),
    sparksRef: ref([]),
    hoveredRef: ref(null),
    highlightedLinkRef: ref(null),
    targetCenterRef: ref(null),
    nodeRadiusFnRef: ref(() => 5),
    isDarkRef: ref(true),
    TCRef: ref(PALETTE),
    hudCountRef: ref(hud),
    selectedNodeId: null,
    getAbbr: (s: string) => s.slice(0, 3),
    visibleSetCache: createVisibleSetCache(),
  };
  return { e, hud };
}

/** "247N · 1893E" -> [247, 1893] */
function readHud(hud: HTMLSpanElement): [number, number] {
  const m = /^(\d+)N · (\d+)E$/.exec(hud.textContent ?? '');
  if (!m) throw new Error(`HUD did not read as a pair of counts: "${hud.textContent}"`);
  return [Number(m[1]), Number(m[2])];
}

describe('neuralGraphFrame — the HUD counts one population', () => {
  it('reports every node and every edge when nothing is filtered', () => {
    const nodes = [node(1, 'A'), node(2, 'A'), node(3, 'A')];
    const { e, hud } = env(nodes, [link(1, 2), link(2, 3)]);

    drawNeuralFrame(e);

    expect(readHud(hud)).toEqual([3, 2]);
  });

  it('drops BOTH counts when a spine is hidden, not just the node count', () => {
    // The regression: N came from the projected (filtered) set and E from the
    // whole loaded array, so switching a legend entry off moved one number and
    // left the other frozen — the readout claiming edges that are not drawn and
    // whose nodes are not there.
    const nodes = [node(1, 'A', 'NOTE'), node(2, 'A', 'NOTE'), node(3, 'A', 'CODE')];
    const links = [link(1, 2), link(2, 3)];

    const before = env(nodes, links);
    drawNeuralFrame(before.e);
    expect(readHud(before.hud)).toEqual([3, 2]);

    const after = env(nodes, links, new Set(['CODE']));
    drawNeuralFrame(after.e);

    const [n, edges] = readHud(after.hud);
    expect(n).toBeLessThan(3);
    expect(edges).toBeLessThan(2);
  });

  it('never reports more edges than the graph can draw for its nodes', () => {
    // A pair of counts is read as one statement; E larger than what N can carry
    // is the shape the old readout took as soon as anything was filtered.
    const nodes = [node(1, 'A', 'NOTE'), node(2, 'A', 'CODE'), node(3, 'A', 'CODE')];
    const { e, hud } = env(nodes, [link(1, 2), link(2, 3), link(1, 3)], new Set(['CODE']));

    drawNeuralFrame(e);

    const [n, edges] = readHud(hud);
    expect(edges).toBeLessThanOrEqual((n * (n - 1)) / 2);
  });

  it('leaves the comet phase to its own step, at the speed the human set', () => {
    // cometSpeed 0 means stopped. It could not, while the painter advanced the
    // phase on its own at a rate the slider did not reach.
    const only = link(1, 2);
    const { e } = env([node(1, 'A'), node(2, 'A')], [only]);
    e.cometSpeedRef.current = 0;
    const before = only.flowOffset;

    for (let i = 0; i < 30; i++) drawNeuralFrame(e);

    expect(only.flowOffset).toBe(before);
  });

  it('advances the comet phase when the speed is not zero', () => {
    // The other half: a control that cannot move is as broken as one that
    // cannot stop, and only asserting the zero would hide that.
    const only = link(1, 2);
    const { e } = env([node(1, 'A'), node(2, 'A')], [only]);
    const before = only.flowOffset;

    drawNeuralFrame(e);

    expect(only.flowOffset).not.toBe(before);
  });
});

describe('neuralGraphFrame — the figure is the layout', () => {
  it('does not move a node with forces when nothing is grouped, even at full alpha', () => {
    // 2026-09-08: forces ran on every frame for ~20 s after any change and
    // mashed every surface into one blob — that blob was the 2D view. Now the
    // maths place the node and physics stays out unless the human asked for
    // clusters.
    const nodes = [node(1, 'A'), node(2, 'A'), node(3, 'A')];
    const { e } = env(nodes, [link(1, 2), link(2, 3)]);
    e.alphaRef.current = 1;
    const before = nodes.map(n => [n.x, n.y, n.z]);

    for (let i = 0; i < 5; i++) drawNeuralFrame(e);

    expect(nodes.map(n => [n.x, n.y, n.z])).toEqual(before);
  });

  it('lets forces cluster the nodes while grouping by spine', () => {
    // The other half: the one case that asks for clusters still gets them.
    const nodes = [node(1, 'A', 'NOTE'), node(2, 'A', 'CODE'), node(3, 'A', 'NOTE')];
    const { e } = env(nodes, [link(1, 2), link(2, 3)]);
    e.alphaRef.current = 1;
    e.groupByTypeRef.current = true;
    const before = nodes.map(n => [n.x, n.y, n.z]);

    for (let i = 0; i < 5; i++) drawNeuralFrame(e);

    expect(nodes.map(n => [n.x, n.y, n.z])).not.toEqual(before);
  });
});

describe('neuralGraphFrame — the GPU layer', () => {
  /** A layer that records what it was asked to draw. */
  function glTarget() {
    const frames: GLFrameBuffers[] = [];
    const layer = { draw: vi.fn((f: GLFrameBuffers) => { frames.push(f); }), dispose: vi.fn() };
    return { target: { layer, builder: new GLFrameBuilder() }, frames, layer };
  }

  it('hands nodes, synapses and comets to the layer, with the background, and counts E from what it packed', () => {
    const nodes = [node(1, 'A'), node(2, 'A'), node(3, 'A')];
    const { e, hud } = env(nodes, [link(1, 2), link(2, 3)]);
    const gl = glTarget();
    e.glRef = { current: gl.target };
    const arcs = vi.fn();
    (e.ctx as unknown as { arc: () => void }).arc = arcs;
    (e.ctx as unknown as { clearRect: () => void }).clearRect = vi.fn();

    drawNeuralFrame(e);

    expect(gl.layer.draw).toHaveBeenCalledTimes(1);
    const [, w, h, , bg] = gl.layer.draw.mock.calls[0] as unknown as [GLFrameBuffers, number, number, boolean, string];
    expect([w, h, bg]).toEqual([800, 600, '#888888']);
    expect(gl.frames[0]!.nodeCount).toBe(3);
    expect(readHud(hud)).toEqual([3, 2]);
    // No node was drawn twice: the canvas above drew none of them.
    expect(arcs).not.toHaveBeenCalled();
  });

  it('leaves the hovered node to the canvas above, drawn over the GPU layer', () => {
    const nodes = [node(1, 'A'), node(2, 'A')];
    const { e } = env(nodes, [link(1, 2)]);
    const gl = glTarget();
    e.glRef = { current: gl.target };
    e.hoveredRef.current = 2;
    const arcs = vi.fn();
    (e.ctx as unknown as { arc: () => void }).arc = arcs;
    (e.ctx as unknown as { clearRect: () => void }).clearRect = vi.fn();

    drawNeuralFrame(e);

    expect(gl.frames[0]!.nodeCount).toBe(1);
    expect(arcs).toHaveBeenCalled();
  });

  it('clears the canvas to transparent instead of painting the background over the layer', () => {
    const { e } = env([node(1, 'A'), node(2, 'A')], [link(1, 2)]);
    e.glRef = { current: glTarget().target };
    const fillRect = vi.fn();
    const clearRect = vi.fn();
    Object.assign(e.ctx, { fillRect, clearRect });

    drawNeuralFrame(e);

    expect(clearRect).toHaveBeenCalledWith(0, 0, 800, 600);
    expect(fillRect).not.toHaveBeenCalledWith(0, 0, 800, 600);
  });
});

describe('neuralGraphFrame — grouping has a ceiling', () => {
  it('does not run the forces past GROUPING_MAX_NODES, even while grouping is on', () => {
    const nodes = Array.from({ length: GROUPING_MAX_NODES + 1 }, (_, i) => node(i + 1, 'A', i % 2 ? 'NOTE' : 'CODE'));
    const links = [link(1, 2)];
    const { e } = env(nodes, links);
    e.alphaRef.current = 1;
    e.groupByTypeRef.current = true;
    const before = [nodes[0]!.x, nodes[1]!.x];

    drawNeuralFrame(e);

    expect([nodes[0]!.x, nodes[1]!.x]).toEqual(before);
  });
});

describe('neuralGraphFrame — a flat constellation', () => {
  it('neither rotates nor tumbles: the arrangement is drawn as it is', () => {
    const nodes = [node(1, 'A'), node(2, 'A'), node(3, 'A')];
    const { e } = env(nodes, [link(1, 2), link(2, 3)]);
    e.flatRef = { current: true };
    e.rotXRef.current = 0.8;
    e.rotYRef.current = 1.1;
    e.autoOrbitRef.current = true;
    e.primeTumbleRef.current = { x: 0.01, y: 0.02 };

    drawNeuralFrame(e);

    // No tumble applied, and a node sits at ox + x·s, oy + y·s.
    expect([e.rotXRef.current, e.rotYRef.current]).toEqual([0.8, 1.1]);
    const p = e.projMapRef.current.get(2)!;
    expect(p.sx).toBeCloseTo(400 + nodes[1]!.x * 1);
    expect(p.sy).toBeCloseTo(300 + nodes[1]!.y * 1);
  });

  it('draws the relief at the camera, under the nodes, on the background canvas', () => {
    const { e } = env([node(1, 'A'), node(2, 'A')], [link(1, 2)]);
    const drawImage = vi.fn();
    const backCtx = { fillRect: vi.fn(), drawImage, fillStyle: '' } as unknown as CanvasRenderingContext2D;
    e.flatRef = { current: true };
    e.glRef = { current: { layer: { draw: vi.fn(), dispose: vi.fn() }, builder: new GLFrameBuilder() } };
    e.backRef = { current: { canvas: { width: 0, height: 0 } as HTMLCanvasElement, ctx: backCtx } };
    e.reliefRef = { current: { image: {} as CanvasImageSource, x: -10, y: -20, w: 100, h: 50, contours: [], color: '#5aa9ff' } };
    Object.assign(e.ctx, { clearRect: vi.fn() });

    drawNeuralFrame(e);

    // world (-10, -20) at scale 1 from the origin (400, 300)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 390, 280, 100, 50);
    expect(e.backRef.current!.canvas.width).toBe(800);
  });

  it('does not draw the relief over a rotating figure (it would not line up)', () => {
    const { e } = env([node(1, 'A'), node(2, 'A')], [link(1, 2)]);
    const drawImage = vi.fn();
    Object.assign(e.ctx, { drawImage });
    e.flatRef = { current: false };
    e.reliefRef = { current: { image: {} as CanvasImageSource, x: 0, y: 0, w: 1, h: 1, contours: [], color: '#5aa9ff' } };
    drawNeuralFrame(e);
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('drops a vault name that would sit on one already placed, after trying above and below', () => {
    const measure = (t: string) => t.length * 8;
    const spots = [
      { name: 'Agent Memory', x: 100, y: 100 },
      { name: 'Notes', x: 110, y: 100 },       // collides → moved one line up
      { name: 'SIMPSONS', x: 105, y: 100 },    // collides → up is taken → one line down
      { name: 'plugins', x: 100, y: 100 },     // collides everywhere → dropped
      { name: 'Far away', x: 600, y: 400 },    // free
    ];
    const placed = placeLabels(spots, measure, 16);
    expect(placed.map((p) => p.name)).toEqual(['Agent Memory', 'Notes', 'SIMPSONS', 'Far away']);
    expect(placed.map((p) => p.y)).toEqual([100, 84, 116, 400]);
  });

  it('writes what it drew for the relief, only in a constellation', () => {
    const drawn = { current: null as ReadonlyArray<unknown> | null };
    const { e } = env([node(1, 'A'), node(2, 'A')], [link(1, 2)]);
    e.drawnRef = drawn as NeuralFrameEnv['drawnRef'];
    e.flatRef = { current: false };
    drawNeuralFrame(e);
    expect(drawn.current).toBeNull();
    e.flatRef.current = true;
    drawNeuralFrame(e);
    expect(drawn.current?.length).toBe(2);
  });

  it('names each large vault at the centre of its cluster, and not a vault of three dots', () => {
    const big = Array.from({ length: MIN_VAULT_LABEL_NODES }, (_, i) => ({ n: node(i + 1, 'Big'), sx: 100 + i, sy: 50, sz: 0, scale3: 1, r3: 4 }));
    const small = [1, 2, 3].map((i) => ({ n: node(100 + i, 'Tiny'), sx: 500, sy: 500, sz: 0, scale3: 1, r3: 4 }));
    const spots = vaultLabelSpots([...big, ...small]);
    expect(spots).toHaveLength(1);
    expect(spots[0]!.name).toBe('Big');
    expect(spots[0]!.x).toBeCloseTo(100 + (MIN_VAULT_LABEL_NODES - 1) / 2);
  });

  it('dims the synapses of a constellation, not of a figure', () => {
    const alphaOfFirstLine = (flat: boolean): number => {
      const { e } = env([node(1, 'A'), node(2, 'A')], [link(1, 2)]);
      const frames: GLFrameBuffers[] = [];
      e.flatRef = { current: flat };
      e.glRef = { current: { layer: { draw: (f: GLFrameBuffers) => { frames.push(f); }, dispose: vi.fn() }, builder: new GLFrameBuilder() } };
      Object.assign(e.ctx, { clearRect: vi.fn() });
      drawNeuralFrame(e);
      return frames[0]!.lines[5]!;
    };
    expect(alphaOfFirstLine(true)).toBeLessThan(alphaOfFirstLine(false) * 0.5);
  });

  it('bundles the synapses between vaults in a constellation, not in a figure', () => {
    const vertices = (flat: boolean): number => {
      const nodes = [node(1, 'A'), node(2, 'A'), node(3, 'B'), node(4, 'B')];
      const links = [link(1, 2), { ...link(2, 3), interVault: true }, link(3, 4)];
      const { e } = env(nodes, links);
      const frames: GLFrameBuffers[] = [];
      e.flatRef = { current: flat };
      e.glRef = { current: { layer: { draw: (f: GLFrameBuffers) => { frames.push(f); }, dispose: vi.fn() }, builder: new GLFrameBuilder() } };
      Object.assign(e.ctx, { clearRect: vi.fn() });
      drawNeuralFrame(e);
      return frames[0]!.lineVertexCount;
    };
    expect(vertices(true)).toBe(CURVE_SEGMENTS * 4 + BUNDLE_SEGMENTS * 2);
    expect(vertices(false)).toBe(CURVE_SEGMENTS * 6);
  });

  it('never runs the grouping forces over a constellation, even with grouping stored on', () => {
    const nodes = [node(1, 'A', 'NOTE'), node(2, 'A', 'CODE'), node(3, 'A', 'NOTE')];
    const { e } = env(nodes, [link(1, 2), link(2, 3)]);
    e.flatRef = { current: true };
    e.alphaRef.current = 1;
    e.groupByTypeRef.current = true;
    const before = nodes.map(n => [n.x, n.y]);
    for (let i = 0; i < 5; i++) drawNeuralFrame(e);
    expect(nodes.map(n => [n.x, n.y])).toEqual(before);
  });

  it('draws every component of a constellation, and only the largest of a figure', () => {
    const count = (flat: boolean): [number, number] => {
      const nodes = [1, 2, 3, 4, 5].map(i => node(i, 'A'));
      const { e, hud } = env(nodes, [link(1, 2), link(2, 3), link(4, 5)]);
      e.flatRef = { current: flat };
      drawNeuralFrame(e);
      return readHud(hud);
    };
    expect(count(true)).toEqual([5, 3]);
    expect(count(false)).toEqual([3, 2]);
  });
});

describe('the star pilot in a frame', () => {
  /** A constellation of one vault large enough to be named, with the drawing calls recorded. */
  function pilotFrame(active: boolean, chromeHidden = false) {
    const nodes = Array.from({ length: MIN_VAULT_LABEL_NODES }, (_, i) => node(i + 1, 'Big'));
    const { e } = env(nodes, []);
    const texts: string[] = [];
    const calls = { rotate: 0, strokeRect: 0 };
    Object.assign(e.ctx, {
      strokeText: vi.fn(), fillText: (t: string) => { texts.push(t); },
      translate: vi.fn(), rotate: () => { calls.rotate++; }, strokeRect: () => { calls.strokeRect++; },
      drawImage: vi.fn(), rect: vi.fn(), clip: vi.fn(), clearRect: vi.fn(),
    });
    e.flatRef = ref(true);
    e.chromeHiddenRef = ref(chromeHidden);
    e.pilotRef = ref({ state: { ...createPilot(), active }, minimap: new MinimapPainter() });
    drawNeuralFrame(e);
    return { texts, calls };
  }

  it('numbers the islands only while piloting', () => {
    expect(pilotFrame(true).texts).toContain('1 · Big');
    const idle = pilotFrame(false).texts;
    expect(idle).toContain('Big');
    expect(idle).not.toContain('1 · Big');
  });

  it('draws the ship only while piloting', () => {
    expect(pilotFrame(true).calls.rotate).toBe(1);
    expect(pilotFrame(false).calls.rotate).toBe(0);
  });

  it('draws the minimap as chrome: gone in "graph only"', () => {
    expect(pilotFrame(false).calls.strokeRect).toBeGreaterThan(0);
    expect(pilotFrame(false, true).calls.strokeRect).toBe(0);
  });
});

describe('the arcade in a frame', () => {
  function arcadeFrame(setup: (a: ReturnType<typeof createArcade>) => void) {
    const nodes = [node(1, 'A'), node(2, 'A'), node(3, 'A')];
    const { e } = env(nodes, [link(1, 2)]);
    const texts: string[] = [];
    Object.assign(e.ctx, {
      strokeText: vi.fn(), fillText: (t: string) => { texts.push(t); },
      translate: vi.fn(), rotate: vi.fn(), strokeRect: vi.fn(), drawImage: vi.fn(), rect: vi.fn(),
      clip: vi.fn(), clearRect: vi.fn(), transform: vi.fn(),
    });
    const arcade = createArcade();
    oldRules(arcade);
    arcade.on = true;
    setup(arcade);
    e.flatRef = ref(true);
    e.drawnRef = ref(null);
    e.pilotRef = ref({
      state: { ...createPilot(), active: true }, minimap: new MinimapPainter(), arcade,
      arcadeLabels: { score: 'SCORE', best: 'BEST', over: 'OVER', newBest: 'NEW', again: 'AGAIN', ready: 'READY', down: 'DOWN', chain: 'CHAIN', weapon: { base: 'GUN', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' }, pickup: { spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER', bomb: 'BOMB', shield: 'LIFE', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' } },
    });
    drawNeuralFrame(e);
    return { e, texts };
  }

  it('a destroyed star is not drawn and cannot be hovered, but the relief still counts it', () => {
    const { e } = arcadeFrame((a) => { a.destroyed.add(2); });
    expect(e.projMapRef.current.has(2)).toBe(false);
    expect(e.projMapRef.current.has(1)).toBe(true);
    expect(e.hudCountRef.current!.textContent).toMatch(/^2N/);
    expect(e.drawnRef!.current!.map((p) => p.n.id)).toContain(2);
  });

  it('draws nothing destroyed once the arcade is off (the stars come back)', () => {
    const { e } = arcadeFrame((a) => { a.destroyed.add(2); a.on = false; });
    expect(e.projMapRef.current.has(2)).toBe(true);
  });

  it('the isometric view moves every star to its isometric place on screen', () => {
    const { e } = arcadeFrame((a) => { a.camera = 'iso'; });
    const cam = e.transformRef.current;
    const n = e.nodeMapRef.current.get(3)!;
    const v = toView(n.x * cam.scale, n.y * cam.scale, true);
    const p = e.projMapRef.current.get(3)!;
    expect(p.sx).toBeCloseTo(cam.x + v.x, 6);
    expect(p.sy).toBeCloseTo(cam.y + v.y, 6);
  });

  it('prints the score line while the arcade is on', () => {
    const { texts } = arcadeFrame(() => {});
    expect(texts.some((t) => t.startsWith('SCORE 0'))).toBe(true);
    expect(texts).toContain('READY');
  });
});

describe('the chase camera in a frame', () => {
  function chaseFrame() {
    // Stars ahead of the ship (+x) and one behind it.
    const nodes = [node(1, 'A'), node(2, 'A'), node(3, 'A'), node(4, 'A')];
    nodes[0]!.x = 300; nodes[0]!.y = 0;
    nodes[1]!.x = 60; nodes[1]!.y = 0;
    nodes[2]!.x = -300; nodes[2]!.y = 0;
    nodes[3]!.x = 150; nodes[3]!.y = 40;
    const { e } = env(nodes, []);
    const rotations: number[] = [];
    const drawImage = vi.fn();
    Object.assign(e.ctx, {
      strokeText: vi.fn(), translate: vi.fn(), rotate: (a: number) => { rotations.push(a); }, strokeRect: vi.fn(),
      drawImage, rect: vi.fn(), clip: vi.fn(), clearRect: vi.fn(), transform: vi.fn(),
    });
    const arcade = createArcade();
    oldRules(arcade);
    arcade.on = true;
    arcade.camera = 'chase';
    e.flatRef = ref(true);
    e.drawnRef = ref(null);
    e.chromeHiddenRef = ref(true);
    const relief = { image: {} as CanvasImageSource, x: 0, y: 0, w: 1, h: 1, color: '#fff', contours: [] };
    e.reliefRef = ref(relief as never);
    e.pilotRef = ref({
      state: { ...createPilot(), active: true, heading: 0 }, minimap: new MinimapPainter(), arcade,
      arcadeLabels: { score: 'S', best: 'B', over: 'O', newBest: 'N', again: 'A', ready: 'R', down: 'DOWN', chain: 'CHAIN', weapon: { base: 'GUN', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' }, pickup: { spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER', bomb: 'BOMB', shield: 'LIFE', drone: 'DRONE', orb: 'ORB', homing: 'HOMING' } },
    });
    // Faces of the 3D ship: filled with an rgb() of its colour.
    const fills: string[] = [];
    let style = '';
    Object.defineProperty(e.ctx, 'fillStyle', { configurable: true, get: () => style, set: (v: string) => { style = v; } });
    Object.assign(e.ctx, { fill: () => { fills.push(style); } });
    drawNeuralFrame(e);
    return { e, rotations, drawImage, shipFaces: () => fills.filter((f) => f.startsWith('rgb(')).length };
  }

  it('does not draw, nor let the mouse reach, what is behind the camera', () => {
    const { e } = chaseFrame();
    expect(e.projMapRef.current.has(3)).toBe(false);
    expect(e.projMapRef.current.has(1)).toBe(true);
    // Not drawn either: three of the four stars are counted on screen.
    expect(e.hudCountRef.current!.textContent).toMatch(/^3N/);
    // Everything is still what the island keys count.
    expect(e.drawnRef!.current!.map((p) => p.n.id)).toContain(3);
  });

  it('places each star at its own altitude, seen from behind the ship', () => {
    const { e } = chaseFrame();
    const n = e.nodeMapRef.current.get(1)!;
    const expected = chaseProjector(e.pilotRef!.current!.state, 800, 600)(n.x, n.y, altitudeOf(n))!;
    expect(e.projMapRef.current.get(1)!.sx).toBeCloseTo(expected.sx, 6);
    expect(e.projMapRef.current.get(1)!.sy).toBeCloseTo(expected.sy, 6);
  });

  it('draws the ship as a 3D model (no flat chevron), and no relief', () => {
    const { rotations, drawImage, shipFaces } = chaseFrame();
    expect(rotations).toEqual([]);
    expect(shipFaces()).toBeGreaterThan(3);
    expect(drawImage).not.toHaveBeenCalled();
  });
});

describe('the vortex in a frame', () => {
  function vortexFrame(at: number) {
    const nodes = [node(1, 'A'), node(2, 'A'), node(3, 'A')];
    const { e } = env(nodes, [link(1, 2)]);
    const drawImage = vi.fn();
    Object.assign(e.ctx, {
      strokeText: vi.fn(), translate: vi.fn(), rotate: vi.fn(), strokeRect: vi.fn(), drawImage, rect: vi.fn(),
      clip: vi.fn(), clearRect: vi.fn(), transform: vi.fn(),
    });
    const arcade = createArcade();
    oldRules(arcade);
    arcade.on = true;
    arcade.vortexAt = at;
    // No minimap (it draws an image too): only the relief can call drawImage.
    e.chromeHiddenRef = ref(true);
    e.flatRef = ref(true);
    e.drawnRef = ref(null);
    const relief = { image: {} as CanvasImageSource, x: 0, y: 0, w: 1, h: 1, color: '#fff', contours: [] };
    e.reliefRef = ref(relief as never);
    e.pilotRef = ref({ state: { ...createPilot(), active: true }, minimap: new MinimapPainter(), arcade });
    drawNeuralFrame(e);
    return { e, drawImage };
  }

  it('while it turns, the stars are pulled toward the centre, and the relief waits', () => {
    const { e, drawImage } = vortexFrame(performance.now());
    const p = e.projMapRef.current.get(3)!;
    const n = e.nodeMapRef.current.get(3)!;
    const cam = e.transformRef.current;
    const flatX = cam.x + n.x * cam.scale;
    // Much nearer the centre (400, 300) than its place on the map.
    expect(Math.abs(p.sx - 400)).toBeLessThan(Math.abs(flatX - 400) * 0.2 + 1);
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('once over, every star is back in its place and the relief is drawn', () => {
    const { e, drawImage } = vortexFrame(1);
    const p = e.projMapRef.current.get(3)!;
    const n = e.nodeMapRef.current.get(3)!;
    const cam = e.transformRef.current;
    expect(p.sx).toBeCloseTo(cam.x + n.x * cam.scale, 6);
    expect(drawImage).toHaveBeenCalled();
  });
});

describe('the power-ups on the ship, in a frame', () => {
  function shipFrame(setup: (a: ReturnType<typeof createArcade>) => void) {
    const { e } = env([node(1, 'A'), node(2, 'A')], []);
    const rotations: number[] = [];
    const fills: string[] = [];
    let style = '';
    Object.assign(e.ctx, {
      strokeText: vi.fn(), translate: vi.fn(), rotate: (a: number) => { rotations.push(a); }, strokeRect: vi.fn(),
      drawImage: vi.fn(), rect: vi.fn(), clip: vi.fn(), clearRect: vi.fn(), transform: vi.fn(),
      fill: () => { fills.push(style); },
    });
    Object.defineProperty(e.ctx, 'fillStyle', { configurable: true, get: () => style, set: (v: string) => { style = v; } });
    const arcade = createArcade();
    oldRules(arcade);
    arcade.on = true;
    setup(arcade);
    e.flatRef = ref(true);
    e.drawnRef = ref(null);
    e.pilotRef = ref({ state: { ...createPilot(), active: true }, minimap: new MinimapPainter(), arcade });
    drawNeuralFrame(e);
    return { rotations, fills };
  }

  it('wears the weapon in hand as an aura', () => {
    const { fills } = shipFrame((a) => { a.combat.weapon = 'laser'; a.combat.weaponUntil = performance.now() + 10_000; });
    expect(fills).toContain('#6bd6ff');
  });

  it('does not blink under the violet shield: it shows its bubble instead', () => {
    const blinks = (shielded: boolean) => {
      let hidden = 0;
      for (let i = 0; i < 12; i++) {
        const { rotations } = shipFrame((a) => {
          const now = performance.now();
          // A guard deep inside its blinking window, at 12 different phases.
          a.combat.invulnerableUntil = now + 400 + i * 45;
          if (shielded) a.combat.shieldUntil = now + 2000;
        });
        if (rotations.length === 0) hidden++;
      }
      return hidden;
    };
    expect(blinks(false)).toBeGreaterThan(0);
    expect(blinks(true)).toBe(0);
  });
});
