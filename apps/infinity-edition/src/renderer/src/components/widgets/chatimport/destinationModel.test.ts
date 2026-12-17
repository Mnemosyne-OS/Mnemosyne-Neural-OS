// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { resolveDestination, findPlatformVault, NEW_VAULT, IMPORT_VAULT_TARGET, type DestVault } from './destinationModel';

const v = (workspaceId: string, name: string, exts = ['.md']): DestVault => ({ workspaceId, name, extensions: exts });
const agentMemory = v('am', 'Agent Memory');
const notes = v('n', 'NOTES');
const base = { vaults: [agentMemory, notes], platformName: 'Conversations Gemini', expertChoice: '', newName: '', newProvisional: true };

describe('assisted: the platform\'s own vault, never the first one', () => {
  it('🚨 with no platform vault, it CREATES one, provisional, and never picks Agent Memory', () => {
    expect(resolveDestination({ ...base, mode: 'assisted' })).toEqual({ kind: 'create', name: 'Conversations Gemini', provisional: true });
  });

  it('reuses the platform vault when it exists (whatever its case)', () => {
    const mine = v('cg', 'conversations gemini');
    expect(resolveDestination({ ...base, mode: 'assisted', vaults: [agentMemory, mine] })).toEqual({ kind: 'existing', vault: mine });
  });

  it('a same-name vault that does not read .md is not reused (it would make no memory)', () => {
    expect(findPlatformVault([v('x', 'Conversations Gemini', ['.pdf'])], 'Conversations Gemini')).toBeNull();
  });
});

describe('expert: the person names it, nothing is pre-selected', () => {
  it('no choice, no import', () => {
    expect(resolveDestination({ ...base, mode: 'expert' })).toEqual({ kind: 'none', why: 'noChoice' });
  });

  it('an existing vault chosen by hand', () => {
    expect(resolveDestination({ ...base, mode: 'expert', expertChoice: 'n' })).toEqual({ kind: 'existing', vault: notes });
  });

  it('a new vault needs a name, and keeps the provisional choice', () => {
    expect(resolveDestination({ ...base, mode: 'expert', expertChoice: NEW_VAULT })).toEqual({ kind: 'none', why: 'noName' });
    expect(resolveDestination({ ...base, mode: 'expert', expertChoice: NEW_VAULT, newName: ' Mes chats ', newProvisional: false }))
      .toEqual({ kind: 'create', name: 'Mes chats', provisional: false });
  });

  it('a "new" name that already exists is that vault, never a twin', () => {
    expect(resolveDestination({ ...base, mode: 'expert', expertChoice: NEW_VAULT, newName: 'notes' })).toEqual({ kind: 'existing', vault: notes });
  });
});

it('the import vault reads its own .md two folders down at least', () => {
  expect(IMPORT_VAULT_TARGET.extensions).toEqual(['.md']);
  expect(IMPORT_VAULT_TARGET.depth).toBeGreaterThanOrEqual(2);
});
