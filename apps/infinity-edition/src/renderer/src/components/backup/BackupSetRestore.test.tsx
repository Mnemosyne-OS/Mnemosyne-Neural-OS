// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackupSetRestore — bringing a set back from a folder (doc 216 §6).
 * Pinned: the sets are listed before any passphrase is asked, the keys-only
 * restore sends keysOnly, and a wrong passphrase is said as such.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BackupSetRestore from './BackupSetRestore';

const backup = { pickFolder: vi.fn(), listSets: vi.fn(), restore: vi.fn(), status: vi.fn() };

const SET: BackupSetView = {
  path: 'E:\\Mnemosyne-Backup\\sets\\2026-11-10T22-00-00Z.json', setId: '2026-11-10T22-00-00Z', createdAt: '2026-11-10T22:00:00Z',
  platform: 'win32', files: 42, plainBytes: 2_000_000_000, secrets: ['licenceEncryptedPrivateKey'], sealedFiles: ['keys.enc'], vaultKey: false, failed: 0, needsPassword: true,
};

beforeEach(() => {
  (window as unknown as { mnemo: unknown }).mnemo = { backup };
  backup.pickFolder.mockResolvedValue({ success: true, data: { path: 'E:\\' } });
  backup.listSets.mockResolvedValue({ success: true, data: { root: 'E:\\Mnemosyne-Backup', sets: [SET] } });
});
afterEach(() => { for (const f of Object.values(backup)) f.mockReset(); });

