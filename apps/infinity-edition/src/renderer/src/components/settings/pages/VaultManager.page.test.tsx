// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultManager.page.test.tsx — Settings › Vaults in the Pad's model (2026-11-14).
 *
 * Field report: a vault's panel opened below the list, and deleting one took far too long to find.
 * The tab is either the list, every vault at full width, or ONE vault's page in
 * its place, with a way back. The list stays mounted under the page, and it has
 * the Pad's search by name.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act, within } from '@testing-library/react';
import VaultManager from './VaultManager';
import { openSettingsAt, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { emitVaultTreeChanged } from '../../../lib/vaultEvents';

vi.mock('../../../i18n/useI18n', () => ({
  // The key stands for its text. A list of names is echoed after it, so a test
  // can see WHICH vaults a sentence names (the delete dialog's sub-vaults).
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (typeof p?.names === 'string' ? `${k} ${p.names}` : k),
    tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {},
  }),
}));

const vault = () => window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;

const manifest = (id: string, displayName: string, type: string) => ({
  id, displayName, type, color: '#8e8e93',
  absolutePath: `C:/vaults/${id}`, permissions: { protection: 'NORMAL' }, docWatchTargets: [],
});
const NODES = [
  { manifest: manifest('uuid-notes', 'Notes', 'PERSONAL'), children: [] },
  { manifest: manifest('uuid-research', 'Research', 'RESEARCH'), children: [] },
  { manifest: manifest('uuid-code', 'Code', 'DEV'), children: [] },
];

const list = () => screen.getByTestId('vaults-list');
const tile = (id: string) => [...document.querySelectorAll<HTMLElement>('[data-tile]')].find(el => el.dataset.tile === id) ?? null;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  consumeSettingsDeepLink();
  vault().hasWorkspace!.mockResolvedValue(true);
  vault().scanTree!.mockResolvedValue({ success: true, nodes: NODES });
});
afterEach(() => cleanup());

describe('the list, or one vault\'s page in its place', () => {
  it('a tile opens its vault\'s page in place of the list, and the way back gives the list back', async () => {
    render(<VaultManager />);
    await waitFor(() => expect(tile('uuid-research')).toBeTruthy());
    expect(screen.queryByTestId('vault-page')).toBeNull();

    fireEvent.click(tile('uuid-research')!);
    const page = await screen.findByTestId('vault-page');
    expect(page.textContent).toContain('Research');
    expect(list().style.display, 'the list still shows beside or under the page').toBe('none');
    // Hidden, still mounted: its folds and its search keep their state.
    expect(tile('uuid-notes')).toBeTruthy();

    fireEvent.click(screen.getByTestId('vault-back'));
    expect(screen.queryByTestId('vault-page')).toBeNull();
    expect(list().style.display).toBe('flex');
  });

  it('a « manage this vault » link opens that vault\'s page, not the list', async () => {
    render(<VaultManager />);
    await waitFor(() => expect(tile('uuid-code')).toBeTruthy());
    act(() => { openSettingsAt({ page: 'vaults', vaultPath: 'C:/vaults/uuid-code' }); });
    const page = await screen.findByTestId('vault-page');
    expect(page.textContent).toContain('Code');
    expect(list().style.display).toBe('none');
  });

  it('a vault deleted elsewhere while its page is open gives the list back', async () => {
    render(<VaultManager />);
    await waitFor(() => expect(tile('uuid-code')).toBeTruthy());
    fireEvent.click(tile('uuid-code')!);
    await screen.findByTestId('vault-page');

    vault().scanTree!.mockResolvedValue({ success: true, nodes: NODES.filter(n => n.manifest.id !== 'uuid-code') });
    act(() => { emitVaultTreeChanged({ reason: 'deleted' }); });
    await waitFor(() => expect(screen.queryByTestId('vault-page')).toBeNull());
    // The page goes one render before the selection is cleared: the list comes back on the next one.
    await waitFor(() => expect(list().style.display).toBe('flex'));
  });

  it('🚨 another vault opens on a page of its own: a « Rescan » armed on the first does not follow', async () => {
    // The page is remounted per vault (its key). Without it the section kept
    // its armed state, and ONE click on the next vault rescanned it.
    const watched = (id: string, name: string, type: string) => ({
      manifest: { ...manifest(id, name, type), docWatchTargets: [{ path: `C:/docs/${id}`, enabled: true }] },
      children: [],
    });
    vault().scanTree!.mockResolvedValue({
      success: true, nodes: [watched('uuid-notes', 'Notes', 'PERSONAL'), watched('uuid-research', 'Research', 'RESEARCH')],
    });
    render(<VaultManager />);
    await waitFor(() => expect(tile('uuid-notes')).toBeTruthy());
    act(() => { openSettingsAt({ page: 'vaults', vaultPath: 'C:/vaults/uuid-notes' }); });
    await screen.findByTestId('vault-page');
    fireEvent.click(screen.getByText('⟲ vaultManager.rescanLabel'));
    expect(screen.getByText('vaultManager.rescanConfirm')).toBeTruthy();

    act(() => { openSettingsAt({ page: 'vaults', vaultPath: 'C:/vaults/uuid-research' }); });
    await waitFor(() => expect(screen.getByText('C:/docs/uuid-research')).toBeTruthy());
    expect(screen.queryByText('vaultManager.rescanConfirm')).toBeNull();
    expect(screen.getByText('⟲ vaultManager.rescanLabel')).toBeTruthy();
    expect(vault().rescan).not.toHaveBeenCalled();
  });
});

