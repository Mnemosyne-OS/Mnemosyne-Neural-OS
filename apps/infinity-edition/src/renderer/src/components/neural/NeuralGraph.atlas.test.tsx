// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraph, mounted — the seam between the view and its chrome.
 *
 * The atlas's own pieces have their tests (`graphView`, `neuralAtlas`,
 * `atlasFrame`), and every one of them was green while the HUD painted a list
 * of vault names across the top-left corner of the board — over the plots and
 * over their titles, which is the part of an atlas you are meant to read. No
 * unit could have seen it: it is a question about what the COMPONENT renders in
 * which view, and nothing had ever mounted it.
 *
 * 🪤 Two things make mounting this component possible at all, and both are worth
 * knowing before writing the next test here: the standby gate is a function of
 * `performance.now()` (under 8 s of process uptime the graph refuses to load, so
 * a test that does not pin the clock passes or fails depending on how long
 * vitest took to start), and the canvas context is the shared mock in
 * `src/test/setup.ts` — a method missing from it throws inside a rAF callback.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
// The 3D renderer is three.js on a WebGL context jsdom does not have; the HUD
// around it is what these tests read.
vi.mock('./NeuralGraphWebGL', () => ({ default: () => null }));
import NeuralGraph from './NeuralGraph';
import { GRAPH_VIEW_KEY } from './graphView';
import { resetWebGLVerdictForTests } from './webglSupport';

const VAULTS = ['Agent Memory', 'methodologie'];
const HIDDEN_VAULTS_KEY = 'mnemo:graph_hidden_vaults';

/**
 * jsdom lays nothing out, so `wrap.clientWidth` is 0 and the canvas ends up 0×0
 * — at which point the atlas frame returns without painting, and the HUD keeps
 * the text React gave it. Pinning a size is what lets a test read the numbers
 * the FRAME writes (dots, cables, plots), which is the only place the board's
 * population is observable from the DOM.
 */
function giveTheCanvasASize(w = 800, h = 600) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: w });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: h });
}

/** The HUD line the atlas frame writes: "<n>N · <n>E · <n>V". */
function hudLine(): HTMLElement {
  return screen.getByText(/N · .*E/);
}

function topologyReturns() {
  const nodes = [
    { id: 1, label: 'a memory', spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'Agent Memory', filePath: undefined, chars: 900 },
    { id: 2, label: 'another memory', spineType: 'concept', vectorDim: 'local', vaultId: 'v1', vaultName: 'Agent Memory', filePath: undefined, chars: 900 },
    { id: 3, label: 'a third', spineType: 'decision', vectorDim: 'local', vaultId: 'v2', vaultName: 'methodologie', filePath: undefined, chars: 900 },
  ];
  return { success: true, nodes, links: [], meta: { vaults: VAULTS } };
}

async function mountIn(view: '2d' | 'atlas' | '3d') {
  localStorage.setItem(GRAPH_VIEW_KEY, view);
  const utils = render(<NeuralGraph />);
  // The count is the last thing the HUD renders in every view, so it is the
  // signal that the map has loaded and this assertion is not racing it.
  await waitFor(() => expect(screen.getByText(/N · .*E/)).toBeTruthy());
  return utils;
}

describe('NeuralGraph — the HUD says different things in different views', () => {
  let nowSpy: { mockRestore: () => void };

  beforeEach(() => {
    localStorage.clear();
    // Past the boot standby gate, deterministically.
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue(topologyReturns());
  });

  afterEach(() => {
    cleanup();
    // 🪤 NOT `restoreAllMocks`: the neural mocks are the SHARED ones from
    // src/test/setup.ts, and restoring them strips the unsubscribe that
    // `onLinksProgress` is contracted to return — the component's cleanup then
    // throws on the NEXT test's unmount, nowhere near the cause.
    nowSpy.mockRestore();
  });

  it('lists the vaults over a figure, where nothing else names them', async () => {
    resetWebGLVerdictForTests({ ok: true });
    await mountIn('3d');
    for (const v of VAULTS) expect(screen.getByText(v)).toBeTruthy();
    resetWebGLVerdictForTests(undefined);
  });

  it('does NOT list them over the 2D constellation, where each cluster carries its vault name', async () => {
    await mountIn('2d');
    for (const v of VAULTS) expect(screen.queryByText(v)).toBeNull();
  });

  it('does NOT list them over the atlas, where every plot already carries its name', async () => {
    await mountIn('atlas');
    for (const v of VAULTS) expect(screen.queryByText(v)).toBeNull();
  });

  it('keeps the count in the atlas — that half is said nowhere else', async () => {
    await mountIn('atlas');
    expect(screen.getByText(/N · .*E/)).toBeTruthy();
  });
});

