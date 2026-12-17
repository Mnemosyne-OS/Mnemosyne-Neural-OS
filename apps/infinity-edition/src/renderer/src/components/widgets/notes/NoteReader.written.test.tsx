// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteReader follows a note that keeps growing (doc 31 §14): told the file
 * changed, it reads it again, keeps the old text on screen meanwhile, and stays
 * at the bottom if that is where the person was reading.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import NoteReader from './NoteReader';
import { NOTE_WRITTEN_EVENT } from '../../../lib/noteDeepLink';

const PATH = 'C:/ws/notes/Écoute 2026-10-15 23h41.md';
let content = '';

beforeEach(() => {
  content = '# Écoute\n\nfirst sentence';
  window.mnemo.dialog.readFile = vi.fn().mockImplementation(async () => ({ success: true, content }));
});

const written = (path: string) => act(async () => {
  window.dispatchEvent(new CustomEvent(NOTE_WRITTEN_EVENT, { detail: { path } }));
});

describe('a note written while it is shown', () => {
  it('is read again when its writer says it changed, the same path spelt with backslashes', async () => {
    render(<NoteReader path={PATH} />);
    expect(await screen.findByText('first sentence')).toBeTruthy();
    content = '# Écoute\n\nfirst sentence\n\nsecond sentence';
    await written('c:\\ws\\notes\\Écoute 2026-10-15 23h41.md');
    expect(await screen.findByText('second sentence')).toBeTruthy();
    expect(window.mnemo.dialog.readFile).toHaveBeenCalledTimes(2);
  });

  it('another file changing reads nothing', async () => {
    render(<NoteReader path={PATH} />);
    await screen.findByText('first sentence');
    await written('C:/ws/notes/other.md');
    expect(window.mnemo.dialog.readFile).toHaveBeenCalledTimes(1);
  });

  it('keeps the text on screen while it reads again (no « loading » flash per sentence)', async () => {
    render(<NoteReader path={PATH} />);
    await screen.findByText('first sentence');
    let release: (v: unknown) => void = () => {};
    window.mnemo.dialog.readFile = vi.fn().mockImplementation(() => new Promise(r => { release = r; }));
    await written(PATH);
    expect(screen.getByText('first sentence')).toBeTruthy();
    await act(async () => { release({ success: true, content: '# Écoute\n\nfirst sentence\n\nthird' }); });
    expect(await screen.findByText('third')).toBeTruthy();
  });
});

describe('a note with a front matter (doc 31 §14.7)', () => {
  it('shows the words, not the metadata block', async () => {
    content = '---\ntitle: Écoute\nsource: "YouTube"\ntags: [youtube]\n---\n# Écoute\n\nSource : YouTube\n\nla phrase';
    render(<NoteReader path={PATH} />);
    expect(await screen.findByText('la phrase')).toBeTruthy();
    expect(screen.queryByText(/source_icon|tags: \[/)).toBeNull();
    expect(document.body.textContent).not.toContain('title: Écoute');
  });
});
