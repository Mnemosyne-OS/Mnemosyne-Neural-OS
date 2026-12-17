// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultManager.tabs.test.tsx — Settings › Vaults in three tabs.
 *
 *   - Import and Maintenance read the disk (an AFFiNE scan, the rename plan):
 *     only on their first visit, never at every opening of the page.
 *   - A « manage this vault » link opens the vault's panel, which lives on
 *     the Vaults tab, whatever tab was open.
 *   - « Rebuild all » sits in Maintenance, no longer beside « New vault ».
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
import VaultManager from './VaultManager';
import { openSettingsAt, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { emitVaultTreeChanged } from '../../../lib/vaultEvents';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const vault = () => window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
const affineStatus = () => window.mnemo.affine.status as unknown as ReturnType<typeof vi.fn>;
const panel = (id: string) => document.getElementById(`vaults-panel-${id}`);

const NOTES = {
  manifest: {
    id: 'uuid-notes', displayName: 'Notes', type: 'CUSTOM', color: '#8e8e93',
    absolutePath: 'C:/vaults/notes', permissions: { protection: 'NORMAL' }, docWatchTargets: [],
  },
  children: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  consumeSettingsDeepLink();
  vault().hasWorkspace!.mockResolvedValue(true);
  vault().scanTree!.mockResolvedValue({ success: true, nodes: [NOTES] });
});
afterEach(() => cleanup());

