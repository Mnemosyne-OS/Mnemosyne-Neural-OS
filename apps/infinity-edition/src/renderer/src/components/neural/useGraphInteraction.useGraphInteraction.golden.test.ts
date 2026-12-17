// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useGraphInteraction, pinned before it is split (CONVENTIONS §4.3).
 *
 * Hand-built refs (overlapping, distant, unprojected and unmapped nodes), a
 * stubbed canvas box and a seeded Math.random, driven by scripted presses,
 * moves, releases, double-clicks, right-clicks, wheels and focus-link events,
 * in the 3D view and the flat one. After every step: the cursor, every shared
 * ref (transform, drag, hover, rotation, sparks, link, centring, nodes) and
 * the ordered journal of events and callbacks.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { useGraphInteraction, type GraphInteractionRefs, type GraphInteractionOptions } from './useGraphInteraction';
import type { GraphNode } from './neuralTypes';
import { checkGolden, playTwice, plain } from '../../testing/goldenKit';

const journal: unknown[] = [];
const LEFT = 10;
const TOP = 20;

function node(id: number, extra: Partial<GraphNode> = {}): GraphNode {
  return { id, chronicleId: id, label: `n${id}`, spineType: id % 2 ? 'fact' : 'idea', vectorDim: 'local', vaultId: 'v', vaultName: 'V', degree: 1, x: id * 10, y: id * 5, vx: 1, vy: -1, ...extra } as GraphNode;
}

interface World { refs: GraphInteractionRefs; canvas: HTMLCanvasElement | null }

function world(withCanvas: boolean, hitPopulation: boolean): World {
  const nodes = [node(1), node(2), node(3), node(4), node(5)];
  const canvas = withCanvas ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = 800;
    canvas.height = 600;
    canvas.getBoundingClientRect = () => ({ left: LEFT, top: TOP, width: 800, height: 600, right: LEFT + 800, bottom: TOP + 600, x: LEFT, y: TOP, toJSON: () => ({}) }) as DOMRect;
  }
  const refs: GraphInteractionRefs = {
    canvasRef: { current: canvas },
    nodesRef: { current: nodes.slice(0, 4) },
    nodeMapRef: { current: new Map(nodes.slice(0, 4).map(n => [n.id, n])) },
    projMapRef: { current: new Map([[1, { sx: 100, sy: 100 }], [2, { sx: 106, sy: 100 }], [3, { sx: 300, sy: 300 }], [5, { sx: 500, sy: 100 }]]) },
    nodeRadiusFnRef: { current: (n: GraphNode) => 2 + n.id },
    transformRef: { current: { x: 0, y: 0, scale: 1 } },
    dragRef: { current: { nodeId: null, panStart: null } },
    hoveredRef: { current: null },
    alphaRef: { current: 0.05 },
    sparksRef: { current: [] },
    rotXRef: { current: 0.2 },
    rotYRef: { current: 6.2 },
    highlightedLinkRef: { current: null },
    targetCenterRef: { current: null },
    frameCountRef: { current: 9 },
  } as unknown as GraphInteractionRefs;
  // The population the pointer can hit includes node 5, which is in no link.
  if (hitPopulation) refs.hitNodesRef = { current: nodes };
  return { refs, canvas };
}

type Handlers = ReturnType<typeof useGraphInteraction>;
type Status = 'loading' | 'ready' | 'empty' | 'error';
type Ctl = { h: () => Handlers; w: World; rerender: (status: Status) => void };
interface Scenario {
  name: string;
  flat?: boolean;
  noCanvas?: boolean;
  hitPopulation?: boolean;
  /** Which of the flat-view callbacks are wired. */
  callbacks?: boolean;
  steps: Array<[string, (c: Ctl) => void]>;
}

const mouse = (cx: number, cy: number, shiftKey = false) => ({
  clientX: cx + LEFT, clientY: cy + TOP, shiftKey,
  preventDefault: () => { journal.push(['preventDefault']); },
}) as unknown as React.MouseEvent;
const move = (cx: number, cy: number, shift = false): [string, (c: Ctl) => void] => [`move ${cx},${cy}${shift ? ' shift' : ''}`, c => c.h().onMouseMove(mouse(cx, cy, shift))];
const down = (cx: number, cy: number): [string, (c: Ctl) => void] => [`down ${cx},${cy}`, c => c.h().onMouseDown(mouse(cx, cy))];
const up: [string, (c: Ctl) => void] = ['up', c => c.h().onMouseUp()];
const dbl = (cx: number, cy: number): [string, (c: Ctl) => void] => [`double ${cx},${cy}`, c => c.h().onDoubleClick(mouse(cx, cy))];
const ctx = (cx: number, cy: number): [string, (c: Ctl) => void] => [`context ${cx},${cy}`, c => c.h().onContextMenu(mouse(cx, cy))];
const wheel = (cx: number, cy: number, deltaY: number): [string, (c: Ctl) => void] => [`wheel ${cx},${cy} ${deltaY}`, c => {
  c.w.canvas?.dispatchEvent(new WheelEvent('wheel', { clientX: cx + LEFT, clientY: cy + TOP, deltaY, cancelable: true }));
}];
const focus = (detail: unknown): [string, (c: Ctl) => void] => [`focus ${JSON.stringify(detail)}`, () => {
  window.dispatchEvent(new CustomEvent('mnemo:focus-link', { detail }));
}];

