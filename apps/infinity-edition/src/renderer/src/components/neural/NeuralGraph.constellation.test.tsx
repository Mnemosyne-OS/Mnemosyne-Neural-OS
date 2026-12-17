// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraph — the 2D view is a constellation, mounted: it arranges itself
 * after the stream settles and says so while it forms. The layout, the
 * schedule and the frame are tested on their own; this holds the cable.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';
import NeuralGraph from './NeuralGraph';
import { GRAPH_VIEW_KEY } from './graphView';

function giveTheCanvasASize(w = 800, h = 600) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: w });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: h });
}

const NODES = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1, label: `m${i + 1}`, spineType: 'concept', vectorDim: 'local', vaultId: i < 6 ? 'v1' : 'v2', vaultName: i < 6 ? 'A' : 'B', chars: 900,
}));

describe('NeuralGraph 2D — the constellation', () => {
  let nowSpy: { mockRestore: () => void };
  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue({ success: true, nodes: NODES, links: [], meta: { vaults: ['A', 'B'] } });
  });
  afterEach(() => { cleanup(); nowSpy.mockRestore(); });

  it('starts arranging the 2D view once the stream settles, and says it is forming', async () => {
    // Frames are HELD: twelve nodes finish in the first 8 ms slice, and the
    // line would come and go before the assertion saw it (1 run in 3 failed).
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    localStorage.setItem(GRAPH_VIEW_KEY, '2d');
    render(<NeuralGraph />);
    await waitFor(() => expect(screen.getByText(/N · .*E/)).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('constellation-forming').textContent).toMatch(/Constellation forming · \d+ %/), { timeout: 3000 });
    raf.mockRestore();
  });

  it('does not arrange the atlas', async () => {
    localStorage.setItem(GRAPH_VIEW_KEY, 'atlas');
    render(<NeuralGraph />);
    await waitFor(() => expect(screen.getByText(/N · .*E/)).toBeTruthy());
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByTestId('constellation-forming')).toBeNull();
  });

  it('flies to a searched memory in 2D: after the jump it sits under the centre of the map', async () => {
    let queue: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { queue.push(cb); return queue.length; });
    const paint = () => { const q = queue; queue = []; act(() => { for (const cb of q) cb(20_000); }); };
    localStorage.setItem(GRAPH_VIEW_KEY, '2d');
    const { container } = render(<NeuralGraph />);
    await waitFor(() => expect(screen.getByText(/N · .*E/)).toBeTruthy());
    await waitFor(() => expect(screen.getByText(/^12N/)).toBeTruthy(), { timeout: 3000 });
    // Let the constellation form and STOP first: while it forms, the nodes move
    // between the frame that answered the search and the next one.
    await waitFor(() => expect(screen.getByTestId('constellation-forming')).toBeTruthy(), { timeout: 3000 });
    for (let i = 0; i < 20 && screen.queryByTestId('constellation-forming'); i++) paint();
    expect(screen.queryByTestId('constellation-forming')).toBeNull();
    paint();
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    act(() => { window.dispatchEvent(new CustomEvent('mnemo:neural-focus-node', { detail: { nodeId: 9 } })); });
    paint();
    fireEvent.mouseMove(canvas, { clientX: 400, clientY: 300 });
    await waitFor(() => expect(canvas.style.cursor).toBe('pointer'));
    raf.mockRestore();
  });
});
