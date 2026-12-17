// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackupSettings.test.tsx — the Backup page after doc 216 (2026-11-10).
 *
 * The .zip export left the screen: the automatic backup carries every key,
 * under one passphrase that says what it is for. Tony, on the old card: « phrase
 * secrète de la wallet, la plupart des gens vont rien comprendre ». What is
 * pinned: no export button, the old archives still restore, and the page never
 * says "wallet".
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react';
import BackupSettings from './BackupSettings';
import VaultEncryptionSection from './VaultEncryptionSection';
import { openSettingsAt, peekSettingsDeepLink, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

// Every test starts on the page's first tab: a tab picked by one test is remembered.
beforeEach(() => { localStorage.removeItem('mnemo:backup_settings_tab'); });
afterEach(() => { cleanup(); vi.clearAllMocks(); consumeSettingsDeepLink(); });

describe('BackupSettings', () => {
  it('shows the automatic backup and the restore of a set, and no .zip export', async () => {
    render(<BackupSettings />);
    expect(await screen.findByTestId('auto-backup-form')).toBeTruthy();
    expect(screen.getByTestId('backup-set-restore')).toBeTruthy();
    expect(screen.queryByText(/Save the configuration|Sauvegarder la configuration/i)).toBeNull();
    expect(window.mnemo.system.exportBackup).not.toHaveBeenCalled();
  });

  it('still restores an old .zip archive', async () => {
    render(<BackupSettings />);
    const card = await screen.findByTestId('backup-legacy-zip');
    expect(card.textContent).toMatch(/\.zip/);
  });

  it('never says "wallet" nor "passphrase" in the backup tab: it is a password', async () => {
    // Tony: « c'est un mot de passe ; phrase secrète et wallet, ce n'est pas le même concept ».
    // The Security tab (vault encryption) is another subject and keeps its own words.
    render(<BackupSettings />);
    await waitFor(() => expect(screen.getByTestId('auto-backup-form')).toBeTruthy());
    const text = ['auto-backup', 'backup-set-restore', 'backup-legacy-zip']
      .map((id) => screen.getByTestId(id).textContent ?? '').join(' ');
    expect(/.{0,60}(wallet|portefeuille|passphrase).{0,60}/i.exec(text)?.[0] ?? null).toBeNull();
    expect(text).toMatch(/password/i);
  });

  it('asks the archive password only once the archive turns out to need one (2026-11-14, backup-legacy-zip-dominates-restore)', async () => {
    const selectFile = window.mnemo.dialog.selectFile;
    const restoreBackup = window.mnemo.system.restoreBackup;
    window.mnemo.dialog.selectFile = vi.fn().mockResolvedValue('C:\\old.zip');
    window.mnemo.system.restoreBackup = vi.fn().mockResolvedValue({ success: false, error: 'WALLET_PASSPHRASE_REQUIRED' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<BackupSettings />);
      const card = await screen.findByTestId('backup-legacy-zip');
      // Most archives have no password: no field before main says this one does.
      expect(within(card).queryByLabelText(/Archive password/)).toBeNull();

      fireEvent.click(within(card).getByTestId('backup-legacy-restore'));
      expect(await within(card).findByLabelText(/Archive password/)).toBeTruthy();
      expect(within(card).getByRole('alert').textContent).toMatch(/holds the licence/);
    } finally {
      window.mnemo.dialog.selectFile = selectFile;
      window.mnemo.system.restoreBackup = restoreBackup;
      confirm.mockRestore();
    }
  });
});

describe('BackupSettings › Security (2026-11-14, security-encryption-blocked-and-stale)', () => {
  it('puts the carrier passphrase first, and the encryption card opens once it is set', async () => {
    const status = vi.mocked(window.mnemo.vaultEncryption.status);
    const NO_CARRIER = { armed: false, envelope: null, createdAt: null, osKeystoreAvailable: true, activationPending: false, portableEnvelopeAvailable: true, portableArmingPossible: false };
    status
      .mockResolvedValueOnce({ success: true, data: NO_CARRIER } as never)
      .mockResolvedValueOnce({ success: true, data: { ...NO_CARRIER, portableArmingPossible: true } } as never);
    render(<BackupSettings />);
    fireEvent.click(screen.getByRole('tab', { name: /Security/ }));

    // The prerequisite comes first.
    const carrierTitle = await screen.findByText('Carrier passphrase');
    const encryptionTitle = await screen.findByText('Encrypt the vaults');
    expect(carrierTitle.compareDocumentPosition(encryptionTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await screen.findByText(/Set a carrier passphrase first/)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Choose a passphrase'), { target: { value: 'a long enough passphrase' } });
    fireEvent.change(screen.getByPlaceholderText('Type it again'), { target: { value: 'a long enough passphrase' } });
    // The carrier card's own button (the encryption card's door to it wears the same label).
    const setButton = screen.getAllByRole('button', { name: /Set the passphrase/ })
      .find(b => b.getAttribute('data-testid') !== 'vault-encryption-set-carrier');
    fireEvent.click(setButton!);

    // Read again without leaving the page: the panels are never unmounted.
    expect(await screen.findByRole('button', { name: /Enable encryption/ })).toBeTruthy();
  });

  it('the encryption card brings the focus to the passphrase form', async () => {
    render(<BackupSettings />);
    fireEvent.click(screen.getByRole('tab', { name: /Security/ }));
    const field = await screen.findByPlaceholderText('Choose a passphrase');
    fireEvent.click(await screen.findByTestId('vault-encryption-set-carrier'));
    expect(document.activeElement).toBe(field);
  });

  it('a status read that fails keeps an armed card armed, never « in cleartext » (second pass)', async () => {
    const status = vi.mocked(window.mnemo.vaultEncryption.status);
    const ARMED = { armed: true, envelope: 'os-keystore', createdAt: null, osKeystoreAvailable: true, activationPending: false, portableEnvelopeAvailable: true, portableArmingPossible: true };
    status
      .mockResolvedValueOnce({ success: true, data: ARMED } as never)
      .mockResolvedValueOnce({ success: false, error: 'STATUS_UNREADABLE' } as never);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(<VaultEncryptionSection carrierVersion={0} />);
    expect(await screen.findByText('The vaults are encrypted at rest.')).toBeTruthy();

    // « Lock now » in the carrier card: the state is read again, and the read fails.
    rerender(<VaultEncryptionSection carrierVersion={1} />);
    expect(await screen.findByText(/STATUS_UNREADABLE/)).toBeTruthy();
    expect(screen.getByText('The vaults are encrypted at rest.')).toBeTruthy();
    expect(screen.queryByText(/stored in cleartext/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Enable encryption/ })).toBeNull();
    warn.mockRestore();
  });

  it('opens on the Security tab when a link asks for it, for that visit', async () => {
    openSettingsAt({ page: 'backup', tab: 'security' });
    render(<BackupSettings />);
    await waitFor(() => expect(screen.getByRole('tab', { name: /Security/ }).getAttribute('aria-selected')).toBe('true'));
    expect(peekSettingsDeepLink()).toBeNull();
    // The person's own remembered tab is not overwritten by a link.
    expect(localStorage.getItem('mnemo:backup_settings_tab')).toBeNull();
  });
});