const SCENARIOS: Scenario[] = [
  { name: '3D hover: first match wins', steps: [move(104, 100), move(103, 101), move(300, 300), move(500, 100), move(700, 500)] },
  { name: 'flat hover: nearest wins, the empty hover asked', flat: true, callbacks: true, steps: [move(104, 100), move(105, 100), move(300, 300), move(450, 450), move(200, 200)] },
  { name: 'flat hover without callbacks', flat: true, steps: [move(450, 450), move(104, 100)] },
  { name: 'hit population wider than the links', hitPopulation: true, callbacks: true, flat: true, steps: [move(500, 100), dbl(500, 100), ctx(500, 100)] },
  { name: '3D drag of a node', steps: [down(300, 300), move(320, 310), move(340, 330), up, move(300, 300)] },
  { name: '3D drag of a node missing from the map', hitPopulation: true, steps: [down(500, 100), move(520, 110), up] },
  { name: 'pan, rotate, and the click slop', callbacks: true, steps: [down(600, 500), move(601, 501), up, down(600, 500), move(640, 520), move(660, 560, true), move(700, 500, true), up] },
  { name: 'flat: a press on a dot pans, shift does not rotate, a still press clicks', flat: true, callbacks: true, steps: [down(104, 100), move(105, 100), up, down(600, 500), move(602, 501), move(603, 502, true), up, down(600, 500), move(620, 500), up] },
  { name: 'double-click and right-click, on a node and on nothing', callbacks: true, steps: [dbl(300, 300), dbl(700, 500), ctx(300, 300), ctx(700, 500)] },
  { name: 'double-click on nothing without a callback', steps: [dbl(700, 500)] },
  { name: 'wheel in and out, then a status change', steps: [wheel(100, 100, -1), wheel(400, 300, 3), ['status ready', c => c.rerender('ready')], wheel(200, 200, -5), wheel(200, 200, -5)] },
  { name: 'wheel zoom clamps', steps: Array.from({ length: 22 }, (_, i) => wheel(50, 60, i < 12 ? -1 : 1)) },
  { name: 'focus-link: both ends burst, centring starts', steps: [focus({ sourceId: 1, targetId: 3 }), move(103, 101)] },
  { name: 'focus-link: an unprojected end bursts at the centre', steps: [focus({ sourceId: '4', targetId: 2 })] },
  { name: 'focus-link: an end missing or no detail does nothing', steps: [focus({ sourceId: 1, targetId: 99 }), focus(undefined), focus({ sourceId: 3 })] },
  { name: 'no canvas: everything stands, the burst uses 400x300', noCanvas: true, steps: [move(100, 100), down(100, 100), dbl(100, 100), ctx(100, 100), up, focus({ sourceId: 4, targetId: 1 })] },
];

function snapshot(c: Ctl, step: string): unknown {
  const r = c.w.refs;
  return plain({
    step,
    cursor: c.h().cursor,
    transform: { ...r.transformRef.current },
    drag: { ...r.dragRef.current },
    hovered: r.hoveredRef.current,
    alpha: r.alphaRef.current,
    rot: [r.rotXRef.current, r.rotYRef.current],
    link: r.highlightedLinkRef.current,
    centre: r.targetCenterRef.current,
    frame: r.frameCountRef.current,
    sparks: r.sparksRef.current.map(s => [s.x, s.y, s.vx, s.vy, s.color, s.alpha, s.size]),
    nodes: (r.hitNodesRef?.current ?? r.nodesRef.current).map(n => [n.id, n.x, n.y, n.vx, n.vy]),
    journal: journal.splice(0),
  });
}

let seed = 1;
function play(s: Scenario): unknown {
  journal.length = 0;
  seed = 1;
  const w = world(!s.noCanvas, !!s.hitPopulation);
  const options: GraphInteractionOptions = { flat: s.flat };
  if (s.callbacks) {
    options.onEmptyClick = (x, y) => { journal.push(['emptyClick', x, y]); };
    options.onEmptyDoubleClick = (x, y) => { journal.push(['emptyDoubleClick', x, y]); };
    options.onEmptyHover = (x, y) => { journal.push(['emptyHover', x, y]); return x !== null && x > 400; };
  }
  const orbit = (v: boolean) => { journal.push(['autoOrbit', v]); };
  const view = renderHook(({ status }: { status: Status }) => useGraphInteraction(w.refs, status, orbit, options), { initialProps: { status: 'loading' as Status } });
  const ctl: Ctl = { h: () => view.result.current, w, rerender: (status) => view.rerender({ status }) };
  const out: unknown[] = [snapshot(ctl, 'mount')];
  for (const [label, run] of s.steps) {
    act(() => { run(ctl); });
    out.push(snapshot(ctl, label));
  }
  view.unmount();
  return out;
}

const GOLDEN = join(__dirname, 'useGraphInteraction.useGraphInteraction.golden.json');

describe('useGraphInteraction, pinned (golden)', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockImplementation(() => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    });
    const real = window.dispatchEvent.bind(window);
    vi.spyOn(window, 'dispatchEvent').mockImplementation((e: Event) => {
      if (e.type !== 'mnemo:focus-link') {
        const d = (e as CustomEvent).detail as { node?: GraphNode | null; x?: number; y?: number } | undefined;
        journal.push(['dispatch', e.type, d?.node ? d.node.id : d?.node ?? null, d?.x ?? null, d?.y ?? null]);
      }
      return real(e);
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('every scripted gesture moves the shared state exactly as it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
