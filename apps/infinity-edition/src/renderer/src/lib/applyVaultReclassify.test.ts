// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { applyVaultReclassify } from './applyVaultReclassify';
import type { ReclassifyPlan } from './repoSplitPlan';

type Fn = ReturnType<typeof vi.fn>;
const mv = () => window.mnemo.vault as unknown as { create: Fn; setDocWatch: Fn; delete: Fn; reclassifyRepo: Fn };

const plan: ReclassifyPlan = {
  children: [
    { key: 'code', name: 'Code', icon: '💻', spineMotors: ['markdown-injector', 'dependency-spine'], lexicalOnly: true,
      target: { path: 'C:/dev/Orchard', extensions: ['.kt'], depth: 8, enabled: true, lastSyncAt: null } },
    { key: 'git', name: 'Git history', icon: '🌿', spineMotors: ['git-watcher'],
      target: { path: 'C:/dev/Orchard', extensions: ['.mnemosyne-git-only'], depth: 0, enabled: true, lastSyncAt: null, gitOnly: true } },
  ],
  keepExtensions: ['.md'], forgetExtensions: ['.kt'], removeGit: true,
};
const vault = { id: 'dev-id', absolutePath: 'C:/ws/dev' };
const order: string[] = [];

beforeEach(() => {
  order.length = 0;
  mv().create.mockReset().mockImplementation(async (o: { displayName: string; parentDir: string }) => {
    order.push(`create:${o.displayName}`);
    return { success: true, manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: 'DEV' } };
  });
  mv().setDocWatch.mockReset().mockResolvedValue({ success: true });
  mv().delete.mockReset().mockResolvedValue({ success: true });
  mv().reclassifyRepo.mockReset().mockImplementation(async () => { order.push('reclassify'); return { success: true, data: { background: true } }; });
});

describe('applyVaultReclassify', () => {
  it('makes the new vaults under the old one BEFORE anything leaves it', async () => {
    const res = await applyVaultReclassify({ plan, vault, targetPath: 'C:/dev/Orchard' });
    expect(order).toEqual(['create:Code', 'create:Git history', 'reclassify']);
    expect(mv().create.mock.calls[0]![0]).toMatchObject({ parentDir: 'C:/ws/dev', parentId: 'dev-id', lexicalOnly: true });
    expect(mv().create.mock.calls[1]![0]).toMatchObject({ spineMotors: ['git-watcher'] });
    expect(mv().reclassifyRepo.mock.calls[0]![0]).toEqual({
      vaultDir: 'C:/ws/dev', targetPath: 'C:/dev/Orchard', keepExtensions: ['.md'], forgetExtensions: ['.kt'], removeGit: true,
    });
    expect(res.background).toBe(true);
    expect(mv().delete).not.toHaveBeenCalled();
  });

  it('a refusal before any write undoes the new vaults', async () => {
    mv().reclassifyRepo.mockResolvedValue({ success: false, error: 'TARGET_NOT_FOUND' });
    await expect(applyVaultReclassify({ plan, vault, targetPath: 'C:/dev/Orchard' })).rejects.toThrow('TARGET_NOT_FOUND');
    expect(mv().delete.mock.calls.map(c => c[0].path)).toEqual(['C:/ws/dev/Git history', 'C:/ws/dev/Code']);
  });

  it('🚨 a failure after the old vault may have changed KEEPS the new vaults: duplicates, never a loss', async () => {
    mv().reclassifyRepo.mockResolvedValue({ success: false, error: 'database is locked' });
    await expect(applyVaultReclassify({ plan, vault, targetPath: 'C:/dev/Orchard' })).rejects.toThrow('database is locked');
    expect(mv().delete).not.toHaveBeenCalled();
  });

  it('a child refused undoes the ones made, and the old vault is never touched', async () => {
    mv().setDocWatch.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false, error: 'TARGET_OVERLAP' });
    await expect(applyVaultReclassify({ plan, vault, targetPath: 'C:/dev/Orchard' })).rejects.toThrow('TARGET_OVERLAP');
    expect(mv().reclassifyRepo).not.toHaveBeenCalled();
  });

  it('🚨 a child name answering an EXISTING vault is NAME_TAKEN and that vault is never deleted (review T1)', async () => {
    mv().create.mockReset().mockResolvedValueOnce({
      success: true, manifest: { id: 'my-code', displayName: 'Code', absolutePath: 'C:/ws/dev/code', type: 'DEV', createdAt: '2026-03-01T00:00:00.000Z' },
    });
    await expect(applyVaultReclassify({ plan, vault, targetPath: 'C:/dev/Orchard' })).rejects.toThrow('NAME_TAKEN');
    expect(mv().delete).not.toHaveBeenCalled();
    expect(mv().reclassifyRepo).not.toHaveBeenCalled();
  });
});
