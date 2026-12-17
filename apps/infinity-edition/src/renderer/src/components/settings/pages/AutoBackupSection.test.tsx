// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AutoBackupSection — what the card says and what it sends (doc 216 §5).
 * Pinned: a cloud folder found on the machine is proposed, the passphrase is
 * checked (length, twice) before anything goes to main, the first backup
 * starts right after setup, and an unplugged USB key is said as such.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AutoBackupSection from './AutoBackupSection';

const backup = {
  status: vi.fn(), setup: vi.fn(), update: vi.fn(), runNow: vi.fn(), checkPassphrase: vi.fn(),
  listSets: vi.fn(), restore: vi.fn(), pickFolder: vi.fn(), openFolder: vi.fn(),
};

const base: BackupStatusView = {
  configured: false, passwordProtected: true, settings: { destination: null, frequency: 'daily', keep: 7 }, destinationPresent: false,
  lastRun: null, lastSuccessAt: null, running: null,
  suggestions: [{ kind: 'onedrive', path: 'C:\\Users\\a\\OneDrive' }], minPassphrase: 12,
};

beforeEach(() => {
  (window as unknown as { mnemo: unknown }).mnemo = { backup };
  backup.runNow.mockResolvedValue({ success: true, data: { started: true } });
});
afterEach(() => { for (const f of Object.values(backup)) f.mockReset(); });

describe('AutoBackupSection', () => {
  it('proposes the OneDrive folder found here and refuses a short passphrase without calling main', async () => {
    backup.status.mockResolvedValue({ success: true, data: base });
    render(<AutoBackupSection />);
    await screen.findByTestId('auto-backup-form');
    expect(screen.getByText('C:\\Users\\a\\OneDrive')).toBeTruthy();
    await userEvent.type(screen.getByTestId('auto-backup-pass'), 'short');
    await userEvent.type(screen.getByTestId('auto-backup-pass2'), 'short');
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(backup.setup).not.toHaveBeenCalled();
  });

  it('refuses two different passphrases', async () => {
    backup.status.mockResolvedValue({ success: true, data: base });
    render(<AutoBackupSection />);
    await screen.findByTestId('auto-backup-form');
    await userEvent.type(screen.getByTestId('auto-backup-pass'), 'a long enough passphrase');
    await userEvent.type(screen.getByTestId('auto-backup-pass2'), 'another long passphrase');
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    await screen.findByRole('alert');
    expect(backup.setup).not.toHaveBeenCalled();
  });

  it('sets up with the chosen folder, then starts the first backup at once', async () => {
    backup.status.mockResolvedValue({ success: true, data: base });
    backup.setup.mockResolvedValue({ success: true });
    render(<AutoBackupSection />);
    await screen.findByTestId('auto-backup-form');
    await userEvent.type(screen.getByTestId('auto-backup-pass'), 'a long enough passphrase');
    await userEvent.type(screen.getByTestId('auto-backup-pass2'), 'a long enough passphrase');
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    await waitFor(() => expect(backup.setup).toHaveBeenCalledWith('a long enough passphrase', { destination: 'C:\\Users\\a\\OneDrive', frequency: 'daily' }));
    await waitFor(() => expect(backup.runNow).toHaveBeenCalled());
  });

  it('says the USB key is unplugged, and that plugging it in is enough', async () => {
    backup.status.mockResolvedValue({
      success: true,
      data: {
        ...base, configured: true, settings: { destination: 'E:\\', frequency: 'daily', keep: 7 }, destinationPresent: false,
        lastRun: { at: '2026-11-10T22:00:00Z', ok: false, error: 'DESTINATION_MISSING' },
      },
    });
    render(<AutoBackupSection />);
    const statusLine = await screen.findByRole('status');
    expect(statusLine.textContent).toMatch(/Plug in/);
    expect(screen.getByTestId('auto-backup-last').textContent).toMatch(/unplugged/);
  });

  it('shows an error state with a retry when the status cannot be read', async () => {
    backup.status.mockResolvedValue({ success: false, error: 'BOOM' });
    render(<AutoBackupSection />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/BOOM/);
  });

  it('sets up WITHOUT a password when the person ticks it, after saying what that means', async () => {
    backup.status.mockResolvedValue({ success: true, data: base });
    backup.setup.mockResolvedValue({ success: true });
    render(<AutoBackupSection />);
    await screen.findByTestId('auto-backup-form');
    await userEvent.click(screen.getByTestId('auto-backup-no-password'));
    expect(screen.queryByTestId('auto-backup-pass')).toBeNull();
    expect(screen.getByTestId('auto-backup-no-password-warn').textContent).toMatch(/anyone who opens this folder/);
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    await waitFor(() => expect(backup.setup).toHaveBeenCalledWith('', { destination: 'C:\\Users\\a\\OneDrive', frequency: 'daily', noPassword: true }));
  });

  it('keeps saying, once set up, that a backup without a password is readable by anyone with the folder', async () => {
    backup.status.mockResolvedValue({
      success: true,
      data: { ...base, configured: true, passwordProtected: false, settings: { destination: 'E:\\', frequency: 'daily', keep: 7 }, destinationPresent: true },
    });
    render(<AutoBackupSection />);
    expect((await screen.findByTestId('auto-backup-unprotected')).textContent).toMatch(/without a password/);
  });
});

