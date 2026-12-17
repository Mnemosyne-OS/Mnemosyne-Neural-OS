// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCartridgeFaces.test.tsx — the installed cartridges, as names and icons to
 * draw and as the ids and names a journal line can be matched against.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useCartridgeFaces } from './useCartridgeFaces';
import { attributeLogText } from '../../../../lib/logTower/logSource';
import { mockMnemo } from '../../../../../../test/setup';

const installed = [
  {
    id: '@mnemosyne-plugins/lab-3d',
    manifest: { displayName: 'Lab 3D', widgets: [{ name: 'Forge' }] },
    iconUrl: 'data:image/svg+xml,x',
  },
  // A manifest that names nothing, and an icon that would have to be fetched.
  { id: '@acme/remote', manifest: {}, iconUrl: 'https://example.com/icon.png' },
];

describe('useCartridgeFaces', () => {
  beforeEach(() => {
    mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: installed });
  });
  afterEach(() => vi.restoreAllMocks());

  it('names a cartridge as its manifest does, and draws only a picture it already holds', async () => {
    const { result } = renderHook(() => useCartridgeFaces());
    await waitFor(() => expect(result.current.faces.size).toBe(2));
    expect(result.current.faces.get('@mnemosyne-plugins/lab-3d')).toEqual({ name: 'Lab 3D', iconUrl: 'data:image/svg+xml,x' });
    // Only an inline picture: a URL would make the Log viewer fetch it.
    expect(result.current.faces.get('@acme/remote')).toEqual({ name: 'remote' });
  });

  it('lets a crashed cartridge window be given to its cartridge, by any of its names', async () => {
    const { result } = renderHook(() => useCartridgeFaces());
    await waitFor(() => expect(result.current.faces.size).toBe(2));
    const { ctx } = result.current;
    const idOf = (text: string) => attributeLogText(text, ctx).source.id;
    expect(idOf('[renderer] [ErrorBoundary] Lab 3D crashed: Error: boom')).toBe('cartridge:@mnemosyne-plugins/lab-3d');
    expect(idOf('[renderer] [ErrorBoundary] Forge crashed: Error: boom')).toBe('cartridge:@mnemosyne-plugins/lab-3d');
    // And a host line is given to an installed cartridge outside the house scopes.
    expect(idOf('[PLUGIN-MANAGER] Dev server for @acme/remote exited with code 1')).toBe('cartridge:@acme/remote');
  });

  it('is empty, and says why, when the list cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.plugins.getInstalled.mockResolvedValue({ success: false, error: 'registry locked' });
    const { result, unmount } = renderHook(() => useCartridgeFaces());
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current.faces.size).toBe(0);
    expect(warn.mock.calls[0]?.join(' ')).toContain('registry locked');
    unmount();

    warn.mockClear();
    mockMnemo.plugins.getInstalled.mockRejectedValue(new Error('main is frozen'));
    const again = renderHook(() => useCartridgeFaces());
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(again.result.current.faces.size).toBe(0);
  });
});
