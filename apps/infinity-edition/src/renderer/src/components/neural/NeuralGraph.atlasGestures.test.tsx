// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraph — the atlas's gestures and camera, mounted (doc 37).
 *
 * Six rules were held by nothing: the verification pass of 2026-09-28 found
 * them as surviving mutants (M25, M26, M27, M33, M34, M40). The camera is not
 * observable from the DOM, so these tests read it the way a person does: a
 * right-click on empty space names the vault under that pixel (« Hide <vault> »).
 * Where the camera is decides which vault that is.
 *
 * Same harness as NeuralGraph.atlas.test.tsx (pinned clock, sized canvas,
 * shared neural mocks); jsdom puts the canvas at (0, 0), so a client position
 * is a canvas position.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
import NeuralGraph from './NeuralGraph';
import { GRAPH_VIEW_KEY } from './graphView';
import { layoutAtlas, fitRect, type AtlasLayout, type AtlasRect } from './neuralAtlas';
import { fitPlotTitle } from './atlasFrame';
import { NEURAL_WIDGET_ID } from '../canvas/gesture/gestureTargets';
import { gestureClientFor, type GestureMessage } from '../canvas/gesture/gestureClients';

/** One step to the mounted map, as the engine sends it; false when none is mounted. */
const requestNeuralCamera = (msg: GestureMessage): boolean => gestureClientFor(NEURAL_WIDGET_ID)?.receive(msg) ?? false;

const W = 800;
const H = 600;

function giveTheCanvasASize(w = W, h = H) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: w });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: h });
}

type TestNode = {
  id: number; label: string; spineType: string; vectorDim: string;
  vaultId: string; vaultName: string; filePath: undefined; chars: number;
};

function memories(vaultId: string, vaultName: string, count: number, firstId: number, label = 'mem'): TestNode[] {
  return Array.from({ length: count }, (_, i) => ({
    id: firstId + i, label: `${label} ${firstId + i}`, spineType: 'concept', vectorDim: 'local',
    vaultId, vaultName, filePath: undefined, chars: 900,
  }));
}

const NODES = [
  ...memories('v1', 'Agent Memory', 2, 1, 'a memory'),
  ...memories('v2', 'methodologie', 1, 3, 'a third'),
];

