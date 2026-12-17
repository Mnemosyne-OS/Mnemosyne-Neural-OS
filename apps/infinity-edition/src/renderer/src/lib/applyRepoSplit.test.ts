// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { applyRepoSplit } from './applyRepoSplit';
import type { RepoSplitPlan } from './repoSplitPlan';

const NOW = Date.parse('2026-11-06T20:00:00.000Z');

const plan: RepoSplitPlan = {
  parent: { name: 'Orchard', icon: '📦', spineMotors: ['markdown-injector'] },
  children: [
    { key: 'docs', name: 'Docs', icon: '📄', spineMotors: ['markdown-injector'],
      target: { path: 'C:/dev/Orchard', extensions: ['.md'], depth: 8, enabled: true, lastSyncAt: null } },
    { key: 'git', name: 'Git history', icon: '🌿', spineMotors: ['git-watcher'],
      target: { path: 'C:/dev/Orchard', extensions: ['.mnemosyne-git-only'], depth: 0, enabled: true, lastSyncAt: null, gitOnly: true } },
  ],
};

type Fn = ReturnType<typeof vi.fn>;
const vault = () => window.mnemo.vault as unknown as { analyzeRepoFolder: Fn; create: Fn; setDocWatch: Fn; getConfig: Fn; delete: Fn };

function created(name: string, dir: string, createdAt = new Date(NOW).toISOString()) {
  return { success: true, manifest: { id: `id-${name}`, displayName: name, absolutePath: dir, type: 'DEV', createdAt } };
}

beforeEach(() => {
  vault().getConfig.mockReset().mockResolvedValue({ success: true, config: {}, rootPath: 'C:/ws' });
  vault().create.mockReset();
  vault().setDocWatch.mockReset().mockResolvedValue({ success: true });
  vault().delete.mockReset().mockResolvedValue({ success: true });
});

describe('applyRepoSplit', () => {
  it('creates the parent, then each child under it with its motors and target', async () => {
    vault().create
      .mockResolvedValueOnce(created('Orchard', 'C:/ws/orchard'))
      .mockResolvedValueOnce(created('Docs', 'C:/ws/orchard/docs'))
      .mockResolvedValueOnce(created('Git history', 'C:/ws/orchard/git-history'));
    const res = await applyRepoSplit({ plan, now: () => NOW });

    expect(res.children.map(c => c.key)).toEqual(['docs', 'git']);
    const calls = vault().create.mock.calls.map(c => c[0]);
    expect(calls[0]).toMatchObject({ parentDir: 'C:/ws', parentId: null, displayName: 'Orchard', spineMotors: ['markdown-injector'] });
    expect(calls[1]).toMatchObject({ parentDir: 'C:/ws/orchard', parentId: 'id-Orchard', displayName: 'Docs', spineMotors: ['markdown-injector'] });
    expect(calls[2]).toMatchObject({ parentId: 'id-Orchard', spineMotors: ['git-watcher'] });
    expect(vault().setDocWatch.mock.calls[1]).toEqual(['C:/ws/orchard/git-history', expect.objectContaining({ gitOnly: true })]);
    expect(vault().delete).not.toHaveBeenCalled();
  });

  it('a child refused undoes the children made and the parent, never the files, and throws its error', async () => {
    vault().create
      .mockResolvedValueOnce(created('Orchard', 'C:/ws/orchard'))
      .mockResolvedValueOnce(created('Docs', 'C:/ws/orchard/docs'))
      .mockResolvedValueOnce(created('Git history', 'C:/ws/orchard/git-history'));
    vault().setDocWatch
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, error: 'TARGET_OVERLAP' });

    await expect(applyRepoSplit({ plan, now: () => NOW })).rejects.toThrow('TARGET_OVERLAP');
    const deleted = vault().delete.mock.calls.map(c => c[0]);
    // The refused child (by createWatchedVault), then Docs, then the parent.
    expect(deleted).toEqual([
      { path: 'C:/ws/orchard/git-history', deleteDocs: false },
      { path: 'C:/ws/orchard/docs', deleteDocs: false },
      { path: 'C:/ws/orchard', deleteDocs: false },
    ]);
  });

  it('🚨 a parent name that answers an EXISTING vault is NAME_TAKEN, and nothing is created or undone', async () => {
    vault().create.mockResolvedValueOnce(created('Orchard', 'C:/ws/orchard', '2026-09-01T10:00:00.000Z'));
    await expect(applyRepoSplit({ plan, now: () => NOW })).rejects.toThrow('NAME_TAKEN');
    expect(vault().create).toHaveBeenCalledTimes(1);
    expect(vault().delete).not.toHaveBeenCalled();
  });

  it('hangs the split under the chosen vault', async () => {
    vault().create
      .mockResolvedValueOnce(created('Orchard', 'C:/ws/dev/orchard'))
      .mockResolvedValueOnce(created('Docs', 'C:/ws/dev/orchard/docs'))
      .mockResolvedValueOnce(created('Git history', 'C:/ws/dev/orchard/git-history'));
    await applyRepoSplit({ plan, under: { id: 'dev', absolutePath: 'C:/ws/dev' }, now: () => NOW });
    expect(vault().getConfig).not.toHaveBeenCalled();
    expect(vault().create.mock.calls[0]![0]).toMatchObject({ parentDir: 'C:/ws/dev', parentId: 'dev' });
  });

  it('into a vault just made for the folder: no parent created, and a rollback never removes it (review T4)', async () => {
    const into = { id: 'fresh', absolutePath: 'C:/ws/essai', name: 'Essai' };
    vault().create
      .mockResolvedValueOnce(created('Docs', 'C:/ws/essai/docs'))
      .mockResolvedValueOnce(created('Git history', 'C:/ws/essai/git-history'));
    vault().setDocWatch.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false, error: 'TARGET_OVERLAP' });
    await expect(applyRepoSplit({ plan, into, now: () => NOW })).rejects.toThrow('TARGET_OVERLAP');
    expect(vault().create.mock.calls.map(c => c[0].displayName)).toEqual(['Docs', 'Git history']);
    expect(vault().create.mock.calls[0]![0]).toMatchObject({ parentDir: 'C:/ws/essai', parentId: 'fresh' });
    expect(vault().delete.mock.calls.map(c => c[0].path)).not.toContain('C:/ws/essai');
  });
});
