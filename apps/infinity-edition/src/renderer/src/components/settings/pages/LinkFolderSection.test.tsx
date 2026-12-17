// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The one « link a folder » brick: it reads the vaults itself when not given
 * them (three states), never picks a vault for the person, and links a known
 * folder without a dialog.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LinkFolderSection from './LinkFolderSection';
import { consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

const vault = () => window.mnemo.vault as unknown as { scanTree: ReturnType<typeof vi.fn> };
const dialog = () => window.mnemo.dialog as unknown as { selectFolder: ReturnType<typeof vi.fn> };

const NOTES = {
  manifest: { id: 'v-notes', displayName: 'Notes', type: 'CUSTOM', color: '#888', absolutePath: 'C:/vaults/notes', permissions: { protection: 'NORMAL' }, docWatchTargets: [] },
  children: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vault().scanTree.mockResolvedValue({ success: true, nodes: [NOTES] });
  dialog().selectFolder = vi.fn().mockResolvedValue(null);
});

describe('LinkFolderSection', () => {
  it('reads the vaults itself and offers them, none chosen for the person', async () => {
    render(<LinkFolderSection onLinked={vi.fn()} />);
    const select = await screen.findByRole('combobox');
    expect((select as HTMLSelectElement).value).toBe('');
    expect((screen.getByTestId('link-folder-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('says the vaults could not be read instead of « no vault »', async () => {
    vault().scanTree.mockResolvedValue({ success: false, nodes: [], error: 'LOCKED' });
    render(<LinkFolderSection onLinked={vi.fn()} />);
    expect((await screen.findByTestId('link-folder-read-error')).textContent).toContain('LOCKED');
    expect(screen.queryByTestId('import-doors-no-vault')).toBeNull();
  });

  it('shows a loading line first', () => {
    vault().scanTree.mockReturnValue(new Promise(() => {}));
    render(<LinkFolderSection onLinked={vi.fn()} />);
    expect(screen.getByTestId('link-folder-loading')).toBeTruthy();
  });

  it('links a folder already known without opening the folder dialog', async () => {
    const user = userEvent.setup();
    render(<LinkFolderSection onLinked={vi.fn()} presetPath="C:/Notion export" />);
    await user.selectOptions(await screen.findByRole('combobox'), 'v-notes');
    await user.click(screen.getByTestId('link-folder-button'));
    expect(dialog().selectFolder).not.toHaveBeenCalled();
    expect(screen.getByText('C:/Notion export')).toBeTruthy();
  });

  it('uses the vaults it is given, without reading them again', async () => {
    render(<LinkFolderSection nodes={[NOTES] as never} onLinked={vi.fn()} />);
    expect(await screen.findByRole('combobox')).toBeTruthy();
    expect(vault().scanTree).not.toHaveBeenCalled();
  });
});

/**
 * connectors-no-vault-pointer (2026-11-14): with no vault to take a folder,
 * the sentence said « a vault is created with the button at the top of the
 * page ». True in Settings › Vaults, which passes the tree; in Connectors,
 * which reads it here, that button does not exist.
 */
describe('LinkFolderSection with no vault to take a folder', () => {
  it('read here (Connectors): says it plainly and offers the way to Vaults', async () => {
    const user = userEvent.setup();
    consumeSettingsDeepLink();
    vault().scanTree.mockResolvedValue({ success: true, nodes: [] });
    render(<LinkFolderSection onLinked={vi.fn()} />);
    expect((await screen.findByTestId('import-doors-no-vault')).textContent).toBe('No vault can take a folder yet.');
    await user.click(screen.getByTestId('link-folder-open-vaults'));
    // On the vault list, whose header creates one: without a tab, Vaults opened
    // on the tab remembered last, Maintenance as well (review, 2026-11-14).
    expect(consumeSettingsDeepLink()).toEqual({ page: 'vaults', tab: 'vaults' });
  });

  it('given the tree (Vaults): keeps pointing at the create button above, with no button of its own', async () => {
    render(<LinkFolderSection nodes={[]} onLinked={vi.fn()} />);
    expect((await screen.findByTestId('import-doors-no-vault')).textContent).toMatch(/button at the top of the page/);
    expect(screen.queryByTestId('link-folder-open-vaults')).toBeNull();
  });

  // Second pass (2026-11-14): with no vault FOLDER set at all, main refuses the
  // tree with the English sentence « No vault root configured ». The section
  // printed « The vaults could not be read: No vault root configured », with
  // no way out, under Notion's « Or choose another vault » and every folder tile.
  it('with no vault folder set at all: says so in the person\'s language and offers the way to Vaults', async () => {
    const user = userEvent.setup();
    consumeSettingsDeepLink();
    vault().scanTree.mockResolvedValue({ success: false, nodes: [], error: 'No vault root configured' });
    render(<LinkFolderSection onLinked={vi.fn()} plainButtons />);
    const line = await screen.findByTestId('link-folder-no-root');
    expect(line.textContent).toContain('No vault folder is set on this machine yet.');
    expect(line.textContent).not.toMatch(/No vault root configured|could not be read/);
    expect(screen.queryByTestId('link-folder-read-error')).toBeNull();
    await user.click(screen.getByTestId('link-folder-open-vaults'));
    expect(consumeSettingsDeepLink()).toEqual({ page: 'vaults', tab: 'vaults' });
  });
  // Main-side pass (doc 169 §11.7): a folder set but not there says so in words,
  // never « finish the setup » and never the bare code.
  it('a vault folder set but not there is said in words, without the code', async () => {
    vault().scanTree.mockResolvedValue({ success: false, nodes: [], error: 'VAULT_ROOT_UNREADABLE' });
    render(<LinkFolderSection onLinked={vi.fn()} plainButtons />);
    const line = await screen.findByTestId('link-folder-read-error');
    expect(line.textContent).toBe('The vault folder set on this machine cannot be found or read.');
    expect(screen.queryByTestId('link-folder-no-root')).toBeNull();
  });
});
