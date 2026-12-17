// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraph — the constellation's cables, mounted (verification pass,
 * 2026-09-29). Each rule had its pure half tested and its wiring held by
 * nothing: the desktop backdrop keeps its figure, the constellation is
 * arranged by EVERY link above the threshold, and "inter-vault links only"
 * keeps every island's nodes on the map.
 *
 * The layout class is wrapped to record what it is built with; the links are
 * delivered through the progress channel, as main does.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';

const built = vi.hoisted(() => ({ calls: [] as { nodes: number; links: number }[] }));
vi.mock('./constellationLayout', async (importActual) => {
  const actual = await importActual<typeof import('./constellationLayout')>();
  class Recorded extends actual.ConstellationLayout {
    constructor(...args: ConstructorParameters<typeof actual.ConstellationLayout>) {
      super(...args);
      built.calls.push({ nodes: args[0].length, links: args[1].length });
    }
  }
  return { ...actual, ConstellationLayout: Recorded };
});

import NeuralGraph from './NeuralGraph';
import { GRAPH_VIEW_KEY } from './graphView';
import { DRAWER_OPEN_KEY, DRAWER_SECTIONS_KEY } from './neuralDrawerState';

function giveTheCanvasASize(w = 800, h = 600) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: w });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: h });
}

// Vault A: 1, 2, 3 — vault B: 4, 5. Links: 1-2 and 4-5 inside, 3-4 a bridge.
const NODES = [1, 2, 3, 4, 5].map(i => ({
  id: i, chronicleId: i, label: `m${i}`, spineType: 'concept', vectorDim: 'local',
  vaultId: i <= 3 ? 'vA' : 'vB', vaultName: i <= 3 ? 'A' : 'B', chars: 900,
}));
const LINKS = [
  { source: 1, target: 2, weight: 0.95, interVault: false },
  { source: 4, target: 5, weight: 0.95, interVault: false },
  { source: 3, target: 4, weight: 0.95, interVault: true },
];

describe('NeuralGraph — the constellation, wired', () => {
  let nowSpy: { mockRestore: () => void };
  let deliver: ((d: { links: typeof LINKS; progress: number; isDone: boolean }) => void) | null;
  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize();
    built.calls = [];
    deliver = null;
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue({ success: true, nodes: NODES, links: [], meta: { vaults: ['A', 'B'] } });
    (window.mnemo.neural.onLinksProgress as unknown as ReturnType<typeof vi.fn>)
      .mockImplementation((cb: typeof deliver) => { deliver = cb; return () => {}; });
  });
  afterEach(() => { cleanup(); nowSpy.mockRestore(); });

  it('keeps the figure behind the windows: the desktop backdrop is never arranged', async () => {
    localStorage.setItem(GRAPH_VIEW_KEY, '2d');
    render(<NeuralGraph background />);
    await waitFor(() => expect(deliver).not.toBeNull());
    await new Promise(r => setTimeout(r, 700));
    expect(built.calls).toHaveLength(0);
  });

  it('with "inter-vault links only": arranges by EVERY link, and keeps every island on the map', async () => {
    localStorage.setItem(GRAPH_VIEW_KEY, '2d');
    localStorage.setItem(DRAWER_OPEN_KEY, 'true');
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['render']));
    render(<NeuralGraph />);
    await waitFor(() => expect(deliver).not.toBeNull());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cross-vault only' }));
    act(() => deliver!({ links: LINKS, progress: 1, isDone: true }));
    // The population: every node of both islands (5), the drawn links: the bridge (1).
    await waitFor(() => expect(screen.getByText(/^5N · 1E/)).toBeTruthy());
    // The layout: all three links, not the one drawn.
    await waitFor(() => expect(built.calls.length).toBeGreaterThan(0), { timeout: 3000 });
    expect(built.calls[built.calls.length - 1]).toEqual({ nodes: 5, links: 3 });
  });
});
