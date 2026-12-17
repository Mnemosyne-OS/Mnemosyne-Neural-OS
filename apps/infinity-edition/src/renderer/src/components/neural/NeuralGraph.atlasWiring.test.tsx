// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraph — the atlas's wiring, mounted (doc 37, verification pass of
 * 2026-09-28).
 *
 * Every rule here had its pure half tested and its cable in the component held
 * by nothing: the search against what the frame paints, the chip that enters
 * the atlas, the right-click inside a plot, the layout keyed on the whole
 * streamed population. Same harness as NeuralGraph.atlas.test.tsx (pinned
 * clock, sized canvas, shared neural mocks).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
import NeuralGraph from './NeuralGraph';
import { GRAPH_VIEW_KEY } from './graphView';
import { layoutAtlas, fitRect } from './neuralAtlas';

function giveTheCanvasASize(w = 800, h = 600) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: w });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: h });
}

const NODES = [
  { id: 1, label: 'a memory', spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'Agent Memory', filePath: undefined, chars: 900 },
  { id: 2, label: 'another memory', spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'Agent Memory', filePath: undefined, chars: 900 },
  { id: 3, label: 'a third', spineType: 'decision', vectorDim: 'local', vaultId: 'v2', vaultName: 'methodologie', filePath: undefined, chars: 900 },
];

function topologyReturns() {
  return { success: true, nodes: NODES, links: [], meta: { vaults: ['Agent Memory', 'methodologie'] } };
}

async function mountIn(view: '2d' | 'atlas') {
  localStorage.setItem(GRAPH_VIEW_KEY, view);
  const utils = render(<NeuralGraph />);
  await waitFor(() => expect(screen.getByText(/N · .*E/)).toBeTruthy());
  return utils;
}

function search(q: string) {
  fireEvent.change(screen.getByPlaceholderText('Search a node…'), { target: { value: q } });
}

describe('NeuralGraph atlas — the search offers only what the board paints', () => {
  let nowSpy: { mockRestore: () => void };
  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue(topologyReturns());
  });
  afterEach(() => { cleanup(); nowSpy.mockRestore(); });

  it('does not offer a memory the size floor holds back', async () => {
    localStorage.setItem('mnemo:graph_atlas_min_chars', '1000');
    await mountIn('atlas');
    await waitFor(() => expect(screen.getByText(/N · .*E/).textContent).toMatch(/^0N/));
    search('memory');
    await waitFor(() => expect(screen.getByText('No node found')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /a memory/ })).toBeNull();
  });

  it('does not offer a memory of a vault the attention muted', async () => {
    await mountIn('atlas');
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:vaultWeightsChanged', {
        detail: { byName: { 'Agent Memory': 0, methodologie: 100 } },
      }));
    });
    // The board answers: the two dots of the muted vault leave the picture.
    await waitFor(() => expect(screen.getByText(/N · .*E/).textContent).toMatch(/^1N/));
    search('memory');
    await waitFor(() => expect(screen.getByText('No node found')).toBeTruthy());
  });

  it('does not offer a memory of a vault the attention muted, in 2D either', async () => {
    await mountIn('2d');
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:vaultWeightsChanged', {
        detail: { byName: { 'Agent Memory': 0, methodologie: 100 } },
      }));
    });
    search('memory');
    await waitFor(() => expect(screen.getByText('No node found')).toBeTruthy());
  });

  it('does not offer a memory of a kind hidden in the legend', async () => {
    localStorage.setItem('mnemo:graph_hidden_spines', JSON.stringify(['CONCEPT']));
    await mountIn('atlas');
    await waitFor(() => expect(screen.getByText(/N · .*E/).textContent).toMatch(/^1N/));
    search('memory');
    await waitFor(() => expect(screen.getByText('No node found')).toBeTruthy());
  });
});

