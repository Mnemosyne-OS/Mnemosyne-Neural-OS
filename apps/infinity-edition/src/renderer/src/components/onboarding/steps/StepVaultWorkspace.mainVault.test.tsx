// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVaultWorkspace — a folder linked during onboarding without a DEV vault
 * feeds the main vault, a REAL vault.
 *
 * Field report (Grok Bot, 2026-11-09): a folder linked in the wizard left the
 * vault at 0 chronicles. The step watched it on the workspace root, which has
 * no vault-meta.json, so main refused (« No manifest found ») and nobody read
 * the answer; then it rescanned 'perso', an id no vault carries.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import StepVaultWorkspace from './StepVaultWorkspace';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

type Fn = ReturnType<typeof vi.fn>;
const mv = () => window.mnemo.vault as unknown as {
  initialize: Fn; analyzeRepoFolder: Fn; create: Fn; setDocWatch: Fn; rescan: Fn;
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  // A writer profile: no DEV vault in the workspace.
  mv().initialize.mockResolvedValue({ success: true, config: {}, vaults: [] });
  mv().analyzeRepoFolder.mockResolvedValue({ success: true, data: { isRepo: false } });
  mv().setDocWatch.mockResolvedValue({ success: true });
  mv().rescan.mockResolvedValue({ success: true, purgedSources: 0, purgedChronicles: 0 });
  mv().create.mockImplementation(async (o: { displayName: string; parentDir: string }) => ({
    success: true,
    manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: 'PERSONAL', createdAt: new Date().toISOString() },
  }));
});
afterEach(() => cleanup());

async function createWorkspace(onNext = vi.fn()) {
  render(
    <StepVaultWorkspace
      profile={{}} aiName="Mnemosyne" identity={['writer']}
      workspaceFolders={['C:\\docs']} workspaceRepos={[]} onNext={onNext}
    />,
  );
  const btn = (await screen.findByText('onboarding.continue')).closest('button') as HTMLButtonElement;
  await waitFor(() => expect(btn.disabled).toBe(false));
  fireEvent.click(btn);
  return onNext;
}

describe('StepVaultWorkspace — a linked folder with no DEV vault', () => {
  it('is watched by a real main vault and rescanned by that vault id, never on the root', async () => {
    await createWorkspace();
    await waitFor(() => expect(mv().setDocWatch.mock.calls.some(c => c[1]?.path === 'C:/docs')).toBe(true));
    const root = mv().initialize.mock.calls[0]![0].rootPath as string;

    const main = mv().create.mock.calls.find(([o]) => o.parentDir === root && o.parentId === null);
    expect(main).toBeTruthy();
    const mainPath = `${root}/${main![0].displayName}`;

    const call = mv().setDocWatch.mock.calls.find(c => c[1]?.path === 'C:/docs')!;
    expect(call[0]).toBe(mainPath);
    expect(mv().setDocWatch.mock.calls.some(c => c[0] === root)).toBe(false);

    await waitFor(() => expect(mv().rescan).toHaveBeenCalledWith(`id-${main![0].displayName}`));
    expect(mv().rescan).not.toHaveBeenCalledWith('perso');
  });

  it('a watch refused by main is said on the step, and onboarding does not move on', async () => {
    mv().setDocWatch.mockResolvedValue({ success: false, error: 'Watch path not found: C:/docs' });
    const onNext = await createWorkspace();
    expect(await screen.findByText(/onboarding.workspace.watchFailed/)).toBeTruthy();
    expect(onNext).not.toHaveBeenCalled();
  });
});
