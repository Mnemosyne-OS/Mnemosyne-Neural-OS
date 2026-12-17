// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NewNoteVaultDialog.test — the question "+" asks when its folder feeds no
 * vault, on the REAL binding context (only the scan is mocked).
 *
 * What it guards: the note is created in the folder the flow RESOLVED (not the
 * one "+" was pressed for), "without a vault" is an explicit choice that
 * creates in the original folder, and nothing is created on the way out.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotesVaultBindingProvider, NOTES_LINK_MARKER } from './NotesVaultBindingContext';
import NewNoteVaultDialog from './NewNoteVaultDialog';

const NOTES = 'C:/notes';

beforeEach(() => {
  vi.clearAllMocks();
  window.mnemo.vault.scanTree = vi.fn().mockResolvedValue({
    success: true,
    nodes: [{
      manifest: {
        id: 'a', displayName: 'Alpha', absolutePath: 'C:/v/a', type: 'PERSONAL',
        docWatchTargets: [{ path: `${NOTES}/alpha`, description: NOTES_LINK_MARKER, enabled: true, depth: -1 }],
      },
      children: [],
    }, {
      manifest: { id: 'b', displayName: 'Beta', absolutePath: 'C:/v/b', type: 'PERSONAL', docWatchTargets: [] },
      children: [],
    }],
  });
  window.mnemo.vault.setDocWatch = vi.fn().mockResolvedValue({ success: true, watched: true });
});

function mount(originalFolder?: string) {
  const onCreate = vi.fn();
  const onCancel = vi.fn();
  render(
    <NotesVaultBindingProvider>
      <NewNoteVaultDialog notesDir={NOTES} originalFolder={originalFolder} onCreate={onCreate} onCancel={onCancel} />
    </NotesVaultBindingProvider>,
  );
  return { onCreate, onCancel };
}

describe('the new-note vault question', () => {
  it('creates the note in the folder of the vault picked, not where "+" was pressed', async () => {
    const user = userEvent.setup();
    const { onCreate } = mount(`${NOTES}/loose-folder`);
    await user.click(await screen.findByTitle('C:/v/a'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(`${NOTES}/alpha`));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('offers EVERY vault at once, not only those already receiving notes', async () => {
    // Field report 2026-09-23: the short list showed 3 vaults and hid 41 behind
    // a reveal row — the vault a note belongs in often has no notes yet.
    mount();
    expect(await screen.findByTitle('C:/v/b')).toBeTruthy();
    expect(screen.queryByText(/show \d+ more/i)).toBeNull();
  });

  it('"without a vault" is a choice: it creates where "+" was pressed', async () => {
    const user = userEvent.setup();
    const { onCreate } = mount(`${NOTES}/loose-folder`);
    await user.click(await screen.findByRole('button', { name: /without a vault/i }));
    expect(onCreate).toHaveBeenCalledWith(`${NOTES}/loose-folder`);
  });

  it('Escape leaves without creating anything', async () => {
    const user = userEvent.setup();
    const { onCreate, onCancel } = mount();
    await screen.findByTitle('C:/v/a');
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalled();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('Escape still leaves once the picker is gone (the "no folder" step)', async () => {
    const user = userEvent.setup();
    const { onCreate, onCancel } = mount();
    await user.click(await screen.findByTitle('C:/v/b'));
    await screen.findByRole('button', { name: /create the folder/i });
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalled();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('a press inside the card never counts as "outside" for the picker', async () => {
    const user = userEvent.setup();
    const { onCancel } = mount();
    await screen.findByTitle('C:/v/a');
    await user.click(screen.getByRole('heading'));
    expect(onCancel).not.toHaveBeenCalled();
  });
});
