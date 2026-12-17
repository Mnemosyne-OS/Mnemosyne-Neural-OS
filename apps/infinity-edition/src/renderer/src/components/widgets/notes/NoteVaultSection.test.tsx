// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteVaultSection.test — the inspector's vault line, mounted on the REAL
 * binding context (the scan is the only thing mocked).
 *
 * The model has its own tests. This file holds the seams a green model would
 * not see: the manifest scan reaching the line, the picker reaching the move,
 * and the "no folder for this vault" branch doing its three steps in order —
 * create, link, THEN move (a move before the link lands the note in a folder
 * no vault watches yet, and the watcher's first pass is what ingests it).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotesVaultBindingProvider, NOTES_LINK_MARKER } from './NotesVaultBindingContext';
import NoteVaultSection from './NoteVaultSection';

const NOTES = 'C:/notes';

function scan(extraTargetsForB: Array<Record<string, unknown>> = []) {
  window.mnemo.vault.scanTree = vi.fn().mockResolvedValue({
    success: true,
    nodes: [
      {
        manifest: {
          id: 'a', displayName: 'Alpha', absolutePath: 'C:/v/a', type: 'PERSONAL',
          docWatchTargets: [{ path: `${NOTES}/alpha`, description: NOTES_LINK_MARKER, enabled: true, depth: -1 }],
        },
        children: [],
      },
      {
        manifest: {
          id: 'b', displayName: 'Beta', absolutePath: 'C:/v/b', type: 'PERSONAL',
          docWatchTargets: extraTargetsForB,
        },
        children: [],
      },
    ],
  });
}

function mount(path: string, onMoveToFolder = vi.fn().mockResolvedValue('moved')) {
  render(
    <NotesVaultBindingProvider>
      <NoteVaultSection path={path} notesDir={NOTES} onMoveToFolder={onMoveToFolder} />
    </NotesVaultBindingProvider>,
  );
  return onMoveToFolder;
}

/**
 * Presses a vault row. The picker opens on the vaults already receiving notes
 * and holds the rest behind a reveal row — pressed first when needed.
 */
async function pickVault(user: ReturnType<typeof userEvent.setup>, absolutePath: string) {
  // The current vault's row carries " — current" after its path.
  const title = (t: string) => t.startsWith(absolutePath);
  if (!screen.queryByTitle(title)) await user.click(await screen.findByText(/show \d+ more/i));
  await user.click(await screen.findByTitle(title));
}

beforeEach(() => {
  vi.clearAllMocks();
  scan();
  window.mnemo.vault.setDocWatch = vi.fn().mockResolvedValue({ success: true, watched: true });
  window.mnemo.dialog.mkdir = vi.fn().mockResolvedValue({ success: true });
  window.mnemo.dialog.selectFolder = vi.fn().mockResolvedValue(null);
});

describe('what the line says', () => {
  it('names the vault a note enters through its folder', async () => {
    mount(`${NOTES}/alpha/sub/idea.md`);
    expect(await screen.findByText('Alpha')).toBeTruthy();
    expect(screen.getByRole('button', { name: /change vault/i })).toBeTruthy();
  });

  it('says out loud that a note in an unlinked folder is in no memory', async () => {
    mount(`${NOTES}/loose.md`);
    expect(await screen.findByText(/no vault/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /put in a vault/i })).toBeTruthy();
  });

  it('says "unknown" outside the binding context, never "no vault"', () => {
    render(<NoteVaultSection path={`${NOTES}/loose.md`} notesDir={NOTES} />);
    expect(screen.getByText(/unknown in this window/i)).toBeTruthy();
    expect(screen.queryByText(/^no vault/i)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('changing the vault', () => {
  it('moves the note into the one notes folder the chosen vault already has', async () => {
    const user = userEvent.setup();
    const move = mount(`${NOTES}/loose.md`);
    await user.click(await screen.findByRole('button', { name: /put in a vault/i }));
    await pickVault(user, 'C:/v/a');
    await waitFor(() => expect(move).toHaveBeenCalledWith(`${NOTES}/alpha`));
    expect(window.mnemo.vault.setDocWatch).not.toHaveBeenCalled();
  });

  it('for a vault without a folder: creates it, links it, THEN moves', async () => {
    const user = userEvent.setup();
    const order: string[] = [];
    vi.mocked(window.mnemo.dialog.mkdir).mockImplementation(async () => { order.push('mkdir'); return { success: true }; });
    vi.mocked(window.mnemo.vault.setDocWatch).mockImplementation(async () => { order.push('link'); return { success: true, watched: true }; });
    const move = mount(`${NOTES}/loose.md`, vi.fn().mockImplementation(async () => { order.push('move'); return 'moved'; }));

    await user.click(await screen.findByRole('button', { name: /put in a vault/i }));
    await pickVault(user, 'C:/v/b');
    await user.click(await screen.findByRole('button', { name: /create the folder/i }));

    await waitFor(() => expect(move).toHaveBeenCalledWith(`${NOTES}/Beta`));
    expect(window.mnemo.dialog.mkdir).toHaveBeenCalledWith(`${NOTES}/Beta`);
    expect(vi.mocked(window.mnemo.vault.setDocWatch).mock.calls[0]?.[0]).toBe('C:/v/b');
    expect(vi.mocked(window.mnemo.vault.setDocWatch).mock.calls[0]?.[1]?.path).toBe(`${NOTES}/Beta`);
    expect(order).toEqual(['mkdir', 'link', 'move']);
  });

  it('cancelling the OS folder dialog goes back to the choice, moves nothing, says no error', async () => {
    const user = userEvent.setup();
    const move = mount(`${NOTES}/loose.md`);
    await user.click(await screen.findByRole('button', { name: /put in a vault/i }));
    await pickVault(user, 'C:/v/b');
    await user.click(await screen.findByRole('button', { name: /choose an existing folder/i }));

    expect(await screen.findByRole('button', { name: /create the folder/i })).toBeTruthy();
    expect(move).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('refuses a picked folder that already feeds ANOTHER vault', async () => {
    const user = userEvent.setup();
    vi.mocked(window.mnemo.dialog.selectFolder).mockResolvedValue(`${NOTES}/alpha`);
    const move = mount(`${NOTES}/loose.md`);
    await user.click(await screen.findByRole('button', { name: /put in a vault/i }));
    await pickVault(user, 'C:/v/b');
    await user.click(await screen.findByRole('button', { name: /choose an existing folder/i }));

    expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringMatching(/already feeds Alpha/));
    expect(move).not.toHaveBeenCalled();
    expect(window.mnemo.vault.setDocWatch).not.toHaveBeenCalled();
  });

  it('does not move a note that is already in the chosen vault', async () => {
    // Beta watches the whole notes root, so the note is in BOTH vaults. The
    // picker greys out only the first (the "current" row); Beta stays pressable.
    scan([{ path: NOTES, enabled: true, depth: -1 }]);
    const user = userEvent.setup();
    const move = mount(`${NOTES}/alpha/idea.md`);
    expect(await screen.findByText('Beta')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /change vault/i }));
    await pickVault(user, 'C:/v/b');
    expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringMatching(/already in Beta/));
    expect(move).not.toHaveBeenCalled();
  });
});
