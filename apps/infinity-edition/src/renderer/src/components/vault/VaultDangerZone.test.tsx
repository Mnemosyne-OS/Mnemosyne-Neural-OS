// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultDangerZone.test.tsx — the branches VaultPanel.test.tsx never reaches:
 * a protection switch that actually WRITES, a failed write, and a delete that
 * comes back unsuccessful. VaultPanel.test.tsx only checks that the buttons
 * and the typed-name gate exist; it never fires a click through to the IPC
 * call or exercises what happens when that call does not succeed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import VaultDangerZone from './VaultDangerZone';
import { VAULT_TREE_CHANGED, type VaultTreeChange } from '../../lib/vaultEvents';
import type { PanelVaultManifest } from './vaultPanelTypes';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const vault = (over: Partial<PanelVaultManifest> = {}): PanelVaultManifest => ({
  id: 'uuid-notes',
  displayName: 'Notes',
  type: 'CUSTOM',
  absolutePath: 'C:/vaults/notes',
  permissions: { protection: 'NORMAL' },
  docWatchTargets: [],
  ...over,
});

const onUpdate = vi.fn();
const onDeleted = vi.fn();

beforeEach(() => { vi.clearAllMocks(); });
afterEach(cleanup);

describe('switching protection', () => {
  it('writes the new level and broadcasts a tree change', async () => {
    window.mnemo.vault.updateManifest = vi.fn().mockResolvedValue({ success: true });
    const events: VaultTreeChange[] = [];
    const unsub = () => window.removeEventListener(VAULT_TREE_CHANGED, listener);
    const listener = (e: Event) => events.push((e as CustomEvent).detail);
    window.addEventListener(VAULT_TREE_CHANGED, listener);

    render(<VaultDangerZone vault={vault()} onUpdate={onUpdate} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByText('MAXIMUM'));

    await waitFor(() => {
      expect(window.mnemo.vault.updateManifest).toHaveBeenCalledWith('C:/vaults/notes', {
        permissions: { protection: 'MAXIMUM' },
      });
    });
    expect(onUpdate).toHaveBeenCalled();
    expect(events).toContainEqual({ reason: 'protection', vaultId: 'uuid-notes' });
    unsub();
  });

  it('does nothing when clicking the level already active', () => {
    render(<VaultDangerZone vault={vault()} onUpdate={onUpdate} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByText('NORMAL'));
    expect(window.mnemo.vault.updateManifest).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('logs a failed protection write without pretending it succeeded', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.mnemo.vault.updateManifest = vi.fn().mockRejectedValue(new Error('DISK_FULL'));
    render(<VaultDangerZone vault={vault()} onUpdate={onUpdate} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByText('MAXIMUM'));
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
    expect(onUpdate).not.toHaveBeenCalled();
    // Rule 7: said on screen, not only in the log.
    expect(screen.getByRole('alert').textContent).toContain('DISK_FULL');
    errSpy.mockRestore();
  });

  // A REFUSAL comes back as `{ success: false }`, not as a throw. It was read as
  // done: the tree change went out, and the selector fell back to the old level
  // with nothing on screen (verification pass of 2026-09-30, doc 77).
  it('a refused protection write is not taken for a success, and says so', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.mnemo.vault.updateManifest = vi.fn().mockResolvedValue({ success: false, error: 'READ_ONLY' });
    const events: VaultTreeChange[] = [];
    const listener = (e: Event) => events.push((e as CustomEvent).detail);
    window.addEventListener(VAULT_TREE_CHANGED, listener);
    render(<VaultDangerZone vault={vault()} onUpdate={onUpdate} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByText('MAXIMUM'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('READ_ONLY'));
    expect(onUpdate).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    window.removeEventListener(VAULT_TREE_CHANGED, listener);
    errSpy.mockRestore();
  });
});

describe('deleting', () => {
  it('routes a human vault through vault:delete with the doc checkbox', async () => {
    window.mnemo.vault.delete = vi.fn().mockResolvedValue({ success: true });
    render(<VaultDangerZone vault={vault()} onUpdate={onUpdate} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByText('Delete vault'));
    const input = document.querySelector('input[placeholder="Notes"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Notes' } });
    const confirmButtons = [...document.querySelectorAll('button')].filter(b => b.textContent === 'Delete vault');
    fireEvent.click(confirmButtons[confirmButtons.length - 1]!);
    await waitFor(() => {
      expect(window.mnemo.vault.delete).toHaveBeenCalledWith({ path: 'C:/vaults/notes', deleteDocs: false });
    });
    expect(onDeleted).toHaveBeenCalled();
  });

  it('stays open and re-enables the button when the delete is reported unsuccessful', async () => {
    window.mnemo.vault.delete = vi.fn().mockResolvedValue({ success: false, error: 'BUSY' });
    render(<VaultDangerZone vault={vault()} onUpdate={onUpdate} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByText('Delete vault'));
    const input = document.querySelector('input[placeholder="Notes"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Notes' } });
    const confirmButtons = [...document.querySelectorAll('button')].filter(b => b.textContent === 'Delete vault');
    const confirm = confirmButtons[confirmButtons.length - 1]!;
    fireEvent.click(confirm);
    await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false));
    expect(onDeleted).not.toHaveBeenCalled();
    // The dialog itself is still on screen: the confirm button can still be found.
    expect(screen.getAllByText('Delete vault').length).toBeGreaterThan(1);
    // And it says why (rule 7).
    expect(screen.getByRole('alert').textContent).toContain('BUSY');
  });

  it('a thrown delete leaves the dialog usable instead of stuck spinning', async () => {
    window.mnemo.vault.delete = vi.fn().mockRejectedValue(new Error('IPC_TIMEOUT'));
    render(<VaultDangerZone vault={vault()} onUpdate={onUpdate} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByText('Delete vault'));
    const input = document.querySelector('input[placeholder="Notes"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Notes' } });
    const confirmButtons = [...document.querySelectorAll('button')].filter(b => b.textContent === 'Delete vault');
    const confirm = confirmButtons[confirmButtons.length - 1]!;
    fireEvent.click(confirm);
    await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false));
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

/**
 * The delete dialog takes its colours from the theme (conventions review,
 * 2026-11-14): a white written by hand on the armed button, a black shadow,
 * a scrim read from a token no theme defines (its fallback was the colour).
 */
describe('VaultDangerZone wears the theme only', () => {
  const source = readFileSync(join(__dirname, 'VaultDangerZone.tsx'), 'utf8');
  it('writes no colour by hand and no fallback', () => {
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(source).not.toMatch(/rgba?\(/);
    expect(source).not.toMatch(/var\(--[a-z-]+,/);
  });
});
