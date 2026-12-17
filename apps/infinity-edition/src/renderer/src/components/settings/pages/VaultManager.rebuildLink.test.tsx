// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultManager.rebuildLink.test.tsx — the embedding-change warning's
 * "save and re-index" lands on the rebuild CONFIRMATION, never on a rebuild
 * (report from outside, 2026-10-14).
 *
 * A rebuild re-reads every vault, so the click that starts it stays the
 * person's: the link only opens the dialog that asks.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import VaultManager from './VaultManager';
import { openSettingsAt, peekSettingsDeepLink, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const vault = () => window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;

const NOTES = {
  manifest: {
    id: 'uuid-notes', displayName: 'Notes', type: 'CUSTOM', color: '#8e8e93',
    absolutePath: 'C:/vaults/notes', permissions: { protection: 'NORMAL' }, docWatchTargets: [],
  },
  children: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  consumeSettingsDeepLink();
  vault().hasWorkspace!.mockResolvedValue(true);
  vault().scanTree!.mockResolvedValue({ success: true, nodes: [NOTES] });
});
afterEach(() => cleanup());

describe('the rebuild link', () => {
  it('opens the confirmation once the vaults are read, and starts nothing', async () => {
    openSettingsAt({ page: 'vaults', rebuildAll: true });
    render(<VaultManager />);
    expect(await screen.findByText('vaultManager.rebuildAllConfirm')).toBeTruthy();
    expect(vault().rescan).not.toHaveBeenCalled();
    // Consumed: a later visit to this page does not reopen the dialog.
    expect(peekSettingsDeepLink()).toBeNull();
  });

  it('says, once done, how many memories with no source file are being re-embedded (doc 84 §22)', async () => {
    vault().rescan!.mockResolvedValue({ success: true, purgedChronicles: 40, reembedQueued: 120 });
    openSettingsAt({ page: 'vaults', rebuildAll: true });
    render(<VaultManager />);
    fireEvent.click(await screen.findByText('vaultManager.rebuildAllConfirm'));
    expect((await screen.findByTestId('rebuild-reembedding')).textContent).toBe('vaultManager.rebuildReembedding');
    expect(screen.queryByTestId('rebuild-reembed-unknown')).toBeNull();
  });

  it('🎭 says it could not ask, rather than nothing, when a vault returned no count', async () => {
    vault().rescan!.mockResolvedValue({ success: true, purgedChronicles: 40, reembedQueued: null });
    openSettingsAt({ page: 'vaults', rebuildAll: true });
    render(<VaultManager />);
    fireEvent.click(await screen.findByText('vaultManager.rebuildAllConfirm'));
    expect(await screen.findByTestId('rebuild-reembed-unknown')).toBeTruthy();
    expect(screen.queryByTestId('rebuild-reembedding')).toBeNull();
  });

  it('is consumed even with no vault to rebuild, and asks nothing', async () => {
    vault().scanTree!.mockResolvedValue({ success: true, nodes: [] });
    openSettingsAt({ page: 'vaults', rebuildAll: true });
    render(<VaultManager />);
    await waitFor(() => expect(peekSettingsDeepLink()).toBeNull());
    expect(screen.queryByText('vaultManager.rebuildAllConfirm')).toBeNull();
  });
});