function serve(nodes: TestNode[]) {
  (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
    .mockResolvedValue({ success: true, nodes, links: [], meta: { vaults: [...new Set(nodes.map(n => n.vaultName))] } });
}

/**
 * Mounts the atlas and waits for the population. Before any frame is painted
 * the HUD shows the React count (linked nodes, links); `hud` overrides the
 * expected text for a test that serves links.
 */
async function mountAtlas(total: number, hud: RegExp = new RegExp(`^${total}N`)) {
  localStorage.setItem(GRAPH_VIEW_KEY, 'atlas');
  const utils = render(<NeuralGraph />);
  await waitFor(() => expect(screen.getByText(/N · .*E/).textContent).toMatch(hud), { timeout: 5000 });
  return { ...utils, canvas: utils.container.querySelector('canvas') as HTMLCanvasElement };
}

type Cam = { x: number; y: number; scale: number };
const toScreen = (cam: Cam, wx: number, wy: number) => ({ x: cam.x + wx * cam.scale, y: cam.y + wy * cam.scale });

/** A point inside a plot's body, below its dots: empty space of that vault. */
function bodyPoint(layout: AtlasLayout, vaultId: string) {
  const p = layout.plots.find(q => q.vaultId === vaultId)!;
  return { x: p.x + p.w / 2, y: p.y + p.headerH + (p.h - p.headerH) * 0.9 };
}

function titlePoint(layout: AtlasLayout, vaultId: string) {
  const p = layout.plots.find(q => q.vaultId === vaultId)!;
  return { x: p.x + p.w / 2, y: p.y + p.headerH / 2 };
}

/** The vault the right-click menu names at this canvas pixel, or null. */
function vaultAt(x: number, y: number): string | null {
  act(() => {
    window.dispatchEvent(new CustomEvent('mnemo:neural-context', { detail: { x, y, node: null } }));
  });
  const item = screen.queryAllByRole('menuitem').map(m => m.textContent ?? '').find(t => /^.?\s*Hide /.test(t) && !/hidden/.test(t));
  act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
  return item ? item.replace(/^.*Hide\s+/, '').trim() : null;
}

/**
 * The frame loop runs on requestAnimationFrame, which this environment never
 * fires on its own: frames are queued here and painted on demand.
 */
let queuedFrames: FrameRequestCallback[] = [];
function queueFrames() {
  queuedFrames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queuedFrames.push(cb); return queuedFrames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
}
function paintFrames() {
  act(() => { for (const cb of queuedFrames.splice(0)) cb(20_000); });
}

function click(canvas: HTMLCanvasElement, x: number, y: number) {
  fireEvent.mouseDown(canvas, { clientX: x, clientY: y });
  fireEvent.mouseUp(canvas, { clientX: x, clientY: y });
}

function drag(canvas: HTMLCanvasElement, from: { x: number; y: number }, to: { x: number; y: number }) {
  fireEvent.mouseDown(canvas, { clientX: from.x, clientY: from.y });
  fireEvent.mouseMove(canvas, { clientX: to.x, clientY: to.y });
  fireEvent.mouseUp(canvas, { clientX: to.x, clientY: to.y });
}

describe('NeuralGraph atlas — gestures and camera', () => {
  let nowSpy: { mockRestore: () => void };
  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    queueFrames();
    serve(NODES);
  });
  afterEach(() => { cleanup(); nowSpy.mockRestore(); vi.unstubAllGlobals(); });

  const layout = () => layoutAtlas(NODES);
  const boardCam = () => fitRect(layout().board as AtlasRect, W, H);

  it('reads the camera through the right-click (the instrument itself)', async () => {
    await mountAtlas(3);
    const at = toScreen(boardCam(), bodyPoint(layout(), 'v1').x, bodyPoint(layout(), 'v1').y);
    expect(vaultAt(at.x, at.y)).toBe('Agent Memory');
  });

  it('hovering an UNLINKED dot shows a hand (the hit test reaches every painted dot)', async () => {
    // One link between 1 and 2: memory 3 is the unlinked one, painted by the
    // atlas and absent from the linked population the other views hit-test.
    const onLinks = window.mnemo.neural.onLinksProgress as unknown as ReturnType<typeof vi.fn>;
    const previous = onLinks.getMockImplementation();
    onLinks.mockImplementation((cb: (d: unknown) => void) => {
      cb({ links: [{ source: 1, target: 2, weight: 0.95, interVault: false }], progress: 1, isDone: true });
      return () => {};
    });
    try {
      const { canvas } = await mountAtlas(3, /^2N · 1E/);
      const pos = layout().positions.get(3)!;
      const at = toScreen(boardCam(), pos.x, pos.y);
      // The hit test reads the dots the last FRAME placed on screen.
      paintFrames();
      fireEvent.mouseMove(canvas, { clientX: at.x, clientY: at.y });
      expect(canvas.style.cursor).toBe('pointer');
    } finally {
      onLinks.mockImplementation(previous as never);
    }
  });

  it('a pan that starts on a title does not frame that vault', async () => {
    const { canvas } = await mountAtlas(3);
    const cam = boardCam();
    const from = toScreen(cam, titlePoint(layout(), 'v2').x, titlePoint(layout(), 'v2').y);
    const delta = { x: 40, y: 30 };
    drag(canvas, from, { x: from.x + delta.x, y: from.y + delta.y });
    // A pan moved the camera by delta, and framed nothing: v1 followed the pointer.
    const v1 = toScreen(cam, bodyPoint(layout(), 'v1').x, bodyPoint(layout(), 'v1').y);
    expect(vaultAt(v1.x + delta.x, v1.y + delta.y)).toBe('Agent Memory');
  });

  it('a click on a title frames its vault', async () => {
    const { canvas } = await mountAtlas(3);
    const t = toScreen(boardCam(), titlePoint(layout(), 'v2').x, titlePoint(layout(), 'v2').y);
    click(canvas, t.x, t.y);
    expect(vaultAt(W / 2, H / 2)).toBe('methodologie');
  });

  it('a vault framed on purpose stays framed when the board is laid out again', async () => {
    const { canvas } = await mountAtlas(3);
    const t = toScreen(boardCam(), titlePoint(layout(), 'v2').x, titlePoint(layout(), 'v2').y);
    click(canvas, t.x, t.y);
    // A new weights object re-runs the layout, which refits only a camera
    // that still FOLLOWS the board.
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:vaultWeightsChanged', { detail: { byName: { methodologie: 100 } } }));
    });
    const v1 = toScreen(boardCam(), bodyPoint(layout(), 'v1').x, bodyPoint(layout(), 'v1').y);
    expect(vaultAt(v1.x, v1.y)).not.toBe('Agent Memory');
    expect(vaultAt(W / 2, H / 2)).toBe('methodologie');
  });

  it('Recenter brings the whole board back after a pan', async () => {
    const { canvas } = await mountAtlas(3);
    drag(canvas, { x: 5, y: 5 }, { x: 5 + 3000, y: 5 });
    const v1 = toScreen(boardCam(), bodyPoint(layout(), 'v1').x, bodyPoint(layout(), 'v1').y);
    expect(vaultAt(v1.x, v1.y)).toBeNull();
    act(() => { window.dispatchEvent(new CustomEvent('mnemo:neural-recenter')); });
    expect(vaultAt(v1.x, v1.y)).toBe('Agent Memory');
  });

  it('picking a search result flies the camera to that memory', async () => {
    const { canvas } = await mountAtlas(3);
    drag(canvas, { x: 5, y: 5 }, { x: 5 + 3000, y: 5 });
    expect(vaultAt(W / 2, H / 2)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Search a node…'), { target: { value: 'third' } });
    fireEvent.click(await screen.findByRole('button', { name: /a third/ }));
    expect(vaultAt(W / 2, H / 2)).toBe('methodologie');
  });
});

