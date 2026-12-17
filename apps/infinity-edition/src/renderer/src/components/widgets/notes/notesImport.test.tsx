// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesImport.test — an import that takes what it can, and names what it did not.
 *
 * The button said "Import Obsidian Vault", sat at the bottom of the ribbon next
 * to the collapse chevron, and copied `.md` and `.txt`. Everything else was
 * dropped without a word: point it at a folder of exported JSON notes and it
 * announced "Import completed!" over an empty tree.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import NotesRibbon from './NotesRibbon';
import { classifyImport, wrapAsNote } from './NotesAppUtils';

describe('classifyImport', () => {
  it.each(['note.md', 'NOTE.MD', 'a.markdown', 'b.mdx', 'c.txt', 'd.org'])('copies %s as it is', name => {
    expect(classifyImport(name).kind).toBe('copy');
  });

  it('wraps a .json note instead of copying it', () => {
    // The explorer hides every .json on purpose (spine sidecars, board state),
    // so a copied one would be imported and invisible.
    const verdict = classifyImport('export.json');
    expect(verdict).toEqual({ kind: 'wrap', language: 'json', targetName: 'export.json.md' });
  });

  it.each([['a.yaml', 'yaml'], ['b.yml', 'yaml'], ['c.csv', 'csv']])('wraps %s as %s', (name, language) => {
    const verdict = classifyImport(name);
    expect(verdict.kind === 'wrap' && verdict.language).toBe(language);
  });

  it('skips what is not a note, and says what it was', () => {
    expect(classifyImport('scan.pdf')).toEqual({ kind: 'skip', ext: 'pdf' });
    expect(classifyImport('photo.PNG')).toEqual({ kind: 'skip', ext: 'png' });
  });

  it('skips an extensionless file rather than guessing', () => {
    expect(classifyImport('LICENSE').kind).toBe('skip');
  });
});

describe('wrapAsNote', () => {
  it('keeps the content verbatim, inside a fence', () => {
    const out = wrapAsNote('export.json', 'json', '{"a":1}');
    expect(out).toContain('# export.json');
    expect(out).toContain('```json\n{"a":1}\n```');
  });

  it('a fence inside the content cannot close the block early', () => {
    const out = wrapAsNote('doc.csv', 'csv', 'a,b\n```\nstill,content');
    // The opening fence must be longer than any fence in the content.
    expect(out).toContain('````csv');
    expect(out).toContain('still,content');
  });
});

describe('the ribbon', () => {
  const renderRibbon = () => render(
    <NotesRibbon
      sidebarCollapsed={false}
      setSidebarCollapsed={() => {}}
      getSelectedFolder={() => undefined}
      createNewNote={() => {}}
      createNewFolder={() => {}}
      handleImportFolder={() => {}}
      openSpecialTab={() => {}}
      isSpecialActive={() => false}
      t={(k: string) => k}
    />,
  );

  it('puts import in the top group, with the other ways of adding notes', () => {
    const { container } = renderRibbon();
    const groups = container.querySelectorAll(':scope > div > div');
    // Buttons carry data-tip (the designed tooltip) instead of a native title.
    const top = [...(groups[0]?.querySelectorAll('button') ?? [])].map(b => b.getAttribute('data-tip'));
    expect(top).toContain('notes.importVault');
    // And no longer down with the window controls.
    const bottom = [...(groups[1]?.querySelectorAll('button') ?? [])].map(b => b.getAttribute('data-tip'));
    expect(bottom).not.toContain('notes.importVault');
  });

  it('gives it the accent, so it reads as an action and not a glyph', () => {
    const { container } = renderRibbon();
    const importBtn = [...container.querySelectorAll('button')]
      .find(b => b.getAttribute('data-tip') === 'notes.importVault');
    expect(importBtn?.className).toContain('accent');
  });

  it('no longer names one other app in the label', () => {
    // The label is a locale key here; the wording itself lives in en.json.
    const en = JSON.parse(readFileSync(
      resolve(__dirname, '../../../i18n/locales/en.json'), 'utf8',
    )) as { notes: Record<string, string> };
    expect(en.notes.importVault).not.toMatch(/obsidian/i);
    expect(en.notes.importVault).toMatch(/\.md/);
  });

  it('the import counts what it left behind', () => {
    const src = readFileSync(resolve(__dirname, 'useNotesOperations.ts'), 'utf8');
    expect(src).toContain("t('notes.importSkipped'");
    // And never walks into a dependency tree it happens to find.
    expect(src).toContain('SKIPPED_DIRS.has(item.name.toLowerCase())');
  });
});