describe('NeuralGraph atlas — the gestures that reach it', () => {
  let nowSpy: { mockRestore: () => void };
  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue(topologyReturns());
  });
  afterEach(() => { cleanup(); nowSpy.mockRestore(); });

  it('raises the stored limit to the floor when the chip switches to the atlas', async () => {
    localStorage.setItem('mnemo:graph_node_limit', '400');
    await mountIn('2d');
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    expect(localStorage.getItem(GRAPH_VIEW_KEY)).toBe('atlas');
    expect(localStorage.getItem('mnemo:graph_node_limit')).toBe('1200');
  });

  // Entering the atlas once asks main for ONE topology, at the new limit — not
  // one at the old limit now and a second when the 450 ms debounce lands.
  it('asks main for one topology when the chip enters the atlas, at the floor', async () => {
    localStorage.setItem('mnemo:graph_node_limit', '400');
    await mountIn('2d');
    const fetch = window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>;
    const before = fetch.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    await new Promise(r => setTimeout(r, 700));
    const after = fetch.mock.calls.slice(before);
    expect(after.length).toBe(1);
    expect(JSON.stringify(after[0])).toContain('1200');
  });

  it('offers to hide the vault of a plot on a right-click on empty space inside it', async () => {
    await mountIn('atlas');
    // The same layout and the same fit the component computed (both pure).
    const layout = layoutAtlas(NODES);
    const cam = fitRect(layout.board, 800, 600);
    const plot = layout.plots.find(p => p.vaultId === 'v2')!;
    const wx = plot.x + plot.w / 2;
    const wy = plot.y + plot.headerH + (plot.h - plot.headerH) * 0.9; // body, below the last dot row
    const sx = cam.x + wx * cam.scale;
    const sy = cam.y + wy * cam.scale;
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:neural-context', { detail: { x: sx, y: sy, node: null } }));
    });
    expect(screen.getByRole('menuitem', { name: /Hide methodologie/ })).toBeTruthy();
  });

  // Where a plot WAS, nothing answers once its vault leaves the board: the
  // layout no longer holds it (a hit test on a reserved rectangle would offer
  // to hide a vault nobody can see).
  function whereThePlotOf(vaultId: string) {
    const layout = layoutAtlas(NODES);
    const cam = fitRect(layout.board, 800, 600);
    const plot = layout.plots.find(p => p.vaultId === vaultId)!;
    return {
      x: cam.x + (plot.x + plot.w / 2) * cam.scale,
      y: cam.y + (plot.y + plot.headerH + (plot.h - plot.headerH) * 0.9) * cam.scale,
    };
  }

  it('gives the space of a vault the attention muted back to the others', async () => {
    await mountIn('atlas');
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:vaultWeightsChanged', {
        detail: { byName: { 'Agent Memory': 0, methodologie: 100 } },
      }));
    });
    await waitFor(() => expect(screen.getByText(/N · .*E/).textContent).toMatch(/^1N/));
    const at = whereThePlotOf('v1');
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:neural-context', { detail: { x: at.x, y: at.y, node: null } }));
    });
    expect(screen.queryByRole('menuitem', { name: /Hide Agent Memory/ })).toBeNull();
  });

  it('gives the space of a hidden vault back to the others', async () => {
    localStorage.setItem('mnemo:graph_hidden_vaults', JSON.stringify(['v1']));
    await mountIn('atlas');
    const at = whereThePlotOf('v1');
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:neural-context', { detail: { x: at.x, y: at.y, node: null } }));
    });
    expect(screen.queryByRole('menuitem', { name: /Hide Agent Memory/ })).toBeNull();
  });

  it('keeps a preset loaded in the atlas at the floor', async () => {
    localStorage.setItem('mnemo:graph_drawer_sections', JSON.stringify(['presets']));
    const { container } = await mountIn('atlas');
    const select = container.querySelector('select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'default-helix' } }); // carries 600
    expect(localStorage.getItem('mnemo:graph_node_limit')).toBe('1200');
  });

  it('shows a hand over the title of a plot, where a click frames the vault', async () => {
    const { container } = await mountIn('atlas');
    const layout = layoutAtlas(NODES);
    const cam = fitRect(layout.board, 800, 600);
    const plot = layout.plots.find(p => p.vaultId === 'v2')!;
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    fireEvent.mouseMove(canvas, {
      clientX: cam.x + (plot.x + plot.w / 2) * cam.scale,
      clientY: cam.y + (plot.y + plot.headerH / 2) * cam.scale,
    });
    expect(canvas.style.cursor).toBe('pointer');
    fireEvent.mouseMove(canvas, { clientX: 1, clientY: 1 });
    expect(canvas.style.cursor).toBe('crosshair');
  });

  it('lays out a streamed batch of unlinked nodes — the layout follows the whole population', async () => {
    // Twelve nodes = two batches of ten and two. The links arrive between the
    // two batches (the mock answers the subscription synchronously, which runs
    // after batch one is streamed and before batch two fires 30 ms later), so
    // `nodeCount` (linked only) is already 2 when the last two unlinked nodes
    // land — a layout keyed on it would never place them.
    const twelve = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1, label: `mem ${i + 1}`, spineType: 'concept', vectorDim: 'local',
      vaultId: 'v1', vaultName: 'Agent Memory', filePath: undefined, chars: 900,
    }));
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue({ success: true, nodes: twelve, links: [], meta: { vaults: ['Agent Memory'] } });
    const onLinks = window.mnemo.neural.onLinksProgress as unknown as ReturnType<typeof vi.fn>;
    const previous = onLinks.getMockImplementation();
    onLinks.mockImplementation((cb: (d: unknown) => void) => {
      cb({ links: [{ source: 1, target: 2, weight: 0.95, interVault: false }], progress: 1, isDone: true });
      return () => {};
    });
    try {
      await mountIn('atlas');
      await waitFor(() => expect(screen.getByText(/N · .*E/).textContent).toMatch(/^12N · 1E/), { timeout: 3000 });
    } finally {
      onLinks.mockImplementation(previous as never);
    }
  });
});
