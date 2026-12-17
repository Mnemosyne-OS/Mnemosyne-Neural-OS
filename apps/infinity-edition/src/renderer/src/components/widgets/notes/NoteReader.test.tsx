// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteReader — the window that reads one note and writes nothing.
 *
 * It had no suite of its own, and the three things it must get right are all
 * invisible from the outside: it has to reach a terminal state whatever the
 * read does, it must never quietly become the editor, and a link inside the
 * note must not open the application this window exists to avoid opening.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import NoteReader from './NoteReader';
import { PREVIEW_NOTE_EVENT, OPEN_NOTE_EVENT } from '../../../lib/noteDeepLink';

const PATH = 'C:/ws/notes/a.md';

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('reading a note', () => {
  it('renders what it read', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '# Title\n\nbody text' });
    render(<NoteReader path={PATH} />);
    expect(await screen.findByText('body text')).toBeTruthy();
  });

  it('a note made only of properties shows them, not "empty" (Notion book notes)', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '---\r\nRating: 5\r\nStatus: Read\r\n---\r\n' });
    const { container } = render(<NoteReader path={PATH} />);
    expect(await screen.findByText('Rating')).toBeTruthy();
    expect(screen.getByText('Read')).toBeTruthy();
    expect(container.querySelector('.note-reader-note')).toBeNull();
  });

  it('a page exported by Notion (no header, property lines under the title) shows its properties', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '# Dune\r\n\r\nRating: 5\r\nStatus: Read\r\n\r\nGreat book.' });
    render(<NoteReader path={PATH} />);
    expect(await screen.findByLabelText('Properties')).toHaveTextContent('Rating5StatusRead');
  });

  it('names a refusal instead of showing an empty page', async () => {
    // A reader that shows nothing is indistinguishable from a note that IS
    // empty, and only one of those is the reader's problem.
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' });
    render(<NoteReader path={PATH} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('EACCES');
  });

  it('says a note is empty rather than staying on "reading"', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '   ' });
    const { container } = render(<NoteReader path={PATH} />);
    const body = () => container.querySelector('.note-reader-body');
    // 🪤 Loading and "empty" are BOTH a `.note-reader-note`, so waiting for
    // that class alone resolves on the loading paragraph and proves nothing.
    // Wait for the sentence to CHANGE, then look at what took its place.
    const whileLoading = body()?.textContent;
    await waitFor(() => expect(body()?.textContent).not.toBe(whileLoading));

    // A sentence about the note, not the note rendered as blank markdown.
    expect(body()?.firstElementChild?.tagName).toBe('P');
    expect(body()?.querySelector('div')).toBeNull();
    expect(container.querySelector('.note-reader-error')).toBeNull();
  });

  it('leaves "reading" behind even when the read never comes back (rule 9)', async () => {
    // Without a ceiling this window says "Reading…" for as long as it is open,
    // which is the one sentence a reader has no reason to stop believing.
    vi.useFakeTimers();
    window.mnemo.dialog.readFile = vi.fn().mockReturnValue(new Promise(() => { /* never settles */ }));
    const { container } = render(<NoteReader path={PATH} />);
    expect(container.querySelector('.note-reader-error')).toBeNull();

    await act(async () => { await vi.advanceTimersByTimeAsync(16_000); });

    // A terminal state, and a NAMED one: the ceiling turned the hang into a
    // refusal the reader can act on.
    const alert = container.querySelector('.note-reader-error');
    expect(alert).toBeTruthy();
    expect(alert?.textContent).toContain('timed out');
  });
});

describe('a link inside the note being read', () => {
  it('opens another reader, not the whole Notes application', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({
      success: true, content: 'see [the other](file:///C:/ws/notes/b.md)',
    });
    const preview = vi.fn();
    const openApp = vi.fn();
    window.addEventListener(PREVIEW_NOTE_EVENT, preview);
    window.addEventListener(OPEN_NOTE_EVENT, openApp);
    try {
      render(<NoteReader path={PATH} />);
      fireEvent.click(await screen.findByText('the other'));

      await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
      expect(openApp).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(PREVIEW_NOTE_EVENT, preview);
      window.removeEventListener(OPEN_NOTE_EVENT, openApp);
    }
  });

  it('still offers the application, once, from the header button', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: 'body' });
    const openApp = vi.fn();
    window.addEventListener(OPEN_NOTE_EVENT, openApp);
    try {
      render(<NoteReader path={PATH} />);
      const button = await waitFor(() => {
        const b = document.querySelector('.note-reader-open');
        if (!b) throw new Error('no open-in-notes button');
        return b;
      });
      fireEvent.click(button);
      expect(openApp).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(OPEN_NOTE_EVENT, openApp);
    }
  });

  it('never writes the note back', async () => {
    window.mnemo.dialog.writeFile = vi.fn();
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: 'body' });
    render(<NoteReader path={PATH} />);
    await screen.findByText('body');
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });
});

describe('a note whose first heading is its title (Grok Bot, showNote)', () => {
  it('does not repeat an H1 that equals the window title', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '#  Onboarding Plan \n\nbody text' });
    const { container } = render(<NoteReader path={PATH} initialTitle="onboarding plan" />);
    expect(await screen.findByText('body text')).toBeTruthy();
    expect(container.querySelector('.note-reader-body')?.textContent).toBe('body text');
  });

  it('keeps a first H1 that is not the title', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '# Something else\n\nbody text' });
    const { container } = render(<NoteReader path={PATH} initialTitle="Onboarding plan" />);
    expect(await screen.findByText('body text')).toBeTruthy();
    expect(container.querySelector('.note-reader-body')?.textContent).toBe('Something elsebody text');
  });

  it('compares with the file name when no title was given', async () => {
    window.mnemo.dialog.readFile = vi.fn().mockResolvedValue({ success: true, content: '# A\n\nbody text' });
    const { container } = render(<NoteReader path={PATH} />);
    expect(await screen.findByText('body text')).toBeTruthy();
    expect(container.querySelector('.note-reader-body')?.textContent).toBe('body text');
  });
});
