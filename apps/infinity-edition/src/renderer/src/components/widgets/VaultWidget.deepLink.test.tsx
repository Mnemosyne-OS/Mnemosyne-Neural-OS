// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultWidget + vaultDeepLink — the widget opens on the vault the sender named
 * (field 2026-09-15: the share screen's « Ouvrir le coffre »).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../../hooks/useVaultPadTelemetry', () => ({
  useVaultPadTelemetry: () => ({ ram: null, vaultMemStats: {}, spineStatsByVault: {} }),
  normalizePath: (p: string) => p,
}));

import VaultWidget from './VaultWidget';
import { openVaultAt, peekVaultDeepLink } from '../../lib/vaultDeepLink';
import en from '../../i18n/locales/en.json';

const hasWorkspace = vi.mocked(window.mnemo.vault.hasWorkspace);
const scanTree = vi.mocked(window.mnemo.vault.scanTree);
const getConfig = vi.mocked(window.mnemo.vault.getConfig);

const shell = {
  id: 'vault', initialX: 0, initialY: 0, zIndex: 1, canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as Parameters<typeof VaultWidget>[0];

const manifest = (id: string, displayName: string, absolutePath: string) => ({
  id, displayName, absolutePath, type: 'CUSTOM', color: '#8b5cf6', icon: '🧪', parentId: null, protection: 'NORMAL', permissions: {}, docWatchTargets: [],
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  hasWorkspace.mockResolvedValue(true);
  getConfig.mockResolvedValue({ rootPath: 'C:/vaults' } as never);
  scanTree.mockResolvedValue({ success: true, nodes: [
    { manifest: manifest('v1', 'Cours', 'C:/vaults/Cours'), children: [] },
    { manifest: manifest('v2', 'Test', 'C:/vaults/app-test'), children: [] },
  ] } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the Vaults widget on a deep link', () => {
  it('a link stashed BEFORE the widget mounts opens the panel on that vault once the tree is loaded, and is consumed', async () => {
    openVaultAt({ vaultPath: 'c:\\vaults\\APP-TEST' });
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText(en.vaultPanel.sectionSources)).toBeTruthy());
    expect(peekVaultDeepLink()).toBeNull();
    // The panel is Test's, not Cours'.
    expect(screen.getAllByText('Test').length).toBeGreaterThanOrEqual(1);
  });

  it('a link for a vault that is gone is consumed too, and opens nothing', async () => {
    openVaultAt({ vaultPath: 'C:/vaults/nope' });
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Cours')).toBeTruthy());
    await waitFor(() => expect(peekVaultDeepLink()).toBeNull());
    expect(screen.queryByText(en.vaultPanel.sectionSources)).toBeNull();
  });

  it('the event while mounted opens the named vault', async () => {
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Cours')).toBeTruthy());
    expect(screen.queryByText(en.vaultPanel.sectionSources)).toBeNull();
    openVaultAt({ vaultPath: 'C:/vaults/Cours' });
    await waitFor(() => expect(screen.getByText(en.vaultPanel.sectionSources)).toBeTruthy());
  });

  it('🚨 a second link while a panel is open gives that vault a fresh panel: a « Rescan » armed on the first does not follow', async () => {
    // The panel is remounted per vault (its key). Without it the section kept
    // its armed state, and ONE click on the next vault rescanned it.
    scanTree.mockResolvedValue({ success: true, nodes: [
      { manifest: { ...manifest('v1', 'Cours', 'C:/vaults/Cours'), docWatchTargets: [{ path: 'C:/docs/cours', enabled: true }] }, children: [] },
      { manifest: { ...manifest('v2', 'Test', 'C:/vaults/app-test'), docWatchTargets: [{ path: 'C:/docs/test', enabled: true }] }, children: [] },
    ] } as never);
    openVaultAt({ vaultPath: 'C:/vaults/Cours' });
    render(<VaultWidget {...shell} />);
    const rescan = `⟲ ${en.vaultManager.rescanLabel}`;
    fireEvent.click(await screen.findByText(rescan));
    expect(screen.getByText(en.vaultManager.rescanConfirm)).toBeTruthy();

    act(() => { openVaultAt({ vaultPath: 'C:/vaults/app-test' }); });
    await waitFor(() => expect(screen.getByText('C:/docs/test')).toBeTruthy());
    expect(screen.queryByText(en.vaultManager.rescanConfirm)).toBeNull();
    expect(screen.getByText(rescan)).toBeTruthy();
  });
});

describe('deleting from the Pad names the sub-vaults that go with it (audit VLT-05)', () => {
  it('🚨 the delete dialog of a vault with a sub-vault names it: the Pad hands the dialog its descendants', async () => {
    scanTree.mockResolvedValue({ success: true, nodes: [
      { manifest: manifest('v1', 'Cours', 'C:/vaults/Cours'), children: [
        { manifest: { ...manifest('v11', 'Chapitre 1', 'C:/vaults/Cours/Chapitre 1'), parentId: 'v1' }, children: [] },
      ] },
    ] } as never);
    openVaultAt({ vaultPath: 'C:/vaults/Cours' });
    render(<VaultWidget {...shell} />);
    fireEvent.click(await screen.findByTestId('vault-header-delete'));

    expect(screen.getByRole('alertdialog').textContent).toContain(en.vaultManager.deleteTitleWithOneSub.replace('{{name}}', 'Cours'));
    expect(screen.getByTestId('delete-descendants').textContent).toBe(en.vaultManager.deleteSubsList.replace('{{names}}', 'Chapitre 1'));
  });
});
