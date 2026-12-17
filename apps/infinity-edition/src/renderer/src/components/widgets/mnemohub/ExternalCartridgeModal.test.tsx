// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExternalCartridgeModal.test.tsx — the user-facing door for an outside cartridge.
 *
 * The point of these cases is the WORDING of a refusal. Main answers `linkDev` /
 * `checkRepo` / `install` in codes, and this modal used to word exactly one of
 * them: everything else reached the screen raw, so someone who picked `dist/`
 * read "It did not go through / MANIFEST_IN_PARENT". The codes are now shared
 * with the creator door (devLinkErrors), and every assertion below is on the
 * SENTENCE — matching the code would pass on the very bug this fixes.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { ExternalCartridgeModal } from './ExternalCartridgeModal';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

function open() {
  const onInstalled = vi.fn();
  render(<ExternalCartridgeModal onClose={vi.fn()} onInstalled={onInstalled} />);
  return { onInstalled };
}

/** Walk the folder door as far as its refusal. */
async function refuseFolderWith(error: string) {
  mockMnemo.dialog.selectFolder.mockResolvedValueOnce('C:\\dev\\my-app\\dist');
  mockMnemo.plugins.linkDev.mockResolvedValueOnce({ success: false, error });
  await act(async () => { open(); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /a folder/i })); });
}

/** Walk the repo door as far as its install refusal. */
async function refuseInstallWith(error: string) {
  mockMnemo.plugins.checkRepo.mockResolvedValueOnce({ success: true, data: { id: '@dev/my-app', version: '1.0.0' } });
  mockMnemo.plugins.install.mockResolvedValueOnce({ success: false, error });
  let opened!: ReturnType<typeof open>;
  await act(async () => { opened = open(); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /a repository/i })); });
  fireEvent.change(screen.getByPlaceholderText(/github\.com/i), { target: { value: 'https://github.com/dev/my-app' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /read it/i })); });
  await waitFor(() => expect(screen.getByText(/@dev\/my-app · v1\.0\.0/)).toBeInTheDocument());
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^install$/i })); });
  return opened;
}