describe('BackupSetRestore', () => {
  it('lists what the folder holds, the licence included, before asking anything', async () => {
    render(<BackupSetRestore />);
    await userEvent.click(screen.getByTestId('backup-restore-pick'));
    expect(await screen.findByText(/42 files and 2 secrets/)).toBeTruthy();
    expect(screen.getByText(/licence is in it/)).toBeTruthy();
    expect(screen.getByTestId('backup-restore-all')).toBeDisabled();
  });

  it('restores the licence and the keys only, with no restart', async () => {
    backup.restore.mockResolvedValue({ success: true, data: { setId: SET.setId, vaults: 0, homeFiles: 0, relaunching: false, kit: { secrets: [], sealedFiles: [], movedAside: [], vaultKey: 'absent', failed: [] } } });
    render(<BackupSetRestore />);
    await userEvent.click(screen.getByTestId('backup-restore-pick'));
    await userEvent.type(await screen.findByTestId('backup-restore-pass'), 'a long enough passphrase');
    await userEvent.click(screen.getByTestId('backup-restore-keys'));
    await waitFor(() => expect(backup.restore).toHaveBeenCalledWith(SET.path, 'a long enough passphrase', true, false));
    expect((await screen.findByRole('status')).textContent).toMatch(/licence and the keys are back/);
  });

  it('asks before replacing a different wallet found here, then retries with the confirmation', async () => {
    backup.restore
      .mockResolvedValueOnce({ success: false, error: 'WALLET_CONFLICT', detail: 'licence:0xNEW->0xOLD' })
      .mockResolvedValueOnce({ success: true, data: { setId: SET.setId, vaults: 0, homeFiles: 0, relaunching: false, kit: { secrets: [], sealedFiles: [], movedAside: [], vaultKey: 'absent', failed: [] } } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BackupSetRestore />);
    await userEvent.click(screen.getByTestId('backup-restore-pick'));
    await userEvent.type(await screen.findByTestId('backup-restore-pass'), 'a long enough passphrase');
    await userEvent.click(screen.getByTestId('backup-restore-keys'));
    await waitFor(() => expect(backup.restore).toHaveBeenLastCalledWith(SET.path, 'a long enough passphrase', true, true));
    expect(confirm.mock.calls[0]![0]).toMatch(/licence/);
    confirm.mockRestore();
  });

  it('keeps the wallet here when the person declines', async () => {
    backup.restore.mockResolvedValue({ success: false, error: 'WALLET_CONFLICT', detail: 'owner' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<BackupSetRestore />);
    await userEvent.click(screen.getByTestId('backup-restore-pick'));
    await userEvent.type(await screen.findByTestId('backup-restore-pass'), 'a long enough passphrase');
    await userEvent.click(screen.getByTestId('backup-restore-keys'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/kept/);
    expect(backup.restore).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('says a wrong passphrase in words', async () => {
    backup.restore.mockResolvedValue({ success: false, error: 'PASSPHRASE_INVALID' });
    render(<BackupSetRestore />);
    await userEvent.click(screen.getByTestId('backup-restore-pick'));
    await userEvent.type(await screen.findByTestId('backup-restore-pass'), 'wrong one, long enough');
    await userEvent.click(screen.getByTestId('backup-restore-keys'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Wrong password/);
  });

  it('asks for no password for a set made without one', async () => {
    backup.listSets.mockResolvedValue({ success: true, data: { root: 'E:\\Mnemosyne-Backup', sets: [{ ...SET, needsPassword: false }] } });
    backup.restore.mockResolvedValue({ success: true, data: { setId: SET.setId, vaults: 0, homeFiles: 0, relaunching: false, kit: { secrets: [], sealedFiles: [], movedAside: [], vaultKey: 'absent', failed: [] } } });
    render(<BackupSetRestore />);
    await userEvent.click(screen.getByTestId('backup-restore-pick'));
    expect(await screen.findByTestId('backup-restore-no-password')).toBeTruthy();
    expect(screen.queryByTestId('backup-restore-pass')).toBeNull();
    await userEvent.click(screen.getByTestId('backup-restore-keys'));
    await waitFor(() => expect(backup.restore).toHaveBeenCalledWith(SET.path, '', true, false));
  });

  it('says when the folder holds no backup', async () => {
    backup.listSets.mockResolvedValue({ success: false, error: 'NOT_A_BACKUP_FOLDER' });
    render(<BackupSetRestore />);
    await userEvent.click(screen.getByTestId('backup-restore-pick'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/No backup found/);
  });
});

describe('BackupSetRestore on the PC whose backup is set up (2026-11-14)', () => {
  it('lists the sets of the backup folder without the folder picker (backup-legacy-zip-dominates-restore)', async () => {
    render(<BackupSetRestore destination={'E:\\'} />);
    await userEvent.click(screen.getByTestId('backup-restore-destination'));
    await waitFor(() => expect(backup.listSets).toHaveBeenCalledWith('E:\\'));
    expect(backup.pickFolder).not.toHaveBeenCalled();
    expect(await screen.findByText(/42 files and 2 secrets/)).toBeTruthy();
    // Another folder stays one click away.
    expect(screen.getByTestId('backup-restore-pick').textContent).toMatch(/Another folder/);
  });

  it('says the backup folder is unplugged, not that it holds no backup (second pass)', async () => {
    // Main answers NOT_A_BACKUP_FOLDER for a missing drive letter too.
    backup.listSets.mockResolvedValue({ success: false, error: 'NOT_A_BACKUP_FOLDER' });
    backup.status.mockResolvedValue({ success: true, data: { destinationPresent: false } });
    render(<BackupSetRestore destination={'E:\\'} />);
    await userEvent.click(screen.getByTestId('backup-restore-destination'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/not there right now/);
    expect(alert.textContent).not.toMatch(/No backup found/);
  });

  it('main says FOLDER_MISSING itself, for a folder picked too: « not there right now », without asking the status', async () => {
    backup.pickFolder.mockResolvedValue({ success: true, data: { path: 'F:\\Old' } });
    backup.listSets.mockResolvedValue({ success: false, error: 'FOLDER_MISSING' });
    render(<BackupSetRestore />);
    await userEvent.click(screen.getByTestId('backup-restore-pick'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not there right now/);
    expect(backup.status).not.toHaveBeenCalled();
  });

  it('a folder main cannot read is said as such, never as « no backup found »', async () => {
    backup.listSets.mockResolvedValue({ success: false, error: 'FOLDER_UNREADABLE' });
    backup.status.mockResolvedValue({ success: true, data: { destinationPresent: true } });
    render(<BackupSetRestore destination={'E:\\'} />);
    await userEvent.click(screen.getByTestId('backup-restore-destination'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/does not read/);
    expect(alert.textContent).not.toMatch(/No backup found/);
  });

  it('a backup folder that is there but holds no backup still says so', async () => {
    backup.listSets.mockResolvedValue({ success: false, error: 'NOT_A_BACKUP_FOLDER' });
    backup.status.mockResolvedValue({ success: true, data: { destinationPresent: true } });
    render(<BackupSetRestore destination={'E:\\'} />);
    await userEvent.click(screen.getByTestId('backup-restore-destination'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/No backup found/);
  });

  it('says a full restore is under way, and that the app restarts at the end (frozen-spinners-long-restore)', async () => {
    // Minutes of reading and verifying: here it never answers.
    backup.restore.mockReturnValue(new Promise(() => {}));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BackupSetRestore destination={'E:\\'} />);
    await userEvent.click(screen.getByTestId('backup-restore-destination'));
    await userEvent.type(await screen.findByTestId('backup-restore-pass'), 'a long enough passphrase');
    await userEvent.click(screen.getByTestId('backup-restore-all'));

    const progress = await screen.findByTestId('backup-restore-progress');
    expect(progress.textContent).toMatch(/restarts when it is done/);
    // The class globals.css animates (`mnemo-spin`), not `animate-spin`, which nothing defines.
    expect(progress.querySelector('.mnemo-spin')).toBeTruthy();
    expect(document.querySelector('.animate-spin')).toBeNull();
    confirm.mockRestore();
  });
});
