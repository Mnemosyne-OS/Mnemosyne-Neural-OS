// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVaultWeights.test.ts — the attention the human gave each vault.
 *
 * These numbers ARE the retrieval scope: every change is pushed to the core
 * engine and broadcast, because the neural map and the RAG read the same
 * values. A weight that only moved in the Pad would be a lie told by one panel.
 *
 * The one under test here is `soloVault`, the action behind the distance
 * view's switch — one vault answering, every other silent.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { useVaultWeights } from './useVaultWeights';
import type { VaultNode } from '../vaultTypes';

function node(id: string, children: VaultNode[] = []): VaultNode {
  return {
    manifest: {
      id,
      displayName: id,
      type: 'CUSTOM',
      absolutePath: `C:/vaults/${id}`,
      permissions: { protection: 'NORMAL' },
      docWatchTargets: [],
    },
    children,
    depth: 0,
  };
}

const NODES = [node('dev'), node('perso'), node('research')];

/** The hook keeps the map in its caller's state, exactly as the Pad does. */
function mount(nodes = NODES) {
  return renderHook(() => {
    const [weights, setWeights] = useState<Record<string, number>>({});
    return { weights, ...useVaultWeights({ nodes, weights, setWeights }) };
  });
}

function weightsApi() {
  return (window as unknown as {
    mnemo: { vault: { setWeights: ReturnType<typeof vi.fn>; getWeights: ReturnType<typeof vi.fn> } };
  }).mnemo.vault;
}

beforeEach(() => {
  vi.clearAllMocks();
  weightsApi().getWeights.mockResolvedValue({ success: true, weights: {} });
});

afterEach(() => { vi.clearAllMocks(); });

describe('useVaultWeights — seeding', () => {
  it('starts every vault it has never been told about at full attention', async () => {
    const { result } = mount();
    // The stored map lands one tick later; the tree seeds the rest at 100.
    await act(async () => { await Promise.resolve(); });
    expect(result.current.weights).toEqual({ dev: 100, perso: 100, research: 100 });
    expect(result.current.activeCount).toBe(3);
    expect(result.current.totalCount).toBe(3);
  });

  it('takes the weights that were actually stored', async () => {
    weightsApi().getWeights.mockResolvedValue({ success: true, weights: { perso: 0 } });
    const { result } = mount();
    await act(async () => { await Promise.resolve(); });
    // A muted vault must come back muted: the Pad used to assume 100 on every
    // mount, so the setting disagreed with itself after a restart.
    expect(result.current.weights['perso']).toBe(0);
    expect(result.current.weights['dev']).toBe(100);
    expect(result.current.activeCount).toBe(2);
  });

  it('a stored map that could not be READ seeds nothing — and says so', async () => {
    // A corrupt weights file answers success:false. Turning that into `{}`
    // put every vault at 100: a muted MAXIMUM vault woke up, and the next
    // slider move wrote that 100 to disk.
    weightsApi().getWeights.mockResolvedValue({ success: false, error: 'Unexpected token' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { result } = mount();
      await act(async () => { await Promise.resolve(); });
      expect(result.current.weights).toEqual({});
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('unreadable'), 'Unexpected token');
    } finally {
      warn.mockRestore();
    }
  });

  it('a read that threw seeds nothing either', async () => {
    weightsApi().getWeights.mockRejectedValue(new Error('IPC down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { result } = mount();
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(result.current.weights).toEqual({});
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe('useVaultWeights — soloVault', () => {
  it('puts one vault at 100 and every other at 0', async () => {
    const { result } = mount();
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.soloVault('perso'); });
    expect(result.current.weights).toEqual({ dev: 0, perso: 100, research: 0 });
  });

  it('pushes the new map to the core engine, not only to the panel', async () => {
    const { result } = mount();
    await act(async () => { await Promise.resolve(); });
    weightsApi().setWeights.mockClear();

    act(() => { result.current.soloVault('dev'); });
    expect(weightsApi().setWeights).toHaveBeenCalledWith({ dev: 100, perso: 0, research: 0 });
  });

  it('tells the rest of the app, so the map and the RAG move with it', async () => {
    const heard: Array<Record<string, number>> = [];
    const listener = (e: Event) => heard.push((e as CustomEvent<{ byId: Record<string, number> }>).detail.byId);
    window.addEventListener('mnemo:vaultWeightsChanged', listener);
    const { result } = mount();
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.soloVault('research'); });
    window.removeEventListener('mnemo:vaultWeightsChanged', listener);
    expect(heard.at(-1)).toEqual({ dev: 0, perso: 0, research: 100 });
  });

  it('names a vault the map has not seeded yet rather than dropping it', async () => {
    // Soloing a vault absent from the current map would otherwise broadcast a
    // map that does not mention it at all — every vault silent, including the
    // one that was just chosen.
    const { result } = mount();
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.soloVault('brand-new'); });
    expect(result.current.weights['brand-new']).toBe(100);
    expect(result.current.weights['dev']).toBe(0);
  });
});

describe('useVaultWeights — the two sweeps', () => {
  it('brings every vault back to full attention', async () => {
    const { result } = mount();
    await act(async () => { await Promise.resolve(); });
    act(() => { result.current.soloVault('perso'); });

    act(() => { result.current.resetAll(); });
    expect(result.current.weights).toEqual({ dev: 100, perso: 100, research: 100 });
  });

  it('silences every vault', async () => {
    const { result } = mount();
    await act(async () => { await Promise.resolve(); });

    act(() => { result.current.muteAll(); });
    expect(result.current.weights).toEqual({ dev: 0, perso: 0, research: 0 });
    expect(result.current.activeCount).toBe(0);
  });

  it('keeps its actions stable, so a memoised consumer can hold', async () => {
    // The distance view is memoised and the Pad re-renders on three telemetry
    // polls: a new identity per render would defeat that memo.
    const { result, rerender } = mount();
    await act(async () => { await Promise.resolve(); });
    const before = {
      solo: result.current.soloVault,
      all: result.current.resetAll,
      mute: result.current.muteAll,
    };
    rerender();
    expect(result.current.soloVault).toBe(before.solo);
    expect(result.current.resetAll).toBe(before.all);
    expect(result.current.muteAll).toBe(before.mute);
  });
});
