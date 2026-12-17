// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePortraitMap.test.ts — the React hook over the avatar package's map loader:
 * loading, then ready, and never the last face's verdict for a new one.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

beforeEach(() => { vi.resetModules(); });

describe('usePortraitMap', () => {
  it('the hook: loading, then ready; a face not yet fetched is loading again, never the last one’s verdict', async () => {
    const { usePortraitMap } = await import('./usePortraitMap');
    // Every value a render saw: a scene built in the same commit reads that one, not a later fix.
    const seen: Array<[string | null, string]> = [];
    const { result, rerender } = renderHook(({ shape }: { shape: 'amara' | 'bear' | null }) => {
      const v = usePortraitMap(shape);
      seen.push([shape, v]);
      return v;
    }, { initialProps: { shape: 'amara' as 'amara' | 'bear' | null } });
    expect(result.current).toBe('loading');
    await waitFor(() => expect(result.current).toBe('ready'));
    rerender({ shape: 'bear' });
    expect(seen.find(([s]) => s === 'bear')?.[1]).toBe('loading');
    expect(result.current).toBe('loading');
    await waitFor(() => expect(result.current).toBe('ready'));
    rerender({ shape: null });
    expect(result.current).toBe('ready');
  });
});
