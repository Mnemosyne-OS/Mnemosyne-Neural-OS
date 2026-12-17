// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  vaultsForNote, notesFoldersOf, folderNameForVault, needsVaultQuestion, type WatchTargetRef,
} from './noteVaultModel';

const target = (over: Partial<WatchTargetRef>): WatchTargetRef => ({
  vaultId: 'A', vaultName: 'Alpha', path: 'C:/notes/work', enabled: true, notesLink: true, ...over,
});

describe('vaultsForNote', () => {
  it('says a note under no target is in no vault', () => {
    expect(vaultsForNote('C:/notes/loose.md', [target({})])).toEqual([]);
  });

  it('finds the vault through an ancestor folder, not only the exact one', () => {
    const got = vaultsForNote('C:/notes/work/sub/a.md', [target({ depth: -1 })]);
    expect(got.map(e => e.vaultId)).toEqual(['A']);
    expect(got[0]?.watchPath).toBe('C:/notes/work');
  });

  it('compares on a segment boundary: notes-backup is not under notes', () => {
    expect(vaultsForNote('C:/notes/work-backup/a.md', [target({})])).toEqual([]);
  });

  it('matches Windows separators and case like the core does', () => {
    expect(vaultsForNote('c:\\Notes\\WORK\\a.md', [target({})]).map(e => e.vaultId)).toEqual(['A']);
  });

  it('skips a disabled target — the core never watches it', () => {
    expect(vaultsForNote('C:/notes/work/a.md', [target({ enabled: false })])).toEqual([]);
  });

  it('honours the target extension list', () => {
    expect(vaultsForNote('C:/notes/work/a.md', [target({ extensions: ['.txt'] })])).toEqual([]);
    expect(vaultsForNote('C:/notes/work/a.md', [target({ extensions: ['md'] })])).toHaveLength(1);
    // The core lowercases both sides: a hand-edited `.MD` still accepts a.md.
    expect(vaultsForNote('C:/notes/work/a.md', [target({ extensions: ['.MD'] })])).toHaveLength(1);
  });

  it('honours depth: 0 = directly inside, default 5, negative = unlimited', () => {
    expect(vaultsForNote('C:/notes/work/a.md', [target({ depth: 0 })])).toHaveLength(1);
    expect(vaultsForNote('C:/notes/work/x/a.md', [target({ depth: 0 })])).toEqual([]);
    const deep6 = 'C:/notes/work/1/2/3/4/5/6/a.md';
    expect(vaultsForNote(deep6, [target({ depth: undefined })])).toEqual([]);
    expect(vaultsForNote('C:/notes/work/1/2/3/4/5/a.md', [target({ depth: undefined })])).toHaveLength(1);
    expect(vaultsForNote(deep6, [target({ depth: -1 })])).toHaveLength(1);
  });

  it('judges each vault by ITS longest target, so a narrower one can refuse', () => {
    // Vault A watches the root without limit AND the sub-folder at depth 0:
    // the sub-folder owns the file for A, and its depth refuses it.
    const targets = [
      target({ path: 'C:/notes', depth: -1 }),
      target({ path: 'C:/notes/work', depth: 0 }),
    ];
    expect(vaultsForNote('C:/notes/work/x/a.md', targets)).toEqual([]);
  });

  it('lists every vault that ingests the note — two watchers, two vaults', () => {
    const targets = [
      target({}),
      target({ vaultId: 'B', vaultName: 'Beta', path: 'C:/notes', depth: -1, notesLink: false }),
    ];
    expect(vaultsForNote('C:/notes/work/a.md', targets).map(e => e.vaultId)).toEqual(['A', 'B']);
  });
});

describe('notesFoldersOf', () => {
  it('returns only enabled folders linked FROM Notes, deduplicated', () => {
    const targets = [
      target({ path: 'C:/notes/work' }),
      target({ path: 'c:\\notes\\work\\' }),
      target({ path: 'C:/code', notesLink: false }),
      target({ path: 'C:/off', enabled: false }),
      target({ vaultId: 'B', path: 'C:/notes/b' }),
    ];
    expect(notesFoldersOf('A', targets)).toEqual(['C:/notes/work']);
  });
});

describe('folderNameForVault', () => {
  it('replaces characters Windows refuses and cuts trailing dots and spaces', () => {
    expect(folderNameForVault('Pro: 2026/Q3?', 'id1')).toBe('Pro- 2026-Q3-');
    expect(folderNameForVault('Journal. ', 'id1')).toBe('Journal');
  });

  it('falls back to the id when nothing usable is left', () => {
    expect(folderNameForVault('...', 'vault-42')).toBe('vault-42');
  });
});

describe('needsVaultQuestion — does "+" ask which vault?', () => {
  const known = { known: true, targets: [target({})] };

  it('asks when the folder feeds no vault', () => {
    expect(needsVaultQuestion('C:/notes', known)).toBe(true);
  });

  it('does not ask in a folder that already feeds a vault, sub-folders included', () => {
    expect(needsVaultQuestion('C:/notes/work', known)).toBe(false);
    expect(needsVaultQuestion('C:/notes/work/sub/', { known: true, targets: [target({ depth: -1 })] })).toBe(false);
  });

  it('never asks on an unread roster — no question built on a measurement nobody took', () => {
    expect(needsVaultQuestion('C:/notes', { known: false, targets: [] })).toBe(false);
  });

  it('does not ask without a folder to write into', () => {
    expect(needsVaultQuestion(null, known)).toBe(false);
    expect(needsVaultQuestion(undefined, known)).toBe(false);
  });
});