describe('Settings › Vaults tabs', () => {
  it('opens on Vaults; AFFiNE is no longer read here, it lives in Connectors', async () => {
    render(<VaultManager />);
    await screen.findByRole('tab', { name: 'vaultManager.tab.vaults' });
    expect(panel('vaults')).not.toHaveAttribute('hidden');
    fireEvent.click(screen.getByRole('tab', { name: 'vaultManager.tab.import' }));
    expect(await screen.findByTestId('vaults-notion-pointer')).toBeTruthy();
    expect(affineStatus()).not.toHaveBeenCalled();
  });

  it('a tab once visited stays mounted: Maintenance read again on each return would mean a remount (doc 169 §2.2, verifier M95)', async () => {
    const status = window.mnemo.vaultEncryption.status as unknown as ReturnType<typeof vi.fn>;
    status.mockClear();
    render(<VaultManager />);
    await screen.findByRole('tab', { name: 'vaultManager.tab.maintenance' });
    fireEvent.click(screen.getByRole('tab', { name: 'vaultManager.tab.maintenance' }));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('tab', { name: 'vaultManager.tab.vaults' }));
    fireEvent.click(screen.getByRole('tab', { name: 'vaultManager.tab.maintenance' }));
    await act(async () => { await Promise.resolve(); });
    // Still the first mount: hidden, never unmounted, so nothing was read again.
    expect(screen.getByTestId('vault-encryption-pointer')).toBeTruthy();
    expect(status).toHaveBeenCalledTimes(1);
  });

  it('keeps « Rebuild all » in Maintenance, out of the header', async () => {
    render(<VaultManager />);
    await screen.findByRole('tab', { name: 'vaultManager.tab.maintenance' });

    const rebuild = screen.getByRole('button', { name: /vaultManager\.rebuildAll$/, hidden: true });
    expect(panel('maintenance')!.contains(rebuild)).toBe(true);
  });

  it('a reload of the tree keeps the page mounted, so an open dialog or choice survives it', async () => {
    // `rootPath` marks « read once »: only the first read may replace the page.
    vault().getConfig!.mockResolvedValue({ rootPath: 'C:/vaults' });
    render(<VaultManager />);
    fireEvent.click(await screen.findByRole('tab', { name: 'vaultManager.tab.import' }));
    const select = screen.getByRole('combobox', { name: 'importDoors.obsidian.vaultLabel' }) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'uuid-notes' } });

    // A vault created elsewhere (or here) reloads the tree.
    act(() => { emitVaultTreeChanged({ reason: 'created' }); });
    await waitFor(() => expect(vault().scanTree).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'vaultManager.tab.import' })).toBeTruthy());

    // Replaced by the loader, the card would have come back with no vault chosen.
    expect((screen.getByRole('combobox', { name: 'importDoors.obsidian.vaultLabel' }) as HTMLSelectElement).value).toBe('uuid-notes');
  });

  it('a « manage this vault » link opens the Vaults tab on that vault', async () => {
    localStorage.setItem('mnemo:vaults_settings_tab', 'maintenance');
    render(<VaultManager />);
    await screen.findByRole('tab', { name: 'vaultManager.tab.vaults' });
    expect(panel('maintenance')).not.toHaveAttribute('hidden');

    act(() => { openSettingsAt({ page: 'vaults', vaultPath: 'C:/vaults/notes' }); });
    await waitFor(() => expect(panel('vaults')).not.toHaveAttribute('hidden'));
    expect(panel('maintenance')).toHaveAttribute('hidden');
  });

  it('a Connectors tile lands on Import, whatever tab was remembered', async () => {
    localStorage.setItem('mnemo:vaults_settings_tab', 'maintenance');
    render(<VaultManager />);
    await screen.findByRole('tab', { name: 'vaultManager.tab.vaults' });
    act(() => { openSettingsAt({ page: 'vaults', tab: 'import' }); });
    await waitFor(() => expect(panel('import')).not.toHaveAttribute('hidden'));
    expect(panel('maintenance')).toHaveAttribute('hidden');
    // Served for this visit only: the remembered tab stays the person's own pick.
    expect(localStorage.getItem('mnemo:vaults_settings_tab')).toBe('maintenance');
  });

  it('🚨 every block of the Vaults tab spans the whole row, the graphics-card card included (2026-11-14)', async () => {
    // With an NVIDIA card the encoder card renders under the tiles. As a plain
    // cell of the tab's card grid, the vault block then got ONE column (441 px
    // maximized, measured in Chromium), fell under its own 560 px query, and
    // the selected vault's panel opened below the whole tile list.
    const status = window.mnemo.embedSpace.status as unknown as ReturnType<typeof vi.fn>;
    // Not `Once`: the mocked `t` is a new function at every render, so the
    // section re-reads its status several times. Restored below.
    const shared = status.getMockImplementation();
    status.mockResolvedValue({
      success: true,
      data: {
        gpu: { name: 'NVIDIA GeForce RTX 4090', vramMb: 24564 }, install: null,
        files: { card: false, cpuFp32: true, q8: false }, downloadBytes: 0,
        state: { target: 'fp32', phase: 'idle' }, refusal: { fp32: null, q8: null }, counts: null,
        progress: { running: false, target: 'fp32', total: 0, done: 0, failed: 0, vaultsDone: 0, vaultsTotal: 0, current: null, startedAt: null, rate: null, outcome: null },
        installing: false, card: { warm: false, lastError: null },
      },
    });
    try {
      render(<VaultManager />);
      await screen.findByRole('tab', { name: 'vaultManager.tab.vaults' });
      // The card is really there: the case that squeezed the block. Its chunk
      // is lazy, so the first transform of the file takes more than a second.
      const gpuCard = await screen.findByRole('region', { name: 'nvidia.embed.title' }, { timeout: 8000 });

      const cells = [...panel('vaults')!.children] as HTMLElement[];
      for (const cell of cells) {
        expect(cell.style.gridColumn, `${cell.tagName}.${cell.className} is a single cell`).toBe('1 / -1');
      }
      // The tiles and the card both sit in a cell that spans the row.
      expect(cells.find(c => c.querySelector('[data-tile]')), 'no cell holds the tiles').toBeTruthy();
      expect(cells.find(c => c.contains(gpuCard)), 'the card is outside the tab').toBeTruthy();
    } finally {
      if (shared) status.mockImplementation(shared);
    }
  });

  it('keeps a pointer to the Notion import, which now lives in Connectors', async () => {
    localStorage.setItem('mnemo:vaults_settings_tab', 'import');
    render(<VaultManager />);
    const pointer = await screen.findByTestId('vaults-notion-pointer');
    fireEvent.click(pointer.querySelector('button')!);
    expect(consumeSettingsDeepLink()).toEqual({ page: 'connectors' });
  });
});
