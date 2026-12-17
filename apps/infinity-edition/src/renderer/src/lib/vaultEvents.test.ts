// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { VAULT_TREE_CHANGED, emitVaultTreeChanged, onVaultTreeChanged } from './vaultEvents';

describe('vaultEvents', () => {
  it('delivers the change detail to subscribers', () => {
    const seen: unknown[] = [];
    const off = onVaultTreeChanged(c => seen.push(c));
    emitVaultTreeChanged({ reason: 'created' });
    emitVaultTreeChanged({ reason: 'deleted', vaultId: 'v1' });
    off();
    expect(seen).toEqual([{ reason: 'created' }, { reason: 'deleted', vaultId: 'v1' }]);
  });

  it('stops delivering after unsubscribe', () => {
    const handler = vi.fn();
    const off = onVaultTreeChanged(handler);
    off();
    emitVaultTreeChanged({ reason: 'created' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('survives an event dispatched without a detail', () => {
    const handler = vi.fn();
    const off = onVaultTreeChanged(handler);
    window.dispatchEvent(new CustomEvent(VAULT_TREE_CHANGED));
    off();
    expect(handler).toHaveBeenCalledWith({ reason: 'created' });
  });

  it('hears the vaults main created itself (an agent split, doc 204 §10), and lets go on unsubscribe', () => {
    const offMounted = vi.fn();
    let pushed: ((p: { at: string }) => void) | null = null;
    vi.mocked(window.mnemo.vault.onAllMounted).mockImplementationOnce((cb) => { pushed = cb; return offMounted as unknown as () => void; });
    const handler = vi.fn();
    const off = onVaultTreeChanged(handler);
    expect(pushed).not.toBeNull();
    pushed!({ at: 'now' });
    expect(handler).toHaveBeenCalledWith({ reason: 'created' });
    off();
    expect(offMounted).toHaveBeenCalled();
  });
});
