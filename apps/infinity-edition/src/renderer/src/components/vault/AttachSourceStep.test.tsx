// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AttachSourceStep.test — a vault created is a vault offered a source.
 *
 * The defect this pins is a dead end, not a crash: "Create" closed the dialog
 * and left an EMPTY vault on screen with nothing saying that a vault stays empty
 * until a folder feeds it. The attach flow existed, three clicks away, in a
 * panel section you had to already know about.
 *
 * So: both create dialogs must hand over to the step instead of closing, the
 * step must never attach anything on its own, and "Later" must stay a real
 * answer.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import CreateVaultMini from '../widgets/CreateVaultMini';
import AttachSourceStep from './AttachSourceStep';

const CREATED = {
  id: 'uuid-notes',
  displayName: 'Notes',
  absolutePath: 'C:/vaults/notes',
  type: 'CUSTOM',
};

const onCreated = vi.fn();
const onClose = vi.fn();

/** Fills the name and presses Create in the Pad's quick-create dialog. */
async function createVault() {
  render(<CreateVaultMini parentDir="C:/vaults" parentId={null} onCreated={onCreated} onClose={onClose} />);
  fireEvent.change(screen.getByPlaceholderText(/name/i), { target: { value: 'Notes' } });
  fireEvent.click(screen.getByText('Create'));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.vault.create = vi.fn().mockResolvedValue({ success: true, manifest: CREATED });
  window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue(null);
});
afterEach(cleanup);

describe('the step after creation', () => {
  it('offers the new vault a folder instead of closing', async () => {
    await createVault();
    await waitFor(() => expect(screen.getByText(/Feed it now/)).toBeTruthy());
    // The dialog must stay up: onCreated is what closes it in both hosts.
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('"Later" is a real answer — the vault stays created, nothing is attached', async () => {
    await createVault();
    await waitFor(() => expect(screen.getByText('Later')).toBeTruthy());
    fireEvent.click(screen.getByText('Later'));
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(window.mnemo.vault.setDocWatch).not.toHaveBeenCalled();
  });

  it('closes straight away when the create gave no path to attach to', async () => {
    // An older main process (or an unreadable manifest) has no absolutePath —
    // offering a step that cannot pick a folder for anything would be worse.
    window.mnemo.vault.create = vi.fn().mockResolvedValue({ success: true });
    await createVault();
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/Feed it now/)).toBeNull();
  });

  it('a picked folder is attached at once, with the defaults the configure modal would save (2026-11-10)', async () => {
    // The modal used to open on top and save only on its own button: closing
    // it any other way left the vault watching nothing, the folder given twice.
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/docs/research');
    render(<AttachSourceStep vault={CREATED} onDone={onCreated} />);
    fireEvent.click(screen.getByText(/Choose a folder/));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('uuid-notes'));
    expect(window.mnemo.vault.setDocWatch).toHaveBeenCalledWith('C:/vaults/notes', expect.objectContaining({
      path: 'C:/docs/research', depth: 3, enabled: true, lastSyncAt: null,
      extensions: expect.arrayContaining(['.md', '.txt', '.pdf', '.docx', '.csv']),
    }));
    // A git repository is still asked about first (doc 204).
    expect(window.mnemo.vault.analyzeRepoFolder).toHaveBeenCalledWith('C:/docs/research');
  });

  it('a refused attach stays on the step and says why, nothing closes', async () => {
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/docs/research');
    window.mnemo.vault.setDocWatch = vi.fn().mockResolvedValue({ success: false, error: 'TARGET_OVERLAP', overlapPath: 'C:/docs' });
    render(<AttachSourceStep vault={CREATED} onDone={onCreated} />);
    fireEvent.click(screen.getByText(/Choose a folder/));
    expect(await screen.findByText(/C:\/docs/)).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('« Set it up first » opens the configure modal; closing it without saving says nothing was added', async () => {
    window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue('C:/docs/research');
    render(<AttachSourceStep vault={CREATED} onDone={onCreated} />);
    fireEvent.click(screen.getByText(/Set it up first/));
    await waitFor(() => expect(screen.getByDisplayValue('C:/docs/research')).toBeTruthy());
    expect(window.mnemo.vault.setDocWatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('×'));
    expect(await screen.findByRole('status')).toHaveTextContent('No folder was added.');
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe('both create dialogs hand over to the same step', () => {
  const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

  it.each([
    'widgets/CreateVaultMini.tsx',
    'settings/pages/vault/CreateVaultModal.tsx',
  ])('%s mounts AttachSourceStep', file => {
    expect(src(file)).toContain('<AttachSourceStep');
  });
});