describe('deleting a vault names the sub-vaults that go with it (audit VLT-05)', () => {
  it('🚨 the delete dialog of a vault with a sub-vault names it: the page hands the dialog its descendants', async () => {
    vault().scanTree!.mockResolvedValue({ success: true, nodes: [
      { manifest: manifest('uuid-notes', 'Notes', 'PERSONAL'), children: [
        { manifest: { ...manifest('uuid-inbox', 'Inbox', 'PERSONAL'), absolutePath: 'C:/vaults/uuid-notes/Inbox', parentId: 'uuid-notes' }, children: [] },
      ] },
      ...NODES.slice(1),
    ] });
    render(<VaultManager />);
    await waitFor(() => expect(tile('uuid-notes')).toBeTruthy());
    act(() => { openSettingsAt({ page: 'vaults', vaultPath: 'C:/vaults/uuid-notes' }); });
    await screen.findByTestId('vault-page');

    fireEvent.click(screen.getByTestId('vault-header-delete'));
    expect(screen.getByRole('alertdialog').textContent).toContain('vaultManager.deleteTitleWithOneSub');
    expect(screen.getByTestId('delete-descendants').textContent).toBe('vaultManager.deleteSubsList Inbox');
  });
});

describe('the attention, read from disk and written whole (audit VLT-06)', () => {
  it('🚨 muting one vault here keeps the stored attention of every other vault', async () => {
    // `vault:setWeights` REPLACES the stored file. This page used to start from
    // an empty map it never read, so a mute here wrote ONE vault and dropped
    // every other vault's attention (back at 100 on the next start).
    vault().getWeights!.mockResolvedValueOnce({ success: true, weights: { 'uuid-notes': 0, 'uuid-research': 40 } });
    render(<VaultManager />);
    await waitFor(() => expect(tile('uuid-code')).toBeTruthy());
    // The stored attention is shown: the muted vault offers to unmute.
    await waitFor(() => expect(within(tile('uuid-notes')!).getByRole('button', { name: 'vaultWidget.unmuteVault' })).toBeTruthy());

    fireEvent.click(within(tile('uuid-code')!).getByRole('button', { name: 'vaultWidget.muteVault' }));
    await waitFor(() => expect(vault().setWeights).toHaveBeenCalled());
    const written = vault().setWeights!.mock.calls.at(-1)![0];
    expect(written).toEqual({ 'uuid-notes': 0, 'uuid-research': 40, 'uuid-code': 0 });
  });
});

describe('the Pad\'s search by name, over the list', () => {
  it('keeps the matching vaults, says when nothing matches, and Escape clears it', async () => {
    render(<VaultManager />);
    await waitFor(() => expect(tile('uuid-notes')).toBeTruthy());
    const field = screen.getByRole('searchbox', { name: 'vaultWidget.searchPlaceholder' });

    fireEvent.change(field, { target: { value: 'resea' } });
    expect(tile('uuid-research')).toBeTruthy();
    expect(tile('uuid-notes')).toBeNull();

    fireEvent.change(field, { target: { value: 'zzz' } });
    expect(screen.getByTestId('vaults-search-empty')).toBeTruthy();

    fireEvent.keyDown(field, { key: 'Escape' });
    expect(tile('uuid-notes')).toBeTruthy();
    expect(tile('uuid-code')).toBeTruthy();
  });
});
