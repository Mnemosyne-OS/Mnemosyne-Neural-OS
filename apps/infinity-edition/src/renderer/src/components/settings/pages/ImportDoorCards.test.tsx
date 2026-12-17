// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings › Vaults › Import: one card per way content comes in.
 *
 *   - The folder card offers only the vaults a person may point a folder at,
 *     chooses none for them, and opens the vault panel's own DocWatch dialog.
 *   - The Conversations and Notes cards open those windows, never toggle them.
 *   - The Notes line names the Notes button by its own label.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ImportDoorCards from './ImportDoorCards';
import { linkableVaults } from './importDoorsModel';
import { translate } from '../../../i18n/useI18n';
import { VOICE_ACTION_EVENT, type VoiceActionDetail } from '../../../lib/keybindings';
import type { VaultManifest, VaultTreeNode } from './vault/vaultTypes';

// The dialog is the vault panel's: here it only has to say what it was given.
vi.mock('./ConfigureDocWatchModal', () => ({
  default: (p: { vault: { id: string }; initialPath?: string; onSuccess: () => void; onClose: () => void }) => (
    <div data-testid="docwatch-modal" data-vault={p.vault.id} data-path={p.initialPath}>
      <button onClick={p.onSuccess}>modal-ok</button>
      <button onClick={p.onClose}>modal-close</button>
    </div>
  ),
}));

const dialog = () => window.mnemo.dialog as unknown as { selectFolder: ReturnType<typeof vi.fn> };

function manifest(id: string, extra: Partial<VaultManifest> = {}): VaultManifest {
  return {
    id, displayName: `Vault ${id}`, type: 'PERSONAL', color: '', icon: '', description: '',
    absolutePath: `C:/vaults/${id}`, parentId: null,
    permissions: { protection: 'NORMAL', mixableWith: ['*'], multiWindow: false, visibleInNeuralMap: true },
    docWatchTargets: [], spineMotors: [], snapshots: [], createdAt: '', updatedAt: '',
    ...extra,
  };
}
const node = (m: VaultManifest, children: VaultTreeNode[] = []): VaultTreeNode => ({ manifest: m, children, depth: 0 });

const TREE: VaultTreeNode[] = [
  node(manifest('notes'), [node(manifest('notes-sub'))]),
  node(manifest('APP-crm', { appSandbox: { appId: 'crm', createdAt: '' } })),
  node(manifest('law', { knowledgePack: { appId: 'mnemo-law', pack: 'austin' } })),
];

const LINK = translate('importDoors.obsidian.link');

beforeEach(() => {
  vi.clearAllMocks();
  dialog().selectFolder = vi.fn().mockResolvedValue(null);
});
afterEach(cleanup);

describe('linkableVaults', () => {
  it('keeps every vault and sub-vault, in tree order, minus app sandboxes and Memory Packs', () => {
    expect(linkableVaults(TREE).map(v => v.id)).toEqual(['notes', 'notes-sub']);
  });
});

describe('ImportDoorCards — the folder card', () => {
  it('offers only the linkable vaults, and chooses none of them', () => {
    render(<ImportDoorCards nodes={TREE} onLinked={vi.fn()} />);
    const select = screen.getByRole('combobox', { name: translate('importDoors.obsidian.vaultLabel') }) as HTMLSelectElement;
    const offered = [...select.options].filter(o => !o.disabled).map(o => o.value);
    expect(offered).toEqual(['notes', 'notes-sub']);
    expect(select.value).toBe('');
    expect((screen.getByRole('button', { name: LINK }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('opens the DocWatch dialog for the chosen vault on the picked folder, then says where it went', async () => {
    dialog().selectFolder.mockResolvedValue('D:/Obsidian/MyVault');
    const onLinked = vi.fn();
    render(<ImportDoorCards nodes={TREE} onLinked={onLinked} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'notes-sub' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: LINK })); });

    expect(dialog().selectFolder).toHaveBeenCalledWith({ title: translate('importDoors.obsidian.pickTitle') });
    const modal = await screen.findByTestId('docwatch-modal');
    expect(modal.getAttribute('data-vault')).toBe('notes-sub');
    expect(modal.getAttribute('data-path')).toBe('D:/Obsidian/MyVault');

    fireEvent.click(screen.getByText('modal-ok'));
    expect(onLinked).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('docwatch-modal')).toBeNull();
    expect(screen.getByTestId('import-doors-linked').textContent)
      .toBe(translate('importDoors.obsidian.linked', { vault: 'Vault notes-sub' }));
  });

  it('opens nothing when the folder dialog is cancelled', async () => {
    render(<ImportDoorCards nodes={TREE} onLinked={vi.fn()} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'notes' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: LINK })); });
    expect(dialog().selectFolder).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('docwatch-modal')).toBeNull();
  });

  it('says why when the folder dialog fails, and gives the button back', async () => {
    dialog().selectFolder.mockRejectedValue(new Error('dialog gone'));
    render(<ImportDoorCards nodes={TREE} onLinked={vi.fn()} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'notes' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: LINK })); });
    expect(screen.getByTestId('import-doors-error').textContent).toContain('dialog gone');
    await waitFor(() => expect((screen.getByRole('button', { name: LINK }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('says so when no vault can take a folder, instead of an empty picker', () => {
    render(<ImportDoorCards nodes={TREE.slice(1)} onLinked={vi.fn()} />);
    expect(screen.getByTestId('import-doors-no-vault').textContent).toBe(translate('importDoors.obsidian.noVault'));
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

describe('ImportDoorCards — the windows', () => {
  const asked: VoiceActionDetail[] = [];
  const listen = (e: Event) => { asked.push((e as CustomEvent<VoiceActionDetail>).detail); };
  beforeEach(() => { asked.length = 0; window.addEventListener(VOICE_ACTION_EVENT, listen); });
  afterEach(() => window.removeEventListener(VOICE_ACTION_EVENT, listen));

  it('opens the Conversations window, never toggles it', () => {
    render(<ImportDoorCards nodes={TREE} onLinked={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: translate('importDoors.openWindow', { window: translate('chatImport.title') }) }));
    expect(asked).toEqual([{ actionId: 'chat-import', open: true }]);
  });

  it('opens the Notes window, and names its import button by that button’s own label', () => {
    render(<ImportDoorCards nodes={TREE} onLinked={vi.fn()} />);
    const notes = translate('notes.widgetTitle');
    fireEvent.click(screen.getByRole('button', { name: translate('importDoors.openWindow', { window: notes }) }));
    expect(asked).toEqual([{ actionId: 'notes', open: true }]);
    expect(screen.getByText(translate('importDoors.notes.where', { window: notes, label: translate('notes.importVault') }))).toBeTruthy();
  });
});