describe('NeuralGraph atlas — a title too narrow to name its vault', () => {
  let nowSpy: { mockRestore: () => void };
  // A small window: the one-memory plot is too narrow for two letters there.
  const SW = 200;
  const SH = 150;
  const BIG = [...memories('v1', 'Agent Memory', 60, 1), ...memories('v2', 'methodologie', 1, 1000)];
  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize(SW, SH);
    queueFrames();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    serve(BIG);
  });
  afterEach(() => { cleanup(); nowSpy.mockRestore(); vi.unstubAllGlobals(); });

  it('answers no click (a strip that paints no name is not a button)', async () => {
    const { canvas } = await mountAtlas(61);
    const lay = layoutAtlas(BIG);
    const cam = fitRect(lay.board, SW, SH);
    const tiny = lay.plots.find(p => p.vaultId === 'v2')!;
    // The precondition this test stands on: at the fit, the plot paints no title.
    expect(fitPlotTitle(tiny.label, tiny.w * cam.scale)).toBeNull();
    const t = toScreen(cam, titlePoint(lay, 'v2').x, titlePoint(lay, 'v2').y);
    click(canvas, t.x, t.y);
    const v1 = toScreen(cam, bodyPoint(lay, 'v1').x, bodyPoint(lay, 'v1').y);
    expect(vaultAt(v1.x, v1.y)).toBe('Agent Memory');
  });
});

describe('the gesture channel drives the mounted map (doc 106 §29.4)', () => {
  let nowSpy: { mockRestore: () => void };
  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    queueFrames();
    serve(NODES);
  });
  afterEach(() => { cleanup(); nowSpy.mockRestore(); vi.unstubAllGlobals(); });

  const boardCam = () => fitRect(layoutAtlas(NODES).board as AtlasRect, W, H);

  it('answers a pan, a zoom and a fit, so the engine only says « done » for what moved', async () => {
    await mountAtlas(3);
    expect(requestNeuralCamera({ kind: 'pan', dx: 40, dy: -10 })).toBe(true);
    expect(requestNeuralCamera({ kind: 'zoom', factor: 1.2 })).toBe(true);
    expect(requestNeuralCamera({ kind: 'recenter' })).toBe(true);
    // The atlas takes a drag as a move, never the 3D view's turn or depth.
    expect(gestureClientFor(NEURAL_WIDGET_ID)?.takes).toEqual(['pan', 'zoom', 'recenter']);
    expect(requestNeuralCamera({ kind: 'depth', factor: 1.2 })).toBe(false);
  });

  it('a camera moved by hand stops following the board, as after a drag', async () => {
    // No fit first: a fit hands the camera to the person already, and the
    // test would prove nothing about the hand.
    await mountAtlas(3);
    act(() => { requestNeuralCamera({ kind: 'pan', dx: W * 3, dy: 0 }); });
    const p = bodyPoint(layoutAtlas(NODES), 'v1');
    const at = toScreen(boardCam(), p.x, p.y);
    expect(vaultAt(at.x, at.y)).toBeNull();
    // A new weights object re-runs the layout; a camera still following the
    // board would be refitted, and v1 would come back under the pointer.
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:vaultWeightsChanged', { detail: { byName: { methodologie: 100 } } }));
    });
    expect(vaultAt(at.x, at.y)).toBeNull();
  });

  it('a hand pan moves the camera the way a drag does', async () => {
    await mountAtlas(3);
    act(() => { requestNeuralCamera({ kind: 'recenter' }); });
    const p = bodyPoint(layoutAtlas(NODES), 'v1');
    const at = toScreen(boardCam(), p.x, p.y);
    expect(vaultAt(at.x, at.y)).toBe('Agent Memory');
    act(() => { requestNeuralCamera({ kind: 'pan', dx: W * 3, dy: 0 }); });
    expect(vaultAt(at.x, at.y)).not.toBe('Agent Memory');
  });
});
