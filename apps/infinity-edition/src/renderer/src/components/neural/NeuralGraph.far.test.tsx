// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraph from across the board (doc 59 §6.14), mounted.
 *
 * The far view's picture is tested on its own (neuralFarPicture, NeuralFar). This
 * file holds the cable in the component: the dots show over a map that stays
 * mounted, the canvas painter stops while they show and starts again on
 * return, the 3D renderer is paused rather than taken down, the standby screen
 * starts from afar, and a map with no window (the backdrop) never goes far.
 * Same harness as the GPU layer tests.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';

const far = vi.hoisted(() => ({ value: true }));
vi.mock('../../hooks/useFarView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useFarView')>()),
  useFarView: () => far.value,
}));

/** How many frames the canvas painter drew (it still draws them, for real). */
const painter = vi.hoisted(() => ({ frames: 0 }));
vi.mock('./neuralGraphFrame', async (importOriginal) => {
  const real = await importOriginal<typeof import('./neuralGraphFrame')>();
  return {
    ...real,
    drawNeuralFrame: (env: Parameters<typeof real.drawNeuralFrame>[0]) => {
      painter.frames++;
      real.drawNeuralFrame(env);
    },
  };
});

/** The same for the atlas, which has its own painter on the same loop. */
const atlasPainter = vi.hoisted(() => ({ frames: 0 }));
vi.mock('./atlasFrame', async (importOriginal) => {
  const real = await importOriginal<typeof import('./atlasFrame')>();
  return {
    ...real,
    drawAtlasFrame: (env: Parameters<typeof real.drawAtlasFrame>[0]) => {
      atlasPainter.frames++;
      return real.drawAtlasFrame(env);
    },
  };
});

/**
 * What the 3D renderer was handed, and how many times it was mounted. Like the
 * real one, it says what it draws after its filter pass: here its "largest
 * component" is the first memory alone, so a far view that read the figure's
 * population instead would count two.
 */
const renderer3d = vi.hoisted(() => ({ paused: [] as (boolean | undefined)[], mounts: 0 }));
vi.mock('./NeuralGraphWebGL', async () => {
  const { useEffect } = await import('react');
  return {
    default: function WebGLStandIn(p: { paused?: boolean; nodes: unknown[]; onShown?: (n: unknown[]) => void }) {
      renderer3d.paused.push(p.paused);
      useEffect(() => { renderer3d.mounts++; }, []);
      const { nodes, onShown } = p;
      useEffect(() => { onShown?.(nodes.slice(0, 1)); }, [nodes, onShown]);
      return null;
    },
  };
});

import NeuralGraph from './NeuralGraph';
import { GRAPH_VIEW_KEY } from './graphView';
import { resetWebGLVerdictForTests } from './webglSupport';
import { WIDGET_FOCUS_EVENT } from '../canvas/canvasPan';

const ID = 'neural-map-1';
const FAR_NAME = /vectors · Bring the map closer$/;

const NODES = [
  { id: 1, label: 'a memory', spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'A', chars: 900 },
  { id: 2, label: 'another', spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'A', chars: 900 },
];

function giveTheCanvasASize(w = 800, h = 600) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: w });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: h });
}

/** A queued rAF (jsdom never fires one) and a way to paint what is queued. */
function queuedFrames() {
  let queue: FrameRequestCallback[] = [];
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { queue.push(cb); return queue.length; });
  const caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  return {
    paint(n = 3) {
      for (let i = 0; i < n; i++) {
        const q = queue; queue = [];
        act(() => { for (const cb of q) cb(20_000 + i * 16); });
      }
    },
    restore() { raf.mockRestore(); caf.mockRestore(); },
  };
}

const topology = () => window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>;