/** Set up with a password, last run two hours ago. */
const configured = (): BackupStatusView => ({
  ...base, configured: true, passwordProtected: true,
  settings: { destination: 'E:\\', frequency: 'daily', keep: 7 }, destinationPresent: true,
  lastRun: { at: new Date(Date.now() - 2 * 3_600_000).toISOString(), ok: true, plainBytes: 1000, newBytes: 10 },
});

describe('AutoBackupSection once set up (2026-11-14)', () => {
  it('changes the folder alone: no password asked, the key untouched (backup-change-folder-forces-password)', async () => {
    const onStatus = vi.fn();
    backup.status.mockResolvedValue({ success: true, data: configured() });
    backup.pickFolder.mockResolvedValue({ success: true, data: { path: 'G:\\My Drive' } });
    // Once main wrote the new folder, the status says so, with the first run into it going.
    backup.update.mockImplementation(async () => {
      backup.status.mockResolvedValue({
        success: true,
        data: { ...configured(), settings: { destination: 'G:\\My Drive', frequency: 'daily', keep: 7 }, running: { done: 0, total: 40 } },
      });
      return { success: true, data: { destination: 'G:\\My Drive', frequency: 'daily', keep: 7 } };
    });
    render(<AutoBackupSection onStatus={onStatus} />);
    await userEvent.click(await screen.findByTestId('auto-backup-change-folder'));
    await waitFor(() => expect(backup.update).toHaveBeenCalledWith({ destination: 'G:\\My Drive' }));
    expect(backup.setup).not.toHaveBeenCalled();
    expect(screen.queryByTestId('auto-backup-pass')).toBeNull();

    // Second pass: the new folder holds nothing until a run writes into it, so one starts at once.
    await waitFor(() => expect(backup.runNow).toHaveBeenCalledTimes(1));
    // The card shows the new folder, and the restore card hears of it (onStatus).
    expect(await screen.findByText(/Destination: G:\\My Drive/)).toBeTruthy();
    expect(screen.getByTestId('auto-backup-chip').textContent).toMatch(/In progress/);
    expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ settings: expect.objectContaining({ destination: 'G:\\My Drive' }) }));
  });

  it('refuses a new folder while a run is going: that run writes into the folder it started with', async () => {
    // At rest when the card loads; a scheduled run started while the picker was open.
    backup.status
      .mockResolvedValueOnce({ success: true, data: configured() })
      .mockResolvedValue({ success: true, data: { ...configured(), running: { done: 3, total: 40 } } });
    backup.pickFolder.mockResolvedValue({ success: true, data: { path: 'G:\\My Drive' } });
    render(<AutoBackupSection />);
    await userEvent.click(await screen.findByTestId('auto-backup-change-folder'));
    expect((await screen.findByTestId('auto-backup-action-error')).textContent).toMatch(/A backup is running/);
    expect(backup.update).not.toHaveBeenCalled();
    expect(backup.runNow).not.toHaveBeenCalled();
  });

  it('a run that started after the check is refused by main: the busy sentence, no first run', async () => {
    // Main-side pass (doc 169 §11.7): the status read « at rest », main answers ALREADY_RUNNING.
    backup.status.mockResolvedValue({ success: true, data: configured() });
    backup.pickFolder.mockResolvedValue({ success: true, data: { path: 'G:\My Drive' } });
    backup.update.mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' });
    render(<AutoBackupSection />);
    await userEvent.click(await screen.findByTestId('auto-backup-change-folder'));
    expect((await screen.findByTestId('auto-backup-action-error')).textContent).toMatch(/A backup is running/);
    expect(screen.getByTestId('auto-backup-action-error').textContent).not.toMatch(/ALREADY_RUNNING/);
    expect(backup.runNow).not.toHaveBeenCalled();
  });

  it('says when the first backup into the new folder did not start, and which button starts it', async () => {
    backup.status.mockResolvedValue({ success: true, data: configured() });
    backup.pickFolder.mockResolvedValue({ success: true, data: { path: 'G:\\My Drive' } });
    backup.update.mockResolvedValue({ success: true, data: { destination: 'G:\\My Drive', frequency: 'daily', keep: 7 } });
    backup.runNow.mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<AutoBackupSection />);
    await userEvent.click(await screen.findByTestId('auto-backup-change-folder'));
    expect((await screen.findByTestId('auto-backup-action-error')).textContent).toMatch(/did not start: ALREADY_RUNNING\. “Back up now” starts it/);
    warn.mockRestore();
  });

  it('« Add a password » opens on the password fields, and says the sets made without one stay readable', async () => {
    backup.status.mockResolvedValue({ success: true, data: { ...configured(), passwordProtected: false } });
    render(<AutoBackupSection />);
    const add = await screen.findByTestId('auto-backup-change-password');
    expect(add.textContent).toMatch(/Add a password/);
    await userEvent.click(add);
    // It used to open with « No password » ticked, and no field to type one in.
    expect(screen.getByTestId('auto-backup-pass')).toBeTruthy();
    expect((screen.getByTestId('auto-backup-no-password') as HTMLInputElement).checked).toBe(false);
    // A new key for the protected sets: the open ones stay until the first protected set (doc 169 §11.7).
    expect(screen.getByTestId('auto-backup-open-sets').textContent).toMatch(/stay readable without one until the first backup with the password is written\. They are then removed/);
  });

  it('a password added starts a backup at once: until it runs, the folder holds only sets without one (review, 2026-11-14)', async () => {
    backup.status.mockResolvedValue({ success: true, data: { ...configured(), passwordProtected: false } });
    backup.setup.mockResolvedValue({ success: true });
    render(<AutoBackupSection />);
    await userEvent.click(await screen.findByTestId('auto-backup-change-password'));
    await userEvent.type(screen.getByTestId('auto-backup-pass'), 'a long enough passphrase');
    await userEvent.type(screen.getByTestId('auto-backup-pass2'), 'a long enough passphrase');
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    await waitFor(() => expect(backup.setup).toHaveBeenCalledWith('a long enough passphrase', expect.anything()));
    await waitFor(() => expect(backup.runNow).toHaveBeenCalledTimes(1));
  });

  it('a password only changed starts nothing: the key is the same, the sets keep coming', async () => {
    backup.status.mockResolvedValue({ success: true, data: { ...configured(), passwordProtected: true } });
    backup.setup.mockResolvedValue({ success: true });
    render(<AutoBackupSection />);
    await userEvent.click(await screen.findByTestId('auto-backup-change-password'));
    await userEvent.type(screen.getByTestId('auto-backup-pass'), 'another long passphrase');
    await userEvent.type(screen.getByTestId('auto-backup-pass2'), 'another long passphrase');
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    await waitFor(() => expect(backup.setup).toHaveBeenCalled());
    // The fourth read is the save's last one (card, the read before setup, after
    // setup, at the end): a run would have been asked for before it.
    await waitFor(() => expect(backup.status).toHaveBeenCalledTimes(4));
    expect(backup.runNow).not.toHaveBeenCalled();
  });

  it('a run that left files out says « partial » on the title line, not a green tick', async () => {
    backup.status.mockResolvedValue({
      success: true,
      data: {
        ...configured(),
        lastRun: { at: new Date(Date.now() - 2 * 3_600_000).toISOString(), ok: true, plainBytes: 1000, newBytes: 10, failed: ['vaults/notes.db'] },
      },
    });
    render(<AutoBackupSection />);
    expect((await screen.findByTestId('auto-backup-chip')).textContent).toMatch(/Partial backup 2 hours ago/);
    expect(screen.getByTestId('auto-backup-partial').textContent).toMatch(/vaults\/notes\.db/);
  });

  it('changing the password says the backups already made keep the old one', async () => {
    backup.status.mockResolvedValue({ success: true, data: configured() });
    render(<AutoBackupSection />);
    await userEvent.click(await screen.findByTestId('auto-backup-change-password'));
    expect(screen.getByTestId('auto-backup-old-sets').textContent).toMatch(/still open with the old password/);
  });

  it('checks a password against the backup key, and changes nothing', async () => {
    backup.status.mockResolvedValue({ success: true, data: configured() });
    backup.checkPassphrase.mockResolvedValue({ success: true, data: { matches: false } });
    render(<AutoBackupSection />);
    await userEvent.type(await screen.findByTestId('auto-backup-check-pass'), 'a remembered password');
    await userEvent.click(screen.getByTestId('auto-backup-check'));
    await waitFor(() => expect(backup.checkPassphrase).toHaveBeenCalledWith('a remembered password'));
    // Second pass: only the key's current wrap is checked. An old password still
    // opens the sets made before a change, and the sentence no longer says otherwise.
    const said = (await screen.findByTestId('auto-backup-check-result')).textContent;
    expect(said).toMatch(/does not open the next backups/);
    expect(said).toMatch(/still opens with the old one/);
    expect(backup.setup).not.toHaveBeenCalled();
  });

  it('puts the state on the title line: done two hours ago, or failed (backup-status-tiny-and-invisible)', async () => {
    backup.status.mockResolvedValue({ success: true, data: configured() });
    const first = render(<AutoBackupSection />);
    expect((await screen.findByTestId('auto-backup-chip')).textContent).toMatch(/Backed up 2 hours ago/);
    first.unmount();

    backup.status.mockResolvedValue({ success: true, data: { ...configured(), lastRun: { at: '2026-11-10T22:00:00Z', ok: false, error: 'NO_SPACE' } } });
    render(<AutoBackupSection />);
    expect((await screen.findByTestId('auto-backup-chip')).textContent).toMatch(/Last backup failed/);
  });

  it('says in the card when the folder does not open (a USB key unplugged)', async () => {
    backup.status.mockResolvedValue({ success: true, data: configured() });
    backup.openFolder.mockResolvedValue({ success: false, error: 'Failed to open path' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<AutoBackupSection />);
    await userEvent.click(await screen.findByTestId('auto-backup-open'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/does not open: Failed to open path/);
    warn.mockRestore();
  });
});

