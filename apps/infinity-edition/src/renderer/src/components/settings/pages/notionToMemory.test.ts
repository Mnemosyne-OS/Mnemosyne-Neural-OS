// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * One press puts a Notion import folder into memory: the « Notion » vault is
 * reused when it exists, created once otherwise, and the folder is watched.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { isNoVaultRootError, isUnreadableVaultRootError, putNotionFolderInMemory, vaultRootErrorKey } from './notionToMemory';

const vault = () => window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
const node = (id: string, displayName: string) => ({
  manifest: { id, displayName, type: 'CUSTOM', color: '#888', absolutePath: `C:/vaults/${id}`, permissions: { protection: 'NORMAL' }, docWatchTargets: [] },
  children: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  vault().scanTree!.mockResolvedValue({ success: true, nodes: [node('notes', 'Notes')] });
  vault().getConfig!.mockResolvedValue({ rootPath: 'C:/vaults' });
  vault().create!.mockResolvedValue({ success: true, manifest: { id: 'notion', displayName: 'Notion', absolutePath: 'C:/vaults/notion', type: 'CUSTOM' } });
  vault().setDocWatch!.mockResolvedValue({ success: true });
});

describe('putNotionFolderInMemory', () => {
  it('creates the « Notion » vault once, in the workspace root, and watches the folder from it', async () => {
    const res = await putNotionFolderInMemory('C:/Users/me/Documents/notion');
    expect(res).toEqual({ ok: true, vaultName: 'Notion', created: true });
    expect(vault().create).toHaveBeenCalledWith(expect.objectContaining({ parentDir: 'C:/vaults', displayName: 'Notion', parentId: null }));
    expect(vault().setDocWatch).toHaveBeenCalledWith('C:/vaults/notion', expect.objectContaining({ path: 'C:/Users/me/Documents/notion', enabled: true }));
    expect(vault().setDocWatch!.mock.calls[0]![1].extensions).toContain('.md');
  });

  it('reuses a vault already named Notion, whatever its case', async () => {
    vault().scanTree!.mockResolvedValue({ success: true, nodes: [node('notes', 'Notes'), node('mine', 'notion')] });
    const res = await putNotionFolderInMemory('C:/n');
    expect(res).toEqual({ ok: true, vaultName: 'notion', created: false });
    expect(vault().create).not.toHaveBeenCalled();
    expect(vault().setDocWatch).toHaveBeenCalledWith('C:/vaults/mine', expect.anything());
  });

  it('says which folder overlaps instead of a bare refusal', async () => {
    vault().setDocWatch!.mockResolvedValue({ success: false, error: 'TARGET_OVERLAP', overlapPath: 'C:/Users/me/Documents' });
    expect(await putNotionFolderInMemory('C:/Users/me/Documents/notion')).toEqual({ ok: false, error: 'TARGET_OVERLAP', detail: 'C:/Users/me/Documents' });
  });

  it('refuses without a workspace root, and never creates a vault elsewhere', async () => {
    vault().getConfig!.mockResolvedValue(null);
    expect(await putNotionFolderInMemory('C:/n')).toEqual({ ok: false, error: 'NO_WORKSPACE_ROOT' });
    expect(vault().create).not.toHaveBeenCalled();
    expect(vault().setDocWatch).not.toHaveBeenCalled();
  });

  it('says the vaults could not be read rather than creating a second Notion vault', async () => {
    vault().scanTree!.mockResolvedValue({ success: false, nodes: [], error: 'LOCKED' });
    expect(await putNotionFolderInMemory('C:/n')).toEqual({ ok: false, error: 'VAULTS_UNREAD', detail: 'LOCKED' });
    expect(vault().create).not.toHaveBeenCalled();
  });
});

/**
 * connectors-no-vault-pointer (2026-11-14): with no vault folder set at all,
 * main's scanTree refuses with the English sentence « No vault root
 * configured », so the screen printed it raw, with no way to Vaults. The
 * NO_WORKSPACE_ROOT sentence could only show when a folder WAS set.
 */
describe('putNotionFolderInMemory with no vault folder set', () => {
  it('turns main\'s « No vault root configured » into NO_VAULT_ROOT, before asking for the config', async () => {
    vault().scanTree!.mockResolvedValue({ success: false, nodes: [], error: 'No vault root configured' });
    expect(await putNotionFolderInMemory('C:/n')).toEqual({ ok: false, error: 'NO_VAULT_ROOT' });
    expect(vault().getConfig).not.toHaveBeenCalled();
    expect(vault().create).not.toHaveBeenCalled();
  });

  it('a folder set but unreadable (the codes of main) is NO_WORKSPACE_ROOT, never NO_VAULT_ROOT nor a raw code', async () => {
    for (const code of ['VAULT_ROOT_UNREADABLE', 'PROFILE_UNREADABLE']) {
      vault().scanTree!.mockResolvedValue({ success: false, nodes: [], error: code });
      expect(await putNotionFolderInMemory('C:/n')).toEqual({ ok: false, error: 'NO_WORKSPACE_ROOT' });
    }
    expect(isNoVaultRootError('VAULT_ROOT_UNREADABLE')).toBe(false);
    expect(isUnreadableVaultRootError('NO_VAULT_ROOT')).toBe(false);
    expect(vault().create).not.toHaveBeenCalled();
  });

  it('reads the sentence and the code alike, and nothing else', () => {
    expect(isNoVaultRootError('No vault root configured')).toBe(true);
    expect(isNoVaultRootError('NO_VAULT_ROOT')).toBe(true);
    expect(isNoVaultRootError('LOCKED')).toBe(false);
    expect(isNoVaultRootError('Error: EACCES: no vault root configured here')).toBe(false);
    expect(isNoVaultRootError(undefined)).toBe(false);
  });
});

/**
 * connectors-notion-stored-promise (2026-11-14): main answers `success` with
 * `watched: false` and `watchError` when it saved the folder but could not
 * watch it. That reason was dropped, and the screen said « watches ».
 */
describe('putNotionFolderInMemory when the folder is kept but not watched', () => {
  it('passes main\'s reason on with the vault that keeps the folder', async () => {
    const why = 'DocWatch engine not started yet — the folder will be watched after the next launch';
    vault().setDocWatch!.mockResolvedValue({ success: true, watched: false, watchError: why });
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await putNotionFolderInMemory('C:/n')).toEqual({ ok: true, vaultName: 'Notion', created: true, watchError: why });
    quiet.mockRestore();
  });

  it('carries no reason when main watches the folder', async () => {
    vault().setDocWatch!.mockResolvedValue({ success: true, watched: true });
    const res = await putNotionFolderInMemory('C:/n');
    expect(res).toEqual({ ok: true, vaultName: 'Notion', created: true });
    expect('watchError' in res).toBe(false);
  });
});

describe('vaultRootErrorKey', () => {
  it('words each vault-root code, and leaves any other error alone', () => {
    expect(vaultRootErrorKey('NO_VAULT_ROOT')).toBe('connectors.notionNoRoot');
    expect(vaultRootErrorKey('PROFILE_UNREADABLE')).toBe('connectors.vaultRootUnread');
    expect(vaultRootErrorKey('VAULT_ROOT_UNREADABLE')).toBe('connectors.vaultRootUnread');
    expect(vaultRootErrorKey('EPERM')).toBeNull();
  });
});
