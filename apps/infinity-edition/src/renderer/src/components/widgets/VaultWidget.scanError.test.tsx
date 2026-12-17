// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultWidget.scanError.test.tsx — the Pad's missing third state (rule 11).
 *
 * 🚨 `vault:scanTree` answers `{ success: false, error, nodes: [] }` when the
 * workspace root cannot be read — `readdirSync` throwing on a permission
 * change, a network share that went away, a cloud-synced folder mid-sync. The
 * Pad only ever read `nodes`, so that refusal arrived as an empty list and the
 * widget drew its FIRST-RUN screen: "No vault yet — here is what one is". A
 * person whose memory is merely unreachable was told it does not exist, and
 * invited to create their first vault. Nothing threw and nothing was logged.
 *
 * The two sentences have different next steps, so they are different screens.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
// The Pad's live telemetry polls three channels; none of them is under test.
vi.mock('../../hooks/useVaultPadTelemetry', () => ({
  useVaultPadTelemetry: () => ({ ram: null, vaultMemStats: {}, spineStatsByVault: {} }),
  normalizePath: (p: string) => p,
}));

import VaultWidget from './VaultWidget';

const hasWorkspace = vi.mocked(window.mnemo.vault.hasWorkspace);
const scanTree = vi.mocked(window.mnemo.vault.scanTree);
const getConfig = vi.mocked(window.mnemo.vault.getConfig);

const shell = {
  id: 'vault', initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null },
  others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as Parameters<typeof VaultWidget>[0];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  hasWorkspace.mockResolvedValue(true);
  getConfig.mockResolvedValue({ rootPath: 'C:/vaults' } as never);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('a workspace that cannot be read', () => {
  it('says so, shows the reason, and never claims the vaults do not exist', async () => {
    scanTree.mockResolvedValue({
      success: false, error: 'EPERM: operation not permitted, scandir', nodes: [],
    } as never);

    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Your vaults could not be read')).toBeTruthy());
    // The raw reason is shown as raw — a category nobody can act on is worse.
    expect(screen.getByText(/EPERM/)).toBeTruthy();
    // ⛔ and NOT the first-run screen.
    expect(screen.queryByText('No vault yet')).toBeNull();
  });

  it('a vault folder set but not there is said in its own sentence, the code below it (doc 169 §11.7)', async () => {
    scanTree.mockResolvedValue({ success: false, error: 'VAULT_ROOT_UNREADABLE', nodes: [] } as never);
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('The vault folder set on this machine cannot be found or read.')).toBeTruthy());
    expect(screen.getByText('VAULT_ROOT_UNREADABLE')).toBeTruthy();
  });

  it('retries from the button, and lands on the real list when the folder comes back', async () => {
    scanTree.mockResolvedValueOnce({ success: false, error: 'EBUSY', nodes: [] } as never);
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Your vaults could not be read')).toBeTruthy());

    scanTree.mockResolvedValue({ success: true, nodes: [] } as never);
    await act(async () => { fireEvent.click(screen.getByText('Try again')); });
    await waitFor(() => expect(screen.getByText('No vault yet')).toBeTruthy());
    expect(screen.queryByText('Your vaults could not be read')).toBeNull();
  });

  it('a scanTree that REJECTS leaves the loader behind too', async () => {
    // Before the fix the whole `load()` rejected here, `setLoading(false)`
    // never ran, and the Pad span its loader for the rest of the session.
    scanTree.mockRejectedValue(new Error('channel gone'));
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('Your vaults could not be read')).toBeTruthy());
    expect(screen.getByText(/channel gone/)).toBeTruthy();
  });

  it('an empty workspace still reads as empty, not as a failure', async () => {
    scanTree.mockResolvedValue({ success: true, nodes: [] } as never);
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(screen.getByText('No vault yet')).toBeTruthy());
    expect(screen.queryByText('Your vaults could not be read')).toBeNull();
  });
});

// Doc 135 §6.6.5: the pad lists Memory Packs in their own family (opt-in, M169).
describe('the pad and Memory Packs', () => {
  it('asks the vault list WITH the packs', async () => {
    scanTree.mockResolvedValue({ success: true, nodes: [] } as never);
    render(<VaultWidget {...shell} />);
    await waitFor(() => expect(scanTree).toHaveBeenCalledWith({ withKnowledge: true }));
  });
});