/**
 * Review of 2026-11-14 (verifier, finding 1): the form of « Change the password »
 * offers the folders too, a second door to another folder without the
 * button's rule. A folder picked there got no first run (in manual mode the
 * new folder stayed empty under a card naming its last backup), the form wrote
 * while a run was going, and a first run main refused was not said. The first
 * three tests are the verifier's probe.
 */
describe('AutoBackupSection — the password form keeps the folder rule (review, finding 1)', () => {
  /** Opens the form from the set-up card and types a valid password twice. */
  async function openFormAndType(): Promise<void> {
    await userEvent.click(await screen.findByTestId('auto-backup-change-password'));
    await userEvent.type(screen.getByTestId('auto-backup-pass'), 'another long passphrase');
    await userEvent.type(screen.getByTestId('auto-backup-pass2'), 'another long passphrase');
  }

  it('a folder changed through the form (password kept) starts a first run into it', async () => {
    backup.status.mockResolvedValue({ success: true, data: configured() });
    backup.setup.mockResolvedValue({ success: true });
    render(<AutoBackupSection />);
    await openFormAndType();
    // The form offers the OneDrive folder found on the machine: another folder than E:\.
    await userEvent.click(screen.getByText('OneDrive'));
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    await waitFor(() => expect(backup.setup).toHaveBeenCalledWith('another long passphrase', { destination: 'C:\\Users\\a\\OneDrive', frequency: 'daily' }));
    await waitFor(() => expect(backup.runNow).toHaveBeenCalledTimes(1));
  });

  it('a folder changed through the form while a run goes is refused, with the button\'s sentence', async () => {
    backup.status.mockResolvedValue({ success: true, data: { ...configured(), running: { done: 1, total: 10 } } });
    backup.setup.mockResolvedValue({ success: true });
    render(<AutoBackupSection />);
    await openFormAndType();
    await userEvent.click(screen.getByText('OneDrive'));
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    expect((await screen.findByRole('alert')).textContent).toBe('A backup is running. Change the folder once it is done.');
    expect(backup.setup).not.toHaveBeenCalled();
    expect(backup.update).not.toHaveBeenCalled();
    expect(backup.runNow).not.toHaveBeenCalled();
  });

  it('a save main refuses because a run started meanwhile says the busy sentence, not the code', async () => {
    // Main-side pass (doc 169 §11.7): the status read « at rest », main answers ALREADY_RUNNING.
    backup.status.mockResolvedValue({ success: true, data: configured() });
    backup.setup.mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' });
    render(<AutoBackupSection />);
    await openFormAndType();
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    expect((await screen.findByRole('alert')).textContent).toBe('A backup is running. Save once it is done.');
    expect(backup.runNow).not.toHaveBeenCalled();
  });

  it('a first run main refuses after a protection change is said, with the button that starts it', async () => {
    backup.status.mockResolvedValue({ success: true, data: { ...configured(), passwordProtected: false } });
    backup.setup.mockResolvedValue({ success: true });
    backup.runNow.mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<AutoBackupSection />);
    await openFormAndType();
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    await waitFor(() => expect(backup.runNow).toHaveBeenCalledTimes(1));
    // The folder did not change: the sentence says « saved », never « the folder is changed ».
    expect((await screen.findByTestId('auto-backup-action-error')).textContent)
      .toBe('Saved, but the first backup did not start: ALREADY_RUNNING. “Back up now” starts it.');
    warn.mockRestore();
  });

  it('a password changed alone waits for a run going too, and says so in its own words', async () => {
    // At rest when the card loads; a scheduled run started while the form was open.
    backup.status
      .mockResolvedValueOnce({ success: true, data: configured() })
      .mockResolvedValue({ success: true, data: { ...configured(), running: { done: 3, total: 40 } } });
    backup.setup.mockResolvedValue({ success: true });
    render(<AutoBackupSection />);
    await openFormAndType();
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    expect((await screen.findByRole('alert')).textContent).toBe('A backup is running. Save once it is done.');
    expect(backup.setup).not.toHaveBeenCalled();
    // The form stays open on what was typed, and the title line follows the run.
    expect((screen.getByTestId('auto-backup-pass') as HTMLInputElement).value).toBe('another long passphrase');
    expect(screen.getByTestId('auto-backup-chip').textContent).toMatch(/In progress/);
  });

  it('a status that does not read right before the save is said, and nothing is sent', async () => {
    backup.status
      .mockResolvedValueOnce({ success: true, data: configured() })
      .mockResolvedValue({ success: false, error: 'STATUS_DOWN' });
    render(<AutoBackupSection />);
    await openFormAndType();
    await userEvent.click(screen.getByTestId('auto-backup-save'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/STATUS_DOWN/);
    expect(backup.setup).not.toHaveBeenCalled();
    expect(backup.runNow).not.toHaveBeenCalled();
  });
});
