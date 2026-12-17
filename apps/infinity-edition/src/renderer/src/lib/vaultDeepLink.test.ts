// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * vaultDeepLink — the stash and the event (mirror of settingsDeepLink).
 */
import { describe, it, expect, vi } from 'vitest';
import { openVaultAt, peekVaultDeepLink, consumeVaultDeepLink, sameVaultPath, OPEN_VAULT_EVENT } from './vaultDeepLink';

describe('vaultDeepLink', () => {
  it('stashes the path and raises the event; peek keeps it, consume clears it', () => {
    const seen = vi.fn();
    window.addEventListener(OPEN_VAULT_EVENT, seen);
    openVaultAt({ vaultPath: 'C:/vaults/Test' });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(peekVaultDeepLink()).toEqual({ vaultPath: 'C:/vaults/Test' });
    expect(peekVaultDeepLink()).toEqual({ vaultPath: 'C:/vaults/Test' });
    expect(consumeVaultDeepLink()).toEqual({ vaultPath: 'C:/vaults/Test' });
    expect(consumeVaultDeepLink()).toBeNull();
    window.removeEventListener(OPEN_VAULT_EVENT, seen);
  });

  it('sameVaultPath folds slashes, a trailing slash and case — a workspaceId meets a manifest path', () => {
    expect(sameVaultPath('C:\\Vaults\\Test\\', 'c:/vaults/test')).toBe(true);
    expect(sameVaultPath('C:/vaults/Test', 'C:/vaults/Test2')).toBe(false);
  });
});