describe('ExternalCartridgeModal', () => {
  it('words every folder-link code instead of printing it', async () => {
    // The sentence must name the fix (link the root, not dist/), and the raw
    // code must be nowhere on screen.
    await refuseFolderWith('MANIFEST_IN_PARENT');
    await waitFor(() => expect(screen.getByText(/one folder up/i)).toBeInTheDocument());
    expect(screen.queryByText(/MANIFEST_IN_PARENT/)).not.toBeInTheDocument();
    cleanup();

    await refuseFolderWith('LAYER2_NOT_CARTRIDGE');
    await waitFor(() => expect(screen.getByText(/Layer 2 app/i)).toBeInTheDocument());
    cleanup();

    await refuseFolderWith('NO_MANIFEST');
    await waitFor(() => expect(screen.getByText(/No mnemo-plugin\.json found/i)).toBeInTheDocument());
    cleanup();

    await refuseFolderWith('ALREADY_LINKED');
    await waitFor(() => expect(screen.getByText(/already linked/i)).toBeInTheDocument());
    cleanup();

    await refuseFolderWith('ID_CONFLICT');
    await waitFor(() => expect(screen.getByText(/same id is already installed/i)).toBeInTheDocument());
  });

  // This door is not the dev dashboard: the person spent their one free
  // cartridge, they did not use a dev slot. Same code, deliberately different
  // sentence — and the ONLY failure that gets the license button.
  it('says the quota in the user terms, and offers the license only there', async () => {
    await refuseFolderWith('DEV_LINK_LICENSE_REQUIRED');
    await waitFor(() => expect(screen.getByText(/free external cartridge is already used/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /get a license/i })).toBeInTheDocument();
    cleanup();

    // A wrong folder has nothing to buy — the way out is picking another folder.
    await refuseFolderWith('MANIFEST_IN_PARENT');
    await waitFor(() => expect(screen.getByText(/one folder up/i)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /get a license/i })).not.toBeInTheDocument();
  });

  // Main also refuses with plain prose (a bad URL, a dead download). That text
  // is information: showing it beats flattening it into "Unknown error".
  it('passes main own prose through, and only invents a message when there is none', async () => {
    mockMnemo.plugins.checkRepo.mockResolvedValueOnce({
      success: false,
      error: 'Untrusted repository URL. Only HTTPS from github.com allowed.',
    });
    await act(async () => { open(); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /a repository/i })); });
    fireEvent.change(screen.getByPlaceholderText(/github\.com/i), { target: { value: 'http://evil.test/x' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /read it/i })); });
    await waitFor(() => expect(screen.getByText(/Untrusted repository URL/i)).toBeInTheDocument());
    cleanup();

    mockMnemo.dialog.selectFolder.mockResolvedValueOnce('C:\\dev\\my-app');
    mockMnemo.plugins.linkDev.mockResolvedValueOnce({ success: false });
    await act(async () => { open(); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /a folder/i })); });
    await waitFor(() => expect(screen.getByText(/unknown error/i)).toBeInTheDocument());
  });

  it('words a repo install refusal too — the codes are the same handler family', async () => {
    mockMnemo.plugins.checkRepo.mockResolvedValueOnce({ success: true, data: { id: '@dev/my-app', version: '1.0.0' } });
    mockMnemo.plugins.install.mockResolvedValueOnce({ success: false, error: 'ID_CONFLICT' });
    const { onInstalled } = open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /a repository/i })); });
    fireEvent.change(screen.getByPlaceholderText(/github\.com/i), { target: { value: 'https://github.com/dev/my-app' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /read it/i })); });
    await waitFor(() => expect(screen.getByText(/@dev\/my-app · v1\.0\.0/)).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^install$/i })); });
    await waitFor(() => expect(screen.getByText(/same id is already installed/i)).toBeInTheDocument());
    // Nothing landed — the caller's lists must not be told otherwise.
    expect(onInstalled).not.toHaveBeenCalled();
  });

  // The repo door reaches the INSTALL gates, a different code family from the
  // folder diagnostics. The modal knew neither at first, then only the folder
  // half — so an offline install still printed "NETWORK_OFFLINE" at the user.
  it('words the install gates its repo door can actually hit', async () => {
    await refuseInstallWith('NETWORK_OFFLINE');
    await waitFor(() => expect(screen.getByText(/needs an internet connection/i)).toBeInTheDocument());
    expect(screen.queryByText(/NETWORK_OFFLINE/)).not.toBeInTheDocument();
    cleanup();

    await refuseInstallWith('FOUNDERS_REQUIRED');
    await waitFor(() => expect(screen.getByText(/reserved for Mnemosyne OS founders/i)).toBeInTheDocument());
    cleanup();

    await refuseInstallWith('WALLET_LOCKED');
    await waitFor(() => expect(screen.getByText(/wallet is locked/i)).toBeInTheDocument());
    cleanup();

    // A download that did not match its published fingerprint is a security
    // signal, and it used to reach the user as a word in capitals.
    await refuseInstallWith('SHA256_MISMATCH');
    await waitFor(() => expect(screen.getByText(/does not match the fingerprint/i)).toBeInTheDocument());
    cleanup();

    await refuseInstallWith('NO_ROOT_MANIFEST');
    await waitFor(() => expect(screen.getByText(/no mnemo-plugin\.json at its root/i)).toBeInTheDocument());
  });

  // Installing is all this modal does, so LICENSE_REQUIRED must say "install"
  // and never borrow the launch sentence.
  it('says LICENSE_REQUIRED about installing, not about launching', async () => {
    await refuseInstallWith('LICENSE_REQUIRED');
    await waitFor(() => expect(screen.getByText(/required to install this cartridge/i)).toBeInTheDocument());
    expect(screen.queryByText(/to launch/i)).not.toBeInTheDocument();
  });

  // The off-catalog rail hands a URL straight to this door. It saves the paste
  // and NOTHING else: the manifest is still read, and the confirmation is still
  // on a name and a version.
  it('opens on the repo door with a handed-in URL, and still confirms on the manifest', async () => {
    mockMnemo.plugins.checkRepo.mockResolvedValueOnce({ success: true, data: { id: '@mnemosyne-plugins/ariadne', displayName: 'Ariadne', version: '0.6.0' } });
    await act(async () => {
      render(<ExternalCartridgeModal onClose={vi.fn()} onInstalled={vi.fn()} initialUrl="https://github.com/Mnemosyne-OS/Ariadne" />);
    });

    const field = screen.getByPlaceholderText(/github\.com/i) as HTMLInputElement;
    expect(field.value).toBe('https://github.com/Mnemosyne-OS/Ariadne');
    // 🚨 Nothing is installed by arriving here — the chooser was skipped, not
    // the reading.
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /read it/i })); });
    expect(mockMnemo.plugins.checkRepo).toHaveBeenCalledWith('https://github.com/Mnemosyne-OS/Ariadne');
    await waitFor(() => expect(screen.getByText(/Ariadne · v0\.6\.0/)).toBeInTheDocument());
    expect(mockMnemo.plugins.install).not.toHaveBeenCalled();
  });

  it('without a handed-in URL it is the chooser it has always been', async () => {
    await act(async () => { open(); });
    expect(screen.getByRole('button', { name: /a folder/i })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/github\.com/i)).not.toBeInTheDocument();
  });

  // Field, 2026-09-17: the second press on a cartridge that had just installed
  // answered with a red "It did not go through" over
  // « Plugin directory already exists: C:\Users\ada\AppData\Roaming\… » —
  // about something that was on the machine and working.
  it('🚨 already installed is an OUTCOME, not a failure', async () => {
    const { onInstalled } = await refuseInstallWith('ALREADY_INSTALLED');
    await waitFor(() => expect(screen.getByText(/already installed/i)).toBeInTheDocument());

    // None of the failure furniture: no "it did not go through", no retry-shaped
    // Back, no way out to buy a license for something that is already here.
    expect(screen.queryByText(/did not go through/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^back$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/license/i)).not.toBeInTheDocument();
    // And no path, no code, no English left over from main.
    expect(screen.queryByText(/already exists|AppData|Roaming/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/ALREADY_INSTALLED/)).not.toBeInTheDocument();

    // 🚨 The caller is told, because a list that still offers to install this
    // is exactly how the same press arrived twice.
    expect(onInstalled).toHaveBeenCalled();
  });

  it('a leftover folder in the way says what to do about it', async () => {
    await refuseInstallWith('ORPHAN_DIR_IN_THE_WAY');
    await waitFor(() => expect(screen.getByText(/leftover folder/i)).toBeInTheDocument());
    // This one IS a failure, and it keeps the failure screen.
    expect(screen.getByText(/did not go through/i)).toBeInTheDocument();
    expect(screen.getByText(/orphan-folders section/i)).toBeInTheDocument();
  });

  it('clears the failure when going back, so the next attempt starts clean', async () => {
    await refuseFolderWith('DEV_LINK_LICENSE_REQUIRED');
    await waitFor(() => expect(screen.getByText(/free external cartridge is already used/i)).toBeInTheDocument());

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^back$/i })); });
    expect(screen.queryByText(/free external cartridge is already used/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /a folder/i })).toBeInTheDocument();
  });

  it('🚨 the chooser has a way back to the store', () => {
    const onClose = vi.fn();
    render(<ExternalCartridgeModal onClose={onClose} onInstalled={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^← back$/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
