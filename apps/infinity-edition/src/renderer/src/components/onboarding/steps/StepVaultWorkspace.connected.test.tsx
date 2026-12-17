// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVaultWorkspace.connected.test.tsx — what was answered before is not
 * asked again (Tony, 30/10): the Obsidian vaults come in linked even when the
 * stage never recorded a choice, an empty choice stays empty, and the git
 * step's projects are shown with where they will go, and a workspace already
 * in the chosen folder is announced with its name kept.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import StepVaultWorkspace from './StepVaultWorkspace';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const OBSIDIAN_KEY = 'mnemo:onboarding_obsidian_vaults';
type Mock = ReturnType<typeof vi.fn>;
const obsidianVaults = () => (window.mnemo.obsidian.vaults as unknown as Mock);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  obsidianVaults().mockResolvedValue({ success: true, data: { vaults: [{ path: 'C:/Notes/Jardin', name: 'Jardin' }] } });
});
afterEach(() => cleanup());

function renderStep(over: { obsidianUser?: boolean; identity?: string[]; folders?: string[]; repos?: string[] } = {}) {
  return render(
    <StepVaultWorkspace
      profile={{ obsidianUser: over.obsidianUser }}
      aiName="Mnemosyne"
      identity={over.identity ?? []}
      workspaceFolders={over.folders ?? []}
      workspaceRepos={over.repos ?? []}
      onNext={vi.fn()}
    />,
  );
}

describe('StepVaultWorkspace, what is already connected', () => {
  it('links the Obsidian vaults when the stage never recorded a choice', async () => {
    renderStep({ obsidianUser: true });
    expect(await screen.findByText('C:/Notes/Jardin')).toBeTruthy();
    expect(screen.getByTestId('folder-declared')).toBeTruthy();
  });

  it('keeps an empty choice empty', async () => {
    localStorage.setItem(OBSIDIAN_KEY, '[]');
    renderStep({ obsidianUser: true });
    await waitFor(() => expect(screen.queryByText('C:/Notes/Jardin')).toBeNull());
    expect(obsidianVaults()).not.toHaveBeenCalled();
  });

  it('asks Obsidian nothing for someone who is not an Obsidian user', () => {
    renderStep({ obsidianUser: false });
    expect(obsidianVaults()).not.toHaveBeenCalled();
    expect(screen.getByText('onboarding.workspace.notesSection')).toBeTruthy();
  });

  it('shows the git step projects and where they go', () => {
    renderStep({ identity: ['developer'], folders: ['C:\\code\\atlas'], repos: ['https://github.com/me/atlas.git', 'https://github.com/me/orbit.git'] });
    const box = screen.getByTestId('vault-projects');
    expect(within(box).getByText('onboarding.workspace.projectsToDev')).toBeTruthy();
    expect(within(box).getByText('C:/code/atlas')).toBeTruthy();
    expect(within(box).getByText('orbit')).toBeTruthy();
    expect(within(box).queryByText('atlas.git')).toBeNull();
  });

  it('says the projects go to the main vault without a development usage', () => {
    renderStep({ identity: ['personal'], folders: ['C:/code/atlas'] });
    expect(within(screen.getByTestId('vault-projects')).getByText('onboarding.workspace.projectsToMain')).toBeTruthy();
  });
});

describe('StepVaultWorkspace, a workspace already in the folder', () => {
  const probe = () => (window.mnemo.vault.probeWorkspace as unknown as Mock);

  it('says it is taken back and keeps its name', async () => {
    probe().mockResolvedValue({ success: true, data: { exists: true, name: 'Atelier', vaults: 3 } });
    renderStep();
    expect(await screen.findByTestId('vault-existing')).toBeTruthy();
    expect(probe()).toHaveBeenCalledWith('/home/test/Mnemosyne OS');
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Atelier');
  });

  it('says nothing when the folder holds none, or the probe fails', async () => {
    probe().mockResolvedValue({ success: false, error: 'boom' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderStep();
    await waitFor(() => expect(probe()).toHaveBeenCalled());
    expect(screen.queryByTestId('vault-existing')).toBeNull();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
  });
});
