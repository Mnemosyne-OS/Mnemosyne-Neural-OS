// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNeuralPanels — a panel reads its memory by the vault and the CHRONICLE
 * id. The map id is unique across vaults and means nothing inside one.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useNeuralPanels } from './useNeuralPanels';

describe('useNeuralPanels', () => {
  it('opens a node by its vault and its chronicle id', async () => {
    const get = window.mnemo.neural.getNodeContent as unknown as ReturnType<typeof vi.fn>;
    get.mockResolvedValueOnce({ success: true, data: { content: 'hello', filePath: 'a.md' } });
    const { result } = renderHook(() => useNeuralPanels());
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:neural-open-node', {
        detail: { node: { id: 812, chronicleId: 5, vaultId: 'ws-b', vaultName: 'B', label: 'l', spineType: 'NOTE' } },
      }));
    });
    await waitFor(() => expect(get).toHaveBeenCalledWith({ vaultId: 'ws-b', id: 5 }));
    await waitFor(() => expect(result.current.panels[0]?.content).toBe('hello'));
  });
});
