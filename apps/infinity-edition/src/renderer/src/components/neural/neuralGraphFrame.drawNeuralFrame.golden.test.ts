// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * drawNeuralFrame, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario builds one graph by hand (nodes, links, refs) and paints a
 * scripted series of frames, changing the camera, the filters, the grouping,
 * the GPU layer, the relief and the arcade between them. The painters it calls
 * are the real ones; only what the env injects is faked (the GPU builder and
 * layer, the minimap, the HUD span, the back canvas), and each fake writes its
 * call into the same journal as the 2D context, so its place among the draw
 * calls is pinned. The clock steps by one on every read and `Math.random` is a
 * seeded generator: a read that moves or merges changes the reference.
 *
 * Recorded per frame: the ordered journal, and every ref the frame writes
 * (cooling, frame count, fit, camera, rotation, comet offsets, node positions,
 * the hit-test map, what was drawn, the sparks, the HUD text, the back canvas).
 *
 * `GROUPING_MAX_NODES` is lowered to 12 here, so a small graph can stand for
 * one too big to group.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';

vi.mock('./graphView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./graphView')>()),
  GROUPING_MAX_NODES: 12,
}));

import { drawNeuralFrame, type NeuralFrameEnv, type PilotOverlay, type GL2dTarget } from './neuralGraphFrame';
import { NEURAL_PALETTE_DARK, NEURAL_PALETTE_LIGHT } from './neuralGraphPalette';
import type { GraphNode, GraphLink } from './neuralTypes';
import type { ProjectedNode } from './canvasGraphRenderer';
import { createVisibleSetCache } from './neuralVisibleSet';
import type { ReliefLayer } from './useConstellation';
import { createArcade, type ArcadeState, type ArcadeLabels } from './arcadeGame';
import { createCombat } from './arcadeCombat';
import type { Enemy, EnemyKind } from './arcadeEnemyKinds';
import { createPilot, type MinimapPainter, type PilotState } from './starPilot';
import { recordingContext, checkGolden, playTwice, plain } from '../../testing/goldenKit';

// ── The clock and the generator ──────────────────────────────────────────────

let clock = 0;
let seed = 1;
beforeEach(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => clock++);
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  });
});
afterEach(() => { vi.restoreAllMocks(); });

// ── The graph ────────────────────────────────────────────────────────────────

function node(id: number, vaultId: string, x: number, y: number, z: number, extra: Partial<GraphNode> = {}): GraphNode {
  return {
    id, label: `memory ${id}`, spineType: 'concept', vectorDim: 'local',
    vaultId, vaultName: `Vault ${vaultId}`, degree: id % 4,
    x, y, z, vx: 0, vy: 0, vz: 0, ...extra,
  };
}
const link = (source: number, target: number, weight = 0.6, interVault = false): GraphLink =>
  ({ source, target, weight, flowOffset: (source * 0.07) % 1, interVault });

const SPINES = ['concept', 'decision', 'emotion', 'ERROR'];

/** A small 3D graph: two vaults, one hidden-able spine, a lone node. */
function smallGraph(): { nodes: GraphNode[]; links: GraphLink[] } {
  const nodes = [
    node(1, 'a', -60, -40, 10), node(2, 'a', -20, -50, -30, { spineType: 'decision' }),
    node(3, 'a', -40, 10, 40), node(4, 'b', 50, 20, -10, { spineType: 'emotion' }),
    node(5, 'b', 70, -30, 25), node(6, 'b', 30, 60, 0, { spineType: 'decision' }),
    node(7, 'c', 0, 0, 80, { vaultName: 'Muted' }), node(8, 'a', 10, -70, -60),
  ];
  const links = [link(1, 2, 0.9), link(2, 3), link(3, 4, 0.8, true), link(4, 5), link(5, 6, 0.3), link(1, 8), link(6, 7, 0.5, true)];
  return { nodes, links };
}

