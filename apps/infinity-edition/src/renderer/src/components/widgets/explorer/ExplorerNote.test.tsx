// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerNote.test.tsx — a note opened inside the explorer (doc 174 §15).
 *
 * The Notes editor is replaced by a textarea: what is under test is what the
 * panel writes to the disk and when, not how the editor draws.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { joinNote, linkedNotePath, noteProperties, notionExportProperties, splitNote } from './noteText';

vi.mock('../notes/NoteWysiwygEditor', () => ({
  default: ({ markdown, setMarkdown, onSave }: { markdown: string; setMarkdown: (m: string) => void; onSave: (c?: string) => void }) => (
    <textarea
      aria-label="editor"
      value={markdown}
      onChange={(e) => setMarkdown(e.target.value)}
      onKeyDown={(e) => { if (e.key === 's' && e.ctrlKey) onSave(e.currentTarget.value); }}
    />
  ),
}));

import ExplorerNote from './ExplorerNote';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);
const HEAD = '---\naliases: [x]\ncssclass: wide\n---\n';
const PATH = 'C:\\Notes\\idea.md';

const mount = (over: Partial<Parameters<typeof ExplorerNote>[0]> = {}) => {
  const props = { path: PATH, name: 'idea.md', t, onClose: vi.fn(), onOpenWith: vi.fn(), onOpenNote: vi.fn(), ...over };
  return { ...render(<ExplorerNote {...props} />), props };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: true, data: { content: `${HEAD}# Idea\n`, mtimeMs: 100, size: 10 } });
  vi.mocked(window.mnemo.explorer.writeText).mockResolvedValue({ success: true, data: { mtimeMs: 200 } });
});

describe('noteText', () => {
  it('splits off the YAML header and joins it back byte for byte', () => {
    const parts = splitNote(`${HEAD}body`);
    expect(parts).toEqual({ head: HEAD, body: 'body' });
    expect(joinNote(parts)).toBe(`${HEAD}body`);
    expect(splitNote('no header\n---\n')).toEqual({ head: '', body: 'no header\n---\n' });
  });
  it('a wiki link names the note next to this one', () => {
    expect(linkedNotePath('C:\\N\\a.md', 'Other note')).toBe('C:\\N\\Other note.md');
    expect(linkedNotePath('/n/a.md', 'b|label')).toBe('/n/b.md');
  });
});

describe('noteProperties — the header shown as rows', () => {
  it('reads scalars, inline lists and block lists, quotes and empty values dropped', () => {
    const head = '---\nRating: 4\nStatus: "Read"\ntags: [book, sf]\ngenres:\n  - space opera\n  - classic\nThoughts:\nDate finished: 2026-11-03\n---\n';
    expect(noteProperties(head)).toEqual([
      ['Rating', '4'],
      ['Status', 'Read'],
      ['tags', 'book, sf'],
      ['genres', 'space opera, classic'],
      ['Date finished', '2026-11-03'],
    ]);
  });
  it('no header, no rows', () => {
    expect(noteProperties('')).toEqual([]);
  });
});

describe('notionExportProperties — the lines Notion writes under the title', () => {
  it('reads two or more Key: value lines after the title, stops at the first other line', () => {
    const body = '# Dune\n\nRating: 5\nStatus: Read\nDate finished: November 3, 2026\n\nNote: not a property.';
    expect(notionExportProperties(body)).toEqual([
      ['Rating', '5'],
      ['Status', 'Read'],
      ['Date finished', 'November 3, 2026'],
    ]);
  });
  it('one line alone is text, and lines without a title above are not properties', () => {
    expect(notionExportProperties('# Call\n\nNote: call back\n\nLater.')).toEqual([]);
    expect(notionExportProperties('Rating: 5\nStatus: Read')).toEqual([]);
  });
});

