// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNeuralGraph — a figure's settings do not reach the 2D constellation.
 *
 * The seed / family / expansion morph re-places every node on the FIGURE. In
 * 2D the arrangement is the constellation's (useConstellation): a preset loaded
 * there (it carries an expansion) must not blot the constellation out with a
 * figure. In 3D the same change does move the nodes — the control case.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useNeuralGraph } from './useNeuralGraph';
import { GRAPH_VIEW_KEY } from './graphView';
import { resetWebGLVerdictForTests } from './webglSupport';

const NODES = [1, 2, 3, 4].map(i => ({
  id: i, chronicleId: i, label: `m${i}`, spineType: 'concept', vectorDim: 'local', vaultId: 'v', vaultName: 'V', chars: 10,
}));

describe('useNeuralGraph — the figure morph and the 2D constellation', () => {
  let nowSpy: { mockRestore: () => void };
  beforeEach(() => {
    localStorage.clear();
    nowSpy = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    resetWebGLVerdictForTests({ ok: true });
    (window.mnemo.neural.getTopologyMap as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValue({ success: true, nodes: NODES, links: [], meta: { vaults: ['V'] } });
  });
  afterEach(() => { nowSpy.mockRestore(); resetWebGLVerdictForTests(undefined); });

  async function positionsAfterExpansion(view: '2d' | '3d'): Promise<{ before: number[]; after: number[] }> {
    localStorage.setItem(GRAPH_VIEW_KEY, view);
    const { result } = renderHook(() => useNeuralGraph());
    await waitFor(() => expect(result.current.allNodesRef.current.length).toBe(4));
    const before = result.current.allNodesRef.current.map(n => n.x);
    act(() => result.current.handleExpansionScaleChange(3));
    await new Promise(r => setTimeout(r, 50));
    const after = result.current.allNodesRef.current.map(n => n.x);
    return { before, after };
  }

  it('moves the nodes of a figure (3D)', async () => {
    const { before, after } = await positionsAfterExpansion('3d');
    expect(after).not.toEqual(before);
  });

  it('leaves the 2D constellation where it is', async () => {
    const { before, after } = await positionsAfterExpansion('2d');
    expect(after).toEqual(before);
  });
});
