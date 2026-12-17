// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVaultScope — the link the report was actually about.
 *
 * « je sélectionne un vault dans Vault, je clique sur chat, le vault select n'a
 * pas suivi ». This hook is what carries the pad's attention into the chat, and
 * two things in it made that sentence true: the attention was seeded from the
 * MOUNT STATE (so a chat opened after a solo saw every vault answering, since a
 * muted vault stays mounted to keep ingesting — doc 77 §7), and a weight change
 * only reached the pill one async rescan later.
 */
import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useVaultScope } from './useVaultScope';

const node = (id: string, displayName = id.toUpperCase()) => ({
  manifest: { id, displayName, type: 'DEV' }, children: [],
});

const vaultApi = () => window.mnemo.vault as unknown as {
  scanTree: Mock; getWeights: Mock;
};

beforeEach(() => {
  vaultApi().scanTree.mockResolvedValue({ success: true, nodes: [node('code'), node('notes')] });
  vaultApi().getWeights.mockResolvedValue({ success: true, weights: {} });
});

describe('useVaultScope', () => {
  it('opens on the REMEMBERED attention, not on the mount state', async () => {
    // A muted vault is mounted and ACTIVE — it just does not answer. Reading the
    // state alone showed it as answering until the human touched the pad again.
    vaultApi().getWeights.mockResolvedValue({ success: true, weights: { notes: 0 } });
    const { result } = renderHook(() => useVaultScope());
    await waitFor(() => expect(result.current.vaultList).toHaveLength(2));
    expect(result.current.weights).toEqual({ notes: 0 });
    expect(result.current.vaultList.find(v => v.id === 'notes')?.state).toBe('SUSPENDED');
    // Absent is 100: a vault the file never mentions answers.
    expect(result.current.vaultList.find(v => v.id === 'code')?.state).toBe('ACTIVE');
  });

  it('a vault the human never touched answers', async () => {
    const { result } = renderHook(() => useVaultScope());
    await waitFor(() => expect(result.current.vaultList).toHaveLength(2));
    expect(result.current.vaultList.every(v => v.state === 'ACTIVE')).toBe(true);
  });

  it('carries a solo made in the pad without waiting for the rescan', async () => {
    const { result } = renderHook(() => useVaultScope());
    await waitFor(() => expect(result.current.vaultList).toHaveLength(2));
    // Exactly what useVaultWeights broadcasts when a vault is soloed.
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:vaultWeightsChanged', {
        detail: { byId: { code: 100, notes: 0 }, byName: { CODE: 100, NOTES: 0 } },
      }));
    });
    // Synchronous on the event: the scope pill reads this to decide who answers,
    // and a round-trip of delay is a round-trip of showing the previous answer.
    expect(result.current.weights).toMatchObject({ code: 100, notes: 0 });
  });

  it('a remembered weight is read for every vault the file names', async () => {
    vaultApi().getWeights.mockResolvedValue({ success: true, weights: { notes: 40 } });
    const { result } = renderHook(() => useVaultScope());
    await waitFor(() => expect(result.current.vaultList).toHaveLength(2));
    expect(result.current.weights.notes).toBe(40);
  });

  it('a stored map that could not be READ holds no vault as a measured 100 — and says so', async () => {
    // A corrupt weights file answers success:false. Turning that into `{}`
    // seeded every mounted vault at 100 without a word — a muted MAXIMUM vault
    // answered again. Unreadable, the entry stays ABSENT: still shown as
    // answering (an absent weight reads as 100), never held as a number.
    vaultApi().getWeights.mockResolvedValue({ success: false, error: 'corrupt' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { result } = renderHook(() => useVaultScope());
      await waitFor(() => expect(result.current.vaultList).toHaveLength(2));
      expect(result.current.weights).toEqual({});
      expect(result.current.vaultList.every(v => v.state === 'ACTIVE')).toBe(true);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('unreadable'), 'corrupt');
    } finally {
      warn.mockRestore();
    }
  });
});

// Doc 135 §6.6.5: the scope is one of the three screens that list Memory Packs
// (opt-in); without the option no pack could ever be ticked (verification 06/10, M168).
describe('useVaultScope — Memory Packs', () => {
  it('asks the vault list WITH the packs', async () => {
    renderHook(() => useVaultScope());
    await waitFor(() => expect(vaultApi().scanTree).toHaveBeenCalledWith({ withKnowledge: true }));
  });
});

describe('useVaultScope — the tree', () => {
  it('🚨 each vault carries its parent from its POSITION in the tree (« all COURS »)', async () => {
    vaultApi().scanTree.mockResolvedValue({
      success: true,
      nodes: [{ manifest: { id: 'cours', displayName: 'COURS', type: 'RESEARCH' }, children: [node('stats')] }],
    });
    const { result } = renderHook(() => useVaultScope());
    await waitFor(() => expect(result.current.vaultList).toHaveLength(2));
    expect(result.current.vaultList.map(x => [x.id, x.parentId])).toEqual([['cours', null], ['stats', 'cours']]);
  });
});
