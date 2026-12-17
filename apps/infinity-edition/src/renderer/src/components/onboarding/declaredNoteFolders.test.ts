// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * declaredNoteFolders.test.ts — what « Ton usage » declares reaches the vault
 * step: the Obsidian vaults ticked first, then the other folders, each once.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { addNoteFolder, readDeclaredFolders, readNoteFolders, removeNoteFolder } from './declaredNoteFolders';

beforeEach(() => localStorage.clear());

describe('declaredNoteFolders', () => {
  it('keeps a folder once, with its source', () => {
    addNoteFolder('/notes/logseq', 'logseq');
    addNoteFolder('/notes/logseq', 'logseq');
    expect(readNoteFolders()).toEqual([{ path: '/notes/logseq', source: 'logseq' }]);
  });

  it('lists the Obsidian vaults ticked first, then the rest, without a path twice', () => {
    localStorage.setItem('mnemo:onboarding_obsidian_vaults', JSON.stringify(['/vaults/main']));
    addNoteFolder('/exports/notion', 'notion');
    addNoteFolder('/vaults/main', 'affine');
    expect(readDeclaredFolders()).toEqual([
      { path: '/vaults/main', source: 'obsidian' },
      { path: '/exports/notion', source: 'notion' },
    ]);
  });

  it('forgets a folder removed', () => {
    addNoteFolder('/exports/affine', 'affine');
    removeNoteFolder('/exports/affine');
    expect(readDeclaredFolders()).toEqual([]);
  });

  it('reads nothing, not a crash, from a damaged entry', () => {
    localStorage.setItem('mnemo:onboarding_note_folders', '{oops');
    expect(readNoteFolders()).toEqual([]);
  });
});
