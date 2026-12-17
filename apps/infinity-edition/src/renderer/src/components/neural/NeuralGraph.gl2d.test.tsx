// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraph — the 2D view's GPU layer, mounted.
 *
 * The pieces are tested on their own (glFrameBuffers packs, neuralGraphFrame
 * hands over). This file holds the cable in the component: the layer is made
 * on the second canvas when the session can draw WebGL, the frames reach it,
 * and a layer that cannot start drops the map back to the canvas painter
 * instead of leaving a blank board. Same harness as the atlas wiring tests.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';

const layerDraw = vi.fn();
const layerDispose = vi.fn();
const createLayer = vi.fn();
vi.mock('./neuralGL2d', () => ({ createGL2dLayer: (...a: unknown[]) => createLayer(...a) }));

import NeuralGraph from './NeuralGraph';
import { GRAPH_VIEW_KEY } from './graphView';
import { getWebGLVerdict, resetWebGLVerdictForTests } from './webglSupport';

function giveTheCanvasASize(w = 800, h = 600) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: w });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: h });
}

const NODES = [
  { id: 1, label: 'a memory', spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'A', chars: 900 },
  { id: 2, label: 'another', spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'A', chars: 900 },
];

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

describe('NeuralGraph 2D — the GPU layer', () => {
  let nowSpy: { mockRestore: () => void };
  let frames: ReturnType<typeof queuedFrames>;
  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    frames = queuedFrames();
    layerDraw.mockReset(); layerDispose.mockReset(); createLayer.mockReset();
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue({ success: true, nodes: NODES, links: [{ source: 1, target: 2, weight: 0.9 }], meta: { vaults: ['A'] } });
  });
  afterEach(() => { cleanup(); nowSpy.mockRestore(); frames.restore(); resetWebGLVerdictForTests(undefined); });

  async function mount2d() {
    localStorage.setItem(GRAPH_VIEW_KEY, '2d');
    const utils = render(<NeuralGraph />);
    await waitFor(() => expect(screen.getByText(/N · .*E/)).toBeTruthy());
    return utils;
  }

  it('draws the 2D frames through the layer on a machine that has WebGL', async () => {
    resetWebGLVerdictForTests({ ok: true });
    createLayer.mockImplementation(() => ({ draw: layerDraw, dispose: layerDispose }));
    await mount2d();
    await waitFor(() => expect(createLayer).toHaveBeenCalled());
    const canvas = createLayer.mock.calls[0]![0] as HTMLCanvasElement;
    expect(screen.getByTestId('neural-gl2d').contains(canvas)).toBe(true);
    frames.paint();
    expect(layerDraw).toHaveBeenCalled();
  });

  it('never makes the layer on a machine without WebGL', async () => {
    resetWebGLVerdictForTests({ ok: false, reason: 'none' });
    await mount2d();
    frames.paint();
    expect(createLayer).not.toHaveBeenCalled();
    expect(screen.queryByTestId('neural-gl2d')).toBeNull();
  });

  it('drops back to the canvas painter when the layer cannot start', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: true });
    createLayer.mockReturnValue(null);
    await mount2d();
    await waitFor(() => expect(getWebGLVerdict()).toEqual({ ok: false, reason: 'error' }));
    await waitFor(() => expect(screen.queryByTestId('neural-gl2d')).toBeNull());
    err.mockRestore();
  });

  it('drops back when the GPU loses the context later, and gives the layer back', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: true });
    let onLost: () => void = () => {};
    createLayer.mockImplementation((_c: unknown, lost: () => void) => { onLost = lost; return { draw: layerDraw, dispose: layerDispose }; });
    await mount2d();
    await waitFor(() => expect(createLayer).toHaveBeenCalled());
    act(() => onLost());
    await waitFor(() => expect(screen.queryByTestId('neural-gl2d')).toBeNull());
    expect(layerDispose).toHaveBeenCalled();
    err.mockRestore();
  });

  // 🪤 2026-09-29, first launch: the layer's canvas was kept in the JSX. A
  // reload of the map (the ↻ button, the node slider, a preset) takes the
  // status out of 'ready' and back, the effect ran again on that same canvas,
  // got back the context the first dispose had LOST, failed in the shaders,
  // and the session's verdict turned to 'error' — the 3D view greyed out on a
  // machine whose GPU was fine. The fake layer below refuses a canvas that
  // already gave its context back, exactly as the browser does.
  it('survives a reload: every layer gets a fresh canvas, and the GPU is not blamed', async () => {
    resetWebGLVerdictForTests({ ok: true });
    const lost = new WeakSet<HTMLCanvasElement>();
    const canvases: HTMLCanvasElement[] = [];
    createLayer.mockImplementation((c: HTMLCanvasElement) => {
      canvases.push(c);
      if (lost.has(c)) return null;
      return { draw: layerDraw, dispose: () => { lost.add(c); layerDispose(); } };
    });
    await mount2d();
    await waitFor(() => expect(createLayer).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: '↻ Reload' }));
    await waitFor(() => expect(createLayer).toHaveBeenCalledTimes(2));

    expect(canvases[1]).not.toBe(canvases[0]);
    expect(getWebGLVerdict()).toEqual({ ok: true });
    // Only the live layer's canvases are left in the host: its background and its GPU canvas.
    const left = screen.getByTestId('neural-gl2d').querySelectorAll('canvas');
    expect(left).toHaveLength(2);
    expect(left[1]).toBe(canvases[1]);
  });
});
