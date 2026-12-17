// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * What clicking a `.md` link does, and where.
 *
 * Two behaviours that must not merge. Inside the Notes application a link
 * navigates the application — you are already in it, and opening the workspace
 * is the right answer. Anywhere else (a chat reply, a captured page, an
 * analysis) following a reference should show you the note, read-only, and open
 * nothing else: reading a reference is not the same act as sitting down to
 * write, and the second must not be the price of the first.
 *
 * The default is the OLD behaviour on purpose. A component used by five
 * surfaces cannot change what it does for all of them at once, and the Notes
 * app is the one caller that wants the workspace.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MiniMarkdown from './MiniMarkdown';
import { OPEN_NOTE_EVENT } from '../../lib/noteDeepLink';

const LINK = 'See [the note](file:///vault/notes/anatomy.md) for the rest.';

afterEach(() => { vi.restoreAllMocks(); });

describe('a markdown link to a note', () => {
  it('opens the Notes application when nobody says otherwise', () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_NOTE_EVENT, heard);
    render(<MiniMarkdown text={LINK} />);
    fireEvent.click(screen.getByText('the note'));
    window.removeEventListener(OPEN_NOTE_EVENT, heard);

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('hands the path to the caller instead, when the caller wants it', () => {
    const heard = vi.fn();
    const onNoteLink = vi.fn();
    window.addEventListener(OPEN_NOTE_EVENT, heard);
    render(<MiniMarkdown text={LINK} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('the note'));
    window.removeEventListener(OPEN_NOTE_EVENT, heard);

    // No leading slash: the existing handler strips `file:///` whole. That is
    // right on Windows (`file:///C:/x` → `C:/x`) and drops the root on POSIX
    // (`file:///vault/x` → `vault/x`, a relative path readFile cannot open).
    // Pre-existing, shared with the open-note path, and pinned here so the
    // next person sees it rather than rediscovering it on Linux.
    expect(onNoteLink).toHaveBeenCalledWith('vault/notes/anatomy.md');
    // And NOT both: the whole point is that the Notes app stays shut.
    expect(heard).not.toHaveBeenCalled();
  });

  it('reaches links inside a list, not only in a paragraph', () => {
    // renderInline is called from four places (headings, ordered and unordered
    // list items, plain lines). Threading the handler through only the one you
    // happened to test leaves links that still open the whole application, in
    // exactly the bulleted answers a chat reply is made of.
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'- see [the note](file:///vault/a.md)\n- and more'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('the note'));
    expect(onNoteLink).toHaveBeenCalledWith('vault/a.md');
  });

  it('reaches links inside a NUMBERED list, which is a different branch', () => {
    // Bulleted and numbered lists render through two different calls
    // (`renderInline(item)` and `renderInline(item.text)`). Testing only the
    // bulleted one leaves numbered answers — the shape a model uses for steps —
    // still opening the whole application. Found by mutation: removing the
    // handler from the numbered branch kept every other test green.
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'1. see [the note](file:///vault/c.md)\n2. and more'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('the note'));
    expect(onNoteLink).toHaveBeenCalledWith('vault/c.md');
  });

  it('reaches links inside a heading too', () => {
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'## see [the note](file:///vault/b.md)'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('the note'));
    expect(onNoteLink).toHaveBeenCalledWith('vault/b.md');
  });
});

/**
 * Where a link is allowed to point.
 *
 * This component renders CONTENT — a model's reply, a captured web page, a
 * note someone else wrote — and every href in it used to become either a live
 * anchor or a path handed to the app's note opener. Neither of those is
 * something content gets to choose freely.
 */
