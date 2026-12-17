// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultWidget search — typing a name in the Pad leaves only the vaults that
 * carry it, a nested match shows up with its parent unfolded, and Escape gives
 * the whole pad back.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../../hooks/useVaultPadTelemetry', () => ({
  useVaultPadTelemetry: () => ({ ram: null, vaultMemStats: {}, spineStatsByVault: {} }),
  normalizePath: (p: string) => p,
}));

import VaultWidget from './VaultWidget';
import en from '../../i18n/locales/en.json';

const hasWorkspace = vi.mocked(window.mnemo.vault.hasWorkspace);
const scanTree = vi.mocked(window.mnemo.vault.scanTree);
const getConfig = vi.mocked(window.mnemo.vault.getConfig);

const shell = {
  id: 'vault', initialX: 0, initialY: 0, zIndex: 1, canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as Parameters<typeof VaultWidget>[0];

const manifest = (id: string, displayName: string, parentId: string | null = null) => ({
  id, displayName, absolutePath: `C:/vaults/${id}`, type: 'CUSTOM', color: '#8b5cf6', icon: '🧪',
  parentId, protection: 'NORMAL', permissions: {}, docWatchTargets: [],
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  hasWorkspace.mockResolvedValue(true);
  getConfig.mockResolvedValue({ rootPath: 'C:/vaults' } as never);
  scanTree.mockResolvedValue({ success: true, nodes: [
    { manifest: manifest('v1', 'Cours'), children: [], depth: 0 },
    { manifest: manifest('v2', 'Recherche'), depth: 0, children: [
      { manifest: manifest('v21', 'Thèse', 'v2'), children: [], depth: 1 },
    ] },
  ] } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the Vaults widget search', () => {
  it('filters by name, unfolds the parent of a nested match, and Escape clears it', async () => {
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Cours')).toBeTruthy());
    // The child sits inside a folded band before any search.
    expect(screen.queryByText('Thèse')).toBeNull();

    const input = screen.getByPlaceholderText(en.vaultWidget.searchPlaceholder);
    fireEvent.change(input, { target: { value: 'these' } });
    expect(screen.getByText('Thèse')).toBeTruthy();
    expect(screen.getByText('Recherche')).toBeTruthy();
    expect(screen.queryByText('Cours')).toBeNull();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getByText('Cours')).toBeTruthy();
    expect(screen.queryByText('Thèse')).toBeNull();
  });

  it('says so when no vault carries the name', async () => {
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Cours')).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText(en.vaultWidget.searchPlaceholder), { target: { value: 'zzz' } });
    expect(screen.getByText(en.vaultWidget.searchNoMatch.replace('{{query}}', 'zzz'))).toBeTruthy();
    expect(screen.queryByText('Cours')).toBeNull();
  });
});