describe('ExplorerNote', () => {
  it('a note made only of properties shows them, and saving keeps the header as read', async () => {
    const BOOK = '---\nRating: 5\nStatus: Read\n---\n';
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: true, data: { content: BOOK, mtimeMs: 100, size: 10 } });
    mount();
    expect(await screen.findByLabelText('explorer.note.properties')).toHaveTextContent('Rating5StatusRead');
    const editor = await screen.findByRole('textbox', { name: 'editor' });
    fireEvent.change(editor, { target: { value: 'Loved it.' } });
    await waitFor(() => expect(window.mnemo.explorer.writeText).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(window.mnemo.explorer.writeText).toHaveBeenCalledWith({ path: PATH, content: `${BOOK}Loved it.`, mtimeMs: 100, force: false });
  });

  it('edits the body only, saves it a moment after typing, header kept and the read time named', async () => {
    mount();
    const editor = await screen.findByRole('textbox', { name: 'editor' });
    expect(editor).toHaveValue('# Idea\n');
    fireEvent.change(editor, { target: { value: '# Idea\nmore' } });
    expect(window.mnemo.explorer.writeText).not.toHaveBeenCalled();
    await waitFor(() => expect(window.mnemo.explorer.writeText).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(window.mnemo.explorer.writeText).toHaveBeenCalledWith({ path: PATH, content: `${HEAD}# Idea\nmore`, mtimeMs: 100, force: false });
    expect(await screen.findByText('explorer.note.saved')).toBeInTheDocument();
  });

  it('Ctrl+S saves at once, and the next save names the new time', async () => {
    mount();
    const editor = await screen.findByRole('textbox', { name: 'editor' });
    fireEvent.change(editor, { target: { value: 'a' } });
    fireEvent.keyDown(editor, { key: 's', ctrlKey: true });
    await waitFor(() => expect(window.mnemo.explorer.writeText).toHaveBeenCalledTimes(1));
    fireEvent.change(editor, { target: { value: 'ab' } });
    fireEvent.keyDown(editor, { key: 's', ctrlKey: true });
    await waitFor(() => expect(window.mnemo.explorer.writeText).toHaveBeenCalledTimes(2));
    expect(vi.mocked(window.mnemo.explorer.writeText).mock.calls[1]![0]).toMatchObject({ mtimeMs: 200 });
  });

  it('a note changed on disk is never overwritten behind the person: they choose', async () => {
    vi.mocked(window.mnemo.explorer.writeText).mockResolvedValueOnce({ success: false, error: 'CHANGED_ON_DISK', data: { mtimeMs: 150 } });
    mount();
    const editor = await screen.findByRole('textbox', { name: 'editor' });
    fireEvent.change(editor, { target: { value: 'mine' } });
    fireEvent.keyDown(editor, { key: 's', ctrlKey: true });
    expect(await screen.findByText('explorer.note.conflictLine')).toBeInTheDocument();
    // Typing on: no save goes out while the choice is open.
    fireEvent.change(editor, { target: { value: 'mine, more' } });
    await act(async () => { await new Promise(r => setTimeout(r, 1800)); });
    expect(window.mnemo.explorer.writeText).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.keepMine' }));
    await waitFor(() => expect(window.mnemo.explorer.writeText).toHaveBeenCalledTimes(2));
    expect(vi.mocked(window.mnemo.explorer.writeText).mock.calls[1]![0]).toMatchObject({ content: `${HEAD}mine, more`, force: true });
  });

  it('« reload » takes the disk version and drops what was typed', async () => {
    vi.mocked(window.mnemo.explorer.writeText).mockResolvedValueOnce({ success: false, error: 'CHANGED_ON_DISK', data: { mtimeMs: 150 } });
    mount();
    const editor = await screen.findByRole('textbox', { name: 'editor' });
    fireEvent.change(editor, { target: { value: 'mine' } });
    fireEvent.keyDown(editor, { key: 's', ctrlKey: true });
    await screen.findByText('explorer.note.conflictLine');
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValueOnce({ success: true, data: { content: 'theirs\n', mtimeMs: 150, size: 7 } });
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.reload' }));
    expect(await screen.findByRole('textbox', { name: 'editor' })).toHaveValue('theirs\n');
    expect(screen.queryByText('explorer.note.conflictLine')).toBeNull();
  });

  it('closing writes what was typed first, then closes', async () => {
    const { props } = mount();
    const editor = await screen.findByRole('textbox', { name: 'editor' });
    fireEvent.change(editor, { target: { value: 'last words' } });
    fireEvent.click(screen.getByRole('button', { name: 'explorer.note.close' }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
    expect(window.mnemo.explorer.writeText).toHaveBeenCalledWith(expect.objectContaining({ content: `${HEAD}last words` }));
  });

  it('a note it cannot open says why and offers the program of the OS', async () => {
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValueOnce({ success: false, error: 'NOT_UTF8' });
    const { props } = mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('explorer.error.NOT_UTF8');
    fireEvent.click(screen.getAllByRole('button', { name: 'explorer.openWith' })[1]!);
    expect(props.onOpenWith).toHaveBeenCalled();
  });
});

describe('ExplorerNote, plain text (§17)', () => {
  it('a text file opens in a plain text area and is written back exactly, header-looking lines included', async () => {
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValueOnce({ success: true, data: { content: '---\nnot a header\n---\nrow;1\n', mtimeMs: 5, size: 30 } });
    mount({ plain: true, path: 'C:/Data/rows.csv', name: 'rows.csv' });
    const area = await screen.findByRole('textbox', { name: 'rows.csv' });
    expect(area).toHaveValue('---\nnot a header\n---\nrow;1\n');
    fireEvent.change(area, { target: { value: '---\nnot a header\n---\nrow;1\nrow;2\n' } });
    fireEvent.keyDown(area, { key: 's', ctrlKey: true });
    await waitFor(() => expect(window.mnemo.explorer.writeText).toHaveBeenCalledWith({
      path: 'C:/Data/rows.csv', content: '---\nnot a header\n---\nrow;1\nrow;2\n', mtimeMs: 5, force: false,
    }));
  });
});