describe('a link that names something other than a local note', () => {
  it('does not treat a remote URL as a note just because it ends in .md', () => {
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'[x](https://evil.example/readme.md)'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('x'));
    expect(onNoteLink).not.toHaveBeenCalled();
    // It is an ordinary web link instead, which is what it always was.
    expect(screen.getByText('x').getAttribute('href')).toBe('https://evil.example/readme.md');
  });

  it('does not hand a UNC host to the note opener', () => {
    // `\\host\share\x.md` makes Windows authenticate against a host the
    // CONTENT chose. It ends in `.md`, and that used to be the whole test.
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'[x](\\\\evil.example\\share\\notes.md)'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('x'));
    expect(onNoteLink).not.toHaveBeenCalled();
    expect(screen.getByText('x').getAttribute('href')).toBeNull();
  });

  it('does not hand a protocol-relative host to the note opener either', () => {
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'[x](//evil.example/share/notes.md)'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('x'));
    expect(onNoteLink).not.toHaveBeenCalled();
  });

  it('gives a javascript: target no href at all', () => {
    render(<MiniMarkdown text={'[x](javascript:alert(1))'} />);
    const a = screen.getByText('x');
    expect(a.getAttribute('href')).toBeNull();
    // …and no target either: an anchor that opens nothing must not look like
    // one that opens a new window.
    expect(a.getAttribute('target')).toBeNull();
    // The reader can still see where it claimed to point.
    expect(a.getAttribute('title')).toContain('javascript:');
  });

  it('gives a data: target no href either', () => {
    render(<MiniMarkdown text={'[x](data:text/html,<script>alert(1)</script>)'} />);
    expect(screen.getByText('x').getAttribute('href')).toBeNull();
  });

  it('still opens http(s) and mailto, which main can actually open', () => {
    render(<MiniMarkdown text={'[w](https://example.com) and [m](mailto:a@b.c)'} />);
    expect(screen.getByText('w').getAttribute('href')).toBe('https://example.com');
    expect(screen.getByText('w').getAttribute('target')).toBe('_blank');
    expect(screen.getByText('m').getAttribute('href')).toBe('mailto:a@b.c');
  });

  it('keeps a local file: link on the note route whatever its extension', () => {
    // Unchanged on purpose: a `file:` URL IS a path on this machine, and the
    // notes app already decides what to do with one it cannot edit.
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'[x](file:///C:/vault/report.pdf)'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('x'));
    expect(onNoteLink).toHaveBeenCalledWith('C:/vault/report.pdf');
  });

  /**
   * The two halves of one rule, and they only mean something together.
   *
   * A path with NO scheme is a note only when it ends in `.md`. Testing the
   * yes-half alone left the no-half unpinned: dropping the extension check kept
   * every other test green while `[x](docs/plan.txt)` — or any bare word a
   * model writes between parentheses — became a path handed to the note opener.
   * A `file:` URL is the deliberate exception and has its own case above.
   */
  it('keeps a plain relative .md path on the note route', () => {
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'[x](notes/a.md)'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('x'));
    expect(onNoteLink).toHaveBeenCalledWith('notes/a.md');
  });

  it('does NOT put a scheme-less path without .md on the note route', () => {
    const onNoteLink = vi.fn();
    const openApp = vi.fn();
    window.addEventListener(OPEN_NOTE_EVENT, openApp);
    try {
      render(<MiniMarkdown text={'[x](docs/plan.txt)'} onNoteLink={onNoteLink} />);
      fireEvent.click(screen.getByText('x'));
      expect(onNoteLink).not.toHaveBeenCalled();
      // Nor by the other route the note branch takes when nobody is listening.
      expect(openApp).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(OPEN_NOTE_EVENT, openApp);
    }
    // It is not a web link either: inert, with its text and its tooltip.
    expect(screen.getByText('x').getAttribute('href')).toBeNull();
  });

  it('does not treat a bare word between parentheses as a path', () => {
    // What a model writes far more often than a real relative path.
    const onNoteLink = vi.fn();
    render(<MiniMarkdown text={'[x](see the appendix)'} onNoteLink={onNoteLink} />);
    fireEvent.click(screen.getByText('x'));
    expect(onNoteLink).not.toHaveBeenCalled();
  });
});
