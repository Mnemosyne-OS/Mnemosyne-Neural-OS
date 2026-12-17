// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNeuralGraphAttention — the map's end of the attention channel, exercised
 * through the real hook rather than through the pure decision alone.
 *
 * `neuralVaultWeights.test.ts` proves the RULE. This file proves the CABLE:
 * every piece of the old code was individually defensible, and the defect only
 * existed in the wiring — a broadcast the map could not read was turned into an
 * empty weight map and assigned as truth, which reads downstream as "no vault
 * filter at all" and silently un-mutes every vault the human had muted.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useNeuralGraph } from './useNeuralGraph';

/** The attention as `lib/vaultAttention` broadcasts it. */
function broadcast(detail: { byId?: Record<string, number>; byName?: Record<string, number> }) {
  window.dispatchEvent(new CustomEvent('mnemo:vaultWeightsChanged', { detail }));
}

/** Mounts the hook and lets its topology fetch settle, so the assertions below
 *  are not racing the mount effect (and the suite stays quiet). */
async function mount() {
  const rendered = renderHook(() => useNeuralGraph());
  await act(async () => { await Promise.resolve(); });
  return rendered;
}

describe('useNeuralGraph — attention broadcasts', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('applies a byName broadcast (the Vaults pad and the chat scope pill)', async () => {
    const { result } = await mount();

    act(() => broadcast({ byId: { 'uuid-notes': 0 }, byName: { Notes: 0, Code: 100 } }));

    expect(result.current.vaultWeights).toEqual({ Notes: 0, Code: 100 });
  });

  it('does NOT clear a standing mute when a byId-only broadcast arrives', async () => {
    const { result } = await mount();

    // 1. The human mutes "Notes" from the Vaults pad — byName travels, applied.
    act(() => broadcast({ byId: { 'uuid-notes': 0 }, byName: { Notes: 0, Code: 100 } }));
    expect(result.current.vaultWeights.Notes).toBe(0);

    // 2. The human then moves a slider in Settings > Vaults, whose emitter sent
    //    byId alone. The map cannot key a manifest UUID against a node's
    //    WorkspaceId path — so it must keep what it has, not wipe it.
    act(() => broadcast({ byId: { 'uuid-notes': 0, 'uuid-code': 60 } }));

    expect(result.current.vaultWeights).toEqual({ Notes: 0, Code: 100 });
    // The vault filter is `Object.keys(vaultWeights).length > 0` at every draw
    // site, so an empty map is the exact shape of the bug: not one lost weight,
    // the whole filter switched off.
    expect(Object.keys(result.current.vaultWeights).length).toBeGreaterThan(0);
  });

  it('says out loud that it ignored a broadcast it could not read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = await mount();

    act(() => broadcast({ byId: { 'uuid-notes': 0 } }));

    expect(result.current.vaultWeights).toEqual({});
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('[NeuralGraph]'),
      expect.stringContaining('byId only'),
    );
  });

  it('honours byName:{} as a deliberate clear', async () => {
    const { result } = await mount();

    act(() => broadcast({ byName: { Notes: 0 } }));
    expect(result.current.vaultWeights).toEqual({ Notes: 0 });

    act(() => broadcast({ byName: {} }));
    expect(result.current.vaultWeights).toEqual({});
  });
});