describe('NeuralGraph — turning a vault off, and the choice lasting', () => {
  let nowSpy: { mockRestore: () => void };

  beforeEach(() => {
    localStorage.clear();
    giveTheCanvasASize();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue(topologyReturns());
  });

  afterEach(() => {
    cleanup();
    nowSpy.mockRestore();
  });

  /** The right-click menu arrives as a window event — the canvas has no React tree. */
  function rightClickOn(node: unknown) {
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:neural-context', {
        detail: { x: 40, y: 40, node },
      }));
    });
  }

  it('offers to hide the vault a memory belongs to, and remembers it', async () => {
    await mountIn('atlas');
    rightClickOn(topologyReturns().nodes[0]);

    fireEvent.click(screen.getByRole('menuitem', { name: /Hide Agent Memory/ }));

    // The ask was persistence: the choice has to be on disk, not only on screen.
    expect(JSON.parse(localStorage.getItem(HIDDEN_VAULTS_KEY) ?? '[]')).toEqual(['v1']);
  });

  it('offers the way back from anywhere, because the plot that would offer it is gone', async () => {
    localStorage.setItem(HIDDEN_VAULTS_KEY, JSON.stringify(['v1']));
    await mountIn('atlas');

    // On empty space: no node, no plot, and the menu still has the way back.
    rightClickOn(null);
    fireEvent.click(screen.getByRole('menuitem', { name: /Show the 1 hidden vault/ }));
    expect(JSON.parse(localStorage.getItem(HIDDEN_VAULTS_KEY) ?? '[]')).toEqual([]);
  });

  it('says so when the memory it was asked to copy could not be read', async () => {
    // Rule 7. The copy used to swallow every failure, so "copied" and "your
    // clipboard still holds the last thing you copied" looked exactly alike.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    (window.mnemo.neural.getNodeContent as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ success: false, error: 'VAULT_LOCKED' });
    await mountIn('atlas');
    rightClickOn(topologyReturns().nodes[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: /Copy/i }));
    await waitFor(() => expect(
      warn.mock.calls.some(a => String(a[0]).includes('could not read the memory to copy')),
    ).toBe(true));
    warn.mockRestore();
  });

  it('copies the memory by its vault and CHRONICLE id, not by its map id', async () => {
    // Map ids are unique across vaults; chronicle ids repeat. Reading with the
    // map id fetched whichever chronicle carried that number in that vault.
    const get = window.mnemo.neural.getNodeContent as unknown as ReturnType<typeof vi.fn>;
    get.mockResolvedValueOnce({ success: true, data: { content: 'x' } });
    await mountIn('atlas');
    rightClickOn({ ...topologyReturns().nodes[2], id: 812, chronicleId: 5 });
    fireEvent.click(screen.getByRole('menuitem', { name: /Copy/i }));
    await waitFor(() => expect(get).toHaveBeenCalledWith({ vaultId: 'v2', id: 5 }));
  });

  it('does not offer the way back when nothing is hidden', async () => {
    await mountIn('atlas');
    rightClickOn(null);
    expect(screen.queryByRole('menuitem', { name: /hidden vault/ })).toBeNull();
  });

  it('stops offering the memories of a hidden vault in the search, in every view', async () => {
    // 🚨 The search offers to fly the camera to a memory. A vault the human
    // turned off is painted by NO view, so a hit from it is a result that
    // cannot be shown: picking it opened the panel while the map stayed where
    // it was — the very failure the size floor's filter exists to prevent, by
    // the other route. Live, because the list must also stop offering it while
    // the query is still in the box.
    await mountIn('atlas');
    const field = screen.getByPlaceholderText('Search a node…');
    fireEvent.change(field, { target: { value: 'memory' } });
    // Both 'Agent Memory' nodes (v1) match on their label.
    await waitFor(() => expect(screen.getByRole('button', { name: /a memory/ })).toBeTruthy());

    rightClickOn(topologyReturns().nodes[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: /Hide Agent Memory/ }));

    await waitFor(() => expect(screen.queryByRole('button', { name: /a memory/ })).toBeNull());
    expect(screen.getByText('No node found')).toBeTruthy();
  });

  it('opens with the vault still off, and its space given back to the others', async () => {
    // Painted first WITHOUT the choice, to have the number this one is compared to.
    await mountIn('atlas');
    await waitFor(() => expect(hudLine().textContent).toMatch(/·\s*2V/));
    cleanup();

    localStorage.setItem(HIDDEN_VAULTS_KEY, JSON.stringify(['v1']));
    await mountIn('atlas');
    // One plot instead of two, and the two memories of that vault gone with it:
    // the board was rebuilt without them rather than painted around a hole.
    await waitFor(() => expect(hudLine().textContent).toMatch(/^1N · 0E · 1V$/));
  });
});
