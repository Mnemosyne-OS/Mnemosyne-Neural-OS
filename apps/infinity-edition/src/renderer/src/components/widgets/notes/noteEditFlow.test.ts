// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * noteEditFlow.test — every edit made in the notes editor reaches the disk.
 *
 * The editor keeps its own copy of the note and pushes it to the app (and to
 * the file) on a debounce. That means one invariant, and every bug in this file
 * is a breach of it:
 *
 *   an edit writes to the LOCAL copy only, and lets the debounce carry it —
 *   because the debounce decides there is nothing to save by comparing the
 *   local copy with the tab's.
 *
 * Writing to both made the removal of a highlight vanish from the screen and
 * stay in the file. And a save that carries no content falls back to the tab's
 * copy, one debounce old — which is how clicking a tag could write over the
 * sentence just typed.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (name: string) => readFileSync(resolve(__dirname, name), 'utf8');

describe('the editor writes to its own copy', () => {
  const src = read('NoteEditor.tsx');

  it('removing a highlight touches the local copy only', () => {
    const fn = src.slice(src.indexOf('const removeHighlightAt'), src.indexOf('const outgoingLinks'));
    expect(fn).toContain('setLocalMarkdown(');
    // setMarkdown here is the TAB's setter: using it leaves local === tab, and
    // the autosave reads that as "nothing changed".
    expect(fn).not.toMatch(/[^l]setMarkdown\(/);
  });

  it('the panels around the editor write to the local copy only', () => {
    // The inspector's setter (translation "replace", spine tools).
    expect(src).toContain('setMarkdown={setLocalMarkdown}');
  });

  it('only the debounce pushes to the tab, and it saves what it pushed', () => {
    const debounce = src.slice(src.indexOf('Debounced auto-save'), src.indexOf('// No textarea event handlers'));
    expect(debounce).toContain('setMarkdown(localMarkdown)');
    expect(debounce).toContain('onSave(localMarkdown)');
  });
});

describe('a save with no content of its own', () => {
  const src = read('NoteEditor.tsx');

  it('defaults to the text the editor holds, not the tab’s copy', () => {
    expect(src).toMatch(/onSave\(content \?\? localMarkdown\)/);
  });

  it('is what every panel around the editor is given', () => {
    // Tags, spine, title, properties, translation: all of them call it bare.
    const wiring = [...src.matchAll(/onSave=\{([^}]+)\}/g)].map(m => m[1]?.trim());
    expect(wiring.length).toBeGreaterThan(0);
    for (const value of wiring) expect(value).toBe('saveNow');
  });

  it('the title blur never passes the focus event as content', () => {
    // Leaving the title saves the LIVE text: through the rename when there is
    // an explorer, bare (defaulting to it) when there is not.
    expect(src).toContain('void onTitleCommit(title, localMarkdown);');
    expect(src).toContain('else saveNow();');
    expect(src).not.toMatch(/^\s*onBlur=\{(onSave|saveNow)\}/m);
  });
});

describe('the translation replaces the whole note', () => {
  const src = read('NoteTranslationPanel.tsx');

  it('saves the text it just produced', () => {
    // Bare, the save would write whatever the tab holds 100ms later — which is
    // the pre-translation note if the debounce has not run yet.
    expect(src).toContain('onSave(translatedMarkdown)');
  });
});

describe('the wysiwyg editor', () => {
  const src = read('useWysiwygEditorState.ts');

  it('saves exactly what its flush serialised', () => {
    expect(src).toContain('const flushed = flushWysiwygInput();');
    expect(src).toContain('onSave(flushed ?? undefined)');
  });

  it('serialises through the editor’s own setter, never the tab', () => {
    // `setMarkdown` here is NoteWysiwygEditor's prop, which NoteEditor wires to
    // setLocalMarkdown — the invariant holds one level up.
    expect(read('NoteEditor.tsx')).toContain('setMarkdown={setLocalMarkdown}');
  });
});
