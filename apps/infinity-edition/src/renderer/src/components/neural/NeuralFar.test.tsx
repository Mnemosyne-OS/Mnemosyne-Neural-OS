// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralFar.test — the Neural Map read from across the board (doc 59 §6.14):
 * dots alone, capped, a flat map painted once per change (its halos breathe in
 * CSS), a 3D figure turned ten times a second and no faster, both stopped off
 * screen and under reduced motion, a press that brings the camera, and a face
 * for every state the map can be in.
 */
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';

const focus = vi.hoisted(() => vi.fn());
vi.mock('../canvas/canvasPan', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../canvas/canvasPan')>()),
  requestWidgetFocus: (id: string) => focus(id),
}));

import NeuralFar, { type NeuralFarProps } from './NeuralFar';
import { FAR_FRAME_MS, FAR_MAX_DOTS } from './neuralFarPicture';
import type { AtlasState } from './atlasFrame';
import type { GraphNode } from './neuralTypes';

function node(id: number, over: Partial<GraphNode> = {}): GraphNode {
  return {
    id, label: `n${id}`, spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'One',
    degree: 1, x: id * 10, y: id * 5, z: 0, vx: 0, vy: 0, vz: 0, ...over,
  } as GraphNode;
}
const NODES = [node(1), node(2), node(3, { vaultId: 'v2', vaultName: 'Two' })];

function props(over: Partial<NeuralFarProps> = {}): NeuralFarProps {
  return {
    far: true, widgetId: 'neural-map-1', status: 'ready', standby: false, onActivate: vi.fn(),
    view: '2d', nodesRef: { current: NODES }, allNodesRef: { current: NODES }, shown3dRef: { current: null }, atlasRef: { current: null },
    hiddenVaults: new Set(), hiddenSpines: new Set(), vaultWeights: {}, lens: 'spine', vaultColors: {},
    revision: 'r1', ...over,
  };
}

/** The 2D context every canvas gets in the test setup (one shared recorder). */
const ctx = () => document.createElement('canvas').getContext('2d') as unknown as { arc: Mock };

let queue: FrameRequestCallback[] = [];
function runFrames() {
  const due = queue;
  queue = [];
  act(() => { for (const cb of due) cb(16); });
}
const label = () => screen.getByRole('button').getAttribute('title') ?? '';

