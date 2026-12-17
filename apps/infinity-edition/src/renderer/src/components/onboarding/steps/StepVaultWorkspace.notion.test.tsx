// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVaultWorkspace.notion.test.tsx — a Notion folder declared on « Ton
 * usage » goes to the « Notion » vault, as in Settings › Connectors (doc 197):
 * the vault is born only when a folder is bound to it, the person can still
 * send the folder elsewhere, and a custom vault they named Notion is reused.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import StepVaultWorkspace from './StepVaultWorkspace';
import { addNoteFolder } from '../declaredNoteFolders';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

type Mock = ReturnType<typeof vi.fn>;
const vault = () => window.mnemo.vault as unknown as Record<string, Mock>;
const NOTION_DIR = 'C:/Users/me/Documents/notion';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vault().selectRootFolder!.mockResolvedValue('C:/vaults');
  vault().initialize!.mockResolvedValue({ success: true, config: {}, vaults: [] });
  vault().create!.mockImplementation(async (o: { displayName: string }) => ({
    success: true,
    manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `C:/vaults/${o.displayName}`, type: 'CUSTOM' },
  }));
  vault().setDocWatch!.mockResolvedValue({ success: true });
});
afterEach(() => cleanup());

function renderStep(profile: Record<string, unknown> = {}) {
  return render(
    <StepVaultWorkspace profile={profile} aiName="Mnemosyne" identity={[]} workspaceFolders={[]} workspaceRepos={[]} onNext={vi.fn()} />,
  );
}

async function create(): Promise<void> {
  const btn = (await screen.findByText('onboarding.continue')).closest('button') as HTMLButtonElement;
  await waitFor(() => expect(btn.disabled).toBe(false));
  fireEvent.click(btn);
  await waitFor(() => expect(vault().setDocWatch).toHaveBeenCalled());
}

const watchedFrom = (dir: string) => vault().setDocWatch!.mock.calls.find(([, target]) => target.path === dir)?.[0];

describe('StepVaultWorkspace, a Notion folder', () => {
  it('goes to the « Notion » vault, born for it', async () => {
    addNoteFolder(NOTION_DIR, 'notion');
    renderStep();
    expect(await screen.findByText(NOTION_DIR)).toBeTruthy();
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('notion');
    await create();
    expect(vault().create).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Notion', parentId: null }));
    expect(watchedFrom(NOTION_DIR)).toBe('C:/vaults/Notion');
  });

  it('creates no Notion vault when the person sends the folder to the main vault', async () => {
    addNoteFolder(NOTION_DIR, 'notion');
    renderStep();
    await screen.findByText(NOTION_DIR);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'perso' } });
    await create();
    expect(vault().create).not.toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Notion' }));
    // The main vault is a real vault at the root, named after the workspace,
    // never the root itself: the root has no manifest and main refuses it.
    const root = vault().initialize!.mock.calls[0]![0].rootPath;
    expect(vault().create).toHaveBeenCalledWith(expect.objectContaining({ parentDir: root, displayName: 'Mnemosyne', parentId: null }));
    expect(watchedFrom(NOTION_DIR)).toBe('C:/vaults/Mnemosyne');
  });

  it('reuses a custom vault the person already named Notion, never a second one', async () => {
    addNoteFolder(NOTION_DIR, 'notion');
    renderStep({ customVaults: [{ displayName: 'notion', color: '#000', icon: 'x' }] });
    await screen.findByText(NOTION_DIR);
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('custom-notion');
    await create();
    expect(vault().create!.mock.calls.filter(([o]) => String(o.displayName).toLowerCase() === 'notion')).toHaveLength(1);
    expect(watchedFrom(NOTION_DIR)).toBe('C:/vaults/notion');
  });

  it('leaves the other notes folders on the main vault', async () => {
    addNoteFolder('C:/Logseq', 'logseq');
    renderStep();
    await screen.findByText('C:/Logseq');
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('perso');
    expect(screen.queryByRole('option', { name: 'Notion' })).toBeNull();
  });
});