/** `n` nodes: the given vault sizes, laid out in rows per vault (a constellation needs 8+ to name one). */
function islands(sizes: Record<string, number>): { nodes: GraphNode[]; links: GraphLink[] } {
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];
  let id = 1;
  let ox = -300;
  for (const [vaultId, count] of Object.entries(sizes)) {
    const first = id;
    for (let i = 0; i < count; i++) {
      nodes.push(node(id, vaultId, ox + (i % 4) * 30, -60 + Math.floor(i / 4) * 30, 0, { spineType: SPINES[i % SPINES.length] ?? 'concept' }));
      if (i > 0) links.push(link(id - 1, id, 0.4 + (i % 5) * 0.1));
      id++;
    }
    if (first > 1) links.push(link(first - 1, first, 0.7, true));
    ox += 220;
  }
  return { nodes, links };
}

// ── The env and its fakes ────────────────────────────────────────────────────

const summ = (p: ProjectedNode): unknown[] => [p.n.id, p.sx, p.sy, p.r3, p.sz];
const LABELS: ArcadeLabels = {
  score: 'SCORE', best: 'BEST', over: 'OVER', newBest: 'NEW', again: 'AGAIN', ready: 'READY', down: 'DOWN', chain: 'CHAIN',
  weapon: { base: 'GUN', spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER' },
  pickup: { spread: 'S', rapid: 'R', laser: 'L', bomb: 'B', shield: 'H', drone: 'D', orb: 'O', homing: 'M' },
  wave: 'WAVE', boss: 'BOSS', bossNames: { hydra: 'Hydra' },
};

interface Built {
  env: NeuralFrameEnv;
  journal: unknown[][];
  hud: { textContent: string };
  back: { canvas: { width: number; height: number } };
}

interface Opts {
  /** Built fresh per play: the frame moves the comets along the links. */
  graph?: () => { nodes: GraphNode[]; links: GraphLink[] };
  gl?: boolean;
  back?: boolean;
  flat?: boolean;
  relief?: ReliefLayer | null;
  pilot?: boolean;
}

function fakeGl(journal: unknown[][]): GL2dTarget {
  const builder = {
    build: (input: {
      projected: ProjectedNode[]; projMap: Map<number, ProjectedNode>; links: GraphLink[]; scale: number;
      colorOf: (s: string) => string; linkInter: string; linkFlow: string; hovered: number | null;
      selected: number | null; pinged: Set<number>; highlightedLink: unknown; linkAlpha: number; bundle: boolean;
    }) => {
      journal.push(['gl.build', plain({
        projected: input.projected.map(summ), projMap: [...input.projMap.keys()],
        links: input.links.map((l) => [l.source, l.target]), scale: input.scale,
        colours: input.projected.map((p) => input.colorOf(p.n.spineType)),
        linkInter: input.linkInter, linkFlow: input.linkFlow, hovered: input.hovered, selected: input.selected,
        pinged: [...input.pinged], highlightedLink: input.highlightedLink, linkAlpha: input.linkAlpha, bundle: input.bundle,
      })]);
      const onTop = input.projected.filter((p) => p.n.id === input.hovered || p.n.id === input.selected || input.pinged.has(p.n.id));
      return { onScreenLinks: input.links.length + 100, onTop };
    },
  };
  const layer = {
    draw: (_frame: unknown, w: number, h: number, isDark: boolean, bg: string | null) => { journal.push(['gl.draw', w, h, isDark, bg]); },
  };
  return { layer, builder } as unknown as GL2dTarget;
}

function fakeMinimap(journal: unknown[][]): MinimapPainter {
  return {
    draw: (
      _ctx: unknown, projected: ReadonlyArray<ProjectedNode>, cam: unknown, w: number, h: number, ship: PilotState | null,
      colorOf: (s: string) => string, palette: unknown, now: number, mode: string,
    ) => {
      journal.push(['minimap.draw', plain({
        projected: projected.map(summ), cam, w, h, ship: ship ? [ship.x, ship.y, ship.heading] : null,
        colours: projected.slice(0, 3).map((p) => colorOf(p.n.spineType)), palette, now, mode,
      })]);
    },
  } as unknown as MinimapPainter;
}

function build(opts: Opts = {}): Built {
  const { ctx, journal } = recordingContext();
  const backRec = recordingContext();
  // The back canvas writes into the same journal, marked, so its order against the front is pinned.
  backRec.journal.push = (...items: unknown[][]) => { for (const it of items) journal.push(['back', ...it]); return journal.length; };
  const back = { canvas: { width: 10, height: 10 }, ctx: backRec.ctx };
  const graph = (opts.graph ?? smallGraph)();
  const hud = { textContent: '' };
  const pilotState: PilotState = { ...createPilot(), active: true, x: 10, y: 20, heading: 0.5 };
  const arcade = createArcade();
  const pilot: PilotOverlay = { state: pilotState, minimap: fakeMinimap(journal), arcade, arcadeLabels: LABELS };
  const env: NeuralFrameEnv = {
    ctx,
    canvas: { width: 800, height: 600 } as HTMLCanvasElement,
    nodesRef: { current: graph.nodes },
    linksRef: { current: graph.links },
    nodeMapRef: { current: new Map(graph.nodes.map((n) => [n.id, n])) },
    hiddenSpinesRef: { current: new Set() },
    hiddenVaultsRef: { current: new Set() },
    vaultWeightsRef: { current: {} },
    groupByTypeRef: { current: false },
    groupByVaultRef: { current: false },
    alphaRef: { current: 0.8 },
    frameCountRef: { current: 0 },
    autoFitDoneRef: { current: false },
    transformRef: { current: { x: 400, y: 300, scale: 1 } },
    rotXRef: { current: 0.3 },
    rotYRef: { current: 0.6 },
    autoOrbitRef: { current: false },
    cometSpeedRef: { current: 1 },
    primeTumbleRef: { current: { x: 0.01, y: 0.02 } },
    sweepAngleRef: { current: 0 },
    pingMapRef: { current: new Map() },
    projMapRef: { current: new Map() },
    sparksRef: { current: [] },
    hoveredRef: { current: null },
    highlightedLinkRef: { current: null },
    targetCenterRef: { current: null },
    nodeRadiusFnRef: { current: (n: GraphNode) => 3 + n.degree },
    isDarkRef: { current: true },
    TCRef: { current: NEURAL_PALETTE_DARK },
    hudCountRef: { current: hud as unknown as HTMLSpanElement },
    selectedNodeId: null,
    getAbbr: (s: string) => s.slice(0, 3).toUpperCase(),
    visibleSetCache: createVisibleSetCache(),
    chromeHiddenRef: { current: false },
    glRef: { current: opts.gl ? fakeGl(journal) : null },
    flatRef: { current: opts.flat ?? false },
    reliefRef: { current: opts.relief ?? null },
    drawnRef: { current: null },
    backRef: { current: opts.back ? (back as unknown as { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }) : null },
    pilotRef: { current: opts.pilot ? pilot : null },
  };
  return { env, journal, hud, back };
}

const RELIEF: ReliefLayer = {
  image: { relief: 'image' } as unknown as CanvasImageSource,
  x: -200, y: -100, w: 400, h: 300, color: '#8899aa',
  contours: [
    { level: 1, segments: new Float32Array([0, 0, 10, 10, 5, 5, 20, 0, 1]) },
    { level: 3, segments: new Float32Array([-10, -10, 30, 40]) },
  ],
};
const FLAT_RELIEF: ReliefLayer = { ...RELIEF, contours: [] };

function enemy(id: number, kind: EnemyKind, x: number, y: number, extra: Partial<Enemy> = {}): Enemy {
  return {
    id, kind, x, y, z: 0, vx: 0, vy: 0, vz: 0, hp: 2, nextShot: 1e9, chargeAt: 0, burstLeft: 0, burstAt: 0,
    orbit: 1, hitAt: -Infinity, ...extra,
  };
}

/** The pilot's arcade, on and playing, with a fight on screen. */
function arcadeOf(e: NeuralFrameEnv): ArcadeState {
  const a = e.pilotRef?.current?.arcade;
  if (!a) throw new Error('no arcade in this scenario');
  return a;
}
function playingArcade(e: NeuralFrameEnv, camera: ArcadeState['camera']): ArcadeState {
  const a = arcadeOf(e);
  a.on = true;
  a.phase = 'playing';
  a.camera = camera;
  a.combat = createCombat(3, 'normal');
  a.combat.wave = 2;
  a.combat.enemies.push(
    enemy(901, 'boss', 120, -40, { hp: 30, design: 'hydra', vx: 1, vy: 0.5, hitAt: -Infinity }),
    enemy(902, 'gunner', -80, 60, { hitAt: 1e9 }),
    enemy(903, 'boss', 60, 90, { hp: 30 }),
    enemy(904, 'tank', -150, -90, { vx: -0.2, vy: 0.1 }),
  );
  return a;
}

// ── The scenarios ────────────────────────────────────────────────────────────

type Step = (env: NeuralFrameEnv, b: Built) => void;
interface Frame { t: number; step?: Step }
interface Scenario { name: string; opts?: Opts; frames: Frame[] }
const at = (t: number, step?: Step): Frame => ({ t, step });

const SCENARIOS: Scenario[] = [
  {
    name: '3D on the canvas: first frame fits, then orbit, hover, selection, a highlighted link, centring',
    frames: [
      at(1000),
      at(2000, (e) => { e.autoOrbitRef.current = true; e.hoveredRef.current = 3; e.selectedNodeId = 5; }),
      at(3000, (e) => {
        e.highlightedLinkRef.current = { sourceId: 1, targetId: 2, age: 4 };
        e.targetCenterRef.current = { sourceId: 4, targetId: 5, active: true, duration: 2, elapsed: 1 };
        e.pingMapRef.current = new Map([[2, { age: 3, color: '#ff0000' }]]);
        e.cometSpeedRef.current = 2.5;
      }),
      at(4000, (e) => { e.targetCenterRef.current = { sourceId: 4, targetId: 77, active: true, duration: 5, elapsed: 0 }; }),
    ],
  },
  {
    name: 'grouping by type then by vault, cooling past the settle frames, light theme, no HUD, chrome hidden',
    frames: [
      at(100, (e) => { e.groupByTypeRef.current = true; }),
      at(200, (e) => { e.frameCountRef.current = 501; e.groupByVaultRef.current = true; }),
      at(300, (e) => { e.groupByTypeRef.current = false; e.isDarkRef.current = false; e.TCRef.current = NEURAL_PALETTE_LIGHT; }),
      at(400, (e) => { e.alphaRef.current = 0.0005; e.hudCountRef.current = null; e.chromeHiddenRef = { current: true }; }),
      at(500, (e) => { e.groupByVaultRef.current = false; e.chromeHiddenRef = undefined; }),
    ],
  },
  {
    name: 'too many nodes to group: the switches stay off the physics and the hulls',
    opts: { graph: () => islands({ a: 8, b: 5 }) },
    frames: [
      at(100, (e) => { e.groupByTypeRef.current = true; e.groupByVaultRef.current = true; e.frameCountRef.current = 600; }),
    ],
  },
  {
    name: 'filters: a hidden spine, a vault weighed to zero, a hidden vault; then nothing loaded',
    frames: [
      at(100, (e) => {
        e.hiddenSpinesRef.current = new Set(['DECISION']);
        e.vaultWeightsRef.current = { Muted: 0, 'Vault a': 40 };
        e.hiddenVaultsRef.current = new Set(['b']);
      }),
      at(200, (e) => { e.hiddenSpinesRef.current = new Set(); e.hiddenVaultsRef.current = new Set(['a', 'b', 'c']); }),
      at(300, (e) => {
        e.nodesRef.current = [];
        e.linksRef.current = [];
        e.nodeMapRef.current = new Map();
        e.autoFitDoneRef.current = false;
      }),
    ],
  },
  {
    name: 'the GPU layer without a back canvas, then with one (resized), hovered and selected on top',
    opts: { gl: true },
    frames: [
      at(100, (e) => { e.hoveredRef.current = 4; e.selectedNodeId = 1; e.highlightedLinkRef.current = { sourceId: 2, targetId: 3, age: 1 }; }),
      at(200, (e, b) => { e.backRef = { current: b.back as unknown as { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }; }),
      at(300, (e) => { e.highlightedLinkRef.current = null; e.pingMapRef.current = new Map([[6, { age: 1, color: '#00ff00' }]]); }),
    ],
  },
  {
    name: 'a constellation on the canvas: relief, vault names placed, no tumble even with orbit on',
    opts: { graph: () => islands({ a: 8, b: 9, c: 3 }), flat: true, relief: RELIEF },
    frames: [
      at(100, (e) => { e.autoOrbitRef.current = true; e.transformRef.current = { x: 420, y: 310, scale: 1.2 }; e.autoFitDoneRef.current = true; }),
      at(200, (e) => { e.reliefRef = { current: FLAT_RELIEF }; e.hoveredRef.current = 12; }),
      at(300, (e) => { e.reliefRef = undefined; e.drawnRef = undefined; }),
    ],
  },
  {
    name: 'a constellation on the GPU with a back canvas and its relief; a pilot not flying',
    opts: { graph: () => islands({ a: 10, b: 9 }), flat: true, gl: true, back: true, relief: RELIEF, pilot: true },
    frames: [
      at(100, (e) => { e.autoFitDoneRef.current = true; const p = e.pilotRef?.current; if (p) p.state.active = false; }),
      at(200, (e) => { const p = e.pilotRef?.current; if (p) p.state.active = true; }),
    ],
  },
  {
    name: 'piloting without the arcade: island numbers, the lock, the minimap, then chrome hidden',
    opts: { graph: () => islands({ a: 10, b: 9, c: 8 }), flat: true, gl: true, pilot: true },
    frames: [
      at(100, (e) => { e.autoFitDoneRef.current = true; const p = e.pilotRef?.current; if (p) p.state.lockedId = 3; }),
      at(200, (e) => { const p = e.pilotRef?.current; if (p) p.state.lockedId = 999; e.chromeHiddenRef = { current: true }; }),
      at(300, (e) => { const p = e.pilotRef?.current; if (p) { p.state.lockedId = null; p.arcadeLabels = undefined; } e.chromeHiddenRef = { current: false }; }),
    ],
  },
  {
    name: 'the arcade from above: shot stars, the vortex, enemies, modules, the aura, the guard blink, the HUD',
    opts: { graph: () => islands({ a: 10, b: 9 }), flat: true, gl: true, back: true, relief: RELIEF, pilot: true },
    frames: [
      at(5000, (e) => {
        e.autoFitDoneRef.current = true;
        const a = playingArcade(e, 'top');
        a.destroyed = new Set([2, 5, 13]);
        a.vortexAt = 4800;
        a.combat.addons.push('drone', 'orb');
        a.combat.weapon = 'spread';
        a.combat.weaponUntil = 9000;
        a.combat.invulnerableUntil = 5000 + 1000;
      }),
      at(7000, (e) => {
        const a = arcadeOf(e);
        a.vortexAt = 0;
        a.combat.shieldUntil = 9000;
        a.combat.invulnerableUntil = 7000 + 1400;
        a.combat.weaponUntil = 0;
        a.combat.addons.length = 0;
      }),
      at(9000, (e) => {
        const a = arcadeOf(e);
        a.combat.invulnerableUntil = 9000 + 1345;
        a.combat.shieldUntil = 0;
        const p = e.pilotRef?.current;
        if (p) p.arcadeLabels = undefined;
      }),
      at(11000, (e) => { const p = e.pilotRef?.current; if (p) { p.arcadeLabels = LABELS; p.state.active = false; } }),
    ],
  },
  {
    name: 'the arcade, isometric: the relief turned, then the ship blown up',
    opts: { graph: () => islands({ a: 8, b: 8 }), flat: true, relief: RELIEF, pilot: true },
    frames: [
      at(3000, (e) => { e.autoFitDoneRef.current = true; playingArcade(e, 'iso'); }),
      at(4000, (e) => { const a = arcadeOf(e); a.combat.lives = 0; a.combat.shipDownAt = 3900; a.combat.addons.push('orb'); }),
      at(5000, (e, b) => { e.backRef = { current: b.back as unknown as { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }; e.glRef = { current: fakeGl(b.journal) }; }),
    ],
  },
  {
    name: 'the arcade, third person: the chase camera places the stars, 3D enemies and ship, no relief',
    opts: { graph: () => islands({ a: 10, b: 9 }), flat: true, gl: true, back: true, relief: RELIEF, pilot: true },
    frames: [
      at(3000, (e) => {
        e.autoFitDoneRef.current = true;
        playingArcade(e, 'chase');
        const p = e.pilotRef?.current;
        if (p) { p.state.x = -200; p.state.y = 0; p.state.heading = 0; p.state.vx = 0.5; }
      }),
      at(4000, (e) => {
        const p = e.pilotRef?.current;
        if (p) { p.state.vx = 0; p.state.vy = 0; p.state.vz = 0; }
        const a = arcadeOf(e);
        a.combat.weapon = 'laser';
        a.combat.weaponUntil = 9000;
        a.vortexAt = 3900;
      }),
      at(5000, (e) => { e.glRef = { current: null }; e.backRef = { current: null }; const a = arcadeOf(e); a.combat.lives = 0; a.combat.shipDownAt = 4900; }),
    ],
  },
  {
    name: 'the arcade switched off while flying: no fight, the plain ship',
    opts: { graph: () => islands({ a: 10, b: 9 }), flat: true, gl: true, pilot: true },
    frames: [
      at(100, (e) => { e.autoFitDoneRef.current = true; const a = playingArcade(e, 'chase'); a.on = false; }),
    ],
  },
  {
    name: 'a pilot handed to a 3D graph is ignored',
    opts: { pilot: true },
    frames: [at(100, (e) => { playingArcade(e, 'chase'); })],
  },
];

function play(sc: Scenario): unknown {
  seed = 1;
  const b = build(sc.opts);
  const { env, journal, hud } = b;
  return sc.frames.map((f) => {
    f.step?.(env, b);
    clock = f.t;
    journal.length = 0;
    drawNeuralFrame(env);
    return {
      // One line per call: the reference stays readable in a diff.
      calls: journal.map((c) => JSON.stringify(c)),
      hud: hud.textContent,
      refs: plain({
        alpha: env.alphaRef.current,
        frame: env.frameCountRef.current,
        fitted: env.autoFitDoneRef.current,
        transform: env.transformRef.current,
        rot: [env.rotXRef.current, env.rotYRef.current],
        targetCenter: env.targetCenterRef.current,
        flows: env.linksRef.current.map((l) => l.flowOffset),
        nodes: env.nodesRef.current.map((n) => [n.id, n.x, n.y, n.z, n.vx, n.vy, n.vz]),
        proj: [...env.projMapRef.current.entries()],
        drawn: env.drawnRef?.current?.map(summ) ?? null,
        sparks: env.sparksRef.current,
        back: b.back.canvas,
        flash: env.pilotRef?.current?.arcade?.combat.flash ?? null,
        clock,
      }),
    };
  });
}

const GOLDEN = join(__dirname, 'neuralGraphFrame.drawNeuralFrame.golden.json');

describe('drawNeuralFrame, pinned (golden)', () => {
  it('every scripted frame paints exactly what it painted before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