describe('NeuralFar', () => {
  // Restored one by one: vi.restoreAllMocks would also empty the setup's
  // canvas context, and every test after the first would paint into nothing.
  let spies: { mockRestore: () => void }[] = [];
  beforeEach(() => {
    queue = [];
    spies = [
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { queue.push(cb); return queue.length; }),
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {}),
    ];
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 820 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 564 });
    ctx().arc.mockClear();
    focus.mockClear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    for (const s of spies) s.mockRestore();
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
  });

  it('renders nothing while the board is close', () => {
    const { container } = render(<NeuralFar {...props({ far: false })} />);
    expect(container.innerHTML).toBe('');
  });

  it('paints every memory as a dot, once, and says how many of how many', () => {
    render(<NeuralFar {...props()} />);
    expect(screen.getByTestId('neural-far-canvas')).toBeTruthy();
    runFrames();
    // A halo and a dot per memory.
    expect(ctx().arc).toHaveBeenCalledTimes(2 * NODES.length);
    expect(label()).toBe('3 of 3 vectors · Bring the map closer');
    // A flat map: no loop, nothing asked for another frame once it is painted.
    expect(queue).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(10 * FAR_FRAME_MS); });
    expect(queue).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    // Its halos breathe by CSS opacity alone, on their own canvas.
    expect(screen.getByTestId('neural-far-halo').hasAttribute('data-far-breathe')).toBe(true);
  });

  it('paints no more than FAR_MAX_DOTS, and still counts them all', () => {
    const many = [...Array(1200).keys()].map((i) => node(i + 1));
    render(<NeuralFar {...props({ nodesRef: { current: many } })} />);
    runFrames();
    expect(ctx().arc).toHaveBeenCalledTimes(2 * FAR_MAX_DOTS);
    expect(label()).toBe(`${FAR_MAX_DOTS} of 1200 vectors · Bring the map closer`);
  });

  it('repaints when the map changes, and only then', () => {
    const p = props();
    const { rerender } = render(<NeuralFar {...p} />);
    runFrames();
    ctx().arc.mockClear();
    rerender(<NeuralFar {...p} />);
    runFrames();
    expect(ctx().arc).not.toHaveBeenCalled();
    rerender(<NeuralFar {...p} revision="r2" />);
    runFrames();
    expect(ctx().arc).toHaveBeenCalledTimes(2 * NODES.length);
  });

  it('leaves off what the human took off the map', () => {
    render(<NeuralFar {...props({ hiddenVaults: new Set(['v2']) })} />);
    runFrames();
    expect(ctx().arc).toHaveBeenCalledTimes(2 * 2);
    expect(label()).toBe('2 of 2 vectors · Bring the map closer');
  });

  it('paints nothing in a box not measured yet', () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 0 });
    render(<NeuralFar {...props()} />);
    runFrames();
    expect(ctx().arc).not.toHaveBeenCalled();
    expect(label()).toBe('— of — vectors · Bring the map closer');
  });

  it('places the atlas dots where the atlas placed them, and says « — » before it has', () => {
    const atlasRef: { current: AtlasState | null } = { current: null };
    const p = props({ view: 'atlas', atlasRef });
    const { rerender } = render(<NeuralFar {...p} />);
    runFrames();
    expect(label()).toBe('— of — vectors · Bring the map closer');
    atlasRef.current = {
      layout: { positions: new Map([[1, { x: 0, y: 0 }], [3, { x: 50, y: 20 }]]) },
    } as unknown as AtlasState;
    rerender(<NeuralFar {...p} revision="laid-out" />);
    runFrames();
    expect(ctx().arc).toHaveBeenCalledTimes(2 * 2);
    expect(label()).toBe('2 of 2 vectors · Bring the map closer');
  });

  it('in 3D, paints what the 3D view said it draws, and says « — » before it has', () => {
    const shown3dRef: { current: GraphNode[] | null } = { current: null };
    const p = props({ view: '3d', shown3dRef });
    const { rerender } = render(<NeuralFar {...p} />);
    runFrames();
    expect(ctx().arc).not.toHaveBeenCalled();
    expect(label()).toBe('— of — vectors · Bring the map closer');
    // Its largest component: one memory of the three the figure links.
    shown3dRef.current = [NODES[0]!];
    rerender(<NeuralFar {...p} revision="synced" />);
    runFrames();
    expect(ctx().arc).toHaveBeenCalledTimes(2);
    expect(label()).toBe('1 of 1 vectors · Bring the map closer');
  });

  describe('the 3D turn', () => {
    const FIGURE = [node(1, { x: -40, z: 30 }), node(2, { x: 60, z: -10 }), node(3, { x: 5, z: 80 })];
    const turning = () => props({ view: '3d', shown3dRef: { current: FIGURE } });
    /** The x of every disc painted since the last clear, in order. */
    const xs = () => ctx().arc.mock.calls.map((c) => c[0] as number);

    it('repaints a step every FAR_FRAME_MS and no sooner, the figure turning', () => {
      render(<NeuralFar {...turning()} />);
      runFrames();
      const rest = xs();
      expect(rest).toHaveLength(2 * FIGURE.length);
      ctx().arc.mockClear();
      act(() => { vi.advanceTimersByTime(FAR_FRAME_MS - 1); });
      expect(queue).toHaveLength(0);
      act(() => { vi.advanceTimersByTime(1); });
      expect(queue).toHaveLength(1);
      runFrames();
      expect(xs()).toHaveLength(2 * FIGURE.length);
      expect(xs()).not.toEqual(rest);
      expect(label()).toBe('3 of 3 vectors · Bring the map closer');
      // And it goes on: the next step is asked for.
      act(() => { vi.advanceTimersByTime(FAR_FRAME_MS); });
      expect(queue).toHaveLength(1);
      // No breathing on top of the turn.
      expect(screen.getByTestId('neural-far-halo').hasAttribute('data-far-breathe')).toBe(false);
    });

    it('takes the pending step back when it goes', () => {
      const cancel = window.cancelAnimationFrame as unknown as Mock;
      const { unmount } = render(<NeuralFar {...turning()} />);
      runFrames();
      act(() => { vi.advanceTimersByTime(FAR_FRAME_MS); });
      expect(queue).toHaveLength(1);
      cancel.mockClear();
      unmount();
      expect(cancel).toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('stands still under reduced motion: one picture, no step, no breathing', () => {
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
      render(<NeuralFar {...turning()} />);
      runFrames();
      expect(ctx().arc).toHaveBeenCalledTimes(2 * FIGURE.length);
      act(() => { vi.advanceTimersByTime(10 * FAR_FRAME_MS); });
      expect(queue).toHaveLength(0);
      cleanup();
      render(<NeuralFar {...props()} />);
      expect(screen.getByTestId('neural-far-halo').hasAttribute('data-far-breathe')).toBe(false);
    });

    it('stops off screen, and goes on when the window comes back into view', () => {
      let seen: (entries: { isIntersecting: boolean }[]) => void = () => {};
      vi.stubGlobal('IntersectionObserver', class {
        constructor(cb: typeof seen) { seen = cb; }
        observe() {}
        disconnect() {}
      });
      render(<NeuralFar {...turning()} />);
      runFrames();
      act(() => { seen([{ isIntersecting: false }]); });
      act(() => { vi.advanceTimersByTime(10 * FAR_FRAME_MS); });
      expect(queue).toHaveLength(0);
      act(() => { seen([{ isIntersecting: true }]); });
      act(() => { vi.advanceTimersByTime(FAR_FRAME_MS); });
      expect(queue).toHaveLength(1);
    });
  });

  it('a flat map stops breathing off screen', () => {
    let seen: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: typeof seen) { seen = cb; }
      observe() {}
      disconnect() {}
    });
    render(<NeuralFar {...props()} />);
    expect(screen.getByTestId('neural-far-halo').hasAttribute('data-far-breathe')).toBe(true);
    act(() => { seen([{ isIntersecting: false }]); });
    expect(screen.getByTestId('neural-far-halo').hasAttribute('data-far-breathe')).toBe(false);
  });

  it('brings the camera to the window on a press anywhere', () => {
    render(<NeuralFar {...props()} />);
    fireEvent.click(screen.getByRole('button'));
    expect(focus).toHaveBeenCalledWith('neural-map-1');
  });

  it('on the standby screen, says the press starts the map, and starts it', () => {
    const onActivate = vi.fn();
    render(<NeuralFar {...props({ standby: true, status: 'loading', onActivate })} />);
    expect(screen.getByTestId('neural-far-state').textContent).toBe('Activate Projection');
    expect(screen.queryByTestId('neural-far-canvas')).toBeNull();
    fireEvent.click(screen.getByRole('button'));
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith('neural-map-1');
  });

  it('has a face for loading, empty and error, and never starts anything there', () => {
    const onActivate = vi.fn();
    const { rerender } = render(<NeuralFar {...props({ status: 'loading', onActivate })} />);
    expect(screen.getByTestId('neural-far-state').textContent).toBe('Loading neural graph…');
    rerender(<NeuralFar {...props({ status: 'empty', onActivate })} />);
    expect(screen.getByTestId('neural-far-state').textContent).toMatch(/^No vectors available/);
    rerender(<NeuralFar {...props({ status: 'error', onActivate })} />);
    const error = screen.getByTestId('neural-far-state');
    expect(error.textContent).toBe('IPC error. Check the terminal.');
    expect(error.style.color).toBe('var(--accent-danger-text)');
    fireEvent.click(screen.getByRole('button'));
    expect(onActivate).not.toHaveBeenCalled();
    expect(label()).toBe('IPC error. Check the terminal. · Bring the map closer');
  });
});