describe('NeuralGraph — the far view', () => {
  let nowSpy: { mockReturnValue: (v: number) => unknown; mockRestore: () => void };
  let frames: ReturnType<typeof queuedFrames>;
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(GRAPH_VIEW_KEY, '2d');
    giveTheCanvasASize();
    far.value = true;
    painter.frames = 0;
    atlasPainter.frames = 0;
    renderer3d.paused = [];
    renderer3d.mounts = 0;
    // Mounted past the boot standby window (8 s).
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    frames = queuedFrames();
    // The canvas painter, not the GPU layer: jsdom has no WebGL.
    resetWebGLVerdictForTests({ ok: false, reason: 'none' });
    topology().mockClear();
    topology().mockResolvedValue({ success: true, nodes: NODES, links: [{ source: 1, target: 2, weight: 0.9 }], meta: { vaults: ['A'] } });
  });
  afterEach(() => {
    cleanup();
    nowSpy.mockRestore();
    frames.restore();
    resetWebGLVerdictForTests(undefined);
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
  });

  it('shows the dots over the map, which stays mounted, and the canvas painter does not run', async () => {
    render(<NeuralGraph widgetId={ID} />);
    await waitFor(() => expect(screen.getByTestId('neural-far-canvas')).toBeTruthy());
    frames.paint();
    expect(painter.frames).toBe(0);
    expect(screen.getByRole('button', { name: FAR_NAME }).getAttribute('title')).toBe('2 of 2 vectors · Bring the map closer');
    // The map's own canvas is still there under the far view, with its camera and its layout.
    expect(document.querySelectorAll('canvas').length).toBeGreaterThan(1);
  });

  it('the atlas (the default view) lays its board out from afar, though its painter never ran', async () => {
    localStorage.removeItem(GRAPH_VIEW_KEY);
    const { rerender } = render(<NeuralGraph widgetId={ID} />);
    await waitFor(() => expect(screen.getByTestId('neural-far-canvas')).toBeTruthy());
    frames.paint();
    expect(screen.getByRole('button', { name: FAR_NAME }).getAttribute('title')).toBe('2 of 2 vectors · Bring the map closer');
    expect(atlasPainter.frames).toBe(0);
    // Back near, the atlas painter runs: the count above is not a painter that never could.
    far.value = false;
    rerender(<NeuralGraph widgetId={ID} />);
    frames.paint();
    expect(atlasPainter.frames).toBeGreaterThan(0);
  });

  it('starts the canvas painter again when the board comes back close', async () => {
    const { rerender } = render(<NeuralGraph widgetId={ID} />);
    await waitFor(() => expect(screen.getByTestId('neural-far-canvas')).toBeTruthy());
    frames.paint();
    expect(painter.frames).toBe(0);
    far.value = false;
    rerender(<NeuralGraph widgetId={ID} />);
    expect(screen.queryByTestId('neural-far')).toBeNull();
    frames.paint();
    expect(painter.frames).toBeGreaterThan(0);
  });

  it('a press brings the camera to the window', async () => {
    const trips: unknown[] = [];
    const onTrip = (e: Event) => trips.push((e as CustomEvent<{ id: string }>).detail.id);
    window.addEventListener(WIDGET_FOCUS_EVENT, onTrip);
    render(<NeuralGraph widgetId={ID} />);
    await waitFor(() => expect(screen.getByTestId('neural-far-canvas')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: FAR_NAME }));
    window.removeEventListener(WIDGET_FOCUS_EVENT, onTrip);
    expect(trips).toEqual([ID]);
  });

  it('pauses the 3D renderer from afar instead of taking it down, and paints what it draws', async () => {
    resetWebGLVerdictForTests({ ok: true });
    localStorage.setItem(GRAPH_VIEW_KEY, '3d');
    const { rerender } = render(<NeuralGraph widgetId={ID} />);
    await waitFor(() => expect(renderer3d.paused.length).toBeGreaterThan(0));
    expect(renderer3d.paused.at(-1)).toBe(true);
    await waitFor(() => expect(screen.getByTestId('neural-far-canvas')).toBeTruthy());
    frames.paint();
    expect(screen.getByRole('button', { name: FAR_NAME }).getAttribute('title')).toBe('1 of 1 vectors · Bring the map closer');
    far.value = false;
    rerender(<NeuralGraph widgetId={ID} />);
    expect(renderer3d.paused.at(-1)).toBe(false);
    expect(renderer3d.mounts).toBe(1);
  });

  it('on the standby screen, fetches nothing from afar until the press, which starts the map', async () => {
    // Mounted inside the boot window: the standby screen, no fetch yet.
    nowSpy.mockReturnValue(0);
    render(<NeuralGraph widgetId={ID} />);
    expect(screen.getByTestId('neural-far-state').textContent).toBe('Activate Projection');
    await act(async () => { await Promise.resolve(); });
    expect(topology()).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Activate Projection · Bring the map closer' }));
    await waitFor(() => expect(topology()).toHaveBeenCalled());
  });

  it('never goes far without a window: no id, or the desktop backdrop', async () => {
    const { unmount } = render(<NeuralGraph background widgetId={ID} />);
    await waitFor(() => expect(topology()).toHaveBeenCalled());
    expect(screen.queryByTestId('neural-far')).toBeNull();
    unmount();

    render(<NeuralGraph />);
    await waitFor(() => expect(screen.getByText(/N · .*E/)).toBeTruthy());
    expect(screen.queryByTestId('neural-far')).toBeNull();
    frames.paint();
    expect(painter.frames).toBeGreaterThan(0);
  });
});
